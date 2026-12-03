
require("dotenv").config();

const {
    prepareTicketFromEmail
} = require("./services/emailProcessor");

const {
    createTicketFromEmail
} = require("./services/emailTicketService");

const pool = require("./database/connection");

async function testEmailTicket() {
    try {
        // 1. Simulate an incoming Outlook email.
        const sampleEmail = {
            messageId: "TMS-TEST-EMAIL-001",
            sender: "employee@example.com",
            senderName: "Test Employee",
            subject: "Wi-Fi connection problem",
            body: "<p>Hello Support Team,</p><p>I cannot connect to the company Wi-Fi.</p>",
            bodyType: "html",
            receivedDateTime: new Date().toISOString()
        };

        // 2. Process and clean the email.
        const preparedEmail = prepareTicketFromEmail(sampleEmail);

        console.log("\nPrepared email:");
        console.log(preparedEmail);

        // 3. Create a ticket in MySQL.
        console.log("\nCreating support ticket...");

        const result = await createTicketFromEmail(preparedEmail);

        console.log("\nTicket creation result:");
        console.log(result);

        // 4. Submit the same email again to test duplicate protection.
        console.log("\nTesting duplicate protection...");

        const duplicateResult = await createTicketFromEmail(preparedEmail);

        console.log("\nDuplicate test result:");
        console.log(duplicateResult);

    } catch (error) {
        console.error("\nIntegration test failed:", error.message);

    } finally {
        await pool.end();
    }
}

testEmailTicket();
