
require("dotenv").config();

const assert = require("assert");
const path = require("path");
const { fork } = require("child_process");

const pool = require("./database/connection");

const {
    releaseRetryClaim
} = require("./services/emailTrackingService");

const TEST_MESSAGE_ID =
    `TMS-RETRY-CONCURRENT-PROCESSING-${Date.now()}`;

let testRecordInserted = false;
let winningClaimToken = null;


function withTimeout(promise, label, timeoutMs = 15000) {
    let timeout;

    return Promise.race([
        promise,
        new Promise((resolve, reject) => {
            timeout = setTimeout(() => {
                reject(
                    new Error(`${label} timed out after ${timeoutMs}ms.`)
                );
            }, timeoutMs);
        })
    ]).finally(() => clearTimeout(timeout));
}


function createWorker(name) {
    const workerPath = path.join(
        __dirname,
        "retry-processing-worker.js"
    );

    const child = fork(workerPath, [], {
        stdio: ["inherit", "inherit", "inherit", "ipc"]
    });

    let readyReceived = false;
    let eligibleReceived = false;
    let resultReceived = false;

    let resolveReady;
    let rejectReady;

    let resolveEligible;
    let rejectEligible;

    let resolveResult;
    let rejectResult;

    const ready = new Promise((resolve, reject) => {
        resolveReady = resolve;
        rejectReady = reject;
    });

    const eligible = new Promise((resolve, reject) => {
        resolveEligible = resolve;
        rejectEligible = reject;
    });

    const result = new Promise((resolve, reject) => {
        resolveResult = resolve;
        rejectResult = reject;
    });

    const exited = new Promise(resolve => {
        child.once("exit", (code, signal) => {
            resolve({ code, signal });
        });
    });

    child.on("message", message => {
        if (message.type === "ready") {
            readyReceived = true;

            console.log(
                `${name} ready. PID: ${message.worker}`
            );

            resolveReady(message);
        }

        if (message.type === "eligible") {
            eligibleReceived = true;

            console.log(
                `${name} discovered ${message.eligibleCount} matching email(s).`
            );

            resolveEligible(message);
        }

        if (message.type === "claim") {
            winningClaimToken = message.claimToken;

            console.log(
                `${name} acquired the retry claim.`
            );
        }

        if (message.type === "ticket-processing") {
            console.log(
                `${name} entered real ticket processing.`
            );
        }

        if (message.type === "result") {
            resultReceived = true;
            resolveResult(message);
        }

        if (message.type === "error") {
            resultReceived = true;

            rejectResult(
                new Error(`${name} failed: ${message.error}`)
            );
        }
    });

    child.on("error", error => {
        rejectReady(error);
        rejectEligible(error);
        rejectResult(error);
    });

    child.on("exit", (code, signal) => {
        if (!readyReceived) {
            rejectReady(
                new Error(`${name} exited before becoming ready.`)
            );
        }

        if (!eligibleReceived) {
            rejectEligible(
                new Error(`${name} exited before discovering the email.`)
            );
        }

        if (!resultReceived) {
            rejectResult(
                new Error(
                    `${name} exited without returning a result. ` +
                    `Code: ${code}, signal: ${signal}`
                )
            );
        }
    });

    return {
        name,
        child,
        ready,
        eligible,
        result,
        exited
    };
}


async function insertTestEmail() {
    await pool.execute(
        `INSERT INTO email_polling_messages (
            graph_message_id,
            sender_email,
            subject,
            received_at,
            detection_status,
            sender_validation_status,
            processing_status,
            processing_error,
            retry_count,
            last_attempt_at,
            retry_claim_token,
            retry_claimed_at,
            retry_claim_expires_at
        ) VALUES (
            ?, ?, ?, UTC_TIMESTAMP(),
            'detected',
            'approved',
            'failed',
            NULL,
            1,
            DATE_SUB(UTC_TIMESTAMP(), INTERVAL 31 SECOND),
            NULL,
            NULL,
            NULL
        )`,
        [
            TEST_MESSAGE_ID,
            "test@capaciti.org.za",
            "Concurrent Full Retry Ticket Test"
        ]
    );

    testRecordInserted = true;

    console.log("Test email tracking record inserted.");
}


async function getTestRecord() {
    const [rows] = await pool.execute(
        `SELECT
            graph_message_id,
            retry_count,
            sender_validation_status,
            processing_status,
            processing_error,
            retry_claim_token,
            retry_claimed_at,
            retry_claim_expires_at
        FROM email_polling_messages
        WHERE graph_message_id = ?`,
        [TEST_MESSAGE_ID]
    );

    assert.strictEqual(
        rows.length,
        1,
        "Expected exactly one test email tracking record."
    );

    return rows[0];
}


async function getCreatedTicket() {
    const [rows] = await pool.execute(
        `SELECT
            t.id,
            t.ticket_number,
            t.requester_name,
            t.requester_email,
            t.title,
            t.description,
            t.source,
            tem.graph_message_id
        FROM ticket_email_messages tem
        INNER JOIN tickets t
            ON t.id = tem.ticket_id
        WHERE tem.graph_message_id = ?`,
        [TEST_MESSAGE_ID]
    );

    return rows;
}


async function verifyTicketRecords(ticketId) {
    const [emailRows] = await pool.execute(
        `SELECT COUNT(*) AS total
         FROM ticket_email_messages
         WHERE graph_message_id = ?`,
        [TEST_MESSAGE_ID]
    );

    const [ticketRows] = await pool.execute(
        `SELECT COUNT(*) AS total
         FROM tickets
         WHERE id = ?`,
        [ticketId]
    );

    const [updateRows] = await pool.execute(
        `SELECT COUNT(*) AS total
         FROM ticket_updates
         WHERE ticket_id = ?`,
        [ticketId]
    );

    return {
        emailAssociations: Number(emailRows[0].total),
        tickets: Number(ticketRows[0].total),
        ticketUpdates: Number(updateRows[0].total)
    };
}


async function cleanupTestRecords() {
    const connection = await pool.getConnection();

    try {
        await connection.beginTransaction();

        // Find only the ticket associated with this test email.
        const [ticketRows] = await connection.execute(
            `SELECT ticket_id
             FROM ticket_email_messages
             WHERE graph_message_id = ?
             FOR UPDATE`,
            [TEST_MESSAGE_ID]
        );

        const ticketId = ticketRows.length
            ? ticketRows[0].ticket_id
            : null;

        if (ticketId !== null) {
            // Delete child records before their parent ticket.
            await connection.execute(
                `DELETE FROM ticket_updates
                 WHERE ticket_id = ?`,
                [ticketId]
            );
        }

        await connection.execute(
            `DELETE FROM ticket_email_messages
             WHERE graph_message_id = ?`,
            [TEST_MESSAGE_ID]
        );

        if (ticketId !== null) {
            await connection.execute(
                `DELETE FROM tickets
                 WHERE id = ?`,
                [ticketId]
            );
        }

        await connection.execute(
            `DELETE FROM email_polling_messages
             WHERE graph_message_id = ?`,
            [TEST_MESSAGE_ID]
        );

        await connection.commit();

        console.log("Test database records cleaned up.");

    } catch (error) {
        await connection.rollback();
        throw error;

    } finally {
        connection.release();
    }
}


async function testConcurrentRetryProcessing() {
    console.log("\n========================================");
    console.log("TEST: Concurrent retry with real ticket creation");
    console.log("========================================");

    const workers = [];

    try {
        await insertTestEmail();

        const workerA = createWorker("Worker A");
        const workerB = createWorker("Worker B");

        workers.push(workerA, workerB);

        // Wait for both independent Node.js processes.
        await withTimeout(
            Promise.all([
                workerA.ready,
                workerB.ready
            ]),
            "Workers startup"
        );

        console.log("\nBoth workers are ready.");

        // Both workers discover the same failed email.
        workerA.child.send({
            command: "start",
            messageId: TEST_MESSAGE_ID
        });

        workerB.child.send({
            command: "start",
            messageId: TEST_MESSAGE_ID
        });

        const eligibleResults = await withTimeout(
            Promise.all([
                workerA.eligible,
                workerB.eligible
            ]),
            "Email discovery"
        );

        eligibleResults.forEach((result, index) => {
            assert.strictEqual(
                result.eligibleCount,
                1,
                `Worker ${index === 0 ? "A" : "B"} should discover the test email.`
            );
        });

        console.log(
            "\nPASS: Both workers discovered the same eligible email."
        );

        // Release both workers to compete for the database claim.
        console.log(
            "\nReleasing both workers to compete for the retry claim..."
        );

        workerA.child.send({ command: "continue" });
        workerB.child.send({ command: "continue" });

        const results = await withTimeout(
            Promise.all([
                workerA.result,
                workerB.result
            ]),
            "Retry processing"
        );

        await withTimeout(
            Promise.all([
                workerA.exited,
                workerB.exited
            ]),
            "Worker shutdown"
        );

        console.log("\nWORKER SUMMARIES");

        results.forEach((result, index) => {
            console.log(`\nWorker ${index === 0 ? "A" : "B"}:`);
            console.log(result.summary);

            console.log(
                "Real ticket-processing calls:",
                result.ticketProcessingCalls
            );

            if (result.ticketResult) {
                console.log(
                    "Ticket result:",
                    result.ticketResult
                );
            }
        });

        const totalTicketProcessingCalls = results.reduce(
            (total, result) =>
                total + result.ticketProcessingCalls,
            0
        );

        const totalSuccessful = results.reduce(
            (total, result) =>
                total + result.summary.successfullyProcessed,
            0
        );

        const totalAttempts = results.reduce(
            (total, result) =>
                total + result.summary.attemptsRecorded,
            0
        );

        const totalSkippedClaims = results.reduce(
            (total, result) =>
                total + result.summary.skippedClaims,
            0
        );

        assert.strictEqual(
            totalTicketProcessingCalls,
            1,
            "Exactly one worker should execute real ticket processing."
        );

        console.log(
            "\nPASS: Real ticket processing executed exactly once."
        );

        assert.strictEqual(
            totalSuccessful,
            1,
            "Exactly one retry should complete successfully."
        );

        console.log(
            "PASS: Exactly one retry completed successfully."
        );

        assert.strictEqual(
            totalAttempts,
            1,
            "Only one worker should acquire a retry attempt."
        );

        console.log(
            "PASS: Only one worker acquired the retry claim."
        );

        assert.strictEqual(
            totalSkippedClaims,
            1,
            "The losing worker should skip the claimed email."
        );

        console.log(
            "PASS: The losing worker skipped the active claim."
        );

        // Verify tracking record.
        const trackingRecord = await getTestRecord();

        console.log("\nFINAL EMAIL TRACKING RECORD");
        console.log(trackingRecord);

        assert.strictEqual(trackingRecord.retry_count, 2);

        assert.strictEqual(
            trackingRecord.sender_validation_status,
            "approved"
        );

        assert.strictEqual(
            trackingRecord.processing_status,
            "ticket_created"
        );

        assert.strictEqual(
            trackingRecord.processing_error,
            null
        );

        assert.strictEqual(
            trackingRecord.retry_claim_token,
            null
        );

        assert.strictEqual(
            trackingRecord.retry_claimed_at,
            null
        );

        assert.strictEqual(
            trackingRecord.retry_claim_expires_at,
            null
        );

        console.log(
            "PASS: Tracking record has the expected final state."
        );

        // Verify actual ticket creation.
        const createdTickets = await getCreatedTicket();

        assert.strictEqual(
            createdTickets.length,
            1,
            "Exactly one ticket must be associated with the test email."
        );

        const ticket = createdTickets[0];

        console.log("\nCREATED TICKET");
        console.log(ticket);

        assert.strictEqual(
            ticket.requester_email,
            "test@capaciti.org.za"
        );

        assert.strictEqual(
            ticket.title,
            "Concurrent Full Retry Ticket Test"
        );

        assert.strictEqual(
            ticket.source,
            "email"
        );

        assert.strictEqual(
            ticket.graph_message_id,
            TEST_MESSAGE_ID
        );

        console.log(
            "PASS: Exactly one real ticket was created with the expected details."
        );

        // Verify related database records.
        const counts = await verifyTicketRecords(ticket.id);

        console.log("\nDATABASE RECORD COUNTS");
        console.log(counts);

        assert.strictEqual(counts.emailAssociations, 1);
        assert.strictEqual(counts.tickets, 1);
        assert.strictEqual(
            counts.ticketUpdates,
            1,
            "Expected exactly one initial ticket update."
        );

        console.log(
            "PASS: One ticket, one email association and one initial update exist."
        );

        console.log("\n========================================");
        console.log("CONCURRENT RETRY + TICKET CREATION PASSED");
        console.log("========================================");

    } finally {
        // Stop workers that are still running.
        for (const worker of workers) {
            if (worker.child.exitCode === null) {
                worker.child.kill();
            }
        }

        // Release a remaining claim if the test failed.
        if (winningClaimToken) {
            try {
                await releaseRetryClaim(
                    TEST_MESSAGE_ID,
                    winningClaimToken
                );

                console.log(
                    "Any remaining test retry claim was released."
                );

            } catch (error) {
                console.error(
                    "Unable to release remaining test claim:",
                    error.message
                );
            }
        }

        // Remove only records belonging to this test.
        if (testRecordInserted) {
            await cleanupTestRecords();
        }
    }
}


async function runTest() {
    try {
        await testConcurrentRetryProcessing();

    } catch (error) {
        console.error(
            "\nCONCURRENT RETRY + TICKET CREATION TEST FAILED:"
        );

        console.error(error);

        process.exitCode = 1;

    } finally {
        await pool.end();
    }
}


runTest();
