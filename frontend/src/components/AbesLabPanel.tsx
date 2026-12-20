import { Lock, RefreshCw, Save, ShieldCheck, Unlock } from 'lucide-react';
import { motion } from 'motion/react';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  nimbusApi,
  normalizeRejection,
  type AbesLabControlsDto,
  type PersonaState,
  type RejectionPayload,
} from '../api/client';
import {
  BUTTON_INTERACTION,
  CLUSTER_PULSE_TRANSITION,
  SPRING_GAUGE,
  STAGE_STAGGER,
  TELEMETRY_CARD_VARIANTS,
  useSpotlightPointer,
} from '../styles/motion';
import { RejectionBanner } from './RejectionBanner';

interface AbesLabPanelProps {
  persona: PersonaState;
  onControlsUpdated: () => Promise<void>;
  refreshTick?: number;
}

function SpotlightHairlineCard({
  children,
  className = '',
  borderColor,
}: {
  children: ReactNode;
  className?: string;
  borderColor?: string;
}) {
  const { ref, handleMouseMove, handleMouseLeave } = useSpotlightPointer({ maxTiltDeg: 0 });
  return (
    <motion.div
      ref={ref}
      variants={TELEMETRY_CARD_VARIANTS}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      className={`nimbus-spotlight-card rounded-2xl p-5 ${className}`}
      style={borderColor ? { borderColor } : undefined}
    >
      <div className="relative z-10">{children}</div>
    </motion.div>
  );
}

export function AbesLabPanel({
  persona,
  onControlsUpdated,
  refreshTick,
}: AbesLabPanelProps) {
  const [controls, setControls] = useState<AbesLabControlsDto | null>(null);
  const [allowedTenant, setAllowedTenant] = useState('exam-cell');
  const [quotaTenantId, setQuotaTenantId] = useState('cs-3a');
  const [quotaLabel, setQuotaLabel] = useState('B.Tech CS-3A (OS Lab)');
  const [maxVcpu, setMaxVcpu] = useState('24');
  const [maxRamGb, setMaxRamGb] = useState('32');

  const [saving, setSaving] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [rejection, setRejection] = useState<RejectionPayload | null>(null);
  const lastFetchAtRef = useRef<number>(0);
  const lastPersonaKeyRef = useRef<string>('');
  const personaKey = `${persona.role}:${persona.tenantId}`;

  const loadControls = useCallback(async () => {
    lastFetchAtRef.current = Date.now();
    lastPersonaKeyRef.current = personaKey;
    setRefreshing(true);
    setRejection(null);
    try {
      const data = await nimbusApi.getAbesLabControls(persona);
      setControls(data);
      setAllowedTenant(data.examMode.allowedTenant);
    } catch (err) {
      const rej = normalizeRejection(err);
      if (rej.status !== 404) {
        setRejection(rej);
      }
    } finally {
      setRefreshing(false);
    }
  }, [persona, personaKey]);

  useEffect(() => {
    const personaChanged = lastPersonaKeyRef.current !== personaKey;
    if (!personaChanged && Date.now() - lastFetchAtRef.current < 150) return;
    void loadControls();
  }, [loadControls, personaKey, refreshTick]);

  useEffect(() => {
    const handleClusterSynced = () => {
      if (Date.now() - lastFetchAtRef.current < 150) return;
      void loadControls();
    };
    window.addEventListener('nimbus:cluster-synced', handleClusterSynced);
    return () => {
      window.removeEventListener('nimbus:cluster-synced', handleClusterSynced);
    };
  }, [loadControls]);

  const handleToggleExamMode = async (nextEnabled: boolean) => {
    setSaving(true);
    setRejection(null);
    try {
      await nimbusApi.setExamMode(persona, {
        enabled: nextEnabled,
        allowedTenant: allowedTenant.trim() || 'exam-cell',
      });
      await Promise.all([loadControls(), onControlsUpdated()]);
    } catch (err) {
      setRejection(normalizeRejection(err));
    } finally {
      setSaving(false);
    }
  };

  const handleSaveQuota = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setRejection(null);
    try {
      await nimbusApi.upsertLabQuota(persona, quotaTenantId.trim(), {
        label: quotaLabel.trim(),
        maxVcpu: Number(maxVcpu),
        maxRamGb: Number(maxRamGb),
      });
      await Promise.all([loadControls(), onControlsUpdated()]);
    } catch (err) {
      setRejection(normalizeRejection(err));
    } finally {
      setSaving(false);
    }
  };

  const examEnabled = controls?.examMode.enabled ?? false;
  const quotas = controls?.quotas ?? [];

  return (
    <motion.div
      variants={STAGE_STAGGER}
      initial="hidden"
      animate="visible"
      className="space-y-6"
      data-testid="abes-lab-view"
    >
      {/* Open Architectural Header */}
      <div
        className="flex flex-wrap items-end justify-between gap-4 border-b pb-4"
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        <div>
          <div className="flex items-center gap-2">
            <Lock className="h-4 w-4" style={{ color: 'var(--status-warn)' }} />
            <span
              className="font-mono text-[11px] font-semibold uppercase tracking-widest"
              style={{ color: 'var(--text-muted)' }}
            >
              ABES Computer Centre Guardrails
            </span>
          </div>
          <h3
            className="mt-1 font-display text-xl font-bold tracking-tight"
            style={{ color: 'var(--text-primary)' }}
          >
            Exam Mode Lockdown &amp; Lab Batch Quotas
          </h3>
          <p className="mt-1 text-xs" style={{ color: 'var(--text-secondary)' }}>
            Restricts provisioning and restarts to the exam-cell tenant during lab practicals while capping per-batch vCPU &amp; RAM.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <span
            className="rounded-full border px-3 py-1 font-mono text-[11px]"
            style={{
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-secondary)',
            }}
          >
            {quotas.length} Batch Quotas Active
          </span>
          <motion.button
            {...BUTTON_INTERACTION}
            type="button"
            disabled={refreshing}
            onClick={() => void loadControls()}
            data-testid="abes-refresh-btn"
            className="inline-flex items-center gap-1.5 rounded-full border px-3 py-1 font-mono text-[11px] font-semibold transition-colors disabled:opacity-50"
            style={{
              borderColor: 'var(--border-default)',
              backgroundColor: 'var(--bg-surface)',
              color: 'var(--text-primary)',
            }}
          >
            <RefreshCw className={`h-3 w-3 ${refreshing ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </motion.button>
        </div>
      </div>

      {rejection && (
        <RejectionBanner
          rejection={rejection}
          onDismiss={() => setRejection(null)}
          testIdPrefix="abes-rejection"
        />
      )}

      {/* Exam Mode Spotlight Card */}
      <SpotlightHairlineCard
        borderColor={examEnabled ? 'var(--status-warn)' : undefined}
      >
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2.5">
              {examEnabled ? (
                <Lock className="h-4 w-4" style={{ color: 'var(--status-warn)' }} />
              ) : (
                <Unlock className="h-4 w-4" style={{ color: 'var(--status-ok)' }} />
              )}
              <h4
                className="font-display text-base font-semibold"
                style={{ color: 'var(--text-primary)' }}
              >
                Practical Exam Mode Lockdown
              </h4>
              <div className="inline-flex items-center gap-1.5">
                <motion.span
                  aria-hidden="true"
                  animate={
                    examEnabled
                      ? { scale: [1, 1.35, 1], opacity: [0.65, 1, 0.65] }
                      : { scale: 1, opacity: 1 }
                  }
                  transition={examEnabled ? CLUSTER_PULSE_TRANSITION : undefined}
                  className="h-2 w-2 rounded-full"
                  style={{
                    backgroundColor: examEnabled ? 'var(--status-warn)' : 'var(--status-ok)',
                  }}
                />
                <span
                  data-testid="exam-mode-status-badge"
                  className="rounded-full border px-2.5 py-0.5 font-mono text-xs font-semibold"
                  style={
                    examEnabled
                      ? {
                          borderColor: 'var(--status-warn)',
                          backgroundColor: 'var(--status-warn-soft)',
                          color: 'var(--status-warn-text)',
                        }
                      : {
                          borderColor: 'var(--status-ok)',
                          backgroundColor: 'var(--status-ok-soft)',
                          color: 'var(--status-ok-text)',
                        }
                  }
                >
                  {examEnabled ? 'LOCKED' : 'OPEN LAB'}
                </span>
              </div>
            </div>
            <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
              Allowed Tenant during Exam Mode:{' '}
              <span
                className="font-mono font-semibold"
                style={{ color: 'var(--accent-cyan)' }}
              >
                {controls?.examMode.allowedTenant ?? 'exam-cell'}
              </span>
            </p>
          </div>

          {persona.role === 'admin' ? (
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={allowedTenant}
                onChange={(e) => setAllowedTenant(e.target.value)}
                data-testid="exam-mode-allowed-tenant"
                placeholder="exam-cell"
                className="nimbus-input w-36 rounded-full px-3.5 py-2 font-mono text-xs"
              />
              <motion.button
                {...BUTTON_INTERACTION}
                type="button"
                disabled={saving}
                onClick={() => void handleToggleExamMode(!examEnabled)}
                data-testid="exam-mode-toggle"
                className="inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs font-bold transition-opacity disabled:opacity-50"
                style={{
                  backgroundColor: examEnabled ? 'var(--status-ok)' : 'var(--status-warn)',
                  color: '#050507',
                }}
              >
                <ShieldCheck className="h-4 w-4" />
                <span>{examEnabled ? 'Disable Exam Lock' : 'Enable Exam Lock'}</span>
              </motion.button>
            </div>
          ) : (
            <span
              className="rounded-full border px-3 py-1.5 font-mono text-xs"
              style={{
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-muted)',
              }}
            >
              Admin required to toggle
            </span>
          )}
        </div>
      </SpotlightHairlineCard>

      {/* Borderless Hairline Lab Quotas Table */}
      <motion.div variants={TELEMETRY_CARD_VARIANTS} className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4
            className="font-display text-sm font-semibold"
            style={{ color: 'var(--text-primary)' }}
          >
            Configured Lab Batch Quotas ({quotas.length})
          </h4>
          <span className="font-mono text-[11px]" style={{ color: 'var(--text-muted)' }}>
            Live vCPU &amp; RAM headroom caps
          </span>
        </div>

        <div
          className="overflow-x-auto border-y"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <table className="w-full text-left text-xs" data-testid="abes-quotas-table">
            <thead>
              <tr
                className="border-b font-mono text-[11px] uppercase tracking-wider"
                style={{
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-muted)',
                }}
              >
                <th className="py-3 pr-4 font-medium">Tenant ID</th>
                <th className="px-4 py-3 font-medium">Lab Batch Label</th>
                <th className="px-4 py-3 font-medium">vCPU Quota</th>
                <th className="py-3 pl-4 font-medium">RAM Quota</th>
              </tr>
            </thead>
            <tbody
              className="divide-y"
              style={{
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-primary)',
              }}
            >
              {quotas.length === 0 ? (
                <tr>
                  <td
                    colSpan={4}
                    className="py-6 text-center"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    No explicit quota row configured for this tenant (cluster limits apply).
                  </td>
                </tr>
              ) : (
                quotas.map((q) => {
                  const usedVcpu = q.usedVcpu ?? 0;
                  const usedRam = q.usedRamGb ?? 0;
                  const vcpuPct = Math.min(
                    100,
                    Math.round((usedVcpu / Math.max(1, q.maxVcpu)) * 100),
                  );
                  const ramPct = Math.min(
                    100,
                    Math.round((usedRam / Math.max(1, q.maxRamGb)) * 100),
                  );

                  const vcpuColor =
                    vcpuPct >= 90
                      ? 'var(--status-danger)'
                      : vcpuPct >= 70
                        ? 'var(--status-warn)'
                        : 'var(--accent-cyan)';
                  const ramColor =
                    ramPct >= 90
                      ? 'var(--status-danger)'
                      : ramPct >= 70
                        ? 'var(--status-warn)'
                        : 'var(--accent-primary)';

                  return (
                    <tr
                      key={q.tenantId}
                      className="transition-colors hover:bg-[var(--spotlight-color)]"
                      style={{ borderColor: 'var(--border-subtle)' }}
                    >
                      <td
                        className="py-3.5 pr-4 font-mono font-semibold"
                        style={{ color: 'var(--accent-cyan)' }}
                      >
                        {q.tenantId}
                      </td>
                      <td className="px-4 py-3.5" style={{ color: 'var(--text-primary)' }}>
                        {q.label}
                      </td>
                      <td className="px-4 py-3.5 font-mono tabular-nums">
                        <div className="flex items-center justify-between gap-3">
                          <span>
                            {q.usedVcpu !== undefined ? `${q.usedVcpu} / ` : ''}
                            {q.maxVcpu} vCPU
                          </span>
                          {q.usedVcpu !== undefined && (
                            <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                              {vcpuPct}%
                            </span>
                          )}
                        </div>
                        <div
                          className="mt-1.5 h-1.5 w-36 overflow-hidden rounded-full"
                          style={{ backgroundColor: 'var(--bg-surface-muted)' }}
                        >
                          <motion.div
                            initial={false}
                            animate={{ scaleX: vcpuPct / 100 }}
                            transition={SPRING_GAUGE}
                            style={{ transformOrigin: 'left', backgroundColor: vcpuColor }}
                            className="h-full w-full rounded-full"
                          />
                        </div>
                      </td>
                      <td className="py-3.5 pl-4 font-mono tabular-nums">
                        <div className="flex items-center justify-between gap-3">
                          <span>
                            {q.usedRamGb !== undefined ? `${q.usedRamGb} / ` : ''}
                            {q.maxRamGb} GB
                          </span>
                          {q.usedRamGb !== undefined && (
                            <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                              {ramPct}%
                            </span>
                          )}
                        </div>
                        <div
                          className="mt-1.5 h-1.5 w-36 overflow-hidden rounded-full"
                          style={{ backgroundColor: 'var(--bg-surface-muted)' }}
                        >
                          <motion.div
                            initial={false}
                            animate={{ scaleX: ramPct / 100 }}
                            transition={SPRING_GAUGE}
                            style={{ transformOrigin: 'left', backgroundColor: ramColor }}
                            className="h-full w-full rounded-full"
                          />
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </motion.div>

      {/* Admin Quota Editor */}
      {persona.role === 'admin' && (
        <SpotlightHairlineCard>
          <form
            onSubmit={handleSaveQuota}
            data-testid="abes-quota-form"
            className="space-y-4"
          >
            <h4
              className="font-display text-sm font-semibold"
              style={{ color: 'var(--text-primary)' }}
            >
              Update / Create Lab Batch Quota (Admin)
            </h4>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <label
                  htmlFor="quota-tenant-input"
                  className="mb-1 block font-mono text-[11px]"
                  style={{ color: 'var(--text-muted)' }}
                >
                  Tenant ID
                </label>
                <input
                  id="quota-tenant-input"
                  type="text"
                  required
                  value={quotaTenantId}
                  onChange={(e) => setQuotaTenantId(e.target.value)}
                  data-testid="quota-tenant-input"
                  className="nimbus-input w-full rounded-xl px-3 py-2 font-mono text-xs"
                />
              </div>
              <div>
                <label
                  htmlFor="quota-label-input"
                  className="mb-1 block font-mono text-[11px]"
                  style={{ color: 'var(--text-muted)' }}
                >
                  Batch Label
                </label>
                <input
                  id="quota-label-input"
                  type="text"
                  required
                  value={quotaLabel}
                  onChange={(e) => setQuotaLabel(e.target.value)}
                  data-testid="quota-label-input"
                  className="nimbus-input w-full rounded-xl px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label
                  htmlFor="quota-vcpu-input"
                  className="mb-1 block font-mono text-[11px]"
                  style={{ color: 'var(--text-muted)' }}
                >
                  Max vCPU
                </label>
                <input
                  id="quota-vcpu-input"
                  type="number"
                  min={1}
                  required
                  value={maxVcpu}
                  onChange={(e) => setMaxVcpu(e.target.value)}
                  data-testid="quota-vcpu-input"
                  className="nimbus-input w-full rounded-xl px-3 py-2 font-mono text-xs tabular-nums"
                />
              </div>
              <div>
                <label
                  htmlFor="quota-ram-input"
                  className="mb-1 block font-mono text-[11px]"
                  style={{ color: 'var(--text-muted)' }}
                >
                  Max RAM (GB)
                </label>
                <input
                  id="quota-ram-input"
                  type="number"
                  min={1}
                  required
                  value={maxRamGb}
                  onChange={(e) => setMaxRamGb(e.target.value)}
                  data-testid="quota-ram-input"
                  className="nimbus-input w-full rounded-xl px-3 py-2 font-mono text-xs tabular-nums"
                />
              </div>
            </div>

            <div className="flex justify-end">
              <motion.button
                {...BUTTON_INTERACTION}
                type="submit"
                disabled={saving}
                data-testid="quota-save-btn"
                className="inline-flex items-center gap-1.5 rounded-full px-5 py-2 text-xs font-bold transition-opacity disabled:opacity-50"
                style={{
                  backgroundColor: 'var(--cta-bg)',
                  color: 'var(--cta-text)',
                }}
              >
                <Save className="h-3.5 w-3.5" />
                <span>Save Batch Quota</span>
              </motion.button>
            </div>
          </form>
        </SpotlightHairlineCard>
      )}
    </motion.div>
  );
}
