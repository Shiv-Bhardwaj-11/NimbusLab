import {
  Clock,
  FileSpreadsheet,
  History,
  PlayCircle,
  RefreshCw,
  StopCircle,
} from 'lucide-react';
import { motion } from 'motion/react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  nimbusApi,
  normalizeRejection,
  type PersonaState,
  type RejectionPayload,
  type TenantBillDto,
  type VmBillDto,
  type VmDto,
  type VmEventDto,
} from '../api/client';
import {
  BUTTON_INTERACTION,
  SPRING_GAUGE,
  useRollingNumber,
  useSpotlightPointer,
} from '../styles/motion';
import { RejectionBanner } from './RejectionBanner';

interface BillingAuditViewProps {
  persona: PersonaState;
  vms: VmDto[];
  events: VmEventDto[];
  onRefreshEvents: () => Promise<void>;
  refreshTick?: number;
}

interface TimelineSegment {
  id: string;
  kind: 'RUNNING' | 'STOPPED' | 'TERMINATED';
  startMs: number;
  endMs: number;
  widthPct: number;
  durationHours: number;
  costInr: number;
  isOngoing: boolean;
}

const DEFAULT_TENANTS = ['cs-3a', 'cs-3b', 'ai-ml-4a', 'exam-cell'];

function buildVmTimelineSegments(
  vmBill: VmBillDto,
  billAsOf: string,
  createdAt?: string,
): { segments: TimelineSegment[]; windowStartMs: number; windowEndMs: number } {
  const sorted = [...vmBill.intervals].sort(
    (a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt),
  );

  const asOfMs = Number.isFinite(Date.parse(billAsOf)) ? Date.parse(billAsOf) : Date.now();
  const firstStart = sorted.length > 0 ? Date.parse(sorted[0].startedAt) : asOfMs;
  const createdMs =
    createdAt && Number.isFinite(Date.parse(createdAt))
      ? Date.parse(createdAt)
      : firstStart;

  const windowStartMs = Math.min(createdMs, firstStart);
  const lastIntervalEnd = sorted.reduce(
    (max, iv) => Math.max(max, Date.parse(iv.endedAt) || max),
    windowStartMs,
  );
  const windowEndMs = Math.max(asOfMs, lastIntervalEnd, windowStartMs + 1000);

  const raw: Omit<TimelineSegment, 'widthPct'>[] = [];
  let cursor = windowStartMs;

  if (sorted.length === 0) {
    raw.push({
      id: `${vmBill.vmId}-idle-only`,
      kind: vmBill.status === 'TERMINATED' ? 'TERMINATED' : 'STOPPED',
      startMs: windowStartMs,
      endMs: windowEndMs,
      durationHours: 0,
      costInr: 0,
      isOngoing: false,
    });
  } else {
    sorted.forEach((iv, idx) => {
      const ivStart = Math.max(cursor, Date.parse(iv.startedAt) || cursor);
      const ivEnd = Math.max(ivStart, Date.parse(iv.endedAt) || ivStart);

      if (ivStart - cursor > 250) {
        raw.push({
          id: `${vmBill.vmId}-gap-${idx}`,
          kind: 'STOPPED',
          startMs: cursor,
          endMs: ivStart,
          durationHours: (ivStart - cursor) / 3_600_000,
          costInr: 0,
          isOngoing: false,
        });
      }

      raw.push({
        id: `${vmBill.vmId}-run-${idx}`,
        kind: 'RUNNING',
        startMs: ivStart,
        endMs: ivEnd,
        durationHours: iv.durationHours,
        costInr: iv.costInr,
        isOngoing: iv.isOngoing,
      });

      cursor = ivEnd;
    });

    const lastIv = sorted[sorted.length - 1];
    if (!lastIv.isOngoing && windowEndMs - cursor > 250) {
      raw.push({
        id: `${vmBill.vmId}-tail`,
        kind: vmBill.status === 'TERMINATED' ? 'TERMINATED' : 'STOPPED',
        startMs: cursor,
        endMs: windowEndMs,
        durationHours: (windowEndMs - cursor) / 3_600_000,
        costInr: 0,
        isOngoing: false,
      });
    }
  }

  const totalMs = Math.max(
    1,
    raw.reduce((sum, s) => sum + Math.max(1, s.endMs - s.startMs), 0),
  );
  const minWidthPct = raw.length > 1 ? 8 : 100;
  const rawWidths = raw.map((s) =>
    Math.max(minWidthPct, (Math.max(1, s.endMs - s.startMs) / totalMs) * 100),
  );
  const widthSum = rawWidths.reduce((sum, w) => sum + w, 0);

  const segments: TimelineSegment[] = raw.map((seg, i) => ({
    ...seg,
    widthPct: (rawWidths[i] / widthSum) * 100,
  }));

  return { segments, windowStartMs, windowEndMs };
}

interface SpotlightVmBillRowProps {
  vmBill: VmBillDto;
  currencySymbol: string;
  billAsOf: string;
  createdAt?: string;
}

function SpotlightVmBillRow({
  vmBill,
  currencySymbol,
  billAsOf,
  createdAt,
}: SpotlightVmBillRowProps) {
  const { ref, handleMouseMove, handleMouseLeave } =
    useSpotlightPointer<HTMLDivElement>({ maxTiltDeg: 0 });

  const timeline = buildVmTimelineSegments(vmBill, billAsOf, createdAt);

  return (
    <div
      ref={ref}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      data-testid={`billing-vm-${vmBill.vmId}`}
      className="nimbus-spotlight-card space-y-3 rounded-2xl p-4"
    >
      <div className="relative z-10 flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <span className="font-display font-semibold text-[var(--text-primary)]">
              {vmBill.name}
            </span>
            <span className="rounded-full border border-[var(--border-subtle)] px-2.5 py-0.5 font-mono text-[11px] text-[var(--text-secondary)]">
              {vmBill.vcpu} vCPU / {vmBill.ramGb} GB
            </span>
            <span
              className={`rounded-full px-2.5 py-0.5 font-mono text-[10px] font-semibold ${
                vmBill.status === 'RUNNING'
                  ? 'bg-[var(--status-ok-soft)] text-[var(--status-ok-text)]'
                  : vmBill.status === 'STOPPED'
                    ? 'bg-[var(--status-warn-soft)] text-[var(--status-warn-text)]'
                    : 'border border-[var(--border-subtle)] text-[var(--text-muted)]'
              }`}
            >
              {vmBill.status}
            </span>
          </div>
          <div className="mt-0.5 font-mono text-[11px] text-[var(--text-muted)]">
            {vmBill.vmId} · {vmBill.osImageId}
          </div>
        </div>

        <div className="text-right font-mono tabular-nums">
          <div className="font-display text-lg font-semibold text-[var(--status-ok-text)]">
            {currencySymbol}
            {vmBill.totalCostInr.toFixed(4)}
          </div>
          <div className="text-[11px] text-[var(--text-secondary)]">
            {vmBill.totalHours.toFixed(4)} hrs ({vmBill.intervals.length} interval
            {vmBill.intervals.length === 1 ? '' : 's'})
          </div>
        </div>
      </div>

      {/* Proportional Execution Interval Timeline */}
      <div className="relative z-10 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)]/75 p-3">
        <div className="mb-1.5 flex items-center justify-between font-mono text-[10px] text-[var(--text-muted)] tabular-nums">
          <span>Start: {new Date(timeline.windowStartMs).toLocaleTimeString()}</span>
          <span className="uppercase tracking-[0.14em] text-[var(--text-secondary)]">
            Proportional Execution Timeline
          </span>
          <span>as_of: {new Date(timeline.windowEndMs).toLocaleTimeString()}</span>
        </div>

        <div
          role="group"
          aria-label={`Execution timeline for ${vmBill.name}`}
          className="flex h-8 w-full overflow-hidden rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)]"
        >
          {timeline.segments.map((seg) => {
            const isRunning = seg.kind === 'RUNNING';
            return (
              <motion.div
                key={seg.id}
                initial={{ width: 0 }}
                animate={{ width: `${seg.widthPct}%` }}
                transition={SPRING_GAUGE}
                title={`${seg.kind}: ${new Date(seg.startMs).toLocaleTimeString()} → ${new Date(seg.endMs).toLocaleTimeString()} (${seg.durationHours.toFixed(4)} hrs, ${currencySymbol}${seg.costInr.toFixed(4)})`}
                className={`flex h-full items-center justify-center gap-1 overflow-hidden border-r border-[var(--border-subtle)] px-1.5 font-mono text-[10px] font-semibold last:border-r-0 ${
                  isRunning
                    ? 'bg-[var(--status-ok-soft)] text-[var(--status-ok-text)]'
                    : 'bg-[var(--bg-surface-muted)] text-[var(--text-muted)]'
                }`}
              >
                {isRunning ? (
                  <>
                    <PlayCircle className="h-3 w-3 shrink-0" />
                    <span className="truncate">
                      {currencySymbol}
                      {seg.costInr.toFixed(4)}
                    </span>
                    {seg.isOngoing && (
                      <span
                        className="h-1.5 w-1.5 shrink-0 rounded-full"
                        style={{ backgroundColor: 'var(--status-ok)' }}
                      />
                    )}
                  </>
                ) : (
                  <>
                    <StopCircle className="h-3 w-3 shrink-0 opacity-70" />
                    <span className="truncate">
                      {seg.kind} ({currencySymbol}0)
                    </span>
                  </>
                )}
              </motion.div>
            );
          })}
        </div>
      </div>

      {/* Detailed Interval Breakdown */}
      {vmBill.intervals.length > 0 && (
        <div className="relative z-10 overflow-x-auto rounded-xl border border-[var(--border-subtle)]">
          <table className="w-full text-left font-mono text-xs tabular-nums">
            <thead>
              <tr className="border-b border-[var(--border-subtle)] text-[11px] text-[var(--text-muted)]">
                <th className="px-3 py-2 font-medium">Started</th>
                <th className="px-3 py-2 font-medium">Ended</th>
                <th className="px-3 py-2 font-medium">Hours</th>
                <th className="px-3 py-2 font-medium">CPU Cost</th>
                <th className="px-3 py-2 font-medium">RAM Cost</th>
                <th className="px-3 py-2 text-right font-medium">Subtotal</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)] text-[var(--text-primary)]">
              {vmBill.intervals.map((iv, idx) => (
                <tr key={`${vmBill.vmId}-iv-${idx}`}>
                  <td className="px-3 py-2">
                    {new Date(iv.startedAt).toLocaleString()}
                  </td>
                  <td className="px-3 py-2">
                    {iv.isOngoing ? (
                      <span className="inline-flex items-center gap-1 text-[var(--status-ok-text)]">
                        <Clock className="h-3 w-3" />
                        Ongoing ({new Date(iv.endedAt).toLocaleTimeString()})
                      </span>
                    ) : (
                      new Date(iv.endedAt).toLocaleString()
                    )}
                  </td>
                  <td className="px-3 py-2">{iv.durationHours.toFixed(4)}</td>
                  <td className="px-3 py-2">
                    {currencySymbol}
                    {iv.cpuCostInr.toFixed(4)}
                  </td>
                  <td className="px-3 py-2">
                    {currencySymbol}
                    {iv.ramCostInr.toFixed(4)}
                  </td>
                  <td className="px-3 py-2 text-right font-semibold text-[var(--status-ok-text)]">
                    {currencySymbol}
                    {iv.costInr.toFixed(4)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export function BillingAuditView({
  persona,
  vms,
  events,
  onRefreshEvents,
  refreshTick,
}: BillingAuditViewProps) {
  const knownTenants = useMemo(() => {
    const set = new Set<string>(DEFAULT_TENANTS);
    for (const v of vms) set.add(v.tenantId);
    for (const e of events) set.add(e.tenantId);
    return Array.from(set).sort();
  }, [vms, events]);

  const [selectedTenant, setSelectedTenant] = useState<string>(
    persona.role === 'tenant' ? persona.tenantId : 'cs-3a',
  );
  const [asOfInput, setAsOfInput] = useState('');
  const [bill, setBill] = useState<TenantBillDto | null>(null);
  const [loading, setLoading] = useState(false);
  const [rejection, setRejection] = useState<RejectionPayload | null>(null);

  const effectiveTenant =
    persona.role === 'tenant' ? persona.tenantId : selectedTenant;

  const animatedTotalInr = useRollingNumber(bill?.totalCostInr ?? 0, { decimals: 4 });
  const animatedCpuInr = useRollingNumber(bill?.cpuCostInr ?? 0, { decimals: 4 });
  const animatedRamInr = useRollingNumber(bill?.ramCostInr ?? 0, { decimals: 4 });
  const animatedTotalHours = useRollingNumber(bill?.totalHours ?? 0, { decimals: 4 });

  useEffect(() => {
    if (persona.role === 'tenant') {
      setSelectedTenant(persona.tenantId);
    }
  }, [persona.role, persona.tenantId]);

  const fetchBill = useCallback(async () => {
    if (!effectiveTenant) return;
    setLoading(true);
    setRejection(null);
    try {
      const data = await nimbusApi.getTenantBill(
        persona,
        effectiveTenant,
        asOfInput.trim() || undefined,
      );
      setBill(data);
    } catch (err) {
      setRejection(normalizeRejection(err));
    } finally {
      setLoading(false);
    }
  }, [persona, effectiveTenant, asOfInput]);

  useEffect(() => {
    void fetchBill();
  }, [fetchBill]);

  const fetchBillRef = useRef(fetchBill);
  fetchBillRef.current = fetchBill;
  const isInitialClusterSync = useRef(true);
  const selfRefreshRef = useRef(false);

  useEffect(() => {
    if (isInitialClusterSync.current) {
      isInitialClusterSync.current = false;
      return;
    }
    if (selfRefreshRef.current) {
      selfRefreshRef.current = false;
      return;
    }
    void fetchBillRef.current();
  }, [vms, events, refreshTick]);

  const vmCreatedAtMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const v of vms) {
      map.set(v.id, v.createdAt);
    }
    return map;
  }, [vms]);

  const scopedEvents = useMemo(() => {
    if (persona.role === 'tenant') {
      return events;
    }
    return events.filter((ev) => ev.tenantId === effectiveTenant);
  }, [events, persona.role, effectiveTenant]);

  return (
    <div className="space-y-7" data-testid="billing-audit-view">
      {/* Open Typographic Header & Time-Travel Controls */}
      <div className="flex flex-col gap-4 border-b border-[var(--border-subtle)] pb-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <span className="font-mono text-[10px] uppercase tracking-[0.2em] text-[var(--text-muted)]">
            Forensic Event-Log Metering
          </span>
          <h2 className="mt-1 font-display text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
            Metering, Billing &amp; Audit Stream
          </h2>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            Computed strictly from{' '}
            <span className="font-mono font-semibold text-[var(--status-ok-text)]">
              RUNNING
            </span>{' '}
            start/stop intervals in <span className="font-mono">vm_events</span> (never creation time).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {persona.role === 'admin' ? (
            <select
              aria-label="Select tenant to bill"
              value={selectedTenant}
              onChange={(e) => setSelectedTenant(e.target.value)}
              data-testid="billing-tenant-select"
              className="nimbus-input rounded-full px-3.5 py-2 font-mono text-xs"
            >
              {knownTenants.map((t) => (
                <option key={t} value={t}>
                  Tenant: {t}
                </option>
              ))}
            </select>
          ) : (
            <span
              data-testid="billing-tenant-locked"
              className="rounded-full border border-[var(--status-ok)]/35 bg-[var(--status-ok-soft)] px-3.5 py-2 font-mono text-xs font-semibold text-[var(--status-ok-text)]"
            >
              Tenant: {persona.tenantId}
            </span>
          )}

          <input
            type="text"
            value={asOfInput}
            onChange={(e) => setAsOfInput(e.target.value)}
            placeholder="Optional as_of ISO-8601"
            data-testid="billing-as-of-input"
            className="nimbus-input w-52 rounded-full px-3.5 py-2 font-mono text-xs"
          />

          <motion.button
            {...BUTTON_INTERACTION}
            type="button"
            disabled={loading}
            onClick={() => {
              selfRefreshRef.current = true;
              void fetchBill();
              void onRefreshEvents();
            }}
            data-testid="billing-refresh-btn"
            className="inline-flex items-center gap-1.5 rounded-full bg-[var(--cta-bg)] px-4 py-2 text-xs font-semibold text-[var(--cta-text)] transition-opacity hover:opacity-90 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh as_of</span>
          </motion.button>
        </div>
      </div>

      {rejection && (
        <RejectionBanner
          rejection={rejection}
          onDismiss={() => setRejection(null)}
          testIdPrefix="billing-rejection"
        />
      )}

      {/* Open Typographic Invoice Summary */}
      {bill && (
        <div className="grid grid-cols-1 divide-y divide-[var(--border-subtle)] border-b border-[var(--border-subtle)] pb-6 sm:grid-cols-2 sm:divide-x sm:divide-y-0 xl:grid-cols-4">
          <div className="py-3 sm:pr-6">
            <div className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--text-muted)]">
              Total Billable Amount
            </div>
            <div
              data-testid="billing-total-inr"
              className="mt-2 font-display text-4xl font-semibold tracking-tight text-[var(--status-ok-text)] tabular-nums"
            >
              {bill.currencySymbol}
              {animatedTotalInr.toFixed(4)}
            </div>
            <div className="mt-1 font-mono text-[11px] text-[var(--text-secondary)] tabular-nums">
              as_of: {new Date(bill.asOf).toLocaleTimeString()}
            </div>
          </div>

          <div className="py-3 sm:px-6">
            <div className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--text-muted)]">
              vCPU Metering ({bill.currencySymbol}
              {bill.rates.vcpuPerHourInr}/vCPU-hr)
            </div>
            <div
              data-testid="billing-cpu-cost"
              className="mt-2 font-display text-3xl font-semibold tracking-tight text-[var(--text-primary)] tabular-nums"
            >
              {bill.currencySymbol}
              {animatedCpuInr.toFixed(4)}
            </div>
            <div className="mt-1 font-mono text-[11px] text-[var(--text-secondary)] tabular-nums">
              {bill.totalVcpuHours.toFixed(4)} vCPU-hrs
            </div>
          </div>

          <div className="py-3 sm:px-6">
            <div className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--text-muted)]">
              RAM Metering ({bill.currencySymbol}
              {bill.rates.ramGbPerHourInr}/GB-hr)
            </div>
            <div
              data-testid="billing-ram-cost"
              className="mt-2 font-display text-3xl font-semibold tracking-tight text-[var(--text-primary)] tabular-nums"
            >
              {bill.currencySymbol}
              {animatedRamInr.toFixed(4)}
            </div>
            <div className="mt-1 font-mono text-[11px] text-[var(--text-secondary)] tabular-nums">
              {bill.totalRamGbHours.toFixed(4)} GB-hrs
            </div>
          </div>

          <div className="py-3 sm:pl-6">
            <div className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--text-muted)]">
              Total Running Runtime
            </div>
            <div className="mt-2 font-display text-3xl font-semibold tracking-tight text-[var(--accent-cyan)] tabular-nums">
              {animatedTotalHours.toFixed(4)} hrs
            </div>
            <div className="mt-1 font-mono text-[11px] text-[var(--text-secondary)] tabular-nums">
              {bill.vms.length} metered VM(s)
            </div>
          </div>
        </div>
      )}

      {/* Itemized Per-VM Execution Timelines & Intervals */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
            <FileSpreadsheet className="h-4 w-4 text-[var(--accent-cyan)]" />
            <span className="font-display">Itemized VM Execution Timelines</span>
          </div>
          <div className="flex items-center gap-4 font-mono text-[11px] text-[var(--text-secondary)]">
            <span className="inline-flex items-center gap-1.5">
              <span
                className="h-2.5 w-2.5 rounded-sm"
                style={{ backgroundColor: 'var(--status-ok)' }}
              />
              RUNNING (Metered)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm border border-[var(--border-default)] bg-[var(--bg-surface-muted)]" />
              STOPPED / TERMINATED (₹0)
            </span>
          </div>
        </div>

        {!bill || bill.vms.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-[var(--border-subtle)] py-10 text-center text-sm text-[var(--text-muted)]">
            No metered RUNNING intervals recorded for tenant &ldquo;{effectiveTenant}&rdquo;.
          </div>
        ) : (
          <div className="space-y-3.5">
            {bill.vms.map((vmBill) => (
              <SpotlightVmBillRow
                key={vmBill.vmId}
                vmBill={vmBill}
                currencySymbol={bill.currencySymbol}
                billAsOf={bill.asOf}
                createdAt={vmCreatedAtMap.get(vmBill.vmId)}
              />
            ))}
          </div>
        )}
      </div>

      {/* Skiper Progressive Edge-Blurred Event Audit Stream */}
      <div className="space-y-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
            <History className="h-4 w-4 text-[var(--status-warn)]" />
            <span className="font-display">
              Chronological Event Audit Stream ({scopedEvents.length})
            </span>
          </div>
          <span className="font-mono text-[11px] text-[var(--text-muted)]">
            Scoped to {effectiveTenant}
          </span>
        </div>

        <div className="relative overflow-hidden rounded-xl border border-[var(--border-subtle)]">
          <div className="max-h-80 overflow-y-auto pb-6">
            <table
              className="w-full text-left font-mono text-xs"
              data-testid="event-log-table"
            >
              <thead className="sticky top-0 z-10 bg-[var(--bg-surface)]/95 text-[var(--text-muted)] backdrop-blur-md">
                <tr className="border-b border-[var(--border-subtle)]">
                  <th className="px-3 py-2.5 font-medium">Timestamp</th>
                  <th className="px-3 py-2.5 font-medium">Event</th>
                  <th className="px-3 py-2.5 font-medium">VM ID</th>
                  <th className="px-3 py-2.5 font-medium">Host / Route</th>
                  <th className="px-3 py-2.5 font-medium">Actor</th>
                  <th className="px-3 py-2.5 font-medium">Reason</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)] text-[var(--text-primary)]">
                {scopedEvents.length === 0 ? (
                  <tr>
                    <td
                      colSpan={6}
                      className="px-3 py-8 text-center text-[var(--text-muted)]"
                    >
                      No events recorded for this tenant yet.
                    </td>
                  </tr>
                ) : (
                  scopedEvents.map((ev) => (
                    <tr
                      key={ev.id}
                      className="transition-colors hover:bg-[var(--bg-surface-elevated)]"
                    >
                      <td className="whitespace-nowrap px-3 py-2 text-[var(--text-secondary)] tabular-nums">
                        {new Date(ev.occurredAt).toLocaleString()}
                      </td>
                      <td className="px-3 py-2">
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                            ev.eventType === 'MIGRATED'
                              ? 'bg-[var(--accent-primary-soft)] text-[var(--accent-cyan)]'
                              : ev.eventType === 'STOPPED' || ev.eventType === 'TERMINATED'
                                ? 'bg-[var(--status-warn-soft)] text-[var(--status-warn-text)]'
                                : 'bg-[var(--status-ok-soft)] text-[var(--status-ok-text)]'
                          }`}
                        >
                          {ev.eventType}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-[var(--text-secondary)]">
                        {ev.vmId.slice(0, 8)}
                      </td>
                      <td className="px-3 py-2 text-[var(--accent-cyan)]">
                        {ev.fromHostId && ev.toHostId
                          ? `${ev.fromHostId} → ${ev.toHostId}`
                          : ev.hostId}
                      </td>
                      <td className="px-3 py-2 text-[var(--text-secondary)]">{ev.actor}</td>
                      <td className="px-3 py-2 text-[var(--text-primary)]">
                        {ev.reason ?? '—'}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          {/* Progressive bottom edge fade */}
          <div
            aria-hidden="true"
            className="nimbus-edge-blur-bottom pointer-events-none absolute inset-x-0 bottom-0 h-8"
          />
        </div>
      </div>
    </div>
  );
}
