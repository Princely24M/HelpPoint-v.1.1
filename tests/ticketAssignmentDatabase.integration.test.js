
const test = require("node:test");
const assert = require("node:assert/strict");

const testPool = require("./helpers/testDatabase");

const {
    createTicketService
} = require("../src/services/ticketService");

const ticketService = createTicketService(testPool);

const TEST_TENANT_ID = "ffffffff-ffff-4fff-8fff-ffffffffffff";

const STAFF_ONE_ID = "11111111-1111-4111-8111-111111111111";
const STAFF_TWO_ID = "22222222-2222-4222-8222-222222222222";

const TICKET_ONE_NUMBER = "TEST-ASSIGNMENT-001";

let staffOneId;
let staffTwoId;
let ticketId;


// Clean up dependent records before deleting tickets and staff.
async function cleanTestRecords() {

    await testPool.execute(
        `DELETE FROM ticket_assignment_history
         WHERE ticket_id IN (
             SELECT id
             FROM tickets
             WHERE ticket_number = ?
         )`,
        [TICKET_ONE_NUMBER]
    );

    await testPool.execute(
        `DELETE FROM tickets
         WHERE ticket_number = ?`,
        [TICKET_ONE_NUMBER]
    );

    await testPool.execute(
        `DELETE FROM staff_users
         WHERE microsoft_tenant_id = ?`,
        [TEST_TENANT_ID]
    );
}


// Confirm the ticket's current assignment.
async function getTicketAssignment() {

    const [rows] = await testPool.execute(
        `SELECT assigned_staff_id
         FROM tickets
         WHERE id = ?`,
        [ticketId]
    );

    return rows[0].assigned_staff_id === null
        ? null
        : Number(rows[0].assigned_staff_id);
}


// Retrieve assignment history.
async function getAssignmentHistory() {

    const [rows] = await testPool.execute(
        `SELECT
            previous_staff_id,
            new_staff_id,
            changed_by
         FROM ticket_assignment_history
         WHERE ticket_id = ?
         ORDER BY id`,
        [ticketId]
    );

    return rows;
}


test.before(async () => {

    const [rows] = await testPool.query(
        "SELECT DATABASE() AS database_name"
    );

    assert.equal(
        rows[0].database_name,
        "ticket_management_system_test",
        "Assignment tests must use the dedicated test database."
    );

    await cleanTestRecords();
});


test.after(async () => {

    try {
        await cleanTestRecords();
    } finally {
        await testPool.end();
    }
});


test("Ticket assignment service integration tests", async (t) => {

    await t.test("Create two synthetic staff accounts", async () => {

        const [firstStaff] = await testPool.execute(
            `INSERT INTO staff_users (
                microsoft_tenant_id,
                microsoft_user_id,
                full_name,
                email,
                role,
                is_active
            )
            VALUES (?, ?, ?, ?, 'support', 1)`,
            [
                TEST_TENANT_ID,
                STAFF_ONE_ID,
                "Assignment Test Staff One",
                "assignment.staff.one@example.test"
            ]
        );

        const [secondStaff] = await testPool.execute(
            `INSERT INTO staff_users (
                microsoft_tenant_id,
                microsoft_user_id,
                full_name,
                email,
                role,
                is_active
            )
            VALUES (?, ?, ?, ?, 'support', 1)`,
            [
                TEST_TENANT_ID,
                STAFF_TWO_ID,
                "Assignment Test Staff Two",
                "assignment.staff.two@example.test"
            ]
        );

        staffOneId = Number(firstStaff.insertId);
        staffTwoId = Number(secondStaff.insertId);

        assert.ok(staffOneId > 0);
        assert.ok(staffTwoId > 0);
        assert.notEqual(staffOneId, staffTwoId);
    });


    await t.test("Create a ticket without an assigned staff member", async () => {

        const [result] = await testPool.execute(
            `INSERT INTO tickets (
                ticket_number,
                requester_name,
                requester_email,
                title,
                description
            )
            VALUES (?, ?, ?, ?, ?)`,
            [
                TICKET_ONE_NUMBER,
                "Assignment Test Requester",
                "requester@example.test",
                "Assignment test ticket",
                "Testing the actual ticket assignment service."
            ]
        );

        ticketId = Number(result.insertId);

        assert.equal(await getTicketAssignment(), null);
    });


    await t.test("Assign a ticket and record the initial assignment", async () => {

        const result = await ticketService.updateTicketAssignment(
            ticketId,
            staffOneId,
            staffOneId
        );

        assert.equal(result.changed, true);
        assert.equal(result.previousStaffId, null);
        assert.equal(result.newStaffId, staffOneId);

        assert.equal(
            await getTicketAssignment(),
            staffOneId
        );

        const history = await getAssignmentHistory();

        assert.equal(history.length, 1);
        assert.equal(history[0].previous_staff_id, null);
        assert.equal(Number(history[0].new_staff_id), staffOneId);
        assert.equal(Number(history[0].changed_by), staffOneId);
    });


    await t.test("Reassign a ticket and preserve the previous assignee", async () => {

        const result = await ticketService.updateTicketAssignment(
            ticketId,
            staffTwoId,
            staffTwoId
        );

        assert.equal(result.changed, true);
        assert.equal(result.previousStaffId, staffOneId);
        assert.equal(result.newStaffId, staffTwoId);

        assert.equal(
            await getTicketAssignment(),
            staffTwoId
        );

        const history = await getAssignmentHistory();

        assert.equal(history.length, 2);

        assert.equal(
            Number(history[1].previous_staff_id),
            staffOneId
        );

        assert.equal(
            Number(history[1].new_staff_id),
            staffTwoId
        );

        assert.equal(
            Number(history[1].changed_by),
            staffTwoId
        );
    });


    await t.test("Allow a ticket to be unassigned and record the change", async () => {

        const result = await ticketService.updateTicketAssignment(
            ticketId,
            null,
            staffOneId
        );

        assert.equal(result.changed, true);
        assert.equal(result.previousStaffId, staffTwoId);
        assert.equal(result.newStaffId, null);

        assert.equal(await getTicketAssignment(), null);

        const history = await getAssignmentHistory();

        assert.equal(history.length, 3);

        assert.equal(
            Number(history[2].previous_staff_id),
            staffTwoId
        );

        assert.equal(history[2].new_staff_id, null);

        assert.equal(
            Number(history[2].changed_by),
            staffOneId
        );
    });


    await t.test("Do not create history for an unchanged assignment", async () => {

        const result = await ticketService.updateTicketAssignment(
            ticketId,
            null,
            staffOneId
        );

        assert.equal(result.changed, false);

        const history = await getAssignmentHistory();

        assert.equal(history.length, 3);
    });



    await t.test("Roll back ticket assignment when history insertion fails", async () => {

        // Create a pool wrapper that simulates an audit-history failure.
        const failingPool = {
            execute: testPool.execute.bind(testPool),

            getConnection: async () => {

                const connection = await testPool.getConnection();

                return {
                    beginTransaction:
                        connection.beginTransaction.bind(connection),

                    commit:
                        connection.commit.bind(connection),

                    rollback:
                        connection.rollback.bind(connection),

                    release:
                        connection.release.bind(connection),

                    execute: async (sql, params) => {

                        if (
                            sql.includes(
                                "INSERT INTO ticket_assignment_history"
                            )
                        ) {
                            throw new Error(
                                "Simulated assignment history insert failure."
                            );
                        }

                        return connection.execute(sql, params);
                    }
                };
            }
        };

        const failingTicketService = createTicketService(failingPool);

        await assert.rejects(
            failingTicketService.updateTicketAssignment(
                ticketId,
                staffOneId,
                staffOneId
            ),
            {
                message: "Simulated assignment history insert failure."
            }
        );

        // The ticket must remain unassigned after the rollback.
        assert.equal(
            await getTicketAssignment(),
            null
        );

        // No incomplete history entry should exist.
        const history = await getAssignmentHistory();

        assert.equal(history.length, 3);
    });


    await t.test("Reject assignment to a non-existent staff member", async () => {

        await assert.rejects(
            ticketService.updateTicketAssignment(
                ticketId,
                999999999,
                staffOneId
            ),
            {
                message: "Assigned staff member not found."
            }
        );

        assert.equal(await getTicketAssignment(), null);

        const history = await getAssignmentHistory();

        assert.equal(history.length, 3);
    });


    await t.test("Reject assignment when the acting staff member does not exist", async () => {

        await assert.rejects(
            ticketService.updateTicketAssignment(
                ticketId,
                staffOneId,
                999999999
            ),
            {
                message: "Acting staff member not found."
            }
        );

        assert.equal(await getTicketAssignment(), null);

        const history = await getAssignmentHistory();

        assert.equal(history.length, 3);
    });


    await t.test("Reject assignment to an inactive staff member", async () => {

        await testPool.execute(
            `UPDATE staff_users
             SET is_active = 0
             WHERE id = ?`,
            [staffTwoId]
        );

        await assert.rejects(
            ticketService.updateTicketAssignment(
                ticketId,
                staffTwoId,
                staffOneId
            ),
            {
                message: "Inactive staff members cannot receive new ticket assignments."
            }
        );

        assert.equal(await getTicketAssignment(), null);

        const history = await getAssignmentHistory();

        assert.equal(history.length, 3);
    });


    await t.test("Reject assignment changes by an inactive staff member", async () => {

        await assert.rejects(
            ticketService.updateTicketAssignment(
                ticketId,
                staffOneId,
                staffTwoId
            ),
            {
                message: "Inactive staff members cannot change ticket assignments."
            }
        );

        assert.equal(await getTicketAssignment(), null);

        const history = await getAssignmentHistory();

        assert.equal(history.length, 3);
    });


    await t.test("Reject assignment to a non-existent ticket", async () => {

        await assert.rejects(
            ticketService.updateTicketAssignment(
                999999999,
                staffOneId,
                staffOneId
            ),
            {
                message: "Ticket not found."
            }
        );

        const history = await getAssignmentHistory();

        assert.equal(history.length, 3);
    });


    await t.test("Reject invalid ticket and staff IDs", async () => {

        await assert.rejects(
            ticketService.updateTicketAssignment(
                0,
                staffOneId,
                staffOneId
            ),
            {
                message: "Invalid ticket ID."
            }
        );

        await assert.rejects(
            ticketService.updateTicketAssignment(
                ticketId,
                0,
                staffOneId
            ),
            {
                message: "Invalid assigned staff ID."
            }
        );

        await assert.rejects(
            ticketService.updateTicketAssignment(
                ticketId,
                staffOneId,
                0
            ),
            {
                message: "Invalid acting staff ID."
            }
        );

        assert.equal(await getTicketAssignment(), null);
    });


    await t.test("Prevent deletion of staff with assigned tickets", async () => {

        // Restore staff two because inactive staff cannot perform assignments.
        await testPool.execute(
            `UPDATE staff_users
             SET is_active = 1
             WHERE id = ?`,
            [staffTwoId]
        );

        await ticketService.updateTicketAssignment(
            ticketId,
            staffOneId,
            staffTwoId
        );

        await assert.rejects(
            testPool.execute(
                `DELETE FROM staff_users
                 WHERE id = ?`,
                [staffOneId]
            ),
            error => error.code === "ER_ROW_IS_REFERENCED_2"
        );

        const [rows] = await testPool.execute(
            `SELECT id
             FROM staff_users
             WHERE id = ?`,
            [staffOneId]
        );

        assert.equal(rows.length, 1);
    });


    await t.test("Prevent deletion of staff referenced in assignment history", async () => {

        // Clear the current assignment for this foreign-key test.
        await testPool.execute(
            `UPDATE tickets
             SET assigned_staff_id = NULL
             WHERE id = ?`,
            [ticketId]
        );

        await assert.rejects(
            testPool.execute(
                `DELETE FROM staff_users
                 WHERE id = ?`,
                [staffOneId]
            ),
            error => error.code === "ER_ROW_IS_REFERENCED_2"
        );

        const [rows] = await testPool.execute(
            `SELECT id
             FROM staff_users
             WHERE id = ?`,
            [staffOneId]
        );

        assert.equal(rows.length, 1);
    });

});
