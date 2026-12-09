import crypto from 'node:crypto';
import {
  isAllowedEmbedUrl,
  isAllowedPreviewArtworkUrl,
  isAllowedPreviewAudioUrl,
  type MusicPreviewTrack,
  type PreviewProvider,
} from './musicPreview.ts';

export const SERVER_LIMITS = {
  title: 120,
  alt: 200,
  caption: 160,
  location: 100,
  city: 100,
  members: 400,
  date: 40,
  album: 140,
  artist: 120,
  year: 10,
  note: 800,
  linkLabel: 80,
  imageUrl: 2048,
  listenUrl: 1024,
  storagePath: 300,
  maxBandLinks: 8,
  maxBandPhotos: 20,
  maxDiscography: 16,
  maxDimension: 20000,
  maxMediaDataUrlChars: 920_000,
  guestbookAuthor: 48,
  guestbookLocation: 48,
  guestbookMessage: 280,
  signatureWidth: 360,
  signatureHeight: 110,
  maxSignatureStrokes: 24,
  maxSignaturePointsPerStroke: 120,
  maxSignatureTotalPoints: 900,
} as const;

const VALID_ID_PATTERN = /^[a-zA-Z0-9_-]{1,128}$/;
const IMAGE_URL_PATTERN = /^(https:\/\/|\/|media:\/\/).+/;
const OPTIONAL_HTTPS_PATTERN = /^(|https:\/\/.+)$/;
const DATA_URL_PATTERN = /^data:image\/(webp|png|jpeg);base64,[A-Za-z0-9+/=]+$/;
const VALID_VARIANTS = new Set(['a', 'b', 'c', 'd']);
const VALID_MIME_TYPES = new Set(['image/webp', 'image/png', 'image/jpeg']);
const LISTENBRAINZ_PATTERN = /^[a-zA-Z0-9._-]{0,64}$/;

export function isValidId(value: unknown): value is string {
  return typeof value === 'string' && VALID_ID_PATTERN.test(value);
}

export function generateId(prefix: string): string {
  const rand = crypto.randomBytes(4).toString('hex');
  return `${prefix}_${Date.now()}_${rand}`;
}

export function clampString(value: unknown, max: number): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, max);
}

export function clampDimension(value: unknown): number {
  const num = typeof value === 'number' ? value : Number(value);
  const rounded = Math.round(Number.isFinite(num) ? num : 1200);
  return Math.max(1, Math.min(SERVER_LIMITS.maxDimension, rounded));
}

export function clampSortOrder(value: unknown): number {
  const num = typeof value === 'number' ? value : Number(value);
  const rounded = Math.round(Number.isFinite(num) ? num : 10);
  return Math.max(0, Math.min(1_000_000, rounded));
}

export function sanitizeVariant(value: unknown): 'a' | 'b' | 'c' | 'd' {
  if (typeof value === 'string' && VALID_VARIANTS.has(value)) {
    return value as 'a' | 'b' | 'c' | 'd';
  }
  return 'a';
}

const CONTROL_CHAR_PATTERN = /[\u0000-\u001f\u007f]/;

function isSafeHttpsUrl(trimmed: string): boolean {
  if (CONTROL_CHAR_PATTERN.test(trimmed)) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return false;
    if (!parsed.hostname) return false;
    if (parsed.username || parsed.password) return false;
    return true;
  } catch {
    return false;
  }
}

export function validateImageUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (
    !trimmed ||
    trimmed.length > SERVER_LIMITS.imageUrl ||
    CONTROL_CHAR_PATTERN.test(trimmed) ||
    !IMAGE_URL_PATTERN.test(trimmed)
  ) {
    return null;
  }
  if (trimmed.startsWith('https://')) {
    return isSafeHttpsUrl(trimmed) ? trimmed : null;
  }
  if (trimmed.startsWith('media://')) {
    const mediaId = trimmed.slice('media://'.length);
    return isValidId(mediaId) ? trimmed : null;
  }
  if (trimmed.startsWith('/')) {
    // Bloqueia protocol-relative (//evil.com) e path traversal (..)
    if (trimmed.startsWith('//') || trimmed.includes('..')) return null;
    return trimmed;
  }
  return null;
}

export function validateOptionalHttpsUrl(value: unknown): string | null {
  if (value === undefined || value === null || value === '') return '';
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return '';
  if (
    trimmed.length > SERVER_LIMITS.listenUrl ||
    !OPTIONAL_HTTPS_PATTERN.test(trimmed) ||
    !isSafeHttpsUrl(trimmed)
  ) {
    return null;
  }
  return trimmed;
}

export interface SanitizedLink {
  label: string;
  url: string;
}

export interface SanitizedMediaPhoto {
  imageUrl: string;
  storagePath: string;
  caption: string;
}

export type DiscographyReleaseType = 'album' | 'single';

export interface SanitizedDiscItem {
  title: string;
  releaseType: DiscographyReleaseType;
  year: string;
  coverUrl: string;
  storagePath: string;
  listenUrl: string;
}

export function sanitizeLinkList(raw: unknown): SanitizedLink[] {
  if (!Array.isArray(raw)) return [];
  const out: SanitizedLink[] = [];
  for (const item of raw) {
    if (out.length >= SERVER_LIMITS.maxBandLinks) break;
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const url = validateOptionalHttpsUrl(rec.url);
    if (!url) continue;
    const label = clampString(rec.label, SERVER_LIMITS.linkLabel) || 'Link';
    out.push({ label, url });
  }
  return out;
}

export function sanitizeMediaList(raw: unknown): SanitizedMediaPhoto[] {
  if (!Array.isArray(raw)) return [];
  const out: SanitizedMediaPhoto[] = [];
  for (const item of raw) {
    if (out.length >= SERVER_LIMITS.maxBandPhotos) break;
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const imageUrl = validateImageUrl(rec.imageUrl);
    if (!imageUrl) continue;
    out.push({
      imageUrl,
      storagePath: clampString(rec.storagePath, SERVER_LIMITS.storagePath),
      caption: clampString(rec.caption, SERVER_LIMITS.caption),
    });
  }
  return out;
}

export function sanitizeDiscographyList(raw: unknown): SanitizedDiscItem[] {
  if (!Array.isArray(raw)) return [];
  const out: SanitizedDiscItem[] = [];
  for (const item of raw) {
    if (out.length >= SERVER_LIMITS.maxDiscography) break;
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const title = clampString(rec.title, SERVER_LIMITS.album);
    if (!title) continue;
    const coverUrl = rec.coverUrl ? (validateImageUrl(rec.coverUrl) ?? '') : '';
    const listenUrl = validateOptionalHttpsUrl(rec.listenUrl) ?? '';
    const releaseType: DiscographyReleaseType =
      rec.releaseType === 'single' ? 'single' : 'album';
    out.push({
      title,
      releaseType,
      year: clampString(rec.year, SERVER_LIMITS.year),
      coverUrl,
      storagePath: clampString(rec.storagePath, SERVER_LIMITS.storagePath),
      listenUrl,
    });
  }
  return out;
}

export type SanitizedPreviewTrack = MusicPreviewTrack;

const VALID_PREVIEW_PROVIDERS: readonly PreviewProvider[] = [
  'itunes',
  'deezer',
  'spotify',
  'soundcloud',
];

export function sanitizePreviewTrack(raw: unknown): SanitizedPreviewTrack | null {
  if (!raw || typeof raw !== 'object') return null;
  const rec = raw as Record<string, unknown>;
  const provider =
    typeof rec.provider === 'string' &&
    VALID_PREVIEW_PROVIDERS.includes(rec.provider as PreviewProvider)
      ? (rec.provider as PreviewProvider)
      : null;
  if (!provider) return null;

  const title = clampString(rec.title, 140);
  const artistName = clampString(rec.artistName, 140);
  const rawTrackId = clampString(rec.trackId, 60);
  const trackId =
    provider === 'itunes' || provider === 'deezer'
      ? /^\d{1,15}$/.test(rawTrackId)
        ? rawTrackId
        : ''
      : /^[A-Za-z0-9_-]{4,60}$/.test(rawTrackId)
        ? rawTrackId
        : '';

  const rawAudio = clampString(rec.audioUrl, 600);
  const audioUrl =
    rawAudio && isAllowedPreviewAudioUrl(rawAudio) ? rawAudio : '';

  const rawEmbed = clampString(rec.embedUrl, 800);
  const embedUrl = rawEmbed && isAllowedEmbedUrl(rawEmbed) ? rawEmbed : '';

  const rawArtwork = clampString(rec.artworkUrl, 600);
  const artworkUrl =
    rawArtwork && isAllowedPreviewArtworkUrl(rawArtwork) ? rawArtwork : '';

  const sourceUrl = validateOptionalHttpsUrl(rec.sourceUrl) ?? '';

  if (provider === 'itunes') {
    if (!audioUrl) return null;
    return {
      provider: 'itunes',
      ...(trackId ? { trackId } : {}),
      title: title || 'Prévia musical',
      artistName,
      ...(artworkUrl ? { artworkUrl } : {}),
      audioUrl,
      ...(sourceUrl ? { sourceUrl } : {}),
    };
  }

  if (provider === 'deezer') {
    if (!trackId) return null;
    return {
      provider: 'deezer',
      trackId,
      title: title || 'Prévia musical',
      artistName,
      ...(artworkUrl ? { artworkUrl } : {}),
      // Links assinados do Deezer expiram — o cliente resolve sob demanda pelo trackId
      ...(sourceUrl ? { sourceUrl } : {}),
    };
  }

  // Fallback Spotify ou SoundCloud
  if (!embedUrl) return null;
  return {
    provider,
    ...(trackId ? { trackId } : {}),
    title: title || (provider === 'spotify' ? 'Player Spotify' : 'Player SoundCloud'),
    artistName,
    ...(artworkUrl ? { artworkUrl } : {}),
    embedUrl,
    ...(sourceUrl ? { sourceUrl } : {}),
  };
}

function hasValidImageMagicBytes(mimeType: string, dataUrl: string): boolean {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx < 0) return false;
  const base64Prefix = dataUrl.slice(commaIdx + 1, commaIdx + 1 + 32);
  if (!base64Prefix) return false;
  let bytes: Buffer;
  try {
    bytes = Buffer.from(base64Prefix, 'base64');
  } catch {
    return false;
  }

  if (mimeType === 'image/png') {
    return (
      bytes.length >= 8 &&
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47 &&
      bytes[4] === 0x0d &&
      bytes[5] === 0x0a &&
      bytes[6] === 0x1a &&
      bytes[7] === 0x0a
    );
  }
  if (mimeType === 'image/jpeg') {
    return (
      bytes.length >= 3 &&
      bytes[0] === 0xff &&
      bytes[1] === 0xd8 &&
      bytes[2] === 0xff
    );
  }
  if (mimeType === 'image/webp') {
    return (
      bytes.length >= 12 &&
      bytes.subarray(0, 4).toString('ascii') === 'RIFF' &&
      bytes.subarray(8, 12).toString('ascii') === 'WEBP'
    );
  }
  return false;
}

export function validateMediaUploadPayload(body: unknown):
  | {
      ok: true;
      dataUrl: string;
      mimeType: string;
      width: number;
      height: number;
      published: boolean;
    }
  | { ok: false; error: string } {
  if (!body || typeof body !== 'object') {
    return { ok: false, error: 'Payload de imagem inválido.' };
  }
  const rec = body as Record<string, unknown>;
  const dataUrl = typeof rec.dataUrl === 'string' ? rec.dataUrl.trim() : '';
  const mimeType = typeof rec.mimeType === 'string' ? rec.mimeType.trim() : '';

  if (
    !dataUrl ||
    dataUrl.length < 20 ||
    dataUrl.length > SERVER_LIMITS.maxMediaDataUrlChars ||
    !DATA_URL_PATTERN.test(dataUrl)
  ) {
    return { ok: false, error: 'Imagem inválida ou acima do limite permitido.' };
  }
  if (!VALID_MIME_TYPES.has(mimeType)) {
    return { ok: false, error: 'Formato de imagem não suportado.' };
  }
  if (!dataUrl.startsWith(`data:${mimeType};base64,`)) {
    return { ok: false, error: 'Tipo de imagem incompatível com os dados enviados.' };
  }
  if (!hasValidImageMagicBytes(mimeType, dataUrl)) {
    return {
      ok: false,
      error: 'O conteúdo binário do arquivo não corresponde a uma imagem válida.',
    };
  }

  return {
    ok: true,
    dataUrl,
    mimeType,
    width: clampDimension(rec.width),
    height: clampDimension(rec.height),
    published: Boolean(rec.published),
  };
}

export function validateListenBrainzUsername(raw: unknown): string | null {
  if (typeof raw !== 'string') return '';
  const cleaned = raw.trim().replace(/^@/, '').slice(0, 64);
  if (!LISTENBRAINZ_PATTERN.test(cleaned)) return null;
  return cleaned;
}

export function safeJsonParseArray<T>(raw: unknown): T[] {
  if (typeof raw !== 'string' || !raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

export type SignatureStroke = Array<[number, number]>;

function stripUnsafeControlChars(text: string, allowNewlines = false): string {
  if (allowNewlines) {
    return text
      .replace(/\r\n?/g, '\n')
      .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }
  return text.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
}

export function sanitizeSignatureStrokes(raw: unknown): SignatureStroke[] {
  if (!Array.isArray(raw)) return [];
  const strokes: SignatureStroke[] = [];
  let totalPoints = 0;

  for (const rawStroke of raw) {
    if (strokes.length >= SERVER_LIMITS.maxSignatureStrokes) break;
    if (!Array.isArray(rawStroke) || rawStroke.length < 2) continue;

    const points: SignatureStroke = [];
    for (const rawPoint of rawStroke) {
      if (points.length >= SERVER_LIMITS.maxSignaturePointsPerStroke) break;
      if (totalPoints >= SERVER_LIMITS.maxSignatureTotalPoints) break;
      if (!Array.isArray(rawPoint) || rawPoint.length < 2) continue;
      const rx = Number(rawPoint[0]);
      const ry = Number(rawPoint[1]);
      if (!Number.isFinite(rx) || !Number.isFinite(ry)) continue;

      const x =
        Math.round(
          Math.max(0, Math.min(SERVER_LIMITS.signatureWidth, rx)) * 10,
        ) / 10;
      const y =
        Math.round(
          Math.max(0, Math.min(SERVER_LIMITS.signatureHeight, ry)) * 10,
        ) / 10;
      points.push([x, y]);
      totalPoints += 1;
    }

    if (points.length >= 2) {
      strokes.push(points);
    }
    if (totalPoints >= SERVER_LIMITS.maxSignatureTotalPoints) break;
  }

  return strokes;
}

export interface SanitizedGuestbookSubmission {
  author: string;
  location: string;
  message: string;
  signatureStrokes: SignatureStroke[];
  variant: 'a' | 'b' | 'c' | 'd';
}

export function validateGuestbookSubmission(
  body: unknown,
):
  | { ok: true; data: SanitizedGuestbookSubmission }
  | { ok: false; error: string } {
  if (!body || typeof body !== 'object') {
    return { ok: false, error: 'Dados do recado inválidos.' };
  }
  const rec = body as Record<string, unknown>;
  const author = stripUnsafeControlChars(
    typeof rec.author === 'string' ? rec.author : '',
    false,
  ).slice(0, SERVER_LIMITS.guestbookAuthor);

  if (author.length < 1) {
    return { ok: false, error: 'Informe seu nome ou apelido para assinar.' };
  }

  const location = stripUnsafeControlChars(
    typeof rec.location === 'string' ? rec.location : '',
    false,
  ).slice(0, SERVER_LIMITS.guestbookLocation);

  const message = stripUnsafeControlChars(
    typeof rec.message === 'string' ? rec.message : '',
    true,
  ).slice(0, SERVER_LIMITS.guestbookMessage);

  if (message.length < 2) {
    return {
      ok: false,
      error: 'Escreva um recado curto antes de assinar o caderno.',
    };
  }

  const signatureStrokes = sanitizeSignatureStrokes(rec.signatureStrokes);
  const variant = sanitizeVariant(rec.variant);

  return {
    ok: true,
    data: {
      author,
      location,
      message,
      signatureStrokes,
      variant,
    },
  };
}
