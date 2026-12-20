import { getConfig } from '../config.js';
import { withTransaction } from './pool.js';

export async function migrate(): Promise<void> {
  const cfg = getConfig();

  await withTransaction(async (client) => {
    await client.query(`
      CREATE TABLE IF NOT EXISTS hosts (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        sort_order INTEGER NOT NULL,
        physical_cores INTEGER NOT NULL,
        physical_ram_gb INTEGER NOT NULL,
        virtual_vcpu INTEGER NOT NULL,
        virtual_ram_gb INTEGER NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS system_settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS vms (
        id UUID PRIMARY KEY,
        name TEXT NOT NULL,
        tenant_id TEXT NOT NULL,
        host_id TEXT NOT NULL REFERENCES hosts(id),
        vcpu INTEGER NOT NULL CHECK (vcpu >= 1),
        ram_gb DOUBLE PRECISION NOT NULL CHECK (ram_gb >= 1),
        os_image_id TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('RUNNING', 'STOPPED', 'TERMINATED')),
        autoscale_group_id UUID NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_vms_tenant_id ON vms (tenant_id);
    `);
    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_vms_host_status ON vms (host_id, status);
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS vm_events (
        id BIGSERIAL PRIMARY KEY,
        vm_id UUID NOT NULL REFERENCES vms(id),
        tenant_id TEXT NOT NULL,
        event_type TEXT NOT NULL CHECK (
          event_type IN (
            'CREATED',
            'STARTED',
            'STOPPED',
            'MIGRATED',
            'TERMINATED',
            'AUTOSCALE_OUT',
            'AUTOSCALE_IN'
          )
        ),
        host_id TEXT NOT NULL,
        from_host_id TEXT NULL,
        to_host_id TEXT NULL,
        vcpu INTEGER NOT NULL,
        ram_gb DOUBLE PRECISION NOT NULL,
        actor TEXT NOT NULL,
        reason TEXT NULL,
        occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_vm_events_vm_occurred
      ON vm_events (vm_id, occurred_at, id);
    `);
    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_vm_events_tenant_occurred
      ON vm_events (tenant_id, occurred_at);
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS lab_quotas (
        tenant_id TEXT PRIMARY KEY,
        label TEXT NOT NULL,
        max_vcpu INTEGER NOT NULL,
        max_ram_gb INTEGER NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS autoscale_groups (
        id UUID PRIMARY KEY,
        name TEXT NOT NULL,
        tenant_id TEXT NOT NULL,
        os_image_id TEXT NOT NULL,
        vcpu_per_replica INTEGER NOT NULL,
        ram_gb_per_replica DOUBLE PRECISION NOT NULL,
        min_replicas INTEGER NOT NULL,
        max_replicas INTEGER NOT NULL,
        target_cpu_pct INTEGER NOT NULL,
        current_load_pct INTEGER NOT NULL DEFAULT 30,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    // Seed physical hosts from config/nimbus.parameters.json (idempotent)
    for (let i = 0; i < cfg.cluster.hostIds.length; i += 1) {
      const hostId = cfg.cluster.hostIds[i];
      const hostName = `Host ${String(i + 1).padStart(2, '0')}`;
      await client.query(
        `
        INSERT INTO hosts (
          id, name, sort_order, physical_cores, physical_ram_gb, virtual_vcpu, virtual_ram_gb
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7)
        ON CONFLICT (id) DO NOTHING
        `,
        [
          hostId,
          hostName,
          i + 1,
          cfg.cluster.physicalCoresPerHost,
          cfg.cluster.physicalRamGbPerHost,
          cfg.cluster.virtualVcpuPerHost,
          cfg.cluster.virtualRamGbPerHost,
        ],
      );
    }

    // Seed default system settings (preserving admin updates across restarts)
    const defaultSettings: Array<[string, string]> = [
      ['placement_policy', cfg.placement.defaultPolicy],
      ['exam_mode_enabled', 'false'],
      ['exam_mode_allowed_tenant', 'exam-cell'],
    ];

    for (const [key, value] of defaultSettings) {
      await client.query(
        `
        INSERT INTO system_settings (key, value)
        VALUES ($1, $2)
        ON CONFLICT (key) DO NOTHING
        `,
        [key, value],
      );
    }

    // Seed ABES lab batch quotas from config/nimbus.parameters.json
    for (const quota of cfg.abesLabPresets.defaultBatchQuotas) {
      await client.query(
        `
        INSERT INTO lab_quotas (tenant_id, label, max_vcpu, max_ram_gb)
        VALUES ($1, $2, $3, $4)
        ON CONFLICT (tenant_id) DO NOTHING
        `,
        [quota.tenantId, quota.label, quota.maxVcpu, quota.maxRamGb],
      );
    }
  });
}
