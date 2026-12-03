
"use strict";

document.addEventListener("DOMContentLoaded", () => {

    // -----------------------------------------
    // DOM ELEMENTS
    // -----------------------------------------

    const elements = {
        message: document.getElementById("dashboard-message"),

        sidebarName: document.getElementById("sidebar-name"),
        sidebarRole: document.getElementById("sidebar-role"),
        sidebarAvatar: document.getElementById("sidebar-avatar"),

        totalStaff: document.getElementById("total-staff"),
        activeStaff: document.getElementById("active-staff"),
        adminCount: document.getElementById("admin-count"),
        supportCount: document.getElementById("support-count"),

        recentStaffBody: document.getElementById("recent-staff-body"),
        staffTableBody: document.getElementById("staff-table-body"),
        staffCountLabel: document.getElementById("staff-count-label"),

        staffSearch: document.getElementById("staff-search"),
        roleFilter: document.getElementById("role-filter"),
        statusFilter: document.getElementById("status-filter"),

        staffModal: document.getElementById("staff-modal"),
        staffForm: document.getElementById("staff-form"),
        saveStaffButton: document.getElementById("save-staff-button"),

        confirmationModal: document.getElementById("confirmation-modal"),
        confirmationTitle: document.getElementById("confirmation-title"),
        confirmationMessage: document.getElementById("confirmation-message"),
        confirmButton: document.getElementById("confirm-action"),

        logoutButton: document.getElementById("logout-button"),

        // Ticket management
        ticketSearch: document.getElementById("admin-ticket-search"),
        ticketStatus: document.getElementById("admin-ticket-status"),
        ticketPriority: document.getElementById("admin-ticket-priority"),
        ticketTableBody: document.getElementById("admin-ticket-table-body"),
        ticketCount: document.getElementById("admin-ticket-count"),
        ticketDetails: document.getElementById("admin-ticket-details"),
        refreshTicketsButton: document.getElementById("admin-refresh-tickets")
    };


    // -----------------------------------------
    // APPLICATION STATE
    // -----------------------------------------

    let currentStaff = null;
    let staffMembers = [];
    let pendingAction = null;
    let messageTimeout = null;

    let tickets = [];
    let selectedTicketId = null;
    let ticketTotal = 0;

    let ticketSearchTimeout = null;
    let ticketLoadSequence = 0;
    let ticketDetailSequence = 0;


    // -----------------------------------------
    // UTILITY FUNCTIONS
    // -----------------------------------------

    function showMessage(message, type = "info") {

        clearTimeout(messageTimeout);

        elements.message.textContent = message;
        elements.message.className = `dashboard-message show ${type}`;

        messageTimeout = setTimeout(() => {
            elements.message.className = "dashboard-message";
        }, 6000);
    }


    function createElement(tag, className, text) {

        const element = document.createElement(tag);

        if (className) {
            element.className = className;
        }

        if (text !== undefined && text !== null) {
            element.textContent = String(text);
        }

        return element;
    }


    function getInitials(name) {

        return String(name || "Staff")
            .trim()
            .split(/\s+/)
            .slice(0, 2)
            .map(part => part.charAt(0).toUpperCase())
            .join("");
    }


    function formatDate(dateValue) {

        if (!dateValue) {
            return "Not available";
        }

        const date = new Date(dateValue);

        if (Number.isNaN(date.getTime())) {
            return "Not available";
        }

        return new Intl.DateTimeFormat("en-ZA", {
            day: "2-digit",
            month: "short",
            year: "numeric"
        }).format(date);
    }


    function formatDateTime(dateValue) {

        if (!dateValue) {
            return "Not available";
        }

        const date = new Date(dateValue);

        if (Number.isNaN(date.getTime())) {
            return "Not available";
        }

        return new Intl.DateTimeFormat("en-ZA", {
            day: "2-digit",
            month: "short",
            year: "numeric",
            hour: "2-digit",
            minute: "2-digit"
        }).format(date);
    }


    function apiRequest(url, options = {}) {

        return fetch(url, {
            credentials: "same-origin",
            cache: "no-store",

            ...options,

            headers: {
                Accept: "application/json",

                ...(options.body ? {
                    "Content-Type": "application/json"
                } : {}),

                ...options.headers
            }
        }).then(async response => {

            let data;

            try {
                data = await response.json();
            } catch {
                data = {};
            }

            if (!response.ok) {

                const error = new Error(
                    data.message || `Request failed (${response.status}).`
                );

                error.status = response.status;

                throw error;
            }

            return data;
        });
    }


    function handleApiError(error) {

        console.error("Admin dashboard error:", error);

        if (error.status === 401) {
            window.location.replace("/login.html");
            return;
        }

        if (error.status === 403) {

            showMessage(
                "Access denied. Your account does not have administrator permissions.",
                "error"
            );

            setTimeout(() => {
                window.location.replace("/login.html");
            }, 1800);

            return;
        }

        showMessage(
            error.message || "Something went wrong. Please try again.",
            "error"
        );
    }


    // -----------------------------------------
    // AUTHENTICATION
    // -----------------------------------------

    async function verifyAdministrator() {

        try {

            const data = await apiRequest("/api/staff/me");

            if (!data.success || !data.staff) {
                window.location.replace("/login.html");
                return false;
            }

            currentStaff = data.staff;

            if (
                currentStaff.role !== "admin" ||
                currentStaff.isActive !== true
            ) {
                window.location.replace("/login.html");
                return false;
            }

            elements.sidebarName.textContent = currentStaff.fullName;
            elements.sidebarRole.textContent = "Administrator";

            elements.sidebarAvatar.textContent =
                getInitials(currentStaff.fullName);

            return true;

        } catch (error) {

            handleApiError(error);
            return false;
        }
    }


    // -----------------------------------------
    // LOAD STAFF MEMBERS
    // -----------------------------------------

    async function loadStaff() {

        elements.staffTableBody.replaceChildren(
            createElement("tr", "", "")
        );

        const loadingCell = createElement(
            "td",
            "empty-state",
            "Loading staff accounts..."
        );

        loadingCell.colSpan = 6;

        elements.staffTableBody.firstElementChild.appendChild(
            loadingCell
        );


        try {

            const data = await apiRequest("/api/staff");

            if (!Array.isArray(data.staff)) {
                throw new Error("Invalid staff information received.");
            }

            staffMembers = data.staff;

            updateOverview();
            renderRecentStaff();
            renderStaffTable();

        } catch (error) {

            handleApiError(error);

            elements.staffTableBody.replaceChildren();

            const row = createElement("tr");

            const cell = createElement(
                "td",
                "empty-state",
                "Unable to load staff accounts."
            );

            cell.colSpan = 6;
            row.appendChild(cell);

            elements.staffTableBody.appendChild(row);
        }
    }


    // -----------------------------------------
    // OVERVIEW STATISTICS
    // -----------------------------------------

    function updateOverview() {

        const activeMembers = staffMembers.filter(
            staff => staff.isActive === true
        );

        const administrators = staffMembers.filter(
            staff => staff.role === "admin"
        );

        const supportMembers = staffMembers.filter(
            staff => staff.role === "support"
        );

        elements.totalStaff.textContent = staffMembers.length;
        elements.activeStaff.textContent = activeMembers.length;
        elements.adminCount.textContent = administrators.length;
        elements.supportCount.textContent = supportMembers.length;
    }


    // -----------------------------------------
    // RECENT STAFF
    // -----------------------------------------

    function renderRecentStaff() {

        elements.recentStaffBody.replaceChildren();

        const recentMembers = [...staffMembers]
            .sort((a, b) => {
                return new Date(b.createdAt) - new Date(a.createdAt);
            })
            .slice(0, 5);


        if (recentMembers.length === 0) {

            const row = createElement("tr");

            const cell = createElement(
                "td",
                "empty-state",
                "No staff accounts have been registered yet."
            );

            cell.colSpan = 4;
            row.appendChild(cell);

            elements.recentStaffBody.appendChild(row);
            return;
        }


        recentMembers.forEach(staff => {

            const row = createElement("tr");

            const identityCell = createElement("td");
            const identity = createElement("div", "staff-identity");

            const avatar = createElement(
                "div",
                "staff-avatar",
                getInitials(staff.fullName)
            );

            const nameContainer = createElement("div");

            nameContainer.appendChild(
                createElement("strong", "", staff.fullName)
            );

            nameContainer.appendChild(
                createElement("span", "", staff.email)
            );

            identity.append(avatar, nameContainer);
            identityCell.appendChild(identity);

            const roleCell = createElement("td");
            roleCell.appendChild(createRoleBadge(staff.role));

            const statusCell = createElement("td");
            statusCell.appendChild(createStatusBadge(staff.isActive));

            const dateCell = createElement(
                "td",
                "",
                formatDate(staff.createdAt)
            );

            row.append(
                identityCell,
                roleCell,
                statusCell,
                dateCell
            );

            elements.recentStaffBody.appendChild(row);
        });
    }


    // -----------------------------------------
    // STAFF TABLE
    // -----------------------------------------

    function createRoleBadge(role) {

        const label = role === "admin"
            ? "Administrator"
            : "Support";

        return createElement(
            "span",
            `role-badge ${role === "admin" ? "role-admin" : "role-support"}`,
            label
        );
    }


    function createStatusBadge(isActive) {

        return createElement(
            "span",
            `status-badge ${isActive ? "status-active" : "status-inactive"}`,
            isActive ? "Active" : "Inactive"
        );
    }


    function renderStaffTable() {

        const search = elements.staffSearch.value
            .trim()
            .toLowerCase();

        const role = elements.roleFilter.value;
        const status = elements.statusFilter.value;


        const filteredStaff = staffMembers.filter(staff => {

            const matchesSearch =
                String(staff.fullName || "").toLowerCase().includes(search) ||
                String(staff.email || "").toLowerCase().includes(search);

            const matchesRole =
                !role || staff.role === role;

            const matchesStatus =
                !status ||
                (status === "active" && staff.isActive === true) ||
                (status === "inactive" && staff.isActive === false);

            return matchesSearch && matchesRole && matchesStatus;
        });


        elements.staffTableBody.replaceChildren();

        elements.staffCountLabel.textContent =
            `Showing ${filteredStaff.length} of ${staffMembers.length} staff members`;


        if (filteredStaff.length === 0) {

            const row = createElement("tr");

            const cell = createElement(
                "td",
                "empty-state",
                "No staff members match your search."
            );

            cell.colSpan = 6;
            row.appendChild(cell);

            elements.staffTableBody.appendChild(row);
            return;
        }


        filteredStaff.forEach(staff => {

            const row = createElement("tr");

            const identityCell = createElement("td");
            const identity = createElement("div", "staff-identity");

            identity.appendChild(
                createElement(
                    "div",
                    "staff-avatar",
                    getInitials(staff.fullName)
                )
            );

            const nameContainer = createElement("div");

            nameContainer.appendChild(
                createElement("strong", "", staff.fullName)
            );

            identity.appendChild(nameContainer);
            identityCell.appendChild(identity);

            const emailCell = createElement(
                "td",
                "",
                staff.email
            );

            const roleCell = createElement("td");
            roleCell.appendChild(createRoleBadge(staff.role));

            const statusCell = createElement("td");
            statusCell.appendChild(createStatusBadge(staff.isActive));

            const dateCell = createElement(
                "td",
                "",
                formatDate(staff.createdAt)
            );

            const actionCell = createElement("td");
            const actions = createElement("div", "action-group");

            const roleButton = createElement(
                "button",
                "action-button",
                staff.role === "admin"
                    ? "Make Support"
                    : "Make Admin"
            );

            roleButton.type = "button";

            roleButton.addEventListener("click", () => {
                confirmRoleChange(staff);
            });

            const statusButton = createElement(
                "button",
                `action-button ${staff.isActive ? "danger" : ""}`,
                staff.isActive ? "Deactivate" : "Activate"
            );

            statusButton.type = "button";

            statusButton.disabled =
                currentStaff.id === staff.id && staff.isActive;

            statusButton.title =
                currentStaff.id === staff.id
                    ? "You cannot deactivate your own account."
                    : "";

            statusButton.addEventListener("click", () => {
                confirmStatusChange(staff);
            });

            actions.append(roleButton, statusButton);
            actionCell.appendChild(actions);

            row.append(
                identityCell,
                emailCell,
                roleCell,
                statusCell,
                dateCell,
                actionCell
            );

            elements.staffTableBody.appendChild(row);
        });
    }


    // -----------------------------------------
    // TICKET MANAGEMENT
    // -----------------------------------------

    async function loadTickets() {

        const requestSequence = ++ticketLoadSequence;

        elements.ticketTableBody.replaceChildren();

        const loadingRow = createElement("tr");

        const loadingCell = createElement(
            "td",
            "empty-state",
            "Loading tickets..."
        );

        loadingCell.colSpan = 6;

        loadingRow.appendChild(loadingCell);
        elements.ticketTableBody.appendChild(loadingRow);

        elements.ticketCount.textContent = "Loading tickets...";


        const params = new URLSearchParams({
            limit: "50",
            offset: "0"
        });

        const search = elements.ticketSearch.value.trim();
        const status = elements.ticketStatus.value;
        const priority = elements.ticketPriority.value;

        if (search) params.set("search", search);
        if (status) params.set("status", status);
        if (priority) params.set("priority", priority);


        try {

            const data = await apiRequest(
                `/api/tickets?${params.toString()}`
            );

            if (requestSequence !== ticketLoadSequence) {
                return;
            }

            if (!Array.isArray(data.tickets)) {
                throw new Error("Invalid ticket information received.");
            }

            tickets = data.tickets;
            ticketTotal = Number(data.total ?? tickets.length);

            renderTicketTable();


            if (selectedTicketId !== null) {

                const selectedTicket = tickets.find(
                    ticket =>
                        Number(ticket.id) === Number(selectedTicketId)
                );

                if (selectedTicket) {

                    await loadTicketDetails(selectedTicketId);

                } else {

                    selectedTicketId = null;
                    ticketDetailSequence++;

                    showEmptyTicketDetails();
                    renderTicketTable();
                }
            }

        } catch (error) {

            if (requestSequence !== ticketLoadSequence) {
                return;
            }

            elements.ticketTableBody.replaceChildren();

            const row = createElement("tr");

            const cell = createElement(
                "td",
                "empty-state",
                "Unable to load tickets. Please try refreshing."
            );

            cell.colSpan = 6;
            row.appendChild(cell);

            elements.ticketTableBody.appendChild(row);

            elements.ticketCount.textContent = "Tickets unavailable";

            handleApiError(error);
        }
    }


    function renderTicketTable() {

        elements.ticketTableBody.replaceChildren();

        elements.ticketCount.textContent =
            `Showing ${tickets.length} of ${ticketTotal} tickets`;


        if (tickets.length === 0) {

            const row = createElement("tr");

            const cell = createElement(
                "td",
                "empty-state",
                "No tickets match your search or filters."
            );

            cell.colSpan = 6;
            row.appendChild(cell);

            elements.ticketTableBody.appendChild(row);
            return;
        }


        tickets.forEach(ticket => {

            const row = createElement("tr");

            row.classList.add("ticket-row");
            row.dataset.ticketId = ticket.id;
            row.style.cursor = "pointer";

            if (Number(ticket.id) === Number(selectedTicketId)) {
                row.classList.add("selected");
            }

            const values = [
                ticket.ticket_number || "Not available",
                ticket.title || "Untitled ticket",
                ticket.requester_name || ticket.requester_email || "Unknown",
                ticket.priority || "Normal",
                ticket.status || "Open",
                formatDate(ticket.created_at)
            ];

            values.forEach(value => {
                row.appendChild(createElement("td", "", value));
            });

            row.addEventListener("click", () => {
                loadTicketDetails(ticket.id);
            });

            elements.ticketTableBody.appendChild(row);
        });
    }


    function showEmptyTicketDetails() {

        elements.ticketDetails.replaceChildren(
            createElement(
                "div",
                "ticket-placeholder",
                ""
            )
        );

        const placeholder = elements.ticketDetails.firstElementChild;

        placeholder.appendChild(
            createElement(
                "div",
                "ticket-placeholder-icon",
                "▤"
            )
        );

        placeholder.appendChild(
            createElement(
                "h3",
                "",
                "No ticket selected"
            )
        );

        placeholder.appendChild(
            createElement(
                "p",
                "",
                "Select a ticket from the table to view its information and conversation."
            )
        );
    }


    async function loadTicketDetails(ticketId) {

        selectedTicketId = ticketId;

        const requestSequence = ++ticketDetailSequence;

        elements.ticketDetails.replaceChildren(
            createElement(
                "div",
                "empty-state",
                "Loading ticket details..."
            )
        );

        renderTicketTable();


        try {

            const data = await apiRequest(
                `/api/tickets/${ticketId}`
            );

            if (requestSequence !== ticketDetailSequence) {
                return;
            }

            if (!data.ticket) {
                throw new Error("Ticket details could not be retrieved.");
            }

            renderTicketDetails(
                data.ticket,
                data.updates || []
            );

        } catch (error) {

            if (requestSequence !== ticketDetailSequence) {
                return;
            }

            showEmptyTicketDetails();
            handleApiError(error);
        }
    }


    // -----------------------------------------
    // ADMIN TICKET PREVIEW
    // -----------------------------------------

    function renderTicketDetails(ticket, updates) {

        const container = elements.ticketDetails;

        container.replaceChildren();

        // -----------------------------------------
        // TICKET HEADER
        // -----------------------------------------

        const header = createElement(
            "div",
            "ticket-detail-header"
        );

        const headingContent = createElement("div");

        headingContent.appendChild(
            createElement(
                "small",
                "ticket-detail-date",
                ticket.ticket_number || "Ticket"
            )
        );

        headingContent.appendChild(
            createElement(
                "h2",
                "ticket-detail-title",
                ticket.title || "Untitled ticket"
            )
        );

        headingContent.appendChild(
            createElement(
                "p",
                "ticket-detail-date",
                `Created ${formatDateTime(ticket.created_at)}`
            )
        );

        header.appendChild(headingContent);

        const badges = createElement(
            "div",
            "ticket-detail-badges"
        );

        const statusValue = String(ticket.status || "open")
            .toLowerCase()
            .replace(/\s+/g, "-");

        const priorityValue = String(ticket.priority || "normal")
            .toLowerCase();

        badges.appendChild(
            createElement(
                "span",
                `status-badge status-${statusValue}`,
                ticket.status || "Unknown"
            )
        );

        badges.appendChild(
            createElement(
                "span",
                `priority-badge priority-${priorityValue}`,
                ticket.priority || "Normal"
            )
        );

        header.appendChild(badges);

        container.appendChild(header);


        // -----------------------------------------
        // TICKET INFORMATION
        // -----------------------------------------

        const informationCard = createElement(
            "section",
            "ticket-info-card"
        );

        informationCard.appendChild(
            createElement(
                "h3",
                "",
                "Ticket information"
            )
        );

        const informationGrid = createElement(
            "div",
            "ticket-info-grid"
        );

        const fields = [
            ["Requester", ticket.requester_name],
            ["Email address", ticket.requester_email],
            ["Category", ticket.category],
            ["Source", ticket.source],
            ["Assigned to", ticket.assigned_staff_name || "Unassigned"],
            ["Created", formatDateTime(ticket.created_at)],
            ["Last updated", formatDateTime(ticket.updated_at)]
        ];

        fields.forEach(([label, value]) => {

            const field = createElement(
                "div",
                "ticket-info-item"
            );

            field.appendChild(
                createElement("span", "", label)
            );

            field.appendChild(
                createElement(
                    "strong",
                    "",
                    value || "Not available"
                )
            );

            informationGrid.appendChild(field);
        });

        informationCard.appendChild(informationGrid);


        // -----------------------------------------
        // TICKET DESCRIPTION
        // -----------------------------------------

        const description = createElement(
            "div",
            "ticket-description"
        );

        description.appendChild(
            createElement(
                "h4",
                "",
                "Description"
            )
        );

        description.appendChild(
            createElement(
                "p",
                "",
                ticket.description || "No description provided."
            )
        );

        informationCard.appendChild(description);

        container.appendChild(informationCard);


        // -----------------------------------------
        // TICKET CONVERSATION
        // -----------------------------------------

        const conversationCard = createElement(
            "section",
            "ticket-info-card"
        );

        const conversationHeading = createElement(
            "div",
            "conversation-heading"
        );

        const safeUpdates = Array.isArray(updates)
            ? updates
            : [];

        conversationHeading.appendChild(
            createElement(
                "h3",
                "",
                "Ticket conversation"
            )
        );

        conversationHeading.appendChild(
            createElement(
                "span",
                "",
                `${safeUpdates.length} updates`
            )
        );

        conversationCard.appendChild(conversationHeading);


        if (safeUpdates.length === 0) {

            conversationCard.appendChild(
                createElement(
                    "div",
                    "empty-state",
                    "No updates have been recorded for this ticket."
                )
            );

            container.appendChild(conversationCard);

            return;
        }


        const conversationList = createElement(
            "div",
            "conversation-updates"
        );

        safeUpdates.forEach(update => {

            const item = createElement(
                "article",
                "conversation-item"
            );

            const itemHeader = createElement(
                "div",
                "conversation-item-header"
            );

            itemHeader.appendChild(
                createElement(
                    "strong",
                    "",
                    update.authorName || "Unknown"
                )
            );

            itemHeader.appendChild(
                createElement(
                    "span",
                    "",
                    formatDateTime(update.createdAt)
                )
            );

            itemHeader.appendChild(
                createElement(
                    "span",
                    update.isInternal
                        ? "internal-note-label"
                        : "public-reply-label",
                    update.isInternal
                        ? "INTERNAL NOTE"
                        : "PUBLIC REPLY"
                )
            );

            item.appendChild(itemHeader);

            item.appendChild(
                createElement(
                    "p",
                    "conversation-message",
                    update.message || ""
                )
            );

            conversationList.appendChild(item);
        });

        conversationCard.appendChild(conversationList);

        container.appendChild(conversationCard);
    }


    // -----------------------------------------
    // NAVIGATION
    // -----------------------------------------

    function showSection(sectionName) {

        const sections = {
            overview: document.getElementById("overview-section"),
            staff: document.getElementById("staff-section"),
            tickets: document.getElementById("tickets-section")
        };

        Object.entries(sections).forEach(([name, section]) => {

            if (!section) return;

            section.classList.toggle(
                "hidden",
                name !== sectionName
            );
        });


        document.querySelectorAll(".nav-link[data-section]").forEach(link => {

            link.classList.toggle(
                "active",
                link.dataset.section === sectionName
            );
        });


        const titles = {
            overview: "Overview",
            staff: "Staff Management",
            tickets: "Ticket Management"
        };

        document.getElementById("page-title").textContent =
            titles[sectionName] || "Overview";


        if (sectionName === "tickets") {
            loadTickets();
        }
    }


    document.querySelectorAll(".nav-link[data-section]").forEach(link => {

        link.addEventListener("click", event => {

            event.preventDefault();

            showSection(link.dataset.section);
        });
    });


    document.getElementById("view-all-staff")
        .addEventListener("click", () => {
            showSection("staff");
        });


    // -----------------------------------------
    // STAFF FILTERS
    // -----------------------------------------

    elements.staffSearch.addEventListener(
        "input",
        renderStaffTable
    );

    elements.roleFilter.addEventListener(
        "change",
        renderStaffTable
    );

    elements.statusFilter.addEventListener(
        "change",
        renderStaffTable
    );


    document.getElementById("refresh-staff")
        .addEventListener("click", loadStaff);


    // -----------------------------------------
    // TICKET FILTERS AND REFRESH
    // -----------------------------------------

    elements.ticketSearch.addEventListener("input", () => {

        clearTimeout(ticketSearchTimeout);

        ticketSearchTimeout = setTimeout(() => {
            loadTickets();
        }, 350);
    });


    elements.ticketStatus.addEventListener(
        "change",
        loadTickets
    );


    elements.ticketPriority.addEventListener(
        "change",
        loadTickets
    );


    elements.refreshTicketsButton.addEventListener(
        "click",
        loadTickets
    );


    // -----------------------------------------
    // ADD STAFF MODAL
    // -----------------------------------------

    function openStaffModal() {
        elements.staffModal.classList.remove("hidden");
    }


    function closeStaffModal() {

        elements.staffModal.classList.add("hidden");
        elements.staffForm.reset();
    }


    document.getElementById("add-staff-button")
        .addEventListener("click", openStaffModal);


    document.getElementById("overview-add-staff")
        .addEventListener("click", openStaffModal);


    document.getElementById("close-staff-modal")
        .addEventListener("click", closeStaffModal);


    document.getElementById("cancel-staff")
        .addEventListener("click", closeStaffModal);


    elements.staffModal.addEventListener("click", event => {

        if (event.target === elements.staffModal) {
            closeStaffModal();
        }
    });


    elements.staffForm.addEventListener("submit", async event => {

        event.preventDefault();

        const formData = new FormData(elements.staffForm);

        const staffData = {
            fullName: formData.get("fullName").trim(),
            email: formData.get("email").trim(),
            tenantId: formData.get("tenantId").trim(),
            microsoftUserId: formData.get("microsoftUserId").trim(),
            role: formData.get("role")
        };


        if (
            !staffData.fullName ||
            !staffData.email ||
            !staffData.tenantId ||
            !staffData.microsoftUserId
        ) {

            showMessage(
                "Please complete all staff registration fields.",
                "error"
            );

            return;
        }


        elements.saveStaffButton.disabled = true;
        elements.saveStaffButton.textContent = "Registering...";


        try {

            await apiRequest("/api/staff", {
                method: "POST",
                body: JSON.stringify(staffData)
            });

            closeStaffModal();

            showMessage(
                "Staff member registered successfully.",
                "success"
            );

            await loadStaff();

        } catch (error) {

            handleApiError(error);

        } finally {

            elements.saveStaffButton.disabled = false;
            elements.saveStaffButton.textContent = "Register staff";
        }
    });


    // -----------------------------------------
    // CONFIRMATION MODAL
    // -----------------------------------------

    function openConfirmation(title, message, action) {

        pendingAction = action;

        elements.confirmationTitle.textContent = title;
        elements.confirmationMessage.textContent = message;

        elements.confirmationModal.classList.remove("hidden");
    }


    function closeConfirmation() {

        pendingAction = null;

        elements.confirmationModal.classList.add("hidden");
        elements.confirmButton.disabled = false;
        elements.confirmButton.textContent = "Confirm";
    }


    document.getElementById("cancel-confirmation")
        .addEventListener("click", closeConfirmation);


    elements.confirmationModal.addEventListener("click", event => {

        if (event.target === elements.confirmationModal) {
            closeConfirmation();
        }
    });


    elements.confirmButton.addEventListener("click", async () => {

        if (!pendingAction) {
            return;
        }

        const action = pendingAction;

        elements.confirmButton.disabled = true;
        elements.confirmButton.textContent = "Processing...";


        try {

            await action();

            closeConfirmation();

            await loadStaff();

        } catch (error) {

            closeConfirmation();
            handleApiError(error);
        }
    });


    // -----------------------------------------
    // ROLE CHANGES
    // -----------------------------------------

    function confirmRoleChange(staff) {

        const newRole = staff.role === "admin"
            ? "support"
            : "admin";

        const newRoleLabel = newRole === "admin"
            ? "Administrator"
            : "Support";


        openConfirmation(
            "Change staff role?",
            `Change ${staff.fullName}'s role to ${newRoleLabel}?`,

            async () => {

                await apiRequest(`/api/staff/${staff.id}/role`, {
                    method: "PATCH",
                    body: JSON.stringify({
                        role: newRole
                    })
                });

                showMessage(
                    `${staff.fullName}'s role has been updated.`,
                    "success"
                );
            }
        );
    }


    // -----------------------------------------
    // ACCOUNT STATUS CHANGES
    // -----------------------------------------

    function confirmStatusChange(staff) {

        const newStatus = !staff.isActive;

        const actionLabel = newStatus
            ? "activate"
            : "deactivate";


        if (currentStaff.id === staff.id && !newStatus) {

            showMessage(
                "You cannot deactivate your own administrator account.",
                "error"
            );

            return;
        }


        openConfirmation(
            "Change account status?",
            `Are you sure you want to ${actionLabel} ${staff.fullName}'s account?`,

            async () => {

                await apiRequest(`/api/staff/${staff.id}/status`, {
                    method: "PATCH",
                    body: JSON.stringify({
                        isActive: newStatus
                    })
                });

                showMessage(
                    `${staff.fullName}'s account has been ${newStatus ? "activated" : "deactivated"}.`,
                    "success"
                );
            }
        );
    }


    // -----------------------------------------
    // LOGOUT
    // -----------------------------------------

    elements.logoutButton.addEventListener("click", async () => {

        elements.logoutButton.disabled = true;

        try {

            await apiRequest("/auth/logout", {
                method: "POST"
            });

            window.location.replace("/login.html");

        } catch (error) {

            handleApiError(error);

            elements.logoutButton.disabled = false;
        }
    });


    // -----------------------------------------
    // INITIALISE DASHBOARD
    // -----------------------------------------

    async function initialiseDashboard() {

        showSection("overview");

        const authorised = await verifyAdministrator();

        if (!authorised) {
            return;
        }

        await loadStaff();
    }


    initialiseDashboard();

});
