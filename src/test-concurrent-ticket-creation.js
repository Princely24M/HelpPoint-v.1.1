
require("dotenv").config();

const { fork } = require("child_process");
const { randomUUID } = require("crypto");
const pool = require("./database/connection");

const {
    createTicketFromEmail
} = require("./services/emailTicketService");

const IS_WORKER = process.argv[2] === "worker";


// --------------------------------------------------
// WORKER PROCESS
// --------------------------------------------------

async function runWorker() {
    process.send({ type: "ready" });

    process.once("message", async (message) => {
        if (message.type !== "start") {
            return;
        }

        try {
            const result = await createTicketFromEmail(message.email);

            await new Promise((resolve, reject) => {
                process.send(
                    { type: "result", result },
                    (error) => error ? reject(error) : resolve()
                );
            });

        } catch (error) {
            await new Promise((resolve) => {
                process.send(
                    {
                        type: "error",
                        error: error.message,
                        code: error.code || null
                    },
                    resolve
                );
            });

        } finally {
            await pool.end();
            process.disconnect();
        }
    });
}


// --------------------------------------------------
// PARENT PROCESS
// --------------------------------------------------

function startWorker(email, workerName) {
    const child = fork(__filename, ["worker"], {
        stdio: ["inherit", "inherit", "inherit", "ipc"]
    });

    let readyResolve;
    let resultResolve;
    let resultReject;

    const ready = new Promise((resolve) => {
        readyResolve = resolve;
    });

    const result = new Promise((resolve, reject) => {
        resultResolve = resolve;
        resultReject = reject;
    });

    let receivedResult = false;

    child.on("message", (message) => {
        if (message.type === "ready") {
            console.log(`${workerName} is ready.`);
            readyResolve();
        }

        if (message.type === "result") {
            receivedResult = true;
            resultResolve(message.result);
        }

        if (message.type === "error") {
            receivedResult = true;

            resultReject(
                new Error(
                    `${workerName} failed: ${message.error}`
                )
            );
        }
    });

    child.on("error", resultReject);

    child.on("exit", (code) => {
        if (!receivedResult) {
            resultReject(
                new Error(
                    `${workerName} exited unexpectedly with code ${code}.`
                )
            );
        }
    });

    return {
        child,
        ready,
        result
    };
}


// --------------------------------------------------
// DATABASE VERIFICATION
// --------------------------------------------------

async function verifyDatabase(messageId) {
    const [emailRows] = await pool.execute(
        `SELECT ticket_id
         FROM ticket_email_messages
         WHERE graph_message_id = ?`,
        [messageId]
    );

    const ticketId = emailRows.length > 0
        ? emailRows[0].ticket_id
        : null;

    let ticketCount = 0;
    let updateCount = 0;
    let tokenCount = 0;
    let notificationCount = 0;

    if (ticketId !== null) {
        const [tickets] = await pool.execute(
            `SELECT COUNT(*) AS total
             FROM tickets
             WHERE id = ?`,
            [ticketId]
        );

        const [updates] = await pool.execute(
            `SELECT COUNT(*) AS total
             FROM ticket_updates
             WHERE ticket_id = ?`,
            [ticketId]
        );

        const [tokens] = await pool.execute(
            `SELECT COUNT(*) AS total
             FROM ticket_access_tokens
             WHERE ticket_id = ?`,
            [ticketId]
        );

        const [notifications] = await pool.execute(
            `SELECT COUNT(*) AS total
             FROM notification_outbox
             WHERE ticket_id = ?
               AND notification_type = 'ticket_created'`,
            [ticketId]
        );

        ticketCount = Number(tickets[0].total);
        updateCount = Number(updates[0].total);
        tokenCount = Number(tokens[0].total);
        notificationCount = Number(notifications[0].total);
    }

    return {
        emailCount: emailRows.length,
        ticketId,
        ticketCount,
        updateCount,
        tokenCount,
        notificationCount
    };
}


// --------------------------------------------------
// TEST CLEANUP
// --------------------------------------------------

async function cleanupTestRecords(messageId, ticketId) {
    if (ticketId === null) {
        return;
    }

    const connection = await pool.getConnection();

    try {
        await connection.beginTransaction();

        // Delete notification records first.
        await connection.execute(
            `DELETE FROM notification_outbox
             WHERE ticket_id = ?`,
            [ticketId]
        );

        // Delete tracking tokens.
        await connection.execute(
            `DELETE FROM ticket_access_tokens
             WHERE ticket_id = ?`,
            [ticketId]
        );

        // Delete ticket updates.
        await connection.execute(
            `DELETE FROM ticket_updates
             WHERE ticket_id = ?`,
            [ticketId]
        );

        // Delete original email association.
        await connection.execute(
            `DELETE FROM ticket_email_messages
             WHERE graph_message_id = ?`,
            [messageId]
        );

        // Delete the ticket last.
        await connection.execute(
            `DELETE FROM tickets
             WHERE id = ?`,
            [ticketId]
        );

        await connection.commit();

        console.log("Test records cleaned up successfully.");

    } catch (error) {
        await connection.rollback();

        console.error(
            "WARNING: Test cleanup failed:",
            error.message
        );

        console.error(
            "The test records may need manual cleanup."
        );

    } finally {
        connection.release();
    }
}


// --------------------------------------------------
// MAIN TEST
// --------------------------------------------------

async function runTest() {
    console.log("\n======================================");
    console.log("TEST: Concurrent ticket creation");
    console.log("======================================\n");

    const messageId = `TEST-CONCURRENT-${randomUUID()}`;

    const email = {
        externalMessageId: messageId,
        requesterEmail: "concurrent-test@example.com",
        requesterName: "Concurrent Test User",
        title: "Concurrent Ticket Creation Test",
        description: "Test email for concurrent duplicate prevention.",
        receivedAt: new Date().toISOString()
    };

    let verification = null;
    let testPassed = false;

    try {
        console.log("Starting two independent workers...\n");

        const workerA = startWorker(email, "Worker A");
        const workerB = startWorker(email, "Worker B");

        // Wait until both processes are ready.
        await Promise.all([
            workerA.ready,
            workerB.ready
        ]);

        console.log("\nBoth workers are ready.");
        console.log("Releasing both workers simultaneously...\n");

        // Release both workers without waiting for either.
        workerA.child.send({ type: "start", email });
        workerB.child.send({ type: "start", email });

        const results = await Promise.all([
            workerA.result,
            workerB.result
        ]);

        console.log("\nWorker results:");
        console.log("--------------------------------------");

        results.forEach((result, index) => {
            console.log(`Worker ${index === 0 ? "A" : "B"}:`);
            console.log("Success:", result.success);
            console.log("Duplicate:", result.duplicate);
            console.log("Ticket ID:", result.ticketId);
            console.log("Message:", result.message);
            console.log("");
        });

        // Verify both workers received the same ticket ID.
        const sameTicketId =
            results[0].ticketId === results[1].ticketId;

        const exactlyOneOriginal =
            results.filter(
                (result) => result.duplicate === false
            ).length === 1;

        const exactlyOneDuplicate =
            results.filter(
                (result) => result.duplicate === true
            ).length === 1;

        const bothSuccessful =
            results.every(
                (result) => result.success === true
            );

        console.log("TEST 1: Both workers succeeded");
        console.log(bothSuccessful ? "PASS" : "FAIL");

        console.log("\nTEST 2: Both workers received the same ticket ID");
        console.log(sameTicketId ? "PASS" : "FAIL");

        console.log("\nTEST 3: Exactly one original ticket creation");
        console.log(exactlyOneOriginal ? "PASS" : "FAIL");

        console.log("\nTEST 4: Exactly one duplicate response");
        console.log(exactlyOneDuplicate ? "PASS" : "FAIL");

        // Inspect actual MySQL records.
        verification = await verifyDatabase(messageId);

        console.log("\nDatabase verification:");
        console.log("--------------------------------------");
        console.log("Email association records:", verification.emailCount);
        console.log("Ticket ID:", verification.ticketId);
        console.log("Ticket records:", verification.ticketCount);
        console.log("Ticket update records:", verification.updateCount);
        console.log("Tracking token records:", verification.tokenCount);
        console.log("Notification records:", verification.notificationCount);

        const databaseCorrect =
            verification.emailCount === 1 &&
            verification.ticketCount === 1 &&
            verification.updateCount === 1 &&
            verification.tokenCount === 1 &&
            verification.notificationCount === 1 &&
            verification.ticketId === results[0].ticketId;

        console.log(
            "\nTEST 5: Exactly one ticket, email and update"
        );
        console.log(
            verification.emailCount === 1 &&
            verification.ticketCount === 1 &&
            verification.updateCount === 1
                ? "PASS"
                : "FAIL"
        );

        console.log(
            "\nTEST 6: Exactly one tracking token"
        );
        console.log(
            verification.tokenCount === 1 ? "PASS" : "FAIL"
        );

        console.log(
            "\nTEST 7: Exactly one confirmation notification"
        );
        console.log(
            verification.notificationCount === 1 ? "PASS" : "FAIL"
        );

        testPassed =
            bothSuccessful &&
            sameTicketId &&
            exactlyOneOriginal &&
            exactlyOneDuplicate &&
            databaseCorrect;

    } catch (error) {
        console.error("\nTEST ERROR:", error.message);

    } finally {
        try {
            // Recover the ticket ID if verification did not complete.
            if (!verification) {
                verification = await verifyDatabase(messageId);
            }

            await cleanupTestRecords(
                messageId,
                verification.ticketId
            );

        } catch (cleanupError) {
            console.error(
                "Could not complete test cleanup:",
                cleanupError.message
            );
        }

        await pool.end();
    }

    console.log("\n======================================");
    console.log(
        testPassed
            ? "RESULT: ALL TESTS PASSED"
            : "RESULT: TEST FAILED"
    );
    console.log("======================================\n");

    if (!testPassed) {
        process.exitCode = 1;
    }
}


// --------------------------------------------------
// ENTRY POINT
// --------------------------------------------------

if (IS_WORKER) {
    runWorker().catch(async (error) => {
        console.error("Worker startup error:", error.message);

        try {
            await pool.end();
        } catch (closeError) {
            console.error(closeError.message);
        }

        process.exit(1);
    });

} else {
    runTest().catch(async (error) => {
        console.error("Test startup error:", error.message);

        await pool.end();
        process.exitCode = 1;
    });
}
