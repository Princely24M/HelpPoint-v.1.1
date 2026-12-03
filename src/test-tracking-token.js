
require("dotenv").config();

const {
    generateTrackingToken,
    decryptToken
} = require("./services/trackingTokenService");

function testTrackingToken() {
    try {
        console.log("Starting tracking token tests...");

        // Generate token.
        const generated = generateTrackingToken();

        console.log("TEST 1: Token generation");

        if (
            !generated.token ||
            generated.token.length !== 43
        ) {
            throw new Error("Token generation failed.");
        }

        console.log("PASS: Secure token generated.");

        // Test encrypted token decryption.
        console.log("TEST 2: Token encryption and decryption");

        const decrypted = decryptToken(
            generated.encryptedToken
        );

        if (decrypted !== generated.token) {
            throw new Error("Token decryption did not match.");
        }

        console.log("PASS: Encryption and decryption match.");

        // Confirm the database hash is not the original token.
        console.log("TEST 3: Token hash");

        if (
            generated.tokenHash === generated.token ||
            generated.tokenHash.length !== 64
        ) {
            throw new Error("Token hash validation failed.");
        }

        console.log("PASS: SHA-256 hash generated.");

        // Confirm repeated encryption uses different IVs.
        console.log("TEST 4: Encryption randomness");

        const secondGeneration = generateTrackingToken();

        if (
            generated.encryptedToken.iv ===
            secondGeneration.encryptedToken.iv
        ) {
            throw new Error("Encryption IV was reused.");
        }

        console.log("PASS: Independent encryption IVs generated.");

        console.log("--------------------------------");
        console.log("ALL TRACKING TOKEN TESTS PASSED");
        console.log("--------------------------------");

    } catch (error) {
        console.error("TRACKING TOKEN TEST FAILED:");
        console.error(error.message);

        process.exitCode = 1;
    }
}

testTrackingToken();
