require("dotenv").config();

const test = require("node:test");
const assert = require("node:assert/strict");

const express = require("express");
const session = require("express-session");

const {
    createAuthRouter
} = require("../src/routes/authRoutes");


// Create an isolated HTTP server for authentication route tests.
async function createTestServer(options = {}) {
    const app = express();

    app.use(
        session({
            name: "tms.sid",
            secret: "test-only-session-secret",
            resave: false,
            saveUninitialized: false,
            cookie: {
                httpOnly: true,
                secure: false,
                sameSite: "lax"
            }
        })
    );

    app.use("/auth", createAuthRouter(options));

    // Test-only endpoint for inspecting the session.
    app.get("/__test/session", (req, res) => {
        res.json({
            oauthState: req.session.oauthState,
            accessToken: req.session.accessToken,
            microsoftIdentity: req.session.microsoftIdentity,
            user: req.session.user
        });
    });

    const server = await new Promise((resolve, reject) => {
        const instance = app.listen(0, "127.0.0.1", () => {
            resolve(instance);
        });

        instance.once("error", reject);
    });

    const address = server.address();

    return {
        baseUrl: `http://127.0.0.1:${address.port}`,

        close: () => new Promise((resolve, reject) => {
            server.close(error => {
                if (error) {
                    return reject(error);
                }

                resolve();
            });
        })
    };
}


// Create a test server whose session store simulates logout failure.
async function createLogoutFailureTestServer() {
    const app = express();

    const failingStore = new session.MemoryStore();

    failingStore.destroy = (sessionId, callback) => {
        callback(new Error("Simulated session destruction failure."));
    };

    app.use(
        session({
            name: "tms.sid",
            secret: "test-only-session-secret",
            store: failingStore,
            resave: false,
            saveUninitialized: false,
            cookie: {
                httpOnly: true,
                secure: false,
                sameSite: "lax"
            }
        })
    );

    // Ensure a session exists before the logout route runs.
    app.use((req, res, next) => {
        req.session.testSession = true;
        next();
    });

    app.use("/auth", createAuthRouter());

    const server = await new Promise((resolve, reject) => {
        const instance = app.listen(0, "127.0.0.1", () => {
            resolve(instance);
        });

        instance.once("error", reject);
    });

    const address = server.address();

    return {
        baseUrl: `http://127.0.0.1:${address.port}`,

        close: () => new Promise((resolve, reject) => {
            server.close(error => {
                if (error) {
                    return reject(error);
                }

                resolve();
            });
        })
    };
}


// Test 1: Microsoft login generates an OAuth state value.
test("Microsoft login generates a cryptographically random OAuth state", async () => {
    let capturedOptions;

    const mockClient = {
        async getAuthCodeUrl(options) {
            capturedOptions = options;

            return "https://login.microsoftonline.com/mock";
        },

        async acquireTokenByCode() {
            return {
                accessToken: "mock-access-token",

                idTokenClaims: {
                    tid: "mock-tenant-id",
                    oid: "unregistered-user-id"
                },

                account: {
                    homeAccountId: "mock-account-id"
                }
            };
        }
    };

    const server = await createTestServer({
        client: mockClient,
        authScopes: ["User.Read"],
        callbackUri: "http://localhost:3000/auth/callback"
    });

    try {
        const response = await fetch(
            `${server.baseUrl}/auth/login`,
            {
                redirect: "manual"
            }
        );

        assert.equal(response.status, 302);

        assert.equal(
            response.headers.get("location"),
            "https://login.microsoftonline.com/mock"
        );

        assert.ok(capturedOptions);

        assert.match(
            capturedOptions.state,
            /^[a-f0-9]{64}$/
        );

        assert.deepEqual(
            capturedOptions.scopes,
            ["User.Read"]
        );

        assert.equal(
            capturedOptions.redirectUri,
            "http://localhost:3000/auth/callback"
        );

    } finally {
        await server.close();
    }
});


// Test 2: Invalid OAuth state is rejected.
test("Microsoft callback rejects an invalid OAuth state", async () => {
    let tokenExchangeCalled = false;

    const mockClient = {
        async getAuthCodeUrl() {
            return "https://login.microsoftonline.com/mock";
        },

        async acquireTokenByCode() {
            tokenExchangeCalled = true;

            throw new Error("Token exchange should not happen.");
        }
    };

    const server = await createTestServer({
        client: mockClient
    });

    try {
        const loginResponse = await fetch(
            `${server.baseUrl}/auth/login`,
            {
                redirect: "manual"
            }
        );

        const cookie = loginResponse.headers.get("set-cookie");

        assert.ok(cookie);

        const response = await fetch(
            `${server.baseUrl}/auth/callback?code=test-code&state=invalid-state`,
            {
                headers: {
                    Cookie: cookie.split(";")[0]
                },
                redirect: "manual"
            }
        );

        const body = await response.json();

        assert.equal(response.status, 400);

        assert.equal(
            body.message,
            "Invalid authentication state."
        );

        assert.equal(tokenExchangeCalled, false);

    } finally {
        await server.close();
    }
});


// Test 3: Active registered staff receive a regenerated and persisted session.
test("Active registered staff receive a regenerated and persisted session", async () => {
    let capturedState;
    let staffLookupArguments;
    let setAccountCalls = 0;
    let pollingCalls = 0;
    let notificationCalls = 0;

    const mockClient = {
        async getAuthCodeUrl(options) {
            capturedState = options.state;

            return "https://login.microsoftonline.com/mock";
        },

        async acquireTokenByCode() {
            return {
                accessToken: "mock-access-token",

                idTokenClaims: {
                    tid: "mock-tenant-id",
                    oid: "mock-user-id"
                },

                account: {
                    homeAccountId: "mock-account-id"
                }
            };
        }
    };

    const server = await createTestServer({
        client: mockClient,

        findStaff: async (tenantId, userId) => {
            staffLookupArguments = { tenantId, userId };

            return {
                id: 42,
                full_name: "Test Staff",
                email: "staff@example.test",
                role: "support",
                is_active: 1
            };
        },

        setAccount: () => {
            setAccountCalls++;
        },

        startPolling: () => {
            pollingCalls++;
        },

        startNotifications: () => {
            notificationCalls++;
        },

        env: {
            MAILBOX_TENANT_ID: "system-tenant-id",
            MAILBOX_USER_ID: "system-user-id"
        }
    });

    try {
        const loginResponse = await fetch(
            `${server.baseUrl}/auth/login`,
            {
                redirect: "manual"
            }
        );

        const loginCookie = loginResponse.headers.get("set-cookie");

        assert.ok(loginCookie);
        assert.ok(capturedState);

        const response = await fetch(
            `${server.baseUrl}/auth/callback?code=mock-code&state=${encodeURIComponent(capturedState)}`,
            {
                headers: {
                    Cookie: loginCookie.split(";")[0]
                },
                redirect: "manual"
            }
        );

        assert.equal(response.status, 302);

        // The callback redirects to login.html.
        // login.js then determines which dashboard the staff member can access.
        assert.equal(
            response.headers.get("location"),
            "/login.html"
        );

        const callbackCookie = response.headers.get("set-cookie");

        assert.ok(callbackCookie);

        // Confirm that the session ID was regenerated.
        assert.notEqual(
            callbackCookie.split(";")[0],
            loginCookie.split(";")[0]
        );

        assert.deepEqual(staffLookupArguments, {
            tenantId: "mock-tenant-id",
            userId: "mock-user-id"
        });

        // Confirm that the new session was saved before redirect.
        const sessionResponse = await fetch(
            `${server.baseUrl}/__test/session`,
            {
                headers: {
                    Cookie: callbackCookie.split(";")[0]
                }
            }
        );

        const sessionData = await sessionResponse.json();

        assert.equal(
            sessionData.accessToken,
            "mock-access-token"
        );

        assert.deepEqual(
            sessionData.microsoftIdentity,
            {
                tenantId: "mock-tenant-id",
                userId: "mock-user-id"
            }
        );

        assert.deepEqual(
            sessionData.user,
            {
                name: "Test Staff",
                username: "staff@example.test"
            }
        );

        // Ordinary staff must not start system mailbox workers.
        assert.equal(setAccountCalls, 0);
        assert.equal(pollingCalls, 0);
        assert.equal(notificationCalls, 0);

    } finally {
        await server.close();
    }
});


// Test 4: Inactive registered staff accounts are rejected.
test("Microsoft callback rejects inactive registered staff", async () => {
    let capturedState;
    let setAccountCalls = 0;
    let pollingCalls = 0;
    let notificationCalls = 0;

    const mockClient = {
        async getAuthCodeUrl(options) {
            capturedState = options.state;

            return "https://login.microsoftonline.com/mock";
        },

        async acquireTokenByCode() {
            return {
                accessToken: "mock-access-token",

                idTokenClaims: {
                    tid: "mock-tenant-id",
                    oid: "mock-user-id"
                },

                account: {
                    homeAccountId: "mock-account-id"
                }
            };
        }
    };

    const server = await createTestServer({
        client: mockClient,

        findStaff: async () => ({
            id: 42,
            full_name: "Inactive Staff",
            email: "inactive@example.test",
            role: "support",
            is_active: 0
        }),

        setAccount: () => {
            setAccountCalls++;
        },

        startPolling: () => {
            pollingCalls++;
        },

        startNotifications: () => {
            notificationCalls++;
        },

        env: {
            MAILBOX_TENANT_ID: "system-tenant-id",
            MAILBOX_USER_ID: "system-user-id"
        }
    });

    try {
        const loginResponse = await fetch(
            `${server.baseUrl}/auth/login`,
            {
                redirect: "manual"
            }
        );

        const cookie = loginResponse.headers.get("set-cookie");

        assert.ok(cookie);
        assert.ok(capturedState);

        const response = await fetch(
            `${server.baseUrl}/auth/callback?code=mock-code&state=${encodeURIComponent(capturedState)}`,
            {
                headers: {
                    Cookie: cookie.split(";")[0]
                },
                redirect: "manual"
            }
        );

        const body = await response.json();

        assert.equal(response.status, 403);

        assert.equal(
            body.message,
            "Your Microsoft account is not authorised to access this staff system."
        );

        // Inactive staff must not initialise system services.
        assert.equal(setAccountCalls, 0);
        assert.equal(pollingCalls, 0);
        assert.equal(notificationCalls, 0);

    } finally {
        await server.close();
    }
});


// Test 5: Microsoft accounts without registered staff records are rejected.
test("Microsoft callback rejects unregistered Microsoft accounts", async () => {
    let capturedState;
    let setAccountCalls = 0;
    let pollingCalls = 0;
    let notificationCalls = 0;

    const mockClient = {
        async getAuthCodeUrl(options) {
            capturedState = options.state;

            return "https://login.microsoftonline.com/mock";
        },

        async acquireTokenByCode() {
            return {
                accessToken: "mock-access-token",

                idTokenClaims: {
                    tid: "mock-tenant-id",
                    oid: "unregistered-user-id"
                },

                account: {
                    homeAccountId: "mock-account-id"
                }
            };
        }
    };

    const server = await createTestServer({
        client: mockClient,

        // Simulate a Microsoft identity with no matching staff record.
        findStaff: async () => null,

        setAccount: () => {
            setAccountCalls++;
        },

        startPolling: () => {
            pollingCalls++;
        },

        startNotifications: () => {
            notificationCalls++;
        },

        env: {
            MAILBOX_TENANT_ID: "system-tenant-id",
            MAILBOX_USER_ID: "system-user-id"
        }
    });

    try {
        const loginResponse = await fetch(
            `${server.baseUrl}/auth/login`,
            {
                redirect: "manual"
            }
        );

        const cookie = loginResponse.headers.get("set-cookie");

        assert.ok(cookie);
        assert.ok(capturedState);

        const response = await fetch(
            `${server.baseUrl}/auth/callback?code=mock-code&state=${encodeURIComponent(capturedState)}`,
            {
                headers: {
                    Cookie: cookie.split(";")[0]
                },
                redirect: "manual"
            }
        );

        const body = await response.json();

        assert.equal(response.status, 403);

        assert.equal(
            body.message,
            "Your Microsoft account is not authorised to access this staff system."
        );

        assert.equal(setAccountCalls, 0);
        assert.equal(pollingCalls, 0);
        assert.equal(notificationCalls, 0);

    } finally {
        await server.close();
    }
});


// Test 6: Microsoft callback rejects missing identity claims.
test("Microsoft callback rejects missing Microsoft identity claims", async () => {
    let capturedState;
    let staffLookupCalls = 0;
    let setAccountCalls = 0;
    let pollingCalls = 0;
    let notificationCalls = 0;

    const mockClient = {
        async getAuthCodeUrl(options) {
            capturedState = options.state;

            return "https://login.microsoftonline.com/mock";
        },

        async acquireTokenByCode() {
            return {
                accessToken: "mock-access-token",

                // Tenant ID and user ID are deliberately missing.
                idTokenClaims: {},

                account: {
                    homeAccountId: "mock-account-id"
                }
            };
        }
    };

    const server = await createTestServer({
        client: mockClient,

        findStaff: async () => {
            staffLookupCalls++;
            return null;
        },

        setAccount: () => {
            setAccountCalls++;
        },

        startPolling: () => {
            pollingCalls++;
        },

        startNotifications: () => {
            notificationCalls++;
        }
    });

    try {
        const loginResponse = await fetch(
            `${server.baseUrl}/auth/login`,
            {
                redirect: "manual"
            }
        );

        const cookie = loginResponse.headers.get("set-cookie");

        assert.ok(cookie);
        assert.ok(capturedState);

        const response = await fetch(
            `${server.baseUrl}/auth/callback?code=mock-code&state=${encodeURIComponent(capturedState)}`,
            {
                headers: {
                    Cookie: cookie.split(";")[0]
                },
                redirect: "manual"
            }
        );

        const body = await response.json();

        assert.equal(response.status, 401);

        assert.equal(
            body.message,
            "Microsoft account identity could not be verified."
        );

        // Staff lookup must not happen without verified identity claims.
        assert.equal(staffLookupCalls, 0);

        // Background services must not start.
        assert.equal(setAccountCalls, 0);
        assert.equal(pollingCalls, 0);
        assert.equal(notificationCalls, 0);

    } finally {
        await server.close();
    }
});


// Test 7: Microsoft authentication errors are handled safely.
test("Microsoft callback handles authentication errors without exchanging a code", async () => {
    let tokenExchangeCalls = 0;
    let staffLookupCalls = 0;
    let setAccountCalls = 0;
    let pollingCalls = 0;
    let notificationCalls = 0;

    const mockClient = {
        async getAuthCodeUrl() {
            return "https://login.microsoftonline.com/mock";
        },

        async acquireTokenByCode() {
            tokenExchangeCalls++;

            throw new Error("Token exchange should not happen.");
        }
    };

    const server = await createTestServer({
        client: mockClient,

        findStaff: async () => {
            staffLookupCalls++;
            return null;
        },

        setAccount: () => {
            setAccountCalls++;
        },

        startPolling: () => {
            pollingCalls++;
        },

        startNotifications: () => {
            notificationCalls++;
        }
    });

    try {
        const loginResponse = await fetch(
            `${server.baseUrl}/auth/login`,
            {
                redirect: "manual"
            }
        );

        const cookie = loginResponse.headers.get("set-cookie");

        assert.ok(cookie);

        const response = await fetch(
            `${server.baseUrl}/auth/callback?error=access_denied&error_description=User%20cancelled%20sign-in`,
            {
                headers: {
                    Cookie: cookie.split(";")[0]
                },
                redirect: "manual"
            }
        );

        const body = await response.json();

        assert.equal(response.status, 401);

        assert.equal(
            body.message,
            "Microsoft authentication was not completed."
        );

        // No authorization code exchange should occur.
        assert.equal(tokenExchangeCalls, 0);

        // No staff lookup or background service should run.
        assert.equal(staffLookupCalls, 0);
        assert.equal(setAccountCalls, 0);
        assert.equal(pollingCalls, 0);
        assert.equal(notificationCalls, 0);

    } finally {
        await server.close();
    }
});


// Test 8: Microsoft callback rejects a missing authorization code.
test("Microsoft callback rejects a missing authorization code", async () => {
    let capturedState;
    let tokenExchangeCalls = 0;
    let staffLookupCalls = 0;

    const mockClient = {
        async getAuthCodeUrl(options) {
            capturedState = options.state;

            return "https://login.microsoftonline.com/mock";
        },

        async acquireTokenByCode() {
            tokenExchangeCalls++;

            throw new Error("Token exchange should not happen.");
        }
    };

    const server = await createTestServer({
        client: mockClient,

        findStaff: async () => {
            staffLookupCalls++;
            return null;
        }
    });

    try {
        const loginResponse = await fetch(
            `${server.baseUrl}/auth/login`,
            {
                redirect: "manual"
            }
        );

        const cookie = loginResponse.headers.get("set-cookie");

        assert.ok(cookie);
        assert.ok(capturedState);

        const response = await fetch(
            `${server.baseUrl}/auth/callback?state=${encodeURIComponent(capturedState)}`,
            {
                headers: {
                    Cookie: cookie.split(";")[0]
                },
                redirect: "manual"
            }
        );

        const body = await response.json();

        assert.equal(response.status, 400);

        assert.equal(
            body.message,
            "Authorization code was not received."
        );

        assert.equal(tokenExchangeCalls, 0);
        assert.equal(staffLookupCalls, 0);

    } finally {
        await server.close();
    }
});


// Test 9: Microsoft login initiation failures are handled safely.
test("Microsoft login handles authentication URL generation failures", async () => {
    const mockClient = {
        async getAuthCodeUrl() {
            throw new Error("Simulated Microsoft authentication failure.");
        }
    };

    const server = await createTestServer({
        client: mockClient
    });

    try {
        const response = await fetch(
            `${server.baseUrl}/auth/login`,
            {
                redirect: "manual"
            }
        );

        const body = await response.json();

        assert.equal(response.status, 500);

        assert.equal(
            body.success,
            false
        );

        assert.equal(
            body.message,
            "Unable to start Microsoft sign-in."
        );

        // No redirect to Microsoft should occur.
        assert.equal(
            response.headers.get("location"),
            null
        );

    } finally {
        await server.close();
    }
});


// Test 10: Logout destroys the session and clears the session cookie.
test("Logout destroys the session and clears the session cookie", async () => {
    const mockClient = {
        async getAuthCodeUrl() {
            return "https://login.microsoftonline.com/mock";
        }
    };

    const server = await createTestServer({
        client: mockClient
    });

    try {
        // Start login to create a session.
        const loginResponse = await fetch(
            `${server.baseUrl}/auth/login`,
            {
                redirect: "manual"
            }
        );

        const loginCookie = loginResponse.headers.get("set-cookie");

        assert.ok(loginCookie);

        const cookie = loginCookie.split(";")[0];

        // Confirm that the session contains OAuth state.
        const beforeLogout = await fetch(
            `${server.baseUrl}/__test/session`,
            {
                headers: {
                    Cookie: cookie
                }
            }
        );

        const beforeLogoutBody = await beforeLogout.json();

        assert.ok(beforeLogoutBody.oauthState);

        // Log out using the existing session.
        const logoutResponse = await fetch(
            `${server.baseUrl}/auth/logout`,
            {
                method: "POST",
                headers: {
                    Cookie: cookie
                }
            }
        );

        const logoutBody = await logoutResponse.json();

        assert.equal(logoutResponse.status, 200);
        assert.equal(logoutBody.success, true);

        assert.equal(
            logoutBody.message,
            "You have been logged out."
        );

        // Confirm that the application clears its session cookie.
        const clearedCookie = logoutResponse.headers.get("set-cookie");

        assert.ok(clearedCookie);
        assert.match(clearedCookie, /tms\.sid=/);

        // Reusing the old cookie must not restore the old session.
        const afterLogout = await fetch(
            `${server.baseUrl}/__test/session`,
            {
                headers: {
                    Cookie: cookie
                }
            }
        );

        const afterLogoutBody = await afterLogout.json();

        assert.equal(
            afterLogoutBody.oauthState,
            undefined
        );

        assert.equal(
            afterLogoutBody.accessToken,
            undefined
        );

    } finally {
        await server.close();
    }
});


// Test 11: Logout handles session destruction failures.
test("Logout returns an error when session destruction fails", async () => {
    const server = await createLogoutFailureTestServer();

    try {
        const response = await fetch(
            `${server.baseUrl}/auth/logout`,
            {
                method: "POST"
            }
        );

        const body = await response.json();

        assert.equal(response.status, 500);

        assert.equal(body.success, false);

        assert.equal(
            body.message,
            "Unable to end session."
        );

        // The cookie should not be cleared when destruction fails.
        assert.equal(
            response.headers.get("set-cookie"),
            null
        );

    } finally {
        await server.close();
    }
});