
require("dotenv").config();

const {
    getBackgroundAccessToken
} = require("./services/tokenService");

async function testBackgroundAuthentication() {
    try {
        console.log("Testing background Microsoft authentication...");

        const accessToken = await getBackgroundAccessToken();

        if (accessToken) {
            console.log("SUCCESS: Background access token obtained.");
            console.log("Token length:", accessToken.length);
        }

    } catch (error) {
        console.error("Background authentication failed:");
        console.error(error.message);
    }
}

testBackgroundAuthentication();
