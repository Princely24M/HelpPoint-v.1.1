
require("dotenv").config();

const pool = require("./database/connection");

const {
    createTicketFromEmail
} = require("./services/emailTicketService");

async function testTransactionRollback() {
    const testMessageId =
        `TMS-ROLLBACK-TEST-${Date.now()}`;

    const testEmail = {
        externalMessageId: testMessageId,
        requesterEmail: "sinawo.mthiyane@capaciti.org.za",
        requesterName: "Rollback Test",
        title: "TMS TRANSACTION ROLLBACK TEST",
        description: "Testing MySQL transaction rollback.",
        receivedAt: new Date().toISOString(),

        // Trigger the controlled failure.
        testFailurePoint: "after_ticket_insert"
    };

    try {
        console.log("Starting transaction rollback test...");
        console.log("Test message ID:", testMessageId);

        await createTicketFromEmail(testEmail);

        throw new Error(
            "Test failed: The simulated failure did not occur."
        );

    } catch (error) {
        if (
            !error.message.includes(
                "SIMULATED_TEST_FAILURE"
            )
        ) {
            throw error;
        }

        console.log("\nExpected failure received:");
        console.log(error.message);
    }

    // Verify that no ticket was committed.
    const [tickets] = await pool.execute(
        `SELECT id, ticket_number
         FROM tickets
         WHERE title = ?
           AND requester_name = ?`,
        [
            "TMS TRANSACTION ROLLBACK TEST",
            "Rollback Test"
        ]
    );

    // Verify that no email record was committed.
    const [emailRecords] = await pool.execute(
        `SELECT id
         FROM ticket_email_messages
         WHERE graph_message_id = ?`,
        [testMessageId]
    );

    console.log("\nROLLBACK VERIFICATION");
    console.log("Matching tickets:", tickets.length);
    console.log("Matching email records:", emailRecords.length);

    if (
        tickets.length === 0 &&
        emailRecords.length === 0
    ) {
        console.log(
            "\nSUCCESS: MySQL transaction rolled back correctly."
        );
    } else {
        throw new Error(
            "FAILURE: Partial database records were found."
        );
    }
}

testTransactionRollback()
    .catch(error => {
        console.error("\nROLLBACK TEST FAILED:");
        console.error(error.message);
        process.exitCode = 1;
    })
    .finally(async () => {
        await pool.end();
    });
