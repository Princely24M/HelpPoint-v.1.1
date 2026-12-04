
const mysql = require("mysql2/promise");
const fs = require("fs");

// Enable SSL only when DB_SSL=true.
const sslEnabled = process.env.DB_SSL === "true";

let ssl;

if (sslEnabled) {
    let ca;

    // Prefer a Base64 certificate from the hosting environment.
    if (process.env.DB_SSL_CA_BASE64) {
        ca = Buffer.from(
            process.env.DB_SSL_CA_BASE64,
            "base64"
        ).toString("utf8");
    }
    // Alternatively, read the certificate from a local file.
    else if (process.env.DB_SSL_CA_PATH) {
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

const pool = mysql.createPool({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0,
    ...(ssl ? { ssl } : {})
});

module.exports = pool;
