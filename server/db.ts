import fs from 'node:fs';
import path from 'node:path';
import { Pool } from 'pg';

export type SqlParam = string | number | boolean | null;

export interface SqlDatabase {
  readonly driver: 'postgres' | 'sqlite';
  query<T extends Record<string, unknown> = Record<string, unknown>>(
    sql: string,
    params?: SqlParam[],
  ): Promise<T[]>;
  queryOne<T extends Record<string, unknown> = Record<string, unknown>>(
    sql: string,
    params?: SqlParam[],
  ): Promise<T | null>;
  execute(sql: string, params?: SqlParam[]): Promise<{ changes: number }>;
  transaction<T>(fn: (tx: SqlDatabase) => Promise<T>): Promise<T>;
}

const SCHEMA_STATEMENTS: readonly string[] = [
  `CREATE TABLE IF NOT EXISTS admin_auth (
    id TEXT PRIMARY KEY,
    username TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS admin_sessions (
    token_hash TEXT PRIMARY KEY,
    username TEXT NOT NULL,
    expires_at BIGINT NOT NULL,
    created_at BIGINT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_admin_sessions_expires ON admin_sessions (expires_at)`,
  `CREATE TABLE IF NOT EXISTS artworks (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL DEFAULT '',
    alt TEXT NOT NULL,
    image_url TEXT NOT NULL,
    storage_path TEXT NOT NULL DEFAULT '',
    width INTEGER NOT NULL,
    height INTEGER NOT NULL,
    variant TEXT NOT NULL DEFAULT 'a',
    sort_order INTEGER NOT NULL DEFAULT 10,
    published INTEGER NOT NULL DEFAULT 1,
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_artworks_pub_order ON artworks (published, sort_order, created_at)`,
  `CREATE TABLE IF NOT EXISTS photos (
    id TEXT PRIMARY KEY,
    caption TEXT NOT NULL DEFAULT '',
    location TEXT NOT NULL DEFAULT '',
    date TEXT NOT NULL DEFAULT '',
    alt TEXT NOT NULL,
    image_url TEXT NOT NULL,
    storage_path TEXT NOT NULL DEFAULT '',
    width INTEGER NOT NULL,
    height INTEGER NOT NULL,
    variant TEXT NOT NULL DEFAULT 'a',
    sort_order INTEGER NOT NULL DEFAULT 10,
    published INTEGER NOT NULL DEFAULT 1,
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_photos_pub_order ON photos (published, sort_order, created_at)`,
  `CREATE TABLE IF NOT EXISTS recommendations (
    id TEXT PRIMARY KEY,
    category TEXT NOT NULL DEFAULT 'artist',
    album TEXT NOT NULL,
    artist TEXT NOT NULL,
    year TEXT NOT NULL DEFAULT '',
    city TEXT NOT NULL DEFAULT '',
    members TEXT NOT NULL DEFAULT '',
    cover_url TEXT NOT NULL,
    storage_path TEXT NOT NULL DEFAULT '',
    rating INTEGER NOT NULL DEFAULT 5,
    note TEXT NOT NULL DEFAULT '',
    listen_url TEXT NOT NULL DEFAULT '',
    spotify_url TEXT NOT NULL DEFAULT '',
    soundcloud_url TEXT NOT NULL DEFAULT '',
    instagram_url TEXT NOT NULL DEFAULT '',
    band_links_json TEXT NOT NULL DEFAULT '[]',
    band_photos_json TEXT NOT NULL DEFAULT '[]',
    discography_json TEXT NOT NULL DEFAULT '[]',
    width INTEGER NOT NULL,
    height INTEGER NOT NULL,
    variant TEXT NOT NULL DEFAULT 'a',
    sort_order INTEGER NOT NULL DEFAULT 10,
    published INTEGER NOT NULL DEFAULT 1,
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_recommendations_pub_order ON recommendations (published, sort_order, created_at)`,
  `CREATE TABLE IF NOT EXISTS media_assets (
    id TEXT PRIMARY KEY,
    data_url TEXT NOT NULL,
    mime_type TEXT NOT NULL,
    width INTEGER NOT NULL,
    height INTEGER NOT NULL,
    published INTEGER NOT NULL DEFAULT 1,
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS site_settings (
    id TEXT PRIMARY KEY,
    listenbrainz_username TEXT NOT NULL DEFAULT '',
    updated_at BIGINT NOT NULL
  )`,
];

function convertPgParamsToSqlite(
  sql: string,
  params: SqlParam[],
): { sql: string; values: Array<string | number | null> } {
  const orderedValues: Array<string | number | null> = [];
  const sqliteSql = sql.replace(/\$(\d+)/g, (_match, rawIndex: string) => {
    const idx = Number(rawIndex) - 1;
    const raw = params[idx];
    if (typeof raw === 'boolean') {
      orderedValues.push(raw ? 1 : 0);
    } else if (raw === undefined) {
      orderedValues.push(null);
    } else {
      orderedValues.push(raw);
    }
    return '?';
  });
  return { sql: sqliteSql, values: orderedValues };
}

function createPostgresAdapter(pool: Pool): SqlDatabase {
  const wrapQueryable = (runner: {
    query: Pool['query'];
  }): Omit<SqlDatabase, 'transaction'> => ({
    driver: 'postgres',
    async query<T extends Record<string, unknown>>(
      sql: string,
      params: SqlParam[] = [],
    ): Promise<T[]> {
      const normalized = params.map((p) => (typeof p === 'boolean' ? (p ? 1 : 0) : p));
      const result = await runner.query(sql, normalized);
      return result.rows as T[];
    },
    async queryOne<T extends Record<string, unknown>>(
      sql: string,
      params: SqlParam[] = [],
    ): Promise<T | null> {
      const rows = await this.query<T>(sql, params);
      return rows[0] ?? null;
    },
    async execute(sql: string, params: SqlParam[] = []) {
      const normalized = params.map((p) => (typeof p === 'boolean' ? (p ? 1 : 0) : p));
      const result = await runner.query(sql, normalized);
      return { changes: result.rowCount ?? 0 };
    },
  });

  const base = wrapQueryable(pool);
  return {
    ...base,
    async transaction<T>(fn: (tx: SqlDatabase) => Promise<T>): Promise<T> {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const txBase = wrapQueryable(client);
        const txAdapter: SqlDatabase = {
          ...txBase,
          transaction: async (nestedFn) => nestedFn(txAdapter),
        };
        const value = await fn(txAdapter);
        await client.query('COMMIT');
        return value;
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }
    },
  };
}

async function createSqliteAdapter(): Promise<SqlDatabase> {
  const sqliteModule = await import('node:sqlite');
  const dataDir = process.env.VERCEL
    ? '/tmp/fr0ggyart-data'
    : path.resolve(process.cwd(), 'data');
  fs.mkdirSync(dataDir, { recursive: true });
  const dbPath = path.join(dataDir, 'portfolio.sqlite');

  const sqlite = new sqliteModule.DatabaseSync(dbPath);
  sqlite.exec('PRAGMA journal_mode = WAL;');
  sqlite.exec('PRAGMA foreign_keys = ON;');
  sqlite.exec('PRAGMA busy_timeout = 5000;');

  const adapter: SqlDatabase = {
    driver: 'sqlite',
    async query<T extends Record<string, unknown>>(
      sql: string,
      params: SqlParam[] = [],
    ): Promise<T[]> {
      const { sql: q, values } = convertPgParamsToSqlite(sql, params);
      const stmt = sqlite.prepare(q);
      return stmt.all(...values) as T[];
    },
    async queryOne<T extends Record<string, unknown>>(
      sql: string,
      params: SqlParam[] = [],
    ): Promise<T | null> {
      const { sql: q, values } = convertPgParamsToSqlite(sql, params);
      const stmt = sqlite.prepare(q);
      const row = stmt.get(...values);
      return (row as T | undefined) ?? null;
    },
    async execute(sql: string, params: SqlParam[] = []) {
      const { sql: q, values } = convertPgParamsToSqlite(sql, params);
      const stmt = sqlite.prepare(q);
      const info = stmt.run(...values);
      return { changes: Number(info.changes ?? 0) };
    },
    async transaction<T>(fn: (tx: SqlDatabase) => Promise<T>): Promise<T> {
      sqlite.exec('BEGIN IMMEDIATE');
      try {
        const result = await fn(adapter);
        sqlite.exec('COMMIT');
        return result;
      } catch (error) {
        sqlite.exec('ROLLBACK');
        throw error;
      }
    },
  };

  return adapter;
}

let dbPromise: Promise<SqlDatabase> | null = null;

function resolveDatabaseUrl(): string | null {
  const candidates = [
    process.env.DATABASE_URL,
    process.env.POSTGRES_URL,
    process.env.POSTGRES_PRISMA_URL,
  ];
  for (const candidate of candidates) {
    if (typeof candidate === 'string' && candidate.trim()) {
      return candidate.trim();
    }
  }
  return null;
}

export function getDb(): Promise<SqlDatabase> {
  if (!dbPromise) {
    dbPromise = (async () => {
      const databaseUrl = resolveDatabaseUrl();
      let adapter: SqlDatabase;

      if (databaseUrl) {
        const needsSsl =
          !/localhost|127\.0\.0\.1/i.test(databaseUrl) &&
          !/sslmode=disable/i.test(databaseUrl);
        const pool = new Pool({
          connectionString: databaseUrl,
          max: 8,
          idleTimeoutMillis: 30_000,
          connectionTimeoutMillis: 10_000,
          ...(needsSsl ? { ssl: { rejectUnauthorized: false } } : {}),
        });
        adapter = createPostgresAdapter(pool);
      } else {
        adapter = await createSqliteAdapter();
      }

      for (const ddl of SCHEMA_STATEMENTS) {
        await adapter.execute(ddl);
      }

      return adapter;
    })();
  }
  return dbPromise;
}
