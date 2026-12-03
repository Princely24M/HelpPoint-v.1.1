
require("dotenv").config();

const pool = require("./database/connection");

const {
    getFailedEmails,
    claimFailedEmail,
    releaseRetryClaim
} = require("./services/emailTrackingService");

const {
    retryFailedEmails
} = require("./services/retryProcessor");


async function insertTestEmail(messageId) {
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
            ?, ?, ?,
            UTC_TIMESTAMP(),
            'detected',
            'approved',
            'failed',
            5,
            DATE_SUB(UTC_TIMESTAMP(), INTERVAL 1 HOUR),
            NULL,
            NULL,
            NULL
        )`,
        [
            messageId,
            "test@capaciti.org.za",
            "Maximum Retry Limit Test"
        ]
    );
}


async function getTestEmail(messageId) {
    const emails = await getFailedEmails();

    return emails.filter(
        email => email.graph_message_id === messageId
    );
}


async function verifyDatabaseRecord(messageId) {
    const [rows] = await pool.execute(
        `SELECT
            graph_message_id,
            retry_count,
            sender_validation_status,
            processing_status,
            processing_error,
            retry_claim_token,
            retry_claimed_at,
            retry_claim_expires_at
         FROM email_polling_messages
         WHERE graph_message_id = ?`,
        [messageId]
    );

    return rows[0] || null;
}


async function testRetryLimit() {
    console.log("\n================================");
    console.log("TEST: Maximum retry limit");
    console.log("================================");

    const messageId =
        `TMS-RETRY-LIMIT-${Date.now()}`;

    let recordCreated = false;

    try {
        await insertTestEmail(messageId);

        recordCreated = true;

        console.log(
            "Test email inserted with retry_count = 5."
        );


        // TEST 1: Check retry selection.
        console.log("\nTEST 1: Retry selection protection");

        const eligibleEmails =
            await getTestEmail(messageId);

        if (eligibleEmails.length !== 0) {
            throw new Error(
                "Email with five attempts was incorrectly selected for retry."
            );
        }

        console.log(
            "PASS: Email with five attempts was excluded from retry selection."
        );


        // TEST 2: Check direct claim protection.
        console.log("\nTEST 2: Direct retry claim protection");

        const claimToken =
            await claimFailedEmail(messageId);

        if (claimToken !== null) {
            await releaseRetryClaim(
                messageId,
                claimToken
            );

            throw new Error(
                "Email with five attempts incorrectly received a retry claim."
            );
        }

        console.log(
            "PASS: MySQL rejected the sixth retry claim."
        );


        // TEST 3: Check the complete retry processor.
        console.log("\nTEST 3: Retry processor protection");

        let graphCalled = false;
        let validationCalled = false;
        let ticketProcessingCalled = false;

        const summary = await retryFailedEmails(
            "SIMULATED_ACCESS_TOKEN",
            {
                getFailedEmails: () =>
                    getTestEmail(messageId),

                claimFailedEmail,

                releaseRetryClaim,

                renewRetryClaim: async () => true,

                updateClaimedProcessingStatus: async () => {
                    throw new Error(
                        "Processing status should not be updated."
                    );
                },

                updateClaimedSenderValidation: async () => {
                    throw new Error(
                        "Sender validation should not run."
                    );
                },

                getEmailById: async () => {
                    graphCalled = true;

                    throw new Error(
                        "Microsoft Graph should not be called."
                    );
                },

                validateSender: () => {
                    validationCalled = true;

                    return {
                        valid: true,
                        reason: "Test sender approved."
                    };
                },

                processApprovedEmail: async () => {
                    ticketProcessingCalled = true;

                    throw new Error(
                        "Ticket processing should not run."
                    );
                }
            }
        );

        if (
            graphCalled ||
            validationCalled ||
            ticketProcessingCalled
        ) {
            throw new Error(
                "Retry processor attempted to process an exhausted email."
            );
        }

        if (
            summary.attemptsRecorded !== 0 ||
            summary.successfullyProcessed !== 0 ||
            summary.failedRetries !== 0
        ) {
            throw new Error(
                "Retry processor recorded an unexpected attempt."
            );
        }

        console.log(
            "PASS: Retry processor did not process the exhausted email."
        );


        // TEST 4: Verify final database state.
        console.log("\nTEST 4: Final database verification");

        const record =
            await verifyDatabaseRecord(messageId);

        console.log(record);

        if (
            !record ||
            Number(record.retry_count) !== 5 ||
            record.sender_validation_status !== "approved" ||
            record.processing_status !== "failed" ||
            record.retry_claim_token !== null ||
            record.retry_claimed_at !== null ||
            record.retry_claim_expires_at !== null
        ) {
            throw new Error(
                "Maximum retry limit database verification failed."
            );
        }

        console.log(
            "PASS: Retry count remains at five."
        );

        console.log(
            "PASS: Email remains failed without an active claim."
        );

        console.log(
            "SUCCESS: Maximum retry limit test passed."
        );

    } finally {
        if (recordCreated) {
            await pool.execute(
                `DELETE FROM email_polling_messages
                 WHERE graph_message_id = ?`,
                [messageId]
            );

            console.log(
                "Retry limit test record cleaned up."
            );
        }
    }
}


async function runTests() {
    console.log("Starting maximum retry limit test...");

    try {
        await testRetryLimit();

        console.log("\n================================");
        console.log("ALL RETRY LIMIT TESTS PASSED");
        console.log("================================");

    } catch (error) {
        console.error(
            "\nRETRY LIMIT TEST FAILED:",
            error.message
        );

        process.exitCode = 1;

    } finally {
        await pool.end();
    }
}

runTests();
