# NimbusLab Mini IaaS Console — Design Comparison, Option Grilling & Motion Architecture

**Project**: NimbusLab Mini IaaS Console (Cloud Hackathon 2026 — Problem 1)  
**Purpose**: Document the deep domain study of Problem 1's untouched ABES Engineering College Computer Centre needs, rigorous grilling of competing technical architectures, evaluation of five unintended reference systems, high-end motion engineering inspired by five production websites, and bonus feature selection trade-offs.

---

## 1. Deep Study: Untouched Problem 1 Angles for ABES Computer Centre

Problem 1 specifies an 8-feature mini IaaS control plane (`4` physical hosts × `16` cores / `32 GB` RAM, `1.5×` CPU overcommit = `24` vCPU, `1.0×` RAM, Best-Fit default switchable to First-Fit, ₹3/vCPU-hr and ₹0.50/GB-hr event-log billing). Treating this purely as a generic VM CRUD demo leaves several real operational pain points at **ABES Engineering College Computer Centre** completely untouched:

| Untouched ABES Reality | Why Generic IaaS Consoles Fail | NimbusLab Solution |
| :--- | :--- | :--- |
| **1. End-Sem Practical Exam Lockdown** | During university practicals, student lab batches (`cs-3a`, `cs-3b`) still hold quota and can accidentally or maliciously exhaust hosts needed by the Exam Cell. | **Atomic Exam Mode (`exam_mode_enabled`)**: Admin toggles lockdown for `exam-cell`. Enforced inside the PostgreSQL placement transaction across **create**, **restart**, and **autoscale-out**, returning `409 EXAM_MODE_LOCKED` with clear explanation. |
| **2. Per-Batch Resource Governance** | Without batch quotas, one AI/ML lab section launching large VMs starves OS/DBMS lab batches on the shared 4-host cluster. | **ABES Lab Batch Quotas (`lab_quotas`)**: Pre-seeded ceilings for `cs-3a` (24 vCPU / 32 GB), `cs-3b` (24 vCPU / 32 GB), `ai-ml-4a` (32 vCPU / 48 GB), and `exam-cell` (96 vCPU / 128 GB), returning `409 TENANT_QUOTA_EXCEEDED` before host fragmentation occurs. |
| **3. Off-Peak Idle Power Waste** | Between afternoon and evening labs, a few scattered VMs keep all 4 physical hosts powered on at `140W` base draw + `85W` idle draw. | **Green Consolidation Planner & Executor**: Computes First-Fit Decreasing VM packing onto the minimum active hosts, quantifies watts saved, monthly kWh (`₹8.50/kWh`), and `CO₂` reduction (`0.82 kg/kWh`), and applies migrations atomically under global lock ordering. |
| **4. Student VM Oversizing** | Students routinely request 8 vCPU / 16 GB for lightweight C/Python/SQL labs, exhausting cluster RAM prematurely. | **Card-Free Plain-English Lab Sizer**: Deterministic NLP intent classifier (no external API keys or billing cards) translates lab descriptions into right-sized `{ vcpu, ramGb, osImageId, confidence, rationale }`. |
| **5. Multi-Tenant Transparency vs Privacy** | Tenants rejected for `INSUFFICIENT_CAPACITY` wonder *why* hosts are full, yet strict isolation forbids revealing peer tenants' VM names. | **Zero-Leakage Host Heatmap**: Admins inspect all VM blocks; tenants see their own VM metadata alongside anonymized `{ redacted: true, vcpu, ramGb }` occupancy blocks for other tenants. |

---

## 2. Competing Stack & Architecture Grilling (Option A vs Option B vs Option C)

Before committing to an implementation, three complete architectural options were grilled against the hackathon's non-negotiable constraints: **strictly $0 cost with no credit/debit card**, **true database persistence across restarts/redeploys**, **atomic placement/migration locking**, and **zero-friction local + CI verification**.

### Option Grilling Matrix

| Evaluation Dimension | **Option A (Chosen): React + Vite + Express (TS) + Neon Free PostgreSQL (+ local `pglite-socket`)** | **Option B (Rejected): Next.js Full-Stack on Vercel + Supabase Free** | **Option C (Rejected): Python FastAPI on Render + SQLite on Container Disk** |
| :--- | :--- | :--- | :--- |
| **Credit / Debit Card Required?** | **No.** Vercel Hobby, Render Free Web Service, and Neon Free all allow signup & production deployment with zero card. | **No**, but Supabase Free auto-pauses projects after 7 days of inactivity, requiring manual dashboard wake. | **No** (Render/Koyeb Free). |
| **Survives Restarts & Redeploys (Req 7)?** | **Yes.** Neon stores data on serverless cloud storage indefinitely (never auto-deleted on idle); state survives Render container restarts and redeploys. | **Yes**, unless Supabase enters 7-day manual-unpause sleep before judge evaluation. | **Fails.** Render Free Web Services use **ephemeral container filesystems** — the SQLite `.db` file is wiped on every redeploy or spin-down restart. |
| **Atomic Placement & Migration Concurrency** | **Strong.** Standard `pg.Pool` transactions acquire row locks in deterministic global order (`hosts ORDER BY sort_order FOR UPDATE` -> `vms FOR UPDATE`), preventing double-booking under concurrent `POST /api/vms` requests. | **Fragile.** Vercel serverless functions spin up ephemeral instances; without careful PgBouncer transaction-mode tuning, connection limits saturate under bursty load. | **Weak.** SQLite file locking (`SQLITE_BUSY`) serializes all writes and cannot scale horizontally across multiple API replicas. |
| **Local & CI Parity (Zero Docker)** | **Identical PostgreSQL dialect.** `@electric-sql/pglite-socket` serves real PostgreSQL wire protocol over TCP locally/in tests, running the exact same SQL migrations and `FOR UPDATE` queries as Neon. | Moderate; requires local Supabase CLI/Docker stack for true parity. | High locally, but completely diverges from cloud Postgres behavior. |
| **Cold Start & Sleep Behavior** | Render Free sleeps after 15 min idle (~30–50s wake); Neon auto-suspends compute after 5 min idle (~1–2s wake) with automatic TCP wake on first query. | Vercel cold start is fast (~200ms), but Supabase manual pause after 7 days is a critical evaluation hazard. | Render Free sleeps after 15 min idle and loses SQLite data on restart. |
| **Language & Type Safety** | **Unified TypeScript** across `config` schema, `backend` domain/routes, `frontend` React client, and Playwright/Vitest tests. | Unified TypeScript, though coupled to Next.js App Router constraints. | Split stack (Python backend + TypeScript/React frontend). |
| **Verdict** | **SELECTED** — Only option delivering 100% card-free cloud persistence, genuine SQL row-level locking, and identical Postgres wire parity locally. | **REJECTED** — 7-day manual pause risk + serverless PG pooling friction. | **REJECTED** — Violates Requirement 7 due to ephemeral container filesystem. |

---

## 3. Unintended Reference Systems Studied (Beyond Cloud Consoles)

Typical IaaS dashboards (AWS EC2, OpenStack Horizon, Proxmox VE) bury capacity math inside paginated data tables and hide placement failures inside transient toast notifications. To design a console that makes physical vs. overcommitted capacity and rejection reasons immediately legible, we studied **five unintended reference domains**:

1. **Air Traffic Control (ATC) Radar & Slot Allocation (FAA TFMS / Flightradar24)**
   - **What we studied**: Controllers never guess remaining runway/sector capacity from raw prose; they inspect split capacity bars (scheduled vs. physical limit) with strict `tabular-nums` alignment and high-contrast conflict banners that stay pinned until acknowledged or resolved.
   - **Applied to NimbusLab**: Each host card (`host-01..host-04`) displays **Physical Cores (16C)** vs **Overcommit Virtual Capacity (24 vCPU)** and **RAM (32 GB, 1.0×)** as dual precision gauges. Capacity rejections (`409 INSUFFICIENT_CAPACITY`) render a pinned **Rejection Banner** detailing the exact per-host vCPU/RAM shortfalls.

2. **Railway Dispatch String-Line & Track Occupancy Boards (SBB / Eurostar Control)**
   - **What we studied**: Dispatchers track rolling stock across physical tracks: a parked train (`STOPPED`) still occupies a siding identifier (`host_id`) for scheduling awareness, while active track headroom (`RUNNING`) governs whether another train can depart or must be rerouted (`auto-migrate-on-restart`).
   - **Applied to NimbusLab**: `STOPPED` VMs visibly remain docked on their `host_id` with a muted badge showing `0 vCPU / 0 GB RAM` consumed, while `RUNNING` VMs appear as active load blocks. Live migration and restart auto-migration read like track rerouting with full provenance in `vm_events`.

3. **University Computer Lab Reservation Schedulers (MIT Athena / Campus Lab Maps)**
   - **What we studied**: Lab coordinators think in **section quotas**, **exam lockdown windows**, and **seat-map heatmaps** rather than raw Kubernetes namespaces.
   - **Applied to NimbusLab**: Pre-seeded ABES batch quotas (`cs-3a`, `cs-3b`, `ai-ml-4a`, `exam-cell`), a one-click **Exam Mode** toggle, and a **4-Host Utilisation Heatmap** showing per-host vCPU/RAM slots with tenant-safe redaction.

4. **Stripe Dashboard & Dynamic Checkout (`stripe.com`)**
   - **What we studied**: Weightless container transitions when switching modes (e.g., manual card entry vs. instant link) and unmistakable itemized invoice breakdowns (`quantity × unit rate = subtotal`).
   - **Applied to NimbusLab**: Smooth morphing inside `CreateVmModal` between **Manual Spec** and **Plain-English Lab Sizer**, plus a forensic `BillingAuditView` showing every `[start, stop]` running interval, duration in hours, and `₹3/vCPU-hr + ₹0.50/GB-hr` line items.

5. **Linear & Raycast (`linear.app`, `raycast.com`)**
   - **What we studied**: Low-chrome dark-slate visual hierarchy, crisp 1px borders, keyboard-first `Ctrl/Cmd+K` command palettes, and instant visual state confirmation without layout jump.
   - **Applied to NimbusLab**: `CommandPalette.tsx` (`Ctrl/Cmd+K`) enables switching views, switching Admin/Tenant personas, toggling Best-Fit/First-Fit, and opening Create VM from anywhere in under 3 keystrokes.

---

## 4. High-End Motion Design Inspiration & Engineering Specification

To satisfy high-end motion craft without sacrificing clarity or accessibility, we analyzed **five production web experiences** and distilled specific, purposeful motion mechanics implemented via `motion/react`:

| Reference Site | Motion Signature Studied | Concrete NimbusLab Implementation |
| :--- | :--- | :--- |
| **Linear (`linear.app`)** | Fast, decisive `cubic-bezier(0.16, 1, 0.3, 1)` view entrances with zero floaty overshoot; crisp active-tab indicators. | `EASE_SWIFT = [0.16, 1, 0.3, 1]` on `AnimatePresence mode="wait"` route/view transitions (`8px` vertical slide + opacity fade, `220ms`) and `layoutId` active navigation pill in `SidebarNav.tsx`. |
| **Stripe (`stripe.com`)** | Fluid height/content transitions in multi-mode forms and clean numeric telemetry updates. | Smooth panel transitions inside `CreateVmModal.tsx` when toggling between Manual Spec and Plain-English Lab Sizer, plus progressive capacity bar width updates (`scaleX`). |
| **Vercel (`vercel.com`)** | Staggered deployment/cluster card cascades that communicate system hierarchy cleanly. | Staggered host card & KPI tile entrances (`delay: index * 0.045s`) in `HostDashboard.tsx` using GPU-composited `transform` and `opacity` only. |
| **Raycast (`raycast.com`)** | Snappy spring physics on command palettes and tactile micro-controls. | `SPRING_TACTILE = { type: "spring", stiffness: 420, damping: 32, mass: 0.8 }` on `CommandPalette.tsx` modal entry, buttons, and persona/policy toggles. |
| **Framer (`framer.com`)** | Shared-element spatial continuity (`layoutId`) showing objects physically relocating across containers. | `SPRING_LAYOUT = { type: "spring", stiffness: 320, damping: 30 }` on VM cards/pills so live migration (`host-01` → `host-03`) or consolidation animates the VM spatially across host racks. |

### Motion Usability & Accessibility Guardrails
1. **GPU-Composited Properties Only**: All animations target `transform` (`x`, `y`, `scaleX`, `scale`) and `opacity` — never triggering expensive CSS layout reflows (`width`, `top`, `left`) except via `motion` FLIP `layoutId`.
2. **Reduced Motion Respect**: Wrapped at root in `<MotionConfig reducedMotion="user">` so OS `prefers-reduced-motion` settings disable spatial travel cleanly.
3. **Unambiguous Error & Rejection Feedback**: Rejections (`409` capacity/quota/exam-lock, `403` tenant isolation, `400` validation) trigger a subtle `300ms` horizontal attention shake (`x: [0, -6, 6, -4, 4, 0]`) on a **persistent, high-contrast `RejectionBanner`** that remains visible until explicitly dismissed or superseded — never hidden inside ephemeral auto-closing toasts.

---

## 5. Bonus Feature Selection & Engineering Trade-offs

Problem 1 proposes four bonus extensions (Consolidation with Energy Savings, Auto-Scaling Group, Host Utilisation Heatmap, Card-Free Plain-English VM Sizer). Rather than shipping a half-wired stub of one, NimbusLab implements **all four** plus **ABES Lab Controls** behind a modular `bonusRouter` (`backend/src/routes/bonus.ts`) with intentional engineering trade-offs:

1. **Green Consolidation & Energy Savings (`consolidation.ts`)**
   - *Choice*: Deterministic **First-Fit Decreasing (FFD)** packing over `RUNNING` VMs (sorted `vcpu DESC, ramGb DESC, id ASC`), leaving `STOPPED` VMs untouched (since they consume 0 compute) and placing vacated hosts into `0W` standby.
   - *Trade-off*: FFD is `O(N log N)` and deterministic compared to NP-hard ILP solvers, avoiding timeouts on Render's free CPU while guaranteeing monotonic power reduction (`wattsSaved >= 0`). `apply` re-acquires the global `hosts -> vms` lock and aborts with `409 CONSOLIDATION_STALE_STATE` if cluster state mutated concurrently.
2. **Auto-Scaling Group (`autoscale.ts`)**
   - *Choice*: Asymmetric **hysteresis band** (`scaleOut > target + 10%`, `scaleIn < target - 15%`) scaling `±1` replica per evaluation step (newest replica terminated on scale-in).
   - *Trade-off*: A symmetric zero-width threshold causes rapid VM thrashing around `targetCpuPct`. Hysteresis + single-step scaling keeps billing predictable and respects exam-mode locks and tenant quotas during scale-out.
3. **Host Utilisation Heatmap (`GET /api/hosts/heatmap`)**
   - *Choice*: Server-side tenant redaction of non-owned VM blocks (`{ redacted: true, vcpu, ramGb }`) rather than client-side filtering.
   - *Trade-off*: Guarantees zero cross-tenant metadata leakage even when inspecting raw network responses in browser DevTools.
4. **Card-Free Plain-English Lab Workload Sizer (`sizer.ts`)**
   - *Choice*: Rule-weighted deterministic keyword & concurrency parser (zero external API keys, zero credit card, sub-5ms response, 100% offline/testable).
   - *Trade-off*: Narrower general conversational breadth than a paid LLM, but strictly immune to API rate limits, hallucinations above the 24 vCPU / 32 GB single-host ceiling, or hackathon cost violations.
