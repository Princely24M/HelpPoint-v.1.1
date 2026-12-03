
require("dotenv").config();

const pool = require("./database/connection");

const {
    claimFailedEmail,
    renewRetryClaim,
    releaseRetryClaim,
    updateClaimedProcessingStatus
} = require("./services/emailTrackingService");


async function runTest() {
    console.log("Starting expired retry claim test...");

    const messageId =
        `TMS-EXPIRED-CLAIM-${Date.now()}`;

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
                "Expired Retry Claim Test"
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

        // 3. Simulate Worker A's claim expiring.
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
                retry_claim_expires_at,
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
            "PASS: Worker A's claim has expired."
        );

        // 4. Worker B acquires the expired email.
        console.log("\nTEST 3: Worker B acquires expired claim");

        workerBToken = await claimFailedEmail(messageId);

        if (!workerBToken) {
            throw new Error(
                "Worker B could not acquire the expired claim."
            );
        }

        if (workerBToken === workerAToken) {
            throw new Error(
                "Worker B received the same claim token as Worker A."
            );
        }

        console.log(
            "PASS: Worker B acquired a new claim."
        );

        // 5. Worker A attempts to update the processing status.
        console.log(
            "\nTEST 4: Reject Worker A's stale status update"
        );

        let staleStatusRejected = false;

        try {
            await updateClaimedProcessingStatus(
                messageId,
                workerAToken,
                "failed",
                "Stale worker attempt"
            );
        } catch (error) {
            staleStatusRejected = true;

            console.log(
                "Worker A rejected:",
                error.message
            );
        }

        if (!staleStatusRejected) {
            throw new Error(
                "SECURITY FAILURE: Worker A updated the status using an expired claim."
            );
        }

        // Verify that Worker B still owns the claim.
        const [afterStaleUpdateRows] = await pool.execute(
            `SELECT
                retry_claim_token,
                processing_status
             FROM email_polling_messages
             WHERE graph_message_id = ?`,
            [messageId]
        );

        const afterStaleUpdate = afterStaleUpdateRows[0];

        if (
            afterStaleUpdate.retry_claim_token !== workerBToken ||
            afterStaleUpdate.processing_status !== "pending"
        ) {
            throw new Error(
                "Worker A's stale update changed the current processing state."
            );
        }

        console.log(
            "PASS: Worker A could not change Worker B's processing state."
        );

        // 6. Worker A attempts to renew its expired claim.
        console.log(
            "\nTEST 5: Reject Worker A's stale renewal"
        );

        let staleRenewalRejected = false;

        try {
            await renewRetryClaim(
                messageId,
                workerAToken
            );
        } catch (error) {
            staleRenewalRejected = true;

            console.log(
                "Worker A renewal rejected:",
                error.message
            );
        }

        if (!staleRenewalRejected) {
            throw new Error(
                "SECURITY FAILURE: Worker A renewed an expired claim."
            );
        }

        console.log(
            "PASS: Worker A could not renew its expired claim."
        );

        // 7. Worker B updates the processing status.
        console.log(
            "\nTEST 6: Worker B updates processing status"
        );

        const workerBUpdate =
            await updateClaimedProcessingStatus(
                messageId,
                workerBToken,
                "ticket_created",
                null
            );

        if (!workerBUpdate) {
            throw new Error(
                "Worker B could not update the processing status."
            );
        }

        console.log(
            "PASS: Worker B successfully updated the processing status."
        );

        // 8. Verify the final database state.
        const [finalRows] = await pool.execute(
            `SELECT
                retry_claim_token,
                processing_status,
                processing_error
             FROM email_polling_messages
             WHERE graph_message_id = ?`,
            [messageId]
        );

        const finalRecord = finalRows[0];

        if (
            !finalRecord ||
            finalRecord.retry_claim_token !== workerBToken ||
            finalRecord.processing_status !== "ticket_created" ||
            finalRecord.processing_error !== null
        ) {
            throw new Error(
                "Final database verification failed."
            );
        }

        console.log(
            "PASS: Database confirms Worker B owns the claim and updated the status."
        );

        // 9. Worker B releases its claim.
        console.log("\nTEST 7: Worker B releases claim");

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
            "PASS: Worker B successfully released its claim."
        );

        // 10. Verify that the claim fields are cleared.
        const [releasedRows] = await pool.execute(
            `SELECT
                retry_claim_token,
                retry_claimed_at,
                retry_claim_expires_at,
                processing_status
             FROM email_polling_messages
             WHERE graph_message_id = ?`,
            [messageId]
        );

        const releasedRecord = releasedRows[0];

        if (
            !releasedRecord ||
            releasedRecord.retry_claim_token !== null ||
            releasedRecord.retry_claimed_at !== null ||
            releasedRecord.retry_claim_expires_at !== null ||
            releasedRecord.processing_status !== "ticket_created"
        ) {
            throw new Error(
                "Final claim release verification failed."
            );
        }

        console.log(
            "PASS: Claim fields cleared without changing the final processing status."
        );

        console.log(
            "\nSUCCESS: Expired retry claim tests passed."
        );

    } catch (error) {
        console.error(
            "\nTEST FAILED:",
            error.message
        );

        process.exitCode = 1;

    } finally {
        // Only Worker B can still own the active claim.
        if (workerBToken) {
            try {
                await releaseRetryClaim(
                    messageId,
                    workerBToken
                );
            } catch (error) {
                console.error(
                    "Worker B claim cleanup failed:",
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
