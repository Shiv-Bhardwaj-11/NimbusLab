import { query, withTransaction } from '../db/pool.js';
import type { AuthContext } from '../middleware/auth.js';
import { badRequest } from './errors.js';
import { readClusterSettings, round2, type LabQuotaRow } from './placement.js';

export interface ExamModeState {
  enabled: boolean;
  allowedTenant: string;
}

export interface TenantLiveUsage {
  tenantId: string;
  usedVcpu: number;
  usedRamGb: number;
  runningVmCount: number;
}

export interface LabQuotaDto {
  tenantId: string;
  label: string;
  maxVcpu: number;
  maxRamGb: number;
  usedVcpu: number;
  usedRamGb: number;
  runningVmCount: number;
  updatedAt: string;
}

export interface AbesLabControlsResponse {
  examMode: ExamModeState;
  quotas: LabQuotaDto[];
  ownQuota?: LabQuotaDto | null;
  ownUsage?: TenantLiveUsage;
  tenantUsage?: TenantLiveUsage[];
}

interface UsageAggregateRow {
  tenant_id: string;
  used_vcpu: string | number;
  used_ram_gb: string | number;
  running_vm_count: string | number;
}

const TENANT_ID_REGEX = /^[a-zA-Z0-9_-]{1,64}$/;

function toIsoString(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function mapQuotaWithUsage(
  row: LabQuotaRow,
  usageMap: Map<string, TenantLiveUsage>,
): LabQuotaDto {
  const usage = usageMap.get(row.tenant_id);
  return {
    tenantId: row.tenant_id,
    label: row.label,
    maxVcpu: Number(row.max_vcpu),
    maxRamGb: Number(row.max_ram_gb),
    usedVcpu: usage ? usage.usedVcpu : 0,
    usedRamGb: usage ? usage.usedRamGb : 0,
    runningVmCount: usage ? usage.runningVmCount : 0,
    updatedAt: toIsoString(row.updated_at),
  };
}

export async function getAbesLabControls(auth: AuthContext): Promise<AbesLabControlsResponse> {
  const settings = await readClusterSettings({ query });
  const examMode: ExamModeState = {
    enabled: settings.examModeEnabled,
    allowedTenant: settings.examModeAllowedTenant,
  };

  if (auth.role === 'admin') {
    const [quotasRes, usageRes] = await Promise.all([
      query<LabQuotaRow>('SELECT * FROM lab_quotas ORDER BY tenant_id ASC'),
      query<UsageAggregateRow>(
        `
        SELECT
          tenant_id,
          COALESCE(SUM(vcpu), 0) AS used_vcpu,
          COALESCE(SUM(ram_gb), 0) AS used_ram_gb,
          COUNT(*) AS running_vm_count
        FROM vms
        WHERE status = 'RUNNING'
        GROUP BY tenant_id
        ORDER BY tenant_id ASC
        `,
      ),
    ]);

    const usageMap = new Map<string, TenantLiveUsage>();
    for (const row of usageRes.rows) {
      usageMap.set(row.tenant_id, {
        tenantId: row.tenant_id,
        usedVcpu: Number(row.used_vcpu),
        usedRamGb: round2(Number(row.used_ram_gb)),
        runningVmCount: Number(row.running_vm_count),
      });
    }

    const quotas = quotasRes.rows.map((row) => mapQuotaWithUsage(row, usageMap));
    return {
      examMode,
      quotas,
      tenantUsage: Array.from(usageMap.values()),
    };
  }

  const tenantId = auth.tenantId!;
  const [quotaRes, usageRes] = await Promise.all([
    query<LabQuotaRow>('SELECT * FROM lab_quotas WHERE tenant_id = $1', [tenantId]),
    query<UsageAggregateRow>(
      `
      SELECT
        tenant_id,
        COALESCE(SUM(vcpu), 0) AS used_vcpu,
        COALESCE(SUM(ram_gb), 0) AS used_ram_gb,
        COUNT(*) AS running_vm_count
      FROM vms
      WHERE status = 'RUNNING' AND tenant_id = $1
      GROUP BY tenant_id
      `,
      [tenantId],
    ),
  ]);

  const usageRow = usageRes.rows[0];
  const ownUsage: TenantLiveUsage = {
    tenantId,
    usedVcpu: usageRow ? Number(usageRow.used_vcpu) : 0,
    usedRamGb: usageRow ? round2(Number(usageRow.used_ram_gb)) : 0,
    runningVmCount: usageRow ? Number(usageRow.running_vm_count) : 0,
  };
  const usageMap = new Map<string, TenantLiveUsage>([[tenantId, ownUsage]]);
  const ownQuota = quotaRes.rows[0] ? mapQuotaWithUsage(quotaRes.rows[0], usageMap) : null;

  return {
    examMode,
    quotas: ownQuota ? [ownQuota] : [],
    ownQuota,
    ownUsage,
  };
}

export async function updateExamMode(params: {
  enabled: unknown;
  allowedTenant?: unknown;
}): Promise<{ examMode: ExamModeState }> {
  if (typeof params.enabled !== 'boolean') {
    throw badRequest(
      'INVALID_INPUT',
      'Invalid exam mode input',
      'Field "enabled" must be a boolean.',
    );
  }

  let allowedTenant: string | undefined;
  if (params.allowedTenant !== undefined) {
    if (typeof params.allowedTenant !== 'string') {
      throw badRequest(
        'INVALID_INPUT',
        'Invalid exam mode input',
        'Field "allowedTenant" must be a valid tenant identifier.',
      );
    }
    const trimmed = params.allowedTenant.trim();
    if (!TENANT_ID_REGEX.test(trimmed)) {
      throw badRequest(
        'INVALID_INPUT',
        'Invalid exam mode input',
        'Field "allowedTenant" must match /^[a-zA-Z0-9_-]{1,64}$/.',
      );
    }
    allowedTenant = trimmed;
  }

  const enabled = params.enabled;

  return withTransaction(async (client) => {
    await client.query(
      `
      INSERT INTO system_settings (key, value, updated_at)
      VALUES ('exam_mode_enabled', $1, NOW())
      ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()
      `,
      [enabled ? 'true' : 'false'],
    );

    if (allowedTenant !== undefined) {
      await client.query(
        `
        INSERT INTO system_settings (key, value, updated_at)
        VALUES ('exam_mode_allowed_tenant', $1, NOW())
        ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()
        `,
        [allowedTenant],
      );
    }

    const settings = await readClusterSettings(client);
    return {
      examMode: {
        enabled: settings.examModeEnabled,
        allowedTenant: settings.examModeAllowedTenant,
      },
    };
  });
}

export async function upsertLabQuota(params: {
  tenantId: unknown;
  label?: unknown;
  maxVcpu: unknown;
  maxRamGb: unknown;
}): Promise<{ quota: LabQuotaDto }> {
  if (typeof params.tenantId !== 'string' || !TENANT_ID_REGEX.test(params.tenantId.trim())) {
    throw badRequest(
      'INVALID_INPUT',
      'Invalid tenant identifier',
      'Parameter "tenantId" must match /^[a-zA-Z0-9_-]{1,64}$/.',
    );
  }
  const tenantId = params.tenantId.trim();

  if (
    typeof params.maxVcpu !== 'number' ||
    !Number.isInteger(params.maxVcpu) ||
    params.maxVcpu < 1
  ) {
    throw badRequest(
      'INVALID_INPUT',
      'Invalid lab quota input',
      'Field "maxVcpu" must be an integer >= 1.',
    );
  }

  if (
    typeof params.maxRamGb !== 'number' ||
    !Number.isInteger(params.maxRamGb) ||
    params.maxRamGb < 1
  ) {
    throw badRequest(
      'INVALID_INPUT',
      'Invalid lab quota input',
      'Field "maxRamGb" must be an integer >= 1.',
    );
  }

  let explicitLabel: string | undefined;
  if (params.label !== undefined) {
    if (typeof params.label !== 'string') {
      throw badRequest(
        'INVALID_INPUT',
        'Invalid lab quota input',
        'Field "label" must be a non-empty string.',
      );
    }
    const trimmed = params.label.trim();
    if (trimmed.length < 1 || trimmed.length > 100) {
      throw badRequest(
        'INVALID_INPUT',
        'Invalid lab quota input',
        'Field "label" must be between 1 and 100 characters.',
      );
    }
    explicitLabel = trimmed;
  }

  const maxVcpu = params.maxVcpu;
  const maxRamGb = params.maxRamGb;

  return withTransaction(async (client) => {
    const existingRes = await client.query<LabQuotaRow>(
      'SELECT * FROM lab_quotas WHERE tenant_id = $1 FOR UPDATE',
      [tenantId],
    );
    const resolvedLabel =
      explicitLabel ?? existingRes.rows[0]?.label ?? `Lab Batch ${tenantId}`;

    const upsertedRes = await client.query<LabQuotaRow>(
      `
      INSERT INTO lab_quotas (tenant_id, label, max_vcpu, max_ram_gb, updated_at)
      VALUES ($1, $2, $3, $4, NOW())
      ON CONFLICT (tenant_id) DO UPDATE
      SET label = EXCLUDED.label,
          max_vcpu = EXCLUDED.max_vcpu,
          max_ram_gb = EXCLUDED.max_ram_gb,
          updated_at = NOW()
      RETURNING *
      `,
      [tenantId, resolvedLabel, maxVcpu, maxRamGb],
    );

    const usageRes = await client.query<UsageAggregateRow>(
      `
      SELECT
        tenant_id,
        COALESCE(SUM(vcpu), 0) AS used_vcpu,
        COALESCE(SUM(ram_gb), 0) AS used_ram_gb,
        COUNT(*) AS running_vm_count
      FROM vms
      WHERE status = 'RUNNING' AND tenant_id = $1
      GROUP BY tenant_id
      `,
      [tenantId],
    );
    const usageRow = usageRes.rows[0];
    const usageMap = new Map<string, TenantLiveUsage>([
      [
        tenantId,
        {
          tenantId,
          usedVcpu: usageRow ? Number(usageRow.used_vcpu) : 0,
          usedRamGb: usageRow ? round2(Number(usageRow.used_ram_gb)) : 0,
          runningVmCount: usageRow ? Number(usageRow.running_vm_count) : 0,
        },
      ],
    ]);

    return {
      quota: mapQuotaWithUsage(upsertedRes.rows[0], usageMap),
    };
  });
}
