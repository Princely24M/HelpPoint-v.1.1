
const express = require("express");
const rateLimit = require("express-rate-limit");

const {
    verifyTrackingToken
} = require("../services/trackingTokenService");

const {
    getPublicTicketById
} = require("../services/ticketTrackingService");

const router = express.Router();


// Prevent excessive requests to the public tracking endpoint.
const trackingRateLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 30,
    standardHeaders: "draft-8",
    legacyHeaders: false,

    handler: (req, res) => {
        res.status(429).json({
            success: false,
            message: "Too many tracking requests. Please try again later."
        });
    }
});


// Retrieve a ticket using its secure tracking token.
router.get("/:token", trackingRateLimiter, async (req, res) => {
    // Prevent browsers and intermediary caches from storing ticket data.
    res.set("Cache-Control", "no-store, no-cache, must-revalidate, private");
    res.set("Pragma", "no-cache");
    res.set("Referrer-Policy", "no-referrer");

    try {
        const { token } = req.params;

        // Validate the secure tracking token.
        const access = await verifyTrackingToken(token);

        if (!access) {
            return res.status(404).json({
                success: false,
                message: "This tracking link is invalid or has expired."
            });
        }

        // Retrieve the ticket using the verified internal ticket ID.
        const ticketData = await getPublicTicketById(
            access.ticketId
        );

        if (!ticketData) {
            return res.status(404).json({
                success: false,
                message: "This tracking link is invalid or has expired."
            });
        }

        return res.status(200).json({
            success: true,
            data: ticketData
        });

    } catch (error) {
        console.error(
            "Public ticket tracking failed:",
            error.message
        );

        return res.status(500).json({
            success: false,
            message: "Unable to retrieve ticket information. Please try again later."
        });
    }
});


module.exports = router;
