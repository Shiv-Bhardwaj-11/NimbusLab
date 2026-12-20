# NimbusLab — Spline × Skiper × Recent × Kestrel Visual & Motion Redesign Spec

> **Status:** Authoritative Design & Architecture Contract  
> **Inspirations:** Spline (`spline.design`), Skiper UI (`skiper-ui.com`), Recent Design (`recent.design`), Aceternity Floating Dock (`ui.aceternity.com`), Kestrel Node Graph  
> **Foundation Files:**
> - [`frontend/src/styles/index.css`](../frontend/src/styles/index.css)
> - [`frontend/src/styles/motion.ts`](../frontend/src/styles/motion.ts)

---

## 1. Design Philosophy: Anti-Boxy Flowing Canvas

The redesign eliminates heavy navy-slate stacked boxes and 3-row boxed headers in favor of **negative space, `1px` architectural hairlines, spatial depth, and continuous vertical flow**:

- **Obsidian Void (Dark Default):** Pure `#050507` / `#000000` void canvas, `#0c0c0f` surfaces, `1px solid rgba(255,255,255,0.08)` hairlines, high-contrast `#fafafa` white pills, and electric cobalt `#3b82f6` / cyan `#38bdf8` / amber `#f59e0b` telemetry signals.
- **Recent Gallery (Light Mode):** Airy `#FAFAFA` gallery canvas, `#FFFFFF` surfaces with `rgba(9,9,11,0.08)` hairlines, `#09090b` solid pills, and vivid cobalt `#2563eb` / emerald `#059669` accents.
- **Progressive Edge Blurs:** Fixed top & bottom `.nimbus-edge-blur-top` and `.nimbus-edge-blur-bottom` overlays melt scrolled content smoothly behind the floating top chrome and bottom dock.

---

## 2. CSS Theme Tokens & Utilities (`frontend/src/styles/index.css`)

### Theme Modes
Toggled via `data-testid="theme-toggle-btn"` using `html.dark` / `html.light`, `data-theme="dark" | "light"`, and `localStorage['nimbuslab-theme']`:

| Token | Obsidian Void (Dark) | Recent Gallery (Light) | Usage |
| :--- | :--- | :--- | :--- |
| `--bg-canvas` / `--bg-void` | `#050507` / `#000000` | `#fafafa` / `#f4f4f5` | Page void & hero canvas |
| `--bg-surface` / `--bg-surface-elevated` | `#0c0c0f` / `#141419` | `#ffffff` / `#ffffff` | Floating nodes, host blades, modals |
| `--bg-glass` / `--bg-dock` | `rgba(12,12,15,0.72)` / `rgba(15,15,19,0.82)` | `rgba(255,255,255,0.82)` / `rgba(255,255,255,0.88)` | Top status island & bottom FloatingDock |
| `--border-subtle` / `--border-default` | `white/8%` / `white/14%` | `zinc-950/8%` / `zinc-950/14%` | Architectural hairlines |
| `--text-primary` / `--text-secondary` | `#fafafa` / `#a1a1aa` | `#09090b` / `#52525b` | Typography hierarchy |
| `--cta-bg` / `--cta-text` | `#ffffff` / `#050507` | `#09090b` / `#ffffff` | Spline high-contrast primary pill CTAs |
| `--accent-primary` | `#3b82f6` | `#2563eb` | CAD selection frame, active focus |
| `--accent-cyan` / `--accent-secondary` | `#38bdf8` / `#f59e0b` | `#0284c7` / `#d97706` | Kestrel bezier cables & overcommit markers |
| `--spotlight-color` / `--dot-color` | `white/8%` / `white/12%` | `blue-600/8%` / `zinc-950/11%` | Cursor spotlight & dot grid |

### Key CSS Utility Classes
- `.nimbus-dot-grid` — `24px × 24px` radial dot matrix for Hero & Kestrel node-wiring canvas.
- `.nimbus-hero-vignette` — radial mask fading dots cleanly into the void.
- `.nimbus-spotlight-card` — cursor-tracking radial spotlight border/glow using `--mouse-x` & `--mouse-y` (driven by `useSpotlightPointer()` with zero React re-renders).
- `.nimbus-edge-blur-top` / `.nimbus-edge-blur-bottom` — Skiper 41 progressive blur edge masks (`backdrop-filter: blur(10px)` + linear gradient `mask-image`).
- `.nimbus-perspective` / `.nimbus-preserve-3d` — 3D stage perspective (`1200px`).
- `.nimbus-cad-frame` — Spline `1px solid var(--accent-primary)` bounding selection box around headline text.
- `.nimbus-beam-flow` / `.nimbus-scanline-sweep` — animated SVG cable flow & placement scan highlight (disabled under `prefers-reduced-motion: reduce`).

---

## 3. Motion Choreography Primitives (`frontend/src/styles/motion.ts`)

All primitives remain backward-compatible with existing exports and run inside `<MotionConfig reducedMotion="user">`:

| Symbol | Purpose |
| :--- | :--- |
| `BLUR_REVEAL_VARIANTS` & `getBlurRevealVariants(reduced)` | Skiper/Spline `blur(12px), y:14, opacity:0` → `blur(0px), y:0, opacity:1` reveal |
| `ISLAND_MORPH_SPRING` | Dynamic Island pill morph (`stiffness: 380, damping: 30, mass: 0.85`) |
| `DOCK_MAGNIFY_SPRING` | Aceternity FloatingDock cursor-proximity magnification (`mass: 0.1, stiffness: 150, damping: 12`) |
| `CARD_3D_TILT_SPRING` | 3D perspective tilt spring (`stiffness: 260, damping: 24, mass: 0.6`) |
| `ACCORDION_SLICE_TRANSITION` | Skiper horizontal host slice expansion (`stiffness: 280, damping: 28`) |
| `KINETIC_CHAR_STAGGER` | `.container`, `.char`, and `.getCenterOutDelay(index, total)` for center-out character rolls (`skiper58`) |
| `useSpotlightPointer(opts?)` | Returns `{ ref, rotateX, rotateY, handleMouseMove, handleMouseLeave }` updating `--mouse-x`/`--mouse-y` + 3D tilt angles |
| `LAYOUT_IDS` | Adds `ISLAND_PILL`, `DOCK_ACTIVE_DOT`, `HOST_ACCORDION_SLICE`, `HERO_TAB_PILL` alongside existing IDs |
| `vmFlightLayoutId(id)` / `consolidationVmLayoutId(id)` | Shared `layoutId` continuity for cross-host VM flight & green consolidation |
| `useRollingNumber(target, opts?)` | Reduced-motion-safe numeric counter hook |

---

## 4. Continuous Flowing Page Architecture

Instead of 7 isolated tabs or rigid full-screen tab walls, the app renders a **single continuous vertical flow** divided into **5 spatial chapters** connected by hairlines, animated cables, and sticky floating chrome:

### Chrome: Floating Top Bar + Morphing `StatusIsland` + Bottom `FloatingDock`

1. **Top Minimal Floating Chrome (`TopFlowRibbon.tsx`)**:
   - **Left:** `NimbusLab` monogram + live telemetry pulse dot (`CLUSTER_PULSE_TRANSITION`) + subtle `health-badge`.
   - **Center — Morphing `StatusIsland` (`ISLAND_MORPH_SPRING`, `layoutId={LAYOUT_IDS.ISLAND_PILL}`):**
     - Resting compact pill: `● LIVE · {policy} · {runningVms} VMs` (`header-active-policy`).
     - Morphs wider on placement, migration, policy toggle, or status notice (`status-notice-banner`) or Exam Lock (`sidebar-exam-mode-badge`), then settles cleanly.
   - **Right Compact Floating Controls:**
     - Persona Switcher (`persona-switcher`, `custom-tenant-input`, `custom-tenant-apply`, `active-persona-badge`)
     - Theme Toggle (`theme-toggle-btn`: Obsidian Void ↔ Recent Gallery)
     - Command Palette (`cmd-palette-trigger`: `⌘K`)
     - Sync (`global-refresh-btn`)
     - Primary Pill CTA (`open-create-vm-btn`: `+ Launch VM`, styled with `--cta-bg` / `--cta-text`)

2. **Bottom-Centered Cursor-Magnifying `FloatingDock` (`FloatingDock.tsx` or inside `TopFlowRibbon.tsx`)**:
   - Uses `useMotionValue(Infinity)` (`mouseX`) + `useTransform` + `useSpring(..., DOCK_MAGNIFY_SPRING)` so icons smoothly scale up (`40px -> 60px`) as the cursor glides across the dock, with floating pill labels above hovered items.
   - Houses unique navigation anchors that smooth-scroll to each chapter (`scrollIntoView({ behavior: 'smooth', block: 'start' })`) and switch sub-lenses cleanly:
     - `stage-pill-workload` / `nav-tab-abes` → `#stage-workload` (Node-Wiring Studio & ABES Guardrails)
     - `stage-pill-observatory` / `nav-tab-dashboard` → `#stage-observatory` (3D Cluster Rack)
     - `nav-tab-heatmap` → `#stage-observatory` (switches Stage 2 lens to `heatmap-view`)
     - `stage-pill-fleet` / `nav-tab-vms` → `#stage-fleet` (Live Fleet & Cross-Host Flight)
     - `nav-tab-autoscale` → `#stage-fleet` (Auto-Scaling Hysteresis)
     - `stage-pill-economics` / `nav-tab-consolidation` → `#stage-economics` (Green Consolidation)
     - `nav-tab-billing` → `#stage-economics` (Forensic Billing & Event Stream)

---

### Chapter 0: Spline Hero + Interactive 3D Cluster Viewport (`#hero-stage`)
- **Canvas:** Pure `--bg-void` with `.nimbus-dot-grid` + `.nimbus-hero-vignette`.
- **Headline:** Kinetic center-out eyebrow (`KINETIC_CHAR_STAGGER`) + Spline CAD selection frame headline:
  `Orchestrate` `<span className="nimbus-cad-frame">Virtual Machines</span>` `in real time`
  with 4 crisp `6px × 6px` square corner anchor handles and floating selection dimension tag (`4 hosts · 96 vCPU · 128 GB`).
- **Pill CTAs:** `"Start Wiring Workload →"` (scrolls to `#stage-workload`) + `"Inspect 3D Cluster"` (scrolls to `#stage-observatory`).
- **Peeking 3D Viewport (`HeroCluster3D.tsx`):**
  - Interactive `<canvas>` dotted 3D cluster globe/constellation responding to pointer parallax.
  - Overlapping CSS 3D isometric 4-host blade stack (`.nimbus-perspective` + `.nimbus-preserve-3d`) showing live CPU/RAM density and floating overlay pills (`3D Rack | Policy | Guardrails`).

---

### Chapter 1 (`#stage-workload`): Kestrel Node-Wiring Provisioner + ABES Guardrails
- **Canvas:** `.nimbus-dot-grid` open flow workspace.
- **Kestrel Interactive Node Graph (`Stage1WorkloadStudio.tsx`):**
  - Three modular floating `.nimbus-spotlight-card` input nodes on the left:
    1. **Plain-English AI Sizer Node** (`studio-sizer-prompt`, quick lab preset pills, `vCPU`/`RAM`/`₹/hr` live recommendation).
    2. **Spec & OS Node** (`studio-vm-name`, `studio-vm-tenant`, `studio-vm-vcpu`, `studio-vm-ram`, `studio-vm-os`).
    3. **ABES Quota & Exam Guardrail Node** (live quota headroom bar + exam-lock indicator).
  - **Animated SVG Bezier Cables (`SVG_PATH_DRAW` + `.nimbus-beam-flow`):** Amber, cyan, and cobalt cables connect node output ports into a central **`Placement Router Hub`**.
  - **Router Hub Output:** Evaluates `Best-Fit` / `First-Fit` capacity live and illuminates the predicted target host (`host-01..04`) *before* clicking **`Deploy & Trace Placement`** (`studio-deploy-btn`), which dispatches `POST /api/vms`, updates `StatusIsland`, and smoothly scrolls to `#stage-observatory`!
  - Preserves `studio-*` test IDs (zero collision with `CreateVmModal`'s `create-vm-*` / `sizer-*` IDs) + `studio-rejection-banner`.
- **ABES Guardrails & Batch Quotas (`AbesLabPanel.tsx`, `data-testid="abes-lab-view"`):**
  - Sleek hairline section directly below/beside the node graph (`exam-mode-status-badge`, `exam-mode-toggle`, `exam-mode-allowed-tenant`, `abes-quotas-table`, `abes-quota-form`).

---

### Chapter 2 (`#stage-observatory`): 3D Tilt Host Blades + Skiper Accordion + 24-Slot Matrix
- **Lens Bar:** Minimal pill switcher (`Spatial Rack` `LAYOUT_IDS.STAGE2_LENS_PILL` vs `24-Slot Matrix`) + Admin `Best-Fit` / `First-Fit` policy toggle (`policy-toggle-best-fit`, `policy-toggle-first-fit`, `policy-readonly-badge`).
- **KPI Strip:** Typographic negative-space numbers (no heavy boxes!) using `useRollingNumber` (`kpi-cluster-vcpu`, `kpi-cluster-ram`).
- **3D Tilt Host Blades (`HostDashboard.tsx`, `data-testid="host-dashboard-view"`):**
  - `host-card-host-01..04` built with `.nimbus-spotlight-card` + `useSpotlightPointer()` (`rotateX`/`rotateY` 3D tilt + radial cursor glow), `PLACEMENT_SCAN_VARIANTS` + `.nimbus-scanline-sweep` on newly placed VMs, dual-zone 16C/24vCPU & 1.0x RAM `SPRING_GAUGE` bars, and `vmFlightLayoutId(vm.id)` VM pills (`host-vm-pill-${id}`, `data-vm-name`).
  - **Skiper Horizontal Expanding Host Slices (`ACCORDION_SLICE_TRANSITION`):** Interactive strip where selecting a host blade expands its detailed VM & overcommit breakdown smoothly horizontally.
- **24-Slot Overcommit Matrix (`HeatmapView.tsx`, `data-testid="heatmap-view"`):**
  - Rendered when Stage 2 lens is `'heatmap'` (triggered via `nav-tab-heatmap`, lens toggle, or `CommandPalette` `'heatmap'`), preserving exact `heatmap-vm-block` and `heatmap-redacted-block` counts without duplicate DOM elements.

---

### Chapter 3 (`#stage-fleet`): Spatial Cross-Host Flight Strip + Borderless Fleet + SVG Hysteresis Band
- **Live Fleet & Cross-Host Flight (`VmFleetTable.tsx`, `data-testid="vm-fleet-view"`):**
  - Borderless hairline table (`.nimbus-well` header, crisp row dividers) + Spatial Cross-Host Flight Strip (`vmFlightLayoutId(vm.id)`, `SPRING_FLIGHT`, animated SVG flight arc).
  - Preserves `vm-filter-*`, `vm-status-*`, `vm-stop-*`, `vm-start-*`, `vm-terminate-*`, and Admin-only `vm-migrate-select-*` / `vm-migrate-btn-*` (omitted from DOM for non-admins).
- **Auto-Scaling Elasticity (`AutoscaleView.tsx`, `data-testid="autoscale-view"`):**
  - Flows cleanly below Fleet (or via sub-lens), featuring the interactive SVG Hysteresis Band Chart (`scaleInThreshold`, `targetCpuPct`, `scaleOutThreshold`, `SPRING_GAUGE` animated needle) and replica tiles (`asg-create-btn`, `asg-card-*`, `asg-replicas-*`, `asg-spike-btn-*`, `asg-load-slider-*`, `asg-evaluate-btn-*`).

---

### Chapter 4 (`#stage-economics`): Green Consolidation + Forensic Billing Timeline
- **Green Consolidation Packing (`ConsolidationEnergyView.tsx`):**
  - `consolidation-admin-only` for tenants; `consolidation-view` for admins.
  - Before/After 4-host visual packing (`consolidationVmLayoutId(vm.id)` + `SPRING_FLIGHT`), dimming vacated hosts to `STANDBY (0W)` with `useRollingNumber` watt, `₹`, and `CO₂` counters.
- **Forensic Metering & Billing (`BillingAuditView.tsx`, `data-testid="billing-audit-view"`):**
  - Proportional `RUNNING` vs `STOPPED`/`TERMINATED` execution interval timeline per VM + `billing-as-of-input` time-travel + `billing-rejection-*` + hairline `event-log-table`.

---

## 5. Builder Ownership & E2E Safety Rules

1. **Zero File Collisions:**
   - `@flow-shell`: `App.tsx`, `TopFlowRibbon.tsx`, `FloatingDock.tsx` (or inside `TopFlowRibbon.tsx`), `HeroCluster3D.tsx`, `CommandPalette.tsx`, `RejectionBanner.tsx`
   - `@stage-provision-cluster`: `Stage1WorkloadStudio.tsx`, `AbesLabPanel.tsx`, `CreateVmModal.tsx`, `HostDashboard.tsx`, `HeatmapView.tsx`
   - `@stage-fleet-economics`: `VmFleetTable.tsx`, `AutoscaleView.tsx`, `ConsolidationEnergyView.tsx`, `BillingAuditView.tsx`
2. **E2E & Reduced Motion Invariants:**
   - Every section on the continuous flow canvas MUST use `initial="initial" animate="animate"` (NOT `whileInView` with `opacity: 0`!) so all test-checked views resolve immediately to `opacity === 1` under `emulateMedia({ reducedMotion: 'reduce' })`.
   - Never mount duplicate `data-testid`s simultaneously (especially Stage 1 `studio-*` vs `CreateVmModal` `create-vm-*`/`sizer-*`, and `FloatingDock` vs `TopFlowRibbon` `nav-tab-*` / `stage-pill-*`).
   - Preserve all 17 API endpoints and `X-Role` / `X-Tenant-Id` headers in `frontend/src/api/client.ts`.
