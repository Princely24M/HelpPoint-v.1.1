
const {
    getBackgroundAccessToken
} = require("./tokenService");

const {
    getInboxDelta,
    getEmailById
} = require("./graphService");

const trackingService = require("./emailTrackingService");

const {
    validateSender
} = require("./senderValidationService");

const {
    prepareTicketFromEmail
} = require("./emailProcessor");

const {
    createTicketFromEmail
} = require("./emailTicketService");

const {
    retryFailedEmails
} = require("./retryProcessor");

const POLLING_INTERVAL = 30 * 1000;

function createEmailPoller(overrides = {}) {
    const dependencies = {
        getBackgroundAccessToken,
        getInboxDelta,
        getEmailById,

        ...trackingService,

        validateSender,
        prepareTicketFromEmail,
        createTicketFromEmail,
        retryFailedEmails,

        ...overrides
    };

    const requiredFunctions = [
        "getBackgroundAccessToken",
        "getInboxDelta",
        "getEmailById",
        "recordEmail",
        "emailExists",
        "hasTrackedEmails",
        "getSyncState",
        "saveSyncState",
        "updateSyncStatus",
        "resetSyncState",
        "updateSenderValidation",
        "updateClaimedSenderValidation",
        "updateProcessingStatus",
        "updateClaimedProcessingStatus",
        "renewRetryClaim",
        "recordProcessingAttempt",
        "getFailedEmails",
        "claimFailedEmail",
        "releaseRetryClaim",
        "validateSender",
        "prepareTicketFromEmail",
        "createTicketFromEmail",
        "retryFailedEmails"
    ];

    for (const functionName of requiredFunctions) {
        if (typeof dependencies[functionName] !== "function") {
            throw new Error(
                `Missing or invalid email poller dependency: ${functionName}`
            );
        }
    }

    let pollingInterval = null;
    let isPolling = false;

    async function processApprovedEmail(
        email,
        attemptAlreadyRecorded = false,
        retryContext = null
    ) {
        const messageId = email.messageId;
        const isRetry = Boolean(retryContext);

        try {
            if (isRetry) {
                if (
                    !retryContext.claimToken ||
                    typeof retryContext.updateClaimedProcessingStatus !== "function" ||
                    typeof retryContext.assertClaimOwnership !== "function"
                ) {
                    throw new Error("Invalid retry claim context.");
                }

                retryContext.assertClaimOwnership();
            }

            if (!attemptAlreadyRecorded) {
                await dependencies.recordProcessingAttempt(messageId);
            }

            const preparedEmail =
                dependencies.prepareTicketFromEmail(email);

            if (isRetry) {
                retryContext.assertClaimOwnership();

                await retryContext.updateClaimedProcessingStatus(
                    messageId,
                    retryContext.claimToken,
                    "pending",
                    null
                );

                retryContext.assertClaimOwnership();
            }

            const result = await dependencies.createTicketFromEmail(
                preparedEmail,
                isRetry
                    ? {
                        messageId,
                        claimToken: retryContext.claimToken
                    }
                    : null
            );

            if (isRetry) {
                await retryContext.updateClaimedProcessingStatus(
                    messageId,
                    retryContext.claimToken,
                    "ticket_created",
                    null
                );
            } else {
                await dependencies.updateProcessingStatus(
                    messageId,
                    "ticket_created",
                    null
                );
            }

            if (result.duplicate) {
                console.log(
                    "Ticket already exists. Duplicate creation prevented."
                );
            } else {
                console.log("Ticket created successfully.");
                console.log("Ticket number:", result.ticketNumber);
            }

            return result;

        } catch (error) {
            console.error(
                "Ticket creation failed:",
                error.message
            );

            if (isRetry) {
                throw error;
            }

            try {
                await dependencies.updateProcessingStatus(
                    messageId,
                    "failed",
                    error.message
                );
            } catch (databaseError) {
                console.error(
                    "Unable to record processing failure:",
                    databaseError.message
                );
            }

            return {
                success: false,
                error: error.message
            };
        }
    }

    async function checkInbox() {
        if (isPolling) {
            console.log(
                "Previous inbox check is still running."
            );

            return;
        }

        isPolling = true;

        let syncState = null;

        try {
            console.log(
                "\nChecking Outlook inbox using Delta Query..."
            );

            const accessToken =
                await dependencies.getBackgroundAccessToken();

            syncState = await dependencies.getSyncState();

            const hasSavedDeltaLink =
                Boolean(syncState?.delta_link);

            const hasExistingEmails =
                await dependencies.hasTrackedEmails();

            const isInitialSync =
                !hasSavedDeltaLink && !hasExistingEmails;

            const isRecoverySync =
                !hasSavedDeltaLink && hasExistingEmails;

            const isBaselineSync =
                isInitialSync || isRecoverySync;

            if (isBaselineSync) {
                console.log(
                    isInitialSync
                        ? "Starting initial inbox synchronisation..."
                        : "Starting inbox recovery synchronisation..."
                );

                await dependencies.updateSyncStatus("initial_sync");
            }

            const result = await dependencies.getInboxDelta(
                accessToken,
                hasSavedDeltaLink
                    ? syncState.delta_link
                    : null
            );

            const emails = result.emails;

            if (!Array.isArray(emails)) {
                throw new Error(
                    "Microsoft Graph returned an invalid email collection."
                );
            }

            let recordedCount = 0;
            let detectedCount = 0;
            let approvedCount = 0;
            let rejectedCount = 0;
            let createdCount = 0;
            let failedCount = 0;

            for (const email of emails) {
                const exists = await dependencies.emailExists(
                    email.messageId
                );

                if (exists) {
                    continue;
                }

                const detectionStatus = isBaselineSync
                    ? "baseline"
                    : "detected";

                const inserted = await dependencies.recordEmail(
                    email,
                    detectionStatus
                );

                if (!inserted) {
                    continue;
                }

                recordedCount++;

                if (detectionStatus === "baseline") {
                    continue;
                }

                detectedCount++;

                console.log("--------------------------------");
                console.log("New email detected!");
                console.log("Sender:", email.sender);
                console.log("Subject:", email.subject);

                const validation =
                    await dependencies.validateSender(email.sender);

                if (!validation.valid) {
                    rejectedCount++;

                    await dependencies.updateSenderValidation(
                        email.messageId,
                        "rejected"
                    );

                    await dependencies.updateProcessingStatus(
                        email.messageId,
                        "rejected",
                        validation.reason
                    );

                    continue;
                }

                approvedCount++;

                await dependencies.updateSenderValidation(
                    email.messageId,
                    "approved"
                );

                const ticketResult =
                    await processApprovedEmail(email);

                if (ticketResult.success) {
                    createdCount++;
                } else {
                    failedCount++;
                }
            }

            const retrySummary = await dependencies.retryFailedEmails(
                accessToken,
                {
                    getFailedEmails: dependencies.getFailedEmails,
                    claimFailedEmail: dependencies.claimFailedEmail,
                    releaseRetryClaim: dependencies.releaseRetryClaim,
                    renewRetryClaim: dependencies.renewRetryClaim,
                    updateClaimedProcessingStatus:
                        dependencies.updateClaimedProcessingStatus,
                    updateClaimedSenderValidation:
                        dependencies.updateClaimedSenderValidation,
                    getEmailById: dependencies.getEmailById,
                    validateSender: dependencies.validateSender,
                    processApprovedEmail
                }
            );

            await dependencies.saveSyncState(
                result.deltaLink,
                "completed"
            );

            console.log("--------------------------------");
            console.log("EMAIL PROCESSING SUMMARY");
            console.log("New tracking records:", recordedCount);
            console.log("New emails detected:", detectedCount);
            console.log("Approved senders:", approvedCount);
            console.log("Rejected senders:", rejectedCount);
            console.log(
                "Tickets created or already existing:",
                createdCount
            );
            console.log("Ticket creation failures:", failedCount);
            console.log(
                "Retry attempts recorded:",
                retrySummary.attemptsRecorded
            );
            console.log(
                "Successful retries:",
                retrySummary.successfullyProcessed
            );
            console.log(
                "Failed retries:",
                retrySummary.failedRetries
            );
            console.log(
                "Rejected retry senders:",
                retrySummary.rejectedSenders
            );
            console.log(
                "Skipped retry claims:",
                retrySummary.skippedClaims
            );
            console.log(
                "Lost retry claims:",
                retrySummary.lostClaims
            );

            console.log(
                "Delta synchronisation completed."
            );

        } catch (error) {
            console.error(
                "\n========== INBOX POLLING ERROR =========="
            );

            console.error("Error message:", error.message);
            console.error("Error name:", error.name);
            console.error(
                "HTTP status:",
                error.statusCode || "Not available"
            );
            console.error(
                "Microsoft Graph code:",
                error.graphCode || "Not available"
            );
            console.error(error.stack || error);

            if (
                error.statusCode === 410 &&
                syncState?.delta_link
            ) {
                console.log(
                    "The saved Delta Link has expired or is invalid."
                );

                try {
                    await dependencies.resetSyncState();

                    console.log(
                        "Recovery scheduled for the next polling cycle."
                    );

                } catch (resetError) {
                    console.error(
                        "Unable to reset Delta Link:",
                        resetError.message
                    );
                }

            } else {
                try {
                    await dependencies.updateSyncStatus("failed");
                } catch (databaseError) {
                    console.error(
                        "Unable to update synchronisation status:",
                        databaseError.message
                    );
                }
            }

        } finally {
            isPolling = false;
        }
    }

    function startEmailPolling() {
        if (pollingInterval) {
            console.log(
                "Email polling is already running."
            );

            return;
        }

        console.log("Starting automatic email polling...");
        console.log("Polling interval: 30 seconds.");

        checkInbox();

        pollingInterval = setInterval(
            checkInbox,
            POLLING_INTERVAL
        );
    }

    function stopEmailPolling() {
        if (pollingInterval) {
            clearInterval(pollingInterval);
            pollingInterval = null;

            console.log("Email polling stopped.");
        }
    }

    return {
        startEmailPolling,
        stopEmailPolling,
        checkInbox,
        processApprovedEmail
    };
}

// Production instance.
const productionPoller = createEmailPoller();

module.exports = {
    createEmailPoller,
    ...productionPoller
};
