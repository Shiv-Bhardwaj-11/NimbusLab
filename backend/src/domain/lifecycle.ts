import { randomUUID } from 'node:crypto';
import type { PlacementPolicy } from '../config.js';
import { query, withTransaction, type DbClient } from '../db/pool.js';
import { badRequest, conflict, forbidden, notFound } from './errors.js';
import {
  assertExamModeAndQuota,
  buildPerHostShortfalls,
  lockClusterState,
  selectHostForPlacement,
  validateVmCreateInput,
  type LockedClusterState,
  type ValidatedVmSpec,
  type VmEventRow,
  type VmEventType,
  type VmRow,
  type VmStatus,
} from './placement.js';

export type CallerRole = 'admin' | 'tenant';

export interface VmDto {
  id: string;
  name: string;
  tenantId: string;
  hostId: string;
  vcpu: number;
  ramGb: number;
  osImageId: string;
  status: VmStatus;
  autoscaleGroupId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface VmEventDto {
  id: number;
  vmId: string;
  tenantId: string;
  eventType: VmEventType;
  hostId: string;
  fromHostId: string | null;
  toHostId: string | null;
  vcpu: number;
  ramGb: number;
  actor: string;
  reason: string | null;
  occurredAt: string;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function toIsoString(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

export function mapVmRow(row: VmRow): VmDto {
  return {
    id: row.id,
    name: row.name,
    tenantId: row.tenant_id,
    hostId: row.host_id,
    vcpu: Number(row.vcpu),
    ramGb: Number(row.ram_gb),
    osImageId: row.os_image_id,
    status: row.status,
    autoscaleGroupId: row.autoscale_group_id ?? null,
    createdAt: toIsoString(row.created_at),
    updatedAt: toIsoString(row.updated_at),
  };
}

export function mapEventRow(row: VmEventRow): VmEventDto {
  return {
    id: Number(row.id),
    vmId: row.vm_id,
    tenantId: row.tenant_id,
    eventType: row.event_type,
    hostId: row.host_id,
    fromHostId: row.from_host_id ?? null,
    toHostId: row.to_host_id ?? null,
    vcpu: Number(row.vcpu),
    ramGb: Number(row.ram_gb),
    actor: row.actor,
    reason: row.reason ?? null,
    occurredAt: toIsoString(row.occurred_at),
  };
}

export async function insertVmEvent(
  client: DbClient,
  params: {
    vmId: string;
    tenantId: string;
    eventType: VmEventType;
    hostId: string;
    fromHostId?: string | null;
    toHostId?: string | null;
    vcpu: number;
    ramGb: number;
    actor: string;
    reason?: string | null;
    occurredAt: Date;
  },
): Promise<VmEventRow> {
  const res = await client.query<VmEventRow>(
    `
    INSERT INTO vm_events (
      vm_id, tenant_id, event_type, host_id, from_host_id, to_host_id,
      vcpu, ram_gb, actor, reason, occurred_at
    )
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
    RETURNING *
    `,
    [
      params.vmId,
      params.tenantId,
      params.eventType,
      params.hostId,
      params.fromHostId ?? null,
      params.toHostId ?? null,
      params.vcpu,
      params.ramGb,
      params.actor,
      params.reason ?? null,
      params.occurredAt,
    ],
  );
  return res.rows[0];
}

export async function createVmInTransaction(
  client: DbClient,
  state: LockedClusterState,
  spec: ValidatedVmSpec,
  options: {
    actor: string;
    autoscaleGroupId?: string | null;
    autoscaleOutReason?: string | null;
    emitAutoscaleOutEvent?: boolean;
    now?: Date;
  },
): Promise<{ vm: VmDto; events: VmEventDto[]; placedHostId: string; policyUsed: PlacementPolicy }> {
  assertExamModeAndQuota(state, spec.tenantId, spec.vcpu, spec.ramGb);

  const policyUsed = state.settings.placementPolicy;
  const targetHost = selectHostForPlacement(
    state.snapshots,
    spec.vcpu,
    spec.ramGb,
    policyUsed,
  );

  const vmId = randomUUID();
  const now = options.now ?? new Date();

  const vmRes = await client.query<VmRow>(
    `
    INSERT INTO vms (
      id, name, tenant_id, host_id, vcpu, ram_gb, os_image_id, status, autoscale_group_id, created_at, updated_at
    )
    VALUES ($1, $2, $3, $4, $5, $6, $7, 'RUNNING', $8, $9, $10)
    RETURNING *
    `,
    [
      vmId,
      spec.name,
      spec.tenantId,
      targetHost.hostId,
      spec.vcpu,
      spec.ramGb,
      spec.osImageId,
      options.autoscaleGroupId ?? null,
      now,
      now,
    ],
  );

  const createdEvent = await insertVmEvent(client, {
    vmId,
    tenantId: spec.tenantId,
    eventType: 'CREATED',
    hostId: targetHost.hostId,
    vcpu: spec.vcpu,
    ramGb: spec.ramGb,
    actor: options.actor,
    reason: `Placed via ${policyUsed}`,
    occurredAt: now,
  });

  const events: VmEventRow[] = [createdEvent];

  if (options.emitAutoscaleOutEvent) {
    const autoscaleEvent = await insertVmEvent(client, {
      vmId,
      tenantId: spec.tenantId,
      eventType: 'AUTOSCALE_OUT',
      hostId: targetHost.hostId,
      vcpu: spec.vcpu,
      ramGb: spec.ramGb,
      actor: options.actor,
      reason: options.autoscaleOutReason ?? 'Auto-scale out',
      occurredAt: now,
    });
    events.push(autoscaleEvent);
  }

  const startedEvent = await insertVmEvent(client, {
    vmId,
    tenantId: spec.tenantId,
    eventType: 'STARTED',
    hostId: targetHost.hostId,
    vcpu: spec.vcpu,
    ramGb: spec.ramGb,
    actor: options.actor,
    reason: options.emitAutoscaleOutEvent ? 'Auto-scale replica started' : 'Initial boot',
    occurredAt: now,
  });
  events.push(startedEvent);

  const insertedRow = vmRes.rows[0];
  state.vms.push(insertedRow);

  return {
    vm: mapVmRow(insertedRow),
    events: events.map(mapEventRow),
    placedHostId: targetHost.hostId,
    policyUsed,
  };
}

export async function createVm(params: {
  name: unknown;
  tenantId: unknown;
  vcpu: unknown;
  ramGb: unknown;
  osImageId: unknown;
  actor: string;
}): Promise<{ vm: VmDto; events: VmEventDto[]; placedHostId: string; policyUsed: PlacementPolicy }> {
  const spec = validateVmCreateInput({
    name: params.name,
    tenantId: params.tenantId,
    vcpu: params.vcpu,
    ramGb: params.ramGb,
    osImageId: params.osImageId,
  });

  return withTransaction(async (client) => {
    const state = await lockClusterState(client);
    return createVmInTransaction(client, state, spec, { actor: params.actor });
  });
}

function assertVmFoundAndAuthorized(
  state: LockedClusterState,
  vmId: string,
  requesterRole: CallerRole,
  requesterTenantId?: string,
): VmRow {
  if (!UUID_REGEX.test(vmId)) {
    throw notFound('VM_NOT_FOUND', 'VM not found', `VM "${vmId}" does not exist.`);
  }
  const vm = state.vms.find((v) => v.id === vmId);
  if (!vm) {
    throw notFound('VM_NOT_FOUND', 'VM not found', `VM "${vmId}" does not exist.`);
  }
  if (requesterRole === 'tenant' && vm.tenant_id !== requesterTenantId) {
    throw forbidden(
      'FORBIDDEN',
      'Tenant isolation violation',
      `Tenant "${requesterTenantId}" is not permitted to access VM "${vmId}" owned by "${vm.tenant_id}".`,
    );
  }
  return vm;
}

export async function stopVm(params: {
  vmId: string;
  actor: string;
  requesterRole: CallerRole;
  requesterTenantId?: string;
}): Promise<{ vm: VmDto; events: VmEventDto[] }> {
  return withTransaction(async (client) => {
    const state = await lockClusterState(client);
    const vm = assertVmFoundAndAuthorized(
      state,
      params.vmId,
      params.requesterRole,
      params.requesterTenantId,
    );

    if (vm.status !== 'RUNNING') {
      throw conflict(
        'INVALID_STATE_TRANSITION',
        'Cannot stop VM',
        `VM "${vm.name}" (${vm.id}) is currently ${vm.status}; only RUNNING VMs can be stopped.`,
        { vmId: vm.id, currentStatus: vm.status, targetAction: 'stop' },
      );
    }

    const now = new Date();
    const updatedRes = await client.query<VmRow>(
      `
      UPDATE vms
      SET status = 'STOPPED', updated_at = $1
      WHERE id = $2
      RETURNING *
      `,
      [now, vm.id],
    );

    const event = await insertVmEvent(client, {
      vmId: vm.id,
      tenantId: vm.tenant_id,
      eventType: 'STOPPED',
      hostId: vm.host_id,
      vcpu: Number(vm.vcpu),
      ramGb: Number(vm.ram_gb),
      actor: params.actor,
      reason: 'Stopped by user',
      occurredAt: now,
    });

    return {
      vm: mapVmRow(updatedRes.rows[0]),
      events: [mapEventRow(event)],
    };
  });
}

export async function startVm(params: {
  vmId: string;
  actor: string;
  requesterRole: CallerRole;
  requesterTenantId?: string;
}): Promise<{ vm: VmDto; events: VmEventDto[]; autoMigrated: boolean }> {
  return withTransaction(async (client) => {
    const state = await lockClusterState(client);
    const vm = assertVmFoundAndAuthorized(
      state,
      params.vmId,
      params.requesterRole,
      params.requesterTenantId,
    );

    if (vm.status !== 'STOPPED') {
      throw conflict(
        'INVALID_STATE_TRANSITION',
        'Cannot start VM',
        `VM "${vm.name}" (${vm.id}) is currently ${vm.status}; only STOPPED VMs can be started.`,
        { vmId: vm.id, currentStatus: vm.status, targetAction: 'start' },
      );
    }

    const vmVcpu = Number(vm.vcpu);
    const vmRamGb = Number(vm.ram_gb);

    assertExamModeAndQuota(state, vm.tenant_id, vmVcpu, vmRamGb);

    const currentHost = state.snapshots.find((h) => h.hostId === vm.host_id);
    const now = new Date();

    if (currentHost && currentHost.freeVcpu >= vmVcpu && currentHost.freeRamGb >= vmRamGb) {
      const updatedRes = await client.query<VmRow>(
        `
        UPDATE vms
        SET status = 'RUNNING', updated_at = $1
        WHERE id = $2
        RETURNING *
        `,
        [now, vm.id],
      );

      const startedEvent = await insertVmEvent(client, {
        vmId: vm.id,
        tenantId: vm.tenant_id,
        eventType: 'STARTED',
        hostId: vm.host_id,
        vcpu: vmVcpu,
        ramGb: vmRamGb,
        actor: params.actor,
        reason: 'Restarted on original host',
        occurredAt: now,
      });

      return {
        vm: mapVmRow(updatedRes.rows[0]),
        events: [mapEventRow(startedEvent)],
        autoMigrated: false,
      };
    }

    // Current host lacks capacity -> attempt automatic migration via active policy
    const targetHost = selectHostForPlacement(
      state.snapshots,
      vmVcpu,
      vmRamGb,
      state.settings.placementPolicy,
      vm.host_id,
    );

    const updatedRes = await client.query<VmRow>(
      `
      UPDATE vms
      SET host_id = $1, status = 'RUNNING', updated_at = $2
      WHERE id = $3
      RETURNING *
      `,
      [targetHost.hostId, now, vm.id],
    );

    const migratedEvent = await insertVmEvent(client, {
      vmId: vm.id,
      tenantId: vm.tenant_id,
      eventType: 'MIGRATED',
      hostId: targetHost.hostId,
      fromHostId: vm.host_id,
      toHostId: targetHost.hostId,
      vcpu: vmVcpu,
      ramGb: vmRamGb,
      actor: params.actor,
      reason: 'auto-migrate-on-restart',
      occurredAt: now,
    });

    const startedEvent = await insertVmEvent(client, {
      vmId: vm.id,
      tenantId: vm.tenant_id,
      eventType: 'STARTED',
      hostId: targetHost.hostId,
      vcpu: vmVcpu,
      ramGb: vmRamGb,
      actor: params.actor,
      reason: `Restarted after auto-migration from ${vm.host_id} to ${targetHost.hostId}`,
      occurredAt: now,
    });

    return {
      vm: mapVmRow(updatedRes.rows[0]),
      events: [mapEventRow(migratedEvent), mapEventRow(startedEvent)],
      autoMigrated: true,
    };
  });
}

export async function terminateVm(params: {
  vmId: string;
  actor: string;
  requesterRole: CallerRole;
  requesterTenantId?: string;
  reason?: string;
}): Promise<{ vm: VmDto; events: VmEventDto[] }> {
  return withTransaction(async (client) => {
    const state = await lockClusterState(client);
    const vm = assertVmFoundAndAuthorized(
      state,
      params.vmId,
      params.requesterRole,
      params.requesterTenantId,
    );

    if (vm.status === 'TERMINATED') {
      throw conflict(
        'ALREADY_TERMINATED',
        'VM already terminated',
        `VM "${vm.name}" (${vm.id}) is already TERMINATED.`,
        { vmId: vm.id, currentStatus: vm.status },
      );
    }

    const now = new Date();
    const updatedRes = await client.query<VmRow>(
      `
      UPDATE vms
      SET status = 'TERMINATED', updated_at = $1
      WHERE id = $2
      RETURNING *
      `,
      [now, vm.id],
    );

    const terminatedEvent = await insertVmEvent(client, {
      vmId: vm.id,
      tenantId: vm.tenant_id,
      eventType: 'TERMINATED',
      hostId: vm.host_id,
      vcpu: Number(vm.vcpu),
      ramGb: Number(vm.ram_gb),
      actor: params.actor,
      reason: params.reason ?? 'Terminated by user',
      occurredAt: now,
    });

    return {
      vm: mapVmRow(updatedRes.rows[0]),
      events: [mapEventRow(terminatedEvent)],
    };
  });
}

export async function migrateVm(params: {
  vmId: string;
  targetHostId: unknown;
  actor: string;
  requesterRole: CallerRole;
  reason?: string;
}): Promise<{ vm: VmDto; events: VmEventDto[] }> {
  if (params.requesterRole !== 'admin') {
    throw forbidden(
      'FORBIDDEN',
      'Admin role required',
      'Live migration is restricted to cluster administrators.',
    );
  }

  if (typeof params.targetHostId !== 'string' || params.targetHostId.trim().length === 0) {
    throw badRequest(
      'INVALID_INPUT',
      'Missing target host',
      'Field "targetHostId" is required for live migration.',
    );
  }
  const targetHostId = params.targetHostId.trim();

  return withTransaction(async (client) => {
    const state = await lockClusterState(client);
    const vm = assertVmFoundAndAuthorized(state, params.vmId, 'admin');

    if (vm.status !== 'RUNNING') {
      throw conflict(
        'MIGRATION_REQUIRES_RUNNING',
        'Live migration requires RUNNING VM',
        `VM "${vm.name}" (${vm.id}) is currently ${vm.status}; live migration is only supported for RUNNING VMs.`,
        { vmId: vm.id, currentStatus: vm.status },
      );
    }

    if (targetHostId === vm.host_id) {
      throw badRequest(
        'SAME_HOST_MIGRATION',
        'Target host matches current host',
        `VM "${vm.name}" is already running on "${targetHostId}". Choose a different host.`,
        { vmId: vm.id, currentHostId: vm.host_id, targetHostId },
      );
    }

    const targetHost = state.snapshots.find((h) => h.hostId === targetHostId);
    if (!targetHost) {
      throw notFound(
        'HOST_NOT_FOUND',
        'Target host not found',
        `Target host "${targetHostId}" does not exist in cluster.`,
        { targetHostId },
      );
    }

    const vmVcpu = Number(vm.vcpu);
    const vmRamGb = Number(vm.ram_gb);

    if (targetHost.freeVcpu < vmVcpu || targetHost.freeRamGb < vmRamGb) {
      const shortfallVcpu = Math.max(0, vmVcpu - targetHost.freeVcpu);
      const shortfallRamGb = Math.max(0, vmRamGb - targetHost.freeRamGb);
      throw conflict(
        'INSUFFICIENT_CAPACITY',
        'Insufficient capacity on target host',
        `Cannot migrate VM "${vm.name}" (${vmVcpu} vCPU / ${vmRamGb} GB RAM) to "${targetHostId}" (only ${targetHost.freeVcpu} vCPU, ${targetHost.freeRamGb} GB RAM free; shortfall: ${shortfallVcpu} vCPU, ${shortfallRamGb} GB RAM).`,
        {
          requested: { vcpu: vmVcpu, ramGb: vmRamGb },
          targetHostId,
          policy: state.settings.placementPolicy,
          perHost: buildPerHostShortfalls(state.snapshots, vmVcpu, vmRamGb),
        },
      );
    }

    const now = new Date();
    const updatedRes = await client.query<VmRow>(
      `
      UPDATE vms
      SET host_id = $1, updated_at = $2
      WHERE id = $3
      RETURNING *
      `,
      [targetHostId, now, vm.id],
    );

    const migratedEvent = await insertVmEvent(client, {
      vmId: vm.id,
      tenantId: vm.tenant_id,
      eventType: 'MIGRATED',
      hostId: targetHostId,
      fromHostId: vm.host_id,
      toHostId: targetHostId,
      vcpu: vmVcpu,
      ramGb: vmRamGb,
      actor: params.actor,
      reason: params.reason ?? `Live migrated from ${vm.host_id} to ${targetHostId}`,
      occurredAt: now,
    });

    return {
      vm: mapVmRow(updatedRes.rows[0]),
      events: [mapEventRow(migratedEvent)],
    };
  });
}

export async function listVms(filters: {
  tenantId?: string;
  status?: string;
}): Promise<VmDto[]> {
  const conditions: string[] = [];
  const params: unknown[] = [];

  if (filters.tenantId) {
    params.push(filters.tenantId);
    conditions.push(`tenant_id = $${params.length}`);
  }
  if (filters.status) {
    params.push(filters.status.toUpperCase());
    conditions.push(`status = $${params.length}`);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const res = await query<VmRow>(
    `SELECT * FROM vms ${whereClause} ORDER BY created_at DESC, id ASC`,
    params,
  );
  return res.rows.map(mapVmRow);
}

export async function listEvents(filters: {
  tenantId?: string;
  vmId?: string;
  limit?: number;
}): Promise<VmEventDto[]> {
  const conditions: string[] = [];
  const params: unknown[] = [];

  if (filters.tenantId) {
    params.push(filters.tenantId);
    conditions.push(`tenant_id = $${params.length}`);
  }
  if (filters.vmId) {
    if (!UUID_REGEX.test(filters.vmId)) {
      return [];
    }
    params.push(filters.vmId);
    conditions.push(`vm_id = $${params.length}`);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const limit =
    filters.limit !== undefined && Number.isInteger(filters.limit) && filters.limit > 0
      ? Math.min(filters.limit, 1000)
      : 200;
  params.push(limit);

  const res = await query<VmEventRow>(
    `SELECT * FROM vm_events ${whereClause} ORDER BY occurred_at DESC, id DESC LIMIT $${params.length}`,
    params,
  );
  return res.rows.map(mapEventRow);
}
