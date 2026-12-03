
require("dotenv").config();

const pool = require("./database/connection");

const {
    claimFailedEmail
} = require("./services/emailTrackingService");

async function runWorker() {
    // Tell the parent process that this worker is ready.
    process.send({
        type: "ready",
        worker: process.pid
    });

    process.once("message", async message => {
        if (message.command !== "claim") {
            return;
        }

        try {
            console.log(
                `Worker ${process.pid} attempting to claim email...`
            );

            const claimToken = await claimFailedEmail(
                message.messageId
            );

            console.log(
                claimToken
                    ? `Worker ${process.pid} acquired the claim.`
                    : `Worker ${process.pid} could not acquire the claim.`
            );

            process.send({
                type: "result",
                worker: process.pid,
                claimToken: claimToken || null
            });

        } catch (error) {
            console.error(
                `Worker ${process.pid} failed:`,
                error.message
            );

            process.send({
                type: "error",
                worker: process.pid,
                error: error.message
            });
        } finally {
            await pool.end();

            if (process.connected) {
                process.disconnect();
            }
        }
    });
}

runWorker().catch(async error => {
    console.error("Worker startup failed:", error);

    try {
        await pool.end();
    } finally {
        process.exitCode = 1;

        if (process.connected) {
            process.disconnect();
        }
    }
});
