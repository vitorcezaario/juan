import crypto from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';
import { getDb } from './db.ts';
import {
  buildOtpAuthUri,
  consumeRecoveryCode,
  decryptTotpSecret,
  encryptTotpSecret,
  formatSecretForManualEntry,
  generateRecoveryCodes,
  generateTotpSecret,
  hashRecoveryCode,
  verifyTotpCode,
} from './totp.ts';

const SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12 horas
const MAX_ACTIVE_SESSIONS = 5;
const LAST_SEEN_UPDATE_INTERVAL_MS = 60 * 1000; // Atualiza last_seen_at no máx. 1x/minuto
const MIN_PASSWORD_LENGTH = 8;
const MAX_PASSWORD_LENGTH = 128;
const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000; // 15 minutos
const RATE_LIMIT_MAX_ATTEMPTS = 10;
const MFA_CHALLENGE_TTL_MS = 5 * 60 * 1000; // 5 minutos
const MFA_CHALLENGE_MAX_ATTEMPTS = 5;
const MFA_PENDING_SETUP_TTL_MS = 15 * 60 * 1000; // 15 minutos
const SECURITY_EVENTS_MAX_ROWS = 100;

export type SecurityEventType =
  | 'login_success'
  | 'login_failed'
  | 'mfa_failed'
  | 'mfa_enabled'
  | 'mfa_disabled'
  | 'mfa_recovery_used'
  | 'logout'
  | 'sessions_revoked'
  | 'backup_exported'
  | 'item_deleted';

export interface AdminSessionSummary {
  id: string;
  username: string;
  deviceLabel: string;
  createdAt: number;
  lastSeenAt: number;
  expiresAt: number;
  isCurrent: boolean;
}

export interface SecurityEventItem {
  id: string;
  eventType: SecurityEventType;
  deviceLabel: string;
  detail: string;
  createdAt: number;
}

export interface MfaStatusSummary {
  enabled: boolean;
  enabledAt: number;
  recoveryCodesRemaining: number;
  hasPendingSetup: boolean;
}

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

function hashClientIp(req: Request): string {
  return crypto
    .createHash('sha256')
    .update(`fr0ggy-rl-v1:${getClientIp(req)}`)
    .digest('hex');
}

export function summarizeDeviceFromRequest(req?: Request): string {
  const rawUa = typeof req?.headers['user-agent'] === 'string' ? req.headers['user-agent'] : '';
  if (!rawUa) return 'Dispositivo desconhecido';

  let browser = 'Navegador';
  if (/Edg\//i.test(rawUa)) browser = 'Edge';
  else if (/OPR\/|Opera/i.test(rawUa)) browser = 'Opera';
  else if (/Firefox\//i.test(rawUa)) browser = 'Firefox';
  else if (/CriOS|Chrome\//i.test(rawUa) && !/Edg\//i.test(rawUa)) browser = 'Chrome';
  else if (/Safari\//i.test(rawUa) && !/Chrome\//i.test(rawUa)) browser = 'Safari';
  else if (/curl|httpie|node/i.test(rawUa)) browser = 'Cliente HTTP';

  let os = '';
  if (/iPhone/i.test(rawUa)) os = 'iPhone';
  else if (/iPad/i.test(rawUa)) os = 'iPad';
  else if (/Android/i.test(rawUa)) os = 'Android';
  else if (/Windows NT/i.test(rawUa)) os = 'Windows';
  else if (/Mac OS X|Macintosh/i.test(rawUa)) os = 'macOS';
  else if (/Linux/i.test(rawUa)) os = 'Linux';

  return (os ? `${browser} · ${os}` : browser).slice(0, 64);
}

function parseTimestampList(raw: unknown): number[] {
  if (typeof raw !== 'string' || !raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((item) => Number(item))
      .filter((ts) => Number.isFinite(ts) && ts > 0);
  } catch {
    return [];
  }
}

function parseStringArray(raw: unknown): string[] {
  if (typeof raw !== 'string' || !raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is string => typeof item === 'string');
  } catch {
    return [];
  }
}

// ===========================================================================
// Rate limiting persistente no banco SQL (funciona entre instâncias Serverless)
// ===========================================================================
export async function checkAuthRateLimit(req: Request): Promise<{
  allowed: boolean;
  retryAfterSeconds: number;
}> {
  const db = await getDb();
  const ipHash = hashClientIp(req);
  const now = Date.now();
  const row = await db.queryOne<{ attempts_json: string }>(
    'SELECT attempts_json FROM fr0ggy_auth_rate_limits WHERE ip_hash = $1',
    [ipHash],
  );
  if (!row) {
    return { allowed: true, retryAfterSeconds: 0 };
  }

  const recent = parseTimestampList(row.attempts_json).filter(
    (ts) => now - ts < RATE_LIMIT_WINDOW_MS,
  );
  if (recent.length >= RATE_LIMIT_MAX_ATTEMPTS) {
    const oldest = recent[0] ?? now;
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((RATE_LIMIT_WINDOW_MS - (now - oldest)) / 1000),
    );
    return { allowed: false, retryAfterSeconds };
  }
  return { allowed: true, retryAfterSeconds: 0 };
}

export async function recordAuthFailure(req: Request): Promise<void> {
  try {
    const db = await getDb();
    const ipHash = hashClientIp(req);
    const now = Date.now();
    const row = await db.queryOne<{ attempts_json: string }>(
      'SELECT attempts_json FROM fr0ggy_auth_rate_limits WHERE ip_hash = $1',
      [ipHash],
    );
    const recent = parseTimestampList(row?.attempts_json).filter(
      (ts) => now - ts < RATE_LIMIT_WINDOW_MS,
    );
    recent.push(now);
    const trimmed = recent.slice(-RATE_LIMIT_MAX_ATTEMPTS * 2);

    await db.execute(
      `INSERT INTO fr0ggy_auth_rate_limits (ip_hash, attempts_json, updated_at)
       VALUES ($1, $2, $3)
       ON CONFLICT (ip_hash) DO UPDATE SET
         attempts_json = EXCLUDED.attempts_json,
         updated_at = EXCLUDED.updated_at`,
      [ipHash, JSON.stringify(trimmed), now],
    );
    await db.execute(
      'DELETE FROM fr0ggy_auth_rate_limits WHERE updated_at < $1',
      [now - RATE_LIMIT_WINDOW_MS * 2],
    );
  } catch {
    // Nunca quebra fluxo de resposta caso a limpeza/escrita do rate limit falhe
  }
}

export async function clearAuthRateLimit(req: Request): Promise<void> {
  try {
    const db = await getDb();
    await db.execute('DELETE FROM fr0ggy_auth_rate_limits WHERE ip_hash = $1', [
      hashClientIp(req),
    ]);
  } catch {
    // Ignora falha silenciosamente
  }
}

// ===========================================================================
// Histórico de eventos de segurança (auto-podado aos 100 mais recentes)
// ===========================================================================
export async function recordSecurityEvent(
  eventType: SecurityEventType,
  deviceLabel: string,
  detail = '',
): Promise<void> {
  try {
    const db = await getDb();
    const now = Date.now();
    const id = `sec_${now}_${crypto.randomBytes(4).toString('hex')}`;
    await db.execute(
      `INSERT INTO fr0ggy_security_events (id, event_type, device_label, detail, created_at)
       VALUES ($1, $2, $3, $4, $5)`,
      [
        id,
        eventType,
        deviceLabel.slice(0, 64),
        detail.slice(0, 140),
        now,
      ],
    );
    await db.execute(
      `DELETE FROM fr0ggy_security_events
       WHERE id NOT IN (
         SELECT id FROM fr0ggy_security_events ORDER BY created_at DESC LIMIT ${SECURITY_EVENTS_MAX_ROWS}
       )`,
    );
  } catch {
    // Auditoria nunca deve quebrar a ação principal
  }
}

export async function listSecurityEvents(limit = 40): Promise<SecurityEventItem[]> {
  const db = await getDb();
  const safeLimit = Math.max(1, Math.min(SECURITY_EVENTS_MAX_ROWS, Math.round(limit)));
  const rows = await db.query<{
    id: string;
    event_type: string;
    device_label: string;
    detail: string;
    created_at: number | string;
  }>(
    `SELECT id, event_type, device_label, detail, created_at
     FROM fr0ggy_security_events
     ORDER BY created_at DESC
     LIMIT $1`,
    [safeLimit],
  );

  return rows.map((row) => ({
    id: String(row.id),
    eventType: row.event_type as SecurityEventType,
    deviceLabel: String(row.device_label ?? ''),
    detail: String(row.detail ?? ''),
    createdAt: Number(row.created_at ?? 0),
  }));
}

// ===========================================================================
// Credenciais de administrador (scrypt + tempo constante estrito)
// ===========================================================================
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

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export interface AuthStatus {
  configured: boolean;
  mode: 'env' | 'database' | 'setup';
  databaseDriver: 'postgres' | 'sqlite';
}

export async function getAuthStatus(): Promise<AuthStatus> {
  const db = await getDb();
  const envPasscode = getEnvAdminPasscode();
  if (envPasscode) {
    return {
      configured: true,
      mode: 'env',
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

  const username =
    (rawUsername || 'admin')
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
  const providedUser = (rawUsername ?? '').trim().toLowerCase();
  if (!providedUser || !password || password.length > MAX_PASSWORD_LENGTH) {
    return { ok: false, error: 'Usuário ou senha inválidos.' };
  }

  const envPasscode = getEnvAdminPasscode();
  if (envPasscode) {
    const expectedUser = getEnvAdminUsername().toLowerCase();
    const userMatches = constantTimeCompareStrings(providedUser, expectedUser);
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

  const userMatches = constantTimeCompareStrings(
    providedUser,
    row.username.toLowerCase(),
  );
  const passMatches = verifyScryptHash(password, row.password_hash);

  if (userMatches && passMatches) {
    return { ok: true, username: row.username };
  }

  return { ok: false, error: 'Usuário ou senha inválidos.' };
}

export async function verifyCurrentAdminPassword(password: string): Promise<boolean> {
  if (!password || password.length > MAX_PASSWORD_LENGTH) return false;
  const envPasscode = getEnvAdminPasscode();
  if (envPasscode) {
    return constantTimeCompareStrings(password, envPasscode);
  }
  const db = await getDb();
  const row = await db.queryOne<{ password_hash: string }>(
    'SELECT password_hash FROM admin_auth WHERE id = $1',
    ['primary'],
  );
  if (!row) return false;
  return verifyScryptHash(password, row.password_hash);
}

// ===========================================================================
// Autenticação em 2 Fatores (TOTP RFC 6238 + Códigos de Recuperação)
// ===========================================================================
export async function getMfaStatus(): Promise<MfaStatusSummary> {
  const db = await getDb();
  const row = await db.queryOne<{
    enabled: number;
    enabled_at: number | string;
    pending_secret_enc: string;
    pending_created_at: number | string;
    recovery_hashes_json: string;
  }>(
    `SELECT enabled, enabled_at, pending_secret_enc, pending_created_at, recovery_hashes_json
     FROM fr0ggy_admin_mfa
     WHERE id = $1`,
    ['primary'],
  );

  if (!row) {
    return {
      enabled: false,
      enabledAt: 0,
      recoveryCodesRemaining: 0,
      hasPendingSetup: false,
    };
  }

  const pendingAge = Date.now() - Number(row.pending_created_at ?? 0);
  const hasPendingSetup =
    Boolean(row.pending_secret_enc) && pendingAge >= 0 && pendingAge < MFA_PENDING_SETUP_TTL_MS;

  return {
    enabled: Number(row.enabled) === 1,
    enabledAt: Number(row.enabled_at ?? 0),
    recoveryCodesRemaining: parseStringArray(row.recovery_hashes_json).length,
    hasPendingSetup,
  };
}

export async function isMfaEnabled(): Promise<boolean> {
  const status = await getMfaStatus();
  return status.enabled;
}

export async function startMfaSetup(accountName: string): Promise<{
  otpauthUri: string;
  manualSecret: string;
  accountName: string;
  issuer: string;
}> {
  const db = await getDb();
  const now = Date.now();
  const secretBase32 = generateTotpSecret();
  const pendingSecretEnc = encryptTotpSecret(secretBase32);
  const issuer = 'fr0ggyArt';

  await db.execute(
    `INSERT INTO fr0ggy_admin_mfa (
       id, enabled, secret_enc, pending_secret_enc, pending_created_at,
       recovery_hashes_json, last_used_step, enabled_at, updated_at
     ) VALUES ($1, 0, '', $2, $3, '[]', 0, 0, $4)
     ON CONFLICT (id) DO UPDATE SET
       pending_secret_enc = EXCLUDED.pending_secret_enc,
       pending_created_at = EXCLUDED.pending_created_at,
       updated_at = EXCLUDED.updated_at`,
    ['primary', pendingSecretEnc, now, now],
  );

  return {
    otpauthUri: buildOtpAuthUri(accountName, secretBase32, issuer),
    manualSecret: formatSecretForManualEntry(secretBase32),
    accountName,
    issuer,
  };
}

export async function confirmMfaSetup(
  rawCode: string,
): Promise<{ ok: true; recoveryCodes: string[] } | { ok: false; error: string }> {
  const db = await getDb();
  const row = await db.queryOne<{
    pending_secret_enc: string;
    pending_created_at: number | string;
  }>(
    'SELECT pending_secret_enc, pending_created_at FROM fr0ggy_admin_mfa WHERE id = $1',
    ['primary'],
  );

  if (!row || !row.pending_secret_enc) {
    return {
      ok: false,
      error: 'Nenhuma configuração de 2FA em andamento. Clique em Ativar 2FA novamente.',
    };
  }

  const pendingCreatedAt = Number(row.pending_created_at ?? 0);
  if (Date.now() - pendingCreatedAt > MFA_PENDING_SETUP_TTL_MS) {
    return {
      ok: false,
      error: 'O QR Code expirou. Gere um novo código para ativar o 2FA.',
    };
  }

  const secretBase32 = decryptTotpSecret(row.pending_secret_enc);
  if (!secretBase32) {
    return {
      ok: false,
      error: 'Não foi possível validar o segredo temporário. Tente iniciar novamente.',
    };
  }

  const check = verifyTotpCode(secretBase32, rawCode, 0);
  if (!check.valid) {
    return {
      ok: false,
      error: 'Código de 6 dígitos incorreto. Confira o horário do celular e tente novamente.',
    };
  }

  const recoveryCodes = generateRecoveryCodes(8);
  const recoveryHashes = recoveryCodes.map(hashRecoveryCode);
  const now = Date.now();

  await db.execute(
    `UPDATE fr0ggy_admin_mfa
     SET enabled = 1,
         secret_enc = $1,
         pending_secret_enc = '',
         pending_created_at = 0,
         recovery_hashes_json = $2,
         last_used_step = $3,
         enabled_at = $4,
         updated_at = $5
     WHERE id = $6`,
    [
      row.pending_secret_enc,
      JSON.stringify(recoveryHashes),
      check.step,
      now,
      now,
      'primary',
    ],
  );

  return { ok: true, recoveryCodes };
}

export async function disableMfaWithCode(
  rawCode: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const db = await getDb();
  const row = await db.queryOne<{
    enabled: number;
    secret_enc: string;
    recovery_hashes_json: string;
    last_used_step: number | string;
  }>(
    'SELECT enabled, secret_enc, recovery_hashes_json, last_used_step FROM fr0ggy_admin_mfa WHERE id = $1',
    ['primary'],
  );

  if (!row || Number(row.enabled) !== 1) {
    return { ok: false, error: 'O 2FA já está desativado.' };
  }

  const secretBase32 = decryptTotpSecret(row.secret_enc);
  const totpCheck = secretBase32
    ? verifyTotpCode(secretBase32, rawCode, Number(row.last_used_step ?? 0))
    : { valid: false as const };

  let valid = totpCheck.valid;
  if (!valid) {
    const hashes = parseStringArray(row.recovery_hashes_json);
    const recoveryCheck = consumeRecoveryCode(rawCode, hashes);
    valid = recoveryCheck.matched;
  }

  if (!valid) {
    return {
      ok: false,
      error: 'Código de 6 dígitos (ou de recuperação) inválido.',
    };
  }

  const now = Date.now();
  await db.execute(
    `UPDATE fr0ggy_admin_mfa
     SET enabled = 0,
         secret_enc = '',
         pending_secret_enc = '',
         pending_created_at = 0,
         recovery_hashes_json = '[]',
         last_used_step = 0,
         enabled_at = 0,
         updated_at = $1
     WHERE id = $2`,
    [now, 'primary'],
  );
  await db.execute('DELETE FROM fr0ggy_mfa_challenges');

  return { ok: true };
}

export async function createMfaChallenge(username: string): Promise<{
  challengeToken: string;
  expiresAt: number;
}> {
  const db = await getDb();
  const now = Date.now();
  const expiresAt = now + MFA_CHALLENGE_TTL_MS;
  const challengeToken = crypto.randomBytes(32).toString('base64url');
  const tokenHash = hashToken(challengeToken);

  await db.execute('DELETE FROM fr0ggy_mfa_challenges WHERE expires_at <= $1', [now]);
  await db.execute(
    `INSERT INTO fr0ggy_mfa_challenges (token_hash, username, attempts, expires_at, created_at)
     VALUES ($1, $2, 0, $3, $4)`,
    [tokenHash, username, expiresAt, now],
  );

  return { challengeToken, expiresAt };
}

export async function verifyMfaChallengeAndCode(
  challengeToken: string,
  rawCode: string,
): Promise<
  | {
      ok: true;
      username: string;
      usedRecoveryCode: boolean;
      recoveryCodesRemaining?: number;
    }
  | { ok: false; error: string; expired?: boolean }
> {
  if (!challengeToken || !rawCode.trim()) {
    return { ok: false, error: 'Informe o código de verificação.' };
  }

  const db = await getDb();
  const now = Date.now();
  const tokenHash = hashToken(challengeToken);
  const challenge = await db.queryOne<{
    username: string;
    attempts: number;
    expires_at: number | string;
  }>(
    'SELECT username, attempts, expires_at FROM fr0ggy_mfa_challenges WHERE token_hash = $1',
    [tokenHash],
  );

  if (!challenge || Number(challenge.expires_at) <= now) {
    if (challenge) {
      await db.execute('DELETE FROM fr0ggy_mfa_challenges WHERE token_hash = $1', [
        tokenHash,
      ]);
    }
    return {
      ok: false,
      expired: true,
      error: 'A etapa de verificação expirou. Faça login novamente com sua senha.',
    };
  }

  const mfaRow = await db.queryOne<{
    enabled: number;
    secret_enc: string;
    recovery_hashes_json: string;
    last_used_step: number | string;
  }>(
    'SELECT enabled, secret_enc, recovery_hashes_json, last_used_step FROM fr0ggy_admin_mfa WHERE id = $1',
    ['primary'],
  );

  if (!mfaRow || Number(mfaRow.enabled) !== 1) {
    await db.execute('DELETE FROM fr0ggy_mfa_challenges WHERE token_hash = $1', [
      tokenHash,
    ]);
    return {
      ok: false,
      expired: true,
      error: 'A configuração de 2FA foi alterada. Entre novamente.',
    };
  }

  const secretBase32 = decryptTotpSecret(mfaRow.secret_enc);
  if (secretBase32) {
    const totp = verifyTotpCode(
      secretBase32,
      rawCode,
      Number(mfaRow.last_used_step ?? 0),
    );
    if (totp.valid) {
      await db.execute(
        'UPDATE fr0ggy_admin_mfa SET last_used_step = $1, updated_at = $2 WHERE id = $3',
        [totp.step, now, 'primary'],
      );
      await db.execute('DELETE FROM fr0ggy_mfa_challenges WHERE token_hash = $1', [
        tokenHash,
      ]);
      return {
        ok: true,
        username: challenge.username,
        usedRecoveryCode: false,
      };
    }
  }

  // Fallback para código de recuperação de uso único (XXXX-XXXX)
  const recoveryHashes = parseStringArray(mfaRow.recovery_hashes_json);
  const recovery = consumeRecoveryCode(rawCode, recoveryHashes);
  if (recovery.matched) {
    await db.execute(
      'UPDATE fr0ggy_admin_mfa SET recovery_hashes_json = $1, updated_at = $2 WHERE id = $3',
      [JSON.stringify(recovery.remainingHashes), now, 'primary'],
    );
    await db.execute('DELETE FROM fr0ggy_mfa_challenges WHERE token_hash = $1', [
      tokenHash,
    ]);
    return {
      ok: true,
      username: challenge.username,
      usedRecoveryCode: true,
      recoveryCodesRemaining: recovery.remainingHashes.length,
    };
  }

  const nextAttempts = Number(challenge.attempts ?? 0) + 1;
  if (nextAttempts >= MFA_CHALLENGE_MAX_ATTEMPTS) {
    await db.execute('DELETE FROM fr0ggy_mfa_challenges WHERE token_hash = $1', [
      tokenHash,
    ]);
    return {
      ok: false,
      expired: true,
      error: 'Muitos códigos inválidos. Volte e entre com sua senha novamente.',
    };
  }

  await db.execute(
    'UPDATE fr0ggy_mfa_challenges SET attempts = $1 WHERE token_hash = $2',
    [nextAttempts, tokenHash],
  );
  return {
    ok: false,
    error: 'Código inválido ou já utilizado. Tente o próximo código do aplicativo.',
  };
}

// ===========================================================================
// Sessões administrativas (teto de 5 simultâneas + metadados + revogação)
// ===========================================================================
export async function createAdminSession(
  username: string,
  req?: Request,
): Promise<{
  token: string;
  username: string;
  expiresAt: number;
  sessionId: string;
}> {
  const db = await getDb();
  const now = Date.now();
  const expiresAt = now + SESSION_TTL_MS;
  const token = crypto.randomBytes(32).toString('base64url');
  const tokenHash = hashToken(token);
  const sessionId = crypto.randomBytes(12).toString('hex');
  const deviceLabel = summarizeDeviceFromRequest(req);

  await db.execute('DELETE FROM fr0ggy_admin_sessions WHERE expires_at <= $1', [now]);
  await db.execute(
    `INSERT INTO fr0ggy_admin_sessions
      (token_hash, username, expires_at, created_at, session_id, device_label, last_seen_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [tokenHash, username, expiresAt, now, sessionId, deviceLabel, now],
  );

  // Mantém no máximo 5 sessões ativas (remove as mais antigas)
  await db.execute(
    `DELETE FROM fr0ggy_admin_sessions
     WHERE token_hash NOT IN (
       SELECT token_hash FROM fr0ggy_admin_sessions
       ORDER BY created_at DESC
       LIMIT ${MAX_ACTIVE_SESSIONS}
     )`,
  );

  return { token, username, expiresAt, sessionId };
}

export function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (typeof header !== 'string') return null;
  const match = header.match(/^Bearer\s+([A-Za-z0-9._~+/-]+=*)$/i);
  return match ? match[1] : null;
}

export async function verifySessionToken(
  token: string | null,
): Promise<{ username: string; expiresAt: number; sessionId: string } | null> {
  if (!token) return null;
  const db = await getDb();
  const tokenHash = hashToken(token);
  const row = await db.queryOne<{
    username: string;
    expires_at: number | string;
    session_id?: string;
    last_seen_at?: number | string;
  }>(
    'SELECT username, expires_at, session_id, last_seen_at FROM fr0ggy_admin_sessions WHERE token_hash = $1',
    [tokenHash],
  );
  if (!row) return null;

  const now = Date.now();
  const expiresAt = Number(row.expires_at);
  if (!Number.isFinite(expiresAt) || expiresAt <= now) {
    await db.execute('DELETE FROM fr0ggy_admin_sessions WHERE token_hash = $1', [
      tokenHash,
    ]);
    return null;
  }

  let sessionId = String(row.session_id ?? '');
  const lastSeenAt = Number(row.last_seen_at ?? 0);
  if (!sessionId || now - lastSeenAt > LAST_SEEN_UPDATE_INTERVAL_MS) {
    if (!sessionId) {
      sessionId = crypto.randomBytes(12).toString('hex');
    }
    try {
      await db.execute(
        'UPDATE fr0ggy_admin_sessions SET session_id = $1, last_seen_at = $2 WHERE token_hash = $3',
        [sessionId, now, tokenHash],
      );
    } catch {
      // Não bloqueia autenticação caso o update auxiliar falhe
    }
  }

  return { username: row.username, expiresAt, sessionId };
}

export async function listAdminSessions(
  currentToken: string | null,
): Promise<AdminSessionSummary[]> {
  const db = await getDb();
  const now = Date.now();
  const currentHash = currentToken ? hashToken(currentToken) : '';

  await db.execute('DELETE FROM fr0ggy_admin_sessions WHERE expires_at <= $1', [now]);
  const rows = await db.query<{
    token_hash: string;
    username: string;
    expires_at: number | string;
    created_at: number | string;
    session_id?: string;
    device_label?: string;
    last_seen_at?: number | string;
  }>(
    `SELECT token_hash, username, expires_at, created_at, session_id, device_label, last_seen_at
     FROM fr0ggy_admin_sessions
     ORDER BY created_at DESC`,
  );

  const list: AdminSessionSummary[] = [];
  for (const row of rows) {
    let sid = String(row.session_id ?? '');
    if (!sid) {
      sid = crypto.randomBytes(12).toString('hex');
      await db.execute(
        'UPDATE fr0ggy_admin_sessions SET session_id = $1 WHERE token_hash = $2',
        [sid, row.token_hash],
      );
    }
    const createdAt = Number(row.created_at ?? 0);
    const lastSeenAt = Number(row.last_seen_at ?? 0) || createdAt;
    list.push({
      id: sid,
      username: String(row.username ?? ''),
      deviceLabel: String(row.device_label ?? '') || 'Sessão anterior',
      createdAt,
      lastSeenAt,
      expiresAt: Number(row.expires_at ?? 0),
      isCurrent: Boolean(currentHash) && row.token_hash === currentHash,
    });
  }
  return list;
}

export async function revokeSessionById(sessionId: string): Promise<boolean> {
  if (!/^[a-f0-9]{16,48}$/i.test(sessionId)) return false;
  const db = await getDb();
  const res = await db.execute(
    'DELETE FROM fr0ggy_admin_sessions WHERE session_id = $1',
    [sessionId],
  );
  return res.changes > 0;
}

export async function revokeOtherSessions(
  currentToken: string | null,
): Promise<number> {
  if (!currentToken) return 0;
  const db = await getDb();
  const currentHash = hashToken(currentToken);
  const res = await db.execute(
    'DELETE FROM fr0ggy_admin_sessions WHERE token_hash <> $1',
    [currentHash],
  );
  return res.changes;
}

export async function revokeAllSessions(): Promise<number> {
  const db = await getDb();
  const res = await db.execute('DELETE FROM fr0ggy_admin_sessions');
  return res.changes;
}

export async function revokeSessionToken(token: string | null): Promise<void> {
  if (!token) return;
  const db = await getDb();
  const tokenHash = hashToken(token);
  await db.execute('DELETE FROM fr0ggy_admin_sessions WHERE token_hash = $1', [
    tokenHash,
  ]);
}

export interface AuthenticatedRequest extends Request {
  adminUser?: { username: string; expiresAt: number; sessionId: string };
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
