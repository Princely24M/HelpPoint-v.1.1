
const {
    validateSender
} = require("./services/senderValidationService");


const testEmails = [
{
messageId: "TEST-001",
sender: "employee@capaciti.org.za",
subject: "Wi-Fi problem"
},
{
messageId: "TEST-002",
sender: "someone@gmail.com",
subject: "General enquiry"
}
];

for (const email of testEmails) {
console.log("\n--------------------------------");
console.log("Email:", email.subject);
console.log("Sender:", email.sender);

const validation = validateSender(email.sender);

if (validation.valid) {
console.log("Decision: APPROVED");
console.log("Action: Eligible for ticket processing.");
} else {
console.log("Decision: REJECTED");
console.log("Reason:", validation.reason);
console.log("Action: Do not create a ticket.");
}
}
