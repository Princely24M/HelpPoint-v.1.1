
const crypto = require("crypto");

const pool = require("../database/connection");

const {
    getBackgroundAccessToken
} = require("./tokenService");

const {
    sendEmail
} = require("./graphService");

const {
    decryptToken
} = require("./trackingTokenService");


// Worker configuration.
const POLLING_INTERVAL = 10 * 1000;
const CLAIM_DURATION_SECONDS = 5 * 60;
const CLAIM_RENEWAL_INTERVAL = 60 * 1000;
const MAX_RETRY_DELAY_SECONDS = 30 * 60;
const INITIAL_RETRY_DELAY_SECONDS = 30;


let notificationInterval = null;
let isProcessing = false;


// Escape dynamic values before inserting them into HTML.
function escapeHtml(value) {
    return String(value ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#039;");
}


// Normalize JSON returned by MySQL.
function parsePayload(payload) {
    if (typeof payload === "string") {
        return JSON.parse(payload);
    }

    if (payload && typeof payload === "object") {
        return payload;
    }

    throw new Error("Notification payload is invalid.");
}


// Validate and construct the employee tracking URL.
function buildTrackingUrl(trackingBaseUrl, token) {
    if (!trackingBaseUrl || typeof trackingBaseUrl !== "string") {
        throw new Error("Tracking base URL is missing.");
    }

    if (
        typeof token !== "string" ||
        !/^[A-Za-z0-9_-]{43}$/.test(token)
    ) {
        throw new Error("Decrypted tracking token is invalid.");
    }

    let baseUrl;

    try {
        baseUrl = new URL(trackingBaseUrl);
    } catch {
        throw new Error("Tracking base URL is invalid.");
    }

    if (
        baseUrl.protocol !== "http:" &&
        baseUrl.protocol !== "https:"
    ) {
        throw new Error("Tracking URL must use HTTP or HTTPS.");
    }

    if (
        process.env.NODE_ENV === "production" &&
        baseUrl.protocol !== "https:"
    ) {
        throw new Error("Tracking URL must use HTTPS in production.");
    }

    if (baseUrl.username || baseUrl.password) {
        throw new Error("Tracking URL must not contain credentials.");
    }

    return `${baseUrl.href.replace(/\/+$/, "")}/${encodeURIComponent(token)}`;
}


// Prepare the ticket confirmation email.
function buildTicketCreatedEmail(payload) {
    const {
        ticketNumber,
        requesterName,
        title,
        description,
        status,
        trackingBaseUrl,
        encryptedTrackingToken,
        tokenExpiresAt
    } = payload;

    if (
        !ticketNumber ||
        !title ||
        !description ||
        !trackingBaseUrl ||
        !encryptedTrackingToken
    ) {
        throw new Error(
            "Ticket confirmation payload is missing required fields."
        );
    }

    const trackingToken = decryptToken(encryptedTrackingToken);

    const trackingUrl = buildTrackingUrl(
        trackingBaseUrl,
        trackingToken
    );

    const safeName = escapeHtml(requesterName || "Employee");
    const safeTicketNumber = escapeHtml(ticketNumber);
    const safeTitle = escapeHtml(title);
    const safeDescription = escapeHtml(description);
    const safeStatus = escapeHtml(status || "Open");
    const safeTrackingUrl = escapeHtml(trackingUrl);
    const safeExpiry = escapeHtml(
        tokenExpiresAt || "30 days after creation"
    );

    const subject = `Ticket Received - ${ticketNumber}`;

    const body = `
        <div style="
            font-family: Arial, sans-serif;
            max-width: 620px;
            margin: 0 auto;
            color: #333333;
            line-height: 1.6;
        ">
            <h2 style="color: #17365D;">
                Ticket Management System
            </h2>

            <p>Hello ${safeName},</p>

            <p>
                Your support request has been received successfully.
                A ticket has been created for your request.
            </p>

            <div style="
                background: #f4f6f8;
                padding: 18px;
                border-radius: 8px;
                margin: 20px 0;
            ">
                <h3 style="margin-top: 0;">
                    Ticket Details
                </h3>

                <p>
                    <strong>Reference:</strong>
                    ${safeTicketNumber}
                </p>

                <p>
                    <strong>Title:</strong>
                    ${safeTitle}
                </p>

                <p>
                    <strong>Status:</strong>
                    ${safeStatus}
                </p>

                <p>
                    <strong>Description:</strong>
                    <br>
                    ${safeDescription.replace(/\r?\n/g, "<br>")}
                </p>
            </div>

            <p>
                You can use the secure link below to check your
                ticket's progress and view public updates.
            </p>

            <p style="margin: 25px 0;">
                <a
                    href="${safeTrackingUrl}"
                    style="
                        display: inline-block;
                        background: #17365D;
                        color: #ffffff;
                        padding: 12px 22px;
                        text-decoration: none;
                        border-radius: 5px;
                    "
                >
                    Track Your Ticket
                </a>
            </p>

            <p>
                This tracking link expires on:
                <strong>${safeExpiry}</strong>.
            </p>

            <p>
                Please keep your tracking link private.
                Anyone with this link may be able to access your ticket.
            </p>

            <hr style="border: 0; border-top: 1px solid #dddddd;">

            <p style="font-size: 12px; color: #777777;">
                This is an automated confirmation message.
                Please do not reply directly to this email.
            </p>
        </div>
    `;

    return {
        subject,
        body,
        bodyType: "HTML"
    };
}


// Claim one eligible notification from the database.
async function claimNotification() {
    const connection = await pool.getConnection();

    let transactionStarted = false;

    try {
        await connection.beginTransaction();
        transactionStarted = true;

        // Pending notifications that exhausted their attempts are failed.
        await connection.execute(
            `UPDATE notification_outbox
             SET
                status = 'failed',
                last_error = COALESCE(
                    last_error,
                    'Maximum notification attempts reached.'
                ),
                claim_token = NULL,
                claim_expires_at = NULL
             WHERE status = 'pending'
               AND attempts >= max_attempts`
        );

        // Expired processing claims require manual review.
        // Claim expiry timestamps are stored and compared in UTC.
        await connection.execute(
            `UPDATE notification_outbox
             SET
                status = 'needs_review',
                last_error = COALESCE(
                    last_error,
                    'Processing claim expired. Email delivery outcome is uncertain. Manual review required.'
                ),
                claim_token = NULL,
                claim_expires_at = NULL
             WHERE status = 'processing'
               AND (
                    claim_expires_at IS NULL
                    OR claim_expires_at <= UTC_TIMESTAMP()
               )`
        );

        // available_at is stored in MySQL local time.
        // NOW() ensures the comparison uses the same timezone.
        const [rows] = await connection.execute(
            `SELECT
                id,
                ticket_id,
                notification_type,
                recipient_email,
                payload,
                attempts,
                max_attempts
             FROM notification_outbox
             WHERE status = 'pending'
               AND attempts < max_attempts
               AND available_at <= NOW()
             ORDER BY available_at ASC, id ASC
             LIMIT 1
             FOR UPDATE SKIP LOCKED`
        );

        if (rows.length === 0) {
            await connection.commit();
            transactionStarted = false;
            return null;
        }

        const notification = rows[0];
        const claimToken = crypto.randomUUID();

        const [updateResult] = await connection.execute(
            `UPDATE notification_outbox
             SET
                status = 'processing',
                attempts = attempts + 1,
                claim_token = ?,
                claim_expires_at = DATE_ADD(
                    UTC_TIMESTAMP(),
                    INTERVAL ${CLAIM_DURATION_SECONDS} SECOND
                )
             WHERE id = ?
               AND status = 'pending'
               AND attempts < max_attempts`,
            [
                claimToken,
                notification.id
            ]
        );

        if (updateResult.affectedRows !== 1) {
            throw new Error("Unable to claim the notification.");
        }

        await connection.commit();
        transactionStarted = false;

        return {
            ...notification,
            attempts: notification.attempts + 1,
            claimToken
        };

    } catch (error) {
        if (transactionStarted) {
            await connection.rollback();
        }

        throw error;

    } finally {
        connection.release();
    }
}


// Renew a notification claim while it is being processed.
async function renewNotificationClaim(notification) {
    const [result] = await pool.execute(
        `UPDATE notification_outbox
         SET claim_expires_at = DATE_ADD(
                UTC_TIMESTAMP(),
                INTERVAL ${CLAIM_DURATION_SECONDS} SECOND
         )
         WHERE id = ?
           AND status = 'processing'
           AND claim_token = ?
           AND claim_expires_at > UTC_TIMESTAMP()`,
        [
            notification.id,
            notification.claimToken
        ]
    );

    return result.affectedRows === 1;
}


// Start a heartbeat for a claimed notification.
function startClaimHeartbeat(notification) {
    let renewalInProgress = false;
    let claimLost = false;
    let stopped = false;

    const interval = setInterval(async () => {
        if (stopped || renewalInProgress || claimLost) {
            return;
        }

        renewalInProgress = true;

        try {
            const renewed = await renewNotificationClaim(notification);

            if (!renewed) {
                claimLost = true;

                console.error(
                    `Notification ${notification.id} claim renewal failed. Claim ownership may have been lost.`
                );
            }

        } catch (error) {
            claimLost = true;

            console.error(
                `Notification ${notification.id} heartbeat error:`,
                error.message
            );

        } finally {
            renewalInProgress = false;
        }
    }, CLAIM_RENEWAL_INTERVAL);

    return {
        hasLostClaim() {
            return claimLost;
        },

        stop() {
            stopped = true;
            clearInterval(interval);
        }
    };
}


// Calculate exponential retry delay.
function calculateRetryDelay(attempts) {
    const delay =
        INITIAL_RETRY_DELAY_SECONDS *
        Math.pow(2, Math.max(0, attempts - 1));

    return Math.min(
        delay,
        MAX_RETRY_DELAY_SECONDS
    );
}


// Determine whether Microsoft Graph definitely rejected the request.
function isDefiniteGraphRejection(error) {
    const statusCode = Number(error?.statusCode);

    if (!Number.isInteger(statusCode)) {
        return false;
    }

    // HTTP 408 is treated as uncertain.
    // Other 4xx responses indicate that Graph rejected the request.
    return (
        statusCode >= 400 &&
        statusCode < 500 &&
        statusCode !== 408
    );
}


// Mark a successfully submitted notification as sent.
async function markNotificationSent(notification) {
    const [result] = await pool.execute(
        `UPDATE notification_outbox
         SET
            status = 'sent',
            sent_at = UTC_TIMESTAMP(),
            claim_token = NULL,
            claim_expires_at = NULL,
            last_error = NULL
         WHERE id = ?
           AND status = 'processing'
           AND claim_token = ?`,
        [
            notification.id,
            notification.claimToken
        ]
    );

    if (result.affectedRows !== 1) {
        throw new Error(
            "Graph accepted the email, but the notification's database claim could not be confirmed."
        );
    }
}


// Move uncertain delivery outcomes to manual review.
async function markNotificationNeedsReview(notification, error) {
    const safeErrorMessage = String(
        error?.message ||
        "Email delivery outcome is uncertain. Manual review required."
    ).slice(0, 2000);

    const [result] = await pool.execute(
        `UPDATE notification_outbox
         SET
            status = 'needs_review',
            last_error = ?,
            claim_token = NULL,
            claim_expires_at = NULL
         WHERE id = ?
           AND status = 'processing'
           AND claim_token = ?`,
        [
            safeErrorMessage,
            notification.id,
            notification.claimToken
        ]
    );

    if (result.affectedRows !== 1) {
        console.error(
            `Notification ${notification.id} could not be moved to manual review. Its expired claim will be handled by the worker.`
        );

        return false;
    }

    console.warn(
        `Notification ${notification.id} requires manual delivery review.`
    );

    return true;
}


// Record a definite failure and schedule a retry.
async function markNotificationFailed(notification, error) {
    const attempts = notification.attempts;
    const maxAttempts = notification.max_attempts;

    const permanentlyFailed = attempts >= maxAttempts;

    const nextStatus = permanentlyFailed
        ? "failed"
        : "pending";

    const retryDelay = calculateRetryDelay(attempts);

    const safeErrorMessage = String(
        error?.message || "Unknown notification error"
    ).slice(0, 2000);

    const [result] = await pool.execute(
        `UPDATE notification_outbox
         SET
            status = ?,
            available_at = CASE
                WHEN ? = 'pending'
                THEN DATE_ADD(
                    NOW(),
                    INTERVAL ${retryDelay} SECOND
                )
                ELSE available_at
            END,
            last_error = ?,
            claim_token = NULL,
            claim_expires_at = NULL
         WHERE id = ?
           AND status = 'processing'
           AND claim_token = ?`,
        [
            nextStatus,
            nextStatus,
            safeErrorMessage,
            notification.id,
            notification.claimToken
        ]
    );

    if (result.affectedRows !== 1) {
        console.error(
            `Could not update notification ${notification.id}: claim ownership was lost.`
        );

        return false;
    }

    if (permanentlyFailed) {
        console.error(
            `Notification ${notification.id} permanently failed after ${attempts} attempts.`
        );
    } else {
        console.log(
            `Notification ${notification.id} scheduled for retry in ${retryDelay} seconds.`
        );
    }

    return true;
}


// Process one claimed notification.
async function processNotification(notification) {
    const heartbeat = startClaimHeartbeat(notification);

    let submissionStarted = false;
    let graphAccepted = false;

    try {
        if (notification.notification_type !== "ticket_created") {
            throw new Error(
                `Unsupported notification type: ${notification.notification_type}`
            );
        }

        const payload = parsePayload(notification.payload);

        // Prepare the confirmation email.
        const email = buildTicketCreatedEmail(payload);

        // Obtain a background Microsoft access token.
        const accessToken = await getBackgroundAccessToken();

        // Do not start an email submission if claim ownership is lost.
        if (heartbeat.hasLostClaim()) {
            throw new Error(
                "Notification claim was lost before email submission."
            );
        }

        // From this point, a network failure may leave delivery uncertain.
        submissionStarted = true;

        const result = await sendEmail(accessToken, {
            recipient: notification.recipient_email,
            subject: email.subject,
            body: email.body,
            bodyType: email.bodyType
        });

        graphAccepted = true;

        console.log(
            `Notification ${notification.id} submitted to Microsoft Graph.`
        );

        // If the heartbeat failed during submission, require manual review.
        if (heartbeat.hasLostClaim()) {
            await markNotificationNeedsReview(
                notification,
                new Error(
                    "Graph accepted the email, but the notification claim was lost during submission. Manual review required."
                )
            );

            return {
                success: false,
                needsReview: true,
                notificationId: notification.id
            };
        }

        try {
            await markNotificationSent(notification);

            return {
                success: true,
                notificationId: notification.id,
                message: result.message
            };

        } catch (databaseError) {
            console.error(
                `Notification ${notification.id} was accepted by Graph, but its sent status could not be saved:`,
                databaseError.message
            );

            await markNotificationNeedsReview(
                notification,
                databaseError
            );

            return {
                success: false,
                needsReview: true,
                notificationId: notification.id,
                message: "Graph accepted the email, but database confirmation failed. Manual review is required."
            };
        }

    } catch (error) {
        console.error(
            `Notification ${notification.id} processing failed:`,
            error.message
        );

        // Lost claim means the worker cannot safely continue normal processing.
        if (heartbeat.hasLostClaim()) {
            await markNotificationNeedsReview(
                notification,
                error
            );

            return {
                success: false,
                needsReview: true,
                notificationId: notification.id,
                message: error.message
            };
        }

        // Graph accepted the email, or the submission outcome is uncertain.
        const deliveryUncertain =
            graphAccepted ||
            (
                submissionStarted &&
                !isDefiniteGraphRejection(error)
            );

        if (deliveryUncertain) {
            await markNotificationNeedsReview(
                notification,
                error
            );

            return {
                success: false,
                needsReview: true,
                notificationId: notification.id,
                message: error.message
            };
        }

        // Failures before submission and definite Graph rejections
        // follow the normal retry policy.
        await markNotificationFailed(
            notification,
            error
        );

        return {
            success: false,
            notificationId: notification.id,
            message: error.message
        };

    } finally {
        heartbeat.stop();
    }
}


// Check the notification queue.
async function checkNotificationQueue() {
    if (isProcessing) {
        return;
    }

    isProcessing = true;

    try {
        const notification = await claimNotification();

        if (!notification) {
            return;
        }

        console.log(
            `Processing notification ${notification.id}, attempt ${notification.attempts}.`
        );

        await processNotification(notification);

    } catch (error) {
        console.error(
            "Notification worker error:",
            error.message
        );

    } finally {
        isProcessing = false;
    }
}


// Start automatic notification processing.
function startNotificationWorker() {
    if (notificationInterval) {
        console.log(
            "Notification worker is already running."
        );

        return;
    }

    console.log("Starting notification worker...");
    console.log("Notification polling interval: 10 seconds.");

    checkNotificationQueue();

    notificationInterval = setInterval(
        checkNotificationQueue,
        POLLING_INTERVAL
    );
}


// Stop automatic notification processing.
function stopNotificationWorker() {
    if (notificationInterval) {
        clearInterval(notificationInterval);
        notificationInterval = null;

        console.log("Notification worker stopped.");
    }
}


module.exports = {
    startNotificationWorker,
    stopNotificationWorker,
    checkNotificationQueue,
    claimNotification,
    processNotification,
    calculateRetryDelay,
    renewNotificationClaim,
    startClaimHeartbeat,
    markNotificationSent,
    markNotificationFailed,
    markNotificationNeedsReview,
    isDefiniteGraphRejection
};
