import crypto from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';
import { getDb } from './db.ts';

const SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12 horas
const MIN_PASSWORD_LENGTH = 8;
const MAX_PASSWORD_LENGTH = 128;
const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000; // 15 minutos
const RATE_LIMIT_MAX_ATTEMPTS = 12;

interface RateLimitBucket {
  attempts: number[];
}

const loginAttemptsByIp = new Map<string, RateLimitBucket>();

function getClientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  const first =
    typeof forwarded === 'string'
      ? forwarded.split(',')[0]?.trim()
      : Array.isArray(forwarded)
        ? forwarded[0]?.trim()
        : undefined;
  return first || req.socket.remoteAddress || 'unknown';
}

export function checkAuthRateLimit(req: Request): {
  allowed: boolean;
  retryAfterSeconds: number;
} {
  const ip = getClientIp(req);
  const now = Date.now();
  const bucket = loginAttemptsByIp.get(ip) ?? { attempts: [] };
  bucket.attempts = bucket.attempts.filter(
    (ts) => now - ts < RATE_LIMIT_WINDOW_MS,
  );
  if (bucket.attempts.length >= RATE_LIMIT_MAX_ATTEMPTS) {
    const oldest = bucket.attempts[0] ?? now;
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((RATE_LIMIT_WINDOW_MS - (now - oldest)) / 1000),
    );
    loginAttemptsByIp.set(ip, bucket);
    return { allowed: false, retryAfterSeconds };
  }
  bucket.attempts.push(now);
  loginAttemptsByIp.set(ip, bucket);
  return { allowed: true, retryAfterSeconds: 0 };
}

export function clearAuthRateLimit(req: Request): void {
  loginAttemptsByIp.delete(getClientIp(req));
}

function getEnvAdminPasscode(): string | null {
  const raw = process.env.ADMIN_PASSCODE || process.env.ADMIN_PASSWORD || '';
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function getEnvAdminUsername(): string {
  const raw = (process.env.ADMIN_USERNAME || 'admin').trim();
  return raw.slice(0, 64) || 'admin';
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifyScryptHash(password: string, storedHash: string): boolean {
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function constantTimeCompareStrings(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a).digest();
  const hashB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

function hashSessionToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export interface AuthStatus {
  configured: boolean;
  mode: 'env' | 'database' | 'setup';
  usernameHint?: string;
  databaseDriver: 'postgres' | 'sqlite';
}

export async function getAuthStatus(): Promise<AuthStatus> {
  const db = await getDb();
  const envPasscode = getEnvAdminPasscode();
  if (envPasscode) {
    return {
      configured: true,
      mode: 'env',
      usernameHint: getEnvAdminUsername(),
      databaseDriver: db.driver,
    };
  }

  const row = await db.queryOne<{ username: string }>(
    'SELECT username FROM admin_auth WHERE id = $1',
    ['primary'],
  );

  if (row) {
    return {
      configured: true,
      mode: 'database',
      usernameHint: row.username,
      databaseDriver: db.driver,
    };
  }

  return {
    configured: false,
    mode: 'setup',
    databaseDriver: db.driver,
  };
}

export async function claimInitialAdminPassword(
  rawUsername: string,
  password: string,
): Promise<{ ok: true; username: string } | { ok: false; status: number; error: string }> {
  if (getEnvAdminPasscode()) {
    return {
      ok: false,
      status: 403,
      error: 'A senha de administrador já está definida nas variáveis do servidor.',
    };
  }

  const username = (rawUsername || 'admin')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._@-]/g, '')
    .slice(0, 64) || 'admin';

  if (password.length < MIN_PASSWORD_LENGTH) {
    return {
      ok: false,
      status: 400,
      error: `Use uma senha com pelo menos ${MIN_PASSWORD_LENGTH} caracteres.`,
    };
  }
  if (password.length > MAX_PASSWORD_LENGTH) {
    return {
      ok: false,
      status: 400,
      error: `A senha excede o limite de ${MAX_PASSWORD_LENGTH} caracteres.`,
    };
  }

  const db = await getDb();
  const now = Date.now();
  const passwordHash = hashPassword(password);

  const inserted = await db.execute(
    `INSERT INTO admin_auth (id, username, password_hash, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (id) DO NOTHING`,
    ['primary', username, passwordHash, now, now],
  );

  if (inserted.changes === 0) {
    return {
      ok: false,
      status: 409,
      error: 'O administrador já foi configurado. Faça login com sua senha.',
    };
  }

  return { ok: true, username };
}

export async function verifyAdminCredentials(
  rawUsername: string | undefined,
  password: string,
): Promise<{ ok: true; username: string } | { ok: false; error: string }> {
  if (!password || password.length > MAX_PASSWORD_LENGTH) {
    return { ok: false, error: 'Usuário ou senha inválidos.' };
  }

  const envPasscode = getEnvAdminPasscode();
  if (envPasscode) {
    const expectedUser = getEnvAdminUsername().toLowerCase();
    const providedUser = (rawUsername ?? '').trim().toLowerCase();
    const userMatches =
      !providedUser || constantTimeCompareStrings(providedUser, expectedUser);
    const passMatches = constantTimeCompareStrings(password, envPasscode);
    if (userMatches && passMatches) {
      return { ok: true, username: expectedUser };
    }
    return { ok: false, error: 'Usuário ou senha inválidos.' };
  }

  const db = await getDb();
  const row = await db.queryOne<{ username: string; password_hash: string }>(
    'SELECT username, password_hash FROM admin_auth WHERE id = $1',
    ['primary'],
  );

  if (!row) {
    return {
      ok: false,
      error: 'Configure a senha inicial do administrador primeiro.',
    };
  }

  const providedUser = (rawUsername ?? '').trim().toLowerCase();
  const userMatches =
    !providedUser ||
    constantTimeCompareStrings(providedUser, row.username.toLowerCase());
  const passMatches = verifyScryptHash(password, row.password_hash);

  if (userMatches && passMatches) {
    return { ok: true, username: row.username };
  }

  return { ok: false, error: 'Usuário ou senha inválidos.' };
}

export async function createAdminSession(username: string): Promise<{
  token: string;
  username: string;
  expiresAt: number;
}> {
  const db = await getDb();
  const now = Date.now();
  const expiresAt = now + SESSION_TTL_MS;
  const token = crypto.randomBytes(32).toString('base64url');
  const tokenHash = hashSessionToken(token);

  await db.execute('DELETE FROM fr0ggy_admin_sessions WHERE expires_at <= $1', [now]);
  await db.execute(
    `INSERT INTO fr0ggy_admin_sessions (token_hash, username, expires_at, created_at)
     VALUES ($1, $2, $3, $4)`,
    [tokenHash, username, expiresAt, now],
  );

  return { token, username, expiresAt };
}

export function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (typeof header !== 'string') return null;
  const match = header.match(/^Bearer\s+([A-Za-z0-9._~+/-]+=*)$/i);
  return match ? match[1] : null;
}

export async function verifySessionToken(
  token: string | null,
): Promise<{ username: string; expiresAt: number } | null> {
  if (!token) return null;
  const db = await getDb();
  const tokenHash = hashSessionToken(token);
  const row = await db.queryOne<{ username: string; expires_at: number | string }>(
    'SELECT username, expires_at FROM fr0ggy_admin_sessions WHERE token_hash = $1',
    [tokenHash],
  );
  if (!row) return null;

  const expiresAt = Number(row.expires_at);
  if (!Number.isFinite(expiresAt) || expiresAt <= Date.now()) {
    await db.execute('DELETE FROM fr0ggy_admin_sessions WHERE token_hash = $1', [
      tokenHash,
    ]);
    return null;
  }

  return { username: row.username, expiresAt };
}

export async function revokeSessionToken(token: string | null): Promise<void> {
  if (!token) return;
  const db = await getDb();
  const tokenHash = hashSessionToken(token);
  await db.execute('DELETE FROM fr0ggy_admin_sessions WHERE token_hash = $1', [
    tokenHash,
  ]);
}

export interface AuthenticatedRequest extends Request {
  adminUser?: { username: string; expiresAt: number };
}

export async function requireAdminAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const token = extractBearerToken(req);
    const session = await verifySessionToken(token);
    if (!session) {
      res.status(401).json({
        error: 'Sessão administrativa ausente ou expirada. Faça login novamente.',
      });
      return;
    }
    req.adminUser = session;
    next();
  } catch {
    res.status(500).json({ error: 'Erro ao verificar sessão administrativa.' });
  }
}
