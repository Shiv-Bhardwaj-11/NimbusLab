import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { startPgliteServer, type PgliteServerHandle } from '../src/db/pglite-server.js';

const CURRENT_DIR = path.dirname(fileURLToPath(import.meta.url));
const BACKEND_DIR = path.resolve(CURRENT_DIR, '..');
const WORKSPACE_ROOT = path.resolve(BACKEND_DIR, '..');
const TSX_CLI = path.resolve(WORKSPACE_ROOT, 'node_modules', 'tsx', 'dist', 'cli.mjs');

interface SpawnedServer {
  child: ChildProcess;
  baseUrl: string;
  stop: () => Promise<void>;
}

async function spawnBackendProcess(databaseUrl: string): Promise<SpawnedServer> {
  const args = fs.existsSync(TSX_CLI)
    ? [TSX_CLI, path.join(BACKEND_DIR, 'src', 'server.ts')]
    : [path.join(BACKEND_DIR, 'dist', 'server.js')];

  const child = spawn(process.execPath, args, {
    cwd: BACKEND_DIR,
    env: {
      ...process.env,
      PORT: '0',
      HOST: '127.0.0.1',
      DATABASE_URL: databaseUrl,
      STUDENT_ROLL_NO: '2026-PERSIST-01',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  const logs: string[] = [];
  const baseUrl = await new Promise<string>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`Backend failed to start within 20s. Logs:\n${logs.join('')}`));
    }, 20_000);

    const onData = (chunk: Buffer) => {
      const text = chunk.toString('utf-8');
      logs.push(text);
      const match = text.match(/Listening on (http:\/\/127\.0\.0\.1:\d+)/);
      if (match) {
        clearTimeout(timer);
        resolve(match[1]);
      }
    };

    child.stdout?.on('data', onData);
    child.stderr?.on('data', onData);
    child.once('exit', (code, signal) => {
      clearTimeout(timer);
      reject(
        new Error(
          `Backend exited prematurely (code=${String(code)}, signal=${String(signal)}). Logs:\n${logs.join('')}`,
        ),
      );
    });
  });

  const stop = async (): Promise<void> => {
    if (child.exitCode !== null || child.signalCode !== null) {
      return;
    }
    await new Promise<void>((resolve) => {
      const forceTimer = setTimeout(() => {
        try {
          child.kill('SIGKILL');
        } catch {
          // ignore
        }
        resolve();
      }, 5000);
      child.once('exit', () => {
        clearTimeout(forceTimer);
        resolve();
      });
      child.kill();
    });
  };

  return { child, baseUrl, stop };
}

async function apiJson<T = unknown>(
  baseUrl: string,
  route: string,
  init: RequestInit = {},
): Promise<{ status: number; data: T }> {
  const res = await fetch(`${baseUrl}${route}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init.headers ?? {}),
    },
  });
  const data = (await res.json()) as T;
  return { status: res.status, data };
}

describe('Stateless Persistence Across Multi-Process Backend Restarts', () => {
  let tempDir: string;
  let pgServer: PgliteServerHandle | null = null;
  let activeServers: SpawnedServer[] = [];

  afterAll(async () => {
    for (const srv of activeServers) {
      await srv.stop();
    }
    activeServers = [];
    if (pgServer) {
      await pgServer.close();
      pgServer = null;
    }
    if (tempDir) {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('retains hosts, VMs, stopped state, placement policy, event log, and billing across full process kill & restart', async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-persist-'));
    pgServer = await startPgliteServer({
      port: 0,
      host: '127.0.0.1',
      dataDir: path.join(tempDir, 'pgdata'),
    });

    // 1. Start Backend Process #1
    const proc1 = await spawnBackendProcess(pgServer.connectionString);
    activeServers.push(proc1);

    const adminHeaders = { 'X-Role': 'admin' };
    const tenantHeaders = { 'X-Role': 'tenant', 'X-Tenant-Id': 'persist-co' };

    // Switch placement policy to first-fit
    const policyRes = await apiJson<{ placementPolicy: string }>(
      proc1.baseUrl,
      '/api/admin/policy',
      {
        method: 'PATCH',
        headers: adminHeaders,
        body: JSON.stringify({ policy: 'first-fit' }),
      },
    );
    expect(policyRes.status).toBe(200);
    expect(policyRes.data.placementPolicy).toBe('first-fit');

    // Provision VM-1 (RUNNING) and VM-2 (then STOP VM-2)
    const vm1Res = await apiJson<{ vm: { id: string; hostId: string; status: string } }>(
      proc1.baseUrl,
      '/api/vms',
      {
        method: 'POST',
        headers: tenantHeaders,
        body: JSON.stringify({
          name: 'persist-running',
          vcpu: 4,
          ramGb: 8,
          osImageId: 'ubuntu-24.04-lts',
        }),
      },
    );
    expect(vm1Res.status).toBe(201);
    const vm1Id = vm1Res.data.vm.id;

    const vm2Res = await apiJson<{ vm: { id: string; hostId: string; status: string } }>(
      proc1.baseUrl,
      '/api/vms',
      {
        method: 'POST',
        headers: tenantHeaders,
        body: JSON.stringify({
          name: 'persist-stopped',
          vcpu: 2,
          ramGb: 4,
          osImageId: 'rocky-9-hpc',
        }),
      },
    );
    expect(vm2Res.status).toBe(201);
    const vm2Id = vm2Res.data.vm.id;

    const stopRes = await apiJson<{ vm: { id: string; hostId: string; status: string } }>(
      proc1.baseUrl,
      `/api/vms/${vm2Id}`,
      {
        method: 'PATCH',
        headers: tenantHeaders,
        body: JSON.stringify({ action: 'stop' }),
      },
    );
    expect(stopRes.status).toBe(200);
    expect(stopRes.data.vm.status).toBe('STOPPED');
    const vm2HostId = stopRes.data.vm.hostId;

    // Wait briefly so VM-1 accumulates measurable billing duration
    await new Promise((r) => setTimeout(r, 80));

    const eventsBefore = await apiJson<{ events: Array<{ id: number; eventType: string }> }>(
      proc1.baseUrl,
      '/api/events',
      { headers: tenantHeaders },
    );
    expect(eventsBefore.status).toBe(200);
    expect(eventsBefore.data.events.length).toBe(5); // CREATED+STARTED (vm1) + CREATED+STARTED+STOPPED (vm2)

    const billBefore = await apiJson<{
      totalCostInr: number;
      vms: Array<{ vmId: string; totalCostInr: number; intervals: unknown[] }>;
    }>(proc1.baseUrl, '/api/tenants/persist-co/bill', { headers: tenantHeaders });
    expect(billBefore.status).toBe(200);
    expect(billBefore.data.totalCostInr).toBeGreaterThan(0);

    // 2. Kill Backend Process #1 completely
    await proc1.stop();

    // 3. Spawn Backend Process #2 against the SAME DATABASE_URL
    const proc2 = await spawnBackendProcess(pgServer.connectionString);
    activeServers.push(proc2);

    // Verify /health and persisted placementPolicy
    const health2 = await apiJson<{ roll_no: string; problem: number }>(
      proc2.baseUrl,
      '/health',
    );
    expect(health2.status).toBe(200);
    expect(health2.data.roll_no).toBe('2026-PERSIST-01');
    expect(health2.data.problem).toBe(1);

    const config2 = await apiJson<{ placementPolicy: string }>(proc2.baseUrl, '/api/config');
    expect(config2.status).toBe(200);
    expect(config2.data.placementPolicy).toBe('first-fit');

    // Verify host capacity and stopped VM retention on host-01
    const hosts2 = await apiJson<
      Array<{
        hostId: string;
        usedVcpu: number;
        usedRamGb: number;
        runningVmCount: number;
        stoppedVmCount: number;
      }>
    >(proc2.baseUrl, '/api/hosts', { headers: adminHeaders });
    expect(hosts2.status).toBe(200);
    const h1 = hosts2.data.find((h) => h.hostId === 'host-01')!;
    expect(h1.usedVcpu).toBe(4);
    expect(h1.usedRamGb).toBe(8);
    expect(h1.runningVmCount).toBe(1);
    expect(h1.stoppedVmCount).toBe(1);

    // Verify both VMs survived with exact states and host assignment
    const vms2 = await apiJson<{
      vms: Array<{ id: string; name: string; hostId: string; status: string }>;
    }>(proc2.baseUrl, '/api/vms', { headers: tenantHeaders });
    expect(vms2.status).toBe(200);
    expect(vms2.data.vms).toHaveLength(2);
    const survivedVm1 = vms2.data.vms.find((v) => v.id === vm1Id)!;
    const survivedVm2 = vms2.data.vms.find((v) => v.id === vm2Id)!;
    expect(survivedVm1.status).toBe('RUNNING');
    expect(survivedVm1.hostId).toBe('host-01');
    expect(survivedVm2.status).toBe('STOPPED');
    expect(survivedVm2.hostId).toBe(vm2HostId);

    // Verify event log survived intact
    const eventsAfter = await apiJson<{ events: Array<{ id: number; eventType: string }> }>(
      proc2.baseUrl,
      '/api/events',
      { headers: tenantHeaders },
    );
    expect(eventsAfter.status).toBe(200);
    expect(eventsAfter.data.events.map((e) => e.id)).toEqual(
      eventsBefore.data.events.map((e) => e.id),
    );

    // Verify bill survived intact and ongoing interval continued cleanly
    const billAfter = await apiJson<{
      totalCostInr: number;
      vms: Array<{ vmId: string; totalCostInr: number; intervals: Array<{ isOngoing: boolean }> }>;
    }>(proc2.baseUrl, '/api/tenants/persist-co/bill', { headers: tenantHeaders });
    expect(billAfter.status).toBe(200);
    expect(billAfter.data.vms).toHaveLength(2);
    const stoppedBillBefore = billBefore.data.vms.find((v) => v.vmId === vm2Id)!;
    const stoppedBillAfter = billAfter.data.vms.find((v) => v.vmId === vm2Id)!;
    expect(stoppedBillAfter.totalCostInr).toBe(stoppedBillBefore.totalCostInr);
    expect(stoppedBillAfter.intervals[0].isOngoing).toBe(false);

    const runningBillAfter = billAfter.data.vms.find((v) => v.vmId === vm1Id)!;
    expect(runningBillAfter.intervals[0].isOngoing).toBe(true);
    expect(billAfter.data.totalCostInr).toBeGreaterThanOrEqual(billBefore.data.totalCostInr);

    await proc2.stop();
  }, 45_000);
});
