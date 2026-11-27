# High-Level Design (HLD)

## LeadFlow CRM (LeadIQ 2.0)
**Sales Team Management & Lead Tracking Platform**  
**Version:** 1.0  
**Prepared By:** Suchithra M  

---

### 1. Project Overview
**LeadFlow CRM** is a cloud-based Sales Team Management and Lead Tracking platform that centralizes lead collection, distribution, communication, and employee performance monitoring.

The platform integrates with multiple lead sources such as websites, social media advertisements, Google Forms, Excel uploads, APIs, and third-party applications. Once a lead enters the system, it is automatically or manually assigned to a sales executive.

Every action performed by the sales executive—including calls, WhatsApp conversations, emails, notes, follow-ups, meeting schedules, and status updates—is tracked and displayed to the Admin in real time through dashboards and activity logs.

The objective is to ensure complete visibility, accountability, faster lead response times, and improved conversion rates.

---

### 2. Problem Statement
Many businesses lose leads because:
- Leads are scattered across multiple platforms.
- Managers cannot track employee follow-ups.
- There is no centralized lead assignment.
- No visibility into employee activities.
- Delayed customer responses.
- Manual reporting consumes time.
- Poor coordination among sales teams.

**LeadFlow CRM** solves these challenges by providing centralized lead management, real-time activity tracking, and performance analytics.

---

### 3. Objectives
- Centralize lead collection from multiple sources.
- Automatically assign leads to team members (Round-robin, auto-rules, workload balancing).
- Track every employee activity in an immutable audit trail.
- Improve customer response time.
- Increase lead conversion rates.
- Provide real-time dashboards for Admin, Team Lead, and Executives.
- Generate automated business reports (daily, weekly, monthly).
- Minimize manual administrative work.

---

### 4. Stakeholders & User Roles

| Stakeholder / Role | Key Responsibilities |
| :--- | :--- |
| **Admin** | Manages entire CRM, creates users/teams, imports leads, configures integrations, reassigns leads, monitors real-time activities, accesses full analytics and reports. |
| **Team Leader** | Supervises assigned team, reviews lead progress, monitors follow-ups, reassigns leads within team, approves lead transfers. |
| **Sales Executive** | Contacts customers via calls/WhatsApp/email, updates lead statuses and notes, schedules follow-ups/meetings, uploads documents. |
| **Customer** | End customer interacting with the sales team. |

```
                   ADMIN
                     │
        ─────────────────────────
        │           │           │
     Manager    Team Lead   Sales Executive
                                │
                             Customer
```

---

### 5. Functional Modules

#### Module 1 – Authentication & Authorization
- Secure Login & Logout with JWT tokens (access + refresh tokens).
- Role-Based Access Control (RBAC) (Admin, Team Leader, Sales Executive).
- Password hashing (bcrypt) and reset flow.
- OTP verification support.

#### Module 2 – Lead Capture & Intake
- Ingestion channels: Website contact forms, Facebook Lead Ads, Instagram Lead Ads, Google Ads, Google Forms, landing pages, QR code forms, Excel/CSV bulk import, and REST APIs.
- Automatic deduplication based on email and phone numbers.
- Lead tagging, priority rating, and source attribution.

#### Module 3 – Lead Management
- CRUD operations for leads.
- Advanced search, multi-criteria filtering, and tagging.
- Lead lifecycle state machine:
  `New` ➔ `Assigned` ➔ `Connected` ➔ `Interested` / `Not Interested` ➔ `Meeting Fixed` ➔ `Payment Pending` ➔ `Closed Won` / `Closed Lost`.

#### Module 4 – Lead Assignment Engine
- Manual assignment & re-assignment.
- Automated Round-Robin distribution.
- Rule-based routing (by location, product interest, source, or executive capacity).
- Bulk assignment with instant notification triggers.

#### Module 5 – Team Activity Tracking & Audit Logs
- Comprehensive logging of employee actions:
  - Login/Logout timestamps.
  - Calls initiated, completed, duration, and recording references.
  - WhatsApp messages, emails dispatched.
  - Notes added, status transitions, follow-up completions.
  - Lead transfers and document uploads.
  - Last active timestamp and idle detection.

#### Module 6 – Communication & Telephony
- Telephony integration (Twilio / Exotel / 3CX) for click-to-call, call duration tracking, and call recording storage.
- WhatsApp Business API for instant conversational messaging.
- Email integration (Gmail / Outlook / SMTP).
- SMS and push notification alerts via Firebase Cloud Messaging.

#### Module 7 – Follow-up & Calendar Management
- Callback reminders, meeting scheduling, and calendar sync (Google Calendar).
- Overdue follow-up alerts for managers and executives.

#### Module 8 – Dashboard & Business Analytics
- **Admin Dashboard:** Total/New/Assigned/Converted leads, team velocity, live activity stream, revenue reports, conversion funnel.
- **Team Leader Dashboard:** Team-specific KPIs, pending follow-ups, agent workload.
- **Sales Executive Portal:** My Leads, Today's calls, follow-up calendar, quick actions.

---

### 6. High-Level Architecture

```
                        External Lead Sources
┌────────────────────────────────────────────────────────────┐
│ Website │ Facebook │ Instagram │ Google │ APIs │ Excel │ QR │
│ Google Forms │ Landing Pages │ Third-Party Integrations    │
└────────────────────────────────────────────────────────────┘
                             │
                             ▼
                    API Gateway / Load Balancer
                             │
┌────────────────────────────────────────────────────────────┐
│                Backend Services (Node.js)                  │
│────────────────────────────────────────────────────────────│
│ Authentication Service                                     │
│ User & Team Management Service                             │
│ Lead Management Service                                    │
│ Lead Assignment Engine                                     │
│ Activity Tracking Service                                  │
│ Communication Service                                      │
│ Notification Service                                       │
│ Reporting & Analytics Service                              │
│ AI Service (Lead Scoring & Call Summary)                   │
└────────────────────────────────────────────────────────────┘
                             │
                             ▼
                      MongoDB Database
                             │
        ┌────────────────────┼─────────────────────┐
        │                    │                     │
        ▼                    ▼                     ▼
WhatsApp Business      Telephony APIs       Email Services
      API            (3CX / Exotel / Twilio) (Gmail/Outlook)
        │                    │                     │
        └────────────────────┼─────────────────────┘
                             │
                             ▼
                   Firebase Push Notifications
                             │
                             ▼
          ┌──────────────────────────────────────┐
          │            Client Applications       │
          │--------------------------------------│
          │ Admin Web Dashboard                  │
          │ Team Leader Dashboard                │
          │ Sales Executive Web Portal           │
          │ Android Mobile App                   │
          │ iOS Mobile App                       │
          └──────────────────────────────────────┘
```

---

### 7. Technology Stack

| Layer | Technologies |
| :--- | :--- |
| **Web Frontend** | React.js, Tailwind CSS / Modern CSS design system |
| **Mobile App** | React Native (iOS & Android) |
| **Backend** | Node.js, Express.js |
| **Database** | MongoDB (Atlas / local replica) |
| **Authentication** | JWT, bcrypt, Google OAuth / OTP |
| **Real-Time Layer** | Socket.IO |
| **Push Notifications** | Firebase Cloud Messaging (FCM) |
| **Storage** | AWS S3 / Cloudinary / Supabase Storage |
| **Telephony / Chat** | Twilio / Exotel / 3CX, WhatsApp Business API |
| **AI Capabilities** | OpenAI API (Lead scoring, auto-summarization, sentiment) |
| **DevOps & Hosting** | Docker, Nginx, AWS / Azure / GCP |

---

### 8. Non-Functional Requirements
- **Performance:** Sub-2s API response times, sub-500ms dashboard widget updates.
- **Scalability:** Built to handle 10,000+ active leads and 1,000+ concurrent team members.
- **Availability:** 99.9% uptime target with automated backups.
- **Security:** HTTPS, RBAC enforcement on every route, rate limiting, and sanitized audit trails.
- **Usability:** Mobile-first responsive UI for executives on the go.
