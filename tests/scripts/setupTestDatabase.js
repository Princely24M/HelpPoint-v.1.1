
require("dotenv").config();

const mysql = require("mysql2/promise");
const fs = require("fs");

const TEST_DATABASE_NAME = "ticket_management_system_test";

// Configure SSL for TiDB Cloud.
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

async function setupTestDatabase() {
    let connection;

    try {
        // Safety checks.
        if (!process.env.DB_NAME) {
            throw new Error("DB_NAME is not configured.");
        }

        if (process.env.DB_NAME === TEST_DATABASE_NAME) {
            throw new Error(
                "Safety check failed: test database matches the application database."
            );
        }

        if (!process.env.DB_HOST || !process.env.DB_USER) {
            throw new Error(
                "Database host and username must be configured."
            );
        }

        if (!process.env.DB_PASSWORD) {
            throw new Error("DB_PASSWORD is not configured.");
        }

        if (!process.env.DB_PORT && !process.env.DB_HOST) {
            throw new Error("Database connection settings are incomplete.");
        }

        connection = await mysql.createConnection({
            host: process.env.DB_HOST,
            port: Number(process.env.DB_PORT || 3306),
            user: process.env.DB_USER,
            password: process.env.DB_PASSWORD,
            database: TEST_DATABASE_NAME,

            ...(ssl ? { ssl } : {})
        });

        console.log(`Connected to ${TEST_DATABASE_NAME}`);

        // Create the staff table.
        await connection.query(`
            CREATE TABLE IF NOT EXISTS staff_users (
                id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,

                microsoft_tenant_id VARCHAR(36)
                    COLLATE utf8mb4_unicode_ci NOT NULL,

                microsoft_user_id VARCHAR(36)
                    COLLATE utf8mb4_unicode_ci NOT NULL,

                full_name VARCHAR(150)
                    COLLATE utf8mb4_unicode_ci NOT NULL,

                email VARCHAR(255)
                    COLLATE utf8mb4_unicode_ci NOT NULL,

                role ENUM('admin', 'support')
                    COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'support',

                is_active TINYINT(1) NOT NULL DEFAULT 1,

                created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,

                updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
                    ON UPDATE CURRENT_TIMESTAMP,

                PRIMARY KEY (id),

                UNIQUE KEY uq_staff_microsoft_identity (
                    microsoft_tenant_id,
                    microsoft_user_id
                ),

                KEY idx_staff_email (email),
                KEY idx_staff_role (role),
                KEY idx_staff_active (is_active)

            ) ENGINE=InnoDB
            DEFAULT CHARSET=utf8mb4
            COLLATE=utf8mb4_unicode_ci;
        `);

        console.log("Test staff_users table is ready.");

        // Create the tickets table with staff assignment support.
        await connection.query(`
            CREATE TABLE IF NOT EXISTS tickets (
                id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,

                ticket_number VARCHAR(30)
                    COLLATE utf8mb4_unicode_ci NOT NULL,

                requester_name VARCHAR(150)
                    COLLATE utf8mb4_unicode_ci NOT NULL,

                requester_email VARCHAR(255)
                    COLLATE utf8mb4_unicode_ci NOT NULL,

                title VARCHAR(255)
                    COLLATE utf8mb4_unicode_ci NOT NULL,

                description LONGTEXT
                    COLLATE utf8mb4_unicode_ci NOT NULL,

                category VARCHAR(100)
                    COLLATE utf8mb4_unicode_ci DEFAULT 'General Support',

                priority VARCHAR(20)
                    COLLATE utf8mb4_unicode_ci DEFAULT 'Normal',

                status VARCHAR(30)
                    COLLATE utf8mb4_unicode_ci DEFAULT 'Open',

                source VARCHAR(20)
                    COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'email',

                assigned_staff_id BIGINT UNSIGNED DEFAULT NULL,

                created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,

                updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
                    ON UPDATE CURRENT_TIMESTAMP,

                PRIMARY KEY (id),

                UNIQUE KEY ticket_number (ticket_number),

                KEY idx_requester_email (requester_email),
                KEY idx_status (status),
                KEY idx_created_at (created_at),
                KEY idx_ticket_assigned_staff (assigned_staff_id),

                CONSTRAINT fk_ticket_assigned_staff
                    FOREIGN KEY (assigned_staff_id)
                    REFERENCES staff_users (id)
                    ON DELETE RESTRICT
                    ON UPDATE RESTRICT

            ) ENGINE=InnoDB
            DEFAULT CHARSET=utf8mb4
            COLLATE=utf8mb4_unicode_ci;
        `);

        console.log("Test tickets table is ready.");
        console.log("Staff assignment relationship is configured.");

        // Create the assignment audit-history table.
        await connection.query(`
            CREATE TABLE IF NOT EXISTS ticket_assignment_history (
                id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,

                ticket_id BIGINT UNSIGNED NOT NULL,

                previous_staff_id BIGINT UNSIGNED DEFAULT NULL,

                new_staff_id BIGINT UNSIGNED DEFAULT NULL,

                changed_by BIGINT UNSIGNED NOT NULL,

                changed_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,

                PRIMARY KEY (id),

                KEY idx_assignment_history_ticket (
                    ticket_id,
                    changed_at
                ),

                KEY idx_assignment_history_previous_staff (
                    previous_staff_id
                ),

                KEY idx_assignment_history_new_staff (
                    new_staff_id
                ),

                KEY idx_assignment_history_actor (
                    changed_by
                ),

                CONSTRAINT fk_assignment_history_ticket
                    FOREIGN KEY (ticket_id)
                    REFERENCES tickets (id)
                    ON DELETE RESTRICT
                    ON UPDATE RESTRICT,

                CONSTRAINT fk_assignment_history_previous_staff
                    FOREIGN KEY (previous_staff_id)
                    REFERENCES staff_users (id)
                    ON DELETE RESTRICT
                    ON UPDATE RESTRICT,

                CONSTRAINT fk_assignment_history_new_staff
                    FOREIGN KEY (new_staff_id)
                    REFERENCES staff_users (id)
                    ON DELETE RESTRICT
                    ON UPDATE RESTRICT,

                CONSTRAINT fk_assignment_history_actor
                    FOREIGN KEY (changed_by)
                    REFERENCES staff_users (id)
                    ON DELETE RESTRICT
                    ON UPDATE RESTRICT

            ) ENGINE=InnoDB
            DEFAULT CHARSET=utf8mb4
            COLLATE=utf8mb4_unicode_ci;
        `);

        console.log("Test ticket_assignment_history table is ready.");

        console.log("\nTest database setup completed successfully.");

    } catch (error) {
        console.error(
            "Test database setup failed:",
            error.message
        );

        process.exitCode = 1;

    } finally {
        if (connection) {
            await connection.end();
        }
    }
}

setupTestDatabase();
