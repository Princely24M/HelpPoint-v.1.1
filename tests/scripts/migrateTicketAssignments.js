
const dotenv = require("dotenv");
const mysql = require("mysql2/promise");
const path = require("path");

dotenv.config({
    path: path.resolve(__dirname, "../../.env")
});

const EXPECTED_DATABASE = "ticket_management_system";

const REQUIRED_ENV = [
    "DB_HOST",
    "DB_USER",
    "DB_PASSWORD",
    "DB_NAME"
];

function validateEnvironment() {
    const missing = REQUIRED_ENV.filter(
        (key) => !process.env[key]
    );

    if (missing.length > 0) {
        throw new Error(
            `Missing required environment variables: ${missing.join(", ")}`
        );
    }

    if (process.env.DB_NAME !== EXPECTED_DATABASE) {
        throw new Error(
            `Safety check failed. Expected ${EXPECTED_DATABASE}, received ${process.env.DB_NAME}.`
        );
    }
}

async function getSchemaState(connection) {
    const [tables] = await connection.execute(
        `SELECT TABLE_NAME, ENGINE
         FROM information_schema.TABLES
         WHERE TABLE_SCHEMA = ?
           AND TABLE_NAME IN (
               'tickets',
               'staff_users',
               'ticket_assignment_history'
           )`,
        [EXPECTED_DATABASE]
    );

    const [columns] = await connection.execute(
        `SELECT COLUMN_NAME, COLUMN_TYPE, IS_NULLABLE
         FROM information_schema.COLUMNS
         WHERE TABLE_SCHEMA = ?
           AND TABLE_NAME = 'tickets'
           AND COLUMN_NAME = 'assigned_staff_id'`,
        [EXPECTED_DATABASE]
    );

    const [indexes] = await connection.execute(
        `SELECT INDEX_NAME, COLUMN_NAME, NON_UNIQUE
         FROM information_schema.STATISTICS
         WHERE TABLE_SCHEMA = ?
           AND TABLE_NAME = 'tickets'
           AND INDEX_NAME = 'idx_ticket_assigned_staff'`,
        [EXPECTED_DATABASE]
    );

    const [foreignKeys] = await connection.execute(
        `SELECT
            CONSTRAINT_NAME,
            REFERENCED_TABLE_NAME,
            REFERENCED_COLUMN_NAME
         FROM information_schema.KEY_COLUMN_USAGE
         WHERE TABLE_SCHEMA = ?
           AND TABLE_NAME = 'tickets'
           AND CONSTRAINT_NAME = 'fk_ticket_assigned_staff'`,
        [EXPECTED_DATABASE]
    );

    return {
        tables,
        columns,
        indexes,
        foreignKeys
    };
}

function validateBaseline(state) {
    const tableNames = state.tables.map(
        (table) => table.TABLE_NAME
    );

    for (const requiredTable of ["tickets", "staff_users"]) {
        if (!tableNames.includes(requiredTable)) {
            throw new Error(
                `Required table ${requiredTable} does not exist.`
            );
        }
    }

    for (const table of state.tables) {
        if (
            ["tickets", "staff_users"].includes(table.TABLE_NAME) &&
            table.ENGINE !== "InnoDB"
        ) {
            throw new Error(
                `${table.TABLE_NAME} must use InnoDB.`
            );
        }
    }

    const assignmentAlreadyExists =
        state.columns.length > 0 ||
        state.indexes.length > 0 ||
        state.foreignKeys.length > 0 ||
        tableNames.includes("ticket_assignment_history");

    if (assignmentAlreadyExists) {
        throw new Error(
            "Assignment-related schema objects already exist. " +
            "Migration stopped to prevent an unsafe or duplicate change. " +
            "Inspect the live schema before proceeding."
        );
    }
}

async function verifyKeyColumnTypes(connection) {
    const [rows] = await connection.execute(
        `SELECT TABLE_NAME, COLUMN_NAME, COLUMN_TYPE
         FROM information_schema.COLUMNS
         WHERE TABLE_SCHEMA = ?
           AND (
               (TABLE_NAME = 'tickets' AND COLUMN_NAME = 'id')
               OR
               (TABLE_NAME = 'staff_users' AND COLUMN_NAME = 'id')
           )`,
        [EXPECTED_DATABASE]
    );

    for (const tableName of ["tickets", "staff_users"]) {
        const column = rows.find(
            (row) =>
                row.TABLE_NAME === tableName &&
                row.COLUMN_NAME === "id"
        );

        if (
            !column ||
            column.COLUMN_TYPE.toLowerCase() !== "bigint unsigned"
        ) {
            throw new Error(
                `Unexpected ${tableName}.id type. Expected BIGINT UNSIGNED.`
            );
        }
    }
}

async function applyMigration(connection) {
    console.log("\nAdding ticket assignment column and foreign key...");

    await connection.execute(
        `ALTER TABLE tickets
            ADD COLUMN assigned_staff_id BIGINT UNSIGNED NULL DEFAULT NULL
                AFTER source,
            ADD KEY idx_ticket_assigned_staff (assigned_staff_id),
            ADD CONSTRAINT fk_ticket_assigned_staff
                FOREIGN KEY (assigned_staff_id)
                REFERENCES staff_users(id)
                ON DELETE RESTRICT
                ON UPDATE RESTRICT`
    );

    console.log("Ticket assignment column added.");

    console.log("\nCreating assignment history table...");

    await connection.execute(
        `CREATE TABLE ticket_assignment_history (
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
                REFERENCES tickets(id)
                ON DELETE RESTRICT
                ON UPDATE RESTRICT,

            CONSTRAINT fk_assignment_history_previous_staff
                FOREIGN KEY (previous_staff_id)
                REFERENCES staff_users(id)
                ON DELETE RESTRICT
                ON UPDATE RESTRICT,

            CONSTRAINT fk_assignment_history_new_staff
                FOREIGN KEY (new_staff_id)
                REFERENCES staff_users(id)
                ON DELETE RESTRICT
                ON UPDATE RESTRICT,

            CONSTRAINT fk_assignment_history_actor
                FOREIGN KEY (changed_by)
                REFERENCES staff_users(id)
                ON DELETE RESTRICT
                ON UPDATE RESTRICT

        ) ENGINE=InnoDB
          DEFAULT CHARSET=utf8mb4
          COLLATE=utf8mb4_unicode_ci`
    );

    console.log("Assignment history table created.");
}

async function verifyMigration(connection) {
    const state = await getSchemaState(connection);

    const tableNames = state.tables.map(
        (table) => table.TABLE_NAME
    );

    const column = state.columns[0];

    if (
        !column ||
        column.COLUMN_TYPE.toLowerCase() !== "bigint unsigned" ||
        column.IS_NULLABLE !== "YES"
    ) {
        throw new Error(
            "Post-migration verification failed for assigned_staff_id."
        );
    }

    if (state.indexes.length !== 1) {
        throw new Error(
            "Post-migration verification failed for assignment index."
        );
    }

    const foreignKey = state.foreignKeys[0];

    if (
        !foreignKey ||
        foreignKey.REFERENCED_TABLE_NAME !== "staff_users" ||
        foreignKey.REFERENCED_COLUMN_NAME !== "id"
    ) {
        throw new Error(
            "Post-migration verification failed for assignment foreign key."
        );
    }

    if (!tableNames.includes("ticket_assignment_history")) {
        throw new Error(
            "Post-migration verification failed for history table."
        );
    }

    const [historyForeignKeys] = await connection.execute(
        `SELECT CONSTRAINT_NAME
         FROM information_schema.TABLE_CONSTRAINTS
         WHERE TABLE_SCHEMA = ?
           AND TABLE_NAME = 'ticket_assignment_history'
           AND CONSTRAINT_TYPE = 'FOREIGN KEY'`,
        [EXPECTED_DATABASE]
    );

    if (historyForeignKeys.length !== 4) {
        throw new Error(
            "Expected four foreign keys on ticket_assignment_history."
        );
    }

    console.log("\nPost-migration verification passed.");
    console.log("assigned_staff_id: BIGINT UNSIGNED, nullable");
    console.log("Assignment index: present");
    console.log("Assignment foreign key: present");
    console.log("Assignment history table: present");
    console.log("History foreign keys: 4");
}

async function main() {
    let connection;

    try {
        validateEnvironment();

        console.log("\nTicket assignment migration");
        console.log(`Target database: ${EXPECTED_DATABASE}`);

        connection = await mysql.createConnection({
            host: process.env.DB_HOST,
            port: Number(process.env.DB_PORT || 3306),
            user: process.env.DB_USER,
            password: process.env.DB_PASSWORD,
            database: EXPECTED_DATABASE
        });

        const [databaseRows] = await connection.execute(
            "SELECT DATABASE() AS databaseName"
        );

        if (
            databaseRows[0].databaseName !== EXPECTED_DATABASE
        ) {
            throw new Error(
                "Connected database does not match the expected live database."
            );
        }

        console.log("Database connection verified.");

        const state = await getSchemaState(connection);

        validateBaseline(state);
await verifyKeyColumnTypes(connection);

console.log("Live schema preflight passed.");

if (!process.argv.includes("--execute")) {
    console.log("\nPreflight only. No database changes were made.");
    console.log(
        "Execution requires the explicit --execute argument and approval."
    );
    return;
}

        console.log(
            "\nThis script is prepared to make live schema changes."
        );

        await applyMigration(connection);
        await verifyMigration(connection);

        console.log(
            "\nTicket assignment migration completed successfully."
        );
    } catch (error) {
        console.error("\nMigration stopped:");
        console.error(error.message);

        console.error(
            "\nIf a DDL operation already succeeded, inspect the live schema " +
            "before attempting another run. MySQL DDL is not fully transactional."
        );

        process.exitCode = 1;
    } finally {
        if (connection) {
            await connection.end();
        }
    }
}

main();
