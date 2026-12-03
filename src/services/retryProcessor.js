
async function retryFailedEmails(accessToken, dependencies) {
    const requiredFunctions = [
        "getFailedEmails",
        "claimFailedEmail",
        "releaseRetryClaim",
        "renewRetryClaim",
        "updateClaimedProcessingStatus",
        "updateClaimedSenderValidation",
        "getEmailById",
        "validateSender",
        "processApprovedEmail"
    ];

    if (!dependencies || typeof dependencies !== "object") {
        throw new Error(
            "Retry processor dependencies are required."
        );
    }

    for (const functionName of requiredFunctions) {
        if (typeof dependencies[functionName] !== "function") {
            throw new Error(
                `Missing or invalid retry dependency: ${functionName}`
            );
        }
    }

    const {
        getFailedEmails,
        claimFailedEmail,
        releaseRetryClaim,
        renewRetryClaim,
        updateClaimedProcessingStatus,
        updateClaimedSenderValidation,
        getEmailById,
        validateSender,
        processApprovedEmail
    } = dependencies;

    // Defaults to 60 seconds. Tests can supply a shorter interval.
    const CLAIM_RENEWAL_INTERVAL =
        Number(dependencies.claimRenewalIntervalMs ?? 60 * 1000);

    if (
        !Number.isFinite(CLAIM_RENEWAL_INTERVAL) ||
        CLAIM_RENEWAL_INTERVAL <= 0
    ) {
        throw new Error(
            "Claim renewal interval must be a positive number."
        );
    }

    const summary = {
        eligibleEmails: 0,
        attemptsRecorded: 0,
        successfullyProcessed: 0,
        failedRetries: 0,
        rejectedSenders: 0,
        skippedClaims: 0,
        lostClaims: 0
    };

    console.log("\nChecking for emails requiring retries...");

    const failedEmails = await getFailedEmails();

    if (!Array.isArray(failedEmails)) {
        throw new Error(
            "Failed email retrieval returned an invalid result."
        );
    }

    summary.eligibleEmails = failedEmails.length;

    if (failedEmails.length === 0) {
        console.log("No emails are currently eligible for retry.");
        return summary;
    }

    console.log(
        `Found ${failedEmails.length} email(s) eligible for retry.`
    );

    for (const trackedEmail of failedEmails) {
        const messageId = trackedEmail.graph_message_id;

        let claimToken = null;
        let renewalInterval = null;
        let renewalInProgress = false;
        let ownershipLost = false;
        let attemptRecorded = false;

        function assertClaimOwnership() {
            if (ownershipLost) {
                throw new Error(
                    "Retry claim ownership was lost. Processing stopped."
                );
            }
        }

        try {
            if (!messageId) {
                throw new Error(
                    "Tracked email is missing its Graph message ID."
                );
            }

            console.log("--------------------------------");
            console.log("Retrying email:", trackedEmail.subject);

            claimToken = await claimFailedEmail(messageId);

            if (!claimToken) {
                summary.skippedClaims++;

                console.log(
                    "Email skipped. Another worker owns the retry claim."
                );

                continue;
            }

            attemptRecorded = true;
            summary.attemptsRecorded++;

            console.log("Retry claim acquired successfully.");

            renewalInterval = setInterval(async () => {
                if (renewalInProgress || ownershipLost) {
                    return;
                }

                renewalInProgress = true;

                try {
                    await renewRetryClaim(
                        messageId,
                        claimToken
                    );

                    console.log(
                        "Retry claim renewed successfully."
                    );

                } catch (error) {
                    ownershipLost = true;

                    console.error(
                        "Retry claim renewal failed:",
                        error.message
                    );

                } finally {
                    renewalInProgress = false;
                }
            }, CLAIM_RENEWAL_INTERVAL);

            const email = await getEmailById(
                accessToken,
                messageId
            );

            assertClaimOwnership();

            if (!email || email.messageId !== messageId) {
                throw new Error(
                    "Retrieved email does not match the tracked message."
                );
            }

            const validation = await validateSender(email.sender);

            assertClaimOwnership();

            if (!validation || !validation.valid) {
                await updateClaimedProcessingStatus(
                    messageId,
                    claimToken,
                    "rejected",
                    validation?.reason || "Sender validation failed."
                );

                assertClaimOwnership();

                await updateClaimedSenderValidation(
                    messageId,
                    claimToken,
                    "rejected"
                );

                summary.rejectedSenders++;

                console.log(
                    "Retry stopped. Sender is not authorised."
                );

                continue;
            }

            await updateClaimedSenderValidation(
                messageId,
                claimToken,
                "approved"
            );

            assertClaimOwnership();

            console.log(
                "Sender validation: APPROVED"
            );

            const result = await processApprovedEmail(
                email,
                true,
                {
                    claimToken,
                    updateClaimedProcessingStatus,
                    assertClaimOwnership
                }
            );

            assertClaimOwnership();

            if (result?.success) {
                summary.successfullyProcessed++;

                console.log(
                    "Retry processing completed successfully."
                );

            } else {
                summary.failedRetries++;

                await updateClaimedProcessingStatus(
                    messageId,
                    claimToken,
                    "failed",
                    result?.error ||
                    "Ticket processing was unsuccessful."
                );

                console.log(
                    "Retry processing was unsuccessful."
                );
            }

        } catch (error) {
            console.error(
                "Retry failed:",
                error.message
            );

            if (attemptRecorded) {
                if (ownershipLost) {
                    summary.lostClaims++;

                    console.warn(
                        "This worker no longer owns the retry claim. It will not update the email status."
                    );

                } else {
                    summary.failedRetries++;

                    try {
                        await updateClaimedProcessingStatus(
                            messageId,
                            claimToken,
                            "failed",
                            error.message
                        );

                    } catch (databaseError) {
                        console.error(
                            "Unable to update retry status:",
                            databaseError.message
                        );
                    }
                }
            }

        } finally {
            if (renewalInterval) {
                clearInterval(renewalInterval);
            }

            while (renewalInProgress) {
                await new Promise(resolve => setTimeout(resolve, 100));
            }

            if (claimToken) {
                try {
                    const released = await releaseRetryClaim(
                        messageId,
                        claimToken
                    );

                    if (released) {
                        console.log(
                            "Retry claim released successfully."
                        );
                    } else {
                        console.warn(
                            "Retry claim was not released. It may have expired or changed ownership."
                        );
                    }

                } catch (releaseError) {
                    console.error(
                        "Unable to release retry claim:",
                        releaseError.message
                    );
                }
            }
        }
    }

    console.log("\nRETRY PROCESSING SUMMARY");
    console.log("Eligible emails:", summary.eligibleEmails);
    console.log("Attempts recorded:", summary.attemptsRecorded);
    console.log("Successfully processed:", summary.successfullyProcessed);
    console.log("Failed retries:", summary.failedRetries);
    console.log("Rejected senders:", summary.rejectedSenders);
    console.log("Skipped claims:", summary.skippedClaims);
    console.log("Lost claims:", summary.lostClaims);

    return summary;
}

module.exports = {
    retryFailedEmails
};
