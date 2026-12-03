
const {
    retryFailedEmails
} = require("./services/retryProcessor");

const TEST_MESSAGE_ID = "TMS-MOCK-GRAPH-001";

// Simulated database record.
const testEmail = {
    graph_message_id: TEST_MESSAGE_ID,
    subject: "TMS MOCK GRAPH RETRY TEST",
    retry_count: 1
};

// Simulated database state.
const state = {
    retryCount: 1,
    processingStatus: "failed",
    processingError: "Simulated initial processing failure."
};

// Track which operations were executed.
const calls = [];

const dependencies = {
    getFailedEmails: async () => {
        calls.push("getFailedEmails");
        return [testEmail];
    },

    recordProcessingAttempt: async (messageId) => {
        calls.push("recordProcessingAttempt");

        if (messageId !== TEST_MESSAGE_ID) {
            throw new Error("Unexpected message ID.");
        }

        state.retryCount++;
        state.processingStatus = "pending";
        state.processingError = null;
    },

    getEmailById: async () => {
        calls.push("getEmailById");

        // Simulate a Microsoft Graph retrieval failure.
        const error = new Error(
            "Simulated Microsoft Graph HTTP 503 error."
        );

        error.statusCode = 503;

        throw error;
    },

    validateSender: () => {
        calls.push("validateSender");

        return {
            valid: true,
            reason: "Sender authorised."
        };
    },

    updateSenderValidation: async () => {
        calls.push("updateSenderValidation");
    },

    updateProcessingStatus: async (
        messageId,
        status,
        error
    ) => {
        calls.push("updateProcessingStatus");

        if (messageId !== TEST_MESSAGE_ID) {
            throw new Error("Unexpected message ID.");
        }

        state.processingStatus = status;
        state.processingError = error;
    },

    processApprovedEmail: async () => {
        calls.push("processApprovedEmail");

        throw new Error(
            "Ticket processing should not run after Graph retrieval fails."
        );
    }
};

async function runTest() {
    console.log("Starting mocked retry processor test...");

    await retryFailedEmails(
        "MOCK_ACCESS_TOKEN",
        dependencies
    );

    console.log("\nFINAL TEST STATE");
    console.log(state);

    console.log("\nOPERATIONS EXECUTED");
    console.log(calls);

    if (
        state.retryCount !== 2 ||
        state.processingStatus !== "failed" ||
        state.processingError !==
            "Simulated Microsoft Graph HTTP 503 error."
    ) {
        throw new Error(
            "Retry processor failure handling test failed."
        );
    }

    if (
        calls.includes("processApprovedEmail") ||
        calls.includes("validateSender")
    ) {
        throw new Error(
            "Processing continued despite Graph retrieval failure."
        );
    }

    console.log(
        "\nSUCCESS: Graph retrieval failure was handled correctly."
    );
}

runTest().catch(error => {
    console.error("\nTEST FAILED:");
    console.error(error.message);
    process.exitCode = 1;
});
