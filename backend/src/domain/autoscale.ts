import { randomUUID } from 'node:crypto';
import { findOsImage, getConfig } from '../config.js';
import { query, withTransaction } from '../db/pool.js';
import { assertTenantAccess, type AuthContext } from '../middleware/auth.js';
import { badRequest, notFound } from './errors.js';
import {
  createVmInTransaction,
  insertVmEvent,
  mapEventRow,
  mapVmRow,
  type CallerRole,
  type VmDto,
  type VmEventDto,
} from './lifecycle.js';
import {
  assertWithinMaxHostSpec,
  computeHostSnapshots,
  lockClusterState,
  type VmRow,
} from './placement.js';

export interface AutoscaleGroupRow {
  id: string;
  name: string;
  tenant_id: string;
  os_image_id: string;
  vcpu_per_replica: number;
  ram_gb_per_replica: number;
  min_replicas: number;
  max_replicas: number;
  target_cpu_pct: number;
  current_load_pct: number;
  created_at: Date | string;
}

export interface AutoscaleGroupDto {
  id: string;
  name: string;
  tenantId: string;
  osImageId: string;
  vcpuPerReplica: number;
  ramGbPerReplica: number;
  minReplicas: number;
  maxReplicas: number;
  targetCpuPct: number;
  currentLoadPct: number;
  scaleOutThreshold: number;
  scaleInThreshold: number;
  activeReplicas: number;
  replicaIds: string[];
  createdAt: string;
}

export interface CreateAutoscaleGroupResult {
  group: AutoscaleGroupDto;
  vms: VmDto[];
  events: VmEventDto[];
}

export interface EvaluateAutoscaleResult {
  outcome: 'scaled_out' | 'scaled_in' | 'steady';
  action: 'SCALE_OUT' | 'SCALE_IN' | 'STEADY';
  delta: number;
  previousReplicas: number;
  activeReplicas: number;
  simulatedLoadPct: number;
  scaleOutThreshold: number;
  scaleInThreshold: number;
  reason: string;
  group: AutoscaleGroupDto;
  affectedVms: VmDto[];
  events: VmEventDto[];
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TENANT_ID_REGEX = /^[a-zA-Z0-9_-]{1,64}$/;

function toIsoString(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

export function computeHysteresisThresholds(targetCpuPct: number): {
  scaleOutThreshold: number;
  scaleInThreshold: number;
} {
  return {
    scaleOutThreshold: Math.min(100, targetCpuPct + 10),
    scaleInThreshold: Math.max(0, targetCpuPct - 15),
  };
}

function mapAutoscaleGroupRow(row: AutoscaleGroupRow, runningReplicas: VmRow[]): AutoscaleGroupDto {
  const { scaleOutThreshold, scaleInThreshold } = computeHysteresisThresholds(
    Number(row.target_cpu_pct),
  );
  return {
    id: row.id,
    name: row.name,
    tenantId: row.tenant_id,
    osImageId: row.os_image_id,
    vcpuPerReplica: Number(row.vcpu_per_replica),
    ramGbPerReplica: Number(row.ram_gb_per_replica),
    minReplicas: Number(row.min_replicas),
    maxReplicas: Number(row.max_replicas),
    targetCpuPct: Number(row.target_cpu_pct),
    currentLoadPct: Number(row.current_load_pct),
    scaleOutThreshold,
    scaleInThreshold,
    activeReplicas: runningReplicas.length,
    replicaIds: runningReplicas.map((v) => v.id),
    createdAt: toIsoString(row.created_at),
  };
}

function buildReplicaName(groupName: string, index: number): string {
  const slug = groupName
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 44);
  const base = slug.length > 0 ? slug : 'asg-vm';
  const suffix = `-${index}-${randomUUID().slice(0, 4)}`;
  return `${base}${suffix}`.slice(0, 64);
}

export async function listAutoscaleGroups(params: {
  role: CallerRole;
  tenantId?: string;
}): Promise<AutoscaleGroupDto[]> {
  const groupsRes =
    params.role === 'admin'
      ? await query<AutoscaleGroupRow>('SELECT * FROM autoscale_groups ORDER BY created_at DESC, id ASC')
      : await query<AutoscaleGroupRow>(
          'SELECT * FROM autoscale_groups WHERE tenant_id = $1 ORDER BY created_at DESC, id ASC',
          [params.tenantId],
        );

  if (groupsRes.rows.length === 0) {
    return [];
  }

  const vmsRes =
    params.role === 'admin'
      ? await query<VmRow>(
          "SELECT * FROM vms WHERE autoscale_group_id IS NOT NULL AND status = 'RUNNING' ORDER BY created_at ASC, id ASC",
        )
      : await query<VmRow>(
          "SELECT * FROM vms WHERE autoscale_group_id IS NOT NULL AND status = 'RUNNING' AND tenant_id = $1 ORDER BY created_at ASC, id ASC",
          [params.tenantId],
        );

  const vmsByGroup = new Map<string, VmRow[]>();
  for (const vm of vmsRes.rows) {
    if (!vm.autoscale_group_id) continue;
    const list = vmsByGroup.get(vm.autoscale_group_id) ?? [];
    list.push(vm);
    vmsByGroup.set(vm.autoscale_group_id, list);
  }

  return groupsRes.rows.map((g) => mapAutoscaleGroupRow(g, vmsByGroup.get(g.id) ?? []));
}

export async function createAutoscaleGroup(params: {
  name: unknown;
  tenantId: unknown;
  osImageId: unknown;
  vcpuPerReplica: unknown;
  ramGbPerReplica: unknown;
  minReplicas: unknown;
  maxReplicas: unknown;
  targetCpuPct: unknown;
  currentLoadPct?: unknown;
  actor: string;
}): Promise<CreateAutoscaleGroupResult> {
  const cfg = getConfig();

  if (typeof params.name !== 'string') {
    throw badRequest(
      'INVALID_INPUT',
      'Invalid auto-scale group input',
      'Field "name" must be a non-empty string.',
    );
  }
  const name = params.name.trim();
  if (name.length < 1 || name.length > 64) {
    throw badRequest(
      'INVALID_INPUT',
      'Invalid auto-scale group input',
      'Field "name" must be between 1 and 64 characters.',
    );
  }

  if (typeof params.tenantId !== 'string') {
    throw badRequest(
      'INVALID_INPUT',
      'Invalid auto-scale group input',
      'Field "tenantId" must be a valid tenant identifier.',
    );
  }
  const tenantId = params.tenantId.trim();
  if (!TENANT_ID_REGEX.test(tenantId)) {
    throw badRequest(
      'INVALID_INPUT',
      'Invalid auto-scale group input',
      'Field "tenantId" must match /^[a-zA-Z0-9_-]{1,64}$/.',
    );
  }

  if (typeof params.osImageId !== 'string' || params.osImageId.trim().length === 0) {
    throw badRequest(
      'INVALID_OS_IMAGE',
      'Invalid OS image',
      'Field "osImageId" must reference a valid OS image from the catalogue.',
    );
  }
  const osImageId = params.osImageId.trim();
  const osImage = findOsImage(osImageId);
  if (!osImage) {
    throw badRequest(
      'INVALID_OS_IMAGE',
      'Invalid OS image',
      `OS image "${osImageId}" is not in the NimbusLab OS catalogue.`,
      { osImageId, allowedOsImages: cfg.osImages.map((img) => img.id) },
    );
  }

  if (
    typeof params.vcpuPerReplica !== 'number' ||
    !Number.isInteger(params.vcpuPerReplica) ||
    params.vcpuPerReplica < 1
  ) {
    throw badRequest(
      'INVALID_INPUT',
      'Invalid auto-scale group input',
      'Field "vcpuPerReplica" must be an integer >= 1.',
    );
  }

  if (
    typeof params.ramGbPerReplica !== 'number' ||
    !Number.isFinite(params.ramGbPerReplica) ||
    params.ramGbPerReplica < 1
  ) {
    throw badRequest(
      'INVALID_INPUT',
      'Invalid auto-scale group input',
      'Field "ramGbPerReplica" must be a finite number >= 1.',
    );
  }

  if (params.vcpuPerReplica < osImage.minVcpu || params.ramGbPerReplica < osImage.minRamGb) {
    throw badRequest(
      'BELOW_OS_MIN_REQUIREMENTS',
      'Below OS minimum requirements',
      `OS image "${osImage.name}" requires at least ${osImage.minVcpu} vCPU and ${osImage.minRamGb} GB RAM per replica.`,
      {
        osImageId: osImage.id,
        minVcpu: osImage.minVcpu,
        minRamGb: osImage.minRamGb,
        requested: { vcpu: params.vcpuPerReplica, ramGb: params.ramGbPerReplica },
      },
    );
  }

  assertWithinMaxHostSpec(params.vcpuPerReplica, params.ramGbPerReplica);

  if (
    typeof params.minReplicas !== 'number' ||
    !Number.isInteger(params.minReplicas) ||
    params.minReplicas < 0
  ) {
    throw badRequest(
      'INVALID_INPUT',
      'Invalid auto-scale group input',
      'Field "minReplicas" must be an integer >= 0.',
    );
  }

  if (
    typeof params.maxReplicas !== 'number' ||
    !Number.isInteger(params.maxReplicas) ||
    params.maxReplicas < params.minReplicas
  ) {
    throw badRequest(
      'INVALID_INPUT',
      'Invalid auto-scale group input',
      'Field "maxReplicas" must be an integer >= minReplicas.',
    );
  }

  if (
    typeof params.targetCpuPct !== 'number' ||
    !Number.isInteger(params.targetCpuPct) ||
    params.targetCpuPct < 10 ||
    params.targetCpuPct > 95
  ) {
    throw badRequest(
      'INVALID_INPUT',
      'Invalid auto-scale group input',
      'Field "targetCpuPct" must be an integer between 10 and 95.',
    );
  }

  let initialLoadPct = 30;
  if (params.currentLoadPct !== undefined) {
    if (
      typeof params.currentLoadPct !== 'number' ||
      !Number.isFinite(params.currentLoadPct) ||
      params.currentLoadPct < 0 ||
      params.currentLoadPct > 100
    ) {
      throw badRequest(
        'INVALID_INPUT',
        'Invalid auto-scale group input',
        'Field "currentLoadPct" must be a number between 0 and 100.',
      );
    }
    initialLoadPct = Math.round(params.currentLoadPct);
  }

  const vcpuPerReplica = params.vcpuPerReplica;
  const ramGbPerReplica = params.ramGbPerReplica;
  const minReplicas = params.minReplicas;
  const maxReplicas = params.maxReplicas;
  const targetCpuPct = params.targetCpuPct;

  return withTransaction(async (client) => {
    const state = await lockClusterState(client);
    const groupId = randomUUID();
    const now = new Date();

    const groupRes = await client.query<AutoscaleGroupRow>(
      `
      INSERT INTO autoscale_groups (
        id, name, tenant_id, os_image_id, vcpu_per_replica, ram_gb_per_replica,
        min_replicas, max_replicas, target_cpu_pct, current_load_pct, created_at
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
      RETURNING *
      `,
      [
        groupId,
        name,
        tenantId,
        osImageId,
        vcpuPerReplica,
        ramGbPerReplica,
        minReplicas,
        maxReplicas,
        targetCpuPct,
        initialLoadPct,
        now,
      ],
    );

    const createdVms: VmDto[] = [];
    const createdEvents: VmEventDto[] = [];

    for (let i = 1; i <= minReplicas; i += 1) {
      const created = await createVmInTransaction(
        client,
        state,
        {
          name: buildReplicaName(name, i),
          tenantId,
          vcpu: vcpuPerReplica,
          ramGb: ramGbPerReplica,
          osImageId,
        },
        {
          actor: params.actor,
          autoscaleGroupId: groupId,
          emitAutoscaleOutEvent: true,
          autoscaleOutReason: `Initial minReplicas (${i}/${minReplicas}) for group "${name}"`,
          now,
        },
      );
      // Recompute host snapshots so subsequent replicas in the loop see updated free capacity
      state.snapshots = computeHostSnapshots(state.hosts, state.vms);
      createdVms.push(created.vm);
      createdEvents.push(...created.events);
    }

    const runningRows = state.vms.filter(
      (v) => v.autoscale_group_id === groupId && v.status === 'RUNNING',
    );

    return {
      group: mapAutoscaleGroupRow(groupRes.rows[0], runningRows),
      vms: createdVms,
      events: createdEvents,
    };
  });
}

export async function evaluateAutoscaleGroup(params: {
  groupId: string;
  simulatedLoadPct: unknown;
  auth: AuthContext;
}): Promise<EvaluateAutoscaleResult> {
  if (!UUID_REGEX.test(params.groupId)) {
    throw notFound(
      'AUTOSCALE_GROUP_NOT_FOUND',
      'Auto-scale group not found',
      `Auto-scale group "${params.groupId}" does not exist.`,
    );
  }

  if (
    typeof params.simulatedLoadPct !== 'number' ||
    !Number.isFinite(params.simulatedLoadPct) ||
    params.simulatedLoadPct < 0 ||
    params.simulatedLoadPct > 100
  ) {
    throw badRequest(
      'INVALID_INPUT',
      'Invalid simulated load percentage',
      'Field "simulatedLoadPct" must be a finite number between 0 and 100.',
    );
  }

  const simulatedLoadPct = params.simulatedLoadPct;
  const persistedLoadPct = Math.round(simulatedLoadPct);

  return withTransaction(async (client) => {
    // Global lock ordering: hosts -> vms -> settings -> autoscale_groups
    const state = await lockClusterState(client);

    const groupRes = await client.query<AutoscaleGroupRow>(
      'SELECT * FROM autoscale_groups WHERE id = $1 FOR UPDATE',
      [params.groupId],
    );
    const group = groupRes.rows[0];
    if (!group) {
      throw notFound(
        'AUTOSCALE_GROUP_NOT_FOUND',
        'Auto-scale group not found',
        `Auto-scale group "${params.groupId}" does not exist.`,
      );
    }

    assertTenantAccess(params.auth, group.tenant_id);

    const updatedGroupRes = await client.query<AutoscaleGroupRow>(
      `
      UPDATE autoscale_groups
      SET current_load_pct = $1
      WHERE id = $2
      RETURNING *
      `,
      [persistedLoadPct, group.id],
    );
    const updatedGroup = updatedGroupRes.rows[0];

    const runningReplicas = state.vms
      .filter((v) => v.autoscale_group_id === group.id && v.status === 'RUNNING')
      .sort((a, b) => {
        const timeA = new Date(a.created_at).getTime();
        const timeB = new Date(b.created_at).getTime();
        if (timeB !== timeA) {
          return timeB - timeA;
        }
        return b.id.localeCompare(a.id);
      });

    const previousReplicas = runningReplicas.length;
    const { scaleOutThreshold, scaleInThreshold } = computeHysteresisThresholds(
      Number(group.target_cpu_pct),
    );

    const affectedVms: VmDto[] = [];
    const events: VmEventDto[] = [];
    const now = new Date();

    if (previousReplicas < Number(group.min_replicas)) {
      const needed = Number(group.min_replicas) - previousReplicas;
      for (let i = 1; i <= needed; i += 1) {
        const created = await createVmInTransaction(
          client,
          state,
          {
            name: buildReplicaName(group.name, previousReplicas + i),
            tenantId: group.tenant_id,
            vcpu: Number(group.vcpu_per_replica),
            ramGb: Number(group.ram_gb_per_replica),
            osImageId: group.os_image_id,
          },
          {
            actor: params.auth.actor,
            autoscaleGroupId: group.id,
            emitAutoscaleOutEvent: true,
            autoscaleOutReason: `Restoring minReplicas (${previousReplicas} -> ${group.min_replicas}) at ${simulatedLoadPct}% load`,
            now,
          },
        );
        state.snapshots = computeHostSnapshots(state.hosts, state.vms);
        affectedVms.push(created.vm);
        events.push(...created.events);
      }

      const activeAfter = state.vms.filter(
        (v) => v.autoscale_group_id === group.id && v.status === 'RUNNING',
      );

      return {
        outcome: 'scaled_out',
        action: 'SCALE_OUT',
        delta: affectedVms.length,
        previousReplicas,
        activeReplicas: activeAfter.length,
        simulatedLoadPct,
        scaleOutThreshold,
        scaleInThreshold,
        reason: `Active replicas (${previousReplicas}) below minReplicas (${group.min_replicas}); provisioned ${affectedVms.length} replica(s).`,
        group: mapAutoscaleGroupRow(updatedGroup, activeAfter),
        affectedVms,
        events,
      };
    }

    if (simulatedLoadPct > scaleOutThreshold && previousReplicas < Number(group.max_replicas)) {
      const created = await createVmInTransaction(
        client,
        state,
        {
          name: buildReplicaName(group.name, previousReplicas + 1),
          tenantId: group.tenant_id,
          vcpu: Number(group.vcpu_per_replica),
          ramGb: Number(group.ram_gb_per_replica),
          osImageId: group.os_image_id,
        },
        {
          actor: params.auth.actor,
          autoscaleGroupId: group.id,
          emitAutoscaleOutEvent: true,
          autoscaleOutReason: `Load ${simulatedLoadPct}% > scale-out threshold ${scaleOutThreshold}%`,
          now,
        },
      );
      state.snapshots = computeHostSnapshots(state.hosts, state.vms);
      affectedVms.push(created.vm);
      events.push(...created.events);

      const activeAfter = state.vms.filter(
        (v) => v.autoscale_group_id === group.id && v.status === 'RUNNING',
      );

      return {
        outcome: 'scaled_out',
        action: 'SCALE_OUT',
        delta: 1,
        previousReplicas,
        activeReplicas: activeAfter.length,
        simulatedLoadPct,
        scaleOutThreshold,
        scaleInThreshold,
        reason: `Simulated load ${simulatedLoadPct}% exceeded scale-out threshold ${scaleOutThreshold}%; scaled out from ${previousReplicas} to ${activeAfter.length} replicas.`,
        group: mapAutoscaleGroupRow(updatedGroup, activeAfter),
        affectedVms,
        events,
      };
    }

    if (simulatedLoadPct < scaleInThreshold && previousReplicas > Number(group.min_replicas)) {
      // Query newest RUNNING replica explicitly with ORDER BY created_at DESC, id DESC LIMIT 1
      const newestRes = await client.query<VmRow>(
        `
        SELECT * FROM vms
        WHERE autoscale_group_id = $1 AND status = 'RUNNING'
        ORDER BY created_at DESC, id DESC
        LIMIT 1
        `,
        [group.id],
      );
      const victim = newestRes.rows[0] ?? runningReplicas[0];

      const updatedVmRes = await client.query<VmRow>(
        `
        UPDATE vms
        SET status = 'TERMINATED', updated_at = $1
        WHERE id = $2
        RETURNING *
        `,
        [now, victim.id],
      );
      const terminatedVm = updatedVmRes.rows[0];

      const autoscaleInEvent = await insertVmEvent(client, {
        vmId: victim.id,
        tenantId: victim.tenant_id,
        eventType: 'AUTOSCALE_IN',
        hostId: victim.host_id,
        vcpu: Number(victim.vcpu),
        ramGb: Number(victim.ram_gb),
        actor: params.auth.actor,
        reason: `Load ${simulatedLoadPct}% < scale-in threshold ${scaleInThreshold}%`,
        occurredAt: now,
      });

      const terminatedEvent = await insertVmEvent(client, {
        vmId: victim.id,
        tenantId: victim.tenant_id,
        eventType: 'TERMINATED',
        hostId: victim.host_id,
        vcpu: Number(victim.vcpu),
        ramGb: Number(victim.ram_gb),
        actor: params.auth.actor,
        reason: `Auto-scale in for group "${group.name}"`,
        occurredAt: now,
      });

      // Sync in-memory list for response DTO
      const idx = state.vms.findIndex((v) => v.id === victim.id);
      if (idx >= 0) {
        state.vms[idx] = terminatedVm;
      }

      const activeAfter = state.vms.filter(
        (v) => v.autoscale_group_id === group.id && v.status === 'RUNNING',
      );
      affectedVms.push(mapVmRow(terminatedVm));
      events.push(mapEventRow(autoscaleInEvent), mapEventRow(terminatedEvent));

      return {
        outcome: 'scaled_in',
        action: 'SCALE_IN',
        delta: -1,
        previousReplicas,
        activeReplicas: activeAfter.length,
        simulatedLoadPct,
        scaleOutThreshold,
        scaleInThreshold,
        reason: `Simulated load ${simulatedLoadPct}% fell below scale-in threshold ${scaleInThreshold}%; terminated newest replica "${victim.name}" (${previousReplicas} -> ${activeAfter.length}).`,
        group: mapAutoscaleGroupRow(updatedGroup, activeAfter),
        affectedVms,
        events,
      };
    }

    let steadyReason: string;
    if (simulatedLoadPct > scaleOutThreshold && previousReplicas >= Number(group.max_replicas)) {
      steadyReason = `Simulated load ${simulatedLoadPct}% exceeds ${scaleOutThreshold}%, but group is already at maxReplicas (${group.max_replicas}).`;
    } else if (simulatedLoadPct < scaleInThreshold && previousReplicas <= Number(group.min_replicas)) {
      steadyReason = `Simulated load ${simulatedLoadPct}% is below ${scaleInThreshold}%, but group is already at minReplicas (${group.min_replicas}).`;
    } else {
      steadyReason = `Simulated load ${simulatedLoadPct}% is within hysteresis band [${scaleInThreshold}%, ${scaleOutThreshold}%]; keeping ${previousReplicas} replica(s).`;
    }

    return {
      outcome: 'steady',
      action: 'STEADY',
      delta: 0,
      previousReplicas,
      activeReplicas: previousReplicas,
      simulatedLoadPct,
      scaleOutThreshold,
      scaleInThreshold,
      reason: steadyReason,
      group: mapAutoscaleGroupRow(updatedGroup, runningReplicas),
      affectedVms: [],
      events: [],
    };
  });
}
