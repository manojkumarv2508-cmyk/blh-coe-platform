# BLH CoE · 45-Day AI Builder Program & Council Platform

> **Built by [Manoj Kumar V](https://github.com/manojkumarv2508-cmyk)**
>
> Deployed in active use for the **Centre of Excellence (CoE)** at **Vivekananda Institute of Technology (VIT)** in partnership with **Bharath Lighthouse (BLH)** — powering intern cohort training (**45-Day AI Builder Program**) and **Student Governing Council** operations for BLH software interns.

A mobile-first and desktop web platform that replaces manual spreadsheet tracking with server-enforced learning progression, timed video quizzes, daily build verification, geofenced lab/remote attendance, weekly timed MCQ exams, team project tracking, department workspaces, and a multi-step governance approval chain.

---

## Screenshots

### Authentication & First-Time Setup
| Desktop Sign-In | Mobile Sign-In | Self-Service Account Claim |
| :---: | :---: | :---: |
| <img src="docs/screenshots/01-login-desktop.png" width="380" alt="Desktop sign-in" /> | <img src="docs/screenshots/02-login-mobile.png" width="210" alt="Mobile sign-in" /> | <img src="docs/screenshots/23-first-time-setup-mobile.png" width="210" alt="First-time USN account setup" /> |

### Intern / Learner Experience (Mobile-First)
| Home & Progress Ring | Daily Build & Video Watch Gate | Day 7 Demo & Weekly MCQ Exam |
| :---: | :---: | :---: |
| <img src="docs/screenshots/03-student-home-mobile.png" width="240" alt="Student home" /> | <img src="docs/screenshots/04-student-day-mobile.png" width="240" alt="Day view" /> | <img src="docs/screenshots/24-demo-day7-mobile.png" width="240" alt="Day 7 demo and weekly test" /> |

| Hybrid Attendance Planner | Quests & Milestones | Council Updates Feed |
| :---: | :---: | :---: |
| <img src="docs/screenshots/05-student-attendance-mobile.png" width="240" alt="Attendance planner" /> | <img src="docs/screenshots/06-student-tasks-mobile.png" width="240" alt="Quests" /> | <img src="docs/screenshots/08-student-updates-mobile.png" width="240" alt="Updates" /> |

### Governing Council & Super Admin Console (Desktop)
| Proposal Pipeline (Approval Chain) | Structured Proposal Form | Workspace Item & Discussion |
| :---: | :---: | :---: |
| <img src="docs/screenshots/15-council-proposals.png" width="280" alt="Proposals pipeline" /> | <img src="docs/screenshots/16-council-new-proposal.png" width="280" alt="New proposal form" /> | <img src="docs/screenshots/18-workspace-item-detail.png" width="280" alt="Workspace item detail" /> |

| Council Tasks & Milestones | Quiz Bank & AI Question Drafting | Super Admin Settings & Geofencing |
| :---: | :---: | :---: |
| <img src="docs/screenshots/14-council-tasks.png" width="280" alt="Council tasks" /> | <img src="docs/screenshots/22-admin-quiz-bank.png" width="280" alt="Quiz bank" /> | <img src="docs/screenshots/21-admin-settings.png" width="280" alt="Admin settings" /> |

---

## What It Does

### 1. Server-Enforced 45-Day Learning Path
- **Sequential unlocking:** Day $N+1$ unlocks only after every video for Day $N$ is completed and a GitHub build link is submitted. Mentors can approve builds or send them back for rework (which re-opens the day).
- **Proof-of-watching timer + quiz gate:** Videos cannot be manually ticked done. Clicking **Start** initiates a server-side watch timer matching the video duration and recommended playback speed (with 0.9x tolerance). Once the timer finishes, a randomized 4–5 question quiz unlocks (`75%` pass threshold; failing re-locks until half the video is re-watched). Videos without 4 seeded questions fall back to a 40+ character written reflection.
- **System Design vocabulary & XP:** 45 days (`464` curated video items across AI/ML, Claude Code & Dev, Maths, and System Design), XP & leveling, streaks (Sundays are rest days and never break streaks), badges, and weekly/all-time leaderboards.

### 2. Hybrid Attendance (Lab Code + Geofence / Remote)
- Interns plan each Monday–Saturday week with **3 CoE Lab days** and **3 Remote days**.
- **Lab check-in** validates a daily rotating HMAC-derived 4-digit lab code plus browser geolocation distance against the configured lab coordinates and radius.
- **Remote check-in** requires a daily stand-up note and logs check-in location metadata for staff visibility.

### 3. Weekly Timed MCQ Exams & Teams
- **Weekly Tests (`server/data/weekly-tests.json`):** 7 weekly milestone exams (`315` curated questions) drafted and verified by *Research & Innovation* and *AI Technical & Engineering*, approved by *Leadership & Administration*, and taken under a server-enforced timer with tab-switch/focus warning tracking.
- **Teams:** Intern cohorts can be grouped into teams with designated Team Leaders who submit weekly team project repositories, assign team tasks, and review teammate proposals.

### 4. Student Governing Council Workspaces & Approval Chain
- **5 Department Workspaces** (`server/workspaces.js`): *Leadership & Administration*, *Operations*, *Research & Innovation*, *AI Technical & Engineering*, and *Communications & Outreach* — each with tailored Kanban boards, metadata fields, discussion threads, and cross-department task proposals.
- **Council-to-Student Updates:** Items marked *Announced* in Operations or *Published* in Communications automatically surface on interns' **Updates** page with in-app notifications.
- **Multi-step governance chain:**
  `Council Member Proposal` $\rightarrow$ `President / VP Review & Forward` $\rightarrow$ `Super Admin Approval` $\rightarrow$ `Auto-assigned Student Milestone / Task`
- **Dual-mode Council accounts:** Council members who also participate in the 45-day curriculum switch seamlessly between **Council view** and **Learner view**.

---

## Architecture & Project Structure

```text
Browser (Vanilla JS ES Modules SPA, zero build step, hash router)
   │  JSON over HTTPS + HttpOnly HMAC session cookie
   ▼
Express API (server/app.js — 106 routes, RBAC, server timers, rate limiters)
   │  server/db.js (parameterised SQL shim + 6 versioned migrations)
   ├── Local / Dev / Tests: Embedded PGlite (in-process Postgres, zero setup)
   └── Production: Neon Serverless Postgres (@neondatabase/serverless)
```

```text
blh-coe-platform/
├── api/
│   └── index.js                  # Vercel serverless function entrypoint
├── netlify/
│   └── functions/api.mjs         # Netlify Functions fallback wrapper
├── docs/
│   ├── DEPLOY.md                 # Step-by-step production deployment guide
│   └── screenshots/              # Sanitized UI screenshots
├── public/                       # Static SPA served by CDN or Express
│   ├── index.html                # App shell
│   ├── manifest.webmanifest      # PWA manifest
│   ├── icon.svg                  # App icon
│   ├── css/app.css               # Monochrome design system
│   ├── img/                      # Institution & partner logos (vit.png, blh.png)
│   └── js/
│       ├── app.js                # Router, navigation shell, login & USN claim UI
│       ├── learner.js            # 45-day path, watch timer/quiz, attendance, quests, ranks
│       ├── staff.js              # Council dashboard, build reviews, attendance board, quiz bank
│       ├── workspace.js          # 5-department Kanban boards, discussions & task proposals
│       ├── weekly.js             # Weekly MCQ exam builder & timed exam runner
│       ├── team.js               # Team workspace, project submissions & member tasks
│       ├── admin.js              # Super Admin user management, CSV import, lab settings, export
│       ├── profile.js            # User profile, email & password management
│       ├── ui.js                 # Zero-dependency hyperscript h() DOM helper, icons, modals
│       ├── api.js                # Fetch client & session expiry handler
│       └── state.js              # Client state & role helpers
├── server/
│   ├── index.js                  # Long-running Node HTTP server (local / Docker / VPS)
│   ├── app.js                    # Express API routes, auth, watch gate, grading, governance
│   ├── db.js                     # PGlite/Neon driver abstraction, migrations, demo seed, export
│   ├── config.js                 # Environment & serverless runtime flags
│   ├── dates.js                  # Timezone-safe date helpers (default Asia/Kolkata)
│   ├── workspaces.js             # Department board schemas & validation rules
│   └── data/
│       ├── plan.json             # 45-day curriculum (464 videos + system design terms)
│       ├── meta.json             # Daily schedule, rules, weekly projects, council role specs
│       └── weekly-tests.json     # 7 weekly MCQ tests (315 seeded questions)
├── scripts/
│   └── build-plan.py             # Converts spreadsheet HTML exports into server/data/plan.json
├── tests/
│   ├── e2e.mjs                   # End-to-end API & security test suite (in-memory PGlite)
│   └── neon-check.mjs            # Helper to inspect or reset a disposable Neon test branch
├── .env.example                  # Environment variable template
├── Dockerfile                    # Container deployment definition
├── vercel.json                   # Vercel CDN + Function routing & security headers
├── netlify.toml                  # Netlify fallback config
├── fly.toml / render.yaml        # Fly.io & Render deployment configs
└── package.json
```

---

## Quick Start (Run Locally)

**Requires Node.js 22.5+.** No external database installation is required — local mode automatically boots an embedded Postgres instance (**PGlite**).

```bash
npm install
npm start
# Open http://localhost:3000 (first start initializes Postgres in ~10 seconds)
```

### Useful Demo Flags (Development Only)
```bash
# Shrink video watch timers to ~5 seconds for rapid demoing of the quiz flow
TIMER_SCALE=0.001 npm start

# Unlock all 45 days in the UI to explore any day immediately
DEMO_UNLOCK_ALL=1 TIMER_SCALE=0.001 npm start
```

> **Note:** Both `SEED_DEMO` and `DEMO_UNLOCK_ALL` are automatically disabled whenever `NODE_ENV=production` or serverless platform environment variables are detected.

### Demo Accounts (Seeded in Local Demo Mode Only)
| Role | Email | Password | Capabilities |
| :--- | :--- | :--- | :--- |
| **Super Admin** | `admin@blh.local` | `Admin@123` | Final proposal approval, direct tasks/milestones, people & CSV import, lab geofence settings, JSON export |
| **President (Council + Learner)** | `manoj@blh.local` | `Council@123` | Reviews & forwards council proposals, manages all workspaces, Team Alpha leader, also does the 45-day path |
| **Vice President (Council + Learner)** | `vp@blh.local` | `Council@123` | Reviews & forwards council proposals, workspace coordination, also does the 45-day path |
| **Department Leads** | `ops@blh.local`, `events@blh.local`, `research@blh.local`, `innovation@blh.local`, `aitech@blh.local`, `mlops@blh.local`, `comms@blh.local`, `outreach@blh.local` | `Council@123` | Run department Kanban boards, review builds/quests, manage quiz bank & weekly exams |
| **Intern / Student** | `diya@blh.local`, `kiran@blh.local`, `tara@blh.local` | `Student@123` | 45-day learning path, timed video quizzes, daily builds, weekly exams, attendance, teams, quests |

---

## How to Use & Adapt It for Your Own Program

If you want to fork or deploy this platform for another college CoE, bootcamp, or internship cohort:

1. **Customize Program Structure & Council Roles:**
   - Edit [server/data/meta.json](server/data/meta.json) to adjust daily schedules, cohort rules, weekly project milestones, shift timings, and council role duties.
   - Edit [server/workspaces.js](server/workspaces.js) to modify department names, board columns, custom metadata dropdowns, or public announcement statuses.
2. **Replace the 45-Day Curriculum & Weekly Tests:**
   - Update [server/data/plan.json](server/data/plan.json) directly, or adapt [scripts/build-plan.py](scripts/build-plan.py) to parse your own curriculum spreadsheets into `plan.json`.
   - Update [server/data/weekly-tests.json](server/data/weekly-tests.json) to seed your own weekly MCQ banks (or create/import questions from the **Quiz bank** and **Weekly tests** UI).
3. **Update Branding:**
   - Replace [public/img/vit.png](public/img/vit.png), [public/img/blh.png](public/img/blh.png), [public/icon.svg](public/icon.svg), and [public/manifest.webmanifest](public/manifest.webmanifest), and adjust titles/labels in [public/index.html](public/index.html) and [public/js/app.js](public/js/app.js).
4. **Onboard Real Cohorts Safely (People -> Import CSV):**
   - Never commit real student rosters or passwords to Git.
   - In production, sign in as Super Admin (`ADMIN_EMAIL` / `ADMIN_PASSWORD`), open **People -> Import CSV**, and paste your roster with columns:
     `name,usn,department,role,title,dept,learner,forward,shift,email,password`
   - Leave `password` blank to create **unclaimed** accounts so each intern claims their own account on first visit using **First time here? Set up your account**, or leave blank in single-user creation to generate one-time random starter passwords.

---

## Environment Variables & Deployment

Copy [.env.example](.env.example) to `.env` for local configuration, or configure these variables in Vercel / Netlify / Docker / Fly / Render:

| Variable | Required in Production | Description |
| :--- | :--- | :--- |
| `DATABASE_URL` | Yes | Neon pooled Postgres connection string (`-pooler`). If omitted locally, uses embedded PGlite. |
| `SESSION_SECRET` | Yes (serverless) | Long random secret used for HMAC session cookies and daily rotating lab codes. |
| `ADMIN_EMAIL` | First start only | Email for the initial Super Admin account created on an empty database. |
| `ADMIN_PASSWORD` | First start only | Initial Super Admin password (10+ characters). Remove after first boot if desired. |
| `APP_TZ` | No | Program calendar timezone (defaults to `Asia/Kolkata`). |
| `REQUIRE_PW_CHANGE` | No | Forces password change on first sign-in for starter passwords (`1` by default in prod). |
| `ANTHROPIC_API_KEY` | No | Optional key enabling **Draft with AI** in the Quiz Bank for council/admin reviewers. |
| `SEED_DEMO` / `DEMO_UNLOCK_ALL` / `TIMER_SCALE` | Never in prod | Local development & demo helpers only. |

See [docs/DEPLOY.md](docs/DEPLOY.md) for the complete Vercel + Neon (and Netlify fallback) deployment walkthrough.

---

## Security & Engineering Highlights

- **Password & Session Security:** `crypto.scryptSync` with random per-user salt and `timingSafeEqual`; `HttpOnly`, `SameSite=Lax`, `Secure` (in production) HMAC-SHA256 cookies bound to a password-hash tag (password changes/resets invalidate existing sessions across all devices).
- **Database & Concurrency:** Versioned schema migrations guarded by `pg_advisory_xact_lock` so serverless cold starts cannot race; parameterized SQL queries throughout.
- **Abuse & Transport Hardening:** Database-backed per-IP and per-account rate limiting on `/api/login` and `/api/claim`, strict Content Security Policy (`script-src 'self'`), `HSTS`, `X-Frame-Options: DENY`, `Permissions-Policy`, and `Content-Type: application/json` enforcement for API mutations.

---

## Running Tests

Run the full automated end-to-end test suite (boots isolated servers on ephemeral ports with in-memory PGlite, covering RBAC, watch timers, quiz locking/grading, attendance geofencing, proposal approval chains, workspaces, department tasks, weekly tests, teams, production-mode hardening, and IST timezone boundaries):

```bash
npm test
```

To verify migrations and behavior against a disposable Neon Postgres branch:

```bash
node --env-file=.env.neon tests/neon-check.mjs check
E2E_NEON=1 node --env-file=.env.neon tests/e2e.mjs
node --env-file=.env.neon tests/neon-check.mjs wipe
```
