import type { Express } from 'express';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { getConfig, loadConfig } from '../src/config.js';
import { migrate } from '../src/db/migrate.js';
import { closePool, query } from '../src/db/pool.js';

const ADMIN_HEADERS = { 'X-Role': 'admin' };
const tenantHeaders = (tenantId: string) => ({
  'X-Role': 'tenant',
  'X-Tenant-Id': tenantId,
});

describe('M2 Bonus & ABES Differentiator API Suite', () => {
  let app: Express;

  beforeAll(async () => {
    process.env.DATABASE_URL = 'pglite://memory://';
    loadConfig(true);
    await migrate();
    app = await createApp();
  });

  beforeEach(async () => {
    await query('DELETE FROM vm_events');
    await query('DELETE FROM vms');
    await query('DELETE FROM autoscale_groups');
    await query("UPDATE system_settings SET value = 'best-fit' WHERE key = 'placement_policy'");
    await query("UPDATE system_settings SET value = 'false' WHERE key = 'exam_mode_enabled'");
    await query(
      "UPDATE system_settings SET value = 'exam-cell' WHERE key = 'exam_mode_allowed_tenant'",
    );
    await query('DELETE FROM lab_quotas');
    for (const q of getConfig().abesLabPresets.defaultBatchQuotas) {
      await query(
        'INSERT INTO lab_quotas (tenant_id, label, max_vcpu, max_ram_gb) VALUES ($1, $2, $3, $4)',
        [q.tenantId, q.label, q.maxVcpu, q.maxRamGb],
      );
    }
  });

  afterAll(async () => {
    await closePool();
  });

  it('GET /api/hosts/heatmap requires auth, exposes full blocks to admin, and redacts other tenants for tenant callers', async () => {
    await request(app).get('/api/hosts/heatmap').expect(401);

    await request(app)
      .post('/api/vms')
      .set(tenantHeaders('cs-3a'))
      .send({ name: 'cs3a-os', vcpu: 4, ramGb: 8, osImageId: 'ubuntu-24.04-lts' })
      .expect(201);

    await request(app)
      .post('/api/vms')
      .set(tenantHeaders('cs-3b'))
      .send({ name: 'cs3b-db', vcpu: 2, ramGb: 4, osImageId: 'debian-12-bookworm' })
      .expect(201);

    // Admin sees full metadata on all blocks + powerWatts & heatLevel
    const adminRes = await request(app)
      .get('/api/hosts/heatmap')
      .set(ADMIN_HEADERS)
      .expect(200);
    expect(adminRes.body.hosts).toHaveLength(4);
    expect(adminRes.body.summary.totalRunningVms).toBe(2);
    const h1Admin = adminRes.body.hosts[0];
    expect(h1Admin.powerWatts).toBe(167); // 140 + 6 * 4.5
    expect(['cool', 'warm', 'high', 'critical', 'idle']).toContain(h1Admin.heatLevel);
    expect(h1Admin.blocks).toHaveLength(2);
    expect(h1Admin.blocks.every((b: { redacted: boolean }) => b.redacted === false)).toBe(true);
    expect(h1Admin.blocks.map((b: { name: string }) => b.name)).toEqual(
      expect.arrayContaining(['cs3a-os', 'cs3b-db']),
    );

    // Tenant cs-3a sees own block unredacted and cs-3b's block strictly redacted
    const tenantRes = await request(app)
      .get('/api/hosts/heatmap')
      .set(tenantHeaders('cs-3a'))
      .expect(200);
    const blocks = tenantRes.body.hosts[0].blocks as Array<Record<string, unknown>>;
    const ownBlock = blocks.find((b) => b.redacted === false);
    const otherBlock = blocks.find((b) => b.redacted === true);

    expect(ownBlock).toMatchObject({
      redacted: false,
      name: 'cs3a-os',
      tenantId: 'cs-3a',
      vcpu: 4,
      ramGb: 8,
    });
    expect(otherBlock).toEqual({
      redacted: true,
      vcpu: 2,
      ramGb: 4,
      status: 'RUNNING',
    });
    expect(otherBlock).not.toHaveProperty('name');
    expect(otherBlock).not.toHaveProperty('tenantId');
    expect(otherBlock).not.toHaveProperty('id');
  });

  it('POST /api/admin/consolidation/plan & apply packs VMs via FFD, saves energy, preserves billing continuity, and rejects stale fingerprints', async () => {
    // Tenants get 403 on consolidation endpoints
    await request(app)
      .post('/api/admin/consolidation/plan')
      .set(tenantHeaders('cs-3a'))
      .expect(403);
    await request(app)
      .post('/api/admin/consolidation/apply')
      .set(tenantHeaders('cs-3a'))
      .send({})
      .expect(403);

    // Place 3 small VMs and spread them across host-01, host-02, host-03
    const vm1 = await request(app)
      .post('/api/vms')
      .set(ADMIN_HEADERS)
      .send({ name: 'c-vm1', tenantId: 'cons-t', vcpu: 2, ramGb: 4, osImageId: 'ubuntu-24.04-lts' })
      .expect(201);
    const vm2 = await request(app)
      .post('/api/vms')
      .set(ADMIN_HEADERS)
      .send({ name: 'c-vm2', tenantId: 'cons-t', vcpu: 2, ramGb: 4, osImageId: 'ubuntu-24.04-lts' })
      .expect(201);
    const vm3 = await request(app)
      .post('/api/vms')
      .set(ADMIN_HEADERS)
      .send({ name: 'c-vm3', tenantId: 'cons-t', vcpu: 4, ramGb: 4, osImageId: 'ubuntu-24.04-lts' })
      .expect(201);

    await request(app)
      .patch(`/api/vms/${vm2.body.vm.id}`)
      .set(ADMIN_HEADERS)
      .send({ action: 'migrate', targetHostId: 'host-02' })
      .expect(200);
    await request(app)
      .patch(`/api/vms/${vm3.body.vm.id}`)
      .set(ADMIN_HEADERS)
      .send({ action: 'migrate', targetHostId: 'host-03' })
      .expect(200);

    const planRes = await request(app)
      .post('/api/admin/consolidation/plan')
      .set(ADMIN_HEADERS)
      .expect(200);

    expect(planRes.body.canConsolidate).toBe(true);
    expect(planRes.body.activeHostsBefore).toBe(3);
    expect(planRes.body.activeHostsAfter).toBe(1);
    expect(planRes.body.standbyHostIds).toEqual(['host-02', 'host-03']);
    expect(planRes.body.migrations.length).toBe(2);
    expect(planRes.body.wattsSaved).toBeGreaterThan(0);
    expect(planRes.body.dailyKwhSaved).toBeGreaterThan(0);
    expect(planRes.body.monthlyKwhSaved).toBeGreaterThan(0);
    expect(planRes.body.monthlyInrSaved).toBeGreaterThan(0);
    expect(planRes.body.co2KgSavedPerMonth).toBeGreaterThan(0);

    // Stale fingerprint rejected with 409 CONSOLIDATION_STALE_STATE
    const staleRes = await request(app)
      .post('/api/admin/consolidation/apply')
      .set(ADMIN_HEADERS)
      .send({ planFingerprint: '0000stale0000000' })
      .expect(409);
    expect(staleRes.body.code).toBe('CONSOLIDATION_STALE_STATE');

    // Apply valid plan
    const applyRes = await request(app)
      .post('/api/admin/consolidation/apply')
      .set(ADMIN_HEADERS)
      .send({
        planFingerprint: planRes.body.planFingerprint,
        migrations: planRes.body.migrations,
      })
      .expect(200);
    expect(applyRes.body.appliedCount).toBe(2);
    expect(applyRes.body.events.every((e: { eventType: string; reason: string }) =>
      e.eventType === 'MIGRATED' && e.reason === 'consolidation',
    )).toBe(true);

    // All 3 VMs are now on host-01, and billing intervals remain uninterrupted (1 ongoing interval each)
    const hostsAfter = await request(app).get('/api/hosts').set(ADMIN_HEADERS).expect(200);
    expect(hostsAfter.body[0].runningVmCount).toBe(3);
    expect(hostsAfter.body[1].runningVmCount).toBe(0);
    expect(hostsAfter.body[2].runningVmCount).toBe(0);

    const billRes = await request(app)
      .get('/api/tenants/cons-t/bill')
      .set(ADMIN_HEADERS)
      .expect(200);
    expect(billRes.body.vms).toHaveLength(3);
    for (const vmBill of billRes.body.vms as Array<{ vmId: string; intervals: Array<{ isOngoing: boolean }> }>) {
      expect(vmBill.intervals).toHaveLength(1);
      expect(vmBill.intervals[0].isOngoing).toBe(true);
    }
    expect(vm1.body.vm.id).toBeTruthy();
  });

  it('Auto-scaling groups enforce tenant isolation, provision minReplicas, obey hysteresis, and return 409 when blocked', async () => {
    await request(app).get('/api/autoscale-groups').expect(401);

    // Tenant cannot create group for another tenant
    await request(app)
      .post('/api/autoscale-groups')
      .set(tenantHeaders('cs-3a'))
      .send({
        name: 'spoof-asg',
        tenantId: 'cs-3b',
        osImageId: 'ubuntu-24.04-lts',
        vcpuPerReplica: 2,
        ramGbPerReplica: 4,
        minReplicas: 1,
        maxReplicas: 3,
        targetCpuPct: 60,
      })
      .expect(403);

    // Create group for cs-3a (quota maxVcpu=24, maxRamGb=32) with 12 vCPU / 16 GB per replica -> max 2 replicas fit quota!
    const created = await request(app)
      .post('/api/autoscale-groups')
      .set(tenantHeaders('cs-3a'))
      .send({
        name: 'os-lab-workers',
        osImageId: 'ubuntu-24.04-lts',
        vcpuPerReplica: 12,
        ramGbPerReplica: 16,
        minReplicas: 1,
        maxReplicas: 3,
        targetCpuPct: 60,
      })
      .expect(201);

    const groupId = created.body.group.id as string;
    expect(created.body.group.activeReplicas).toBe(1);
    expect(created.body.group.scaleOutThreshold).toBe(70); // 60 + 10
    expect(created.body.group.scaleInThreshold).toBe(45); // 60 - 15
    expect(created.body.vms).toHaveLength(1);
    expect(created.body.events.map((e: { eventType: string }) => e.eventType)).toEqual([
      'CREATED',
      'AUTOSCALE_OUT',
      'STARTED',
    ]);

    // Other tenant cs-3b sees 0 groups and gets 403 trying to evaluate cs-3a's group
    const listOther = await request(app)
      .get('/api/autoscale-groups')
      .set(tenantHeaders('cs-3b'))
      .expect(200);
    expect(listOther.body.groups).toEqual([]);

    await request(app)
      .post(`/api/autoscale-groups/${groupId}/evaluate`)
      .set(tenantHeaders('cs-3b'))
      .send({ simulatedLoadPct: 90 })
      .expect(403);

    // Within hysteresis band [45, 70] -> steady
    const steady = await request(app)
      .post(`/api/autoscale-groups/${groupId}/evaluate`)
      .set(tenantHeaders('cs-3a'))
      .send({ simulatedLoadPct: 70 })
      .expect(200);
    expect(steady.body.outcome).toBe('steady');
    expect(steady.body.delta).toBe(0);
    expect(steady.body.activeReplicas).toBe(1);

    // Above scaleOutThreshold (80 > 70) -> scales out +1 (24 vCPU, 32 GB total)
    const scaleOut = await request(app)
      .post(`/api/autoscale-groups/${groupId}/evaluate`)
      .set(tenantHeaders('cs-3a'))
      .send({ simulatedLoadPct: 80 })
      .expect(200);
    expect(scaleOut.body.outcome).toBe('scaled_out');
    expect(scaleOut.body.delta).toBe(1);
    expect(scaleOut.body.activeReplicas).toBe(2);
    expect(scaleOut.body.events.map((e: { eventType: string }) => e.eventType)).toEqual([
      'CREATED',
      'AUTOSCALE_OUT',
      'STARTED',
    ]);
    const secondReplicaId = scaleOut.body.affectedVms[0].id as string;

    // Attempt 3rd replica at 90% load -> blocked by cs-3a quota (24/24 vCPU, 32/32 GB) -> 409 TENANT_QUOTA_EXCEEDED
    const blocked = await request(app)
      .post(`/api/autoscale-groups/${groupId}/evaluate`)
      .set(tenantHeaders('cs-3a'))
      .send({ simulatedLoadPct: 90 })
      .expect(409);
    expect(blocked.body.code).toBe('TENANT_QUOTA_EXCEEDED');

    // Below scaleInThreshold (30 < 45) -> scales in -1 newest replica (secondReplicaId)
    const scaleIn = await request(app)
      .post(`/api/autoscale-groups/${groupId}/evaluate`)
      .set(tenantHeaders('cs-3a'))
      .send({ simulatedLoadPct: 30 })
      .expect(200);
    expect(scaleIn.body.outcome).toBe('scaled_in');
    expect(scaleIn.body.delta).toBe(-1);
    expect(scaleIn.body.activeReplicas).toBe(1);
    expect(scaleIn.body.affectedVms[0].id).toBe(secondReplicaId);
    expect(scaleIn.body.affectedVms[0].status).toBe('TERMINATED');
    expect(scaleIn.body.events.map((e: { eventType: string }) => e.eventType)).toEqual([
      'AUTOSCALE_IN',
      'TERMINATED',
    ]);
  });

  it('POST /api/sizer/recommend publicly sizes Docker, ML, Windows, and lightweight prompts, rejecting empty prompts with 400', async () => {
    const cases = [
      {
        prompt: 'Docker microservices lab for 30 students on Ubuntu',
        expectedOs: 'ubuntu-24.04-lts',
        minVcpu: 4,
      },
      {
        prompt: 'PyTorch deep learning neural training notebook',
        expectedOs: 'ubuntu-24.04-lts',
        minVcpu: 8,
      },
      {
        prompt: 'Windows Server .NET GUI enterprise lab',
        expectedOs: 'windows-server-2022-lab',
        minVcpu: 2,
      },
      {
        prompt: 'Minimal lightweight Alpine sandbox CLI',
        expectedOs: 'alpine-3.20-micro',
        minVcpu: 1,
      },
    ];

    for (const c of cases) {
      const res = await request(app)
        .post('/api/sizer/recommend')
        .send({ prompt: c.prompt })
        .expect(200);

      expect(res.body.osImageId).toBe(c.expectedOs);
      expect(res.body.vcpu).toBeGreaterThanOrEqual(c.minVcpu);
      expect(res.body.ramGb).toBeGreaterThanOrEqual(1);
      expect(['high', 'medium', 'low']).toContain(res.body.confidence);
      expect(typeof res.body.rationale).toBe('string');
      expect(res.body.estimatedHourlyCostInr).toBeCloseTo(
        res.body.vcpu * 3 + res.body.ramGb * 0.5,
        2,
      );
    }

    const emptyErr = await request(app)
      .post('/api/sizer/recommend')
      .send({ prompt: '   ' })
      .expect(400);
    expect(emptyErr.body.code).toBe('INVALID_INPUT');
  });

  it('ABES Lab Controls enforce admin-only mutations, exam-mode lock, and batch quotas across create & restart', async () => {
    // Tenant gets 403 on admin ABES endpoints
    await request(app)
      .patch('/api/admin/abes/exam-mode')
      .set(tenantHeaders('cs-3a'))
      .send({ enabled: true })
      .expect(403);
    await request(app)
      .put('/api/admin/abes/quotas/cs-3a')
      .set(tenantHeaders('cs-3a'))
      .send({ maxVcpu: 99, maxRamGb: 99 })
      .expect(403);

    // Tenant GET /api/abes/lab-controls returns ownQuota + ownUsage
    const tenantControls = await request(app)
      .get('/api/abes/lab-controls')
      .set(tenantHeaders('cs-3a'))
      .expect(200);
    expect(tenantControls.body.examMode).toEqual({ enabled: false, allowedTenant: 'exam-cell' });
    expect(tenantControls.body.ownQuota).toMatchObject({
      tenantId: 'cs-3a',
      maxVcpu: 24,
      maxRamGb: 32,
    });

    // Update cs-3a quota to a strict cap (8 vCPU, 16 GB RAM)
    const updatedQuota = await request(app)
      .put('/api/admin/abes/quotas/cs-3a')
      .set(ADMIN_HEADERS)
      .send({ label: 'CS-3A Tight Cap', maxVcpu: 8, maxRamGb: 16 })
      .expect(200);
    expect(updatedQuota.body.quota).toMatchObject({
      tenantId: 'cs-3a',
      maxVcpu: 8,
      maxRamGb: 16,
    });

    // cs-3a creates 1 VM (6 vCPU, 8 GB) -> OK
    const vm1 = await request(app)
      .post('/api/vms')
      .set(tenantHeaders('cs-3a'))
      .send({ name: 'cs3a-1', vcpu: 6, ramGb: 8, osImageId: 'ubuntu-24.04-lts' })
      .expect(201);

    // cs-3a tries 2nd VM (4 vCPU, 4 GB) -> 6+4=10 > 8 -> 409 TENANT_QUOTA_EXCEEDED
    const quotaCreateErr = await request(app)
      .post('/api/vms')
      .set(tenantHeaders('cs-3a'))
      .send({ name: 'cs3a-2', vcpu: 4, ramGb: 4, osImageId: 'ubuntu-24.04-lts' })
      .expect(409);
    expect(quotaCreateErr.body.code).toBe('TENANT_QUOTA_EXCEEDED');

    // Stop vm1 -> create vm2 (4 vCPU, 4 GB) -> now restart vm1 -> 4+6=10 > 8 -> 409 TENANT_QUOTA_EXCEEDED on start!
    await request(app)
      .patch(`/api/vms/${vm1.body.vm.id}`)
      .set(tenantHeaders('cs-3a'))
      .send({ action: 'stop' })
      .expect(200);

    const vm2 = await request(app)
      .post('/api/vms')
      .set(tenantHeaders('cs-3a'))
      .send({ name: 'cs3a-2', vcpu: 4, ramGb: 4, osImageId: 'ubuntu-24.04-lts' })
      .expect(201);

    const quotaStartErr = await request(app)
      .patch(`/api/vms/${vm1.body.vm.id}`)
      .set(tenantHeaders('cs-3a'))
      .send({ action: 'start' })
      .expect(409);
    expect(quotaStartErr.body.code).toBe('TENANT_QUOTA_EXCEEDED');

    // Custom tenant with NO row in lab_quotas can provision up to single-host ceiling (24 vCPU, 32 GB)
    await request(app)
      .post('/api/vms')
      .set(tenantHeaders('custom-lab-x'))
      .send({ name: 'custom-big', vcpu: 24, ramGb: 32, osImageId: 'ubuntu-24.04-lts' })
      .expect(201);

    // Enable ABES Exam Mode -> locks out cs-3a on both create AND start, while allowing exam-cell
    await request(app)
      .patch('/api/admin/abes/exam-mode')
      .set(ADMIN_HEADERS)
      .send({ enabled: true, allowedTenant: 'exam-cell' })
      .expect(200);

    const examCreateErr = await request(app)
      .post('/api/vms')
      .set(tenantHeaders('cs-3a'))
      .send({ name: 'blocked-create', vcpu: 1, ramGb: 1, osImageId: 'ubuntu-24.04-lts' })
      .expect(409);
    expect(examCreateErr.body.code).toBe('EXAM_MODE_LOCKED');

    // Stop vm2 so cs-3a is below quota, then attempt restart -> blocked by EXAM_MODE_LOCKED
    await request(app)
      .patch(`/api/vms/${vm2.body.vm.id}`)
      .set(tenantHeaders('cs-3a'))
      .send({ action: 'stop' })
      .expect(200);

    const examStartErr = await request(app)
      .patch(`/api/vms/${vm2.body.vm.id}`)
      .set(tenantHeaders('cs-3a'))
      .send({ action: 'start' })
      .expect(409);
    expect(examStartErr.body.code).toBe('EXAM_MODE_LOCKED');

    // exam-cell provisions freely during exam mode
    await request(app)
      .post('/api/vms')
      .set(tenantHeaders('exam-cell'))
      .send({ name: 'exam-runner-1', vcpu: 4, ramGb: 8, osImageId: 'ubuntu-24.04-lts' })
      .expect(201);
  });
});
