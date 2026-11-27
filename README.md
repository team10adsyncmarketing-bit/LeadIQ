# LeadFlow CRM 2.0 (LeadIQ)

> **Sales Team Management & Real-Time Lead Tracking Platform**  
> Cloud-based centralized lead collection, auto-assignment, telephony tracking, and employee activity monitoring.

---

## ⚡ Quick Start

### 1. Start Backend Server
```bash
cd backend
npm install
npm start
```
*Backend runs on `http://localhost:5000` with WebSocket support.*

### 2. Start Frontend App
```bash
cd frontend
npm install
npm run dev
```
*Frontend runs on `http://localhost:5173`.*

---

## 🌟 Key Features

1. **Multi-Channel Ingestion & Deduplication**:
   - Ingest leads from Facebook Ads, Google Ads, Website Forms, QR Codes, and CSV/Excel uploads.
   - Built-in duplicate check based on phone numbers and email addresses.
   - Interactive webhook simulator sandbox for live testing.

2. **Automated Lead Assignment Engine**:
   - Round-Robin distribution across active sales representatives.
   - Workload-balancing auto-assignment (allocates incoming leads to the rep with the lowest active deal load).
   - Bulk reassignment and manual transfer tools.

3. **Telephony & Call Management**:
   - In-app interactive click-to-call modal with live duration timer.
   - Call outcome disposition tagging (`Connected`, `Busy`, `No Answer`, `Wrong Number`, `Meeting Fixed`).
   - Call notes recording and direct WhatsApp Click-to-Chat trigger.

4. **Teams & Squad Hierarchy (LLD Module 3)**:
   - Dedicated Teams view with team leaders, sales executives, and target quota attainment tracking.
   - Interactive modal to create new sales teams and allocate representatives.

5. **Business Intelligence & Reporting (LLD Module 9)**:
   - Daily Activity Reports (calls today, fresh inbound leads, deals won).
   - Weekly Velocity Reports (conversion rate, turnaround response times).
   - Monthly Revenue & Channel Attribution (pipeline size, quota progress).
   - Employee Productivity Matrix (rep-level leads, calls, deals, and closed revenue).

6. **In-App Notification Center (LLD Module 8)**:
   - Real-time notification bell with unread badge counter and floating popover.
   - "Mark all as read" action.

7. **Pipeline Enhancement & 1-Click CSV Export (LLD Module 4)**:
   - Added `Proposal Sent` stage to the Kanban pipeline and lead status machine.
   - 1-click **Export Leads (CSV)** download triggered directly from the pipeline header.

8. **Immutable Activity & Audit Trails**:
   - Every single action (calls made, notes added, status changes, deals won, lead transfers) is timestamped and recorded in real time.
   - Live stream broadcasts updates to all active users via Socket.IO.

5. **Multi-Role Portal Switcher**:
   - Seamless 1-click role switcher in the header to view the platform as **Admin**, **Team Leader**, or **Sales Executive**.

---

## 📁 Project Structure

```
d:/LEADIQ2.0/
├── backend/
│   ├── src/
│   │   ├── data/seedData.js       # Realistic initial leads, reps, & activities
│   │   ├── store/index.js         # Data store & query engine
│   │   ├── services/
│   │   │   ├── activityLogger.js  # Immutable audit logging service
│   │   │   ├── assignmentEngine.js# Round-Robin & workload balancing logic
│   │   │   └── socketService.js   # Real-time WebSocket broadcasting
│   │   └── routes/api.js          # REST API endpoints
│   ├── server.js                  # Express + Socket.IO server entry
│   └── package.json
├── frontend/
│   ├── src/
│   │   ├── context/
│   │   │   ├── AuthContext.jsx    # User role & persona switching
│   │   │   └── SocketContext.jsx  # Live socket sync & toast notifications
│   │   ├── components/
│   │   │   ├── Sidebar.jsx        # Navigation & real-time connection status
│   │   │   ├── Header.jsx         # Search, quick actions & role switcher
│   │   │   ├── LeadDetailDrawer.jsx # Touchpoint history & action drawer
│   │   │   ├── CallModal.jsx      # Click-to-call dialer & disposition logger
│   │   │   ├── AddLeadModal.jsx   # Inbound lead entry with deduplication
│   │   │   ├── BulkImportModal.jsx# Batch CSV ingestion & team allocation
│   │   │   └── WebhookSandboxModal.jsx # Live webhook intake simulator
│   │   ├── views/
│   │   │   ├── DashboardView.jsx  # Sales intelligence & team telemetry
│   │   │   ├── LeadsView.jsx      # Dual Table & Kanban pipeline view
│   │   │   ├── FollowUpsView.jsx  # Callbacks & meeting reminders
│   │   │   ├── AssignmentEngineView.jsx # Routing rules & capacity bars
│   │   │   └── ActivitiesAuditView.jsx  # Searchable employee audit trail
│   │   ├── index.css              # Glassmorphic dark design system
│   │   └── App.jsx                # Application root
│   ├── vite.config.js             # Dev server & API proxy
│   └── index.html
└── docs/
    ├── HLD.md                     # High-Level Design document
    └── IMPLEMENTATION_SUMMARY.md  # Implementation & verification summary
```
