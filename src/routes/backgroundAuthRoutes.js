
const express = require("express");
const router = express.Router();

const {
    getBackgroundAccessToken
} = require("../services/tokenService");

router.get("/test", async (req, res) => {
    try {
        const accessToken = await getBackgroundAccessToken();

        res.json({
            success: true,
            message: "Background authentication successful.",
            tokenLength: accessToken.length
        });

    } catch (error) {
        console.error("Background authentication test failed:", error.message);

        res.status(500).json({
            success: false,
            message: error.message
        });
    }
});

module.exports = router;
