
require("dotenv").config();

const mysql = require("mysql2/promise");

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
    queueLimit: 0
});

module.exports = testPool;
