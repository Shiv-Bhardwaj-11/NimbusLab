import { ArrowRight, Box, Cpu, Layers, ShieldCheck } from 'lucide-react';
import { motion, useReducedMotion } from 'motion/react';
import { useEffect, useRef, useState } from 'react';
import type { HostDto, PlacementPolicy } from '../api/client';
import {
  BUTTON_INTERACTION,
  KINETIC_CHAR_STAGGER,
  SPRING_GAUGE,
  getBlurRevealVariants,
  useSpotlightPointer,
} from '../styles/motion';
import type { ThemeMode } from './TopFlowRibbon';

export interface HeroCluster3DProps {
  hosts: HostDto[];
  activePolicy: PlacementPolicy;
  theme: ThemeMode;
  onWireWorkload: () => void;
  onInspectCluster: () => void;
  onOpenGuardrails: () => void;
}

const EYEBROW_TEXT = 'ABES IAAS CONTROL PLANE · LIVE 4-HOST TELEMETRY';
const FALLBACK_HOSTS = ['host-01', 'host-02', 'host-03', 'host-04'];

export function HeroCluster3D({
  hosts,
  activePolicy,
  theme,
  onWireWorkload,
  onInspectCluster,
  onOpenGuardrails,
}: HeroCluster3DProps) {
  const shouldReduceMotion = useReducedMotion();
  const blurReveal = getBlurRevealVariants(shouldReduceMotion);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const pointerOffsetRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const [hoveredHostId, setHoveredHostId] = useState<string | null>(null);

  const stageSpotlight = useSpotlightPointer<HTMLDivElement>({ maxTiltDeg: 6 });

  const totalVcpu = hosts.reduce((s, h) => s + h.virtualVcpu, 0) || 96;
  const totalRam = hosts.reduce((s, h) => s + h.virtualRamGb, 0) || 128;
  const usedVcpu = hosts.reduce((s, h) => s + h.usedVcpu, 0);
  const runningVms = hosts.reduce((s, h) => s + h.runningVmCount, 0);

  // Interactive 3D Dotted Cluster Topology Canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let angleY = 0.45;
    let angleX = 0.22;

    // Precompute Fibonacci sphere points + 4 orbital host anchor nodes
    const spherePoints: Array<{ x: number; y: number; z: number; accent: boolean }> = [];
    const totalPts = 140;
    const goldenAngle = Math.PI * (3 - Math.sqrt(5));
    for (let i = 0; i < totalPts; i++) {
      const y = 1 - (i / (totalPts - 1)) * 2;
      const radiusAtY = Math.sqrt(Math.max(0, 1 - y * y));
      const theta = goldenAngle * i;
      spherePoints.push({
        x: Math.cos(theta) * radiusAtY,
        y,
        z: Math.sin(theta) * radiusAtY,
        accent: i % 11 === 0,
      });
    }

    const hostNodes = [
      { id: 'host-01', x: 1.08, y: -0.38, z: 0.3 },
      { id: 'host-02', x: -1.06, y: -0.22, z: 0.45 },
      { id: 'host-03', x: 0.82, y: 0.46, z: -0.58 },
      { id: 'host-04', x: -0.88, y: 0.42, z: -0.48 },
    ];

    const renderFrame = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      if (width <= 0 || height <= 0) return;

      if (canvas.width !== Math.floor(width * dpr) || canvas.height !== Math.floor(height * dpr)) {
        canvas.width = Math.floor(width * dpr);
        canvas.height = Math.floor(height * dpr);
      }

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, width, height);

      const cx = width * 0.5;
      const cy = height * 0.43;
      const radius = Math.min(width, height) * 0.27;
      const isDark = theme === 'dark';

      const targetTiltX = 0.22 + pointerOffsetRef.current.y * 0.35;
      const targetTiltY = pointerOffsetRef.current.x * 0.55;
      angleX += (targetTiltX - angleX) * 0.08;
      if (!shouldReduceMotion) {
        angleY += 0.0032;
      }
      const rotY = angleY + targetTiltY;

      const cosY = Math.cos(rotY);
      const sinY = Math.sin(rotY);
      const cosX = Math.cos(angleX);
      const sinX = Math.sin(angleX);

      const project = (px: number, py: number, pz: number) => {
        const x1 = px * cosY - pz * sinY;
        const z1 = pz * cosY + px * sinY;
        const y2 = py * cosX - z1 * sinX;
        const z2 = z1 * cosX + py * sinX;
        const fov = 3.2;
        const scale = fov / (fov + z2 + 1.2);
        return {
          sx: cx + x1 * radius * scale * 1.45,
          sy: cy + y2 * radius * scale * 1.45,
          depth: z2,
          scale,
        };
      };

      // Draw faint orbital ellipse rings
      ctx.strokeStyle = isDark ? 'rgba(255, 255, 255, 0.07)' : 'rgba(9, 9, 11, 0.08)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.ellipse(cx, cy, radius * 1.25, radius * 0.42, -0.18, 0, Math.PI * 2);
      ctx.stroke();

      ctx.beginPath();
      ctx.ellipse(cx, cy, radius * 1.05, radius * 0.36, 0.35, 0, Math.PI * 2);
      ctx.stroke();

      // Draw sphere dots sorted back-to-front
      const projected = spherePoints.map((pt) => ({
        ...project(pt.x, pt.y, pt.z),
        accent: pt.accent,
      }));
      projected.sort((a, b) => b.depth - a.depth);

      for (const p of projected) {
        const alpha = Math.max(0.14, Math.min(0.92, (1.1 - p.depth) * 0.52));
        if (p.accent) {
          ctx.fillStyle = isDark
            ? `rgba(56, 189, 248, ${alpha})`
            : `rgba(37, 99, 235, ${alpha})`;
        } else {
          ctx.fillStyle = isDark
            ? `rgba(250, 250, 250, ${alpha * 0.65})`
            : `rgba(9, 9, 11, ${alpha * 0.45})`;
        }
        const dotR = (p.accent ? 2.1 : 1.35) * p.scale;
        ctx.beginPath();
        ctx.arc(p.sx, p.sy, dotR, 0, Math.PI * 2);
        ctx.fill();
      }

      // Draw 4 orbital host anchor nodes connected to core
      const projectedHosts = hostNodes.map((hn) => ({
        id: hn.id,
        ...project(hn.x, hn.y, hn.z),
      }));

      for (const hn of projectedHosts) {
        ctx.strokeStyle = isDark
          ? 'rgba(59, 130, 246, 0.32)'
          : 'rgba(37, 99, 235, 0.28)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(hn.sx, hn.sy);
        ctx.stroke();

        ctx.fillStyle = isDark ? '#38bdf8' : '#2563eb';
        ctx.beginPath();
        ctx.arc(hn.sx, hn.sy, 3.2, 0, Math.PI * 2);
        ctx.fill();

        ctx.font = '500 10px "JetBrains Mono", monospace';
        ctx.fillStyle = isDark ? 'rgba(250, 250, 250, 0.72)' : 'rgba(9, 9, 11, 0.72)';
        ctx.fillText(hn.id, hn.sx + 7, hn.sy + 3);
      }

      ctx.restore();
    };

    const tick = () => {
      renderFrame();
      if (!shouldReduceMotion) {
        rafId = window.requestAnimationFrame(tick);
      }
    };

    tick();
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [theme, shouldReduceMotion]);

  const displayHosts =
    hosts.length > 0
      ? hosts
      : FALLBACK_HOSTS.map((hostId) => ({
          id: hostId,
          hostId,
          name: hostId,
          sortOrder: 0,
          physicalCores: 16,
          physicalRamGb: 32,
          virtualVcpu: 24,
          virtualRamGb: 32,
          usedVcpu: 0,
          freeVcpu: 24,
          usedRamGb: 0,
          freeRamGb: 32,
          runningVmCount: 0,
          stoppedVmCount: 0,
          cpuUtilizationPct: 0,
          ramUtilizationPct: 0,
          vms: [],
        }));

  return (
    <section
      id="hero-stage"
      className="relative overflow-hidden border-b border-[var(--border-subtle)] bg-[var(--bg-void)] pb-14 pt-48 sm:pt-36 xl:pt-28"
    >
      {/* Dot Matrix + Radial Vignette Mask */}
      <div
        aria-hidden="true"
        className="nimbus-dot-grid nimbus-hero-vignette pointer-events-none absolute inset-0"
      />

      <div className="relative z-10 mx-auto max-w-6xl px-4 sm:px-6">
        {/* Center-Out Kinetic Eyebrow */}
        <div className="mb-6 flex justify-center">
          <div className="inline-flex items-center gap-2 rounded-full border border-[var(--border-default)] bg-[var(--bg-surface)]/80 px-3.5 py-1 backdrop-blur-md">
            <span className="h-1.5 w-1.5 rounded-full bg-[var(--status-ok)]" />
            <span className="inline-flex overflow-hidden font-mono text-[10px] tracking-[0.16em] text-[var(--text-secondary)] sm:text-[11px]">
              {Array.from(EYEBROW_TEXT).map((ch, idx) => (
                <motion.span
                  key={`${idx}-${ch}`}
                  initial={shouldReduceMotion ? { opacity: 1, y: 0 } : { opacity: 0, y: '100%' }}
                  animate={{ opacity: 1, y: '0%' }}
                  transition={{
                    duration: 0.36,
                    delay: shouldReduceMotion
                      ? 0
                      : KINETIC_CHAR_STAGGER.getCenterOutDelay(idx, EYEBROW_TEXT.length, 0.012),
                  }}
                  className={ch === ' ' ? 'w-1.5' : undefined}
                >
                  {ch}
                </motion.span>
              ))}
            </span>
          </div>
        </div>

        {/* Spline CAD Selection Bounding-Box Display Headline */}
        <motion.div
          variants={blurReveal}
          initial="initial"
          animate="animate"
          className="mx-auto max-w-4xl text-center"
        >
          <h1 className="font-display text-4xl font-semibold leading-[1.28] tracking-tight text-[var(--text-primary)] sm:text-5xl sm:leading-[1.15] lg:text-6xl lg:leading-[1.12]">
            Orchestrate{' '}
            <span className="nimbus-cad-frame mx-1 my-1 text-[var(--text-primary)]">
              {/* Floating Spline Spec Tag */}
              <span className="pointer-events-none absolute -top-6 left-0 hidden items-center gap-1.5 rounded border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2 py-0.5 font-mono text-[10px] font-medium tracking-normal text-[var(--accent-primary)] shadow-sm sm:inline-flex">
                <Box className="h-2.5 w-2.5" />
                Cluster · {totalVcpu} vCPU × {totalRam} GB
              </span>
              {/* 4 CAD Square Corner Anchor Handles */}
              <span
                aria-hidden="true"
                className="absolute -left-[3.5px] -top-[3.5px] h-1.5 w-1.5 border border-[var(--accent-primary)] bg-[var(--bg-void)]"
              />
              <span
                aria-hidden="true"
                className="absolute -right-[3.5px] -top-[3.5px] h-1.5 w-1.5 border border-[var(--accent-primary)] bg-[var(--bg-void)]"
              />
              <span
                aria-hidden="true"
                className="absolute -bottom-[3.5px] -left-[3.5px] h-1.5 w-1.5 border border-[var(--accent-primary)] bg-[var(--bg-void)]"
              />
              <span
                aria-hidden="true"
                className="absolute -bottom-[3.5px] -right-[3.5px] h-1.5 w-1.5 border border-[var(--accent-primary)] bg-[var(--bg-void)]"
              />
              Virtual Machines
            </span>{' '}
            <span className="text-[var(--text-secondary)]">across 4 hosts</span>
          </h1>

          <p className="mx-auto mt-5 max-w-2xl text-sm leading-relaxed text-[var(--text-secondary)] sm:text-base">
            Wire workloads in plain English, watch deterministic Best-Fit &amp; First-Fit placement
            across 1.5x CPU overcommit racks, migrate live VMs, and audit event-log{' '}
            <span className="font-mono text-[var(--text-primary)]">RUNNING</span> billing.
          </p>

          {/* High-Contrast Spline Pill CTAs */}
          <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
            <motion.button
              {...BUTTON_INTERACTION}
              type="button"
              onClick={onWireWorkload}
              className="inline-flex items-center gap-2 rounded-full bg-[var(--cta-bg)] px-6 py-2.5 text-sm font-semibold text-[var(--cta-text)] transition-opacity hover:opacity-90"
              style={{ boxShadow: 'var(--shadow-card)' }}
            >
              <span>Start Wiring Workload</span>
              <ArrowRight className="h-4 w-4" />
            </motion.button>

            <motion.button
              {...BUTTON_INTERACTION}
              type="button"
              onClick={onInspectCluster}
              className="inline-flex items-center gap-2 rounded-full border border-[var(--border-default)] bg-[var(--bg-surface)]/80 px-5 py-2.5 text-sm font-medium text-[var(--text-primary)] backdrop-blur-md transition-colors hover:border-[var(--border-strong)]"
            >
              <Cpu className="h-4 w-4 text-[var(--accent-cyan)]" />
              <span>Inspect 3D Cluster</span>
            </motion.button>
          </div>
        </motion.div>

        {/* Peeking Interactive 3D Spatial Cluster Viewport */}
        <motion.div
          ref={stageSpotlight.ref}
          variants={blurReveal}
          initial="initial"
          animate="animate"
          onMouseMove={(e) => {
            stageSpotlight.handleMouseMove(e);
            const rect = e.currentTarget.getBoundingClientRect();
            if (rect.width > 0 && rect.height > 0) {
              pointerOffsetRef.current = {
                x: ((e.clientX - rect.left) / rect.width) * 2 - 1,
                y: ((e.clientY - rect.top) / rect.height) * 2 - 1,
              };
            }
          }}
          onMouseLeave={() => {
            stageSpotlight.handleMouseLeave();
            pointerOffsetRef.current = { x: 0, y: 0 };
          }}
          className="nimbus-spotlight-card mt-12 rounded-3xl border border-[var(--border-default)] bg-[var(--bg-surface)]/90"
        >
          {/* Floating Viewport Toolbar */}
          <div className="relative z-20 flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-subtle)] px-4 py-3 sm:px-6">
            <div className="flex items-center gap-2 font-mono text-xs text-[var(--text-secondary)]">
              <span className="h-2 w-2 rounded-full bg-[var(--accent-primary)]" />
              <span>cluster-topology.3d</span>
              <span className="text-[var(--text-muted)]">·</span>
              <span className="tabular-nums text-[var(--text-primary)]">
                {runningVms} active VMs / {usedVcpu} vCPU
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={onInspectCluster}
                className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] px-3 py-1 text-[11px] font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)]"
              >
                <Cpu className="h-3 w-3 text-[var(--accent-cyan)]" />
                <span>3D Rack</span>
              </button>
              <button
                type="button"
                onClick={onInspectCluster}
                className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] px-3 py-1 font-mono text-[11px] text-[var(--accent-primary)] transition-colors hover:border-[var(--border-strong)]"
              >
                <Layers className="h-3 w-3" />
                <span className="uppercase">{activePolicy}</span>
              </button>
              <button
                type="button"
                onClick={onOpenGuardrails}
                className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] px-3 py-1 text-[11px] font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
              >
                <ShieldCheck className="h-3 w-3 text-[var(--status-ok)]" />
                <span>Guardrails</span>
              </button>
            </div>
          </div>

          {/* Viewport Body: Dotted 3D Canvas + Isometric 3D Host Blade Stack */}
          <div className="relative grid min-h-[290px] grid-cols-1 items-center gap-6 p-5 sm:p-8 lg:grid-cols-12">
            {/* Left: Interactive 3D Dotted Constellation Canvas */}
            <div className="relative h-60 w-full overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-void)]/75 lg:col-span-6">
              <canvas
                ref={canvasRef}
                aria-label="Interactive 3D cluster topology constellation"
                className="h-full w-full"
              />
              <div className="pointer-events-none absolute bottom-3 left-3 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-glass)] px-2.5 py-1 font-mono text-[10px] text-[var(--text-muted)] backdrop-blur-md">
                Move cursor to orbit 3D cluster lattice
              </div>
            </div>

            {/* Right: CSS 3D Isometric 4-Host Blade Stack */}
            <div className="nimbus-perspective lg:col-span-6">
              <motion.div
                style={{
                  rotateX: stageSpotlight.rotateX,
                  rotateY: stageSpotlight.rotateY,
                }}
                className="nimbus-preserve-3d grid grid-cols-1 gap-2.5 sm:grid-cols-2"
              >
                {displayHosts.map((host, idx) => {
                  const cpuPct = Math.min(100, Math.round((host.usedVcpu / host.virtualVcpu) * 100));
                  const ramPct = Math.min(100, Math.round((host.usedRamGb / host.virtualRamGb) * 100));
                  const isHovered = hoveredHostId === host.hostId;
                  return (
                    <motion.div
                      key={host.hostId}
                      onMouseEnter={() => setHoveredHostId(host.hostId)}
                      onMouseLeave={() => setHoveredHostId(null)}
                      onClick={onInspectCluster}
                      animate={{
                        y: isHovered ? -4 : 0,
                        scale: isHovered ? 1.02 : 1,
                      }}
                      transition={{ duration: 0.2 }}
                      style={{
                        transform: `translateZ(${(idx % 2 === 0 ? 12 : 4)}px)`,
                      }}
                      className="cursor-pointer rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface-elevated)]/90 p-3.5 transition-colors hover:border-[var(--border-strong)]"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-mono text-xs font-semibold text-[var(--text-primary)]">
                          {host.hostId}
                        </span>
                        <span className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] px-2 py-0.5 font-mono text-[10px] text-[var(--text-secondary)] tabular-nums">
                          {host.runningVmCount} VMs
                        </span>
                      </div>

                      <div className="mt-3 space-y-2">
                        <div>
                          <div className="flex justify-between font-mono text-[10px] text-[var(--text-muted)] tabular-nums">
                            <span>vCPU (1.5x)</span>
                            <span>
                              {host.usedVcpu}/{host.virtualVcpu}
                            </span>
                          </div>
                          <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-[var(--bg-surface-muted)]">
                            <motion.div
                              initial={{ width: 0 }}
                              animate={{ width: `${cpuPct}%` }}
                              transition={SPRING_GAUGE}
                              className="h-full rounded-full bg-[var(--accent-cyan)]"
                            />
                          </div>
                        </div>

                        <div>
                          <div className="flex justify-between font-mono text-[10px] text-[var(--text-muted)] tabular-nums">
                            <span>RAM (1.0x)</span>
                            <span>
                              {host.usedRamGb}/{host.virtualRamGb} GB
                            </span>
                          </div>
                          <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-[var(--bg-surface-muted)]">
                            <motion.div
                              initial={{ width: 0 }}
                              animate={{ width: `${ramPct}%` }}
                              transition={SPRING_GAUGE}
                              className="h-full rounded-full bg-[var(--accent-primary)]"
                            />
                          </div>
                        </div>
                      </div>
                    </motion.div>
                  );
                })}
              </motion.div>
            </div>
          </div>
        </motion.div>
      </div>
    </section>
  );
}
