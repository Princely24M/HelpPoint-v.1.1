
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

const {
    processApprovedEmail
} = require("./services/emailPoller");


function waitForMessage(expectedCommand) {
    return new Promise(resolve => {
        process.on("message", function handler(message) {
            if (message.command === expectedCommand) {
                process.removeListener("message", handler);
                resolve(message);
            }
        });
    });
}


async function runWorker() {
    process.send({
        type: "ready",
        worker: process.pid
    });

    const startMessage = await waitForMessage("start");
    const testMessageId = startMessage.messageId;

    let workerClaimToken = null;
    let ticketProcessingCalls = 0;
    let ticketResult = null;

    try {
        const summary = await retryFailedEmails(
            "MOCK_ACCESS_TOKEN",
            {
                getFailedEmails: async () => {
                    // Use the real MySQL eligibility query.
                    const emails = await getFailedEmails();

                    // Restrict this worker to the test email.
                    const matchingEmails = emails.filter(
                        email =>
                            email.graph_message_id === testMessageId
                    );

                    process.send({
                        type: "eligible",
                        worker: process.pid,
                        eligibleCount: matchingEmails.length
                    });

                    // Wait until both workers have discovered
                    // the same email before competing for the claim.
                    await waitForMessage("continue");

                    return matchingEmails;
                },

                claimFailedEmail: async messageId => {
                    const token = await claimFailedEmail(messageId);

                    if (token) {
                        workerClaimToken = token;

                        process.send({
                            type: "claim",
                            worker: process.pid,
                            claimToken: token
                        });
                    }

                    return token;
                },

                releaseRetryClaim,

                renewRetryClaim,

                updateClaimedProcessingStatus,

                updateClaimedSenderValidation,

                // Mock only Microsoft Graph email retrieval.
                getEmailById: async (accessToken, messageId) => {
                    return {
                        messageId,
                        sender: "test@capaciti.org.za",
                        senderName: "TMS Concurrent Test",
                        subject: "Concurrent Full Retry Ticket Test",
                        body: "This is a test email for concurrent retry ticket creation.",
                        bodyType: "text",
                        receivedDateTime: new Date().toISOString()
                    };
                },

                // Mock sender validation.
                validateSender: async sender => {
                    return {
                        valid: true,
                        reason: "Test sender approved."
                    };
                },

                // Call the REAL ticket-processing function.
                processApprovedEmail: async (
                    email,
                    attemptAlreadyRecorded,
                    retryContext
                ) => {
                    ticketProcessingCalls++;

                    process.send({
                        type: "ticket-processing",
                        worker: process.pid,
                        messageId: email.messageId
                    });

                    ticketResult = await processApprovedEmail(
                        email,
                        attemptAlreadyRecorded,
                        retryContext
                    );

                    return ticketResult;
                }
            }
        );

        process.send({
            type: "result",
            worker: process.pid,
            summary,
            ticketProcessingCalls,
            ticketResult,
            claimToken: workerClaimToken
        });

    } catch (error) {
        process.send({
            type: "error",
            worker: process.pid,
            error: error.message
        });

    } finally {
        await pool.end();

        if (process.connected) {
            process.disconnect();
        }
    }
}


runWorker().catch(async error => {
    console.error("Worker startup failed:", error);

    try {
        await pool.end();
    } finally {
        process.exitCode = 1;

        if (process.connected) {
            process.disconnect();
        }
    }
});
