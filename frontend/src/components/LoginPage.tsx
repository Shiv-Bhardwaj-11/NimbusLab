import {
  ArrowRight,
  Cpu,
  Flame,
  KeyRound,
  Lock,
  Moon,
  Server,
  ShieldCheck,
  Sparkles,
  Sun,
  UserCheck,
} from 'lucide-react';
import { motion } from 'motion/react';
import { useState, type FormEvent } from 'react';
import type { HealthDto, PersonaState } from '../api/client';
import {
  BUTTON_INTERACTION,
  CLUSTER_PULSE_TRANSITION,
  SPRING_LAYOUT,
  SPRING_TACTILE,
} from '../styles/motion';
import type { ThemeMode } from './TopFlowRibbon';

export interface LoginPageProps {
  health: HealthDto | null;
  theme: ThemeMode;
  onToggleTheme: () => void;
  onLogin: (persona: PersonaState, operatorLabel: string) => void;
}

const EVALUATOR_PRESETS: Array<{
  id: string;
  role: 'admin' | 'tenant';
  tenantId: string;
  label: string;
  badge: string;
  passcode: string;
}> = [
  {
    id: 'admin',
    role: 'admin',
    tenantId: '',
    label: 'Admin (ABES NOC)',
    badge: 'Full Cluster · Policy · Migration',
    passcode: 'nimbus-noc-2026',
  },
  {
    id: 'cs-3a',
    role: 'tenant',
    tenantId: 'cs-3a',
    label: 'cs-3a · OS Lab',
    badge: 'Quota: 24 vCPU / 32 GB',
    passcode: 'abes-cs3a',
  },
  {
    id: 'cs-3b',
    role: 'tenant',
    tenantId: 'cs-3b',
    label: 'cs-3b · DBMS Lab',
    badge: 'Quota: 24 vCPU / 32 GB',
    passcode: 'abes-cs3b',
  },
  {
    id: 'ai-ml-4a',
    role: 'tenant',
    tenantId: 'ai-ml-4a',
    label: 'ai-ml-4a · Deep Learning',
    badge: 'Quota: 32 vCPU / 48 GB',
    passcode: 'abes-aiml4a',
  },
  {
    id: 'exam-cell',
    role: 'tenant',
    tenantId: 'exam-cell',
    label: 'exam-cell · Practical Exam',
    badge: 'Exam-Mode Whitelisted',
    passcode: 'abes-examcell',
  },
];

export function LoginPage({
  health,
  theme,
  onToggleTheme,
  onLogin,
}: LoginPageProps) {
  const [role, setRole] = useState<'admin' | 'tenant'>('admin');
  const [tenantId, setTenantId] = useState('cs-3a');
  const [passcode, setPasscode] = useState('nimbus-noc-2026');
  const [error, setError] = useState<string | null>(null);

  const handleRoleSwitch = (nextRole: 'admin' | 'tenant') => {
    setRole(nextRole);
    setError(null);
    if (nextRole === 'admin') {
      setPasscode('nimbus-noc-2026');
    } else {
      const cleanTenant = tenantId.trim() || 'cs-3a';
      setTenantId(cleanTenant);
      setPasscode(`abes-${cleanTenant.replace(/[^a-zA-Z0-9]/g, '').toLowerCase()}`);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    if (role === 'tenant') {
      const trimmedTenant = tenantId.trim();
      if (!trimmedTenant) {
        setError('Please enter a Tenant / Batch ID (e.g. cs-3a or exam-cell).');
        return;
      }
      if (!passcode.trim()) {
        setError('Please enter the tenant access passcode.');
        return;
      }
      onLogin({ role: 'tenant', tenantId: trimmedTenant }, trimmedTenant);
      return;
    }

    if (!passcode.trim()) {
      setError('Please enter the NOC operator passcode.');
      return;
    }
    onLogin({ role: 'admin', tenantId: '' }, 'Admin (NOC)');
  };

  const handleQuickPreset = (preset: (typeof EVALUATOR_PRESETS)[number]) => {
    onLogin(
      { role: preset.role, tenantId: preset.tenantId },
      preset.role === 'admin' ? 'Admin (NOC)' : preset.tenantId,
    );
  };

  return (
    <div className="nimbus-grid-backdrop relative min-h-screen overflow-hidden text-[var(--text-primary)]">
      <div className="nimbus-aura-layer" aria-hidden="true" />

      {/* Top minimal bar: Brand + Health + Theme Toggle */}
      <header className="relative z-10 mx-auto flex max-w-[1280px] items-center justify-between px-4 pt-5 sm:px-8">
        <div className="nimbus-panel-glass inline-flex h-10 items-center gap-2.5 rounded-full px-3.5">
          <div className="flex h-6 w-6 items-center justify-center rounded-full bg-[var(--cta-bg)] text-[var(--cta-text)]">
            <Flame className="h-3.5 w-3.5" />
          </div>
          <span className="font-display text-sm font-bold tracking-tight">
            NimbusLab
          </span>
          {health && (
            <>
              <span className="hidden h-3.5 w-px bg-[var(--border-subtle)] sm:inline-block" />
              <span className="hidden items-center gap-1.5 font-mono text-[11px] text-[var(--text-secondary)] sm:inline-flex">
                <motion.span
                  animate={{ scale: [1, 1.35, 1], opacity: [0.65, 1, 0.65] }}
                  transition={CLUSTER_PULSE_TRANSITION}
                  className="h-1.5 w-1.5 rounded-full bg-[var(--status-ok)]"
                />
                Problem {health.problem} · {health.roll_no}
              </span>
            </>
          )}
        </div>

        <motion.button
          {...BUTTON_INTERACTION}
          type="button"
          onClick={onToggleTheme}
          data-testid="login-theme-toggle"
          className="nimbus-panel-glass inline-flex h-10 items-center gap-1.5 rounded-full px-3 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
        >
          {theme === 'dark' ? (
            <Sun className="h-3.5 w-3.5 text-[var(--status-warn)]" />
          ) : (
            <Moon className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
          )}
          <span>{theme === 'dark' ? 'Gallery' : 'Obsidian'}</span>
        </motion.button>
      </header>

      {/* Main Auth Grid */}
      <main className="relative z-10 mx-auto grid max-w-[1280px] grid-cols-1 items-center gap-10 px-4 py-10 sm:px-8 lg:grid-cols-12 lg:py-16">
        {/* Left: Telemetry Brand & Cluster Identity */}
        <motion.section
          initial={{ opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
          className="space-y-6 lg:col-span-6"
        >
          <div className="inline-flex items-center gap-2 rounded-full border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-1 font-mono text-[11px] font-semibold uppercase tracking-widest text-[var(--accent-cyan)]">
            <Lock className="h-3 w-3" />
            <span>ABES Campus IaaS Access Gate</span>
          </div>

          <h1 className="font-display text-3xl font-bold leading-[1.12] tracking-tight sm:text-5xl">
            Authenticate into the{' '}
            <span className="nimbus-cad-frame text-[var(--accent-primary)]">
              NimbusLab
            </span>{' '}
            Control Plane
          </h1>

          <p className="max-w-xl text-sm leading-relaxed text-[var(--text-secondary)] sm:text-base">
            Sign in as an <strong>ABES NOC Administrator</strong> for full cluster placement,
            live migration, exam lockdown, and green consolidation—or as a{' '}
            <strong>Lab Tenant</strong> for isolated VM provisioning and hourly billing audit.
          </p>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="nimbus-panel-glass rounded-2xl p-3.5">
              <div className="flex items-center gap-2 font-mono text-[11px] text-[var(--text-muted)]">
                <Server className="h-3.5 w-3.5 text-[var(--accent-cyan)]" />
                <span>CLUSTER</span>
              </div>
              <div className="mt-1.5 font-display text-lg font-bold">4 Hosts</div>
              <div className="font-mono text-[11px] text-[var(--text-secondary)]">
                64 Cores · 128 GB
              </div>
            </div>

            <div className="nimbus-panel-glass rounded-2xl p-3.5">
              <div className="flex items-center gap-2 font-mono text-[11px] text-[var(--text-muted)]">
                <Cpu className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
                <span>OVERCOMMIT</span>
              </div>
              <div className="mt-1.5 font-display text-lg font-bold">96 vCPU</div>
              <div className="font-mono text-[11px] text-[var(--text-secondary)]">
                1.5x CPU · 1.0x RAM
              </div>
            </div>

            <div className="nimbus-panel-glass rounded-2xl p-3.5">
              <div className="flex items-center gap-2 font-mono text-[11px] text-[var(--text-muted)]">
                <ShieldCheck className="h-3.5 w-3.5 text-[var(--status-ok)]" />
                <span>ISOLATION</span>
              </div>
              <div className="mt-1.5 font-display text-lg font-bold">RBAC + Quotas</div>
              <div className="font-mono text-[11px] text-[var(--text-secondary)]">
                X-Role · X-Tenant-Id
              </div>
            </div>
          </div>
        </motion.section>

        {/* Right: Glass Sign-In Card */}
        <motion.section
          initial={{ opacity: 0, y: 20, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ duration: 0.45, delay: 0.08, ease: [0.16, 1, 0.3, 1] }}
          className="lg:col-span-6"
        >
          <div
            className="nimbus-panel-glass rounded-3xl p-6 sm:p-8"
            style={{ boxShadow: 'var(--shadow-elevated)' }}
          >
            <div className="mb-5 flex items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-xl font-semibold tracking-tight">
                  Control Plane Sign In
                </h2>
                <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                  Select a persona or use an evaluator demo credential below.
                </p>
              </div>
              <span className="inline-flex items-center gap-1 rounded-full border border-[var(--border-default)] bg-[var(--bg-surface-elevated)] px-2.5 py-1 font-mono text-[10px] text-[var(--accent-cyan)]">
                <Sparkles className="h-3 w-3" />
                Zero-Trust RBAC
              </span>
            </div>

            {/* Role Pill Switcher */}
            <div className="mb-5 grid grid-cols-2 rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-1">
              {(
                [
                  { id: 'admin', label: 'Admin (NOC)', icon: ShieldCheck },
                  { id: 'tenant', label: 'ABES Tenant', icon: UserCheck },
                ] as const
              ).map((item) => {
                const Icon = item.icon;
                const active = role === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    data-testid={`login-role-${item.id}`}
                    onClick={() => handleRoleSwitch(item.id)}
                    className={`relative flex items-center justify-center gap-2 rounded-xl py-2.5 text-xs font-semibold transition-colors ${
                      active
                        ? 'text-[var(--text-primary)]'
                        : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {active && (
                      <motion.div
                        layoutId="login-role-pill"
                        transition={SPRING_LAYOUT}
                        className="absolute inset-0 rounded-xl border border-[var(--border-strong)] bg-[var(--accent-primary-soft)]"
                      />
                    )}
                    <Icon className="relative z-10 h-3.5 w-3.5" />
                    <span className="relative z-10">{item.label}</span>
                  </button>
                );
              })}
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              {role === 'tenant' ? (
                <div>
                  <label
                    htmlFor="login-tenant-id"
                    className="mb-1.5 block font-mono text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]"
                  >
                    Tenant / Lab Batch ID
                  </label>
                  <input
                    id="login-tenant-id"
                    data-testid="login-tenant-input"
                    type="text"
                    value={tenantId}
                    onChange={(e) => setTenantId(e.target.value)}
                    placeholder="e.g. cs-3a, cs-3b, ai-ml-4a, exam-cell"
                    className="nimbus-input w-full rounded-xl px-3.5 py-2.5 font-mono text-sm"
                  />
                </div>
              ) : (
                <div>
                  <label className="mb-1.5 block font-mono text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                    Operator Identity
                  </label>
                  <div className="nimbus-input flex items-center justify-between rounded-xl px-3.5 py-2.5 font-mono text-sm text-[var(--text-secondary)]">
                    <span>noc-admin@abes.ac.in</span>
                    <span className="rounded-full bg-[var(--status-warn-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--status-warn-text)]">
                      ADMIN
                    </span>
                  </div>
                </div>
              )}

              <div>
                <label
                  htmlFor="login-passcode"
                  className="mb-1.5 block font-mono text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]"
                >
                  Access Passcode
                </label>
                <div className="relative">
                  <KeyRound className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
                  <input
                    id="login-passcode"
                    data-testid="login-passcode-input"
                    type="password"
                    value={passcode}
                    onChange={(e) => setPasscode(e.target.value)}
                    placeholder="Enter access passcode"
                    className="nimbus-input w-full rounded-xl py-2.5 pl-10 pr-3.5 font-mono text-sm"
                  />
                </div>
              </div>

              {error && (
                <div className="rounded-xl border border-[var(--status-danger)]/40 bg-[var(--status-danger-soft)] px-3.5 py-2 text-xs text-[var(--status-danger-text)]">
                  {error}
                </div>
              )}

              <motion.button
                whileHover={{ y: -1 }}
                whileTap={{ scale: 0.98 }}
                transition={SPRING_TACTILE}
                type="submit"
                data-testid="login-submit-btn"
                className="flex w-full items-center justify-center gap-2 rounded-full bg-[var(--cta-bg)] py-3 text-sm font-semibold text-[var(--cta-text)] transition-opacity hover:opacity-90"
                style={{ boxShadow: 'var(--shadow-card)' }}
              >
                <span>
                  {role === 'admin'
                    ? 'Enter Admin Control Plane'
                    : `Sign In as ${tenantId.trim() || 'Tenant'}`}
                </span>
                <ArrowRight className="h-4 w-4" />
              </motion.button>
            </form>

            {/* Evaluator 1-Click Presets */}
            <div className="mt-6 border-t border-[var(--border-subtle)] pt-4">
              <div className="mb-2.5 flex items-center justify-between">
                <span className="font-mono text-[10px] font-semibold uppercase tracking-widest text-[var(--text-muted)]">
                  1-Click Evaluator Demo Accounts
                </span>
                <span className="font-mono text-[10px] text-[var(--text-muted)]">
                  Instant Persona Switch
                </span>
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {EVALUATOR_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    data-testid={`login-preset-${preset.id}`}
                    onClick={() => handleQuickPreset(preset)}
                    className="flex items-center justify-between rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-2 text-left transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-surface-elevated)]"
                  >
                    <div className="min-w-0">
                      <div className="truncate text-xs font-semibold text-[var(--text-primary)]">
                        {preset.label}
                      </div>
                      <div className="truncate font-mono text-[10px] text-[var(--text-muted)]">
                        {preset.badge}
                      </div>
                    </div>
                    <ArrowRight className="h-3.5 w-3.5 shrink-0 text-[var(--accent-cyan)]" />
                  </button>
                ))}
              </div>
            </div>
          </div>
        </motion.section>
      </main>
    </div>
  );
}
