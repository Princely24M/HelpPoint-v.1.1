const dotenv = require("dotenv");
const mysql = require("mysql2/promise");
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

dotenv.config({ path: path.resolve(__dirname, "../../.env") });

const databaseName = process.env.DB_NAME;

if (databaseName !== "ticket_management_system") {
    console.error("Safety check failed. Expected the live database.");
    process.exit(1);
}

const required = ["DB_HOST", "DB_USER", "DB_PASSWORD"];

for (const key of required) {
    if (!process.env[key]) {
        console.error(`Missing required setting: ${key}`);
        process.exit(1);
    }
}

const dumpPath =
    "C:\\Program Files\\MySQL\\MySQL Server 8.0\\bin\\mysqldump.exe";

const backupDirectory = path.resolve(__dirname, "../../backups");

fs.mkdirSync(backupDirectory, { recursive: true });

const timestamp = new Date()
    .toISOString()
    .replace(/[:.]/g, "-");

const backupFile = path.join(
    backupDirectory,
    `ticket_management_system_${timestamp}.sql`
);

const outputHandle = fs.openSync(backupFile, "w");

console.log("\nPreparing full live database backup.");
console.log(`Database: ${databaseName}`);
console.log(`Backup file: ${backupFile}`);
console.log("\nEnter the database password when prompted.");

const args = [
    `--host=${process.env.DB_HOST}`,
    `--port=${process.env.DB_PORT || 3306}`,
    `--user=${process.env.DB_USER}`,
    "--password",
    "--single-transaction",
    "--no-tablespaces",
    "--routines",
    "--triggers",
    "--events",
    "--hex-blob",
    "--default-character-set=utf8mb4",
    "--databases",
    databaseName
];

const result = spawnSync(dumpPath, args, {
    stdio: ["inherit", outputHandle, "inherit"],
    windowsHide: true
});

fs.closeSync(outputHandle);

if (result.error || result.status !== 0) {
    console.error("\nBackup failed.");

    if (result.error) {
        console.error(result.error.message);
    }

    if (fs.existsSync(backupFile)) {
        fs.unlinkSync(backupFile);
    }

    process.exit(1);
}

const stats = fs.statSync(backupFile);

if (stats.size === 0) {
    fs.unlinkSync(backupFile);
    console.error("Backup file is empty.");
    process.exit(1);
}

const fileContent = fs.readFileSync(backupFile, "utf8");

if (!fileContent.includes("CREATE TABLE")) {
    console.error("Backup verification failed: table definitions not found.");
    process.exit(1);
}

console.log("\nBackup completed successfully.");
console.log(`File size: ${(stats.size / 1024).toFixed(2)} KB`);
console.log(`Location: ${backupFile}`);



