import {
  animate,
  useMotionValue,
  useReducedMotion,
  useSpring,
  type MotionValue,
  type Transition,
  type Variants,
} from 'motion/react';
import { useCallback, useEffect, useRef, useState, type MouseEvent, type RefObject } from 'react';

/* ==========================================================================
   1. Easing Curves & Spring Physics
   ========================================================================== */

export const EASE_SWIFT: [number, number, number, number] = [0.16, 1, 0.3, 1];
export const EASE_TELEMETRY: [number, number, number, number] = [0.22, 1, 0.36, 1];

export const SPRING_TACTILE: Transition = {
  type: 'spring',
  stiffness: 420,
  damping: 32,
  mass: 0.8,
};

export const SPRING_LAYOUT: Transition = {
  type: 'spring',
  stiffness: 320,
  damping: 30,
};

/** Smooth cross-host VM flight & consolidation packing spring */
export const SPRING_FLIGHT: Transition = {
  type: 'spring',
  stiffness: 260,
  damping: 26,
  mass: 0.9,
};

/** Fluid telemetry meter, gauge fill & hysteresis indicator spring */
export const SPRING_GAUGE: Transition = {
  type: 'spring',
  stiffness: 180,
  damping: 24,
  mass: 1,
};

/** Skiper Dynamic Island morphing pill spring */
export const ISLAND_MORPH_SPRING: Transition = {
  type: 'spring',
  stiffness: 380,
  damping: 30,
  mass: 0.85,
};

/** Aceternity FloatingDock cursor-proximity magnification physics */
export const DOCK_MAGNIFY_SPRING = {
  mass: 0.1,
  stiffness: 150,
  damping: 12,
} as const;

/** 3D perspective hover tilt spring */
export const CARD_3D_TILT_SPRING = {
  stiffness: 260,
  damping: 24,
  mass: 0.6,
} as const;

/** Skiper horizontal expanding host accordion slice transition */
export const ACCORDION_SLICE_TRANSITION: Transition = {
  type: 'spring',
  stiffness: 280,
  damping: 28,
};

/* ==========================================================================
   2. Shared Layout IDs (Centralized to prevent cross-builder collisions)
   ========================================================================== */

export const LAYOUT_IDS = {
  FLOW_STAGE_PILL: 'nimbus-flow-stage-pill',
  POLICY_ACTIVE_PILL: 'policy-active-pill',
  PERSONA_PILL: 'nimbus-persona-pill',
  STAGE1_MODE_PILL: 'stage1-mode-pill',
  STAGE2_LENS_PILL: 'stage2-lens-pill',
  STAGE3_SECTION_PILL: 'stage3-section-pill',
  STAGE4_SECTION_PILL: 'stage4-section-pill',
  ISLAND_PILL: 'nimbus-island-pill',
  DOCK_ACTIVE_DOT: 'nimbus-dock-active-dot',
  HOST_ACCORDION_SLICE: 'nimbus-host-slice',
  HERO_TAB_PILL: 'nimbus-hero-tab-pill',
} as const;

export function vmFlightLayoutId(vmId: string): string {
  return `vm-flight-${vmId}`;
}

export function consolidationVmLayoutId(vmId: string): string {
  return `consolidation-vm-${vmId}`;
}

/* ==========================================================================
   3. Blur Reveal, Kinetic Typography & Flow Transitions
   ========================================================================== */

/**
 * Skiper / Spline cinematic blur-to-sharp entrance.
 * Under <MotionConfig reducedMotion="user">, opacity/blur resolve safely.
 */
export const BLUR_REVEAL_VARIANTS: Variants = {
  initial: { opacity: 0, y: 14, filter: 'blur(12px)' },
  animate: {
    opacity: 1,
    y: 0,
    filter: 'blur(0px)',
    transition: { duration: 0.42, ease: EASE_SWIFT },
  },
  exit: {
    opacity: 0,
    y: -8,
    filter: 'blur(6px)',
    transition: { duration: 0.2, ease: EASE_TELEMETRY },
  },
};

export function getBlurRevealVariants(reducedMotion: boolean | null): Variants {
  if (reducedMotion) {
    return {
      initial: { opacity: 1, y: 0, filter: 'blur(0px)' },
      animate: { opacity: 1, y: 0, filter: 'blur(0px)' },
      exit: { opacity: 1, y: 0, filter: 'blur(0px)' },
    };
  }
  return BLUR_REVEAL_VARIANTS;
}

/**
 * Skiper 58 kinetic character roll (center-out or sequential)
 */
export const KINETIC_CHAR_STAGGER = {
  container: {
    initial: {},
    animate: {
      transition: {
        staggerChildren: 0.024,
        delayChildren: 0.04,
      },
    },
  } satisfies Variants,
  char: {
    initial: { y: '105%', opacity: 0 },
    animate: {
      y: '0%',
      opacity: 1,
      transition: { duration: 0.36, ease: EASE_SWIFT },
    },
  } satisfies Variants,
  getCenterOutDelay(index: number, total: number, stepSec = 0.026): number {
    const center = (total - 1) / 2;
    return Math.abs(index - center) * stepSec;
  },
};

/**
 * Directional transition for stage or lens switching.
 */
export const STAGE_DIRECTION_VARIANTS: Variants = {
  initial: (direction: number = 1) => ({
    opacity: 0,
    x: direction === 0 ? 0 : direction > 0 ? 32 : -32,
    y: direction === 0 ? 8 : 0,
    scale: 0.992,
  }),
  animate: {
    opacity: 1,
    x: 0,
    y: 0,
    scale: 1,
    transition: {
      duration: 0.28,
      ease: EASE_SWIFT,
    },
  },
  exit: (direction: number = 1) => ({
    opacity: 0,
    x: direction === 0 ? 0 : direction > 0 ? -24 : 24,
    y: direction === 0 ? -6 : 0,
    scale: 0.995,
    transition: {
      duration: 0.18,
      ease: EASE_TELEMETRY,
    },
  }),
};

/** Legacy/generic view transition preserved for compatibility */
export const VIEW_TRANSITION: Variants = {
  initial: { opacity: 0, y: 8 },
  animate: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.24, ease: EASE_SWIFT },
  },
  exit: {
    opacity: 0,
    y: -6,
    transition: { duration: 0.16, ease: EASE_SWIFT },
  },
};

/* ==========================================================================
   4. Stagger & Card Entrances
   ========================================================================== */

export const STAGGER_CONTAINER: Variants = {
  hidden: { opacity: 0 },
  visible: {
    opacity: 1,
    transition: {
      staggerChildren: 0.045,
      delayChildren: 0.02,
    },
  },
};

export const STAGGER_ITEM: Variants = {
  hidden: { opacity: 0, y: 10 },
  visible: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.24, ease: EASE_SWIFT },
  },
};

export const STAGE_STAGGER: Variants = {
  hidden: { opacity: 0 },
  visible: {
    opacity: 1,
    transition: {
      staggerChildren: 0.055,
      delayChildren: 0.04,
    },
  },
};

export const TELEMETRY_CARD_VARIANTS: Variants = {
  hidden: { opacity: 0, y: 12, scale: 0.985 },
  visible: {
    opacity: 1,
    y: 0,
    scale: 1,
    transition: { duration: 0.26, ease: EASE_SWIFT },
  },
};

export const CARD_INTERACTION = {
  whileHover: { y: -2, transition: SPRING_TACTILE },
  whileTap: { scale: 0.988, transition: SPRING_TACTILE },
} as const;

export const BUTTON_INTERACTION = {
  whileHover: { y: -1, transition: SPRING_TACTILE },
  whileTap: { scale: 0.97, transition: SPRING_TACTILE },
} as const;

/* ==========================================================================
   5. SVG Path-Draw, Connector Beams & Placement Scan Choreography
   ========================================================================== */

export const SVG_PATH_DRAW: Variants = {
  hidden: { pathLength: 0, opacity: 0.25 },
  visible: {
    pathLength: 1,
    opacity: 1,
    transition: {
      pathLength: { duration: 0.65, ease: EASE_SWIFT },
      opacity: { duration: 0.2 },
    },
  },
};

/** Stage 2 Best-Fit / First-Fit host blade scan states */
export const PLACEMENT_SCAN_VARIANTS: Variants = {
  idle: {
    borderColor: 'var(--border-subtle)',
    boxShadow: 'var(--shadow-card)',
    scale: 1,
  },
  scanning: {
    borderColor: 'var(--accent-primary)',
    boxShadow: 'var(--shadow-glow)',
    scale: 1.01,
    transition: { duration: 0.2, ease: EASE_SWIFT },
  },
  selected: {
    borderColor: 'var(--status-ok)',
    boxShadow: '0 0 28px -6px rgba(16, 185, 129, 0.38)',
    scale: 1.012,
    transition: SPRING_TACTILE,
  },
  rejected: {
    borderColor: 'var(--status-danger)',
    scale: 0.995,
    transition: { duration: 0.18, ease: EASE_SWIFT },
  },
};

export const CLUSTER_PULSE_TRANSITION: Transition = {
  duration: 2.2,
  repeat: Infinity,
  repeatType: 'reverse',
  ease: 'easeInOut',
};

/* ==========================================================================
   6. Rejection Shake, Notices & Modal Choreography
   ========================================================================== */

export const REJECTION_SHAKE = {
  x: [0, -6, 6, -4, 4, 0],
  transition: { duration: 0.3, ease: 'easeInOut' as const },
};

export const REJECTION_BANNER_VARIANTS: Variants = {
  initial: { opacity: 0, y: -6, x: 0 },
  animate: {
    opacity: 1,
    y: 0,
    ...REJECTION_SHAKE,
  },
  exit: {
    opacity: 0,
    y: -6,
    transition: { duration: 0.16, ease: EASE_SWIFT },
  },
};

export const NOTICE_BANNER_VARIANTS: Variants = {
  initial: { opacity: 0, y: -6, scale: 0.99 },
  animate: {
    opacity: 1,
    y: 0,
    scale: 1,
    transition: { duration: 0.22, ease: EASE_SWIFT },
  },
  exit: {
    opacity: 0,
    y: -4,
    transition: { duration: 0.14, ease: EASE_SWIFT },
  },
};

export const MODAL_OVERLAY_VARIANTS: Variants = {
  initial: { opacity: 0 },
  animate: { opacity: 1, transition: { duration: 0.18, ease: EASE_SWIFT } },
  exit: { opacity: 0, transition: { duration: 0.14, ease: EASE_SWIFT } },
};

export const MODAL_CARD_VARIANTS: Variants = {
  initial: { opacity: 0, scale: 0.96, y: 8 },
  animate: { opacity: 1, scale: 1, y: 0, transition: SPRING_TACTILE },
  exit: { opacity: 0, scale: 0.97, y: 6, transition: { duration: 0.14, ease: EASE_SWIFT } },
};

/* ==========================================================================
   7. Interactive Pointer Spotlight & 3D Tilt Helper + Rolling Number Hook
   ========================================================================== */

export interface SpotlightPointerResult<T extends HTMLElement = HTMLDivElement> {
  ref: RefObject<T | null>;
  rotateX: MotionValue<number>;
  rotateY: MotionValue<number>;
  handleMouseMove: (event: MouseEvent<T>) => void;
  handleMouseLeave: () => void;
}

/**
 * Updates CSS custom properties `--mouse-x` / `--mouse-y` directly on the element
 * for `.nimbus-spotlight-card` without triggering React re-renders, while driving
 * smooth 3D perspective `rotateX` / `rotateY` springs (disabled under reduced motion).
 */
export function useSpotlightPointer<T extends HTMLElement = HTMLDivElement>(
  options: { maxTiltDeg?: number } = {},
): SpotlightPointerResult<T> {
  const { maxTiltDeg = 5 } = options;
  const ref = useRef<T | null>(null);
  const shouldReduceMotion = useReducedMotion();

  const rawRotateX = useMotionValue(0);
  const rawRotateY = useMotionValue(0);
  const rotateX = useSpring(rawRotateX, CARD_3D_TILT_SPRING);
  const rotateY = useSpring(rawRotateY, CARD_3D_TILT_SPRING);

  const handleMouseMove = useCallback(
    (event: MouseEvent<T>) => {
      const el = ref.current ?? event.currentTarget;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      const x = event.clientX - rect.left;
      const y = event.clientY - rect.top;
      el.style.setProperty('--mouse-x', `${x}px`);
      el.style.setProperty('--mouse-y', `${y}px`);

      if (shouldReduceMotion) {
        rawRotateX.set(0);
        rawRotateY.set(0);
        return;
      }

      const normX = (x / rect.width) * 2 - 1;
      const normY = (y / rect.height) * 2 - 1;
      rawRotateX.set(-normY * maxTiltDeg);
      rawRotateY.set(normX * maxTiltDeg);
    },
    [maxTiltDeg, rawRotateX, rawRotateY, shouldReduceMotion],
  );

  const handleMouseLeave = useCallback(() => {
    rawRotateX.set(0);
    rawRotateY.set(0);
  }, [rawRotateX, rawRotateY]);

  return {
    ref,
    rotateX,
    rotateY,
    handleMouseMove,
    handleMouseLeave,
  };
}

export function useRollingNumber(
  target: number,
  options: { duration?: number; decimals?: number } = {},
): number {
  const { duration = 0.45, decimals = 0 } = options;
  const shouldReduceMotion = useReducedMotion();
  const motionVal = useMotionValue(target);
  const [display, setDisplay] = useState<number>(() => Number(target.toFixed(decimals)));

  useEffect(() => {
    if (shouldReduceMotion) {
      motionVal.set(target);
      setDisplay(Number(target.toFixed(decimals)));
      return;
    }

    const controls = animate(motionVal, target, {
      duration,
      ease: EASE_SWIFT,
      onUpdate: (latest) => {
        setDisplay(Number(latest.toFixed(decimals)));
      },
    });

    return () => controls.stop();
  }, [target, duration, decimals, shouldReduceMotion, motionVal]);

  return display;
}
