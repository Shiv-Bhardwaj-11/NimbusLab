import {
  Activity,
  Box,
  Cpu,
  Grid3X3,
  Leaf,
  ReceiptIndianRupee,
  Server,
  Sparkles,
} from 'lucide-react';
import {
  AnimatePresence,
  motion,
  useMotionValue,
  useReducedMotion,
  useSpring,
  useTransform,
  type MotionValue,
} from 'motion/react';
import { useEffect, useRef, useState } from 'react';
import type { PersonaState } from '../api/client';
import {
  DOCK_MAGNIFY_SPRING,
  LAYOUT_IDS,
  SPRING_LAYOUT,
  SPRING_TACTILE,
} from '../styles/motion';
import type { NavTabId } from './TopFlowRibbon';

export type DockSectionId = 'hero' | NavTabId;

export interface FloatingDockProps {
  activeItem: DockSectionId;
  persona: PersonaState;
  onSelectHero: () => void;
  onSelectTab: (tab: NavTabId) => void;
}

interface DockEntry {
  id: DockSectionId;
  testId: string;
  label: string;
  shortTag: string;
  icon: typeof Server;
  adminOnly?: boolean;
}

const DOCK_ENTRIES: DockEntry[] = [
  { id: 'hero', testId: 'stage-pill-hero', label: '3D Overview', shortTag: '00', icon: Box },
  { id: 'abes', testId: 'nav-tab-abes', label: 'Wire Studio & ABES', shortTag: '01', icon: Sparkles },
  { id: 'dashboard', testId: 'nav-tab-dashboard', label: '3D Cluster Rack', shortTag: '02', icon: Server },
  { id: 'heatmap', testId: 'nav-tab-heatmap', label: '24-Slot Heatmap', shortTag: '02B', icon: Grid3X3 },
  { id: 'vms', testId: 'nav-tab-vms', label: 'Live Fleet & Flight', shortTag: '03', icon: Cpu },
  { id: 'autoscale', testId: 'nav-tab-autoscale', label: 'Auto-Scale Band', shortTag: '03B', icon: Activity },
  {
    id: 'consolidation',
    testId: 'nav-tab-consolidation',
    label: 'Green Consolidation',
    shortTag: '04',
    icon: Leaf,
    adminOnly: true,
  },
  { id: 'billing', testId: 'nav-tab-billing', label: 'Event-Log Billing', shortTag: '04B', icon: ReceiptIndianRupee },
];

interface DockIconProps {
  entry: DockEntry;
  mouseX: MotionValue<number>;
  isActive: boolean;
  isRestricted: boolean;
  reducedMotion: boolean | null;
  onClick: () => void;
}

function DockIcon({
  entry,
  mouseX,
  isActive,
  isRestricted,
  reducedMotion,
  isCompactViewport,
  onClick,
}: DockIconProps & { isCompactViewport: boolean }) {
  const ref = useRef<HTMLButtonElement>(null);
  const [hovered, setHovered] = useState(false);

  const distance = useTransform(mouseX, (val) => {
    const bounds = ref.current?.getBoundingClientRect() ?? { x: 0, width: 0 };
    return val - bounds.x - bounds.width / 2;
  });

  const sizeSync = useTransform(distance, [-135, 0, 135], [40, 58, 40]);
  const size = useSpring(sizeSync, DOCK_MAGNIFY_SPRING);
  const Icon = entry.icon;

  const fixedSize = isCompactViewport ? 34 : 42;

  return (
    <div className="relative flex flex-col items-center">
      {/* Floating Label Pill above hovered icon */}
      <AnimatePresence>
        {hovered && !isCompactViewport && (
          <motion.div
            initial={{ opacity: 0, y: 8, scale: 0.94 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 4, scale: 0.96 }}
            transition={SPRING_TACTILE}
            className="pointer-events-none absolute -top-10 z-50 whitespace-nowrap rounded-full border border-[var(--border-default)] bg-[var(--bg-surface-elevated)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-primary)] shadow-lg"
          >
            <span className="mr-1.5 font-mono text-[10px] text-[var(--accent-primary)]">
              {entry.shortTag}
            </span>
            <span>{entry.label}</span>
            {entry.adminOnly && (
              <span className="ml-1.5 font-mono text-[9px] text-[var(--status-warn-text)]">
                ADMIN
              </span>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      <motion.button
        ref={ref}
        type="button"
        onClick={onClick}
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
        data-testid={entry.testId}
        aria-label={entry.label}
        style={
          reducedMotion || isCompactViewport
            ? { width: fixedSize, height: fixedSize }
            : { width: size, height: size }
        }
        className={`relative flex aspect-square items-center justify-center rounded-full border transition-colors ${
          isActive
            ? 'border-[var(--border-strong)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]'
            : isRestricted
              ? 'border-[var(--border-subtle)] bg-[var(--bg-surface-muted)]/80 text-[var(--text-muted)] hover:border-[var(--border-default)] hover:text-[var(--text-secondary)]'
              : 'border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)]/90 text-[var(--text-secondary)] hover:border-[var(--border-default)] hover:text-[var(--text-primary)]'
        }`}
      >
        <Icon className="h-[46%] w-[46%]" />
      </motion.button>

      {/* Active Indicator Dot */}
      <div className="mt-1 h-1">
        {isActive && (
          <motion.span
            layoutId={LAYOUT_IDS.DOCK_ACTIVE_DOT}
            transition={SPRING_LAYOUT}
            className="block h-1 w-1 rounded-full bg-[var(--accent-primary)]"
          />
        )}
      </div>
    </div>
  );
}

export function FloatingDock({
  activeItem,
  persona,
  onSelectHero,
  onSelectTab,
}: FloatingDockProps) {
  const mouseX = useMotionValue(Infinity);
  const reducedMotion = useReducedMotion();
  const [isCompactViewport, setIsCompactViewport] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth < 640 : false,
  );

  useEffect(() => {
    const onResize = () => setIsCompactViewport(window.innerWidth < 640);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  return (
    <>
      {/* Skiper 41 Progressive Bottom Edge Blur Mask */}
      <div
        aria-hidden="true"
        className="nimbus-edge-blur-bottom fixed inset-x-0 bottom-0 z-30 h-24"
      />

      <div className="pointer-events-none fixed inset-x-0 bottom-2.5 z-40 flex justify-center px-2 sm:bottom-3 sm:px-3">
        <nav
          aria-label="Primary Navigation"
          onMouseMove={(e) => {
            if (!reducedMotion && !isCompactViewport) {
              mouseX.set(e.clientX);
            }
          }}
          onMouseLeave={() => mouseX.set(Infinity)}
          className="nimbus-dock-glass pointer-events-auto flex max-w-full items-end gap-1 rounded-full px-2.5 pb-1 pt-2 sm:gap-2 sm:px-4 sm:pb-1.5 sm:pt-2.5"
        >
          {DOCK_ENTRIES.map((entry, idx) => {
            const isActive = activeItem === entry.id;
            const isRestricted = Boolean(entry.adminOnly && persona.role !== 'admin');
            return (
              <div key={entry.id} className="flex items-end gap-1 sm:gap-2">
                {idx === 1 && (
                  <span
                    aria-hidden="true"
                    className="mb-3 h-4 w-px bg-[var(--border-subtle)] sm:mb-3.5 sm:h-5"
                  />
                )}
                <DockIcon
                  entry={entry}
                  mouseX={mouseX}
                  isActive={isActive}
                  isRestricted={isRestricted}
                  reducedMotion={reducedMotion}
                  isCompactViewport={isCompactViewport}
                  onClick={() => {
                    if (entry.id === 'hero') {
                      onSelectHero();
                    } else {
                      onSelectTab(entry.id);
                    }
                  }}
                />
              </div>
            );
          })}
        </nav>
      </div>
    </>
  );
}
