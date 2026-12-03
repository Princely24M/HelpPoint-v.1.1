
const test = require("node:test");
const assert = require("node:assert/strict");

const {
    requireRole
} = require("../src/middleware/staffAuth");


// Helper to simulate an Express request and response.
function runMiddleware(middleware, staff) {
    const req = { staff };

    const res = {
        statusCode: 200,
        body: null,

        status(code) {
            this.statusCode = code;
            return this;
        },

        json(data) {
            this.body = data;
            return this;
        }
    };

    let nextCalled = false;

    middleware(req, res, () => {
        nextCalled = true;
    });

    return {
        statusCode: res.statusCode,
        body: res.body,
        nextCalled
    };
}


// Test 1: Administrator can access admin routes.
test("Administrator can access admin-only routes", () => {
    const result = runMiddleware(
        requireRole("admin"),
        { id: 1, role: "admin" }
    );

    assert.equal(result.nextCalled, true);
    assert.equal(result.statusCode, 200);
});


// Test 2: Support staff cannot access admin-only routes.
test("Support staff cannot access admin-only routes", () => {
    const result = runMiddleware(
        requireRole("admin"),
        { id: 2, role: "support" }
    );

    assert.equal(result.nextCalled, false);
    assert.equal(result.statusCode, 403);

    assert.equal(
        result.body.message,
        "You do not have permission to perform this action."
    );
});


// Test 3: Support staff can access shared staff routes.
test("Support staff can access shared staff routes", () => {
    const result = runMiddleware(
        requireRole("admin", "support"),
        { id: 2, role: "support" }
    );

    assert.equal(result.nextCalled, true);
    assert.equal(result.statusCode, 200);
});


// Test 4: Administrator can access shared staff routes.
test("Administrator can access shared staff routes", () => {
    const result = runMiddleware(
        requireRole("admin", "support"),
        { id: 1, role: "admin" }
    );

    assert.equal(result.nextCalled, true);
    assert.equal(result.statusCode, 200);
});


// Test 5: Missing staff authentication is rejected.
test("Requests without authenticated staff are rejected", () => {
    const result = runMiddleware(
        requireRole("admin"),
        undefined
    );

    assert.equal(result.nextCalled, false);
    assert.equal(result.statusCode, 401);

    assert.equal(
        result.body.message,
        "Staff authentication is required."
    );
});
