
"use strict";

const express = require("express");
const crypto = require("crypto");

const {
    msalClient,
    scopes,
    redirectUri
} = require("../config/authConfig");

const {
    setAuthenticatedAccount
} = require("../services/tokenService");

const {
    findStaffByMicrosoftIdentity
} = require("../services/staffService");

const {
    startEmailPolling
} = require("../services/emailPoller");

const {
    startNotificationWorker
} = require("../services/notificationWorker");


function createAuthRouter({
    client = msalClient,
    authScopes = scopes,
    callbackUri = redirectUri,
    findStaff = findStaffByMicrosoftIdentity,
    setAccount = setAuthenticatedAccount,
    startPolling = startEmailPolling,
    startNotifications = startNotificationWorker,
    env = process.env
} = {}) {
    const router = express.Router();

    // Start Microsoft sign-in
    router.get("/login", async (req, res) => {
        try {
            // Temporary diagnostic: verify the redirect URI used by Render.
            // This does not expose credentials or authentication tokens.
            console.log(
                "Microsoft OAuth redirect URI:",
                callbackUri || "MISSING"
            );

            const state = crypto.randomBytes(32).toString("hex");

            req.session.oauthState = state;

            const authUrl = await client.getAuthCodeUrl({
                scopes: authScopes,
                redirectUri: callbackUri,
                state
            });

            return res.redirect(authUrl);

        } catch (error) {
            console.error("Login initiation failed:", error.message);

            return res.status(500).json({
                success: false,
                message: "Unable to start Microsoft sign-in."
            });
        }
    });


    // Microsoft redirects back here
    router.get("/callback", async (req, res) => {
        try {
            if (req.query.error) {
                return res.status(401).json({
                    success: false,
                    message: "Microsoft authentication was not completed."
                });
            }

            const returnedState = req.query.state;
            const savedState = req.session.oauthState;

            if (!savedState || returnedState !== savedState) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid authentication state."
                });
            }

            if (!req.query.code) {
                return res.status(400).json({
                    success: false,
                    message: "Authorization code was not received."
                });
            }

            delete req.session.oauthState;

            // Exchange authorization code for Microsoft tokens.
            const tokenResponse = await client.acquireTokenByCode({
                code: req.query.code,
                scopes: authScopes,
                redirectUri: callbackUri
            });

            // Obtain verified Microsoft identity claims.
            const claims = tokenResponse.idTokenClaims;

            const tenantId = claims?.tid;
            const microsoftUserId = claims?.oid;

            if (!tenantId || !microsoftUserId) {
                return res.status(401).json({
                    success: false,
                    message: "Microsoft account identity could not be verified."
                });
            }

            // Diagnostic logging for Microsoft account registration.
            // Only identity claims are logged. Never log access tokens or ID tokens.
            if (env.NODE_ENV !== "production") {
                console.log("Microsoft identity diagnostic:", {
                    tenantId,
                    microsoftUserId,
                    username:
                        claims.preferred_username ||
                        claims.email ||
                        null,
                    name: claims.name || null
                });
            }

            // Verify that the Microsoft identity belongs to registered staff.
            const staff = await findStaff(
                tenantId,
                microsoftUserId
            );

            if (!staff || !staff.is_active) {
                return res.status(403).json({
                    success: false,
                    message: "Your Microsoft account is not authorised to access this staff system."
                });
            }

            // Regenerate the session ID to prevent session fixation.
            await new Promise((resolve, reject) => {
                req.session.regenerate(error => {
                    if (error) {
                        return reject(error);
                    }

                    resolve();
                });
            });

            // Store verified identity in the new session.
            req.session.accessToken = tokenResponse.accessToken;

            req.session.microsoftIdentity = {
                tenantId,
                userId: microsoftUserId
            };

            req.session.user = {
                name: staff.full_name,
                username: staff.email
            };

            // Persist the new session before completing login.
            await new Promise((resolve, reject) => {
                req.session.save(error => {
                    if (error) {
                        return reject(error);
                    }

                    resolve();
                });
            });

            // Only the designated system mailbox can initialise background services.
            const isSystemMailbox =
                tenantId === env.MAILBOX_TENANT_ID &&
                microsoftUserId === env.MAILBOX_USER_ID;

            if (isSystemMailbox) {
                setAccount(tokenResponse.account);

                startPolling();
                startNotifications();

                console.log("Registered system mailbox authenticated.");
            }

            console.log(
                `Staff sign-in successful. Staff ID: ${staff.id}, Role: ${staff.role}`
            );

            return res.redirect("/login.html");

        } catch (error) {
            console.error(
                "Authentication callback failed:",
                error.message
            );

            return res.status(500).json({
                success: false,
                message: "Microsoft authentication failed."
            });
        }
    });


    // Logout from the local application
    router.post("/logout", (req, res) => {
        req.session.destroy((error) => {
            if (error) {
                return res.status(500).json({
                    success: false,
                    message: "Unable to end session."
                });
            }

            res.clearCookie("tms.sid");

            return res.json({
                success: true,
                message: "You have been logged out."
            });
        });
    });

    return router;
}


// Default router used by the application.
const router = createAuthRouter();

module.exports = router;
module.exports.createAuthRouter = createAuthRouter;
