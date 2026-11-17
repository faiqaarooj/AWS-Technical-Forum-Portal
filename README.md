# AWS SBGL-LGU Community Hub Portal (v1.1)

A centralized web portal for managing student accounts, teams, task assignments, deliverables, reviews, announcements, and events for the **AWS Student Builder Group — Lahore Garrison University**.

---

## ⚡ Tech Stack

| Layer | Technology |
|---|---|
| **Frontend** | React 18, Vite 5, Tailwind CSS, React Router v6, Lucide Icons, Axios |
| **Backend** | Python 3.9+, FastAPI, Pydantic v2, Uvicorn |
| **Database & ORM** | SQLAlchemy 2.0, SQLite (default for instant local dev) / PostgreSQL |
| **Authentication** | Dual engine: Firebase Admin verification + JWT Session Fallback |
| **File Storage** | Controlled server-side disk storage (Zero Amazon S3 dependency per PRD) |

---

## 🚀 Quick Start

Run both frontend and backend with a single command:

```bash
cd /Users/apple/.gemini/antigravity/scratch/aws-community-hub
./start.sh
```

- **Frontend**: [http://localhost:5173](http://localhost:5173)
- **Backend API & Swagger Docs**: [http://127.0.0.1:8000/docs](http://127.0.0.1:8000/docs)
- **Health Check**: [http://127.0.0.1:8000/api/health](http://127.0.0.1:8000/api/health)

---

## 🔑 Demo Credentials

| Role | Email | Password |
|---|---|---|
| **Admin** | `admin@awssbgl.lgu.edu.pk` | `admin123` |
| **Student** | `student@awssbgl.lgu.edu.pk` | `student123` |

*(Quick-fill buttons are also available right on the login screen for instant one-click testing.)*

---

## 📋 Features Implemented (PRD v1.1 Alignment)

### 1. Foundation & RBAC
- Role-based authorization (`admin` vs `student`) verified at every FastAPI endpoint.
- Secure token validation with time-limited JWTs and Firebase support.
- Audit logging for administrative actions.

### 2. Member & Team Management
- **Single Student Provisioning**: Admin invites students with university email, Student ID, and team.
- **Bulk CSV Onboarding**: Upload CSV with real-time validation for missing columns, invalid emails, and duplicate IDs before import.
- **Account Lifecycle**: `pending` → `active` → `disabled`.
- **Teams**: Create functional units (Cloud Architecture, DevOps, Web & App, etc.), appoint leads, and assign members.

### 3. Task Workflow & Submissions
- **Task Management**: Create tasks with priority (`low`, `medium`, `high`, `urgent`), deadlines, and assignment targets (individual, team).
- **Deliverable Submissions**: Students submit text summaries, repository/live links, and file attachments with automatic version tracking (`v1`, `v2`, etc.).
- **Admin Review Desk**: Evaluate student milestones as `Approved`, `Revision Required`, or `Rejected` with actionable feedback.

### 4. Community Bulletins & Events
- **Announcements**: Broadcast urgent alerts or technical guidelines to all members.
- **Events & Workshops**: Schedule hackathons, labs, and tech talks with registration links and venue details.

