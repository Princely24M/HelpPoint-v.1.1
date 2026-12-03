
require("dotenv").config();

const pool = require("./database/connection");

const {
    recordProcessingAttempt,
    MAX_RETRY_ATTEMPTS
} = require("./services/emailTrackingService");

const TEST_MESSAGE_ID = "TMS-RETRY-TEST-001";

async function testRetryCounter() {
    try {
        console.log("Starting retry counter test...");

        for (let attempt = 1; attempt <= MAX_RETRY_ATTEMPTS; attempt++) {
            await recordProcessingAttempt(TEST_MESSAGE_ID);

            const [rows] = await pool.execute(
                `SELECT retry_count, processing_status, last_attempt_at
                 FROM email_polling_messages
                 WHERE graph_message_id = ?`,
                [TEST_MESSAGE_ID]
            );

            console.log(`Attempt ${attempt}:`, {
                retryCount: rows[0].retry_count,
                status: rows[0].processing_status,
                lastAttemptAt: rows[0].last_attempt_at
            });

            if (rows[0].retry_count !== attempt) {
                throw new Error(
                    `Expected retry count ${attempt}, received ${rows[0].retry_count}.`
                );
            }
        }

        console.log("\nTesting maximum retry protection...");

        try {
            await recordProcessingAttempt(TEST_MESSAGE_ID);

            throw new Error(
                "Test failed: A sixth attempt was allowed."
            );

        } catch (error) {
            if (
                !error.message.includes(
                    "Maximum retry attempts reached"
                )
            ) {
                throw error;
            }

            console.log("Sixth attempt correctly blocked.");
        }

        const [finalRows] = await pool.execute(
            `SELECT retry_count, processing_status, last_attempt_at
             FROM email_polling_messages
             WHERE graph_message_id = ?`,
            [TEST_MESSAGE_ID]
        );

        console.log("\nFINAL VERIFICATION");
        console.log(finalRows[0]);

        if (finalRows[0].retry_count !== MAX_RETRY_ATTEMPTS) {
            throw new Error("Final retry count is incorrect.");
        }

        console.log(
            "\nSUCCESS: Maximum retry limit is working correctly."
        );

    } finally {
        await pool.end();
    }
}

testRetryCounter().catch(error => {
    console.error("\nRETRY TEST FAILED:");
    console.error(error.message);
    process.exitCode = 1;
});
