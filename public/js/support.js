
"use strict";

document.addEventListener("DOMContentLoaded", () => {

    // --------------------------------------------------
    // APPLICATION STATE
    // --------------------------------------------------

    const state = {
        staff: null,

        views: {
            all: {
                tickets: [],
                selectedTicketId: null,
                selectedTicket: null,
                updates: [],
                loadSequence: 0,
                detailSequence: 0,
                searchTimer: null
            },

            assigned: {
                tickets: [],
                selectedTicketId: null,
                selectedTicket: null,
                updates: [],
                loadSequence: 0,
                detailSequence: 0,
                searchTimer: null
            }
        },

        overviewTickets: [],
        totalTicketCount: 0
    };


    // --------------------------------------------------
    // DOM ELEMENTS
    // --------------------------------------------------

    const elements = {
        message: document.getElementById("dashboard-message"),
        pageTitle: document.getElementById("page-title"),

        sidebarName: document.getElementById("sidebar-name"),
        sidebarRole: document.getElementById("sidebar-role"),
        sidebarAvatar: document.getElementById("sidebar-avatar"),

        overviewSection: document.getElementById("overview-section"),
        allTicketsSection: document.getElementById("all-tickets-section"),
        assignedTicketsSection: document.getElementById("my-assigned-tickets-section"),

        totalTickets: document.getElementById("total-tickets"),
        openTickets: document.getElementById("open-tickets"),
        progressTickets: document.getElementById("progress-tickets"),
        resolvedTickets: document.getElementById("resolved-tickets"),

        recentTicketsBody: document.getElementById("recent-tickets-body")
    };


    const pages = {
        all: {
            section: elements.allTicketsSection,
            search: document.getElementById("all-ticket-search"),
            status: document.getElementById("all-ticket-status-filter"),
            priority: document.getElementById("all-ticket-priority-filter"),
            refresh: document.getElementById("all-tickets-refresh"),
            list: document.getElementById("all-ticket-list"),
            count: document.getElementById("all-ticket-count-label"),
            detail: document.getElementById("all-ticket-detail-panel"),
            title: "All Tickets"
        },

        assigned: {
            section: elements.assignedTicketsSection,
            search: document.getElementById("my-assigned-search"),
            status: document.getElementById("my-assigned-status-filter"),
            priority: document.getElementById("my-assigned-priority-filter"),
            refresh: document.getElementById("my-assigned-refresh"),
            list: document.getElementById("my-assigned-list"),
            count: document.getElementById("my-assigned-count-label"),
            detail: document.getElementById("my-assigned-detail-panel"),
            title: "My Assigned Tickets"
        }
    };


    // --------------------------------------------------
    // API REQUEST HELPER
    // --------------------------------------------------

    async function apiRequest(url, options = {}) {

        const response = await fetch(url, {
            credentials: "same-origin",
            cache: "no-store",
            ...options,
            headers: {
                ...(options.headers || {})
            }
        });

        let data = {};

        try {
            data = await response.json();
        } catch {
            data = {};
        }

        if (response.status === 401) {
            window.location.href = "/login.html";
            throw new Error("Your session has expired. Please sign in again.");
        }

        if (response.status === 403) {
            throw new Error(
                data.message || "You are not authorised to perform this action."
            );
        }

        if (!response.ok || data.success === false) {
            throw new Error(
                data.message || "The request could not be completed."
            );
        }

        return data;
    }


    // --------------------------------------------------
    // MESSAGE DISPLAY
    // --------------------------------------------------

    let messageTimer = null;

    function showMessage(message, type = "info") {

        elements.message.textContent = message;
        elements.message.className = `dashboard-message show ${type}`;

        window.clearTimeout(messageTimer);

        messageTimer = window.setTimeout(() => {
            elements.message.className = "dashboard-message";
            elements.message.textContent = "";
        }, 5000);
    }


    // --------------------------------------------------
    // SAFE DOM HELPERS
    // --------------------------------------------------

    function createElement(tag, className = "", text = null) {

        const element = document.createElement(tag);

        if (className) {
            element.className = className;
        }

        if (text !== null && text !== undefined) {
            element.textContent = String(text);
        }

        return element;
    }


    function formatDate(value) {

        if (!value) {
            return "Not available";
        }

        const date = new Date(value);

        if (Number.isNaN(date.getTime())) {
            return "Not available";
        }

        return date.toLocaleString("en-ZA", {
            day: "2-digit",
            month: "short",
            year: "numeric",
            hour: "2-digit",
            minute: "2-digit"
        });
    }


    function initials(name) {

        return String(name || "Support")
            .trim()
            .split(/\s+/)
            .slice(0, 2)
            .map(part => part.charAt(0))
            .join("")
            .toUpperCase();
    }


    function statusClass(status) {

        return String(status || "")
            .toLowerCase()
            .replace(/\s+/g, "-");
    }


    function priorityClass(priority) {
        return String(priority || "").toLowerCase();
    }


    function makeBadge(value, type) {

        return createElement(
            "span",
            `${type}-badge ${type}-${statusClass(value)}`,
            value || "Unknown"
        );
    }


    function addInfo(container, label, value) {

        const item = createElement("div", "ticket-info-item");

        item.appendChild(createElement("span", "", label));
        item.appendChild(createElement("strong", "", value || "Not available"));

        container.appendChild(item);
    }


    // --------------------------------------------------
    // NAVIGATION
    // --------------------------------------------------

    function showSection(sectionName) {

        const sections = {
            overview: elements.overviewSection,
            "all-tickets": elements.allTicketsSection,
            "my-assigned-tickets": elements.assignedTicketsSection
        };

        Object.entries(sections).forEach(([name, section]) => {
            section.classList.toggle("hidden", name !== sectionName);
        });

        const titles = {
            overview: "Overview",
            "all-tickets": "All Tickets",
            "my-assigned-tickets": "My Assigned Tickets"
        };

        elements.pageTitle.textContent = titles[sectionName] || "Overview";

        document.querySelectorAll(".nav-link").forEach(link => {
            link.classList.toggle(
                "active",
                link.dataset.section === sectionName
            );
        });
    }


    function openTicketView(viewName) {

        if (!pages[viewName]) {
            return;
        }

        const sectionName = viewName === "all"
            ? "all-tickets"
            : "my-assigned-tickets";

        showSection(sectionName);
        loadTickets(viewName);
    }


    document.querySelectorAll(".nav-link").forEach(link => {

        link.addEventListener("click", event => {

            event.preventDefault();

            const section = link.dataset.section;

            if (section === "overview") {
                showSection("overview");
                return;
            }

            if (section === "all-tickets") {
                openTicketView("all");
                return;
            }

            if (section === "my-assigned-tickets") {
                openTicketView("assigned");
            }
        });
    });


    document.getElementById("view-all-tickets").addEventListener("click", () => {
        openTicketView("all");
    });


    // --------------------------------------------------
    // AUTHENTICATED STAFF PROFILE
    // --------------------------------------------------

    async function loadProfile() {

        const data = await apiRequest("/api/staff/me");

        if (!data.staff) {
            throw new Error("Your staff profile could not be loaded.");
        }

        if (
            data.staff.role !== "support" &&
            data.staff.role !== "admin"
        ) {
            window.location.href = "/login.html";
            return;
        }

        state.staff = data.staff;

        elements.sidebarName.textContent = data.staff.fullName;

        elements.sidebarRole.textContent =
            data.staff.role === "admin"
                ? "Administrator"
                : "Support staff";

        elements.sidebarAvatar.textContent =
            initials(data.staff.fullName);
    }


    // --------------------------------------------------
    // FILTERS
    // --------------------------------------------------

    function getTicketFilters(viewName) {

        const page = pages[viewName];
        const filters = new URLSearchParams();

        filters.set("limit", "100");
        filters.set("offset", "0");

        if (page.search.value.trim()) {
            filters.set("search", page.search.value.trim());
        }

        if (page.status.value) {
            filters.set("status", page.status.value);
        }

        if (page.priority.value) {
            filters.set("priority", page.priority.value);
        }

        if (viewName === "assigned" && state.staff) {
            filters.set("assignedStaffId", String(state.staff.id));
        }

        return filters;
    }


    // --------------------------------------------------
    // OVERVIEW DATA
    // --------------------------------------------------

    async function loadOverviewData() {

        const data = await apiRequest("/api/tickets?limit=100&offset=0");

        state.overviewTickets = Array.isArray(data.tickets)
            ? data.tickets
            : [];

        state.totalTicketCount = Number(data.total) || 0;

        renderTicketStatistics();
        renderRecentTickets();
    }


    function renderTicketStatistics() {

        const tickets = state.overviewTickets;

        elements.totalTickets.textContent = state.totalTicketCount;

        elements.openTickets.textContent =
            tickets.filter(ticket => ticket.status === "Open").length;

        elements.progressTickets.textContent =
            tickets.filter(ticket => ticket.status === "In Progress").length;

        elements.resolvedTickets.textContent =
            tickets.filter(ticket => ticket.status === "Resolved").length;
    }


    // --------------------------------------------------
    // RECENT TICKETS
    // --------------------------------------------------

    function renderRecentTickets() {

        elements.recentTicketsBody.innerHTML = "";

        const recent = state.overviewTickets.slice(0, 5);

        if (!recent.length) {

            const row = createElement("tr");
            const cell = createElement("td", "empty-state", "No tickets found.");

            cell.colSpan = 5;
            row.appendChild(cell);
            elements.recentTicketsBody.appendChild(row);

            return;
        }

        recent.forEach(ticket => {

            const row = createElement("tr");

            const numberCell = createElement("td");
            numberCell.appendChild(
                createElement("strong", "", ticket.ticket_number)
            );

            const requesterCell = createElement(
                "td",
                "",
                ticket.requester_name
            );

            const subjectCell = createElement("td", "", ticket.title);

            const priorityCell = createElement("td");
            priorityCell.appendChild(
                createElement(
                    "span",
                    `priority-badge priority-${priorityClass(ticket.priority)}`,
                    ticket.priority
                )
            );

            const statusCell = createElement("td");
            statusCell.appendChild(makeBadge(ticket.status, "status"));

            row.append(
                numberCell,
                requesterCell,
                subjectCell,
                priorityCell,
                statusCell
            );

            row.classList.add("clickable-row");

            row.addEventListener("click", async () => {

                openTicketView("all");

                const view = state.views.all;
                view.selectedTicketId = Number(ticket.id);

                await loadTickets("all");

                if (
                    view.tickets.some(
                        item => Number(item.id) === Number(ticket.id)
                    )
                ) {
                    await selectTicket("all", ticket.id);
                }
            });

            elements.recentTicketsBody.appendChild(row);
        });
    }


    // --------------------------------------------------
    // LOAD TICKETS FOR A SPECIFIC PAGE
    // --------------------------------------------------

    async function loadTickets(viewName) {

        if (!state.staff || !pages[viewName]) {
            return;
        }

        const view = state.views[viewName];
        const page = pages[viewName];
        const sequence = ++view.loadSequence;

        page.list.innerHTML = "";
        page.list.appendChild(
            createElement("div", "empty-state", "Loading tickets...")
        );

        page.count.textContent = "Loading...";

        try {

            const filters = getTicketFilters(viewName);

            const data = await apiRequest(
                `/api/tickets?${filters.toString()}`
            );

            if (sequence !== view.loadSequence) {
                return;
            }

            view.tickets = Array.isArray(data.tickets)
                ? data.tickets
                : [];

            const total = Number(data.total) || 0;

            renderTicketList(viewName, total);

            if (view.selectedTicketId !== null) {

                const stillVisible = view.tickets.some(
                    ticket =>
                        Number(ticket.id) === Number(view.selectedTicketId)
                );

                if (stillVisible) {
                    await loadTicketDetails(
                        viewName,
                        view.selectedTicketId,
                        false
                    );
                } else {
                    view.selectedTicketId = null;
                    view.selectedTicket = null;
                    view.updates = [];
                    view.detailSequence++;
                    renderTicketPlaceholder(viewName);
                }

            } else {
                renderTicketPlaceholder(viewName);
            }

        } catch (error) {

            if (sequence !== view.loadSequence) {
                return;
            }

            page.list.innerHTML = "";
            page.list.appendChild(
                createElement("div", "empty-state", error.message)
            );

            page.count.textContent = "Unable to load";
            showMessage(error.message, "error");
        }
    }


    // --------------------------------------------------
    // TICKET LIST RENDERING
    // --------------------------------------------------

    function renderTicketList(viewName, total = 0) {

        const view = state.views[viewName];
        const page = pages[viewName];

        page.list.innerHTML = "";

        page.count.textContent =
            `${view.tickets.length} of ${Number(total) || 0} tickets`;

        if (!view.tickets.length) {

            const emptyMessage = viewName === "assigned"
                ? "You currently have no tickets assigned to you."
                : "No tickets match your filters.";

            page.list.appendChild(
                createElement("div", "empty-state", emptyMessage)
            );

            return;
        }

        view.tickets.forEach(ticket => {

            const card = createElement("button", "ticket-list-card");
            card.type = "button";

            if (
                Number(ticket.id) === Number(view.selectedTicketId)
            ) {
                card.classList.add("selected");
            }

            const top = createElement("div", "ticket-card-top");

            top.appendChild(
                createElement("span", "ticket-number", ticket.ticket_number)
            );

            top.appendChild(
                createElement(
                    "span",
                    `priority-badge priority-${priorityClass(ticket.priority)}`,
                    ticket.priority
                )
            );

            const title = createElement(
                "strong",
                "ticket-card-title",
                ticket.title
            );

            const requester = createElement(
                "span",
                "ticket-card-requester",
                ticket.requester_name
            );

            const bottom = createElement("div", "ticket-card-bottom");

            bottom.appendChild(makeBadge(ticket.status, "status"));

            bottom.appendChild(
                createElement(
                    "span",
                    "ticket-card-date",
                    formatDate(ticket.created_at)
                )
            );

            const assignedText = ticket.assigned_staff_name
                ? `Assigned to ${ticket.assigned_staff_name}`
                : "Unassigned";

            const assignment = createElement(
                "span",
                "ticket-card-assignment",
                assignedText
            );

            card.append(top, title, requester, bottom, assignment);

            card.addEventListener("click", () => {
                selectTicket(viewName, ticket.id);
            });

            page.list.appendChild(card);
        });
    }


    // --------------------------------------------------
    // SELECT TICKET
    // --------------------------------------------------

    async function selectTicket(viewName, ticketId) {

        const view = state.views[viewName];

        view.selectedTicketId = Number(ticketId);

        renderTicketList(
            viewName,
            viewName === "all"
                ? state.totalTicketCount
                : view.tickets.length
        );

        await loadTicketDetails(viewName, ticketId);
    }


    // --------------------------------------------------
    // LOAD TICKET DETAILS
    // --------------------------------------------------

    async function loadTicketDetails(
        viewName,
        ticketId,
        showLoading = true
    ) {

        const view = state.views[viewName];
        const page = pages[viewName];
        const sequence = ++view.detailSequence;

        if (showLoading) {

            page.detail.innerHTML = "";

            page.detail.appendChild(
                createElement(
                    "div",
                    "empty-state",
                    "Loading ticket details..."
                )
            );
        }

        try {

            const data = await apiRequest(`/api/tickets/${ticketId}`);

            if (sequence !== view.detailSequence) {
                return;
            }

            if (
                Number(view.selectedTicketId) !== Number(ticketId)
            ) {
                return;
            }

            view.selectedTicket = data.ticket;

            view.updates = Array.isArray(data.updates)
                ? data.updates
                : [];

            renderTicketDetails(viewName);

        } catch (error) {

            if (sequence !== view.detailSequence) {
                return;
            }

            page.detail.innerHTML = "";

            page.detail.appendChild(
                createElement("div", "empty-state", error.message)
            );

            showMessage(error.message, "error");
        }
    }


    // --------------------------------------------------
    // TICKET DETAIL PLACEHOLDER
    // --------------------------------------------------

    function renderTicketPlaceholder(viewName) {

        const panel = pages[viewName].detail;

        panel.innerHTML = "";

        const placeholder = createElement(
            "div",
            "ticket-placeholder"
        );

        placeholder.appendChild(
            createElement(
                "div",
                "ticket-placeholder-icon",
                "\u{1F4CB}"
            )
        );

        placeholder.appendChild(
            createElement("h3", "", "Select a ticket")
        );

        placeholder.appendChild(
            createElement(
                "p",
                "",
                "Choose a ticket from the list to view its details and conversation."
            )
        );

        panel.appendChild(placeholder);
    }


    // --------------------------------------------------
    // TICKET DETAIL RENDERING
    // --------------------------------------------------

    function renderTicketDetails(viewName) {

        const view = state.views[viewName];
        const panel = pages[viewName].detail;
        const ticket = view.selectedTicket;

        if (!ticket) {
            renderTicketPlaceholder(viewName);
            return;
        }

        panel.innerHTML = "";

        // HEADER

        const header = createElement("div", "ticket-detail-header");
        const headerInfo = createElement("div");

        headerInfo.appendChild(
            createElement("span", "ticket-number", ticket.ticket_number)
        );

        headerInfo.appendChild(
            createElement("h2", "ticket-detail-title", ticket.title)
        );

        headerInfo.appendChild(
            createElement(
                "p",
                "ticket-detail-date",
                `Created ${formatDate(ticket.created_at)}`
            )
        );

        const headerBadges = createElement("div", "ticket-detail-badges");

        headerBadges.append(
            makeBadge(ticket.status, "status"),
            createElement(
                "span",
                `priority-badge priority-${priorityClass(ticket.priority)}`,
                ticket.priority
            )
        );

        header.append(headerInfo, headerBadges);
        panel.appendChild(header);


        // REQUESTER INFORMATION

        const requesterPanel = createElement("div", "ticket-info-card");

        requesterPanel.appendChild(
            createElement("h3", "", "Requester information")
        );

        const requesterGrid = createElement("div", "ticket-info-grid");

        addInfo(requesterGrid, "Requester", ticket.requester_name);
        addInfo(requesterGrid, "Email", ticket.requester_email);
        addInfo(requesterGrid, "Category", ticket.category);
        addInfo(requesterGrid, "Source", ticket.source);

        requesterPanel.appendChild(requesterGrid);

        if (ticket.description) {

            const description = createElement("div", "ticket-description");

            description.appendChild(
                createElement("h4", "", "Description")
            );

            description.appendChild(
                createElement("p", "", ticket.description)
            );

            requesterPanel.appendChild(description);
        }

        panel.appendChild(requesterPanel);


        // TICKET MANAGEMENT

        const controls = createElement("div", "ticket-management-card");

        controls.appendChild(
            createElement("h3", "", "Manage ticket")
        );

        const controlGrid = createElement("div", "ticket-control-grid");


        // STATUS

        const statusGroup = createElement("div", "ticket-control-group");

        statusGroup.appendChild(
            createElement("label", "", "Status")
        );

        const statusSelect = createElement("select");
        statusSelect.id = `detail-status-${viewName}`;

        [
            "Open",
            "In Progress",
            "Pending",
            "Resolved",
            "Closed"
        ].forEach(status => {

            const option = createElement("option", "", status);
            option.value = status;
            option.selected = status === ticket.status;

            statusSelect.appendChild(option);
        });

        statusGroup.appendChild(statusSelect);


        // PRIORITY

        const priorityGroup = createElement("div", "ticket-control-group");

        priorityGroup.appendChild(
            createElement("label", "", "Priority")
        );

        const prioritySelect = createElement("select");
        prioritySelect.id = `detail-priority-${viewName}`;

        [
            "Low",
            "Normal",
            "High",
            "Urgent"
        ].forEach(priority => {

            const option = createElement("option", "", priority);
            option.value = priority;
            option.selected = priority === ticket.priority;

            prioritySelect.appendChild(option);
        });

        priorityGroup.appendChild(prioritySelect);

        controlGrid.append(statusGroup, priorityGroup);
        controls.appendChild(controlGrid);


        // SAVE CHANGES

        const saveChangesButton = createElement(
            "button",
            "primary-button",
            "Save changes"
        );

        saveChangesButton.type = "button";
        saveChangesButton.addEventListener("click", () => {
            saveTicketChanges(viewName);
        });

        controls.appendChild(saveChangesButton);


        // ASSIGNMENT

        const assignmentArea = createElement("div", "assignment-area");

        const assignedToMe =
            Number(ticket.assigned_staff_id) === Number(state.staff.id);

        const assignedToSomeoneElse =
            ticket.assigned_staff_id !== null &&
            ticket.assigned_staff_id !== undefined &&
            Number(ticket.assigned_staff_id) !== Number(state.staff.id);

        let assignmentDescription = "This ticket has not been assigned.";
        let assignmentButtonText = "Assign to me";

        if (assignedToMe) {
            assignmentDescription = "This ticket is assigned to you.";
            assignmentButtonText = "Unassign from me";
        } else if (assignedToSomeoneElse) {
            assignmentDescription = ticket.assigned_staff_name
                ? `Currently assigned to ${ticket.assigned_staff_name}.`
                : "This ticket is assigned to another staff member.";

            assignmentButtonText = "Assigned to another agent";
        }

        assignmentArea.appendChild(
            createElement(
                "p",
                "assignment-description",
                assignmentDescription
            )
        );

        const assignmentButton = createElement(
            "button",
            "secondary-button",
            assignmentButtonText
        );

        assignmentButton.type = "button";
        assignmentButton.disabled = assignedToSomeoneElse;

        if (!assignedToSomeoneElse) {
            assignmentButton.addEventListener("click", () => {
                toggleAssignment(viewName);
            });
        }

        assignmentArea.appendChild(assignmentButton);
        controls.appendChild(assignmentArea);

        panel.appendChild(controls);


        // CONVERSATION

        const conversation = createElement("div", "conversation-panel");

        const conversationHeading = createElement(
            "div",
            "conversation-heading"
        );

        conversationHeading.appendChild(
            createElement("h3", "", "Conversation")
        );

        conversationHeading.appendChild(
            createElement("span", "", `${view.updates.length} updates`)
        );

        conversation.appendChild(conversationHeading);

        const updatesContainer = createElement(
            "div",
            "conversation-updates"
        );

        if (!view.updates.length) {

            updatesContainer.appendChild(
                createElement(
                    "div",
                    "empty-state",
                    "No conversation updates yet."
                )
            );

        } else {

            view.updates.forEach(update => {

                const item = createElement("article", "conversation-item");

                const itemHeader = createElement(
                    "div",
                    "conversation-item-header"
                );

                const author = update.authorName ||
                    (update.authorType === "employee" ? "Employee" : "Staff");

                itemHeader.appendChild(
                    createElement("strong", "", author)
                );

                itemHeader.appendChild(
                    createElement("span", "", formatDate(update.createdAt))
                );

                if (update.isInternal) {

                    itemHeader.appendChild(
                        createElement(
                            "span",
                            "internal-note-label",
                            "INTERNAL NOTE"
                        )
                    );

                } else {

                    itemHeader.appendChild(
                        createElement(
                            "span",
                            "public-reply-label",
                            update.authorType === "employee"
                                ? "CUSTOMER MESSAGE"
                                : "PUBLIC REPLY"
                        )
                    );
                }

                item.appendChild(itemHeader);

                item.appendChild(
                    createElement(
                        "p",
                        "conversation-message",
                        update.message
                    )
                );

                updatesContainer.appendChild(item);
            });
        }

        conversation.appendChild(updatesContainer);


        // REPLY FORM

        const replyForm = createElement("div", "reply-panel");

        replyForm.appendChild(
            createElement("h3", "", "Add an update")
        );

        const replyType = createElement(
            "div",
            "reply-type-selector"
        );

        // Internal note

        const internalLabel = createElement("label", "reply-option");
        const internalRadio = createElement("input");

        internalRadio.type = "radio";
        internalRadio.name = `reply-type-${viewName}`;
        internalRadio.value = "internal";
        internalRadio.checked = true;

        internalLabel.append(
            internalRadio,
            createElement("span", "", "Internal note")
        );


        // Public reply

        const publicLabel = createElement("label", "reply-option");
        const publicRadio = createElement("input");

        publicRadio.type = "radio";
        publicRadio.name = `reply-type-${viewName}`;
        publicRadio.value = "public";

        publicLabel.append(
            publicRadio,
            createElement("span", "", "Reply to customer")
        );

        replyType.append(internalLabel, publicLabel);
        replyForm.appendChild(replyType);


        // Warning

        const replyWarning = createElement(
            "p",
            "reply-warning",
            "Internal notes are visible to staff only and will not send an email."
        );

        replyForm.appendChild(replyWarning);


        // Message input

        const messageInput = createElement("textarea");

        messageInput.id = `ticket-reply-message-${viewName}`;
        messageInput.rows = 4;
        messageInput.maxLength = 20000;
        messageInput.placeholder = "Write your update here...";

        replyForm.appendChild(messageInput);


        // Submit

        const replyActions = createElement("div", "reply-actions");

        const submitReply = createElement(
            "button",
            "primary-button",
            "Add internal note"
        );

        submitReply.type = "button";

        submitReply.addEventListener("click", () => {
            submitTicketUpdate(viewName);
        });

        replyActions.appendChild(submitReply);
        replyForm.appendChild(replyActions);


        // Internal note selection

        internalRadio.addEventListener("change", () => {

            replyWarning.textContent =
                "Internal notes are visible to staff only and will not send an email.";

            submitReply.textContent = "Add internal note";

            submitReply.classList.remove("public-reply-button");
        });


        // Public reply selection

        publicRadio.addEventListener("change", () => {

            replyWarning.textContent =
                "This reply will be emailed to the requester. Check the message carefully before sending.";

            submitReply.textContent = "Send customer reply";

            submitReply.classList.add("public-reply-button");
        });

        conversation.appendChild(replyForm);
        panel.appendChild(conversation);
    }


    // --------------------------------------------------
    // REFRESH BOTH TICKET PAGES
    // --------------------------------------------------

    async function refreshBothTicketViews() {

        await Promise.all([
            loadTickets("all"),
            loadTickets("assigned")
        ]);
    }


    // --------------------------------------------------
    // UPDATE STATUS AND PRIORITY
    // --------------------------------------------------

    async function saveTicketChanges(viewName) {

        const view = state.views[viewName];
        const ticket = view.selectedTicket;

        if (!ticket) {
            return;
        }

        const status = document.getElementById(
            `detail-status-${viewName}`
        ).value;

        const priority = document.getElementById(
            `detail-priority-${viewName}`
        ).value;

        const button = pages[viewName].detail.querySelector(
            ".ticket-management-card > button"
        );

        if (!button) {
            return;
        }

        button.disabled = true;
        button.textContent = "Saving...";

        try {

            await apiRequest(
                `/api/tickets/${ticket.id}/status`,
                {
                    method: "PATCH",
                    headers: {
                        "Content-Type": "application/json"
                    },
                    body: JSON.stringify({
                        status,
                        priority
                    })
                }
            );

            showMessage("Ticket updated successfully.", "success");

            await refreshBothTicketViews();
            await loadOverviewData();

        } catch (error) {

            showMessage(error.message, "error");

            button.disabled = false;
            button.textContent = "Save changes";
        }
    }


    // --------------------------------------------------
    // ASSIGNMENT
    // --------------------------------------------------

    async function toggleAssignment(viewName) {

        const view = state.views[viewName];
        const ticket = view.selectedTicket;

        if (!ticket || !state.staff) {
            return;
        }

        const isAssignedToMe =
            Number(ticket.assigned_staff_id) === Number(state.staff.id);

        const isAssignedToSomeoneElse =
            ticket.assigned_staff_id !== null &&
            ticket.assigned_staff_id !== undefined &&
            Number(ticket.assigned_staff_id) !== Number(state.staff.id);

        if (isAssignedToSomeoneElse) {
            showMessage(
                "This ticket is assigned to another staff member.",
                "info"
            );
            return;
        }

        const assignedStaffId = isAssignedToMe
            ? null
            : state.staff.id;

        const confirmationMessage = isAssignedToMe
            ? "Do you want to remove this ticket assignment?"
            : "Do you want to assign this ticket to yourself?";

        if (!window.confirm(confirmationMessage)) {
            return;
        }

        try {

            await apiRequest(
                `/api/tickets/${ticket.id}/assignment`,
                {
                    method: "PATCH",
                    headers: {
                        "Content-Type": "application/json"
                    },
                    body: JSON.stringify({
                        assignedStaffId
                    })
                }
            );

            showMessage(
                isAssignedToMe
                    ? "Ticket unassigned successfully."
                    : "Ticket assigned to you successfully.",
                "success"
            );

            await refreshBothTicketViews();
            await loadOverviewData();

        } catch (error) {

            showMessage(error.message, "error");
        }
    }


    // --------------------------------------------------
    // INTERNAL NOTES AND PUBLIC REPLIES
    // --------------------------------------------------

    async function submitTicketUpdate(viewName) {

        const view = state.views[viewName];
        const ticket = view.selectedTicket;

        if (!ticket) {
            return;
        }

        const messageInput = document.getElementById(
            `ticket-reply-message-${viewName}`
        );

        const message = messageInput.value.trim();

        if (!message) {
            showMessage(
                "Please enter a message before submitting.",
                "error"
            );
            return;
        }

        const selectedReply = document.querySelector(
            `input[name="reply-type-${viewName}"]:checked`
        );

        const isInternal = selectedReply?.value !== "public";

        // Public replies send real emails.

        if (!isInternal) {

            const confirmed = window.confirm(
                `Send this message to ${ticket.requester_email} by email?\n\n` +
                "This action will send a real email to the requester."
            );

            if (!confirmed) {
                return;
            }
        }

        const submitButton = pages[viewName].detail.querySelector(
            ".reply-actions button"
        );

        if (!submitButton) {
            return;
        }

        submitButton.disabled = true;

        submitButton.textContent = isInternal
            ? "Saving note..."
            : "Sending email...";

        try {

            await apiRequest(
                `/api/tickets/${ticket.id}/updates`,
                {
                    method: "POST",
                    headers: {
                        "Content-Type": "application/json"
                    },
                    body: JSON.stringify({
                        message,
                        isInternal
                    })
                }
            );

            showMessage(
                isInternal
                    ? "Internal note added successfully."
                    : "Customer reply sent successfully.",
                "success"
            );

            await refreshBothTicketViews();
            await loadOverviewData();

        } catch (error) {

            showMessage(error.message, "error");

            submitButton.disabled = false;

            submitButton.textContent = isInternal
                ? "Add internal note"
                : "Send customer reply";
        }
    }


    // --------------------------------------------------
    // SEARCH AND FILTERS
    // --------------------------------------------------

    Object.keys(pages).forEach(viewName => {

        const page = pages[viewName];
        const view = state.views[viewName];

        page.search.addEventListener("input", () => {

            window.clearTimeout(view.searchTimer);

            view.searchTimer = window.setTimeout(() => {
                loadTickets(viewName);
            }, 350);
        });

        page.status.addEventListener("change", () => {
            loadTickets(viewName);
        });

        page.priority.addEventListener("change", () => {
            loadTickets(viewName);
        });

        page.refresh.addEventListener("click", () => {
            loadTickets(viewName);
        });
    });


    // --------------------------------------------------
    // OVERVIEW REFRESH
    // --------------------------------------------------

    document.getElementById("overview-refresh").addEventListener(
        "click",
        async () => {

            try {

                await loadOverviewData();

                showMessage(
                    "Ticket information refreshed.",
                    "success"
                );

            } catch (error) {

                showMessage(error.message, "error");
            }
        }
    );


    // --------------------------------------------------
    // LOGOUT
    // --------------------------------------------------

    document.getElementById("logout-button").addEventListener(
        "click",
        async () => {

            if (!window.confirm("Are you sure you want to sign out?")) {
                return;
            }

            try {

                await apiRequest("/auth/logout", {
                    method: "POST"
                });

                window.location.href = "/login.html";

            } catch (error) {

                showMessage(error.message, "error");
            }
        }
    );


    // --------------------------------------------------
    // INITIALISE DASHBOARD
    // --------------------------------------------------

    async function initialiseDashboard() {

        try {

            await loadProfile();

            if (!state.staff) {
                return;
            }

            showSection("overview");

            await loadOverviewData();

        } catch (error) {

            showMessage(error.message, "error");
        }
    }


    initialiseDashboard();

});
