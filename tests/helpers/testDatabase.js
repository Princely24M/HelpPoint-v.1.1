
require("dotenv").config();

const mysql = require("mysql2/promise");
const fs = require("fs");

const TEST_DATABASE_NAME = "ticket_management_system_test";

// Refuse to create a test connection if the application database
// is configured to use the test database.
if (!process.env.DB_NAME) {
    throw new Error("DB_NAME is not configured.");
}

if (process.env.DB_NAME === TEST_DATABASE_NAME) {
    throw new Error(
        "Safety check failed: application database and test database must be different."
    );
}

if (!process.env.DB_HOST || !process.env.DB_USER) {
    throw new Error("Database host and user must be configured.");
}

// Apply the same SSL configuration used by the application.
const sslEnabled = process.env.DB_SSL === "true";

let ssl;

if (sslEnabled) {
    let ca;

    if (process.env.DB_SSL_CA_BASE64) {
        ca = Buffer.from(
            process.env.DB_SSL_CA_BASE64,
            "base64"
        ).toString("utf8");
    } else if (process.env.DB_SSL_CA_PATH) {
        ca = fs.readFileSync(
            process.env.DB_SSL_CA_PATH,
            "utf8"
        );
    }

    ssl = {
        minVersion: "TLSv1.2",
        rejectUnauthorized: true,
        ...(ca ? { ca } : {})
    };
}

// Always connect to the explicitly named test database.
// Never use DB_NAME for this connection.
const testPool = mysql.createPool({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: TEST_DATABASE_NAME,

    waitForConnections: true,
    connectionLimit: 5,
    queueLimit: 0,

    ...(ssl ? { ssl } : {})
});

module.exports = testPool;
