
require("dotenv").config();

const {
    getBackgroundAccessToken
} = require("./services/tokenService");

const {
    sendEmail
} = require("./services/graphService");

async function testGraphEmail() {
    try {
        console.log("Starting Microsoft Graph email test...");

        const recipient = process.env.TEST_EMAIL_RECIPIENT;

        if (!recipient) {
            throw new Error(
                "TEST_EMAIL_RECIPIENT is missing from the environment configuration."
            );
        }

        console.log("Obtaining background access token...");

        const accessToken = await getBackgroundAccessToken();

        console.log("Access token obtained successfully.");

        console.log("Preparing test email...");

        const result = await sendEmail(accessToken, {
            recipient,
            subject: "Ticket Management System - Notification Test",
            body: `
                <div style="font-family: Arial, sans-serif; max-width: 600px;">
                    <h2>Ticket Management System</h2>

                    <p>Hello,</p>

                    <p>
                        This is a test email from the Ticket Management System.
                    </p>

                    <p>
                        The Microsoft Graph outgoing email service is working.
                    </p>

                    <hr>

                    <p style="color: #777; font-size: 12px;">
                        This is an automated test message.
                    </p>
                </div>
            `,
            bodyType: "HTML"
        });

        console.log("================================");
        console.log("EMAIL TEST SUCCESSFUL");
        console.log("================================");
        console.log(result.message);

    } catch (error) {
        console.error("================================");
        console.error("EMAIL TEST FAILED");
        console.error("================================");
        console.error(error.message);

        if (error.statusCode) {
            console.error("HTTP status:", error.statusCode);
        }

        process.exitCode = 1;
    }
}

testGraphEmail();
