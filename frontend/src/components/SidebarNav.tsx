import {
  Activity,
  Command,
  Cpu,
  Flame,
  Grid3X3,
  Leaf,
  Lock,
  Plus,
  ReceiptIndianRupee,
  Server,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import { motion } from 'motion/react';
import { useState } from 'react';
import type { PersonaState } from '../api/client';
import { SPRING_LAYOUT, SPRING_TACTILE } from '../styles/motion';

export type NavTabId =
  | 'dashboard'
  | 'vms'
  | 'billing'
  | 'heatmap'
  | 'consolidation'
  | 'autoscale'
  | 'abes';

interface SidebarNavProps {
  activeTab: NavTabId;
  onSelectTab: (tab: NavTabId) => void;
  persona: PersonaState;
  onChangePersona: (persona: PersonaState) => void;
  onOpenCreateVm: () => void;
  onOpenCommandPalette: () => void;
  examModeEnabled: boolean;
  examModeAllowedTenant: string;
}

const PRESET_TENANTS = [
  { id: 'cs-3a', label: 'cs-3a (OS Lab)' },
  { id: 'cs-3b', label: 'cs-3b (DBMS Lab)' },
  { id: 'ai-ml-4a', label: 'ai-ml-4a (Deep Learning)' },
  { id: 'exam-cell', label: 'exam-cell (Practical Exam)' },
];

export function SidebarNav({
  activeTab,
  onSelectTab,
  persona,
  onChangePersona,
  onOpenCreateVm,
  onOpenCommandPalette,
  examModeEnabled,
  examModeAllowedTenant,
}: SidebarNavProps) {
  const [customTenant, setCustomTenant] = useState('');

  const navItems: Array<{
    id: NavTabId;
    label: string;
    icon: typeof Server;
    adminOnly?: boolean;
  }> = [
    { id: 'dashboard', label: 'Host Cluster', icon: Server },
    { id: 'vms', label: 'VM Fleet', icon: Cpu },
    { id: 'billing', label: 'Billing & Audit', icon: ReceiptIndianRupee },
    { id: 'heatmap', label: 'Host Heatmap', icon: Grid3X3 },
    { id: 'consolidation', label: 'Green Consolidation', icon: Leaf, adminOnly: true },
    { id: 'autoscale', label: 'Auto-Scaling', icon: Activity },
    { id: 'abes', label: 'ABES Exam & Quotas', icon: Lock },
  ];

  const handleApplyCustomTenant = () => {
    const trimmed = customTenant.trim();
    if (!trimmed) return;
    onChangePersona({ role: 'tenant', tenantId: trimmed });
  };

  return (
    <aside className="flex w-full shrink-0 flex-col justify-between border-b border-slate-800/80 bg-slate-900/75 p-4 backdrop-blur lg:w-72 lg:border-b-0 lg:border-r">
      <div className="space-y-5">
        {/* Brand Header */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-sky-400/30 bg-sky-500/15 text-sky-400 shadow-inner shadow-sky-500/10">
              <Flame className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-1.5">
                <span className="text-sm font-bold tracking-tight text-slate-50">
                  NimbusLab
                </span>
                <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] font-medium text-sky-300">
                  IaaS
                </span>
              </div>
              <p className="text-[11px] text-slate-400">ABES Mini Cloud Console</p>
            </div>
          </div>

          <motion.button
            whileTap={{ scale: 0.95 }}
            transition={SPRING_TACTILE}
            type="button"
            onClick={onOpenCommandPalette}
            data-testid="cmd-palette-trigger"
            title="Open Command Palette (Ctrl+K)"
            className="inline-flex items-center gap-1 rounded-lg border border-slate-700/80 bg-slate-800/80 px-2 py-1 font-mono text-[11px] text-slate-300 transition-colors hover:border-sky-500/50 hover:text-sky-200"
          >
            <Command className="h-3 w-3" />
            <span>K</span>
          </motion.button>
        </div>

        {/* Primary Action */}
        <motion.button
          whileHover={{ y: -1 }}
          whileTap={{ scale: 0.98 }}
          transition={SPRING_TACTILE}
          type="button"
          onClick={onOpenCreateVm}
          data-testid="open-create-vm-btn"
          className="flex w-full items-center justify-center gap-2 rounded-xl bg-sky-500 px-3.5 py-2.5 text-sm font-semibold text-slate-950 shadow-lg shadow-sky-500/20 transition-colors hover:bg-sky-400"
        >
          <Plus className="h-4 w-4 stroke-[2.5]" />
          <span>Provision VM</span>
        </motion.button>

        {/* Persona & Tenant Isolation Switcher */}
        <div className="space-y-2 rounded-xl border border-slate-800 bg-slate-950/60 p-3">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Active Persona
            </span>
            <span
              data-testid="active-persona-badge"
              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-mono text-[11px] font-medium ${
                persona.role === 'admin'
                  ? 'border border-amber-500/40 bg-amber-500/15 text-amber-300'
                  : 'border border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
              }`}
            >
              {persona.role === 'admin' ? (
                <>
                  <ShieldCheck className="h-3 w-3" />
                  admin
                </>
              ) : (
                <>
                  <UserCheck className="h-3 w-3" />
                  {persona.tenantId}
                </>
              )}
            </span>
          </div>

          <select
            aria-label="Switch persona or tenant"
            data-testid="persona-switcher"
            value={persona.role === 'admin' ? 'admin' : `tenant:${persona.tenantId}`}
            onChange={(e) => {
              const val = e.target.value;
              if (val === 'admin') {
                onChangePersona({ role: 'admin', tenantId: '' });
              } else if (val.startsWith('tenant:')) {
                onChangePersona({ role: 'tenant', tenantId: val.slice(7) });
              }
            }}
            className="w-full rounded-lg border border-slate-700/80 bg-slate-900 px-2.5 py-2 text-xs font-medium text-slate-100 transition-colors hover:border-slate-600 focus:border-sky-500"
          >
            <option value="admin">Admin (ABES NOC Operator)</option>
            {PRESET_TENANTS.map((t) => (
              <option key={t.id} value={`tenant:${t.id}`}>
                Tenant: {t.label}
              </option>
            ))}
            {persona.role === 'tenant' &&
              !PRESET_TENANTS.some((t) => t.id === persona.tenantId) && (
                <option value={`tenant:${persona.tenantId}`}>
                  Tenant: {persona.tenantId} (Custom)
                </option>
              )}
          </select>

          {/* Custom Tenant ID input */}
          <div className="flex gap-1.5">
            <input
              type="text"
              value={customTenant}
              onChange={(e) => setCustomTenant(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleApplyCustomTenant();
                }
              }}
              placeholder="Custom tenant ID..."
              data-testid="custom-tenant-input"
              className="min-w-0 flex-1 rounded-lg border border-slate-800 bg-slate-900/90 px-2.5 py-1.5 font-mono text-xs text-slate-200 placeholder:text-slate-500 focus:border-sky-500"
            />
            <button
              type="button"
              onClick={handleApplyCustomTenant}
              data-testid="custom-tenant-apply"
              className="rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:border-sky-500/50 hover:text-sky-200"
            >
              Use
            </button>
          </div>
        </div>

        {/* Navigation Links with Shared layoutId Pill */}
        <nav className="space-y-1" aria-label="Primary Navigation">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            const isRestricted = item.adminOnly && persona.role !== 'admin';

            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                data-testid={`nav-tab-${item.id}`}
                className={`relative flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-left text-sm font-medium transition-colors ${
                  isActive
                    ? 'text-sky-50'
                    : isRestricted
                      ? 'text-slate-500 hover:bg-slate-800/40 hover:text-slate-300'
                      : 'text-slate-400 hover:bg-slate-800/50 hover:text-slate-100'
                }`}
              >
                {isActive && (
                  <motion.div
                    layoutId="nav-active-pill"
                    transition={SPRING_LAYOUT}
                    className="absolute inset-0 rounded-xl border border-sky-500/35 bg-sky-500/15"
                  />
                )}
                <span className="relative z-10 flex items-center gap-2.5">
                  <Icon
                    className={`h-4 w-4 ${isActive ? 'text-sky-400' : 'text-slate-400'}`}
                  />
                  <span>{item.label}</span>
                </span>
                {item.adminOnly && (
                  <span className="relative z-10 rounded bg-slate-800/90 px-1.5 py-0.5 font-mono text-[10px] text-amber-300/90">
                    ADMIN
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>

      {/* Footer Status */}
      <div className="mt-6 space-y-2 border-t border-slate-800/80 pt-3 text-xs">
        {examModeEnabled && (
          <div
            data-testid="sidebar-exam-mode-badge"
            className="flex items-center gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-2 text-amber-200"
          >
            <Lock className="h-3.5 w-3.5 shrink-0 text-amber-400" />
            <span className="truncate font-medium">
              Exam Lock: <span className="font-mono">{examModeAllowedTenant}</span>
            </span>
          </div>
        )}
        <div className="flex items-center justify-between text-[11px] text-slate-500">
          <span>Shortcut: Ctrl/Cmd + K</span>
          <span className="font-mono text-emerald-400">PostgreSQL</span>
        </div>
      </div>
    </aside>
  );
}
