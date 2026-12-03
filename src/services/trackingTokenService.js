
const crypto = require("crypto");
const pool = require("../database/connection");

const TOKEN_EXPIRY_DAYS = 30;
const ENCRYPTION_ALGORITHM = "aes-256-gcm";

// Retrieve and validate the encryption key.
function getEncryptionKey() {
    const key = process.env.TRACKING_TOKEN_ENCRYPTION_KEY;

    if (!key || !/^[a-f0-9]{64}$/i.test(key)) {
        throw new Error(
            "TRACKING_TOKEN_ENCRYPTION_KEY is missing or invalid."
        );
    }

    return Buffer.from(key, "hex");
}

// Generate a cryptographically secure tracking token.
function generateToken() {
    return crypto.randomBytes(32).toString("base64url");
}

// Create a SHA-256 hash of the token.
function hashToken(token) {
    if (!token || typeof token !== "string") {
        throw new Error("A valid tracking token is required.");
    }

    return crypto
        .createHash("sha256")
        .update(token, "utf8")
        .digest("hex");
}

// Encrypt the original token using AES-256-GCM.
function encryptToken(token) {
    const key = getEncryptionKey();
    const iv = crypto.randomBytes(12);

    const cipher = crypto.createCipheriv(
        ENCRYPTION_ALGORITHM,
        key,
        iv
    );

    let encrypted = cipher.update(token, "utf8", "base64");
    encrypted += cipher.final("base64");

    return {
        version: 1,
        algorithm: ENCRYPTION_ALGORITHM,
        iv: iv.toString("base64"),
        authTag: cipher.getAuthTag().toString("base64"),
        ciphertext: encrypted
    };
}

// Decrypt an encrypted tracking token.
function decryptToken(encryptedData) {
    if (
        !encryptedData ||
        encryptedData.version !== 1 ||
        encryptedData.algorithm !== ENCRYPTION_ALGORITHM ||
        !encryptedData.iv ||
        !encryptedData.authTag ||
        !encryptedData.ciphertext
    ) {
        throw new Error("Invalid encrypted tracking token.");
    }

    const key = getEncryptionKey();

    const decipher = crypto.createDecipheriv(
        ENCRYPTION_ALGORITHM,
        key,
        Buffer.from(encryptedData.iv, "base64")
    );

    decipher.setAuthTag(
        Buffer.from(encryptedData.authTag, "base64")
    );

    let decrypted = decipher.update(
        encryptedData.ciphertext,
        "base64",
        "utf8"
    );

    decrypted += decipher.final("utf8");

    return decrypted;
}

// Generate a token and prepare its secure representations.
function generateTrackingToken() {
    const token = generateToken();

    return {
        token,
        tokenHash: hashToken(token),
        encryptedToken: encryptToken(token)
    };
}

// Create and store a tracking token inside an existing transaction.
async function createTrackingToken(connection, ticketId) {
    if (!connection || !ticketId) {
        throw new Error(
            "A database connection and ticket ID are required."
        );
    }

    const generated = generateTrackingToken();

    const expiresAt = new Date(
        Date.now() + TOKEN_EXPIRY_DAYS * 24 * 60 * 60 * 1000
    );

    const mysqlExpiresAt = expiresAt
        .toISOString()
        .slice(0, 19)
        .replace("T", " ");

    await connection.execute(
        `INSERT INTO ticket_access_tokens (
            ticket_id,
            token_hash,
            expires_at
        ) VALUES (?, ?, ?)`,
        [
            ticketId,
            generated.tokenHash,
            mysqlExpiresAt
        ]
    );

    return {
        token: generated.token,
        encryptedToken: generated.encryptedToken,
        expiresAt: mysqlExpiresAt
    };
}

// Verify an employee tracking token.
async function verifyTrackingToken(token) {
    if (
        typeof token !== "string" ||
        !/^[A-Za-z0-9_-]{43}$/.test(token)
    ) {
        return null;
    }

    const tokenHash = hashToken(token);

    const [rows] = await pool.execute(
        `SELECT
            id,
            ticket_id,
            expires_at
         FROM ticket_access_tokens
         WHERE token_hash = ?
           AND revoked_at IS NULL
           AND expires_at > UTC_TIMESTAMP()
         LIMIT 1`,
        [tokenHash]
    );

    if (rows.length !== 1) {
        return null;
    }

    const accessToken = rows[0];

    // Update access time only while the token remains valid.
    const [updateResult] = await pool.execute(
        `UPDATE ticket_access_tokens
         SET last_accessed_at = UTC_TIMESTAMP()
         WHERE id = ?
           AND revoked_at IS NULL
           AND expires_at > UTC_TIMESTAMP()`,
        [accessToken.id]
    );

    if (updateResult.affectedRows !== 1) {
        return null;
    }

    return {
        ticketId: accessToken.ticket_id,
        expiresAt: accessToken.expires_at
    };
}

// Revoke all tracking tokens for a ticket.
async function revokeTrackingTokens(connection, ticketId) {
    if (!connection || !ticketId) {
        throw new Error(
            "A database connection and ticket ID are required."
        );
    }

    const [result] = await connection.execute(
        `UPDATE ticket_access_tokens
         SET revoked_at = UTC_TIMESTAMP()
         WHERE ticket_id = ?
           AND revoked_at IS NULL`,
        [ticketId]
    );

    return result.affectedRows;
}

module.exports = {
    generateTrackingToken,
    createTrackingToken,
    decryptToken,
    verifyTrackingToken,
    revokeTrackingTokens
};
