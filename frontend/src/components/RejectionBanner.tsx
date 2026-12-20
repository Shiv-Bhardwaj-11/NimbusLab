import { AlertTriangle, ShieldAlert, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import type { RejectionPayload } from '../api/client';
import { REJECTION_BANNER_VARIANTS } from '../styles/motion';

interface RejectionBannerProps {
  rejection: RejectionPayload | null;
  onDismiss?: () => void;
  testIdPrefix?: string;
}

export function RejectionBanner({
  rejection,
  onDismiss,
  testIdPrefix = 'rejection',
}: RejectionBannerProps) {
  const perHost =
    rejection && Array.isArray(rejection.details?.perHost)
      ? rejection.details.perHost
      : null;

  return (
    <AnimatePresence mode="wait">
      {rejection && (
        <motion.div
          key={`${rejection.code}:${rejection.reason}`}
          role="alert"
          aria-live="assertive"
          data-testid={`${testIdPrefix}-banner`}
          variants={REJECTION_BANNER_VARIANTS}
          initial="initial"
          animate="animate"
          exit="exit"
          className="relative overflow-hidden rounded-2xl border border-[var(--status-danger)]/45 bg-[var(--bg-surface)] p-4 text-[var(--text-primary)] backdrop-blur-xl"
          style={{ boxShadow: 'var(--shadow-elevated)' }}
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-[var(--status-danger-soft)] opacity-75"
          />
          <div className="relative z-10 flex items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-[var(--status-danger)]/40 bg-[var(--status-danger)]/15 text-[var(--status-danger-text)]">
                {rejection.status === 403 ? (
                  <ShieldAlert className="h-4 w-4" />
                ) : (
                  <AlertTriangle className="h-4 w-4" />
                )}
              </div>
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    data-testid={`${testIdPrefix}-code`}
                    className="inline-flex items-center rounded-full border border-[var(--status-danger)]/45 bg-[var(--status-danger)]/20 px-2.5 py-0.5 font-mono text-[11px] font-semibold tracking-wide text-[var(--status-danger-text)]"
                  >
                    {rejection.code}
                  </span>
                  {rejection.status > 0 && (
                    <span className="font-mono text-xs text-[var(--status-danger-text)]/80 tabular-nums">
                      HTTP {rejection.status}
                    </span>
                  )}
                  <span className="font-display text-sm font-semibold text-[var(--text-primary)]">
                    {rejection.error}
                  </span>
                </div>

                <p
                  data-testid={`${testIdPrefix}-reason`}
                  className="text-sm leading-relaxed text-[var(--text-primary)]/90"
                >
                  {rejection.reason}
                </p>

                {rejection.details?.quota && rejection.details?.currentUsed && (
                  <div className="mt-2 flex flex-wrap gap-3 rounded-xl border border-[var(--status-danger)]/30 bg-[var(--bg-surface-muted)] px-3 py-2 font-mono text-xs text-[var(--text-primary)] tabular-nums">
                    <span>
                      Used: {rejection.details.currentUsed.vcpu}/{rejection.details.quota.maxVcpu} vCPU
                    </span>
                    <span className="text-[var(--text-muted)]">·</span>
                    <span>
                      RAM: {rejection.details.currentUsed.ramGb}/{rejection.details.quota.maxRamGb} GB
                    </span>
                    {rejection.details.requested && (
                      <>
                        <span className="text-[var(--text-muted)]">·</span>
                        <span className="text-[var(--status-danger-text)]">
                          Requested: +{rejection.details.requested.vcpu} vCPU / +{rejection.details.requested.ramGb} GB
                        </span>
                      </>
                    )}
                  </div>
                )}

                {rejection.details?.maxPerHost && (
                  <div className="mt-2 rounded-xl border border-[var(--status-danger)]/30 bg-[var(--bg-surface-muted)] px-3 py-2 font-mono text-xs text-[var(--text-primary)] tabular-nums">
                    Single-host ceiling: {rejection.details.maxPerHost.virtualVcpu} virtual vCPU /{' '}
                    {rejection.details.maxPerHost.virtualRamGb} GB RAM
                  </div>
                )}

                {perHost && perHost.length > 0 && (
                  <div
                    data-testid={`${testIdPrefix}-shortfalls`}
                    className="mt-2.5 overflow-x-auto rounded-xl border border-[var(--status-danger)]/30 bg-[var(--bg-surface-muted)]"
                  >
                    <table className="w-full text-left font-mono text-xs tabular-nums">
                      <thead>
                        <tr className="border-b border-[var(--status-danger)]/20 text-[var(--status-danger-text)]">
                          <th className="px-3 py-1.5 font-medium">Host</th>
                          <th className="px-3 py-1.5 font-medium">Free vCPU</th>
                          <th className="px-3 py-1.5 font-medium">Free RAM</th>
                          <th className="px-3 py-1.5 font-medium">vCPU Shortfall</th>
                          <th className="px-3 py-1.5 font-medium">RAM Shortfall</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--status-danger)]/15">
                        {perHost.map((row) => (
                          <tr key={row.hostId} className="text-[var(--text-primary)]">
                            <td className="px-3 py-1.5 font-semibold">{row.hostId}</td>
                            <td className="px-3 py-1.5">{row.freeVcpu}</td>
                            <td className="px-3 py-1.5">{row.freeRamGb} GB</td>
                            <td className="px-3 py-1.5 text-[var(--status-danger-text)]">
                              {row.shortfallVcpu > 0 ? `-${row.shortfallVcpu}` : '0'}
                            </td>
                            <td className="px-3 py-1.5 text-[var(--status-danger-text)]">
                              {row.shortfallRamGb > 0 ? `-${row.shortfallRamGb} GB` : '0 GB'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>

            {onDismiss && (
              <button
                type="button"
                onClick={onDismiss}
                data-testid={`${testIdPrefix}-dismiss`}
                aria-label="Dismiss error banner"
                className="rounded-lg p-1.5 text-[var(--status-danger-text)] transition-colors hover:bg-[var(--status-danger)]/20"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
