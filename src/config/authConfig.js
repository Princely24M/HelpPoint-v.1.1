
const { ConfidentialClientApplication } = require("@azure/msal-node");

const msalConfig = {
  auth: {
    clientId: process.env.MS_CLIENT_ID,
    authority: process.env.MS_AUTHORITY,
    clientSecret: process.env.MS_CLIENT_SECRET
  }
};

const msalClient = new ConfidentialClientApplication(msalConfig);

const scopes = [
  "User.Read",
  "Mail.Read",
  "Mail.Send"
];

const redirectUri = process.env.MS_REDIRECT_URI;

module.exports = {
  msalClient,
  scopes,
  redirectUri
};
