
async function getUserProfile(accessToken) {
    const response = await fetch(
        "https://graph.microsoft.com/v1.0/me?$select=id,displayName,mail,userPrincipalName",
        {
            headers: {
                Authorization: `Bearer ${accessToken}`,
                Accept: "application/json"
            }
        }
    );

    if (!response.ok) {
        throw new Error(
            `Profile request failed: ${response.status}`
        );
    }

    return response.json();
}


// Retrieve the latest 10 inbox emails.
async function getLatestEmails(accessToken) {
    const url =
        "https://graph.microsoft.com/v1.0/me/mailFolders/inbox/messages" +
        "?$top=10" +
        "&$orderby=receivedDateTime%20desc" +
        "&$select=id,from,subject,body,receivedDateTime,isRead";

    const response = await fetch(url, {
        headers: {
            Authorization: `Bearer ${accessToken}`,
            Accept: "application/json"
        }
    });

    if (!response.ok) {
        const error = await response.text();

        throw new Error(
            `Inbox request failed (${response.status}): ${error}`
        );
    }

    const data = await response.json();

    return data.value.map(mapEmail);
}


// Convert a Microsoft Graph email into our application format.
function mapEmail(email) {
    return {
        messageId: email.id,
        sender: email.from?.emailAddress?.address || "Unknown sender",
        senderName: email.from?.emailAddress?.name || "Unknown",
        subject: email.subject || "(No subject)",
        body: email.body?.content || "",
        bodyType: email.body?.contentType || "unknown",
        receivedDateTime: email.receivedDateTime,
        isRead: email.isRead
    };
}


// Retrieve inbox changes using Microsoft Graph Delta Query.
async function getInboxDelta(accessToken, deltaLink = null) {
    const initialUrl =
        "https://graph.microsoft.com/v1.0/me/mailFolders/inbox/messages/delta" +
        "?$select=id,from,subject,body,receivedDateTime,isRead";

    let nextUrl = deltaLink || initialUrl;

    const emails = [];
    let newDeltaLink = null;

    while (nextUrl) {
        const response = await fetch(nextUrl, {
            headers: {
                Authorization: `Bearer ${accessToken}`,
                Accept: "application/json",
                Prefer: "odata.maxpagesize=50"
            }
        });

        if (!response.ok) {
            const errorBody = await response.text();

            let graphError = {};

            try {
                graphError = JSON.parse(errorBody);
            } catch {
                // Keep the original response if it is not JSON.
            }

            const error = new Error(
                `Inbox Delta Query failed (${response.status}): ${errorBody}`
            );

            error.statusCode = response.status;
            error.graphCode = graphError.error?.code || null;

            throw error;
        }

        const data = await response.json();

        if (!Array.isArray(data.value)) {
            throw new Error(
                "Microsoft Graph returned an invalid Delta Query response."
            );
        }

        for (const email of data.value) {
            if (email["@removed"]) {
                continue;
            }

            emails.push(mapEmail(email));
        }

        if (data["@odata.nextLink"]) {
            nextUrl = data["@odata.nextLink"];
        } else {
            nextUrl = null;
            newDeltaLink = data["@odata.deltaLink"] || null;
        }
    }

    if (!newDeltaLink) {
        throw new Error(
            "Microsoft Graph did not return a final Delta Link."
        );
    }

    return {
        emails,
        deltaLink: newDeltaLink
    };
}


// Retrieve one email by its Microsoft Graph message ID.
async function getEmailById(accessToken, messageId) {
    if (!messageId) {
        throw new Error("A Graph message ID is required.");
    }

    const encodedMessageId = encodeURIComponent(messageId);

    const url =
        `https://graph.microsoft.com/v1.0/me/messages/${encodedMessageId}` +
        "?$select=id,from,subject,body,receivedDateTime,isRead";

    const response = await fetch(url, {
        headers: {
            Authorization: `Bearer ${accessToken}`,
            Accept: "application/json"
        }
    });

    if (!response.ok) {
        const errorBody = await response.text();

        const error = new Error(
            `Email retrieval failed (${response.status}): ${errorBody}`
        );

        error.statusCode = response.status;

        throw error;
    }

    const email = await response.json();

    return mapEmail(email);
}


// Send a reusable email through Microsoft Graph.
async function sendEmail(accessToken, {
    recipient,
    subject,
    body,
    bodyType = "HTML",
    replyTo = null
}) {
    if (!accessToken) {
        throw new Error("Microsoft access token is required.");
    }

    if (!recipient || typeof recipient !== "string") {
        throw new Error("A valid recipient email address is required.");
    }

    if (!subject || typeof subject !== "string") {
        throw new Error("Email subject is required.");
    }

    if (typeof body !== "string" || !body.trim()) {
        throw new Error("Email body is required.");
    }

    const normalizedBodyType = bodyType.toLowerCase();

    if (!["html", "text"].includes(normalizedBodyType)) {
        throw new Error("Email body type must be HTML or Text.");
    }

    const message = {
        subject,
        body: {
            contentType: normalizedBodyType === "html" ? "HTML" : "Text",
            content: body
        },
        toRecipients: [
            {
                emailAddress: {
                    address: recipient.trim()
                }
            }
        ]
    };

    if (replyTo) {
        message.replyTo = [
            {
                emailAddress: {
                    address: replyTo
                }
            }
        ];
    }

    const response = await fetch(
        "https://graph.microsoft.com/v1.0/me/sendMail",
        {
            method: "POST",
            headers: {
                Authorization: `Bearer ${accessToken}`,
                "Content-Type": "application/json",
                Accept: "application/json"
            },
            body: JSON.stringify({
                message,
                saveToSentItems: true
            })
        }
    );

    if (!response.ok) {
        const errorBody = await response.text();

        const error = new Error(
            `Email sending failed (${response.status}): ${errorBody}`
        );

        error.statusCode = response.status;

        throw error;
    }

    return {
        success: true,
        message: "Email successfully submitted to Microsoft Graph."
    };
}


// Keep the original test function for existing tests.
async function sendTestEmail(accessToken, recipient) {
    return sendEmail(accessToken, {
        recipient,
        subject: "Ticket Management System - Email Test",
        body:
            "Hello,\n\nThis is a test confirmation email from the Ticket Management System.\n\nYour Microsoft Graph email integration is working successfully.",
        bodyType: "Text"
    });
}


// Export functions.
module.exports = {
    getUserProfile,
    getLatestEmails,
    getInboxDelta,
    getEmailById,
    sendEmail,
    sendTestEmail
};
