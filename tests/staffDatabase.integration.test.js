
const test = require("node:test");
const assert = require("node:assert/strict");

const testPool = require("./helpers/testDatabase");

const {
    createStaffService
} = require("../src/services/staffService");

const TEST_DATABASE_NAME = "ticket_management_system_test";

// Dedicated synthetic identity for these tests.
// Never use real Microsoft account identifiers here.
const TEST_TENANT_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

const TEST_ADMIN_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const TEST_SUPPORT_ID = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

const staffService = createStaffService(testPool);

let adminId;
let supportId;


// Verify the database and remove only this test's previous records.
test.before(async () => {
    const [rows] = await testPool.query(
        "SELECT DATABASE() AS database_name"
    );

    assert.equal(
        rows[0].database_name,
        TEST_DATABASE_NAME,
        "Integration tests must use the dedicated test database."
    );

    await testPool.execute(
        `DELETE FROM staff_users
         WHERE microsoft_tenant_id = ?`,
        [TEST_TENANT_ID]
    );
});


// Remove only synthetic test records after testing.
test.after(async () => {
    try {
        await testPool.execute(
            `DELETE FROM staff_users
             WHERE microsoft_tenant_id = ?`,
            [TEST_TENANT_ID]
        );
    } finally {
        await testPool.end();
    }
});


test("Staff database integration tests", async (t) => {

    await t.test("Register synthetic administrator and support staff", async () => {

        adminId = Number(await staffService.createStaff({
            tenantId: TEST_TENANT_ID,
            microsoftUserId: TEST_ADMIN_ID,
            fullName: "Integration Test Admin",
            email: "integration.admin@example.test",
            role: "admin"
        }));

        supportId = Number(await staffService.createStaff({
            tenantId: TEST_TENANT_ID,
            microsoftUserId: TEST_SUPPORT_ID,
            fullName: "Integration Test Support",
            email: "integration.support@example.test",
            role: "support"
        }));

        assert.ok(adminId > 0);
        assert.ok(supportId > 0);
        assert.notEqual(adminId, supportId);

        assert.equal(await staffService.countActiveAdmins(), 1);
    });


    await t.test("Find staff using Microsoft identity", async () => {

        const staff = await staffService.findStaffByMicrosoftIdentity(
            TEST_TENANT_ID,
            TEST_SUPPORT_ID
        );

        assert.ok(staff);
        assert.equal(staff.id, supportId);
        assert.equal(staff.full_name, "Integration Test Support");
        assert.equal(staff.role, "support");
        assert.equal(Number(staff.is_active), 1);
    });


    await t.test("Retrieve registered staff", async () => {

        const staff = await staffService.getAllStaff();

        const testAdmin = staff.find(
            member => member.id === adminId
        );

        const testSupport = staff.find(
            member => member.id === supportId
        );

        assert.ok(testAdmin);
        assert.ok(testSupport);
    });


    await t.test("Prevent demotion of the last active administrator", async () => {

        await assert.rejects(
            staffService.updateStaffRole(adminId, "support"),
            /last active administrator cannot be demoted/i
        );

        const staff = await staffService.findStaffByMicrosoftIdentity(
            TEST_TENANT_ID,
            TEST_ADMIN_ID
        );

        assert.equal(staff.role, "admin");
        assert.equal(Number(staff.is_active), 1);
    });


    await t.test("Prevent deactivation of the last active administrator", async () => {

        await assert.rejects(
            staffService.setStaffActiveStatus(
                adminId,
                false,
                supportId
            ),
            /last active administrator cannot be deactivated/i
        );

        const staff = await staffService.findStaffByMicrosoftIdentity(
            TEST_TENANT_ID,
            TEST_ADMIN_ID
        );

        assert.equal(Number(staff.is_active), 1);
    });


    await t.test("Promote support staff to administrator", async () => {

        const result = await staffService.updateStaffRole(
            supportId,
            "admin"
        );

        assert.equal(result, true);
        assert.equal(await staffService.countActiveAdmins(), 2);
    });


    await t.test("Allow demotion when another active administrator exists", async () => {

        const result = await staffService.updateStaffRole(
            adminId,
            "support"
        );

        assert.equal(result, true);
        assert.equal(await staffService.countActiveAdmins(), 1);

        const staff = await staffService.findStaffByMicrosoftIdentity(
            TEST_TENANT_ID,
            TEST_ADMIN_ID
        );

        assert.equal(staff.role, "support");
    });


    await t.test("Allow deactivation of a support account", async () => {

        const result = await staffService.setStaffActiveStatus(
            adminId,
            false,
            supportId
        );

        assert.equal(result, true);

        const staff = await staffService.findStaffByMicrosoftIdentity(
            TEST_TENANT_ID,
            TEST_ADMIN_ID
        );

        assert.equal(Number(staff.is_active), 0);
        assert.equal(await staffService.countActiveAdmins(), 1);
    });


    await t.test("Preserve the remaining active administrator", async () => {

        await assert.rejects(
            staffService.setStaffActiveStatus(
                supportId,
                false,
                adminId
            ),
            /last active administrator cannot be deactivated/i
        );

        assert.equal(await staffService.countActiveAdmins(), 1);
    });


    await t.test("Prevent concurrent demotions from removing all administrators", async () => {

        // Restore the first synthetic account as an active administrator.
        await staffService.updateStaffRole(adminId, "admin");

        await staffService.setStaffActiveStatus(
            adminId,
            true,
            supportId
        );

        assert.equal(await staffService.countActiveAdmins(), 2);

        // Attempt to demote both administrators simultaneously.
        const results = await Promise.allSettled([
            staffService.updateStaffRole(adminId, "support"),
            staffService.updateStaffRole(supportId, "support")
        ]);

        const successfulDemotions = results.filter(
            result => result.status === "fulfilled"
        );

        const rejectedDemotions = results.filter(
            result => result.status === "rejected"
        );

        // Exactly one demotion must succeed.
        assert.equal(successfulDemotions.length, 1);

        // The other must be rejected by the last-admin protection.
        assert.equal(rejectedDemotions.length, 1);

        assert.match(
            rejectedDemotions[0].reason.message,
            /last active administrator cannot be demoted/i
        );

        // The database must still contain one active administrator.
        assert.equal(await staffService.countActiveAdmins(), 1);
    });


    await t.test("Prevent concurrent demotion and deactivation from removing all administrators", async () => {

        // Ensure both synthetic accounts are active administrators.
        await staffService.updateStaffRole(adminId, "admin");

        await staffService.setStaffActiveStatus(
            adminId,
            true,
            supportId
        );

        await staffService.updateStaffRole(supportId, "admin");

        await staffService.setStaffActiveStatus(
            supportId,
            true,
            adminId
        );

        assert.equal(await staffService.countActiveAdmins(), 2);

        // Attempt two different administrator changes simultaneously.
        const results = await Promise.allSettled([
            staffService.updateStaffRole(adminId, "support"),

            staffService.setStaffActiveStatus(
                supportId,
                false,
                adminId
            )
        ]);

        const successfulChanges = results.filter(
            result => result.status === "fulfilled"
        );

        const rejectedChanges = results.filter(
            result => result.status === "rejected"
        );

        assert.equal(successfulChanges.length, 1);
        assert.equal(rejectedChanges.length, 1);

        assert.match(
            rejectedChanges[0].reason.message,
            /last active administrator cannot be (demoted|deactivated)/i
        );

        assert.equal(await staffService.countActiveAdmins(), 1);
    });


});
