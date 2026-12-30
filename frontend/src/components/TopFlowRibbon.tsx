import {
  CheckCircle2,
  Command,
  Flame,
  Lock,
  LogOut,
  Moon,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sun,
  UserCheck,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useState } from 'react';
import type { HealthDto, PersonaState, PlacementPolicy } from '../api/client';
import {
  BUTTON_INTERACTION,
  CLUSTER_PULSE_TRANSITION,
  ISLAND_MORPH_SPRING,
  LAYOUT_IDS,
  SPRING_TACTILE,
} from '../styles/motion';

export type FlowStageId = 'workload' | 'observatory' | 'fleet' | 'economics';

export type NavTabId =
  | 'dashboard'
  | 'vms'
  | 'billing'
  | 'heatmap'
  | 'consolidation'
  | 'autoscale'
  | 'abes';

export type ThemeMode = 'dark' | 'light';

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

export const STAGE_DEFAULT_SUBTAB: Record<FlowStageId, NavTabId> = {
  workload: 'abes',
  observatory: 'dashboard',
  fleet: 'vms',
  economics: 'consolidation',
};

export const STAGE_META: Record<
  FlowStageId,
  { step: number; title: string; subtitle: string }
> = {
  workload: {
    step: 1,
    title: 'Workload Studio',
    subtitle: 'Node Wiring & ABES Guardrails',
  },
  observatory: {
    step: 2,
    title: 'Cluster Observatory',
    subtitle: '3D Host Blades & Heatmap',
  },
  fleet: {
    step: 3,
    title: 'Live Fleet & Elasticity',
    subtitle: 'Flight Strip & Auto-Scale',
  },
  economics: {
    step: 4,
    title: 'Green Economics & Billing',
    subtitle: 'Packing & Event Audit',
  },
};

export function applyTheme(theme: ThemeMode): void {
  const root = document.documentElement;
  root.classList.remove('dark', 'light');
  root.classList.add(theme);
  root.setAttribute('data-theme', theme);
  root.style.colorScheme = theme;
  try {
    localStorage.setItem('nimbuslab-theme', theme);
  } catch {
    // Ignore storage failures
  }
}

export function getInitialTheme(): ThemeMode {
  try {
    const saved = localStorage.getItem('nimbuslab-theme');
    if (saved === 'light' || saved === 'dark') {
      return saved;
    }
  } catch {
    // Ignore storage read errors
  }
  if (typeof document !== 'undefined' && document.documentElement.classList.contains('light')) {
    return 'light';
  }
  return 'dark';
}

export interface TopFlowRibbonProps {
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
  onSignOut?: () => void;
  statusNotice: string | null;
  onDismissNotice: () => void;
  clusterSummary: {
    runningVms: number;
    usedVcpu: number;
    totalVcpu: number;
    activeHosts: number;
  };
}

const PRESET_TENANTS = [
  { id: 'cs-3a', label: 'cs-3a (OS Lab)' },
  { id: 'cs-3b', label: 'cs-3b (DBMS Lab)' },
  { id: 'ai-ml-4a', label: 'ai-ml-4a (Deep Learning)' },
  { id: 'exam-cell', label: 'exam-cell (Practical Exam)' },
];

export function TopFlowRibbon({
  persona,
  onChangePersona,
  activePolicy,
  health,
  loading,
  onRefresh,
  onOpenCreateVm,
  onOpenCommandPalette,
  examModeEnabled,
  examModeAllowedTenant,
  theme,
  onToggleTheme,
  onSignOut,
  statusNotice,
  onDismissNotice,
  clusterSummary,
}: TopFlowRibbonProps) {
  const [customTenant, setCustomTenant] = useState('');
  const [islandExpanded, setIslandExpanded] = useState(false);

  const handleApplyCustomTenant = () => {
    const trimmed = customTenant.trim();
    if (!trimmed) return;
    onChangePersona({ role: 'tenant', tenantId: trimmed });
  };

  return (
    <>
      {/* Skiper 41 Progressive Top Edge Blur Mask */}
      <div
        aria-hidden="true"
        className="nimbus-edge-blur-top fixed inset-x-0 top-0 z-30 h-24"
      />

      <header className="fixed inset-x-0 top-0 z-40 px-2.5 pt-2 sm:px-5 sm:pt-2.5">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-1.5 sm:gap-2 xl:flex-nowrap">
          {/* Left: Minimal Brand Monogram + Live Pulse + Compact Health Badge */}
          <div className="nimbus-panel-glass order-1 flex h-9 shrink-0 items-center gap-2 rounded-full px-3 sm:h-11 sm:gap-2.5 sm:px-3.5">
            <div className="flex items-center gap-2">
              <div className="flex h-5 w-5 items-center justify-center rounded-full bg-[var(--cta-bg)] text-[var(--cta-text)] sm:h-6 sm:w-6">
                <Flame className="h-3 w-3 sm:h-3.5 sm:w-3.5" />
              </div>
              <span className="font-display text-xs font-bold tracking-tight text-[var(--text-primary)] sm:text-sm">
                NimbusLab
              </span>
            </div>

            {health && (
              <>
                <span className="hidden h-3.5 w-px bg-[var(--border-subtle)] xl:inline-block" />
                <span
                  data-testid="health-badge"
                  className="hidden whitespace-nowrap font-mono text-[11px] text-[var(--text-secondary)] xl:inline-flex"
                >
                  Problem {health.problem} · {health.roll_no} · {health.commit}
                </span>
              </>
            )}
          </div>

          {/* Center: Skiper Morphing Dynamic Island (StatusIsland) */}
          <div className="relative order-3 flex w-full justify-center lg:order-2 lg:w-auto lg:shrink-0">
            <motion.div
              layout
              layoutId={LAYOUT_IDS.ISLAND_PILL}
              transition={ISLAND_MORPH_SPRING}
              onClick={() => !statusNotice && setIslandExpanded((prev) => !prev)}
              className={`nimbus-dock-glass flex h-9 max-w-full cursor-pointer items-center justify-center rounded-full px-3 transition-colors sm:h-11 sm:px-3.5 ${
                statusNotice ? 'border-[var(--status-ok)]/55' : ''
              }`}
            >
              <div className="flex items-center justify-center gap-1.5 whitespace-nowrap text-xs sm:gap-2">
                <span className="inline-flex items-center gap-1.5 font-mono text-[10px] font-medium text-[var(--status-ok-text)] sm:text-[11px]">
                  <motion.span
                    animate={{ scale: [1, 1.35, 1], opacity: [0.65, 1, 0.65] }}
                    transition={CLUSTER_PULSE_TRANSITION}
                    className="h-1.5 w-1.5 rounded-full bg-[var(--status-ok)]"
                  />
                  LIVE
                </span>

                <span className="text-[var(--text-muted)]">·</span>

                <strong
                  data-testid="header-active-policy"
                  className="font-mono text-[10px] uppercase tracking-wider text-[var(--accent-cyan)] sm:text-[11px]"
                >
                  {activePolicy}
                </strong>

                <span className="text-[var(--text-muted)]">·</span>

                <span className="font-mono text-[10px] text-[var(--text-secondary)] tabular-nums sm:text-[11px]">
                  {clusterSummary.runningVms} VMs · {clusterSummary.usedVcpu}/
                  {clusterSummary.totalVcpu} vCPU
                </span>

                {examModeEnabled && (
                  <span
                    data-testid="sidebar-exam-mode-badge"
                    className="inline-flex items-center gap-1 rounded-full border border-[var(--status-warn)]/45 bg-[var(--status-warn-soft)] px-2 py-0.5 font-mono text-[10px] font-semibold text-[var(--status-warn-text)]"
                  >
                    <Lock className="h-2.5 w-2.5 shrink-0" />
                    <span>Exam: {examModeAllowedTenant}</span>
                  </span>
                )}
              </div>
            </motion.div>

            {/* Quick Telemetry Peek anchored cleanly */}
            <AnimatePresence mode="wait">
              {!statusNotice && islandExpanded && (
                <motion.div
                  key="island-peek"
                  initial={{ opacity: 0, y: -6, scale: 0.96 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -6, scale: 0.96 }}
                  transition={ISLAND_MORPH_SPRING}
                  className="nimbus-dock-glass absolute left-1/2 top-full z-50 mt-2 flex w-max max-w-[92vw] -translate-x-1/2 items-center gap-3 rounded-full px-4 py-1.5 font-mono text-[11px] text-[var(--text-secondary)] tabular-nums"
                >
                  <span>Active Hosts: {clusterSummary.activeHosts}/4</span>
                  <span className="text-[var(--text-muted)]">·</span>
                  <span>
                    Scope:{' '}
                    {persona.role === 'admin'
                      ? 'Admin NOC'
                      : `Tenant ${persona.tenantId}`}
                  </span>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* Right: Compact Floating Glass Pills */}
          <div className="order-2 flex min-w-0 max-w-full flex-wrap items-center justify-end gap-1 sm:gap-1.5 lg:order-3 xl:shrink-0 xl:flex-nowrap">
            {/* Persona & Custom Tenant Floating Pill */}
            <div className="nimbus-panel-glass flex h-9 min-w-0 max-w-full items-center gap-1 rounded-full px-1.5 sm:h-11 sm:gap-1.5 sm:px-2">
              <span
                data-testid="active-persona-badge"
                className={`inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 font-mono text-[10px] font-medium sm:px-2 sm:text-[11px] ${
                  persona.role === 'admin'
                    ? 'border-[var(--status-warn)]/40 bg-[var(--status-warn-soft)] text-[var(--status-warn-text)]'
                    : 'border-[var(--status-ok)]/40 bg-[var(--status-ok-soft)] text-[var(--status-ok-text)]'
                }`}
              >
                {persona.role === 'admin' ? (
                  <>
                    <ShieldCheck className="h-3 w-3" />
                    admin
                  </>
                ) : (
                  <>
                    <UserCheck className="h-3 w-3" />
                    {persona.tenantId}
                  </>
                )}
              </span>

              <select
                aria-label="Switch persona or tenant"
                data-testid="persona-switcher"
                value={persona.role === 'admin' ? 'admin' : `tenant:${persona.tenantId}`}
                onChange={(e) => {
                  const val = e.target.value;
                  if (val === 'admin') {
                    onChangePersona({ role: 'admin', tenantId: '' });
                  } else if (val.startsWith('tenant:')) {
                    onChangePersona({ role: 'tenant', tenantId: val.slice(7) });
                  }
                }}
                className="nimbus-input max-w-[96px] rounded-full px-1.5 py-0.5 text-[11px] font-medium sm:max-w-[116px] sm:px-2 sm:py-1 sm:text-xs"
              >
                <option value="admin">Admin (NOC)</option>
                {PRESET_TENANTS.map((t) => (
                  <option key={t.id} value={`tenant:${t.id}`}>
                    Tenant: {t.label}
                  </option>
                ))}
                {persona.role === 'tenant' &&
                  !PRESET_TENANTS.some((t) => t.id === persona.tenantId) && (
                    <option value={`tenant:${persona.tenantId}`}>
                      Tenant: {persona.tenantId}
                    </option>
                  )}
              </select>

              <div className="hidden items-center gap-1 md:flex">
                <input
                  type="text"
                  value={customTenant}
                  onChange={(e) => setCustomTenant(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleApplyCustomTenant();
                    }
                  }}
                  placeholder="tenant..."
                  data-testid="custom-tenant-input"
                  className="nimbus-input w-20 rounded-full px-2 py-1 font-mono text-[11px]"
                />
                <button
                  type="button"
                  onClick={handleApplyCustomTenant}
                  data-testid="custom-tenant-apply"
                  className="rounded-full border border-[var(--border-default)] bg-[var(--bg-surface-elevated)] px-2 py-1 text-[11px] font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                >
                  Use
                </button>
              </div>
            </div>

            {/* Theme Toggle Pill */}
            <motion.button
              {...BUTTON_INTERACTION}
              type="button"
              onClick={onToggleTheme}
              data-testid="theme-toggle-btn"
              aria-label={
                theme === 'dark'
                  ? 'Switch to Recent Gallery light mode'
                  : 'Switch to Obsidian Void dark mode'
              }
              title={
                theme === 'dark'
                  ? 'Obsidian Void (Dark) — switch to Recent Gallery (Light)'
                  : 'Recent Gallery (Light) — switch to Obsidian Void (Dark)'
              }
              className="nimbus-panel-glass inline-flex h-9 items-center gap-1.5 rounded-full px-2.5 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] sm:h-11"
            >
              {theme === 'dark' ? (
                <Sun className="h-3.5 w-3.5 text-[var(--status-warn)]" />
              ) : (
                <Moon className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
              )}
              <span className="hidden 2xl:inline">
                {theme === 'dark' ? 'Gallery' : 'Obsidian'}
              </span>
            </motion.button>

            {/* Command Palette Trigger */}
            <motion.button
              {...BUTTON_INTERACTION}
              type="button"
              onClick={onOpenCommandPalette}
              data-testid="cmd-palette-trigger"
              title="Open Command Palette (Ctrl+K)"
              className="nimbus-panel-glass inline-flex h-9 items-center gap-1 rounded-full px-2.5 font-mono text-xs text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] sm:h-11"
            >
              <Command className="h-3.5 w-3.5" />
              <span>K</span>
            </motion.button>

            {/* Sync Button */}
            <motion.button
              {...BUTTON_INTERACTION}
              type="button"
              disabled={loading}
              onClick={onRefresh}
              data-testid="global-refresh-btn"
              className="nimbus-panel-glass inline-flex h-9 items-center gap-1.5 rounded-full px-2.5 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-50 sm:h-11"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Sync</span>
            </motion.button>

            {/* Spline Contrast Launch CTA */}
            <motion.button
              whileHover={{ y: -1 }}
              whileTap={{ scale: 0.97 }}
              transition={SPRING_TACTILE}
              type="button"
              onClick={onOpenCreateVm}
              data-testid="open-create-vm-btn"
              className="inline-flex h-9 items-center gap-1 whitespace-nowrap rounded-full bg-[var(--cta-bg)] px-2.5 text-[11px] font-semibold text-[var(--cta-text)] transition-opacity hover:opacity-90 sm:h-11 sm:gap-1.5 sm:px-3.5 sm:text-xs"
              style={{ boxShadow: 'var(--shadow-card)' }}
            >
              <Plus className="h-3.5 w-3.5 stroke-[2.5] sm:h-4 sm:w-4" />
              <span>Launch VM</span>
            </motion.button>

            {onSignOut && (
              <motion.button
                {...BUTTON_INTERACTION}
                type="button"
                onClick={onSignOut}
                data-testid="sign-out-btn"
                title="Sign Out / Return to Login Page"
                aria-label="Sign Out"
                className="nimbus-panel-glass inline-flex h-9 items-center gap-1 rounded-full px-2.5 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] sm:h-11"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span className="hidden 2xl:inline">Sign Out</span>
              </motion.button>
            )}
          </div>
        </div>
      </header>

      {/* Viewport-Centered Floating Notice Banner (never overflows header on mobile/tablet) */}
      <AnimatePresence mode="wait">
        {statusNotice && (
          <div className="pointer-events-none fixed inset-x-0 top-44 z-40 flex justify-center px-3 sm:top-32 xl:top-16">
            <motion.div
              key="island-notice"
              initial={{ opacity: 0, y: -6, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -6, scale: 0.96 }}
              transition={ISLAND_MORPH_SPRING}
              data-testid="status-notice-banner"
              className="nimbus-dock-glass pointer-events-auto flex w-full max-w-xl items-center justify-between gap-3 rounded-2xl border-[var(--status-ok)]/45 px-4 py-2 text-xs text-[var(--status-ok-text)]"
            >
              <span className="flex min-w-0 items-center gap-2">
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[var(--status-ok)]" />
                <span className="truncate">{statusNotice}</span>
              </span>
              <button
                type="button"
                onClick={onDismissNotice}
                aria-label="Dismiss status notice"
                className="inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-surface-muted)] hover:text-[var(--text-primary)]"
              >
                <X className="h-3 w-3" />
                Dismiss
              </button>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </>
  );
}
