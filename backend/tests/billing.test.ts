import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.js';
import { migrate } from '../src/db/migrate.js';
import { closePool, query } from '../src/db/pool.js';
import {
  computeTenantBillFromEvents,
  getTenantBill,
  parseAsOfParam,
} from '../src/domain/billing.js';
import { AppError } from '../src/domain/errors.js';
import { createVm, migrateVm, startVm, stopVm, terminateVm } from '../src/domain/lifecycle.js';
import type { VmEventRow, VmEventType, VmRow } from '../src/domain/placement.js';

function makeVm(overrides: Partial<VmRow> = {}): VmRow {
  return {
    id: overrides.id ?? '00000000-0000-4000-8000-000000000001',
    name: overrides.name ?? 'bill-vm-1',
    tenant_id: overrides.tenant_id ?? 'tenant-bill',
    host_id: overrides.host_id ?? 'host-01',
    vcpu: overrides.vcpu ?? 4,
    ram_gb: overrides.ram_gb ?? 8,
    os_image_id: overrides.os_image_id ?? 'ubuntu-24.04-lts',
    status: overrides.status ?? 'RUNNING',
    autoscale_group_id: null,
    created_at: overrides.created_at ?? '2026-06-01T00:00:00.000Z',
    updated_at: overrides.updated_at ?? '2026-06-01T00:00:00.000Z',
  };
}

function makeEvent(params: {
  id: number;
  vmId?: string;
  tenantId?: string;
  eventType: VmEventType;
  occurredAt: string;
  hostId?: string;
  fromHostId?: string | null;
  toHostId?: string | null;
  vcpu?: number;
  ramGb?: number;
}): VmEventRow {
  return {
    id: params.id,
    vm_id: params.vmId ?? '00000000-0000-4000-8000-000000000001',
    tenant_id: params.tenantId ?? 'tenant-bill',
    event_type: params.eventType,
    host_id: params.hostId ?? 'host-01',
    from_host_id: params.fromHostId ?? null,
    to_host_id: params.toHostId ?? null,
    vcpu: params.vcpu ?? 4,
    ram_gb: params.ramGb ?? 8,
    actor: 'admin',
    reason: null,
    occurred_at: params.occurredAt,
  };
}

describe('Event-Log Metering & Billing Engine', () => {
  beforeAll(async () => {
    process.env.DATABASE_URL = 'pglite://memory://';
    loadConfig(true);
    await migrate();
  });

  beforeEach(async () => {
    await query('DELETE FROM vm_events');
    await query('DELETE FROM vms');
  });

  afterAll(async () => {
    await closePool();
  });

  it('bills ₹3.00/vCPU-hour and ₹0.50/GB-hour RAM strictly from RUNNING intervals, ignoring pre-START creation time and STOPPED gaps', () => {
    // VM: 4 vCPU, 8 GB RAM -> hourly rate = 4*3 + 8*0.5 = 12 + 4 = ₹16/hour
    // CREATED at 00:00 (must NOT be billed before STARTED at 02:00)
    // Running interval #1: 02:00 -> 03:30 (1.5 hours)
    // Stopped gap: 03:30 -> 06:00 (2.5 hours, must NOT be billed)
    // Running interval #2: 06:00 -> 08:00 (2.0 hours, with MIGRATED at 07:00 inside it)
    // Total billed hours = 3.5h -> CPU = 14 vCPU-h * 3 = ₹42, RAM = 28 GB-h * 0.5 = ₹14, Total = ₹56
    const vm = makeVm({
      vcpu: 4,
      ram_gb: 8,
      status: 'TERMINATED',
      created_at: '2026-06-01T00:00:00.000Z',
    });

    const events: VmEventRow[] = [
      makeEvent({ id: 1, eventType: 'CREATED', occurredAt: '2026-06-01T00:00:00.000Z' }),
      makeEvent({ id: 2, eventType: 'STARTED', occurredAt: '2026-06-01T02:00:00.000Z' }),
      makeEvent({ id: 3, eventType: 'STOPPED', occurredAt: '2026-06-01T03:30:00.000Z' }),
      makeEvent({ id: 4, eventType: 'STARTED', occurredAt: '2026-06-01T06:00:00.000Z' }),
      makeEvent({
        id: 5,
        eventType: 'MIGRATED',
        occurredAt: '2026-06-01T07:00:00.000Z',
        fromHostId: 'host-01',
        toHostId: 'host-02',
        hostId: 'host-02',
      }),
      makeEvent({ id: 6, eventType: 'TERMINATED', occurredAt: '2026-06-01T08:00:00.000Z' }),
    ];

    const bill = computeTenantBillFromEvents(
      'tenant-bill',
      [vm],
      events,
      new Date('2026-06-01T12:00:00.000Z'),
    );

    expect(bill.currency).toBe('INR');
    expect(bill.rates).toEqual({ vcpuPerHourInr: 3, ramGbPerHourInr: 0.5 });
    expect(bill.totalHours).toBe(3.5);
    expect(bill.totalVcpuHours).toBe(14);
    expect(bill.totalRamGbHours).toBe(28);
    expect(bill.cpuCostInr).toBe(42);
    expect(bill.ramCostInr).toBe(14);
    expect(bill.totalCostInr).toBe(56);

    expect(bill.vms).toHaveLength(1);
    expect(bill.vms[0].intervals).toHaveLength(2);
    expect(bill.vms[0].intervals[0]).toMatchObject({
      startedAt: '2026-06-01T02:00:00.000Z',
      endedAt: '2026-06-01T03:30:00.000Z',
      isOngoing: false,
      durationHours: 1.5,
      costInr: 24,
    });
    expect(bill.vms[0].intervals[1]).toMatchObject({
      startedAt: '2026-06-01T06:00:00.000Z',
      endedAt: '2026-06-01T08:00:00.000Z',
      isOngoing: false,
      durationHours: 2,
      costInr: 32,
    });
  });

  it('strictly excludes future events after as_of and caps ongoing RUNNING interval at as_of', () => {
    const vm = makeVm({ vcpu: 2, ram_gb: 4, status: 'TERMINATED' });
    // Rate: 2*3 + 4*0.5 = ₹8/hour
    const events: VmEventRow[] = [
      makeEvent({ id: 1, eventType: 'CREATED', occurredAt: '2026-06-01T10:00:00.000Z', vcpu: 2, ramGb: 4 }),
      makeEvent({ id: 2, eventType: 'STARTED', occurredAt: '2026-06-01T10:00:00.000Z', vcpu: 2, ramGb: 4 }),
      makeEvent({ id: 3, eventType: 'STOPPED', occurredAt: '2026-06-01T12:00:00.000Z', vcpu: 2, ramGb: 4 }),
      makeEvent({ id: 4, eventType: 'STARTED', occurredAt: '2026-06-01T14:00:00.000Z', vcpu: 2, ramGb: 4 }),
      makeEvent({ id: 5, eventType: 'TERMINATED', occurredAt: '2026-06-01T16:00:00.000Z', vcpu: 2, ramGb: 4 }),
    ];

    // Query as_of 11:15 -> only first interval is open & ongoing (1.25h -> ₹10)
    const midFirst = computeTenantBillFromEvents(
      'tenant-bill',
      [vm],
      events,
      new Date('2026-06-01T11:15:00.000Z'),
    );
    expect(midFirst.totalHours).toBe(1.25);
    expect(midFirst.totalCostInr).toBe(10);
    expect(midFirst.vms[0].intervals).toHaveLength(1);
    expect(midFirst.vms[0].intervals[0].isOngoing).toBe(true);

    // Query as_of 13:00 (during STOPPED gap) -> 2.0h closed, future 14:00 event excluded -> ₹16
    const inGap = computeTenantBillFromEvents(
      'tenant-bill',
      [vm],
      events,
      new Date('2026-06-01T13:00:00.000Z'),
    );
    expect(inGap.totalHours).toBe(2);
    expect(inGap.totalCostInr).toBe(16);
    expect(inGap.vms[0].intervals).toHaveLength(1);
    expect(inGap.vms[0].intervals[0].isOngoing).toBe(false);
  });

  it('returns zero totals and empty vms list for a tenant with zero VMs', async () => {
    const bill = await getTenantBill('tenant-with-nothing');
    expect(bill.tenantId).toBe('tenant-with-nothing');
    expect(bill.totalHours).toBe(0);
    expect(bill.totalVcpuHours).toBe(0);
    expect(bill.totalRamGbHours).toBe(0);
    expect(bill.cpuCostInr).toBe(0);
    expect(bill.ramCostInr).toBe(0);
    expect(bill.totalCostInr).toBe(0);
    expect(bill.vms).toEqual([]);
  });

  it.each(['', 'not-a-date', '2026-99-99T00:00:00Z', '1700000000', 'June 1 2026'])(
    'rejects malformed as_of "%s" with 400 INVALID_AS_OF',
    (raw) => {
      let caught: unknown;
      try {
        parseAsOfParam(raw);
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeInstanceOf(AppError);
      expect((caught as AppError).status).toBe(400);
      expect((caught as AppError).code).toBe('INVALID_AS_OF');
    },
  );

  it('computes accurate bill from persisted PostgreSQL vm_events across create, migrate, stop, start, terminate', async () => {
    // Create VM (2 vCPU, 6 GB RAM -> 2*3 + 6*0.5 = ₹9/hour)
    const created = await createVm({
      name: 'db-billed-vm',
      tenantId: 'tenant-db-bill',
      vcpu: 2,
      ramGb: 6,
      osImageId: 'ubuntu-24.04-lts',
      actor: 'admin',
    });
    const vmId = created.vm.id;

    // Live migrate -> stop -> start -> terminate
    await migrateVm({
      vmId,
      targetHostId: 'host-02',
      actor: 'admin',
      requesterRole: 'admin',
    });
    await stopVm({
      vmId,
      actor: 'admin',
      requesterRole: 'admin',
    });
    await startVm({
      vmId,
      actor: 'admin',
      requesterRole: 'admin',
    });
    await terminateVm({
      vmId,
      actor: 'admin',
      requesterRole: 'admin',
    });

    // Assign deterministic timestamps to the persisted events in order
    const eventsRes = await query<{ id: number; event_type: string }>(
      'SELECT id, event_type FROM vm_events WHERE vm_id = $1 ORDER BY id ASC',
      [vmId],
    );
    expect(eventsRes.rows.map((r) => r.event_type)).toEqual([
      'CREATED',
      'STARTED',
      'MIGRATED',
      'STOPPED',
      'STARTED',
      'TERMINATED',
    ]);

    const timestamps = [
      '2026-07-01T00:00:00.000Z', // CREATED
      '2026-07-01T01:00:00.000Z', // STARTED (#1) -> +1h idle pre-start excluded
      '2026-07-01T02:00:00.000Z', // MIGRATED (must not split #1)
      '2026-07-01T03:00:00.000Z', // STOPPED (#1 = 2h)
      '2026-07-01T08:00:00.000Z', // STARTED (#2) -> 5h stopped gap excluded
      '2026-07-01T09:30:00.000Z', // TERMINATED (#2 = 1.5h)
    ];

    for (let i = 0; i < eventsRes.rows.length; i += 1) {
      await query('UPDATE vm_events SET occurred_at = $1 WHERE id = $2', [
        timestamps[i],
        eventsRes.rows[i].id,
      ]);
    }

    // Total running = 2 + 1.5 = 3.5h at ₹9/h = ₹31.5 (CPU ₹21, RAM ₹10.5)
    const finalBill = await getTenantBill('tenant-db-bill', '2026-07-01T10:00:00.000Z');
    expect(finalBill.totalHours).toBe(3.5);
    expect(finalBill.cpuCostInr).toBe(21);
    expect(finalBill.ramCostInr).toBe(10.5);
    expect(finalBill.totalCostInr).toBe(31.5);
    expect(finalBill.vms[0].intervals).toHaveLength(2);

    // Historical as_of mid-gap (05:00) -> only 2.0h = ₹18
    const historicalBill = await getTenantBill('tenant-db-bill', '2026-07-01T05:00:00.000Z');
    expect(historicalBill.totalHours).toBe(2);
    expect(historicalBill.totalCostInr).toBe(18);
  });
});
