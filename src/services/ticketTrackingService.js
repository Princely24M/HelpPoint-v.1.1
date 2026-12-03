
const pool = require("../database/connection");

// Retrieve ticket information and its public updates.
async function getPublicTicketById(ticketId) {
    // Validate the internal ticket ID before querying the database.
    if (
        !ticketId ||
        !/^[1-9]\d*$/.test(String(ticketId))
    ) {
        return null;
    }

    // Retrieve only information that employees are allowed to see.
    const [ticketRows] = await pool.execute(
        `SELECT
            ticket_number,
            title,
            description,
            category,
            priority,
            status,
            created_at,
            updated_at
         FROM tickets
         WHERE id = ?
         LIMIT 1`,
        [ticketId]
    );

    // No ticket found.
    if (ticketRows.length !== 1) {
        return null;
    }

    const ticket = ticketRows[0];

    // Retrieve public updates only.
    // Internal staff notes are explicitly excluded.
    const [updateRows] = await pool.execute(
        `SELECT
            author_type,
            message,
            created_at
         FROM ticket_updates
         WHERE ticket_id = ?
           AND is_internal = 0
         ORDER BY created_at ASC, id ASC`,
        [ticketId]
    );

    // Return a controlled response without internal database IDs.
    return {
        ticket: {
            reference: ticket.ticket_number,
            title: ticket.title,
            description: ticket.description,
            category: ticket.category,
            priority: ticket.priority,
            status: ticket.status,
            createdAt: ticket.created_at,
            updatedAt: ticket.updated_at
        },
        updates: updateRows.map(update => ({
            authorType: update.author_type,
            message: update.message,
            createdAt: update.created_at
        }))
    };
}

module.exports = {
    getPublicTicketById
};
