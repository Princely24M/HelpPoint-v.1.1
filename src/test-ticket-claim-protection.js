
require("dotenv").config();

const pool = require("./database/connection");
const {
    createTicketFromEmail
} = require("./services/emailTicketService");

async function runTest() {
    console.log("Starting ticket claim protection test...");

    const testMessageId =
        `TMS-CLAIM-TEST-${Date.now()}`;

    const testEmail = {
        externalMessageId: testMessageId,
        requesterEmail: "test@capaciti.org.za",
        requesterName: "Retry Protection Test",
        title: "Retry Claim Protection Test",
        description: "Testing database-level retry claim protection.",
        receivedAt: new Date().toISOString()
    };

    let testRecordCreated = false;

    try {
        // Create a tracking record with no retry claim.
        await pool.execute(
            `INSERT INTO email_polling_messages (
                graph_message_id,
                sender_email,
                subject,
                received_at,
                detection_status,
                sender_validation_status,
                processing_status,
                retry_count
            ) VALUES (?, ?, ?, UTC_TIMESTAMP(), ?, ?, ?, ?)`,
            [
                testMessageId,
                testEmail.requesterEmail,
                testEmail.title,
                "detected",
                "approved",
                "pending",
                1
            ]
        );

        testRecordCreated = true;

        console.log("Test tracking record created.");

        // Test 1: Attempt ticket creation without a claim token.
        console.log("\nTEST 1: Missing retry claim");

        try {
            await createTicketFromEmail(
                testEmail,
                {
                    messageId: testMessageId,
                    claimToken: "invalid-claim-token"
                }
            );

            throw new Error(
                "SECURITY FAILURE: Ticket creation was allowed without a valid claim."
            );

        } catch (error) {
            if (
                !error.message.includes(
                    "Ticket creation blocked."
                )
            ) {
                throw error;
            }

            console.log(
                "PASS: Ticket creation blocked without a valid claim."
            );
        }

        // Verify that no ticket was created.
        const [tickets] = await pool.execute(
            `SELECT id
             FROM ticket_email_messages
             WHERE graph_message_id = ?
             LIMIT 1`,
            [testMessageId]
        );

        if (tickets.length !== 0) {
            throw new Error(
                "SECURITY FAILURE: A ticket record exists despite the invalid claim."
            );
        }

        console.log(
            "PASS: No ticket was created."
        );

        // Test 2: Acquire a valid retry claim.
        console.log("\nTEST 2: Valid retry claim");

        const crypto = require("crypto");
        const claimToken = crypto.randomUUID();

        await pool.execute(
            `UPDATE email_polling_messages
             SET retry_claim_token = ?,
                 retry_claimed_at = UTC_TIMESTAMP(),
                 retry_claim_expires_at = DATE_ADD(
                     UTC_TIMESTAMP(),
                     INTERVAL 5 MINUTE
                 )
             WHERE graph_message_id = ?`,
            [
                claimToken,
                testMessageId
            ]
        );

        const result = await createTicketFromEmail(
            testEmail,
            {
                messageId: testMessageId,
                claimToken
            }
        );

        if (!result.success || result.duplicate) {
            throw new Error(
                "Valid retry claim did not create the expected ticket."
            );
        }

        console.log(
            "PASS: Valid retry claim created a ticket."
        );

        console.log(
            "Created ticket ID:",
            result.ticketId
        );

        console.log(
            "Created ticket number:",
            result.ticketNumber
        );

        // Test 3: Duplicate protection.
        console.log("\nTEST 3: Duplicate email protection");

        const duplicateResult = await createTicketFromEmail(
            testEmail,
            {
                messageId: testMessageId,
                claimToken
            }
        );

        if (!duplicateResult.success || !duplicateResult.duplicate) {
            throw new Error(
                "Duplicate email protection did not work."
            );
        }

        console.log(
            "PASS: Duplicate email did not create another ticket."
        );

        console.log(
            "\nSUCCESS: Ticket claim protection tests passed."
        );

    } catch (error) {
        console.error(
            "\nTEST FAILED:",
            error.message
        );

        process.exitCode = 1;

    } finally {
        if (testRecordCreated) {
            try {
                // Remove test records only.
                await pool.execute(
                    `DELETE FROM ticket_updates
                     WHERE ticket_id IN (
                         SELECT id
                         FROM tickets
                         WHERE requester_email = ?
                           AND title = ?
                     )`,
                    [
                        testEmail.requesterEmail,
                        testEmail.title
                    ]
                );

                await pool.execute(
                    `DELETE FROM ticket_email_messages
                     WHERE graph_message_id = ?`,
                    [testMessageId]
                );

                await pool.execute(
                    `DELETE FROM tickets
                     WHERE requester_email = ?
                       AND title = ?`,
                    [
                        testEmail.requesterEmail,
                        testEmail.title
                    ]
                );

                await pool.execute(
                    `DELETE FROM email_polling_messages
                     WHERE graph_message_id = ?`,
                    [testMessageId]
                );

                console.log(
                    "\nTemporary test records cleaned up."
                );

            } catch (cleanupError) {
                console.error(
                    "Test cleanup failed:",
                    cleanupError.message
                );

                process.exitCode = 1;
            }
        }

        await pool.end();
    }
}

runTest();
