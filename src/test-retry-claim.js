
require("dotenv").config();

const crypto = require("crypto");

const pool = require("./database/connection");

const {
    claimFailedEmail,
    releaseRetryClaim
} = require("./services/emailTrackingService");

async function testRetryClaim() {
    const testMessageId = `TMS-CLAIM-TEST-${crypto.randomUUID()}`;

    try {
        console.log("Starting atomic retry claim test...");

        // Insert a controlled failed email.
        await pool.execute(
            `INSERT INTO email_polling_messages (
                graph_message_id,
                sender_email,
                subject,
                detection_status,
                sender_validation_status,
                processing_status,
                retry_count,
                last_attempt_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, DATE_SUB(UTC_TIMESTAMP(), INTERVAL 1 MINUTE))`,
            [
                testMessageId,
                "test@capaciti.org.za",
                "TMS Atomic Claim Test",
                "detected",
                "approved",
                "failed",
                1
            ]
        );

        console.log("Test record inserted.");

        // Simulate two workers attempting to claim the same email.
        console.log("Simulating two simultaneous workers...");

        const results = await Promise.all([
            claimFailedEmail(testMessageId),
            claimFailedEmail(testMessageId)
        ]);

        const successfulClaims = results.filter(Boolean);

        console.log(
            "Successful claims:",
            successfulClaims.length
        );

        // Exactly one worker must acquire the claim.
        if (successfulClaims.length !== 1) {
            throw new Error(
                `Expected exactly one successful claim, received ${successfulClaims.length}.`
            );
        }

        console.log("Exactly one worker acquired the claim.");

        // Verify the MySQL record.
        const [rows] = await pool.execute(
            `SELECT
                retry_count,
                processing_status,
                retry_claim_token,
                retry_claim_expires_at
             FROM email_polling_messages
             WHERE graph_message_id = ?`,
            [testMessageId]
        );

        const record = rows[0];

        console.log("\nMYSQL VERIFICATION");
        console.log(record);

        if (
            record.retry_count !== 2 ||
            record.processing_status !== "pending" ||
            !record.retry_claim_token ||
            !record.retry_claim_expires_at
        ) {
            throw new Error(
                "MySQL retry claim verification failed."
            );
        }

        console.log(
            "Retry count incremented exactly once."
        );

        // Release the successful worker's claim.
        const released = await releaseRetryClaim(
            testMessageId,
            successfulClaims[0]
        );

        if (!released) {
            throw new Error(
                "The retry claim could not be released."
            );
        }

        console.log("Retry claim released successfully.");

        // Verify that claim information was cleared.
        const [finalRows] = await pool.execute(
            `SELECT
                retry_claim_token,
                retry_claimed_at,
                retry_claim_expires_at
             FROM email_polling_messages
             WHERE graph_message_id = ?`,
            [testMessageId]
        );

        const finalRecord = finalRows[0];

        if (
            finalRecord.retry_claim_token !== null ||
            finalRecord.retry_claimed_at !== null ||
            finalRecord.retry_claim_expires_at !== null
        ) {
            throw new Error(
                "Retry claim fields were not cleared."
            );
        }

        console.log(
            "\nSUCCESS: Atomic retry claim test passed."
        );

    } catch (error) {
        console.error(
            "\nATOMIC CLAIM TEST FAILED:",
            error.message
        );

        process.exitCode = 1;

    } finally {
        // Remove the test record.
        try {
            await pool.execute(
                `DELETE FROM email_polling_messages
                 WHERE graph_message_id = ?`,
                [testMessageId]
            );

            console.log("Test record cleaned up.");

        } catch (cleanupError) {
            console.error(
                "Test cleanup failed:",
                cleanupError.message
            );

            process.exitCode = 1;
        }

        await pool.end();
    }
}

testRetryClaim();
