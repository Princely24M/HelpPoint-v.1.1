
require("dotenv").config();

const test = require("node:test");
const assert = require("node:assert/strict");

const {
    createEmailPoller
} = require("../src/services/emailPoller");

function createHarness(options = {}) {
    const trackedEmails = new Map();

    const state = {
        deltaLink: options.deltaLink ?? null,
        hasExistingEmails: options.hasExistingEmails ?? false
    };

    const calls = {
        recordEmail: [],
        validateSender: [],
        createTicket: [],
        updateSyncStatus: [],
        saveSyncState: [],
        resetSyncState: [],
        retryFailedEmails: []
    };

    const email = (messageId, subject = "Test email") => ({
        messageId,
        sender: "customer@example.com",
        subject,
        body: "Test message",
        receivedDateTime: "2026-12-03T08:00:00Z"
    });

    const dependencies = {
        getBackgroundAccessToken: async () => "mock-token",

        getSyncState: async () => ({
            delta_link: state.deltaLink
        }),

        hasTrackedEmails: async () => state.hasExistingEmails,

        getInboxDelta: async (token, deltaLink) => {
            assert.equal(token, "mock-token");

            if (options.getInboxDelta) {
                return options.getInboxDelta(token, deltaLink);
            }

            return {
                emails: options.emails || [],
                deltaLink: "mock-next-delta-link"
            };
        },

        emailExists: async messageId =>
            trackedEmails.has(messageId),

        recordEmail: async (message, detectionStatus) => {
            calls.recordEmail.push({
                messageId: message.messageId,
                detectionStatus
            });

            if (trackedEmails.has(message.messageId)) {
                return false;
            }

            trackedEmails.set(message.messageId, {
                detectionStatus
            });

            return true;
        },

        updateSyncStatus: async status => {
            calls.updateSyncStatus.push(status);
        },

        saveSyncState: async (deltaLink, status) => {
            calls.saveSyncState.push({
                deltaLink,
                status
            });

            state.deltaLink = deltaLink;
        },

        resetSyncState: async () => {
            calls.resetSyncState.push(true);
            state.deltaLink = null;
        },

        updateSenderValidation: async () => {},

        updateClaimedSenderValidation: async () => {},

        updateProcessingStatus: async () => {},

        updateClaimedProcessingStatus: async () => {},

        renewRetryClaim: async () => {},

        recordProcessingAttempt: async () => {},

        getFailedEmails: async () => [],

        claimFailedEmail: async () => null,

        releaseRetryClaim: async () => true,

        getEmailById: async () => null,

        validateSender: async sender => {
            calls.validateSender.push(sender);

            return {
                valid: true
            };
        },

        prepareTicketFromEmail: message => message,

        createTicketFromEmail: async message => {
            calls.createTicket.push(message.messageId);

            return {
                success: true,
                duplicate: false,
                ticketNumber: "TMS-TEST"
            };
        },

        retryFailedEmails: async (token, retryDependencies) => {
            calls.retryFailedEmails.push({
                token,
                dependencies: retryDependencies
            });

            return {
                attemptsRecorded: 0,
                successfullyProcessed: 0,
                failedRetries: 0,
                rejectedSenders: 0,
                skippedClaims: 0,
                lostClaims: 0
            };
        }
    };

    const poller = createEmailPoller(dependencies);

    return {
        poller,
        calls,
        state,
        trackedEmails,
        email
    };
}


// Test 1: Initial synchronisation establishes a baseline.
test("initial synchronisation records emails as baseline", async () => {
    const harness = createHarness({
        hasExistingEmails: false,
        emails: [
            {
                messageId: "initial-1",
                sender: "customer@example.com",
                subject: "Historical email"
            }
        ]
    });

    await harness.poller.checkInbox();

    assert.deepEqual(
        harness.calls.recordEmail,
        [{
            messageId: "initial-1",
            detectionStatus: "baseline"
        }]
    );

    assert.equal(
        harness.calls.validateSender.length,
        0
    );

    assert.equal(
        harness.calls.createTicket.length,
        0
    );

    assert.deepEqual(
        harness.calls.updateSyncStatus,
        ["initial_sync"]
    );
});


// Test 2: Recovery synchronisation also establishes a baseline.
test("recovery synchronisation records untracked emails as baseline", async () => {
    const harness = createHarness({
        hasExistingEmails: true,
        deltaLink: null,
        emails: [
            {
                messageId: "recovery-1",
                sender: "customer@example.com",
                subject: "Historical recovery email"
            }
        ]
    });

    await harness.poller.checkInbox();

    assert.deepEqual(
        harness.calls.recordEmail,
        [{
            messageId: "recovery-1",
            detectionStatus: "baseline"
        }]
    );

    assert.equal(
        harness.calls.validateSender.length,
        0
    );

    assert.equal(
        harness.calls.createTicket.length,
        0
    );

    assert.deepEqual(
        harness.calls.updateSyncStatus,
        ["initial_sync"]
    );
});


// Test 3: Normal incremental polling detects new emails.
test("normal incremental polling detects and processes new emails", async () => {
    const harness = createHarness({
        hasExistingEmails: true,
        deltaLink: "existing-delta-link",
        emails: [
            {
                messageId: "new-1",
                sender: "customer@example.com",
                subject: "New customer request"
            }
        ]
    });

    await harness.poller.checkInbox();

    assert.deepEqual(
        harness.calls.recordEmail,
        [{
            messageId: "new-1",
            detectionStatus: "detected"
        }]
    );

    assert.equal(
        harness.calls.validateSender.length,
        1
    );

    assert.deepEqual(
        harness.calls.createTicket,
        ["new-1"]
    );

    assert.deepEqual(
        harness.calls.saveSyncState,
        [{
            deltaLink: "mock-next-delta-link",
            status: "completed"
        }]
    );
});


// Test 4: Existing tracked emails are not processed again.
test("duplicate tracked emails are skipped", async () => {
    const harness = createHarness({
        hasExistingEmails: true,
        deltaLink: "existing-delta-link",
        emails: [
            {
                messageId: "already-tracked",
                sender: "customer@example.com",
                subject: "Previously tracked email"
            }
        ]
    });

    harness.trackedEmails.set(
        "already-tracked",
        {
            detectionStatus: "detected"
        }
    );

    await harness.poller.checkInbox();

    assert.equal(
        harness.calls.recordEmail.length,
        0
    );

    assert.equal(
        harness.calls.validateSender.length,
        0
    );

    assert.equal(
        harness.calls.createTicket.length,
        0
    );
});


// Test 5: An expired Delta Link resets synchronisation state.
test("expired Delta Link resets state without creating tickets", async () => {
    const harness = createHarness({
        hasExistingEmails: true,
        deltaLink: "expired-delta-link",

        getInboxDelta: async () => {
            const error = new Error(
                "Delta token expired"
            );

            error.statusCode = 410;

            throw error;
        }
    });

    await harness.poller.checkInbox();

    assert.deepEqual(
        harness.calls.resetSyncState,
        [true]
    );

    assert.equal(
        harness.state.deltaLink,
        null
    );

    assert.equal(
        harness.calls.createTicket.length,
        0
    );
});


// Test 6: A new email after recovery is detected.
test("new emails after recovery are classified as detected", async () => {
    const harness = createHarness({
        hasExistingEmails: true,
        deltaLink: "recovery-completed-delta"
    });

    await harness.poller.checkInbox();

    harness.calls.recordEmail.length = 0;
    harness.calls.validateSender.length = 0;
    harness.calls.createTicket.length = 0;

    harness.state.deltaLink = "recovery-completed-delta";

    const originalGetInboxDelta =
        harness.poller.checkInbox;

    // The next polling cycle uses the existing Delta Link.
    // This harness provides a configurable Graph response.
    const secondHarness = createHarness({
        hasExistingEmails: true,
        deltaLink: "recovery-completed-delta",
        emails: [
            {
                messageId: "after-recovery-1",
                sender: "customer@example.com",
                subject: "New request after recovery"
            }
        ]
    });

    await secondHarness.poller.checkInbox();

    assert.deepEqual(
        secondHarness.calls.recordEmail,
        [{
            messageId: "after-recovery-1",
            detectionStatus: "detected"
        }]
    );

    assert.deepEqual(
        secondHarness.calls.createTicket,
        ["after-recovery-1"]
    );
});


// Test 7: A failed Delta request does not save a new Delta Link.
test("failed synchronisation does not save a new Delta Link", async () => {
    const harness = createHarness({
        hasExistingEmails: true,
        deltaLink: "existing-delta-link",

        getInboxDelta: async () => {
            throw new Error("Simulated Graph failure");
        }
    });

    await harness.poller.checkInbox();

    assert.equal(
        harness.calls.saveSyncState.length,
        0
    );

    assert.deepEqual(
        harness.calls.updateSyncStatus,
        ["failed"]
    );
});


// Test 8: Invalid Graph response is rejected.
test("invalid Graph email collection is rejected", async () => {
    const harness = createHarness({
        hasExistingEmails: true,
        deltaLink: "existing-delta-link",

        getInboxDelta: async () => ({
            emails: null,
            deltaLink: "invalid-delta-link"
        })
    });

    await harness.poller.checkInbox();

    assert.equal(
        harness.calls.saveSyncState.length,
        0
    );

    assert.deepEqual(
        harness.calls.updateSyncStatus,
        ["failed"]
    );
});
