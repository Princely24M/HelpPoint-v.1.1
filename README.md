# HelpPoint Support

**A Centralised Customer Support and Ticket Management System**

HelpPoint Support is a web-based ticket management application designed to help organisations manage customer support requests efficiently. It provides administrators and support staff with a centralised platform to track tickets, manage assignments, communicate with customers and monitor support activities.

The system also integrates with Microsoft Outlook through Microsoft Graph to support email communication.

## Features

### 1. Authentication and Access Control
- Microsoft account authentication.
- Secure staff login and logout.
- Role-based access control.
- Separate dashboards for administrators and support staff.

### 2. Administrator Dashboard
- View staff statistics and account information.
- Register new staff members.
- Search and filter staff accounts.
- Change staff roles.
- Activate and deactivate staff accounts.
- View and manage all support tickets.
- Filter tickets by status and priority.
- Preview ticket information and conversation history.

### 3. Support Staff Dashboard
- View all support tickets.
- View tickets assigned to the logged-in support staff member.
- Search and filter tickets.
- View ticket details and conversation history.
- Update ticket status and priority.
- Assign tickets to support staff.
- Add internal notes.
- Send public replies to customers.

### 4. Ticket Management
- Unique ticket reference numbers.
- Ticket status tracking.
- Priority management.
- Individual staff assignment.
- Ticket conversation history.
- Internal notes and public replies.

### 5. Microsoft Outlook Integration
- Microsoft Graph API integration.
- Email-based customer communication.
- Public ticket replies delivered through email.

## Technologies Used

| Technology | Purpose |
|---|---|
| HTML5 | Frontend structure |
| CSS3 | Styling and responsive layouts |
| JavaScript | Frontend functionality |
| Node.js | Backend runtime |
| Express.js | Backend framework and API |
| MySQL | Database management |
| Microsoft Graph API | Outlook integration |
| Microsoft Authentication | Staff authentication |

## User Roles

| Role | Responsibilities |
|---|---|
| Administrator | Manage staff accounts and oversee all tickets |
| Support Staff | Handle tickets, update progress and communicate with customers |

Administrators cannot deactivate their own accounts. Another administrator must perform that action.

## Ticket Statuses

- **Open:** A new support request requiring attention.
- **In Progress:** A support staff member is working on the request.
- **Pending:** The request is waiting for additional information or action.
- **Resolved:** The reported issue has been resolved.
- **Closed:** The ticket has been closed.

## Installation and Setup

### Prerequisites

Before running HelpPoint Support, ensure that you have:

- Node.js installed.
- npm installed.
- MySQL Server installed and running.
- Git installed.
- Visual Studio Code or another code editor.
- A configured Microsoft Entra application registration for authentication and Microsoft Graph integration.

### 1. Clone the repository

```bash
git clone https://github.com/Princely24M/HelpPoint.v.1.0.git
```

Navigate into the project directory:

```bash
cd HelpPoint.v.1.0
```

### 2. Install dependencies

```bash
npm install
```

### 3. Configure environment variables

Create a `.env` file in the project root.

Configure the required settings for:

- MySQL database connection.
- Microsoft authentication.
- Microsoft Graph integration.
- Application session management.
- Server configuration.

Use the exact environment variable names expected by the application's configuration files.

**Security:** Never commit `.env` files, passwords, client secrets, session secrets or access tokens to GitHub.

### 4. Configure the database

1. Start MySQL Server.
2. Create the application database.
3. Apply the project's database schema.
4. Configure the database connection.
5. Confirm that the application can connect to MySQL.

### 5. Start the application

Use the start command defined in `package.json`.

For example:

```bash
npm start
```

Open the local application URL configured by the backend.

## Running Tests

Run the automated test suite using:

```bash
npm test
```

Tests help verify application functionality and identify regressions during development.

## Security Considerations

HelpPoint Support incorporates security practices such as:

- Microsoft-based authentication.
- Role-based access control.
- Server-side permission checks.
- Protected API endpoints.
- Secure session handling.
- Environment variables for sensitive configuration.
- Separation of internal notes from public customer replies.

Internal notes are intended for staff communication and must not be exposed to customers.

## Future Improvements

Potential future enhancements include:

- Advanced reporting and analytics.
- Automated ticket assignment.
- Response-time monitoring.
- Improved notification management.
- Customer satisfaction surveys.
- Enhanced audit logging.

## Project Objective

The objective of HelpPoint Support is to improve the way organisations manage customer support requests by providing a centralised system for ticket tracking, staff coordination and customer communication.

The project demonstrates practical software development concepts, including frontend development, backend API development, database management, authentication, access control and third-party API integration.

---

**Project:** HelpPoint Support  
**Repository:** https://github.com/Princely24M/HelpPoint.v.1.0  
**Version:** 1.0# HelpPoint.v.1.0
