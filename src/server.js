
require("dotenv").config();

const app = require("./app");

const PORT = process.env.PORT || 3000;
const HOST = "0.0.0.0";

// Start the HTTP server
app.listen(PORT, HOST, () => {
    console.log(`HelpPoint Support server running on port ${PORT}`);
});
