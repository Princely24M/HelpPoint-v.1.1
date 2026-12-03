
const applicationPool = require("../database/connection");


// Create staff service functions using an injected database pool.
function createStaffService(pool) {

    if (
        !pool ||
        typeof pool.execute !== "function" ||
        typeof pool.getConnection !== "function"
    ) {
        throw new Error("A valid database pool is required.");
    }


    // Validate Microsoft Entra tenant and user ID formats.
    function isValidUuid(value) {
        return typeof value === "string" &&
            /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
    }


    // Validate staff registration data.
    function validateStaffData(staffData) {
        if (!staffData || typeof staffData !== "object") {
            throw new Error("Valid staff information is required.");
        }

        const {
            tenantId,
            microsoftUserId,
            fullName,
            email,
            role
        } = staffData;

        if (!isValidUuid(tenantId) || !isValidUuid(microsoftUserId)) {
            throw new Error("Valid Microsoft identity IDs are required.");
        }

        if (
            typeof fullName !== "string" ||
            fullName.trim().length < 2 ||
            fullName.trim().length > 150
        ) {
            throw new Error("Full name must contain between 2 and 150 characters.");
        }

        if (
            typeof email !== "string" ||
            email.length > 255 ||
            !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())
        ) {
            throw new Error("A valid email address is required.");
        }

        if (!["admin", "support"].includes(role)) {
            throw new Error("Role must be either admin or support.");
        }
    }


    // Find a registered staff member using Microsoft identity.
    async function findStaffByMicrosoftIdentity(
        tenantId,
        microsoftUserId
    ) {
        if (!tenantId || !microsoftUserId) {
            throw new Error(
                "Microsoft tenant ID and user ID are required."
            );
        }

        const [rows] = await pool.execute(
            `SELECT
                id,
                microsoft_tenant_id,
                microsoft_user_id,
                full_name,
                email,
                role,
                is_active,
                created_at,
                updated_at
             FROM staff_users
             WHERE microsoft_tenant_id = ?
               AND microsoft_user_id = ?
             LIMIT 1`,
            [tenantId, microsoftUserId]
        );

        return rows.length > 0 ? rows[0] : null;
    }


    // Retrieve all registered staff members.
    async function getAllStaff() {
        const [rows] = await pool.execute(
            `SELECT
                id,
                full_name,
                email,
                role,
                is_active,
                created_at,
                updated_at
             FROM staff_users
             ORDER BY created_at DESC`
        );

        return rows;
    }


    // Register a new staff member.
    async function createStaff(staffData) {
        validateStaffData(staffData);

        const {
            tenantId,
            microsoftUserId,
            fullName,
            email,
            role
        } = staffData;

        const [result] = await pool.execute(
            `INSERT INTO staff_users (
                microsoft_tenant_id,
                microsoft_user_id,
                full_name,
                email,
                role,
                is_active
            )
            VALUES (?, ?, ?, ?, ?, 1)`,
            [
                tenantId.toLowerCase(),
                microsoftUserId.toLowerCase(),
                fullName.trim(),
                email.trim().toLowerCase(),
                role
            ]
        );

        return result.insertId;
    }


    // Change a staff member's role.
    async function updateStaffRole(staffId, newRole) {
        if (
            !Number.isSafeInteger(staffId) ||
            staffId <= 0
        ) {
            throw new Error("Invalid staff ID.");
        }

        if (!["admin", "support"].includes(newRole)) {
            throw new Error("Invalid staff role.");
        }

        const connection = await pool.getConnection();

        try {
            await connection.beginTransaction();

            // Lock staff records before administrator changes.
            await connection.execute(
                `SELECT id
                 FROM staff_users
                 ORDER BY id
                 FOR UPDATE`
            );

            const [rows] = await connection.execute(
                `SELECT id, role, is_active
                 FROM staff_users
                 WHERE id = ?
                 FOR UPDATE`,
                [staffId]
            );

            if (rows.length === 0) {
                throw new Error("Staff member not found.");
            }

            const target = rows[0];

            if (
                target.role === "admin" &&
                target.is_active &&
                newRole !== "admin"
            ) {
                const [adminRows] = await connection.execute(
                    `SELECT COUNT(*) AS total
                     FROM staff_users
                     WHERE role = 'admin'
                       AND is_active = 1`
                );

                if (Number(adminRows[0].total) <= 1) {
                    throw new Error(
                        "The last active administrator cannot be demoted."
                    );
                }
            }

            await connection.execute(
                `UPDATE staff_users
                 SET role = ?
                 WHERE id = ?`,
                [newRole, staffId]
            );

            await connection.commit();

            return true;

        } catch (error) {
            await connection.rollback();
            throw error;

        } finally {
            connection.release();
        }
    }


    // Activate or deactivate a staff member.
    async function setStaffActiveStatus(
        staffId,
        isActive,
        performedByStaffId
    ) {
        if (
            !Number.isSafeInteger(staffId) ||
            staffId <= 0 ||
            !Number.isSafeInteger(performedByStaffId) ||
            performedByStaffId <= 0
        ) {
            throw new Error("Valid staff IDs are required.");
        }

        if (typeof isActive !== "boolean") {
            throw new Error("Account status must be true or false.");
        }

        // Prevent administrators from deactivating themselves.
        if (!isActive && staffId === performedByStaffId) {
            throw new Error(
                "Administrators cannot deactivate their own accounts. Another active administrator must perform this action."
            );
        }

        const connection = await pool.getConnection();

        try {
            await connection.beginTransaction();

            // Lock staff records before administrator changes.
            await connection.execute(
                `SELECT id
                 FROM staff_users
                 ORDER BY id
                 FOR UPDATE`
            );

            const [rows] = await connection.execute(
                `SELECT id, role, is_active
                 FROM staff_users
                 WHERE id = ?
                 FOR UPDATE`,
                [staffId]
            );

            if (rows.length === 0) {
                throw new Error("Staff member not found.");
            }

            const target = rows[0];

            if (
                target.role === "admin" &&
                target.is_active &&
                !isActive
            ) {
                const [adminRows] = await connection.execute(
                    `SELECT COUNT(*) AS total
                     FROM staff_users
                     WHERE role = 'admin'
                       AND is_active = 1`
                );

                if (Number(adminRows[0].total) <= 1) {
                    throw new Error(
                        "The last active administrator cannot be deactivated."
                    );
                }
            }

            await connection.execute(
                `UPDATE staff_users
                 SET is_active = ?
                 WHERE id = ?`,
                [isActive ? 1 : 0, staffId]
            );

            await connection.commit();

            return true;

        } catch (error) {
            await connection.rollback();
            throw error;

        } finally {
            connection.release();
        }
    }


    // Count active administrators.
    async function countActiveAdmins() {
        const [rows] = await pool.execute(
            `SELECT COUNT(*) AS total
             FROM staff_users
             WHERE role = 'admin'
               AND is_active = 1`
        );

        return Number(rows[0].total);
    }


    return {
        findStaffByMicrosoftIdentity,
        getAllStaff,
        createStaff,
        updateStaffRole,
        setStaffActiveStatus,
        countActiveAdmins
    };
}


// The application continues using its original database pool.
const applicationStaffService = createStaffService(applicationPool);


// Preserve the existing exports used by application routes.
// Also expose the factory for isolated database tests.
module.exports = {
    ...applicationStaffService,
    createStaffService
};
