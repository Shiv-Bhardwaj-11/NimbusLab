import {
  Cpu,
  HardDrive,
  Layers,
  Plus,
  Radar,
  Server,
  ShieldAlert,
} from 'lucide-react';
import { LayoutGroup, motion, useReducedMotion } from 'motion/react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  ClusterConfigDto,
  HostDto,
  PersonaState,
  PlacementPolicy,
} from '../api/client';
import {
  ACCORDION_SLICE_TRANSITION,
  BUTTON_INTERACTION,
  LAYOUT_IDS,
  PLACEMENT_SCAN_VARIANTS,
  SPRING_FLIGHT,
  SPRING_GAUGE,
  SPRING_LAYOUT,
  useRollingNumber,
  useSpotlightPointer,
  vmFlightLayoutId,
} from '../styles/motion';

interface HostDashboardProps {
  config: ClusterConfigDto | null;
  hosts: HostDto[];
  persona: PersonaState;
  policyLoading: boolean;
  onChangePolicy: (policy: PlacementPolicy) => void;
  onOpenCreateVm: () => void;
  onQuickMigrateVm?: (vmId: string, targetHostId: string) => void;
  recentPlacement?: {
    vmId: string;
    hostId: string;
    policy: PlacementPolicy;
    vmName?: string;
  } | null;
}

type HostScanState = 'idle' | 'scanning' | 'selected' | 'rejected';

function getGaugeColor(pct: number, isOvercommitCpu = false): string {
  if (pct >= 90) return 'var(--status-danger)';
  if (pct >= 70 || isOvercommitCpu) return 'var(--status-warn)';
  return 'var(--status-ok)';
}

function pickSimulatedTargetHost(hosts: HostDto[], policy: PlacementPolicy): string | null {
  const probeVcpu = 2;
  const probeRam = 4;
  const sorted = [...hosts].sort((a, b) => a.sortOrder - b.sortOrder);
  const eligible = sorted.filter((h) => h.freeVcpu >= probeVcpu && h.freeRamGb >= probeRam);
  if (eligible.length === 0) return sorted[0]?.hostId ?? null;
  if (policy === 'first-fit') return eligible[0].hostId;

  const best = [...eligible].sort((a, b) => {
    const scoreA =
      (a.freeVcpu - probeVcpu) / a.virtualVcpu + (a.freeRamGb - probeRam) / a.virtualRamGb;
    const scoreB =
      (b.freeVcpu - probeVcpu) / b.virtualVcpu + (b.freeRamGb - probeRam) / b.virtualRamGb;
    if (Math.abs(scoreA - scoreB) > 1e-6) return scoreA - scoreB;
    return a.sortOrder - b.sortOrder;
  });
  return best[0].hostId;
}

interface HostTiltBladeProps {
  host: HostDto;
  persona: PersonaState;
  scanState: HostScanState;
  recentPlacementVmId?: string;
}

function HostTiltBlade({
  host,
  persona,
  scanState,
  recentPlacementVmId,
}: HostTiltBladeProps) {
  const { ref, rotateX, rotateY, handleMouseMove, handleMouseLeave } =
    useSpotlightPointer<HTMLElement>({ maxTiltDeg: 4 });

  const isOvercommitZone = host.usedVcpu > host.physicalCores;
  const cpuBarPct = Math.min(100, host.cpuUtilizationPct);
  const ramBarPct = Math.min(100, host.ramUtilizationPct);
  const physicalBoundaryPct = (host.physicalCores / Math.max(1, host.virtualVcpu)) * 100;
  const isScanning = scanState === 'scanning';
  const isSelected = scanState === 'selected';

  return (
    <div className="nimbus-perspective">
      <motion.section
        ref={ref}
        onMouseMove={handleMouseMove}
        onMouseLeave={handleMouseLeave}
        style={{ rotateX, rotateY }}
        variants={PLACEMENT_SCAN_VARIANTS}
        initial="idle"
        animate={scanState}
        data-testid={`host-card-${host.hostId}`}
        className="nimbus-spotlight-card nimbus-preserve-3d relative flex h-full flex-col justify-between rounded-2xl p-5"
      >
        {/* Animated Scanline Sweep Overlay during Placement Scan */}
        {isScanning && (
          <div
            aria-hidden="true"
            className="nimbus-scanline-sweep pointer-events-none absolute inset-y-0 left-0 w-1/2"
            style={{
              background:
                'linear-gradient(90deg, transparent 0%, var(--accent-primary-soft) 50%, transparent 100%)',
            }}
          />
        )}

        <div className="relative z-10 space-y-4">
          {/* Blade Header */}
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <div
                className="nimbus-well flex h-10 w-10 items-center justify-center rounded-xl"
                style={{
                  color: isSelected ? 'var(--status-ok)' : 'var(--accent-cyan)',
                }}
              >
                <Server className="h-5 w-5" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3
                    className="font-mono text-base font-bold"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    {host.hostId}
                  </h3>
                  <span
                    className="rounded-full border px-2 py-0.5 text-[11px]"
                    style={{
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    {host.name}
                  </span>
                  {isSelected && (
                    <span
                      className="rounded-full px-2 py-0.5 font-mono text-[10px] font-bold uppercase"
                      style={{
                        backgroundColor: 'var(--status-ok-soft)',
                        color: 'var(--status-ok-text)',
                      }}
                    >
                      TARGET HOST
                    </span>
                  )}
                </div>
                <p
                  className="mt-0.5 font-mono text-[11px] tabular-nums"
                  style={{ color: 'var(--text-muted)' }}
                >
                  Physical {host.physicalCores}C/{host.physicalRamGb}G → Virtual{' '}
                  {host.virtualVcpu} vCPU / {host.virtualRamGb} GB
                </p>
              </div>
            </div>

            <div className="flex flex-col items-end gap-1 font-mono text-[11px] tabular-nums">
              <span
                className="rounded-full border px-2.5 py-0.5 font-semibold"
                style={
                  host.runningVmCount > 0
                    ? {
                        borderColor: 'var(--status-ok)',
                        backgroundColor: 'var(--status-ok-soft)',
                        color: 'var(--status-ok-text)',
                      }
                    : {
                        borderColor: 'var(--border-subtle)',
                        backgroundColor: 'var(--bg-surface-muted)',
                        color: 'var(--text-muted)',
                      }
                }
              >
                {host.runningVmCount} RUN • {host.stoppedVmCount} STOP
              </span>
              {isOvercommitZone && (
                <span
                  className="rounded-full px-2 py-0.5 text-[10px] font-semibold"
                  style={{
                    backgroundColor: 'var(--status-warn-soft)',
                    color: 'var(--status-warn-text)',
                  }}
                >
                  1.5x CPU Overcommit
                </span>
              )}
            </div>
          </div>

          {/* Dual-Zone CPU & Strict RAM Hairline Gauges */}
          <div
            className="grid grid-cols-1 gap-3 border-y py-3.5 sm:grid-cols-2"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            <div>
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium" style={{ color: 'var(--text-secondary)' }}>
                  Virtual vCPU (1.5x)
                </span>
                <span
                  data-testid={`host-${host.hostId}-vcpu-usage`}
                  className="font-mono font-semibold tabular-nums"
                  style={{ color: 'var(--text-primary)' }}
                >
                  {host.usedVcpu} / {host.virtualVcpu}
                </span>
              </div>
              <div
                className="relative mt-2 h-2 w-full overflow-hidden rounded-full"
                style={{ backgroundColor: 'var(--bg-surface-muted)' }}
              >
                <div
                  aria-hidden="true"
                  style={{
                    left: `${physicalBoundaryPct}%`,
                    width: `${100 - physicalBoundaryPct}%`,
                    backgroundColor: 'var(--status-warn-soft)',
                  }}
                  className="absolute inset-y-0"
                />
                <div
                  title="16 Physical Core Boundary (Overcommit above)"
                  style={{
                    left: `${physicalBoundaryPct}%`,
                    backgroundColor: 'var(--text-secondary)',
                  }}
                  className="absolute top-0 bottom-0 z-10 w-0.5 opacity-60"
                />
                <motion.div
                  initial={false}
                  animate={{ scaleX: cpuBarPct / 100 }}
                  transition={SPRING_GAUGE}
                  style={{
                    transformOrigin: 'left',
                    backgroundColor: getGaugeColor(cpuBarPct, isOvercommitZone),
                  }}
                  className="relative z-10 h-full w-full rounded-full"
                />
              </div>
              <div
                className="mt-1.5 flex items-center justify-between font-mono text-[11px] tabular-nums"
                style={{ color: 'var(--text-muted)' }}
              >
                <span>{host.cpuUtilizationPct}% used</span>
                <span style={{ color: 'var(--status-ok-text)' }}>
                  {host.freeVcpu} vCPU free
                </span>
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium" style={{ color: 'var(--text-secondary)' }}>
                  RAM (1.0x Strict)
                </span>
                <span
                  data-testid={`host-${host.hostId}-ram-usage`}
                  className="font-mono font-semibold tabular-nums"
                  style={{ color: 'var(--text-primary)' }}
                >
                  {host.usedRamGb} / {host.virtualRamGb} GB
                </span>
              </div>
              <div
                className="relative mt-2 h-2 w-full overflow-hidden rounded-full"
                style={{ backgroundColor: 'var(--bg-surface-muted)' }}
              >
                <motion.div
                  initial={false}
                  animate={{ scaleX: ramBarPct / 100 }}
                  transition={SPRING_GAUGE}
                  style={{
                    transformOrigin: 'left',
                    backgroundColor: getGaugeColor(ramBarPct),
                  }}
                  className="h-full w-full rounded-full"
                />
              </div>
              <div
                className="mt-1.5 flex items-center justify-between font-mono text-[11px] tabular-nums"
                style={{ color: 'var(--text-muted)' }}
              >
                <span>{host.ramUtilizationPct}% used</span>
                <span style={{ color: 'var(--status-ok-text)' }}>
                  {host.freeRamGb} GB free
                </span>
              </div>
            </div>
          </div>

          {/* Elevated 3D VM Capsules (layoutId animates cross-host flight!) */}
          <div className="space-y-2" style={{ transform: 'translateZ(18px)' }}>
            <div
              className="flex items-center justify-between font-mono text-[11px] uppercase tracking-wider"
              style={{ color: 'var(--text-muted)' }}
            >
              <span>
                Scoped VMs on {host.hostId} ({host.vms.length})
              </span>
              {persona.role === 'tenant' && <span>Other tenants hidden</span>}
            </div>

            {host.vms.length === 0 ? (
              <div
                className="rounded-xl border border-dashed px-3 py-3 text-center text-xs"
                style={{
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-muted)',
                }}
              >
                {host.runningVmCount + host.stoppedVmCount > 0 &&
                persona.role === 'tenant'
                  ? 'No VMs belonging to your tenant on this host.'
                  : 'Host idle — zero active or stopped VMs placed.'}
              </div>
            ) : (
              <div className="flex flex-wrap gap-2">
                {host.vms.map((vm) => {
                  const isRunning = vm.status === 'RUNNING';
                  const isHighlighted = recentPlacementVmId === vm.id;
                  return (
                    <motion.div
                      key={vm.id}
                      layoutId={vmFlightLayoutId(vm.id)}
                      transition={SPRING_FLIGHT}
                      data-testid={`host-vm-pill-${vm.id}`}
                      data-vm-name={vm.name}
                      className="flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs"
                      style={{
                        borderColor: isHighlighted
                          ? 'var(--status-ok)'
                          : isRunning
                            ? 'var(--border-strong)'
                            : 'var(--border-subtle)',
                        backgroundColor: isHighlighted
                          ? 'var(--status-ok-soft)'
                          : isRunning
                            ? 'var(--accent-primary-soft)'
                            : 'var(--bg-surface-muted)',
                        color: 'var(--text-primary)',
                      }}
                    >
                      <span
                        className="h-2 w-2 rounded-full"
                        style={{
                          backgroundColor: isRunning
                            ? 'var(--status-ok)'
                            : 'var(--status-warn)',
                        }}
                      />
                      <span className="font-semibold">{vm.name}</span>
                      <span
                        className="rounded-full px-1.5 py-0.5 font-mono text-[10px]"
                        style={{
                          backgroundColor: 'var(--bg-surface)',
                          color: 'var(--text-secondary)',
                        }}
                      >
                        {vm.tenantId}
                      </span>
                      <span
                        className="font-mono text-[11px] tabular-nums"
                        style={{ color: 'var(--text-secondary)' }}
                      >
                        {vm.vcpu}C/{vm.ramGb}G
                      </span>
                      {!isRunning && (
                        <span
                          className="rounded-full px-1.5 py-0.5 font-mono text-[10px] font-semibold"
                          style={{
                            backgroundColor: 'var(--status-warn-soft)',
                            color: 'var(--status-warn-text)',
                          }}
                        >
                          STOPPED
                        </span>
                      )}
                    </motion.div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </motion.section>
    </div>
  );
}

export function HostDashboard({
  config,
  hosts,
  persona,
  policyLoading,
  onChangePolicy,
  onOpenCreateVm,
  recentPlacement,
}: HostDashboardProps) {
  const shouldReduceMotion = useReducedMotion();
  const activePolicy = config?.placementPolicy ?? 'best-fit';

  const totalPhysicalCores = hosts.reduce((s, h) => s + h.physicalCores, 0);
  const totalPhysicalRam = hosts.reduce((s, h) => s + h.physicalRamGb, 0);
  const totalVirtualVcpu = hosts.reduce((s, h) => s + h.virtualVcpu, 0);
  const totalVirtualRam = hosts.reduce((s, h) => s + h.virtualRamGb, 0);
  const totalUsedVcpu = hosts.reduce((s, h) => s + h.usedVcpu, 0);
  const totalFreeVcpu = hosts.reduce((s, h) => s + h.freeVcpu, 0);
  const totalUsedRam = hosts.reduce((s, h) => s + h.usedRamGb, 0);
  const totalFreeRam = hosts.reduce((s, h) => s + h.freeRamGb, 0);
  const totalRunningVms = hosts.reduce((s, h) => s + h.runningVmCount, 0);
  const totalStoppedVms = hosts.reduce((s, h) => s + h.stoppedVmCount, 0);

  const rollingUsedVcpu = useRollingNumber(totalUsedVcpu, {
    duration: 0.35,
    decimals: Number.isInteger(totalUsedVcpu) ? 0 : 1,
  });
  const rollingUsedRam = useRollingNumber(totalUsedRam, {
    duration: 0.35,
    decimals: Number.isInteger(totalUsedRam) ? 0 : 1,
  });
  const rollingRunningVms = useRollingNumber(totalRunningVms, {
    duration: 0.3,
    decimals: 0,
  });

  const [expandedSliceId, setExpandedSliceId] = useState<string>('host-01');
  const [scanStates, setScanStates] = useState<Record<string, HostScanState>>({});
  const [scanActive, setScanActive] = useState(false);
  const [scanWinnerId, setScanWinnerId] = useState<string | null>(null);
  const [scanLabel, setScanLabel] = useState<string | null>(null);
  const scanTimersRef = useRef<number[]>([]);

  const clearScanTimers = useCallback(() => {
    for (const timer of scanTimersRef.current) {
      window.clearTimeout(timer);
    }
    scanTimersRef.current = [];
  }, []);

  const orderedHosts = useMemo(
    () => [...hosts].sort((a, b) => a.sortOrder - b.sortOrder),
    [hosts],
  );
  const orderedHostIds = useMemo(
    () => orderedHosts.map((h) => h.hostId),
    [orderedHosts],
  );

  const runPlacementScan = useCallback(
    (winnerHostId: string | null, label: string) => {
      clearScanTimers();
      if (orderedHostIds.length === 0 || !winnerHostId) return;

      setExpandedSliceId(winnerHostId);

      if (shouldReduceMotion) {
        setScanActive(true);
        setScanWinnerId(winnerHostId);
        setScanLabel(label);
        setScanStates(
          Object.fromEntries(
            orderedHostIds.map((id) => [id, id === winnerHostId ? 'selected' : 'idle']),
          ),
        );
        const resetTimer = window.setTimeout(() => {
          setScanActive(false);
          setScanStates({});
          setScanWinnerId(null);
          setScanLabel(null);
        }, 2000);
        scanTimersRef.current.push(resetTimer);
        return;
      }

      setScanActive(true);
      setScanWinnerId(winnerHostId);
      setScanLabel(label);

      const stepMs = 135;
      orderedHostIds.forEach((hostId, index) => {
        const t = window.setTimeout(() => {
          setScanStates((prev) => {
            const next: Record<string, HostScanState> = { ...prev };
            for (let i = 0; i < index; i++) {
              const prevId = orderedHostIds[i];
              next[prevId] = prevId === winnerHostId ? 'selected' : 'idle';
            }
            next[hostId] = 'scanning';
            return next;
          });
        }, index * stepMs);
        scanTimersRef.current.push(t);
      });

      const resolveAt = orderedHostIds.length * stepMs + 40;
      const resolveTimer = window.setTimeout(() => {
        setScanStates(
          Object.fromEntries(
            orderedHostIds.map((id) => [id, id === winnerHostId ? 'selected' : 'idle']),
          ),
        );
      }, resolveAt);
      scanTimersRef.current.push(resolveTimer);

      const settleTimer = window.setTimeout(() => {
        setScanActive(false);
        setScanStates({});
        setScanWinnerId(null);
        setScanLabel(null);
      }, resolveAt + 2100);
      scanTimersRef.current.push(settleTimer);
    },
    [clearScanTimers, orderedHostIds, shouldReduceMotion],
  );

  useEffect(() => {
    if (!recentPlacement) return;
    runPlacementScan(
      recentPlacement.hostId,
      `Placed ${recentPlacement.vmName ?? recentPlacement.vmId} on ${recentPlacement.hostId} (${recentPlacement.policy.toUpperCase()})`,
    );
  }, [recentPlacement, runPlacementScan]);

  useEffect(() => () => clearScanTimers(), [clearScanTimers]);

  const handleReplayScan = () => {
    const targetId =
      recentPlacement?.hostId ?? pickSimulatedTargetHost(hosts, activePolicy);
    const policy = recentPlacement?.policy ?? activePolicy;
    runPlacementScan(
      targetId,
      `${policy.toUpperCase()} scan selected ${targetId ?? 'host-01'}`,
    );
  };

  return (
    <div className="space-y-8" data-testid="host-dashboard-view">
      {/* Top Toolbar: Open Title + Policy Switcher + Scan Trigger */}
      <div
        className="flex flex-col gap-4 border-b pb-5 sm:flex-row sm:items-end sm:justify-between"
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span
              className="font-mono text-[11px] font-semibold uppercase tracking-widest"
              style={{ color: 'var(--accent-cyan)' }}
            >
              02 · Spatial Cluster Observatory
            </span>
            <span
              className="rounded-full border px-2.5 py-0.5 font-mono text-[11px]"
              style={{
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-secondary)',
              }}
            >
              {hosts.length} Hosts · {config?.cluster.cpuOvercommitRatio ?? 1.5}x CPU ·{' '}
              {config?.cluster.ramOvercommitRatio ?? 1.0}x RAM
            </span>
          </div>
          <h2
            className="mt-1.5 font-display text-2xl font-bold tracking-tight sm:text-3xl"
            style={{ color: 'var(--text-primary)' }}
          >
            Physical &amp; Virtual Host Blades
          </h2>
          <p className="mt-1 text-xs" style={{ color: 'var(--text-secondary)' }}>
            RAM is strictly 1.0x non-overcommitted. Stopped VMs release CPU &amp; RAM while staying pinned to their host.
          </p>
        </div>

        {/* Controls: Replay Scan + Placement Policy Pill */}
        <div className="flex flex-wrap items-center gap-3">
          <motion.button
            {...BUTTON_INTERACTION}
            type="button"
            onClick={handleReplayScan}
            data-testid="replay-placement-scan-btn"
            className="inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors"
            style={{
              backgroundColor: 'var(--bg-surface)',
              color: scanActive ? 'var(--accent-cyan)' : 'var(--text-primary)',
              borderColor: scanActive ? 'var(--border-strong)' : 'var(--border-default)',
            }}
          >
            <Radar className={`h-3.5 w-3.5 ${scanActive ? 'animate-spin' : ''}`} />
            <span>Replay Placement Scan</span>
          </motion.button>

          <div className="flex items-center gap-2">
            <span className="font-mono text-[11px]" style={{ color: 'var(--text-muted)' }}>
              Policy:
            </span>
            {persona.role === 'admin' ? (
              <div
                className="nimbus-well inline-flex rounded-full p-1"
                role="group"
                aria-label="Placement policy selector"
              >
                {(['best-fit', 'first-fit'] as PlacementPolicy[]).map((pol) => {
                  const active = activePolicy === pol;
                  return (
                    <button
                      key={pol}
                      type="button"
                      disabled={policyLoading}
                      onClick={() => onChangePolicy(pol)}
                      data-testid={`policy-toggle-${pol}`}
                      className="relative rounded-full px-3 py-1 font-mono text-xs font-semibold uppercase tracking-wide transition-colors"
                      style={{
                        color: active ? 'var(--cta-text)' : 'var(--text-secondary)',
                      }}
                    >
                      {active && (
                        <motion.div
                          layoutId={LAYOUT_IDS.POLICY_ACTIVE_PILL}
                          transition={SPRING_LAYOUT}
                          className="absolute inset-0 rounded-full"
                          style={{ backgroundColor: 'var(--cta-bg)' }}
                        />
                      )}
                      <span className="relative z-10">{pol}</span>
                    </button>
                  );
                })}
              </div>
            ) : (
              <span
                data-testid="policy-readonly-badge"
                className="inline-flex items-center gap-1.5 rounded-full border px-3 py-1 font-mono text-xs font-semibold uppercase"
                style={{
                  borderColor: 'var(--border-default)',
                  color: 'var(--accent-cyan)',
                }}
              >
                <ShieldAlert className="h-3.5 w-3.5" style={{ color: 'var(--text-muted)' }} />
                {activePolicy} (Admin only)
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Placement Scan Telemetry Strip */}
      {scanLabel && (
        <div
          data-testid="placement-scan-banner"
          className="flex flex-wrap items-center justify-between gap-2 rounded-full border px-4 py-2 font-mono text-xs"
          style={{
            borderColor: 'var(--border-strong)',
            backgroundColor: 'var(--accent-primary-soft)',
            color: 'var(--accent-cyan)',
          }}
        >
          <span className="flex items-center gap-2 font-semibold">
            <Radar className="h-4 w-4" />
            <span>{scanLabel}</span>
          </span>
          {scanWinnerId && (
            <span
              className="rounded-full px-2.5 py-0.5 text-[11px] font-bold"
              style={{
                backgroundColor: 'var(--status-ok-soft)',
                color: 'var(--status-ok-text)',
              }}
            >
              WINNER: {scanWinnerId}
            </span>
          )}
        </div>
      )}

      {/* Open Typographic KPI Strip (Zero heavy boxes — negative space + hairline dividers) */}
      <div
        className="grid grid-cols-1 gap-6 border-b pb-6 sm:grid-cols-2 lg:grid-cols-4 lg:gap-0 lg:divide-x"
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        <div className="lg:pr-6">
          <div
            className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-wider"
            style={{ color: 'var(--text-muted)' }}
          >
            <Cpu className="h-3.5 w-3.5" style={{ color: 'var(--accent-cyan)' }} />
            <span>Cluster vCPU Allocation</span>
          </div>
          <div
            data-testid="kpi-cluster-vcpu"
            className="mt-2 font-display text-3xl font-bold tracking-tight tabular-nums sm:text-4xl"
            style={{ color: 'var(--text-primary)' }}
          >
            {rollingUsedVcpu} / {totalVirtualVcpu}
          </div>
          <div
            className="mt-1.5 flex items-center gap-3 font-mono text-[11px] tabular-nums"
            style={{ color: 'var(--text-muted)' }}
          >
            <span>{totalPhysicalCores} physical cores</span>
            <span style={{ color: 'var(--status-ok-text)' }}>{totalFreeVcpu} free</span>
          </div>
        </div>

        <div className="lg:px-6" style={{ borderColor: 'var(--border-subtle)' }}>
          <div
            className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-wider"
            style={{ color: 'var(--text-muted)' }}
          >
            <HardDrive className="h-3.5 w-3.5" style={{ color: 'var(--accent-primary)' }} />
            <span>Cluster RAM Allocation</span>
          </div>
          <div
            data-testid="kpi-cluster-ram"
            className="mt-2 font-display text-3xl font-bold tracking-tight tabular-nums sm:text-4xl"
            style={{ color: 'var(--text-primary)' }}
          >
            {rollingUsedRam} / {totalVirtualRam} GB
          </div>
          <div
            className="mt-1.5 flex items-center gap-3 font-mono text-[11px] tabular-nums"
            style={{ color: 'var(--text-muted)' }}
          >
            <span>{totalPhysicalRam} GB physical (1.0x)</span>
            <span style={{ color: 'var(--status-ok-text)' }}>{totalFreeRam} GB free</span>
          </div>
        </div>

        <div className="lg:px-6" style={{ borderColor: 'var(--border-subtle)' }}>
          <div
            className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-wider"
            style={{ color: 'var(--text-muted)' }}
          >
            <Layers className="h-3.5 w-3.5" style={{ color: 'var(--status-ok)' }} />
            <span>Active Fleet Footprint</span>
          </div>
          <div
            data-testid="kpi-cluster-vms"
            className="mt-2 font-display text-3xl font-bold tracking-tight tabular-nums sm:text-4xl"
            style={{ color: 'var(--text-primary)' }}
          >
            {rollingRunningVms} Running
          </div>
          <div
            className="mt-1.5 flex items-center gap-3 font-mono text-[11px] tabular-nums"
            style={{ color: 'var(--text-muted)' }}
          >
            <span>{totalStoppedVms} Stopped</span>
            <span style={{ color: 'var(--accent-cyan)' }}>
              {persona.role === 'admin' ? 'Cluster-wide' : `Tenant: ${persona.tenantId}`}
            </span>
          </div>
        </div>

        <div
          className="flex flex-col justify-between lg:pl-6"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div
            className="font-mono text-[11px] uppercase tracking-wider"
            style={{ color: 'var(--text-muted)' }}
          >
            Metering &amp; Quick Dispatch
          </div>
          <div
            className="mt-2 font-mono text-sm font-semibold tabular-nums"
            style={{ color: 'var(--text-secondary)' }}
          >
            {config?.billing.currencySymbol ?? '₹'}
            {config?.billing.vcpuPerHourRate ?? 3}/vCPU-hr ·{' '}
            {config?.billing.currencySymbol ?? '₹'}
            {config?.billing.ramGbPerHourRate ?? 0.5}/GB-hr
          </div>
          <motion.button
            {...BUTTON_INTERACTION}
            type="button"
            onClick={onOpenCreateVm}
            className="mt-3 inline-flex w-fit items-center gap-1.5 rounded-full px-4 py-2 text-xs font-bold transition-opacity"
            style={{
              backgroundColor: 'var(--cta-bg)',
              color: 'var(--cta-text)',
            }}
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Launch Workload</span>
          </motion.button>
        </div>
      </div>

      {/* Skiper Horizontal Expanding Host Slice Bar (skiper52 pattern) */}
      {orderedHosts.length > 0 && (
        <div className="space-y-2.5">
          <div className="flex items-center justify-between font-mono text-[11px]">
            <span style={{ color: 'var(--text-muted)' }}>
              HOST CAPACITY ACCORDION — CLICK A SLICE TO EXPAND TELEMETRY
            </span>
            <span style={{ color: 'var(--text-secondary)' }}>
              Focused: <strong>{expandedSliceId}</strong>
            </span>
          </div>
          <div
            className="flex flex-col gap-2 md:flex-row"
            data-testid="host-accordion-strip"
          >
            {orderedHosts.map((host) => {
              const expanded = expandedSliceId === host.hostId;
              const isOvercommit = host.usedVcpu > host.physicalCores;
              return (
                <motion.button
                  key={host.hostId}
                  layout
                  transition={ACCORDION_SLICE_TRANSITION}
                  type="button"
                  onClick={() => setExpandedSliceId(host.hostId)}
                  data-testid={`host-slice-${host.hostId}`}
                  className={`relative flex flex-col justify-between overflow-hidden rounded-2xl border p-3.5 text-left transition-colors ${
                    expanded ? 'md:flex-[3.2]' : 'md:flex-[1]'
                  }`}
                  style={{
                    backgroundColor: expanded
                      ? 'var(--bg-surface-elevated)'
                      : 'var(--bg-surface)',
                    borderColor: expanded ? 'var(--border-strong)' : 'var(--border-subtle)',
                  }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className="font-mono text-xs font-bold"
                      style={{ color: expanded ? 'var(--accent-cyan)' : 'var(--text-primary)' }}
                    >
                      {host.hostId}
                    </span>
                    <span
                      className="font-mono text-[11px] tabular-nums"
                      style={{
                        color: isOvercommit ? 'var(--status-warn-text)' : 'var(--text-muted)',
                      }}
                    >
                      {host.cpuUtilizationPct}%
                    </span>
                  </div>

                  {expanded ? (
                    <div className="mt-3 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] tabular-nums">
                        <span style={{ color: 'var(--text-secondary)' }}>
                          {host.usedVcpu}/{host.virtualVcpu} vCPU · {host.usedRamGb}/
                          {host.virtualRamGb} GB RAM
                        </span>
                        <span style={{ color: 'var(--status-ok-text)' }}>
                          {host.runningVmCount} active · {host.freeVcpu}C/{host.freeRamGb}G free
                        </span>
                      </div>
                      <div
                        className="relative h-2 w-full overflow-hidden rounded-full"
                        style={{ backgroundColor: 'var(--bg-surface-muted)' }}
                      >
                        <div
                          style={{
                            left: `${(host.physicalCores / Math.max(1, host.virtualVcpu)) * 100}%`,
                            backgroundColor: 'var(--text-muted)',
                          }}
                          className="absolute inset-y-0 z-10 w-0.5 opacity-60"
                        />
                        <motion.div
                          initial={false}
                          animate={{ scaleX: Math.min(100, host.cpuUtilizationPct) / 100 }}
                          transition={SPRING_GAUGE}
                          style={{
                            transformOrigin: 'left',
                            backgroundColor: getGaugeColor(
                              host.cpuUtilizationPct,
                              isOvercommit,
                            ),
                          }}
                          className="h-full w-full rounded-full"
                        />
                      </div>
                    </div>
                  ) : (
                    <div
                      className="mt-2 font-mono text-[10px] tabular-nums"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      {host.usedVcpu}C · {host.runningVmCount} VM
                    </div>
                  )}
                </motion.button>
              );
            })}
          </div>
        </div>
      )}

      {/* 4 × 3D Tilt Spotlight Host Blades with Shared LayoutGroup for Live Migration */}
      <LayoutGroup id="host-vm-migration-group">
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          {hosts.map((host) => (
            <HostTiltBlade
              key={host.hostId}
              host={host}
              persona={persona}
              scanState={scanStates[host.hostId] ?? 'idle'}
              recentPlacementVmId={recentPlacement?.vmId}
            />
          ))}
        </div>
      </LayoutGroup>
    </div>
  );
}
