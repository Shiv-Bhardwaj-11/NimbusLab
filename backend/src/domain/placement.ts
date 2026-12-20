import { findOsImage, getConfig, type PlacementPolicy } from '../config.js';
import type { DbClient } from '../db/pool.js';
import { badRequest, conflict } from './errors.js';

export type VmStatus = 'RUNNING' | 'STOPPED' | 'TERMINATED';
export type VmEventType =
  | 'CREATED'
  | 'STARTED'
  | 'STOPPED'
  | 'MIGRATED'
  | 'TERMINATED'
  | 'AUTOSCALE_OUT'
  | 'AUTOSCALE_IN';

export interface HostRow {
  id: string;
  name: string;
  sort_order: number;
  physical_cores: number;
  physical_ram_gb: number;
  virtual_vcpu: number;
  virtual_ram_gb: number;
  created_at: Date | string;
}

export interface VmRow {
  id: string;
  name: string;
  tenant_id: string;
  host_id: string;
  vcpu: number;
  ram_gb: number;
  os_image_id: string;
  status: VmStatus;
  autoscale_group_id: string | null;
  created_at: Date | string;
  updated_at: Date | string;
}

export interface VmEventRow {
  id: string | number;
  vm_id: string;
  tenant_id: string;
  event_type: VmEventType;
  host_id: string;
  from_host_id: string | null;
  to_host_id: string | null;
  vcpu: number;
  ram_gb: number;
  actor: string;
  reason: string | null;
  occurred_at: Date | string;
}

export interface LabQuotaRow {
  tenant_id: string;
  label: string;
  max_vcpu: number;
  max_ram_gb: number;
  updated_at: Date | string;
}

export interface SystemSettingsState {
  placementPolicy: PlacementPolicy;
  examModeEnabled: boolean;
  examModeAllowedTenant: string;
}

export interface HostSnapshot {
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
  runningVms: VmRow[];
  stoppedVms: VmRow[];
}

export interface LockedClusterState {
  hosts: HostRow[];
  vms: VmRow[];
  snapshots: HostSnapshot[];
  settings: SystemSettingsState;
  quotasByTenant: Map<string, LabQuotaRow>;
}

export interface ValidatedVmSpec {
  name: string;
  tenantId: string;
  vcpu: number;
  ramGb: number;
  osImageId: string;
}

export interface HostShortfall {
  hostId: string;
  freeVcpu: number;
  freeRamGb: number;
  shortfallVcpu: number;
  shortfallRamGb: number;
}

const TENANT_ID_REGEX = /^[a-zA-Z0-9_-]{1,64}$/;

export function normalizePolicy(raw: string | undefined): PlacementPolicy {
  const cfg = getConfig();
  if (raw && (cfg.placement.allowedPolicies as string[]).includes(raw)) {
    return raw as PlacementPolicy;
  }
  return cfg.placement.defaultPolicy;
}

export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function computeHostSnapshots(hosts: HostRow[], vms: VmRow[]): HostSnapshot[] {
  const sortedHosts = [...hosts].sort((a, b) => a.sort_order - b.sort_order);

  return sortedHosts.map((h) => {
    const hostVms = vms.filter((v) => v.host_id === h.id);
    const runningVms = hostVms.filter((v) => v.status === 'RUNNING');
    const stoppedVms = hostVms.filter((v) => v.status === 'STOPPED');

    const usedVcpu = runningVms.reduce((acc, v) => acc + Number(v.vcpu), 0);
    const usedRamGb = runningVms.reduce((acc, v) => acc + Number(v.ram_gb), 0);
    const freeVcpu = Math.max(0, Number(h.virtual_vcpu) - usedVcpu);
    const freeRamGb = Math.max(0, Number(h.virtual_ram_gb) - usedRamGb);

    const cpuUtilizationPct =
      h.virtual_vcpu > 0 ? round2((usedVcpu / Number(h.virtual_vcpu)) * 100) : 0;
    const ramUtilizationPct =
      h.virtual_ram_gb > 0 ? round2((usedRamGb / Number(h.virtual_ram_gb)) * 100) : 0;

    return {
      hostId: h.id,
      name: h.name,
      sortOrder: h.sort_order,
      physicalCores: h.physical_cores,
      physicalRamGb: h.physical_ram_gb,
      virtualVcpu: h.virtual_vcpu,
      virtualRamGb: h.virtual_ram_gb,
      usedVcpu,
      freeVcpu,
      usedRamGb,
      freeRamGb,
      runningVmCount: runningVms.length,
      stoppedVmCount: stoppedVms.length,
      cpuUtilizationPct,
      ramUtilizationPct,
      runningVms,
      stoppedVms,
    };
  });
}

export async function readClusterSettings(client: DbClient): Promise<SystemSettingsState> {
  const cfg = getConfig();
  const res = await client.query<{ key: string; value: string }>(
    'SELECT key, value FROM system_settings',
  );
  const map = new Map(res.rows.map((r) => [r.key, r.value]));

  return {
    placementPolicy: normalizePolicy(map.get('placement_policy') ?? cfg.placement.defaultPolicy),
    examModeEnabled: (map.get('exam_mode_enabled') ?? 'false') === 'true',
    examModeAllowedTenant: map.get('exam_mode_allowed_tenant') ?? 'exam-cell',
  };
}

/**
 * Acquires cluster locks in global deadlock-free order:
 * 1. hosts ORDER BY sort_order ASC FOR UPDATE
 * 2. vms ORDER BY id ASC FOR UPDATE
 * 3. system_settings & lab_quotas
 */
export async function lockClusterState(client: DbClient): Promise<LockedClusterState> {
  const hostsRes = await client.query<HostRow>(
    'SELECT * FROM hosts ORDER BY sort_order ASC FOR UPDATE',
  );
  const vmsRes = await client.query<VmRow>('SELECT * FROM vms ORDER BY id ASC FOR UPDATE');
  const settings = await readClusterSettings(client);
  const quotasRes = await client.query<LabQuotaRow>('SELECT * FROM lab_quotas');

  const quotasByTenant = new Map<string, LabQuotaRow>();
  for (const q of quotasRes.rows) {
    quotasByTenant.set(q.tenant_id, q);
  }

  const snapshots = computeHostSnapshots(hostsRes.rows, vmsRes.rows);

  return {
    hosts: hostsRes.rows,
    vms: vmsRes.rows,
    snapshots,
    settings,
    quotasByTenant,
  };
}

export function validateVmCreateInput(input: {
  name?: unknown;
  tenantId?: unknown;
  vcpu?: unknown;
  ramGb?: unknown;
  osImageId?: unknown;
}): ValidatedVmSpec {
  const cfg = getConfig();

  if (typeof input.name !== 'string') {
    throw badRequest('INVALID_INPUT', 'Invalid VM input', 'Field "name" must be a non-empty string.');
  }
  const name = input.name.trim();
  if (name.length < 1 || name.length > 64) {
    throw badRequest(
      'INVALID_INPUT',
      'Invalid VM input',
      'Field "name" must be between 1 and 64 characters.',
    );
  }

  if (typeof input.tenantId !== 'string') {
    throw badRequest(
      'INVALID_INPUT',
      'Invalid VM input',
      'Field "tenantId" must be a valid tenant identifier.',
    );
  }
  const tenantId = input.tenantId.trim();
  if (!TENANT_ID_REGEX.test(tenantId)) {
    throw badRequest(
      'INVALID_INPUT',
      'Invalid VM input',
      'Field "tenantId" must match /^[a-zA-Z0-9_-]{1,64}$/.',
    );
  }

  if (typeof input.vcpu !== 'number' || !Number.isInteger(input.vcpu) || input.vcpu < 1) {
    throw badRequest(
      'INVALID_INPUT',
      'Invalid VM input',
      'Field "vcpu" must be an integer >= 1.',
    );
  }

  if (
    typeof input.ramGb !== 'number' ||
    !Number.isFinite(input.ramGb) ||
    input.ramGb < 1
  ) {
    throw badRequest(
      'INVALID_INPUT',
      'Invalid VM input',
      'Field "ramGb" must be a finite number >= 1.',
    );
  }

  if (typeof input.osImageId !== 'string' || input.osImageId.trim().length === 0) {
    throw badRequest(
      'INVALID_OS_IMAGE',
      'Invalid OS image',
      'Field "osImageId" must reference a valid OS image from the catalogue.',
    );
  }
  const osImageId = input.osImageId.trim();
  const osImage = findOsImage(osImageId);
  if (!osImage) {
    throw badRequest(
      'INVALID_OS_IMAGE',
      'Invalid OS image',
      `OS image "${osImageId}" is not in the NimbusLab OS catalogue.`,
      {
        osImageId,
        allowedOsImages: cfg.osImages.map((img) => img.id),
      },
    );
  }

  if (input.vcpu < osImage.minVcpu || input.ramGb < osImage.minRamGb) {
    throw badRequest(
      'BELOW_OS_MIN_REQUIREMENTS',
      'Below OS minimum requirements',
      `OS image "${osImage.name}" requires at least ${osImage.minVcpu} vCPU and ${osImage.minRamGb} GB RAM, but requested ${input.vcpu} vCPU and ${input.ramGb} GB RAM.`,
      {
        osImageId: osImage.id,
        minVcpu: osImage.minVcpu,
        minRamGb: osImage.minRamGb,
        requested: { vcpu: input.vcpu, ramGb: input.ramGb },
      },
    );
  }

  assertWithinMaxHostSpec(input.vcpu, input.ramGb);

  return {
    name,
    tenantId,
    vcpu: input.vcpu,
    ramGb: input.ramGb,
    osImageId,
  };
}

export function assertWithinMaxHostSpec(vcpu: number, ramGb: number): void {
  const cfg = getConfig();
  if (vcpu > cfg.cluster.virtualVcpuPerHost || ramGb > cfg.cluster.virtualRamGbPerHost) {
    throw conflict(
      'EXCEEDS_MAX_HOST_SPEC',
      'Requested VM exceeds single-host capacity ceiling',
      `Requested ${vcpu} vCPU / ${ramGb} GB RAM exceeds the single-host limit of ${cfg.cluster.virtualVcpuPerHost} virtual vCPU and ${cfg.cluster.virtualRamGbPerHost} GB RAM (${cfg.cluster.physicalCoresPerHost} physical cores x ${cfg.cluster.cpuOvercommitRatio} overcommit; RAM is never overcommitted).`,
      {
        requested: { vcpu, ramGb },
        maxPerHost: {
          virtualVcpu: cfg.cluster.virtualVcpuPerHost,
          virtualRamGb: cfg.cluster.virtualRamGbPerHost,
        },
      },
    );
  }
}

export function assertExamModeAndQuota(
  state: LockedClusterState,
  tenantId: string,
  reqVcpu: number,
  reqRamGb: number,
): void {
  if (state.settings.examModeEnabled && tenantId !== state.settings.examModeAllowedTenant) {
    throw conflict(
      'EXAM_MODE_LOCKED',
      'Cluster locked for ABES Practical Exam Mode',
      `ABES Practical Exam Mode is active. Only tenant "${state.settings.examModeAllowedTenant}" may provision or start VMs while exam mode is enabled.`,
      {
        examModeEnabled: true,
        allowedTenant: state.settings.examModeAllowedTenant,
        tenantId,
      },
    );
  }

  const quota = state.quotasByTenant.get(tenantId);
  if (quota) {
    const runningForTenant = state.vms.filter(
      (v) => v.tenant_id === tenantId && v.status === 'RUNNING',
    );
    const usedVcpu = runningForTenant.reduce((sum, v) => sum + Number(v.vcpu), 0);
    const usedRamGb = runningForTenant.reduce((sum, v) => sum + Number(v.ram_gb), 0);

    if (usedVcpu + reqVcpu > quota.max_vcpu || usedRamGb + reqRamGb > quota.max_ram_gb) {
      throw conflict(
        'TENANT_QUOTA_EXCEEDED',
        'Lab batch quota exceeded',
        `Tenant "${tenantId}" (${quota.label}) currently uses ${usedVcpu}/${quota.max_vcpu} vCPU and ${usedRamGb}/${quota.max_ram_gb} GB RAM. Adding ${reqVcpu} vCPU / ${reqRamGb} GB RAM would exceed the batch quota.`,
        {
          tenantId,
          label: quota.label,
          currentUsed: { vcpu: usedVcpu, ramGb: usedRamGb },
          requested: { vcpu: reqVcpu, ramGb: reqRamGb },
          quota: { maxVcpu: quota.max_vcpu, maxRamGb: quota.max_ram_gb },
        },
      );
    }
  }
}

export function buildPerHostShortfalls(
  snapshots: HostSnapshot[],
  reqVcpu: number,
  reqRamGb: number,
): HostShortfall[] {
  return snapshots.map((h) => ({
    hostId: h.hostId,
    freeVcpu: h.freeVcpu,
    freeRamGb: h.freeRamGb,
    shortfallVcpu: Math.max(0, reqVcpu - h.freeVcpu),
    shortfallRamGb: Math.max(0, reqRamGb - h.freeRamGb),
  }));
}

export function selectHostForPlacement(
  snapshots: HostSnapshot[],
  reqVcpu: number,
  reqRamGb: number,
  policy: PlacementPolicy,
  excludeHostId?: string,
): HostSnapshot {
  const candidates = snapshots.filter(
    (h) =>
      h.hostId !== excludeHostId && h.freeVcpu >= reqVcpu && h.freeRamGb >= reqRamGb,
  );

  if (candidates.length === 0) {
    const relevantHosts = excludeHostId
      ? snapshots.filter((h) => h.hostId !== excludeHostId)
      : snapshots;
    const perHost = buildPerHostShortfalls(snapshots, reqVcpu, reqRamGb);

    const bestAvailable = [...relevantHosts].sort((a, b) => {
      if (b.freeVcpu !== a.freeVcpu) {
        return b.freeVcpu - a.freeVcpu;
      }
      return b.freeRamGb - a.freeRamGb;
    })[0];

    const bestSummary = bestAvailable
      ? `max available on a single host: ${bestAvailable.hostId} with ${bestAvailable.freeVcpu} vCPU, ${bestAvailable.freeRamGb} GB RAM free`
      : 'no eligible hosts available';

    throw conflict(
      'INSUFFICIENT_CAPACITY',
      'Insufficient cluster capacity',
      `Requested ${reqVcpu} vCPU / ${reqRamGb} GB RAM, but no host has enough free capacity (${bestSummary}).`,
      {
        requested: { vcpu: reqVcpu, ramGb: reqRamGb },
        policy,
        ...(excludeHostId ? { excludedHostId: excludeHostId } : {}),
        perHost,
      },
    );
  }

  if (policy === 'first-fit') {
    return candidates[0];
  }

  // best-fit: minimize normalized slack = (free_vcpu - req_vcpu)/virtual_vcpu + (free_ram - req_ram)/virtual_ram_gb
  const sorted = [...candidates].sort((a, b) => {
    const slackA =
      (a.freeVcpu - reqVcpu) / a.virtualVcpu + (a.freeRamGb - reqRamGb) / a.virtualRamGb;
    const slackB =
      (b.freeVcpu - reqVcpu) / b.virtualVcpu + (b.freeRamGb - reqRamGb) / b.virtualRamGb;

    if (Math.abs(slackA - slackB) > 1e-12) {
      return slackA - slackB;
    }

    const remRamA = a.freeRamGb - reqRamGb;
    const remRamB = b.freeRamGb - reqRamGb;
    if (Math.abs(remRamA - remRamB) > 1e-12) {
      return remRamA - remRamB;
    }

    const remCpuA = a.freeVcpu - reqVcpu;
    const remCpuB = b.freeVcpu - reqVcpu;
    if (remCpuA !== remCpuB) {
      return remCpuA - remCpuB;
    }

    return a.sortOrder - b.sortOrder;
  });

  return sorted[0];
}
