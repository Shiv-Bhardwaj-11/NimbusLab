import { Flame, Grid3X3, Lock, RefreshCw, Zap } from 'lucide-react';
import { motion } from 'motion/react';
import { useCallback, useEffect, useState } from 'react';
import {
  nimbusApi,
  normalizeRejection,
  type HeatmapHostDto,
  type HostDto,
  type PersonaState,
  type RejectionPayload,
} from '../api/client';
import {
  BUTTON_INTERACTION,
  SPRING_GAUGE,
  STAGE_STAGGER,
  TELEMETRY_CARD_VARIANTS,
  useSpotlightPointer,
} from '../styles/motion';
import { RejectionBanner } from './RejectionBanner';

interface HeatmapViewProps {
  persona: PersonaState;
  fallbackHosts: HostDto[];
}

type HeatLevel = 'idle' | 'cool' | 'warm' | 'high' | 'critical';

function deriveHeatLevel(host: HeatmapHostDto): HeatLevel {
  if (host.heatLevel) return host.heatLevel;
  if (host.usedVcpu === 0 && host.usedRamGb === 0) return 'idle';
  const maxPct = Math.max(host.cpuUtilizationPct, host.ramUtilizationPct);
  if (maxPct >= 90) return 'critical';
  if (maxPct >= 75) return 'high';
  if (host.usedVcpu > host.physicalCores || maxPct >= 45) return 'warm';
  return 'cool';
}

function getHeatBadgeStyle(level: HeatLevel): {
  borderColor: string;
  backgroundColor: string;
  color: string;
  label: string;
} {
  switch (level) {
    case 'critical':
      return {
        borderColor: 'var(--status-danger)',
        backgroundColor: 'var(--status-danger-soft)',
        color: 'var(--status-danger-text)',
        label: 'CRITICAL',
      };
    case 'high':
      return {
        borderColor: 'var(--status-warn)',
        backgroundColor: 'var(--status-warn-soft)',
        color: 'var(--status-warn-text)',
        label: 'HIGH',
      };
    case 'warm':
      return {
        borderColor: 'var(--status-warn)',
        backgroundColor: 'var(--status-warn-soft)',
        color: 'var(--status-warn-text)',
        label: 'WARM',
      };
    case 'cool':
      return {
        borderColor: 'var(--accent-cyan)',
        backgroundColor: 'var(--accent-primary-soft)',
        color: 'var(--accent-cyan)',
        label: 'COOL',
      };
    default:
      return {
        borderColor: 'var(--border-subtle)',
        backgroundColor: 'var(--bg-surface-muted)',
        color: 'var(--text-muted)',
        label: 'IDLE',
      };
  }
}

function HeatmapHostTrack({ host }: { host: HeatmapHostDto }) {
  const { ref, handleMouseMove, handleMouseLeave } = useSpotlightPointer({ maxTiltDeg: 0 });

  const vcpuOwners: Array<{ redacted: boolean; label: string }> = [];
  for (const block of host.blocks ?? []) {
    const count = Math.max(0, Math.round(block.vcpu));
    for (let i = 0; i < count; i++) {
      vcpuOwners.push({
        redacted: Boolean(block.redacted),
        label: block.redacted
          ? 'Redacted tenant VM'
          : `${block.name ?? 'VM'} (${block.tenantId ?? ''})`,
      });
    }
  }

  const heatLevel = deriveHeatLevel(host);
  const heatBadge = getHeatBadgeStyle(heatLevel);
  const physicalSlots = Array.from({ length: host.physicalCores }, (_, i) => i);
  const overcommitSlots = Array.from(
    { length: Math.max(0, host.virtualVcpu - host.physicalCores) },
    (_, i) => host.physicalCores + i,
  );
  const estimatedWatts =
    host.powerWatts ?? (host.usedVcpu === 0 ? 45 : 95 + host.usedVcpu * 9);

  return (
    <motion.div
      ref={ref}
      variants={TELEMETRY_CARD_VARIANTS}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      data-testid={`heatmap-host-${host.hostId}`}
      className="nimbus-spotlight-card rounded-2xl p-5"
    >
      <div className="relative z-10 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3
                className="font-mono text-base font-bold"
                style={{ color: 'var(--text-primary)' }}
              >
                {host.hostId}
              </h3>
              <span
                data-testid={`heatmap-heat-${host.hostId}`}
                className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[10px] font-bold"
                style={{
                  borderColor: heatBadge.borderColor,
                  backgroundColor: heatBadge.backgroundColor,
                  color: heatBadge.color,
                }}
              >
                <Flame className="h-3 w-3" />
                {heatBadge.label}
              </span>
              <span
                className="rounded-full border px-2 py-0.5 font-mono text-[10px] inline-flex items-center gap-1"
                style={{
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-secondary)',
                }}
              >
                <Zap className="h-3 w-3" style={{ color: 'var(--status-warn)' }} />
                {estimatedWatts}W
              </span>
            </div>
            <p
              className="mt-1 font-mono text-xs tabular-nums"
              style={{ color: 'var(--text-secondary)' }}
            >
              {host.usedVcpu}/{host.virtualVcpu} vCPU ({host.cpuUtilizationPct}%) •{' '}
              {host.usedRamGb}/{host.virtualRamGb} GB ({host.ramUtilizationPct}%)
            </p>
          </div>

          <span
            className="rounded-full border px-2.5 py-1 font-mono text-xs font-semibold tabular-nums"
            style={{
              borderColor: 'var(--border-subtle)',
              color: 'var(--status-ok-text)',
            }}
          >
            Free: {host.freeVcpu}C / {host.freeRamGb}G
          </span>
        </div>

        {/* 24-cell vCPU Matrix with Physical vs Overcommit Boundary */}
        <div
          className="border-y py-3.5"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div
            className="mb-2 flex flex-wrap items-center justify-between gap-2 font-mono text-[11px]"
            style={{ color: 'var(--text-muted)' }}
          >
            <span>24-vCPU Slot Matrix</span>
            <span>
              Physical 1–{host.physicalCores} | Overcommit {host.physicalCores + 1}–{host.virtualVcpu}
            </span>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row sm:items-stretch">
            {/* Physical Cores 1..16 */}
            <div className="flex-1">
              <div className="grid grid-cols-8 gap-1.5">
                {physicalSlots.map((idx) => {
                  const slot = vcpuOwners[idx];
                  const isOccupied = idx < host.usedVcpu;

                  let bg = 'var(--bg-surface-muted)';
                  let border = 'var(--border-subtle)';
                  if (slot) {
                    if (slot.redacted) {
                      bg = 'var(--text-muted)';
                      border = 'var(--border-default)';
                    } else {
                      bg = 'var(--accent-cyan)';
                      border = 'var(--accent-cyan)';
                    }
                  } else if (isOccupied) {
                    bg = 'var(--accent-primary-soft)';
                    border = 'var(--accent-cyan)';
                  }

                  return (
                    <motion.div
                      key={idx}
                      initial={false}
                      animate={{
                        scale: slot || isOccupied ? 1 : 0.95,
                        opacity: 1,
                      }}
                      transition={SPRING_GAUGE}
                      title={slot ? `Slot ${idx + 1}: ${slot.label}` : `Slot ${idx + 1}: Free`}
                      className="h-6 rounded border"
                      style={{ backgroundColor: bg, borderColor: border }}
                    />
                  );
                })}
              </div>
            </div>

            {/* Physical / Overcommit Boundary Divider */}
            <div
              aria-label="Physical to overcommit boundary"
              className="flex items-center justify-center sm:px-0.5"
            >
              <div
                className="h-0.5 w-full rounded-full sm:h-full sm:w-0.5"
                style={{ backgroundColor: 'var(--status-warn)' }}
              />
            </div>

            {/* Overcommit Slots 17..24 */}
            <div className="sm:w-1/3">
              <div className="grid grid-cols-4 gap-1.5">
                {overcommitSlots.map((idx) => {
                  const slot = vcpuOwners[idx];
                  const isOccupied = idx < host.usedVcpu;

                  let bg = 'var(--status-warn-soft)';
                  let border = 'var(--border-default)';
                  if (slot) {
                    if (slot.redacted) {
                      bg = 'var(--text-muted)';
                      border = 'var(--border-default)';
                    } else {
                      bg = 'var(--status-warn)';
                      border = 'var(--status-warn)';
                    }
                  } else if (isOccupied) {
                    bg = 'var(--status-warn)';
                    border = 'var(--status-warn)';
                  }

                  return (
                    <motion.div
                      key={idx}
                      initial={false}
                      animate={{
                        scale: slot || isOccupied ? 1 : 0.95,
                        opacity: 1,
                      }}
                      transition={SPRING_GAUGE}
                      title={
                        slot
                          ? `Slot ${idx + 1}: ${slot.label} (1.5x Overcommit)`
                          : `Slot ${idx + 1}: Free (1.5x Overcommit)`
                      }
                      className="h-6 rounded border"
                      style={{ backgroundColor: bg, borderColor: border }}
                    />
                  );
                })}
              </div>
            </div>
          </div>
        </div>

        {/* 32-GB RAM Strip */}
        <div>
          <div
            className="mb-1.5 flex items-center justify-between font-mono text-[11px]"
            style={{ color: 'var(--text-muted)' }}
          >
            <span>32-GB Physical RAM Matrix (1.0x Non-Overcommitted)</span>
            <span className="tabular-nums">
              {host.usedRamGb} / {host.virtualRamGb} GB
            </span>
          </div>
          <div className="grid grid-cols-16 gap-1">
            {Array.from({ length: host.virtualRamGb }).map((_, idx) => {
              const occupied = idx < Math.round(host.usedRamGb);
              return (
                <div
                  key={idx}
                  className="h-3.5 rounded-sm border transition-colors"
                  style={{
                    backgroundColor: occupied
                      ? 'var(--accent-primary)'
                      : 'var(--bg-surface-muted)',
                    borderColor: occupied
                      ? 'var(--accent-primary)'
                      : 'var(--border-subtle)',
                  }}
                />
              );
            })}
          </div>
        </div>

        {/* Workload Blocks (preserving exact test IDs for tenant redaction) */}
        {(host.blocks ?? []).length > 0 && (
          <div className="flex flex-wrap gap-1.5 pt-1">
            {(host.blocks ?? []).map((blk, i) => (
              <span
                key={blk.id ?? blk.vmId ?? `redacted-${i}`}
                data-testid={blk.redacted ? 'heatmap-redacted-block' : 'heatmap-vm-block'}
                className="inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 font-mono text-[11px]"
                style={
                  blk.redacted
                    ? {
                        borderColor: 'var(--border-default)',
                        backgroundColor: 'var(--bg-surface-muted)',
                        color: 'var(--text-secondary)',
                      }
                    : {
                        borderColor: 'var(--border-strong)',
                        backgroundColor: 'var(--accent-primary-soft)',
                        color: 'var(--accent-cyan)',
                      }
                }
              >
                {blk.redacted ? (
                  <>
                    <Lock className="h-3 w-3" style={{ color: 'var(--text-muted)' }} />
                    <span>
                      REDACTED ({blk.vcpu}C/{blk.ramGb}G)
                    </span>
                  </>
                ) : (
                  <span>
                    {blk.name} ({blk.tenantId}) {blk.vcpu}C/{blk.ramGb}G
                  </span>
                )}
              </span>
            ))}
          </div>
        )}
      </div>
    </motion.div>
  );
}

export function HeatmapView({ persona, fallbackHosts }: HeatmapViewProps) {
  const [heatmap, setHeatmap] = useState<HeatmapHostDto[]>([]);
  const [loading, setLoading] = useState(false);
  const [rejection, setRejection] = useState<RejectionPayload | null>(null);

  const loadHeatmap = useCallback(async () => {
    setLoading(true);
    setRejection(null);
    try {
      const data = await nimbusApi.getHeatmap(persona);
      setHeatmap(data);
    } catch (err) {
      const rej = normalizeRejection(err);
      if (rej.status === 404) {
        setHeatmap(
          fallbackHosts.map((h) => ({
            hostId: h.hostId,
            name: h.name,
            physicalCores: h.physicalCores,
            virtualVcpu: h.virtualVcpu,
            physicalRamGb: h.physicalRamGb,
            virtualRamGb: h.virtualRamGb,
            usedVcpu: h.usedVcpu,
            freeVcpu: h.freeVcpu,
            usedRamGb: h.usedRamGb,
            freeRamGb: h.freeRamGb,
            cpuUtilizationPct: h.cpuUtilizationPct,
            ramUtilizationPct: h.ramUtilizationPct,
            blocks: h.vms
              .filter((v) => v.status === 'RUNNING')
              .map((v) => ({
                vmId: v.id,
                name: v.name,
                tenantId: v.tenantId,
                vcpu: v.vcpu,
                ramGb: v.ramGb,
                status: v.status,
                redacted: false,
              })),
          })),
        );
      } else {
        setRejection(rej);
      }
    } finally {
      setLoading(false);
    }
  }, [persona, fallbackHosts]);

  useEffect(() => {
    void loadHeatmap();
  }, [loadHeatmap]);

  return (
    <div className="space-y-6" data-testid="heatmap-view">
      {/* Open Architectural Header */}
      <div
        className="flex flex-col gap-3 border-b pb-4 sm:flex-row sm:items-end sm:justify-between"
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        <div>
          <div className="flex items-center gap-2">
            <Grid3X3 className="h-4 w-4" style={{ color: 'var(--accent-cyan)' }} />
            <span
              className="font-mono text-[11px] font-semibold uppercase tracking-widest"
              style={{ color: 'var(--accent-cyan)' }}
            >
              02 · 24-Slot Overcommit Matrix
            </span>
          </div>
          <h2
            className="mt-1 font-display text-2xl font-bold tracking-tight"
            style={{ color: 'var(--text-primary)' }}
          >
            Host Utilization &amp; Physical Core Boundary
          </h2>
          <p className="mt-1 text-xs" style={{ color: 'var(--text-secondary)' }}>
            24 virtual vCPU slots (16 physical cores + 8 overcommit slots at 1.5x) &amp; 32 GB strict RAM per host.
            {persona.role === 'tenant' && ' Other tenants’ workloads are anonymized.'}
          </p>
        </div>

        <motion.button
          {...BUTTON_INTERACTION}
          type="button"
          disabled={loading}
          onClick={() => void loadHeatmap()}
          data-testid="heatmap-refresh-btn"
          className="inline-flex items-center gap-1.5 rounded-full border px-4 py-2 text-xs font-semibold transition-colors disabled:opacity-50"
          style={{
            borderColor: 'var(--border-default)',
            backgroundColor: 'var(--bg-surface)',
            color: 'var(--text-primary)',
          }}
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh Matrix</span>
        </motion.button>
      </div>

      {rejection && (
        <RejectionBanner
          rejection={rejection}
          onDismiss={() => setRejection(null)}
          testIdPrefix="heatmap-rejection"
        />
      )}

      {/* Hairline Legend */}
      <div
        className="flex flex-wrap items-center gap-5 border-b pb-3 font-mono text-[11px]"
        style={{
          borderColor: 'var(--border-subtle)',
          color: 'var(--text-secondary)',
        }}
      >
        <span className="flex items-center gap-1.5">
          <span
            className="h-2.5 w-2.5 rounded-sm"
            style={{ backgroundColor: 'var(--accent-cyan)' }}
          />
          Own / Visible vCPU Slot
        </span>
        <span className="flex items-center gap-1.5">
          <span
            className="h-2.5 w-2.5 rounded-sm"
            style={{ backgroundColor: 'var(--status-warn)' }}
          />
          1.5x Overcommit Zone (vCPU 17–24)
        </span>
        <span className="flex items-center gap-1.5">
          <span
            className="h-2.5 w-2.5 rounded-sm"
            style={{ backgroundColor: 'var(--text-muted)' }}
          />
          Redacted Tenant Block
        </span>
        <span className="flex items-center gap-1.5">
          <span
            className="h-2.5 w-2.5 rounded-sm border"
            style={{
              borderColor: 'var(--border-default)',
              backgroundColor: 'var(--bg-surface-muted)',
            }}
          />
          Free Slot
        </span>
      </div>

      {/* Host Matrix Grid */}
      <motion.div
        variants={STAGE_STAGGER}
        initial="hidden"
        animate="visible"
        className="grid grid-cols-1 gap-5 lg:grid-cols-2"
      >
        {heatmap.map((host) => (
          <HeatmapHostTrack key={host.hostId} host={host} />
        ))}
      </motion.div>
    </div>
  );
}
