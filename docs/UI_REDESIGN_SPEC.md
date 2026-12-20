# NimbusLab Mini IaaS Console — UI, Theme & Motion Redesign Specification

> **Status:** Authoritative Design Contract for Parallel Frontend Builders  
> **Stack:** React 19 + TypeScript (strict) + Vite 6 + Tailwind CSS v4 + `motion/react` v12 + `lucide-react`  
> **Owned Foundation Files:**
> - [`frontend/index.html`](../frontend/index.html)
> - [`frontend/src/styles/index.css`](../frontend/src/styles/index.css)
> - [`frontend/src/styles/motion.ts`](../frontend/src/styles/motion.ts)

---

## 1. Architectural Shift: 7 Static Sidebar Boxes → 4-Stage Continuous IaaS Flow

The redesigned NimbusLab console replaces the rigid 7-tab sidebar layout with a **guided, continuous 4-stage cloud lifecycle journey**:

```
┌──────────────────────────────────────────────────────────────────────────────┐
│  TOP SPATIAL FLOW RIBBON                                                     │
│  [NimbusLab ● LIVE]  ──(1) Workload──▶──(2) Observatory──▶──(3) Fleet──▶──(4) Green──  │
│  [Persona Switcher] [Exam Badge] [Policy Pill] [Provision VM] [Theme] [⌘K] [Sync] │
└──────────────────────────────────────────────────────────────────────────────┘
                                       │
                                       ▼
┌──────────────────────────────────────────────────────────────────────────────┐
│  STAGE CANVAS (AnimatePresence mode="wait" with directional slide)           │
│  - Persistent Global RejectionBanner (REJECTION_SHAKE)                       │
│  - Persistent Status Notice Banner                                           │
│  - Active Stage Content + Sub-Lens Switcher                                  │
│  - Contextual Handoff Footer: "← Previous Stage" | "Continue to Stage N →"   │
└──────────────────────────────────────────────────────────────────────────────┘
```

### Stage Definitions & IDs

```ts
export type FlowStageId = 'workload' | 'observatory' | 'fleet' | 'economics';

export type NavTabId =
  | 'dashboard'
  | 'vms'
  | 'billing'
  | 'heatmap'
  | 'consolidation'
  | 'autoscale'
  | 'abes';
```

| Stage # | `FlowStageId` | Title | Core Narrative & Modules | Sub-Lenses (`NavTabId`) |
| :---: | :--- | :--- | :--- | :--- |
| **1** | `'workload'` | **Workload Studio & Request** | Card-free plain-English AI Lab Sizer + live spec overrides + direct deploy + Persona & ABES Exam/Quota guardrails | `'abes'` (Guardrails & Batch Quotas) + Inline Studio |
| **2** | `'observatory'` | **Cluster Observatory & Placement** | Live 4-host spatial rack (`host-01`..`host-04`), Best-Fit vs First-Fit animated placement scan beam, 1.5x CPU / 1.0x RAM gauges, and 24-slot Utilization Heatmap matrix | `'dashboard'` (Spatial Rack) / `'heatmap'` (Overcommit Matrix) |
| **3** | `'fleet'` | **Live Fleet, Migration & Elasticity** | VM lifecycle controls (`Start`, `Stop`, `Migrate`, `Terminate`), shared `layoutId` cross-host flight arc, and Auto-Scaling SVG hysteresis band visualizer | `'vms'` (VM Fleet) / `'autoscale'` (Elasticity) |
| **4** | `'economics'` | **Green Economics & Forensic Billing** | Admin Green Consolidation packing choreography (before/after host watts & standby power-down) + Event-Log `RUNNING` interval timeline & `₹` billing audit | `'consolidation'` (Green Packing) / `'billing'` (Metering & Audit) |

### Legacy Tab → Stage Mapping (For Command Palette & Deep Links)

```ts
export const STAGE_ORDER: FlowStageId[] = [
  'workload',
  'observatory',
  'fleet',
  'economics',
];

export const TAB_TO_STAGE: Record<NavTabId, FlowStageId> = {
  abes: 'workload',
  dashboard: 'observatory',
  heatmap: 'observatory',
  vms: 'fleet',
  autoscale: 'fleet',
  consolidation: 'economics',
  billing: 'economics',
};
```

---

## 2. Visual Theme System (`frontend/src/styles/index.css`)

NimbusLab supports two bespoke, high-contrast telemetry themes with zero-FOUC initialization in `frontend/index.html` via `localStorage.getItem('nimbuslab-theme')` (`'dark'` default, or `'light'`).

- **Dark Mode — `"Obsidian Telemetry"`** (`html.dark`, `[data-theme="dark"]`)
- **Light Mode — `"Daylight Observatory"`** (`html.light`, `[data-theme="light"]`)

### Typography Tokens
- **Display / Stage Titles / KPI Figures:** `font-display` → `'Space Grotesk'`
- **Body / Controls / Tables:** `font-sans` → `'Inter'`
- **Telemetry Metrics / Host IDs / Rates / Timestamps:** `font-mono` → `'JetBrains Mono'` + `.tabular-nums`

### Semantic CSS Variables

| Variable | Obsidian Telemetry (Dark) | Daylight Observatory (Light) | Purpose |
| :--- | :--- | :--- | :--- |
| `--bg-canvas` | `#050811` | `#f3f6fb` | App background & grid canvas |
| `--bg-surface` | `#0b1120` | `#ffffff` | Primary stage cards & panels |
| `--bg-surface-elevated` | `#111a2e` | `#f8fafd` | Host blades, active drawers, modals |
| `--bg-surface-muted` | `#070c18` | `#ebf0f7` | Recessed metric wells & table headers |
| `--bg-glass` | `rgba(11, 17, 32, 0.78)` | `rgba(255, 255, 255, 0.86)` | Top Spatial Flow Ribbon & sticky bars |
| `--bg-input` | `rgba(7, 12, 24, 0.9)` | `#ffffff` | Inputs & selects |
| `--border-subtle` | `rgba(148, 163, 184, 0.14)` | `rgba(15, 23, 42, 0.09)` | Default panel dividers |
| `--border-default` | `rgba(148, 163, 184, 0.24)` | `rgba(15, 23, 42, 0.16)` | Interactive borders & inputs |
| `--border-strong` | `rgba(56, 189, 248, 0.45)` | `rgba(2, 132, 199, 0.45)` | Selected host / active pill border |
| `--text-primary` | `#f1f5f9` | `#0f172a` | Headings, active labels, KPI values |
| `--text-secondary` | `#94a3b8` | `#475569` | Descriptions, column headers |
| `--text-muted` | `#64748b` | `#64748b` | Captions, hints, inactive steps |
| `--accent-primary` | `#38bdf8` | `#0284c7` | Primary telemetry cyan/sky accent |
| `--accent-primary-strong` | `#0ea5e9` | `#0369a1` | Primary CTA hover / active fill |
| `--accent-primary-contrast` | `#03101f` | `#ffffff` | Text on primary CTA fill |
| `--accent-primary-soft` | `rgba(56, 189, 248, 0.14)` | `rgba(2, 132, 199, 0.11)` | Active pill tint |
| `--accent-secondary` | `#818cf8` | `#4f46e5` | Live migration arcs, AI Sizer, flow beams |
| `--accent-secondary-soft` | `rgba(129, 140, 248, 0.16)` | `rgba(79, 70, 229, 0.10)` | AI Sizer & migration highlight tint |
| `--status-ok` / `--status-ok-text` | `#10b981` / `#6ee7b7` | `#059669` / `#065f46` | Running VMs, healthy placement, success |
| `--status-warn` / `--status-warn-text` | `#f59e0b` / `#fcd34d` | `#d97706` / `#92400e` | Overcommit zone, Admin lock, Exam lock |
| `--status-danger` / `--status-danger-text` | `#f43f5e` / `#fda4af` | `#e11d48` / `#9f1239` | Rejections, capacity ceiling, critical heat |
| `--status-eco` / `--status-eco-text` | `#22c55e` / `#86efac` | `#16a34a` / `#166534` | Standby savings, CO₂ & ₹ reduction |
| `--shadow-card` / `--shadow-glow` | Deep obsidian + cyan glow | Crisp layered elevation | Surface depth & active telemetry aura |

### Theme Toggle Contract
Builders implementing the theme toggle button (`data-testid="theme-toggle-btn"`) MUST update both `document.documentElement` and `localStorage`:
```ts
export type ThemeMode = 'dark' | 'light';

export function applyTheme(theme: ThemeMode): void {
  const root = document.documentElement;
  root.classList.remove('dark', 'light');
  root.classList.add(theme);
  root.setAttribute('data-theme', theme);
  root.style.colorScheme = theme;
  localStorage.setItem('nimbuslab-theme', theme);
}
```

### Reusable CSS Classes (`index.css`)
- **Surface containers:** `.nimbus-panel`, `.nimbus-panel-elevated`, `.nimbus-panel-glass`, `.nimbus-well`, `.nimbus-input`
- **Ambient backdrops:** `.nimbus-grid-backdrop` (on app shell wrapper) + `<div className="nimbus-aura-layer" aria-hidden="true" />`
- **Motion CSS helpers:** `.nimbus-beam-flow` (animated SVG `stroke-dashoffset` for flow connectors & migration arcs), `.nimbus-scanline-sweep` (horizontal scan sweep overlay for Stage 2 placement scan)

---

## 3. Motion Choreography Primitives (`frontend/src/styles/motion.ts`)

All application motion MUST live inside `<MotionConfig reducedMotion="user">` at the root of `App.tsx`.

### Exported Constants & Hooks

| Export | Type | Purpose |
| :--- | :--- | :--- |
| `EASE_SWIFT` | `[0.16, 1, 0.3, 1]` | Snappy deceleration curve for UI panels |
| `EASE_TELEMETRY` | `[0.22, 1, 0.36, 1]` | Exit & connector sweep curve |
| `SPRING_TACTILE` | `Transition` | Buttons, chips, modals (`stiffness: 420, damping: 32, mass: 0.8`) |
| `SPRING_LAYOUT` | `Transition` | Shared `layoutId` pills & tabs (`stiffness: 320, damping: 30`) |
| `SPRING_FLIGHT` | `Transition` | Cross-host VM `layoutId` flights & consolidation packing (`stiffness: 260, damping: 26, mass: 0.9`) |
| `SPRING_GAUGE` | `Transition` | CPU/RAM bars, watt meters, hysteresis threshold needle (`stiffness: 180, damping: 24, mass: 1`) |
| `LAYOUT_IDS` | `const` object | Centralized `layoutId` keys (see below) |
| `vmFlightLayoutId(vmId)` | `(id: string) => string` | Returns `` `vm-flight-${vmId}` `` for cross-host VM pill continuity |
| `consolidationVmLayoutId(vmId)` | `(id: string) => string` | Returns `` `consolidation-vm-${vmId}` `` for Stage 4 before/after packing |
| `STAGE_DIRECTION_VARIANTS` | `Variants` | Directional slide (`custom={direction}` where `1` = forward, `-1` = back, `0` = refresh) |
| `VIEW_TRANSITION` | `Variants` | Generic fade/slide (backward-compatible) |
| `STAGE_STAGGER` | `Variants` | Stagger container for stage sections (`staggerChildren: 0.055`) |
| `STAGGER_CONTAINER` / `STAGGER_ITEM` | `Variants` | Grid/list stagger choreography |
| `TELEMETRY_CARD_VARIANTS` | `Variants` | Card entrance with subtle scale (`0.985 -> 1`) |
| `CARD_INTERACTION` | spreadable props | `{ whileHover: { y: -2 }, whileTap: { scale: 0.988 } }` |
| `BUTTON_INTERACTION` | spreadable props | `{ whileHover: { y: -1 }, whileTap: { scale: 0.97 } }` |
| `SVG_PATH_DRAW` | `Variants` | `pathLength: 0 -> 1` for Top Flow Ribbon beams, migration arcs & hysteresis chart |
| `PLACEMENT_SCAN_VARIANTS` | `Variants` | Host blade states: `'idle' \| 'scanning' \| 'selected' \| 'rejected'` |
| `CLUSTER_PULSE_TRANSITION` | `Transition` | Live telemetry dot breathing pulse |
| `REJECTION_SHAKE` | motion target | Horizontal shake keyframes (`x: [0, -6, 6, -4, 4, 0]`) |
| `REJECTION_BANNER_VARIANTS` | `Variants` | Complete banner entrance + shake + exit |
| `NOTICE_BANNER_VARIANTS` | `Variants` | Status notice slide-in/out |
| `MODAL_OVERLAY_VARIANTS` / `MODAL_CARD_VARIANTS` | `Variants` | Modal backdrop & card springs |
| `useRollingNumber(target, opts?)` | React hook | Smooth animated numeric counter (`duration?: number`, `decimals?: number`); snaps instantly when `useReducedMotion()` is true |

### `LAYOUT_IDS` Registry
- `FLOW_STAGE_PILL`: `'nimbus-flow-stage-pill'` (Top Spatial Flow Ribbon active stage indicator)
- `POLICY_ACTIVE_PILL`: `'policy-active-pill'` (Best-Fit / First-Fit toggle pill)
- `PERSONA_PILL`: `'nimbus-persona-pill'`
- `STAGE1_MODE_PILL`: `'stage1-mode-pill'`
- `STAGE2_LENS_PILL`: `'stage2-lens-pill'`
- `STAGE3_SECTION_PILL`: `'stage3-section-pill'`
- `STAGE4_SECTION_PILL`: `'stage4-section-pill'`

### Reduced Motion Compliance
- Never hide stage containers with `whileInView` or infinite opacity keyframes.
- All stage wrappers use `initial="initial" animate="animate" exit="exit"` on `STAGE_DIRECTION_VARIANTS` inside `<MotionConfig reducedMotion="user">`, guaranteeing `opacity === 1` immediately when `prefers-reduced-motion: reduce` is active.

---

## 4. Parallel Builder Ownership & Component Contracts

To allow three frontend builders to implement all views in parallel without file collisions, each component owns a clean, typed contract:

### Shared Shell Contracts (Builder A: Shell, Navigation, Modals & `App.tsx`)

#### `TopFlowRibbon` (`frontend/src/components/TopFlowRibbon.tsx`)
Replaces `SidebarNav` as the unified top spatial navigation bar (with responsive mobile drawer/stacking).
```ts
export interface TopFlowRibbonProps {
  activeStage: FlowStageId;
  activeSubTab: NavTabId;
  onSelectStage: (stage: FlowStageId) => void;
  onSelectSubTab: (tab: NavTabId) => void;
  persona: PersonaState;
  onChangePersona: (persona: PersonaState) => void;
  activePolicy: PlacementPolicy;
  health: HealthDto | null;
  loading: boolean;
  onRefresh: () => void;
  onOpenCreateVm: () => void;
  onOpenCommandPalette: () => void;
  examModeEnabled: boolean;
  examModeAllowedTenant: string;
  theme: ThemeMode;
  onToggleTheme: () => void;
  /** Live telemetry badges for ribbon step indicators */
  clusterSummary: {
    runningVms: number;
    usedVcpu: number;
    totalVcpu: number;
    activeHosts: number;
  };
}
```
- **Visual Design:**
  - Renders the 4 stages left-to-right connected by animated **SVG connector beams** (`.nimbus-beam-flow` when active/completed, `SVG_PATH_DRAW` on mount) and a live cluster pulse dot (`CLUSTER_PULSE_TRANSITION`).
  - Active stage pill uses `layoutId={LAYOUT_IDS.FLOW_STAGE_PILL}` with `SPRING_LAYOUT`.
  - Preserves all shell controls & test IDs:
    - `data-testid="open-create-vm-btn"`
    - `data-testid="cmd-palette-trigger"`
    - `data-testid="persona-switcher"` (`aria-label="Switch persona or tenant"`)
    - `data-testid="custom-tenant-input"` / `data-testid="custom-tenant-apply"`
    - `data-testid="active-persona-badge"`
    - `data-testid="header-active-policy"`
    - `data-testid="health-badge"`
    - `data-testid="global-refresh-btn"`
    - `data-testid="sidebar-exam-mode-badge"` (shown when `examModeEnabled`)
    - `data-testid="theme-toggle-btn"` (Dark `"Obsidian Telemetry"` ↔ Light `"Daylight Observatory"`)
    - Stage pills: `data-testid="stage-pill-workload"`, `stage-pill-observatory`, `stage-pill-fleet`, `stage-pill-economics`
    - Quick sub-lens anchors preserving `data-testid="nav-tab-{dashboard,vms,billing,heatmap,consolidation,autoscale,abes}"` so both E2E flows and Command Palette jumps work seamlessly.

#### `StageHandoffFooter` (can live in `TopFlowRibbon.tsx` or `StageHandoffFooter.tsx`)
```ts
export interface StageHandoffFooterProps {
  currentStage: FlowStageId;
  onNavigateStage: (stage: FlowStageId) => void;
  contextHint?: string; // e.g. "Placed e2e-alpha-1 on host-01 via best-fit"
}
```
- Renders `"← Back to <Prev>"` (`data-testid="stage-prev-btn"`) and `"Continue to <Next> →"` (`data-testid="stage-next-btn"`), turning the 4 stages into a connected, guided story.

---

### Stage 1 & Modals (Builder A or B)

#### Stage 1: Workload Studio & Guardrails (`Stage1WorkloadView` or `AbesLabPanel` + `WorkloadStudioPanel`)
- **Card-Free Plain-English Lab Sizer:**
  - Directly embedded on the Stage 1 canvas (no modal required to explore).
  - Plain-English prompt input (`data-testid="studio-sizer-prompt"`) + preset workload chips (e.g., `"30-student Docker OS Lab"`, `"ML Notebook Lab"`, `"Exam Lockdown Pod"`), calling `nimbusApi.recommendSizer(prompt)`.
  - Animated sizing blueprint readout (`vCPU`, `RAM GB`, `OS Image`, `Estimated ₹/hr`, confidence badge) + instant `"Deploy to Cluster"` (`POST /api/vms`).
  - **Strict `data-testid` rule:** Stage 1's inline studio MUST use `studio-*` test IDs (`studio-sizer-prompt`, `studio-vm-name`, etc.) so they **never** collide with `CreateVmModal`'s `create-vm-*` / `sizer-*` test IDs when `CreateVmModal` is opened via `open-create-vm-btn`!
- **Persona & ABES Exam/Quota Guardrails:**
  - Integrates `AbesLabPanel` (`data-testid="abes-lab-view"`) inside Stage 1 so batch quotas (`abes-quotas-table`), `exam-mode-status-badge`, `exam-mode-toggle`, `exam-mode-allowed-tenant`, and `abes-quota-form` sit cleanly beside workload sizing.
  - Shows live quota headroom bar for the active tenant before provisioning.

#### `CreateVmModal` & `CommandPalette` & `RejectionBanner`
- Keep all existing `data-testid`s intact (`create-vm-modal`, `create-mode-sizer`, `sizer-prompt-input`, `sizer-analyze-btn`, `sizer-recommendation-card`, `sizer-apply-btn`, `create-vm-form`, `create-vm-name`, `create-vm-tenant`, `create-vm-vcpu`, `create-vm-ram`, `create-vm-os`, `create-vm-submit`, `create-vm-close`, `create-vm-rejection-banner`, `create-vm-rejection-code`, `create-vm-rejection-reason`).
- Upgrade styling to semantic CSS tokens (`nimbus-panel-elevated`, `nimbus-input`, `var(--accent-primary)`, `var(--status-danger)`) so modals look crisp in both Dark and Light modes.
- `CommandPalette` lists both the **4 Stages** (`stage:workload`, `stage:observatory`, `stage:fleet`, `stage:economics`) and the **7 Sub-Views** (`heatmap`, `vms`, `billing`, etc.) so pressing `Ctrl/Cmd+K`, typing `'heatmap'`, and hitting `Enter` jumps straight to Stage 2 (`observatory`) with the Heatmap lens active!

---

### Stage 2: Cluster Observatory & Placement (Builder B)

#### `HostDashboard` + `HeatmapView` (unified in Stage 2: Cluster Observatory)
```ts
export interface Stage2ObservatoryProps {
  config: ClusterConfigDto | null;
  hosts: HostDto[];
  persona: PersonaState;
  policyLoading: boolean;
  onChangePolicy: (policy: PlacementPolicy) => void;
  onOpenCreateVm: () => void;
  /** Newly placed VM ID for placement scan spotlight */
  recentPlacement?: { vmId: string; hostId: string; policy: PlacementPolicy } | null;
  /** Controlled lens: 'rack' (HostDashboard) | 'heatmap' (HeatmapView) | 'split' */
  activeLens: 'rack' | 'heatmap';
  onChangeLens: (lens: 'rack' | 'heatmap') => void;
}
```
- **Visual & Motion Requirements:**
  - **KPI Strip** with `useRollingNumber` counters (`data-testid="kpi-cluster-vcpu"` formatted `{used} / {total}` and `data-testid="kpi-cluster-ram"` formatted `{used} / {total} GB`).
  - **Placement Policy Lab** (`policy-toggle-best-fit`, `policy-toggle-first-fit`, `policy-readonly-badge`) with `layoutId={LAYOUT_IDS.POLICY_ACTIVE_PILL}`.
  - **Animated Placement Scan:** When `recentPlacement` changes or user clicks a `"Simulate Placement Scan"` trigger, apply `PLACEMENT_SCAN_VARIANTS` (`scanning` → `selected` / `rejected`) sequentially across `host-01`..`host-04` with `.nimbus-scanline-sweep`.
  - **4-Host Spatial Rack** (`host-card-host-01`..`host-04`):
    - Exact test IDs preserved: `host-${hostId}-vcpu-usage` (`{used} / {virtual}`), `host-${hostId}-ram-usage` (`{used} / {virtual} GB`), `host-vm-pill-${vm.id}` with `data-vm-name={vm.name}` and `layoutId={vmFlightLayoutId(vm.id)}`.
    - Dual-zone CPU bar: Physical (`0..16` cores) vs Overcommit (`17..24` vCPU, amber marker) animated with `SPRING_GAUGE`.
  - **Utilization Heatmap (`HeatmapView`, `data-testid="heatmap-view"`):**
    - Shows 24 vCPU slots per host with physical/overcommit boundary, power watts, heat level badge, `data-testid="heatmap-vm-block"`, and `data-testid="heatmap-redacted-block"` for cross-tenant anonymization.
    - Note for E2E compatibility: When `activeLens === 'heatmap'` (or when `heatmap-view` is rendered), ensure `heatmap-vm-block` and `heatmap-redacted-block` counts match the tenant-scoped API response cleanly without duplicate hidden copies.

---

### Stage 3: Live Fleet, Migration & Elasticity (Builder C)

#### `VmFleetTable` + `AutoscaleView` (unified in Stage 3: Live Fleet & Elasticity)
- **VM Fleet & Cross-Host Live Migration (`VmFleetTable`, `data-testid="vm-fleet-view"`):**
  - Preserves status filters (`vm-filter-all`, `vm-filter-running`, `vm-filter-stopped`, `vm-filter-terminated`), row actions (`vm-stop-${id}`, `vm-start-${id}`, `vm-terminate-${id}`, `vm-status-${id}`), and Admin-only migration (`vm-migrate-select-${id}`, `vm-migrate-btn-${id}` omitted from DOM when `persona.role !== 'admin'`).
  - **Spatial Migration Flight Strip:** Above or integrated with the fleet table, show a mini 4-host rack bar using `layoutId={vmFlightLayoutId(vm.id)}` (`SPRING_FLIGHT`) and an animated SVG flight arc (`SVG_PATH_DRAW` + `.nimbus-beam-flow`) whenever a VM migrates between hosts.
- **Auto-Scaling Hysteresis Visualizer (`AutoscaleView`, `data-testid="autoscale-view"`):**
  - Preserves `asg-create-btn`, `asg-card-${id}`, `asg-replicas-${id}` (`{active} / {max}`), `asg-spike-btn-${id}`, Cool button, `asg-load-slider-${id}`, and `asg-evaluate-btn-${id}`.
  - **Interactive SVG Hysteresis Band Chart:** Visualizes `scaleInThreshold` (cool band), `targetCpuPct` (steady deadband), and `scaleOutThreshold` (spike band) with a live animated needle (`SPRING_GAUGE`) tracking `simulatedLoadPct` and replica nodes animating in/out with `STAGGER_ITEM`.

---

### Stage 4: Green Economics & Forensic Billing (Builder C)

#### `ConsolidationEnergyView` + `BillingAuditView` (unified in Stage 4: Green Economics & Billing)
- **Green Consolidation Packing Choreography (`ConsolidationEnergyView`):**
  - Admin guard (`data-testid="consolidation-admin-only"`) when `persona.role !== 'admin'`.
  - Admin view (`data-testid="consolidation-view"`):
    - Preserves `consolidation-plan-btn`, `consolidation-watts`, `consolidation-inr-saved`, `consolidation-co2`, `consolidation-apply-btn`, `consolidation-applied-banner`.
    - Adds **Before / After 4-Host Visual Packing Comparison** using `consolidationVmLayoutId(vmId)` (`SPRING_FLIGHT`) showing workloads packing onto fewer active hosts and vacated hosts dimming into `STANDBY` power-down state with `useRollingNumber` watt/₹/CO₂ savings counters.
- **Event-Log `RUNNING` Metering Timeline & `₹` Billing (`BillingAuditView`, `data-testid="billing-audit-view"`):**
  - Preserves `billing-tenant-locked`, `billing-tenant-select`, `billing-as-of-input`, `billing-refresh-btn`, `billing-total-inr`, `billing-rejection-banner`, `billing-rejection-code`, and `event-log-table`.
  - Adds a visual **Execution Interval Timeline** per VM rendering proportional `RUNNING` vs `STOPPED`/`TERMINATED` segments derived directly from `bill.vms[].intervals` (`startedAt`, `endedAt`, `isOngoing`, `durationHours`, `costInr`), making the event-log metering rule immediately legible.

---

## 5. E2E & Functional Contract Checklist

1. **Zero API Loss:** All 17 endpoints in `frontend/src/api/client.ts` remain wired with `X-Role` and `X-Tenant-Id` headers untouched.
2. **Initial Landing & E2E Flow Compatibility:**
   - Option A (Zero-rewrite E2E): Default `activeStage` to `'observatory'` (`activeSubTab = 'dashboard'`) OR update `frontend/tests/ui.e2e.spec.ts` if defaulting to `'workload'`. Note that keeping `nav-tab-*` buttons reachable in the Stage Sub-Lens bar + preserving all component `data-testid`s ensures existing Playwright selectors resolve cleanly.
3. **No Duplicate `data-testid`s:** Never render two visible/mounted elements with the same `data-testid` (especially Stage 1 inline studio vs `CreateVmModal`, and Stage 2 rack vs heatmap).
4. **Reduced Motion Safety:** Every stage panel and modal uses `<MotionConfig reducedMotion="user">` and resolves to `opacity: 1` immediately under `emulateMedia({ reducedMotion: 'reduce' })`.
