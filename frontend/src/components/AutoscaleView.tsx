import {
  Activity,
  Cpu,
  Flame,
  Gauge,
  Plus,
  Server,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  nimbusApi,
  normalizeRejection,
  type AutoscaleGroupDto,
  type ClusterConfigDto,
  type PersonaState,
  type RejectionPayload,
} from '../api/client';
import {
  BUTTON_INTERACTION,
  SPRING_GAUGE,
  SPRING_TACTILE,
  STAGGER_CONTAINER,
  STAGGER_ITEM,
  SVG_PATH_DRAW,
  useSpotlightPointer,
} from '../styles/motion';
import { RejectionBanner } from './RejectionBanner';

interface AutoscaleViewProps {
  persona: PersonaState;
  config: ClusterConfigDto | null;
  onClusterChanged: () => Promise<void>;
  refreshTick?: number;
}

interface ScaleHistoryEntry {
  id: string;
  groupName: string;
  simulatedLoadPct: number;
  action: string;
  reason: string;
  timestamp: string;
}

const CHART_LEFT = 28;
const CHART_WIDTH = 544;

function pctToChartX(pct: number): number {
  const clamped = Math.max(0, Math.min(100, pct));
  return CHART_LEFT + (clamped / 100) * CHART_WIDTH;
}

interface AutoscaleGroupCardProps {
  group: AutoscaleGroupDto;
  simLoad: number;
  isBusy: boolean;
  onChangeLoad: (loadPct: number) => void;
  onEvaluate: (loadOverride?: number) => void;
}

function AutoscaleGroupCard({
  group,
  simLoad,
  isBusy,
  onChangeLoad,
  onEvaluate,
}: AutoscaleGroupCardProps) {
  const { ref, rotateX, rotateY, handleMouseMove, handleMouseLeave } =
    useSpotlightPointer<HTMLDivElement>({ maxTiltDeg: 2.5 });

  const scaleInX = pctToChartX(group.scaleInThreshold);
  const targetX = pctToChartX(group.targetCpuPct);
  const scaleOutX = pctToChartX(group.scaleOutThreshold);
  const needleX = pctToChartX(simLoad);
  const endX = pctToChartX(100);

  const loadZone =
    simLoad > group.scaleOutThreshold
      ? 'OUT'
      : simLoad < group.scaleInThreshold
        ? 'IN'
        : 'STEADY';

  const zoneColors =
    loadZone === 'OUT'
      ? {
          border: 'border-[var(--status-warn)]/40',
          bg: 'bg-[var(--status-warn-soft)]',
          text: 'text-[var(--status-warn-text)]',
          stroke: 'var(--status-warn)',
          label: 'SPIKE → SCALE-OUT ZONE',
        }
      : loadZone === 'IN'
        ? {
            border: 'border-[var(--status-ok)]/40',
            bg: 'bg-[var(--status-ok-soft)]',
            text: 'text-[var(--status-ok-text)]',
            stroke: 'var(--status-ok)',
            label: 'COOL → SCALE-IN ZONE',
          }
        : {
            border: 'border-[var(--accent-primary)]/40',
            bg: 'bg-[var(--accent-primary-soft)]',
            text: 'text-[var(--accent-cyan)]',
            stroke: 'var(--accent-cyan)',
            label: 'STEADY DEADBAND',
          };

  const hysteresisPath = `M ${CHART_LEFT} 88 L ${scaleInX} 88 L ${scaleInX} 58 L ${scaleOutX} 58 L ${scaleOutX} 26 L ${endX} 26`;

  return (
    <div className="nimbus-perspective">
      <motion.div
        ref={ref}
        onMouseMove={handleMouseMove}
        onMouseLeave={handleMouseLeave}
        style={{ rotateX, rotateY }}
        data-testid={`asg-card-${group.id}`}
        className="nimbus-spotlight-card nimbus-preserve-3d space-y-5 rounded-2xl p-5 sm:p-6"
      >
        {/* Card Header */}
        <div className="relative z-10 flex flex-wrap items-start justify-between gap-4 border-b border-[var(--border-subtle)] pb-4">
          <div>
            <div className="flex items-center gap-2.5">
              <h3 className="font-display text-lg font-semibold tracking-tight text-[var(--text-primary)]">
                {group.name}
              </h3>
              <span className="rounded-full border border-[var(--border-subtle)] px-2.5 py-0.5 font-mono text-[11px] text-[var(--accent-cyan)]">
                {group.tenantId}
              </span>
            </div>
            <p className="mt-1 font-mono text-xs text-[var(--text-secondary)] tabular-nums">
              {group.vcpuPerReplica} vCPU / {group.ramGbPerReplica} GB · {group.osImageId} · Bounds [{group.minReplicas}..{group.maxReplicas}]
            </p>
          </div>

          <div className="flex items-center gap-5 font-mono tabular-nums">
            <div className="text-right">
              <div className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                Active Replicas
              </div>
              <div
                data-testid={`asg-replicas-${group.id}`}
                className="font-display text-2xl font-semibold text-[var(--status-ok-text)]"
              >
                {group.activeReplicas} / {group.maxReplicas}
              </div>
            </div>
            <div className="h-8 w-px bg-[var(--border-subtle)]" />
            <div className="text-right">
              <div className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                Hysteresis Band
              </div>
              <div className="mt-0.5 text-xs font-medium text-[var(--text-primary)]">
                &lt;{group.scaleInThreshold}% IN · &gt;{group.scaleOutThreshold}% OUT
              </div>
            </div>
          </div>
        </div>

        {/* Interactive SVG Hysteresis Band Chart */}
        <div className="relative z-10 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)]/75 p-3.5">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Cpu className="h-3.5 w-3.5 text-[var(--accent-cyan)]" />
              <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.16em] text-[var(--text-secondary)]">
                Hysteresis Control Envelope
              </span>
            </div>
            <span
              className={`rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-semibold ${zoneColors.border} ${zoneColors.bg} ${zoneColors.text}`}
            >
              {zoneColors.label}
            </span>
          </div>

          <svg
            viewBox="0 0 600 116"
            className="h-28 w-full cursor-pointer select-none"
            role="img"
            aria-label={`Hysteresis band chart for ${group.name}: scale in below ${group.scaleInThreshold}%, target ${group.targetCpuPct}%, scale out above ${group.scaleOutThreshold}%, current load ${simLoad}%`}
            onClick={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              const relX = ((e.clientX - rect.left) / rect.width) * 600;
              const pct = Math.round(((relX - CHART_LEFT) / CHART_WIDTH) * 100);
              onChangeLoad(Math.max(0, Math.min(100, pct)));
            }}
          >
            {/* Cool Band */}
            <rect
              x={CHART_LEFT}
              y={14}
              width={Math.max(0, scaleInX - CHART_LEFT)}
              height={82}
              rx={4}
              fill="var(--status-ok-soft)"
            />
            {/* Steady Deadband */}
            <rect
              x={scaleInX}
              y={14}
              width={Math.max(0, scaleOutX - scaleInX)}
              height={82}
              fill="var(--accent-primary-soft)"
            />
            {/* Spike Band */}
            <rect
              x={scaleOutX}
              y={14}
              width={Math.max(0, endX - scaleOutX)}
              height={82}
              rx={4}
              fill="var(--status-warn-soft)"
            />

            <line
              x1={scaleInX}
              y1={14}
              x2={scaleInX}
              y2={96}
              stroke="var(--status-ok)"
              strokeWidth={1.25}
              strokeDasharray="3 3"
            />
            <line
              x1={targetX}
              y1={18}
              x2={targetX}
              y2={96}
              stroke="var(--accent-cyan)"
              strokeWidth={1.25}
              strokeDasharray="2 4"
            />
            <line
              x1={scaleOutX}
              y1={14}
              x2={scaleOutX}
              y2={96}
              stroke="var(--status-warn)"
              strokeWidth={1.25}
              strokeDasharray="3 3"
            />

            {/* Hysteresis Step Curve */}
            <motion.path
              d={hysteresisPath}
              fill="none"
              stroke="var(--accent-primary)"
              strokeWidth={2}
              strokeLinecap="round"
              strokeLinejoin="round"
              variants={SVG_PATH_DRAW}
              initial="hidden"
              animate="visible"
            />

            {/* Live Animated Gauge Bar & Needle */}
            <motion.rect
              x={CHART_LEFT}
              y={96}
              height={4}
              rx={2}
              initial={false}
              animate={{ width: Math.max(4, needleX - CHART_LEFT) }}
              transition={SPRING_GAUGE}
              fill={zoneColors.stroke}
            />
            <motion.g
              initial={false}
              animate={{ x: needleX - CHART_LEFT }}
              transition={SPRING_GAUGE}
            >
              <line
                x1={CHART_LEFT}
                y1={10}
                x2={CHART_LEFT}
                y2={100}
                stroke={zoneColors.stroke}
                strokeWidth={2}
              />
              <circle
                cx={CHART_LEFT}
                cy={12}
                r={5}
                fill={zoneColors.stroke}
                stroke="var(--bg-surface)"
                strokeWidth={2}
              />
            </motion.g>

            {/* Axis Labels */}
            <text
              x={CHART_LEFT + 6}
              y={27}
              fill="var(--status-ok-text)"
              fontSize={9}
              fontFamily="var(--font-mono)"
              fontWeight={600}
            >
              COOL &lt;{group.scaleInThreshold}%
            </text>
            <text
              x={targetX}
              y={27}
              textAnchor="middle"
              fill="var(--accent-cyan)"
              fontSize={9}
              fontFamily="var(--font-mono)"
              fontWeight={600}
            >
              TARGET {group.targetCpuPct}%
            </text>
            <text
              x={endX - 6}
              y={27}
              textAnchor="end"
              fill="var(--status-warn-text)"
              fontSize={9}
              fontFamily="var(--font-mono)"
              fontWeight={600}
            >
              SPIKE &gt;{group.scaleOutThreshold}%
            </text>
            <text
              x={CHART_LEFT}
              y={112}
              fill="var(--text-muted)"
              fontSize={9}
              fontFamily="var(--font-mono)"
            >
              0%
            </text>
            <text
              x={scaleInX}
              y={112}
              textAnchor="middle"
              fill="var(--status-ok-text)"
              fontSize={9}
              fontFamily="var(--font-mono)"
            >
              {group.scaleInThreshold}%
            </text>
            <text
              x={scaleOutX}
              y={112}
              textAnchor="middle"
              fill="var(--status-warn-text)"
              fontSize={9}
              fontFamily="var(--font-mono)"
            >
              {group.scaleOutThreshold}%
            </text>
            <text
              x={endX}
              y={112}
              textAnchor="end"
              fill="var(--text-muted)"
              fontSize={9}
              fontFamily="var(--font-mono)"
            >
              100%
            </text>
          </svg>
        </div>

        {/* Animated Replica Node Pool */}
        <div className="relative z-10 space-y-2.5">
          <div className="flex items-center justify-between font-mono text-[11px] text-[var(--text-secondary)]">
            <span className="flex items-center gap-1.5">
              <Server className="h-3.5 w-3.5 text-[var(--accent-cyan)]" />
              <span>
                Replica Pool ({group.activeReplicas} active / {group.maxReplicas} max)
              </span>
            </span>
            <span className="text-[var(--text-muted)]">Min floor: {group.minReplicas}</span>
          </div>

          <motion.div
            variants={STAGGER_CONTAINER}
            initial="hidden"
            animate="visible"
            className="grid grid-cols-2 gap-2.5 sm:grid-cols-4"
          >
            <AnimatePresence mode="popLayout">
              {Array.from({ length: group.maxReplicas }).map((_, idx) => {
                const isActive = idx < group.activeReplicas;
                const replicaVm = group.replicas?.[idx];
                const isMinFloor = idx < group.minReplicas;

                if (!isActive) {
                  return (
                    <motion.div
                      key={`standby-${group.id}-${idx}`}
                      layout
                      initial={{ opacity: 0.45 }}
                      animate={{ opacity: 0.7 }}
                      transition={SPRING_TACTILE}
                      className="flex flex-col justify-between rounded-xl border border-dashed border-[var(--border-subtle)] px-3 py-2 font-mono text-[11px] text-[var(--text-muted)]"
                    >
                      <div className="flex items-center justify-between">
                        <span>Slot #{idx + 1}</span>
                        <span className="text-[10px]">STANDBY</span>
                      </div>
                      <span className="mt-1 text-[10px] opacity-70">Headroom</span>
                    </motion.div>
                  );
                }

                return (
                  <motion.div
                    key={replicaVm?.id ?? `replica-${group.id}-${idx}`}
                    layout
                    variants={STAGGER_ITEM}
                    initial="hidden"
                    animate="visible"
                    exit={{ opacity: 0, scale: 0.92 }}
                    transition={SPRING_TACTILE}
                    className="flex flex-col justify-between rounded-xl border border-[var(--status-ok)]/35 bg-[var(--status-ok-soft)] px-3 py-2 font-mono text-[11px]"
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--status-ok-text)]">
                        <span
                          className="h-1.5 w-1.5 rounded-full"
                          style={{ backgroundColor: 'var(--status-ok)' }}
                        />
                        <span className="truncate">
                          {replicaVm?.name ?? `Replica #${idx + 1}`}
                        </span>
                      </span>
                      {isMinFloor && (
                        <span className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)]/80 px-1.5 py-0.5 text-[9px] font-semibold text-[var(--text-secondary)]">
                          MIN
                        </span>
                      )}
                    </div>
                    <div className="mt-1 flex items-center justify-between text-[10px] text-[var(--text-secondary)]">
                      <span>
                        {group.vcpuPerReplica}c / {group.ramGbPerReplica}G
                      </span>
                      <span>{replicaVm?.hostId ?? 'RUNNING'}</span>
                    </div>
                  </motion.div>
                );
              })}
            </AnimatePresence>
          </motion.div>
        </div>

        {/* Live Load Simulator Controls */}
        <div className="relative z-10 border-t border-[var(--border-subtle)] pt-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="flex items-center gap-2 text-xs font-medium text-[var(--text-secondary)]">
              <Gauge className="h-4 w-4 text-[var(--accent-cyan)]" />
              Simulated CPU Load:
              <span className="font-mono text-sm font-semibold text-[var(--text-primary)] tabular-nums">
                {simLoad}%
              </span>
            </span>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={isBusy}
                onClick={() =>
                  onEvaluate(Math.max(0, group.scaleInThreshold - 10))
                }
                className="inline-flex items-center gap-1 rounded-full border border-[var(--status-ok)]/35 bg-[var(--status-ok-soft)] px-3 py-1 text-xs font-medium text-[var(--status-ok-text)] transition-opacity hover:opacity-85 disabled:opacity-50"
              >
                <TrendingDown className="h-3.5 w-3.5" />
                Cool Load
              </button>
              <button
                type="button"
                disabled={isBusy}
                onClick={() =>
                  onEvaluate(Math.min(100, group.scaleOutThreshold + 15))
                }
                data-testid={`asg-spike-btn-${group.id}`}
                className="inline-flex items-center gap-1 rounded-full border border-[var(--status-warn)]/35 bg-[var(--status-warn-soft)] px-3 py-1 text-xs font-medium text-[var(--status-warn-text)] transition-opacity hover:opacity-85 disabled:opacity-50"
              >
                <Flame className="h-3.5 w-3.5" />
                Spike Load
              </button>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => onEvaluate()}
                data-testid={`asg-evaluate-btn-${group.id}`}
                className="inline-flex items-center gap-1 rounded-full bg-[var(--cta-bg)] px-3.5 py-1 text-xs font-semibold text-[var(--cta-text)] transition-opacity hover:opacity-90 disabled:opacity-50"
              >
                <TrendingUp className="h-3.5 w-3.5" />
                {isBusy ? 'Evaluating...' : 'Evaluate Load'}
              </button>
            </div>
          </div>

          <input
            type="range"
            min={0}
            max={100}
            value={simLoad}
            onChange={(e) => onChangeLoad(Number(e.target.value))}
            data-testid={`asg-load-slider-${group.id}`}
            className="mt-3 w-full accent-[var(--accent-primary)]"
          />
        </div>
      </motion.div>
    </div>
  );
}

export function AutoscaleView({
  persona,
  config,
  onClusterChanged,
  refreshTick,
}: AutoscaleViewProps) {
  const osImages = config?.osImages ?? [];
  const [groups, setGroups] = useState<AutoscaleGroupDto[]>([]);
  const [loading, setLoading] = useState(false);
  const [rejection, setRejection] = useState<RejectionPayload | null>(null);
  const [history, setHistory] = useState<ScaleHistoryEntry[]>([]);

  const [name, setName] = useState('dbms-web-pool');
  const [tenantId, setTenantId] = useState(
    persona.role === 'tenant' ? persona.tenantId : 'cs-3b',
  );
  const [osImageId, setOsImageId] = useState(osImages[0]?.id ?? 'ubuntu-24.04-lts');
  const [vcpuPerReplica, setVcpuPerReplica] = useState('2');
  const [ramGbPerReplica, setRamGbPerReplica] = useState('4');
  const [minReplicas, setMinReplicas] = useState('1');
  const [maxReplicas, setMaxReplicas] = useState('4');
  const [targetCpuPct, setTargetCpuPct] = useState('65');
  const [creating, setCreating] = useState(false);

  const [loadInputs, setLoadInputs] = useState<Record<string, number>>({});
  const [evaluatingId, setEvaluatingId] = useState<string | null>(null);

  useEffect(() => {
    if (persona.role === 'tenant' && persona.tenantId) {
      setTenantId(persona.tenantId);
    }
  }, [persona.role, persona.tenantId]);

  useEffect(() => {
    if (!osImageId && osImages.length > 0) {
      setOsImageId(osImages[0].id);
    }
  }, [osImages, osImageId]);

  const loadGroups = useCallback(
    async (silent = false) => {
      if (!silent) {
        setLoading(true);
      }
      try {
        const data = await nimbusApi.listAutoscaleGroups(persona);
        setGroups(data);
        setLoadInputs((prev) => {
          const next = { ...prev };
          for (const g of data) {
            if (next[g.id] === undefined) {
              next[g.id] = g.currentLoadPct;
            }
          }
          return next;
        });
      } catch (err) {
        const rej = normalizeRejection(err);
        if (!silent && rej.status !== 404) {
          setRejection(rej);
        }
      } finally {
        if (!silent) {
          setLoading(false);
        }
      }
    },
    [persona],
  );

  useEffect(() => {
    void loadGroups();
  }, [loadGroups]);

  const loadGroupsRef = useRef(loadGroups);
  loadGroupsRef.current = loadGroups;
  const isInitialSyncRef = useRef(true);
  const selfClusterUpdateRef = useRef(false);

  useEffect(() => {
    if (!config && refreshTick === undefined) return;
    if (isInitialSyncRef.current) {
      isInitialSyncRef.current = false;
      return;
    }
    if (selfClusterUpdateRef.current) {
      selfClusterUpdateRef.current = false;
      return;
    }
    void loadGroupsRef.current(true);
  }, [config, refreshTick]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setRejection(null);
    setCreating(true);
    try {
      await nimbusApi.createAutoscaleGroup(persona, {
        name: name.trim(),
        tenantId: persona.role === 'tenant' ? persona.tenantId : tenantId.trim(),
        osImageId,
        vcpuPerReplica: Number(vcpuPerReplica),
        ramGbPerReplica: Number(ramGbPerReplica),
        minReplicas: Number(minReplicas),
        maxReplicas: Number(maxReplicas),
        targetCpuPct: Number(targetCpuPct),
      });
      selfClusterUpdateRef.current = true;
      await Promise.all([loadGroups(), onClusterChanged()]);
    } catch (err) {
      setRejection(normalizeRejection(err));
    } finally {
      setCreating(false);
    }
  };

  const handleEvaluate = async (group: AutoscaleGroupDto, loadOverride?: number) => {
    const loadPct = loadOverride ?? loadInputs[group.id] ?? group.currentLoadPct;
    setLoadInputs((prev) => ({ ...prev, [group.id]: loadPct }));
    setEvaluatingId(group.id);
    setRejection(null);

    try {
      const res = await nimbusApi.evaluateAutoscaleGroup(persona, group.id, loadPct);
      setHistory((prev) => [
        {
          id: `${Date.now()}-${Math.random()}`,
          groupName: group.name,
          simulatedLoadPct: loadPct,
          action: res.action ?? res.outcome ?? 'EVALUATED',
          reason:
            res.reason ??
            `Load ${loadPct}% evaluated against hysteresis [${group.scaleInThreshold}%, ${group.scaleOutThreshold}%].`,
          timestamp: new Date().toLocaleTimeString(),
        },
        ...prev.slice(0, 14),
      ]);
      selfClusterUpdateRef.current = true;
      await Promise.all([loadGroups(), onClusterChanged()]);
    } catch (err) {
      const rej = normalizeRejection(err);
      setRejection(rej);
      setHistory((prev) => [
        {
          id: `${Date.now()}-${Math.random()}`,
          groupName: group.name,
          simulatedLoadPct: loadPct,
          action: `BLOCKED (${rej.code})`,
          reason: rej.reason,
          timestamp: new Date().toLocaleTimeString(),
        },
        ...prev.slice(0, 14),
      ]);
      await loadGroups();
    } finally {
      setEvaluatingId(null);
    }
  };

  return (
    <div className="space-y-6" data-testid="autoscale-view">
      {/* Open Typographic Header */}
      <div className="border-b border-[var(--border-subtle)] pb-4">
        <div className="flex items-center gap-2">
          <Activity className="h-4 w-4 text-[var(--accent-cyan)]" />
          <span className="font-mono text-[10px] uppercase tracking-[0.2em] text-[var(--text-muted)]">
            Elasticity &amp; Hysteresis Control
          </span>
        </div>
        <h2 className="mt-1 font-display text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
          Auto-Scaling Simulator
        </h2>
        <p className="mt-1 text-xs text-[var(--text-secondary)]">
          Scale-out triggers above{' '}
          <span className="font-mono font-semibold text-[var(--status-warn-text)]">
            target + 10%
          </span>
          ; scale-in triggers below{' '}
          <span className="font-mono font-semibold text-[var(--status-ok-text)]">
            target - 15%
          </span>
          . Every replica respects cluster capacity, exam mode, and lab quotas.
        </p>
      </div>

      {rejection && (
        <RejectionBanner
          rejection={rejection}
          onDismiss={() => setRejection(null)}
          testIdPrefix="autoscale-rejection"
        />
      )}

      {/* Hairline Create Auto-Scale Group Form */}
      <form
        onSubmit={handleCreate}
        data-testid="asg-create-form"
        className="space-y-4 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-display text-sm font-semibold text-[var(--text-primary)]">
            Create Auto-Scaling Group
          </h3>
          <span className="font-mono text-[11px] text-[var(--text-muted)]">
            Initial min replicas deploy immediately
          </span>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label className="mb-1 block text-xs text-[var(--text-secondary)]">
              Group Name
            </label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              data-testid="asg-name"
              className="nimbus-input w-full rounded-xl px-3 py-2 text-xs"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-[var(--text-secondary)]">
              Tenant ID
            </label>
            <input
              type="text"
              required
              disabled={persona.role === 'tenant'}
              value={persona.role === 'tenant' ? persona.tenantId : tenantId}
              onChange={(e) => setTenantId(e.target.value)}
              data-testid="asg-tenant"
              className="nimbus-input w-full rounded-xl px-3 py-2 font-mono text-xs disabled:opacity-70"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-[var(--text-secondary)]">
              OS Image
            </label>
            <select
              value={osImageId}
              onChange={(e) => setOsImageId(e.target.value)}
              data-testid="asg-os"
              className="nimbus-input w-full rounded-xl px-3 py-2 text-xs"
            >
              {osImages.map((img) => (
                <option key={img.id} value={img.id}>
                  {img.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs text-[var(--text-secondary)]">
              Target CPU %
            </label>
            <input
              type="number"
              min={20}
              max={90}
              required
              value={targetCpuPct}
              onChange={(e) => setTargetCpuPct(e.target.value)}
              data-testid="asg-target"
              className="nimbus-input w-full rounded-xl px-3 py-2 font-mono text-xs tabular-nums"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-[var(--text-secondary)]">
              vCPU / Replica
            </label>
            <input
              type="number"
              min={1}
              required
              value={vcpuPerReplica}
              onChange={(e) => setVcpuPerReplica(e.target.value)}
              data-testid="asg-vcpu"
              className="nimbus-input w-full rounded-xl px-3 py-2 font-mono text-xs tabular-nums"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-[var(--text-secondary)]">
              RAM GB / Replica
            </label>
            <input
              type="number"
              min={1}
              required
              value={ramGbPerReplica}
              onChange={(e) => setRamGbPerReplica(e.target.value)}
              data-testid="asg-ram"
              className="nimbus-input w-full rounded-xl px-3 py-2 font-mono text-xs tabular-nums"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-[var(--text-secondary)]">
              Min Replicas
            </label>
            <input
              type="number"
              min={0}
              required
              value={minReplicas}
              onChange={(e) => setMinReplicas(e.target.value)}
              data-testid="asg-min"
              className="nimbus-input w-full rounded-xl px-3 py-2 font-mono text-xs tabular-nums"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-[var(--text-secondary)]">
              Max Replicas
            </label>
            <input
              type="number"
              min={1}
              required
              value={maxReplicas}
              onChange={(e) => setMaxReplicas(e.target.value)}
              data-testid="asg-max"
              className="nimbus-input w-full rounded-xl px-3 py-2 font-mono text-xs tabular-nums"
            />
          </div>
        </div>

        <div className="flex justify-end">
          <motion.button
            {...BUTTON_INTERACTION}
            type="submit"
            disabled={creating}
            data-testid="asg-create-btn"
            className="inline-flex items-center gap-1.5 rounded-full bg-[var(--cta-bg)] px-5 py-2 text-xs font-semibold text-[var(--cta-text)] transition-opacity hover:opacity-90 disabled:opacity-50"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{creating ? 'Provisioning Group...' : 'Create Auto-Scale Group'}</span>
          </motion.button>
        </div>
      </form>

      {/* Active Auto-Scale Groups */}
      <div className="space-y-4">
        {loading && groups.length === 0 ? (
          <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-8 text-center text-sm text-[var(--text-secondary)]">
            Loading auto-scaling groups...
          </div>
        ) : groups.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-[var(--border-subtle)] p-10 text-center text-sm text-[var(--text-muted)]">
            No auto-scaling groups configured for this scope yet.
          </div>
        ) : (
          groups.map((group) => (
            <AutoscaleGroupCard
              key={group.id}
              group={group}
              simLoad={loadInputs[group.id] ?? group.currentLoadPct}
              isBusy={evaluatingId === group.id}
              onChangeLoad={(loadPct) =>
                setLoadInputs((prev) => ({ ...prev, [group.id]: loadPct }))
              }
              onEvaluate={(override) => void handleEvaluate(group, override)}
            />
          ))
        )}
      </div>

      {/* Hairline Scaling Decision Stream */}
      {history.length > 0 && (
        <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
          <h3 className="mb-3 font-display text-sm font-semibold text-[var(--text-primary)]">
            Recent Scaling Decisions
          </h3>
          <div className="divide-y divide-[var(--border-subtle)] font-mono text-xs">
            {history.map((item) => (
              <div
                key={item.id}
                className="flex flex-wrap items-center justify-between gap-2 py-2.5"
              >
                <div className="flex items-center gap-2">
                  <span className="text-[var(--text-muted)]">{item.timestamp}</span>
                  <span className="font-semibold text-[var(--text-primary)]">
                    {item.groupName}
                  </span>
                  <span className="rounded-full bg-[var(--accent-primary-soft)] px-2 py-0.5 text-[11px] text-[var(--accent-cyan)]">
                    Load {item.simulatedLoadPct}%
                  </span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                      item.action.includes('BLOCKED')
                        ? 'bg-[var(--status-danger-soft)] text-[var(--status-danger-text)]'
                        : 'bg-[var(--status-ok-soft)] text-[var(--status-ok-text)]'
                    }`}
                  >
                    {item.action}
                  </span>
                </div>
                <span className="text-[var(--text-secondary)]">{item.reason}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
