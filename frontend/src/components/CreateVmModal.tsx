import { Cpu, Sparkles, Terminal, Wand2, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useState } from 'react';
import {
  nimbusApi,
  normalizeRejection,
  type ClusterConfigDto,
  type PersonaState,
  type PlacementPolicy,
  type RejectionPayload,
  type SizerRecommendationDto,
  type VmDto,
} from '../api/client';
import {
  BUTTON_INTERACTION,
  EASE_SWIFT,
  MODAL_CARD_VARIANTS,
  MODAL_OVERLAY_VARIANTS,
  SPRING_LAYOUT,
} from '../styles/motion';
import { RejectionBanner } from './RejectionBanner';

interface CreateVmModalProps {
  open: boolean;
  onClose: () => void;
  config: ClusterConfigDto | null;
  persona: PersonaState;
  onCreated: (result: { vm: VmDto; placedHostId: string; policyUsed: PlacementPolicy }) => void;
}

type ModalMode = 'manual' | 'sizer';

export function CreateVmModal({
  open,
  onClose,
  config,
  persona,
  onCreated,
}: CreateVmModalProps) {
  const osImages = config?.osImages ?? [];
  const [mode, setMode] = useState<ModalMode>('manual');

  const [name, setName] = useState('');
  const [tenantId, setTenantId] = useState('cs-3a');
  const [vcpu, setVcpu] = useState('2');
  const [ramGb, setRamGb] = useState('4');
  const [osImageId, setOsImageId] = useState('');

  const [sizerPrompt, setSizerPrompt] = useState(
    'Ubuntu lab VM for 30 students running Docker containers and Python web APIs',
  );
  const [sizerResult, setSizerResult] = useState<SizerRecommendationDto | null>(null);
  const [sizerLoading, setSizerLoading] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [rejection, setRejection] = useState<RejectionPayload | null>(null);

  useEffect(() => {
    if (open) {
      setRejection(null);
      if (persona.role === 'tenant' && persona.tenantId) {
        setTenantId(persona.tenantId);
      }
      if (!osImageId && osImages.length > 0) {
        setOsImageId(osImages[0].id);
      }
    }
  }, [open, persona.role, persona.tenantId, osImages, osImageId]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  const selectedOs = osImages.find((img) => img.id === osImageId);
  const currency = config?.billing.currencySymbol ?? '₹';
  const vcpuRate = config?.billing.vcpuPerHourRate ?? 3;
  const ramRate = config?.billing.ramGbPerHourRate ?? 0.5;
  const estCostInr =
    Math.max(0, Number(vcpu) || 0) * vcpuRate + Math.max(0, Number(ramGb) || 0) * ramRate;

  const handleAnalyzeSizer = async () => {
    if (!sizerPrompt.trim()) return;
    setSizerLoading(true);
    setRejection(null);
    try {
      const rec = await nimbusApi.recommendSizer(sizerPrompt.trim());
      setSizerResult(rec);
    } catch (err) {
      setRejection(normalizeRejection(err));
    } finally {
      setSizerLoading(false);
    }
  };

  const handleApplySizer = () => {
    if (!sizerResult) return;
    setVcpu(String(sizerResult.vcpu));
    setRamGb(String(sizerResult.ramGb));
    setOsImageId(sizerResult.osImageId);
    if (!name.trim()) {
      setName('lab-sized-vm');
    }
    setMode('manual');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setRejection(null);
    setSubmitting(true);

    try {
      const resolvedTenant =
        persona.role === 'tenant' ? persona.tenantId : tenantId.trim();
      const result = await nimbusApi.createVm(persona, {
        name: name.trim(),
        tenantId: resolvedTenant,
        vcpu: Number(vcpu),
        ramGb: Number(ramGb),
        osImageId,
      });
      setName('');
      window.dispatchEvent(new CustomEvent('nimbus:cluster-synced'));
      onCreated({
        vm: result.vm,
        placedHostId: result.placedHostId,
        policyUsed: result.policyUsed,
      });
      onClose();
    } catch (err) {
      setRejection(normalizeRejection(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          variants={MODAL_OVERLAY_VARIANTS}
          initial="initial"
          animate="animate"
          exit="exit"
          onClick={onClose}
          data-testid="create-vm-overlay"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 backdrop-blur-md"
          style={{ backgroundColor: 'rgba(0, 0, 0, 0.72)' }}
        >
          <motion.div
            layout
            variants={MODAL_CARD_VARIANTS}
            initial="initial"
            animate="animate"
            exit="exit"
            onClick={(e) => e.stopPropagation()}
            data-testid="create-vm-modal"
            className="nimbus-panel-glass max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-3xl p-6 sm:p-7"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-default)',
            }}
          >
            {/* Header */}
            <div
              className="flex items-start justify-between gap-4 border-b pb-4"
              style={{ borderColor: 'var(--border-subtle)' }}
            >
              <div>
                <div className="flex items-center gap-2">
                  <span
                    className="h-2 w-2 rounded-full"
                    style={{ backgroundColor: 'var(--accent-cyan)' }}
                  />
                  <span
                    className="font-mono text-[11px] font-medium uppercase tracking-widest"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    Quick Provisioning Dispatch
                  </span>
                </div>
                <h2
                  className="mt-1 font-display text-xl font-bold tracking-tight"
                  style={{ color: 'var(--text-primary)' }}
                >
                  Provision Virtual Machine
                </h2>
                <p className="mt-0.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
                  Policy:{' '}
                  <span
                    className="font-mono font-semibold uppercase"
                    style={{ color: 'var(--accent-cyan)' }}
                  >
                    {config?.placementPolicy ?? 'best-fit'}
                  </span>{' '}
                  · Ceiling: {config?.cluster.virtualVcpuPerHost ?? 24} vCPU /{' '}
                  {config?.cluster.virtualRamGbPerHost ?? 32} GB RAM
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close modal"
                data-testid="create-vm-close"
                className="rounded-full border p-2 transition-opacity hover:opacity-80"
                style={{
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-secondary)',
                  backgroundColor: 'var(--bg-surface-muted)',
                }}
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Kinetic Pill Switcher */}
            <div
              className="nimbus-well mt-4 inline-flex rounded-full p-1"
              role="tablist"
              aria-label="VM specification mode"
            >
              {(
                [
                  { id: 'manual', label: 'Manual Spec', icon: Terminal },
                  { id: 'sizer', label: 'AI Lab Workload Sizer', icon: Wand2 },
                ] as const
              ).map((tab) => {
                const Icon = tab.icon;
                const active = mode === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setMode(tab.id)}
                    data-testid={`create-mode-${tab.id}`}
                    className="relative flex items-center gap-2 rounded-full px-4 py-1.5 text-xs font-semibold transition-colors"
                    style={{
                      color: active ? 'var(--cta-text)' : 'var(--text-secondary)',
                    }}
                  >
                    {active && (
                      <motion.div
                        layoutId="create-mode-pill"
                        transition={SPRING_LAYOUT}
                        className="absolute inset-0 rounded-full"
                        style={{ backgroundColor: 'var(--cta-bg)' }}
                      />
                    )}
                    <Icon className="relative z-10 h-3.5 w-3.5" />
                    <span className="relative z-10">{tab.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Persistent Inline Rejection Banner */}
            {rejection && (
              <div className="mt-4">
                <RejectionBanner
                  rejection={rejection}
                  onDismiss={() => setRejection(null)}
                  testIdPrefix="create-vm-rejection"
                />
              </div>
            )}

            <AnimatePresence mode="wait">
              {mode === 'sizer' ? (
                <motion.div
                  key="sizer-pane"
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0, transition: { duration: 0.2, ease: EASE_SWIFT } }}
                  exit={{ opacity: 0, y: -4, transition: { duration: 0.14 } }}
                  className="mt-5 space-y-4"
                >
                  <div
                    className="rounded-2xl border p-4"
                    style={{
                      borderColor: 'var(--border-default)',
                      backgroundColor: 'var(--bg-surface-muted)',
                    }}
                  >
                    <div
                      className="flex items-center gap-2 text-xs font-semibold"
                      style={{ color: 'var(--accent-cyan)' }}
                    >
                      <Sparkles className="h-4 w-4" />
                      <span>Card-Free Plain-English Lab Workload Sizer</span>
                    </div>
                    <p className="mt-1 text-xs" style={{ color: 'var(--text-secondary)' }}>
                      Describe your ABES lab course, student concurrency, or runtime stack. The deterministic recommender maps it to optimal vCPU, RAM, and OS image.
                    </p>
                    <textarea
                      rows={3}
                      value={sizerPrompt}
                      onChange={(e) => setSizerPrompt(e.target.value)}
                      data-testid="sizer-prompt-input"
                      placeholder="e.g., Windows Server for .NET lab or Alpine micro VM for REST APIs..."
                      className="nimbus-input mt-3 w-full rounded-xl px-3.5 py-2.5 text-sm"
                    />
                    <div className="mt-3 flex justify-end">
                      <motion.button
                        {...BUTTON_INTERACTION}
                        type="button"
                        disabled={sizerLoading}
                        onClick={handleAnalyzeSizer}
                        data-testid="sizer-analyze-btn"
                        className="inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs font-semibold transition-opacity disabled:opacity-50"
                        style={{
                          backgroundColor: 'var(--cta-bg)',
                          color: 'var(--cta-text)',
                        }}
                      >
                        <Wand2 className="h-3.5 w-3.5" />
                        <span>{sizerLoading ? 'Sizing...' : 'Recommend VM Spec'}</span>
                      </motion.button>
                    </div>
                  </div>

                  {sizerResult && (
                    <motion.div
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0, transition: { duration: 0.2, ease: EASE_SWIFT } }}
                      data-testid="sizer-recommendation-card"
                      className="space-y-3 rounded-2xl border p-4"
                      style={{
                        borderColor: 'var(--status-ok)',
                        backgroundColor: 'var(--status-ok-soft)',
                      }}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span
                          className="font-mono text-xs font-semibold uppercase tracking-wider"
                          style={{ color: 'var(--status-ok-text)' }}
                        >
                          Recommended Configuration
                        </span>
                        <span
                          className="rounded-full px-2.5 py-0.5 font-mono text-[11px] font-semibold"
                          style={{
                            backgroundColor: 'var(--bg-surface)',
                            color: 'var(--status-ok-text)',
                          }}
                        >
                          Confidence: {String(sizerResult.confidence)}
                        </span>
                      </div>
                      <div className="grid grid-cols-3 gap-2 font-mono text-sm tabular-nums">
                        <div className="nimbus-panel rounded-xl p-2.5">
                          <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                            vCPU
                          </div>
                          <div className="font-bold" style={{ color: 'var(--text-primary)' }}>
                            {sizerResult.vcpu}
                          </div>
                        </div>
                        <div className="nimbus-panel rounded-xl p-2.5">
                          <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                            RAM
                          </div>
                          <div className="font-bold" style={{ color: 'var(--text-primary)' }}>
                            {sizerResult.ramGb} GB
                          </div>
                        </div>
                        <div className="nimbus-panel rounded-xl p-2.5">
                          <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                            OS Image
                          </div>
                          <div
                            className="truncate font-bold"
                            style={{ color: 'var(--accent-cyan)' }}
                          >
                            {sizerResult.osImageId}
                          </div>
                        </div>
                      </div>
                      <p className="text-xs leading-relaxed" style={{ color: 'var(--text-primary)' }}>
                        {sizerResult.rationale}
                      </p>
                      {Array.isArray(sizerResult.warnings) &&
                        sizerResult.warnings.length > 0 && (
                          <div
                            className="rounded-xl border px-3 py-2 text-xs"
                            style={{
                              borderColor: 'var(--status-warn)',
                              backgroundColor: 'var(--status-warn-soft)',
                              color: 'var(--status-warn-text)',
                            }}
                          >
                            {sizerResult.warnings.join(' ')}
                          </div>
                        )}
                      <motion.button
                        {...BUTTON_INTERACTION}
                        type="button"
                        onClick={handleApplySizer}
                        data-testid="sizer-apply-btn"
                        className="w-full rounded-full px-4 py-2 text-xs font-bold transition-opacity"
                        style={{
                          backgroundColor: 'var(--status-ok)',
                          color: '#050507',
                        }}
                      >
                        Apply Recommended Spec to Form
                      </motion.button>
                    </motion.div>
                  )}
                </motion.div>
              ) : (
                <motion.form
                  key="manual-pane"
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0, transition: { duration: 0.2, ease: EASE_SWIFT } }}
                  exit={{ opacity: 0, y: -4, transition: { duration: 0.14 } }}
                  onSubmit={handleSubmit}
                  data-testid="create-vm-form"
                  className="mt-5 space-y-4"
                >
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div>
                      <label
                        htmlFor="create-vm-name"
                        className="mb-1.5 block font-mono text-[11px] font-medium uppercase tracking-wider"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        VM Name
                      </label>
                      <input
                        id="create-vm-name"
                        type="text"
                        required
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder="e.g., os-lab-node-01"
                        data-testid="create-vm-name"
                        className="nimbus-input w-full rounded-xl px-3.5 py-2 text-sm"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="create-vm-tenant"
                        className="mb-1.5 block font-mono text-[11px] font-medium uppercase tracking-wider"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        Tenant / Lab Batch
                      </label>
                      <input
                        id="create-vm-tenant"
                        type="text"
                        required
                        disabled={persona.role === 'tenant'}
                        value={persona.role === 'tenant' ? persona.tenantId : tenantId}
                        onChange={(e) => setTenantId(e.target.value)}
                        placeholder="cs-3a"
                        data-testid="create-vm-tenant"
                        className="nimbus-input w-full rounded-xl px-3.5 py-2 font-mono text-sm disabled:cursor-not-allowed disabled:opacity-65"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="create-vm-vcpu"
                        className="mb-1.5 block font-mono text-[11px] font-medium uppercase tracking-wider"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        vCPU Cores
                      </label>
                      <input
                        id="create-vm-vcpu"
                        type="number"
                        min={1}
                        step={1}
                        required
                        value={vcpu}
                        onChange={(e) => setVcpu(e.target.value)}
                        data-testid="create-vm-vcpu"
                        className="nimbus-input w-full rounded-xl px-3.5 py-2 font-mono text-sm tabular-nums"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="create-vm-ram"
                        className="mb-1.5 block font-mono text-[11px] font-medium uppercase tracking-wider"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        Memory (RAM GB)
                      </label>
                      <input
                        id="create-vm-ram"
                        type="number"
                        min={1}
                        step={1}
                        required
                        value={ramGb}
                        onChange={(e) => setRamGb(e.target.value)}
                        data-testid="create-vm-ram"
                        className="nimbus-input w-full rounded-xl px-3.5 py-2 font-mono text-sm tabular-nums"
                      />
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="create-vm-os"
                      className="mb-1.5 block font-mono text-[11px] font-medium uppercase tracking-wider"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      OS Image Catalogue ({osImages.length} images)
                    </label>
                    <select
                      id="create-vm-os"
                      value={osImageId}
                      onChange={(e) => setOsImageId(e.target.value)}
                      data-testid="create-vm-os"
                      className="nimbus-input w-full rounded-xl px-3.5 py-2.5 text-sm"
                    >
                      {osImages.map((img) => (
                        <option key={img.id} value={img.id}>
                          {img.name} ({img.id}) — min {img.minVcpu} vCPU / {img.minRamGb} GB RAM
                        </option>
                      ))}
                    </select>
                    {selectedOs && (
                      <p className="mt-1.5 text-xs" style={{ color: 'var(--text-muted)' }}>
                        {selectedOs.description}
                      </p>
                    )}
                  </div>

                  <div
                    className="flex flex-wrap items-center justify-between gap-3 border-t pt-4"
                    style={{ borderColor: 'var(--border-subtle)' }}
                  >
                    <span
                      className="font-mono text-xs tabular-nums"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      Est. Burn:{' '}
                      <strong style={{ color: 'var(--status-ok-text)' }}>
                        {currency}
                        {estCostInr.toFixed(2)}/hr
                      </strong>
                    </span>

                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={onClose}
                        className="rounded-full border px-4 py-2 text-xs font-semibold transition-opacity hover:opacity-80"
                        style={{
                          borderColor: 'var(--border-default)',
                          color: 'var(--text-primary)',
                        }}
                      >
                        Cancel
                      </button>
                      <motion.button
                        {...BUTTON_INTERACTION}
                        type="submit"
                        disabled={submitting}
                        data-testid="create-vm-submit"
                        className="inline-flex items-center gap-2 rounded-full px-5 py-2 text-xs font-bold transition-opacity disabled:opacity-50"
                        style={{
                          backgroundColor: 'var(--cta-bg)',
                          color: 'var(--cta-text)',
                        }}
                      >
                        <Cpu className="h-4 w-4" />
                        <span>{submitting ? 'Placing VM...' : 'Deploy VM'}</span>
                      </motion.button>
                    </div>
                  </div>
                </motion.form>
              )}
            </AnimatePresence>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
