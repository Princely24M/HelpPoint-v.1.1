
require("dotenv").config();

const pool = require("./database/connection");

const {
    claimFailedEmail,
    releaseRetryClaim,
    updateClaimedSenderValidation
} = require("./services/emailTrackingService");


async function runTest() {
    console.log("Starting sender validation ownership test...");

    const messageId =
        `TMS-SENDER-OWNERSHIP-${Date.now()}`;

    let testRecordCreated = false;
    let workerBToken = null;

    let workerAToken = null;

    try {
        // 1. Insert a controlled failed email.
        await pool.execute(
            `INSERT INTO email_polling_messages (
                graph_message_id,
                sender_email,
                subject,
                received_at,
                detection_status,
                sender_validation_status,
                processing_status,
                retry_count,
                last_attempt_at,
                retry_claim_token,
                retry_claimed_at,
                retry_claim_expires_at
            ) VALUES (
                ?, ?, ?, UTC_TIMESTAMP(),
                'detected',
                'approved',
                'failed',
                1,
                DATE_SUB(UTC_TIMESTAMP(), INTERVAL 1 MINUTE),
                NULL,
                NULL,
                NULL
            )`,
            [
                messageId,
                "test@capaciti.org.za",
                "Sender Validation Ownership Test"
            ]
        );

        testRecordCreated = true;

        console.log("Test email inserted.");

        // 2. Worker A acquires the claim.
        console.log("\nTEST 1: Worker A acquires claim");

        workerAToken = await claimFailedEmail(messageId);

        if (!workerAToken) {
            throw new Error(
                "Worker A could not acquire the retry claim."
            );
        }

        console.log(
            "PASS: Worker A acquired the retry claim."
        );

        // 3. Expire Worker A's claim.
        console.log("\nTEST 2: Expire Worker A's claim");

        await pool.execute(
            `UPDATE email_polling_messages
             SET retry_claim_expires_at =
                    DATE_SUB(UTC_TIMESTAMP(), INTERVAL 1 MINUTE),
                 last_attempt_at =
                    DATE_SUB(UTC_TIMESTAMP(), INTERVAL 1 MINUTE)
             WHERE graph_message_id = ?
               AND retry_claim_token = ?`,
            [
                messageId,
                workerAToken
            ]
        );

        const [expiredRows] = await pool.execute(
            `SELECT
                retry_claim_token,
                (
                    retry_claim_expires_at <= UTC_TIMESTAMP()
                ) AS is_expired
             FROM email_polling_messages
             WHERE graph_message_id = ?`,
            [messageId]
        );

        if (
            !expiredRows[0] ||
            expiredRows[0].retry_claim_token !== workerAToken ||
            Number(expiredRows[0].is_expired) !== 1
        ) {
            throw new Error(
                "Worker A's claim was not successfully expired."
            );
        }

        console.log(
            "PASS: Worker A's claim expired."
        );

        // 4. Worker B acquires the expired claim.
        console.log("\nTEST 3: Worker B acquires new claim");

        workerBToken = await claimFailedEmail(messageId);

        if (!workerBToken) {
            throw new Error(
                "Worker B could not acquire the expired claim."
            );
        }

        if (workerBToken === workerAToken) {
            throw new Error(
                "Worker B received Worker A's old claim token."
            );
        }

        console.log(
            "PASS: Worker B acquired a new claim."
        );

        // 5. Worker A attempts to change sender validation.
        console.log(
            "\nTEST 4: Reject Worker A's stale sender validation"
        );

        let workerARejected = false;

        try {
            await updateClaimedSenderValidation(
                messageId,
                workerAToken,
                "rejected"
            );

        } catch (error) {
            workerARejected = true;

            console.log(
                "Worker A rejected:",
                error.message
            );
        }

        if (!workerARejected) {
            throw new Error(
                "SECURITY FAILURE: Worker A changed sender validation."
            );
        }

        // Verify Worker B's ownership and the unchanged validation.
        const [afterWorkerARows] = await pool.execute(
            `SELECT
                retry_claim_token,
                sender_validation_status
             FROM email_polling_messages
             WHERE graph_message_id = ?`,
            [messageId]
        );

        const afterWorkerA = afterWorkerARows[0];

        if (
            afterWorkerA.retry_claim_token !== workerBToken ||
            afterWorkerA.sender_validation_status !== "approved"
        ) {
            throw new Error(
                "Worker A's stale update changed the sender validation."
            );
        }

        console.log(
            "PASS: Worker A could not change sender validation."
        );

        // 6. Worker B changes sender validation.
        console.log(
            "\nTEST 5: Worker B updates sender validation"
        );

        const workerBUpdated =
            await updateClaimedSenderValidation(
                messageId,
                workerBToken,
                "rejected"
            );

        if (!workerBUpdated) {
            throw new Error(
                "Worker B could not update sender validation."
            );
        }

        console.log(
            "PASS: Worker B successfully updated sender validation."
        );

        // 7. Verify the final database state.
        const [finalRows] = await pool.execute(
            `SELECT
                retry_claim_token,
                sender_validation_status,
                processing_status
             FROM email_polling_messages
             WHERE graph_message_id = ?`,
            [messageId]
        );

        const finalRecord = finalRows[0];

        if (
            !finalRecord ||
            finalRecord.retry_claim_token !== workerBToken ||
            finalRecord.sender_validation_status !== "rejected" ||
            finalRecord.processing_status !== "pending"
        ) {
            throw new Error(
                "Final sender validation verification failed."
            );
        }

        console.log(
            "PASS: MySQL confirms Worker B's validation update."
        );

        // 8. Worker B releases its claim.
        console.log("\nTEST 6: Worker B releases claim");

        const released = await releaseRetryClaim(
            messageId,
            workerBToken
        );

        if (!released) {
            throw new Error(
                "Worker B could not release its claim."
            );
        }

        workerBToken = null;

        console.log(
            "PASS: Worker B released its claim."
        );

        console.log(
            "\nSUCCESS: Sender validation ownership tests passed."
        );

    } catch (error) {
        console.error(
            "\nTEST FAILED:",
            error.message
        );

        process.exitCode = 1;

    } finally {
        // Release Worker B's claim if the test failed.
        if (workerBToken) {
            try {
                await releaseRetryClaim(
                    messageId,
                    workerBToken
                );
            } catch (error) {
                console.error(
                    "Claim cleanup failed:",
                    error.message
                );
            }
        }

        // Remove only this test record.
        if (testRecordCreated) {
            try {
                await pool.execute(
                    `DELETE FROM email_polling_messages
                     WHERE graph_message_id = ?`,
                    [messageId]
                );

                console.log(
                    "Temporary test record cleaned up."
                );

            } catch (error) {
                console.error(
                    "Test record cleanup failed:",
                    error.message
                );

                process.exitCode = 1;
            }
        }

        await pool.end();
    }
}

runTest();
