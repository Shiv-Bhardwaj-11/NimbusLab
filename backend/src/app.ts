import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cors from 'cors';
import express, { type Express, type NextFunction, type Request, type Response, type Router } from 'express';
import { AppError } from './domain/errors.js';
import { adminRouter } from './routes/admin.js';
import { billingRouter } from './routes/billing.js';
import { configRouter } from './routes/config.js';
import { eventsRouter } from './routes/events.js';
import { healthRouter } from './routes/health.js';
import { hostsRouter } from './routes/hosts.js';
import { vmsRouter } from './routes/vms.js';

function resolveCorsOrigin(): cors.CorsOptions['origin'] {
  const raw = process.env.CORS_ORIGIN?.trim();
  if (!raw || raw === '*') {
    return '*';
  }
  const allowed = raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (allowed.length <= 1) {
    return allowed[0] ?? '*';
  }
  return allowed;
}

function resolveFrontendDistDir(): string | null {
  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    path.resolve(process.cwd(), 'frontend', 'dist'),
    path.resolve(process.cwd(), '..', 'frontend', 'dist'),
    path.resolve(currentDir, '..', '..', 'frontend', 'dist'),
    path.resolve(currentDir, '..', '..', '..', 'frontend', 'dist'),
  ];

  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, 'index.html'))) {
      return dir;
    }
  }
  return null;
}

async function tryLoadBonusRouter(): Promise<Router | null> {
  const modulePath = './routes/bonus.js';
  try {
    const mod = (await import(modulePath)) as { bonusRouter?: Router; default?: Router };
    return mod.bonusRouter ?? mod.default ?? null;
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    const message = err instanceof Error ? err.message : String(err);
    if (
      code === 'ERR_MODULE_NOT_FOUND' ||
      code === 'MODULE_NOT_FOUND' ||
      message.includes('Cannot find module')
    ) {
      return null;
    }
    throw err;
  }
}

export async function createApp(bonusRouter?: Router): Promise<Express> {
  const app = express();

  app.use(
    cors({
      origin: resolveCorsOrigin(),
      methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'X-Role', 'X-Tenant-Id', 'Authorization'],
    }),
  );

  app.use(express.json({ limit: '1mb' }));

  app.use('/health', healthRouter);
  app.use('/api/config', configRouter);
  app.use('/api/hosts', hostsRouter);
  app.use('/api/vms', vmsRouter);
  app.use('/api', billingRouter);
  app.use('/api/events', eventsRouter);
  app.use('/api/admin', adminRouter);

  const resolvedBonusRouter = bonusRouter ?? (await tryLoadBonusRouter());
  if (resolvedBonusRouter) {
    app.use('/api', resolvedBonusRouter);
  }

  // Optional static frontend serving in production or when SERVE_STATIC=true
  if (process.env.NODE_ENV === 'production' || process.env.SERVE_STATIC === 'true') {
    const distDir = resolveFrontendDistDir();
    if (distDir) {
      app.use(express.static(distDir));
      app.get('*', (req, res, next) => {
        if (req.path.startsWith('/api') || req.path === '/health') {
          next();
          return;
        }
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  // JSON 404 handler for API routes
  app.use('/api', (req, res) => {
    res.status(404).json({
      error: 'Endpoint not found',
      code: 'NOT_FOUND',
      reason: `Route ${req.method} ${req.originalUrl} does not exist.`,
    });
  });

  // Global error handler
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof AppError) {
      res.status(err.status).json(err.toJSON());
      return;
    }

    if (
      err instanceof SyntaxError &&
      'status' in err &&
      (err as { status?: unknown }).status === 400
    ) {
      res.status(400).json({
        error: 'Malformed JSON payload',
        code: 'INVALID_JSON',
        reason: 'Request body must be valid JSON.',
      });
      return;
    }

    console.error('[nimbus-backend] Unhandled error:', err);
    res.status(500).json({
      error: 'Internal server error',
      code: 'INTERNAL_SERVER_ERROR',
      reason: 'An unexpected server error occurred.',
    });
  });

  return app;
}
