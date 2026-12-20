import { ArrowRightLeft, Play, Plus, Server, Square, Trash2 } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useMemo, useState } from 'react';
import type { HostDto, PersonaState, VmDto, VmStatus } from '../api/client';
import {
  BUTTON_INTERACTION,
  SPRING_FLIGHT,
  SPRING_GAUGE,
  SPRING_TACTILE,
  SVG_PATH_DRAW,
  useSpotlightPointer,
  vmFlightLayoutId,
} from '../styles/motion';

export interface RecentMigrationInfo {
  vmId: string;
  fromHostId?: string;
  toHostId: string;
}

interface VmFleetTableProps {
  vms: VmDto[];
  hosts: HostDto[];
  persona: PersonaState;
  busyVmId: string | null;
  onStopVm: (vmId: string) => void;
  onStartVm: (vmId: string) => void;
  onTerminateVm: (vmId: string) => void;
  onMigrateVm: (vmId: string, targetHostId: string) => void;
  onOpenCreateVm: () => void;
  recentMigration?: RecentMigrationInfo | null;
}

const FALLBACK_HOST_IDS = ['host-01', 'host-02', 'host-03', 'host-04'];

interface SpotlightRackBayProps {
  host: HostDto;
  dockedVms: VmDto[];
  isSource: boolean;
  isDest: boolean;
}

function SpotlightRackBay({
  host,
  dockedVms,
  isSource,
  isDest,
}: SpotlightRackBayProps) {
  const { ref, rotateX, rotateY, handleMouseMove, handleMouseLeave } =
    useSpotlightPointer<HTMLDivElement>({ maxTiltDeg: 3.5 });

  const cpuPct = Math.min(
    100,
    Math.round((host.usedVcpu / Math.max(1, host.virtualVcpu)) * 100),
  );

  return (
    <div className="nimbus-perspective">
      <motion.div
        ref={ref}
        onMouseMove={handleMouseMove}
        onMouseLeave={handleMouseLeave}
        style={{ rotateX, rotateY }}
        className={`nimbus-spotlight-card nimbus-preserve-3d flex h-full flex-col justify-between gap-2.5 rounded-2xl p-3.5 transition-colors ${
          isDest
            ? 'border-[var(--status-ok)] ring-1 ring-[var(--status-ok)]/30'
            : isSource
              ? 'border-[var(--accent-cyan)] ring-1 ring-[var(--accent-cyan)]/30'
              : ''
        }`}
      >
        <div className="relative z-10 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <span className="font-mono text-xs font-semibold text-[var(--text-primary)]">
              {host.hostId}
            </span>
            {isSource && (
              <span className="rounded-full bg-[var(--accent-primary-soft)] px-1.5 py-0.5 font-mono text-[9px] font-semibold uppercase text-[var(--accent-cyan)]">
                SRC
              </span>
            )}
            {isDest && (
              <span className="rounded-full bg-[var(--status-ok-soft)] px-1.5 py-0.5 font-mono text-[9px] font-semibold uppercase text-[var(--status-ok-text)]">
                DST
              </span>
            )}
          </div>
          <span className="font-mono text-[11px] text-[var(--text-secondary)] tabular-nums">
            {host.usedVcpu}/{host.virtualVcpu} vCPU
          </span>
        </div>

        {/* Hairline CPU gauge */}
        <div className="relative z-10 h-1 w-full overflow-hidden rounded-full bg-[var(--bg-surface-muted)]">
          <motion.div
            initial={false}
            animate={{ width: `${cpuPct}%` }}
            transition={SPRING_GAUGE}
            className="h-full rounded-full"
            style={{
              backgroundColor:
                cpuPct > 75 ? 'var(--status-warn)' : 'var(--accent-cyan)',
            }}
          />
        </div>

        {/* Docked VM pills with shared layoutId */}
        <div className="relative z-10 flex min-h-[30px] flex-wrap items-center gap-1.5">
          {dockedVms.length === 0 ? (
            <span className="font-mono text-[10px] text-[var(--text-muted)]">
              Standby capacity
            </span>
          ) : (
            dockedVms.map((vm) => {
              const isRunning = vm.status === 'RUNNING';
              return (
                <motion.div
                  key={vm.id}
                  layoutId={vmFlightLayoutId(vm.id)}
                  transition={SPRING_FLIGHT}
                  data-testid={`fleet-rack-vm-${vm.id}`}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-[11px] font-medium ${
                    isRunning
                      ? 'border-[var(--status-ok)]/35 bg-[var(--status-ok-soft)] text-[var(--status-ok-text)]'
                      : 'border-[var(--status-warn)]/35 bg-[var(--status-warn-soft)] text-[var(--status-warn-text)]'
                  }`}
                >
                  <span
                    className="h-1.5 w-1.5 rounded-full"
                    style={{
                      backgroundColor: isRunning
                        ? 'var(--status-ok)'
                        : 'var(--status-warn)',
                    }}
                  />
                  <span className="max-w-[90px] truncate">{vm.name}</span>
                  <span className="text-[10px] opacity-75">{vm.vcpu}c</span>
                </motion.div>
              );
            })
          )}
        </div>
      </motion.div>
    </div>
  );
}

export function VmFleetTable({
  vms,
  hosts,
  persona,
  busyVmId,
  onStopVm,
  onStartVm,
  onTerminateVm,
  onMigrateVm,
  onOpenCreateVm,
  recentMigration,
}: VmFleetTableProps) {
  const [statusFilter, setStatusFilter] = useState<'ALL' | VmStatus>('ALL');
  const [targetHosts, setTargetHosts] = useState<Record<string, string>>({});
  const [localMigration, setLocalMigration] = useState<
    (RecentMigrationInfo & { key: number }) | null
  >(null);

  useEffect(() => {
    if (!localMigration) return;
    const timer = window.setTimeout(() => {
      setLocalMigration(null);
    }, 4500);
    return () => window.clearTimeout(timer);
  }, [localMigration]);

  const orderedHosts = useMemo(() => {
    if (hosts.length > 0) {
      return [...hosts].sort((a, b) => a.sortOrder - b.sortOrder);
    }
    return FALLBACK_HOST_IDS.map((id, idx) => ({
      id,
      hostId: id,
      name: id,
      sortOrder: idx,
      physicalCores: 16,
      physicalRamGb: 32,
      virtualVcpu: 24,
      virtualRamGb: 32,
      usedVcpu: 0,
      freeVcpu: 24,
      usedRamGb: 0,
      freeRamGb: 32,
      runningVmCount: 0,
      stoppedVmCount: 0,
      cpuUtilizationPct: 0,
      ramUtilizationPct: 0,
      vms: [],
    })) as HostDto[];
  }, [hosts]);

  const hostIds = useMemo(() => orderedHosts.map((h) => h.hostId), [orderedHosts]);

  const filtered = useMemo(
    () => vms.filter((vm) => (statusFilter === 'ALL' ? true : vm.status === statusFilter)),
    [vms, statusFilter],
  );

  const activeRackVmsByHost = useMemo(() => {
    const map = new Map<string, VmDto[]>();
    for (const hId of hostIds) {
      map.set(hId, []);
    }
    for (const vm of vms) {
      if (vm.status === 'TERMINATED') continue;
      const bucket = map.get(vm.hostId);
      if (bucket) {
        bucket.push(vm);
      } else {
        map.set(vm.hostId, [vm]);
      }
    }
    return map;
  }, [vms, hostIds]);

  const activeMigration = useMemo(() => {
    if (recentMigration) {
      return {
        ...recentMigration,
        key: `prop-${recentMigration.vmId}-${recentMigration.toHostId}`,
      };
    }
    if (localMigration) {
      return { ...localMigration, key: `local-${localMigration.key}` };
    }
    return null;
  }, [recentMigration, localMigration]);

  const flightArc = useMemo(() => {
    if (!activeMigration || !activeMigration.fromHostId) return null;
    const fromIdx = hostIds.indexOf(activeMigration.fromHostId);
    const toIdx = hostIds.indexOf(activeMigration.toHostId);
    if (fromIdx === -1 || toIdx === -1 || fromIdx === toIdx) return null;

    const total = hostIds.length;
    const x1 = ((fromIdx + 0.5) / total) * 800;
    const x2 = ((toIdx + 0.5) / total) * 800;
    const c1x = x1 + (x2 - x1) * 0.25;
    const c2x = x1 + (x2 - x1) * 0.75;
    const distance = Math.abs(toIdx - fromIdx);
    const ctrlY = Math.max(6, 26 - distance * 7);
    const pathD = `M ${x1} 50 C ${c1x} ${ctrlY}, ${c2x} ${ctrlY}, ${x2} 50`;
    const vmName =
      vms.find((v) => v.id === activeMigration.vmId)?.name ??
      activeMigration.vmId.slice(0, 8);

    return {
      key: activeMigration.key,
      x1,
      x2,
      pathD,
      vmName,
      fromHostId: activeMigration.fromHostId,
      toHostId: activeMigration.toHostId,
    };
  }, [activeMigration, hostIds, vms]);

  const getDefaultTargetHost = (vm: VmDto): string => {
    if (targetHosts[vm.id] && targetHosts[vm.id] !== vm.hostId) {
      return targetHosts[vm.id];
    }
    return hostIds.find((id) => id !== vm.hostId) ?? vm.hostId;
  };

  const triggerMigrate = (vm: VmDto, targetHostId: string) => {
    setLocalMigration({
      vmId: vm.id,
      fromHostId: vm.hostId,
      toHostId: targetHostId,
      key: Date.now(),
    });
    onMigrateVm(vm.id, targetHostId);
  };

  return (
    <div className="space-y-6" data-testid="vm-fleet-view">
      {/* Open Typographic Header & Kinetic Filter Pills */}
      <div className="flex flex-col gap-4 border-b border-[var(--border-subtle)] pb-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <span className="font-mono text-[10px] uppercase tracking-[0.2em] text-[var(--text-muted)]">
            Live Fleet &amp; Cross-Host Mobility
          </span>
          <h2 className="mt-1 font-display text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
            Virtual Machine Fleet
          </h2>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            {persona.role === 'admin'
              ? 'Full tenant visibility with live cross-host migration.'
              : `Tenant-isolated scope: "${persona.tenantId}" workloads only.`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="inline-flex rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1">
            {(['ALL', 'RUNNING', 'STOPPED', 'TERMINATED'] as const).map((st) => {
              const isActive = statusFilter === st;
              return (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  data-testid={`vm-filter-${st.toLowerCase()}`}
                  className={`rounded-full px-3 py-1 font-mono text-[11px] font-medium transition-colors ${
                    isActive
                      ? 'bg-[var(--cta-bg)] text-[var(--cta-text)]'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {st}
                </button>
              );
            })}
          </div>

          <motion.button
            {...BUTTON_INTERACTION}
            type="button"
            onClick={onOpenCreateVm}
            className="inline-flex items-center gap-1.5 rounded-full bg-[var(--cta-bg)] px-4 py-1.5 text-xs font-semibold text-[var(--cta-text)] transition-opacity hover:opacity-90"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>New VM</span>
          </motion.button>
        </div>
      </div>

      {/* Spatial Cross-Host Flight Stage */}
      <section
        aria-label="Live cross-host VM distribution"
        className="nimbus-dot-grid rounded-2xl border border-[var(--border-subtle)] p-4 sm:p-5"
      >
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Server className="h-4 w-4 text-[var(--accent-cyan)]" />
            <h3 className="font-display text-sm font-semibold text-[var(--text-primary)]">
              Spatial Cross-Host Flight Stage
            </h3>
            <span className="font-mono text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
              Active &amp; Stopped Capsules
            </span>
          </div>

          {flightArc && (
            <div className="inline-flex items-center gap-1.5 rounded-full border border-[var(--accent-cyan)]/40 bg-[var(--accent-primary-soft)] px-3 py-0.5 font-mono text-[11px] font-semibold text-[var(--accent-cyan)]">
              <ArrowRightLeft className="h-3 w-3" />
              <span>
                {flightArc.vmName}: {flightArc.fromHostId} → {flightArc.toHostId}
              </span>
            </div>
          )}
        </div>

        {/* Animated Cubic-Bezier Flight Arc Corridor */}
        <AnimatePresence>
          {flightArc && (
            <motion.div
              key={flightArc.key}
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 58 }}
              exit={{ opacity: 0, height: 0 }}
              transition={SPRING_TACTILE}
              className="mb-2.5 hidden overflow-hidden sm:block"
            >
              <svg
                viewBox="0 0 800 58"
                preserveAspectRatio="none"
                className="h-14 w-full"
                aria-hidden="true"
              >
                <path
                  d={flightArc.pathD}
                  fill="none"
                  stroke="var(--border-default)"
                  strokeWidth="1.5"
                  strokeDasharray="4 4"
                />
                <motion.path
                  d={flightArc.pathD}
                  fill="none"
                  stroke="var(--accent-cyan)"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  variants={SVG_PATH_DRAW}
                  initial="hidden"
                  animate="visible"
                  className="nimbus-beam-flow"
                />
                <circle cx={flightArc.x1} cy={50} r={4.5} fill="var(--accent-primary)" />
                <circle cx={flightArc.x2} cy={50} r={4.5} fill="var(--status-ok)" />
              </svg>
            </motion.div>
          )}
        </AnimatePresence>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {orderedHosts.map((host) => (
            <SpotlightRackBay
              key={host.hostId}
              host={host}
              dockedVms={activeRackVmsByHost.get(host.hostId) ?? []}
              isSource={activeMigration?.fromHostId === host.hostId}
              isDest={activeMigration?.toHostId === host.hostId}
            />
          ))}
        </div>
      </section>

      {/* Borderless Hairline Fleet Table */}
      <div className="overflow-x-auto rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
        <table className="w-full text-left text-sm" data-testid="vm-fleet-table">
          <thead>
            <tr className="border-b border-[var(--border-subtle)] text-[11px] font-mono uppercase tracking-wider text-[var(--text-muted)]">
              <th className="px-4 py-3 font-medium">VM / OS Image</th>
              <th className="px-4 py-3 font-medium">Tenant</th>
              <th className="px-4 py-3 font-medium">Host</th>
              <th className="px-4 py-3 font-medium">Spec</th>
              <th className="px-4 py-3 font-medium">Lifecycle</th>
              <th className="px-4 py-3 text-right font-medium">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border-subtle)]">
            {filtered.length === 0 ? (
              <tr>
                <td
                  colSpan={6}
                  className="px-4 py-12 text-center text-sm text-[var(--text-muted)]"
                >
                  No virtual machines match the current filter.
                </td>
              </tr>
            ) : (
              filtered.map((vm) => {
                const isBusy = busyVmId === vm.id;
                const selectedTarget = getDefaultTargetHost(vm);

                return (
                  <tr
                    key={vm.id}
                    data-testid={`vm-row-${vm.id}`}
                    data-vm-name={vm.name}
                    className="group transition-colors hover:bg-[var(--bg-surface-elevated)]"
                  >
                    <td className="px-4 py-3.5">
                      <div className="font-medium text-[var(--text-primary)]">
                        {vm.name}
                      </div>
                      <div className="font-mono text-[11px] text-[var(--text-muted)]">
                        {vm.osImageId} · {vm.id.slice(0, 8)}
                      </div>
                    </td>

                    <td className="px-4 py-3.5">
                      <span className="rounded-full border border-[var(--border-subtle)] px-2.5 py-0.5 font-mono text-xs text-[var(--text-secondary)]">
                        {vm.tenantId}
                      </span>
                    </td>

                    <td className="px-4 py-3.5 font-mono text-xs font-semibold text-[var(--accent-cyan)]">
                      {vm.hostId}
                    </td>

                    <td className="px-4 py-3.5 font-mono text-xs text-[var(--text-primary)] tabular-nums">
                      {vm.vcpu} vCPU / {vm.ramGb} GB
                    </td>

                    <td className="px-4 py-3.5">
                      {vm.status === 'RUNNING' && (
                        <span
                          data-testid={`vm-status-${vm.id}`}
                          className="inline-flex items-center gap-1.5 rounded-full border border-[var(--status-ok)]/35 bg-[var(--status-ok-soft)] px-2.5 py-0.5 font-mono text-[11px] font-semibold text-[var(--status-ok-text)]"
                        >
                          <span
                            className="h-1.5 w-1.5 rounded-full"
                            style={{ backgroundColor: 'var(--status-ok)' }}
                          />
                          RUNNING
                        </span>
                      )}
                      {vm.status === 'STOPPED' && (
                        <div className="space-y-1">
                          <span
                            data-testid={`vm-status-${vm.id}`}
                            className="inline-flex items-center gap-1.5 rounded-full border border-[var(--status-warn)]/35 bg-[var(--status-warn-soft)] px-2.5 py-0.5 font-mono text-[11px] font-semibold text-[var(--status-warn-text)]"
                          >
                            <span
                              className="h-1.5 w-1.5 rounded-full"
                              style={{ backgroundColor: 'var(--status-warn)' }}
                            />
                            STOPPED
                          </span>
                          <div className="font-mono text-[10px] text-[var(--text-muted)]">
                            0 vCPU / 0 GB used (freed on {vm.hostId})
                          </div>
                        </div>
                      )}
                      {vm.status === 'TERMINATED' && (
                        <span
                          data-testid={`vm-status-${vm.id}`}
                          className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-subtle)] px-2.5 py-0.5 font-mono text-[11px] font-medium text-[var(--text-muted)]"
                        >
                          TERMINATED
                        </span>
                      )}
                    </td>

                    <td className="px-4 py-3.5">
                      <div className="flex flex-wrap items-center justify-end gap-2">
                        {vm.status === 'RUNNING' && (
                          <>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => onStopVm(vm.id)}
                              data-testid={`vm-stop-${vm.id}`}
                              className="inline-flex items-center gap-1 rounded-full border border-[var(--status-warn)]/35 bg-[var(--status-warn-soft)] px-3 py-1 text-xs font-medium text-[var(--status-warn-text)] transition-opacity hover:opacity-85 disabled:opacity-50"
                            >
                              <Square className="h-3 w-3" />
                              Stop
                            </button>

                            {persona.role === 'admin' && (
                              <div className="inline-flex items-center gap-1 rounded-full border border-[var(--border-default)] bg-[var(--bg-surface-muted)] p-0.5">
                                <select
                                  aria-label={`Target host for ${vm.name}`}
                                  value={selectedTarget}
                                  onChange={(e) =>
                                    setTargetHosts((prev) => ({
                                      ...prev,
                                      [vm.id]: e.target.value,
                                    }))
                                  }
                                  data-testid={`vm-migrate-select-${vm.id}`}
                                  className="rounded-full bg-transparent px-2 py-1 font-mono text-xs text-[var(--text-primary)] focus:outline-none"
                                >
                                  {hostIds
                                    .filter((id) => id !== vm.hostId)
                                    .map((id) => (
                                      <option key={id} value={id} className="bg-[var(--bg-surface)] text-[var(--text-primary)]">
                                        {id}
                                      </option>
                                    ))}
                                </select>
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => triggerMigrate(vm, selectedTarget)}
                                  data-testid={`vm-migrate-btn-${vm.id}`}
                                  className="inline-flex items-center gap-1 rounded-full bg-[var(--accent-primary-soft)] px-2.5 py-1 text-xs font-semibold text-[var(--accent-cyan)] transition-opacity hover:opacity-85 disabled:opacity-50"
                                >
                                  <ArrowRightLeft className="h-3 w-3" />
                                  Migrate
                                </button>
                              </div>
                            )}
                          </>
                        )}

                        {vm.status === 'STOPPED' && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => onStartVm(vm.id)}
                            data-testid={`vm-start-${vm.id}`}
                            className="inline-flex items-center gap-1 rounded-full border border-[var(--status-ok)]/35 bg-[var(--status-ok-soft)] px-3 py-1 text-xs font-medium text-[var(--status-ok-text)] transition-opacity hover:opacity-85 disabled:opacity-50"
                          >
                            <Play className="h-3 w-3" />
                            Start
                          </button>
                        )}

                        {vm.status !== 'TERMINATED' && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => onTerminateVm(vm.id)}
                            data-testid={`vm-terminate-${vm.id}`}
                            className="inline-flex items-center gap-1 rounded-full border border-[var(--status-danger)]/35 bg-[var(--status-danger-soft)] px-3 py-1 text-xs font-medium text-[var(--status-danger-text)] transition-opacity hover:opacity-85 disabled:opacity-50"
                          >
                            <Trash2 className="h-3 w-3" />
                            Terminate
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
