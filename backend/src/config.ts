import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export type PlacementPolicy = 'best-fit' | 'first-fit';

export interface ClusterConfig {
  hostCount: number;
  hostIds: string[];
  physicalCoresPerHost: number;
  physicalRamGbPerHost: number;
  cpuOvercommitRatio: number;
  ramOvercommitRatio: number;
  virtualVcpuPerHost: number;
  virtualRamGbPerHost: number;
}

export interface PlacementConfig {
  defaultPolicy: PlacementPolicy;
  allowedPolicies: PlacementPolicy[];
}

export interface BillingConfig {
  currency: string;
  currencySymbol: string;
  vcpuPerHourRate: number;
  ramGbPerHourRate: number;
}

export interface OsImageConfig {
  id: string;
  name: string;
  family: string;
  minVcpu: number;
  minRamGb: number;
  description: string;
}

export interface EnergyModelConfig {
  idleHostWatts: number;
  activeBaseWatts: number;
  wattsPerVcpu: number;
  electricityInrPerKwh: number;
  co2KgPerKwh: number;
}

export interface LabQuotaPreset {
  tenantId: string;
  label: string;
  maxVcpu: number;
  maxRamGb: number;
}

export interface NimbusConfig {
  cluster: ClusterConfig;
  placement: PlacementConfig;
  billing: BillingConfig;
  osImages: OsImageConfig[];
  energyModel: EnergyModelConfig;
  abesLabPresets: {
    defaultBatchQuotas: LabQuotaPreset[];
  };
}

let cachedConfig: NimbusConfig | null = null;
let cachedConfigPath: string | null = null;

function resolveConfigPath(): string {
  const candidates: string[] = [];

  if (process.env.NIMBUS_CONFIG_PATH) {
    candidates.push(path.resolve(process.env.NIMBUS_CONFIG_PATH));
  }

  const cwd = process.cwd();
  candidates.push(
    path.resolve(cwd, 'config', 'nimbus.parameters.json'),
    path.resolve(cwd, '..', 'config', 'nimbus.parameters.json'),
    path.resolve(cwd, '..', '..', 'config', 'nimbus.parameters.json'),
  );

  const currentFileDir = path.dirname(fileURLToPath(import.meta.url));
  candidates.push(
    path.resolve(currentFileDir, '..', 'config', 'nimbus.parameters.json'),
    path.resolve(currentFileDir, '..', '..', 'config', 'nimbus.parameters.json'),
    path.resolve(currentFileDir, '..', '..', '..', 'config', 'nimbus.parameters.json'),
  );

  for (const candidate of candidates) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      return candidate;
    }
  }

  throw new Error(
    `Unable to locate config/nimbus.parameters.json. Checked: ${candidates.join(', ')}`,
  );
}

function assertPositiveNumber(val: unknown, name: string): asserts val is number {
  if (typeof val !== 'number' || !Number.isFinite(val) || val <= 0) {
    throw new Error(`Invalid config field ${name}: expected positive number`);
  }
}

function assertNonNegativeNumber(val: unknown, name: string): asserts val is number {
  if (typeof val !== 'number' || !Number.isFinite(val) || val < 0) {
    throw new Error(`Invalid config field ${name}: expected non-negative number`);
  }
}

function validateConfig(raw: unknown): NimbusConfig {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Invalid nimbus.parameters.json: root must be an object');
  }
  const cfg = raw as Record<string, unknown>;

  const cluster = cfg.cluster as Record<string, unknown> | undefined;
  if (!cluster || typeof cluster !== 'object') {
    throw new Error('Invalid config: missing cluster section');
  }
  assertPositiveNumber(cluster.hostCount, 'cluster.hostCount');
  if (!Array.isArray(cluster.hostIds) || cluster.hostIds.length !== cluster.hostCount) {
    throw new Error('Invalid config: cluster.hostIds length must equal cluster.hostCount');
  }
  for (const id of cluster.hostIds) {
    if (typeof id !== 'string' || id.trim().length === 0) {
      throw new Error('Invalid config: cluster.hostIds must contain non-empty strings');
    }
  }
  assertPositiveNumber(cluster.physicalCoresPerHost, 'cluster.physicalCoresPerHost');
  assertPositiveNumber(cluster.physicalRamGbPerHost, 'cluster.physicalRamGbPerHost');
  assertPositiveNumber(cluster.cpuOvercommitRatio, 'cluster.cpuOvercommitRatio');
  assertPositiveNumber(cluster.ramOvercommitRatio, 'cluster.ramOvercommitRatio');
  assertPositiveNumber(cluster.virtualVcpuPerHost, 'cluster.virtualVcpuPerHost');
  assertPositiveNumber(cluster.virtualRamGbPerHost, 'cluster.virtualRamGbPerHost');

  const placement = cfg.placement as Record<string, unknown> | undefined;
  if (!placement || typeof placement !== 'object') {
    throw new Error('Invalid config: missing placement section');
  }
  if (!Array.isArray(placement.allowedPolicies) || placement.allowedPolicies.length === 0) {
    throw new Error('Invalid config: placement.allowedPolicies must be a non-empty array');
  }
  if (
    typeof placement.defaultPolicy !== 'string' ||
    !placement.allowedPolicies.includes(placement.defaultPolicy)
  ) {
    throw new Error('Invalid config: placement.defaultPolicy must be in placement.allowedPolicies');
  }

  const billing = cfg.billing as Record<string, unknown> | undefined;
  if (!billing || typeof billing !== 'object') {
    throw new Error('Invalid config: missing billing section');
  }
  if (typeof billing.currency !== 'string' || typeof billing.currencySymbol !== 'string') {
    throw new Error('Invalid config: billing currency fields must be strings');
  }
  assertNonNegativeNumber(billing.vcpuPerHourRate, 'billing.vcpuPerHourRate');
  assertNonNegativeNumber(billing.ramGbPerHourRate, 'billing.ramGbPerHourRate');

  if (!Array.isArray(cfg.osImages) || cfg.osImages.length < 4) {
    throw new Error('Invalid config: osImages must contain at least 4 images');
  }
  for (const img of cfg.osImages as Array<Record<string, unknown>>) {
    if (
      !img ||
      typeof img.id !== 'string' ||
      typeof img.name !== 'string' ||
      typeof img.family !== 'string' ||
      typeof img.description !== 'string'
    ) {
      throw new Error('Invalid config: malformed osImages entry');
    }
    assertPositiveNumber(img.minVcpu, `osImages[${img.id}].minVcpu`);
    assertPositiveNumber(img.minRamGb, `osImages[${img.id}].minRamGb`);
  }

  const energyModel = cfg.energyModel as Record<string, unknown> | undefined;
  if (!energyModel || typeof energyModel !== 'object') {
    throw new Error('Invalid config: missing energyModel section');
  }
  assertNonNegativeNumber(energyModel.idleHostWatts, 'energyModel.idleHostWatts');
  assertNonNegativeNumber(energyModel.activeBaseWatts, 'energyModel.activeBaseWatts');
  assertNonNegativeNumber(energyModel.wattsPerVcpu, 'energyModel.wattsPerVcpu');
  assertNonNegativeNumber(energyModel.electricityInrPerKwh, 'energyModel.electricityInrPerKwh');
  assertNonNegativeNumber(energyModel.co2KgPerKwh, 'energyModel.co2KgPerKwh');

  const abesLabPresets = cfg.abesLabPresets as Record<string, unknown> | undefined;
  if (
    !abesLabPresets ||
    typeof abesLabPresets !== 'object' ||
    !Array.isArray(abesLabPresets.defaultBatchQuotas)
  ) {
    throw new Error('Invalid config: missing abesLabPresets.defaultBatchQuotas');
  }
  for (const quota of abesLabPresets.defaultBatchQuotas as Array<Record<string, unknown>>) {
    if (!quota || typeof quota.tenantId !== 'string' || typeof quota.label !== 'string') {
      throw new Error('Invalid config: malformed defaultBatchQuotas entry');
    }
    assertPositiveNumber(quota.maxVcpu, `defaultBatchQuotas[${quota.tenantId}].maxVcpu`);
    assertPositiveNumber(quota.maxRamGb, `defaultBatchQuotas[${quota.tenantId}].maxRamGb`);
  }

  return raw as NimbusConfig;
}

export function loadConfig(forceReload = false): NimbusConfig {
  if (cachedConfig && !forceReload) {
    return cachedConfig;
  }
  const configPath = resolveConfigPath();
  const rawJson = fs.readFileSync(configPath, 'utf-8');
  const parsed = JSON.parse(rawJson) as unknown;
  cachedConfig = validateConfig(parsed);
  cachedConfigPath = configPath;
  return cachedConfig;
}

export function getConfig(): NimbusConfig {
  return loadConfig(false);
}

export function getConfigPath(): string {
  if (!cachedConfigPath) {
    loadConfig(false);
  }
  return cachedConfigPath!;
}

export function findOsImage(osImageId: string): OsImageConfig | undefined {
  const cfg = getConfig();
  return cfg.osImages.find((img) => img.id === osImageId);
}
