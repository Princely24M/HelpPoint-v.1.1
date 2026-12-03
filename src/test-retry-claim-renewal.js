
require("dotenv").config();

const pool = require("./database/connection");

const {
    claimFailedEmail,
    renewRetryClaim,
    releaseRetryClaim
} = require("./services/emailTrackingService");

async function runTest() {
    console.log("Starting retry claim renewal test...");

    const messageId =
        `TMS-CLAIM-RENEWAL-${Date.now()}`;

    const testEmail = {
        sender: "test@capaciti.org.za",
        subject: "Retry Claim Renewal Test"
    };

    let testRecordCreated = false;
    let claimToken = null;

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
                testEmail.sender,
                testEmail.subject
            ]
        );

        testRecordCreated = true;

        console.log("Test email inserted.");

        // 2. Worker A claims the email.
        console.log("\nTEST 1: Acquire retry claim");

        claimToken = await claimFailedEmail(messageId);

        if (!claimToken) {
            throw new Error(
                "Worker A could not acquire the retry claim."
            );
        }

        console.log(
            "PASS: Worker A acquired the retry claim."
        );

        // 3. Worker A renews its claim.
        console.log("\nTEST 2: Renew active claim");

        const renewalResult = await renewRetryClaim(
            messageId,
            claimToken
        );

        if (!renewalResult) {
            throw new Error(
                "Claim renewal did not return success."
            );
        }

        console.log(
            "PASS: Worker A successfully renewed its claim."
        );

        // 4. Verify claim ownership and expiry using MySQL UTC.
        const [renewedRows] = await pool.execute(
            `SELECT
                retry_claim_token,
                retry_claimed_at,
                retry_claim_expires_at,
                (
                    retry_claim_expires_at > UTC_TIMESTAMP()
                ) AS is_active
             FROM email_polling_messages
             WHERE graph_message_id = ?`,
            [messageId]
        );

        const renewedClaim = renewedRows[0];

        if (
            !renewedClaim ||
            renewedClaim.retry_claim_token !== claimToken ||
            !renewedClaim.retry_claim_expires_at ||
            Number(renewedClaim.is_active) !== 1
        ) {
            throw new Error(
                "Claim renewal verification failed."
            );
        }

        console.log(
            "PASS: Claim token remains unchanged and expiry is active."
        );

        console.log(
            "Claim expiry:",
            renewedClaim.retry_claim_expires_at
        );

        // 5. Simulate Worker B attempting to claim the same email.
        console.log("\nTEST 3: Prevent simultaneous claim");

        const workerBClaim = await claimFailedEmail(messageId);

        if (workerBClaim !== null) {
            throw new Error(
                "SECURITY FAILURE: Worker B acquired an active claim."
            );
        }

        console.log(
            "PASS: Worker B could not acquire the active claim."
        );

        // 6. Verify that the original owner can release its claim.
        console.log("\nTEST 4: Release retry claim");

        const released = await releaseRetryClaim(
            messageId,
            claimToken
        );

        if (!released) {
            throw new Error(
                "Worker A could not release its claim."
            );
        }

        claimToken = null;

        console.log(
            "PASS: Worker A successfully released its claim."
        );

        // 7. Verify that the claim fields were cleared.
        const [releasedRows] = await pool.execute(
            `SELECT
                retry_claim_token,
                retry_claimed_at,
                retry_claim_expires_at
             FROM email_polling_messages
             WHERE graph_message_id = ?`,
            [messageId]
        );

        const releasedClaim = releasedRows[0];

        if (
            !releasedClaim ||
            releasedClaim.retry_claim_token !== null ||
            releasedClaim.retry_claimed_at !== null ||
            releasedClaim.retry_claim_expires_at !== null
        ) {
            throw new Error(
                "Retry claim fields were not cleared correctly."
            );
        }

        console.log(
            "PASS: All retry claim fields were cleared."
        );

        console.log(
            "\nSUCCESS: Retry claim renewal tests passed."
        );

    } catch (error) {
        console.error(
            "\nTEST FAILED:",
            error.message
        );

        process.exitCode = 1;

    } finally {
        // Release the claim if the test failed before normal release.
        if (claimToken) {
            try {
                await releaseRetryClaim(
                    messageId,
                    claimToken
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
