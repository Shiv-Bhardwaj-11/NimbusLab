export type PlacementPolicy = 'best-fit' | 'first-fit';
export type VmStatus = 'RUNNING' | 'STOPPED' | 'TERMINATED';
export type VmEventType =
  | 'CREATED'
  | 'STARTED'
  | 'STOPPED'
  | 'MIGRATED'
  | 'TERMINATED'
  | 'AUTOSCALE_OUT'
  | 'AUTOSCALE_IN';

export type PersonaRole = 'admin' | 'tenant';

export interface PersonaState {
  role: PersonaRole;
  tenantId: string;
}

export interface HostShortfall {
  hostId: string;
  freeVcpu: number;
  freeRamGb: number;
  shortfallVcpu: number;
  shortfallRamGb: number;
}

export interface RejectionDetails {
  requested?: { vcpu?: number; ramGb?: number };
  policy?: string;
  excludedHostId?: string;
  targetHostId?: string;
  perHost?: HostShortfall[];
  tenantId?: string;
  label?: string;
  currentUsed?: { vcpu: number; ramGb: number };
  quota?: { maxVcpu: number; maxRamGb: number };
  allowedTenant?: string;
  examModeEnabled?: boolean;
  maxPerHost?: { virtualVcpu: number; virtualRamGb: number };
  [key: string]: unknown;
}

export interface RejectionPayload {
  status: number;
  error: string;
  code: string;
  reason: string;
  details?: RejectionDetails;
}

export class ApiRejectionError extends Error implements RejectionPayload {
  public readonly status: number;
  public readonly error: string;
  public readonly code: string;
  public readonly reason: string;
  public readonly details?: RejectionDetails;

  constructor(payload: RejectionPayload) {
    super(payload.reason || payload.error);
    this.name = 'ApiRejectionError';
    this.status = payload.status;
    this.error = payload.error;
    this.code = payload.code;
    this.reason = payload.reason;
    this.details = payload.details;
  }
}

export interface HealthDto {
  roll_no: string;
  problem: number;
  commit: string;
}

export interface OsImageConfig {
  id: string;
  name: string;
  family: string;
  minVcpu: number;
  minRamGb: number;
  description: string;
}

export interface LabQuotaPreset {
  tenantId: string;
  label: string;
  maxVcpu: number;
  maxRamGb: number;
}

export interface ClusterConfigDto {
  cluster: {
    hostCount: number;
    hostIds: string[];
    physicalCoresPerHost: number;
    physicalRamGbPerHost: number;
    cpuOvercommitRatio: number;
    ramOvercommitRatio: number;
    virtualVcpuPerHost: number;
    virtualRamGbPerHost: number;
  };
  placement: {
    defaultPolicy: PlacementPolicy;
    allowedPolicies: PlacementPolicy[];
  };
  placementPolicy: PlacementPolicy;
  examMode: {
    enabled: boolean;
    allowedTenant: string;
  };
  billing: {
    currency: string;
    currencySymbol: string;
    vcpuPerHourRate: number;
    ramGbPerHourRate: number;
  };
  osImages: OsImageConfig[];
  energyModel: {
    idleHostWatts: number;
    activeBaseWatts: number;
    wattsPerVcpu: number;
    electricityInrPerKwh: number;
    co2KgPerKwh: number;
  };
  abesLabPresets?: {
    defaultBatchQuotas: LabQuotaPreset[];
  };
}

export interface VmDto {
  id: string;
  name: string;
  tenantId: string;
  hostId: string;
  vcpu: number;
  ramGb: number;
  osImageId: string;
  status: VmStatus;
  autoscaleGroupId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface VmEventDto {
  id: number;
  vmId: string;
  tenantId: string;
  eventType: VmEventType;
  hostId: string;
  fromHostId: string | null;
  toHostId: string | null;
  vcpu: number;
  ramGb: number;
  actor: string;
  reason: string | null;
  occurredAt: string;
}

export interface HostDto {
  id: string;
  hostId: string;
  name: string;
  sortOrder: number;
  physicalCores: number;
  physicalRamGb: number;
  virtualVcpu: number;
  virtualRamGb: number;
  usedVcpu: number;
  freeVcpu: number;
  usedRamGb: number;
  freeRamGb: number;
  runningVmCount: number;
  stoppedVmCount: number;
  cpuUtilizationPct: number;
  ramUtilizationPct: number;
  vms: VmDto[];
}

export interface BillingIntervalDto {
  startedAt: string;
  endedAt: string;
  isOngoing: boolean;
  durationHours: number;
  cpuCostInr: number;
  ramCostInr: number;
  costInr: number;
}

export interface VmBillDto {
  vmId: string;
  name: string;
  vcpu: number;
  ramGb: number;
  osImageId: string;
  status: VmStatus;
  totalHours: number;
  totalVcpuHours: number;
  totalRamGbHours: number;
  cpuCostInr: number;
  ramCostInr: number;
  totalCostInr: number;
  intervals: BillingIntervalDto[];
}

export interface TenantBillDto {
  tenantId: string;
  asOf: string;
  currency: string;
  currencySymbol: string;
  rates: {
    vcpuPerHourInr: number;
    ramGbPerHourInr: number;
  };
  totalHours: number;
  totalVcpuHours: number;
  totalRamGbHours: number;
  cpuCostInr: number;
  ramCostInr: number;
  totalCostInr: number;
  vms: VmBillDto[];
}

export interface SizerRecommendationDto {
  vcpu: number;
  ramGb: number;
  osImageId: string;
  osImageName?: string;
  confidence: string | number;
  rationale: string;
  estimatedHourlyCostInr?: number;
  warnings?: string[];
  workloadSummary?: string;
}

export interface HeatmapBlockDto {
  id?: string;
  vmId?: string;
  name?: string;
  tenantId?: string;
  vcpu: number;
  ramGb: number;
  osImageId?: string;
  status?: VmStatus;
  redacted?: boolean;
}

export interface HeatmapHostDto {
  id?: string;
  hostId: string;
  name?: string;
  physicalCores: number;
  virtualVcpu: number;
  physicalRamGb: number;
  virtualRamGb: number;
  usedVcpu: number;
  freeVcpu: number;
  usedRamGb: number;
  freeRamGb: number;
  cpuUtilizationPct: number;
  ramUtilizationPct: number;
  powerWatts?: number;
  heatLevel?: 'idle' | 'cool' | 'warm' | 'high' | 'critical';
  blocks: HeatmapBlockDto[];
}

export interface ConsolidationMigrationStep {
  vmId: string;
  vmName?: string;
  tenantId?: string;
  vcpu?: number;
  ramGb?: number;
  fromHostId: string;
  toHostId: string;
}

export interface ConsolidationHostPlanDto {
  hostId: string;
  name: string;
  before: {
    runningVmCount: number;
    usedVcpu: number;
    usedRamGb: number;
    powerWatts: number;
    state: 'active' | 'idle';
  };
  after: {
    runningVmCount: number;
    usedVcpu: number;
    usedRamGb: number;
    powerWatts: number;
    state: 'active' | 'idle' | 'standby';
  };
}

export interface ConsolidationPlanDto {
  planFingerprint?: string;
  canConsolidate?: boolean;
  currentTotalWatts: number;
  plannedTotalWatts: number;
  wattsSaved: number;
  dailyKwhSaved: number;
  monthlyKwhSaved: number;
  monthlyInrSaved: number;
  co2KgSavedPerMonth: number;
  activeHostsBefore?: number;
  activeHostsAfter?: number;
  vacatedHostIds?: string[];
  standbyHostIds: string[];
  migrations: ConsolidationMigrationStep[];
  hosts?: ConsolidationHostPlanDto[];
}

export interface AutoscaleGroupDto {
  id: string;
  name: string;
  tenantId: string;
  osImageId: string;
  vcpuPerReplica: number;
  ramGbPerReplica: number;
  minReplicas: number;
  maxReplicas: number;
  targetCpuPct: number;
  currentLoadPct: number;
  activeReplicas: number;
  scaleOutThreshold: number;
  scaleInThreshold: number;
  replicaIds?: string[];
  createdAt: string;
  replicas?: VmDto[];
}

export interface AutoscaleEvaluateResponse {
  group: AutoscaleGroupDto;
  action: 'SCALE_OUT' | 'SCALE_IN' | 'STEADY' | 'NO_OP' | 'BLOCKED' | string;
  outcome?: 'scaled_out' | 'scaled_in' | 'steady' | string;
  delta?: number;
  previousReplicas?: number;
  activeReplicas?: number;
  simulatedLoadPct?: number;
  scaleOutThreshold?: number;
  scaleInThreshold?: number;
  reason?: string;
  errorCode?: string;
  affectedVms?: VmDto[];
  events?: VmEventDto[];
}

export interface LabQuotaRowDto {
  tenantId: string;
  label: string;
  maxVcpu: number;
  maxRamGb: number;
  usedVcpu?: number;
  usedRamGb?: number;
  runningVmCount?: number;
  updatedAt?: string;
}

export interface TenantLiveUsageDto {
  tenantId: string;
  usedVcpu: number;
  usedRamGb: number;
  runningVmCount: number;
}

export interface AbesLabControlsDto {
  examMode: {
    enabled: boolean;
    allowedTenant: string;
  };
  quotas: LabQuotaRowDto[];
  ownQuota?: LabQuotaRowDto | null;
  ownUsage?: TenantLiveUsageDto;
  tenantUsage?: TenantLiveUsageDto[];
}

const RAW_API_BASE = (import.meta.env.VITE_API_URL as string | undefined)?.trim() ?? '';
const API_BASE = RAW_API_BASE.endsWith('/') ? RAW_API_BASE.slice(0, -1) : RAW_API_BASE;

function buildHeaders(persona: PersonaState, hasBody: boolean): Record<string, string> {
  const headers: Record<string, string> = {
    'X-Role': persona.role,
  };
  if (persona.role === 'tenant' && persona.tenantId.trim()) {
    headers['X-Tenant-Id'] = persona.tenantId.trim();
  }
  if (hasBody) {
    headers['Content-Type'] = 'application/json';
  }
  return headers;
}

async function apiFetch<T>(
  path: string,
  options: {
    method?: string;
    persona?: PersonaState;
    body?: unknown;
    includeAuth?: boolean;
  } = {},
): Promise<T> {
  const method = options.method ?? 'GET';
  const hasBody = options.body !== undefined;
  const headers: Record<string, string> =
    options.includeAuth !== false && options.persona
      ? buildHeaders(options.persona, hasBody)
      : hasBody
        ? { 'Content-Type': 'application/json' }
        : {};

  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      method,
      headers,
      body: hasBody ? JSON.stringify(options.body) : undefined,
    });
  } catch (networkErr) {
    throw new ApiRejectionError({
      status: 0,
      error: 'Network connection error',
      code: 'NETWORK_ERROR',
      reason:
        networkErr instanceof Error
          ? `Unable to reach NimbusLab API (${networkErr.message}).`
          : 'Unable to reach NimbusLab API.',
    });
  }

  let data: unknown = null;
  const text = await response.text();
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { reason: text };
    }
  }

  if (!response.ok) {
    const obj = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>;
    throw new ApiRejectionError({
      status: response.status,
      error: typeof obj.error === 'string' ? obj.error : `HTTP ${response.status}`,
      code: typeof obj.code === 'string' ? obj.code : `HTTP_${response.status}`,
      reason:
        typeof obj.reason === 'string'
          ? obj.reason
          : typeof obj.message === 'string'
            ? obj.message
            : `Request failed with HTTP ${response.status}.`,
      details:
        obj.details && typeof obj.details === 'object'
          ? (obj.details as RejectionDetails)
          : undefined,
    });
  }

  return data as T;
}

export function normalizeRejection(err: unknown): RejectionPayload {
  if (err instanceof ApiRejectionError) {
    return {
      status: err.status,
      error: err.error,
      code: err.code,
      reason: err.reason,
      details: err.details,
    };
  }
  if (err instanceof Error) {
    return {
      status: 500,
      error: err.name,
      code: 'CLIENT_ERROR',
      reason: err.message,
    };
  }
  return {
    status: 500,
    error: 'Unexpected error',
    code: 'UNKNOWN_ERROR',
    reason: String(err),
  };
}

export const nimbusApi = {
  getHealth: () => apiFetch<HealthDto>('/health', { includeAuth: false }),

  getConfig: () => apiFetch<ClusterConfigDto>('/api/config', { includeAuth: false }),

  getHosts: (persona: PersonaState) => apiFetch<HostDto[]>('/api/hosts', { persona }),

  setPlacementPolicy: (persona: PersonaState, policy: PlacementPolicy) =>
    apiFetch<{ placementPolicy: PlacementPolicy }>('/api/admin/policy', {
      method: 'PATCH',
      persona,
      body: { policy },
    }),

  listVms: (persona: PersonaState, filters?: { tenantId?: string; status?: string }) => {
    const qs = new URLSearchParams();
    if (filters?.tenantId) qs.set('tenantId', filters.tenantId);
    if (filters?.status) qs.set('status', filters.status);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return apiFetch<{ vms: VmDto[] }>(`/api/vms${suffix}`, { persona });
  },

  createVm: (
    persona: PersonaState,
    payload: {
      name: string;
      tenantId: string;
      vcpu: number;
      ramGb: number;
      osImageId: string;
    },
  ) =>
    apiFetch<{
      vm: VmDto;
      events: VmEventDto[];
      placedHostId: string;
      policyUsed: PlacementPolicy;
    }>('/api/vms', {
      method: 'POST',
      persona,
      body: payload,
    }),

  patchVm: (
    persona: PersonaState,
    vmId: string,
    payload: {
      action: 'start' | 'stop' | 'terminate' | 'migrate';
      targetHostId?: string;
      reason?: string;
    },
  ) =>
    apiFetch<{ vm: VmDto; events: VmEventDto[]; autoMigrated?: boolean }>(`/api/vms/${vmId}`, {
      method: 'PATCH',
      persona,
      body: payload,
    }),

  getTenantBill: (persona: PersonaState, tenantId: string, asOf?: string) => {
    const qs = asOf ? `?as_of=${encodeURIComponent(asOf)}` : '';
    return apiFetch<TenantBillDto>(`/api/tenants/${encodeURIComponent(tenantId)}/bill${qs}`, {
      persona,
    });
  },

  listEvents: (persona: PersonaState, filters?: { tenantId?: string; vmId?: string; limit?: number }) => {
    const qs = new URLSearchParams();
    if (filters?.tenantId) qs.set('tenantId', filters.tenantId);
    if (filters?.vmId) qs.set('vmId', filters.vmId);
    if (filters?.limit) qs.set('limit', String(filters.limit));
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return apiFetch<{ events: VmEventDto[] }>(`/api/events${suffix}`, { persona });
  },

  recommendSizer: (prompt: string) =>
    apiFetch<SizerRecommendationDto>('/api/sizer/recommend', {
      method: 'POST',
      includeAuth: false,
      body: { prompt, description: prompt },
    }),

  getHeatmap: async (persona: PersonaState): Promise<HeatmapHostDto[]> => {
    const res = await apiFetch<HeatmapHostDto[] | { hosts: HeatmapHostDto[] }>(
      '/api/hosts/heatmap',
      { persona },
    );
    return Array.isArray(res) ? res : (res.hosts ?? []);
  },

  planConsolidation: (persona: PersonaState) =>
    apiFetch<ConsolidationPlanDto>('/api/admin/consolidation/plan', {
      method: 'POST',
      persona,
      body: {},
    }),

  applyConsolidation: (persona: PersonaState, planFingerprint?: string) =>
    apiFetch<{
      appliedCount?: number;
      migrations: ConsolidationMigrationStep[];
      events?: VmEventDto[];
      plan?: ConsolidationPlanDto;
    }>('/api/admin/consolidation/apply', {
      method: 'POST',
      persona,
      body: planFingerprint ? { planFingerprint } : {},
    }),

  listAutoscaleGroups: async (persona: PersonaState): Promise<AutoscaleGroupDto[]> => {
    const res = await apiFetch<AutoscaleGroupDto[] | { groups: AutoscaleGroupDto[] }>(
      '/api/autoscale-groups',
      { persona },
    );
    return Array.isArray(res) ? res : (res.groups ?? []);
  },

  createAutoscaleGroup: (
    persona: PersonaState,
    payload: {
      name: string;
      tenantId: string;
      osImageId: string;
      vcpuPerReplica: number;
      ramGbPerReplica: number;
      minReplicas: number;
      maxReplicas: number;
      targetCpuPct: number;
    },
  ) =>
    apiFetch<{ group: AutoscaleGroupDto; vms?: VmDto[]; events?: VmEventDto[] }>(
      '/api/autoscale-groups',
      {
        method: 'POST',
        persona,
        body: payload,
      },
    ),

  evaluateAutoscaleGroup: (
    persona: PersonaState,
    groupId: string,
    simulatedLoadPct: number,
  ) =>
    apiFetch<AutoscaleEvaluateResponse>(`/api/autoscale-groups/${groupId}/evaluate`, {
      method: 'POST',
      persona,
      body: { simulatedLoadPct },
    }),

  getAbesLabControls: (persona: PersonaState) =>
    apiFetch<AbesLabControlsDto>('/api/abes/lab-controls', { persona }),

  setExamMode: (
    persona: PersonaState,
    payload: { enabled: boolean; allowedTenant?: string },
  ) =>
    apiFetch<{ examMode: { enabled: boolean; allowedTenant: string } }>(
      '/api/admin/abes/exam-mode',
      {
        method: 'PATCH',
        persona,
        body: payload,
      },
    ),

  upsertLabQuota: (
    persona: PersonaState,
    tenantId: string,
    payload: { label: string; maxVcpu: number; maxRamGb: number },
  ) =>
    apiFetch<{ quota: LabQuotaRowDto }>(
      `/api/admin/abes/quotas/${encodeURIComponent(tenantId)}`,
      {
        method: 'PUT',
        persona,
        body: payload,
      },
    ),
};
