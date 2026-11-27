# Low-Level Design (LLD)

## LeadFlow CRM
**Sales Team Management & Lead Tracking Platform**  
**Version:** 1.0  

---

### 1. System Architecture

```
                   React Web 
                         │ 
                React Native App 
                         │ 
                  HTTPS / Socket.IO 
                         │ 
                  API Gateway (Nginx) 
                         │ 
        ┌────────────────────────────────────┐ 
        │         Node.js Backend            │ 
        ├────────────────────────────────────┤ 
        │ Authentication Module              │ 
        │ User Management Module             │ 
        │ Team Management Module             │ 
        │ Lead Management Module             │ 
        │ Lead Assignment Engine             │ 
        │ Activity Tracking Module           │ 
        │ Communication Module               │ 
        │ Notification Module                │ 
        │ Dashboard Module                   │ 
        │ Reporting Module                   │ 
        │ AI Module                          │ 
        └────────────────────────────────────┘ 
                         │ 
                  MongoDB Database 
                         │ 
        ┌───────────────┼─────────────────┐ 
        │               │                 │ 
WhatsApp API      Telephony API     Email Service 
        │               │                 │ 
        └───────────────┼─────────────────┘ 
                        │ 
                 Firebase Notification 
```

---

### 2. Module Breakdown

#### Module 1 – Authentication Module
- **Responsibilities:**
  - Login
  - Logout
  - Refresh Token
  - JWT token generation & verification
  - Role-Based Access Control (RBAC)
  - Forgot Password flow
  - OTP verification

#### Module 2 – User Management
- **Responsibilities:**
  - Create Employee / Sales Representative
  - Create Admin
  - Create Team Leader
  - Assign Roles
  - Activate / Deactivate Users

#### Module 3 – Team Management
- **Responsibilities:**
  - Create Team
  - Add Members
  - Remove Members
  - Assign Team Leader
  - Team Dashboard & capacity tracking

#### Module 4 – Lead Management
- **Responsibilities:**
  - Create Lead
  - Update Lead
  - Delete Lead
  - Import Excel / CSV Batch
  - Export Leads to CSV / Excel
  - Search & Multi-criteria Filtering
  - Duplicate Validation (Phone & Email check)

#### Module 5 – Assignment Engine
- **Responsibilities:**
  - Manual Assignment
  - Auto Assignment
  - Round-Robin Distribution
  - Workload-Based Assignment (queue capacity balancing)
  - Lead Transfer & Reassignment

#### Module 6 – Activity Tracking & Audit
- **Responsibilities:**
  - Login / Logout Logs
  - Call Logs (duration, outcome, recording)
  - Note Logs
  - Status Change Logs
  - Chronological Lead Timeline
  - Immutable Audit Logs

#### Module 7 – Communication & Telephony
- **Responsibilities:**
  - WhatsApp Business API integration / Click-to-Chat
  - Email integration
  - SMS notification triggers
  - Voice Calls (Click-to-Call, duration tracking, recording linkage)

#### Module 8 – Notification System
- **Responsibilities:**
  - In-app & Push Notifications
  - Follow-up Reminders
  - Meeting Reminders
  - Real-time Lead Assignment alerts via WebSockets

#### Module 9 – Reporting & Analytics
- **Responsibilities:**
  - Daily Activity Reports
  - Weekly Progress Reports
  - Monthly Conversion & Revenue Reports
  - Individual Employee Performance Reports

---

### 3. Database Design

#### Users Collection
```json
{
  "_id": "ObjectId / UUID",
  "name": "Sarah Jenkins",
  "email": "sarah.jenkins@leadflow.io",
  "phone": "+1 (555) 019-2834",
  "password": "hashed_bcrypt_password",
  "role": "Admin | Team Leader | Sales Executive",
  "teamId": "team_alpha_01",
  "status": "active | inactive",
  "createdAt": "ISO8601 Timestamp",
  "updatedAt": "ISO8601 Timestamp"
}
```

#### Teams Collection
```json
{
  "_id": "team_alpha_01",
  "teamName": "North America Team Alpha",
  "teamLeader": "usr_tl_1",
  "members": ["usr_rep_1", "usr_rep_2", "usr_rep_3", "usr_rep_4"],
  "createdAt": "ISO8601 Timestamp"
}
```

#### Leads Collection
```json
{
  "_id": "lead_101",
  "customerName": "Robert Langdon",
  "phone": "+1 (415) 890-1200",
  "email": "robert.l@apexglobal.com",
  "city": "San Francisco",
  "company": "Apex Global Dynamics",
  "leadSource": "Facebook Ads | Google Ads | Website | Instagram | Excel Upload | QR Code | API",
  "priority": "High | Medium | Low",
  "status": "New | Assigned | Connected | Interested | Meeting Fixed | Proposal Sent | Payment Pending | Closed Won | Closed Lost",
  "value": 24500,
  "assignedTo": "usr_rep_1",
  "assignedBy": "usr_admin",
  "createdAt": "ISO8601 Timestamp",
  "updatedAt": "ISO8601 Timestamp"
}
```

#### Activities Collection
```json
{
  "_id": "act_01",
  "leadId": "lead_101",
  "userId": "usr_rep_1",
  "activityType": "CALL_MADE | STATUS_CHANGED | NOTE_ADDED | FOLLOWUP_SCHEDULED | LEAD_ASSIGNED | LEAD_CREATED | DOCUMENT_UPLOADED",
  "description": "Connected call (12m 45s) discussing ERP migration scope.",
  "timeStamp": "ISO8601 Timestamp"
}
```

#### Call Logs Collection
```json
{
  "_id": "call_01",
  "leadId": "lead_101",
  "employeeId": "usr_rep_1",
  "duration": 765,
  "recording": "https://storage.leadflow.io/recordings/lead_101.mp3",
  "status": "Connected | Busy | No Answer | Wrong Number",
  "notes": "Discussed Q4 implementation timeline and budget pre-approval.",
  "createdAt": "ISO8601 Timestamp"
}
```

#### Follow Ups Collection
```json
{
  "_id": "flw_01",
  "leadId": "lead_102",
  "employeeId": "usr_rep_2",
  "nextDate": "2026-10-16",
  "time": "10:00 AM",
  "remarks": "Executive presentation with CTO and Medical Director",
  "status": "Pending | Completed | Overdue",
  "createdAt": "ISO8601 Timestamp"
}
```

#### Notifications Collection
```json
{
  "_id": "notif_01",
  "userId": "usr_rep_1",
  "title": "New Lead Assigned!",
  "message": "Robert Langdon from Apex Global Dynamics has been assigned to you.",
  "isRead": false,
  "createdAt": "ISO8601 Timestamp"
}
```

---

### 4. API Design

#### Authentication
- `POST /api/login` - Authenticate credentials and return JWT tokens.
- `POST /api/logout` - Invalidate session / refresh token.
- `POST /api/forgot-password` - Trigger password reset link or OTP.
- `POST /api/refresh-token` - Issue fresh access token using refresh token.

#### Users
- `GET /api/users` - Retrieve all users with active deal workloads.
- `POST /api/users` - Create employee or manager.
- `PUT /api/users/:id` - Update user details or role.
- `DELETE /api/users/:id` - Deactivate / delete user.

#### Teams
- `GET /api/teams` - List all teams with leader and member details.
- `POST /api/teams` - Create sales team.
- `PUT /api/teams/:id` - Add or remove members / reassign leader.
- `DELETE /api/teams/:id` - Remove team.

#### Leads
- `GET /api/leads` - List leads with multi-filter query support.
- `POST /api/leads` - Create inbound lead with duplicate check.
- `PUT /api/leads/:id` - Update lead profile.
- `DELETE /api/leads/:id` - Remove lead from system.
- `POST /api/leads/import` - Bulk import leads from CSV/Excel batch.
- `GET /api/leads/export` - Export leads dataset to CSV format.

#### Assignment Engine
- `POST /api/assignLead` - Assign single lead to representative.
- `POST /api/bulkAssign` - Batch assign multiple leads to a user.
- `POST /api/reassignLead` - Transfer lead from one rep to another.
- `POST /api/assignment/round-robin` - Run automated round-robin cycle on unassigned leads.

#### Activity & Audit
- `GET /api/activities` - Fetch system-wide activity audit trail.
- `GET /api/activities/:leadId` - Retrieve chronological activity history for a specific lead.

#### Dashboard
- `GET /api/dashboard/admin` - Executive overview (all teams, funnel, revenue, call volume).
- `GET /api/dashboard/teamleader` - Team leader hub (team-specific throughput and queue).
- `GET /api/dashboard/executive` - Individual rep portal (assigned deals, calls today, follow-ups).

#### Reports
- `GET /api/reports/daily` - Daily touches, calls made, and leads captured.
- `GET /api/reports/weekly` - Weekly conversion rate and team velocity.
- `GET /api/reports/monthly` - Monthly revenue closed and channel attribution.
- `GET /api/reports/employee` - Representative-level productivity matrix.

---

### 5. Lead Assignment Flow

```
Lead Created (Web / Ads / CSV / API)
       │
       ▼
Assignment Queue & Deduplication Check
       │
       ▼
Evaluate Assignment Rule:
  ├── Round-Robin Algorithm
  └── Workload Capacity Balancing
       │
       ▼
Assign to Sales Executive
       │
       ▼
Notification Dispatched (Socket.IO + In-App Notification)
       │
       ▼
Appears in Sales Executive Dashboard
       │
       ▼
Customer Call Initiated (Click-to-Call)
       │
       ▼
Update Status & Notes
       │
       ▼
Real-Time Telemetry Updates Admin & Team Leader Dashboards
```

---

### 6. Activity Tracking Flow

```
Employee Login
       │
       ▼
Open Lead Details Drawer
       │
       ▼
Initiate Call to Customer (Click-to-Call Stopwatch)
       │
       ▼
Update Outcome & Conversation Notes
       │
       ▼
Attach Call Recording Reference
       │
       ▼
Schedule Callback / Demo Follow-up
       │
       ▼
Lead Timeline Updated
       │
       ▼
Immutable Audit Log Appended
       │
       ▼
Real-Time WebSockets Update Admin Dashboard & Metrics
```

---

### 7. Sequence Diagram

```
Admin / Inbound Webhook
       │
       │ 1. Creates / Ingests Lead
       ▼
Backend API Gateway
       │
       │ 2. Validates & Stores in MongoDB
       ▼
Assignment Engine
       │
       │ 3. Applies Round-Robin / Workload Balancing
       ▼
Notification Service
       │
       │ 4. Emits Real-time Socket Event & Notification
       ▼
Employee Portal (Web / Mobile)
       │
       │ 5. Contacts Customer & Updates Status / Notes
       ▼
Backend Activity Tracker
       │
       │ 6. Appends to Audit Trail
       ▼
Admin Real-time Dashboard
       │
       │ 7. Live Widget Updates Telemetry Stream
```

---

### 8. Role Permissions Matrix (RBAC)

| Feature / Action | Admin | Team Leader | Sales Executive |
| :--- | :---: | :---: | :---: |
| Create Users | ✅ | ❌ | ❌ |
| Create Teams | ✅ | ❌ | ❌ |
| View All Leads | ✅ | ✅ (Team Scope) | ❌ |
| View Assigned Leads | ✅ | ✅ | ✅ |
| Assign Leads | ✅ | ✅ | ❌ |
| Reassign Leads | ✅ | ✅ | ❌ |
| Edit Lead Details | ✅ | ✅ | ✅ (Assigned Only) |
| Delete Lead | ✅ | ❌ | ❌ |
| Make Calls (Click-to-Dial) | ✅ | ✅ | ✅ |
| Add Notes | ✅ | ✅ | ✅ |
| Upload Call Recording | ✅ | ✅ | ✅ |
| Schedule Follow-up | ✅ | ✅ | ✅ |
| View Team Activity | ✅ | ✅ | ❌ |
| Generate Business Reports | ✅ | ✅ | ❌ |
| Manage Integrations & Sandbox | ✅ | ❌ | ❌ |

---

### 9. Lead Status State Machine

```
               [New Lead]
                   │
                   ▼
              [Assigned]
                   │
                   ▼
              [Connected]
             /           \
            /             \
           ▼               ▼
      [Interested]   [Not Interested]
           │               │
           ▼               ▼
    [Meeting Fixed]   [Closed Lost]
           │
           ▼
    [Proposal Sent]
           │
           ▼
   [Payment Pending]
           │
           ▼
     [Closed Won] 🏆
```
