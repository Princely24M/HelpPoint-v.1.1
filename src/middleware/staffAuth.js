const {
    findStaffByMicrosoftIdentity
} = require("../services/staffService");

// Verify that the signed-in Microsoft user is registered and active staff.
async function requireAuthenticatedStaff(req, res, next) {
    try {
        const claims = req.session?.microsoftIdentity;

        if (!claims?.tenantId || !claims?.userId) {
            return res.status(401).json({
                success: false,
                message: "Please sign in with your registered staff account."
            });
        }

        const staff = await findStaffByMicrosoftIdentity(
            claims.tenantId,
            claims.userId
        );

        if (!staff || !staff.is_active) {
            return res.status(403).json({
                success: false,
                message: "Your staff account is not registered or has been deactivated."
            });
        }

        req.staff = staff;

        next();

    } catch (error) {
        console.error("Staff authentication failed:", error.message);

        return res.status(500).json({
            success: false,
            message: "Unable to verify staff access."
        });
    }
}

// Restrict a route to specified staff roles.
function requireRole(...allowedRoles) {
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
}

module.exports = {
    requireAuthenticatedStaff,
    requireRole
};