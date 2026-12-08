import crypto from 'node:crypto';

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const RECOVERY_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const TOTP_PERIOD_SECONDS = 30;
const TOTP_DIGITS = 6;
const TOTP_WINDOW_STEPS = 1; // ±30s de tolerância para relógio do celular

function resolveEncryptionSeed(): string {
  const explicit = process.env.SECURITY_ENCRYPTION_KEY?.trim();
  if (explicit && explicit.length >= 16) {
    return `explicit:${explicit}`;
  }

  // Fallback determinístico estável baseado na identidade do banco (não depende de ADMIN_PASSCODE,
  // portanto trocar a senha do admin nunca invalida o segredo 2FA já configurado).
  const rawDbUrl =
    process.env.DATABASE_URL ||
    process.env.POSTGRES_URL ||
    process.env.NEON_DATABASE_URL ||
    '';
  if (rawDbUrl.trim()) {
    try {
      const cleaned = rawDbUrl.trim().replace(/^psql\s+['"]?|['"]$/g, '');
      const parsed = new URL(cleaned);
      return `db:${parsed.hostname}:${parsed.pathname}:${parsed.username}`;
    } catch {
      return `db-raw:${crypto.createHash('sha256').update(rawDbUrl).digest('hex')}`;
    }
  }

  return `local:${process.cwd()}:fr0ggyart-sqlite-mfa`;
}

let cachedEncryptionKey: Buffer | null = null;
let cachedSeedFingerprint = '';

function getEncryptionKey(): Buffer {
  const seed = resolveEncryptionSeed();
  if (cachedEncryptionKey && cachedSeedFingerprint === seed) {
    return cachedEncryptionKey;
  }
  cachedEncryptionKey = crypto.scryptSync(seed, 'fr0ggyart-mfa-aes256gcm-v1', 32);
  cachedSeedFingerprint = seed;
  return cachedEncryptionKey;
}

export function base32Encode(buffer: Buffer): string {
  let bits = 0;
  let value = 0;
  let output = '';

  for (let i = 0; i < buffer.length; i += 1) {
    value = (value << 8) | buffer[i];
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }

  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }

  return output;
}

export function base32Decode(input: string): Buffer {
  const cleaned = input.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];

  for (let i = 0; i < cleaned.length; i += 1) {
    const idx = BASE32_ALPHABET.indexOf(cleaned[i]);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }

  return Buffer.from(bytes);
}

export function generateTotpSecret(): string {
  // 160 bits de entropia (RFC 4226 / RFC 6238)
  return base32Encode(crypto.randomBytes(20));
}

export function formatSecretForManualEntry(secretBase32: string): string {
  return secretBase32.replace(/(.{4})/g, '$1 ').trim();
}

export function buildOtpAuthUri(
  accountName: string,
  secretBase32: string,
  issuer = 'fr0ggyArt',
): string {
  const safeIssuer = issuer.trim() || 'fr0ggyArt';
  const safeAccount = (accountName || 'admin').trim();
  const label = `${encodeURIComponent(safeIssuer)}:${encodeURIComponent(safeAccount)}`;
  const params = new URLSearchParams({
    secret: secretBase32,
    issuer: safeIssuer,
    algorithm: 'SHA1',
    digits: String(TOTP_DIGITS),
    period: String(TOTP_PERIOD_SECONDS),
  });
  return `otpauth://totp/${label}?${params.toString()}`;
}

export function computeTotpAtStep(secretBase32: string, step: number): string {
  const key = base32Decode(secretBase32);
  const counterBuffer = Buffer.alloc(8);
  const high = Math.floor(step / 0x100000000);
  const low = step >>> 0;
  counterBuffer.writeUInt32BE(high, 0);
  counterBuffer.writeUInt32BE(low, 4);

  const hmac = crypto.createHmac('sha1', key).update(counterBuffer).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binary =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);

  const mod = 10 ** TOTP_DIGITS;
  return String(binary % mod).padStart(TOTP_DIGITS, '0');
}

export function verifyTotpCode(
  secretBase32: string,
  rawCode: string,
  lastUsedStep = 0,
  nowMs = Date.now(),
): { valid: true; step: number } | { valid: false } {
  const code = rawCode.replace(/[\s-]/g, '');
  if (!/^\d{6}$/.test(code)) {
    return { valid: false };
  }

  const currentStep = Math.floor(nowMs / 1000 / TOTP_PERIOD_SECONDS);
  const providedBuf = Buffer.from(code, 'utf8');

  let matchedStep: number | null = null;
  for (let delta = -TOTP_WINDOW_STEPS; delta <= TOTP_WINDOW_STEPS; delta += 1) {
    const candidateStep = currentStep + delta;
    if (candidateStep < 0) continue;
    const expected = computeTotpAtStep(secretBase32, candidateStep);
    const expectedBuf = Buffer.from(expected, 'utf8');
    if (
      expectedBuf.length === providedBuf.length &&
      crypto.timingSafeEqual(expectedBuf, providedBuf)
    ) {
      matchedStep = candidateStep;
    }
  }

  if (matchedStep === null) {
    return { valid: false };
  }

  // Proteção anti-reuso: impede reutilizar o mesmo código de 6 dígitos na mesma janela
  if (lastUsedStep > 0 && matchedStep <= lastUsedStep) {
    return { valid: false };
  }

  return { valid: true, step: matchedStep };
}

export function encryptTotpSecret(secretBase32: string): string {
  const key = getEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([
    cipher.update(secretBase32, 'utf8'),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return `v1$${iv.toString('hex')}$${tag.toString('hex')}$${encrypted.toString('hex')}`;
}

export function decryptTotpSecret(encoded: string): string | null {
  if (!encoded) return null;
  const parts = encoded.split('$');
  if (parts.length !== 4 || parts[0] !== 'v1') return null;
  const [, ivHex, tagHex, dataHex] = parts;
  try {
    const key = getEncryptionKey();
    const iv = Buffer.from(ivHex, 'hex');
    const tag = Buffer.from(tagHex, 'hex');
    const data = Buffer.from(dataHex, 'hex');
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(data), decipher.final()]);
    return decrypted.toString('utf8');
  } catch {
    return null;
  }
}

export function generateRecoveryCodes(count = 8): string[] {
  const codes: string[] = [];
  for (let i = 0; i < count; i += 1) {
    const bytes = crypto.randomBytes(8);
    let raw = '';
    for (let j = 0; j < 8; j += 1) {
      raw += RECOVERY_ALPHABET[bytes[j] % RECOVERY_ALPHABET.length];
    }
    codes.push(`${raw.slice(0, 4)}-${raw.slice(4, 8)}`);
  }
  return codes;
}

export function normalizeRecoveryCode(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function hashRecoveryCode(code: string): string {
  const normalized = normalizeRecoveryCode(code);
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(normalized, salt, 32).toString('hex');
  return `rc1$${salt}$${derived}`;
}

export function verifyRecoveryCodeHash(rawCode: string, storedHash: string): boolean {
  const normalized = normalizeRecoveryCode(rawCode);
  if (normalized.length !== 8) return false;
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'rc1') return false;
  const [, salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  const derived = crypto.scryptSync(normalized, salt, 32);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export function consumeRecoveryCode(
  rawCode: string,
  storedHashes: string[],
): { matched: boolean; remainingHashes: string[] } {
  const normalized = normalizeRecoveryCode(rawCode);
  if (normalized.length !== 8 || storedHashes.length === 0) {
    return { matched: false, remainingHashes: storedHashes };
  }

  let matchedIndex = -1;
  for (let i = 0; i < storedHashes.length; i += 1) {
    if (verifyRecoveryCodeHash(normalized, storedHashes[i]) && matchedIndex === -1) {
      matchedIndex = i;
    }
  }

  if (matchedIndex === -1) {
    return { matched: false, remainingHashes: storedHashes };
  }

  const remainingHashes = storedHashes.filter((_, idx) => idx !== matchedIndex);
  return { matched: true, remainingHashes };
}
