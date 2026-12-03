
require("dotenv").config();

const pool = require("./database/connection");

const {
    getFailedEmails,
    recordProcessingAttempt,
    updateProcessingStatus
} = require("./services/emailTrackingService");

const TEST_MESSAGE_ID = "TMS-RETRY-WORKFLOW-001";

async function testRetryWorkflow() {
    try {
        console.log("Starting retry workflow test...");

        // 1. Find eligible failed emails.
        const failedEmails = await getFailedEmails();

        const testEmail = failedEmails.find(
            email => email.graph_message_id === TEST_MESSAGE_ID
        );

        if (!testEmail) {
            throw new Error(
                "Test email is not eligible for retry."
            );
        }

        console.log("Test email is eligible for retry.");

        // 2. Record the next attempt.
        await recordProcessingAttempt(TEST_MESSAGE_ID);

        let [rows] = await pool.execute(
            `SELECT retry_count, processing_status
             FROM email_polling_messages
             WHERE graph_message_id = ?`,
            [TEST_MESSAGE_ID]
        );

        console.log("After recording retry:", rows[0]);

        if (rows[0].retry_count !== 2) {
            throw new Error("Retry counter did not increase to 2.");
        }

        // 3. Simulate another processing failure.
        await updateProcessingStatus(
            TEST_MESSAGE_ID,
            "failed",
            "Simulated second processing failure."
        );

        console.log("Simulated failure recorded.");

        // 4. Simulate the cooldown having elapsed.
        await pool.execute(
            `UPDATE email_polling_messages
             SET last_attempt_at =
                 DATE_SUB(UTC_TIMESTAMP(), INTERVAL 1 MINUTE)
             WHERE graph_message_id = ?`,
            [TEST_MESSAGE_ID]
        );

        // 5. Confirm that the email becomes eligible again.
        const eligibleAgain = await getFailedEmails();

        const retryEmail = eligibleAgain.find(
            email => email.graph_message_id === TEST_MESSAGE_ID
        );

        if (!retryEmail) {
            throw new Error(
                "Email did not become eligible after cooldown."
            );
        }

        console.log("Email is eligible for another retry.");

        // 6. Record another attempt.
        await recordProcessingAttempt(TEST_MESSAGE_ID);

        // 7. Simulate successful processing.
        await updateProcessingStatus(
            TEST_MESSAGE_ID,
            "ticket_created",
            null
        );

        // 8. Verify final state.
        [rows] = await pool.execute(
            `SELECT retry_count, processing_status, processing_error
             FROM email_polling_messages
             WHERE graph_message_id = ?`,
            [TEST_MESSAGE_ID]
        );

        console.log("\nFINAL VERIFICATION");
        console.log(rows[0]);

        if (
            rows[0].retry_count !== 3 ||
            rows[0].processing_status !== "ticket_created" ||
            rows[0].processing_error !== null
        ) {
            throw new Error(
                "Final retry workflow verification failed."
            );
        }

        console.log(
            "\nSUCCESS: Retry state transitions passed."
        );

    } finally {
        await pool.end();
    }
}

testRetryWorkflow().catch(error => {
    console.error("\nRETRY WORKFLOW TEST FAILED:");
    console.error(error.message);
    process.exitCode = 1;
});
