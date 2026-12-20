import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';

export interface StartPgliteServerOptions {
  port?: number;
  host?: string;
  dataDir?: string;
  maxConnections?: number;
  debug?: boolean;
}

export interface PgliteServerHandle {
  server: PGLiteSocketServer;
  db: PGlite;
  port: number;
  host: string;
  dataDir: string;
  connectionString: string;
  close: () => Promise<void>;
}

export async function startPgliteServer(
  options: StartPgliteServerOptions = {},
): Promise<PgliteServerHandle> {
  const envPort = process.env.PGLITE_PORT !== undefined ? Number(process.env.PGLITE_PORT) : undefined;
  const port = options.port ?? (envPort !== undefined && Number.isFinite(envPort) ? envPort : 5432);
  const host = options.host ?? process.env.PGLITE_HOST ?? '127.0.0.1';
  const rawDataDir = options.dataDir ?? process.env.PGLITE_DATA_DIR ?? './.data/nimbus-pg';

  let db: PGlite;
  let resolvedDataDir = rawDataDir;
  if (rawDataDir !== 'memory://' && !rawDataDir.startsWith('idb://')) {
    resolvedDataDir = path.resolve(rawDataDir);
    fs.mkdirSync(resolvedDataDir, { recursive: true });
    db = new PGlite(resolvedDataDir);
  } else {
    db = new PGlite(rawDataDir);
  }

  await db.waitReady;

  const server = new PGLiteSocketServer({
    db,
    port,
    host,
    maxConnections: options.maxConnections ?? 25,
    debug: options.debug ?? false,
  });

  await server.start();
  const conn = server.getServerConn();
  const actualPortStr = conn.includes(':') ? conn.split(':').pop() : String(port);
  const actualPort = Number(actualPortStr);
  const connectionString = `postgres://postgres:postgres@${host}:${actualPort}/postgres`;

  let closed = false;
  const close = async (): Promise<void> => {
    if (closed) {
      return;
    }
    closed = true;
    await server.stop();
    await db.close();
  };

  return {
    server,
    db,
    port: actualPort,
    host,
    dataDir: resolvedDataDir,
    connectionString,
    close,
  };
}

const isEntryPoint =
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isEntryPoint) {
  startPgliteServer()
    .then((handle) => {
      console.log(
        `[pglite-server] Listening at ${handle.connectionString} (dataDir: ${handle.dataDir})`,
      );
      const shutdown = async () => {
        console.log('[pglite-server] Shutting down...');
        await handle.close();
        process.exit(0);
      };
      process.on('SIGINT', () => void shutdown());
      process.on('SIGTERM', () => void shutdown());
    })
    .catch((err) => {
      console.error('[pglite-server] Failed to start:', err);
      process.exit(1);
    });
}
