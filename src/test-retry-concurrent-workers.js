
require("dotenv").config();

const assert = require("assert");
const path = require("path");
const { fork } = require("child_process");

const pool = require("./database/connection");

const {
    releaseRetryClaim
} = require("./services/emailTrackingService");

const TEST_MESSAGE_ID =
    `TMS-RETRY-CONCURRENT-${Date.now()}`;

let testRecordInserted = false;
let winnerToken = null;

function createWorker(name) {
    const workerPath = path.join(
        __dirname,
        "retry-claim-worker.js"
    );

    const child = fork(workerPath, [], {
        stdio: ["inherit", "inherit", "inherit", "ipc"]
    });

    let resolveReady;
    let rejectReady;
    let resolveResult;
    let rejectResult;

    const ready = new Promise((resolve, reject) => {
        resolveReady = resolve;
        rejectReady = reject;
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

    let receivedReady = false;
    let receivedResult = false;

    child.on("message", message => {
        if (message.type === "ready") {
            receivedReady = true;

            console.log(
                `${name} is ready. PID: ${message.worker}`
            );

            resolveReady(message);
        }

        if (message.type === "result") {
            receivedResult = true;
            resolveResult(message);
        }

        if (message.type === "error") {
            receivedResult = true;

            rejectResult(
                new Error(
                    `${name} failed: ${message.error}`
                )
            );
        }
    });

    child.on("error", error => {
        rejectReady(error);
        rejectResult(error);
    });

    child.on("exit", (code, signal) => {
        if (!receivedReady) {
            rejectReady(
                new Error(
                    `${name} exited before becoming ready.`
                )
            );
        }

        if (!receivedResult) {
            rejectResult(
                new Error(
                    `${name} exited without returning a result. ` +
                    `Code: ${code}, Signal: ${signal}`
                )
            );
        }
    });

    return {
        name,
        child,
        ready,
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
            "Concurrent Retry Claim Test"
        ]
    );

    testRecordInserted = true;

    console.log("Test email inserted.");
}

async function getTestRecord() {
    const [rows] = await pool.execute(
        `SELECT
            graph_message_id,
            retry_count,
            processing_status,
            retry_claim_token,
            retry_claimed_at,
            retry_claim_expires_at,
            (
                retry_claim_expires_at > UTC_TIMESTAMP()
            ) AS claim_is_active
        FROM email_polling_messages
        WHERE graph_message_id = ?`,
        [TEST_MESSAGE_ID]
    );

    assert.strictEqual(
        rows.length,
        1,
        "Test email record was not found."
    );

    return rows[0];
}

async function testConcurrentWorkers() {
    console.log("\n================================");
    console.log("TEST: Concurrent retry workers");
    console.log("================================");

    await insertTestEmail();

    const workers = [];

    try {
        // Start two independent Node.js processes.
        const workerA = createWorker("Worker A");
        const workerB = createWorker("Worker B");

        workers.push(workerA, workerB);

        // Wait until both processes are ready.
        await Promise.all([
            workerA.ready,
            workerB.ready
        ]);

        console.log(
            "\nBoth workers are ready."
        );

        console.log(
            "Sending claim command to both workers..."
        );

        // Send the same message ID to both workers.
        // Each process uses its own database connection pool.
        workerA.child.send({
            command: "claim",
            messageId: TEST_MESSAGE_ID
        });

        workerB.child.send({
            command: "claim",
            messageId: TEST_MESSAGE_ID
        });

        const results = await Promise.all([
            workerA.result,
            workerB.result
        ]);

        await Promise.all([
            workerA.exited,
            workerB.exited
        ]);

        console.log("\nWORKER RESULTS");

        results.forEach((result, index) => {
            console.log(
                `${index === 0 ? "Worker A" : "Worker B"}:`,
                {
                    processId: result.worker,
                    claimAcquired: Boolean(result.claimToken),
                    claimToken: result.claimToken
                }
            );
        });

        const successfulClaims = results.filter(
            result => result.claimToken !== null
        );

        const unsuccessfulClaims = results.filter(
            result => result.claimToken === null
        );

        assert.strictEqual(
            successfulClaims.length,
            1,
            "Exactly one worker should acquire the claim."
        );

        assert.strictEqual(
            unsuccessfulClaims.length,
            1,
            "Exactly one worker should fail to acquire the claim."
        );

        winnerToken = successfulClaims[0].claimToken;

        console.log(
            "\nPASS: Exactly one worker acquired the claim."
        );

        console.log(
            "PASS: The other worker was prevented from claiming the same email."
        );

        const record = await getTestRecord();

        console.log("\nDATABASE VERIFICATION");
        console.log(record);

        assert.strictEqual(
            record.retry_claim_token,
            winnerToken,
            "Database token does not match the winning worker."
        );

        console.log(
            "PASS: Database contains the winning worker's token."
        );

        assert.strictEqual(
            Number(record.claim_is_active),
            1,
            "Winning worker's claim should be active."
        );

        console.log(
            "PASS: Winning worker's claim is active."
        );

        assert.strictEqual(
            record.retry_count,
            2,
            "Only one successful claim should increment retry_count."
        );

        console.log(
            "PASS: Retry count increased only once."
        );

        assert.strictEqual(
            record.processing_status,
            "pending"
        );

        console.log(
            "PASS: Email is marked as pending."
        );

        console.log("\n================================");
        console.log("CONCURRENT WORKER TEST PASSED");
        console.log("================================");

    } finally {
        // Release the winning claim before deleting the record.
        if (winnerToken) {
            await releaseRetryClaim(
                TEST_MESSAGE_ID,
                winnerToken
            );

            console.log(
                "Winning worker's claim released."
            );
        }

        if (testRecordInserted) {
            await pool.execute(
                `DELETE FROM email_polling_messages
                 WHERE graph_message_id = ?`,
                [TEST_MESSAGE_ID]
            );

            console.log(
                "Test email record cleaned up."
            );
        }
    }
}

async function runTest() {
    try {
        await testConcurrentWorkers();
    } catch (error) {
        console.error(
            "\nCONCURRENT WORKER TEST FAILED:"
        );

        console.error(error);

        process.exitCode = 1;
    } finally {
        await pool.end();
    }
}

runTest();
