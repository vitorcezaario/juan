import fs from 'node:fs';
import path from 'node:path';
import { Pool } from 'pg';

export type SqlParam = string | number | boolean | null;

export class DatabaseConfigError extends Error {
  readonly code: string;
  constructor(message: string, code = 'DB_CONFIG_ERROR') {
    super(message);
    this.name = 'DatabaseConfigError';
    this.code = code;
  }
}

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
  `CREATE TABLE IF NOT EXISTS fr0ggy_admin_sessions (
    token_hash TEXT PRIMARY KEY,
    username TEXT NOT NULL,
    expires_at BIGINT NOT NULL,
    created_at BIGINT NOT NULL,
    session_id TEXT NOT NULL DEFAULT '',
    device_label TEXT NOT NULL DEFAULT '',
    last_seen_at BIGINT NOT NULL DEFAULT 0
  )`,
  `CREATE INDEX IF NOT EXISTS idx_fr0ggy_admin_sessions_expires ON fr0ggy_admin_sessions (expires_at)`,
  `CREATE TABLE IF NOT EXISTS fr0ggy_admin_mfa (
    id TEXT PRIMARY KEY,
    enabled INTEGER NOT NULL DEFAULT 0,
    secret_enc TEXT NOT NULL DEFAULT '',
    pending_secret_enc TEXT NOT NULL DEFAULT '',
    pending_created_at BIGINT NOT NULL DEFAULT 0,
    recovery_hashes_json TEXT NOT NULL DEFAULT '[]',
    last_used_step BIGINT NOT NULL DEFAULT 0,
    enabled_at BIGINT NOT NULL DEFAULT 0,
    updated_at BIGINT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS fr0ggy_mfa_challenges (
    token_hash TEXT PRIMARY KEY,
    username TEXT NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    expires_at BIGINT NOT NULL,
    created_at BIGINT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_fr0ggy_mfa_challenges_expires ON fr0ggy_mfa_challenges (expires_at)`,
  `CREATE TABLE IF NOT EXISTS fr0ggy_auth_rate_limits (
    ip_hash TEXT PRIMARY KEY,
    attempts_json TEXT NOT NULL DEFAULT '[]',
    updated_at BIGINT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_fr0ggy_auth_rate_limits_updated ON fr0ggy_auth_rate_limits (updated_at)`,
  `CREATE TABLE IF NOT EXISTS fr0ggy_security_events (
    id TEXT PRIMARY KEY,
    event_type TEXT NOT NULL,
    device_label TEXT NOT NULL DEFAULT '',
    detail TEXT NOT NULL DEFAULT '',
    created_at BIGINT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_fr0ggy_security_events_created ON fr0ggy_security_events (created_at DESC)`,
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
    featured INTEGER NOT NULL DEFAULT 0,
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
    preview_track_json TEXT NOT NULL DEFAULT '',
    width INTEGER NOT NULL,
    height INTEGER NOT NULL,
    variant TEXT NOT NULL DEFAULT 'a',
    sort_order INTEGER NOT NULL DEFAULT 10,
    published INTEGER NOT NULL DEFAULT 1,
    featured INTEGER NOT NULL DEFAULT 0,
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
  `CREATE TABLE IF NOT EXISTS fr0ggy_site_settings (
    id TEXT PRIMARY KEY,
    listenbrainz_username TEXT NOT NULL DEFAULT '',
    author_username TEXT NOT NULL DEFAULT '',
    updated_at BIGINT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS fr0ggy_artist_profile (
    id TEXT PRIMARY KEY,
    display_name TEXT NOT NULL DEFAULT '',
    role TEXT NOT NULL DEFAULT '',
    city TEXT NOT NULL DEFAULT '',
    bio TEXT NOT NULL DEFAULT '',
    avatar_url TEXT NOT NULL DEFAULT '',
    avatar_storage_path TEXT NOT NULL DEFAULT '',
    avatar_width INTEGER NOT NULL DEFAULT 0,
    avatar_height INTEGER NOT NULL DEFAULT 0,
    contact_email TEXT NOT NULL DEFAULT '',
    instagram_url TEXT NOT NULL DEFAULT '',
    links_json TEXT NOT NULL DEFAULT '[]',
    updated_at BIGINT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS guestbook_entries (
    id TEXT PRIMARY KEY,
    author TEXT NOT NULL,
    location TEXT NOT NULL DEFAULT '',
    message TEXT NOT NULL,
    signature_strokes_json TEXT NOT NULL DEFAULT '[]',
    variant TEXT NOT NULL DEFAULT 'a',
    published INTEGER NOT NULL DEFAULT 1,
    created_at BIGINT NOT NULL,
    user_id TEXT NOT NULL DEFAULT '',
    username TEXT NOT NULL DEFAULT ''
  )`,
  `CREATE INDEX IF NOT EXISTS idx_guestbook_pub_created ON guestbook_entries (published, created_at DESC)`,
  `CREATE TABLE IF NOT EXISTS site_users (
    id TEXT PRIMARY KEY,
    username TEXT NOT NULL UNIQUE,
    display_name TEXT NOT NULL DEFAULT '',
    bio TEXT NOT NULL DEFAULT '',
    location TEXT NOT NULL DEFAULT '',
    pronouns TEXT NOT NULL DEFAULT '',
    status_note TEXT NOT NULL DEFAULT '',
    accent_ink TEXT NOT NULL DEFAULT 'crimson',
    doodle_strokes_json TEXT NOT NULL DEFAULT '[]',
    avatar_url TEXT NOT NULL DEFAULT '',
    avatar_storage_path TEXT NOT NULL DEFAULT '',
    social_links_json TEXT NOT NULL DEFAULT '[]',
    password_hash TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'active',
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_site_users_username ON site_users (username)`,
  `CREATE TABLE IF NOT EXISTS site_user_sessions (
    token_hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    expires_at BIGINT NOT NULL,
    created_at BIGINT NOT NULL,
    last_seen_at BIGINT NOT NULL DEFAULT 0
  )`,
  `CREATE INDEX IF NOT EXISTS idx_site_user_sessions_user ON site_user_sessions (user_id)`,
  `CREATE INDEX IF NOT EXISTS idx_site_user_sessions_expires ON site_user_sessions (expires_at)`,
  `CREATE TABLE IF NOT EXISTS item_comments (
    id TEXT PRIMARY KEY,
    target_type TEXT NOT NULL,
    target_id TEXT NOT NULL,
    parent_id TEXT NOT NULL DEFAULT '',
    user_id TEXT NOT NULL,
    username TEXT NOT NULL,
    display_name TEXT NOT NULL DEFAULT '',
    body TEXT NOT NULL,
    published INTEGER NOT NULL DEFAULT 1,
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_item_comments_target ON item_comments (target_type, target_id, published, created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_item_comments_created ON item_comments (created_at DESC)`,
  `CREATE TABLE IF NOT EXISTS blog_posts (
    id TEXT PRIMARY KEY,
    slug TEXT NOT NULL UNIQUE,
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    mood TEXT NOT NULL DEFAULT '',
    listening_to TEXT NOT NULL DEFAULT '',
    image_url TEXT NOT NULL DEFAULT '',
    storage_path TEXT NOT NULL DEFAULT '',
    width INTEGER NOT NULL DEFAULT 0,
    height INTEGER NOT NULL DEFAULT 0,
    variant TEXT NOT NULL DEFAULT 'a',
    pinned INTEGER NOT NULL DEFAULT 0,
    published INTEGER NOT NULL DEFAULT 1,
    tags_json TEXT NOT NULL DEFAULT '[]',
    gallery_json TEXT NOT NULL DEFAULT '[]',
    preview_track_json TEXT NOT NULL DEFAULT '',
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_blog_posts_slug ON blog_posts (slug)`,
  `CREATE INDEX IF NOT EXISTS idx_blog_posts_pub_order ON blog_posts (published, pinned DESC, created_at DESC)`,
  `CREATE TABLE IF NOT EXISTS blog_post_likes (
    post_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    created_at BIGINT NOT NULL,
    PRIMARY KEY (post_id, user_id)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_blog_post_likes_post ON blog_post_likes (post_id)`,
  `CREATE TABLE IF NOT EXISTS artwork_likes (
    artwork_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    created_at BIGINT NOT NULL,
    PRIMARY KEY (artwork_id, user_id)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_artwork_likes_artwork_created ON artwork_likes (artwork_id, created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_artwork_likes_created ON artwork_likes (created_at DESC)`,
  `CREATE TABLE IF NOT EXISTS user_bookmarks (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    target_type TEXT NOT NULL,
    target_id TEXT NOT NULL,
    created_at BIGINT NOT NULL,
    UNIQUE (user_id, target_type, target_id)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_user_bookmarks_user ON user_bookmarks (user_id, created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_user_bookmarks_target ON user_bookmarks (target_type, target_id)`,
  `CREATE TABLE IF NOT EXISTS user_notifications (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    actor_username TEXT NOT NULL DEFAULT '',
    actor_display_name TEXT NOT NULL DEFAULT '',
    actor_avatar_url TEXT NOT NULL DEFAULT '',
    kind TEXT NOT NULL,
    target_type TEXT NOT NULL DEFAULT '',
    target_id TEXT NOT NULL DEFAULT '',
    target_slug TEXT NOT NULL DEFAULT '',
    target_label TEXT NOT NULL DEFAULT '',
    excerpt TEXT NOT NULL DEFAULT '',
    read_at BIGINT NOT NULL DEFAULT 0,
    created_at BIGINT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_user_notifications_user ON user_notifications (user_id, created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_user_notifications_unread ON user_notifications (user_id, read_at)`,
  `CREATE TABLE IF NOT EXISTS diary_questions (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    author_username TEXT NOT NULL,
    author_display_name TEXT NOT NULL DEFAULT '',
    author_avatar_url TEXT NOT NULL DEFAULT '',
    question TEXT NOT NULL,
    answer TEXT NOT NULL DEFAULT '',
    published INTEGER NOT NULL DEFAULT 0,
    answered_at BIGINT NOT NULL DEFAULT 0,
    created_at BIGINT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_diary_questions_pub ON diary_questions (published, answered_at DESC, created_at DESC)`,
];

const PG_SAFE_MIGRATIONS: readonly string[] = [
  `ALTER TABLE fr0ggy_admin_sessions ADD COLUMN IF NOT EXISTS session_id TEXT NOT NULL DEFAULT ''`,
  `ALTER TABLE fr0ggy_admin_sessions ADD COLUMN IF NOT EXISTS device_label TEXT NOT NULL DEFAULT ''`,
  `ALTER TABLE fr0ggy_admin_sessions ADD COLUMN IF NOT EXISTS last_seen_at BIGINT NOT NULL DEFAULT 0`,
  `ALTER TABLE recommendations ADD COLUMN IF NOT EXISTS preview_track_json TEXT NOT NULL DEFAULT ''`,
  `ALTER TABLE recommendations ADD COLUMN IF NOT EXISTS featured INTEGER NOT NULL DEFAULT 0`,
  `ALTER TABLE guestbook_entries ADD COLUMN IF NOT EXISTS user_id TEXT NOT NULL DEFAULT ''`,
  `ALTER TABLE guestbook_entries ADD COLUMN IF NOT EXISTS username TEXT NOT NULL DEFAULT ''`,
  `ALTER TABLE site_users ADD COLUMN IF NOT EXISTS bio TEXT NOT NULL DEFAULT ''`,
  `ALTER TABLE site_users ADD COLUMN IF NOT EXISTS location TEXT NOT NULL DEFAULT ''`,
  `ALTER TABLE site_users ADD COLUMN IF NOT EXISTS pronouns TEXT NOT NULL DEFAULT ''`,
  `ALTER TABLE site_users ADD COLUMN IF NOT EXISTS status_note TEXT NOT NULL DEFAULT ''`,
  `ALTER TABLE site_users ADD COLUMN IF NOT EXISTS accent_ink TEXT NOT NULL DEFAULT 'crimson'`,
  `ALTER TABLE site_users ADD COLUMN IF NOT EXISTS doodle_strokes_json TEXT NOT NULL DEFAULT '[]'`,
  `ALTER TABLE site_users ADD COLUMN IF NOT EXISTS avatar_url TEXT NOT NULL DEFAULT ''`,
  `ALTER TABLE site_users ADD COLUMN IF NOT EXISTS avatar_storage_path TEXT NOT NULL DEFAULT ''`,
  `ALTER TABLE site_users ADD COLUMN IF NOT EXISTS social_links_json TEXT NOT NULL DEFAULT '[]'`,
  `ALTER TABLE item_comments ADD COLUMN IF NOT EXISTS parent_id TEXT NOT NULL DEFAULT ''`,
  `CREATE INDEX IF NOT EXISTS idx_item_comments_parent ON item_comments (parent_id)`,
  `ALTER TABLE fr0ggy_site_settings ADD COLUMN IF NOT EXISTS author_username TEXT NOT NULL DEFAULT ''`,
  `ALTER TABLE blog_posts ADD COLUMN IF NOT EXISTS tags_json TEXT NOT NULL DEFAULT '[]'`,
  `ALTER TABLE blog_posts ADD COLUMN IF NOT EXISTS gallery_json TEXT NOT NULL DEFAULT '[]'`,
  `ALTER TABLE blog_posts ADD COLUMN IF NOT EXISTS preview_track_json TEXT NOT NULL DEFAULT ''`,
  `ALTER TABLE artworks ADD COLUMN IF NOT EXISTS featured INTEGER NOT NULL DEFAULT 0`,
];

const SQLITE_SESSION_COLUMNS: ReadonlyArray<{ name: string; ddl: string }> = [
  {
    name: 'session_id',
    ddl: `ALTER TABLE fr0ggy_admin_sessions ADD COLUMN session_id TEXT NOT NULL DEFAULT ''`,
  },
  {
    name: 'device_label',
    ddl: `ALTER TABLE fr0ggy_admin_sessions ADD COLUMN device_label TEXT NOT NULL DEFAULT ''`,
  },
  {
    name: 'last_seen_at',
    ddl: `ALTER TABLE fr0ggy_admin_sessions ADD COLUMN last_seen_at BIGINT NOT NULL DEFAULT 0`,
  },
];

const SQLITE_ARTWORK_COLUMNS: ReadonlyArray<{
  name: string;
  ddl: string;
}> = [
  {
    name: 'featured',
    ddl: `ALTER TABLE artworks ADD COLUMN featured INTEGER NOT NULL DEFAULT 0`,
  },
];

const SQLITE_RECOMMENDATION_COLUMNS: ReadonlyArray<{
  name: string;
  ddl: string;
}> = [
  {
    name: 'preview_track_json',
    ddl: `ALTER TABLE recommendations ADD COLUMN preview_track_json TEXT NOT NULL DEFAULT ''`,
  },
  {
    name: 'featured',
    ddl: `ALTER TABLE recommendations ADD COLUMN featured INTEGER NOT NULL DEFAULT 0`,
  },
];

const SQLITE_GUESTBOOK_COLUMNS: ReadonlyArray<{
  name: string;
  ddl: string;
}> = [
  {
    name: 'user_id',
    ddl: `ALTER TABLE guestbook_entries ADD COLUMN user_id TEXT NOT NULL DEFAULT ''`,
  },
  {
    name: 'username',
    ddl: `ALTER TABLE guestbook_entries ADD COLUMN username TEXT NOT NULL DEFAULT ''`,
  },
];

const SQLITE_SITE_USER_COLUMNS: ReadonlyArray<{
  name: string;
  ddl: string;
}> = [
  {
    name: 'bio',
    ddl: `ALTER TABLE site_users ADD COLUMN bio TEXT NOT NULL DEFAULT ''`,
  },
  {
    name: 'location',
    ddl: `ALTER TABLE site_users ADD COLUMN location TEXT NOT NULL DEFAULT ''`,
  },
  {
    name: 'pronouns',
    ddl: `ALTER TABLE site_users ADD COLUMN pronouns TEXT NOT NULL DEFAULT ''`,
  },
  {
    name: 'status_note',
    ddl: `ALTER TABLE site_users ADD COLUMN status_note TEXT NOT NULL DEFAULT ''`,
  },
  {
    name: 'accent_ink',
    ddl: `ALTER TABLE site_users ADD COLUMN accent_ink TEXT NOT NULL DEFAULT 'crimson'`,
  },
  {
    name: 'doodle_strokes_json',
    ddl: `ALTER TABLE site_users ADD COLUMN doodle_strokes_json TEXT NOT NULL DEFAULT '[]'`,
  },
  {
    name: 'avatar_url',
    ddl: `ALTER TABLE site_users ADD COLUMN avatar_url TEXT NOT NULL DEFAULT ''`,
  },
  {
    name: 'avatar_storage_path',
    ddl: `ALTER TABLE site_users ADD COLUMN avatar_storage_path TEXT NOT NULL DEFAULT ''`,
  },
  {
    name: 'social_links_json',
    ddl: `ALTER TABLE site_users ADD COLUMN social_links_json TEXT NOT NULL DEFAULT '[]'`,
  },
];

const SQLITE_COMMENT_COLUMNS: ReadonlyArray<{
  name: string;
  ddl: string;
}> = [
  {
    name: 'parent_id',
    ddl: `ALTER TABLE item_comments ADD COLUMN parent_id TEXT NOT NULL DEFAULT ''`,
  },
];

const SQLITE_SITE_SETTINGS_COLUMNS: ReadonlyArray<{
  name: string;
  ddl: string;
}> = [
  {
    name: 'author_username',
    ddl: `ALTER TABLE fr0ggy_site_settings ADD COLUMN author_username TEXT NOT NULL DEFAULT ''`,
  },
];

const SQLITE_BLOG_POST_COLUMNS: ReadonlyArray<{
  name: string;
  ddl: string;
}> = [
  {
    name: 'tags_json',
    ddl: `ALTER TABLE blog_posts ADD COLUMN tags_json TEXT NOT NULL DEFAULT '[]'`,
  },
  {
    name: 'gallery_json',
    ddl: `ALTER TABLE blog_posts ADD COLUMN gallery_json TEXT NOT NULL DEFAULT '[]'`,
  },
  {
    name: 'preview_track_json',
    ddl: `ALTER TABLE blog_posts ADD COLUMN preview_track_json TEXT NOT NULL DEFAULT ''`,
  },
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
      const normalized = params.map((p) =>
        typeof p === 'boolean' ? (p ? 1 : 0) : p,
      );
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
      const normalized = params.map((p) =>
        typeof p === 'boolean' ? (p ? 1 : 0) : p,
      );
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
  if (process.env.VERCEL) {
    throw new DatabaseConfigError(
      'Banco PostgreSQL não configurado na Vercel. Conecte um banco Neon/Postgres na aba Storage da Vercel (ou adicione DATABASE_URL em Environment Variables) e faça Redeploy.',
      'MISSING_DATABASE_URL',
    );
  }

  let sqliteModule: typeof import('node:sqlite');
  try {
    sqliteModule = await import('node:sqlite');
  } catch {
    throw new DatabaseConfigError(
      'Driver SQLite local indisponível neste ambiente. Configure a variável DATABASE_URL com um banco PostgreSQL.',
      'SQLITE_UNAVAILABLE',
    );
  }

  const dataDir = path.resolve(process.cwd(), 'data');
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

function sanitizeDatabaseUrl(raw: string): string {
  let cleaned = raw.trim();
  // Remove comando "psql '...'" caso o usuário tenha colado o snippet inteiro do Neon
  const psqlMatch = cleaned.match(/^psql\s+['"]?(postgresql?:\/\/[^'"]+)['"]?$/i);
  if (psqlMatch) {
    cleaned = psqlMatch[1].trim();
  }
  // Remove aspas simples/duplas acidentais envolvendo a variável
  if (
    (cleaned.startsWith('"') && cleaned.endsWith('"')) ||
    (cleaned.startsWith("'") && cleaned.endsWith("'"))
  ) {
    cleaned = cleaned.slice(1, -1).trim();
  }
  return cleaned;
}

export function resolveDatabaseUrl(): string | null {
  const priorityKeys = [
    'DATABASE_URL',
    'POSTGRES_URL',
    'POSTGRES_PRISMA_URL',
    'POSTGRES_URL_NON_POOLING',
    'NEON_DATABASE_URL',
  ];
  for (const key of priorityKeys) {
    const value = process.env[key];
    if (typeof value === 'string' && value.trim()) {
      return sanitizeDatabaseUrl(value);
    }
  }
  // Detecta também variáveis com prefixo customizado criado pela Vercel Storage (ex.: STORAGE_DATABASE_URL)
  for (const [key, value] of Object.entries(process.env)) {
    if (
      typeof value === 'string' &&
      value.trim() &&
      /(?:^|_)(?:DATABASE_URL|POSTGRES_URL)$/i.test(key)
    ) {
      return sanitizeDatabaseUrl(value);
    }
  }
  return null;
}

function normalizePostgresConnection(rawUrl: string): {
  connectionString: string;
  ssl: false | { rejectUnauthorized: boolean };
} {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new DatabaseConfigError(
      'A variável DATABASE_URL está com formato inválido. Cole apenas a URL começando com postgresql:// (sem "psql" nem aspas).',
      'INVALID_DATABASE_URL',
    );
  }

  if (parsed.protocol !== 'postgres:' && parsed.protocol !== 'postgresql:') {
    throw new DatabaseConfigError(
      'A variável DATABASE_URL precisa começar com postgresql:// ou postgres://.',
      'INVALID_DATABASE_URL',
    );
  }

  const sslMode = (parsed.searchParams.get('sslmode') || '').toLowerCase();
  const isLocalHost =
    parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
  const disableSsl = sslMode === 'disable' || isLocalHost;

  // Remove parâmetros que geram conflito/alerta no pg-connection-string quando controlamos SSL explicitamente
  parsed.searchParams.delete('sslmode');
  parsed.searchParams.delete('channel_binding');

  return {
    connectionString: parsed.toString(),
    ssl: disableSsl ? false : { rejectUnauthorized: false },
  };
}

let dbPromise: Promise<SqlDatabase> | null = null;

export function getDb(): Promise<SqlDatabase> {
  if (!dbPromise) {
    dbPromise = (async () => {
      const databaseUrl = resolveDatabaseUrl();
      let adapter: SqlDatabase;

      const combinedPgDdl = [...SCHEMA_STATEMENTS, ...PG_SAFE_MIGRATIONS].join(';\n');

      if (databaseUrl) {
        const pgConfig = normalizePostgresConnection(databaseUrl);
        const pool = new Pool({
          connectionString: pgConfig.connectionString,
          max: process.env.VERCEL ? 4 : 8,
          idleTimeoutMillis: 20_000,
          connectionTimeoutMillis: 10_000,
          ssl: pgConfig.ssl,
        });
        pool.on('error', (err) => {
          console.error('[db] Erro inesperado na conexão PostgreSQL:', err.message);
        });
        adapter = createPostgresAdapter(pool);

        try {
          // 1 único roundtrip usando protocolo simples (sem array de parâmetros)
          await pool.query(combinedPgDdl);
        } catch (err) {
          const reason = err instanceof Error ? err.message : 'erro desconhecido';
          console.error('[db] Falha ao inicializar banco SQL:', reason);
          throw new DatabaseConfigError(
            'Não foi possível conectar ao banco PostgreSQL. Confira DATABASE_URL (usuário, senha e rede) nas variáveis de ambiente e faça Redeploy.',
            'DB_CONNECTION_FAILED',
          );
        }
      } else {
        adapter = await createSqliteAdapter();
        try {
          for (const ddl of SCHEMA_STATEMENTS) {
            await adapter.execute(ddl);
          }
          const existingCols = await adapter.query<{ name: string }>(
            'PRAGMA table_info(fr0ggy_admin_sessions)',
          );
          const colNames = new Set(existingCols.map((c) => String(c.name)));
          for (const col of SQLITE_SESSION_COLUMNS) {
            if (!colNames.has(col.name)) {
              await adapter.execute(col.ddl);
            }
          }
          const existingArtworkCols = await adapter.query<{ name: string }>(
            'PRAGMA table_info(artworks)',
          );
          const artworkColNames = new Set(
            existingArtworkCols.map((c) => String(c.name)),
          );
          for (const col of SQLITE_ARTWORK_COLUMNS) {
            if (!artworkColNames.has(col.name)) {
              await adapter.execute(col.ddl);
            }
          }
          const existingRecCols = await adapter.query<{ name: string }>(
            'PRAGMA table_info(recommendations)',
          );
          const recColNames = new Set(existingRecCols.map((c) => String(c.name)));
          for (const col of SQLITE_RECOMMENDATION_COLUMNS) {
            if (!recColNames.has(col.name)) {
              await adapter.execute(col.ddl);
            }
          }
          const existingGbCols = await adapter.query<{ name: string }>(
            'PRAGMA table_info(guestbook_entries)',
          );
          const gbColNames = new Set(existingGbCols.map((c) => String(c.name)));
          for (const col of SQLITE_GUESTBOOK_COLUMNS) {
            if (!gbColNames.has(col.name)) {
              await adapter.execute(col.ddl);
            }
          }
          const existingUserCols = await adapter.query<{ name: string }>(
            'PRAGMA table_info(site_users)',
          );
          const userColNames = new Set(existingUserCols.map((c) => String(c.name)));
          for (const col of SQLITE_SITE_USER_COLUMNS) {
            if (!userColNames.has(col.name)) {
              await adapter.execute(col.ddl);
            }
          }
          const existingCommentCols = await adapter.query<{ name: string }>(
            'PRAGMA table_info(item_comments)',
          );
          const commentColNames = new Set(
            existingCommentCols.map((c) => String(c.name)),
          );
          for (const col of SQLITE_COMMENT_COLUMNS) {
            if (!commentColNames.has(col.name)) {
              await adapter.execute(col.ddl);
            }
          }
          await adapter.execute(
            'CREATE INDEX IF NOT EXISTS idx_item_comments_parent ON item_comments (parent_id)',
          );
          const existingSettingsCols = await adapter.query<{ name: string }>(
            'PRAGMA table_info(fr0ggy_site_settings)',
          );
          const settingsColNames = new Set(
            existingSettingsCols.map((c) => String(c.name)),
          );
          for (const col of SQLITE_SITE_SETTINGS_COLUMNS) {
            if (!settingsColNames.has(col.name)) {
              await adapter.execute(col.ddl);
            }
          }
          const existingBlogCols = await adapter.query<{ name: string }>(
            'PRAGMA table_info(blog_posts)',
          );
          const blogColNames = new Set(
            existingBlogCols.map((c) => String(c.name)),
          );
          for (const col of SQLITE_BLOG_POST_COLUMNS) {
            if (!blogColNames.has(col.name)) {
              await adapter.execute(col.ddl);
            }
          }
        } catch (err) {
          const reason = err instanceof Error ? err.message : 'erro desconhecido';
          console.error('[db] Falha ao inicializar banco SQLite:', reason);
          throw new DatabaseConfigError(
            'Não foi possível inicializar o banco SQLite local.',
            'DB_CONNECTION_FAILED',
          );
        }
      }

      return adapter;
    })().catch((err) => {
      // Nunca mantém uma promise rejeitada em cache para permitir recuperação imediata
      dbPromise = null;
      throw err;
    });
  }
  return dbPromise;
}
