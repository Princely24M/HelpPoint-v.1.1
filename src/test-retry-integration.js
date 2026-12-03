
require("dotenv").config();

const pool = require("./database/connection");

const {
    getFailedEmails,
    claimFailedEmail,
    releaseRetryClaim,
    renewRetryClaim,
    updateClaimedProcessingStatus,
    updateClaimedSenderValidation
} = require("./services/emailTrackingService");

const {
    retryFailedEmails
} = require("./services/retryProcessor");


async function insertTestEmail(messageId, subject) {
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
            subject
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


// TEST 1: Successful retry.
async function testSuccessfulRetry() {
    console.log("\n================================");
    console.log("TEST 1: Successful retry workflow");
    console.log("================================");

    const messageId =
        `TMS-RETRY-SUCCESS-${Date.now()}`;

    let recordCreated = false;

    try {
        await insertTestEmail(
            messageId,
            "Successful Retry Integration Test"
        );

        recordCreated = true;

        console.log("Test email inserted.");

        const summary = await retryFailedEmails(
            "SIMULATED_ACCESS_TOKEN",
            {
                getFailedEmails: () =>
                    getTestEmail(messageId),

                claimFailedEmail,
                releaseRetryClaim,
                renewRetryClaim,
                updateClaimedProcessingStatus,
                updateClaimedSenderValidation,

                getEmailById: async (accessToken, id) => {
                    console.log(
                        "Mock Graph: Returning approved test email."
                    );

                    return {
                        messageId: id,
                        sender: "test@capaciti.org.za",
                        senderName: "Test Employee",
                        subject: "Successful Retry Integration Test",
                        body: "This is a simulated support request.",
                        bodyType: "text",
                        receivedDateTime: new Date().toISOString(),
                        isRead: false
                    };
                },

                validateSender: (sender) => {
                    console.log(
                        "Mock sender validation:",
                        sender
                    );

                    return {
                        valid: true,
                        reason: "Test sender approved."
                    };
                },

                processApprovedEmail: async (
                    email,
                    attemptAlreadyRecorded,
                    retryContext
                ) => {
                    console.log(
                        "Mock ticket processing reached."
                    );

                    if (!attemptAlreadyRecorded) {
                        throw new Error(
                            "Retry attempt was not recorded correctly."
                        );
                    }

                    retryContext.assertClaimOwnership();

                    await retryContext.updateClaimedProcessingStatus(
                        email.messageId,
                        retryContext.claimToken,
                        "ticket_created",
                        null
                    );

                    return {
                        success: true,
                        duplicate: false,
                        ticketId: 999,
                        ticketNumber: "TKT-TEST-999"
                    };
                }
            }
        );

        const record = await verifyDatabaseRecord(messageId);

        console.log("\nSUCCESSFUL RETRY DATABASE VERIFICATION");
        console.log(record);

        if (
            !record ||
            Number(record.retry_count) !== 2 ||
            record.sender_validation_status !== "approved" ||
            record.processing_status !== "ticket_created" ||
            record.processing_error !== null ||
            record.retry_claim_token !== null ||
            record.retry_claimed_at !== null ||
            record.retry_claim_expires_at !== null
        ) {
            throw new Error(
                "Successful retry database verification failed."
            );
        }

        if (
            summary.attemptsRecorded !== 1 ||
            summary.successfullyProcessed !== 1 ||
            summary.failedRetries !== 0
        ) {
            throw new Error(
                "Successful retry summary verification failed."
            );
        }

        console.log(
            "PASS: Successful retry completed and claim was released."
        );

        console.log(
            "PASS: MySQL contains the expected final processing state."
        );

        console.log(
            "SUCCESS: Successful retry integration test passed."
        );

    } finally {
        if (recordCreated) {
            await pool.execute(
                `DELETE FROM email_polling_messages
                 WHERE graph_message_id = ?`,
                [messageId]
            );

            console.log(
                "Successful retry test record cleaned up."
            );
        }
    }
}


// TEST 2: Microsoft Graph retrieval failure.
async function testFailedRetry() {
    console.log("\n================================");
    console.log("TEST 2: Failed retry workflow");
    console.log("================================");

    const messageId =
        `TMS-RETRY-FAILURE-${Date.now()}`;

    let recordCreated = false;

    try {
        await insertTestEmail(
            messageId,
            "Failed Retry Integration Test"
        );

        recordCreated = true;

        console.log("Test email inserted.");

        const summary = await retryFailedEmails(
            "SIMULATED_ACCESS_TOKEN",
            {
                getFailedEmails: () =>
                    getTestEmail(messageId),

                claimFailedEmail,
                releaseRetryClaim,
                renewRetryClaim,
                updateClaimedProcessingStatus,
                updateClaimedSenderValidation,

                getEmailById: async () => {
                    console.log(
                        "Mock Graph: Simulating HTTP 503 error."
                    );

                    const error = new Error(
                        "Simulated Microsoft Graph HTTP 503 error."
                    );

                    error.statusCode = 503;

                    throw error;
                },

                validateSender: () => ({
                    valid: true,
                    reason: "Test sender approved."
                }),

                processApprovedEmail: async () => {
                    throw new Error(
                        "Ticket processing should not run after Graph retrieval fails."
                    );
                }
            }
        );

        const record = await verifyDatabaseRecord(messageId);

        console.log("\nFAILED RETRY DATABASE VERIFICATION");
        console.log(record);

        if (
            !record ||
            Number(record.retry_count) !== 2 ||
            record.processing_status !== "failed" ||
            record.processing_error !==
                "Simulated Microsoft Graph HTTP 503 error." ||
            record.retry_claim_token !== null ||
            record.retry_claimed_at !== null ||
            record.retry_claim_expires_at !== null
        ) {
            throw new Error(
                "Failed retry database verification failed."
            );
        }

        if (
            summary.attemptsRecorded !== 1 ||
            summary.successfullyProcessed !== 0 ||
            summary.failedRetries !== 1
        ) {
            throw new Error(
                "Failed retry summary verification failed."
            );
        }

        console.log(
            "PASS: Graph failure was recorded correctly."
        );

        console.log(
            "PASS: Retry claim was released after failure."
        );

        console.log(
            "SUCCESS: Failed retry integration test passed."
        );

    } finally {
        if (recordCreated) {
            await pool.execute(
                `DELETE FROM email_polling_messages
                 WHERE graph_message_id = ?`,
                [messageId]
            );

            console.log(
                "Failed retry test record cleaned up."
            );
        }
    }
}


// TEST 3: Rejected sender retry.
async function testRejectedSenderRetry() {
    console.log("\n================================");
    console.log("TEST 3: Rejected sender retry");
    console.log("================================");

    const messageId =
        `TMS-RETRY-REJECTED-${Date.now()}`;

    let recordCreated = false;

    try {
        await insertTestEmail(
            messageId,
            "Rejected Sender Integration Test"
        );

        recordCreated = true;

        console.log("Test email inserted.");

        const summary = await retryFailedEmails(
            "SIMULATED_ACCESS_TOKEN",
            {
                getFailedEmails: () =>
                    getTestEmail(messageId),

                claimFailedEmail,
                releaseRetryClaim,
                renewRetryClaim,
                updateClaimedProcessingStatus,
                updateClaimedSenderValidation,

                getEmailById: async (accessToken, id) => {
                    console.log(
                        "Mock Graph: Returning unauthorised test email."
                    );

                    return {
                        messageId: id,
                        sender: "unauthorised@example.com",
                        senderName: "Unauthorised Sender",
                        subject: "Rejected Sender Integration Test",
                        body: "This email should not create a ticket.",
                        bodyType: "text",
                        receivedDateTime: new Date().toISOString(),
                        isRead: false
                    };
                },

                validateSender: (sender) => {
                    console.log(
                        "Mock sender validation:",
                        sender
                    );

                    return {
                        valid: false,
                        reason: "Sender is not authorised."
                    };
                },

                processApprovedEmail: async () => {
                    throw new Error(
                        "Ticket processing must not run for a rejected sender."
                    );
                }
            }
        );

        const record = await verifyDatabaseRecord(messageId);

        console.log("\nREJECTED SENDER DATABASE VERIFICATION");
        console.log(record);

        if (
            !record ||
            Number(record.retry_count) !== 2 ||
            record.sender_validation_status !== "rejected" ||
            record.processing_status !== "rejected" ||
            record.processing_error !== "Sender is not authorised." ||
            record.retry_claim_token !== null ||
            record.retry_claimed_at !== null ||
            record.retry_claim_expires_at !== null
        ) {
            throw new Error(
                "Rejected sender database verification failed."
            );
        }

        if (
            summary.attemptsRecorded !== 1 ||
            summary.successfullyProcessed !== 0 ||
            summary.failedRetries !== 0 ||
            summary.rejectedSenders !== 1
        ) {
            throw new Error(
                "Rejected sender retry summary verification failed."
            );
        }

        console.log(
            "PASS: Unauthorised sender was rejected."
        );

        console.log(
            "PASS: Sender validation status is rejected."
        );

        console.log(
            "PASS: Ticket processing was not executed."
        );

        console.log(
            "PASS: Retry claim was released."
        );

        console.log(
            "SUCCESS: Rejected sender integration test passed."
        );

    } finally {
        if (recordCreated) {
            await pool.execute(
                `DELETE FROM email_polling_messages
                 WHERE graph_message_id = ?`,
                [messageId]
            );

            console.log(
                "Rejected sender test record cleaned up."
            );
        }
    }
}


// Run all integration tests.
async function runTests() {
    console.log("Starting complete retry integration tests...");

    try {
        await testSuccessfulRetry();

        await testFailedRetry();

        await testRejectedSenderRetry();

        console.log("\n================================");
        console.log("ALL RETRY INTEGRATION TESTS PASSED");
        console.log("================================");

    } catch (error) {
        console.error(
            "\nINTEGRATION TEST FAILED:",
            error.message
        );

        process.exitCode = 1;

    } finally {
        await pool.end();
    }
}

runTests();
