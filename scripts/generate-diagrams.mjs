#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const DOCS_DIR = path.join(ROOT_DIR, 'docs');
const CONFIG_PATH = path.join(ROOT_DIR, 'config', 'nimbus.parameters.json');

function loadParams() {
  const defaults = {
    cluster: {
      hostCount: 4,
      hostIds: ['host-01', 'host-02', 'host-03', 'host-04'],
      physicalCoresPerHost: 16,
      physicalRamGbPerHost: 32,
      cpuOvercommitRatio: 1.5,
      ramOvercommitRatio: 1.0,
      virtualVcpuPerHost: 24,
      virtualRamGbPerHost: 32,
    },
    placement: { defaultPolicy: 'best-fit' },
    billing: { currencySymbol: '₹', vcpuPerHourRate: 3.0, ramGbPerHourRate: 0.5 },
    energyModel: { idleHostWatts: 85, activeBaseWatts: 140, wattsPerVcpu: 4.5 },
  };
  try {
    if (fs.existsSync(CONFIG_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
      return {
        cluster: { ...defaults.cluster, ...(parsed.cluster || {}) },
        placement: { ...defaults.placement, ...(parsed.placement || {}) },
        billing: { ...defaults.billing, ...(parsed.billing || {}) },
        energyModel: { ...defaults.energyModel, ...(parsed.energyModel || {}) },
      };
    }
  } catch (err) {
    console.warn('[generate-diagrams] Could not read config/nimbus.parameters.json, using defaults:', err.message);
  }
  return defaults;
}

function buildHtml(params) {
  const { cluster, placement, billing, energyModel } = params;
  const totalCores = cluster.hostCount * cluster.physicalCoresPerHost;
  const totalVcpu = cluster.hostCount * cluster.virtualVcpuPerHost;
  const totalRam = cluster.hostCount * cluster.virtualRamGbPerHost;

  const hostsMarkup = cluster.hostIds
    .map((id, idx) => {
      const sampleBlocks =
        idx === 0
          ? `<div class="vm-chip run">os-lab-01 · 4C/8G</div><div class="vm-chip stop">db-bak · STOPPED (0C/0G)</div>`
          : idx === 1
          ? `<div class="vm-chip run">ai-train · 8C/16G</div><div class="vm-chip run">api-02 · 4C/4G</div>`
          : idx === 2
          ? `<div class="vm-chip migrate">target ← live migrate</div><div class="vm-chip run">exam-node · 6C/8G</div>`
          : `<div class="vm-chip idle">standby-ready · 0 running</div>`;
      return `
        <div class="host-box">
          <div class="host-head">
            <span class="host-id">${id}</span>
            <span class="host-badge">${cluster.physicalCoresPerHost}C → ${cluster.virtualVcpuPerHost} vCPU · ${cluster.virtualRamGbPerHost} GB</span>
          </div>
          <div class="host-bars">
            <div class="bar-label"><span>CPU (${cluster.cpuOvercommitRatio}x overcommit)</span><span>${cluster.virtualVcpuPerHost} vCPU max</span></div>
            <div class="bar-track"><div class="bar-fill cpu" style="width:${idx === 0 ? 45 : idx === 1 ? 65 : idx === 2 ? 38 : 8}%"></div></div>
            <div class="bar-label"><span>RAM (${cluster.ramOvercommitRatio.toFixed(1)}x — never overcommit)</span><span>${cluster.virtualRamGbPerHost} GB max</span></div>
            <div class="bar-track"><div class="bar-fill ram" style="width:${idx === 0 ? 35 : idx === 1 ? 72 : idx === 2 ? 30 : 5}%"></div></div>
          </div>
          <div class="vm-list">${sampleBlocks}</div>
        </div>
      `;
    })
    .join('');

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<title>NimbusLab Mini IaaS Console — System Architecture</title>
<style>
  @page { size: 1600px 1040px; margin: 0; }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    width: 1600px;
    height: 1040px;
    font-family: "Inter", "Segoe UI", system-ui, -apple-system, sans-serif;
    background: #f8fafc;
    color: #0f172a;
    padding: 28px 34px;
    display: flex;
    flex-direction: column;
    gap: 18px;
    overflow: hidden;
  }
  .header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    background: linear-gradient(135deg, #0f172a 0%, #1e293b 100%);
    color: #f8fafc;
    padding: 18px 26px;
    border-radius: 14px;
    border: 1px solid #334155;
  }
  .header-left h1 {
    font-size: 24px;
    font-weight: 800;
    letter-spacing: -0.02em;
    display: flex;
    align-items: center;
    gap: 10px;
  }
  .header-left p {
    margin-top: 4px;
    font-size: 13px;
    color: #94a3b8;
  }
  .header code {
    background: rgba(255, 255, 255, 0.14);
    color: #e2e8f0;
    border: 1px solid rgba(255, 255, 255, 0.18);
  }
  .pill-row {
    display: flex;
    gap: 10px;
    flex-wrap: wrap;
    justify-content: flex-end;
  }
  .pill {
    font-size: 12px;
    font-weight: 600;
    padding: 6px 12px;
    border-radius: 999px;
    background: rgba(16, 185, 129, 0.14);
    color: #34d399;
    border: 1px solid rgba(52, 211, 153, 0.35);
    white-space: nowrap;
  }
  .pill.blue {
    background: rgba(56, 189, 248, 0.14);
    color: #38bdf8;
    border-color: rgba(56, 189, 248, 0.35);
  }
  .pill.amber {
    background: rgba(251, 191, 36, 0.14);
    color: #fbbf24;
    border-color: rgba(251, 191, 36, 0.35);
  }

  .main-grid {
    display: grid;
    grid-template-columns: 335px 46px 560px 46px 1fr;
    align-items: stretch;
    gap: 0;
    flex: 1;
    min-height: 0;
  }

  .tier-card {
    background: #ffffff;
    border: 1.5px solid #cbd5e1;
    border-radius: 14px;
    padding: 16px 18px;
    display: flex;
    flex-direction: column;
    gap: 12px;
    box-shadow: 0 4px 14px rgba(15, 23, 42, 0.04);
  }
  .tier-card.client { border-top: 5px solid #2563eb; }
  .tier-card.api { border-top: 5px solid #7c3aed; }
  .tier-card.db { border-top: 5px solid #059669; }

  .tier-tag {
    display: inline-flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    font-size: 10.5px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: #475569;
  }
  .cost-tag {
    background: #dcfce7;
    color: #166534;
    padding: 2px 8px;
    border-radius: 6px;
    font-size: 10.5px;
    font-weight: 700;
    border: 1px solid #86efac;
  }
  .tier-title {
    font-size: 17px;
    font-weight: 800;
    color: #0f172a;
    margin-top: -4px;
  }
  .tier-sub {
    font-size: 12px;
    color: #475569;
    margin-top: -6px;
    line-height: 1.35;
  }

  .module {
    background: #f8fafc;
    border: 1px solid #e2e8f0;
    border-radius: 10px;
    padding: 10px 12px;
  }
  .module h3 {
    font-size: 12px;
    font-weight: 700;
    color: #1e293b;
    margin-bottom: 5px;
    display: flex;
    justify-content: space-between;
  }
  .module ul {
    list-style: none;
    font-size: 11.5px;
    color: #334155;
    line-height: 1.48;
  }
  .module ul li::before {
    content: "• ";
    color: #64748b;
    font-weight: 700;
  }
  code {
    font-family: "JetBrains Mono", "Cascadia Code", Consolas, monospace;
    font-size: 10.5px;
    background: #e2e8f0;
    color: #0f172a;
    padding: 1px 4px;
    border-radius: 4px;
  }

  .connector {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 8px;
    position: relative;
  }
  .arrow-box {
    writing-mode: vertical-rl;
    transform: rotate(180deg);
    font-size: 10px;
    font-weight: 700;
    color: #475569;
    letter-spacing: 0.04em;
    background: #e2e8f0;
    padding: 6px 4px;
    border-radius: 6px;
    text-align: center;
  }

  .right-col {
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  .cluster-card {
    background: #ffffff;
    border: 1.5px solid #cbd5e1;
    border-top: 5px solid #d97706;
    border-radius: 14px;
    padding: 14px 16px;
    display: flex;
    flex-direction: column;
    gap: 10px;
    flex: 1;
    box-shadow: 0 4px 14px rgba(15, 23, 42, 0.04);
  }
  .cluster-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 10px;
    flex: 1;
  }
  .host-box {
    border: 1px solid #cbd5e1;
    border-radius: 10px;
    background: #f8fafc;
    padding: 9px 10px;
    display: flex;
    flex-direction: column;
    gap: 7px;
  }
  .host-head {
    display: flex;
    justify-content: space-between;
    align-items: center;
  }
  .host-id {
    font-family: "JetBrains Mono", Consolas, monospace;
    font-size: 12px;
    font-weight: 800;
    color: #0f172a;
  }
  .host-badge {
    font-size: 10px;
    font-weight: 700;
    background: #fef3c7;
    color: #92400e;
    border: 1px solid #fcd34d;
    padding: 1px 6px;
    border-radius: 999px;
  }
  .host-bars {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .bar-label {
    display: flex;
    justify-content: space-between;
    font-size: 10px;
    color: #475569;
    font-weight: 600;
  }
  .bar-track {
    height: 7px;
    background: #e2e8f0;
    border-radius: 999px;
    overflow: hidden;
  }
  .bar-fill.cpu { height: 100%; background: #6366f1; border-radius: 999px; }
  .bar-fill.ram { height: 100%; background: #0ea5e9; border-radius: 999px; }

  .vm-list {
    display: flex;
    flex-direction: column;
    gap: 4px;
    margin-top: auto;
  }
  .vm-chip {
    font-family: "JetBrains Mono", Consolas, monospace;
    font-size: 10px;
    padding: 3px 6px;
    border-radius: 5px;
    font-weight: 600;
  }
  .vm-chip.run { background: #dcfce7; color: #166534; border: 1px solid #86efac; }
  .vm-chip.stop { background: #e2e8f0; color: #475569; border: 1px solid #cbd5e1; }
  .vm-chip.migrate { background: #ede9fe; color: #5b21b6; border: 1px dashed #8b5cf6; }
  .vm-chip.idle { background: #f1f5f9; color: #64748b; border: 1px dashed #cbd5e1; }

  .footer-bar {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 12px;
  }
  .kpi-box {
    background: #ffffff;
    border: 1px solid #cbd5e1;
    border-radius: 10px;
    padding: 10px 14px;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .kpi-label { font-size: 10.5px; font-weight: 700; color: #64748b; text-transform: uppercase; letter-spacing: 0.04em; }
  .kpi-val { font-size: 13.5px; font-weight: 800; color: #0f172a; }
  .kpi-sub { font-size: 11px; color: #475569; }
</style>
</head>
<body>
  <div class="header">
    <div class="header-left">
      <h1>NimbusLab Mini IaaS Console — Cloud Architecture Blueprint</h1>
      <p>Cloud Hackathon 2026 (Problem 1) · ABES Engineering College Computer Centre · Single Source of Truth: <code>config/nimbus.parameters.json</code></p>
    </div>
    <div class="pill-row">
      <span class="pill">$0.00 / mo · No Credit Card Required</span>
      <span class="pill blue">${cluster.hostCount} Hosts · ${totalCores}C → ${totalVcpu} vCPU · ${totalRam} GB RAM</span>
      <span class="pill amber">Billing: ${billing.currencySymbol}${billing.vcpuPerHourRate}/vCPU-hr · ${billing.currencySymbol}${billing.ramGbPerHourRate.toFixed(2)}/GB-hr</span>
    </div>
  </div>

  <div class="main-grid">
    <!-- LAYER 1: CLIENT / PRESENTATION -->
    <div class="tier-card client">
      <div class="tier-tag"><span>Layer 1 · SaaS / Static CDN</span><span class="cost-tag">Vercel Hobby · $0</span></div>
      <div class="tier-title">Presentation &amp; Motion UI</div>
      <div class="tier-sub">React 19 + TypeScript + Vite + Tailwind CSS + <code>motion/react</code> (GPU-only transforms)</div>

      <div class="module">
        <h3>Core IaaS Views</h3>
        <ul>
          <li><strong>Host Dashboard</strong>: Physical vs. Overcommit gauges</li>
          <li><strong>Create VM Modal</strong>: Manual + Plain-English Sizer</li>
          <li><strong>VM Fleet Table</strong>: Start, Stop, Terminate, Live Migrate</li>
          <li><strong>Billing Audit</strong>: Strict <code>[start, stop]</code> interval math</li>
          <li><strong>Event Audit Log</strong>: Immutable lifecycle &amp; migration feed</li>
        </ul>
      </div>

      <div class="module">
        <h3>UX, Isolation &amp; Motion Craft</h3>
        <ul>
          <li><strong>Persona Switcher</strong>: <code>X-Role</code> (Admin / Tenant) + <code>X-Tenant-Id</code></li>
          <li><strong>Persistent RejectionBanner</strong>: Shake + exact per-host shortfall</li>
          <li><strong>Shared <code>layoutId</code></strong>: Spatial VM migration across host racks</li>
          <li><strong>Command Palette</strong>: <code>Ctrl/Cmd + K</code> quick actions</li>
        </ul>
      </div>

      <div class="module">
        <h3>Bonus &amp; ABES Lab Panels</h3>
        <ul>
          <li><strong>Green Consolidation</strong>: Watts, kWh, ₹ &amp; CO₂ savings</li>
          <li><strong>Host Heatmap</strong>: Redacted peer blocks for tenants</li>
          <li><strong>Autoscale Groups</strong>: Hysteresis simulator</li>
          <li><strong>ABES Controls</strong>: Exam Mode lock &amp; batch quotas</li>
        </ul>
      </div>
    </div>

    <!-- CONNECTOR 1 -->
    <div class="connector">
      <svg width="38" height="40" viewBox="0 0 38 40"><path d="M2 20 H30 M23 12 L33 20 L23 28" stroke="#2563eb" stroke-width="3" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>
      <div class="arrow-box">HTTPS REST · X-Role / X-Tenant-Id</div>
      <svg width="38" height="40" viewBox="0 0 38 40"><path d="M36 20 H8 M15 12 L5 20 L15 28" stroke="#64748b" stroke-width="2.5" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>
    </div>

    <!-- LAYER 2: CONTROL PLANE / COMPUTE -->
    <div class="tier-card api">
      <div class="tier-tag"><span>Layer 2 · PaaS Control Plane</span><span class="cost-tag">Render Free · $0</span></div>
      <div class="tier-title">Express TypeScript Control Plane</div>
      <div class="tier-sub">Stateless Node.js API (750 hrs/mo free, 512 MB RAM, auto-healthcheck at <code>/health</code>)</div>

      <div class="module">
        <h3>Core &amp; Health REST Endpoints</h3>
        <ul>
          <li><code>GET /health</code> → <code>{"roll_no", "problem": 1, "commit"}</code></li>
          <li><code>GET /api/config</code> · <code>GET /api/hosts</code> · <code>GET /api/events</code></li>
          <li><code>POST /api/vms</code> · <code>PATCH /api/vms/:id</code> (start/stop/terminate/migrate)</li>
          <li><code>GET /api/tenants/:id/bill?as_of=...</code> · <code>PATCH /api/admin/policy</code></li>
        </ul>
      </div>

      <div class="module">
        <h3>Core Domain Engines (Transactional)</h3>
        <ul>
          <li><strong>Placement Engine</strong>: <code>${placement.defaultPolicy}</code> default, switchable to <code>first-fit</code></li>
          <li><strong>Global Lock Order</strong>: <code>hosts ORDER BY sort_order FOR UPDATE</code> → <code>vms</code></li>
          <li><strong>Lifecycle &amp; Auto-Migrate</strong>: Stopped frees compute; restart migrates if full</li>
          <li><strong>Event-Log Billing</strong>: Strictly reconstructs <code>RUNNING</code> intervals from <code>vm_events</code></li>
        </ul>
      </div>

      <div class="module">
        <h3><span>Bonus &amp; ABES Engines</span><code>bonusRouter</code></h3>
        <ul>
          <li><strong>Consolidation</strong>: First-Fit Decreasing packing (${energyModel.idleHostWatts}W idle / ${energyModel.activeBaseWatts}W base)</li>
          <li><strong>Autoscale</strong>: Asymmetric hysteresis (<code>+10%</code> out / <code>-15%</code> in)</li>
          <li><strong>Lab Sizer</strong>: Card-free deterministic NLP workload recommender</li>
          <li><strong>ABES Exam Mode &amp; Quotas</strong>: Enforced inside placement transactions</li>
        </ul>
      </div>
    </div>

    <!-- CONNECTOR 2 -->
    <div class="connector">
      <svg width="38" height="40" viewBox="0 0 38 40"><path d="M2 20 H30 M23 12 L33 20 L23 28" stroke="#059669" stroke-width="3" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>
      <div class="arrow-box">TLS SQL · pg.Pool FOR UPDATE</div>
      <svg width="38" height="40" viewBox="0 0 38 40"><path d="M36 20 H8 M15 12 L5 20 L15 28" stroke="#64748b" stroke-width="2.5" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>
    </div>

    <!-- RIGHT COLUMN: LAYER 3 (DB) + LAYER 4 (IAAS CLUSTER) -->
    <div class="right-col">
      <div class="tier-card db">
        <div class="tier-tag"><span>Layer 3 · DBaaS Persistence</span><span class="cost-tag">Neon Free · $0</span></div>
        <div class="tier-title">Serverless PostgreSQL (+ Local PGlite Parity)</div>
        <div class="tier-sub">Cloud: Neon Free (1 GB, 100 CU-hrs/mo, never deletes data) · Local/CI: <code>@electric-sql/pglite-socket</code></div>
        <div class="module">
          <h3>Durable Tables (Zero In-Memory Primary State)</h3>
          <ul>
            <li><code>hosts</code> · <code>vms</code> · <code>vm_events</code> (append-only metering log)</li>
            <li><code>system_settings</code> (policy, exam lock) · <code>lab_quotas</code> · <code>autoscale_groups</code></li>
          </ul>
        </div>
      </div>

      <div class="cluster-card">
        <div class="tier-tag"><span>Layer 4 · Simulated IaaS Physical Cluster</span><span class="cost-tag">4 Hosts · 96 vCPU · 128 GB</span></div>
        <div class="cluster-grid">${hostsMarkup}</div>
      </div>
    </div>
  </div>

  <div class="footer-bar">
    <div class="kpi-box">
      <span class="kpi-label">Placement &amp; Overcommit Rule</span>
      <span class="kpi-val">1.5x CPU / 1.0x RAM</span>
      <span class="kpi-sub">16C → 24 vCPU; 32 GB RAM strict</span>
    </div>
    <div class="kpi-box">
      <span class="kpi-label">Billing Accuracy Guarantee</span>
      <span class="kpi-val">Event-Log Intervals Only</span>
      <span class="kpi-sub">Stopped/Terminated VMs accrue ₹0.00</span>
    </div>
    <div class="kpi-box">
      <span class="kpi-label">Tenant Isolation &amp; ABES Lock</span>
      <span class="kpi-val">403 Cross-Tenant · 409 Exam</span>
      <span class="kpi-sub">Server-side header &amp; quota checks</span>
    </div>
    <div class="kpi-box">
      <span class="kpi-label">Zero-Cost Verification</span>
      <span class="kpi-val">GitHub + Vercel + Render + Neon</span>
      <span class="kpi-sub">$0.00 total · Zero card · Survives restarts</span>
    </div>
  </div>
</body>
</html>`;
}

async function launchBrowser(chromium) {
  try {
    return await chromium.launch({ headless: true });
  } catch (primaryErr) {
    for (const channel of ['msedge', 'chrome']) {
      try {
        return await chromium.launch({ headless: true, channel });
      } catch {
        // try next channel
      }
    }
    throw primaryErr;
  }
}

async function main() {
  let chromium;
  try {
    ({ chromium } = await import('playwright'));
  } catch (err) {
    console.error(
      '[generate-diagrams] Playwright package is not installed yet. Run `npm install` (and `npx playwright install chromium` if needed), then re-run `node scripts/generate-diagrams.mjs`.',
    );
    process.exitCode = 1;
    return;
  }

  fs.mkdirSync(DOCS_DIR, { recursive: true });
  const params = loadParams();
  const html = buildHtml(params);

  let browser;
  try {
    browser = await launchBrowser(chromium);
    const context = await browser.newContext({
      viewport: { width: 1600, height: 1040 },
      deviceScaleFactor: 2,
    });
    const page = await context.newPage();
    await page.setContent(html, { waitUntil: 'load' });

    const pngPath = path.join(DOCS_DIR, 'architecture.png');
    const pdfPath = path.join(DOCS_DIR, 'architecture.pdf');

    await page.screenshot({ path: pngPath, fullPage: false });
    await page.pdf({
      path: pdfPath,
      width: '1600px',
      height: '1040px',
      printBackground: true,
      margin: { top: '0px', right: '0px', bottom: '0px', left: '0px' },
    });

    console.log(`[generate-diagrams] Generated ${pngPath}`);
    console.log(`[generate-diagrams] Generated ${pdfPath}`);
  } finally {
    if (browser) {
      await browser.close();
    }
  }
}

main().catch((err) => {
  console.error('[generate-diagrams] Failed:', err);
  process.exit(1);
});
