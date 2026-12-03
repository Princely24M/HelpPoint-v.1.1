
const express = require("express");
const router = express.Router();

const {
  getLatestEmails,
  sendTestEmail
} = require("../services/graphService");

const {
  prepareTicketFromEmail
} = require("../services/emailProcessor");

const {
  createTicketFromEmail
} = require("../services/emailTicketService");

// Retrieve latest inbox messages
router.get("/latest", async (req, res) => {
  try {
    if (!req.session.accessToken) {
      return res.status(401).json({
        success: false,
        message: "Please sign in with Microsoft first."
      });
    }

    const emails = await getLatestEmails(
      req.session.accessToken
    );

    res.json({
      success: true,
      count: emails.length,
      emails
    });
  } catch (error) {
    console.error("Email retrieval failed:", error.message);

    res.status(500).json({
      success: false,
      message: "Unable to retrieve inbox messages."
    });
  }
});

// Send a test email
router.post("/send-test", async (req, res) => {
  try {
    if (!req.session.accessToken || !req.session.user?.username) {
      return res.status(401).json({
        success: false,
        message: "Please sign in with Microsoft first."
      });
    }

    const result = await sendTestEmail(
      req.session.accessToken,
      req.session.user.username
    );

    res.json(result);
  } catch (error) {
    console.error("Test email failed:", error.message);

    res.status(500).json({
      success: false,
      message: "Unable to send test email."
    });
  }
});

// Process a specific test email and create a MySQL ticket
router.post("/process-test", async (req, res) => {
  try {
    if (!req.session.accessToken) {
      return res.status(401).json({
        success: false,
        message: "Please sign in with Microsoft first."
      });
    }

    const emails = await getLatestEmails(
      req.session.accessToken
    );

    const testEmail = emails.find(
      email =>
        email.subject === "[TMS TEST] Outlook mailbox verification"
    );

    if (!testEmail) {
      return res.status(404).json({
        success: false,
        message: "The specified test email was not found."
      });
    }

    // Convert the Outlook email into our ticket format.
    const preparedEmail = prepareTicketFromEmail(testEmail);

    // Save the ticket and email records in MySQL.
    const result = await createTicketFromEmail(preparedEmail);

    res.json({
      success: true,
      message: result.message,
      ticket: result
    });

  } catch (error) {
    console.error("Email-to-ticket processing failed:", error.message);

    res.status(500).json({
      success: false,
      message: "Unable to process the test email."
    });
  }
});

module.exports = router;
