
document.addEventListener("DOMContentLoaded", async () => {

    const messageElement = document.getElementById("login-message");

    function showMessage(message, type = "error") {
        messageElement.textContent = message;
        messageElement.className = `login-message ${type}`;
    }

    try {

        const response = await fetch("/api/staff/me", {
            method: "GET",
            credentials: "same-origin",
            headers: {
                "Accept": "application/json"
            },
            cache: "no-store"
        });

        if (response.status === 401) {
            return;
        }

        if (response.status === 403) {
            showMessage(
                "Your staff account is inactive or you are not authorised to access this portal."
            );
            return;
        }

        if (!response.ok) {
            showMessage(
                "Unable to verify your staff session. Please try again."
            );
            return;
        }

        const data = await response.json();

        if (!data.success || !data.staff) {
            showMessage("Unable to verify your staff account.");
            return;
        }

        const role = data.staff.role;

        if (role === "admin") {
            window.location.replace("/admin.html");
            return;
        }

        if (role === "support") {
            window.location.replace("/support.html");
            return;
        }

        showMessage("Your account does not have an authorised staff role.");

    } catch (error) {

        console.error("Login session verification failed:", error);

        showMessage(
            "Unable to connect to the server. Please refresh the page."
        );
    }

});
