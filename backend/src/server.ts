import 'dotenv/config';
import type { Server } from 'node:http';
import { getConfig } from './config.js';
import { migrate } from './db/migrate.js';
import { closePool } from './db/pool.js';
import { createApp } from './app.js';

async function main(): Promise<void> {
  // Validate central configuration at boot
  getConfig();

  // Initialize database schema & idempotent seeds
  await migrate();

  const app = await createApp();
  const port = process.env.PORT !== undefined ? Number(process.env.PORT) : 4000;
  const host = process.env.HOST || '0.0.0.0';

  const server: Server = app.listen(port, host, () => {
    const addr = server.address();
    const actualPort = typeof addr === 'object' && addr ? addr.port : port;
    console.log(`[nimbus-backend] Listening on http://127.0.0.1:${actualPort}`);
  });

  let shuttingDown = false;
  const shutdown = async (signal: string): Promise<void> => {
    if (shuttingDown) {
      return;
    }
    shuttingDown = true;
    console.log(`[nimbus-backend] Received ${signal}, closing server...`);
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
    });
    await closePool();
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch((err) => {
  console.error('[nimbus-backend] Fatal startup error:', err);
  process.exit(1);
});
