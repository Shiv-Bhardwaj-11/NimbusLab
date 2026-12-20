import { getConfig, type OsImageConfig } from '../config.js';
import { badRequest } from './errors.js';
import { round2 } from './placement.js';

export type SizerConfidence = 'high' | 'medium' | 'low';

export interface SizerRecommendation {
  vcpu: number;
  ramGb: number;
  osImageId: string;
  osImageName: string;
  confidence: SizerConfidence;
  rationale: string;
  estimatedHourlyCostInr: number;
  warnings: string[];
}

interface WorkloadProfile {
  key: string;
  label: string;
  keywords: RegExp;
  preferredOsId: string;
  baseVcpu: number;
  baseRamGb: number;
}

const WORKLOAD_PROFILES: WorkloadProfile[] = [
  {
    key: 'windows',
    label: 'Windows / .NET GUI Lab',
    keywords: /\b(windows|winserver|\.net|dotnet|iis|mssql|sql\s*server|visual\s*studio|rdp|active\s*directory|powershell|gui)\b/i,
    preferredOsId: 'windows-server-2022-lab',
    baseVcpu: 4,
    baseRamGb: 8,
  },
  {
    key: 'ml',
    label: 'AI / Machine Learning & Notebook Workload',
    keywords: /\b(ml|machine\s*learning|deep\s*learning|pytorch|tensorflow|keras|jupyter|notebook|cuda|ai|llm|hugging\s*face|pandas|scikit|data\s*science|training|inference|neural)\b/i,
    preferredOsId: 'ubuntu-24.04-lts',
    baseVcpu: 8,
    baseRamGb: 16,
  },
  {
    key: 'hpc',
    label: 'OS, Networking & HPC Lab',
    keywords: /\b(hpc|rocky|rhel|centos|kernel|networking|wireshark|cisco|compiler|gcc|g\+\+|mpi|openmp|operating\s*system|os\s*lab|systems\s*programming)\b/i,
    preferredOsId: 'rocky-9-hpc',
    baseVcpu: 4,
    baseRamGb: 4,
  },
  {
    key: 'database',
    label: 'Database / DBMS Server',
    keywords: /\b(postgres|postgresql|mysql|mariadb|mongo|mongodb|redis|database|dbms|sql|cassandra|oracle)\b/i,
    preferredOsId: 'debian-12-bookworm',
    baseVcpu: 4,
    baseRamGb: 8,
  },
  {
    key: 'micro',
    label: 'Lightweight Microservice / Minimal Linux',
    keywords: /\b(alpine|micro|minimal|lightweight|tiny|static\s*site|cli|hello\s*world|sandbox)\b/i,
    preferredOsId: 'alpine-3.20-micro',
    baseVcpu: 1,
    baseRamGb: 1,
  },
  {
    key: 'containers',
    label: 'Containers / Kubernetes / DevOps',
    keywords: /\b(kubernetes|k8s|k3s|docker|container|microservice|compose|jenkins|gitlab|ci\/cd|devops)\b/i,
    preferredOsId: 'ubuntu-24.04-lts',
    baseVcpu: 4,
    baseRamGb: 8,
  },
  {
    key: 'web',
    label: 'Web API / Backend Application',
    keywords: /\b(node|nodejs|react|next|express|fastapi|django|flask|spring|nginx|caddy|api|web\s*app|backend|server)\b/i,
    preferredOsId: 'ubuntu-24.04-lts',
    baseVcpu: 2,
    baseRamGb: 4,
  },
];

function resolveOsImage(preferredId: string, osImages: OsImageConfig[]): OsImageConfig {
  return osImages.find((img) => img.id === preferredId) ?? osImages[0];
}

function extractUserCount(prompt: string): number | null {
  const match = prompt.match(
    /(\d{1,5})\s*(?:students?|users?|concurrent|learners?|clients?|connections?|requests?\/s|rps|workers?|devs?)/i,
  );
  if (!match) {
    return null;
  }
  const parsed = Number.parseInt(match[1], 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

export function recommendVmSize(rawPrompt: unknown): SizerRecommendation {
  if (typeof rawPrompt !== 'string' || rawPrompt.trim().length === 0) {
    throw badRequest(
      'INVALID_INPUT',
      'Invalid workload prompt',
      'Field "prompt" (or "description") must be a non-empty plain-English workload description.',
    );
  }

  const prompt = rawPrompt.trim();
  const cfg = getConfig();
  const maxVcpu = cfg.cluster.virtualVcpuPerHost;
  const maxRamGb = cfg.cluster.virtualRamGbPerHost;

  const matchedProfiles = WORKLOAD_PROFILES.filter((p) => p.keywords.test(prompt));
  const primaryProfile = matchedProfiles[0];

  let vcpu = primaryProfile ? primaryProfile.baseVcpu : 2;
  let ramGb = primaryProfile ? primaryProfile.baseRamGb : 4;
  let osImage = resolveOsImage(
    primaryProfile ? primaryProfile.preferredOsId : 'ubuntu-24.04-lts',
    cfg.osImages,
  );

  // Explicit OS name override if caller names a specific distro
  if (/\bwindows\b/i.test(prompt)) {
    osImage = resolveOsImage('windows-server-2022-lab', cfg.osImages);
  } else if (/\bdebian\b/i.test(prompt)) {
    osImage = resolveOsImage('debian-12-bookworm', cfg.osImages);
  } else if (/\balpine\b/i.test(prompt)) {
    osImage = resolveOsImage('alpine-3.20-micro', cfg.osImages);
  } else if (/\brock?y\b/i.test(prompt)) {
    osImage = resolveOsImage('rocky-9-hpc', cfg.osImages);
  } else if (/\bubuntu\b/i.test(prompt)) {
    osImage = resolveOsImage('ubuntu-24.04-lts', cfg.osImages);
  }

  const rationaleParts: string[] = [];
  if (primaryProfile) {
    rationaleParts.push(
      `Detected ${primaryProfile.label} workload; selected "${osImage.name}" (${osImage.id}).`,
    );
  } else {
    rationaleParts.push(
      `General-purpose lab workload detected; selected "${osImage.name}" (${osImage.id}) as balanced default.`,
    );
  }

  // Intensity modifiers
  const isHeavy = /\b(heavy|large|intensive|production|stress|benchmark|load\s*test|exam|batch|concurrent|high\s*traffic)\b/i.test(
    prompt,
  );
  const isLight = /\b(small|light|lightweight|basic|simple|single\s*user|practice|demo|low\s*memory)\b/i.test(
    prompt,
  );

  if (isHeavy && !isLight) {
    vcpu = Math.ceil(vcpu * 1.5);
    ramGb = Math.ceil(ramGb * 1.5);
    rationaleParts.push('Scaled resources 1.5x for heavy/high-concurrency demand.');
  } else if (isLight && !isHeavy) {
    vcpu = Math.max(1, Math.floor(vcpu * 0.75));
    ramGb = Math.max(1, Math.floor(ramGb * 0.75));
    rationaleParts.push('Kept footprint compact for lightweight/basic usage.');
  }

  // User/student concurrency scaling
  const userCount = extractUserCount(prompt);
  if (userCount !== null) {
    const extraVcpu = Math.max(0, Math.ceil(userCount / 30) - 1);
    const extraRam = Math.max(0, Math.ceil(userCount / 20) - 1);
    vcpu += extraVcpu;
    ramGb += extraRam;
    rationaleParts.push(
      `Adjusted for ~${userCount} concurrent users/students (+${extraVcpu} vCPU, +${extraRam} GB RAM).`,
    );
  }

  // Enforce OS minimum requirements
  if (vcpu < osImage.minVcpu || ramGb < osImage.minRamGb) {
    vcpu = Math.max(vcpu, osImage.minVcpu);
    ramGb = Math.max(ramGb, osImage.minRamGb);
    rationaleParts.push(
      `Enforced "${osImage.name}" minimum spec (${osImage.minVcpu} vCPU / ${osImage.minRamGb} GB RAM).`,
    );
  }

  const warnings: string[] = [];
  if (vcpu > maxVcpu || ramGb > maxRamGb) {
    warnings.push(
      `Estimated single-node demand (${vcpu} vCPU / ${ramGb} GB RAM) exceeds the per-host ceiling (${maxVcpu} vCPU / ${maxRamGb} GB RAM). Capped to single-host maximum; consider an Auto-Scaling Group with multiple replicas.`,
    );
    vcpu = Math.min(vcpu, maxVcpu);
    ramGb = Math.min(ramGb, maxRamGb);
  }

  if (vcpu > cfg.cluster.physicalCoresPerHost) {
    warnings.push(
      `Requested ${vcpu} vCPU relies on the ${cfg.cluster.cpuOvercommitRatio}x CPU overcommit pool (${cfg.cluster.physicalCoresPerHost} physical cores per host).`,
    );
  }

  const confidence: SizerConfidence =
    matchedProfiles.length > 0 && (userCount !== null || prompt.split(/\s+/).length >= 4)
      ? 'high'
      : matchedProfiles.length > 0 || prompt.split(/\s+/).length >= 3
        ? 'medium'
        : 'low';

  const estimatedHourlyCostInr = round2(
    vcpu * cfg.billing.vcpuPerHourRate + ramGb * cfg.billing.ramGbPerHourRate,
  );

  rationaleParts.push(
    `Recommended ${vcpu} vCPU / ${ramGb} GB RAM (₹${estimatedHourlyCostInr.toFixed(2)}/hr at ₹${cfg.billing.vcpuPerHourRate}/vCPU-hr + ₹${cfg.billing.ramGbPerHourRate}/GB-hr).`,
  );

  return {
    vcpu,
    ramGb,
    osImageId: osImage.id,
    osImageName: osImage.name,
    confidence,
    rationale: rationaleParts.join(' '),
    estimatedHourlyCostInr,
    warnings,
  };
}
