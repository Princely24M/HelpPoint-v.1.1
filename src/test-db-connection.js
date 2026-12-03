
require("dotenv").config();

const pool = require("./database/connection");

async function testConnection() {
    try {
        const connection = await pool.getConnection();

        console.log("MySQL connection successful!");

        const [rows] = await connection.query(`
            SELECT
                DATABASE() AS databaseName,
                VERSION() AS mysqlVersion,
                NOW() AS serverTime
        `);

        console.log("Database information:");
        console.table(rows);

        connection.release();

    } catch (error) {
        console.error("MySQL connection failed:", error.message);
    } finally {
        await pool.end();
    }
}

testConnection();
