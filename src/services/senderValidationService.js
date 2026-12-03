
const ALLOWED_EMAIL_DOMAINS = [
    "capaciti.org.za"
];

function validateSender(senderEmail) {
    if (!senderEmail || typeof senderEmail !== "string") {
        return {
            valid: false,
            email: null,
            domain: null,
            reason: "Missing or invalid sender email address."
        };
    }

    const email = senderEmail.trim().toLowerCase();

    const emailPattern =
        /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i;

    if (!emailPattern.test(email)) {
        return {
            valid: false,
            email,
            domain: null,
            reason: "Invalid email address format."
        };
    }

    const domain = email.split("@")[1];

    const isAllowed =
        ALLOWED_EMAIL_DOMAINS.includes(domain);

    if (!isAllowed) {
        return {
            valid: false,
            email,
            domain,
            reason: "Sender domain is not authorised."
        };
    }

    return {
        valid: true,
        email,
        domain,
        reason: "Sender domain is authorised."
    };
}

module.exports = {
    validateSender,
    ALLOWED_EMAIL_DOMAINS
};
