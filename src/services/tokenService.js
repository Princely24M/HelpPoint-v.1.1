
const { msalClient, scopes } = require("../config/authConfig");

let authenticatedAccount = null;

// Save the Microsoft account after successful sign-in.
function setAuthenticatedAccount(account) {
    if (!account) {
        throw new Error("Microsoft account information is missing.");
    }

    authenticatedAccount = account;
}

// Obtain an access token without requiring another browser login.
async function getBackgroundAccessToken() {
    if (!authenticatedAccount) {
        throw new Error(
            "No Microsoft account is authenticated. Please sign in first."
        );
    }

    const tokenResponse = await msalClient.acquireTokenSilent({
        account: authenticatedAccount,
        scopes
    });

    return tokenResponse.accessToken;
}

module.exports = {
    setAuthenticatedAccount,
    getBackgroundAccessToken
};
