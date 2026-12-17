import crypto from 'node:crypto';
import type { Request, Response } from 'express';
import { getDb } from './db.ts';
import {
  generateId,
  parseStoredVisitorDoodleStrokes,
  parseStoredVisitorSocialLinks,
  sanitizeSignatureStrokes,
  sanitizeVisitorAccentInk,
  sanitizeVisitorBio,
  sanitizeVisitorDisplayName,
  sanitizeVisitorLocation,
  sanitizeVisitorPronouns,
  sanitizeVisitorStatusNote,
  validateVisitorPassword,
  validateVisitorSocialLinks,
  validateVisitorUsername,
  type SignatureStroke,
  type VisitorAccentInk,
  type VisitorSocialLink,
} from './validators.ts';

export const VISITOR_SESSION_COOKIE = 'fr0ggy_user_session';
const VISITOR_SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 dias
const VISITOR_MAX_SESSIONS_PER_USER = 8;
const VISITOR_LAST_SEEN_INTERVAL_MS = 5 * 60 * 1000;
const VISITOR_AUTH_RATE_WINDOW_MS = 15 * 60 * 1000;
const VISITOR_AUTH_RATE_MAX = 15;
const VISITOR_COMMENT_RATE_WINDOW_MS = 10 * 60 * 1000;
const VISITOR_COMMENT_RATE_MAX = 12;
const VISITOR_AVATAR_RATE_WINDOW_MS = 15 * 60 * 1000;
const VISITOR_AVATAR_RATE_MAX = 12;
const VISITOR_LIKE_RATE_WINDOW_MS = 5 * 60 * 1000;
const VISITOR_LIKE_RATE_MAX = 60;
const VISITOR_QUESTION_RATE_WINDOW_MS = 30 * 60 * 1000;
const VISITOR_QUESTION_RATE_MAX = 6;
const VISITOR_BOOKMARK_RATE_WINDOW_MS = 5 * 60 * 1000;
const VISITOR_BOOKMARK_RATE_MAX = 60;

// Hash fixo usado para equalizar tempo de resposta quando o usuário não existe
const DUMMY_PASSWORD_HASH =
  'scrypt$0123456789abcdef0123456789abcdef$0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

export interface VisitorUserProfile {
  id: string;
  username: string;
  displayName: string;
  bio: string;
  location: string;
  pronouns: string;
  statusNote: string;
  accentInk: VisitorAccentInk;
  doodleStrokes: SignatureStroke[];
  avatarUrl: string;
  socialLinks: VisitorSocialLink[];
  status: 'active' | 'blocked';
  createdAt: number;
}

export interface PublicVisitorProfile {
  username: string;
  displayName: string;
  bio: string;
  location: string;
  pronouns: string;
  statusNote: string;
  accentInk: VisitorAccentInk;
  doodleStrokes: SignatureStroke[];
  avatarUrl: string;
  socialLinks: VisitorSocialLink[];
  createdAt: number;
  isSiteAuthor: boolean;
}

export interface VisitorSessionContext {
  tokenHash: string;
  user: VisitorUserProfile;
  expiresAt: number;
}

function hashToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

function hashPassword(password: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const salt = crypto.randomBytes(16).toString('hex');
    crypto.scrypt(password, salt, 64, (err, derivedKey) => {
      if (err) {
        reject(err);
        return;
      }
      resolve(`scrypt$${salt}$${derivedKey.toString('hex')}`);
    });
  });
}

function verifyPasswordHash(password: string, storedHash: string): Promise<boolean> {
  return new Promise((resolve) => {
    const parts = storedHash.split('$');
    if (parts.length !== 3 || parts[0] !== 'scrypt') {
      resolve(false);
      return;
    }
    const [, salt, hexKey] = parts;
    if (!salt || !hexKey) {
      resolve(false);
      return;
    }
    crypto.scrypt(password, salt, 64, (err, derivedKey) => {
      if (err) {
        resolve(false);
        return;
      }
      const expected = Buffer.from(hexKey, 'hex');
      if (expected.length !== derivedKey.length) {
        resolve(false);
        return;
      }
      resolve(crypto.timingSafeEqual(expected, derivedKey));
    });
  });
}

function parseCookies(req: Request): Record<string, string> {
  const header = req.headers.cookie;
  if (typeof header !== 'string' || !header) return {};
  const out: Record<string, string> = {};
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq <= 0) continue;
    const key = part.slice(0, eq).trim();
    const val = part.slice(eq + 1).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

function isSecureRequest(req: Request): boolean {
  if (req.secure) return true;
  const forwardedProto = req.headers['x-forwarded-proto'];
  if (typeof forwardedProto === 'string') {
    return forwardedProto.split(',')[0]?.trim().toLowerCase() === 'https';
  }
  if (Array.isArray(forwardedProto) && forwardedProto[0]) {
    return forwardedProto[0].trim().toLowerCase() === 'https';
  }
  return process.env.NODE_ENV === 'production';
}

export function setVisitorSessionCookie(
  req: Request,
  res: Response,
  rawToken: string,
): void {
  const maxAgeSec = Math.floor(VISITOR_SESSION_TTL_MS / 1000);
  const secure = isSecureRequest(req);
  const parts = [
    `${VISITOR_SESSION_COOKIE}=${encodeURIComponent(rawToken)}`,
    'Path=/',
    `Max-Age=${maxAgeSec}`,
    'HttpOnly',
    secure ? 'SameSite=None' : 'SameSite=Lax',
  ];
  if (secure) {
    parts.push('Secure', 'Partitioned');
  }
  res.append('Set-Cookie', parts.join('; '));
}

export function clearVisitorSessionCookie(req: Request, res: Response): void {
  const secure = isSecureRequest(req);
  const parts = [
    `${VISITOR_SESSION_COOKIE}=`,
    'Path=/',
    'Max-Age=0',
    'HttpOnly',
    secure ? 'SameSite=None' : 'SameSite=Lax',
  ];
  if (secure) {
    parts.push('Secure', 'Partitioned');
  }
  res.append('Set-Cookie', parts.join('; '));
}

/**
 * Verifica origem ou cabeçalho customizado em mutações autenticadas por cookie
 * (proteção CSRF compatível com preview em iframe e domínio próprio).
 */
export function verifyMutationOrigin(req: Request): boolean {
  const customHeader = req.headers['x-requested-with'];
  if (typeof customHeader === 'string' && customHeader.trim().length > 0) {
    return true;
  }
  const origin = req.headers.origin;
  const host =
    (typeof req.headers['x-forwarded-host'] === 'string'
      ? req.headers['x-forwarded-host'].split(',')[0]?.trim()
      : undefined) || req.headers.host;

  if (typeof origin === 'string' && host) {
    try {
      const parsed = new URL(origin);
      return parsed.host.toLowerCase() === host.toLowerCase();
    } catch {
      return false;
    }
  }
  return false;
}

function getClientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  const raw = Array.isArray(forwarded)
    ? forwarded[0]
    : typeof forwarded === 'string'
      ? forwarded.split(',')[0]
      : req.ip || req.socket.remoteAddress || 'unknown';
  return String(raw || 'unknown').trim();
}

function hashRateKey(prefix: string, rawKey: string): string {
  return `${prefix}:${crypto
    .createHash('sha256')
    .update(`${prefix}:${rawKey}`)
    .digest('hex')
    .slice(0, 32)}`;
}

async function consumeRateLimit(
  dbKey: string,
  windowMs: number,
  maxAttempts: number,
): Promise<{ allowed: boolean; retryAfterSeconds: number }> {
  const now = Date.now();
  const cutoff = now - windowMs;
  try {
    const db = await getDb();
    const row = await db.queryOne<{ attempts_json: string }>(
      'SELECT attempts_json FROM fr0ggy_auth_rate_limits WHERE ip_hash = $1',
      [dbKey],
    );
    let recent: number[] = [];
    if (row?.attempts_json) {
      try {
        const parsed: unknown = JSON.parse(row.attempts_json);
        if (Array.isArray(parsed)) {
          recent = parsed
            .map((v) => Number(v))
            .filter((ts) => Number.isFinite(ts) && ts > cutoff);
        }
      } catch {
        recent = [];
      }
    }

    if (recent.length >= maxAttempts) {
      const oldest = recent[0] ?? now;
      return {
        allowed: false,
        retryAfterSeconds: Math.max(1, Math.ceil((oldest + windowMs - now) / 1000)),
      };
    }

    recent.push(now);
    await db.execute(
      `INSERT INTO fr0ggy_auth_rate_limits (ip_hash, attempts_json, updated_at)
       VALUES ($1, $2, $3)
       ON CONFLICT (ip_hash) DO UPDATE SET
         attempts_json = EXCLUDED.attempts_json,
         updated_at = EXCLUDED.updated_at`,
      [dbKey, JSON.stringify(recent.slice(-maxAttempts * 2)), now],
    );
    return { allowed: true, retryAfterSeconds: 0 };
  } catch {
    return { allowed: true, retryAfterSeconds: 0 };
  }
}

export async function checkVisitorAuthRateLimit(req: Request) {
  return consumeRateLimit(
    hashRateKey('uauth', getClientIp(req)),
    VISITOR_AUTH_RATE_WINDOW_MS,
    VISITOR_AUTH_RATE_MAX,
  );
}

export async function checkVisitorCommentRateLimit(req: Request, userId: string) {
  return consumeRateLimit(
    hashRateKey('ucomment', `${userId}:${getClientIp(req)}`),
    VISITOR_COMMENT_RATE_WINDOW_MS,
    VISITOR_COMMENT_RATE_MAX,
  );
}

export async function checkVisitorAvatarRateLimit(req: Request, userId: string) {
  return consumeRateLimit(
    hashRateKey('uavatar', `${userId}:${getClientIp(req)}`),
    VISITOR_AVATAR_RATE_WINDOW_MS,
    VISITOR_AVATAR_RATE_MAX,
  );
}

export async function checkVisitorLikeRateLimit(req: Request, userId: string) {
  return consumeRateLimit(
    hashRateKey('ulike', `${userId}:${getClientIp(req)}`),
    VISITOR_LIKE_RATE_WINDOW_MS,
    VISITOR_LIKE_RATE_MAX,
  );
}

export async function checkVisitorQuestionRateLimit(req: Request, userId: string) {
  return consumeRateLimit(
    hashRateKey('uquestion', `${userId}:${getClientIp(req)}`),
    VISITOR_QUESTION_RATE_WINDOW_MS,
    VISITOR_QUESTION_RATE_MAX,
  );
}

export async function checkVisitorBookmarkRateLimit(req: Request, userId: string) {
  return consumeRateLimit(
    hashRateKey('ubookmark', `${userId}:${getClientIp(req)}`),
    VISITOR_BOOKMARK_RATE_WINDOW_MS,
    VISITOR_BOOKMARK_RATE_MAX,
  );
}

export async function getSiteAuthorUsername(): Promise<string> {
  try {
    const db = await getDb();
    const row = await db.queryOne<{ author_username: string }>(
      'SELECT author_username FROM fr0ggy_site_settings WHERE id = $1',
      ['community'],
    );
    return typeof row?.author_username === 'string'
      ? row.author_username.trim().toLowerCase()
      : '';
  } catch {
    return '';
  }
}

function mapUserRow(row: Record<string, unknown>): VisitorUserProfile {
  const username = String(row.username ?? '');
  return {
    id: String(row.id),
    username,
    displayName: String(row.display_name || username),
    bio: String(row.bio ?? ''),
    location: String(row.location ?? ''),
    pronouns: String(row.pronouns ?? ''),
    statusNote: String(row.status_note ?? ''),
    accentInk: sanitizeVisitorAccentInk(row.accent_ink),
    doodleStrokes: parseStoredVisitorDoodleStrokes(row.doodle_strokes_json),
    avatarUrl: String(row.avatar_url ?? ''),
    socialLinks: parseStoredVisitorSocialLinks(row.social_links_json),
    status: row.status === 'blocked' ? 'blocked' : 'active',
    createdAt: Number(row.created_at ?? 0),
  };
}

export async function createVisitorSession(userId: string): Promise<{
  token: string;
  expiresAt: number;
}> {
  const db = await getDb();
  const rawToken = crypto.randomBytes(32).toString('base64url');
  const tokenHash = hashToken(rawToken);
  const now = Date.now();
  const expiresAt = now + VISITOR_SESSION_TTL_MS;

  await db.execute(
    'DELETE FROM site_user_sessions WHERE expires_at < $1',
    [now],
  );
  await db.execute(
    `INSERT INTO site_user_sessions (token_hash, user_id, expires_at, created_at, last_seen_at)
     VALUES ($1, $2, $3, $4, $5)`,
    [tokenHash, userId, expiresAt, now, now],
  );

  // Mantém apenas as sessões mais recentes do usuário
  const sessions = await db.query<{ token_hash: string }>(
    'SELECT token_hash FROM site_user_sessions WHERE user_id = $1 ORDER BY created_at DESC',
    [userId],
  );
  if (sessions.length > VISITOR_MAX_SESSIONS_PER_USER) {
    const stale = sessions.slice(VISITOR_MAX_SESSIONS_PER_USER);
    for (const item of stale) {
      await db.execute(
        'DELETE FROM site_user_sessions WHERE token_hash = $1',
        [item.token_hash],
      );
    }
  }

  return { token: rawToken, expiresAt };
}

export async function resolveVisitorSession(
  req: Request,
): Promise<VisitorSessionContext | null> {
  const cookies = parseCookies(req);
  const rawToken = cookies[VISITOR_SESSION_COOKIE];
  if (!rawToken || rawToken.length < 20 || rawToken.length > 256) {
    return null;
  }

  const db = await getDb();
  const tokenHash = hashToken(rawToken);
  const now = Date.now();

  const row = await db.queryOne<{
    token_hash: string;
    expires_at: number;
    last_seen_at: number;
    user_id: string;
    username: string;
    display_name: string;
    bio: string;
    location: string;
    pronouns: string;
    status_note: string;
    accent_ink: string;
    doodle_strokes_json: string;
    avatar_url: string;
    social_links_json: string;
    status: string;
    user_created_at: number;
  }>(
    `SELECT
       s.token_hash,
       s.expires_at,
       s.last_seen_at,
       u.id AS user_id,
       u.username,
       u.display_name,
       u.bio,
       u.location,
       u.pronouns,
       u.status_note,
       u.accent_ink,
       u.doodle_strokes_json,
       u.avatar_url,
       u.social_links_json,
       u.status,
       u.created_at AS user_created_at
     FROM site_user_sessions s
     INNER JOIN site_users u ON u.id = s.user_id
     WHERE s.token_hash = $1`,
    [tokenHash],
  );

  if (!row) return null;

  const expiresAt = Number(row.expires_at ?? 0);
  if (expiresAt <= now || row.status !== 'active') {
    await db
      .execute('DELETE FROM site_user_sessions WHERE token_hash = $1', [
        tokenHash,
      ])
      .catch(() => {});
    return null;
  }

  const lastSeen = Number(row.last_seen_at ?? 0);
  if (now - lastSeen >= VISITOR_LAST_SEEN_INTERVAL_MS) {
    void db
      .execute(
        'UPDATE site_user_sessions SET last_seen_at = $1 WHERE token_hash = $2',
        [now, tokenHash],
      )
      .catch(() => {});
  }

  return {
    tokenHash,
    expiresAt,
    user: {
      id: String(row.user_id),
      username: String(row.username),
      displayName: String(row.display_name || row.username),
      bio: String(row.bio ?? ''),
      location: String(row.location ?? ''),
      pronouns: String(row.pronouns ?? ''),
      statusNote: String(row.status_note ?? ''),
      accentInk: sanitizeVisitorAccentInk(row.accent_ink),
      doodleStrokes: parseStoredVisitorDoodleStrokes(row.doodle_strokes_json),
      avatarUrl: String(row.avatar_url ?? ''),
      socialLinks: parseStoredVisitorSocialLinks(row.social_links_json),
      status: 'active',
      createdAt: Number(row.user_created_at ?? 0),
    },
  };
}

export async function revokeVisitorSessionFromRequest(
  req: Request,
): Promise<void> {
  const cookies = parseCookies(req);
  const rawToken = cookies[VISITOR_SESSION_COOKIE];
  if (!rawToken) return;
  const db = await getDb();
  await db.execute('DELETE FROM site_user_sessions WHERE token_hash = $1', [
    hashToken(rawToken),
  ]);
}

export async function registerVisitorAccount(input: {
  username: unknown;
  displayName?: unknown;
  password: unknown;
}): Promise<
  | { ok: true; user: VisitorUserProfile; token: string; expiresAt: number }
  | { ok: false; status: number; error: string }
> {
  const userCheck = validateVisitorUsername(input.username);
  if (!userCheck.ok) {
    return { ok: false, status: 400, error: userCheck.error };
  }
  const passCheck = validateVisitorPassword(input.password);
  if (!passCheck.ok) {
    return { ok: false, status: 400, error: passCheck.error };
  }

  const username = userCheck.username;
  const displayName = sanitizeVisitorDisplayName(input.displayName, username);

  const db = await getDb();
  const existing = await db.queryOne<{ id: string }>(
    'SELECT id FROM site_users WHERE username = $1',
    [username],
  );
  if (existing) {
    return {
      ok: false,
      status: 409,
      error: `O usuário @${username} já está em uso. Escolha outro nome.`,
    };
  }

  const passwordHash = await hashPassword(passCheck.password);
  const id = generateId('usr');
  const now = Date.now();

  try {
    await db.execute(
      `INSERT INTO site_users (id, username, display_name, password_hash, status, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [id, username, displayName, passwordHash, 'active', now, now],
    );
  } catch {
    return {
      ok: false,
      status: 409,
      error: `O usuário @${username} já está em uso. Escolha outro nome.`,
    };
  }

  const session = await createVisitorSession(id);
  return {
    ok: true,
    user: {
      id,
      username,
      displayName,
      bio: '',
      location: '',
      pronouns: '',
      statusNote: '',
      accentInk: 'crimson',
      doodleStrokes: [],
      avatarUrl: '',
      socialLinks: [],
      status: 'active',
      createdAt: now,
    },
    token: session.token,
    expiresAt: session.expiresAt,
  };
}

export async function loginVisitorAccount(input: {
  username: unknown;
  password: unknown;
}): Promise<
  | { ok: true; user: VisitorUserProfile; token: string; expiresAt: number }
  | { ok: false; status: number; error: string }
> {
  const rawUser =
    typeof input.username === 'string'
      ? input.username.trim().replace(/^@+/, '').toLowerCase()
      : '';
  const rawPass = typeof input.password === 'string' ? input.password : '';

  if (!rawUser || !rawPass) {
    return { ok: false, status: 400, error: 'Informe usuário e senha.' };
  }

  const db = await getDb();
  const row = await db.queryOne<{
    id: string;
    username: string;
    display_name: string;
    password_hash: string;
    status: string;
    created_at: number;
  }>('SELECT * FROM site_users WHERE username = $1', [rawUser]);

  if (!row) {
    // Executa hash fictício para mitigar enumeração por tempo de resposta
    await verifyPasswordHash(rawPass, DUMMY_PASSWORD_HASH);
    return { ok: false, status: 401, error: 'Usuário ou senha incorretos.' };
  }

  const valid = await verifyPasswordHash(rawPass, String(row.password_hash));
  if (!valid) {
    return { ok: false, status: 401, error: 'Usuário ou senha incorretos.' };
  }

  if (row.status === 'blocked') {
    return {
      ok: false,
      status: 403,
      error: 'Esta conta foi suspensa pela administração.',
    };
  }

  const user = mapUserRow(row);
  const session = await createVisitorSession(user.id);
  return {
    ok: true,
    user,
    token: session.token,
    expiresAt: session.expiresAt,
  };
}

export async function updateVisitorProfile(
  userId: string,
  username: string,
  input: {
    displayName?: unknown;
    bio?: unknown;
    location?: unknown;
    pronouns?: unknown;
    statusNote?: unknown;
    accentInk?: unknown;
    doodleStrokes?: unknown;
    socialLinks?: unknown;
    currentPassword?: unknown;
    newPassword?: unknown;
  },
): Promise<
  | { ok: true; user: VisitorUserProfile; passwordChanged: boolean }
  | { ok: false; status: number; error: string }
> {
  const db = await getDb();
  const row = await db.queryOne<{
    id: string;
    username: string;
    display_name: string;
    bio: string;
    location: string;
    pronouns: string;
    status_note: string;
    accent_ink: string;
    doodle_strokes_json: string;
    avatar_url: string;
    social_links_json: string;
    password_hash: string;
    status: string;
    created_at: number;
  }>('SELECT * FROM site_users WHERE id = $1', [userId]);

  if (!row || row.status !== 'active') {
    return { ok: false, status: 401, error: 'Sessão inválida.' };
  }

  const nextDisplayName =
    input.displayName !== undefined
      ? sanitizeVisitorDisplayName(input.displayName, username)
      : String(row.display_name || username);

  const nextBio =
    input.bio !== undefined ? sanitizeVisitorBio(input.bio) : String(row.bio ?? '');

  const nextLocation =
    input.location !== undefined
      ? sanitizeVisitorLocation(input.location)
      : String(row.location ?? '');

  const nextPronouns =
    input.pronouns !== undefined
      ? sanitizeVisitorPronouns(input.pronouns)
      : String(row.pronouns ?? '');

  const nextStatusNote =
    input.statusNote !== undefined
      ? sanitizeVisitorStatusNote(input.statusNote)
      : String(row.status_note ?? '');

  const nextAccentInk =
    input.accentInk !== undefined
      ? sanitizeVisitorAccentInk(input.accentInk)
      : sanitizeVisitorAccentInk(row.accent_ink);

  const nextDoodleStrokes =
    input.doodleStrokes !== undefined
      ? sanitizeSignatureStrokes(input.doodleStrokes)
      : parseStoredVisitorDoodleStrokes(row.doodle_strokes_json);

  let nextSocialLinks = parseStoredVisitorSocialLinks(row.social_links_json);
  if (input.socialLinks !== undefined) {
    const socialCheck = validateVisitorSocialLinks(input.socialLinks);
    if (!socialCheck.ok) {
      return { ok: false, status: 400, error: socialCheck.error };
    }
    nextSocialLinks = socialCheck.links;
  }

  let nextPasswordHash = String(row.password_hash);
  let passwordChanged = false;

  if (typeof input.newPassword === 'string' && input.newPassword.length > 0) {
    const currentPassword =
      typeof input.currentPassword === 'string' ? input.currentPassword : '';
    if (!currentPassword) {
      return {
        ok: false,
        status: 400,
        error: 'Informe sua senha atual para definir uma nova senha.',
      };
    }
    const matchesCurrent = await verifyPasswordHash(
      currentPassword,
      String(row.password_hash),
    );
    if (!matchesCurrent) {
      return {
        ok: false,
        status: 401,
        error: 'A senha atual informada não confere.',
      };
    }
    const passCheck = validateVisitorPassword(input.newPassword);
    if (!passCheck.ok) {
      return { ok: false, status: 400, error: passCheck.error };
    }
    nextPasswordHash = await hashPassword(passCheck.password);
    passwordChanged = true;
  }

  const now = Date.now();
  await db.execute(
    `UPDATE site_users
     SET display_name = $1,
         bio = $2,
         location = $3,
         pronouns = $4,
         status_note = $5,
         accent_ink = $6,
         doodle_strokes_json = $7,
         social_links_json = $8,
         password_hash = $9,
         updated_at = $10
     WHERE id = $11`,
    [
      nextDisplayName,
      nextBio,
      nextLocation,
      nextPronouns,
      nextStatusNote,
      nextAccentInk,
      JSON.stringify(nextDoodleStrokes),
      JSON.stringify(nextSocialLinks),
      nextPasswordHash,
      now,
      userId,
    ],
  );

  // Mantém o nome de exibição sincronizado nos comentários já publicados
  if (nextDisplayName !== String(row.display_name || username)) {
    await db
      .execute(
        'UPDATE item_comments SET display_name = $1 WHERE user_id = $2',
        [nextDisplayName, userId],
      )
      .catch(() => {});
  }

  return {
    ok: true,
    passwordChanged,
    user: {
      id: userId,
      username,
      displayName: nextDisplayName,
      bio: nextBio,
      location: nextLocation,
      pronouns: nextPronouns,
      statusNote: nextStatusNote,
      accentInk: nextAccentInk,
      doodleStrokes: nextDoodleStrokes,
      avatarUrl: String(row.avatar_url ?? ''),
      socialLinks: nextSocialLinks,
      status: 'active',
      createdAt: Number(row.created_at ?? 0),
    },
  };
}

function extractOwnedAvatarMediaId(storagePath: unknown): string | null {
  if (typeof storagePath !== 'string') return null;
  const trimmed = storagePath.trim();
  if (!trimmed.startsWith('media/uav_')) return null;
  const id = trimmed.slice('media/'.length);
  return /^[a-zA-Z0-9_-]{6,128}$/.test(id) ? id : null;
}

export async function updateVisitorAvatar(
  userId: string,
  payload: {
    dataUrl: string;
    mimeType: string;
    width: number;
    height: number;
  },
): Promise<
  | { ok: true; user: VisitorUserProfile }
  | { ok: false; status: number; error: string }
> {
  const db = await getDb();
  const row = await db.queryOne<{
    id: string;
    username: string;
    display_name: string;
    bio: string;
    location: string;
    pronouns: string;
    status_note: string;
    accent_ink: string;
    doodle_strokes_json: string;
    avatar_storage_path: string;
    social_links_json: string;
    status: string;
    created_at: number;
  }>('SELECT * FROM site_users WHERE id = $1', [userId]);

  if (!row || row.status !== 'active') {
    return { ok: false, status: 401, error: 'Sessão inválida.' };
  }

  const mediaId = generateId('uav');
  const avatarUrl = `media://${mediaId}`;
  const avatarStoragePath = `media/${mediaId}`;
  const now = Date.now();

  await db.execute(
    `INSERT INTO media_assets (id, data_url, mime_type, width, height, published, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [
      mediaId,
      payload.dataUrl,
      payload.mimeType,
      payload.width,
      payload.height,
      1,
      now,
      now,
    ],
  );

  await db.execute(
    `UPDATE site_users
     SET avatar_url = $1, avatar_storage_path = $2, updated_at = $3
     WHERE id = $4`,
    [avatarUrl, avatarStoragePath, now, userId],
  );

  // Remove foto anterior do próprio usuário para não acumular arquivos órfãos
  const previousMediaId = extractOwnedAvatarMediaId(row.avatar_storage_path);
  if (previousMediaId && previousMediaId !== mediaId) {
    await db
      .execute('DELETE FROM media_assets WHERE id = $1', [previousMediaId])
      .catch(() => {});
  }

  return {
    ok: true,
    user: {
      id: userId,
      username: String(row.username),
      displayName: String(row.display_name || row.username),
      bio: String(row.bio ?? ''),
      location: String(row.location ?? ''),
      pronouns: String(row.pronouns ?? ''),
      statusNote: String(row.status_note ?? ''),
      accentInk: sanitizeVisitorAccentInk(row.accent_ink),
      doodleStrokes: parseStoredVisitorDoodleStrokes(row.doodle_strokes_json),
      avatarUrl,
      socialLinks: parseStoredVisitorSocialLinks(row.social_links_json),
      status: 'active',
      createdAt: Number(row.created_at ?? 0),
    },
  };
}

export async function removeVisitorAvatar(
  userId: string,
): Promise<
  | { ok: true; user: VisitorUserProfile }
  | { ok: false; status: number; error: string }
> {
  const db = await getDb();
  const row = await db.queryOne<{
    id: string;
    username: string;
    display_name: string;
    bio: string;
    location: string;
    pronouns: string;
    status_note: string;
    accent_ink: string;
    doodle_strokes_json: string;
    avatar_storage_path: string;
    social_links_json: string;
    status: string;
    created_at: number;
  }>('SELECT * FROM site_users WHERE id = $1', [userId]);

  if (!row || row.status !== 'active') {
    return { ok: false, status: 401, error: 'Sessão inválida.' };
  }

  const now = Date.now();
  await db.execute(
    `UPDATE site_users
     SET avatar_url = '', avatar_storage_path = '', updated_at = $1
     WHERE id = $2`,
    [now, userId],
  );

  const previousMediaId = extractOwnedAvatarMediaId(row.avatar_storage_path);
  if (previousMediaId) {
    await db
      .execute('DELETE FROM media_assets WHERE id = $1', [previousMediaId])
      .catch(() => {});
  }

  return {
    ok: true,
    user: {
      id: userId,
      username: String(row.username),
      displayName: String(row.display_name || row.username),
      bio: String(row.bio ?? ''),
      location: String(row.location ?? ''),
      pronouns: String(row.pronouns ?? ''),
      statusNote: String(row.status_note ?? ''),
      accentInk: sanitizeVisitorAccentInk(row.accent_ink),
      doodleStrokes: parseStoredVisitorDoodleStrokes(row.doodle_strokes_json),
      avatarUrl: '',
      socialLinks: parseStoredVisitorSocialLinks(row.social_links_json),
      status: 'active',
      createdAt: Number(row.created_at ?? 0),
    },
  };
}

export async function getPublicVisitorProfileByUsername(
  rawUsername: string,
): Promise<(PublicVisitorProfile & { userId: string }) | null> {
  const normalized = rawUsername.trim().replace(/^@+/, '').toLowerCase();
  if (!normalized || normalized.length > 32) return null;

  const [db, authorUsername] = await Promise.all([
    getDb(),
    getSiteAuthorUsername(),
  ]);
  const row = await db.queryOne<{
    id: string;
    username: string;
    display_name: string;
    bio: string;
    location: string;
    pronouns: string;
    status_note: string;
    accent_ink: string;
    doodle_strokes_json: string;
    avatar_url: string;
    social_links_json: string;
    created_at: number;
  }>(
    `SELECT id, username, display_name, bio, location, pronouns, status_note, accent_ink, doodle_strokes_json, avatar_url, social_links_json, created_at
     FROM site_users
     WHERE username = $1 AND status = 'active'`,
    [normalized],
  );

  if (!row) return null;
  const username = String(row.username);
  return {
    userId: String(row.id),
    username,
    displayName: String(row.display_name || username),
    bio: String(row.bio ?? ''),
    location: String(row.location ?? ''),
    pronouns: String(row.pronouns ?? ''),
    statusNote: String(row.status_note ?? ''),
    accentInk: sanitizeVisitorAccentInk(row.accent_ink),
    doodleStrokes: parseStoredVisitorDoodleStrokes(row.doodle_strokes_json),
    avatarUrl: String(row.avatar_url ?? ''),
    socialLinks: parseStoredVisitorSocialLinks(row.social_links_json),
    createdAt: Number(row.created_at ?? 0),
    isSiteAuthor: Boolean(authorUsername && authorUsername === username.toLowerCase()),
  };
}

