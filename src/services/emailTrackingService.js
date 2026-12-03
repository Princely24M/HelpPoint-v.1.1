
const pool = require("../database/connection");
const crypto = require("crypto");

const MAILBOX_KEY = "outlook-inbox";
const MAX_RETRY_ATTEMPTS = 5;
const RETRY_CLAIM_DURATION_MINUTES = 5;


// Save an email if it has not been recorded before.
async function recordEmail(email, detectionStatus) {
    const query = `
        INSERT IGNORE INTO email_polling_messages (
            graph_message_id,
            sender_email,
            subject,
            received_at,
            detection_status
        )
        VALUES (?, ?, ?, ?, ?)
    `;

    const values = [
        email.messageId,
        email.sender,
        email.subject,
        email.receivedDateTime
            ? new Date(email.receivedDateTime)
                .toISOString()
                .slice(0, 19)
                .replace("T", " ")
            : null,
        detectionStatus
    ];

    const [result] = await pool.execute(query, values);

    return result.affectedRows === 1;
}


// Check whether an email has already been recorded.
async function emailExists(messageId) {
    const [rows] = await pool.execute(
        `SELECT id
         FROM email_polling_messages
         WHERE graph_message_id = ?
         LIMIT 1`,
        [messageId]
    );

    return rows.length > 0;
}


// Check whether tracking records exist.
async function hasTrackedEmails() {
    const [rows] = await pool.execute(
        `SELECT COUNT(*) AS total
         FROM email_polling_messages`
    );

    return Number(rows[0].total) > 0;
}


// Retrieve saved synchronisation state.
async function getSyncState() {
    const [rows] = await pool.execute(
        `SELECT mailbox_key, delta_link, sync_status, last_checked_at
         FROM email_poll_state
         WHERE mailbox_key = ?
         LIMIT 1`,
        [MAILBOX_KEY]
    );

    return rows.length > 0 ? rows[0] : null;
}


// Save the latest Delta Link.
async function saveSyncState(deltaLink, syncStatus = "completed") {
    if (!deltaLink) {
        throw new Error(
            "Cannot save an empty Microsoft Graph Delta Link."
        );
    }

    const query = `
        INSERT INTO email_poll_state (
            mailbox_key,
            last_checked_at,
            delta_link,
            sync_status
        )
        VALUES (?, UTC_TIMESTAMP(3), ?, ?)
        ON DUPLICATE KEY UPDATE
            last_checked_at = UTC_TIMESTAMP(3),
            delta_link = ?,
            sync_status = ?
    `;

    await pool.execute(query, [
        MAILBOX_KEY,
        deltaLink,
        syncStatus,
        deltaLink,
        syncStatus
    ]);
}


// Update synchronisation status without replacing the Delta Link.
async function updateSyncStatus(syncStatus) {
    const query = `
        INSERT INTO email_poll_state (
            mailbox_key,
            last_checked_at,
            sync_status
        )
        VALUES (?, UTC_TIMESTAMP(3), ?)
        ON DUPLICATE KEY UPDATE
            last_checked_at = UTC_TIMESTAMP(3),
            sync_status = ?
    `;

    await pool.execute(query, [
        MAILBOX_KEY,
        syncStatus,
        syncStatus
    ]);
}


// Reset an expired Delta Link.
async function resetSyncState() {
    const query = `
        INSERT INTO email_poll_state (
            mailbox_key,
            last_checked_at,
            delta_link,
            sync_status
        )
        VALUES (?, UTC_TIMESTAMP(3), NULL, 'initial_sync')
        ON DUPLICATE KEY UPDATE
            last_checked_at = UTC_TIMESTAMP(3),
            delta_link = NULL,
            sync_status = 'initial_sync'
    `;

    await pool.execute(query, [MAILBOX_KEY]);

    console.log(
        "Delta Link reset. A fresh inbox synchronisation is required."
    );
}


// Update sender validation result during initial processing.
async function updateSenderValidation(messageId, status) {
    const allowedStatuses = ["approved", "rejected"];

    if (!allowedStatuses.includes(status)) {
        throw new Error("Invalid sender validation status.");
    }

    await pool.execute(
        `UPDATE email_polling_messages
         SET sender_validation_status = ?
         WHERE graph_message_id = ?`,
        [status, messageId]
    );
}


// Update sender validation only if this worker owns an active retry claim.
async function updateClaimedSenderValidation(
    messageId,
    claimToken,
    status
) {
    const allowedStatuses = ["approved", "rejected"];

    if (!messageId || !claimToken) {
        throw new Error(
            "Message ID and retry claim token are required."
        );
    }

    if (!allowedStatuses.includes(status)) {
        throw new Error(
            "Invalid sender validation status."
        );
    }

    const [result] = await pool.execute(
        `UPDATE email_polling_messages
         SET sender_validation_status = ?
         WHERE graph_message_id = ?
           AND retry_claim_token = ?
           AND retry_claim_expires_at > UTC_TIMESTAMP()`,
        [
            status,
            messageId,
            claimToken
        ]
    );

    if (result.affectedRows !== 1) {
        throw new Error(
            "Sender validation update rejected. Claim ownership may have expired or changed."
        );
    }

    return true;
}


// Record an initial processing attempt.
// Retry attempts are recorded atomically by claimFailedEmail().
async function recordProcessingAttempt(messageId) {
    const [result] = await pool.execute(
        `UPDATE email_polling_messages
         SET retry_count = retry_count + 1,
             last_attempt_at = UTC_TIMESTAMP(),
             processing_status = 'pending',
             processing_error = NULL
         WHERE graph_message_id = ?
           AND retry_count < ?
           AND processing_status = 'not_started'`,
        [messageId, MAX_RETRY_ATTEMPTS]
    );

    if (result.affectedRows !== 1) {
        throw new Error(
            "Initial processing attempt could not be recorded."
        );
    }
}


// Atomically claim a failed email for retry.
async function claimFailedEmail(messageId) {
    if (!messageId) {
        throw new Error("A Graph message ID is required.");
    }

    const claimToken = crypto.randomUUID();

    const query = `
        UPDATE email_polling_messages
        SET
            retry_claim_token = ?,
            retry_claimed_at = UTC_TIMESTAMP(),
            retry_claim_expires_at = DATE_ADD(
                UTC_TIMESTAMP(),
                INTERVAL ${RETRY_CLAIM_DURATION_MINUTES} MINUTE
            ),
            retry_count = retry_count + 1,
            last_attempt_at = UTC_TIMESTAMP(),
            processing_status = 'pending',
            processing_error = NULL
        WHERE graph_message_id = ?
          AND detection_status = 'detected'
          AND sender_validation_status = 'approved'
          AND retry_count < ?
          AND (
              processing_status = 'failed'
              OR (
                  processing_status = 'pending'
                  AND retry_claim_expires_at <= UTC_TIMESTAMP()
              )
          )
          AND (
              retry_claim_expires_at IS NULL
              OR retry_claim_expires_at <= UTC_TIMESTAMP()
          )
          AND (
              last_attempt_at IS NULL
              OR last_attempt_at <= DATE_SUB(
                  UTC_TIMESTAMP(),
                  INTERVAL 30 SECOND
              )
          )
    `;

    const [result] = await pool.execute(query, [
        claimToken,
        messageId,
        MAX_RETRY_ATTEMPTS
    ]);

    if (result.affectedRows !== 1) {
        return null;
    }

    return claimToken;
}


// Release a retry claim after processing.
async function releaseRetryClaim(messageId, claimToken) {
    if (!messageId || !claimToken) {
        throw new Error(
            "Message ID and retry claim token are required."
        );
    }

    const [result] = await pool.execute(
        `UPDATE email_polling_messages
         SET retry_claim_token = NULL,
             retry_claimed_at = NULL,
             retry_claim_expires_at = NULL
         WHERE graph_message_id = ?
           AND retry_claim_token = ?`,
        [messageId, claimToken]
    );

    return result.affectedRows === 1;
}


// Update email processing result during initial processing.
async function updateProcessingStatus(
    messageId,
    status,
    error = null
) {
    const allowedStatuses = [
        "not_started",
        "pending",
        "ticket_created",
        "rejected",
        "failed"
    ];

    if (!allowedStatuses.includes(status)) {
        throw new Error("Invalid email processing status.");
    }

    await pool.execute(
        `UPDATE email_polling_messages
         SET processing_status = ?,
             processing_error = ?
         WHERE graph_message_id = ?`,
        [status, error, messageId]
    );
}


// Update processing status only if this worker owns an active retry claim.
async function updateClaimedProcessingStatus(
    messageId,
    claimToken,
    status,
    error = null
) {
    const allowedStatuses = [
        "pending",
        "ticket_created",
        "rejected",
        "failed"
    ];

    if (!messageId || !claimToken) {
        throw new Error(
            "Message ID and retry claim token are required."
        );
    }

    if (!allowedStatuses.includes(status)) {
        throw new Error("Invalid email processing status.");
    }

    const [result] = await pool.execute(
        `UPDATE email_polling_messages
         SET processing_status = ?,
             processing_error = ?
         WHERE graph_message_id = ?
           AND retry_claim_token = ?
           AND retry_claim_expires_at > UTC_TIMESTAMP()`,
        [
            status,
            error,
            messageId,
            claimToken
        ]
    );

    if (result.affectedRows !== 1) {
        throw new Error(
            "Retry status update rejected. Claim ownership may have expired or changed."
        );
    }

    return true;
}


// Extend an active retry claim.
async function renewRetryClaim(messageId, claimToken) {
    if (!messageId || !claimToken) {
        throw new Error(
            "Message ID and retry claim token are required."
        );
    }

    const [result] = await pool.execute(
        `UPDATE email_polling_messages
         SET retry_claimed_at = UTC_TIMESTAMP(),
             retry_claim_expires_at = DATE_ADD(
                 UTC_TIMESTAMP(),
                 INTERVAL ${RETRY_CLAIM_DURATION_MINUTES} MINUTE
             )
         WHERE graph_message_id = ?
           AND retry_claim_token = ?
           AND retry_claim_expires_at > UTC_TIMESTAMP()`,
        [
            messageId,
            claimToken
        ]
    );

    if (result.affectedRows !== 1) {
        throw new Error(
            "Retry claim renewal failed. The claim may have expired or changed ownership."
        );
    }

    return true;
}


// Retrieve emails eligible for retry.
async function getFailedEmails() {
    const [rows] = await pool.execute(
        `SELECT
            graph_message_id,
            sender_email,
            subject,
            received_at,
            retry_count,
            last_attempt_at,
            retry_claim_expires_at
         FROM email_polling_messages
         WHERE detection_status = 'detected'
           AND sender_validation_status = 'approved'
           AND retry_count < ?
           AND (
               processing_status = 'failed'
               OR (
                   processing_status = 'pending'
                   AND retry_claim_expires_at <= UTC_TIMESTAMP()
               )
           )
           AND (
               retry_claim_expires_at IS NULL
               OR retry_claim_expires_at <= UTC_TIMESTAMP()
           )
           AND (
               last_attempt_at IS NULL
               OR last_attempt_at <= DATE_SUB(
                   UTC_TIMESTAMP(),
                   INTERVAL 30 SECOND
               )
           )
         ORDER BY first_seen_at ASC`,
        [MAX_RETRY_ATTEMPTS]
    );

    return rows;
}


module.exports = {
    recordEmail,
    emailExists,
    hasTrackedEmails,
    getSyncState,
    saveSyncState,
    updateSyncStatus,
    resetSyncState,
    updateSenderValidation,
    updateClaimedSenderValidation,
    updateProcessingStatus,
    updateClaimedProcessingStatus,
    renewRetryClaim,
    recordProcessingAttempt,
    claimFailedEmail,
    releaseRetryClaim,
    getFailedEmails,
    MAX_RETRY_ATTEMPTS,
    MAILBOX_KEY,
    RETRY_CLAIM_DURATION_MINUTES
};
