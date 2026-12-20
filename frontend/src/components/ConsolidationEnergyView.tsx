import {
  ArrowRight,
  CheckCircle2,
  Leaf,
  Play,
  Power,
  PowerOff,
  ShieldAlert,
  Zap,
} from 'lucide-react';
import { motion } from 'motion/react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  nimbusApi,
  normalizeRejection,
  type ConsolidationPlanDto,
  type HostDto,
  type PersonaState,
  type RejectionPayload,
} from '../api/client';
import {
  BUTTON_INTERACTION,
  CLUSTER_PULSE_TRANSITION,
  SPRING_FLIGHT,
  SPRING_GAUGE,
  SPRING_TACTILE,
  consolidationVmLayoutId,
  useRollingNumber,
  useSpotlightPointer,
} from '../styles/motion';
import { RejectionBanner } from './RejectionBanner';

interface ConsolidationEnergyViewProps {
  persona: PersonaState;
  autoTriggerKey: number;
  onApplied: () => Promise<void>;
  hosts?: HostDto[];
  refreshTick?: number;
}

interface PackingVmChip {
  id: string;
  name: string;
  tenantId: string;
  vcpu: number;
  ramGb: number;
  migratingFrom?: string;
  migratingTo?: string;
}

interface PackingHostColumn {
  hostId: string;
  name: string;
  virtualVcpu: number;
  beforeWatts: number;
  beforeVcpu: number;
  beforeState: 'active' | 'idle';
  beforeVms: PackingVmChip[];
  afterWatts: number;
  afterVcpu: number;
  afterState: 'active' | 'idle' | 'standby';
  afterVms: PackingVmChip[];
}

const DEFAULT_HOST_IDS = ['host-01', 'host-02', 'host-03', 'host-04'];

interface SpotlightPackingHostCardProps {
  mode: 'before' | 'after';
  host: PackingHostColumn;
  maxHostWatts: number;
  attachSharedLayoutId: boolean;
}

function SpotlightPackingHostCard({
  mode,
  host,
  maxHostWatts,
  attachSharedLayoutId,
}: SpotlightPackingHostCardProps) {
  const { ref, rotateX, rotateY, handleMouseMove, handleMouseLeave } =
    useSpotlightPointer<HTMLDivElement>({ maxTiltDeg: 3 });

  const isAfter = mode === 'after';
  const isStandby = isAfter && host.afterState === 'standby';
  const watts = isAfter ? (isStandby ? 0 : host.afterWatts) : host.beforeWatts;
  const wattPct = isStandby
    ? 0
    : Math.min(100, Math.round((watts / maxHostWatts) * 100));
  const chips = isAfter ? host.afterVms : host.beforeVms;

  return (
    <div className="nimbus-perspective">
      <motion.div
        ref={ref}
        onMouseMove={handleMouseMove}
        onMouseLeave={handleMouseLeave}
        style={{ rotateX, rotateY }}
        animate={{ opacity: isStandby ? 0.52 : 1 }}
        transition={SPRING_TACTILE}
        className={`nimbus-spotlight-card nimbus-preserve-3d flex h-full flex-col justify-between gap-2.5 rounded-2xl p-3.5 transition-colors ${
          isStandby
            ? 'border-dashed border-[var(--border-default)] bg-[var(--bg-surface-muted)]'
            : isAfter
              ? 'border-[var(--status-eco)]/35'
              : ''
        }`}
      >
        <div className="relative z-10 flex items-center justify-between gap-1">
          <span className="font-mono text-xs font-semibold text-[var(--text-primary)]">
            {host.hostId}
          </span>
          {isStandby ? (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--status-eco)]/40 bg-[var(--status-eco-soft)] px-2.5 py-0.5 font-mono text-[10px] font-bold text-[var(--status-eco-text)]">
              <motion.span
                animate={{ opacity: [0.45, 1, 0.45] }}
                transition={CLUSTER_PULSE_TRANSITION}
                className="inline-flex"
              >
                <PowerOff className="h-2.5 w-2.5" />
              </motion.span>
              STANDBY (0W)
            </span>
          ) : isAfter ? (
            <span className="inline-flex items-center gap-1 rounded-full border border-[var(--status-ok)]/35 bg-[var(--status-ok-soft)] px-2 py-0.5 font-mono text-[10px] font-semibold text-[var(--status-ok-text)]">
              <Power className="h-2.5 w-2.5" />
              {watts} W
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] px-2 py-0.5 font-mono text-[10px] font-semibold text-[var(--text-secondary)]">
              <Power className="h-2.5 w-2.5 text-[var(--status-warn)]" />
              {watts} W
            </span>
          )}
        </div>

        <div className="relative z-10 h-1 w-full overflow-hidden rounded-full bg-[var(--bg-surface-muted)]">
          <motion.div
            initial={false}
            animate={{ width: `${wattPct}%` }}
            transition={SPRING_GAUGE}
            className="h-full rounded-full"
            style={{
              backgroundColor: isStandby
                ? 'var(--text-muted)'
                : isAfter
                  ? 'var(--status-eco)'
                  : 'var(--status-warn)',
            }}
          />
        </div>

        <div className="relative z-10 flex min-h-[34px] flex-wrap gap-1.5">
          {isStandby ? (
            <span className="font-mono text-[10px] text-[var(--text-muted)]">
              Vacated · Powered down to 0 W
            </span>
          ) : chips.length === 0 ? (
            <span className="font-mono text-[10px] text-[var(--text-muted)]">
              {isAfter ? `${host.afterVcpu} vCPU active` : `Idle baseline (${watts} W)`}
            </span>
          ) : (
            chips.map((vm) => {
              const isLeaving = !isAfter && Boolean(vm.migratingTo);
              const isMigratedIn = isAfter && Boolean(vm.migratingFrom);

              return (
                <motion.div
                  key={`${mode}-chip-${vm.id}`}
                  layoutId={
                    attachSharedLayoutId ? consolidationVmLayoutId(vm.id) : undefined
                  }
                  transition={SPRING_FLIGHT}
                  className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-semibold ${
                    isLeaving
                      ? 'border-[var(--accent-cyan)]/45 bg-[var(--accent-primary-soft)] text-[var(--accent-cyan)]'
                      : isMigratedIn
                        ? 'border-[var(--status-eco)]/45 bg-[var(--status-eco-soft)] text-[var(--status-eco-text)]'
                        : isAfter
                          ? 'border-[var(--status-ok)]/35 bg-[var(--status-ok-soft)] text-[var(--status-ok-text)]'
                          : 'border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] text-[var(--text-primary)]'
                  }`}
                >
                  <span className="max-w-[82px] truncate">{vm.name}</span>
                  <span className="opacity-75">{vm.vcpu}c</span>
                  {isLeaving && (
                    <span className="text-[9px] opacity-90">→ {vm.migratingTo}</span>
                  )}
                  {isMigratedIn && (
                    <span className="text-[9px] opacity-90">← {vm.migratingFrom}</span>
                  )}
                </motion.div>
              );
            })
          )}
        </div>
      </motion.div>
    </div>
  );
}

export function ConsolidationEnergyView({
  persona,
  autoTriggerKey,
  onApplied,
  hosts,
  refreshTick,
}: ConsolidationEnergyViewProps) {
  const [plan, setPlan] = useState<ConsolidationPlanDto | null>(null);
  const [hostsSnapshot, setHostsSnapshot] = useState<HostDto[]>([]);
  const [loadingPlan, setLoadingPlan] = useState(false);
  const [applying, setApplying] = useState(false);
  const [appliedBanner, setAppliedBanner] = useState<string | null>(null);
  const [rejection, setRejection] = useState<RejectionPayload | null>(null);
  const [packingViewMode, setPackingViewMode] = useState<'split' | 'before' | 'after'>('split');
  const viewRef = useRef<HTMLDivElement | null>(null);
  const lastSilentSyncAtRef = useRef(0);

  const standbyHostIds = useMemo(
    () => (plan ? plan.standbyHostIds ?? plan.vacatedHostIds ?? [] : []),
    [plan],
  );
  const animatedCurrentWatts = useRollingNumber(plan?.currentTotalWatts ?? 0, {
    decimals: 0,
  });
  const animatedPlannedWatts = useRollingNumber(plan?.plannedTotalWatts ?? 0, {
    decimals: 0,
  });
  const animatedWattsSaved = useRollingNumber(plan?.wattsSaved ?? 0, {
    decimals: 0,
  });
  const animatedStandbyCount = useRollingNumber(standbyHostIds.length, {
    decimals: 0,
  });
  const animatedInrSaved = useRollingNumber(plan?.monthlyInrSaved ?? 0, {
    decimals: 2,
  });
  const animatedCo2 = useRollingNumber(plan?.co2KgSavedPerMonth ?? 0, {
    decimals: 2,
  });

  const computePlan = useCallback(
    async (clearBanner = true, silent = false) => {
      if (!silent) {
        setLoadingPlan(true);
        setRejection(null);
      }
      if (clearBanner) {
        setAppliedBanner(null);
      }
      try {
        const [data, hostData] = await Promise.all([
          nimbusApi.planConsolidation(persona),
          nimbusApi.getHosts(persona).catch(() => [] as HostDto[]),
        ]);
        setPlan(data);
        setHostsSnapshot(hostData);
      } catch (err) {
        if (!silent) {
          setRejection(normalizeRejection(err));
        }
      } finally {
        if (!silent) {
          setLoadingPlan(false);
        }
      }
    },
    [persona],
  );

  useEffect(() => {
    if (persona.role === 'admin') {
      void computePlan(true);
    }
  }, [persona.role, autoTriggerKey, computePlan]);

  // Keep consolidation plan fresh when optional hosts prop updates, when global Sync runs,
  // or when the user scrolls into Chapter 4 after deploying/modifying VMs.
  const isInitialSyncRef = useRef(true);
  useEffect(() => {
    if (isInitialSyncRef.current) {
      isInitialSyncRef.current = false;
      return;
    }
    if (persona.role === 'admin') {
      void computePlan(false, true);
    }
  }, [hosts, refreshTick, persona.role, computePlan]);

  useEffect(() => {
    if (persona.role !== 'admin') return;

    const triggerSilentRefresh = () => {
      const now = Date.now();
      if (now - lastSilentSyncAtRef.current < 400) return;
      lastSilentSyncAtRef.current = now;
      void computePlan(false, true);
    };

    const el = viewRef.current;
    let wasIntersecting = false;
    let observer: IntersectionObserver | null = null;
    if (el && typeof IntersectionObserver !== 'undefined') {
      observer = new IntersectionObserver(
        (entries) => {
          const entry = entries[0];
          if (!entry) return;
          if (entry.isIntersecting && !wasIntersecting) {
            triggerSilentRefresh();
          }
          wasIntersecting = entry.isIntersecting;
        },
        { threshold: 0.05 },
      );
      observer.observe(el);
    }

    let syncTimer: number | null = null;
    const handleDocumentClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('[data-testid="global-refresh-btn"]')) {
        if (syncTimer !== null) window.clearTimeout(syncTimer);
        syncTimer = window.setTimeout(() => {
          triggerSilentRefresh();
        }, 250);
      }
    };
    document.addEventListener('click', handleDocumentClick);

    return () => {
      observer?.disconnect();
      document.removeEventListener('click', handleDocumentClick);
      if (syncTimer !== null) window.clearTimeout(syncTimer);
    };
  }, [persona.role, computePlan]);

  const handleApply = async () => {
    setApplying(true);
    setRejection(null);
    setAppliedBanner(null);
    try {
      const res = await nimbusApi.applyConsolidation(persona, plan?.planFingerprint);
      const migCount = (res.migrations ?? []).length;
      if (res.plan) {
        setPlan(res.plan);
        const latestHosts = await nimbusApi.getHosts(persona).catch(() => [] as HostDto[]);
        setHostsSnapshot(latestHosts);
      } else {
        await computePlan(false);
      }
      await onApplied();
      setAppliedBanner(
        `Applied ${migCount} live migration(s) atomically and transitioned idle hosts to standby.`,
      );
    } catch (err) {
      setRejection(normalizeRejection(err));
    } finally {
      setApplying(false);
    }
  };

  const hostComparison = useMemo<PackingHostColumn[]>(() => {
    if (!plan) return [];
    const migrations = plan.migrations ?? [];
    const migByVmId = new Map(migrations.map((m) => [m.vmId, m]));
    const hostMap = new Map(hostsSnapshot.map((h) => [h.hostId, h]));
    const planHostMap = new Map((plan.hosts ?? []).map((h) => [h.hostId, h]));

    const orderedIds =
      plan.hosts && plan.hosts.length > 0
        ? plan.hosts.map((h) => h.hostId)
        : hostsSnapshot.length > 0
          ? [...hostsSnapshot].sort((a, b) => a.sortOrder - b.sortOrder).map((h) => h.hostId)
          : DEFAULT_HOST_IDS;

    return orderedIds.map((hostId) => {
      const liveHost = hostMap.get(hostId);
      const planHost = planHostMap.get(hostId);
      const virtualVcpu = liveHost?.virtualVcpu ?? 24;

      const beforeVms: PackingVmChip[] = [];
      if (liveHost) {
        for (const vm of liveHost.vms) {
          if (vm.status !== 'RUNNING') continue;
          const mig = migByVmId.get(vm.id);
          beforeVms.push({
            id: vm.id,
            name: vm.name,
            tenantId: vm.tenantId,
            vcpu: vm.vcpu,
            ramGb: vm.ramGb,
            migratingFrom: mig?.fromHostId,
            migratingTo: mig?.toHostId,
          });
        }
      } else {
        for (const mig of migrations) {
          if (mig.fromHostId === hostId) {
            beforeVms.push({
              id: mig.vmId,
              name: mig.vmName ?? mig.vmId.slice(0, 8),
              tenantId: mig.tenantId ?? 'tenant',
              vcpu: mig.vcpu ?? 1,
              ramGb: mig.ramGb ?? 1,
              migratingFrom: mig.fromHostId,
              migratingTo: mig.toHostId,
            });
          }
        }
      }

      const afterVms: PackingVmChip[] = [];
      if (liveHost) {
        for (const vm of liveHost.vms) {
          if (vm.status !== 'RUNNING') continue;
          const mig = migByVmId.get(vm.id);
          if (!mig || mig.toHostId === hostId) {
            afterVms.push({
              id: vm.id,
              name: vm.name,
              tenantId: vm.tenantId,
              vcpu: vm.vcpu,
              ramGb: vm.ramGb,
            });
          }
        }
      }
      for (const mig of migrations) {
        if (mig.toHostId === hostId && !afterVms.some((v) => v.id === mig.vmId)) {
          afterVms.push({
            id: mig.vmId,
            name: mig.vmName ?? mig.vmId.slice(0, 8),
            tenantId: mig.tenantId ?? 'tenant',
            vcpu: mig.vcpu ?? 1,
            ramGb: mig.ramGb ?? 1,
            migratingFrom: mig.fromHostId,
            migratingTo: mig.toHostId,
          });
        }
      }

      const isVacatedOrStandby =
        standbyHostIds.includes(hostId) ||
        planHost?.after.state === 'standby' ||
        (afterVms.length === 0 && (planHost?.after.powerWatts ?? 0) === 0);

      const beforeVcpu =
        planHost?.before.usedVcpu ?? beforeVms.reduce((sum, v) => sum + v.vcpu, 0);
      const afterVcpu =
        planHost?.after.usedVcpu ?? afterVms.reduce((sum, v) => sum + v.vcpu, 0);

      return {
        hostId,
        name: planHost?.name ?? liveHost?.name ?? hostId,
        virtualVcpu,
        beforeWatts:
          planHost?.before.powerWatts ?? (beforeVms.length > 0 ? 110 + beforeVcpu * 8 : 65),
        beforeVcpu,
        beforeState: planHost?.before.state ?? (beforeVms.length > 0 ? 'active' : 'idle'),
        beforeVms,
        afterWatts: isVacatedOrStandby ? 0 : planHost?.after.powerWatts ?? 110 + afterVcpu * 8,
        afterVcpu,
        afterState: isVacatedOrStandby
          ? 'standby'
          : planHost?.after.state ?? (afterVms.length > 0 ? 'active' : 'idle'),
        afterVms,
      };
    });
  }, [plan, hostsSnapshot, standbyHostIds]);

  const maxHostWatts = useMemo(() => {
    const peak = hostComparison.reduce(
      (max, h) => Math.max(max, h.beforeWatts, h.afterWatts),
      200,
    );
    return Math.max(200, peak);
  }, [hostComparison]);

  if (persona.role !== 'admin') {
    return (
      <div
        data-testid="consolidation-admin-only"
        className="rounded-2xl border border-[var(--status-warn)]/40 bg-[var(--status-warn-soft)] p-6"
      >
        <div className="flex items-center gap-3">
          <ShieldAlert className="h-6 w-6 shrink-0 text-[var(--status-warn)]" />
          <div>
            <h2 className="font-display text-base font-semibold text-[var(--text-primary)]">
              Administrator Privileges Required
            </h2>
            <p className="mt-1 text-xs text-[var(--text-secondary)]">
              Energy modeling &amp; cluster consolidation moves workloads across hosts and places vacated hosts into standby. Switch to the Admin persona to compute or apply a consolidation plan.
            </p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div ref={viewRef} className="space-y-7" data-testid="consolidation-view">
      {/* Open Typographic Header & Actions */}
      <div className="flex flex-col gap-4 border-b border-[var(--border-subtle)] pb-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <Leaf className="h-4 w-4 text-[var(--status-eco)]" />
            <span className="font-mono text-[10px] uppercase tracking-[0.2em] text-[var(--text-muted)]">
              Green Bin-Packing &amp; Standby Power-Down
            </span>
          </div>
          <h2 className="mt-1 font-display text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
            Green Consolidation Planner
          </h2>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            First-Fit Decreasing bin-packing consolidates RUNNING VMs onto fewer blades so vacated hosts enter{' '}
            <span className="font-mono font-semibold text-[var(--status-eco-text)]">
              STANDBY (0W)
            </span>
            .
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <motion.button
            {...BUTTON_INTERACTION}
            type="button"
            disabled={loadingPlan}
            onClick={() => void computePlan()}
            data-testid="consolidation-plan-btn"
            className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-default)] bg-[var(--bg-surface)] px-4 py-2 text-xs font-semibold text-[var(--text-primary)] transition-colors hover:border-[var(--accent-primary)] disabled:opacity-50"
          >
            <Zap className="h-3.5 w-3.5 text-[var(--status-warn)]" />
            <span>{loadingPlan ? 'Calculating...' : 'Compute Plan'}</span>
          </motion.button>

          <motion.button
            {...BUTTON_INTERACTION}
            type="button"
            disabled={applying || !plan || (plan.migrations ?? []).length === 0}
            onClick={() => void handleApply()}
            data-testid="consolidation-apply-btn"
            className="inline-flex items-center gap-1.5 rounded-full bg-[var(--cta-bg)] px-5 py-2 text-xs font-semibold text-[var(--cta-text)] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Play className="h-3.5 w-3.5" />
            <span>{applying ? 'Applying...' : 'Apply Consolidation'}</span>
          </motion.button>
        </div>
      </div>

      {rejection && (
        <RejectionBanner
          rejection={rejection}
          onDismiss={() => setRejection(null)}
          testIdPrefix="consolidation-rejection"
        />
      )}

      {appliedBanner && (
        <motion.div
          initial={{ opacity: 0, y: -4 }}
          animate={{ opacity: 1, y: 0 }}
          transition={SPRING_TACTILE}
          data-testid="consolidation-applied-banner"
          className="flex items-center gap-2 rounded-2xl border border-[var(--status-eco)]/40 bg-[var(--status-eco-soft)] px-4 py-3 text-sm text-[var(--status-eco-text)]"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0 text-[var(--status-eco)]" />
          <span>{appliedBanner}</span>
        </motion.div>
      )}

      {plan && (
        <>
          {/* Open Typographic KPI Strip (No Boxy Walls) */}
          <div className="grid grid-cols-1 divide-y divide-[var(--border-subtle)] border-b border-[var(--border-subtle)] pb-6 sm:grid-cols-2 sm:divide-x sm:divide-y-0 xl:grid-cols-4">
            <div className="py-3 sm:pr-6">
              <div className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--text-muted)]">
                Power Draw Shift
              </div>
              <div
                data-testid="consolidation-watts"
                className="mt-2 font-display text-3xl font-semibold tracking-tight text-[var(--text-primary)] tabular-nums"
              >
                {animatedCurrentWatts} W → {animatedPlannedWatts} W
              </div>
              <div className="mt-1 font-mono text-xs text-[var(--status-eco-text)] tabular-nums">
                -{animatedWattsSaved} W instantaneous savings
              </div>
            </div>

            <div className="py-3 sm:px-6">
              <div className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--text-muted)]">
                Standby Blades
              </div>
              <div
                data-testid="consolidation-standby"
                className="mt-2 font-display text-3xl font-semibold tracking-tight text-[var(--accent-cyan)] tabular-nums"
              >
                {animatedStandbyCount} Host(s)
              </div>
              <div className="mt-1 truncate font-mono text-xs text-[var(--text-secondary)]">
                {standbyHostIds.length > 0
                  ? standbyHostIds.join(', ')
                  : 'None vacated'}
              </div>
            </div>

            <div className="py-3 sm:px-6">
              <div className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--text-muted)]">
                Monthly Electricity Saved
              </div>
              <div
                data-testid="consolidation-inr-saved"
                className="mt-2 font-display text-3xl font-semibold tracking-tight text-[var(--status-eco-text)] tabular-nums"
              >
                ₹{animatedInrSaved.toFixed(2)}/mo
              </div>
              <div className="mt-1 font-mono text-xs text-[var(--text-secondary)] tabular-nums">
                {plan.monthlyKwhSaved.toFixed(2)} kWh/mo · {plan.dailyKwhSaved.toFixed(2)} kWh/day
              </div>
            </div>

            <div className="py-3 sm:pl-6">
              <div className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--text-muted)]">
                Carbon Reduction
              </div>
              <div
                data-testid="consolidation-co2"
                className="mt-2 font-display text-3xl font-semibold tracking-tight text-[var(--status-eco-text)] tabular-nums"
              >
                {animatedCo2.toFixed(2)} kg CO₂/mo
              </div>
              <div className="mt-1 font-mono text-xs text-[var(--text-secondary)]">
                Grid factor: 0.82 kg/kWh
              </div>
            </div>
          </div>

          {/* Before / After 3D-Depth Packing Choreography */}
          <section
            aria-label="Before and after host packing comparison"
            className="space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-display text-base font-semibold text-[var(--text-primary)]">
                  Before / After Packing Choreography
                </h3>
                <p className="text-xs text-[var(--text-secondary)]">
                  Workloads pack tightly onto active blades while vacated hosts power down to{' '}
                  <span className="font-mono font-semibold text-[var(--status-eco-text)]">
                    STANDBY (0W)
                  </span>
                  .
                </p>
              </div>

              <div className="inline-flex rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1 font-mono text-[11px]">
                {(
                  [
                    { id: 'split', label: 'Side-by-Side' },
                    { id: 'before', label: 'Before' },
                    { id: 'after', label: 'After (Packed)' },
                  ] as const
                ).map((mode) => (
                  <button
                    key={mode.id}
                    type="button"
                    onClick={() => setPackingViewMode(mode.id)}
                    className={`rounded-full px-3 py-1 font-medium transition-colors ${
                      packingViewMode === mode.id
                        ? 'bg-[var(--cta-bg)] text-[var(--cta-text)]'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {mode.label}
                  </button>
                ))}
              </div>
            </div>

            <div
              className={`grid grid-cols-1 gap-5 ${
                packingViewMode === 'split' ? 'lg:grid-cols-2' : ''
              }`}
            >
              {/* BEFORE COLUMN */}
              {packingViewMode !== 'after' && (
                <div className="space-y-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]/50 p-4">
                  <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-2.5">
                    <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.16em] text-[var(--text-secondary)]">
                      Before Consolidation
                    </span>
                    <span className="font-mono text-xs font-semibold text-[var(--status-warn-text)] tabular-nums">
                      {plan.currentTotalWatts} W total
                    </span>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {hostComparison.map((host) => (
                      <SpotlightPackingHostCard
                        key={`before-${host.hostId}`}
                        mode="before"
                        host={host}
                        maxHostWatts={maxHostWatts}
                        attachSharedLayoutId={packingViewMode === 'before'}
                      />
                    ))}
                  </div>
                </div>
              )}

              {/* AFTER COLUMN */}
              {packingViewMode !== 'before' && (
                <div className="space-y-3 rounded-2xl border border-[var(--status-eco)]/25 bg-[var(--bg-surface)]/50 p-4">
                  <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-2.5">
                    <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.16em] text-[var(--status-eco-text)]">
                      After Consolidation (Packed Target)
                    </span>
                    <span className="font-mono text-xs font-semibold text-[var(--status-eco-text)] tabular-nums">
                      {plan.plannedTotalWatts} W total
                    </span>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {hostComparison.map((host) => (
                      <SpotlightPackingHostCard
                        key={`after-${host.hostId}`}
                        mode="after"
                        host={host}
                        maxHostWatts={maxHostWatts}
                        attachSharedLayoutId
                      />
                    ))}
                  </div>
                </div>
              )}
            </div>
          </section>

          {/* Hairline Planned Migration Steps */}
          <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
            <h3 className="mb-3 font-display text-sm font-semibold text-[var(--text-primary)]">
              Planned Live Migrations ({(plan.migrations ?? []).length})
            </h3>
            {(plan.migrations ?? []).length === 0 ? (
              <div className="rounded-xl border border-dashed border-[var(--border-subtle)] py-8 text-center text-sm text-[var(--text-muted)]">
                Cluster is already optimally packed — no migrations required.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table
                  className="w-full text-left font-mono text-xs"
                  data-testid="consolidation-migrations-table"
                >
                  <thead>
                    <tr className="border-b border-[var(--border-subtle)] text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
                      <th className="px-3 py-2.5 font-medium">VM</th>
                      <th className="px-3 py-2.5 font-medium">Tenant</th>
                      <th className="px-3 py-2.5 font-medium">Resources</th>
                      <th className="px-3 py-2.5 font-medium">Route</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)] text-[var(--text-primary)]">
                    {plan.migrations.map((m) => (
                      <tr
                        key={m.vmId}
                        className="transition-colors hover:bg-[var(--bg-surface-elevated)]"
                      >
                        <td className="px-3 py-2.5 font-semibold">
                          {m.vmName ?? m.vmId.slice(0, 8)}
                        </td>
                        <td className="px-3 py-2.5 text-[var(--text-secondary)]">
                          {m.tenantId ?? '—'}
                        </td>
                        <td className="px-3 py-2.5 tabular-nums">
                          {m.vcpu ?? '?'} vCPU / {m.ramGb ?? '?'} GB
                        </td>
                        <td className="px-3 py-2.5">
                          <span className="inline-flex items-center gap-1.5 text-[var(--accent-cyan)]">
                            <span>{m.fromHostId}</span>
                            <ArrowRight className="h-3.5 w-3.5" />
                            <span className="text-[var(--status-eco-text)]">{m.toHostId}</span>
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
