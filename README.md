# NimbusLab Mini IaaS Console

> **Cloud Hackathon 2026 — Problem 1**

---

## 1. Overview

- **Project**: NimbusLab Mini IaaS Console
- **Problem Chosen**: Problem 1 · NimbusLab
- **Student**: Shiv Bhardwaj · **Roll No**: `2500320101071` · **Section**: `CSE-31`
- **Summary (13 words)**: Stateless mini IaaS control plane for VM placement, live migration, and event billing.

---

## 2. Parameters File Location

All cluster hardware specs, overcommit ratios, placement policies, billing rates, OS image catalogue entries, energy constants, and ABES lab presets are stored in one single source of truth:

- **Canonical File**: [`config/nimbus.parameters.json`](config/nimbus.parameters.json)

| Parameter | Value | Rule / Enforcement |
| :--- | :--- | :--- |
| Physical Hosts | `4` (`host-01` .. `host-04`) | Seeded into `hosts` table at startup |
| Physical Cores per Host | `16` cores | `64` total physical cores across cluster |
| Physical RAM per Host | `32 GB` | `128 GB` total physical RAM across cluster |
| CPU Overcommit Ratio | `1.5×` (`24` virtual vCPU / host) | `96` total virtual vCPU (`host-01..04`) |
| RAM Overcommit Ratio | `1.0×` (`32 GB` virtual RAM / host) | RAM is **never** overcommitted |
| Default Placement Policy | `best-fit` | Admin-switchable to `first-fit` (persisted in DB) |
| Billing Rates | `₹3.00` / vCPU-hr, `₹0.50` / GB-hr RAM | Computed strictly from `RUNNING` intervals in `vm_events` |
| OS Image Catalogue | `5` images (`ubuntu-24.04-lts`, `debian-12-bookworm`, `alpine-3.20-micro`, `rocky-9-hpc`, `windows-server-2022-lab`) | Validated against `minVcpu` & `minRamGb` |

---

## 3. Cloud Service Models per Layer

| Architecture Layer | Cloud Service Model | Platform / Runtime | Responsibility & Key Properties |
| :--- | :--- | :--- | :--- |
| **Client / Presentation Layer** | **SaaS / Static Edge CDN** | **Vercel Hobby** (`vercel.json`) or Render Static Site | Serves compiled React + Vite + Tailwind + `motion/react` SPA over HTTPS with global CDN caching and `X-Role` / `X-Tenant-Id` persona isolation. |
| **Control Plane / Compute Layer** | **PaaS (Platform as a Service)** | **Render Free Web Service** (`render.yaml`) | Runs stateless Node.js + TypeScript + Express REST API (`GET /health`, placement, lifecycle, live migration, billing, bonus & ABES engines). |
| **Persistence Layer** | **DBaaS (Database as a Service)** | **Neon Free Serverless PostgreSQL** (Cloud) / `@electric-sql/pglite-socket` (Local/CI) | Stores `hosts`, `vms`, `vm_events`, `system_settings`, `lab_quotas`, and `autoscale_groups` with `SELECT ... FOR UPDATE` transactional locking. |
| **Simulated IaaS Cluster Layer** | **IaaS Domain Model** | **NimbusLab Cluster Engine** (`config/nimbus.parameters.json`) | Models 4 physical hypervisors (`16C/32GB` → `24 vCPU/32GB`), VM lifecycle (`RUNNING`, `STOPPED`, `TERMINATED`), live migration, and host consolidation. |

*(See [`docs/architecture.png`](docs/architecture.png) and [`docs/architecture.pdf`](docs/architecture.pdf) for the complete system diagram.)*

---

## 4. Proof of Zero Cost

Every service in NimbusLab's production stack runs strictly on **verified $0.00/month free tiers requiring zero credit or debit cards**:

| Service | Plan | Monthly Cost | Card Required? | Verified Free-Tier Allowance & Limits |
| :--- | :--- | :--- | :--- | :--- |
| **Vercel** (Frontend SPA) | Hobby | **$0.00** | **No** | Global static CDN, automatic HTTPS, 100 GB bandwidth/month, unlimited Vite builds for student/non-commercial projects. |
| **Render** (Backend REST API) | Free Web Service | **$0.00** | **No** | 750 compute hours/month (covers 24×7 single service), 512 MB RAM, 5 GB outbound egress, automatic `/health` probe. |
| **Neon** (PostgreSQL DB) | Free Tier | **$0.00** | **No** | 1 GB persistent storage, 100 compute-unit hours/month, automatic scale-to-zero after 5 min idle, **never deletes stored data**. |
| **GitHub** (Repo & CI) | Free | **$0.00** | **No** | Unlimited public/private repositories and GitHub Actions minutes for public repos. |
| **Lab Workload Sizer** | Built-in Deterministic Engine | **$0.00** | **No** | Card-free rule-weighted NLP recommender (`POST /api/sizer/recommend`) requiring zero paid LLM API keys. |
| **Local / CI Postgres** | `@electric-sql/pglite-socket` | **$0.00** | **No** | Zero-Docker embedded PostgreSQL wire server for local development and automated test suites. |

---

## 5. 800-User Scaling Analysis

Analyzing how NimbusLab handles **800 ABES Engineering College students/users** across academic labs and practical exams:

1. **Request Concurrency & Frontend Bandwidth**:
   - Across 800 students (approx. 13–14 lab batches of 60 students), peak active concurrency during lab kickoff is ~100–120 simultaneous users generating ~15–25 API requests/sec burst.
   - The Vite production bundle (`~250 KB` gzipped) served from Vercel Hobby's CDN consumes only `~200 MB` across 800 initial loads (`0.2%` of Vercel's `100 GB/mo` free quota).
2. **Stateless Control Plane & Horizontal Scaling**:
   - The Express API stores **zero primary state in memory or local disk** (`system_settings`, `vms`, `vm_events`, `lab_quotas` all live in PostgreSQL). Multiple stateless API replicas can scale behind any reverse proxy without sticky sessions.
   - Deterministic global lock ordering (`hosts ORDER BY sort_order FOR UPDATE` → `vms FOR UPDATE`) serializes conflicting host mutations inside PostgreSQL while allowing concurrent reads (`GET /api/hosts`, `GET /api/tenants/:id/bill`) to execute without blocking.
   - Node.js RSS stays around `80–110 MB`, fitting comfortably within Render's `512 MB` free tier.
3. **Database Connection Pooling & Storage Math (Neon Free)**:
   - Bounded `pg.Pool` (`max: 10` connections) prevents connection exhaustion during bursts.
   - **Storage**: 800 students × 5 lifecycle events/lab × 20 labs/semester = `80,000` `vm_events` rows (`~20 MB` with B-tree indexes) + `~4,000` VM rows (`< 2 MB`) — using **`< 2.5%`** of Neon's `1 GB` free storage limit.
   - **Compute**: Periodic queries during active labs consume `< 15 CU-hours/month` (well under Neon's `100 CU-hours/month` cap).
4. **Cold-Start & Wake Behavior**:
   - Render Free spins down after 15 min of complete inactivity (`~30–50s` cold wake); Neon auto-suspends compute after 5 min idle (`~1–2s` transparent wake on query). Active classroom traffic keeps both tiers continuously warm during lab hours.
5. **Simulated IaaS Cluster Capacity Math for 800 Concurrent VMs**:
   - Current Problem 1 baseline (`4` hosts) provides `96` virtual vCPU and `128 GB` RAM — sufficient for one 40-seat ABES lab running `2 vCPU / 2 GB` VMs (`80 vCPU / 80 GB`).
   - To host **800 simultaneous `2 vCPU / 2 GB` student VMs** (`1,600 vCPU` + `1,600 GB RAM`), the cluster scales declaratively by editing `cluster.hostCount` in `config/nimbus.parameters.json`:
     - RAM constraint: $\lceil 1{,}600 / 32 \rceil = 50$ hosts
     - vCPU constraint: $\lceil 1{,}600 / 24 \rceil = \mathbf{67\text{ hosts}}$ (`1,608` vCPU, `2,144 GB` RAM) — zero application code changes required.

---

## 6. Setup & API Documentation

### Local Development Setup

```bash
# 1. Install root, backend, and frontend workspace dependencies
npm install

# 2. Copy environment template and fill student metadata placeholders
cp .env.example .env

# 3A. Option A — Separate wire-protocol Postgres terminal + backend + frontend
# Terminal 1: start @electric-sql/pglite-socket on port 5432
npm run dev:db
# Terminal 2: start Express TypeScript backend
npm run dev:backend
# Terminal 3: start Vite React frontend
npm run dev:frontend

# 3B. Option B — Zero-extra-terminal embedded PGlite (alternative to 3A)
# Set DATABASE_URL=pglite://./.data/nimbus-pg in .env, then run:
npm run dev:backend
npm run dev:frontend

# 4. Build both workspaces (backend + frontend)
npm run build

# 5. Start production backend (after npm run build)
npm start

# 6. Run full automated verification (unit + integration + restart persistence + bonus)
npm test

# 7. Run Playwright E2E UI & motion verification
npm run test:e2e

# 8. Regenerate architecture PNG & PDF diagrams
node scripts/generate-diagrams.mjs
```

### Environment Variables (`.env.example`)

All secrets and student identifiers are kept out of source control via `.env.example`:

- `DATABASE_URL` — PostgreSQL connection string (Neon `postgresql://...?sslmode=require` in production, or local `postgres://postgres:postgres@127.0.0.1:5432/postgres`).
- `PORT` / `CORS_ORIGIN` / `SERVE_STATIC` — Express server port, allowed frontend origin, and optional single-URL static serving flag.
- `VITE_API_URL` — Public backend URL injected into the Vercel/Vite frontend build.
- `STUDENT_ROLL_NO`, `STUDENT_NAME`, `STUDENT_SECTION`, `GIT_COMMIT_SHA` — Submission identity exposed cleanly by `GET /health`.

### Documented REST API

Caller identity is passed via `X-Role` (`admin` | `tenant`) and `X-Tenant-Id` (`<tenantId>`). Cross-tenant access or tenant calls to admin routes return `403 Forbidden`.

| Method & Path | Auth | Description |
| :--- | :--- | :--- |
| `GET /health` | Public | Returns `{ "roll_no": "<STUDENT_ROLL_NO>", "problem": 1, "commit": "<sha>" }`. |
| `GET /api/config` | Public | Returns `config/nimbus.parameters.json` constants + active `placementPolicy` & `examMode`. |
| `GET /api/hosts` | Public (scoped VMs) | Returns all 4 hosts (`physicalCores`, `virtualVcpu`, `usedVcpu`, `freeVcpu`, `usedRamGb`, `freeRamGb`, `vms`). |
| `PATCH /api/admin/policy` | Admin | Switches active placement policy (`"best-fit"` \| `"first-fit"`). |
| `GET /api/vms` | Admin / Tenant | Lists all VMs (admin) or caller tenant's VMs only (`?tenantId=`, `?status=`). |
| `POST /api/vms` | Admin / Tenant | Creates & starts VM via active placement policy, or rejects (`400`/`409`) with exact per-host shortfall. |
| `PATCH /api/vms/:id` | Admin / Tenant | Lifecycle actions: `start` (auto-migrates if current host full), `stop`, `terminate`, or `migrate` (Admin only + `targetHostId`). |
| `GET /api/tenants/:id/bill` | Admin / Own Tenant | Computes `₹3/vCPU-hr` & `₹0.50/GB-hr` strictly from `RUNNING` intervals in `vm_events` (supports `?as_of=ISO8601`). |
| `GET /api/events` | Admin / Tenant | Chronological `vm_events` audit log (scoped to tenant unless admin). |
| `GET /api/hosts/heatmap` | Auth Required | 4-host allocation matrix; redacts peer tenant VM names for non-admin callers. |
| `POST /api/admin/consolidation/plan` | Admin | Computes First-Fit Decreasing VM packing plan + watts, kWh, ₹/mo, and CO₂ savings. |
| `POST /api/admin/consolidation/apply` | Admin | Atomically executes consolidation migrations inside global lock transaction. |
| `GET` / `POST /api/autoscale-groups` | Admin / Tenant | Lists or creates auto-scaling VM groups with hysteresis thresholds. |
| `POST /api/autoscale-groups/:id/evaluate` | Admin / Own Tenant | Evaluates `simulatedLoadPct` (`+10%` scale-out / `-15%` scale-in). |
| `POST /api/sizer/recommend` | Public | Card-free deterministic plain-English VM workload sizer (`{ vcpu, ramGb, osImageId, confidence, rationale }`). |
| `GET /api/abes/lab-controls` | Auth Required | Reads ABES Exam Mode status and batch resource quotas. |
| `PATCH /api/admin/abes/exam-mode` | Admin | Enables/disables practical exam lockdown (`exam-cell` exclusivity). |
| `PUT /api/admin/abes/quotas/:tenantId` | Admin | Updates per-batch `maxVcpu` and `maxRamGb` quotas. |

### `curl` Quick Examples

```bash
# Check health metadata
curl -s http://localhost:3001/health

# Create a VM as tenant cs-3a
curl -s -X POST http://localhost:3001/api/vms \
  -H "Content-Type: application/json" \
  -H "X-Role: tenant" -H "X-Tenant-Id: cs-3a" \
  -d '{"name":"os-lab-vm1","tenantId":"cs-3a","vcpu":4,"ramGb":8,"osImageId":"ubuntu-24.04-lts"}'

# Live migrate a RUNNING VM to host-03 (Admin only)
curl -s -X PATCH http://localhost:3001/api/vms/<VM_ID> \
  -H "Content-Type: application/json" \
  -H "X-Role: admin" \
  -d '{"action":"migrate","targetHostId":"host-03"}'

# Query tenant bill strictly from event-log intervals
curl -s "http://localhost:3001/api/tenants/cs-3a/bill" \
  -H "X-Role: tenant" -H "X-Tenant-Id: cs-3a"
```

---

## 7. Links

- **GitHub Repository**: `https://github.com/Shiv-Bhardwaj-11/NimbusLab`
- **Live Demo (Vercel Hobby Frontend)**: `https://<your-project>.vercel.app` *(replace after Vercel deploy)*
- **Live Backend API (Render Free)**: `https://<your-api>.onrender.com` *(replace after Render deploy)*
- **Live `/health` Endpoint**: `https://<your-api>.onrender.com/health`
- **Demo Video (2–3 min, Unlisted YouTube / Drive)**: `<DEMO_VIDEO_URL>` *(replace after recording)*
- **Architecture Diagram**: [`docs/architecture.png`](docs/architecture.png) | [`docs/architecture.pdf`](docs/architecture.pdf)
- **Design Comparison & Option Grilling**: [`docs/DESIGN_COMPARISON.md`](docs/DESIGN_COMPARISON.md)

---

## 8. Declaration

I declare that this NimbusLab Mini IaaS Console submission for **Cloud Hackathon 2026 (Problem 1)** is my own work, designed, implemented, and verified using zero-cost card-free cloud tiers with all secrets externalized via `.env.example`.

- **Student Name**: Shiv Bhardwaj *(also configurable via `STUDENT_NAME` env var)*
- **Roll Number**: `2500320101071` *(also configurable via `STUDENT_ROLL_NO` env var)*
- **Section**: `CSE-31` *(also configurable via `STUDENT_SECTION` env var)*
- **Institution**: ABES Engineering College, Ghaziabad
- **AI Tools Used**: Antigravity AI assistant (used for architecture comparison, TypeScript/React/Express implementation, Playwright E2E/API testing, and documentation/diagram generation; all code reviewed and verified).
