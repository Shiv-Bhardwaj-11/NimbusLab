import {
  ArrowRight,
  CheckCircle2,
  Cpu,
  GitBranch,
  HardDrive,
  IndianRupee,
  Lock,
  Rocket,
  Server,
  ShieldCheck,
  Sparkles,
  Terminal,
  Wand2,
} from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  nimbusApi,
  normalizeRejection,
  type ClusterConfigDto,
  type HostDto,
  type PersonaState,
  type PlacementPolicy,
  type RejectionPayload,
  type SizerRecommendationDto,
  type VmDto,
  type VmEventDto,
} from '../api/client';
import {
  BUTTON_INTERACTION,
  EASE_SWIFT,
  SPRING_GAUGE,
  SPRING_TACTILE,
  STAGE_STAGGER,
  SVG_PATH_DRAW,
  TELEMETRY_CARD_VARIANTS,
  getBlurRevealVariants,
  useSpotlightPointer,
} from '../styles/motion';
import { RejectionBanner } from './RejectionBanner';

export interface CreateVmResponse {
  vm: VmDto;
  events: VmEventDto[];
  placedHostId: string;
  policyUsed: PlacementPolicy;
}

export interface Stage1WorkloadStudioProps {
  config: ClusterConfigDto | null;
  hosts: HostDto[];
  persona: PersonaState;
  onCreated: (res: CreateVmResponse) => void;
  onGoToObservatory: () => void;
}

interface LabPresetChip {
  id: string;
  label: string;
  defaultName: string;
  prompt: string;
}

const LAB_PRESETS: LabPresetChip[] = [
  {
    id: 'python-lab',
    label: 'Python lab for 40 students',
    defaultName: 'python-lab-40',
    prompt: 'Python and Flask web lab server for 40 B.Tech students running concurrent exercises',
  },
  {
    id: 'docker-lab',
    label: 'Docker Microservices Lab',
    defaultName: 'docker-os-lab',
    prompt: 'Ubuntu lab VM for 30 students running Docker containers and microservices APIs',
  },
  {
    id: 'aiml-pod',
    label: 'AI/ML Jupyter Pod',
    defaultName: 'aiml-jupyter-pod',
    prompt: 'AI and machine learning Jupyter notebook lab pod for deep learning model training',
  },
  {
    id: 'dotnet-lab',
    label: 'Windows .NET Lab',
    defaultName: 'dotnet-win-lab',
    prompt: 'Windows Server lab VM for .NET enterprise development and SQL coursework',
  },
];

interface PreflightResult {
  targetHostId: string | null;
  reason: string | null;
  blockedByExam: boolean;
  exceedsHostCeiling: boolean;
  hostEvaluations: Array<{
    host: HostDto;
    fits: boolean;
    isTarget: boolean;
    projectedCpuPct: number;
    projectedRamPct: number;
  }>;
}

function evaluatePreflightPlacement(
  hosts: HostDto[],
  config: ClusterConfigDto | null,
  policy: PlacementPolicy,
  reqVcpu: number,
  reqRamGb: number,
  resolvedTenant: string,
): PreflightResult {
  const maxVcpu = config?.cluster.virtualVcpuPerHost ?? 24;
  const maxRam = config?.cluster.virtualRamGbPerHost ?? 32;
  const examEnabled = config?.examMode.enabled ?? false;
  const allowedTenant = config?.examMode.allowedTenant ?? 'exam-cell';

  const blockedByExam = examEnabled && resolvedTenant !== allowedTenant;
  const exceedsHostCeiling = reqVcpu > maxVcpu || reqRamGb > maxRam || reqVcpu < 1 || reqRamGb < 1;

  const sortedHosts = [...hosts].sort((a, b) => a.sortOrder - b.sortOrder);
  const eligible = !exceedsHostCeiling
    ? sortedHosts.filter((h) => h.freeVcpu >= reqVcpu && h.freeRamGb >= reqRamGb)
    : [];

  let targetHostId: string | null = null;
  if (!blockedByExam && eligible.length > 0) {
    if (policy === 'first-fit') {
      targetHostId = eligible[0].hostId;
    } else {
      const scored = [...eligible].sort((a, b) => {
        const remA =
          (a.freeVcpu - reqVcpu) / a.virtualVcpu + (a.freeRamGb - reqRamGb) / a.virtualRamGb;
        const remB =
          (b.freeVcpu - reqVcpu) / b.virtualVcpu + (b.freeRamGb - reqRamGb) / b.virtualRamGb;
        if (Math.abs(remA - remB) > 1e-6) return remA - remB;
        return a.sortOrder - b.sortOrder;
      });
      targetHostId = scored[0].hostId;
    }
  }

  let reason: string | null = null;
  if (blockedByExam) {
    reason = `Exam Mode Lockdown active — only "${allowedTenant}" may deploy.`;
  } else if (exceedsHostCeiling) {
    reason = `Exceeds single-host ceiling (${maxVcpu} virtual vCPU / ${maxRam} GB RAM).`;
  } else if (hosts.length > 0 && eligible.length === 0) {
    reason = 'No host currently has enough free vCPU and RAM headroom.';
  }

  return {
    targetHostId,
    reason,
    blockedByExam,
    exceedsHostCeiling,
    hostEvaluations: sortedHosts.map((host) => {
      const fits = !exceedsHostCeiling && host.freeVcpu >= reqVcpu && host.freeRamGb >= reqRamGb;
      const isTarget = host.hostId === targetHostId;
      const projectedCpuPct = Math.min(
        100,
        Math.round(((host.usedVcpu + (isTarget ? reqVcpu : 0)) / Math.max(1, host.virtualVcpu)) * 100),
      );
      const projectedRamPct = Math.min(
        100,
        Math.round(((host.usedRamGb + (isTarget ? reqRamGb : 0)) / Math.max(1, host.virtualRamGb)) * 100),
      );
      return { host, fits, isTarget, projectedCpuPct, projectedRamPct };
    }),
  };
}

interface SpotlightNodeProps {
  children: ReactNode;
  portColor?: string;
  portLabel?: string;
  testId?: string;
  className?: string;
}

function SpotlightNode({
  children,
  portColor,
  portLabel,
  testId,
  className = '',
}: SpotlightNodeProps) {
  const { ref, handleMouseMove, handleMouseLeave } = useSpotlightPointer({ maxTiltDeg: 0 });
  return (
    <motion.div
      ref={ref}
      variants={TELEMETRY_CARD_VARIANTS}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      data-testid={testId}
      className={`nimbus-spotlight-card relative rounded-2xl p-5 ${className}`}
    >
      <div className="relative z-10">{children}</div>
      {portColor && (
        <div
          aria-hidden="true"
          className="hidden items-center gap-1.5 xl:flex xl:absolute xl:right-3 xl:top-1/2 xl:-translate-y-1/2 xl:z-20"
        >
          {portLabel && (
            <span
              className="font-mono text-[10px] uppercase tracking-wider"
              style={{ color: 'var(--text-muted)' }}
            >
              {portLabel}
            </span>
          )}
          <span
            className="h-3 w-3 rounded-full border-2"
            style={{
              backgroundColor: portColor,
              borderColor: 'var(--bg-surface)',
              boxShadow: `0 0 12px ${portColor}`,
            }}
          />
        </div>
      )}
    </motion.div>
  );
}

export function Stage1WorkloadStudio({
  config,
  hosts,
  persona,
  onCreated,
  onGoToObservatory,
}: Stage1WorkloadStudioProps) {
  const shouldReduceMotion = useReducedMotion();
  const blurReveal = getBlurRevealVariants(shouldReduceMotion);

  const osImages = config?.osImages ?? [];
  const activePolicy: PlacementPolicy = config?.placementPolicy ?? 'best-fit';
  const currency = config?.billing.currencySymbol ?? '₹';
  const vcpuRate = config?.billing.vcpuPerHourRate ?? 3;
  const ramRate = config?.billing.ramGbPerHourRate ?? 0.5;

  const [prompt, setPrompt] = useState(LAB_PRESETS[0].prompt);
  const [activePresetId, setActivePresetId] = useState<string | null>(LAB_PRESETS[0].id);
  const [sizerResult, setSizerResult] = useState<SizerRecommendationDto | null>(null);
  const [sizerLoading, setSizerLoading] = useState(false);

  const [vmName, setVmName] = useState('python-lab-40');
  const [tenantId, setTenantId] = useState('cs-3a');
  const [vcpu, setVcpu] = useState('4');
  const [ramGb, setRamGb] = useState('8');
  const [osImageId, setOsImageId] = useState('');

  const [deploying, setDeploying] = useState(false);
  const [rejection, setRejection] = useState<RejectionPayload | null>(null);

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

  const resolvedTenant =
    persona.role === 'tenant' ? persona.tenantId : tenantId.trim() || 'cs-3a';
  const numericVcpu = Math.max(0, Number(vcpu) || 0);
  const numericRamGb = Math.max(0, Number(ramGb) || 0);
  const estimatedHourlyInr = numericVcpu * vcpuRate + numericRamGb * ramRate;

  const selectedOs = osImages.find((img) => img.id === osImageId);

  const preflight = useMemo(
    () =>
      evaluatePreflightPlacement(
        hosts,
        config,
        activePolicy,
        numericVcpu,
        numericRamGb,
        resolvedTenant,
      ),
    [hosts, config, activePolicy, numericVcpu, numericRamGb, resolvedTenant],
  );

  const runSizer = async (promptText: string, suggestedName?: string) => {
    const trimmed = promptText.trim();
    if (!trimmed) return;
    setSizerLoading(true);
    setRejection(null);
    try {
      const rec = await nimbusApi.recommendSizer(trimmed);
      setSizerResult(rec);
      setVcpu(String(rec.vcpu));
      setRamGb(String(rec.ramGb));
      if (rec.osImageId) {
        setOsImageId(rec.osImageId);
      }
      if (suggestedName) {
        setVmName(suggestedName);
      } else if (!vmName.trim()) {
        setVmName('studio-lab-vm');
      }
    } catch (err) {
      setRejection(normalizeRejection(err));
    } finally {
      setSizerLoading(false);
    }
  };

  const handleSelectPreset = (preset: LabPresetChip) => {
    setActivePresetId(preset.id);
    setPrompt(preset.prompt);
    void runSizer(preset.prompt, preset.defaultName);
  };

  const handleDeploy = async (e: React.FormEvent) => {
    e.preventDefault();
    setRejection(null);
    setDeploying(true);
    try {
      const res = await nimbusApi.createVm(persona, {
        name: vmName.trim() || 'studio-lab-vm',
        tenantId: resolvedTenant,
        vcpu: Number(vcpu),
        ramGb: Number(ramGb),
        osImageId: osImageId || osImages[0]?.id || 'ubuntu-24.04',
      });
      window.dispatchEvent(new CustomEvent('nimbus:cluster-synced'));
      onCreated({
        vm: res.vm,
        events: res.events,
        placedHostId: res.placedHostId,
        policyUsed: res.policyUsed,
      });
    } catch (err) {
      setRejection(normalizeRejection(err));
    } finally {
      setDeploying(false);
    }
  };

  const sizerCostInr = sizerResult
    ? sizerResult.estimatedHourlyCostInr ??
      sizerResult.vcpu * vcpuRate + sizerResult.ramGb * ramRate
    : null;

  const targetEvalIndex = preflight.hostEvaluations.findIndex((e) => e.isTarget);

  return (
    <motion.section
      variants={STAGE_STAGGER}
      initial="hidden"
      animate="visible"
      data-testid="stage1-workload-studio"
      className="nimbus-dot-grid relative overflow-hidden rounded-3xl border p-6 sm:p-8"
      style={{ borderColor: 'var(--border-subtle)' }}
    >
      {/* Open Negative-Space Header (Anti-boxy) */}
      <motion.div
        variants={blurReveal}
        initial="initial"
        animate="animate"
        className="mb-8 flex flex-col gap-4 border-b pb-6 sm:flex-row sm:items-end sm:justify-between"
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        <div className="max-w-2xl">
          <div className="flex flex-wrap items-center gap-2.5">
            <span
              className="inline-flex items-center gap-1.5 rounded-full border px-3 py-1 font-mono text-[11px] font-medium uppercase tracking-wider"
              style={{
                borderColor: 'var(--border-default)',
                backgroundColor: 'var(--bg-surface)',
                color: 'var(--accent-cyan)',
              }}
            >
              <GitBranch className="h-3.5 w-3.5" />
              01 · Kestrel Provisioning Graph
            </span>
            <span
              className="rounded-full px-2.5 py-0.5 font-mono text-[11px]"
              style={{
                backgroundColor: 'var(--accent-primary-soft)',
                color: 'var(--accent-primary)',
              }}
            >
              Router: {activePolicy.toUpperCase()}
            </span>
          </div>
          <h2
            className="mt-3 font-display text-2xl font-bold tracking-tight sm:text-3xl"
            style={{ color: 'var(--text-primary)' }}
          >
            Wire a lab workload into the placement router
          </h2>
          <p className="mt-1.5 text-sm leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
            Connect plain-English sizing, compute spec, and ABES guardrails through animated placement cables before dispatching to the 4-host cluster.
          </p>
        </div>

        <motion.button
          {...BUTTON_INTERACTION}
          type="button"
          onClick={onGoToObservatory}
          data-testid="studio-go-observatory-btn"
          className="inline-flex shrink-0 items-center gap-2 rounded-full border px-4 py-2 text-xs font-semibold transition-colors"
          style={{
            borderColor: 'var(--border-default)',
            backgroundColor: 'var(--bg-surface)',
            color: 'var(--text-primary)',
          }}
        >
          <Server className="h-3.5 w-3.5" style={{ color: 'var(--accent-primary)' }} />
          <span>Inspect 3D Cluster</span>
          <ArrowRight className="h-3.5 w-3.5" />
        </motion.button>
      </motion.div>

      {/* Persistent Inline Rejection Banner */}
      {rejection && (
        <div className="mb-6">
          <RejectionBanner
            rejection={rejection}
            onDismiss={() => setRejection(null)}
            testIdPrefix="studio-rejection"
          />
        </div>
      )}

      {/* Kestrel 3-Column Node Graph: [3 Input Nodes] ===(SVG Bezier Cables)===> [Placement Router Hub] ===> [Host-01..04 Outputs] */}
      <form onSubmit={handleDeploy} data-testid="studio-deploy-form">
        <div className="grid grid-cols-1 items-stretch gap-5 xl:grid-cols-12 xl:gap-0">
          {/* LEFT: 3 Modular Input Nodes */}
          <div className="space-y-4 xl:col-span-5">
            {/* Node A: Plain-English AI Sizer */}
            <SpotlightNode
              testId="studio-node-sizer"
              portColor="var(--accent-secondary)"
              portLabel="intent"
            >
              <div className="space-y-3 xl:pr-12">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Wand2 className="h-4 w-4" style={{ color: 'var(--accent-secondary)' }} />
                    <span
                      className="font-mono text-xs font-semibold uppercase tracking-wider"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      Node A · AI Lab Sizer
                    </span>
                  </div>
                  <span
                    className="rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold"
                    style={{
                      backgroundColor: 'var(--status-ok-soft)',
                      color: 'var(--status-ok-text)',
                    }}
                  >
                    Card-Free
                  </span>
                </div>

                {/* Quick Lab Preset Pills */}
                <div className="flex flex-wrap gap-1.5" role="group" aria-label="Lab preset workloads">
                  {LAB_PRESETS.map((preset) => {
                    const isSelected = activePresetId === preset.id;
                    return (
                      <motion.button
                        key={preset.id}
                        whileTap={{ scale: 0.97 }}
                        transition={SPRING_TACTILE}
                        type="button"
                        onClick={() => handleSelectPreset(preset)}
                        data-testid={`studio-preset-${preset.id}`}
                        className="rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors"
                        style={{
                          borderColor: isSelected ? 'var(--border-strong)' : 'var(--border-subtle)',
                          backgroundColor: isSelected
                            ? 'var(--accent-primary-soft)'
                            : 'var(--bg-surface-muted)',
                          color: isSelected ? 'var(--text-primary)' : 'var(--text-secondary)',
                        }}
                      >
                        {preset.label}
                      </motion.button>
                    );
                  })}
                </div>

                <textarea
                  id="studio-sizer-prompt"
                  rows={2}
                  value={prompt}
                  onChange={(e) => {
                    setPrompt(e.target.value);
                    setActivePresetId(null);
                  }}
                  data-testid="studio-sizer-prompt"
                  placeholder="Describe lab course, concurrency, or runtime stack..."
                  className="nimbus-input w-full rounded-xl px-3 py-2 text-xs leading-relaxed"
                />

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    {currency}
                    {vcpuRate}/vCPU-hr + {currency}
                    {ramRate}/GB-hr
                  </span>
                  <motion.button
                    {...BUTTON_INTERACTION}
                    type="button"
                    disabled={sizerLoading || !prompt.trim()}
                    onClick={() => void runSizer(prompt)}
                    data-testid="studio-sizer-analyze"
                    className="inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-opacity disabled:opacity-50"
                    style={{
                      backgroundColor: 'var(--cta-bg)',
                      color: 'var(--cta-text)',
                    }}
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>{sizerLoading ? 'Sizing...' : 'Size Blueprint'}</span>
                  </motion.button>
                </div>

                <AnimatePresence mode="wait">
                  {sizerResult && (
                    <motion.div
                      key={`${sizerResult.vcpu}-${sizerResult.ramGb}-${sizerResult.osImageId}`}
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0, transition: { duration: 0.22, ease: EASE_SWIFT } }}
                      exit={{ opacity: 0, y: -4 }}
                      data-testid="studio-blueprint-card"
                      className="nimbus-well space-y-2 rounded-xl p-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px]">
                        <span
                          className="inline-flex items-center gap-1 font-semibold"
                          style={{ color: 'var(--status-ok-text)' }}
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          {sizerResult.vcpu} vCPU · {sizerResult.ramGb} GB · {sizerResult.osImageId}
                        </span>
                        <span style={{ color: 'var(--text-muted)' }}>
                          {currency}
                          {(sizerCostInr ?? 0).toFixed(2)}/hr · conf {String(sizerResult.confidence)}
                        </span>
                      </div>
                      <p className="text-[11px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                        {sizerResult.rationale}
                      </p>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </SpotlightNode>

            {/* Node B: Compute & OS Spec */}
            <SpotlightNode
              testId="studio-node-spec"
              portColor="var(--accent-cyan)"
              portLabel="spec"
            >
              <div className="space-y-3 xl:pr-12">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Terminal className="h-4 w-4" style={{ color: 'var(--accent-cyan)' }} />
                    <span
                      className="font-mono text-xs font-semibold uppercase tracking-wider"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      Node B · Compute &amp; OS Spec
                    </span>
                  </div>
                  <span
                    data-testid="studio-estimated-cost"
                    className="inline-flex items-center gap-1 font-mono text-xs font-semibold tabular-nums"
                    style={{ color: 'var(--status-ok-text)' }}
                  >
                    <IndianRupee className="h-3 w-3" />
                    {estimatedHourlyInr.toFixed(2)}/hr
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="studio-vm-name"
                      className="mb-1 block font-mono text-[11px]"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      VM Name
                    </label>
                    <input
                      id="studio-vm-name"
                      type="text"
                      required
                      value={vmName}
                      onChange={(e) => setVmName(e.target.value)}
                      placeholder="e.g., os-lab-node-01"
                      data-testid="studio-vm-name"
                      className="nimbus-input w-full rounded-xl px-3 py-1.5 text-xs"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="studio-vm-tenant"
                      className="mb-1 block font-mono text-[11px]"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      Tenant / Batch
                    </label>
                    <input
                      id="studio-vm-tenant"
                      type="text"
                      required
                      disabled={persona.role === 'tenant'}
                      value={persona.role === 'tenant' ? persona.tenantId : tenantId}
                      onChange={(e) => setTenantId(e.target.value)}
                      placeholder="cs-3a"
                      data-testid="studio-vm-tenant"
                      className="nimbus-input w-full rounded-xl px-3 py-1.5 font-mono text-xs disabled:cursor-not-allowed disabled:opacity-65"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="studio-vm-vcpu"
                      className="mb-1 flex items-center justify-between font-mono text-[11px]"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      <span className="inline-flex items-center gap-1">
                        <Cpu className="h-3 w-3" style={{ color: 'var(--accent-cyan)' }} />
                        vCPU
                      </span>
                      <span>max {config?.cluster.virtualVcpuPerHost ?? 24}</span>
                    </label>
                    <input
                      id="studio-vm-vcpu"
                      type="number"
                      min={1}
                      step={1}
                      required
                      value={vcpu}
                      onChange={(e) => setVcpu(e.target.value)}
                      data-testid="studio-vm-vcpu"
                      className="nimbus-input w-full rounded-xl px-3 py-1.5 font-mono text-xs tabular-nums"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="studio-vm-ram"
                      className="mb-1 flex items-center justify-between font-mono text-[11px]"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      <span className="inline-flex items-center gap-1">
                        <HardDrive className="h-3 w-3" style={{ color: 'var(--accent-primary)' }} />
                        RAM GB
                      </span>
                      <span>max {config?.cluster.virtualRamGbPerHost ?? 32}</span>
                    </label>
                    <input
                      id="studio-vm-ram"
                      type="number"
                      min={1}
                      step={1}
                      required
                      value={ramGb}
                      onChange={(e) => setRamGb(e.target.value)}
                      data-testid="studio-vm-ram"
                      className="nimbus-input w-full rounded-xl px-3 py-1.5 font-mono text-xs tabular-nums"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="studio-vm-os"
                    className="mb-1 block font-mono text-[11px]"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    OS Image ({osImages.length})
                  </label>
                  <select
                    id="studio-vm-os"
                    value={osImageId}
                    onChange={(e) => setOsImageId(e.target.value)}
                    data-testid="studio-vm-os"
                    className="nimbus-input w-full rounded-xl px-3 py-1.5 text-xs"
                  >
                    {osImages.map((img) => (
                      <option key={img.id} value={img.id}>
                        {img.name} ({img.id}) — min {img.minVcpu}C / {img.minRamGb}G
                      </option>
                    ))}
                  </select>
                  {selectedOs && (
                    <p className="mt-1 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      {selectedOs.description}
                    </p>
                  )}
                </div>
              </div>
            </SpotlightNode>

            {/* Node C: Policy & Quota Guard */}
            <SpotlightNode
              testId="studio-node-guard"
              portColor="var(--accent-primary)"
              portLabel="policy"
            >
              <div className="flex flex-wrap items-center justify-between gap-3 xl:pr-12">
                <div className="flex items-center gap-2.5">
                  {preflight.blockedByExam ? (
                    <Lock className="h-4 w-4" style={{ color: 'var(--status-warn)' }} />
                  ) : (
                    <ShieldCheck className="h-4 w-4" style={{ color: 'var(--status-ok)' }} />
                  )}
                  <div>
                    <div
                      className="font-mono text-xs font-semibold uppercase tracking-wider"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      Node C · Policy &amp; Guardrail
                    </div>
                    <div className="mt-0.5 font-mono text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      Tenant: <strong style={{ color: 'var(--text-primary)' }}>{resolvedTenant}</strong> ·{' '}
                      Exam: {config?.examMode.enabled ? `LOCKED (${config.examMode.allowedTenant})` : 'OPEN LAB'}
                    </div>
                  </div>
                </div>
                <span
                  className="rounded-full border px-2.5 py-0.5 font-mono text-[11px] font-semibold"
                  style={
                    preflight.targetHostId
                      ? {
                          borderColor: 'var(--status-ok)',
                          backgroundColor: 'var(--status-ok-soft)',
                          color: 'var(--status-ok-text)',
                        }
                      : {
                          borderColor: 'var(--status-danger)',
                          backgroundColor: 'var(--status-danger-soft)',
                          color: 'var(--status-danger-text)',
                        }
                  }
                >
                  {preflight.targetHostId ? 'PASS' : 'BLOCKED'}
                </span>
              </div>
            </SpotlightNode>
          </div>

          {/* CENTER: Animated SVG Bezier Cable Harness (Inputs -> Hub) */}
          <div className="hidden items-center justify-center xl:col-span-2 xl:flex" aria-hidden="true">
            <svg
              viewBox="0 0 180 560"
              className="h-full w-full overflow-visible"
              fill="none"
            >
              {/* Node A (top) -> Hub */}
              <motion.path
                d="M 0 110 C 85 110, 85 275, 180 275"
                stroke="var(--accent-secondary)"
                strokeWidth="2"
                strokeOpacity="0.8"
                variants={SVG_PATH_DRAW}
                initial="hidden"
                animate="visible"
                className="nimbus-beam-flow"
              />
              {/* Node B (mid) -> Hub */}
              <motion.path
                d="M 0 315 C 90 315, 90 280, 180 280"
                stroke="var(--accent-cyan)"
                strokeWidth="2.2"
                strokeOpacity="0.9"
                variants={SVG_PATH_DRAW}
                initial="hidden"
                animate="visible"
                className="nimbus-beam-flow"
              />
              {/* Node C (bottom) -> Hub */}
              <motion.path
                d="M 0 495 C 85 495, 85 285, 180 285"
                stroke="var(--accent-primary)"
                strokeWidth="2"
                strokeOpacity="0.85"
                variants={SVG_PATH_DRAW}
                initial="hidden"
                animate="visible"
                className="nimbus-beam-flow"
              />
            </svg>
          </div>

          {/* RIGHT: Placement Router Hub + Output Cables + Host-01..04 + Deploy CTA */}
          <div className="flex flex-col justify-center xl:col-span-5">
            <SpotlightNode
              testId="studio-preflight-preview"
              className="border-strong"
            >
              <div className="space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div
                      className="font-mono text-[11px] font-semibold uppercase tracking-widest"
                      style={{ color: 'var(--accent-cyan)' }}
                    >
                      Placement Router Hub
                    </div>
                    <h3
                      className="mt-0.5 font-display text-lg font-bold"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      {activePolicy.toUpperCase()} Live Target Resolution
                    </h3>
                  </div>

                  {preflight.targetHostId ? (
                    <span
                      className="rounded-full px-3 py-1 font-mono text-xs font-bold"
                      style={{
                        backgroundColor: 'var(--status-ok-soft)',
                        color: 'var(--status-ok-text)',
                      }}
                    >
                      → {preflight.targetHostId}
                    </span>
                  ) : (
                    <span
                      className="inline-flex items-center gap-1 rounded-full px-3 py-1 font-mono text-xs font-bold"
                      style={{
                        backgroundColor: 'var(--status-danger-soft)',
                        color: 'var(--status-danger-text)',
                      }}
                    >
                      <Lock className="h-3 w-3" />
                      Blocked
                    </span>
                  )}
                </div>

                {preflight.reason && (
                  <p className="text-xs font-medium" style={{ color: 'var(--status-danger-text)' }}>
                    {preflight.reason}
                  </p>
                )}

                {/* Output Bezier Fan-Out SVG from Hub to 4 Host Chips */}
                <div className="hidden sm:block" aria-hidden="true">
                  <svg viewBox="0 0 400 54" className="h-12 w-full overflow-visible" fill="none">
                    {preflight.hostEvaluations.map((ev, idx) => {
                      const endX = 50 + idx * 100;
                      const isTarget = idx === targetEvalIndex;
                      return (
                        <motion.path
                          key={ev.host.hostId}
                          d={`M 200 0 C 200 28, ${endX} 24, ${endX} 54`}
                          stroke={isTarget ? 'var(--status-ok)' : 'var(--border-default)'}
                          strokeWidth={isTarget ? '2.4' : '1.4'}
                          strokeOpacity={isTarget ? 1 : 0.65}
                          variants={SVG_PATH_DRAW}
                          initial="hidden"
                          animate="visible"
                          className={isTarget ? 'nimbus-beam-flow' : undefined}
                        />
                      );
                    })}
                  </svg>
                </div>

                {/* 4 Host Output Chips */}
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                  {preflight.hostEvaluations.map(({ host, fits, isTarget, projectedCpuPct }) => (
                    <div
                      key={host.hostId}
                      data-testid={`studio-preflight-${host.hostId}`}
                      className="rounded-xl border p-2.5 transition-all"
                      style={{
                        borderColor: isTarget
                          ? 'var(--status-ok)'
                          : fits
                            ? 'var(--border-default)'
                            : 'var(--border-subtle)',
                        backgroundColor: isTarget
                          ? 'var(--status-ok-soft)'
                          : 'var(--bg-surface-muted)',
                        opacity: fits || isTarget ? 1 : 0.5,
                        boxShadow: isTarget ? '0 0 24px -6px rgba(16, 185, 129, 0.4)' : undefined,
                      }}
                    >
                      <div className="flex items-center justify-between font-mono text-[11px] font-bold">
                        <span style={{ color: 'var(--text-primary)' }}>{host.hostId}</span>
                        {isTarget && (
                          <span
                            className="h-2 w-2 rounded-full"
                            style={{ backgroundColor: 'var(--status-ok)' }}
                          />
                        )}
                      </div>
                      <div
                        className="mt-1 font-mono text-[10px] tabular-nums"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        {host.freeVcpu}C / {host.freeRamGb}G
                      </div>
                      <div
                        className="mt-2 h-1.5 w-full overflow-hidden rounded-full"
                        style={{ backgroundColor: 'var(--bg-surface)' }}
                      >
                        <motion.div
                          initial={false}
                          animate={{ scaleX: projectedCpuPct / 100 }}
                          transition={SPRING_GAUGE}
                          style={{
                            transformOrigin: 'left',
                            backgroundColor: isTarget
                              ? 'var(--status-ok)'
                              : fits
                                ? 'var(--accent-primary)'
                                : 'var(--status-danger)',
                          }}
                          className="h-full w-full rounded-full"
                        />
                      </div>
                    </div>
                  ))}
                </div>

                {/* Hub Action Footer */}
                <div
                  className="flex flex-wrap items-center justify-between gap-3 border-t pt-4"
                  style={{ borderColor: 'var(--border-subtle)' }}
                >
                  <div className="font-mono text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    {numericVcpu} vCPU · {numericRamGb} GB →{' '}
                    <strong style={{ color: 'var(--text-primary)' }}>
                      {preflight.targetHostId ?? 'unresolved'}
                    </strong>
                  </div>

                  <motion.button
                    {...BUTTON_INTERACTION}
                    type="submit"
                    disabled={deploying}
                    data-testid="studio-deploy-btn"
                    className="inline-flex items-center gap-2 rounded-full px-5 py-2.5 text-xs font-bold shadow-sm transition-opacity disabled:opacity-50"
                    style={{
                      backgroundColor: 'var(--cta-bg)',
                      color: 'var(--cta-text)',
                    }}
                  >
                    <Rocket className="h-4 w-4" />
                    <span>{deploying ? 'Deploying & Tracing...' : 'Deploy & Trace Placement'}</span>
                  </motion.button>
                </div>
              </div>
            </SpotlightNode>
          </div>
        </div>
      </form>
    </motion.section>
  );
}
