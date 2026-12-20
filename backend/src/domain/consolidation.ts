import { createHash } from 'node:crypto';
import { getConfig } from '../config.js';
import { query, withTransaction } from '../db/pool.js';
import { conflict } from './errors.js';
import { insertVmEvent, mapEventRow, type CallerRole, type VmEventDto } from './lifecycle.js';
import {
  computeHostSnapshots,
  lockClusterState,
  round2,
  type HostRow,
  type HostSnapshot,
  type VmRow,
  type VmStatus,
} from './placement.js';

export type HeatLevel = 'idle' | 'cool' | 'warm' | 'high' | 'critical';

export interface HeatmapVmBlock {
  redacted: false;
  id: string;
  name: string;
  tenantId: string;
  vcpu: number;
  ramGb: number;
  osImageId: string;
  status: VmStatus;
}

export interface RedactedHeatmapVmBlock {
  redacted: true;
  vcpu: number;
  ramGb: number;
  status: VmStatus;
}

export type HeatmapBlock = HeatmapVmBlock | RedactedHeatmapVmBlock;

export interface HostHeatmapEntry {
  id: string;
  hostId: string;
  name: string;
  sortOrder: number;
  physicalCores: number;
  physicalRamGb: number;
  virtualVcpu: number;
  virtualRamGb: number;
  usedVcpu: number;
  freeVcpu: number;
  usedRamGb: number;
  freeRamGb: number;
  runningVmCount: number;
  stoppedVmCount: number;
  cpuUtilizationPct: number;
  ramUtilizationPct: number;
  powerWatts: number;
  heatLevel: HeatLevel;
  blocks: HeatmapBlock[];
}

export interface HeatmapResponse {
  hosts: HostHeatmapEntry[];
  summary: {
    totalHosts: number;
    totalPowerWatts: number;
    totalUsedVcpu: number;
    totalVirtualVcpu: number;
    totalUsedRamGb: number;
    totalVirtualRamGb: number;
    totalRunningVms: number;
    totalStoppedVms: number;
  };
}

export interface PlannedMigration {
  vmId: string;
  vmName: string;
  tenantId: string;
  vcpu: number;
  ramGb: number;
  fromHostId: string;
  toHostId: string;
}

export interface ConsolidationHostPlan {
  hostId: string;
  name: string;
  before: {
    runningVmCount: number;
    usedVcpu: number;
    usedRamGb: number;
    powerWatts: number;
    state: 'active' | 'idle';
  };
  after: {
    runningVmCount: number;
    usedVcpu: number;
    usedRamGb: number;
    powerWatts: number;
    state: 'active' | 'idle' | 'standby';
  };
}

export interface ConsolidationPlan {
  planFingerprint: string;
  canConsolidate: boolean;
  currentTotalWatts: number;
  plannedTotalWatts: number;
  wattsSaved: number;
  dailyKwhSaved: number;
  monthlyKwhSaved: number;
  monthlyInrSaved: number;
  co2KgSavedPerMonth: number;
  activeHostsBefore: number;
  activeHostsAfter: number;
  vacatedHostIds: string[];
  standbyHostIds: string[];
  migrations: PlannedMigration[];
  hosts: ConsolidationHostPlan[];
  energyModel: {
    idleHostWatts: number;
    activeBaseWatts: number;
    wattsPerVcpu: number;
    electricityInrPerKwh: number;
    co2KgPerKwh: number;
  };
}

export interface ApplyConsolidationResult {
  appliedCount: number;
  migrations: PlannedMigration[];
  events: VmEventDto[];
  plan: ConsolidationPlan;
}

function round4(n: number): number {
  return Math.round(n * 10_000) / 10_000;
}

export function computeHostPowerWatts(
  runningVmCount: number,
  usedVcpu: number,
  standby = false,
): number {
  const { idleHostWatts, activeBaseWatts, wattsPerVcpu } = getConfig().energyModel;
  if (runningVmCount > 0) {
    return round2(activeBaseWatts + usedVcpu * wattsPerVcpu);
  }
  return standby ? 0 : idleHostWatts;
}

function classifyHeatLevel(snapshot: HostSnapshot): HeatLevel {
  if (snapshot.runningVmCount === 0) {
    return 'idle';
  }
  const peak = Math.max(snapshot.cpuUtilizationPct, snapshot.ramUtilizationPct);
  if (peak >= 90) {
    return 'critical';
  }
  if (peak >= 75) {
    return 'high';
  }
  if (peak >= 45) {
    return 'warm';
  }
  return 'cool';
}

export async function getClusterHeatmap(params: {
  role: CallerRole;
  tenantId?: string;
}): Promise<HeatmapResponse> {
  const [hostsRes, vmsRes] = await Promise.all([
    query<HostRow>('SELECT * FROM hosts ORDER BY sort_order ASC'),
    query<VmRow>(
      "SELECT * FROM vms WHERE status <> 'TERMINATED' ORDER BY created_at ASC, id ASC",
    ),
  ]);

  const snapshots = computeHostSnapshots(hostsRes.rows, vmsRes.rows);

  const hosts: HostHeatmapEntry[] = snapshots.map((h) => {
    const hostVms = [...h.runningVms, ...h.stoppedVms];
    const blocks: HeatmapBlock[] = hostVms.map((vm) => {
      const canSeeMetadata =
        params.role === 'admin' || (params.tenantId !== undefined && vm.tenant_id === params.tenantId);

      if (canSeeMetadata) {
        return {
          redacted: false,
          id: vm.id,
          name: vm.name,
          tenantId: vm.tenant_id,
          vcpu: Number(vm.vcpu),
          ramGb: Number(vm.ram_gb),
          osImageId: vm.os_image_id,
          status: vm.status,
        };
      }

      return {
        redacted: true,
        vcpu: Number(vm.vcpu),
        ramGb: Number(vm.ram_gb),
        status: vm.status,
      };
    });

    return {
      id: h.hostId,
      hostId: h.hostId,
      name: h.name,
      sortOrder: h.sortOrder,
      physicalCores: h.physicalCores,
      physicalRamGb: h.physicalRamGb,
      virtualVcpu: h.virtualVcpu,
      virtualRamGb: h.virtualRamGb,
      usedVcpu: h.usedVcpu,
      freeVcpu: h.freeVcpu,
      usedRamGb: h.usedRamGb,
      freeRamGb: h.freeRamGb,
      runningVmCount: h.runningVmCount,
      stoppedVmCount: h.stoppedVmCount,
      cpuUtilizationPct: h.cpuUtilizationPct,
      ramUtilizationPct: h.ramUtilizationPct,
      powerWatts: computeHostPowerWatts(h.runningVmCount, h.usedVcpu, false),
      heatLevel: classifyHeatLevel(h),
      blocks,
    };
  });

  const summary = hosts.reduce(
    (acc, h) => {
      acc.totalPowerWatts = round2(acc.totalPowerWatts + h.powerWatts);
      acc.totalUsedVcpu += h.usedVcpu;
      acc.totalVirtualVcpu += h.virtualVcpu;
      acc.totalUsedRamGb = round2(acc.totalUsedRamGb + h.usedRamGb);
      acc.totalVirtualRamGb = round2(acc.totalVirtualRamGb + h.virtualRamGb);
      acc.totalRunningVms += h.runningVmCount;
      acc.totalStoppedVms += h.stoppedVmCount;
      return acc;
    },
    {
      totalHosts: hosts.length,
      totalPowerWatts: 0,
      totalUsedVcpu: 0,
      totalVirtualVcpu: 0,
      totalUsedRamGb: 0,
      totalVirtualRamGb: 0,
      totalRunningVms: 0,
      totalStoppedVms: 0,
    },
  );

  return { hosts, summary };
}

function computePlanFingerprint(runningVms: VmRow[], migrations: PlannedMigration[]): string {
  const vmSnapshot = [...runningVms]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((v) => `${v.id}@${v.host_id}:${v.vcpu}x${v.ram_gb}`);
  const migrationSnapshot = migrations.map((m) => `${m.vmId}:${m.fromHostId}->${m.toHostId}`);
  return createHash('sha256')
    .update(JSON.stringify({ vmSnapshot, migrationSnapshot }))
    .digest('hex')
    .slice(0, 16);
}

export function computeConsolidationPlan(hosts: HostRow[], vms: VmRow[]): ConsolidationPlan {
  const cfg = getConfig();
  const energy = cfg.energyModel;
  const sortedHosts = [...hosts].sort((a, b) => a.sort_order - b.sort_order);
  const currentSnapshots = computeHostSnapshots(sortedHosts, vms);
  const snapshotById = new Map(currentSnapshots.map((s) => [s.hostId, s]));

  const currentPowerByHost = new Map<string, number>();
  let currentTotalWatts = 0;
  for (const snap of currentSnapshots) {
    const watts = computeHostPowerWatts(snap.runningVmCount, snap.usedVcpu, false);
    currentPowerByHost.set(snap.hostId, watts);
    currentTotalWatts += watts;
  }
  currentTotalWatts = round2(currentTotalWatts);

  const activeHostsBefore = currentSnapshots.filter((s) => s.runningVmCount > 0).length;

  const runningVms = vms
    .filter((v) => v.status === 'RUNNING')
    .sort((a, b) => {
      const vcpuDiff = Number(b.vcpu) - Number(a.vcpu);
      if (vcpuDiff !== 0) {
        return vcpuDiff;
      }
      const ramDiff = Number(b.ram_gb) - Number(a.ram_gb);
      if (Math.abs(ramDiff) > 1e-9) {
        return ramDiff;
      }
      return a.id.localeCompare(b.id);
    });

  // First-Fit Decreasing bin packing onto host-01..host-04
  const bins = new Map<
    string,
    {
      freeVcpu: number;
      freeRamGb: number;
      usedVcpu: number;
      usedRamGb: number;
      runningCount: number;
    }
  >();
  for (const h of sortedHosts) {
    bins.set(h.id, {
      freeVcpu: Number(h.virtual_vcpu),
      freeRamGb: Number(h.virtual_ram_gb),
      usedVcpu: 0,
      usedRamGb: 0,
      runningCount: 0,
    });
  }

  let allPacked = true;
  const assignedHostByVmId = new Map<string, string>();

  for (const vm of runningVms) {
    const reqVcpu = Number(vm.vcpu);
    const reqRam = Number(vm.ram_gb);
    let placed = false;

    for (const h of sortedHosts) {
      const bin = bins.get(h.id)!;
      if (bin.freeVcpu >= reqVcpu && bin.freeRamGb >= reqRam) {
        bin.freeVcpu -= reqVcpu;
        bin.freeRamGb -= reqRam;
        bin.usedVcpu += reqVcpu;
        bin.usedRamGb += reqRam;
        bin.runningCount += 1;
        assignedHostByVmId.set(vm.id, h.id);
        placed = true;
        break;
      }
    }

    if (!placed) {
      allPacked = false;
      break;
    }
  }

  const rawMigrations: PlannedMigration[] = [];
  if (allPacked) {
    for (const vm of runningVms) {
      const targetHostId = assignedHostByVmId.get(vm.id);
      if (targetHostId && targetHostId !== vm.host_id) {
        rawMigrations.push({
          vmId: vm.id,
          vmName: vm.name,
          tenantId: vm.tenant_id,
          vcpu: Number(vm.vcpu),
          ramGb: Number(vm.ram_gb),
          fromHostId: vm.host_id,
          toHostId: targetHostId,
        });
      }
    }
  }

  const activeHostsAfterCandidate = sortedHosts.filter(
    (h) => (bins.get(h.id)?.runningCount ?? 0) > 0,
  ).length;

  const vacatedCandidates = sortedHosts
    .filter((h) => {
      const before = snapshotById.get(h.id)!;
      const after = bins.get(h.id)!;
      return before.runningVmCount > 0 && after.runningCount === 0;
    })
    .map((h) => h.id);

  let plannedTotalWattsCandidate = 0;
  for (const h of sortedHosts) {
    const after = bins.get(h.id)!;
    const isVacated = vacatedCandidates.includes(h.id);
    plannedTotalWattsCandidate += computeHostPowerWatts(
      after.runningCount,
      after.usedVcpu,
      isVacated,
    );
  }
  plannedTotalWattsCandidate = round2(plannedTotalWattsCandidate);

  const candidateWattsSaved = round2(currentTotalWatts - plannedTotalWattsCandidate);
  const hasRealImprovement =
    allPacked &&
    rawMigrations.length > 0 &&
    vacatedCandidates.length > 0 &&
    activeHostsAfterCandidate < activeHostsBefore &&
    candidateWattsSaved > 0;

  const migrations = hasRealImprovement ? rawMigrations : [];
  const vacatedHostIds = hasRealImprovement ? vacatedCandidates : [];
  const standbyHostIds = vacatedHostIds;
  const activeHostsAfter = hasRealImprovement ? activeHostsAfterCandidate : activeHostsBefore;
  const plannedTotalWatts = hasRealImprovement ? plannedTotalWattsCandidate : currentTotalWatts;
  const wattsSaved = hasRealImprovement ? Math.max(0, candidateWattsSaved) : 0;

  const dailyKwhSaved = round4((wattsSaved * 24) / 1000);
  const monthlyKwhSaved = round4(dailyKwhSaved * 30);
  const monthlyInrSaved = round4(monthlyKwhSaved * energy.electricityInrPerKwh);
  const co2KgSavedPerMonth = round4(monthlyKwhSaved * energy.co2KgPerKwh);

  const hostPlans: ConsolidationHostPlan[] = sortedHosts.map((h) => {
    const beforeSnap = snapshotById.get(h.id)!;
    const beforeWatts = currentPowerByHost.get(h.id)!;

    if (!hasRealImprovement) {
      return {
        hostId: h.id,
        name: h.name,
        before: {
          runningVmCount: beforeSnap.runningVmCount,
          usedVcpu: beforeSnap.usedVcpu,
          usedRamGb: beforeSnap.usedRamGb,
          powerWatts: beforeWatts,
          state: beforeSnap.runningVmCount > 0 ? 'active' : 'idle',
        },
        after: {
          runningVmCount: beforeSnap.runningVmCount,
          usedVcpu: beforeSnap.usedVcpu,
          usedRamGb: beforeSnap.usedRamGb,
          powerWatts: beforeWatts,
          state: beforeSnap.runningVmCount > 0 ? 'active' : 'idle',
        },
      };
    }

    const afterBin = bins.get(h.id)!;
    const isVacated = vacatedHostIds.includes(h.id);
    const afterState: 'active' | 'idle' | 'standby' =
      afterBin.runningCount > 0 ? 'active' : isVacated ? 'standby' : 'idle';
    const afterWatts = computeHostPowerWatts(afterBin.runningCount, afterBin.usedVcpu, isVacated);

    return {
      hostId: h.id,
      name: h.name,
      before: {
        runningVmCount: beforeSnap.runningVmCount,
        usedVcpu: beforeSnap.usedVcpu,
        usedRamGb: beforeSnap.usedRamGb,
        powerWatts: beforeWatts,
        state: beforeSnap.runningVmCount > 0 ? 'active' : 'idle',
      },
      after: {
        runningVmCount: afterBin.runningCount,
        usedVcpu: afterBin.usedVcpu,
        usedRamGb: round2(afterBin.usedRamGb),
        powerWatts: afterWatts,
        state: afterState,
      },
    };
  });

  const planFingerprint = computePlanFingerprint(runningVms, migrations);

  return {
    planFingerprint,
    canConsolidate: migrations.length > 0,
    currentTotalWatts,
    plannedTotalWatts,
    wattsSaved,
    dailyKwhSaved,
    monthlyKwhSaved,
    monthlyInrSaved,
    co2KgSavedPerMonth,
    activeHostsBefore,
    activeHostsAfter,
    vacatedHostIds,
    standbyHostIds,
    migrations,
    hosts: hostPlans,
    energyModel: {
      idleHostWatts: energy.idleHostWatts,
      activeBaseWatts: energy.activeBaseWatts,
      wattsPerVcpu: energy.wattsPerVcpu,
      electricityInrPerKwh: energy.electricityInrPerKwh,
      co2KgPerKwh: energy.co2KgPerKwh,
    },
  };
}

export async function generateConsolidationPlan(): Promise<ConsolidationPlan> {
  const [hostsRes, vmsRes] = await Promise.all([
    query<HostRow>('SELECT * FROM hosts ORDER BY sort_order ASC'),
    query<VmRow>("SELECT * FROM vms WHERE status <> 'TERMINATED' ORDER BY id ASC"),
  ]);
  return computeConsolidationPlan(hostsRes.rows, vmsRes.rows);
}

export async function applyConsolidationPlan(params: {
  actor: string;
  planFingerprint?: string;
  requestedMigrations?: Array<{ vmId: string; fromHostId?: string; toHostId: string }>;
}): Promise<ApplyConsolidationResult> {
  return withTransaction(async (client) => {
    const state = await lockClusterState(client);
    const livePlan = computeConsolidationPlan(state.hosts, state.vms);

    if (
      params.planFingerprint !== undefined &&
      params.planFingerprint !== livePlan.planFingerprint
    ) {
      throw conflict(
        'CONSOLIDATION_STALE_STATE',
        'Consolidation plan is stale',
        'Cluster state changed since the consolidation plan was computed. Generate a fresh plan before applying.',
        {
          expectedFingerprint: params.planFingerprint,
          currentFingerprint: livePlan.planFingerprint,
        },
      );
    }

    const hostMap = new Map(state.hosts.map((h) => [h.id, h]));
    const vmMap = new Map(state.vms.map((v) => [v.id, v]));

    let migrationsToRun: PlannedMigration[];
    if (params.requestedMigrations !== undefined) {
      migrationsToRun = params.requestedMigrations.map((reqMig) => {
        const vm = vmMap.get(reqMig.vmId);
        if (!vm || vm.status !== 'RUNNING') {
          throw conflict(
            'CONSOLIDATION_STALE_STATE',
            'Consolidation plan is stale',
            `VM "${reqMig.vmId}" is no longer RUNNING.`,
            { vmId: reqMig.vmId },
          );
        }
        if (reqMig.fromHostId && reqMig.fromHostId !== vm.host_id) {
          throw conflict(
            'CONSOLIDATION_STALE_STATE',
            'Consolidation plan is stale',
            `VM "${vm.name}" (${vm.id}) moved from "${reqMig.fromHostId}" to "${vm.host_id}".`,
            { vmId: vm.id, expectedFromHostId: reqMig.fromHostId, actualHostId: vm.host_id },
          );
        }
        if (!hostMap.has(reqMig.toHostId) || reqMig.toHostId === vm.host_id) {
          throw conflict(
            'CONSOLIDATION_STALE_STATE',
            'Invalid migration target in consolidation plan',
            `Target host "${reqMig.toHostId}" is invalid or matches current host for VM "${vm.name}".`,
            { vmId: vm.id, toHostId: reqMig.toHostId },
          );
        }
        return {
          vmId: vm.id,
          vmName: vm.name,
          tenantId: vm.tenant_id,
          vcpu: Number(vm.vcpu),
          ramGb: Number(vm.ram_gb),
          fromHostId: vm.host_id,
          toHostId: reqMig.toHostId,
        };
      });
    } else {
      migrationsToRun = livePlan.migrations;
    }

    if (migrationsToRun.length === 0) {
      return {
        appliedCount: 0,
        migrations: [],
        events: [],
        plan: livePlan,
      };
    }

    // Validate net post-consolidation capacity across all hosts before applying
    const seenVmIds = new Set<string>();
    const simulatedHostByVm = new Map<string, string>();
    for (const vm of state.vms) {
      if (vm.status === 'RUNNING') {
        simulatedHostByVm.set(vm.id, vm.host_id);
      }
    }
    for (const m of migrationsToRun) {
      if (seenVmIds.has(m.vmId)) {
        throw conflict(
          'CONSOLIDATION_STALE_STATE',
          'Duplicate VM in consolidation plan',
          `VM "${m.vmId}" appears multiple times in the migration plan.`,
        );
      }
      seenVmIds.add(m.vmId);
      simulatedHostByVm.set(m.vmId, m.toHostId);
    }

    const postUsedVcpu = new Map<string, number>();
    const postUsedRam = new Map<string, number>();
    for (const h of state.hosts) {
      postUsedVcpu.set(h.id, 0);
      postUsedRam.set(h.id, 0);
    }
    for (const vm of state.vms) {
      if (vm.status !== 'RUNNING') continue;
      const destHost = simulatedHostByVm.get(vm.id)!;
      postUsedVcpu.set(destHost, (postUsedVcpu.get(destHost) ?? 0) + Number(vm.vcpu));
      postUsedRam.set(destHost, (postUsedRam.get(destHost) ?? 0) + Number(vm.ram_gb));
    }
    for (const h of state.hosts) {
      const vcpu = postUsedVcpu.get(h.id) ?? 0;
      const ram = postUsedRam.get(h.id) ?? 0;
      if (vcpu > Number(h.virtual_vcpu) || ram > Number(h.virtual_ram_gb)) {
        throw conflict(
          'CONSOLIDATION_STALE_STATE',
          'Insufficient host capacity for consolidation plan',
          `Applying migrations would exceed capacity on "${h.id}" (${vcpu}/${h.virtual_vcpu} vCPU, ${ram}/${h.virtual_ram_gb} GB RAM).`,
          { hostId: h.id, postUsedVcpu: vcpu, postUsedRamGb: ram },
        );
      }
    }

    // Order migrations greedily so hosts with free capacity receive VMs first
    const liveFreeVcpu = new Map<string, number>();
    const liveFreeRam = new Map<string, number>();
    for (const snap of state.snapshots) {
      liveFreeVcpu.set(snap.hostId, snap.freeVcpu);
      liveFreeRam.set(snap.hostId, snap.freeRamGb);
    }

    const remaining = [...migrationsToRun];
    const orderedMigrations: PlannedMigration[] = [];
    while (remaining.length > 0) {
      const readyIdx = remaining.findIndex((m) => {
        const freeCpu = liveFreeVcpu.get(m.toHostId) ?? 0;
        const freeRam = liveFreeRam.get(m.toHostId) ?? 0;
        return freeCpu >= m.vcpu && freeRam >= m.ramGb;
      });
      const chosenIdx = readyIdx >= 0 ? readyIdx : 0;
      const [chosen] = remaining.splice(chosenIdx, 1);
      liveFreeVcpu.set(chosen.fromHostId, (liveFreeVcpu.get(chosen.fromHostId) ?? 0) + chosen.vcpu);
      liveFreeRam.set(chosen.fromHostId, (liveFreeRam.get(chosen.fromHostId) ?? 0) + chosen.ramGb);
      liveFreeVcpu.set(chosen.toHostId, (liveFreeVcpu.get(chosen.toHostId) ?? 0) - chosen.vcpu);
      liveFreeRam.set(chosen.toHostId, (liveFreeRam.get(chosen.toHostId) ?? 0) - chosen.ramGb);
      orderedMigrations.push(chosen);
    }

    const now = new Date();
    const events: VmEventDto[] = [];

    for (const mig of orderedMigrations) {
      await client.query(
        `
        UPDATE vms
        SET host_id = $1, updated_at = $2
        WHERE id = $3
        `,
        [mig.toHostId, now, mig.vmId],
      );

      const ev = await insertVmEvent(client, {
        vmId: mig.vmId,
        tenantId: mig.tenantId,
        eventType: 'MIGRATED',
        hostId: mig.toHostId,
        fromHostId: mig.fromHostId,
        toHostId: mig.toHostId,
        vcpu: mig.vcpu,
        ramGb: mig.ramGb,
        actor: params.actor,
        reason: 'consolidation',
        occurredAt: now,
      });
      events.push(mapEventRow(ev));

      const stateVm = vmMap.get(mig.vmId);
      if (stateVm) {
        stateVm.host_id = mig.toHostId;
        stateVm.updated_at = now;
      }
    }

    const updatedPlan = computeConsolidationPlan(state.hosts, state.vms);

    return {
      appliedCount: orderedMigrations.length,
      migrations: orderedMigrations,
      events,
      plan: updatedPlan,
    };
  });
}
