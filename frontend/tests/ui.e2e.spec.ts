import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { expect, test, type Page } from '@playwright/test';

const CURRENT_DIR = path.dirname(fileURLToPath(import.meta.url));
const WORKSPACE_ROOT = path.resolve(CURRENT_DIR, '..', '..');
const BACKEND_DIR = path.join(WORKSPACE_ROOT, 'backend');
const TSX_CLI = path.join(WORKSPACE_ROOT, 'node_modules', 'tsx', 'dist', 'cli.mjs');

interface PgliteHandle {
  connectionString: string;
  close: () => Promise<void>;
}

let tempDir: string;
let pgServer: PgliteHandle | null = null;
let backendProc: ChildProcess | null = null;
let baseUrl = '';

async function startTestStack(): Promise<void> {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-e2e-'));

  const pgliteModPath = path.join(BACKEND_DIR, 'dist', 'db', 'pglite-server.js');
  const pgliteUrl = pathToFileURL(pgliteModPath).href;
  const { startPgliteServer } = (await import(pgliteUrl)) as {
    startPgliteServer: (opts: { port: number; host: string; dataDir: string }) => Promise<PgliteHandle>;
  };

  pgServer = await startPgliteServer({
    port: 0,
    host: '127.0.0.1',
    dataDir: path.join(tempDir, 'pgdata'),
  });

  const args = fs.existsSync(TSX_CLI)
    ? [TSX_CLI, path.join(BACKEND_DIR, 'src', 'server.ts')]
    : [path.join(BACKEND_DIR, 'dist', 'server.js')];

  backendProc = spawn(process.execPath, args, {
    cwd: BACKEND_DIR,
    env: {
      ...process.env,
      PORT: '0',
      HOST: '127.0.0.1',
      SERVE_STATIC: 'true',
      DATABASE_URL: pgServer.connectionString,
      STUDENT_ROLL_NO: '2026-E2E-001',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  const logs: string[] = [];
  baseUrl = await new Promise<string>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`E2E backend startup timed out. Logs:\n${logs.join('')}`));
    }, 25_000);

    const onData = (chunk: Buffer) => {
      const text = chunk.toString('utf-8');
      logs.push(text);
      const match = text.match(/Listening on (http:\/\/127\.0\.0\.1:\d+)/);
      if (match) {
        clearTimeout(timer);
        resolve(match[1]);
      }
    };

    backendProc?.stdout?.on('data', onData);
    backendProc?.stderr?.on('data', onData);
    backendProc?.once('exit', (code, signal) => {
      clearTimeout(timer);
      reject(new Error(`E2E backend exited early (${String(code)} / ${String(signal)}):\n${logs.join('')}`));
    });
  });
}

async function stopTestStack(): Promise<void> {
  if (backendProc && backendProc.exitCode === null && backendProc.signalCode === null) {
    await new Promise<void>((resolve) => {
      const t = setTimeout(() => {
        try {
          backendProc?.kill('SIGKILL');
        } catch {
          // ignore
        }
        resolve();
      }, 5000);
      backendProc?.once('exit', () => {
        clearTimeout(t);
        resolve();
      });
      backendProc?.kill();
    });
  }
  backendProc = null;

  if (pgServer) {
    await pgServer.close();
    pgServer = null;
  }

  if (tempDir) {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

function attachRuntimeGuards(page: Page): {
  pageErrors: Error[];
  consoleErrors: string[];
  serverErrors: string[];
} {
  const pageErrors: Error[] = [];
  const consoleErrors: string[] = [];
  const serverErrors: string[] = [];

  page.on('pageerror', (err) => {
    pageErrors.push(err);
  });
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      const text = msg.text();
      // Negative test cases intentionally trigger 400/409 API rejections (e.g. EXCEEDS_MAX_HOST_SPEC, INVALID_AS_OF, EXAM_MODE_LOCKED)
      if (!/Failed to load resource: the server responded with a status of 4\d\d/.test(text)) {
        consoleErrors.push(text);
      }
    }
  });
  page.on('response', (res) => {
    if (res.status() >= 500) {
      serverErrors.push(`${res.status()} ${res.url()}`);
    }
  });

  return { pageErrors, consoleErrors, serverErrors };
}

async function maybeCaptureScreenshot(
  page: Page,
  filename: string,
  scrollTargetSelector?: string,
): Promise<void> {
  const dir = process.env.E2E_SCREENSHOT_DIR;
  if (!dir) return;
  fs.mkdirSync(dir, { recursive: true });
  if (scrollTargetSelector) {
    await page.locator(scrollTargetSelector).evaluate((el) => {
      el.scrollIntoView({ behavior: 'instant', block: 'start' });
    });
  }
  await page.waitForTimeout(550);
  await page.screenshot({ path: path.join(dir, filename), fullPage: false });
}

test.describe.serial('NimbusLab Mini IaaS Console — Full E2E & Motion Verification', () => {
  test.beforeAll(async () => {
    await startTestStack();
  });

  test.afterAll(async () => {
    await stopTestStack();
  });

  test('executes continuous 5-chapter flow, Hero/Dock/StatusIsland, theme toggle, all 10 core IaaS flows, command palette, and motion safety', async ({
    page,
  }) => {
    const guards = attachRuntimeGuards(page);
    await page.setViewportSize({ width: 1440, height: 900 });

    await page.goto(baseUrl, { waitUntil: 'networkidle' });

    // 0. Hero + 3D Cluster Viewport + FloatingDock + StatusIsland + Theme Toggle
    await expect(page.locator('#hero-stage')).toBeVisible();
    await expect(page.getByTestId('stage-pill-hero')).toBeVisible();
    await expect(page.getByTestId('stage-pill-workload')).toBeVisible();
    await expect(page.getByTestId('stage1-workload-studio')).toBeVisible();
    await expect(page.getByTestId('abes-lab-view')).toBeVisible();
    await expect(page.getByTestId('studio-sizer-prompt')).toBeVisible();
    await expect(page.getByTestId('health-badge')).toContainText('Problem 1');
    await expect(page.getByTestId('health-badge')).toContainText('2026-E2E-001');
    await expect(page.getByTestId('header-active-policy')).toHaveText('best-fit');
    await maybeCaptureScreenshot(page, 'v2-hero-dark.png', '#hero-stage');

    // Verify Dark ("Obsidian Void") <-> Light ("Recent Gallery") theme toggle
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await page.getByTestId('theme-toggle-btn').click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    expect(await page.evaluate(() => localStorage.getItem('nimbuslab-theme'))).toBe('light');
    await page.getByTestId('theme-toggle-btn').click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    expect(await page.evaluate(() => localStorage.getItem('nimbuslab-theme'))).toBe('dark');

    // Navigate via FloatingDock to Chapter 1 & Exercise Kestrel Node-Wiring Sizer
    await page.getByTestId('nav-tab-abes').click();
    await page
      .getByTestId('studio-sizer-prompt')
      .fill('Ubuntu Docker microservices lab for 30 students');
    await page.getByTestId('studio-sizer-analyze').click();
    await expect(page.getByTestId('studio-blueprint-card')).toBeVisible();
    await expect(page.getByTestId('studio-preflight-host-01')).toBeVisible();
    await maybeCaptureScreenshot(page, 'v2-wiring-dark.png', '#stage-workload');

    // Navigate via FloatingDock to Chapter 2 (Cluster Observatory)
    await page.getByTestId('nav-tab-dashboard').click();

    // 1. Host Dashboard & Page 1 System Parameters
    await expect(page.getByTestId('host-dashboard-view')).toBeVisible();
    await expect(page.getByTestId('kpi-cluster-vcpu')).toHaveText('0 / 96');
    await expect(page.getByTestId('kpi-cluster-ram')).toHaveText('0 / 128 GB');

    for (const hostId of ['host-01', 'host-02', 'host-03', 'host-04']) {
      await expect(page.getByTestId(`host-card-${hostId}`)).toBeVisible();
      await expect(page.getByTestId(`host-${hostId}-vcpu-usage`)).toHaveText('0 / 24');
      await expect(page.getByTestId(`host-${hostId}-ram-usage`)).toHaveText('0 / 32 GB');
    }

    // Policy toggle First-Fit -> Best-Fit
    await page.getByTestId('policy-toggle-first-fit').click();
    await expect(page.getByTestId('header-active-policy')).toHaveText('first-fit');
    await expect(page.getByTestId('status-notice-banner')).toContainText('FIRST-FIT');

    await page.getByTestId('policy-toggle-best-fit').click();
    await expect(page.getByTestId('header-active-policy')).toHaveText('best-fit');

    // 2. Create VM via Plain-English AI Sizer + Rejection Banner Clarity
    await page.getByTestId('open-create-vm-btn').click();
    await expect(page.getByTestId('create-vm-modal')).toBeVisible();

    await page.getByTestId('create-mode-sizer').click();
    await page
      .getByTestId('sizer-prompt-input')
      .fill('Ubuntu Docker microservices lab for 30 students');
    await page.getByTestId('sizer-analyze-btn').click();
    await expect(page.getByTestId('sizer-recommendation-card')).toBeVisible();
    await page.getByTestId('sizer-apply-btn').click();

    await expect(page.getByTestId('create-vm-form')).toBeVisible();
    await page.getByTestId('create-vm-name').fill('e2e-alpha-1');
    await page.getByTestId('create-vm-tenant').fill('cs-3a');
    await page.getByTestId('create-vm-vcpu').fill('4');
    await page.getByTestId('create-vm-ram').fill('8');
    await page.getByTestId('create-vm-submit').click();

    await expect(page.getByTestId('create-vm-modal')).toBeHidden();
    await expect(page.getByTestId('status-notice-banner')).toContainText('e2e-alpha-1');
    await expect(page.getByTestId('host-host-01-vcpu-usage')).toHaveText('4 / 24');
    await expect(page.getByTestId('host-host-01-ram-usage')).toHaveText('8 / 32 GB');

    const alphaPill = page.getByTestId('host-dashboard-view').locator('[data-vm-name="e2e-alpha-1"]');
    await expect(alphaPill).toBeVisible();
    const alphaTestId = await alphaPill.getAttribute('data-testid');
    const alphaVmId = alphaTestId!.replace('host-vm-pill-', '');

    // Verify persistent high-contrast rejection banner on capacity ceiling violation
    await page.getByTestId('open-create-vm-btn').click();
    await page.getByTestId('create-vm-name').fill('oversized-vm');
    await page.getByTestId('create-vm-tenant').fill('cs-3a');
    await page.getByTestId('create-vm-vcpu').fill('25');
    await page.getByTestId('create-vm-ram').fill('8');
    await page.getByTestId('create-vm-submit').click();

    await expect(page.getByTestId('create-vm-rejection-banner')).toBeVisible();
    await expect(page.getByTestId('create-vm-rejection-code')).toHaveText('EXCEEDS_MAX_HOST_SPEC');
    await expect(page.getByTestId('create-vm-rejection-reason')).toContainText('24 virtual vCPU');
    // Close modal cleanly
    await page.getByTestId('create-vm-close').click();
    await expect(page.getByTestId('create-vm-modal')).toBeHidden();

    // Create a second VM for cs-3b so multi-tenant isolation & heatmap redaction are exercised
    await page.getByTestId('open-create-vm-btn').click();
    await page.getByTestId('create-vm-name').fill('e2e-beta-1');
    await page.getByTestId('create-vm-tenant').fill('cs-3b');
    await page.getByTestId('create-vm-vcpu').fill('2');
    await page.getByTestId('create-vm-ram').fill('4');
    await page.getByTestId('create-vm-submit').click();
    await expect(page.getByTestId('create-vm-modal')).toBeHidden();
    await expect(page.getByTestId('host-host-01-vcpu-usage')).toHaveText('6 / 24');

    // Capture Chapter 2 Observatory (Dark Obsidian Void) and Recent Gallery (Light Theme)
    await maybeCaptureScreenshot(page, 'v2-observatory-dark.png', '#stage-observatory');
    await page.getByTestId('theme-toggle-btn').click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await maybeCaptureScreenshot(page, 'v2-gallery-light.png', '#stage-observatory');
    await page.getByTestId('theme-toggle-btn').click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

    // 3. VM Lifecycle (Stop -> Start -> Admin Live Migrate)
    await page.getByTestId('nav-tab-vms').click();
    await expect(page.getByTestId('vm-fleet-view')).toBeVisible();

    await page.getByTestId(`vm-stop-${alphaVmId}`).click();
    await expect(page.getByTestId(`vm-status-${alphaVmId}`)).toHaveText('STOPPED');

    await page.getByTestId(`vm-start-${alphaVmId}`).click();
    await expect(page.getByTestId(`vm-status-${alphaVmId}`)).toHaveText('RUNNING');

    await page.getByTestId(`vm-migrate-select-${alphaVmId}`).selectOption('host-02');
    await page.getByTestId(`vm-migrate-btn-${alphaVmId}`).click();
    await expect(page.getByTestId('status-notice-banner')).toContainText('host-02');
    await maybeCaptureScreenshot(page, 'v2-fleet-dark.png', '#fleet-section');

    // Confirm VM pill moved onto host-02 on Host Dashboard
    await page.getByTestId('nav-tab-dashboard').click();
    await expect(
      page.getByTestId('host-card-host-02').getByTestId(`host-vm-pill-${alphaVmId}`),
    ).toBeVisible();
    await expect(page.getByTestId('host-host-02-vcpu-usage')).toHaveText('4 / 24');

    // 4. Tenant Isolation via Persona Switcher
    await page.getByTestId('persona-switcher').selectOption('tenant:cs-3a');
    await expect(page.getByTestId('active-persona-badge')).toHaveText('cs-3a');
    await expect(page.getByTestId('policy-readonly-badge')).toBeVisible();
    // Tenant sees own VM on dashboard, does NOT see cs-3b's e2e-beta-1
    await expect(
      page.getByTestId('host-dashboard-view').locator('[data-vm-name="e2e-alpha-1"]'),
    ).toBeVisible();
    await expect(page.locator('[data-vm-name="e2e-beta-1"]')).toHaveCount(0);

    // Tenant VM Fleet hides other tenants & migration controls
    await page.getByTestId('nav-tab-vms').click();
    await expect(
      page.getByTestId('vm-fleet-view').locator('[data-vm-name="e2e-alpha-1"]'),
    ).toBeVisible();
    await expect(page.locator('[data-vm-name="e2e-beta-1"]')).toHaveCount(0);
    await expect(page.getByTestId(`vm-migrate-btn-${alphaVmId}`)).toHaveCount(0);

    // Tenant Consolidation shows Admin-only guard
    await page.getByTestId('nav-tab-consolidation').click();
    await expect(page.getByTestId('consolidation-admin-only')).toBeVisible();

    // 5. Heatmap Redaction (Tenant cs-3a sees own block + REDACTED block for cs-3b)
    await page.getByTestId('nav-tab-heatmap').click();
    await expect(page.getByTestId('heatmap-view')).toBeVisible();
    await expect(page.getByTestId('heatmap-vm-block')).toHaveCount(1);
    await expect(page.getByTestId('heatmap-redacted-block')).toHaveCount(1);

    // 6. Tenant Billing & Event Audit Log + Invalid as_of Banner
    await page.getByTestId('nav-tab-billing').click();
    await expect(page.getByTestId('billing-audit-view')).toBeVisible();
    await expect(page.getByTestId('billing-tenant-locked')).toContainText('cs-3a');
    await expect(page.getByTestId('billing-total-inr')).toContainText('₹');
    await expect(page.getByTestId('event-log-table')).toContainText('MIGRATED');

    await page.getByTestId('billing-as-of-input').fill('invalid-timestamp');
    await page.getByTestId('billing-refresh-btn').click();
    await expect(page.getByTestId('billing-rejection-banner')).toBeVisible();
    await expect(page.getByTestId('billing-rejection-code')).toHaveText('INVALID_AS_OF');
    await page.getByTestId('billing-as-of-input').fill('');
    await page.getByTestId('billing-refresh-btn').click();
    await maybeCaptureScreenshot(page, 'v2-billing-dark.png', '#billing-section');

    // Switch back to Admin for Consolidation, Auto-Scale, and ABES Lab Controls
    await page.getByTestId('persona-switcher').selectOption('admin');
    await expect(page.getByTestId('active-persona-badge')).toHaveText('admin');

    // 7. Green Consolidation Planner
    await page.getByTestId('nav-tab-consolidation').click();
    await expect(page.getByTestId('consolidation-view')).toBeVisible();
    await page.getByTestId('consolidation-plan-btn').click();
    await expect(page.getByTestId('consolidation-watts')).toBeVisible();
    await expect(page.getByTestId('consolidation-inr-saved')).toBeVisible();
    await expect(page.getByTestId('consolidation-co2')).toBeVisible();
    await maybeCaptureScreenshot(page, 'v2-economics-dark.png', '#consolidation-section');
    await page.getByTestId('consolidation-apply-btn').click();
    await expect(page.getByTestId('consolidation-applied-banner')).toBeVisible();

    // 8. Auto-Scaling Group Create + Spike + Cool
    await page.getByTestId('nav-tab-autoscale').click();
    await expect(page.getByTestId('autoscale-view')).toBeVisible();
    await page.getByTestId('asg-create-btn').click();

    const asgCard = page.locator('[data-testid^="asg-card-"]').first();
    await expect(asgCard).toBeVisible();
    const asgTestId = await asgCard.getAttribute('data-testid');
    const asgId = asgTestId!.replace('asg-card-', '');

    await expect(page.getByTestId(`asg-replicas-${asgId}`)).toContainText('1 / 4');
    await page.getByTestId(`asg-spike-btn-${asgId}`).click();
    await expect(page.getByTestId(`asg-replicas-${asgId}`)).toContainText('2 / 4');

    // 9. ABES Exam Mode & Batch Quotas
    await page.getByTestId('nav-tab-abes').click();
    await expect(page.getByTestId('abes-lab-view')).toBeVisible();
    await expect(page.getByTestId('abes-quotas-table')).toContainText('cs-3a');
    await expect(page.getByTestId('exam-mode-status-badge')).toHaveText('OPEN LAB');

    await page.getByTestId('exam-mode-toggle').click();
    await expect(page.getByTestId('exam-mode-status-badge')).toHaveText('LOCKED');
    await expect(page.getByTestId('sidebar-exam-mode-badge')).toBeVisible();

    // Verify cs-3a is blocked while exam lock is active
    await page.getByTestId('persona-switcher').selectOption('tenant:cs-3a');
    await page.getByTestId('open-create-vm-btn').click();
    await page.getByTestId('create-vm-name').fill('exam-blocked-vm');
    await page.getByTestId('create-vm-submit').click();
    await expect(page.getByTestId('create-vm-rejection-code')).toHaveText('EXAM_MODE_LOCKED');
    await page.getByTestId('create-vm-close').click();

    // Unlock exam mode as admin
    await page.getByTestId('persona-switcher').selectOption('admin');
    await page.getByTestId('nav-tab-abes').click();
    await page.getByTestId('exam-mode-toggle').click();
    await expect(page.getByTestId('exam-mode-status-badge')).toHaveText('OPEN LAB');

    // 10. Command Palette (Ctrl+K) & Reduced Motion Safety
    await page.keyboard.press('Control+k');
    await expect(page.getByTestId('command-palette-modal')).toBeVisible();
    await page.getByTestId('command-palette-input').fill('heatmap');
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('heatmap-view')).toBeVisible();

    // Verify prefers-reduced-motion keeps views & modals responsive and visible
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.getByTestId('nav-tab-dashboard').click();
    await expect(page.getByTestId('host-dashboard-view')).toBeVisible();
    const opacity = await page
      .getByTestId('host-dashboard-view')
      .evaluate((el) => Number(getComputedStyle(el).opacity));
    expect(opacity).toBe(1);

    // Assert zero uncaught runtime page errors, zero console errors, and zero 5xx API failures
    expect(guards.pageErrors).toEqual([]);
    expect(guards.consoleErrors).toEqual([]);
    expect(guards.serverErrors).toEqual([]);
  });
});
