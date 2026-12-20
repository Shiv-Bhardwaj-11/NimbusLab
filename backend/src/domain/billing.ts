import { getConfig } from '../config.js';
import { query } from '../db/pool.js';
import { badRequest } from './errors.js';
import type { VmEventRow, VmRow, VmStatus } from './placement.js';

export interface BillingIntervalDto {
  startedAt: string;
  endedAt: string;
  isOngoing: boolean;
  durationHours: number;
  cpuCostInr: number;
  ramCostInr: number;
  costInr: number;
}

export interface VmBillDto {
  vmId: string;
  name: string;
  vcpu: number;
  ramGb: number;
  osImageId: string;
  status: VmStatus;
  totalHours: number;
  totalVcpuHours: number;
  totalRamGbHours: number;
  cpuCostInr: number;
  ramCostInr: number;
  totalCostInr: number;
  intervals: BillingIntervalDto[];
}

export interface TenantBillDto {
  tenantId: string;
  asOf: string;
  currency: string;
  currencySymbol: string;
  rates: {
    vcpuPerHourInr: number;
    ramGbPerHourInr: number;
  };
  totalHours: number;
  totalVcpuHours: number;
  totalRamGbHours: number;
  cpuCostInr: number;
  ramCostInr: number;
  totalCostInr: number;
  vms: VmBillDto[];
}

const ISO_PREFIX_REGEX = /^\d{4}-\d{2}-\d{2}(?:[T\s].*)?$/;

export function round4(value: number): number {
  return Math.round((value + Number.EPSILON) * 10_000) / 10_000;
}

export function parseAsOfParam(rawAsOf?: string): Date {
  if (rawAsOf === undefined) {
    return new Date();
  }
  const trimmed = rawAsOf.trim();
  if (!trimmed || !ISO_PREFIX_REGEX.test(trimmed)) {
    throw badRequest(
      'INVALID_AS_OF',
      'Invalid as_of timestamp',
      `Query parameter "as_of" must be a valid ISO-8601 timestamp (received "${rawAsOf}").`,
    );
  }
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    throw badRequest(
      'INVALID_AS_OF',
      'Invalid as_of timestamp',
      `Query parameter "as_of" could not be parsed as a valid date (received "${rawAsOf}").`,
    );
  }
  return parsed;
}

function toTimestampMs(value: Date | string): number {
  return value instanceof Date ? value.getTime() : new Date(value).getTime();
}

export function computeTenantBillFromEvents(
  tenantId: string,
  vms: VmRow[],
  events: VmEventRow[],
  asOf: Date,
): TenantBillDto {
  const cfg = getConfig();
  const vcpuRate = cfg.billing.vcpuPerHourRate;
  const ramRate = cfg.billing.ramGbPerHourRate;
  const asOfMs = asOf.getTime();

  // Strict cutoff pre-filter: only events with occurred_at <= asOf
  const filteredEvents = events
    .filter((ev) => ev.tenant_id === tenantId && toTimestampMs(ev.occurred_at) <= asOfMs)
    .sort((a, b) => {
      const diff = toTimestampMs(a.occurred_at) - toTimestampMs(b.occurred_at);
      if (diff !== 0) {
        return diff;
      }
      return Number(a.id) - Number(b.id);
    });

  const vmMap = new Map<string, VmRow>(vms.map((v) => [v.id, v]));
  const eventsByVm = new Map<string, VmEventRow[]>();
  for (const ev of filteredEvents) {
    const list = eventsByVm.get(ev.vm_id) ?? [];
    list.push(ev);
    eventsByVm.set(ev.vm_id, list);
  }

  let grandTotalHours = 0;
  let grandTotalVcpuHours = 0;
  let grandTotalRamGbHours = 0;
  let grandCpuCost = 0;
  let grandRamCost = 0;
  let grandTotalCost = 0;

  const vmBills: VmBillDto[] = [];

  for (const [vmId, vmEvents] of eventsByVm.entries()) {
    const vmMeta = vmMap.get(vmId);
    const firstEv = vmEvents[0];
    const vcpu = vmMeta ? Number(vmMeta.vcpu) : Number(firstEv.vcpu);
    const ramGb = vmMeta ? Number(vmMeta.ram_gb) : Number(firstEv.ram_gb);

    let openStartMs: number | null = null;
    const rawIntervals: Array<{ startMs: number; endMs: number; isOngoing: boolean }> = [];

    for (const ev of vmEvents) {
      const evMs = toTimestampMs(ev.occurred_at);
      if (ev.event_type === 'STARTED') {
        if (openStartMs === null) {
          openStartMs = evMs;
        }
      } else if (ev.event_type === 'STOPPED' || ev.event_type === 'TERMINATED') {
        if (openStartMs !== null) {
          if (evMs > openStartMs) {
            rawIntervals.push({ startMs: openStartMs, endMs: evMs, isOngoing: false });
          }
          openStartMs = null;
        }
      }
      // CREATED, MIGRATED, AUTOSCALE_OUT, AUTOSCALE_IN do not alter openStartMs
    }

    if (openStartMs !== null && asOfMs > openStartMs) {
      rawIntervals.push({ startMs: openStartMs, endMs: asOfMs, isOngoing: true });
    }

    let vmHours = 0;
    let vmVcpuHours = 0;
    let vmRamGbHours = 0;
    let vmCpuCost = 0;
    let vmRamCost = 0;
    let vmTotalCost = 0;

    const intervalsDto: BillingIntervalDto[] = rawIntervals.map((interval) => {
      const hours = (interval.endMs - interval.startMs) / 3_600_000;
      const vcpuHours = hours * vcpu;
      const ramGbHours = hours * ramGb;
      const cpuCost = vcpuHours * vcpuRate;
      const ramCost = ramGbHours * ramRate;
      const cost = cpuCost + ramCost;

      vmHours += hours;
      vmVcpuHours += vcpuHours;
      vmRamGbHours += ramGbHours;
      vmCpuCost += cpuCost;
      vmRamCost += ramCost;
      vmTotalCost += cost;

      return {
        startedAt: new Date(interval.startMs).toISOString(),
        endedAt: new Date(interval.endMs).toISOString(),
        isOngoing: interval.isOngoing,
        durationHours: round4(hours),
        cpuCostInr: round4(cpuCost),
        ramCostInr: round4(ramCost),
        costInr: round4(cost),
      };
    });

    grandTotalHours += vmHours;
    grandTotalVcpuHours += vmVcpuHours;
    grandTotalRamGbHours += vmRamGbHours;
    grandCpuCost += vmCpuCost;
    grandRamCost += vmRamCost;
    grandTotalCost += vmTotalCost;

    vmBills.push({
      vmId,
      name: vmMeta?.name ?? `vm-${vmId.slice(0, 8)}`,
      vcpu,
      ramGb,
      osImageId: vmMeta?.os_image_id ?? 'unknown',
      status: vmMeta?.status ?? 'TERMINATED',
      totalHours: round4(vmHours),
      totalVcpuHours: round4(vmVcpuHours),
      totalRamGbHours: round4(vmRamGbHours),
      cpuCostInr: round4(vmCpuCost),
      ramCostInr: round4(vmRamCost),
      totalCostInr: round4(vmTotalCost),
      intervals: intervalsDto,
    });
  }

  return {
    tenantId,
    asOf: asOf.toISOString(),
    currency: cfg.billing.currency,
    currencySymbol: cfg.billing.currencySymbol,
    rates: {
      vcpuPerHourInr: vcpuRate,
      ramGbPerHourInr: ramRate,
    },
    totalHours: round4(grandTotalHours),
    totalVcpuHours: round4(grandTotalVcpuHours),
    totalRamGbHours: round4(grandTotalRamGbHours),
    cpuCostInr: round4(grandCpuCost),
    ramCostInr: round4(grandRamCost),
    totalCostInr: round4(grandTotalCost),
    vms: vmBills,
  };
}

export async function getTenantBill(tenantId: string, rawAsOf?: string): Promise<TenantBillDto> {
  const asOf = parseAsOfParam(rawAsOf);

  const [vmsRes, eventsRes] = await Promise.all([
    query<VmRow>('SELECT * FROM vms WHERE tenant_id = $1 ORDER BY created_at ASC, id ASC', [
      tenantId,
    ]),
    query<VmEventRow>(
      `
      SELECT * FROM vm_events
      WHERE tenant_id = $1 AND occurred_at <= $2
      ORDER BY vm_id ASC, occurred_at ASC, id ASC
      `,
      [tenantId, asOf],
    ),
  ]);

  return computeTenantBillFromEvents(tenantId, vmsRes.rows, eventsRes.rows, asOf);
}
