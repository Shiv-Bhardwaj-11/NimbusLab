import { Grid3X3, Server } from 'lucide-react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  nimbusApi,
  normalizeRejection,
  type ClusterConfigDto,
  type HealthDto,
  type HostDto,
  type PersonaState,
  type PlacementPolicy,
  type RejectionPayload,
  type VmDto,
  type VmEventDto,
} from './api/client';
import { AbesLabPanel } from './components/AbesLabPanel';
import { AutoscaleView } from './components/AutoscaleView';
import { BillingAuditView } from './components/BillingAuditView';
import { CommandPalette } from './components/CommandPalette';
import { ConsolidationEnergyView } from './components/ConsolidationEnergyView';
import { CreateVmModal } from './components/CreateVmModal';
import { FloatingDock, type DockSectionId } from './components/FloatingDock';
import { HeatmapView } from './components/HeatmapView';
import { HeroCluster3D } from './components/HeroCluster3D';
import { HostDashboard } from './components/HostDashboard';
import { LoginPage } from './components/LoginPage';
import { RejectionBanner } from './components/RejectionBanner';
import { Stage1WorkloadStudio } from './components/Stage1WorkloadStudio';
import { StageHandoffFooter } from './components/StageHandoffFooter';
import {
  TAB_TO_STAGE,
  TopFlowRibbon,
  applyTheme,
  getInitialTheme,
  type FlowStageId,
  type NavTabId,
  type ThemeMode,
} from './components/TopFlowRibbon';
import { VmFleetTable } from './components/VmFleetTable';
import {
  LAYOUT_IDS,
  SPRING_LAYOUT,
  VIEW_TRANSITION,
} from './styles/motion';

export interface RecentPlacementState {
  vmId: string;
  hostId: string;
  policy: PlacementPolicy;
  vmName?: string;
}

export interface RecentMigrationState {
  vmId: string;
  fromHostId?: string;
  toHostId: string;
}

const STAGE_SECTION_IDS: Record<FlowStageId, string> = {
  workload: 'stage-workload',
  observatory: 'stage-observatory',
  fleet: 'stage-fleet',
  economics: 'stage-economics',
};

const TAB_SECTION_IDS: Record<NavTabId, string> = {
  abes: 'stage-workload',
  dashboard: 'stage-observatory',
  heatmap: 'stage-observatory',
  vms: 'fleet-section',
  autoscale: 'autoscale-section',
  consolidation: 'consolidation-section',
  billing: 'billing-section',
};

export function App() {
  const [theme, setTheme] = useState<ThemeMode>(() => getInitialTheme());
  const [authenticated, setAuthenticated] = useState<boolean>(() => {
    try {
      return localStorage.getItem('nimbuslab-auth') === '1';
    } catch {
      return false;
    }
  });
  const [persona, setPersona] = useState<PersonaState>(() => {
    try {
      const raw = localStorage.getItem('nimbuslab-persona');
      if (raw) {
        const parsed = JSON.parse(raw) as PersonaState;
        if (parsed && (parsed.role === 'admin' || parsed.role === 'tenant')) {
          return { role: parsed.role, tenantId: parsed.tenantId ?? '' };
        }
      }
    } catch {
      // Ignore storage read errors
    }
    return { role: 'admin', tenantId: '' };
  });
  const [activeStage, setActiveStage] = useState<FlowStageId>('workload');
  const [activeDockItem, setActiveDockItem] = useState<DockSectionId>('abes');
  const [observatoryLens, setObservatoryLens] = useState<'dashboard' | 'heatmap'>(
    'dashboard',
  );

  const [health, setHealth] = useState<HealthDto | null>(null);
  const [config, setConfig] = useState<ClusterConfigDto | null>(null);
  const [hosts, setHosts] = useState<HostDto[]>([]);
  const [vms, setVms] = useState<VmDto[]>([]);
  const [events, setEvents] = useState<VmEventDto[]>([]);

  const [loading, setLoading] = useState(false);
  const [policyLoading, setPolicyLoading] = useState(false);
  const [busyVmId, setBusyVmId] = useState<string | null>(null);

  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [consolidationTriggerKey, setConsolidationTriggerKey] = useState(0);
  const [refreshTick, setRefreshTick] = useState(0);

  const [recentPlacement, setRecentPlacement] =
    useState<RecentPlacementState | null>(null);
  const [recentMigration, setRecentMigration] =
    useState<RecentMigrationState | null>(null);
  const [contextHint, setContextHint] = useState<string>(
    'Wire plain-English sizing, specs & ABES quota guardrails into the Placement Router Hub.',
  );

  const [globalRejection, setGlobalRejection] = useState<RejectionPayload | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  const handleToggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  const handleLogin = useCallback(
    (nextPersona: PersonaState, operatorLabel: string) => {
      setPersona(nextPersona);
      setAuthenticated(true);
      setGlobalRejection(null);
      setStatusNotice(`Signed in as ${operatorLabel}.`);
      try {
        localStorage.setItem('nimbuslab-auth', '1');
        localStorage.setItem('nimbuslab-persona', JSON.stringify(nextPersona));
      } catch {
        // Ignore storage write errors
      }
    },
    [],
  );

  const handleSignOut = useCallback(() => {
    setAuthenticated(false);
    setGlobalRejection(null);
    setStatusNotice(null);
    try {
      localStorage.removeItem('nimbuslab-auth');
    } catch {
      // Ignore storage write errors
    }
  }, []);

  const refreshAll = useCallback(
    async (activePersona: PersonaState = persona) => {
      setLoading(true);
      try {
        const [healthData, cfgData, hostData, vmRes, evRes] = await Promise.all([
          nimbusApi.getHealth().catch(() => null),
          nimbusApi.getConfig(),
          nimbusApi.getHosts(activePersona),
          nimbusApi.listVms(activePersona),
          nimbusApi.listEvents(activePersona, { limit: 150 }),
        ]);
        if (healthData) setHealth(healthData);
        setConfig(cfgData);
        setHosts(hostData);
        setVms(vmRes.vms);
        setEvents(evRes.events);
        setGlobalRejection(null);
        setRefreshTick((prev) => prev + 1);
      } catch (err) {
        setGlobalRejection(normalizeRejection(err));
      } finally {
        setLoading(false);
      }
    },
    [persona],
  );

  useEffect(() => {
    void refreshAll(persona);
  }, [persona, refreshAll]);

  // Global Ctrl/Cmd + K listener
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Scroll Spy for continuous flow chapters
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return;
    const targets: Array<{ id: string; stage: FlowStageId; dock: DockSectionId }> = [
      { id: 'hero-stage', stage: 'workload', dock: 'hero' },
      { id: 'stage-workload', stage: 'workload', dock: 'abes' },
      {
        id: 'stage-observatory',
        stage: 'observatory',
        dock: observatoryLens === 'heatmap' ? 'heatmap' : 'dashboard',
      },
      { id: 'fleet-section', stage: 'fleet', dock: 'vms' },
      { id: 'autoscale-section', stage: 'fleet', dock: 'autoscale' },
      { id: 'consolidation-section', stage: 'economics', dock: 'consolidation' },
      { id: 'billing-section', stage: 'economics', dock: 'billing' },
    ];

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            const match = targets.find((t) => t.id === entry.target.id);
            if (match) {
              setActiveStage(match.stage);
              setActiveDockItem(match.dock);
            }
          }
        }
      },
      { rootMargin: '-32% 0px -50% 0px', threshold: 0.05 },
    );

    for (const t of targets) {
      const el = document.getElementById(t.id);
      if (el) observer.observe(el);
    }

    return () => observer.disconnect();
  }, [observatoryLens]);

  const scrollToElement = useCallback((elementId: string) => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const el = document.getElementById(elementId);
    if (el) {
      el.scrollIntoView({
        behavior: prefersReduced ? 'auto' : 'smooth',
        block: 'start',
      });
    }
  }, []);

  const handleNavigateStage = useCallback(
    (stage: FlowStageId) => {
      setActiveStage(stage);
      const defaultDock: Record<FlowStageId, DockSectionId> = {
        workload: 'abes',
        observatory: observatoryLens === 'heatmap' ? 'heatmap' : 'dashboard',
        fleet: 'vms',
        economics: 'consolidation',
      };
      setActiveDockItem(defaultDock[stage]);
      scrollToElement(STAGE_SECTION_IDS[stage]);
    },
    [observatoryLens, scrollToElement],
  );

  const handleSelectSubTab = useCallback(
    (tab: NavTabId) => {
      if (tab === 'heatmap') {
        setObservatoryLens('heatmap');
      } else if (tab === 'dashboard') {
        setObservatoryLens('dashboard');
      }
      setActiveStage(TAB_TO_STAGE[tab]);
      setActiveDockItem(tab);
      window.requestAnimationFrame(() => {
        scrollToElement(TAB_SECTION_IDS[tab]);
      });
    },
    [scrollToElement],
  );

  const handleChangePersona = (next: PersonaState) => {
    setGlobalRejection(null);
    setStatusNotice(null);
    setPersona(next);
    setContextHint(
      next.role === 'admin'
        ? 'Switched to Admin (ABES NOC) — full cluster & consolidation controls unlocked.'
        : `Switched to tenant ${next.tenantId} — isolated view active.`,
    );
  };

  const handleChangePolicy = async (nextPolicy: PlacementPolicy) => {
    setGlobalRejection(null);
    setStatusNotice(null);
    setPolicyLoading(true);
    try {
      const res = await nimbusApi.setPlacementPolicy(persona, nextPolicy);
      setConfig((prev) =>
        prev ? { ...prev, placementPolicy: res.placementPolicy } : prev,
      );
      setStatusNotice(
        `Cluster placement policy switched to ${res.placementPolicy.toUpperCase()}.`,
      );
      setContextHint(`Placement policy switched to ${res.placementPolicy.toUpperCase()}.`);
    } catch (err) {
      setGlobalRejection(normalizeRejection(err));
    } finally {
      setPolicyLoading(false);
    }
  };

  const handleVmCreatedAndFlow = async (res: {
    vm: VmDto;
    placedHostId: string;
    policyUsed: PlacementPolicy | string;
  }) => {
    const policyUsed: PlacementPolicy =
      res.policyUsed === 'first-fit' ? 'first-fit' : 'best-fit';
    setGlobalRejection(null);
    setRecentPlacement({
      vmId: res.vm.id,
      hostId: res.placedHostId,
      policy: policyUsed,
      vmName: res.vm.name,
    });
    setStatusNotice(
      `Deployed VM "${res.vm.name}" (${res.vm.vcpu} vCPU / ${res.vm.ramGb} GB) onto ${res.placedHostId} via ${policyUsed}.`,
    );
    setContextHint(`Placed ${res.vm.name} on ${res.placedHostId} via ${policyUsed}`);
    setObservatoryLens('dashboard');
    await refreshAll();
    setActiveStage('observatory');
    setActiveDockItem('dashboard');
    scrollToElement('stage-observatory');
  };

  const handleModalVmCreated = (res: {
    vm: VmDto;
    placedHostId: string;
    policyUsed: string;
  }) => {
    const policyUsed: PlacementPolicy =
      res.policyUsed === 'first-fit' ? 'first-fit' : 'best-fit';
    setGlobalRejection(null);
    setRecentPlacement({
      vmId: res.vm.id,
      hostId: res.placedHostId,
      policy: policyUsed,
      vmName: res.vm.name,
    });
    setStatusNotice(
      `Deployed VM "${res.vm.name}" (${res.vm.vcpu} vCPU / ${res.vm.ramGb} GB) onto ${res.placedHostId} via ${policyUsed}.`,
    );
    setContextHint(`Placed ${res.vm.name} on ${res.placedHostId} via ${policyUsed}`);
    void refreshAll();
  };

  const handleStopVm = async (vmId: string) => {
    setBusyVmId(vmId);
    setGlobalRejection(null);
    setStatusNotice(null);
    try {
      const res = await nimbusApi.patchVm(persona, vmId, { action: 'stop' });
      setStatusNotice(
        `Stopped VM "${res.vm.name}" — CPU & RAM freed while retaining host ${res.vm.hostId}.`,
      );
      setContextHint(`Stopped ${res.vm.name} — RUNNING billing interval paused.`);
      await refreshAll();
    } catch (err) {
      setGlobalRejection(normalizeRejection(err));
    } finally {
      setBusyVmId(null);
    }
  };

  const handleStartVm = async (vmId: string) => {
    setBusyVmId(vmId);
    setGlobalRejection(null);
    setStatusNotice(null);
    try {
      const res = await nimbusApi.patchVm(persona, vmId, { action: 'start' });
      setStatusNotice(
        res.autoMigrated
          ? `Started VM "${res.vm.name}" via automatic migration to ${res.vm.hostId}.`
          : `Started VM "${res.vm.name}" on ${res.vm.hostId}.`,
      );
      setContextHint(`Started ${res.vm.name} on ${res.vm.hostId}.`);
      await refreshAll();
    } catch (err) {
      setGlobalRejection(normalizeRejection(err));
    } finally {
      setBusyVmId(null);
    }
  };

  const handleTerminateVm = async (vmId: string) => {
    setBusyVmId(vmId);
    setGlobalRejection(null);
    setStatusNotice(null);
    try {
      const res = await nimbusApi.patchVm(persona, vmId, { action: 'terminate' });
      setStatusNotice(
        `Terminated VM "${res.vm.name}" and closed its RUNNING billing interval.`,
      );
      setContextHint(`Terminated ${res.vm.name} and closed metering interval.`);
      await refreshAll();
    } catch (err) {
      setGlobalRejection(normalizeRejection(err));
    } finally {
      setBusyVmId(null);
    }
  };

  const handleMigrateVm = async (vmId: string, targetHostId: string) => {
    setBusyVmId(vmId);
    setGlobalRejection(null);
    setStatusNotice(null);
    const fromHostId = vms.find((v) => v.id === vmId)?.hostId;
    try {
      const res = await nimbusApi.patchVm(persona, vmId, {
        action: 'migrate',
        targetHostId,
      });
      setRecentMigration({
        vmId,
        fromHostId,
        toHostId: res.vm.hostId,
      });
      setStatusNotice(
        `Live migrated VM "${res.vm.name}" to ${res.vm.hostId} (logged in event stream).`,
      );
      setContextHint(
        `Live migrated ${res.vm.name} from ${fromHostId ?? 'source'} to ${res.vm.hostId}`,
      );
      await refreshAll();
    } catch (err) {
      setGlobalRejection(normalizeRejection(err));
    } finally {
      setBusyVmId(null);
    }
  };

  const clusterSummary = useMemo(() => {
    const runningVms = hosts.reduce((sum, h) => sum + h.runningVmCount, 0);
    const usedVcpu = hosts.reduce((sum, h) => sum + h.usedVcpu, 0);
    const totalVcpu = hosts.reduce((sum, h) => sum + h.virtualVcpu, 0) || 96;
    const activeHosts = hosts.filter((h) => h.runningVmCount > 0).length;
    return { runningVms, usedVcpu, totalVcpu, activeHosts };
  }, [hosts]);

  if (!authenticated) {
    return (
      <MotionConfig reducedMotion="user">
        <LoginPage
          health={health}
          theme={theme}
          onToggleTheme={handleToggleTheme}
          onLogin={handleLogin}
        />
      </MotionConfig>
    );
  }

  return (
    <MotionConfig reducedMotion="user">
      <div className="nimbus-grid-backdrop relative min-h-screen text-[var(--text-primary)]">
        <div className="nimbus-aura-layer" aria-hidden="true" />

        <div className="relative z-10 flex min-h-screen flex-col">
          {/* Minimal Floating Top Bar + Morphing StatusIsland */}
          <TopFlowRibbon
            persona={persona}
            onChangePersona={handleChangePersona}
            activePolicy={config?.placementPolicy ?? 'best-fit'}
            health={health}
            loading={loading}
            onRefresh={() => void refreshAll()}
            onOpenCreateVm={() => setCreateModalOpen(true)}
            onOpenCommandPalette={() => setPaletteOpen(true)}
            examModeEnabled={config?.examMode.enabled ?? false}
            examModeAllowedTenant={config?.examMode.allowedTenant ?? 'exam-cell'}
            theme={theme}
            onToggleTheme={handleToggleTheme}
            onSignOut={handleSignOut}
            statusNotice={statusNotice}
            onDismissNotice={() => setStatusNotice(null)}
            clusterSummary={clusterSummary}
          />

          {/* Chapter 0: Spline CAD Hero + Interactive 3D Cluster Viewport */}
          <HeroCluster3D
            hosts={hosts}
            activePolicy={config?.placementPolicy ?? 'best-fit'}
            theme={theme}
            onWireWorkload={() => handleSelectSubTab('abes')}
            onInspectCluster={() => handleSelectSubTab('dashboard')}
            onOpenGuardrails={() => handleSelectSubTab('abes')}
          />

          {/* Continuous Vertical Flow Workspace */}
          <main className="mx-auto flex w-full max-w-[1440px] flex-1 flex-col gap-14 px-4 pb-40 pt-10 sm:px-6">
            {/* Persistent Viewport-Pinned Global Rejection Banner */}
            <div className="pointer-events-none fixed inset-x-0 top-44 z-50 mx-auto max-w-3xl px-4 sm:top-32 xl:top-16">
              <div className="pointer-events-auto">
                <RejectionBanner
                  rejection={globalRejection}
                  onDismiss={() => setGlobalRejection(null)}
                  testIdPrefix="global-rejection"
                />
              </div>
            </div>

            {/* Chapter 1: Kestrel Node-Wiring Provisioner + ABES Guardrails */}
            <section
              id="stage-workload"
              className="scroll-mt-28 space-y-8 border-b border-[var(--border-subtle)] pb-14"
            >
              <div className="flex flex-wrap items-end justify-between gap-4">
                <div>
                  <button
                    type="button"
                    data-testid="stage-pill-workload"
                    onClick={() => handleNavigateStage('workload')}
                    className="inline-flex items-center gap-2 rounded-full border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-1 font-mono text-[11px] font-semibold uppercase tracking-widest text-[var(--accent-cyan)] transition-colors hover:border-[var(--border-strong)]"
                  >
                    <span>01</span>
                    <span>·</span>
                    <span>Workload Studio &amp; Guardrails</span>
                  </button>
                  <h2 className="mt-3 font-display text-2xl font-semibold tracking-tight text-[var(--text-primary)] sm:text-3xl">
                    Wire plain-English intent into deterministic placement
                  </h2>
                </div>
                <p className="max-w-md text-xs leading-relaxed text-[var(--text-secondary)]">
                  Size workloads, tune compute specs, and validate ABES batch quotas &amp; exam
                  lockdowns before routing to a physical host.
                </p>
              </div>

              <Stage1WorkloadStudio
                config={config}
                hosts={hosts}
                persona={persona}
                onCreated={handleVmCreatedAndFlow}
                onGoToObservatory={() => handleSelectSubTab('dashboard')}
              />

              <AbesLabPanel
                persona={persona}
                refreshTick={refreshTick}
                onControlsUpdated={() => refreshAll()}
              />
            </section>

            {/* Chapter 2: Cluster Observatory (3D Tilt Blades + Skiper Accordion + 24-Slot Matrix) */}
            <section
              id="stage-observatory"
              className="scroll-mt-28 space-y-6 border-b border-[var(--border-subtle)] pb-14"
            >
              <div className="flex flex-wrap items-end justify-between gap-4">
                <div>
                  <button
                    type="button"
                    data-testid="stage-pill-observatory"
                    onClick={() => handleNavigateStage('observatory')}
                    className="inline-flex items-center gap-2 rounded-full border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-1 font-mono text-[11px] font-semibold uppercase tracking-widest text-[var(--accent-primary)] transition-colors hover:border-[var(--border-strong)]"
                  >
                    <span>02</span>
                    <span>·</span>
                    <span>Cluster Observatory &amp; Placement</span>
                  </button>
                  <h2 className="mt-3 font-display text-2xl font-semibold tracking-tight text-[var(--text-primary)] sm:text-3xl">
                    3D host topology, 1.5x CPU overcommit &amp; 24-slot matrix
                  </h2>
                </div>

                {/* Lens Switcher Pill: Spatial Rack vs 24-Slot Matrix */}
                <div className="inline-flex rounded-full border border-[var(--border-default)] bg-[var(--bg-surface)] p-1">
                  {(
                    [
                      {
                        id: 'dashboard',
                        label: 'Spatial Rack',
                        icon: Server,
                        testId: 'stage2-lens-rack',
                      },
                      {
                        id: 'heatmap',
                        label: '24-Slot Matrix',
                        icon: Grid3X3,
                        testId: 'stage2-lens-heatmap',
                      },
                    ] as const
                  ).map((lens) => {
                    const Icon = lens.icon;
                    const active = observatoryLens === lens.id;
                    return (
                      <button
                        key={lens.id}
                        type="button"
                        data-testid={lens.testId}
                        onClick={() => {
                          setObservatoryLens(lens.id);
                          setActiveDockItem(lens.id);
                        }}
                        className={`relative inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                          active
                            ? 'text-[var(--text-primary)]'
                            : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        {active && (
                          <motion.div
                            layoutId={LAYOUT_IDS.STAGE2_LENS_PILL}
                            transition={SPRING_LAYOUT}
                            className="absolute inset-0 rounded-full border border-[var(--border-strong)] bg-[var(--accent-primary-soft)]"
                          />
                        )}
                        <Icon className="relative z-10 h-3.5 w-3.5" />
                        <span className="relative z-10">{lens.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <AnimatePresence mode="wait">
                <motion.div
                  key={`${observatoryLens}:${persona.role}:${persona.tenantId}`}
                  variants={VIEW_TRANSITION}
                  initial="initial"
                  animate="animate"
                  exit="exit"
                >
                  {observatoryLens === 'dashboard' ? (
                    <HostDashboard
                      config={config}
                      hosts={hosts}
                      persona={persona}
                      policyLoading={policyLoading}
                      onChangePolicy={handleChangePolicy}
                      onOpenCreateVm={() => setCreateModalOpen(true)}
                      recentPlacement={recentPlacement}
                    />
                  ) : (
                    <HeatmapView persona={persona} fallbackHosts={hosts} />
                  )}
                </motion.div>
              </AnimatePresence>
            </section>

            {/* Chapter 3: Live Fleet, Cross-Host Flight & Auto-Scaling Elasticity */}
            <section
              id="stage-fleet"
              className="scroll-mt-28 space-y-8 border-b border-[var(--border-subtle)] pb-14"
            >
              <div className="flex flex-wrap items-end justify-between gap-4">
                <div>
                  <button
                    type="button"
                    data-testid="stage-pill-fleet"
                    onClick={() => handleNavigateStage('fleet')}
                    className="inline-flex items-center gap-2 rounded-full border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-1 font-mono text-[11px] font-semibold uppercase tracking-widest text-[var(--accent-cyan)] transition-colors hover:border-[var(--border-strong)]"
                  >
                    <span>03</span>
                    <span>·</span>
                    <span>Live Fleet &amp; Elasticity</span>
                  </button>
                  <h2 className="mt-3 font-display text-2xl font-semibold tracking-tight text-[var(--text-primary)] sm:text-3xl">
                    Cross-host flight, lifecycle &amp; hysteresis auto-scaling
                  </h2>
                </div>
                <p className="max-w-md text-xs leading-relaxed text-[var(--text-secondary)]">
                  Start, stop, terminate, or live-migrate VMs between hosts, and simulate CPU
                  load spikes across hysteresis thresholds.
                </p>
              </div>

              <div id="fleet-section" className="scroll-mt-28">
                <VmFleetTable
                  vms={vms}
                  hosts={hosts}
                  persona={persona}
                  busyVmId={busyVmId}
                  onStopVm={handleStopVm}
                  onStartVm={handleStartVm}
                  onTerminateVm={handleTerminateVm}
                  onMigrateVm={handleMigrateVm}
                  onOpenCreateVm={() => setCreateModalOpen(true)}
                  recentMigration={recentMigration}
                />
              </div>

              <div id="autoscale-section" className="scroll-mt-28">
                <AutoscaleView
                  persona={persona}
                  config={config}
                  refreshTick={refreshTick}
                  onClusterChanged={() => refreshAll()}
                />
              </div>
            </section>

            {/* Chapter 4: Green Economics & Forensic Billing */}
            <section id="stage-economics" className="scroll-mt-28 space-y-8 pb-4">
              <div className="flex flex-wrap items-end justify-between gap-4">
                <div>
                  <button
                    type="button"
                    data-testid="stage-pill-economics"
                    onClick={() => handleNavigateStage('economics')}
                    className="inline-flex items-center gap-2 rounded-full border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-1 font-mono text-[11px] font-semibold uppercase tracking-widest text-[var(--status-eco-text)] transition-colors hover:border-[var(--border-strong)]"
                  >
                    <span>04</span>
                    <span>·</span>
                    <span>Green Economics &amp; Forensic Billing</span>
                  </button>
                  <h2 className="mt-3 font-display text-2xl font-semibold tracking-tight text-[var(--text-primary)] sm:text-3xl">
                    Standby consolidation &amp; event-log ₹ metering
                  </h2>
                </div>
                <p className="max-w-md text-xs leading-relaxed text-[var(--text-secondary)]">
                  Pack workloads to power down idle hosts into 0W standby and audit exact
                  <span className="font-mono"> RUNNING </span>interval invoices.
                </p>
              </div>

              <div id="consolidation-section" className="scroll-mt-28">
                <ConsolidationEnergyView
                  persona={persona}
                  autoTriggerKey={consolidationTriggerKey}
                  refreshTick={refreshTick}
                  onApplied={() => refreshAll()}
                />
              </div>

              <div id="billing-section" className="scroll-mt-28">
                <BillingAuditView
                  persona={persona}
                  vms={vms}
                  events={events}
                  refreshTick={refreshTick}
                  onRefreshEvents={async () => {
                    const evRes = await nimbusApi.listEvents(persona, {
                      limit: 150,
                    });
                    setEvents(evRes.events);
                  }}
                />
              </div>
            </section>

            <StageHandoffFooter
              currentStage={activeStage}
              onNavigateStage={handleNavigateStage}
              contextHint={contextHint}
            />
          </main>
        </div>

        {/* Bottom-Centered Cursor-Magnifying Floating Dock */}
        <FloatingDock
          activeItem={activeDockItem}
          persona={persona}
          onSelectHero={() => {
            setActiveDockItem('hero');
            scrollToElement('hero-stage');
          }}
          onSelectTab={handleSelectSubTab}
        />

        {/* Modals */}
        <CreateVmModal
          open={createModalOpen}
          onClose={() => setCreateModalOpen(false)}
          config={config}
          persona={persona}
          onCreated={handleModalVmCreated}
        />

        <CommandPalette
          open={paletteOpen}
          onClose={() => setPaletteOpen(false)}
          persona={persona}
          currentPolicy={config?.placementPolicy ?? 'best-fit'}
          onSelectTab={handleSelectSubTab}
          onSelectStage={handleNavigateStage}
          theme={theme}
          onToggleTheme={handleToggleTheme}
          onOpenCreateVm={() => setCreateModalOpen(true)}
          onTogglePolicy={handleChangePolicy}
          onChangePersona={handleChangePersona}
          onRunConsolidationPlan={() =>
            setConsolidationTriggerKey((prev) => prev + 1)
          }
          onRefresh={() => void refreshAll()}
        />
      </div>
    </MotionConfig>
  );
}

export default App;
