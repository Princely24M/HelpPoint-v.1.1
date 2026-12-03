
const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const express = require("express");

const {
    createTicketRouter
} = require("../src/routes/ticketRoutes");


const STAFF = {
    id: 15,
    role: "support",
    is_active: 1
};

const SAMPLE_TICKET = {
    id: 25,
    ticket_number: "TMS-TEST-025",
    requester_name: "Test Customer",
    requester_email: "customer@example.com",
    title: "Test support request",
    status: "Open",
    priority: "Normal"
};

let assignmentCalls = [];
let listCalls = [];
let detailCalls = [];
let statusCalls = [];
let updateCalls = [];
let emailCalls = [];


// Create an isolated Express application for each test.
async function createTestServer({
    staff = STAFF,
    session = null,

    assignmentService = async (
        ticketId,
        assignedStaffId,
        changedByStaffId
    ) => ({
        changed: true,
        ticketId,
        previousStaffId: null,
        newStaffId: assignedStaffId
    }),

    listTicketsService = async filters => ({
        total: 1,
        limit: 25,
        offset: 0,
        tickets: [SAMPLE_TICKET]
    }),

    ticketDetailService = async ticketId => ({
        ticket: SAMPLE_TICKET,
        updates: []
    }),

    statusUpdateService = async (
        ticketId,
        changes,
        changedByStaffId
    ) => ({
        id: ticketId,
        ...changes
    }),

    ticketUpdateService = async (
        ticketId,
        staffId,
        message,
        isInternal
    ) => ({
        id: 100,
        ticket_id: ticketId,
        author_type: "staff",
        author_id: staffId,
        message,
        is_internal: isInternal
    }),

    emailSender = async (accessToken, email) => ({
        success: true
    })

} = {}) {

    assignmentCalls = [];
    listCalls = [];
    detailCalls = [];
    statusCalls = [];
    updateCalls = [];
    emailCalls = [];

    const app = express();

    app.use(express.json());

    app.use((req, res, next) => {
        req.session = session;
        next();
    });

    app.use(
        "/api/tickets",
        createTicketRouter({

            authenticateStaff: (req, res, next) => {
                if (!staff) {
                    return res.status(401).json({
                        success: false,
                        message: "Please sign in with your registered staff account."
                    });
                }

                req.staff = staff;
                next();
            },

            authorizeRoles: (...allowedRoles) => {
                return (req, res, next) => {
                    if (!req.staff) {
                        return res.status(401).json({
                            success: false,
                            message: "Staff authentication is required."
                        });
                    }

                    if (!allowedRoles.includes(req.staff.role)) {
                        return res.status(403).json({
                            success: false,
                            message: "You do not have permission to perform this action."
                        });
                    }

                    next();
                };
            },

            assignmentService: async (...args) => {
                assignmentCalls.push(args);
                return assignmentService(...args);
            },

            listTicketsService: async (...args) => {
                listCalls.push(args);
                return listTicketsService(...args);
            },

            ticketDetailService: async (...args) => {
                detailCalls.push(args);
                return ticketDetailService(...args);
            },

            statusUpdateService: async (...args) => {
                statusCalls.push(args);
                return statusUpdateService(...args);
            },

            ticketUpdateService: async (...args) => {
                updateCalls.push(args);
                return ticketUpdateService(...args);
            },

            emailSender: async (...args) => {
                emailCalls.push(args);
                return emailSender(...args);
            }
        })
    );

    const server = http.createServer(app);

    await new Promise(resolve => {
        server.listen(0, "127.0.0.1", resolve);
    });

    const address = server.address();

    return {
        server,
        url: `http://127.0.0.1:${address.port}`
    };
}


// Send a JSON HTTP request.
async function sendRequest(
    url,
    path,
    {
        method = "GET",
        body,
        includeOrigin = true
    } = {}
) {

    const headers = {};

    if (body !== undefined) {
        headers["Content-Type"] = "application/json";
    }

    if (includeOrigin) {
        headers.Origin = url;
    }

    const response = await fetch(`${url}${path}`, {
        method,
        headers,
        ...(body !== undefined
            ? { body: JSON.stringify(body) }
            : {})
    });

    return {
        status: response.status,
        body: await response.json()
    };
}


// Send an HTTP PATCH request for assignment.
async function sendAssignmentRequest(
    url,
    ticketId,
    body,
    includeOrigin = true
) {
    return sendRequest(
        url,
        `/api/tickets/${ticketId}/assignment`,
        {
            method: "PATCH",
            body,
            includeOrigin
        }
    );
}


// Close the temporary HTTP server.
async function closeServer(server) {
    await new Promise((resolve, reject) => {
        server.close(error => {
            if (error) reject(error);
            else resolve();
        });
    });
}


// --------------------------------------------------
// TICKET ASSIGNMENT TESTS
// --------------------------------------------------


// Both roles can assign tickets.
for (const role of ["admin", "support"]) {

    test(`${role} can assign a ticket`, async () => {

        const { server, url } = await createTestServer({
            staff: {
                id: 15,
                role,
                is_active: 1
            }
        });

        try {
            const result = await sendAssignmentRequest(
                url,
                "25",
                { assignedStaffId: 20 }
            );

            assert.equal(result.status, 200);
            assert.equal(result.body.success, true);

            assert.equal(
                result.body.assignment.assignedStaffId,
                20
            );

            assert.deepEqual(
                assignmentCalls,
                [[25, 20, 15]]
            );

        } finally {
            await closeServer(server);
        }
    });
}


test("Unauthenticated requests are rejected", async () => {

    const { server, url } = await createTestServer({
        staff: null
    });

    try {
        const result = await sendAssignmentRequest(
            url,
            "25",
            { assignedStaffId: 20 }
        );

        assert.equal(result.status, 401);
        assert.equal(assignmentCalls.length, 0);

    } finally {
        await closeServer(server);
    }
});


test("Unauthorized roles cannot assign tickets", async () => {

    const { server, url } = await createTestServer({
        staff: {
            id: 30,
            role: "viewer",
            is_active: 1
        }
    });

    try {
        const result = await sendAssignmentRequest(
            url,
            "25",
            { assignedStaffId: 20 }
        );

        assert.equal(result.status, 403);
        assert.equal(assignmentCalls.length, 0);

    } finally {
        await closeServer(server);
    }
});


test("Requests without a valid origin are rejected", async () => {

    const { server, url } = await createTestServer();

    try {
        const result = await sendAssignmentRequest(
            url,
            "25",
            { assignedStaffId: 20 },
            false
        );

        assert.equal(result.status, 403);
        assert.equal(assignmentCalls.length, 0);

    } finally {
        await closeServer(server);
    }
});


test("Invalid ticket IDs are rejected", async () => {

    const { server, url } = await createTestServer();

    try {
        const result = await sendAssignmentRequest(
            url,
            "invalid",
            { assignedStaffId: 20 }
        );

        assert.equal(result.status, 400);
        assert.equal(assignmentCalls.length, 0);

    } finally {
        await closeServer(server);
    }
});


test("Missing assignedStaffId is rejected", async () => {

    const { server, url } = await createTestServer();

    try {
        const result = await sendAssignmentRequest(
            url,
            "25",
            {}
        );

        assert.equal(result.status, 400);
        assert.equal(assignmentCalls.length, 0);

    } finally {
        await closeServer(server);
    }
});


test("Invalid assignedStaffId values are rejected", async () => {

    const { server, url } = await createTestServer();

    try {
        for (const invalidId of [0, -1, "20", 1.5]) {

            const result = await sendAssignmentRequest(
                url,
                "25",
                { assignedStaffId: invalidId }
            );

            assert.equal(result.status, 400);
        }

        assert.equal(assignmentCalls.length, 0);

    } finally {
        await closeServer(server);
    }
});


test("A ticket can be unassigned using null", async () => {

    const { server, url } = await createTestServer({
        assignmentService: async (
            ticketId,
            assignedStaffId
        ) => ({
            changed: true,
            ticketId,
            previousStaffId: 20,
            newStaffId: assignedStaffId
        })
    });

    try {
        const result = await sendAssignmentRequest(
            url,
            "25",
            { assignedStaffId: null }
        );

        assert.equal(result.status, 200);

        assert.equal(
            result.body.assignment.assignedStaffId,
            null
        );

        assert.deepEqual(
            assignmentCalls,
            [[25, null, 15]]
        );

    } finally {
        await closeServer(server);
    }
});


test("The authenticated staff ID is used as the audit actor", async () => {

    const { server, url } = await createTestServer();

    try {
        const result = await sendAssignmentRequest(
            url,
            "25",
            {
                assignedStaffId: 20,
                changedByStaffId: 999
            }
        );

        assert.equal(result.status, 200);

        assert.deepEqual(
            assignmentCalls,
            [[25, 20, 15]]
        );

    } finally {
        await closeServer(server);
    }
});


test("Missing tickets return HTTP 404", async () => {

    const { server, url } = await createTestServer({
        assignmentService: async () => {
            throw new Error("Ticket not found.");
        }
    });

    try {
        const result = await sendAssignmentRequest(
            url,
            "25",
            { assignedStaffId: 20 }
        );

        assert.equal(result.status, 404);

    } finally {
        await closeServer(server);
    }
});


test("Inactive staff assignment conflicts return HTTP 409", async () => {

    const { server, url } = await createTestServer({
        assignmentService: async () => {
            throw new Error(
                "Inactive staff members cannot receive new ticket assignments."
            );
        }
    });

    try {
        const result = await sendAssignmentRequest(
            url,
            "25",
            { assignedStaffId: 20 }
        );

        assert.equal(result.status, 409);

    } finally {
        await closeServer(server);
    }
});


test("Unexpected assignment service errors return HTTP 500", async () => {

    const { server, url } = await createTestServer({
        assignmentService: async () => {
            throw new Error("Unexpected database failure.");
        }
    });

    try {
        const result = await sendAssignmentRequest(
            url,
            "25",
            { assignedStaffId: 20 }
        );

        assert.equal(result.status, 500);

    } finally {
        await closeServer(server);
    }
});


// --------------------------------------------------
// TICKET LISTING TESTS
// --------------------------------------------------


test("Authenticated staff can retrieve the ticket list", async () => {

    const { server, url } = await createTestServer();

    try {
        const result = await sendRequest(
            url,
            "/api/tickets"
        );

        assert.equal(result.status, 200);
        assert.equal(result.body.success, true);
        assert.equal(result.body.total, 1);
        assert.equal(result.body.tickets.length, 1);

        assert.deepEqual(
            listCalls,
            [[{
                status: undefined,
                priority: undefined,
                assignedStaffId: undefined,
                search: undefined,
                limit: undefined,
                offset: undefined
            }]]
        );

    } finally {
        await closeServer(server);
    }
});


test("Ticket listing passes filters to the service", async () => {

    const { server, url } = await createTestServer();

    try {
        const result = await sendRequest(
            url,
            "/api/tickets?status=Open&priority=High&search=printer&limit=10&offset=5"
        );

        assert.equal(result.status, 200);

        assert.deepEqual(listCalls[0], [{
            status: "Open",
            priority: "High",
            assignedStaffId: undefined,
            search: "printer",
            limit: "10",
            offset: "5"
        }]);

    } finally {
        await closeServer(server);
    }
});


test("Invalid ticket filters return HTTP 400", async () => {

    const { server, url } = await createTestServer({
        listTicketsService: async () => {
            throw new Error("Invalid ticket status filter.");
        }
    });

    try {
        const result = await sendRequest(
            url,
            "/api/tickets?status=Invalid"
        );

        assert.equal(result.status, 400);
        assert.equal(result.body.success, false);

    } finally {
        await closeServer(server);
    }
});


test("Unexpected ticket listing errors return HTTP 500", async () => {

    const { server, url } = await createTestServer({
        listTicketsService: async () => {
            throw new Error("Database unavailable.");
        }
    });

    try {
        const result = await sendRequest(
            url,
            "/api/tickets"
        );

        assert.equal(result.status, 500);

    } finally {
        await closeServer(server);
    }
});


// --------------------------------------------------
// TICKET DETAIL TESTS
// --------------------------------------------------


test("Staff can retrieve ticket details and updates", async () => {

    const expected = {
        ticket: SAMPLE_TICKET,
        updates: [
            {
                id: 100,
                message: "Customer reported an issue.",
                is_internal: 0
            }
        ]
    };

    const { server, url } = await createTestServer({
        ticketDetailService: async () => expected
    });

    try {
        const result = await sendRequest(
            url,
            "/api/tickets/25"
        );

        assert.equal(result.status, 200);
        assert.equal(result.body.success, true);

        assert.deepEqual(
            result.body.ticket,
            expected.ticket
        );

        assert.deepEqual(
            result.body.updates,
            expected.updates
        );

        assert.deepEqual(detailCalls, [[25]]);

    } finally {
        await closeServer(server);
    }
});


test("Invalid ticket detail IDs return HTTP 400", async () => {

    const { server, url } = await createTestServer();

    try {
        const result = await sendRequest(
            url,
            "/api/tickets/invalid"
        );

        assert.equal(result.status, 400);
        assert.equal(detailCalls.length, 0);

    } finally {
        await closeServer(server);
    }
});


test("Missing ticket details return HTTP 404", async () => {

    const { server, url } = await createTestServer({
        ticketDetailService: async () => {
            throw new Error("Ticket not found.");
        }
    });

    try {
        const result = await sendRequest(
            url,
            "/api/tickets/999"
        );

        assert.equal(result.status, 404);

    } finally {
        await closeServer(server);
    }
});


// --------------------------------------------------
// STATUS AND PRIORITY TESTS
// --------------------------------------------------


test("Staff can update ticket status", async () => {

    const { server, url } = await createTestServer();

    try {
        const result = await sendRequest(
            url,
            "/api/tickets/25/status",
            {
                method: "PATCH",
                body: {
                    status: "In Progress"
                }
            }
        );

        assert.equal(result.status, 200);
        assert.equal(result.body.success, true);

        assert.deepEqual(
            statusCalls,
            [[25, { status: "In Progress" }, 15]]
        );

    } finally {
        await closeServer(server);
    }
});


test("Staff can update ticket priority", async () => {

    const { server, url } = await createTestServer();

    try {
        const result = await sendRequest(
            url,
            "/api/tickets/25/status",
            {
                method: "PATCH",
                body: {
                    priority: "Urgent"
                }
            }
        );

        assert.equal(result.status, 200);

        assert.deepEqual(
            statusCalls,
            [[25, { priority: "Urgent" }, 15]]
        );

    } finally {
        await closeServer(server);
    }
});


test("Staff can update status and priority together", async () => {

    const { server, url } = await createTestServer();

    try {
        const result = await sendRequest(
            url,
            "/api/tickets/25/status",
            {
                method: "PATCH",
                body: {
                    status: "Pending",
                    priority: "High"
                }
            }
        );

        assert.equal(result.status, 200);

        assert.deepEqual(
            statusCalls,
            [[
                25,
                {
                    status: "Pending",
                    priority: "High"
                },
                15
            ]]
        );

    } finally {
        await closeServer(server);
    }
});


test("Status update without changes is rejected", async () => {

    const { server, url } = await createTestServer();

    try {
        const result = await sendRequest(
            url,
            "/api/tickets/25/status",
            {
                method: "PATCH",
                body: {}
            }
        );

        assert.equal(result.status, 400);
        assert.equal(statusCalls.length, 0);

    } finally {
        await closeServer(server);
    }
});


test("Invalid ticket status is rejected", async () => {

    const { server, url } = await createTestServer({
        statusUpdateService: async () => {
            throw new Error("Invalid ticket status.");
        }
    });

    try {
        const result = await sendRequest(
            url,
            "/api/tickets/25/status",
            {
                method: "PATCH",
                body: {
                    status: "Unknown"
                }
            }
        );

        assert.equal(result.status, 400);

    } finally {
        await closeServer(server);
    }
});


test("Missing tickets return HTTP 404 during status updates", async () => {

    const { server, url } = await createTestServer({
        statusUpdateService: async () => {
            throw new Error("Ticket not found.");
        }
    });

    try {
        const result = await sendRequest(
            url,
            "/api/tickets/25/status",
            {
                method: "PATCH",
                body: {
                    status: "Resolved"
                }
            }
        );

        assert.equal(result.status, 404);

    } finally {
        await closeServer(server);
    }
});


// --------------------------------------------------
// INTERNAL NOTE TESTS
// --------------------------------------------------


test("Staff can save an internal note without sending email", async () => {

    const { server, url } = await createTestServer();

    try {
        const result = await sendRequest(
            url,
            "/api/tickets/25/updates",
            {
                method: "POST",
                body: {
                    message: "Investigating the reported issue.",
                    isInternal: true
                }
            }
        );

        assert.equal(result.status, 201);
        assert.equal(result.body.success, true);

        assert.equal(emailCalls.length, 0);

        assert.deepEqual(
            updateCalls,
            [[
                25,
                15,
                "Investigating the reported issue.",
                true
            ]]
        );

    } finally {
        await closeServer(server);
    }
});


test("Internal notes do not require a Microsoft email session", async () => {

    const { server, url } = await createTestServer({
        session: null
    });

    try {
        const result = await sendRequest(
            url,
            "/api/tickets/25/updates",
            {
                method: "POST",
                body: {
                    message: "Internal staff note.",
                    isInternal: true
                }
            }
        );

        assert.equal(result.status, 201);
        assert.equal(updateCalls.length, 1);
        assert.equal(emailCalls.length, 0);

    } finally {
        await closeServer(server);
    }
});


// --------------------------------------------------
// PUBLIC REPLY TESTS
// --------------------------------------------------


test("Staff can send a public reply and save it to the ticket", async () => {

    const { server, url } = await createTestServer({
        session: {
            accessToken: "mock-access-token"
        }
    });

    try {
        const result = await sendRequest(
            url,
            "/api/tickets/25/updates",
            {
                method: "POST",
                body: {
                    message: "We are working on your request.",
                    isInternal: false
                }
            }
        );

        assert.equal(result.status, 201);
        assert.equal(result.body.success, true);

        assert.equal(emailCalls.length, 1);

        assert.equal(
            emailCalls[0][0],
            "mock-access-token"
        );

        assert.deepEqual(
            emailCalls[0][1],
            {
                recipient: "customer@example.com",
                subject: "Re: [TMS-TEST-025] Test support request",
                body: "We are working on your request.",
                bodyType: "Text"
            }
        );

        assert.deepEqual(
            updateCalls,
            [[
                25,
                15,
                "We are working on your request.",
                false
            ]]
        );

    } finally {
        await closeServer(server);
    }
});


test("Public replies require a Microsoft access token", async () => {

    const { server, url } = await createTestServer({
        session: null
    });

    try {
        const result = await sendRequest(
            url,
            "/api/tickets/25/updates",
            {
                method: "POST",
                body: {
                    message: "A customer reply.",
                    isInternal: false
                }
            }
        );

        assert.equal(result.status, 401);
        assert.equal(emailCalls.length, 0);
        assert.equal(updateCalls.length, 0);

    } finally {
        await closeServer(server);
    }
});


test("Failed email submission does not save a public reply", async () => {

    const { server, url } = await createTestServer({
        session: {
            accessToken: "mock-access-token"
        },

        emailSender: async () => {
            throw new Error("Microsoft Graph request failed.");
        }
    });

    try {
        const result = await sendRequest(
            url,
            "/api/tickets/25/updates",
            {
                method: "POST",
                body: {
                    message: "A customer reply.",
                    isInternal: false
                }
            }
        );

        assert.equal(result.status, 500);
        assert.equal(emailCalls.length, 1);
        assert.equal(updateCalls.length, 0);

    } finally {
        await closeServer(server);
    }
});


test("Public reply to a missing ticket returns HTTP 404", async () => {

    const { server, url } = await createTestServer({
        session: {
            accessToken: "mock-access-token"
        },

        ticketDetailService: async () => {
            throw new Error("Ticket not found.");
        }
    });

    try {
        const result = await sendRequest(
            url,
            "/api/tickets/999/updates",
            {
                method: "POST",
                body: {
                    message: "A customer reply.",
                    isInternal: false
                }
            }
        );

        assert.equal(result.status, 404);
        assert.equal(emailCalls.length, 0);
        assert.equal(updateCalls.length, 0);

    } finally {
        await closeServer(server);
    }
});


// --------------------------------------------------
// TICKET UPDATE VALIDATION TESTS
// --------------------------------------------------


test("Empty update messages are rejected", async () => {

    const { server, url } = await createTestServer();

    try {
        const result = await sendRequest(
            url,
            "/api/tickets/25/updates",
            {
                method: "POST",
                body: {
                    message: "   ",
                    isInternal: true
                }
            }
        );

        assert.equal(result.status, 400);
        assert.equal(updateCalls.length, 0);

    } finally {
        await closeServer(server);
    }
});


test("Invalid isInternal values are rejected", async () => {

    const { server, url } = await createTestServer();

    try {
        const result = await sendRequest(
            url,
            "/api/tickets/25/updates",
            {
                method: "POST",
                body: {
                    message: "Test message.",
                    isInternal: "true"
                }
            }
        );

        assert.equal(result.status, 400);
        assert.equal(updateCalls.length, 0);

    } finally {
        await closeServer(server);
    }
});


test("Ticket updates without a valid origin are rejected", async () => {

    const { server, url } = await createTestServer();

    try {
        const result = await sendRequest(
            url,
            "/api/tickets/25/updates",
            {
                method: "POST",
                body: {
                    message: "Internal note.",
                    isInternal: true
                },
                includeOrigin: false
            }
        );

        assert.equal(result.status, 403);
        assert.equal(updateCalls.length, 0);

    } finally {
        await closeServer(server);
    }
});


test("Ticket status updates without a valid origin are rejected", async () => {

    const { server, url } = await createTestServer();

    try {
        const result = await sendRequest(
            url,
            "/api/tickets/25/status",
            {
                method: "PATCH",
                body: {
                    status: "Resolved"
                },
                includeOrigin: false
            }
        );

        assert.equal(result.status, 403);
        assert.equal(statusCalls.length, 0);

    } finally {
        await closeServer(server);
    }
});
