
const express = require("express");

const router = express.Router();

const {
    requireAuthenticatedStaff,
    requireRole
} = require("../middleware/staffAuth");

const {
    getAllStaff,
    createStaff,
    updateStaffRole,
    setStaffActiveStatus
} = require("../services/staffService");


// Validate numeric staff IDs.
function isValidStaffId(id) {
    return typeof id === "string" &&
        /^[1-9]\d*$/.test(id) &&
        Number.isSafeInteger(Number(id));
}


// Validate Microsoft Entra tenant and user ID formats.
// Microsoft identifiers may not follow standard UUID version restrictions.
function isValidUuid(value) {
    return typeof value === "string" &&
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}


// Validate email addresses.
function isValidEmail(email) {
    return typeof email === "string" &&
        email.length <= 255 &&
        /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}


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


// Retrieve the currently authenticated staff member.
router.get(
    "/me",
    requireAuthenticatedStaff,
    (req, res) => {
        return res.json({
            success: true,
            message: "Staff profile retrieved successfully.",
            staff: {
                id: req.staff.id,
                fullName: req.staff.full_name,
                email: req.staff.email,
                role: req.staff.role,
                isActive: Boolean(req.staff.is_active)
            }
        });
    }
);


// List all registered staff members.
router.get(
    "/",
    requireAuthenticatedStaff,
    requireRole("admin"),
    async (req, res) => {
        try {
            const staff = await getAllStaff();

            return res.json({
                success: true,
                count: staff.length,
                staff: staff.map(member => ({
                    id: member.id,
                    fullName: member.full_name,
                    email: member.email,
                    role: member.role,
                    isActive: Boolean(member.is_active),
                    createdAt: member.created_at,
                    updatedAt: member.updated_at
                }))
            });

        } catch (error) {
            console.error("Staff listing failed:", error.message);

            return res.status(500).json({
                success: false,
                message: "Unable to retrieve staff members."
            });
        }
    }
);


// Register a new staff member.
router.post(
    "/",
    requireAuthenticatedStaff,
    requireRole("admin"),
    requireSameOrigin,
    async (req, res) => {
        try {
            const {
                tenantId,
                microsoftUserId,
                fullName,
                email,
                role
            } = req.body || {};

            if (
                !isValidUuid(tenantId) ||
                !isValidUuid(microsoftUserId)
            ) {
                return res.status(400).json({
                    success: false,
                    message: "Valid Microsoft tenant and user IDs are required."
                });
            }

            if (
                typeof fullName !== "string" ||
                fullName.trim().length < 2 ||
                fullName.trim().length > 150
            ) {
                return res.status(400).json({
                    success: false,
                    message: "Full name must contain between 2 and 150 characters."
                });
            }

            if (!isValidEmail(email)) {
                return res.status(400).json({
                    success: false,
                    message: "A valid email address is required."
                });
            }

            if (!["admin", "support"].includes(role)) {
                return res.status(400).json({
                    success: false,
                    message: "Role must be either admin or support."
                });
            }

            const staffId = await createStaff({
                tenantId: tenantId.toLowerCase(),
                microsoftUserId: microsoftUserId.toLowerCase(),
                fullName: fullName.trim(),
                email: email.trim().toLowerCase(),
                role
            });

            return res.status(201).json({
                success: true,
                message: "Staff member registered successfully.",
                staffId
            });

        } catch (error) {
            if (error.code === "ER_DUP_ENTRY") {
                return res.status(409).json({
                    success: false,
                    message: "This Microsoft account is already registered."
                });
            }

            console.error("Staff registration failed:", error.message);

            return res.status(500).json({
                success: false,
                message: "Unable to register staff member."
            });
        }
    }
);


// Change a staff member's role.
router.patch(
    "/:id/role",
    requireAuthenticatedStaff,
    requireRole("admin"),
    requireSameOrigin,
    async (req, res) => {
        try {
            const staffId = req.params.id;
            const { role } = req.body || {};

            if (!isValidStaffId(staffId)) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid staff ID."
                });
            }

            if (!["admin", "support"].includes(role)) {
                return res.status(400).json({
                    success: false,
                    message: "Role must be either admin or support."
                });
            }

            await updateStaffRole(Number(staffId), role);

            return res.json({
                success: true,
                message: "Staff role updated successfully."
            });

        } catch (error) {
            if (error.message === "Staff member not found.") {
                return res.status(404).json({
                    success: false,
                    message: error.message
                });
            }

            if (
                error.message &&
                error.message.includes("last active administrator")
            ) {
                return res.status(409).json({
                    success: false,
                    message: error.message
                });
            }

            console.error("Staff role update failed:", error.message);

            return res.status(500).json({
                success: false,
                message: "Unable to update staff role."
            });
        }
    }
);


// Activate or deactivate a staff member.
router.patch(
    "/:id/status",
    requireAuthenticatedStaff,
    requireRole("admin"),
    requireSameOrigin,
    async (req, res) => {
        try {
            const staffId = req.params.id;
            const { isActive } = req.body || {};

            if (!isValidStaffId(staffId)) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid staff ID."
                });
            }

            if (typeof isActive !== "boolean") {
                return res.status(400).json({
                    success: false,
                    message: "isActive must be true or false."
                });
            }

            await setStaffActiveStatus(
                Number(staffId),
                isActive
            );

            return res.json({
                success: true,
                message: isActive
                    ? "Staff account activated successfully."
                    : "Staff account deactivated successfully."
            });

        } catch (error) {
            if (error.message === "Staff member not found.") {
                return res.status(404).json({
                    success: false,
                    message: error.message
                });
            }

            if (
                error.message &&
                error.message.includes("last active administrator")
            ) {
                return res.status(409).json({
                    success: false,
                    message: error.message
                });
            }

            console.error("Staff status update failed:", error.message);

            return res.status(500).json({
                success: false,
                message: "Unable to update staff account status."
            });
        }
    }
);


// Admin permission test.
router.get(
    "/admin-check",
    requireAuthenticatedStaff,
    requireRole("admin"),
    (req, res) => {
        return res.json({
            success: true,
            message: "Administrator access verified."
        });
    }
);


// Support-team permission test.
router.get(
    "/support-check",
    requireAuthenticatedStaff,
    requireRole("admin", "support"),
    (req, res) => {
        return res.json({
            success: true,
            message: "Staff access verified.",
            role: req.staff.role
        });
    }
);


module.exports = router;
