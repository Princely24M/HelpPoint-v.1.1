
"use strict";

require("dotenv").config();

const express = require("express");
const session = require("express-session");
const path = require("path");

// Import routes
const authRoutes = require("./routes/authRoutes");
const emailRoutes = require("./routes/emailRoutes");
const backgroundAuthRoutes = require("./routes/backgroundAuthRoutes");
const trackingRoutes = require("./routes/trackingRoutes");
const staffRoutes = require("./routes/staffRoutes");
const ticketRoutes = require("./routes/ticketRoutes");

// Import services
const { getUserProfile, sendEmail } = require("./services/graphService");
const { getBackgroundAccessToken } = require("./services/tokenService");

// Initialize Express
const app = express();

// Trust Render's reverse proxy in production.
// Required for secure HTTPS session cookies.
if (process.env.NODE_ENV === "production") {
    app.set("trust proxy", 1);
}

// Resolve frontend directory
const publicDirectory = path.join(__dirname, "../public");

// Request middleware
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Session middleware
app.use(
    session({
        name: "tms.sid",
        secret: process.env.SESSION_SECRET,
        resave: false,
        saveUninitialized: false,
        cookie: {
            httpOnly: true,
            secure: process.env.NODE_ENV === "production",
            sameSite: "lax",
            maxAge: 60 * 60 * 1000
        }
    })
);

// Serve public frontend assets
app.use(
    express.static(publicDirectory, {
        index: false,
        dotfiles: "deny",
        setHeaders: (res, filePath) => {
            if (
                filePath.endsWith("tracking.html") ||
                filePath.endsWith("tracking.css") ||
                filePath.endsWith("tracking.js")
            ) {
                res.setHeader("Cache-Control", "no-store");
            }
        }
    })
);

// Homepage
app.get("/", (req, res) => {
    res.sendFile(path.join(publicDirectory, "login.html"));
});

// Health check
app.get("/api/health", (req, res) => {
    res.json({
        success: true,
        message: "HelpPoint API is running",
        timestamp: new Date().toISOString()
    });
});

// Microsoft authentication routes
app.use("/auth", authRoutes);

// Email management routes
app.use("/api/emails", emailRoutes);

// Protected staff management routes
app.use("/api/staff", staffRoutes);
app.use("/api/tickets", ticketRoutes);

// Background authentication routes
app.use("/api/background-auth", backgroundAuthRoutes);

// Public ticket tracking API
app.use("/api/track", trackingRoutes);

// Employee-facing tracking page
app.get(/^\/track\/([A-Za-z0-9_-]{43})\/?$/, (req, res) => {
    res.set({
        "Cache-Control": "no-store, no-cache, must-revalidate, private",
        "Pragma": "no-cache",
        "Referrer-Policy": "no-referrer",
        "X-Content-Type-Options": "nosniff",
        "X-Frame-Options": "DENY"
    });

    res.sendFile(
        path.join(publicDirectory, "tracking.html")
    );
});

// Microsoft profile endpoint
app.get("/api/profile", async (req, res) => {
    try {
        if (!req.session?.accessToken) {
            return res.status(401).json({
                success: false,
                message: "Please sign in with Microsoft first."
            });
        }

        const profile = await getUserProfile(
            req.session.accessToken
        );

        res.json({
            success: true,
            message: "Microsoft account authenticated successfully.",
            user: {
                id: profile.id,
                displayName: profile.displayName,
                email: profile.mail || profile.userPrincipalName
            }
        });

    } catch (error) {
        console.error("Profile retrieval failed:", error.message);

        res.status(500).json({
            success: false,
            message: "Unable to retrieve Microsoft profile."
        });
    }
});

// Temporary Microsoft Graph email test endpoint.
// Available only outside production.
if (process.env.NODE_ENV !== "production") {
    app.post("/api/test-email", async (req, res) => {
        try {
            if (!req.session?.accessToken) {
                return res.status(401).json({
                    success: false,
                    message: "Please sign in with Microsoft first."
                });
            }

            const recipient = process.env.TEST_EMAIL_RECIPIENT;

            if (!recipient) {
                return res.status(400).json({
                    success: false,
                    message: "TEST_EMAIL_RECIPIENT is not configured."
                });
            }

            console.log("Starting authenticated Graph email test...");

            const accessToken = await getBackgroundAccessToken();

            const result = await sendEmail(accessToken, {
                recipient,
                subject: "HelpPoint - Notification Test",
                body: `
                    <div style="font-family: Arial, sans-serif; max-width: 600px;">
                        <h2>HelpPoint</h2>

                        <p>Hello,</p>

                        <p>
                            This is a test email from HelpPoint.
                        </p>

                        <p>
                            Microsoft Graph outgoing email integration
                            is being tested.
                        </p>

                        <hr>

                        <p style="color: #777; font-size: 12px;">
                            This is an automated test message.
                        </p>
                    </div>
                `,
                bodyType: "HTML"
            });

            console.log("Test email submitted to Microsoft Graph.");

            return res.json({
                success: true,
                message: result.message,
                recipient
            });

        } catch (error) {
            console.error("Graph email test failed:", error.message);

            return res.status(500).json({
                success: false,
                message: "Microsoft Graph email test failed.",
                error: error.message
            });
        }
    });
}

// Handle unknown routes
app.use((req, res) => {
    res.status(404).json({
        success: false,
        message: "Route not found."
    });
});

// Export Express application
module.exports = app;
