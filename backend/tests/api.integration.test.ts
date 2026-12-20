import type { Express } from 'express';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { migrate } from '../src/db/migrate.js';
import { closePool, query } from '../src/db/pool.js';

const ADMIN_HEADERS = { 'X-Role': 'admin' };
const tenantHeaders = (tenantId: string) => ({
  'X-Role': 'tenant',
  'X-Tenant-Id': tenantId,
});

describe('NimbusLab Core REST API Integration & Tenant Isolation', () => {
  let app: Express;

  beforeAll(async () => {
    process.env.DATABASE_URL = 'pglite://memory://';
    process.env.STUDENT_ROLL_NO = '2026-TEST-042';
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
  });

  afterAll(async () => {
    await closePool();
  });

  it('GET /health returns { roll_no, problem: 1, commit } and GET /api/config returns central parameters', async () => {
    const health = await request(app).get('/health');
    expect(health.status).toBe(200);
    expect(health.body).toMatchObject({
      roll_no: '2026-TEST-042',
      problem: 1,
    });
    expect(typeof health.body.commit).toBe('string');
    expect(health.body.commit.length).toBeGreaterThan(0);

    const cfgRes = await request(app).get('/api/config');
    expect(cfgRes.status).toBe(200);
    expect(cfgRes.body.cluster).toMatchObject({
      hostCount: 4,
      physicalCoresPerHost: 16,
      physicalRamGbPerHost: 32,
      cpuOvercommitRatio: 1.5,
      ramOvercommitRatio: 1.0,
      virtualVcpuPerHost: 24,
      virtualRamGbPerHost: 32,
    });
    expect(cfgRes.body.placementPolicy).toBe('best-fit');
    expect(cfgRes.body.billing).toMatchObject({
      vcpuPerHourRate: 3,
      ramGbPerHourRate: 0.5,
    });
    expect(cfgRes.body.osImages.length).toBeGreaterThanOrEqual(4);
  });

  it('GET /api/hosts returns 4 hosts and scopes embedded vms array by caller role', async () => {
    await request(app)
      .post('/api/vms')
      .set(tenantHeaders('alpha'))
      .send({ name: 'alpha-vm', vcpu: 2, ramGb: 4, osImageId: 'ubuntu-24.04-lts' })
      .expect(201);

    await request(app)
      .post('/api/vms')
      .set(tenantHeaders('beta'))
      .send({ name: 'beta-vm', vcpu: 2, ramGb: 4, osImageId: 'debian-12-bookworm' })
      .expect(201);

    // Unauthenticated caller sees host capacity metrics but zero VM metadata
    const publicHosts = await request(app).get('/api/hosts').expect(200);
    expect(publicHosts.body).toHaveLength(4);
    expect(publicHosts.body[0].usedVcpu).toBe(4);
    expect(publicHosts.body[0].freeVcpu).toBe(20);
    expect(publicHosts.body[0].vms).toEqual([]);

    // Tenant alpha sees only alpha VMs
    const alphaHosts = await request(app).get('/api/hosts').set(tenantHeaders('alpha')).expect(200);
    const alphaVms = alphaHosts.body.flatMap((h: { vms: Array<{ tenantId: string }> }) => h.vms);
    expect(alphaVms).toHaveLength(1);
    expect(alphaVms[0].tenantId).toBe('alpha');

    // Admin sees all VMs
    const adminHosts = await request(app).get('/api/hosts').set(ADMIN_HEADERS).expect(200);
    const adminVms = adminHosts.body.flatMap((h: { vms: Array<{ tenantId: string }> }) => h.vms);
    expect(adminVms).toHaveLength(2);
  });

  it('POST /api/vms supports field aliases and returns exact capacity/OS rejection payloads', async () => {
    // Aliases: tenant_id, ram_gb, os_image_id
    const res1 = await request(app)
      .post('/api/vms')
      .set(ADMIN_HEADERS)
      .send({
        name: 'alias-snake',
        tenant_id: 'alpha',
        vcpu: 2,
        ram_gb: 4,
        os_image_id: 'alpine-3.20-micro',
      })
      .expect(201);
    expect(res1.body.vm).toMatchObject({
      name: 'alias-snake',
      tenantId: 'alpha',
      vcpu: 2,
      ramGb: 4,
      osImageId: 'alpine-3.20-micro',
      status: 'RUNNING',
    });
    expect(res1.body.placedHostId).toBe('host-01');
    expect(res1.body.policyUsed).toBe('best-fit');

    // Aliases: tenant, ram, osImage
    const res2 = await request(app)
      .post('/api/vms')
      .set(ADMIN_HEADERS)
      .send({
        name: 'alias-short',
        tenant: 'alpha',
        vcpu: 2,
        ram: 4,
        osImage: 'rocky-9-hpc',
      })
      .expect(201);
    expect(res2.body.vm).toMatchObject({
      tenantId: 'alpha',
      ramGb: 4,
      osImageId: 'rocky-9-hpc',
    });

    // OS minimum requirement rejection
    const badOsMin = await request(app)
      .post('/api/vms')
      .set(ADMIN_HEADERS)
      .send({
        name: 'win-under',
        tenantId: 'alpha',
        vcpu: 1,
        ramGb: 2,
        osImageId: 'windows-server-2022-lab',
      })
      .expect(400);
    expect(badOsMin.body.code).toBe('BELOW_OS_MIN_REQUIREMENTS');

    // Exceeds single-host RAM ceiling (never overcommitted)
    const badMax = await request(app)
      .post('/api/vms')
      .set(ADMIN_HEADERS)
      .send({
        name: 'too-much-ram',
        tenantId: 'alpha',
        vcpu: 4,
        ramGb: 33,
        osImageId: 'ubuntu-24.04-lts',
      })
      .expect(409);
    expect(badMax.body.code).toBe('EXCEEDS_MAX_HOST_SPEC');

    // Fill cluster then verify INSUFFICIENT_CAPACITY includes perHost shortfalls
    for (const idx of [1, 2, 3, 4]) {
      await request(app)
        .post('/api/vms')
        .set(ADMIN_HEADERS)
        .send({
          name: `fill-${idx}`,
          tenantId: `fill-t-${idx}`,
          vcpu: 20,
          ramGb: 24,
          osImageId: 'ubuntu-24.04-lts',
        })
        .expect(201);
    }

    const fullErr = await request(app)
      .post('/api/vms')
      .set(ADMIN_HEADERS)
      .send({
        name: 'overflow-fail',
        tenantId: 'alpha',
        vcpu: 10,
        ramGb: 16,
        osImageId: 'ubuntu-24.04-lts',
      })
      .expect(409);
    expect(fullErr.body.code).toBe('INSUFFICIENT_CAPACITY');
    expect(fullErr.body.details.perHost).toHaveLength(4);
  });

  it('PATCH /api/admin/policy switches placement between best-fit and first-fit', async () => {
    const switchFf = await request(app)
      .patch('/api/admin/policy')
      .set(ADMIN_HEADERS)
      .send({ policy: 'first-fit' })
      .expect(200);
    expect(switchFf.body.placementPolicy).toBe('first-fit');

    const cfgAfter = await request(app).get('/api/config').expect(200);
    expect(cfgAfter.body.placementPolicy).toBe('first-fit');

    // Fill host-01 completely, place vm-h2 on host-02, then free half of host-01
    await request(app)
      .post('/api/vms')
      .set(ADMIN_HEADERS)
      .send({ name: 'h1-a', tenantId: 't1', vcpu: 12, ramGb: 16, osImageId: 'ubuntu-24.04-lts' })
      .expect(201);
    const h1b = await request(app)
      .post('/api/vms')
      .set(ADMIN_HEADERS)
      .send({ name: 'h1-b', tenantId: 't1', vcpu: 12, ramGb: 16, osImageId: 'ubuntu-24.04-lts' })
      .expect(201);
    const h2 = await request(app)
      .post('/api/vms')
      .set(ADMIN_HEADERS)
      .send({ name: 'h2-tight', tenantId: 't1', vcpu: 14, ramGb: 20, osImageId: 'ubuntu-24.04-lts' })
      .expect(201);
    expect(h2.body.placedHostId).toBe('host-02');

    await request(app)
      .patch(`/api/vms/${h1b.body.vm.id}`)
      .set(ADMIN_HEADERS)
      .send({ action: 'stop' })
      .expect(200);
    // Now host-01 free=(12, 16), host-02 free=(10, 12), host-03 free=(24, 32)
    // Under first-fit, (4, 4) picks host-01 (lowest index, even though host-02 is tighter)
    const ffVm = await request(app)
      .post('/api/vms')
      .set(ADMIN_HEADERS)
      .send({ name: 'ff-vm', tenantId: 't1', vcpu: 4, ramGb: 4, osImageId: 'ubuntu-24.04-lts' })
      .expect(201);
    expect(ffVm.body.placedHostId).toBe('host-01');
    expect(ffVm.body.policyUsed).toBe('first-fit');

    // Stop ff-vm so host-01 free=(12, 16) again, host-02 free=(10, 12)
    await request(app)
      .patch(`/api/vms/${ffVm.body.vm.id}`)
      .set(ADMIN_HEADERS)
      .send({ action: 'stop' })
      .expect(200);

    // Invalid policy rejected with 400
    await request(app)
      .patch('/api/admin/policy')
      .set(ADMIN_HEADERS)
      .send({ policy: 'round-robin' })
      .expect(400);

    // Switch back to best-fit: (4, 4) now picks host-02 (tightest fit: 10, 12 < 12, 16)
    await request(app)
      .patch('/api/admin/policy')
      .set(ADMIN_HEADERS)
      .send({ policy: 'best-fit' })
      .expect(200);

    const bfVm = await request(app)
      .post('/api/vms')
      .set(ADMIN_HEADERS)
      .send({ name: 'bf-vm', tenantId: 't1', vcpu: 4, ramGb: 4, osImageId: 'ubuntu-24.04-lts' })
      .expect(201);
    expect(bfVm.body.placedHostId).toBe('host-02');
    expect(bfVm.body.policyUsed).toBe('best-fit');
  });

  it('PATCH /api/vms/:id executes lifecycle transitions and admin live migration with event log + billing', async () => {
    const created = await request(app)
      .post('/api/vms')
      .set(tenantHeaders('acme'))
      .send({ name: 'web-1', vcpu: 4, ramGb: 8, osImageId: 'ubuntu-24.04-lts' })
      .expect(201);
    const vmId = created.body.vm.id as string;
    expect(created.body.vm.hostId).toBe('host-01');

    // Admin live migrates RUNNING VM to host-03
    const migrated = await request(app)
      .patch(`/api/vms/${vmId}`)
      .set(ADMIN_HEADERS)
      .send({ action: 'migrate', targetHostId: 'host-03' })
      .expect(200);
    expect(migrated.body.vm.hostId).toBe('host-03');
    expect(migrated.body.events[0]).toMatchObject({
      eventType: 'MIGRATED',
      fromHostId: 'host-01',
      toHostId: 'host-03',
    });

    // Same-host migration rejected 400
    const sameHost = await request(app)
      .patch(`/api/vms/${vmId}`)
      .set(ADMIN_HEADERS)
      .send({ action: 'migrate', targetHostId: 'host-03' })
      .expect(400);
    expect(sameHost.body.code).toBe('SAME_HOST_MIGRATION');

    // Tenant stops VM -> live migration on STOPPED VM rejected 409
    await request(app)
      .patch(`/api/vms/${vmId}`)
      .set(tenantHeaders('acme'))
      .send({ action: 'stop' })
      .expect(200);

    const migrateStopped = await request(app)
      .patch(`/api/vms/${vmId}`)
      .set(ADMIN_HEADERS)
      .send({ action: 'migrate', targetHostId: 'host-02' })
      .expect(409);
    expect(migrateStopped.body.code).toBe('MIGRATION_REQUIRES_RUNNING');

    // Tenant starts VM -> stays on host-03, then terminates
    const started = await request(app)
      .patch(`/api/vms/${vmId}`)
      .set(tenantHeaders('acme'))
      .send({ action: 'start' })
      .expect(200);
    expect(started.body.vm.hostId).toBe('host-03');
    expect(started.body.vm.status).toBe('RUNNING');

    await request(app)
      .patch(`/api/vms/${vmId}`)
      .set(tenantHeaders('acme'))
      .send({ action: 'terminate' })
      .expect(200);

    // Audit log & tenant bill
    const eventsRes = await request(app)
      .get(`/api/events?vmId=${vmId}`)
      .set(tenantHeaders('acme'))
      .expect(200);
    const types = eventsRes.body.events.map((e: { eventType: string }) => e.eventType);
    expect(types).toContain('CREATED');
    expect(types).toContain('STARTED');
    expect(types).toContain('MIGRATED');
    expect(types).toContain('STOPPED');
    expect(types).toContain('TERMINATED');

    const billRes = await request(app)
      .get('/api/tenants/acme/bill')
      .set(tenantHeaders('acme'))
      .expect(200);
    expect(billRes.body.tenantId).toBe('acme');
    expect(billRes.body.vms).toHaveLength(1);
    expect(billRes.body.vms[0].intervals).toHaveLength(2);

    // Zero-VM tenant bill -> 200 with 0s
    const emptyBill = await request(app)
      .get('/api/tenants/empty-tenant/bill')
      .set(tenantHeaders('empty-tenant'))
      .expect(200);
    expect(emptyBill.body.totalCostInr).toBe(0);
    expect(emptyBill.body.vms).toEqual([]);

    // Invalid as_of -> 400 INVALID_AS_OF
    const badBill = await request(app)
      .get('/api/tenants/acme/bill?as_of=not-a-timestamp')
      .set(tenantHeaders('acme'))
      .expect(400);
    expect(badBill.body.code).toBe('INVALID_AS_OF');
  });

  it('enforces strict 401 auth and 403 tenant isolation across all endpoints', async () => {
    // Seed a VM owned by tenant alpha
    const alphaRes = await request(app)
      .post('/api/vms')
      .set(tenantHeaders('alpha'))
      .send({ name: 'alpha-secret', vcpu: 2, ramGb: 2, osImageId: 'ubuntu-24.04-lts' })
      .expect(201);
    const alphaVmId = alphaRes.body.vm.id as string;

    // 401 cases
    await request(app).get('/api/vms').expect(401);
    await request(app).get('/api/events').expect(401);
    await request(app).get('/api/tenants/alpha/bill').expect(401);
    await request(app).patch('/api/admin/policy').send({ policy: 'first-fit' }).expect(401);
    await request(app).get('/api/vms').set({ 'X-Role': 'superadmin' }).expect(401);
    await request(app).get('/api/vms').set({ 'X-Role': 'tenant' }).expect(401);

    // 403 tenant isolation cases for tenant beta
    const beta = tenantHeaders('beta');

    // Cannot list alpha's VMs or events
    await request(app).get('/api/vms?tenantId=alpha').set(beta).expect(403);
    await request(app).get('/api/events?tenantId=alpha').set(beta).expect(403);

    // Unfiltered GET /api/vms & GET /api/events for beta returns zero alpha records
    const betaVms = await request(app).get('/api/vms').set(beta).expect(200);
    expect(betaVms.body.vms).toEqual([]);
    const betaEvents = await request(app).get('/api/events').set(beta).expect(200);
    expect(betaEvents.body.events).toEqual([]);

    // Cannot read alpha's bill
    await request(app).get('/api/tenants/alpha/bill').set(beta).expect(403);

    // Cannot provision VM for alpha
    await request(app)
      .post('/api/vms')
      .set(beta)
      .send({
        name: 'spoofed',
        tenantId: 'alpha',
        vcpu: 1,
        ramGb: 1,
        osImageId: 'ubuntu-24.04-lts',
      })
      .expect(403);

    // Cannot stop/start/terminate alpha's VM
    await request(app).patch(`/api/vms/${alphaVmId}`).set(beta).send({ action: 'stop' }).expect(403);
    await request(app).patch(`/api/vms/${alphaVmId}`).set(beta).send({ action: 'terminate' }).expect(403);

    // Tenant alpha cannot live-migrate even its OWN VM, nor switch placement policy
    await request(app)
      .patch(`/api/vms/${alphaVmId}`)
      .set(tenantHeaders('alpha'))
      .send({ action: 'migrate', targetHostId: 'host-02' })
      .expect(403);
    await request(app)
      .patch('/api/admin/policy')
      .set(tenantHeaders('alpha'))
      .send({ policy: 'first-fit' })
      .expect(403);
  });
});
