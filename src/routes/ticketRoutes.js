
const express = require("express");

const {
    requireAuthenticatedStaff,
    requireRole
} = require("../middleware/staffAuth");

const {
    getTickets,
    getTicketById,
    updateTicketStatusPriority,
    addTicketUpdate,
    updateTicketAssignment
} = require("../services/ticketService");

const {
    sendEmail
} = require("../services/graphService");


// Protect state-changing requests against cross-site requests.
function requireSameOrigin(req, res, next) {
    const origin = req.get("origin");

    const expectedOrigin =
        `${req.protocol}://${req.get("host")}`;

    if (!origin || origin !== expectedOrigin) {
        return res.status(403).json({
            success: false,
            message: "Request origin could not be verified."
        });
    }

    next();
}


// Validate positive numeric database IDs.
function isValidId(id) {
    return typeof id === "string" &&
        /^[1-9]\d*$/.test(id) &&
        Number.isSafeInteger(Number(id));
}


// Create the ticket router with injectable dependencies.
function createTicketRouter({
    assignmentService = updateTicketAssignment,
    listTicketsService = getTickets,
    ticketDetailService = getTicketById,
    statusUpdateService = updateTicketStatusPriority,
    ticketUpdateService = addTicketUpdate,
    emailSender = sendEmail,
    authenticateStaff = requireAuthenticatedStaff,
    authorizeRoles = requireRole
} = {}) {

    const services = [
        assignmentService,
        listTicketsService,
        ticketDetailService,
        statusUpdateService,
        ticketUpdateService,
        emailSender
    ];

    if (services.some(service => typeof service !== "function")) {
        throw new Error("Valid ticket services are required.");
    }

    if (typeof authenticateStaff !== "function") {
        throw new Error("A valid staff authentication middleware is required.");
    }

    if (typeof authorizeRoles !== "function") {
        throw new Error("A valid role authorization middleware is required.");
    }

    const router = express.Router();

    // All ticket operations require authenticated admin or support staff.
    router.use(
        authenticateStaff,
        authorizeRoles("admin", "support")
    );


    // Retrieve tickets with optional filters.
    router.get("/", async (req, res) => {
        try {
            const result = await listTicketsService({
                status: req.query.status,
                priority: req.query.priority,
                assignedStaffId: req.query.assignedStaffId,
                search: req.query.search,
                limit: req.query.limit,
                offset: req.query.offset
            });

            return res.status(200).json({
                success: true,
                ...result
            });

        } catch (error) {
            if (
                error.message === "Invalid ticket status filter." ||
                error.message === "Invalid ticket priority filter." ||
                error.message === "Invalid assigned staff filter."
            ) {
                return res.status(400).json({
                    success: false,
                    message: error.message
                });
            }

            console.error("Ticket retrieval failed:", error.message);

            return res.status(500).json({
                success: false,
                message: "Unable to retrieve tickets."
            });
        }
    });


    // Retrieve one ticket and its complete staff conversation.
    router.get("/:id", async (req, res) => {
        try {
            if (!isValidId(req.params.id)) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid ticket ID."
                });
            }

            const result = await ticketDetailService(
                Number(req.params.id)
            );

            return res.status(200).json({
                success: true,
                ...result
            });

        } catch (error) {
            if (error.message === "Ticket not found.") {
                return res.status(404).json({
                    success: false,
                    message: error.message
                });
            }

            console.error("Ticket detail retrieval failed:", error.message);

            return res.status(500).json({
                success: false,
                message: "Unable to retrieve ticket details."
            });
        }
    });


    // Update ticket status and/or priority.
    router.patch(
        "/:id/status",
        requireSameOrigin,
        async (req, res) => {
            try {
                if (!isValidId(req.params.id)) {
                    return res.status(400).json({
                        success: false,
                        message: "Invalid ticket ID."
                    });
                }

                const body = req.body || {};

                if (
                    !Object.prototype.hasOwnProperty.call(body, "status") &&
                    !Object.prototype.hasOwnProperty.call(body, "priority")
                ) {
                    return res.status(400).json({
                        success: false,
                        message: "A status or priority change is required."
                    });
                }

                const result = await statusUpdateService(
                    Number(req.params.id),
                    {
                        ...(Object.prototype.hasOwnProperty.call(body, "status")
                            ? { status: body.status }
                            : {}),
                        ...(Object.prototype.hasOwnProperty.call(body, "priority")
                            ? { priority: body.priority }
                            : {})
                    },
                    Number(req.staff.id)
                );

                return res.status(200).json({
                    success: true,
                    message: "Ticket updated successfully.",
                    ticket: result
                });

            } catch (error) {
                if (
                    error.message === "Invalid ticket ID." ||
                    error.message === "Invalid acting staff ID." ||
                    error.message === "Invalid ticket status." ||
                    error.message === "Invalid ticket priority." ||
                    error.message === "No valid ticket changes were provided."
                ) {
                    return res.status(400).json({
                        success: false,
                        message: error.message
                    });
                }

                if (
                    error.message === "Ticket not found." ||
                    error.message === "Acting staff member not found."
                ) {
                    return res.status(404).json({
                        success: false,
                        message: error.message
                    });
                }

                if (
                    error.message ===
                    "Inactive staff members cannot update tickets."
                ) {
                    return res.status(409).json({
                        success: false,
                        message: error.message
                    });
                }

                console.error("Ticket update failed:", error.message);

                return res.status(500).json({
                    success: false,
                    message: "Unable to update ticket."
                });
            }
        }
    );


    // Add a public staff reply or an internal note.
    router.post(
        "/:id/updates",
        requireSameOrigin,
        async (req, res) => {
            try {
                if (!isValidId(req.params.id)) {
                    return res.status(400).json({
                        success: false,
                        message: "Invalid ticket ID."
                    });
                }

                const body = req.body || {};

                if (
                    typeof body.message !== "string" ||
                    !body.message.trim() ||
                    body.message.trim().length > 20000
                ) {
                    return res.status(400).json({
                        success: false,
                        message: "A message between 1 and 20000 characters is required."
                    });
                }

                if (typeof body.isInternal !== "boolean") {
                    return res.status(400).json({
                        success: false,
                        message: "isInternal must be true or false."
                    });
                }

                const ticketId = Number(req.params.id);
                const staffId = Number(req.staff.id);

                // Retrieve ticket information before sending a public reply.
                if (!body.isInternal) {

                    const detail = await ticketDetailService(ticketId);
                    const ticket = detail.ticket;

                    if (
                        !req.session?.accessToken
                    ) {
                        return res.status(401).json({
                            success: false,
                            message: "Your Microsoft session has expired. Sign in again to send a customer reply."
                        });
                    }

                    await emailSender(
                        req.session.accessToken,
                        {
                            recipient: ticket.requester_email,
                            subject: `Re: [${ticket.ticket_number}] ${ticket.title}`,
                            body: body.message.trim(),
                            bodyType: "Text"
                        }
                    );
                }


                // Save the update after a successful email submission,
                // or immediately for an internal note.
                const result = await ticketUpdateService(
                    ticketId,
                    staffId,
                    body.message,
                    body.isInternal
                );

                return res.status(201).json({
                    success: true,
                    message: body.isInternal
                        ? "Internal note saved successfully."
                        : "Reply submitted to Microsoft Graph and saved successfully.",
                    update: result
                });

            } catch (error) {
                if (
                    error.message === "Invalid ticket ID." ||
                    error.message === "Invalid acting staff ID." ||
                    error.message === "Message must contain between 1 and 20000 characters." ||
                    error.message === "isInternal must be true or false."
                ) {
                    return res.status(400).json({
                        success: false,
                        message: error.message
                    });
                }

                if (
                    error.message === "Ticket not found." ||
                    error.message === "Acting staff member not found."
                ) {
                    return res.status(404).json({
                        success: false,
                        message: error.message
                    });
                }

                if (
                    error.message ===
                    "Inactive staff members cannot update tickets."
                ) {
                    return res.status(409).json({
                        success: false,
                        message: error.message
                    });
                }

                console.error("Ticket reply failed:", error.message);

                return res.status(500).json({
                    success: false,
                    message: "Unable to submit the ticket update."
                });
            }
        }
    );


    // Assign, reassign or unassign a ticket.
    router.patch(
        "/:id/assignment",
        requireSameOrigin,
        async (req, res) => {
            try {
                const ticketId = req.params.id;
                const body = req.body || {};

                if (!isValidId(ticketId)) {
                    return res.status(400).json({
                        success: false,
                        message: "Invalid ticket ID."
                    });
                }

                if (
                    !Object.prototype.hasOwnProperty.call(
                        body,
                        "assignedStaffId"
                    )
                ) {
                    return res.status(400).json({
                        success: false,
                        message: "assignedStaffId is required."
                    });
                }

                const { assignedStaffId } = body;

                if (
                    assignedStaffId !== null &&
                    (
                        typeof assignedStaffId !== "number" ||
                        !Number.isSafeInteger(assignedStaffId) ||
                        assignedStaffId <= 0
                    )
                ) {
                    return res.status(400).json({
                        success: false,
                        message: "assignedStaffId must be a positive integer or null."
                    });
                }

                const changedByStaffId = Number(req.staff.id);

                const result = await assignmentService(
                    Number(ticketId),
                    assignedStaffId,
                    changedByStaffId
                );

                return res.status(200).json({
                    success: true,
                    message: result.changed
                        ? "Ticket assignment updated successfully."
                        : "Ticket assignment is unchanged.",
                    assignment: {
                        ticketId: result.ticketId,
                        previousStaffId: result.previousStaffId,
                        assignedStaffId: result.newStaffId,
                        changed: result.changed
                    }
                });

            } catch (error) {
                if (
                    error.message === "Invalid ticket ID." ||
                    error.message === "Invalid assigned staff ID." ||
                    error.message === "Invalid acting staff ID."
                ) {
                    return res.status(400).json({
                        success: false,
                        message: error.message
                    });
                }

                if (
                    error.message === "Ticket not found." ||
                    error.message === "Assigned staff member not found." ||
                    error.message === "Acting staff member not found."
                ) {
                    return res.status(404).json({
                        success: false,
                        message: error.message
                    });
                }

                if (
                    error.message ===
                        "Inactive staff members cannot receive new ticket assignments." ||
                    error.message ===
                        "Inactive staff members cannot change ticket assignments."
                ) {
                    return res.status(409).json({
                        success: false,
                        message: error.message
                    });
                }

                console.error("Ticket assignment failed:", error.message);

                return res.status(500).json({
                    success: false,
                    message: "Unable to update ticket assignment."
                });
            }
        }
    );


    return router;
}


// Default application router.
const router = createTicketRouter();


module.exports = router;
module.exports.createTicketRouter = createTicketRouter;
