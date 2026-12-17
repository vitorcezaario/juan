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
  userUsernameMin: 3,
  userUsernameMax: 24,
  userDisplayNameMax: 40,
  userBioMax: 240,
  userLocationMax: 60,
  userPronounsMax: 30,
  userStatusNoteMax: 90,
  userMaxSocialLinks: 5,
  userSocialLabelMax: 32,
  userSocialUrlMax: 300,
  userAvatarMaxDataUrlChars: 240_000,
  userAvatarMaxDimension: 512,
  userPasswordMin: 8,
  userPasswordMax: 128,
  commentBodyMin: 2,
  commentBodyMax: 500,
  blogTitleMax: 140,
  blogBodyMin: 4,
  blogBodyMax: 8000,
  blogMoodMax: 60,
  blogListeningMax: 100,
  blogMaxTags: 5,
  blogTagMax: 24,
  blogMaxGallery: 6,
  diaryQuestionMin: 4,
  diaryQuestionMax: 360,
  diaryAnswerMax: 2000,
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

const VISITOR_USERNAME_PATTERN = /^[a-z0-9](?:[a-z0-9._]{1,22})[a-z0-9]$/;
const RESERVED_USERNAMES = new Set([
  'admin',
  'administrator',
  'administrador',
  'root',
  'system',
  'sistema',
  'suporte',
  'support',
  'moderador',
  'moderator',
  'mod',
  'studio',
  'estudio',
  'fr0ggy',
  'fr0ggyart',
  'anonimo',
  'visitante',
]);

export function validateVisitorUsername(
  raw: unknown,
): { ok: true; username: string } | { ok: false; error: string } {
  if (typeof raw !== 'string') {
    return { ok: false, error: 'Informe um nome de usuário.' };
  }
  const normalized = raw.trim().replace(/^@+/, '').toLowerCase();
  if (
    normalized.length < SERVER_LIMITS.userUsernameMin ||
    normalized.length > SERVER_LIMITS.userUsernameMax
  ) {
    return {
      ok: false,
      error: `O usuário deve ter entre ${SERVER_LIMITS.userUsernameMin} e ${SERVER_LIMITS.userUsernameMax} caracteres.`,
    };
  }
  if (!VISITOR_USERNAME_PATTERN.test(normalized) || normalized.includes('..')) {
    return {
      ok: false,
      error:
        'Use apenas letras sem acento, números, ponto ou underline (começando e terminando com letra ou número).',
    };
  }
  if (RESERVED_USERNAMES.has(normalized)) {
    return {
      ok: false,
      error: 'Esse nome de usuário é reservado. Escolha outro.',
    };
  }
  return { ok: true, username: normalized };
}

export function sanitizeVisitorDisplayName(
  raw: unknown,
  fallbackUsername: string,
): string {
  const cleaned = stripUnsafeControlChars(
    typeof raw === 'string' ? raw : '',
    false,
  ).slice(0, SERVER_LIMITS.userDisplayNameMax);
  return cleaned || fallbackUsername;
}

export function validateVisitorPassword(
  raw: unknown,
): { ok: true; password: string } | { ok: false; error: string } {
  if (typeof raw !== 'string') {
    return { ok: false, error: 'Informe uma senha.' };
  }
  if (raw.length < SERVER_LIMITS.userPasswordMin) {
    return {
      ok: false,
      error: `A senha precisa ter pelo menos ${SERVER_LIMITS.userPasswordMin} caracteres.`,
    };
  }
  if (raw.length > SERVER_LIMITS.userPasswordMax) {
    return {
      ok: false,
      error: `A senha pode ter no máximo ${SERVER_LIMITS.userPasswordMax} caracteres.`,
    };
  }
  return { ok: true, password: raw };
}

export type CommentTargetType = 'artwork' | 'recommendation' | 'blog';

export function isValidCommentTargetType(
  value: unknown,
): value is CommentTargetType {
  return value === 'artwork' || value === 'recommendation' || value === 'blog';
}

export function validateCommentBody(
  raw: unknown,
): { ok: true; body: string } | { ok: false; error: string } {
  if (typeof raw !== 'string') {
    return { ok: false, error: 'Escreva um comentário antes de enviar.' };
  }
  const cleaned = stripUnsafeControlChars(raw, true).slice(
    0,
    SERVER_LIMITS.commentBodyMax,
  );
  if (cleaned.length < SERVER_LIMITS.commentBodyMin) {
    return { ok: false, error: 'Escreva um comentário curto antes de enviar.' };
  }
  return { ok: true, body: cleaned };
}

export type VisitorSocialPlatform =
  | 'instagram'
  | 'x'
  | 'tiktok'
  | 'youtube'
  | 'spotify'
  | 'letterboxd'
  | 'github'
  | 'website';

export interface VisitorSocialLink {
  platform: VisitorSocialPlatform;
  label: string;
  url: string;
}

const VALID_VISITOR_SOCIAL_PLATFORMS = new Set<VisitorSocialPlatform>([
  'instagram',
  'x',
  'tiktok',
  'youtube',
  'spotify',
  'letterboxd',
  'github',
  'website',
]);

const DEFAULT_SOCIAL_LABELS: Record<VisitorSocialPlatform, string> = {
  instagram: 'Instagram',
  x: 'X / Twitter',
  tiktok: 'TikTok',
  youtube: 'YouTube',
  spotify: 'Spotify',
  letterboxd: 'Letterboxd',
  github: 'GitHub',
  website: 'Site',
};

const HANDLE_BASE_URLS: Partial<Record<VisitorSocialPlatform, string>> = {
  instagram: 'https://instagram.com/',
  x: 'https://x.com/',
  tiktok: 'https://tiktok.com/@',
  youtube: 'https://youtube.com/@',
  letterboxd: 'https://letterboxd.com/',
  github: 'https://github.com/',
};

const SAFE_HANDLE_PATTERN = /^[a-zA-Z0-9._-]{1,64}$/;

export function sanitizeVisitorBio(raw: unknown): string {
  return stripUnsafeControlChars(typeof raw === 'string' ? raw : '', true).slice(
    0,
    SERVER_LIMITS.userBioMax,
  );
}

export function sanitizeVisitorLocation(raw: unknown): string {
  return stripUnsafeControlChars(
    typeof raw === 'string' ? raw : '',
    false,
  ).slice(0, SERVER_LIMITS.userLocationMax);
}

export function sanitizeVisitorPronouns(raw: unknown): string {
  return stripUnsafeControlChars(
    typeof raw === 'string' ? raw : '',
    false,
  ).slice(0, SERVER_LIMITS.userPronounsMax);
}

export function sanitizeVisitorStatusNote(raw: unknown): string {
  return stripUnsafeControlChars(
    typeof raw === 'string' ? raw : '',
    false,
  ).slice(0, SERVER_LIMITS.userStatusNoteMax);
}

export type VisitorAccentInk = 'crimson' | 'cobalt' | 'ochre' | 'graphite';

const VALID_VISITOR_ACCENT_INKS = new Set<VisitorAccentInk>([
  'crimson',
  'cobalt',
  'ochre',
  'graphite',
]);

export function sanitizeVisitorAccentInk(raw: unknown): VisitorAccentInk {
  if (typeof raw === 'string') {
    const cleaned = raw.trim().toLowerCase();
    if (VALID_VISITOR_ACCENT_INKS.has(cleaned as VisitorAccentInk)) {
      return cleaned as VisitorAccentInk;
    }
  }
  return 'crimson';
}

export function parseStoredVisitorDoodleStrokes(raw: unknown): SignatureStroke[] {
  const parsed = safeJsonParseArray<unknown>(raw);
  return sanitizeSignatureStrokes(parsed);
}

export function validateAuthorUsernameSetting(raw: unknown): string | null {
  if (raw === undefined || raw === null) return '';
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().replace(/^@+/, '').toLowerCase();
  if (!cleaned) return '';
  if (
    cleaned.length < SERVER_LIMITS.userUsernameMin ||
    cleaned.length > SERVER_LIMITS.userUsernameMax ||
    !/^[a-z0-9](?:[a-z0-9._]{1,22})[a-z0-9]$/.test(cleaned) ||
    cleaned.includes('..')
  ) {
    return null;
  }
  return cleaned;
}

export interface SanitizedBlogGalleryImage {
  url: string;
  storagePath: string;
  width: number;
  height: number;
  caption: string;
}

export interface SanitizedBlogPostInput {
  title: string;
  body: string;
  mood: string;
  listeningTo: string;
  imageUrl: string;
  storagePath: string;
  width: number;
  height: number;
  tags: string[];
  gallery: SanitizedBlogGalleryImage[];
  previewTrack: SanitizedPreviewTrack | null;
  variant: 'a' | 'b' | 'c' | 'd';
  pinned: boolean;
  published: boolean;
}

export function sanitizeBlogTags(raw: unknown): string[] {
  const rawList: string[] = Array.isArray(raw)
    ? raw.filter((item): item is string => typeof item === 'string')
    : typeof raw === 'string'
      ? raw.split(/[,;\n]+/)
      : [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of rawList) {
    if (out.length >= SERVER_LIMITS.blogMaxTags) break;
    const cleaned = stripUnsafeControlChars(item, false)
      .replace(/^#+/, '')
      .toLowerCase()
      .replace(/[^a-z0-9à-ÿ _-]/gi, '')
      .replace(/\s+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, SERVER_LIMITS.blogTagMax);
    if (cleaned.length < 2 || seen.has(cleaned)) continue;
    seen.add(cleaned);
    out.push(cleaned);
  }
  return out;
}

export function sanitizeBlogGallery(raw: unknown): SanitizedBlogGalleryImage[] {
  if (!Array.isArray(raw)) return [];
  const out: SanitizedBlogGalleryImage[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (out.length >= SERVER_LIMITS.blogMaxGallery) break;
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const rawUrl = typeof rec.url === 'string' ? rec.url : rec.imageUrl;
    const url = validateImageUrl(rawUrl);
    if (!url || seen.has(url)) continue;
    seen.add(url);
    out.push({
      url,
      storagePath: clampString(rec.storagePath, SERVER_LIMITS.storagePath),
      width: clampDimension(rec.width),
      height: clampDimension(rec.height),
      caption: stripUnsafeControlChars(
        typeof rec.caption === 'string' ? rec.caption : '',
        false,
      ).slice(0, SERVER_LIMITS.caption),
    });
  }
  return out;
}

export function generateBlogSlugBase(title: string): string {
  const ascii = title
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return ascii || 'nota-do-diario';
}

export function isValidBlogSlug(value: unknown): value is string {
  return typeof value === 'string' && /^[a-z0-9][a-z0-9-]{0,79}$/.test(value);
}

export function validateBlogPostPayload(
  rawBody: unknown,
):
  | { ok: true; data: SanitizedBlogPostInput }
  | { ok: false; error: string } {
  if (!rawBody || typeof rawBody !== 'object') {
    return { ok: false, error: 'Dados da entrada do diário inválidos.' };
  }
  const rec = rawBody as Record<string, unknown>;
  const title = stripUnsafeControlChars(
    typeof rec.title === 'string' ? rec.title : '',
    false,
  ).slice(0, SERVER_LIMITS.blogTitleMax);

  if (title.length < 2) {
    return { ok: false, error: 'Escreva um título para a entrada do diário.' };
  }

  const body = stripUnsafeControlChars(
    typeof rec.body === 'string' ? rec.body : '',
    true,
  ).slice(0, SERVER_LIMITS.blogBodyMax);

  if (body.length < SERVER_LIMITS.blogBodyMin) {
    return { ok: false, error: 'Escreva o texto da entrada antes de salvar.' };
  }

  const mood = stripUnsafeControlChars(
    typeof rec.mood === 'string' ? rec.mood : '',
    false,
  ).slice(0, SERVER_LIMITS.blogMoodMax);

  const listeningTo = stripUnsafeControlChars(
    typeof rec.listeningTo === 'string' ? rec.listeningTo : '',
    false,
  ).slice(0, SERVER_LIMITS.blogListeningMax);

  const tags = sanitizeBlogTags(rec.tags);
  let gallery = sanitizeBlogGallery(rec.gallery);
  const previewTrack = sanitizePreviewTrack(rec.previewTrack);

  let imageUrl = '';
  if (typeof rec.imageUrl === 'string' && rec.imageUrl.trim()) {
    const validated = validateImageUrl(rec.imageUrl);
    if (!validated) {
      return { ok: false, error: 'Imagem da entrada inválida.' };
    }
    imageUrl = validated;
  }

  let storagePath = imageUrl
    ? clampString(rec.storagePath, SERVER_LIMITS.storagePath)
    : '';
  let width = imageUrl ? clampDimension(rec.width) : 0;
  let height = imageUrl ? clampDimension(rec.height) : 0;

  if (gallery.length > 0) {
    if (!imageUrl) {
      imageUrl = gallery[0].url;
      storagePath = gallery[0].storagePath;
      width = gallery[0].width;
      height = gallery[0].height;
    } else if (!gallery.some((img) => img.url === imageUrl)) {
      gallery = [
        { url: imageUrl, storagePath, width, height, caption: '' },
        ...gallery,
      ].slice(0, SERVER_LIMITS.blogMaxGallery);
    }
  } else if (imageUrl) {
    gallery = [{ url: imageUrl, storagePath, width, height, caption: '' }];
  }

  return {
    ok: true,
    data: {
      title,
      body,
      mood,
      listeningTo,
      imageUrl,
      storagePath,
      width,
      height,
      tags,
      gallery,
      previewTrack,
      variant: sanitizeVariant(rec.variant),
      pinned: Boolean(rec.pinned),
      published: rec.published === undefined ? true : Boolean(rec.published),
    },
  };
}

export type BookmarkTargetType = 'artwork' | 'blog';

export function isValidBookmarkTargetType(
  value: unknown,
): value is BookmarkTargetType {
  return value === 'artwork' || value === 'blog';
}

export function validateDiaryQuestionBody(
  raw: unknown,
): { ok: true; question: string } | { ok: false; error: string } {
  if (typeof raw !== 'string') {
    return { ok: false, error: 'Escreva uma pergunta antes de enviar.' };
  }
  const cleaned = stripUnsafeControlChars(raw, true).slice(
    0,
    SERVER_LIMITS.diaryQuestionMax,
  );
  if (cleaned.length < SERVER_LIMITS.diaryQuestionMin) {
    return {
      ok: false,
      error: 'Escreva uma pergunta um pouquinho maior para o artista.',
    };
  }
  return { ok: true, question: cleaned };
}

export function sanitizeDiaryAnswerBody(raw: unknown): string {
  return stripUnsafeControlChars(typeof raw === 'string' ? raw : '', true).slice(
    0,
    SERVER_LIMITS.diaryAnswerMax,
  );
}

function normalizeSocialUrl(
  platform: VisitorSocialPlatform,
  rawUrl: unknown,
): string | null {
  if (typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  if (trimmed.length > SERVER_LIMITS.userSocialUrlMax) return null;
  if (CONTROL_CHAR_PATTERN.test(trimmed)) return null;

  // Permite informar @usuario ou handle direto em redes conhecidas
  if (
    !trimmed.includes('://') &&
    !trimmed.includes('/') &&
    !trimmed.includes(' ') &&
    HANDLE_BASE_URLS[platform]
  ) {
    const cleanHandle = trimmed.replace(/^@+/, '');
    if (SAFE_HANDLE_PATTERN.test(cleanHandle)) {
      return `${HANDLE_BASE_URLS[platform]}${cleanHandle}`;
    }
    return null;
  }

  let candidate = trimmed;
  if (!/^https?:\/\//i.test(candidate)) {
    // Rejeita esquemas perigosos (javascript:, data:, mailto:, file:, etc.)
    if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(candidate)) {
      return null;
    }
    if (/^[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}(?:\/.*)?$/.test(candidate)) {
      candidate = `https://${candidate}`;
    } else {
      return null;
    }
  } else if (/^http:\/\//i.test(candidate)) {
    candidate = `https://${candidate.slice('http://'.length)}`;
  }

  if (candidate.length > SERVER_LIMITS.userSocialUrlMax) return null;
  return isSafeHttpsUrl(candidate) ? candidate : null;
}

export function validateVisitorSocialLinks(
  raw: unknown,
): { ok: true; links: VisitorSocialLink[] } | { ok: false; error: string } {
  if (raw === undefined || raw === null) {
    return { ok: true, links: [] };
  }
  if (!Array.isArray(raw)) {
    return { ok: false, error: 'Lista de redes sociais inválida.' };
  }

  const out: VisitorSocialLink[] = [];
  const seenUrls = new Set<string>();

  for (const item of raw) {
    if (out.length >= SERVER_LIMITS.userMaxSocialLinks) break;
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const rawPlatform =
      typeof rec.platform === 'string' ? rec.platform.trim().toLowerCase() : 'website';
    const platform: VisitorSocialPlatform = VALID_VISITOR_SOCIAL_PLATFORMS.has(
      rawPlatform as VisitorSocialPlatform,
    )
      ? (rawPlatform as VisitorSocialPlatform)
      : 'website';

    const rawUrl = typeof rec.url === 'string' ? rec.url.trim() : '';
    if (!rawUrl) continue;

    const normalizedUrl = normalizeSocialUrl(platform, rawUrl);
    if (!normalizedUrl) {
      return {
        ok: false,
        error: `Link inválido em "${DEFAULT_SOCIAL_LABELS[platform]}". Use um @usuário válido ou um endereço https://.`,
      };
    }

    const dedupeKey = normalizedUrl.toLowerCase();
    if (seenUrls.has(dedupeKey)) continue;
    seenUrls.add(dedupeKey);

    const customLabel = stripUnsafeControlChars(
      typeof rec.label === 'string' ? rec.label : '',
      false,
    ).slice(0, SERVER_LIMITS.userSocialLabelMax);

    out.push({
      platform,
      label: customLabel || DEFAULT_SOCIAL_LABELS[platform],
      url: normalizedUrl,
    });
  }

  return { ok: true, links: out };
}

export function parseStoredVisitorSocialLinks(raw: unknown): VisitorSocialLink[] {
  const parsed = safeJsonParseArray<unknown>(raw);
  const validated = validateVisitorSocialLinks(parsed);
  return validated.ok ? validated.links : [];
}

export function validateVisitorAvatarPayload(body: unknown):
  | {
      ok: true;
      dataUrl: string;
      mimeType: string;
      width: number;
      height: number;
    }
  | { ok: false; error: string } {
  if (!body || typeof body !== 'object') {
    return { ok: false, error: 'Payload de foto de perfil inválido.' };
  }
  const rec = body as Record<string, unknown>;
  const dataUrl = typeof rec.dataUrl === 'string' ? rec.dataUrl.trim() : '';
  const mimeType = typeof rec.mimeType === 'string' ? rec.mimeType.trim() : '';

  if (
    !dataUrl ||
    dataUrl.length < 20 ||
    dataUrl.length > SERVER_LIMITS.userAvatarMaxDataUrlChars ||
    !DATA_URL_PATTERN.test(dataUrl)
  ) {
    return {
      ok: false,
      error: 'Foto de perfil inválida ou acima do limite permitido (máx. 180 KB).',
    };
  }
  if (!VALID_MIME_TYPES.has(mimeType)) {
    return {
      ok: false,
      error: 'Use uma imagem PNG, JPG ou WebP para a foto de perfil.',
    };
  }
  if (!dataUrl.startsWith(`data:${mimeType};base64,`)) {
    return {
      ok: false,
      error: 'Tipo de imagem incompatível com os dados enviados.',
    };
  }
  if (!hasValidImageMagicBytes(mimeType, dataUrl)) {
    return {
      ok: false,
      error: 'O arquivo enviado não corresponde a uma imagem válida.',
    };
  }

  const width = Math.max(
    1,
    Math.min(SERVER_LIMITS.userAvatarMaxDimension, clampDimension(rec.width)),
  );
  const height = Math.max(
    1,
    Math.min(SERVER_LIMITS.userAvatarMaxDimension, clampDimension(rec.height)),
  );

  return {
    ok: true,
    dataUrl,
    mimeType,
    width,
    height,
  };
}


