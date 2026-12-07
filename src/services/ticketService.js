
const applicationPool = require("../database/connection");

// Application-level values used by the support dashboard.
const ALLOWED_STATUSES = [
    "Open",
    "In Progress",
    "Pending",
    "Resolved",
    "Closed"
];

const ALLOWED_PRIORITIES = [
    "Low",
    "Normal",
    "High",
    "Urgent"
];


// Create ticket service functions using an injected database pool.
function createTicketService(pool) {

    if (
        !pool ||
        typeof pool.execute !== "function" ||
        typeof pool.getConnection !== "function"
    ) {
        throw new Error("A valid database pool is required.");
    }


    function isValidId(id) {
        return Number.isSafeInteger(id) && id > 0;
    }


    // Retrieve tickets for the authenticated staff dashboard.
    async function getTickets(filters = {}) {

        const conditions = [];
        const params = [];

        if (filters.status) {
            if (!ALLOWED_STATUSES.includes(filters.status)) {
                throw new Error("Invalid ticket status filter.");
            }

            conditions.push("t.status = ?");
            params.push(filters.status);
        }

        if (filters.priority) {
            if (!ALLOWED_PRIORITIES.includes(filters.priority)) {
                throw new Error("Invalid ticket priority filter.");
            }

            conditions.push("t.priority = ?");
            params.push(filters.priority);
        }

        if (filters.assignedStaffId !== undefined) {

            if (
                filters.assignedStaffId !== "unassigned" &&
                !/^[1-9]\d*$/.test(String(filters.assignedStaffId))
            ) {
                throw new Error("Invalid assigned staff filter.");
            }

            if (filters.assignedStaffId === "unassigned") {
                conditions.push("t.assigned_staff_id IS NULL");
            } else {
                conditions.push("t.assigned_staff_id = ?");
                params.push(Number(filters.assignedStaffId));
            }
        }

        if (
            typeof filters.search === "string" &&
            filters.search.trim()
        ) {
            conditions.push(`(
                t.ticket_number LIKE ?
                OR t.title LIKE ?
                OR t.requester_name LIKE ?
                OR t.requester_email LIKE ?
            )`);

            const searchTerm = `%${filters.search.trim()}%`;

            params.push(
                searchTerm,
                searchTerm,
                searchTerm,
                searchTerm
            );
        }

        const whereClause = conditions.length
            ? `WHERE ${conditions.join(" AND ")}`
            : "";


        // Validate pagination values before using them in SQL.
        const requestedLimit = Number(filters.limit);
        const requestedOffset = Number(filters.offset);

        const limit =
            Number.isSafeInteger(requestedLimit) &&
            requestedLimit >= 1
                ? Math.min(requestedLimit, 100)
                : 50;

        const offset =
            Number.isSafeInteger(requestedOffset) &&
            requestedOffset >= 0
                ? requestedOffset
                : 0;


        const [countRows] = await pool.execute(
            `SELECT COUNT(*) AS total
             FROM tickets t
             ${whereClause}`,
            params
        );


        // Use validated integers directly for TiDB LIMIT/OFFSET compatibility.
        const [rows] = await pool.execute(
            `SELECT
                t.id,
                t.ticket_number,
                t.requester_name,
                t.requester_email,
                t.title,
                t.category,
                t.priority,
                t.status,
                t.source,
                t.assigned_staff_id,
                assigned.full_name AS assigned_staff_name,
                t.created_at,
                t.updated_at
             FROM tickets t
             LEFT JOIN staff_users assigned
                ON assigned.id = t.assigned_staff_id
             ${whereClause}
             ORDER BY t.created_at DESC, t.id DESC
             LIMIT ${limit} OFFSET ${offset}`,
            params
        );


        return {
            total: Number(countRows[0].total),
            limit,
            offset,
            tickets: rows.map(ticket => ({
                ...ticket,
                id: Number(ticket.id),
                assigned_staff_id:
                    ticket.assigned_staff_id === null
                        ? null
                        : Number(ticket.assigned_staff_id)
            }))
        };
    }


    // Retrieve one ticket and its complete staff conversation.
    async function getTicketById(ticketId) {

        if (!isValidId(ticketId)) {
            throw new Error("Invalid ticket ID.");
        }


        const [ticketRows] = await pool.execute(
            `SELECT
                t.id,
                t.ticket_number,
                t.requester_name,
                t.requester_email,
                t.title,
                t.description,
                t.category,
                t.priority,
                t.status,
                t.source,
                t.assigned_staff_id,
                assigned.full_name AS assigned_staff_name,
                t.created_at,
                t.updated_at
             FROM tickets t
             LEFT JOIN staff_users assigned
                ON assigned.id = t.assigned_staff_id
             WHERE t.id = ?
             LIMIT 1`,
            [ticketId]
        );


        if (ticketRows.length === 0) {
            throw new Error("Ticket not found.");
        }


        const [updateRows] = await pool.execute(
            `SELECT
                u.id,
                u.author_type,
                u.author_id,
                u.message,
                u.is_internal,
                u.created_at,
                staff.full_name AS author_name
             FROM ticket_updates u
             LEFT JOIN staff_users staff
                ON staff.id = u.author_id
             WHERE u.ticket_id = ?
             ORDER BY u.created_at ASC, u.id ASC`,
            [ticketId]
        );


        const ticket = ticketRows[0];

        return {
            ticket: {
                ...ticket,
                id: Number(ticket.id),
                assigned_staff_id:
                    ticket.assigned_staff_id === null
                        ? null
                        : Number(ticket.assigned_staff_id)
            },

            updates: updateRows.map(update => ({
                id: Number(update.id),
                authorType: update.author_type,
                authorId:
                    update.author_id === null
                        ? null
                        : Number(update.author_id),
                authorName: update.author_name,
                message: update.message,
                isInternal: Boolean(update.is_internal),
                createdAt: update.created_at
            }))
        };
    }


    // Update ticket status and/or priority.
    async function updateTicketStatusPriority(
        ticketId,
        changes,
        changedByStaffId
    ) {

        if (!isValidId(ticketId)) {
            throw new Error("Invalid ticket ID.");
        }

        if (!isValidId(changedByStaffId)) {
            throw new Error("Invalid acting staff ID.");
        }

        if (!changes || typeof changes !== "object") {
            throw new Error("Valid ticket changes are required.");
        }


        const fields = [];
        const values = [];


        if (Object.prototype.hasOwnProperty.call(changes, "status")) {

            if (!ALLOWED_STATUSES.includes(changes.status)) {
                throw new Error("Invalid ticket status.");
            }

            fields.push("status = ?");
            values.push(changes.status);
        }


        if (Object.prototype.hasOwnProperty.call(changes, "priority")) {

            if (!ALLOWED_PRIORITIES.includes(changes.priority)) {
                throw new Error("Invalid ticket priority.");
            }

            fields.push("priority = ?");
            values.push(changes.priority);
        }


        if (fields.length === 0) {
            throw new Error("No valid ticket changes were provided.");
        }


        const [staffRows] = await pool.execute(
            `SELECT id, is_active
             FROM staff_users
             WHERE id = ?
             LIMIT 1`,
            [changedByStaffId]
        );

        if (staffRows.length === 0) {
            throw new Error("Acting staff member not found.");
        }

        if (!staffRows[0].is_active) {
            throw new Error("Inactive staff members cannot update tickets.");
        }


        const [ticketRows] = await pool.execute(
            `SELECT id
             FROM tickets
             WHERE id = ?
             LIMIT 1`,
            [ticketId]
        );

        if (ticketRows.length === 0) {
            throw new Error("Ticket not found.");
        }


        await pool.execute(
            `UPDATE tickets
             SET ${fields.join(", ")},
                 updated_at = CURRENT_TIMESTAMP
             WHERE id = ?`,
            [...values, ticketId]
        );


        return {
            ticketId,
            updated: true
        };
    }


    // Add a staff reply or internal note to a ticket.
    async function addTicketUpdate(
        ticketId,
        staffId,
        message,
        isInternal = false
    ) {

        if (!isValidId(ticketId)) {
            throw new Error("Invalid ticket ID.");
        }

        if (!isValidId(staffId)) {
            throw new Error("Invalid acting staff ID.");
        }

        if (
            typeof message !== "string" ||
            !message.trim() ||
            message.trim().length > 20000
        ) {
            throw new Error(
                "Message must contain between 1 and 20000 characters."
            );
        }

        if (typeof isInternal !== "boolean") {
            throw new Error("isInternal must be true or false.");
        }


        const connection = await pool.getConnection();

        let transactionStarted = false;

        try {

            await connection.beginTransaction();
            transactionStarted = true;


            const [staffRows] = await connection.execute(
                `SELECT id, is_active
                 FROM staff_users
                 WHERE id = ?
                 FOR UPDATE`,
                [staffId]
            );

            if (staffRows.length === 0) {
                throw new Error("Acting staff member not found.");
            }

            if (!staffRows[0].is_active) {
                throw new Error("Inactive staff members cannot update tickets.");
            }


            const [ticketRows] = await connection.execute(
                `SELECT id
                 FROM tickets
                 WHERE id = ?
                 FOR UPDATE`,
                [ticketId]
            );

            if (ticketRows.length === 0) {
                throw new Error("Ticket not found.");
            }


            const [result] = await connection.execute(
                `INSERT INTO ticket_updates (
                    ticket_id,
                    author_type,
                    author_id,
                    message,
                    is_internal
                )
                VALUES (?, 'staff', ?, ?, ?)`,
                [
                    ticketId,
                    staffId,
                    message.trim(),
                    isInternal ? 1 : 0
                ]
            );


            await connection.execute(
                `UPDATE tickets
                 SET updated_at = CURRENT_TIMESTAMP
                 WHERE id = ?`,
                [ticketId]
            );


            await connection.commit();
            transactionStarted = false;


            return {
                updateId: Number(result.insertId),
                ticketId,
                authorType: "staff",
                authorId: staffId,
                message: message.trim(),
                isInternal
            };

        } catch (error) {

            if (transactionStarted) {
                await connection.rollback();
            }

            throw error;

        } finally {
            connection.release();
        }
    }


    // Change the assigned staff member on a ticket.
    async function updateTicketAssignment(
        ticketId,
        assignedStaffId,
        changedByStaffId
    ) {

        if (!isValidId(ticketId)) {
            throw new Error("Invalid ticket ID.");
        }

        if (
            assignedStaffId !== null &&
            !isValidId(assignedStaffId)
        ) {
            throw new Error("Invalid assigned staff ID.");
        }

        if (!isValidId(changedByStaffId)) {
            throw new Error("Invalid acting staff ID.");
        }


        const connection = await pool.getConnection();

        let transactionStarted = false;

        try {

            await connection.beginTransaction();
            transactionStarted = true;


            const staffIds = [
                ...new Set(
                    [
                        changedByStaffId,
                        assignedStaffId
                    ].filter(id => id !== null)
                )
            ].sort((a, b) => a - b);


            const lockedStaff = new Map();

            for (const staffId of staffIds) {

                const [staffRows] = await connection.execute(
                    `SELECT id, is_active
                     FROM staff_users
                     WHERE id = ?
                     FOR UPDATE`,
                    [staffId]
                );

                if (staffRows.length === 0) {
                    throw new Error(
                        staffId === changedByStaffId
                            ? "Acting staff member not found."
                            : "Assigned staff member not found."
                    );
                }

                lockedStaff.set(staffId, staffRows[0]);
            }


            const actingStaff = lockedStaff.get(changedByStaffId);

            if (!actingStaff.is_active) {
                throw new Error(
                    "Inactive staff members cannot change ticket assignments."
                );
            }


            const [ticketRows] = await connection.execute(
                `SELECT id, assigned_staff_id
                 FROM tickets
                 WHERE id = ?
                 FOR UPDATE`,
                [ticketId]
            );

            if (ticketRows.length === 0) {
                throw new Error("Ticket not found.");
            }


            const ticket = ticketRows[0];

            const previousStaffId =
                ticket.assigned_staff_id === null
                    ? null
                    : Number(ticket.assigned_staff_id);


            if (previousStaffId === assignedStaffId) {

                await connection.commit();
                transactionStarted = false;

                return {
                    changed: false,
                    ticketId,
                    previousStaffId,
                    newStaffId: assignedStaffId
                };
            }


            if (assignedStaffId !== null) {

                const proposedStaff = lockedStaff.get(assignedStaffId);

                if (!proposedStaff.is_active) {
                    throw new Error(
                        "Inactive staff members cannot receive new ticket assignments."
                    );
                }
            }


            await connection.execute(
                `UPDATE tickets
                 SET assigned_staff_id = ?,
                     updated_at = CURRENT_TIMESTAMP
                 WHERE id = ?`,
                [assignedStaffId, ticketId]
            );


            await connection.execute(
                `INSERT INTO ticket_assignment_history (
                    ticket_id,
                    previous_staff_id,
                    new_staff_id,
                    changed_by
                )
                VALUES (?, ?, ?, ?)`,
                [
                    ticketId,
                    previousStaffId,
                    assignedStaffId,
                    changedByStaffId
                ]
            );


            await connection.commit();
            transactionStarted = false;


            return {
                changed: true,
                ticketId,
                previousStaffId,
                newStaffId: assignedStaffId
            };

        } catch (error) {

            if (transactionStarted) {
                await connection.rollback();
            }

            throw error;

        } finally {
            connection.release();
        }
    }


    return {
        getTickets,
        getTicketById,
        updateTicketStatusPriority,
        addTicketUpdate,
        updateTicketAssignment
    };
}


// Keep the application's existing database connection.
const applicationTicketService = createTicketService(applicationPool);


// Export application functions and the factory for isolated tests.
module.exports = {
    ...applicationTicketService,
    createTicketService,
    ALLOWED_STATUSES,
    ALLOWED_PRIORITIES
};
