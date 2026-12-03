
const pool = require("../database/connection");
const crypto = require("crypto");

const {
    createTrackingToken
} = require("./trackingTokenService");


// Generate a unique ticket number.
function generateTicketNumber() {
    const year = new Date().getFullYear();
    const uniquePart = crypto.randomBytes(5).toString("hex").toUpperCase();

    return `TKT-${year}-${uniquePart}`;
}


// Build and validate the public tracking base URL.
// The original tracking token is deliberately not included.
function buildTrackingBaseUrl() {
    const publicAppUrl = process.env.PUBLIC_APP_URL;

    if (!publicAppUrl) {
        throw new Error(
            "PUBLIC_APP_URL is missing from environment configuration."
        );
    }

    let baseUrl;

    try {
        baseUrl = new URL(publicAppUrl);
    } catch {
        throw new Error("PUBLIC_APP_URL is not a valid URL.");
    }

    if (
        process.env.NODE_ENV === "production" &&
        baseUrl.protocol !== "https:"
    ) {
        throw new Error(
            "PUBLIC_APP_URL must use HTTPS in production."
        );
    }

    if (
        baseUrl.protocol !== "http:" &&
        baseUrl.protocol !== "https:"
    ) {
        throw new Error(
            "PUBLIC_APP_URL must use HTTP or HTTPS."
        );
    }

    // Preserve the previous URL behaviour by using the origin.
    // The notification worker will append the decrypted token.
    return `${baseUrl.origin}/track`;
}


// Create a support ticket from an approved Outlook email.
// Optional retryClaim is required when processing a retry.
async function createTicketFromEmail(email, retryClaim = null) {

    // Validate required email information.
    if (
        !email.externalMessageId ||
        !email.requesterEmail ||
        !email.description
    ) {
        throw new Error("Email is missing required information.");
    }

    // Validate retry claim information when supplied.
    if (
        retryClaim &&
        (
            !retryClaim.messageId ||
            !retryClaim.claimToken ||
            retryClaim.messageId !== email.externalMessageId
        )
    ) {
        throw new Error("Invalid retry claim information.");
    }

    const connection = await pool.getConnection();

    let transactionStarted = false;

    try {
        // Start MySQL transaction.
        await connection.beginTransaction();
        transactionStarted = true;

        // Verify and lock retry ownership inside the transaction.
        if (retryClaim) {
            const [claimRows] = await connection.execute(
                `SELECT graph_message_id
                 FROM email_polling_messages
                 WHERE graph_message_id = ?
                   AND retry_claim_token = ?
                   AND retry_claim_expires_at > UTC_TIMESTAMP()
                 FOR UPDATE`,
                [
                    retryClaim.messageId,
                    retryClaim.claimToken
                ]
            );

            if (claimRows.length !== 1) {
                throw new Error(
                    "Ticket creation blocked. Retry claim ownership is invalid or expired."
                );
            }

            console.log(
                "Retry claim ownership verified inside ticket transaction."
            );
        }

        // Check whether this Outlook email already has a ticket.
        const [existingEmails] = await connection.execute(
            `SELECT id, ticket_id
             FROM ticket_email_messages
             WHERE graph_message_id = ?
             LIMIT 1`,
            [email.externalMessageId]
        );

        if (existingEmails.length > 0) {
            await connection.rollback();
            transactionStarted = false;

            return {
                success: true,
                duplicate: true,
                ticketId: existingEmails[0].ticket_id,
                message: "This email has already been processed."
            };
        }

        const ticketNumber = generateTicketNumber();

        const requesterEmail = email.requesterEmail
            .toLowerCase()
            .trim();

        const requesterName = email.requesterName || "Unknown sender";
        const ticketTitle = email.title || "(No subject)";
        const ticketDescription = email.description;

        // Create the support ticket.
        const [ticketResult] = await connection.execute(
            `INSERT INTO tickets (
                ticket_number,
                requester_name,
                requester_email,
                title,
                description,
                category,
                priority,
                status,
                source
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
                ticketNumber,
                requesterName,
                requesterEmail,
                ticketTitle,
                ticketDescription,
                "General Support",
                "Normal",
                "Open",
                "email"
            ]
        );

        const ticketId = ticketResult.insertId;

        // Link the original Outlook email to the ticket.
        await connection.execute(
            `INSERT INTO ticket_email_messages (
                ticket_id,
                graph_message_id,
                sender_email,
                subject,
                received_at,
                direction,
                processing_status
            ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
            [
                ticketId,
                email.externalMessageId,
                requesterEmail,
                ticketTitle,
                email.receivedAt
                    ? new Date(email.receivedAt)
                        .toISOString()
                        .slice(0, 19)
                        .replace("T", " ")
                    : null,
                "incoming",
                "processed"
            ]
        );

        // Save the original email as a public ticket update.
        await connection.execute(
            `INSERT INTO ticket_updates (
                ticket_id,
                author_type,
                author_id,
                message,
                is_internal
            ) VALUES (?, ?, ?, ?, ?)`,
            [
                ticketId,
                "employee",
                null,
                ticketDescription,
                false
            ]
        );

        // Generate and store the secure tracking token.
        // The token hash is stored in the access-token table.
        const trackingToken = await createTrackingToken(
            connection,
            ticketId
        );

        // Store only the tracking base URL.
        // Never store the original token inside the notification payload.
        const trackingBaseUrl = buildTrackingBaseUrl();

        // Prepare the confirmation notification.
        const notificationPayload = {
            ticketNumber,
            requesterName,
            title: ticketTitle,
            description: ticketDescription,
            status: "Open",
            trackingBaseUrl,
            encryptedTrackingToken: trackingToken.encryptedToken,
            tokenExpiresAt: trackingToken.expiresAt,
            createdAt: new Date().toISOString()
        };

        // Queue the confirmation email inside this transaction.
        await connection.execute(
            `INSERT INTO notification_outbox (
                ticket_id,
                event_key,
                notification_type,
                recipient_email,
                payload,
                status
            ) VALUES (?, ?, ?, ?, ?, ?)`,
            [
                ticketId,
                `ticket-created:${ticketId}`,
                "ticket_created",
                requesterEmail,
                JSON.stringify(notificationPayload),
                "pending"
            ]
        );

        // Commit only after all database inserts succeed.
        await connection.commit();
        transactionStarted = false;

        return {
            success: true,
            duplicate: false,
            ticketId,
            ticketNumber,
            message: "Support ticket created and confirmation email queued successfully."
        };

    } catch (error) {

        // Roll back if a transaction was started.
        if (transactionStarted) {
            try {
                await connection.rollback();
            } catch (rollbackError) {
                console.error(
                    "Transaction rollback failed:",
                    rollbackError.message
                );
            }
        }

        // Handle concurrent duplicate email processing.
        if (error.code === "ER_DUP_ENTRY") {
            const [existingEmails] = await connection.execute(
                `SELECT id, ticket_id
                 FROM ticket_email_messages
                 WHERE graph_message_id = ?
                 LIMIT 1`,
                [email.externalMessageId]
            );

            if (existingEmails.length > 0) {
                return {
                    success: true,
                    duplicate: true,
                    ticketId: existingEmails[0].ticket_id,
                    message: "This email has already been processed."
                };
            }
        }

        throw error;

    } finally {
        // Always release the database connection.
        connection.release();
    }
}


module.exports = {
    createTicketFromEmail
};
