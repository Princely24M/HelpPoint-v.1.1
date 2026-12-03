
"use strict";

// ========================================
// 1. Get HTML elements
// ========================================

const loadingState = document.getElementById("loading-state");
const errorState = document.getElementById("error-state");
const errorMessage = document.getElementById("error-message");
const ticketContent = document.getElementById("ticket-content");

const ticketReference = document.getElementById("ticket-reference");
const ticketStatus = document.getElementById("ticket-status");
const ticketTitle = document.getElementById("ticket-title");
const ticketCategory = document.getElementById("ticket-category");
const ticketPriority = document.getElementById("ticket-priority");
const ticketCreated = document.getElementById("ticket-created");
const ticketUpdated = document.getElementById("ticket-updated");
const ticketDescription = document.getElementById("ticket-description");

const updatesList = document.getElementById("updates-list");
const updateCount = document.getElementById("update-count");
const emptyUpdates = document.getElementById("empty-updates");


// ========================================
// 2. Display page states
// ========================================

function showLoading() {
    loadingState.classList.remove("hidden");
    errorState.classList.add("hidden");
    ticketContent.classList.add("hidden");
}

function showError(message) {
    loadingState.classList.add("hidden");
    ticketContent.classList.add("hidden");
    errorState.classList.remove("hidden");

    errorMessage.textContent = message;
}

function showTicket() {
    loadingState.classList.add("hidden");
    errorState.classList.add("hidden");
    ticketContent.classList.remove("hidden");
}


// ========================================
// 3. Read tracking token from URL
// ========================================

function getTrackingToken() {
    const pathSegments = window.location.pathname
        .split("/")
        .filter(Boolean);

    if (
        pathSegments.length !== 2 ||
        pathSegments[0] !== "track"
    ) {
        return null;
    }

    try {
        return decodeURIComponent(pathSegments[1]);
    } catch {
        return null;
    }
}


// ========================================
// 4. Format dates safely
// ========================================

function formatDate(value) {
    if (!value) {
        return "Not available";
    }

    const date = new Date(value);

    if (Number.isNaN(date.getTime())) {
        return "Not available";
    }

    return new Intl.DateTimeFormat("en-ZA", {
        day: "numeric",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit"
    }).format(date);
}


// ========================================
// 5. Format ticket status
// ========================================

function formatStatus(status) {
    const normalized = String(status || "")
        .trim()
        .toLowerCase();

    const statusClasses = {
        "open": "status-open",
        "in progress": "status-in-progress",
        "pending": "status-pending",
        "resolved": "status-resolved",
        "closed": "status-closed"
    };

    ticketStatus.className = "status-badge";

    if (statusClasses[normalized]) {
        ticketStatus.classList.add(statusClasses[normalized]);
    }

    ticketStatus.textContent = status || "Unknown";
}


// ========================================
// 6. Display ticket information
// ========================================

function displayTicket(ticket) {
    ticketReference.textContent =
        ticket.reference || "Not available";

    ticketTitle.textContent =
        ticket.title || "No title provided";

    ticketCategory.textContent =
        ticket.category || "Not specified";

    ticketPriority.textContent =
        ticket.priority || "Not specified";

    ticketCreated.textContent =
        formatDate(ticket.createdAt);

    ticketUpdated.textContent =
        formatDate(ticket.updatedAt);

    ticketDescription.textContent =
        ticket.description || "No description provided.";

    formatStatus(ticket.status);
}


// ========================================
// 7. Display public ticket updates
// ========================================

function displayUpdates(updates) {
    updatesList.replaceChildren();

    const publicUpdates = Array.isArray(updates)
        ? [...updates].sort((a, b) => {
            return new Date(a.createdAt) - new Date(b.createdAt);
        })
        : [];

    updateCount.textContent =
        `${publicUpdates.length} ${
            publicUpdates.length === 1 ? "update" : "updates"
        }`;

    if (publicUpdates.length === 0) {
        emptyUpdates.classList.remove("hidden");
        return;
    }

    emptyUpdates.classList.add("hidden");

    publicUpdates.forEach(update => {
        const item = document.createElement("article");
        item.className = "update-item";

        const marker = document.createElement("div");
        marker.className = "update-marker";
        marker.setAttribute("aria-hidden", "true");

        const card = document.createElement("div");
        card.className = "update-card";

        const header = document.createElement("div");
        header.className = "update-header";

        const author = document.createElement("span");
        author.className = "update-author";

        const authorType = String(update.authorType || "")
            .trim()
            .toLowerCase();

        author.textContent =
            authorType === "employee"
                ? "You"
                : authorType === "staff"
                    ? "Support Team"
                    : "Support Update";

        const date = document.createElement("span");
        date.className = "update-date";
        date.textContent = formatDate(update.createdAt);

        const message = document.createElement("p");
        message.className = "update-message";
        message.textContent = update.message || "";

        header.append(author, date);
        card.append(header, message);
        item.append(marker, card);

        updatesList.appendChild(item);
    });
}


// ========================================
// 8. Retrieve ticket from backend
// ========================================

async function loadTicket() {
    showLoading();

    const token = getTrackingToken();

    if (!token || !/^[A-Za-z0-9_-]{43}$/.test(token)) {
        showError(
            "The tracking link is invalid. Please check the link in your confirmation email."
        );
        return;
    }

    try {
        const response = await fetch(
            `/api/track/${encodeURIComponent(token)}`,
            {
                method: "GET",
                headers: {
                    "Accept": "application/json"
                },
                cache: "no-store",
                credentials: "omit",
                referrerPolicy: "no-referrer"
            }
        );

        const result = await response.json();

        if (!response.ok || !result.success) {
            showError(
                result.message ||
                "This tracking link is invalid or has expired."
            );
            return;
        }

        const ticket = result.data?.ticket;
        const updates = result.data?.updates;

        if (!ticket) {
            showError(
                "We could not retrieve your ticket information."
            );
            return;
        }

        displayTicket(ticket);
        displayUpdates(updates);

        showTicket();

    } catch (error) {
        console.error(
            "Ticket tracking request failed:",
            error.message
        );

        showError(
            "We could not connect to the support system. Please try again later."
        );
    }
}


// ========================================
// 9. Start tracking page
// ========================================

document.addEventListener("DOMContentLoaded", loadTicket);
