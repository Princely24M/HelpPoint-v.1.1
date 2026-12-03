
const test = require("node:test");
const assert = require("node:assert/strict");

const {
    setStaffActiveStatus
} = require("../src/services/staffService");


// Test 1: An administrator cannot deactivate their own account.
test("Administrators cannot deactivate their own accounts", async () => {
    await assert.rejects(
        setStaffActiveStatus(1, false, 1),
        {
            message: /cannot deactivate their own accounts/
        }
    );
});


// Test 2: Invalid staff IDs are rejected.
test("Invalid staff IDs are rejected", async () => {
    await assert.rejects(
        setStaffActiveStatus(0, false, 1),
        {
            message: "Valid staff IDs are required."
        }
    );
});


// Test 3: Invalid account status values are rejected.
test("Invalid account status values are rejected", async () => {
    await assert.rejects(
        setStaffActiveStatus(1, "false", 2),
        {
            message: "Account status must be true or false."
        }
    );
});
