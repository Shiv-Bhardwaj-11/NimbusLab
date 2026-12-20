import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { getConfig, loadConfig } from '../src/config.js';
import { migrate } from '../src/db/migrate.js';
import { closePool, query } from '../src/db/pool.js';
import { AppError } from '../src/domain/errors.js';
import { createVm, startVm, stopVm, terminateVm } from '../src/domain/lifecycle.js';
import {
  computeHostSnapshots,
  selectHostForPlacement,
  validateVmCreateInput,
  type HostSnapshot,
} from '../src/domain/placement.js';

function makeSnapshot(overrides: Partial<HostSnapshot> & { hostId: string; sortOrder: number }): HostSnapshot {
  const virtualVcpu = overrides.virtualVcpu ?? 24;
  const virtualRamGb = overrides.virtualRamGb ?? 32;
  const usedVcpu = overrides.usedVcpu ?? 0;
  const usedRamGb = overrides.usedRamGb ?? 0;
  return {
    hostId: overrides.hostId,
    name: overrides.name ?? overrides.hostId,
    sortOrder: overrides.sortOrder,
    physicalCores: 16,
    physicalRamGb: 32,
    virtualVcpu,
    virtualRamGb,
    usedVcpu,
    freeVcpu: overrides.freeVcpu ?? virtualVcpu - usedVcpu,
    usedRamGb,
    freeRamGb: overrides.freeRamGb ?? virtualRamGb - usedRamGb,
    runningVmCount: overrides.runningVmCount ?? 0,
    stoppedVmCount: overrides.stoppedVmCount ?? 0,
    cpuUtilizationPct: 0,
    ramUtilizationPct: 0,
    runningVms: [],
    stoppedVms: [],
  };
}

async function resetClusterDb(): Promise<void> {
  await query('DELETE FROM vm_events');
  await query('DELETE FROM vms');
  await query('DELETE FROM autoscale_groups');
  await query(
    "UPDATE system_settings SET value = 'best-fit' WHERE key = 'placement_policy'",
  );
  await query(
    "UPDATE system_settings SET value = 'false' WHERE key = 'exam_mode_enabled'",
  );
}

describe('Central Configuration & Placement Engine', () => {
  beforeAll(async () => {
    process.env.DATABASE_URL = 'pglite://memory://';
    loadConfig(true);
    await migrate();
  });

  beforeEach(async () => {
    await resetClusterDb();
  });

  afterAll(async () => {
    await closePool();
  });

  it('enforces exact Page 1 parameters from config/nimbus.parameters.json', () => {
    const cfg = getConfig();
    expect(cfg.cluster.hostCount).toBe(4);
    expect(cfg.cluster.hostIds).toEqual(['host-01', 'host-02', 'host-03', 'host-04']);
    expect(cfg.cluster.physicalCoresPerHost).toBe(16);
    expect(cfg.cluster.physicalRamGbPerHost).toBe(32);
    expect(cfg.cluster.cpuOvercommitRatio).toBe(1.5);
    expect(cfg.cluster.ramOvercommitRatio).toBe(1.0);
    expect(cfg.cluster.virtualVcpuPerHost).toBe(24);
    expect(cfg.cluster.virtualRamGbPerHost).toBe(32);
    expect(cfg.placement.defaultPolicy).toBe('best-fit');
    expect(cfg.placement.allowedPolicies).toEqual(['best-fit', 'first-fit']);
    expect(cfg.billing.vcpuPerHourRate).toBe(3.0);
    expect(cfg.billing.ramGbPerHourRate).toBe(0.5);
    expect(cfg.osImages.length).toBeGreaterThanOrEqual(4);
  });

  describe('Best-Fit & First-Fit pure placement rules', () => {
    it('Best-Fit picks host minimizing normalized slack (free_vcpu-req)/24 + (free_ram-req)/32', () => {
      // Requesting 4 vCPU, 4 GB RAM
      // host-01: free (24, 32) -> slack = 20/24 + 28/32 = 0.8333 + 0.875 = 1.7083
      // host-02: free (10, 12) -> slack = 6/24 + 8/32 = 0.25 + 0.25 = 0.50 (winner)
      // host-03: free (12, 16) -> slack = 8/24 + 12/32 = 0.3333 + 0.375 = 0.7083
      // host-04: free (2, 32)  -> ineligible (vCPU < 4)
      const snapshots = [
        makeSnapshot({ hostId: 'host-01', sortOrder: 1, usedVcpu: 0, usedRamGb: 0 }),
        makeSnapshot({ hostId: 'host-02', sortOrder: 2, usedVcpu: 14, usedRamGb: 20 }),
        makeSnapshot({ hostId: 'host-03', sortOrder: 3, usedVcpu: 12, usedRamGb: 16 }),
        makeSnapshot({ hostId: 'host-04', sortOrder: 4, usedVcpu: 22, usedRamGb: 0 }),
      ];

      const chosen = selectHostForPlacement(snapshots, 4, 4, 'best-fit');
      expect(chosen.hostId).toBe('host-02');
    });

    it('Best-Fit applies deterministic tie-breakers: smaller remaining RAM -> smaller remaining vCPU -> lower sortOrder', () => {
      // Equal normalized slack for req (2 vCPU, 2 GB):
      // host-01: free (8, 12)  -> slack = 6/24 + 10/32 = 0.25 + 0.3125 = 0.5625, remRam = 10
      // host-02: free (11, 8)  -> slack = 9/24 + 6/32  = 0.375 + 0.1875 = 0.5625, remRam = 6 (wins tie-breaker 1)
      const tieRam = [
        makeSnapshot({ hostId: 'host-01', sortOrder: 1, freeVcpu: 8, freeRamGb: 12 }),
        makeSnapshot({ hostId: 'host-02', sortOrder: 2, freeVcpu: 11, freeRamGb: 8 }),
      ];
      expect(selectHostForPlacement(tieRam, 2, 2, 'best-fit').hostId).toBe('host-02');

      // Equal slack, equal remaining RAM, equal remaining vCPU -> lower sortOrder wins
      const tieSort = [
        makeSnapshot({ hostId: 'host-03', sortOrder: 3, freeVcpu: 10, freeRamGb: 10 }),
        makeSnapshot({ hostId: 'host-02', sortOrder: 2, freeVcpu: 10, freeRamGb: 10 }),
      ];
      expect(selectHostForPlacement(tieSort, 2, 2, 'best-fit').hostId).toBe('host-02');
    });

    it('First-Fit selects lowest-index eligible host regardless of tighter fit elsewhere', () => {
      const snapshots = [
        makeSnapshot({ hostId: 'host-01', sortOrder: 1, freeVcpu: 2, freeRamGb: 32 }), // ineligible
        makeSnapshot({ hostId: 'host-02', sortOrder: 2, freeVcpu: 20, freeRamGb: 28 }), // first eligible
        makeSnapshot({ hostId: 'host-03', sortOrder: 3, freeVcpu: 4, freeRamGb: 4 }), // tighter fit
      ];

      const chosen = selectHostForPlacement(snapshots, 4, 4, 'first-fit');
      expect(chosen.hostId).toBe('host-02');
    });

    it('throws INSUFFICIENT_CAPACITY with per-host shortfalls when no host fits', () => {
      const snapshots = [
        makeSnapshot({ hostId: 'host-01', sortOrder: 1, freeVcpu: 6, freeRamGb: 12 }),
        makeSnapshot({ hostId: 'host-02', sortOrder: 2, freeVcpu: 10, freeRamGb: 4 }),
      ];

      let caught: unknown;
      try {
        selectHostForPlacement(snapshots, 8, 8, 'best-fit');
      } catch (err) {
        caught = err;
      }

      expect(caught).toBeInstanceOf(AppError);
      const appErr = caught as AppError;
      expect(appErr.status).toBe(409);
      expect(appErr.code).toBe('INSUFFICIENT_CAPACITY');
      expect(appErr.details?.perHost).toEqual([
        { hostId: 'host-01', freeVcpu: 6, freeRamGb: 12, shortfallVcpu: 2, shortfallRamGb: 0 },
        { hostId: 'host-02', freeVcpu: 10, freeRamGb: 4, shortfallVcpu: 0, shortfallRamGb: 4 },
      ]);
    });
  });

  describe('Input & spec guardrails', () => {
    it.each([
      {
        label: 'exceeds max host vCPU (25 > 24)',
        input: { name: 'big-cpu', tenantId: 'acme', vcpu: 25, ramGb: 8, osImageId: 'ubuntu-24.04-lts' },
        status: 409,
        code: 'EXCEEDS_MAX_HOST_SPEC',
      },
      {
        label: 'exceeds max host RAM (33 > 32, never overcommitted)',
        input: { name: 'big-ram', tenantId: 'acme', vcpu: 4, ramGb: 33, osImageId: 'ubuntu-24.04-lts' },
        status: 409,
        code: 'EXCEEDS_MAX_HOST_SPEC',
      },
      {
        label: 'below Windows Server 2022 min RAM (2 < 4)',
        input: { name: 'win-small', tenantId: 'acme', vcpu: 2, ramGb: 2, osImageId: 'windows-server-2022-lab' },
        status: 400,
        code: 'BELOW_OS_MIN_REQUIREMENTS',
      },
      {
        label: 'below Rocky 9 HPC min vCPU (1 < 2)',
        input: { name: 'rocky-small', tenantId: 'acme', vcpu: 1, ramGb: 4, osImageId: 'rocky-9-hpc' },
        status: 400,
        code: 'BELOW_OS_MIN_REQUIREMENTS',
      },
      {
        label: 'unknown OS image',
        input: { name: 'bad-os', tenantId: 'acme', vcpu: 2, ramGb: 2, osImageId: 'centos-6' },
        status: 400,
        code: 'INVALID_OS_IMAGE',
      },
      {
        label: 'non-integer vCPU',
        input: { name: 'frac-cpu', tenantId: 'acme', vcpu: 1.5, ramGb: 2, osImageId: 'ubuntu-24.04-lts' },
        status: 400,
        code: 'INVALID_INPUT',
      },
    ])('rejects $label with $status $code', ({ input, status, code }) => {
      let caught: unknown;
      try {
        validateVmCreateInput(input);
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeInstanceOf(AppError);
      expect((caught as AppError).status).toBe(status);
      expect((caught as AppError).code).toBe(code);
    });
  });

  describe('DB-backed overcommit, lifecycle, stopped-VM release & restart auto-migration', () => {
    it('allows 1.5x CPU overcommit (24 vCPU/host) and strictly caps RAM at 32 GB/host', async () => {
      // Create three 8 vCPU / 4 GB VMs on host-01 -> 24 vCPU used (150% of 16 cores), 12 GB RAM used
      // Use custom tenant 'load-test' (no batch quota cap)
      for (let i = 1; i <= 3; i += 1) {
        const res = await createVm({
          name: `cpu-pack-${i}`,
          tenantId: 'load-test',
          vcpu: 8,
          ramGb: 4,
          osImageId: 'ubuntu-24.04-lts',
          actor: 'admin',
        });
        // Best-Fit packs onto host-01 until full
        expect(res.placedHostId).toBe('host-01');
      }

      // 4th VM (2 vCPU, 2 GB) cannot fit on host-01 (0 free vCPU) so moves to host-02
      const overflow = await createVm({
        name: 'cpu-overflow',
        tenantId: 'load-test',
        vcpu: 2,
        ramGb: 2,
        osImageId: 'ubuntu-24.04-lts',
        actor: 'admin',
      });
      expect(overflow.placedHostId).toBe('host-02');

      // RAM is never overcommitted: fill host-03 with 32 GB RAM (4 vCPU, 32 GB)
      const ramFill = await createVm({
        name: 'ram-fill',
        tenantId: 'load-test',
        vcpu: 4,
        ramGb: 32,
        osImageId: 'ubuntu-24.04-lts',
        actor: 'admin',
      });
      expect(['host-03', 'host-04']).toContain(ramFill.placedHostId);
    });

    it('releases CPU & RAM on stop while retaining host_id, and restarts on same host or auto-migrates or rejects', async () => {
      // Place VM-A (12 vCPU, 16 GB) -> host-01
      const vmA = await createVm({
        name: 'vm-a',
        tenantId: 'tenant-alpha',
        vcpu: 12,
        ramGb: 16,
        osImageId: 'ubuntu-24.04-lts',
        actor: 'tenant:tenant-alpha',
      });
      expect(vmA.placedHostId).toBe('host-01');

      // Stop VM-A -> releases resources on host-01, retains host_id = host-01
      const stopped = await stopVm({
        vmId: vmA.vm.id,
        actor: 'tenant:tenant-alpha',
        requesterRole: 'tenant',
        requesterTenantId: 'tenant-alpha',
      });
      expect(stopped.vm.status).toBe('STOPPED');
      expect(stopped.vm.hostId).toBe('host-01');

      let hostsRes = await query('SELECT * FROM hosts ORDER BY sort_order ASC');
      let vmsRes = await query("SELECT * FROM vms WHERE status <> 'TERMINATED'");
      let h1 = computeHostSnapshots(hostsRes.rows as never, vmsRes.rows as never).find(
        (h) => h.hostId === 'host-01',
      )!;
      expect(h1.usedVcpu).toBe(0);
      expect(h1.usedRamGb).toBe(0);
      expect(h1.stoppedVmCount).toBe(1);

      // Restart VM-A while host-01 has room -> stays on host-01 (no migration)
      const restartedSame = await startVm({
        vmId: vmA.vm.id,
        actor: 'tenant:tenant-alpha',
        requesterRole: 'tenant',
        requesterTenantId: 'tenant-alpha',
      });
      expect(restartedSame.autoMigrated).toBe(false);
      expect(restartedSame.vm.status).toBe('RUNNING');
      expect(restartedSame.vm.hostId).toBe('host-01');

      // Stop VM-A again, then fill host-01 with VM-B (16 vCPU, 20 GB) so VM-A (12 vCPU, 16 GB) no longer fits host-01
      await stopVm({
        vmId: vmA.vm.id,
        actor: 'tenant:tenant-alpha',
        requesterRole: 'tenant',
        requesterTenantId: 'tenant-alpha',
      });
      const vmB = await createVm({
        name: 'vm-b',
        tenantId: 'tenant-beta',
        vcpu: 16,
        ramGb: 20,
        osImageId: 'ubuntu-24.04-lts',
        actor: 'admin',
      });
      expect(vmB.placedHostId).toBe('host-01');

      // Restart VM-A -> auto-migrates to host-02 (Best-Fit among host-02..host-04)
      const autoMigrated = await startVm({
        vmId: vmA.vm.id,
        actor: 'tenant:tenant-alpha',
        requesterRole: 'tenant',
        requesterTenantId: 'tenant-alpha',
      });
      expect(autoMigrated.autoMigrated).toBe(true);
      expect(autoMigrated.vm.status).toBe('RUNNING');
      expect(autoMigrated.vm.hostId).toBe('host-02');
      expect(autoMigrated.events.map((e) => e.eventType)).toEqual(['MIGRATED', 'STARTED']);
      expect(autoMigrated.events[0].fromHostId).toBe('host-01');
      expect(autoMigrated.events[0].toHostId).toBe('host-02');
      expect(autoMigrated.events[0].reason).toBe('auto-migrate-on-restart');

      // Now stop VM-A on host-02, fill host-02, host-03, host-04 so nowhere has 12 vCPU & 16 GB free
      await stopVm({
        vmId: vmA.vm.id,
        actor: 'tenant:tenant-alpha',
        requesterRole: 'tenant',
        requesterTenantId: 'tenant-alpha',
      });

      for (const idx of [1, 2, 3]) {
        await createVm({
          name: `blocker-${idx}`,
          tenantId: 'tenant-blocker',
          vcpu: 16,
          ramGb: 24,
          osImageId: 'ubuntu-24.04-lts',
          actor: 'admin',
        });
      }

      // Restart VM-A -> must fail with 409 INSUFFICIENT_CAPACITY and remain STOPPED on host-02
      let startErr: unknown;
      try {
        await startVm({
          vmId: vmA.vm.id,
          actor: 'tenant:tenant-alpha',
          requesterRole: 'tenant',
          requesterTenantId: 'tenant-alpha',
        });
      } catch (err) {
        startErr = err;
      }
      expect(startErr).toBeInstanceOf(AppError);
      expect((startErr as AppError).status).toBe(409);
      expect((startErr as AppError).code).toBe('INSUFFICIENT_CAPACITY');

      hostsRes = await query('SELECT * FROM hosts ORDER BY sort_order ASC');
      vmsRes = await query("SELECT * FROM vms WHERE id = $1", [vmA.vm.id]);
      expect((vmsRes.rows[0] as { status: string; host_id: string }).status).toBe('STOPPED');
      expect((vmsRes.rows[0] as { status: string; host_id: string }).host_id).toBe('host-02');

      // Terminating a STOPPED VM succeeds cleanly
      const terminated = await terminateVm({
        vmId: vmA.vm.id,
        actor: 'admin',
        requesterRole: 'admin',
      });
      expect(terminated.vm.status).toBe('TERMINATED');
    });
  });
});
