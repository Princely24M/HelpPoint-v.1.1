
const {
  prepareTicketFromEmail
} = require("./services/emailProcessor");

const sampleEmail = {
  messageId: "TEST-MESSAGE-001",
  sender: "employee@example.com",
  senderName: "Test Employee",
  subject: "Wi-Fi connection problem",
  body: "<p>Hello Support Team,</p><p>I cannot connect to the company Wi-Fi.</p>",
  bodyType: "html",
  receivedDateTime: new Date().toISOString()
};

const ticket = prepareTicketFromEmail(sampleEmail);

console.log("Prepared ticket:");
console.log(JSON.stringify(ticket, null, 2));
