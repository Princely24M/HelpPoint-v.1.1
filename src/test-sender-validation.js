
const {
    validateSender
} = require("./services/senderValidationService");

const testEmails = [
    "employee@capaciti.org.za",
    "PRINCELY.MAKHWARA@CAPACITI.ORG.ZA",
    "someone@gmail.com",
    "invalid-email",
    "",
    null
];

for (const email of testEmails) {
    const result = validateSender(email);

    console.log("--------------------------------");
    console.log("Email:", email);
    console.log("Valid:", result.valid);
    console.log("Reason:", result.reason);
}
