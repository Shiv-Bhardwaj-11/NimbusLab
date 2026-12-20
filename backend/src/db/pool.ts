import fs from 'node:fs';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import pg from 'pg';

export type QueryParam = unknown;

export interface DbQueryResult<T extends pg.QueryResultRow = pg.QueryResultRow> {
  rows: T[];
  rowCount: number | null;
}

export interface DbClient {
  query<T extends pg.QueryResultRow = pg.QueryResultRow>(
    text: string,
    params?: QueryParam[],
  ): Promise<DbQueryResult<T>>;
}

export interface DbPoolClient extends DbClient {
  release(): void;
}

export interface DbPool extends DbClient {
  connect(): Promise<DbPoolClient>;
  end(): Promise<void>;
}

const DEFAULT_LOCAL_PGLITE_URL = 'pglite://./.data/nimbus-pg';

function resolveDatabaseUrl(explicitUrl?: string): string {
  const url = explicitUrl ?? process.env.DATABASE_URL ?? DEFAULT_LOCAL_PGLITE_URL;
  return url.trim();
}

function shouldUseSsl(connectionString: string): boolean | { rejectUnauthorized: boolean } {
  try {
    const parsed = new URL(connectionString);
    const sslmode = parsed.searchParams.get('sslmode')?.toLowerCase();
    if (sslmode === 'disable') {
      return false;
    }
    if (
      sslmode === 'require' ||
      sslmode === 'verify-ca' ||
      sslmode === 'verify-full' ||
      sslmode === 'no-verify'
    ) {
      return { rejectUnauthorized: false };
    }
    const host = parsed.hostname.toLowerCase();
    const isLocalHost =
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host === '[::1]' ||
      host.endsWith('.local');
    return isLocalHost ? false : { rejectUnauthorized: false };
  } catch {
    return false;
  }
}

class PGlitePoolAdapter implements DbPool {
  private readonly db: PGlite;
  private txChain: Promise<void> = Promise.resolve();

  constructor(dataDir: string) {
    if (dataDir !== 'memory://' && !dataDir.startsWith('idb://')) {
      const resolved = path.resolve(dataDir);
      fs.mkdirSync(resolved, { recursive: true });
      this.db = new PGlite(resolved);
    } else {
      this.db = new PGlite(dataDir);
    }
  }

  async query<T extends pg.QueryResultRow = pg.QueryResultRow>(
    text: string,
    params?: QueryParam[],
  ): Promise<DbQueryResult<T>> {
    await this.db.waitReady;
    const res = await this.db.query<T>(text, params);
    return {
      rows: res.rows,
      rowCount: res.affectedRows ?? res.rows.length,
    };
  }

  async connect(): Promise<DbPoolClient> {
    await this.db.waitReady;
    let releaseLock!: () => void;
    const prev = this.txChain;
    this.txChain = new Promise<void>((resolve) => {
      releaseLock = resolve;
    });
    await prev;
    let released = false;
    return {
      query: async <T extends pg.QueryResultRow = pg.QueryResultRow>(
        text: string,
        params?: QueryParam[],
      ): Promise<DbQueryResult<T>> => {
        const res = await this.db.query<T>(text, params);
        return {
          rows: res.rows,
          rowCount: res.affectedRows ?? res.rows.length,
        };
      },
      release: () => {
        if (!released) {
          released = true;
          releaseLock();
        }
      },
    };
  }

  async end(): Promise<void> {
    await this.db.waitReady;
    await this.db.close();
  }
}

class PgPoolAdapter implements DbPool {
  private readonly pool: pg.Pool;

  constructor(connectionString: string) {
    const ssl = shouldUseSsl(connectionString);
    this.pool = new pg.Pool({
      connectionString,
      ssl: ssl === false ? undefined : ssl,
      max: 10,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 15_000,
    });
  }

  async query<T extends pg.QueryResultRow = pg.QueryResultRow>(
    text: string,
    params?: QueryParam[],
  ): Promise<DbQueryResult<T>> {
    const res = await this.pool.query<T>(text, params);
    return {
      rows: res.rows,
      rowCount: res.rowCount,
    };
  }

  async connect(): Promise<DbPoolClient> {
    const client = await this.pool.connect();
    return {
      query: async <T extends pg.QueryResultRow = pg.QueryResultRow>(
        text: string,
        params?: QueryParam[],
      ): Promise<DbQueryResult<T>> => {
        const res = await client.query<T>(text, params);
        return {
          rows: res.rows,
          rowCount: res.rowCount,
        };
      },
      release: () => client.release(),
    };
  }

  async end(): Promise<void> {
    await this.pool.end();
  }
}

let activePool: DbPool | null = null;
let activeUrl: string | null = null;

function createPool(databaseUrl: string): DbPool {
  if (databaseUrl.startsWith('pglite://')) {
    const target = databaseUrl.slice('pglite://'.length) || 'memory://';
    return new PGlitePoolAdapter(target);
  }
  if (databaseUrl.startsWith('postgres://') || databaseUrl.startsWith('postgresql://')) {
    return new PgPoolAdapter(databaseUrl);
  }
  throw new Error(
    `Unsupported DATABASE_URL protocol "${databaseUrl}". Expected postgresql://, postgres://, or pglite://`,
  );
}

export function getPool(explicitUrl?: string): DbPool {
  const desiredUrl = resolveDatabaseUrl(explicitUrl);
  if (activePool && activeUrl === desiredUrl) {
    return activePool;
  }
  if (activePool && activeUrl !== desiredUrl) {
    const oldPool = activePool;
    activePool = null;
    activeUrl = null;
    void oldPool.end().catch(() => {});
  }
  activePool = createPool(desiredUrl);
  activeUrl = desiredUrl;
  return activePool;
}

export async function closePool(): Promise<void> {
  if (activePool) {
    const toClose = activePool;
    activePool = null;
    activeUrl = null;
    await toClose.end();
  }
}

export async function query<T extends pg.QueryResultRow = pg.QueryResultRow>(
  text: string,
  params?: QueryParam[],
): Promise<DbQueryResult<T>> {
  return getPool().query<T>(text, params);
}

export async function withTransaction<T>(fn: (client: DbClient) => Promise<T>): Promise<T> {
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // Ignore rollback errors if connection already failed
    }
    throw err;
  } finally {
    client.release();
  }
}
