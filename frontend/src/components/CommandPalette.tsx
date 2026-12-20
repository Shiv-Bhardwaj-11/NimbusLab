import {
  Activity,
  CornerDownLeft,
  Cpu,
  Grid3X3,
  Leaf,
  Lock,
  Moon,
  Plus,
  ReceiptIndianRupee,
  RefreshCw,
  Search,
  Server,
  ShieldCheck,
  Sparkles,
  Sun,
  UserCheck,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { PersonaState, PlacementPolicy } from '../api/client';
import { MODAL_CARD_VARIANTS, MODAL_OVERLAY_VARIANTS } from '../styles/motion';
import type { FlowStageId, NavTabId, ThemeMode } from './TopFlowRibbon';

interface CommandAction {
  id: string;
  label: string;
  category: string;
  keywords: string;
  icon: typeof Server;
  run: () => void;
}

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  persona: PersonaState;
  currentPolicy: PlacementPolicy;
  onSelectTab: (tab: NavTabId) => void;
  onSelectStage?: (stage: FlowStageId) => void;
  theme?: ThemeMode;
  onToggleTheme?: () => void;
  onOpenCreateVm: () => void;
  onTogglePolicy: (policy: PlacementPolicy) => void;
  onChangePersona: (persona: PersonaState) => void;
  onRunConsolidationPlan: () => void;
  onRefresh: () => void;
}

export function CommandPalette({
  open,
  onClose,
  persona,
  currentPolicy,
  onSelectTab,
  onSelectStage,
  theme = 'dark',
  onToggleTheme,
  onOpenCreateVm,
  onTogglePolicy,
  onChangePersona,
  onRunConsolidationPlan,
  onRefresh,
}: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setSelectedIndex(0);
    const id = window.setTimeout(() => inputRef.current?.focus(), 20);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(id);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onClose]);

  const actions: CommandAction[] = useMemo(() => {
    const jumpStage = (stage: FlowStageId, fallbackTab: NavTabId) => {
      if (onSelectStage) {
        onSelectStage(stage);
      } else {
        onSelectTab(fallbackTab);
      }
    };

    const list: CommandAction[] = [
      {
        id: 'create-vm',
        label: 'Launch New VM (Manual / AI Sizer)',
        category: 'Actions',
        keywords: 'create provision vm sizer launch',
        icon: Plus,
        run: () => onOpenCreateVm(),
      },
      {
        id: 'refresh-cluster',
        label: 'Sync Cluster Telemetry',
        category: 'Actions',
        keywords: 'refresh reload sync telemetry',
        icon: RefreshCw,
        run: () => onRefresh(),
      },
      // 7 Sub-View Navigation entries
      {
        id: 'nav-dashboard',
        label: 'Go to Host Cluster Observatory (3D Blades)',
        category: 'Sub-Views',
        keywords: 'hosts cluster dashboard capacity rack 3d',
        icon: Server,
        run: () => onSelectTab('dashboard'),
      },
      {
        id: 'nav-heatmap',
        label: 'Go to Host Utilization Heatmap',
        category: 'Sub-Views',
        keywords: 'heatmap matrix overcommit utilization',
        icon: Grid3X3,
        run: () => onSelectTab('heatmap'),
      },
      {
        id: 'nav-vms',
        label: 'Go to VM Fleet & Cross-Host Flight',
        category: 'Sub-Views',
        keywords: 'vms fleet stop start migrate terminate',
        icon: Cpu,
        run: () => onSelectTab('vms'),
      },
      {
        id: 'nav-autoscale',
        label: 'Go to Auto-Scaling Hysteresis',
        category: 'Sub-Views',
        keywords: 'autoscale scaling spike hysteresis',
        icon: Activity,
        run: () => onSelectTab('autoscale'),
      },
      {
        id: 'nav-consolidation',
        label: 'Go to Green Consolidation & Energy',
        category: 'Sub-Views',
        keywords: 'consolidation energy green watts co2 standby',
        icon: Leaf,
        run: () => onSelectTab('consolidation'),
      },
      {
        id: 'nav-billing',
        label: 'Go to Metering, Billing & Event Log',
        category: 'Sub-Views',
        keywords: 'billing audit invoice events inr cost',
        icon: ReceiptIndianRupee,
        run: () => onSelectTab('billing'),
      },
      {
        id: 'nav-abes',
        label: 'Go to ABES Exam-Mode & Batch Quotas',
        category: 'Sub-Views',
        keywords: 'abes exam mode quota lockdown',
        icon: Lock,
        run: () => onSelectTab('abes'),
      },
      // 4 Chapter entries
      {
        id: 'stage-workload',
        label: 'Chapter 1: Kestrel Node-Wiring Studio & Guardrails',
        category: 'Flow Chapters',
        keywords: 'stage 1 chapter workload studio sizer request guardrails',
        icon: Sparkles,
        run: () => jumpStage('workload', 'abes'),
      },
      {
        id: 'stage-observatory',
        label: 'Chapter 2: 3D Cluster Observatory & Placement',
        category: 'Flow Chapters',
        keywords: 'stage 2 chapter observatory cluster placement policy',
        icon: Server,
        run: () => jumpStage('observatory', 'dashboard'),
      },
      {
        id: 'stage-fleet',
        label: 'Chapter 3: Live Fleet, Flight & Elasticity',
        category: 'Flow Chapters',
        keywords: 'stage 3 chapter fleet migration elasticity',
        icon: Cpu,
        run: () => jumpStage('fleet', 'vms'),
      },
      {
        id: 'stage-economics',
        label: 'Chapter 4: Green Economics & Forensic Billing',
        category: 'Flow Chapters',
        keywords: 'stage 4 chapter economics green forensic',
        icon: Leaf,
        run: () => jumpStage('economics', 'consolidation'),
      },
      // Persona switchers
      {
        id: 'persona-admin',
        label: 'Switch Persona → Admin (ABES NOC)',
        category: 'Persona',
        keywords: 'admin operator noc role',
        icon: ShieldCheck,
        run: () => onChangePersona({ role: 'admin', tenantId: '' }),
      },
      {
        id: 'persona-cs3a',
        label: 'Switch Persona → Tenant cs-3a',
        category: 'Persona',
        keywords: 'tenant cs-3a os lab',
        icon: UserCheck,
        run: () => onChangePersona({ role: 'tenant', tenantId: 'cs-3a' }),
      },
      {
        id: 'persona-cs3b',
        label: 'Switch Persona → Tenant cs-3b',
        category: 'Persona',
        keywords: 'tenant cs-3b dbms lab',
        icon: UserCheck,
        run: () => onChangePersona({ role: 'tenant', tenantId: 'cs-3b' }),
      },
      {
        id: 'persona-aiml',
        label: 'Switch Persona → Tenant ai-ml-4a',
        category: 'Persona',
        keywords: 'tenant ai-ml-4a deep learning',
        icon: UserCheck,
        run: () => onChangePersona({ role: 'tenant', tenantId: 'ai-ml-4a' }),
      },
      {
        id: 'persona-exam',
        label: 'Switch Persona → Tenant exam-cell',
        category: 'Persona',
        keywords: 'tenant exam-cell practical exam',
        icon: UserCheck,
        run: () => onChangePersona({ role: 'tenant', tenantId: 'exam-cell' }),
      },
    ];

    if (onToggleTheme) {
      list.splice(2, 0, {
        id: 'toggle-theme',
        label:
          theme === 'dark'
            ? 'Switch Theme → Recent Gallery (Light)'
            : 'Switch Theme → Obsidian Void (Dark)',
        category: 'Appearance',
        keywords: 'theme dark light obsidian gallery mode',
        icon: theme === 'dark' ? Sun : Moon,
        run: () => onToggleTheme(),
      });
    }

    if (persona.role === 'admin') {
      const nextPolicy: PlacementPolicy =
        currentPolicy === 'best-fit' ? 'first-fit' : 'best-fit';
      list.splice(1, 0, {
        id: 'toggle-policy',
        label: `Switch Placement Policy → ${nextPolicy.toUpperCase()}`,
        category: 'Admin Controls',
        keywords: 'policy best-fit first-fit placement',
        icon: Server,
        run: () => onTogglePolicy(nextPolicy),
      });
      list.splice(2, 0, {
        id: 'run-consolidation-plan',
        label: 'Open & Compute Green Consolidation Plan',
        category: 'Admin Controls',
        keywords: 'consolidation energy green watts co2 standby plan',
        icon: Leaf,
        run: () => {
          onSelectTab('consolidation');
          onRunConsolidationPlan();
        },
      });
    }

    return list;
  }, [
    persona.role,
    currentPolicy,
    theme,
    onToggleTheme,
    onOpenCreateVm,
    onRefresh,
    onSelectTab,
    onSelectStage,
    onChangePersona,
    onTogglePolicy,
    onRunConsolidationPlan,
  ]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return actions;
    return actions.filter(
      (a) =>
        a.label.toLowerCase().includes(q) ||
        a.category.toLowerCase().includes(q) ||
        a.keywords.toLowerCase().includes(q),
    );
  }, [actions, query]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [query]);

  const execute = (action?: CommandAction) => {
    if (!action) return;
    onClose();
    action.run();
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
          data-testid="command-palette-overlay"
          className="fixed inset-0 z-50 flex items-start justify-center bg-black/70 px-4 pt-20 backdrop-blur-md"
        >
          <motion.div
            variants={MODAL_CARD_VARIANTS}
            initial="initial"
            animate="animate"
            exit="exit"
            onClick={(e) => e.stopPropagation()}
            data-testid="command-palette-modal"
            className="nimbus-panel-elevated w-full max-w-xl overflow-hidden rounded-2xl border border-[var(--border-default)]"
          >
            <div className="flex items-center gap-3 border-b border-[var(--border-subtle)] px-4 py-3.5">
              <Search className="h-4 w-4 text-[var(--accent-primary)]" />
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    e.preventDefault();
                    onClose();
                  } else if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    setSelectedIndex((prev) =>
                      filtered.length > 0 ? (prev + 1) % filtered.length : 0,
                    );
                  } else if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    setSelectedIndex((prev) =>
                      filtered.length > 0
                        ? (prev - 1 + filtered.length) % filtered.length
                        : 0,
                    );
                  } else if (e.key === 'Enter') {
                    e.preventDefault();
                    execute(filtered[selectedIndex]);
                  }
                }}
                placeholder="Type a view, chapter, command, or tenant persona..."
                data-testid="command-palette-input"
                className="w-full bg-transparent text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
              />
              <kbd className="rounded-md border border-[var(--border-default)] bg-[var(--bg-surface-muted)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-muted)]">
                ESC
              </kbd>
            </div>

            <div className="max-h-80 overflow-y-auto p-2">
              {filtered.length === 0 ? (
                <div className="px-4 py-8 text-center text-sm text-[var(--text-muted)]">
                  No matching commands for &ldquo;{query}&rdquo;.
                </div>
              ) : (
                filtered.map((action, idx) => {
                  const Icon = action.icon;
                  const active = idx === selectedIndex;
                  return (
                    <button
                      key={action.id}
                      type="button"
                      onMouseEnter={() => setSelectedIndex(idx)}
                      onClick={() => execute(action)}
                      data-testid={`command-item-${action.id}`}
                      className={`flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-left text-sm transition-colors ${
                        active
                          ? 'bg-[var(--accent-primary-soft)] text-[var(--text-primary)]'
                          : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-muted)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      <span className="flex items-center gap-3">
                        <Icon
                          className={`h-4 w-4 ${
                            active
                              ? 'text-[var(--accent-primary)]'
                              : 'text-[var(--text-muted)]'
                          }`}
                        />
                        <span>{action.label}</span>
                      </span>
                      <span className="flex items-center gap-2">
                        <span className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] px-2 py-0.5 text-[11px] text-[var(--text-muted)]">
                          {action.category}
                        </span>
                        {active && (
                          <CornerDownLeft className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
                        )}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
