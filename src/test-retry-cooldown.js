
require("dotenv").config();

const pool = require("./database/connection");

const {
    getFailedEmails,
    claimFailedEmail,
    releaseRetryClaim,
    updateClaimedProcessingStatus
} = require("./services/emailTrackingService");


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
            1,
            DATE_SUB(UTC_TIMESTAMP(), INTERVAL 1 MINUTE),
            NULL,
            NULL,
            NULL
        )`,
        [
            messageId,
            "test@capaciti.org.za",
            "Retry Cooldown Test"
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
            processing_status,
            processing_error,
            last_attempt_at,
            retry_claim_token,
            retry_claimed_at,
            retry_claim_expires_at
         FROM email_polling_messages
         WHERE graph_message_id = ?`,
        [messageId]
    );

    return rows[0] || null;
}


async function testRetryCooldown() {
    console.log("\n================================");
    console.log("TEST: Retry cooldown protection");
    console.log("================================");

    const messageId =
        `TMS-RETRY-COOLDOWN-${Date.now()}`;

    let recordCreated = false;
    let activeClaimToken = null;

    try {
        await insertTestEmail(messageId);

        recordCreated = true;

        console.log("Test email inserted.");

        // TEST 1: Acquire the first retry claim.
        console.log("\nTEST 1: First retry claim");

        const firstClaimToken =
            await claimFailedEmail(messageId);

        if (!firstClaimToken) {
            throw new Error(
                "Initial retry claim could not be acquired."
            );
        }

        console.log(
            "PASS: Initial retry claim acquired."
        );

        // Simulate a failed retry while the claim is owned.
        await updateClaimedProcessingStatus(
            messageId,
            firstClaimToken,
            "failed",
            "Simulated failure for cooldown testing."
        );

        await releaseRetryClaim(
            messageId,
            firstClaimToken
        );

        console.log(
            "Initial retry marked as failed and claim released."
        );


        // TEST 2: Check immediate retry selection.
        console.log("\nTEST 2: Immediate retry selection");

        const immediatelyEligible =
            await getTestEmail(messageId);

        if (immediatelyEligible.length !== 0) {
            throw new Error(
                "Email was selected before the cooldown expired."
            );
        }

        console.log(
            "PASS: Email excluded during the 30-second cooldown."
        );


        // TEST 3: Check immediate direct claim.
        console.log("\nTEST 3: Immediate direct claim");

        const immediateClaim =
            await claimFailedEmail(messageId);

        if (immediateClaim !== null) {
            await releaseRetryClaim(
                messageId,
                immediateClaim
            );

            throw new Error(
                "Email received a claim before the cooldown expired."
            );
        }

        console.log(
            "PASS: MySQL rejected an immediate retry claim."
        );


        // Simulate 31 seconds passing.
        console.log(
            "\nSimulating expiration of the 30-second cooldown..."
        );

        await pool.execute(
            `UPDATE email_polling_messages
             SET last_attempt_at =
                 DATE_SUB(UTC_TIMESTAMP(), INTERVAL 31 SECOND)
             WHERE graph_message_id = ?`,
            [messageId]
        );


        // TEST 4: Check retry selection after cooldown.
        console.log("\nTEST 4: Retry selection after cooldown");

        const eligibleAfterCooldown =
            await getTestEmail(messageId);

        if (eligibleAfterCooldown.length !== 1) {
            throw new Error(
                "Email did not become eligible after the cooldown."
            );
        }

        console.log(
            "PASS: Email became eligible after the cooldown."
        );


        // TEST 5: Acquire another claim after cooldown.
        console.log("\nTEST 5: Retry claim after cooldown");

        activeClaimToken =
            await claimFailedEmail(messageId);

        if (!activeClaimToken) {
            throw new Error(
                "Retry claim could not be acquired after cooldown."
            );
        }

        console.log(
            "PASS: Retry claim acquired after cooldown."
        );


        // Complete the second simulated attempt.
        await updateClaimedProcessingStatus(
            messageId,
            activeClaimToken,
            "failed",
            "Second simulated failure for cooldown testing."
        );

        await releaseRetryClaim(
            messageId,
            activeClaimToken
        );

        activeClaimToken = null;


        // TEST 6: Verify final database state.
        console.log("\nTEST 6: Final database verification");

        const record =
            await verifyDatabaseRecord(messageId);

        console.log(record);

        if (
            !record ||
            Number(record.retry_count) !== 3 ||
            record.processing_status !== "failed" ||
            record.processing_error !==
                "Second simulated failure for cooldown testing." ||
            record.retry_claim_token !== null ||
            record.retry_claimed_at !== null ||
            record.retry_claim_expires_at !== null
        ) {
            throw new Error(
                "Retry cooldown database verification failed."
            );
        }

        console.log(
            "PASS: Retry count increased only after successful claims."
        );

        console.log(
            "PASS: Final retry claim was released."
        );

        console.log(
            "SUCCESS: Retry cooldown test passed."
        );

    } finally {
        // Release any claim left active if a test fails.
        if (activeClaimToken) {
            await releaseRetryClaim(
                messageId,
                activeClaimToken
            );
        }

        if (recordCreated) {
            await pool.execute(
                `DELETE FROM email_polling_messages
                 WHERE graph_message_id = ?`,
                [messageId]
            );

            console.log(
                "Retry cooldown test record cleaned up."
            );
        }
    }
}


async function runTests() {
    console.log("Starting retry cooldown test...");

    try {
        await testRetryCooldown();

        console.log("\n================================");
        console.log("ALL RETRY COOLDOWN TESTS PASSED");
        console.log("================================");

    } catch (error) {
        console.error(
            "\nRETRY COOLDOWN TEST FAILED:",
            error.message
        );

        process.exitCode = 1;

    } finally {
        await pool.end();
    }
}

runTests();
