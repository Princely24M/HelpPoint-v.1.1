
require("dotenv").config();

const assert = require("assert");
const pool = require("./database/connection");

const {
    retryFailedEmails
} = require("./services/retryProcessor");

const {
    getFailedEmails,
    claimFailedEmail,
    releaseRetryClaim,
    renewRetryClaim,
    updateClaimedProcessingStatus,
    updateClaimedSenderValidation
} = require("./services/emailTrackingService");

const TEST_MESSAGE_ID =
    `TMS-RETRY-RENEWAL-LOSS-${Date.now()}`;

let workerBClaimToken = null;
let testRecordInserted = false;

async function insertTestEmail() {
    await pool.execute(
        `INSERT INTO email_polling_messages (
            graph_message_id,
            sender_email,
            subject,
            received_at,
            detection_status,
            sender_validation_status,
            processing_status,
            processing_error,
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
            NULL,
            1,
            DATE_SUB(UTC_TIMESTAMP(), INTERVAL 31 SECOND),
            NULL,
            NULL,
            NULL
        )`,
        [
            TEST_MESSAGE_ID,
            "test@capaciti.org.za",
            "Retry Renewal Loss Test"
        ]
    );

    testRecordInserted = true;
    console.log("Test email inserted.");
}

async function getTestRecord() {
    const [rows] = await pool.execute(
        `SELECT
            graph_message_id,
            retry_count,
            sender_validation_status,
            processing_status,
            processing_error,
            retry_claim_token,
            retry_claimed_at,
            retry_claim_expires_at,
            (
                retry_claim_expires_at > UTC_TIMESTAMP()
            ) AS claim_is_active
        FROM email_polling_messages
        WHERE graph_message_id = ?`,
        [TEST_MESSAGE_ID]
    );

    assert.strictEqual(
        rows.length,
        1,
        "Expected to find exactly one test record."
    );

    return rows[0];
}

async function testRetryRenewalLoss() {
    console.log("\n================================");
    console.log("TEST: Retry claim renewal loss");
    console.log("================================");

    await insertTestEmail();

    let renewalAttempts = 0;
    let senderValidationCalls = 0;
    let ticketProcessingCalls = 0;

    let signalRenewalFinished;

    const renewalFinished = new Promise(resolve => {
        signalRenewalFinished = resolve;
    });

    async function simulateWorkerATokenRenewal(
        messageId,
        workerAToken
    ) {
        renewalAttempts++;

        console.log(
            "\nWorker A attempts to renew its claim."
        );

        try {
            // Simulate Worker A's claim expiring.
            // Age last_attempt_at as well so Worker B
            // is not blocked by the 30-second cooldown.
            const [result] = await pool.execute(
                `UPDATE email_polling_messages
                 SET
                    retry_claim_expires_at =
                        DATE_SUB(UTC_TIMESTAMP(), INTERVAL 1 SECOND),
                    last_attempt_at =
                        DATE_SUB(UTC_TIMESTAMP(), INTERVAL 31 SECOND)
                 WHERE
                    graph_message_id = ?
                    AND retry_claim_token = ?`,
                [messageId, workerAToken]
            );

            assert.strictEqual(
                result.affectedRows,
                1,
                "Could not expire Worker A's claim."
            );

            console.log(
                "Worker A's claim has expired."
            );

            // Worker B takes over using the real
            // database claim function.
            workerBClaimToken = await claimFailedEmail(
                messageId
            );

            assert.ok(
                workerBClaimToken,
                "Worker B failed to acquire the expired claim."
            );

            assert.notStrictEqual(
                workerBClaimToken,
                workerAToken,
                "Worker B must receive a different claim token."
            );

            console.log(
                "Worker B successfully acquired the claim."
            );

            // Attempt renewal with Worker A's stale token.
            // The real service should reject this renewal.
            await renewRetryClaim(
                messageId,
                workerAToken
            );

            // If the service returns without throwing,
            // force the renewal callback to treat this
            // as a lost claim. Worker B already owns it.
            throw new Error(
                "Worker A no longer owns this retry claim."
            );

        } finally {
            signalRenewalFinished();
        }
    }

    let retrySummary;

    try {
        retrySummary = await retryFailedEmails(
            null,
            {
                getFailedEmails,

                claimFailedEmail,

                releaseRetryClaim,

                renewRetryClaim:
                    simulateWorkerATokenRenewal,

                updateClaimedProcessingStatus,

                updateClaimedSenderValidation,

                // Wait until Worker B takes over and
                // Worker A's renewal attempt has finished.
                getEmailById: async () => {
                    await Promise.race([
                        renewalFinished,
                        new Promise((resolve, reject) => {
                            setTimeout(() => {
                                reject(
                                    new Error(
                                        "Timed out waiting for the renewal test."
                                    )
                                );
                            }, 2000);
                        })
                    ]);

                    // Allow the renewal interval's catch
                    // handler to mark ownership as lost.
                    await new Promise(resolve =>
                        setTimeout(resolve, 20)
                    );

                    return {
                        id: TEST_MESSAGE_ID,
                        messageId: TEST_MESSAGE_ID,
                        from: {
                            emailAddress: {
                                address: "test@capaciti.org.za"
                            }
                        },
                        subject: "Retry Renewal Loss Test",
                        body: {
                            contentType: "text",
                            content: "Test email body."
                        }
                    };
                },

                validateSender: async () => {
                    senderValidationCalls++;

                    return {
                        approved: true,
                        reason: null
                    };
                },

                processApprovedEmail: async () => {
                    ticketProcessingCalls++;

                    throw new Error(
                        "Ticket processing should not run after claim loss."
                    );
                },

                claimRenewalIntervalMs: 10
            }
        );

        console.log("\nRENEWAL LOSS SUMMARY");
        console.log(retrySummary);

        const record = await getTestRecord();

        console.log("\nDATABASE VERIFICATION");
        console.log(record);

        assert.ok(
            renewalAttempts >= 1,
            "Expected at least one renewal attempt."
        );

        console.log(
            "PASS: Worker A attempted to renew its claim."
        );

        assert.ok(
            workerBClaimToken,
            "Worker B did not acquire the claim."
        );

        console.log(
            "PASS: Worker B acquired the expired claim."
        );

        assert.strictEqual(
            senderValidationCalls,
            0,
            "Worker A must not validate the sender after losing ownership."
        );

        console.log(
            "PASS: Worker A stopped before sender validation."
        );

        assert.strictEqual(
            ticketProcessingCalls,
            0,
            "Worker A must not process a ticket after losing ownership."
        );

        console.log(
            "PASS: Worker A did not process a ticket."
        );

        assert.strictEqual(
            retrySummary.attemptsRecorded,
            1
        );

        assert.strictEqual(
            retrySummary.lostClaims,
            1
        );

        assert.strictEqual(
            retrySummary.successfullyProcessed,
            0
        );

        assert.strictEqual(
            retrySummary.failedRetries,
            0
        );

        console.log(
            "PASS: Retry summary correctly records one lost claim."
        );

        assert.strictEqual(
            record.retry_claim_token,
            workerBClaimToken,
            "Worker A must not release Worker B's claim."
        );

        console.log(
            "PASS: Worker B's claim token remains in the database."
        );

        assert.strictEqual(
            Number(record.claim_is_active),
            1,
            "Worker B's claim should still be active."
        );

        console.log(
            "PASS: Worker B's claim remains active."
        );

        assert.strictEqual(
            record.processing_status,
            "pending",
            "Worker A must not change the processing status after losing ownership."
        );

        console.log(
            "PASS: Worker A did not overwrite the processing status."
        );

        assert.strictEqual(
            record.retry_count,
            3,
            "Expected two claims to increment retry_count from 1 to 3."
        );

        console.log(
            "PASS: Both claim attempts were recorded."
        );

        console.log("\n================================");
        console.log("RETRY RENEWAL LOSS TEST PASSED");
        console.log("================================");

    } finally {
        // Release Worker B's claim using Worker B's token.
        // This must happen before deleting the test record.
        if (workerBClaimToken) {
            await releaseRetryClaim(
                TEST_MESSAGE_ID,
                workerBClaimToken
            );

            console.log(
                "Worker B's test claim released."
            );
        }

        if (testRecordInserted) {
            await pool.execute(
                `DELETE FROM email_polling_messages
                 WHERE graph_message_id = ?`,
                [TEST_MESSAGE_ID]
            );

            console.log(
                "Test email record cleaned up."
            );
        }
    }
}

async function runTest() {
    try {
        await testRetryRenewalLoss();
    } catch (error) {
        console.error(
            "\nRETRY RENEWAL LOSS TEST FAILED:"
        );

        console.error(error);

        process.exitCode = 1;
    } finally {
        await pool.end();
    }
}

runTest();
