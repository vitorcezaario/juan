import crypto from 'node:crypto';
import express, { type Express, type Request, type Response, type Router } from 'express';
import {
  checkAuthRateLimit,
  claimInitialAdminPassword,
  clearAuthRateLimit,
  confirmMfaSetup,
  createAdminSession,
  createMfaChallenge,
  disableMfaWithCode,
  extractBearerToken,
  getAuthStatus,
  getMfaStatus,
  isMfaEnabled,
  listAdminSessions,
  listSecurityEvents,
  recordAuthFailure,
  recordSecurityEvent,
  requireAdminAuth,
  revokeAllSessions,
  revokeOtherSessions,
  revokeSessionById,
  revokeSessionToken,
  startMfaSetup,
  summarizeDeviceFromRequest,
  verifyAdminCredentials,
  verifyCurrentAdminPassword,
  verifyMfaChallengeAndCode,
  verifySessionToken,
  type AuthenticatedRequest,
} from './auth.ts';
import { DatabaseConfigError, getDb } from './db.ts';
import { fetchLatestListenBrainzTrack } from './listenbrainz.ts';
import {
  parseSoundCloudUrl,
  resolveDeezerTrackAudio,
  resolveSpotifyToPreview,
  searchPreviewTracks,
} from './musicPreview.ts';
import {
  clampDimension,
  clampSortOrder,
  clampString,
  generateBlogSlugBase,
  generateId,
  isValidBlogSlug,
  isValidBookmarkTargetType,
  isValidCommentTargetType,
  isValidId,
  safeJsonParseArray,
  sanitizeBlogGallery,
  sanitizeBlogTags,
  sanitizeDiaryAnswerBody,
  sanitizeDiscographyList,
  sanitizeLinkList,
  sanitizeMediaList,
  sanitizePreviewTrack,
  sanitizeSignatureStrokes,
  sanitizeVariant,
  sanitizeVisitorAccentInk,
  SERVER_LIMITS,
  validateAuthorUsernameSetting,
  validateBlogPostPayload,
  validateCommentBody,
  validateDiaryQuestionBody,
  validateGuestbookSubmission,
  validateImageUrl,
  validateListenBrainzUsername,
  validateMediaUploadPayload,
  validateOptionalHttpsUrl,
  validateVisitorAvatarPayload,
  type BookmarkTargetType,
  type CommentTargetType,
  type SanitizedBlogGalleryImage,
  type SanitizedDiscItem,
  type SanitizedLink,
  type SanitizedMediaPhoto,
  type SanitizedPreviewTrack,
  type SignatureStroke,
} from './validators.ts';
import {
  checkVisitorAuthRateLimit,
  checkVisitorAvatarRateLimit,
  checkVisitorBookmarkRateLimit,
  checkVisitorCommentRateLimit,
  checkVisitorLikeRateLimit,
  checkVisitorQuestionRateLimit,
  clearVisitorSessionCookie,
  getPublicVisitorProfileByUsername,
  getSiteAuthorUsername,
  loginVisitorAccount,
  registerVisitorAccount,
  removeVisitorAvatar,
  resolveVisitorSession,
  revokeVisitorSessionFromRequest,
  setVisitorSessionCookie,
  updateVisitorAvatar,
  updateVisitorProfile,
  verifyMutationOrigin,
  type VisitorUserProfile,
} from './userAuth.ts';

const GUESTBOOK_RATE_WINDOW_MS = 15 * 60 * 1000;
const GUESTBOOK_MAX_PER_WINDOW = 5;
const GUESTBOOK_RATE_MAP_MAX = 500;
const guestbookRateMap = new Map<string, number[]>();

function hashGuestbookClientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  const rawIp = Array.isArray(forwarded)
    ? forwarded[0]
    : typeof forwarded === 'string'
      ? forwarded.split(',')[0]
      : req.ip || req.socket.remoteAddress || 'unknown';
  return crypto
    .createHash('sha256')
    .update(`gb:${String(rawIp).trim()}`)
    .digest('hex')
    .slice(0, 24);
}

function parseRateTimestampList(raw: unknown): number[] {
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

function checkGuestbookRateLimitMemory(
  key: string,
  now: number,
): { allowed: boolean; retryAfterSeconds: number } {
  const cutoff = now - GUESTBOOK_RATE_WINDOW_MS;
  const recent = (guestbookRateMap.get(key) ?? []).filter((t) => t > cutoff);

  if (recent.length >= GUESTBOOK_MAX_PER_WINDOW) {
    const oldest = recent[0] ?? now;
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((oldest + GUESTBOOK_RATE_WINDOW_MS - now) / 1000),
    );
    guestbookRateMap.set(key, recent);
    return { allowed: false, retryAfterSeconds };
  }

  recent.push(now);
  if (guestbookRateMap.has(key)) {
    guestbookRateMap.delete(key);
  }
  guestbookRateMap.set(key, recent);
  while (guestbookRateMap.size > GUESTBOOK_RATE_MAP_MAX) {
    const firstKey = guestbookRateMap.keys().next().value;
    if (firstKey === undefined) break;
    guestbookRateMap.delete(firstKey);
  }
  return { allowed: true, retryAfterSeconds: 0 };
}

async function checkGuestbookRateLimit(req: Request): Promise<{
  allowed: boolean;
  retryAfterSeconds: number;
}> {
  const ipHash = hashGuestbookClientIp(req);
  const dbKey = `gb:${ipHash}`;
  const now = Date.now();
  const cutoff = now - GUESTBOOK_RATE_WINDOW_MS;

  try {
    const db = await getDb();
    const row = await db.queryOne<{ attempts_json: string }>(
      'SELECT attempts_json FROM fr0ggy_auth_rate_limits WHERE ip_hash = $1',
      [dbKey],
    );
    const recent = parseRateTimestampList(row?.attempts_json).filter(
      (ts) => ts > cutoff,
    );

    if (recent.length >= GUESTBOOK_MAX_PER_WINDOW) {
      const oldest = recent[0] ?? now;
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((oldest + GUESTBOOK_RATE_WINDOW_MS - now) / 1000),
      );
      return { allowed: false, retryAfterSeconds };
    }

    recent.push(now);
    await db.execute(
      `INSERT INTO fr0ggy_auth_rate_limits (ip_hash, attempts_json, updated_at)
       VALUES ($1, $2, $3)
       ON CONFLICT (ip_hash) DO UPDATE SET
         attempts_json = EXCLUDED.attempts_json,
         updated_at = EXCLUDED.updated_at`,
      [dbKey, JSON.stringify(recent.slice(-GUESTBOOK_MAX_PER_WINDOW * 2)), now],
    );
    await db.execute(
      'DELETE FROM fr0ggy_auth_rate_limits WHERE updated_at < $1',
      [now - GUESTBOOK_RATE_WINDOW_MS * 2],
    );
    return { allowed: true, retryAfterSeconds: 0 };
  } catch {
    // Fallback em memória caso a leitura/escrita auxiliar de rate limit falhe
    return checkGuestbookRateLimitMemory(ipHash, now);
  }
}

function serializeVisitorUser(
  user: VisitorUserProfile,
  authorUsername = '',
) {
  return {
    id: user.id,
    username: user.username,
    displayName: user.displayName,
    bio: user.bio,
    location: user.location,
    pronouns: user.pronouns,
    statusNote: user.statusNote,
    accentInk: user.accentInk,
    doodleStrokes: user.doodleStrokes,
    avatarUrl: user.avatarUrl,
    socialLinks: user.socialLinks,
    createdAt: user.createdAt,
    isSiteAuthor: Boolean(
      authorUsername && authorUsername === user.username.toLowerCase(),
    ),
  };
}

function mapGuestbookRow(row: Record<string, unknown>) {
  const rawStrokes = safeJsonParseArray<unknown>(row.signature_strokes_json);
  const signatureStrokes: SignatureStroke[] =
    sanitizeSignatureStrokes(rawStrokes);
  return {
    id: String(row.id),
    author: String(row.author ?? ''),
    location: String(row.location ?? ''),
    message: String(row.message ?? ''),
    signatureStrokes,
    variant: sanitizeVariant(row.variant),
    published: toBool(row.published),
    createdAt: Number(row.created_at ?? 0),
    userId: String(row.user_id ?? ''),
    username: String(row.username ?? ''),
    avatarUrl: String(row.user_avatar_url ?? ''),
  };
}

function mapCommentRow(
  row: Record<string, unknown>,
  viewerUserId?: string | null,
  authorUsername = '',
) {
  const userId = String(row.user_id ?? '');
  const username = String(row.username ?? '');
  const targetType: CommentTargetType =
    row.target_type === 'recommendation'
      ? 'recommendation'
      : row.target_type === 'blog'
        ? 'blog'
        : 'artwork';
  return {
    id: String(row.id),
    targetType,
    targetId: String(row.target_id ?? ''),
    parentId: String(row.parent_id ?? ''),
    userId,
    username,
    displayName: String(row.user_display_name || row.display_name || username),
    avatarUrl: String(row.user_avatar_url ?? ''),
    accentInk: sanitizeVisitorAccentInk(row.user_accent_ink),
    body: String(row.body ?? ''),
    published: toBool(row.published),
    createdAt: Number(row.created_at ?? 0),
    updatedAt: Number(row.updated_at ?? 0),
    isOwner: Boolean(viewerUserId && userId && viewerUserId === userId),
    isSiteAuthor: Boolean(
      authorUsername && username && authorUsername === username.toLowerCase(),
    ),
  };
}

function mapBlogPostRow(
  row: Record<string, unknown>,
  extras?: {
    likeCount?: number;
    likedByMe?: boolean;
    bookmarkedByMe?: boolean;
    commentCount?: number;
  },
) {
  const imageUrl = String(row.image_url ?? '');
  const storagePath = String(row.storage_path ?? '');
  const width = Number(row.width ?? 0) || 0;
  const height = Number(row.height ?? 0) || 0;
  const tags = sanitizeBlogTags(safeJsonParseArray<string>(row.tags_json));
  let gallery: SanitizedBlogGalleryImage[] = sanitizeBlogGallery(
    safeJsonParseArray<unknown>(row.gallery_json),
  );
  if (gallery.length === 0 && imageUrl) {
    gallery = [
      {
        url: imageUrl,
        storagePath,
        width: width || 1200,
        height: height || 1200,
        caption: '',
      },
    ];
  }
  const previewTrack = safeJsonParsePreviewTrack(row.preview_track_json);

  return {
    id: String(row.id),
    slug: String(row.slug ?? row.id),
    title: String(row.title ?? ''),
    body: String(row.body ?? ''),
    mood: String(row.mood ?? ''),
    listeningTo: String(row.listening_to ?? ''),
    imageUrl: imageUrl || gallery[0]?.url || '',
    storagePath: storagePath || gallery[0]?.storagePath || '',
    width: width || gallery[0]?.width || 0,
    height: height || gallery[0]?.height || 0,
    tags,
    gallery,
    previewTrack,
    variant: sanitizeVariant(row.variant),
    pinned: toBool(row.pinned),
    published: toBool(row.published),
    createdAt: Number(row.created_at ?? 0),
    updatedAt: Number(row.updated_at ?? 0),
    likeCount: extras?.likeCount ?? 0,
    likedByMe: Boolean(extras?.likedByMe),
    bookmarkedByMe: Boolean(extras?.bookmarkedByMe),
    commentCount: extras?.commentCount ?? 0,
  };
}

function collectBlogMediaIds(input: {
  imageUrl?: unknown;
  storagePath?: unknown;
  gallery?: ReadonlyArray<{ url?: unknown; storagePath?: unknown }>;
}): string[] {
  const ids = new Set<string>();
  const primary = extractMediaIdFromRef(input.imageUrl, input.storagePath);
  if (primary) ids.add(primary);
  for (const img of input.gallery ?? []) {
    const id = extractMediaIdFromRef(img.url, img.storagePath);
    if (id) ids.add(id);
  }
  return Array.from(ids);
}

function mapDiaryQuestionRow(row: Record<string, unknown>) {
  const username = String(row.author_username ?? '');
  return {
    id: String(row.id),
    userId: String(row.user_id ?? ''),
    authorUsername: username,
    authorDisplayName: String(
      row.user_display_name || row.author_display_name || username,
    ),
    authorAvatarUrl: String(row.user_avatar_url || row.author_avatar_url || ''),
    authorAccentInk: sanitizeVisitorAccentInk(row.user_accent_ink),
    question: String(row.question ?? ''),
    answer: String(row.answer ?? ''),
    published: toBool(row.published),
    answeredAt: Number(row.answered_at ?? 0) || 0,
    createdAt: Number(row.created_at ?? 0) || 0,
  };
}

function mapNotificationRow(row: Record<string, unknown>) {
  return {
    id: String(row.id),
    kind: row.kind === 'qa_answered' ? 'qa_answered' : 'comment_reply',
    actorUsername: String(row.actor_username ?? ''),
    actorDisplayName: String(row.actor_display_name ?? ''),
    actorAvatarUrl: String(row.actor_avatar_url ?? ''),
    targetType: String(row.target_type ?? ''),
    targetId: String(row.target_id ?? ''),
    targetSlug: String(row.target_slug ?? ''),
    targetLabel: String(row.target_label ?? ''),
    excerpt: String(row.excerpt ?? ''),
    readAt: Number(row.read_at ?? 0) || 0,
    createdAt: Number(row.created_at ?? 0) || 0,
  };
}

async function createUserNotification(input: {
  userId: string;
  actorUsername: string;
  actorDisplayName: string;
  actorAvatarUrl?: string;
  kind: 'comment_reply' | 'qa_answered';
  targetType: string;
  targetId: string;
  targetSlug?: string;
  targetLabel: string;
  excerpt: string;
}): Promise<void> {
  if (!input.userId) return;
  try {
    const db = await getDb();
    const id = generateId('ntf');
    const now = Date.now();
    await db.execute(
      `INSERT INTO user_notifications
        (id, user_id, actor_username, actor_display_name, actor_avatar_url, kind, target_type, target_id, target_slug, target_label, excerpt, read_at, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 0, $12)`,
      [
        id,
        input.userId,
        input.actorUsername.slice(0, 40),
        input.actorDisplayName.slice(0, 60),
        (input.actorAvatarUrl ?? '').slice(0, 300),
        input.kind,
        input.targetType.slice(0, 30),
        input.targetId.slice(0, 128),
        (input.targetSlug ?? '').slice(0, 128),
        input.targetLabel.slice(0, 140),
        input.excerpt.slice(0, 180),
        now,
      ],
    );
  } catch {
    // Falha auxiliar de notificação não deve interromper a ação principal
  }
}

function extractMediaIdFromRef(
  imageUrl: unknown,
  storagePath?: unknown,
): string | null {
  if (typeof imageUrl === 'string' && imageUrl.startsWith('media://')) {
    const id = imageUrl.slice('media://'.length).trim();
    return isValidId(id) ? id : null;
  }
  if (typeof storagePath === 'string' && storagePath.startsWith('media/')) {
    const id = storagePath.slice('media/'.length).trim();
    return isValidId(id) ? id : null;
  }
  return null;
}

function toBool(value: unknown): boolean {
  return value === true || value === 1 || value === '1';
}

function safeJsonParsePreviewTrack(raw: unknown): SanitizedPreviewTrack | null {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  try {
    return sanitizePreviewTrack(JSON.parse(raw));
  } catch {
    return null;
  }
}

const WEEKLY_LIKES_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

interface ArtworkLikeExtras {
  likeCount?: number;
  weeklyLikeCount?: number;
  likedByMe?: boolean;
}

function mapArtworkRow(
  row: Record<string, unknown>,
  extras?: ArtworkLikeExtras,
) {
  return {
    id: String(row.id),
    title: String(row.title ?? ''),
    alt: String(row.alt ?? ''),
    imageUrl: String(row.image_url ?? ''),
    storagePath: String(row.storage_path ?? ''),
    width: Number(row.width ?? 1200),
    height: Number(row.height ?? 1200),
    variant: sanitizeVariant(row.variant),
    sortOrder: Number(row.sort_order ?? 10),
    published: toBool(row.published),
    featured: toBool(row.featured),
    createdAt: Number(row.created_at ?? 0),
    updatedAt: Number(row.updated_at ?? 0),
    likeCount: extras?.likeCount ?? 0,
    weeklyLikeCount: extras?.weeklyLikeCount ?? 0,
    likedByMe: Boolean(extras?.likedByMe),
  };
}

async function loadArtworkLikeStats(
  db: Awaited<ReturnType<typeof getDb>>,
  visitorUserId?: string,
) {
  const weekCutoff = Date.now() - WEEKLY_LIKES_WINDOW_MS;
  const [totalRows, weeklyRows, myLikeRows] = await Promise.all([
    db.query<{ artwork_id: string; cnt: number }>(
      'SELECT artwork_id, COUNT(*) AS cnt FROM artwork_likes GROUP BY artwork_id',
    ),
    db.query<{ artwork_id: string; cnt: number }>(
      'SELECT artwork_id, COUNT(*) AS cnt FROM artwork_likes WHERE created_at >= $1 GROUP BY artwork_id',
      [weekCutoff],
    ),
    visitorUserId
      ? db.query<{ artwork_id: string }>(
          'SELECT artwork_id FROM artwork_likes WHERE user_id = $1',
          [visitorUserId],
        )
      : Promise.resolve([]),
  ]);

  const totalMap = new Map<string, number>();
  for (const row of totalRows) {
    totalMap.set(String(row.artwork_id), Number(row.cnt ?? 0) || 0);
  }
  const weeklyMap = new Map<string, number>();
  for (const row of weeklyRows) {
    weeklyMap.set(String(row.artwork_id), Number(row.cnt ?? 0) || 0);
  }
  const myLikes = new Set(myLikeRows.map((row) => String(row.artwork_id)));

  return { totalMap, weeklyMap, myLikes };
}

function mapPhotoRow(row: Record<string, unknown>) {
  return {
    id: String(row.id),
    caption: String(row.caption ?? ''),
    location: String(row.location ?? ''),
    date: String(row.date ?? ''),
    alt: String(row.alt ?? ''),
    imageUrl: String(row.image_url ?? ''),
    storagePath: String(row.storage_path ?? ''),
    width: Number(row.width ?? 1200),
    height: Number(row.height ?? 1200),
    variant: sanitizeVariant(row.variant),
    sortOrder: Number(row.sort_order ?? 10),
    published: toBool(row.published),
    createdAt: Number(row.created_at ?? 0),
    updatedAt: Number(row.updated_at ?? 0),
  };
}

function mapRecommendationRow(row: Record<string, unknown>) {
  const category = row.category === 'album' ? 'album' : 'artist';
  return {
    id: String(row.id),
    category,
    album: String(row.album ?? ''),
    artist: String(row.artist ?? ''),
    year: String(row.year ?? ''),
    city: String(row.city ?? ''),
    members: String(row.members ?? ''),
    coverUrl: String(row.cover_url ?? ''),
    storagePath: String(row.storage_path ?? ''),
    rating: Math.max(1, Math.min(5, Math.round(Number(row.rating ?? 5)))),
    note: String(row.note ?? ''),
    listenUrl: String(row.listen_url ?? ''),
    spotifyUrl: String(row.spotify_url ?? ''),
    soundcloudUrl: String(row.soundcloud_url ?? ''),
    instagramUrl: String(row.instagram_url ?? ''),
    bandLinks: safeJsonParseArray<SanitizedLink>(row.band_links_json),
    bandPhotos: safeJsonParseArray<SanitizedMediaPhoto>(row.band_photos_json),
    discography: safeJsonParseArray<SanitizedDiscItem>(row.discography_json),
    previewTrack: safeJsonParsePreviewTrack(row.preview_track_json),
    width: Number(row.width ?? 1200),
    height: Number(row.height ?? 1200),
    variant: sanitizeVariant(row.variant),
    sortOrder: Number(row.sort_order ?? 10),
    published: toBool(row.published),
    featured: toBool(row.featured),
    createdAt: Number(row.created_at ?? 0),
    updatedAt: Number(row.updated_at ?? 0),
  };
}

function parseArtworkBody(body: unknown) {
  if (!body || typeof body !== 'object') {
    return { ok: false as const, error: 'Dados da arte inválidos.' };
  }
  const rec = body as Record<string, unknown>;
  const imageUrl = validateImageUrl(rec.imageUrl);
  if (!imageUrl) {
    return { ok: false as const, error: 'Imagem inválida ou ausente.' };
  }
  const title = clampString(rec.title, SERVER_LIMITS.title);
  const alt = clampString(rec.alt, SERVER_LIMITS.alt) || title || 'Arte do mural';
  return {
    ok: true as const,
    data: {
      title,
      alt,
      imageUrl,
      storagePath: clampString(rec.storagePath, SERVER_LIMITS.storagePath),
      width: clampDimension(rec.width),
      height: clampDimension(rec.height),
      variant: sanitizeVariant(rec.variant),
      sortOrder: clampSortOrder(rec.sortOrder),
      published: Boolean(rec.published),
      featured: Boolean(rec.featured),
    },
  };
}

function parsePhotoBody(body: unknown) {
  if (!body || typeof body !== 'object') {
    return { ok: false as const, error: 'Dados da foto inválidos.' };
  }
  const rec = body as Record<string, unknown>;
  const imageUrl = validateImageUrl(rec.imageUrl);
  if (!imageUrl) {
    return { ok: false as const, error: 'Imagem inválida ou ausente.' };
  }
  const caption = clampString(rec.caption, SERVER_LIMITS.caption);
  const alt =
    clampString(rec.alt, SERVER_LIMITS.alt) || caption || 'Fotografia da galeria';
  return {
    ok: true as const,
    data: {
      caption,
      location: clampString(rec.location, SERVER_LIMITS.location),
      date: clampString(rec.date, SERVER_LIMITS.date),
      alt,
      imageUrl,
      storagePath: clampString(rec.storagePath, SERVER_LIMITS.storagePath),
      width: clampDimension(rec.width),
      height: clampDimension(rec.height),
      variant: sanitizeVariant(rec.variant),
      sortOrder: clampSortOrder(rec.sortOrder),
      published: Boolean(rec.published),
    },
  };
}

function parseRecommendationBody(body: unknown) {
  if (!body || typeof body !== 'object') {
    return { ok: false as const, error: 'Dados da recomendação inválidos.' };
  }
  const rec = body as Record<string, unknown>;
  const category = rec.category === 'album' ? 'album' : 'artist';
  const artist = clampString(rec.artist, SERVER_LIMITS.artist);
  if (!artist) {
    return { ok: false as const, error: 'Informe o nome da banda ou artista.' };
  }
  const rawAlbum = clampString(rec.album, SERVER_LIMITS.album);
  if (category === 'album' && !rawAlbum) {
    return { ok: false as const, error: 'Informe o nome do álbum.' };
  }
  const album = rawAlbum || artist;
  const coverUrl = validateImageUrl(rec.coverUrl);
  if (!coverUrl) {
    return { ok: false as const, error: 'Capa inválida ou ausente.' };
  }

  const listenUrl = validateOptionalHttpsUrl(rec.listenUrl);
  const spotifyUrl = validateOptionalHttpsUrl(rec.spotifyUrl);
  const soundcloudUrl = validateOptionalHttpsUrl(rec.soundcloudUrl);
  const instagramUrl = validateOptionalHttpsUrl(rec.instagramUrl);
  if (
    listenUrl === null ||
    spotifyUrl === null ||
    soundcloudUrl === null ||
    instagramUrl === null
  ) {
    return {
      ok: false as const,
      error: 'Todos os links externos precisam começar com https://.',
    };
  }

  const ratingNum = typeof rec.rating === 'number' ? rec.rating : Number(rec.rating);
  const rating = Math.max(
    1,
    Math.min(5, Math.round(Number.isFinite(ratingNum) ? ratingNum : 5)),
  );

  return {
    ok: true as const,
    data: {
      category,
      album,
      artist,
      year: clampString(rec.year, SERVER_LIMITS.year),
      city: clampString(rec.city, SERVER_LIMITS.city),
      members: clampString(rec.members, SERVER_LIMITS.members),
      coverUrl,
      storagePath: clampString(rec.storagePath, SERVER_LIMITS.storagePath),
      rating,
      note: clampString(rec.note, SERVER_LIMITS.note),
      listenUrl,
      spotifyUrl,
      soundcloudUrl,
      instagramUrl,
      bandLinks: sanitizeLinkList(rec.bandLinks),
      bandPhotos: sanitizeMediaList(rec.bandPhotos),
      discography: sanitizeDiscographyList(rec.discography),
      previewTrack: sanitizePreviewTrack(rec.previewTrack),
      width: clampDimension(rec.width),
      height: clampDimension(rec.height),
      variant: sanitizeVariant(rec.variant),
      sortOrder: clampSortOrder(rec.sortOrder),
      published: Boolean(rec.published),
      featured: Boolean(rec.featured),
    },
  };
}

function sendServerError(
  res: Response,
  tag: string,
  fallbackMessage: string,
  error: unknown,
): void {
  if (error instanceof DatabaseConfigError) {
    console.error(`[${tag}] ${error.code}: ${error.message}`);
    res.status(503).json({ error: error.message });
    return;
  }
  console.error(
    `[${tag}]`,
    error instanceof Error ? error.message : 'Unexpected server error',
  );
  res.status(500).json({ error: fallbackMessage });
}

export function createApiRouter(): Router {
  const router = express.Router();

  // Cabeçalhos de segurança em todas as respostas da API (inclui Serverless na Vercel)
  router.use((_req, res, next) => {
    res.setHeader(
      'Strict-Transport-Security',
      'max-age=63072000; includeSubDomains; preload',
    );
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader(
      'Permissions-Policy',
      'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
    );
    next();
  });

  // Trava Same-Origin para requisições mutáveis enviadas por navegadores
  const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
  router.use((req, res, next) => {
    if (!MUTATING_METHODS.has(req.method.toUpperCase())) {
      next();
      return;
    }
    const originHeader = req.headers.origin;
    if (!originHeader || typeof originHeader !== 'string') {
      next();
      return;
    }
    try {
      const originHost = new URL(originHeader).host.toLowerCase();
      const allowedHosts = new Set<string>();
      const rawHost = req.headers.host;
      if (typeof rawHost === 'string' && rawHost.trim()) {
        allowedHosts.add(rawHost.trim().toLowerCase());
      }
      const rawForwardedHost = req.headers['x-forwarded-host'];
      if (typeof rawForwardedHost === 'string' && rawForwardedHost.trim()) {
        const firstForwarded = rawForwardedHost.split(',')[0]?.trim().toLowerCase();
        if (firstForwarded) allowedHosts.add(firstForwarded);
      }
      if (allowedHosts.size > 0 && !allowedHosts.has(originHost)) {
        res.status(403).json({ error: 'Origem da requisição não autorizada.' });
        return;
      }
    } catch {
      res.status(403).json({ error: 'Cabeçalho Origin inválido.' });
      return;
    }
    next();
  });

  router.use(express.json({ limit: '2mb' }));
  router.use((req, _res, next) => {
    if (typeof req.body === 'string' && req.body.trim().startsWith('{')) {
      try {
        req.body = JSON.parse(req.body);
      } catch {
        // Mantém body original se não for JSON válido
      }
    }
    next();
  });

  const setPublicListCache = (req: express.Request, res: Response) => {
    if (req.query.fresh === '1') {
      res.setHeader('Cache-Control', 'no-store');
    } else {
      res.setHeader(
        'Cache-Control',
        'public, max-age=10, s-maxage=30, stale-while-revalidate=180',
      );
    }
  };

  const mapArtistProfileRow = (row: Record<string, unknown> | null) => ({
    displayName: typeof row?.display_name === 'string' ? row.display_name : '',
    role: typeof row?.role === 'string' ? row.role : '',
    city: typeof row?.city === 'string' ? row.city : '',
    bio: typeof row?.bio === 'string' ? row.bio : '',
    avatarUrl: typeof row?.avatar_url === 'string' ? row.avatar_url : '',
    avatarStoragePath:
      typeof row?.avatar_storage_path === 'string'
        ? row.avatar_storage_path
        : '',
    avatarWidth: Number(row?.avatar_width ?? 0) || 0,
    avatarHeight: Number(row?.avatar_height ?? 0) || 0,
    contactEmail:
      typeof row?.contact_email === 'string' ? row.contact_email : '',
    instagramUrl:
      typeof row?.instagram_url === 'string' ? row.instagram_url : '',
    links: safeJsonParseArray<SanitizedLink>(row?.links_json),
    updatedAt: Number(row?.updated_at ?? 0) || 0,
  });

  const validateOptionalEmail = (raw: unknown): string | null => {
    if (raw === undefined || raw === null) return '';
    if (typeof raw !== 'string') return null;
    const trimmed = raw.trim();
    if (!trimmed) return '';
    if (trimmed.length > 160) return null;
    if (!/^[^\s@<>]{1,64}@[^\s@<>]{1,190}\.[^\s@<>]{2,24}$/.test(trimmed)) {
      return null;
    }
    return trimmed;
  };

  // ===========================================================================
  // Bootstrap público (1 única requisição paralela para artes, fotos, recomendações, escuta e sobre)
  // ===========================================================================
  router.get('/bootstrap', async (req, res) => {
    try {
      const db = await getDb();
      const visitorSession = await resolveVisitorSession(req);
      const [
        artworkRows,
        artworkLikes,
        photoRows,
        recRows,
        listeningRow,
        aboutRow,
        commentCountRows,
        authorUsername,
        latestDiaryRow,
      ] = await Promise.all([
        db.query(
          'SELECT * FROM artworks WHERE published = 1 ORDER BY sort_order ASC, created_at ASC',
        ),
        loadArtworkLikeStats(db, visitorSession?.user.id),
        db.query(
          'SELECT * FROM photos WHERE published = 1 ORDER BY sort_order ASC, created_at ASC',
        ),
        db.query(
          'SELECT * FROM recommendations WHERE published = 1 ORDER BY sort_order ASC, created_at ASC',
        ),
        db.queryOne<{ listenbrainz_username: string }>(
          'SELECT listenbrainz_username FROM fr0ggy_site_settings WHERE id = $1',
          ['listening'],
        ),
        db.queryOne(
          'SELECT * FROM fr0ggy_artist_profile WHERE id = $1',
          ['main'],
        ),
        db.query<{ target_type: string; target_id: string; cnt: number }>(
          `SELECT target_type, target_id, COUNT(*) AS cnt
           FROM item_comments
           WHERE published = 1
           GROUP BY target_type, target_id`,
        ),
        getSiteAuthorUsername(),
        db.queryOne<{ latest: number | null }>(
          'SELECT MAX(created_at) AS latest FROM blog_posts WHERE published = 1',
        ),
      ]);

      const commentCounts: {
        artwork: Record<string, number>;
        recommendation: Record<string, number>;
        blog: Record<string, number>;
      } = { artwork: {}, recommendation: {}, blog: {} };

      for (const row of commentCountRows) {
        const count = Number(row.cnt ?? 0);
        if (!Number.isFinite(count) || count <= 0) continue;
        if (row.target_type === 'artwork') {
          commentCounts.artwork[String(row.target_id)] = count;
        } else if (row.target_type === 'recommendation') {
          commentCounts.recommendation[String(row.target_id)] = count;
        } else if (row.target_type === 'blog') {
          commentCounts.blog[String(row.target_id)] = count;
        }
      }

      if (visitorSession) {
        res.setHeader('Cache-Control', 'private, no-store');
      } else {
        setPublicListCache(req, res);
      }
      res.json({
        artworks: artworkRows.map((row) => {
          const id = String(row.id);
          return mapArtworkRow(row, {
            likeCount: artworkLikes.totalMap.get(id) ?? 0,
            weeklyLikeCount: artworkLikes.weeklyMap.get(id) ?? 0,
            likedByMe: artworkLikes.myLikes.has(id),
          });
        }),
        photos: photoRows.map(mapPhotoRow),
        recommendations: recRows.map(mapRecommendationRow),
        listening: {
          listenbrainzUsername: listeningRow?.listenbrainz_username ?? '',
        },
        about: mapArtistProfileRow(aboutRow),
        commentCounts,
        authorUsername,
        latestDiaryPublishedAt: Number(latestDiaryRow?.latest ?? 0) || 0,
      });
    } catch (error) {
      sendServerError(
        res,
        'api/bootstrap',
        'Erro ao carregar dados do portfólio.',
        error,
      );
    }
  });

  // ===========================================================================
  // Autenticação administrativa (scrypt + 2FA TOTP + sessões Bearer no SQL)
  // ===========================================================================
  router.get('/auth/status', async (req, res) => {
    try {
      const status = await getAuthStatus();
      const token = extractBearerToken(req);
      const session = await verifySessionToken(token);
      res.setHeader('Cache-Control', 'no-store');
      res.json({
        configured: status.configured,
        mode: status.mode,
        authenticated: Boolean(session),
        username: session?.username ?? null,
      });
    } catch (error) {
      sendServerError(
        res,
        'api/auth/status',
        'Erro ao consultar status de autenticação.',
        error,
      );
    }
  });

  router.post('/auth/setup', async (req, res) => {
    try {
      const limit = await checkAuthRateLimit(req);
      if (!limit.allowed) {
        res.setHeader('Retry-After', String(limit.retryAfterSeconds));
        res.status(429).json({
          error: 'Muitas tentativas seguidas. Aguarde alguns minutos e tente novamente.',
        });
        return;
      }

      const body = (req.body ?? {}) as Record<string, unknown>;
      const username = typeof body.username === 'string' ? body.username : 'admin';
      const password = typeof body.password === 'string' ? body.password : '';

      const result = await claimInitialAdminPassword(username, password);
      if (!result.ok) {
        await recordAuthFailure(req);
        res.status(result.status).json({ error: result.error });
        return;
      }

      await clearAuthRateLimit(req);
      const session = await createAdminSession(result.username, req);
      await recordSecurityEvent(
        'login_success',
        summarizeDeviceFromRequest(req),
        'Configuração inicial da conta admin',
      );
      res.setHeader('Cache-Control', 'no-store');
      res.status(201).json({
        token: session.token,
        username: session.username,
        expiresAt: session.expiresAt,
      });
    } catch (error) {
      sendServerError(
        res,
        'api/auth/setup',
        'Erro ao configurar senha de administrador.',
        error,
      );
    }
  });

  router.post('/auth/login', async (req, res) => {
    try {
      const limit = await checkAuthRateLimit(req);
      if (!limit.allowed) {
        res.setHeader('Retry-After', String(limit.retryAfterSeconds));
        res.status(429).json({
          error: 'Muitas tentativas de login. Aguarde alguns minutos e tente novamente.',
        });
        return;
      }

      const body = (req.body ?? {}) as Record<string, unknown>;
      const username = typeof body.username === 'string' ? body.username : undefined;
      const password = typeof body.password === 'string' ? body.password : '';
      const device = summarizeDeviceFromRequest(req);

      const verified = await verifyAdminCredentials(username, password);
      if (!verified.ok) {
        await recordAuthFailure(req);
        await recordSecurityEvent('login_failed', device, 'Usuário ou senha inválidos');
        res.status(401).json({ error: verified.error });
        return;
      }

      const mfaEnabled = await isMfaEnabled();
      if (mfaEnabled) {
        const challenge = await createMfaChallenge(verified.username);
        res.setHeader('Cache-Control', 'no-store');
        res.json({
          mfaRequired: true,
          challengeToken: challenge.challengeToken,
          expiresAt: challenge.expiresAt,
        });
        return;
      }

      await clearAuthRateLimit(req);
      const session = await createAdminSession(verified.username, req);
      await recordSecurityEvent('login_success', device, 'Login com usuário e senha');
      res.setHeader('Cache-Control', 'no-store');
      res.json({
        mfaRequired: false,
        token: session.token,
        username: session.username,
        expiresAt: session.expiresAt,
      });
    } catch (error) {
      sendServerError(
        res,
        'api/auth/login',
        'Erro ao autenticar administrador.',
        error,
      );
    }
  });

  router.post('/auth/verify-2fa', async (req, res) => {
    try {
      const limit = await checkAuthRateLimit(req);
      if (!limit.allowed) {
        res.setHeader('Retry-After', String(limit.retryAfterSeconds));
        res.status(429).json({
          error: 'Muitas tentativas seguidas. Aguarde alguns minutos e tente novamente.',
        });
        return;
      }

      const body = (req.body ?? {}) as Record<string, unknown>;
      const challengeToken =
        typeof body.challengeToken === 'string' ? body.challengeToken.trim() : '';
      const code = typeof body.code === 'string' ? body.code.trim() : '';
      const device = summarizeDeviceFromRequest(req);

      const verified = await verifyMfaChallengeAndCode(challengeToken, code);
      if (!verified.ok) {
        await recordAuthFailure(req);
        await recordSecurityEvent('mfa_failed', device, 'Código 2FA incorreto');
        res.status(401).json({
          error: verified.error,
          expired: Boolean(verified.expired),
        });
        return;
      }

      await clearAuthRateLimit(req);
      const session = await createAdminSession(verified.username, req);
      await recordSecurityEvent(
        verified.usedRecoveryCode ? 'mfa_recovery_used' : 'login_success',
        device,
        verified.usedRecoveryCode
          ? `Login via código de recuperação (${verified.recoveryCodesRemaining ?? 0} restantes)`
          : 'Login confirmado com 2FA',
      );

      res.setHeader('Cache-Control', 'no-store');
      res.json({
        token: session.token,
        username: session.username,
        expiresAt: session.expiresAt,
        usedRecoveryCode: verified.usedRecoveryCode,
        recoveryCodesRemaining: verified.recoveryCodesRemaining,
      });
    } catch (error) {
      sendServerError(
        res,
        'api/auth/verify-2fa',
        'Erro ao validar código de verificação.',
        error,
      );
    }
  });

  router.post('/auth/logout', async (req, res) => {
    try {
      const token = extractBearerToken(req);
      const existing = await verifySessionToken(token);
      await revokeSessionToken(token);
      if (existing) {
        await recordSecurityEvent(
          'logout',
          summarizeDeviceFromRequest(req),
          'Sessão encerrada manualmente',
        );
      }
      res.setHeader('Cache-Control', 'no-store');
      res.json({ ok: true });
    } catch (error) {
      sendServerError(res, 'api/auth/logout', 'Erro ao encerrar sessão.', error);
    }
  });

  // ===========================================================================
  // ListenBrainz (público usa perfil salvo no banco/env; ?user= exige admin)
  // ===========================================================================
  router.get('/listenbrainz/recent', async (req, res) => {
    try {
      const rawUser = req.query.user;
      const queryUsername =
        typeof rawUser === 'string'
          ? rawUser.trim()
          : Array.isArray(rawUser) && typeof rawUser[0] === 'string'
            ? rawUser[0].trim()
            : '';

      let targetUsername: string | undefined;
      let isAdminPreview = false;

      if (queryUsername) {
        const session = await verifySessionToken(extractBearerToken(req));
        if (session) {
          targetUsername = queryUsername;
          isAdminPreview = true;
        }
      }

      if (!isAdminPreview) {
        const db = await getDb();
        const row = await db.queryOne<{ listenbrainz_username: string }>(
          'SELECT listenbrainz_username FROM fr0ggy_site_settings WHERE id = $1',
          ['listening'],
        );
        targetUsername = row?.listenbrainz_username?.trim() || undefined;
      }

      const result = await fetchLatestListenBrainzTrack(targetUsername);
      res.setHeader(
        'Cache-Control',
        !isAdminPreview && result.status === 200 && result.body.configured
          ? 'public, max-age=25, stale-while-revalidate=60'
          : 'no-store',
      );
      res.status(result.status).json(result.body);
    } catch (error) {
      sendServerError(
        res,
        'api/listenbrainz/recent',
        'Erro ao consultar faixa recente do ListenBrainz.',
        error,
      );
    }
  });

  // ===========================================================================
  // Configurações públicas de escuta
  // ===========================================================================
  router.get('/settings/listening', async (req, res) => {
    try {
      const db = await getDb();
      const row = await db.queryOne<{ listenbrainz_username: string }>(
        'SELECT listenbrainz_username FROM fr0ggy_site_settings WHERE id = $1',
        ['listening'],
      );
      setPublicListCache(req, res);
      res.json({
        listenbrainzUsername: row?.listenbrainz_username ?? '',
      });
    } catch {
      res.status(500).json({ error: 'Erro ao carregar configurações de escuta.' });
    }
  });

  router.put('/settings/listening', requireAdminAuth, async (req, res) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const normalized = validateListenBrainzUsername(body.listenbrainzUsername);
      if (normalized === null) {
        res.status(400).json({
          error:
            'Usuário inválido. Use apenas letras, números, ponto, traço ou sublinhado.',
        });
        return;
      }
      const db = await getDb();
      const now = Date.now();
      await db.execute(
        `INSERT INTO fr0ggy_site_settings (id, listenbrainz_username, updated_at)
         VALUES ($1, $2, $3)
         ON CONFLICT (id) DO UPDATE SET
           listenbrainz_username = EXCLUDED.listenbrainz_username,
           updated_at = EXCLUDED.updated_at`,
        ['listening', normalized, now],
      );
      res.json({ listenbrainzUsername: normalized });
    } catch {
      res.status(500).json({ error: 'Erro ao salvar configurações de escuta.' });
    }
  });

  // ===========================================================================
  // Perfil "Sobre o artista" (leitura pública + edição autenticada pelo admin)
  // ===========================================================================
  router.get('/settings/about', async (req, res) => {
    try {
      const db = await getDb();
      const row = await db.queryOne(
        'SELECT * FROM fr0ggy_artist_profile WHERE id = $1',
        ['main'],
      );
      setPublicListCache(req, res);
      res.json(mapArtistProfileRow(row));
    } catch (error) {
      sendServerError(
        res,
        'api/settings/about',
        'Erro ao carregar informações do artista.',
        error,
      );
    }
  });

  router.put('/settings/about', requireAdminAuth, async (req, res) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const displayName = clampString(body.displayName, 80);
      const role = clampString(body.role, 120);
      const city = clampString(body.city, 100);
      const bio = clampString(body.bio, 2000);
      const contactEmail = validateOptionalEmail(body.contactEmail);
      if (contactEmail === null) {
        res.status(400).json({
          error: 'Informe um endereço de e-mail válido ou deixe o campo em branco.',
        });
        return;
      }

      const instagramUrl = validateOptionalHttpsUrl(body.instagramUrl);
      if (instagramUrl === null) {
        res.status(400).json({
          error: 'O link do Instagram precisa começar com https://.',
        });
        return;
      }

      const rawAvatarUrl =
        typeof body.avatarUrl === 'string' ? body.avatarUrl.trim() : '';
      let avatarUrl = '';
      if (rawAvatarUrl) {
        const validatedAvatar = validateImageUrl(rawAvatarUrl);
        if (!validatedAvatar) {
          res.status(400).json({ error: 'URL da foto do artista inválida.' });
          return;
        }
        avatarUrl = validatedAvatar;
      }

      const avatarStoragePath = avatarUrl
        ? clampString(body.avatarStoragePath, SERVER_LIMITS.storagePath)
        : '';
      const avatarWidth = avatarUrl ? clampDimension(body.avatarWidth) : 0;
      const avatarHeight = avatarUrl ? clampDimension(body.avatarHeight) : 0;

      const links = sanitizeLinkList(body.links);
      if (links === null) {
        res.status(400).json({
          error: 'Links extras inválidos. Use endereços começando com https://.',
        });
        return;
      }

      const db = await getDb();
      const now = Date.now();
      await db.execute(
        `INSERT INTO fr0ggy_artist_profile (
           id, display_name, role, city, bio,
           avatar_url, avatar_storage_path, avatar_width, avatar_height,
           contact_email, instagram_url, links_json, updated_at
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
         ON CONFLICT (id) DO UPDATE SET
           display_name = EXCLUDED.display_name,
           role = EXCLUDED.role,
           city = EXCLUDED.city,
           bio = EXCLUDED.bio,
           avatar_url = EXCLUDED.avatar_url,
           avatar_storage_path = EXCLUDED.avatar_storage_path,
           avatar_width = EXCLUDED.avatar_width,
           avatar_height = EXCLUDED.avatar_height,
           contact_email = EXCLUDED.contact_email,
           instagram_url = EXCLUDED.instagram_url,
           links_json = EXCLUDED.links_json,
           updated_at = EXCLUDED.updated_at`,
        [
          'main',
          displayName,
          role,
          city,
          bio,
          avatarUrl,
          avatarStoragePath,
          avatarWidth,
          avatarHeight,
          contactEmail,
          instagramUrl,
          JSON.stringify(links),
          now,
        ],
      );

      res.json({
        displayName,
        role,
        city,
        bio,
        avatarUrl,
        avatarStoragePath,
        avatarWidth,
        avatarHeight,
        contactEmail,
        instagramUrl,
        links,
        updatedAt: now,
      });
    } catch (error) {
      sendServerError(
        res,
        'api/settings/about',
        'Erro ao salvar informações do artista.',
        error,
      );
    }
  });

  // ===========================================================================
  // Mídia (upload / resolução segura / publicação / remoção)
  // ===========================================================================
  router.get('/media/:id/file', async (req, res) => {
    try {
      const id = req.params.id;
      if (!isValidId(id)) {
        res.status(400).end();
        return;
      }
      const db = await getDb();
      const row = await db.queryOne<{
        data_url: string;
        mime_type: string;
        published: number;
        updated_at: number;
      }>(
        'SELECT data_url, mime_type, published, updated_at FROM media_assets WHERE id = $1',
        [id],
      );
      if (!row) {
        res.status(404).end();
        return;
      }
      const isPublished = toBool(row.published);
      if (!isPublished) {
        const session = await verifySessionToken(extractBearerToken(req));
        if (!session) {
          res.status(404).end();
          return;
        }
      }

      const etag = `"med-${id}-${Number(row.updated_at ?? 0)}"`;
      if (isPublished && req.headers['if-none-match'] === etag) {
        res.setHeader(
          'Cache-Control',
          'public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800',
        );
        res.setHeader('ETag', etag);
        res.status(304).end();
        return;
      }

      const commaIdx = row.data_url.indexOf(',');
      if (commaIdx < 0) {
        res.status(500).end();
        return;
      }
      const binary = Buffer.from(row.data_url.slice(commaIdx + 1), 'base64');
      const allowedMime =
        row.mime_type === 'image/png' ||
        row.mime_type === 'image/jpeg' ||
        row.mime_type === 'image/webp'
          ? row.mime_type
          : 'application/octet-stream';

      res.setHeader('Content-Type', allowedMime);
      res.setHeader('Content-Length', String(binary.length));
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('ETag', etag);
      res.setHeader(
        'Cache-Control',
        isPublished
          ? 'public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800'
          : 'private, no-store',
      );
      res.status(200).send(binary);
    } catch {
      res.status(500).end();
    }
  });

  router.get('/media/:id', async (req, res) => {
    try {
      const id = req.params.id;
      if (!isValidId(id)) {
        res.status(400).json({ error: 'ID de mídia inválido.' });
        return;
      }
      const db = await getDb();
      const row = await db.queryOne<{
        data_url: string;
        mime_type: string;
        width: number;
        height: number;
        published: number;
      }>(
        'SELECT data_url, mime_type, width, height, published FROM media_assets WHERE id = $1',
        [id],
      );
      if (!row) {
        res.status(404).json({ error: 'Mídia não encontrada.' });
        return;
      }
      if (!toBool(row.published)) {
        const session = await verifySessionToken(extractBearerToken(req));
        if (!session) {
          res.status(404).json({ error: 'Mídia não encontrada.' });
          return;
        }
      }
      res.setHeader(
        'Cache-Control',
        toBool(row.published)
          ? 'public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800'
          : 'no-store',
      );
      res.json({
        id,
        dataUrl: row.data_url,
        mimeType: row.mime_type,
        width: Number(row.width),
        height: Number(row.height),
      });
    } catch {
      res.status(500).json({ error: 'Erro ao carregar mídia.' });
    }
  });

  router.post('/media', requireAdminAuth, async (req, res) => {
    try {
      const parsed = validateMediaUploadPayload(req.body);
      if (!parsed.ok) {
        res.status(400).json({ error: parsed.error });
        return;
      }
      const db = await getDb();
      const id = generateId('med');
      const now = Date.now();
      await db.execute(
        `INSERT INTO media_assets (id, data_url, mime_type, width, height, published, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [
          id,
          parsed.dataUrl,
          parsed.mimeType,
          parsed.width,
          parsed.height,
          parsed.published ? 1 : 0,
          now,
          now,
        ],
      );
      res.status(201).json({
        id,
        url: `media://${id}`,
        storagePath: `media/${id}`,
        width: parsed.width,
        height: parsed.height,
      });
    } catch {
      res.status(500).json({ error: 'Erro ao salvar imagem no banco de dados.' });
    }
  });

  router.patch('/media/:id', requireAdminAuth, async (req, res) => {
    try {
      const id = req.params.id;
      if (!isValidId(id)) {
        res.status(400).json({ error: 'ID de mídia inválido.' });
        return;
      }
      const body = (req.body ?? {}) as Record<string, unknown>;
      const published = Boolean(body.published);
      const db = await getDb();
      await db.execute(
        'UPDATE media_assets SET published = $1, updated_at = $2 WHERE id = $3',
        [published ? 1 : 0, Date.now(), id],
      );
      res.json({ ok: true });
    } catch {
      res.status(500).json({ error: 'Erro ao atualizar visibilidade da mídia.' });
    }
  });

  router.delete('/media/:id', requireAdminAuth, async (req, res) => {
    try {
      const id = req.params.id;
      if (!isValidId(id)) {
        res.status(400).json({ error: 'ID de mídia inválido.' });
        return;
      }
      const db = await getDb();
      await db.execute('DELETE FROM media_assets WHERE id = $1', [id]);
      res.json({ ok: true });
    } catch {
      res.status(500).json({ error: 'Erro ao remover mídia.' });
    }
  });

  // ===========================================================================
  // Artes (público + admin CRUD)
  // ===========================================================================
  router.get('/artworks', async (req, res) => {
    try {
      const db = await getDb();
      const visitorSession = await resolveVisitorSession(req);
      const [rows, likes] = await Promise.all([
        db.query(
          'SELECT * FROM artworks WHERE published = 1 ORDER BY sort_order ASC, created_at ASC',
        ),
        loadArtworkLikeStats(db, visitorSession?.user.id),
      ]);
      if (visitorSession) {
        res.setHeader('Cache-Control', 'private, no-store');
      } else {
        setPublicListCache(req, res);
      }
      res.json({
        items: rows.map((row) => {
          const id = String(row.id);
          return mapArtworkRow(row, {
            likeCount: likes.totalMap.get(id) ?? 0,
            weeklyLikeCount: likes.weeklyMap.get(id) ?? 0,
            likedByMe: likes.myLikes.has(id),
          });
        }),
      });
    } catch {
      res.status(500).json({ error: 'Erro ao carregar artes.' });
    }
  });

  router.post('/artworks/:id/like', async (req, res) => {
    try {
      const artworkId = String(req.params.id ?? '').trim();
      if (!isValidId(artworkId)) {
        res.status(400).json({ error: 'ID de arte inválido.' });
        return;
      }

      const session = await resolveVisitorSession(req);
      if (!session) {
        res.status(401).json({
          error: 'Entre ou crie uma conta rápida para curtir as artes do mural.',
          authRequired: true,
        });
        return;
      }

      const rate = await checkVisitorLikeRateLimit(req, session.user.id);
      if (!rate.allowed) {
        res.setHeader('Retry-After', String(rate.retryAfterSeconds));
        res.status(429).json({
          error: 'Muitas ações seguidas. Aguarde um instante e tente novamente.',
        });
        return;
      }

      const db = await getDb();
      const artwork = await db.queryOne<{ id: string }>(
        'SELECT id FROM artworks WHERE id = $1 AND published = 1',
        [artworkId],
      );
      if (!artwork) {
        res.status(404).json({ error: 'Arte não encontrada.' });
        return;
      }

      const existing = await db.queryOne<{ artwork_id: string }>(
        'SELECT artwork_id FROM artwork_likes WHERE artwork_id = $1 AND user_id = $2',
        [artworkId, session.user.id],
      );

      let liked = false;
      if (existing) {
        await db.execute(
          'DELETE FROM artwork_likes WHERE artwork_id = $1 AND user_id = $2',
          [artworkId, session.user.id],
        );
        liked = false;
      } else {
        await db.execute(
          'INSERT INTO artwork_likes (artwork_id, user_id, created_at) VALUES ($1, $2, $3)',
          [artworkId, session.user.id, Date.now()],
        );
        liked = true;
      }

      const weekCutoff = Date.now() - WEEKLY_LIKES_WINDOW_MS;
      const [totalRow, weeklyRow] = await Promise.all([
        db.queryOne<{ cnt: number }>(
          'SELECT COUNT(*) AS cnt FROM artwork_likes WHERE artwork_id = $1',
          [artworkId],
        ),
        db.queryOne<{ cnt: number }>(
          'SELECT COUNT(*) AS cnt FROM artwork_likes WHERE artwork_id = $1 AND created_at >= $2',
          [artworkId, weekCutoff],
        ),
      ]);

      res.setHeader('Cache-Control', 'no-store');
      res.json({
        liked,
        likeCount: Number(totalRow?.cnt ?? 0) || 0,
        weeklyLikeCount: Number(weeklyRow?.cnt ?? 0) || 0,
      });
    } catch (error) {
      sendServerError(
        res,
        'api/artworks/like',
        'Não foi possível atualizar sua curtida agora.',
        error,
      );
    }
  });

  router.get('/admin/artworks', requireAdminAuth, async (_req, res) => {
    try {
      const db = await getDb();
      const [rows, likes] = await Promise.all([
        db.query('SELECT * FROM artworks ORDER BY sort_order ASC, created_at ASC'),
        loadArtworkLikeStats(db),
      ]);
      res.setHeader('Cache-Control', 'no-store');
      res.json({
        items: rows.map((row) => {
          const id = String(row.id);
          return mapArtworkRow(row, {
            likeCount: likes.totalMap.get(id) ?? 0,
            weeklyLikeCount: likes.weeklyMap.get(id) ?? 0,
          });
        }),
      });
    } catch {
      res.status(500).json({ error: 'Erro ao carregar artes no painel.' });
    }
  });

  router.post('/artworks', requireAdminAuth, async (req, res) => {
    try {
      const parsed = parseArtworkBody(req.body);
      if (!parsed.ok) {
        res.status(400).json({ error: parsed.error });
        return;
      }
      const db = await getDb();
      const id = generateId('art');
      const now = Date.now();
      const d = parsed.data;
      await db.execute(
        `INSERT INTO artworks
          (id, title, alt, image_url, storage_path, width, height, variant, sort_order, published, featured, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
        [
          id,
          d.title,
          d.alt,
          d.imageUrl,
          d.storagePath,
          d.width,
          d.height,
          d.variant,
          d.sortOrder,
          d.published ? 1 : 0,
          d.featured ? 1 : 0,
          now,
          now,
        ],
      );
      res.status(201).json({ id });
    } catch {
      res.status(500).json({ error: 'Erro ao salvar arte no banco de dados.' });
    }
  });

  router.put('/artworks/:id', requireAdminAuth, async (req, res) => {
    try {
      const id = req.params.id;
      if (!isValidId(id)) {
        res.status(400).json({ error: 'ID inválido.' });
        return;
      }
      const parsed = parseArtworkBody(req.body);
      if (!parsed.ok) {
        res.status(400).json({ error: parsed.error });
        return;
      }
      const db = await getDb();
      const d = parsed.data;
      const result = await db.execute(
        `UPDATE artworks
         SET title = $1, alt = $2, image_url = $3, storage_path = $4,
             width = $5, height = $6, variant = $7, sort_order = $8,
             published = $9, featured = $10, updated_at = $11
         WHERE id = $12`,
        [
          d.title,
          d.alt,
          d.imageUrl,
          d.storagePath,
          d.width,
          d.height,
          d.variant,
          d.sortOrder,
          d.published ? 1 : 0,
          d.featured ? 1 : 0,
          Date.now(),
          id,
        ],
      );
      if (result.changes === 0) {
        res.status(404).json({ error: 'Arte não encontrada.' });
        return;
      }
      res.json({ ok: true });
    } catch {
      res.status(500).json({ error: 'Erro ao atualizar arte.' });
    }
  });

  router.patch('/artworks/:id', requireAdminAuth, async (req, res) => {
    try {
      const id = req.params.id;
      if (!isValidId(id)) {
        res.status(400).json({ error: 'ID inválido.' });
        return;
      }
      const body = (req.body ?? {}) as Record<string, unknown>;
      const updates: string[] = [];
      const values: Array<string | number> = [];

      if (typeof body.published === 'boolean') {
        values.push(body.published ? 1 : 0);
        updates.push(`published = $${values.length}`);
      }
      if (typeof body.featured === 'boolean') {
        values.push(body.featured ? 1 : 0);
        updates.push(`featured = $${values.length}`);
      }
      if (updates.length === 0) {
        res.status(400).json({ error: 'Nenhum campo válido para atualizar.' });
        return;
      }

      values.push(Date.now());
      updates.push(`updated_at = $${values.length}`);
      values.push(id);

      const db = await getDb();
      const result = await db.execute(
        `UPDATE artworks SET ${updates.join(', ')} WHERE id = $${values.length}`,
        values,
      );
      if (result.changes === 0) {
        res.status(404).json({ error: 'Arte não encontrada.' });
        return;
      }
      res.json({ ok: true });
    } catch {
      res.status(500).json({ error: 'Erro ao atualizar dados da arte.' });
    }
  });

  router.post('/artworks/reorder', requireAdminAuth, async (req, res) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const order = Array.isArray(body.order) ? body.order : [];
      const db = await getDb();
      const now = Date.now();
      await db.transaction(async (tx) => {
        for (const entry of order) {
          if (!entry || typeof entry !== 'object') continue;
          const rec = entry as Record<string, unknown>;
          if (!isValidId(rec.id)) continue;
          const sortOrder = clampSortOrder(rec.sortOrder);
          await tx.execute(
            'UPDATE artworks SET sort_order = $1, updated_at = $2 WHERE id = $3',
            [sortOrder, now, rec.id],
          );
        }
      });
      res.json({ ok: true });
    } catch {
      res.status(500).json({ error: 'Erro ao reordenar artes.' });
    }
  });

  router.delete('/artworks/:id', requireAdminAuth, async (req, res) => {
    try {
      const id = req.params.id;
      if (!isValidId(id)) {
        res.status(400).json({ error: 'ID inválido.' });
        return;
      }
      const db = await getDb();
      const result = await db.execute('DELETE FROM artworks WHERE id = $1', [id]);
      if (result.changes === 0) {
        res.status(404).json({ error: 'Arte não encontrada.' });
        return;
      }
      await db
        .execute('DELETE FROM artwork_likes WHERE artwork_id = $1', [id])
        .catch(() => undefined);
      await db
        .execute(
          "DELETE FROM user_bookmarks WHERE target_type = 'artwork' AND target_id = $1",
          [id],
        )
        .catch(() => undefined);
      await recordSecurityEvent(
        'item_deleted',
        summarizeDeviceFromRequest(req),
        `Arte removida (${id})`,
      );
      res.json({ ok: true });
    } catch {
      res.status(500).json({ error: 'Erro ao excluir arte.' });
    }
  });

  // ===========================================================================
  // Fotos (público + admin CRUD)
  // ===========================================================================
  router.get('/photos', async (req, res) => {
    try {
      const db = await getDb();
      const rows = await db.query(
        'SELECT * FROM photos WHERE published = 1 ORDER BY sort_order ASC, created_at ASC',
      );
      setPublicListCache(req, res);
      res.json({ items: rows.map(mapPhotoRow) });
    } catch {
      res.status(500).json({ error: 'Erro ao carregar fotos.' });
    }
  });

  router.get('/admin/photos', requireAdminAuth, async (_req, res) => {
    try {
      const db = await getDb();
      const rows = await db.query(
        'SELECT * FROM photos ORDER BY sort_order ASC, created_at ASC',
      );
      res.setHeader('Cache-Control', 'no-store');
      res.json({ items: rows.map(mapPhotoRow) });
    } catch {
      res.status(500).json({ error: 'Erro ao carregar fotos no painel.' });
    }
  });

  router.post('/photos', requireAdminAuth, async (req, res) => {
    try {
      const parsed = parsePhotoBody(req.body);
      if (!parsed.ok) {
        res.status(400).json({ error: parsed.error });
        return;
      }
      const db = await getDb();
      const id = generateId('foto');
      const now = Date.now();
      const d = parsed.data;
      await db.execute(
        `INSERT INTO photos
          (id, caption, location, date, alt, image_url, storage_path, width, height, variant, sort_order, published, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
        [
          id,
          d.caption,
          d.location,
          d.date,
          d.alt,
          d.imageUrl,
          d.storagePath,
          d.width,
          d.height,
          d.variant,
          d.sortOrder,
          d.published ? 1 : 0,
          now,
          now,
        ],
      );
      res.status(201).json({ id });
    } catch {
      res.status(500).json({ error: 'Erro ao salvar foto no banco de dados.' });
    }
  });

  router.put('/photos/:id', requireAdminAuth, async (req, res) => {
    try {
      const id = req.params.id;
      if (!isValidId(id)) {
        res.status(400).json({ error: 'ID inválido.' });
        return;
      }
      const parsed = parsePhotoBody(req.body);
      if (!parsed.ok) {
        res.status(400).json({ error: parsed.error });
        return;
      }
      const db = await getDb();
      const d = parsed.data;
      const result = await db.execute(
        `UPDATE photos
         SET caption = $1, location = $2, date = $3, alt = $4, image_url = $5,
             storage_path = $6, width = $7, height = $8, variant = $9,
             sort_order = $10, published = $11, updated_at = $12
         WHERE id = $13`,
        [
          d.caption,
          d.location,
          d.date,
          d.alt,
          d.imageUrl,
          d.storagePath,
          d.width,
          d.height,
          d.variant,
          d.sortOrder,
          d.published ? 1 : 0,
          Date.now(),
          id,
        ],
      );
      if (result.changes === 0) {
        res.status(404).json({ error: 'Foto não encontrada.' });
        return;
      }
      res.json({ ok: true });
    } catch {
      res.status(500).json({ error: 'Erro ao atualizar foto.' });
    }
  });

  router.patch('/photos/:id', requireAdminAuth, async (req, res) => {
    try {
      const id = req.params.id;
      if (!isValidId(id)) {
        res.status(400).json({ error: 'ID inválido.' });
        return;
      }
      const body = (req.body ?? {}) as Record<string, unknown>;
      if (typeof body.published !== 'boolean') {
        res.status(400).json({ error: 'Nenhum campo válido para atualizar.' });
        return;
      }
      const db = await getDb();
      const result = await db.execute(
        'UPDATE photos SET published = $1, updated_at = $2 WHERE id = $3',
        [body.published ? 1 : 0, Date.now(), id],
      );
      if (result.changes === 0) {
        res.status(404).json({ error: 'Foto não encontrada.' });
        return;
      }
      res.json({ ok: true });
    } catch {
      res.status(500).json({ error: 'Erro ao atualizar visibilidade da foto.' });
    }
  });

  router.post('/photos/reorder', requireAdminAuth, async (req, res) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const order = Array.isArray(body.order) ? body.order : [];
      const db = await getDb();
      const now = Date.now();
      await db.transaction(async (tx) => {
        for (const entry of order) {
          if (!entry || typeof entry !== 'object') continue;
          const rec = entry as Record<string, unknown>;
          if (!isValidId(rec.id)) continue;
          const sortOrder = clampSortOrder(rec.sortOrder);
          await tx.execute(
            'UPDATE photos SET sort_order = $1, updated_at = $2 WHERE id = $3',
            [sortOrder, now, rec.id],
          );
        }
      });
      res.json({ ok: true });
    } catch {
      res.status(500).json({ error: 'Erro ao reordenar fotos.' });
    }
  });

  router.delete('/photos/:id', requireAdminAuth, async (req, res) => {
    try {
      const id = req.params.id;
      if (!isValidId(id)) {
        res.status(400).json({ error: 'ID inválido.' });
        return;
      }
      const db = await getDb();
      const result = await db.execute('DELETE FROM photos WHERE id = $1', [id]);
      if (result.changes === 0) {
        res.status(404).json({ error: 'Foto não encontrada.' });
        return;
      }
      await recordSecurityEvent(
        'item_deleted',
        summarizeDeviceFromRequest(req),
        `Foto removida (${id})`,
      );
      res.json({ ok: true });
    } catch {
      res.status(500).json({ error: 'Erro ao excluir foto.' });
    }
  });

  // ===========================================================================
  // Recomendações — Artistas & Álbuns (público + admin CRUD)
  // ===========================================================================
  router.get('/recommendations', async (req, res) => {
    try {
      const db = await getDb();
      const rows = await db.query(
        'SELECT * FROM recommendations WHERE published = 1 ORDER BY sort_order ASC, created_at ASC',
      );
      setPublicListCache(req, res);
      res.json({ items: rows.map(mapRecommendationRow) });
    } catch {
      res.status(500).json({ error: 'Erro ao carregar recomendações.' });
    }
  });

  router.get('/admin/recommendations', requireAdminAuth, async (_req, res) => {
    try {
      const db = await getDb();
      const rows = await db.query(
        'SELECT * FROM recommendations ORDER BY sort_order ASC, created_at ASC',
      );
      res.setHeader('Cache-Control', 'no-store');
      res.json({ items: rows.map(mapRecommendationRow) });
    } catch {
      res.status(500).json({ error: 'Erro ao carregar recomendações no painel.' });
    }
  });

  router.post('/recommendations', requireAdminAuth, async (req, res) => {
    try {
      const parsed = parseRecommendationBody(req.body);
      if (!parsed.ok) {
        res.status(400).json({ error: parsed.error });
        return;
      }
      const db = await getDb();
      const id = generateId('lp');
      const now = Date.now();
      const d = parsed.data;
      await db.execute(
        `INSERT INTO recommendations (
          id, category, album, artist, year, city, members, cover_url, storage_path,
          rating, note, listen_url, spotify_url, soundcloud_url, instagram_url,
          band_links_json, band_photos_json, discography_json, preview_track_json,
          width, height, variant, sort_order, published, featured, created_at, updated_at
        ) VALUES (
          $1, $2, $3, $4, $5, $6, $7, $8, $9,
          $10, $11, $12, $13, $14, $15,
          $16, $17, $18, $19,
          $20, $21, $22, $23, $24, $25, $26, $27
        )`,
        [
          id,
          d.category,
          d.album,
          d.artist,
          d.year,
          d.city,
          d.members,
          d.coverUrl,
          d.storagePath,
          d.rating,
          d.note,
          d.listenUrl,
          d.spotifyUrl,
          d.soundcloudUrl,
          d.instagramUrl,
          JSON.stringify(d.bandLinks),
          JSON.stringify(d.bandPhotos),
          JSON.stringify(d.discography),
          d.previewTrack ? JSON.stringify(d.previewTrack) : '',
          d.width,
          d.height,
          d.variant,
          d.sortOrder,
          d.published ? 1 : 0,
          d.featured ? 1 : 0,
          now,
          now,
        ],
      );
      res.status(201).json({ id });
    } catch {
      res.status(500).json({ error: 'Erro ao salvar recomendação no banco de dados.' });
    }
  });

  router.put('/recommendations/:id', requireAdminAuth, async (req, res) => {
    try {
      const id = req.params.id;
      if (!isValidId(id)) {
        res.status(400).json({ error: 'ID inválido.' });
        return;
      }
      const parsed = parseRecommendationBody(req.body);
      if (!parsed.ok) {
        res.status(400).json({ error: parsed.error });
        return;
      }
      const db = await getDb();
      const d = parsed.data;
      const result = await db.execute(
        `UPDATE recommendations SET
          category = $1, album = $2, artist = $3, year = $4, city = $5,
          members = $6, cover_url = $7, storage_path = $8, rating = $9, note = $10,
          listen_url = $11, spotify_url = $12, soundcloud_url = $13, instagram_url = $14,
          band_links_json = $15, band_photos_json = $16, discography_json = $17,
          preview_track_json = $18,
          width = $19, height = $20, variant = $21, sort_order = $22,
          published = $23, featured = $24, updated_at = $25
         WHERE id = $26`,
        [
          d.category,
          d.album,
          d.artist,
          d.year,
          d.city,
          d.members,
          d.coverUrl,
          d.storagePath,
          d.rating,
          d.note,
          d.listenUrl,
          d.spotifyUrl,
          d.soundcloudUrl,
          d.instagramUrl,
          JSON.stringify(d.bandLinks),
          JSON.stringify(d.bandPhotos),
          JSON.stringify(d.discography),
          d.previewTrack ? JSON.stringify(d.previewTrack) : '',
          d.width,
          d.height,
          d.variant,
          d.sortOrder,
          d.published ? 1 : 0,
          d.featured ? 1 : 0,
          Date.now(),
          id,
        ],
      );
      if (result.changes === 0) {
        res.status(404).json({ error: 'Recomendação não encontrada.' });
        return;
      }
      res.json({ ok: true });
    } catch {
      res.status(500).json({ error: 'Erro ao atualizar recomendação.' });
    }
  });

  router.patch('/recommendations/:id', requireAdminAuth, async (req, res) => {
    try {
      const id = req.params.id;
      if (!isValidId(id)) {
        res.status(400).json({ error: 'ID inválido.' });
        return;
      }
      const body = (req.body ?? {}) as Record<string, unknown>;
      const updates: string[] = [];
      const values: Array<string | number> = [];
      let sanitizedBandPhotos: ReturnType<typeof sanitizeMediaList> | undefined;
      let sanitizedDiscography:
        | ReturnType<typeof sanitizeDiscographyList>
        | undefined;

      let sanitizedPreviewTrack: SanitizedPreviewTrack | null | undefined;

      if (typeof body.published === 'boolean') {
        values.push(body.published ? 1 : 0);
        updates.push(`published = $${values.length}`);
      }
      if (typeof body.featured === 'boolean') {
        values.push(body.featured ? 1 : 0);
        updates.push(`featured = $${values.length}`);
      }
      if (Array.isArray(body.bandPhotos)) {
        sanitizedBandPhotos = sanitizeMediaList(body.bandPhotos);
        values.push(JSON.stringify(sanitizedBandPhotos));
        updates.push(`band_photos_json = $${values.length}`);
      }
      if (Array.isArray(body.discography)) {
        sanitizedDiscography = sanitizeDiscographyList(body.discography);
        values.push(JSON.stringify(sanitizedDiscography));
        updates.push(`discography_json = $${values.length}`);
      }
      if ('previewTrack' in body) {
        sanitizedPreviewTrack = sanitizePreviewTrack(body.previewTrack);
        values.push(
          sanitizedPreviewTrack ? JSON.stringify(sanitizedPreviewTrack) : '',
        );
        updates.push(`preview_track_json = $${values.length}`);
      }

      if (updates.length === 0) {
        res.status(400).json({ error: 'Nenhum campo válido para atualizar.' });
        return;
      }

      values.push(Date.now());
      updates.push(`updated_at = $${values.length}`);
      values.push(id);
      const idPlaceholder = `$${values.length}`;

      const db = await getDb();
      const result = await db.execute(
        `UPDATE recommendations SET ${updates.join(', ')} WHERE id = ${idPlaceholder}`,
        values,
      );
      if (result.changes === 0) {
        res.status(404).json({ error: 'Recomendação não encontrada.' });
        return;
      }

      res.json({
        ok: true,
        ...(sanitizedBandPhotos ? { bandPhotos: sanitizedBandPhotos } : {}),
        ...(sanitizedDiscography ? { discography: sanitizedDiscography } : {}),
        ...(sanitizedPreviewTrack !== undefined
          ? { previewTrack: sanitizedPreviewTrack }
          : {}),
      });
    } catch {
      res.status(500).json({ error: 'Erro ao atualizar recomendação.' });
    }
  });

  // ===========================================================================
  // Prévias musicais (resolução Spotify -> iTunes/Deezer + busca + renovação Deezer)
  // ===========================================================================
  router.post(
    '/admin/music-preview/resolve-spotify',
    requireAdminAuth,
    async (req, res) => {
      try {
        const body = (req.body ?? {}) as Record<string, unknown>;
        const rawUrl = typeof body.url === 'string' ? body.url.trim() : '';
        const artistHint =
          typeof body.artistHint === 'string' ? body.artistHint.trim() : '';

        const result = await resolveSpotifyToPreview(rawUrl, artistHint);
        res.setHeader('Cache-Control', 'no-store');
        if (!result.ok) {
          res.status(400).json({ error: result.error });
          return;
        }
        res.json(result.data);
      } catch {
        res.status(500).json({
          error: 'Não foi possível consultar a prévia para este link do Spotify.',
        });
      }
    },
  );

  router.post(
    '/admin/music-preview/resolve-soundcloud',
    requireAdminAuth,
    async (req, res) => {
      try {
        const body = (req.body ?? {}) as Record<string, unknown>;
        const rawUrl = typeof body.url === 'string' ? body.url.trim() : '';
        const titleHint =
          typeof body.titleHint === 'string'
            ? body.titleHint.trim().slice(0, 140)
            : '';
        const artistHint =
          typeof body.artistHint === 'string'
            ? body.artistHint.trim().slice(0, 140)
            : '';

        const parsed = parseSoundCloudUrl(rawUrl);
        res.setHeader('Cache-Control', 'no-store');
        if (!parsed) {
          res.status(400).json({
            error:
              'Cole um link válido do SoundCloud (ex.: https://soundcloud.com/artista/faixa).',
          });
          return;
        }

        const slug =
          parsed.canonicalUrl
            .split('/')
            .filter(Boolean)
            .pop()
            ?.replace(/[-_]+/g, ' ') ?? '';

        res.json({
          track: {
            provider: 'soundcloud' as const,
            title: titleHint || slug || 'Faixa no SoundCloud',
            artistName: artistHint,
            embedUrl: parsed.embedUrl,
            sourceUrl: parsed.canonicalUrl,
          },
        });
      } catch {
        res.status(500).json({
          error: 'Não foi possível validar o link do SoundCloud.',
        });
      }
    },
  );

  router.get(
    '/admin/music-preview/search',
    requireAdminAuth,
    async (req, res) => {
      try {
        const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
        const artistHint =
          typeof req.query.artist === 'string' ? req.query.artist.trim() : '';
        res.setHeader('Cache-Control', 'no-store');
        if (q.length < 2) {
          res.status(400).json({
            error: 'Digite pelo menos 2 caracteres para buscar uma música.',
          });
          return;
        }
        const items = await searchPreviewTracks(q, artistHint);
        res.json({ items });
      } catch {
        res.status(500).json({
          error: 'Erro ao buscar prévias musicais no catálogo.',
        });
      }
    },
  );

  router.get('/music-preview/deezer/:trackId', async (req, res) => {
    try {
      const trackId = String(req.params.trackId ?? '').trim();
      if (!/^\d{1,15}$/.test(trackId)) {
        res.status(400).json({ error: 'ID de faixa inválido.' });
        return;
      }
      const resolved = await resolveDeezerTrackAudio(trackId);
      if (!resolved) {
        res.status(404).json({ error: 'Prévia indisponível no momento.' });
        return;
      }
      res.setHeader('Cache-Control', 'public, max-age=300');
      res.json(resolved);
    } catch {
      res.status(500).json({ error: 'Erro ao carregar áudio da prévia.' });
    }
  });

  router.post('/recommendations/reorder', requireAdminAuth, async (req, res) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const order = Array.isArray(body.order) ? body.order : [];
      const db = await getDb();
      const now = Date.now();
      await db.transaction(async (tx) => {
        for (const entry of order) {
          if (!entry || typeof entry !== 'object') continue;
          const rec = entry as Record<string, unknown>;
          if (!isValidId(rec.id)) continue;
          const sortOrder = clampSortOrder(rec.sortOrder);
          await tx.execute(
            'UPDATE recommendations SET sort_order = $1, updated_at = $2 WHERE id = $3',
            [sortOrder, now, rec.id],
          );
        }
      });
      res.json({ ok: true });
    } catch {
      res.status(500).json({ error: 'Erro ao reordenar recomendações.' });
    }
  });

  router.delete('/recommendations/:id', requireAdminAuth, async (req, res) => {
    try {
      const id = req.params.id;
      if (!isValidId(id)) {
        res.status(400).json({ error: 'ID inválido.' });
        return;
      }
      const db = await getDb();
      const result = await db.execute(
        'DELETE FROM recommendations WHERE id = $1',
        [id],
      );
      if (result.changes === 0) {
        res.status(404).json({ error: 'Recomendação não encontrada.' });
        return;
      }
      await recordSecurityEvent(
        'item_deleted',
        summarizeDeviceFromRequest(req),
        `Recomendação removida (${id})`,
      );
      res.json({ ok: true });
    } catch {
      res.status(500).json({ error: 'Erro ao excluir recomendação.' });
    }
  });

  // ===========================================================================
  // Painel de Segurança Administrativo (2FA TOTP, Sessões Ativas e Histórico)
  // ===========================================================================
  router.get(
    '/admin/security',
    requireAdminAuth,
    async (req: AuthenticatedRequest, res) => {
      try {
        const token = extractBearerToken(req);
        const [mfa, sessions, events] = await Promise.all([
          getMfaStatus(),
          listAdminSessions(token),
          listSecurityEvents(40),
        ]);
        res.setHeader('Cache-Control', 'no-store');
        res.json({
          mfa,
          sessions,
          events,
          maxSessions: 5,
        });
      } catch (error) {
        sendServerError(
          res,
          'api/admin/security',
          'Erro ao carregar informações de segurança.',
          error,
        );
      }
    },
  );

  router.delete(
    '/admin/sessions/:sessionId',
    requireAdminAuth,
    async (req: AuthenticatedRequest, res) => {
      try {
        const sessionId = req.params.sessionId;
        const removed = await revokeSessionById(sessionId);
        if (!removed) {
          res.status(404).json({ error: 'Sessão não encontrada.' });
          return;
        }
        await recordSecurityEvent(
          'sessions_revoked',
          summarizeDeviceFromRequest(req),
          '1 sessão encerrada remotamente',
        );
        res.setHeader('Cache-Control', 'no-store');
        res.json({ ok: true });
      } catch (error) {
        sendServerError(
          res,
          'api/admin/sessions/delete',
          'Erro ao encerrar sessão selecionada.',
          error,
        );
      }
    },
  );

  router.post(
    '/admin/sessions/revoke-others',
    requireAdminAuth,
    async (req: AuthenticatedRequest, res) => {
      try {
        const token = extractBearerToken(req);
        const revokedCount = await revokeOtherSessions(token);
        await recordSecurityEvent(
          'sessions_revoked',
          summarizeDeviceFromRequest(req),
          revokedCount === 0
            ? 'Nenhuma outra sessão ativa para encerrar'
            : `${revokedCount} ${revokedCount === 1 ? 'outra sessão encerrada' : 'outras sessões encerradas'}`,
        );
        res.setHeader('Cache-Control', 'no-store');
        res.json({ ok: true, revokedCount });
      } catch (error) {
        sendServerError(
          res,
          'api/admin/sessions/revoke-others',
          'Erro ao encerrar outras sessões.',
          error,
        );
      }
    },
  );

  router.post(
    '/admin/sessions/revoke-all',
    requireAdminAuth,
    async (req: AuthenticatedRequest, res) => {
      try {
        const revokedCount = await revokeAllSessions();
        await recordSecurityEvent(
          'sessions_revoked',
          summarizeDeviceFromRequest(req),
          `Todas as sessões encerradas (${revokedCount})`,
        );
        res.setHeader('Cache-Control', 'no-store');
        res.json({ ok: true, revokedCount });
      } catch (error) {
        sendServerError(
          res,
          'api/admin/sessions/revoke-all',
          'Erro ao encerrar todas as sessões.',
          error,
        );
      }
    },
  );

  router.post(
    '/admin/2fa/setup',
    requireAdminAuth,
    async (req: AuthenticatedRequest, res) => {
      try {
        const limit = await checkAuthRateLimit(req);
        if (!limit.allowed) {
          res.setHeader('Retry-After', String(limit.retryAfterSeconds));
          res.status(429).json({
            error: 'Muitas tentativas seguidas. Aguarde alguns minutos e tente novamente.',
          });
          return;
        }

        const body = (req.body ?? {}) as Record<string, unknown>;
        const currentPassword =
          typeof body.currentPassword === 'string' ? body.currentPassword : '';
        const passwordOk = await verifyCurrentAdminPassword(currentPassword);
        if (!passwordOk) {
          await recordAuthFailure(req);
          await recordSecurityEvent(
            'mfa_failed',
            summarizeDeviceFromRequest(req),
            'Senha incorreta ao tentar configurar 2FA',
          );
          res.status(403).json({
            error: 'Senha atual incorreta. Confirme sua senha para configurar o 2FA.',
          });
          return;
        }

        await clearAuthRateLimit(req);
        const status = await getMfaStatus();
        if (status.enabled) {
          res.status(409).json({
            error: 'O 2FA já está ativo nesta conta. Desative antes de reconfigurar.',
          });
          return;
        }

        const accountName = req.adminUser?.username || 'admin';
        const setup = await startMfaSetup(accountName);
        res.setHeader('Cache-Control', 'no-store');
        res.json(setup);
      } catch (error) {
        sendServerError(
          res,
          'api/admin/2fa/setup',
          'Erro ao iniciar configuração de 2FA.',
          error,
        );
      }
    },
  );

  router.post(
    '/admin/2fa/confirm',
    requireAdminAuth,
    async (req: AuthenticatedRequest, res) => {
      try {
        const limit = await checkAuthRateLimit(req);
        if (!limit.allowed) {
          res.setHeader('Retry-After', String(limit.retryAfterSeconds));
          res.status(429).json({
            error: 'Muitas tentativas seguidas. Aguarde alguns minutos e tente novamente.',
          });
          return;
        }

        const body = (req.body ?? {}) as Record<string, unknown>;
        const code = typeof body.code === 'string' ? body.code.trim() : '';
        const result = await confirmMfaSetup(code);
        if (!result.ok) {
          await recordAuthFailure(req);
          await recordSecurityEvent(
            'mfa_failed',
            summarizeDeviceFromRequest(req),
            'Código inválido ao confirmar ativação do 2FA',
          );
          res.status(400).json({ error: result.error });
          return;
        }
        await clearAuthRateLimit(req);
        await recordSecurityEvent(
          'mfa_enabled',
          summarizeDeviceFromRequest(req),
          'Autenticação em 2 fatores (TOTP) ativada',
        );
        res.setHeader('Cache-Control', 'no-store');
        res.json({
          ok: true,
          recoveryCodes: result.recoveryCodes,
        });
      } catch (error) {
        sendServerError(
          res,
          'api/admin/2fa/confirm',
          'Erro ao confirmar ativação do 2FA.',
          error,
        );
      }
    },
  );

  router.post(
    '/admin/2fa/disable',
    requireAdminAuth,
    async (req: AuthenticatedRequest, res) => {
      try {
        const limit = await checkAuthRateLimit(req);
        if (!limit.allowed) {
          res.setHeader('Retry-After', String(limit.retryAfterSeconds));
          res.status(429).json({
            error: 'Muitas tentativas seguidas. Aguarde alguns minutos e tente novamente.',
          });
          return;
        }

        const body = (req.body ?? {}) as Record<string, unknown>;
        const currentPassword =
          typeof body.currentPassword === 'string' ? body.currentPassword : '';
        const code = typeof body.code === 'string' ? body.code.trim() : '';

        const passwordOk = await verifyCurrentAdminPassword(currentPassword);
        if (!passwordOk) {
          await recordAuthFailure(req);
          await recordSecurityEvent(
            'mfa_failed',
            summarizeDeviceFromRequest(req),
            'Senha incorreta ao tentar desativar 2FA',
          );
          res.status(403).json({
            error: 'Senha atual incorreta.',
          });
          return;
        }

        const result = await disableMfaWithCode(code);
        if (!result.ok) {
          await recordAuthFailure(req);
          await recordSecurityEvent(
            'mfa_failed',
            summarizeDeviceFromRequest(req),
            'Código inválido ao tentar desativar 2FA',
          );
          res.status(400).json({ error: result.error });
          return;
        }

        await clearAuthRateLimit(req);
        await recordSecurityEvent(
          'mfa_disabled',
          summarizeDeviceFromRequest(req),
          'Autenticação em 2 fatores desativada',
        );
        res.setHeader('Cache-Control', 'no-store');
        res.json({ ok: true });
      } catch (error) {
        sendServerError(
          res,
          'api/admin/2fa/disable',
          'Erro ao desativar 2FA.',
          error,
        );
      }
    },
  );

  // ===========================================================================
  // Contas de visitantes (isoladas da conta admin — cookie HttpOnly no SQL)
  // ===========================================================================
  router.get('/user/me', async (req, res) => {
    try {
      const [session, authorUsername] = await Promise.all([
        resolveVisitorSession(req),
        getSiteAuthorUsername(),
      ]);
      res.setHeader('Cache-Control', 'no-store');
      res.json({
        authenticated: Boolean(session),
        user: session ? serializeVisitorUser(session.user, authorUsername) : null,
      });
    } catch {
      res.setHeader('Cache-Control', 'no-store');
      res.json({ authenticated: false, user: null });
    }
  });

  router.post('/user/register', async (req, res) => {
    try {
      if (!verifyMutationOrigin(req)) {
        res.status(403).json({ error: 'Origem da requisição não permitida.' });
        return;
      }
      const rate = await checkVisitorAuthRateLimit(req);
      if (!rate.allowed) {
        res.setHeader('Retry-After', String(rate.retryAfterSeconds));
        res.status(429).json({
          error:
            'Muitas tentativas seguidas. Aguarde alguns minutos e tente novamente.',
        });
        return;
      }

      const body = (req.body ?? {}) as Record<string, unknown>;
      const result = await registerVisitorAccount({
        username: body.username,
        displayName: body.displayName,
        password: body.password,
      });

      res.setHeader('Cache-Control', 'no-store');
      if (!result.ok) {
        res.status(result.status).json({ error: result.error });
        return;
      }

      const authorUsername = await getSiteAuthorUsername();
      setVisitorSessionCookie(req, res, result.token);
      res.status(201).json({
        user: serializeVisitorUser(result.user, authorUsername),
      });
    } catch (error) {
      sendServerError(
        res,
        'api/user/register',
        'Não foi possível criar sua conta agora.',
        error,
      );
    }
  });

  router.post('/user/login', async (req, res) => {
    try {
      if (!verifyMutationOrigin(req)) {
        res.status(403).json({ error: 'Origem da requisição não permitida.' });
        return;
      }
      const rate = await checkVisitorAuthRateLimit(req);
      if (!rate.allowed) {
        res.setHeader('Retry-After', String(rate.retryAfterSeconds));
        res.status(429).json({
          error:
            'Muitas tentativas seguidas. Aguarde alguns minutos e tente novamente.',
        });
        return;
      }

      const body = (req.body ?? {}) as Record<string, unknown>;
      const result = await loginVisitorAccount({
        username: body.username,
        password: body.password,
      });

      res.setHeader('Cache-Control', 'no-store');
      if (!result.ok) {
        res.status(result.status).json({ error: result.error });
        return;
      }

      const authorUsername = await getSiteAuthorUsername();
      setVisitorSessionCookie(req, res, result.token);
      res.json({
        user: serializeVisitorUser(result.user, authorUsername),
      });
    } catch (error) {
      sendServerError(
        res,
        'api/user/login',
        'Não foi possível entrar agora.',
        error,
      );
    }
  });

  router.post('/user/logout', async (req, res) => {
    try {
      if (!verifyMutationOrigin(req)) {
        res.status(403).json({ error: 'Origem da requisição não permitida.' });
        return;
      }
      await revokeVisitorSessionFromRequest(req);
      clearVisitorSessionCookie(req, res);
      res.setHeader('Cache-Control', 'no-store');
      res.json({ ok: true });
    } catch {
      clearVisitorSessionCookie(req, res);
      res.setHeader('Cache-Control', 'no-store');
      res.json({ ok: true });
    }
  });

  router.patch('/user/profile', async (req, res) => {
    try {
      if (!verifyMutationOrigin(req)) {
        res.status(403).json({ error: 'Origem da requisição não permitida.' });
        return;
      }
      const session = await resolveVisitorSession(req);
      if (!session) {
        res.status(401).json({ error: 'Entre na sua conta para editar o perfil.' });
        return;
      }

      const body = (req.body ?? {}) as Record<string, unknown>;
      const result = await updateVisitorProfile(
        session.user.id,
        session.user.username,
        {
          displayName: body.displayName,
          bio: body.bio,
          location: body.location,
          pronouns: body.pronouns,
          statusNote: body.statusNote,
          accentInk: body.accentInk,
          doodleStrokes: body.doodleStrokes,
          socialLinks: body.socialLinks,
          currentPassword: body.currentPassword,
          newPassword: body.newPassword,
        },
      );

      res.setHeader('Cache-Control', 'no-store');
      if (!result.ok) {
        res.status(result.status).json({ error: result.error });
        return;
      }

      const authorUsername = await getSiteAuthorUsername();
      res.json({
        user: serializeVisitorUser(result.user, authorUsername),
        passwordChanged: result.passwordChanged,
      });
    } catch (error) {
      sendServerError(
        res,
        'api/user/profile',
        'Não foi possível atualizar seu perfil agora.',
        error,
      );
    }
  });

  router.post('/user/avatar', async (req, res) => {
    try {
      if (!verifyMutationOrigin(req)) {
        res.status(403).json({ error: 'Origem da requisição não permitida.' });
        return;
      }
      const session = await resolveVisitorSession(req);
      if (!session) {
        res.status(401).json({ error: 'Entre na sua conta para enviar uma foto.' });
        return;
      }
      const rate = await checkVisitorAvatarRateLimit(req, session.user.id);
      if (!rate.allowed) {
        res.setHeader('Retry-After', String(rate.retryAfterSeconds));
        res.status(429).json({
          error:
            'Muitas trocas de foto em pouco tempo. Aguarde alguns minutos.',
        });
        return;
      }

      const parsed = validateVisitorAvatarPayload(req.body);
      if (!parsed.ok) {
        res.status(400).json({ error: parsed.error });
        return;
      }

      const result = await updateVisitorAvatar(session.user.id, {
        dataUrl: parsed.dataUrl,
        mimeType: parsed.mimeType,
        width: parsed.width,
        height: parsed.height,
      });

      res.setHeader('Cache-Control', 'no-store');
      if (!result.ok) {
        res.status(result.status).json({ error: result.error });
        return;
      }
      const authorUsername = await getSiteAuthorUsername();
      res.status(201).json({
        user: serializeVisitorUser(result.user, authorUsername),
      });
    } catch (error) {
      sendServerError(
        res,
        'api/user/avatar',
        'Não foi possível salvar sua foto de perfil agora.',
        error,
      );
    }
  });

  router.delete('/user/avatar', async (req, res) => {
    try {
      if (!verifyMutationOrigin(req)) {
        res.status(403).json({ error: 'Origem da requisição não permitida.' });
        return;
      }
      const session = await resolveVisitorSession(req);
      if (!session) {
        res.status(401).json({ error: 'Entre na sua conta para remover a foto.' });
        return;
      }

      const result = await removeVisitorAvatar(session.user.id);
      res.setHeader('Cache-Control', 'no-store');
      if (!result.ok) {
        res.status(result.status).json({ error: result.error });
        return;
      }
      const authorUsername = await getSiteAuthorUsername();
      res.json({
        user: serializeVisitorUser(result.user, authorUsername),
      });
    } catch (error) {
      sendServerError(
        res,
        'api/user/avatar/delete',
        'Não foi possível remover sua foto de perfil agora.',
        error,
      );
    }
  });

  router.get('/users/:username', async (req, res) => {
    try {
      const found = await getPublicVisitorProfileByUsername(
        String(req.params.username ?? ''),
      );
      if (!found) {
        res.status(404).json({ error: 'Perfil não encontrado.' });
        return;
      }

      const { userId, ...profile } = found;
      const db = await getDb();

      const [
        commentRows,
        guestbookRows,
        commentCountRow,
        guestbookCountRow,
        artworkRows,
        recRows,
        blogRows,
        bookmarkRows,
      ] = await Promise.all([
        db.query<{
          id: string;
          target_type: string;
          target_id: string;
          body: string;
          created_at: number;
        }>(
          `SELECT id, target_type, target_id, body, created_at
           FROM item_comments
           WHERE user_id = $1 AND published = 1
           ORDER BY created_at DESC
           LIMIT 24`,
          [userId],
        ),
        db.query(
          `SELECT *
           FROM guestbook_entries
           WHERE user_id = $1 AND published = 1
           ORDER BY created_at DESC
           LIMIT 20`,
          [userId],
        ),
        db.queryOne<{ cnt: number }>(
          'SELECT COUNT(*) AS cnt FROM item_comments WHERE user_id = $1 AND published = 1',
          [userId],
        ),
        db.queryOne<{ cnt: number }>(
          'SELECT COUNT(*) AS cnt FROM guestbook_entries WHERE user_id = $1 AND published = 1',
          [userId],
        ),
        db.query<{
          id: string;
          title: string;
          alt: string;
          image_url: string;
          width: number;
          height: number;
        }>(
          'SELECT id, title, alt, image_url, width, height FROM artworks WHERE published = 1',
        ),
        db.query<{ id: string; artist: string; album: string; category: string }>(
          'SELECT id, artist, album, category FROM recommendations WHERE published = 1',
        ),
        db.query<{
          id: string;
          slug: string;
          title: string;
          body: string;
          image_url: string;
          mood: string;
          created_at: number;
        }>(
          'SELECT id, slug, title, body, image_url, mood, created_at FROM blog_posts WHERE published = 1',
        ),
        db.query<{
          id: string;
          target_type: string;
          target_id: string;
          created_at: number;
        }>(
          `SELECT id, target_type, target_id, created_at
           FROM user_bookmarks
           WHERE user_id = $1
           ORDER BY created_at DESC
           LIMIT 48`,
          [userId],
        ),
      ]);

      const artworkDetailMap = new Map<
        string,
        { title: string; imageUrl: string; width: number; height: number }
      >();
      for (const r of artworkRows) {
        artworkDetailMap.set(String(r.id), {
          title: String(r.title || r.alt || 'Arte do mural'),
          imageUrl: String(r.image_url || ''),
          width: Number(r.width ?? 1200) || 1200,
          height: Number(r.height ?? 1200) || 1200,
        });
      }
      const recLabelMap = new Map<string, string>();
      for (const r of recRows) {
        recLabelMap.set(
          String(r.id),
          r.category === 'album' && r.album
            ? `${r.album} — ${r.artist}`
            : String(r.artist || r.album || 'Recomendação'),
        );
      }
      const blogMap = new Map<
        string,
        {
          title: string;
          slug: string;
          excerpt: string;
          imageUrl: string;
          mood: string;
          createdAt: number;
        }
      >();
      for (const r of blogRows) {
        blogMap.set(String(r.id), {
          title: String(r.title || 'Entrada do diário'),
          slug: String(r.slug || r.id),
          excerpt: String(r.body || '').trim().slice(0, 140),
          imageUrl: String(r.image_url || ''),
          mood: String(r.mood || ''),
          createdAt: Number(r.created_at ?? 0) || 0,
        });
      }

      const recentComments = commentRows.map((c) => {
        const targetType: CommentTargetType =
          c.target_type === 'recommendation'
            ? 'recommendation'
            : c.target_type === 'blog'
              ? 'blog'
              : 'artwork';
        const targetId = String(c.target_id);
        let targetLabel = 'Publicação';
        let targetSlug = '';
        if (targetType === 'artwork') {
          targetLabel = artworkDetailMap.get(targetId)?.title ?? 'Arte do mural';
        } else if (targetType === 'recommendation') {
          targetLabel = recLabelMap.get(targetId) ?? 'Recomendação musical';
        } else {
          const entry = blogMap.get(targetId);
          targetLabel = entry?.title ?? 'Entrada do diário';
          targetSlug = entry?.slug ?? '';
        }
        return {
          id: String(c.id),
          targetType,
          targetId,
          targetLabel,
          targetSlug,
          body: String(c.body ?? ''),
          createdAt: Number(c.created_at ?? 0),
        };
      });

      const recentGuestbook = guestbookRows.map((row) =>
        mapGuestbookRow({ ...row, user_avatar_url: profile.avatarUrl }),
      );

      const savedItems: Array<{
        id: string;
        targetType: BookmarkTargetType;
        targetId: string;
        title: string;
        slug: string;
        imageUrl: string;
        excerpt: string;
        mood: string;
        savedAt: number;
      }> = [];

      for (const b of bookmarkRows) {
        const tId = String(b.target_id);
        if (b.target_type === 'artwork') {
          const art = artworkDetailMap.get(tId);
          if (!art) continue;
          savedItems.push({
            id: String(b.id),
            targetType: 'artwork',
            targetId: tId,
            title: art.title,
            slug: '',
            imageUrl: art.imageUrl,
            excerpt: '',
            mood: '',
            savedAt: Number(b.created_at ?? 0) || 0,
          });
        } else if (b.target_type === 'blog') {
          const post = blogMap.get(tId);
          if (!post) continue;
          savedItems.push({
            id: String(b.id),
            targetType: 'blog',
            targetId: tId,
            title: post.title,
            slug: post.slug,
            imageUrl: post.imageUrl,
            excerpt: post.excerpt,
            mood: post.mood,
            savedAt: Number(b.created_at ?? 0) || 0,
          });
        }
      }

      res.setHeader(
        'Cache-Control',
        'public, max-age=15, stale-while-revalidate=60',
      );
      res.json({
        profile,
        stats: {
          commentCount: Number(commentCountRow?.cnt ?? 0) || 0,
          guestbookCount: Number(guestbookCountRow?.cnt ?? 0) || 0,
          bookmarkCount: savedItems.length,
        },
        recentComments,
        recentGuestbook,
        savedItems,
      });
    } catch {
      res.status(500).json({ error: 'Erro ao carregar perfil do visitante.' });
    }
  });

  // ===========================================================================
  // Favoritos / Salvos do visitante (artes e notas do diário)
  // ===========================================================================
  router.get('/bookmarks', async (req, res) => {
    try {
      const session = await resolveVisitorSession(req);
      res.setHeader('Cache-Control', 'no-store');
      if (!session) {
        res.json({ artworkIds: [], blogIds: [] });
        return;
      }

      const db = await getDb();
      const rows = await db.query<{ target_type: string; target_id: string }>(
        'SELECT target_type, target_id FROM user_bookmarks WHERE user_id = $1 ORDER BY created_at DESC LIMIT 200',
        [session.user.id],
      );

      const artworkIds: string[] = [];
      const blogIds: string[] = [];
      for (const row of rows) {
        if (row.target_type === 'artwork') {
          artworkIds.push(String(row.target_id));
        } else if (row.target_type === 'blog') {
          blogIds.push(String(row.target_id));
        }
      }

      res.json({ artworkIds, blogIds });
    } catch {
      res.status(500).json({ error: 'Erro ao carregar seus itens salvos.' });
    }
  });

  router.post('/bookmarks/toggle', async (req, res) => {
    try {
      if (!verifyMutationOrigin(req)) {
        res.status(403).json({ error: 'Origem da requisição não permitida.' });
        return;
      }

      const session = await resolveVisitorSession(req);
      if (!session) {
        res.status(401).json({
          error: 'Entre ou crie uma conta para guardar artes e notas no seu perfil.',
          authRequired: true,
        });
        return;
      }

      const rate = await checkVisitorBookmarkRateLimit(req, session.user.id);
      if (!rate.allowed) {
        res.setHeader('Retry-After', String(rate.retryAfterSeconds));
        res.status(429).json({
          error: 'Muitas ações seguidas. Aguarde um instante e tente novamente.',
        });
        return;
      }

      const body = (req.body ?? {}) as Record<string, unknown>;
      if (
        !isValidBookmarkTargetType(body.targetType) ||
        !isValidId(body.targetId)
      ) {
        res.status(400).json({ error: 'Item inválido para salvar.' });
        return;
      }

      const targetType: BookmarkTargetType = body.targetType;
      const targetId = body.targetId;
      const db = await getDb();

      const exists =
        targetType === 'artwork'
          ? await db.queryOne<{ id: string }>(
              'SELECT id FROM artworks WHERE id = $1 AND published = 1',
              [targetId],
            )
          : await db.queryOne<{ id: string }>(
              'SELECT id FROM blog_posts WHERE id = $1 AND published = 1',
              [targetId],
            );

      if (!exists) {
        res.status(404).json({ error: 'Item não encontrado.' });
        return;
      }

      const existing = await db.queryOne<{ id: string }>(
        `SELECT id FROM user_bookmarks
         WHERE user_id = $1 AND target_type = $2 AND target_id = $3`,
        [session.user.id, targetType, targetId],
      );

      let bookmarked = false;
      if (existing) {
        await db.execute('DELETE FROM user_bookmarks WHERE id = $1', [
          existing.id,
        ]);
        bookmarked = false;
      } else {
        await db.execute(
          `INSERT INTO user_bookmarks (id, user_id, target_type, target_id, created_at)
           VALUES ($1, $2, $3, $4, $5)`,
          [generateId('bmk'), session.user.id, targetType, targetId, Date.now()],
        );
        bookmarked = true;
      }

      res.setHeader('Cache-Control', 'no-store');
      res.json({ bookmarked, targetType, targetId });
    } catch {
      res
        .status(500)
        .json({ error: 'Não foi possível atualizar seus salvos agora.' });
    }
  });

  // ===========================================================================
  // Notificações do visitante (respostas a comentários e caixinha de perguntas)
  // ===========================================================================
  router.get('/notifications', async (req, res) => {
    try {
      const session = await resolveVisitorSession(req);
      res.setHeader('Cache-Control', 'no-store');
      if (!session) {
        res.json({ items: [], unreadCount: 0 });
        return;
      }

      const db = await getDb();
      const [rows, unreadRow] = await Promise.all([
        db.query(
          `SELECT *
           FROM user_notifications
           WHERE user_id = $1
           ORDER BY created_at DESC
           LIMIT 30`,
          [session.user.id],
        ),
        db.queryOne<{ cnt: number }>(
          `SELECT COUNT(*) AS cnt
           FROM user_notifications
           WHERE user_id = $1 AND read_at = 0`,
          [session.user.id],
        ),
      ]);

      res.json({
        items: rows.map(mapNotificationRow),
        unreadCount: Number(unreadRow?.cnt ?? 0) || 0,
      });
    } catch {
      res.status(500).json({ error: 'Erro ao carregar notificações.' });
    }
  });

  router.post('/notifications/read-all', async (req, res) => {
    try {
      if (!verifyMutationOrigin(req)) {
        res.status(403).json({ error: 'Origem da requisição não permitida.' });
        return;
      }
      const session = await resolveVisitorSession(req);
      if (!session) {
        res.status(401).json({ error: 'Faça login para gerenciar notificações.' });
        return;
      }

      const db = await getDb();
      await db.execute(
        'UPDATE user_notifications SET read_at = $1 WHERE user_id = $2 AND read_at = 0',
        [Date.now(), session.user.id],
      );

      res.setHeader('Cache-Control', 'no-store');
      res.json({ ok: true });
    } catch {
      res
        .status(500)
        .json({ error: 'Erro ao marcar notificações como lidas.' });
    }
  });

  router.post('/notifications/:id/read', async (req, res) => {
    try {
      if (!verifyMutationOrigin(req)) {
        res.status(403).json({ error: 'Origem da requisição não permitida.' });
        return;
      }
      const session = await resolveVisitorSession(req);
      if (!session) {
        res.status(401).json({ error: 'Faça login para gerenciar notificações.' });
        return;
      }
      const id = String(req.params.id ?? '');
      if (!isValidId(id)) {
        res.status(400).json({ error: 'ID inválido.' });
        return;
      }

      const db = await getDb();
      await db.execute(
        'UPDATE user_notifications SET read_at = $1 WHERE id = $2 AND user_id = $3',
        [Date.now(), id, session.user.id],
      );

      res.setHeader('Cache-Control', 'no-store');
      res.json({ ok: true });
    } catch {
      res
        .status(500)
        .json({ error: 'Erro ao atualizar notificação.' });
    }
  });

  // ===========================================================================
  // Caixinha de Perguntas do Artista no Diário (Q&A)
  // ===========================================================================
  router.get('/diary-questions', async (_req, res) => {
    try {
      const db = await getDb();
      const rows = await db.query(
        `SELECT
           q.*,
           u.display_name AS user_display_name,
           u.avatar_url AS user_avatar_url,
           u.accent_ink AS user_accent_ink
         FROM diary_questions q
         LEFT JOIN site_users u ON u.id = q.user_id
         WHERE q.published = 1 AND TRIM(q.answer) <> ''
         ORDER BY q.answered_at DESC, q.created_at DESC
         LIMIT 60`,
      );
      res.setHeader('Cache-Control', 'no-store');
      res.json({ items: rows.map(mapDiaryQuestionRow) });
    } catch {
      res
        .status(500)
        .json({ error: 'Erro ao carregar a caixinha de perguntas.' });
    }
  });

  router.post('/diary-questions', async (req, res) => {
    try {
      if (!verifyMutationOrigin(req)) {
        res.status(403).json({ error: 'Origem da requisição não permitida.' });
        return;
      }
      const session = await resolveVisitorSession(req);
      if (!session) {
        res.status(401).json({
          error: 'Entre ou crie uma conta para mandar uma pergunta na caixinha.',
          authRequired: true,
        });
        return;
      }

      const rate = await checkVisitorQuestionRateLimit(req, session.user.id);
      if (!rate.allowed) {
        res.setHeader('Retry-After', String(rate.retryAfterSeconds));
        res.status(429).json({
          error:
            'Você já mandou várias perguntas seguidas. Aguarde um tempinho para enviar outra.',
        });
        return;
      }

      const body = (req.body ?? {}) as Record<string, unknown>;
      const check = validateDiaryQuestionBody(body.question);
      if (!check.ok) {
        res.status(400).json({ error: check.error });
        return;
      }

      const db = await getDb();
      const id = generateId('qna');
      const now = Date.now();
      await db.execute(
        `INSERT INTO diary_questions
          (id, user_id, author_username, author_display_name, author_avatar_url, question, answer, published, answered_at, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, '', 0, 0, $7)`,
        [
          id,
          session.user.id,
          session.user.username,
          session.user.displayName,
          session.user.avatarUrl,
          check.question,
          now,
        ],
      );

      res.setHeader('Cache-Control', 'no-store');
      res.status(201).json({
        ok: true,
        item: {
          id,
          userId: session.user.id,
          authorUsername: session.user.username,
          authorDisplayName: session.user.displayName,
          authorAvatarUrl: session.user.avatarUrl,
          authorAccentInk: session.user.accentInk,
          question: check.question,
          answer: '',
          published: false,
          answeredAt: 0,
          createdAt: now,
        },
      });
    } catch {
      res
        .status(500)
        .json({ error: 'Não foi possível enviar sua pergunta agora.' });
    }
  });

  router.get('/admin/diary-questions', requireAdminAuth, async (_req, res) => {
    try {
      const db = await getDb();
      const rows = await db.query(
        `SELECT
           q.*,
           u.display_name AS user_display_name,
           u.avatar_url AS user_avatar_url,
           u.accent_ink AS user_accent_ink
         FROM diary_questions q
         LEFT JOIN site_users u ON u.id = q.user_id
         ORDER BY q.published ASC, q.created_at DESC
         LIMIT 150`,
      );
      res.setHeader('Cache-Control', 'no-store');
      res.json({ items: rows.map(mapDiaryQuestionRow) });
    } catch {
      res.status(500).json({
        error: 'Erro ao carregar perguntas da caixinha no Estúdio.',
      });
    }
  });

  router.patch(
    '/admin/diary-questions/:id',
    requireAdminAuth,
    async (req, res) => {
      try {
        const id = String(req.params.id ?? '');
        if (!isValidId(id)) {
          res.status(400).json({ error: 'ID inválido.' });
          return;
        }

        const db = await getDb();
        const existing = await db.queryOne<{
          id: string;
          user_id: string;
          author_username: string;
          author_display_name: string;
          author_avatar_url: string;
          question: string;
          answer: string;
          published: number;
          answered_at: number;
          created_at: number;
        }>('SELECT * FROM diary_questions WHERE id = $1', [id]);

        if (!existing) {
          res.status(404).json({ error: 'Pergunta não encontrada.' });
          return;
        }

        const body = (req.body ?? {}) as Record<string, unknown>;
        const nextAnswer =
          body.answer !== undefined
            ? sanitizeDiaryAnswerBody(body.answer)
            : String(existing.answer ?? '');
        const requestedPublished =
          body.published !== undefined
            ? Boolean(body.published)
            : toBool(existing.published);

        if (requestedPublished && !nextAnswer.trim()) {
          res.status(400).json({
            error: 'Escreva uma resposta antes de publicar na caixinha.',
          });
          return;
        }

        const wasPublished = toBool(existing.published);
        const now = Date.now();
        const nextAnsweredAt = nextAnswer.trim()
          ? Number(existing.answered_at ?? 0) || now
          : 0;

        await db.execute(
          `UPDATE diary_questions
           SET answer = $1, published = $2, answered_at = $3
           WHERE id = $4`,
          [nextAnswer, requestedPublished ? 1 : 0, nextAnsweredAt, id],
        );

        // Notifica o leitor quando o artista publica a resposta pela primeira vez
        if (!wasPublished && requestedPublished && nextAnswer.trim() && existing.user_id) {
          const [artistRow, authorUsername] = await Promise.all([
            db.queryOne<{ display_name: string; avatar_url: string }>(
              'SELECT display_name, avatar_url FROM fr0ggy_artist_profile WHERE id = $1',
              ['main'],
            ),
            getSiteAuthorUsername(),
          ]);
          await createUserNotification({
            userId: String(existing.user_id),
            actorUsername: authorUsername || 'artista',
            actorDisplayName:
              String(artistRow?.display_name ?? '').trim() || 'fr0ggy',
            actorAvatarUrl: String(artistRow?.avatar_url ?? ''),
            kind: 'qa_answered',
            targetType: 'diary_qa',
            targetId: id,
            targetSlug: '',
            targetLabel: String(existing.question ?? '').slice(0, 80),
            excerpt: nextAnswer.slice(0, 140),
          });
        }

        res.setHeader('Cache-Control', 'no-store');
        res.json({
          item: mapDiaryQuestionRow({
            ...existing,
            answer: nextAnswer,
            published: requestedPublished ? 1 : 0,
            answered_at: nextAnsweredAt,
          }),
        });
      } catch {
        res
          .status(500)
          .json({ error: 'Erro ao salvar resposta na caixinha.' });
      }
    },
  );

  router.delete(
    '/admin/diary-questions/:id',
    requireAdminAuth,
    async (req, res) => {
      try {
        const id = String(req.params.id ?? '');
        if (!isValidId(id)) {
          res.status(400).json({ error: 'ID inválido.' });
          return;
        }
        const db = await getDb();
        const result = await db.execute(
          'DELETE FROM diary_questions WHERE id = $1',
          [id],
        );
        if (result.changes === 0) {
          res.status(404).json({ error: 'Pergunta não encontrada.' });
          return;
        }
        await recordSecurityEvent(
          'item_deleted',
          summarizeDeviceFromRequest(req),
          `Pergunta da caixinha removida (${id})`,
        );
        res.setHeader('Cache-Control', 'no-store');
        res.json({ ok: true });
      } catch {
        res.status(500).json({ error: 'Erro ao excluir pergunta.' });
      }
    },
  );

  // ===========================================================================
  // Diário / Blog pessoal do artista (escrita exclusiva Admin + curtidas visitantes)
  // ===========================================================================
  router.get('/blog', async (req, res) => {
    try {
      const [db, session, authorUsername] = await Promise.all([
        getDb(),
        resolveVisitorSession(req),
        getSiteAuthorUsername(),
      ]);

      const [postRows, likeCountRows, commentCountRows, myLikeRows, myBookmarkRows] =
        await Promise.all([
          db.query(
            `SELECT * FROM blog_posts
             WHERE published = 1
             ORDER BY pinned DESC, created_at DESC
             LIMIT 100`,
          ),
          db.query<{ post_id: string; cnt: number }>(
            'SELECT post_id, COUNT(*) AS cnt FROM blog_post_likes GROUP BY post_id',
          ),
          db.query<{ target_id: string; cnt: number }>(
            `SELECT target_id, COUNT(*) AS cnt
             FROM item_comments
             WHERE target_type = 'blog' AND published = 1
             GROUP BY target_id`,
          ),
          session
            ? db.query<{ post_id: string }>(
                'SELECT post_id FROM blog_post_likes WHERE user_id = $1',
                [session.user.id],
              )
            : Promise.resolve([]),
          session
            ? db.query<{ target_id: string }>(
                `SELECT target_id FROM user_bookmarks WHERE user_id = $1 AND target_type = 'blog'`,
                [session.user.id],
              )
            : Promise.resolve([]),
        ]);

      const likeCountMap = new Map<string, number>();
      for (const row of likeCountRows) {
        likeCountMap.set(String(row.post_id), Number(row.cnt ?? 0) || 0);
      }
      const commentCountMap = new Map<string, number>();
      for (const row of commentCountRows) {
        commentCountMap.set(String(row.target_id), Number(row.cnt ?? 0) || 0);
      }
      const myLikes = new Set(myLikeRows.map((r) => String(r.post_id)));
      const myBookmarks = new Set(myBookmarkRows.map((r) => String(r.target_id)));

      res.setHeader('Cache-Control', 'no-store');
      res.json({
        items: postRows.map((row) => {
          const id = String(row.id);
          return mapBlogPostRow(row, {
            likeCount: likeCountMap.get(id) ?? 0,
            likedByMe: myLikes.has(id),
            bookmarkedByMe: myBookmarks.has(id),
            commentCount: commentCountMap.get(id) ?? 0,
          });
        }),
        authorUsername,
      });
    } catch (error) {
      sendServerError(
        res,
        'api/blog',
        'Erro ao carregar as entradas do diário.',
        error,
      );
    }
  });

  router.get('/blog/:slugOrId', async (req, res) => {
    try {
      const slugOrId = String(req.params.slugOrId ?? '').trim();
      if (!isValidBlogSlug(slugOrId) && !isValidId(slugOrId)) {
        res.status(400).json({ error: 'Entrada do diário inválida.' });
        return;
      }

      const [db, session, authorUsername] = await Promise.all([
        getDb(),
        resolveVisitorSession(req),
        getSiteAuthorUsername(),
      ]);

      const row = await db.queryOne(
        `SELECT * FROM blog_posts
         WHERE (slug = $1 OR id = $1) AND published = 1`,
        [slugOrId],
      );
      if (!row) {
        res.status(404).json({ error: 'Entrada do diário não encontrada.' });
        return;
      }

      const postId = String(row.id);
      const [likeCountRow, commentCountRow, myLikeRow, myBookmarkRow] =
        await Promise.all([
          db.queryOne<{ cnt: number }>(
            'SELECT COUNT(*) AS cnt FROM blog_post_likes WHERE post_id = $1',
            [postId],
          ),
          db.queryOne<{ cnt: number }>(
            `SELECT COUNT(*) AS cnt
             FROM item_comments
             WHERE target_type = 'blog' AND target_id = $1 AND published = 1`,
            [postId],
          ),
          session
            ? db.queryOne<{ post_id: string }>(
                'SELECT post_id FROM blog_post_likes WHERE post_id = $1 AND user_id = $2',
                [postId, session.user.id],
              )
            : Promise.resolve(null),
          session
            ? db.queryOne<{ id: string }>(
                `SELECT id FROM user_bookmarks WHERE user_id = $1 AND target_type = 'blog' AND target_id = $2`,
                [session.user.id, postId],
              )
            : Promise.resolve(null),
        ]);

      res.setHeader('Cache-Control', 'no-store');
      res.json({
        post: mapBlogPostRow(row, {
          likeCount: Number(likeCountRow?.cnt ?? 0) || 0,
          likedByMe: Boolean(myLikeRow),
          bookmarkedByMe: Boolean(myBookmarkRow),
          commentCount: Number(commentCountRow?.cnt ?? 0) || 0,
        }),
        authorUsername,
      });
    } catch (error) {
      sendServerError(
        res,
        'api/blog/detail',
        'Erro ao carregar entrada do diário.',
        error,
      );
    }
  });

  router.post('/blog/:id/like', async (req, res) => {
    try {
      if (!verifyMutationOrigin(req)) {
        res.status(403).json({ error: 'Origem da requisição não permitida.' });
        return;
      }
      const postId = String(req.params.id ?? '');
      if (!isValidId(postId)) {
        res.status(400).json({ error: 'ID inválido.' });
        return;
      }

      const session = await resolveVisitorSession(req);
      if (!session) {
        res.status(401).json({
          error: 'Entre ou crie uma conta para curtir esta página do diário.',
          authRequired: true,
        });
        return;
      }

      const rate = await checkVisitorLikeRateLimit(req, session.user.id);
      if (!rate.allowed) {
        res.setHeader('Retry-After', String(rate.retryAfterSeconds));
        res.status(429).json({
          error: 'Muitas ações seguidas. Aguarde um instante e tente novamente.',
        });
        return;
      }

      const db = await getDb();
      const post = await db.queryOne<{ id: string }>(
        'SELECT id FROM blog_posts WHERE id = $1 AND published = 1',
        [postId],
      );
      if (!post) {
        res.status(404).json({ error: 'Entrada do diário não encontrada.' });
        return;
      }

      const existing = await db.queryOne<{ post_id: string }>(
        'SELECT post_id FROM blog_post_likes WHERE post_id = $1 AND user_id = $2',
        [postId, session.user.id],
      );

      let liked = false;
      if (existing) {
        await db.execute(
          'DELETE FROM blog_post_likes WHERE post_id = $1 AND user_id = $2',
          [postId, session.user.id],
        );
        liked = false;
      } else {
        await db.execute(
          'INSERT INTO blog_post_likes (post_id, user_id, created_at) VALUES ($1, $2, $3)',
          [postId, session.user.id, Date.now()],
        );
        liked = true;
      }

      const countRow = await db.queryOne<{ cnt: number }>(
        'SELECT COUNT(*) AS cnt FROM blog_post_likes WHERE post_id = $1',
        [postId],
      );

      res.setHeader('Cache-Control', 'no-store');
      res.json({
        liked,
        likeCount: Number(countRow?.cnt ?? 0) || 0,
      });
    } catch (error) {
      sendServerError(
        res,
        'api/blog/like',
        'Não foi possível atualizar sua curtida agora.',
        error,
      );
    }
  });

  router.get('/admin/blog', requireAdminAuth, async (_req, res) => {
    try {
      const db = await getDb();
      const [postRows, likeCountRows, commentCountRows] = await Promise.all([
        db.query(
          'SELECT * FROM blog_posts ORDER BY pinned DESC, created_at DESC LIMIT 200',
        ),
        db.query<{ post_id: string; cnt: number }>(
          'SELECT post_id, COUNT(*) AS cnt FROM blog_post_likes GROUP BY post_id',
        ),
        db.query<{ target_id: string; cnt: number }>(
          `SELECT target_id, COUNT(*) AS cnt
           FROM item_comments
           WHERE target_type = 'blog'
           GROUP BY target_id`,
        ),
      ]);

      const likeCountMap = new Map<string, number>();
      for (const row of likeCountRows) {
        likeCountMap.set(String(row.post_id), Number(row.cnt ?? 0) || 0);
      }
      const commentCountMap = new Map<string, number>();
      for (const row of commentCountRows) {
        commentCountMap.set(String(row.target_id), Number(row.cnt ?? 0) || 0);
      }

      res.setHeader('Cache-Control', 'no-store');
      res.json({
        items: postRows.map((row) => {
          const id = String(row.id);
          return mapBlogPostRow(row, {
            likeCount: likeCountMap.get(id) ?? 0,
            commentCount: commentCountMap.get(id) ?? 0,
          });
        }),
      });
    } catch (error) {
      sendServerError(
        res,
        'api/admin/blog',
        'Erro ao carregar entradas do diário no Estúdio.',
        error,
      );
    }
  });

  router.post('/admin/blog', requireAdminAuth, async (req, res) => {
    try {
      const parsed = validateBlogPostPayload(req.body);
      if (!parsed.ok) {
        res.status(400).json({ error: parsed.error });
        return;
      }

      const db = await getDb();
      const d = parsed.data;
      const id = generateId('blog');
      const now = Date.now();

      const baseSlug = generateBlogSlugBase(d.title);
      let slug = baseSlug;
      const existingSlug = await db.queryOne<{ id: string }>(
        'SELECT id FROM blog_posts WHERE slug = $1',
        [slug],
      );
      if (existingSlug) {
        slug = `${baseSlug.slice(0, 52)}-${crypto.randomBytes(2).toString('hex')}`;
      }

      const tagsJson = JSON.stringify(d.tags);
      const galleryJson = JSON.stringify(d.gallery);
      const previewTrackJson = d.previewTrack
        ? JSON.stringify(d.previewTrack)
        : '';

      await db.execute(
        `INSERT INTO blog_posts
          (id, slug, title, body, mood, listening_to, image_url, storage_path, width, height, variant, pinned, published, tags_json, gallery_json, preview_track_json, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18)`,
        [
          id,
          slug,
          d.title,
          d.body,
          d.mood,
          d.listeningTo,
          d.imageUrl,
          d.storagePath,
          d.width,
          d.height,
          d.variant,
          d.pinned ? 1 : 0,
          d.published ? 1 : 0,
          tagsJson,
          galleryJson,
          previewTrackJson,
          now,
          now,
        ],
      );

      const mediaIds = collectBlogMediaIds({
        imageUrl: d.imageUrl,
        storagePath: d.storagePath,
        gallery: d.gallery,
      });
      await Promise.allSettled(
        mediaIds.map((mediaId) =>
          db.execute(
            'UPDATE media_assets SET published = $1, updated_at = $2 WHERE id = $3',
            [d.published ? 1 : 0, now, mediaId],
          ),
        ),
      );

      res.setHeader('Cache-Control', 'no-store');
      res.status(201).json({
        post: mapBlogPostRow({
          id,
          slug,
          title: d.title,
          body: d.body,
          mood: d.mood,
          listening_to: d.listeningTo,
          image_url: d.imageUrl,
          storage_path: d.storagePath,
          width: d.width,
          height: d.height,
          tags_json: tagsJson,
          gallery_json: galleryJson,
          preview_track_json: previewTrackJson,
          variant: d.variant,
          pinned: d.pinned ? 1 : 0,
          published: d.published ? 1 : 0,
          created_at: now,
          updated_at: now,
        }),
      });
    } catch (error) {
      sendServerError(
        res,
        'api/admin/blog/create',
        'Não foi possível salvar a entrada do diário.',
        error,
      );
    }
  });

  router.patch('/admin/blog/:id', requireAdminAuth, async (req, res) => {
    try {
      const id = String(req.params.id ?? '');
      if (!isValidId(id)) {
        res.status(400).json({ error: 'ID inválido.' });
        return;
      }

      const db = await getDb();
      const existing = await db.queryOne('SELECT * FROM blog_posts WHERE id = $1', [
        id,
      ]);
      if (!existing) {
        res.status(404).json({ error: 'Entrada do diário não encontrada.' });
        return;
      }

      const existingGallery = sanitizeBlogGallery(
        safeJsonParseArray<unknown>(existing.gallery_json),
      );
      const existingTags = sanitizeBlogTags(
        safeJsonParseArray<string>(existing.tags_json),
      );
      const existingPreviewTrack = safeJsonParsePreviewTrack(
        existing.preview_track_json,
      );

      const body = (req.body ?? {}) as Record<string, unknown>;
      const merged = {
        title: body.title !== undefined ? body.title : existing.title,
        body: body.body !== undefined ? body.body : existing.body,
        mood: body.mood !== undefined ? body.mood : existing.mood,
        listeningTo:
          body.listeningTo !== undefined
            ? body.listeningTo
            : existing.listening_to,
        imageUrl:
          body.imageUrl !== undefined
            ? body.imageUrl
            : body.gallery !== undefined
              ? ''
              : existing.image_url,
        storagePath:
          body.storagePath !== undefined
            ? body.storagePath
            : body.gallery !== undefined
              ? ''
              : existing.storage_path,
        width:
          body.width !== undefined
            ? body.width
            : body.gallery !== undefined
              ? 0
              : existing.width,
        height:
          body.height !== undefined
            ? body.height
            : body.gallery !== undefined
              ? 0
              : existing.height,
        tags: body.tags !== undefined ? body.tags : existingTags,
        gallery: body.gallery !== undefined ? body.gallery : existingGallery,
        previewTrack:
          body.previewTrack !== undefined
            ? body.previewTrack
            : existingPreviewTrack,
        variant: body.variant !== undefined ? body.variant : existing.variant,
        pinned:
          body.pinned !== undefined ? body.pinned : toBool(existing.pinned),
        published:
          body.published !== undefined
            ? body.published
            : toBool(existing.published),
      };

      const parsed = validateBlogPostPayload(merged);
      if (!parsed.ok) {
        res.status(400).json({ error: parsed.error });
        return;
      }

      const d = parsed.data;
      const now = Date.now();
      const tagsJson = JSON.stringify(d.tags);
      const galleryJson = JSON.stringify(d.gallery);
      const previewTrackJson = d.previewTrack
        ? JSON.stringify(d.previewTrack)
        : '';

      await db.execute(
        `UPDATE blog_posts
         SET title = $1,
             body = $2,
             mood = $3,
             listening_to = $4,
             image_url = $5,
             storage_path = $6,
             width = $7,
             height = $8,
             variant = $9,
             pinned = $10,
             published = $11,
             tags_json = $12,
             gallery_json = $13,
             preview_track_json = $14,
             updated_at = $15
         WHERE id = $16`,
        [
          d.title,
          d.body,
          d.mood,
          d.listeningTo,
          d.imageUrl,
          d.storagePath,
          d.width,
          d.height,
          d.variant,
          d.pinned ? 1 : 0,
          d.published ? 1 : 0,
          tagsJson,
          galleryJson,
          previewTrackJson,
          now,
          id,
        ],
      );

      const oldMediaIds = collectBlogMediaIds({
        imageUrl: existing.image_url,
        storagePath: existing.storage_path,
        gallery: existingGallery,
      });
      const newMediaIds = collectBlogMediaIds({
        imageUrl: d.imageUrl,
        storagePath: d.storagePath,
        gallery: d.gallery,
      });
      const newMediaSet = new Set(newMediaIds);

      await Promise.allSettled([
        ...oldMediaIds
          .filter((mid) => !newMediaSet.has(mid))
          .map((mid) =>
            db.execute('DELETE FROM media_assets WHERE id = $1', [mid]),
          ),
        ...newMediaIds.map((mid) =>
          db.execute(
            'UPDATE media_assets SET published = $1, updated_at = $2 WHERE id = $3',
            [d.published ? 1 : 0, now, mid],
          ),
        ),
      ]);

      res.setHeader('Cache-Control', 'no-store');
      res.json({
        post: mapBlogPostRow({
          ...existing,
          title: d.title,
          body: d.body,
          mood: d.mood,
          listening_to: d.listeningTo,
          image_url: d.imageUrl,
          storage_path: d.storagePath,
          width: d.width,
          height: d.height,
          tags_json: tagsJson,
          gallery_json: galleryJson,
          preview_track_json: previewTrackJson,
          variant: d.variant,
          pinned: d.pinned ? 1 : 0,
          published: d.published ? 1 : 0,
          updated_at: now,
        }),
      });
    } catch (error) {
      sendServerError(
        res,
        'api/admin/blog/update',
        'Não foi possível atualizar a entrada do diário.',
        error,
      );
    }
  });

  router.delete('/admin/blog/:id', requireAdminAuth, async (req, res) => {
    try {
      const id = String(req.params.id ?? '');
      if (!isValidId(id)) {
        res.status(400).json({ error: 'ID inválido.' });
        return;
      }

      const db = await getDb();
      const existing = await db.queryOne<{
        id: string;
        image_url: string;
        storage_path: string;
        gallery_json: string;
      }>(
        'SELECT id, image_url, storage_path, gallery_json FROM blog_posts WHERE id = $1',
        [id],
      );
      if (!existing) {
        res.status(404).json({ error: 'Entrada do diário não encontrada.' });
        return;
      }

      await db.execute('DELETE FROM blog_posts WHERE id = $1', [id]);
      await db
        .execute('DELETE FROM blog_post_likes WHERE post_id = $1', [id])
        .catch(() => {});
      await db
        .execute(
          `DELETE FROM item_comments WHERE target_type = 'blog' AND target_id = $1`,
          [id],
        )
        .catch(() => {});
      await db
        .execute(
          `DELETE FROM user_bookmarks WHERE target_type = 'blog' AND target_id = $1`,
          [id],
        )
        .catch(() => {});

      const existingGallery = sanitizeBlogGallery(
        safeJsonParseArray<unknown>(existing.gallery_json),
      );
      const mediaIds = collectBlogMediaIds({
        imageUrl: existing.image_url,
        storagePath: existing.storage_path,
        gallery: existingGallery,
      });
      await Promise.allSettled(
        mediaIds.map((mediaId) =>
          db.execute('DELETE FROM media_assets WHERE id = $1', [mediaId]),
        ),
      );

      await recordSecurityEvent(
        'item_deleted',
        summarizeDeviceFromRequest(req),
        `Entrada do diário removida (${id})`,
      );

      res.setHeader('Cache-Control', 'no-store');
      res.json({ ok: true });
    } catch (error) {
      sendServerError(
        res,
        'api/admin/blog/delete',
        'Erro ao excluir entrada do diário.',
        error,
      );
    }
  });

  // ===========================================================================
  // Configurações de comunidade (identificação do @usuario oficial do autor)
  // ===========================================================================
  router.get('/admin/community-settings', requireAdminAuth, async (_req, res) => {
    try {
      const authorUsername = await getSiteAuthorUsername();
      res.setHeader('Cache-Control', 'no-store');
      res.json({ authorUsername });
    } catch {
      res
        .status(500)
        .json({ error: 'Erro ao carregar configurações da comunidade.' });
    }
  });

  router.put('/admin/community-settings', requireAdminAuth, async (req, res) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const validated = validateAuthorUsernameSetting(body.authorUsername);
      if (validated === null) {
        res.status(400).json({
          error:
            'Informe um @usuário válido (3 a 24 caracteres, sem espaços) ou deixe em branco.',
        });
        return;
      }

      const db = await getDb();
      const now = Date.now();
      await db.execute(
        `INSERT INTO fr0ggy_site_settings (id, listenbrainz_username, author_username, updated_at)
         VALUES ($1, '', $2, $3)
         ON CONFLICT (id) DO UPDATE SET
           author_username = EXCLUDED.author_username,
           updated_at = EXCLUDED.updated_at`,
        ['community', validated, now],
      );

      res.setHeader('Cache-Control', 'no-store');
      res.json({ authorUsername: validated });
    } catch {
      res
        .status(500)
        .json({ error: 'Erro ao salvar configuração de autor.' });
    }
  });

  // ===========================================================================
  // Comentários em artes, recomendações e diário (com respostas de 1 nível)
  // ===========================================================================
  router.get('/comments', async (req, res) => {
    try {
      const targetType = req.query.targetType;
      const targetId = req.query.targetId;
      if (!isValidCommentTargetType(targetType) || !isValidId(targetId)) {
        res.status(400).json({ error: 'Alvo de comentários inválido.' });
        return;
      }

      const [db, session, authorUsername] = await Promise.all([
        getDb(),
        resolveVisitorSession(req),
        getSiteAuthorUsername(),
      ]);
      const rows = await db.query(
        `SELECT
           c.*,
           u.avatar_url AS user_avatar_url,
           u.display_name AS user_display_name,
           u.accent_ink AS user_accent_ink
         FROM item_comments c
         LEFT JOIN site_users u ON u.id = c.user_id
         WHERE c.target_type = $1 AND c.target_id = $2 AND c.published = 1
         ORDER BY c.created_at DESC
         LIMIT 150`,
        [targetType, targetId],
      );

      res.setHeader('Cache-Control', 'no-store');
      res.json({
        items: rows.map((row) =>
          mapCommentRow(row, session?.user.id, authorUsername),
        ),
      });
    } catch {
      res.status(500).json({ error: 'Erro ao carregar comentários.' });
    }
  });

  router.post('/comments', async (req, res) => {
    try {
      if (!verifyMutationOrigin(req)) {
        res.status(403).json({ error: 'Origem da requisição não permitida.' });
        return;
      }
      const session = await resolveVisitorSession(req);
      if (!session) {
        res.status(401).json({
          error: 'Entre ou crie uma conta para comentar.',
          authRequired: true,
        });
        return;
      }

      const rate = await checkVisitorCommentRateLimit(req, session.user.id);
      if (!rate.allowed) {
        res.setHeader('Retry-After', String(rate.retryAfterSeconds));
        res.status(429).json({
          error:
            'Você enviou muitos comentários seguidos. Aguarde alguns minutos.',
        });
        return;
      }

      const body = (req.body ?? {}) as Record<string, unknown>;
      if (!isValidCommentTargetType(body.targetType) || !isValidId(body.targetId)) {
        res.status(400).json({ error: 'Item comentado inválido.' });
        return;
      }
      const textCheck = validateCommentBody(body.body);
      if (!textCheck.ok) {
        res.status(400).json({ error: textCheck.error });
        return;
      }

      const [db, authorUsername] = await Promise.all([
        getDb(),
        getSiteAuthorUsername(),
      ]);

      let targetLabel = 'Publicação';
      let targetSlug = '';
      if (body.targetType === 'artwork') {
        const target = await db.queryOne<{ id: string; title: string; alt: string }>(
          'SELECT id, title, alt FROM artworks WHERE id = $1 AND published = 1',
          [body.targetId],
        );
        if (!target) {
          res.status(404).json({ error: 'O item selecionado não foi encontrado.' });
          return;
        }
        targetLabel = String(target.title || target.alt || 'Arte do mural');
      } else if (body.targetType === 'recommendation') {
        const target = await db.queryOne<{
          id: string;
          artist: string;
          album: string;
          category: string;
        }>(
          'SELECT id, artist, album, category FROM recommendations WHERE id = $1 AND published = 1',
          [body.targetId],
        );
        if (!target) {
          res.status(404).json({ error: 'O item selecionado não foi encontrado.' });
          return;
        }
        targetLabel =
          target.category === 'album' && target.album
            ? `${target.album} — ${target.artist}`
            : String(target.artist || target.album || 'Recomendação');
      } else {
        const target = await db.queryOne<{
          id: string;
          slug: string;
          title: string;
        }>(
          'SELECT id, slug, title FROM blog_posts WHERE id = $1 AND published = 1',
          [body.targetId],
        );
        if (!target) {
          res.status(404).json({ error: 'O item selecionado não foi encontrado.' });
          return;
        }
        targetLabel = String(target.title || 'Entrada do diário');
        targetSlug = String(target.slug || target.id);
      }

      let resolvedParentId = '';
      let notifyUserId = '';
      if (typeof body.parentId === 'string' && body.parentId.trim()) {
        const rawParentId = body.parentId.trim();
        if (!isValidId(rawParentId)) {
          res.status(400).json({ error: 'Comentário pai inválido.' });
          return;
        }
        const parentRow = await db.queryOne<{
          id: string;
          parent_id: string;
          user_id: string;
          target_type: string;
          target_id: string;
          published: number;
        }>(
          'SELECT id, parent_id, user_id, target_type, target_id, published FROM item_comments WHERE id = $1',
          [rawParentId],
        );
        if (
          !parentRow ||
          !toBool(parentRow.published) ||
          parentRow.target_type !== body.targetType ||
          parentRow.target_id !== body.targetId
        ) {
          res
            .status(404)
            .json({ error: 'O comentário respondido não foi encontrado.' });
          return;
        }
        // Mantém profundidade máxima de 1 nível
        resolvedParentId =
          typeof parentRow.parent_id === 'string' && parentRow.parent_id.trim()
            ? parentRow.parent_id.trim()
            : parentRow.id;
        if (parentRow.user_id && parentRow.user_id !== session.user.id) {
          notifyUserId = String(parentRow.user_id);
        }
      }

      const id = generateId('cmt');
      const now = Date.now();
      await db.execute(
        `INSERT INTO item_comments
          (id, target_type, target_id, parent_id, user_id, username, display_name, body, published, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
        [
          id,
          body.targetType,
          body.targetId,
          resolvedParentId,
          session.user.id,
          session.user.username,
          session.user.displayName,
          textCheck.body,
          1,
          now,
          now,
        ],
      );

      if (notifyUserId) {
        await createUserNotification({
          userId: notifyUserId,
          actorUsername: session.user.username,
          actorDisplayName: session.user.displayName,
          actorAvatarUrl: session.user.avatarUrl,
          kind: 'comment_reply',
          targetType: body.targetType,
          targetId: body.targetId,
          targetSlug,
          targetLabel,
          excerpt: textCheck.body.slice(0, 140),
        });
      }

      res.setHeader('Cache-Control', 'no-store');
      res.status(201).json({
        comment: {
          id,
          targetType: body.targetType,
          targetId: body.targetId,
          parentId: resolvedParentId,
          userId: session.user.id,
          username: session.user.username,
          displayName: session.user.displayName,
          avatarUrl: session.user.avatarUrl,
          accentInk: session.user.accentInk,
          body: textCheck.body,
          published: true,
          createdAt: now,
          updatedAt: now,
          isOwner: true,
          isSiteAuthor: Boolean(
            authorUsername &&
              authorUsername === session.user.username.toLowerCase(),
          ),
        },
      });
    } catch {
      res
        .status(500)
        .json({ error: 'Não foi possível publicar seu comentário agora.' });
    }
  });

  router.delete('/comments/:id', async (req, res) => {
    try {
      const id = req.params.id;
      if (!isValidId(id)) {
        res.status(400).json({ error: 'ID inválido.' });
        return;
      }

      const adminToken = extractBearerToken(req);
      const adminSession = adminToken
        ? await verifySessionToken(adminToken)
        : null;

      let visitorSession = null;
      if (!adminSession) {
        if (!verifyMutationOrigin(req)) {
          res.status(403).json({ error: 'Origem da requisição não permitida.' });
          return;
        }
        visitorSession = await resolveVisitorSession(req);
        if (!visitorSession) {
          res.status(401).json({ error: 'Faça login para remover seu comentário.' });
          return;
        }
      }

      const db = await getDb();
      const existing = await db.queryOne<{ id: string; user_id: string }>(
        'SELECT id, user_id FROM item_comments WHERE id = $1',
        [id],
      );
      if (!existing) {
        res.status(404).json({ error: 'Comentário não encontrado.' });
        return;
      }

      if (!adminSession && existing.user_id !== visitorSession?.user.id) {
        res.status(403).json({ error: 'Você só pode apagar os seus próprios comentários.' });
        return;
      }

      await db.execute(
        'DELETE FROM item_comments WHERE id = $1 OR parent_id = $1',
        [id],
      );
      if (adminSession) {
        await recordSecurityEvent(
          'item_deleted',
          summarizeDeviceFromRequest(req),
          `Comentário removido (${id})`,
        );
      }

      res.setHeader('Cache-Control', 'no-store');
      res.json({ ok: true });
    } catch {
      res.status(500).json({ error: 'Erro ao remover comentário.' });
    }
  });

  router.get('/admin/comments', requireAdminAuth, async (_req, res) => {
    try {
      const [db, authorUsername] = await Promise.all([
        getDb(),
        getSiteAuthorUsername(),
      ]);
      const [commentRows, artworkRows, recRows, blogRows] = await Promise.all([
        db.query(
          'SELECT * FROM item_comments ORDER BY created_at DESC LIMIT 300',
        ),
        db.query<{ id: string; title: string; alt: string }>(
          'SELECT id, title, alt FROM artworks',
        ),
        db.query<{ id: string; artist: string; album: string; category: string }>(
          'SELECT id, artist, album, category FROM recommendations',
        ),
        db.query<{ id: string; title: string }>(
          'SELECT id, title FROM blog_posts',
        ),
      ]);

      const artworkLabelMap = new Map<string, string>();
      for (const row of artworkRows) {
        const label = String(row.title || row.alt || 'Arte sem título');
        artworkLabelMap.set(String(row.id), label);
      }
      const recLabelMap = new Map<string, string>();
      for (const row of recRows) {
        const label =
          row.category === 'album' && row.album
            ? `${row.album} — ${row.artist}`
            : String(row.artist || row.album || 'Recomendação');
        recLabelMap.set(String(row.id), label);
      }
      const blogLabelMap = new Map<string, string>();
      for (const row of blogRows) {
        blogLabelMap.set(
          String(row.id),
          String(row.title || 'Entrada do diário'),
        );
      }

      const items = commentRows.map((row) => {
        const mapped = mapCommentRow(row, null, authorUsername);
        const targetLabel =
          mapped.targetType === 'artwork'
            ? artworkLabelMap.get(mapped.targetId) ?? 'Arte removida'
            : mapped.targetType === 'recommendation'
              ? recLabelMap.get(mapped.targetId) ?? 'Recomendação removida'
              : blogLabelMap.get(mapped.targetId) ?? 'Entrada removida';
        return {
          ...mapped,
          targetLabel,
        };
      });

      res.setHeader('Cache-Control', 'no-store');
      res.json({ items });
    } catch {
      res
        .status(500)
        .json({ error: 'Erro ao carregar comentários no Estúdio.' });
    }
  });

  router.patch('/admin/comments/:id', requireAdminAuth, async (req, res) => {
    try {
      const id = req.params.id;
      if (!isValidId(id)) {
        res.status(400).json({ error: 'ID inválido.' });
        return;
      }
      const body = (req.body ?? {}) as Record<string, unknown>;
      if (typeof body.published !== 'boolean') {
        res.status(400).json({ error: 'Nenhum campo válido para atualizar.' });
        return;
      }
      const db = await getDb();
      const result = await db.execute(
        'UPDATE item_comments SET published = $1, updated_at = $2 WHERE id = $3',
        [body.published ? 1 : 0, Date.now(), id],
      );
      if (result.changes === 0) {
        res.status(404).json({ error: 'Comentário não encontrado.' });
        return;
      }
      res.setHeader('Cache-Control', 'no-store');
      res.json({ ok: true });
    } catch {
      res
        .status(500)
        .json({ error: 'Erro ao atualizar visibilidade do comentário.' });
    }
  });

  router.delete('/admin/comments/:id', requireAdminAuth, async (req, res) => {
    try {
      const id = req.params.id;
      if (!isValidId(id)) {
        res.status(400).json({ error: 'ID inválido.' });
        return;
      }
      const db = await getDb();
      const result = await db.execute(
        'DELETE FROM item_comments WHERE id = $1 OR parent_id = $1',
        [id],
      );
      if (result.changes === 0) {
        res.status(404).json({ error: 'Comentário não encontrado.' });
        return;
      }
      await recordSecurityEvent(
        'item_deleted',
        summarizeDeviceFromRequest(req),
        `Comentário removido (${id})`,
      );
      res.setHeader('Cache-Control', 'no-store');
      res.json({ ok: true });
    } catch {
      res.status(500).json({ error: 'Erro ao excluir comentário.' });
    }
  });

  // ===========================================================================
  // Caderno de recados e assinaturas de visitantes (leitura pública + envio com conta)
  // ===========================================================================
  router.get('/guestbook', async (_req, res) => {
    try {
      const db = await getDb();
      const rows = await db.query(
        `SELECT
           g.*,
           u.avatar_url AS user_avatar_url
         FROM guestbook_entries g
         LEFT JOIN site_users u ON u.id = g.user_id
         WHERE g.published = 1
         ORDER BY g.created_at DESC
         LIMIT 100`,
      );
      res.setHeader('Cache-Control', 'no-store');
      res.json({ items: rows.map(mapGuestbookRow) });
    } catch {
      res.status(500).json({ error: 'Erro ao carregar o caderno de recados.' });
    }
  });

  router.post('/guestbook', async (req, res) => {
    try {
      if (!verifyMutationOrigin(req)) {
        res.status(403).json({ error: 'Origem da requisição não permitida.' });
        return;
      }
      const body = (req.body ?? {}) as Record<string, unknown>;
      // Campo oculto antispam (honeypot): bots que preenchem são ignorados silenciosamente
      if (typeof body.website === 'string' && body.website.trim().length > 0) {
        res.status(201).json({ ok: true, ignored: true });
        return;
      }

      const session = await resolveVisitorSession(req);
      if (!session) {
        res.status(401).json({
          error: 'Entre ou crie uma conta para assinar o caderno de recados.',
          authRequired: true,
        });
        return;
      }

      const rate = await checkGuestbookRateLimit(req);
      if (!rate.allowed) {
        res.setHeader('Retry-After', String(rate.retryAfterSeconds));
        res.status(429).json({
          error:
            'Você enviou vários recados seguidos. Aguarde alguns minutos para assinar novamente.',
        });
        return;
      }

      const parsed = validateGuestbookSubmission({
        ...body,
        author:
          typeof body.author === 'string' && body.author.trim()
            ? body.author
            : session.user.displayName,
      });
      if (!parsed.ok) {
        res.status(400).json({ error: parsed.error });
        return;
      }

      const db = await getDb();
      const id = generateId('gb');
      const now = Date.now();
      const d = parsed.data;
      await db.execute(
        `INSERT INTO guestbook_entries
          (id, author, location, message, signature_strokes_json, variant, published, created_at, user_id, username)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
        [
          id,
          d.author,
          d.location,
          d.message,
          JSON.stringify(d.signatureStrokes),
          d.variant,
          0,
          now,
          session.user.id,
          session.user.username,
        ],
      );

      res.setHeader('Cache-Control', 'no-store');
      res.status(201).json({
        ok: true,
        pendingApproval: true,
        entry: {
          id,
          author: d.author,
          location: d.location,
          message: d.message,
          signatureStrokes: d.signatureStrokes,
          variant: d.variant,
          published: false,
          createdAt: now,
          userId: session.user.id,
          username: session.user.username,
        },
      });
    } catch {
      res.status(500).json({ error: 'Não foi possível salvar seu recado agora.' });
    }
  });

  router.get('/admin/guestbook', requireAdminAuth, async (_req, res) => {
    try {
      const db = await getDb();
      const rows = await db.query(
        'SELECT * FROM guestbook_entries ORDER BY published ASC, created_at DESC LIMIT 200',
      );
      res.setHeader('Cache-Control', 'no-store');
      res.json({ items: rows.map(mapGuestbookRow) });
    } catch {
      res
        .status(500)
        .json({ error: 'Erro ao carregar os recados no painel.' });
    }
  });

  router.patch('/guestbook/:id', requireAdminAuth, async (req, res) => {
    try {
      const id = req.params.id;
      if (!isValidId(id)) {
        res.status(400).json({ error: 'ID inválido.' });
        return;
      }
      const body = (req.body ?? {}) as Record<string, unknown>;
      if (typeof body.published !== 'boolean') {
        res.status(400).json({ error: 'Nenhum campo válido para atualizar.' });
        return;
      }
      const db = await getDb();
      const result = await db.execute(
        'UPDATE guestbook_entries SET published = $1 WHERE id = $2',
        [body.published ? 1 : 0, id],
      );
      if (result.changes === 0) {
        res.status(404).json({ error: 'Recado não encontrado.' });
        return;
      }
      res.setHeader('Cache-Control', 'no-store');
      res.json({ ok: true });
    } catch {
      res.status(500).json({ error: 'Erro ao atualizar visibilidade do recado.' });
    }
  });

  router.delete('/guestbook/:id', requireAdminAuth, async (req, res) => {
    try {
      const id = req.params.id;
      if (!isValidId(id)) {
        res.status(400).json({ error: 'ID inválido.' });
        return;
      }
      const db = await getDb();
      const result = await db.execute(
        'DELETE FROM guestbook_entries WHERE id = $1',
        [id],
      );
      if (result.changes === 0) {
        res.status(404).json({ error: 'Recado não encontrado.' });
        return;
      }
      await recordSecurityEvent(
        'item_deleted',
        summarizeDeviceFromRequest(req),
        `Recado removido (${id})`,
      );
      res.setHeader('Cache-Control', 'no-store');
      res.json({ ok: true });
    } catch {
      res.status(500).json({ error: 'Erro ao excluir recado.' });
    }
  });

  // ===========================================================================
  // Exportação JSON segura para backup administrativo (sem credenciais/sessões)
  // ===========================================================================
  router.get('/admin/export', requireAdminAuth, async (req, res) => {
    try {
      const db = await getDb();
      const [
        artworkRows,
        photoRows,
        recRows,
        blogRows,
        guestbookRows,
        commentRows,
        listeningRow,
        aboutRow,
        authorUsername,
      ] = await Promise.all([
        db.query(
          'SELECT * FROM artworks ORDER BY sort_order ASC, created_at ASC',
        ),
        db.query(
          'SELECT * FROM photos ORDER BY sort_order ASC, created_at ASC',
        ),
        db.query(
          'SELECT * FROM recommendations ORDER BY sort_order ASC, created_at ASC',
        ),
        db.query(
          'SELECT * FROM blog_posts ORDER BY pinned DESC, created_at DESC',
        ),
        db.query(
          'SELECT * FROM guestbook_entries ORDER BY created_at DESC',
        ),
        db.query(
          'SELECT * FROM item_comments ORDER BY created_at DESC',
        ),
        db.queryOne<{ listenbrainz_username: string }>(
          'SELECT listenbrainz_username FROM fr0ggy_site_settings WHERE id = $1',
          ['listening'],
        ),
        db.queryOne(
          'SELECT * FROM fr0ggy_artist_profile WHERE id = $1',
          ['main'],
        ),
        getSiteAuthorUsername(),
      ]);

      const artworks = artworkRows.map((row) => mapArtworkRow(row));
      const photos = photoRows.map(mapPhotoRow);
      const recommendations = recRows.map(mapRecommendationRow);
      const blogPosts = blogRows.map((row) => mapBlogPostRow(row));
      const guestbook = guestbookRows.map(mapGuestbookRow);
      const comments = commentRows.map((row) =>
        mapCommentRow(row, null, authorUsername),
      );

      await recordSecurityEvent(
        'backup_exported',
        summarizeDeviceFromRequest(req),
        `Backup JSON (${artworks.length} artes, ${photos.length} fotos, ${recommendations.length} rec., ${blogPosts.length} diário, ${guestbook.length} recados, ${comments.length} comentários)`,
      );

      res.setHeader('Cache-Control', 'no-store');
      res.json({
        schemaVersion: 4,
        exportedAt: new Date().toISOString(),
        counts: {
          artworks: artworks.length,
          photos: photos.length,
          recommendations: recommendations.length,
          blogPosts: blogPosts.length,
          guestbook: guestbook.length,
          comments: comments.length,
        },
        artworks,
        photos,
        recommendations,
        blogPosts,
        guestbook,
        comments,
        settings: {
          listening: {
            listenbrainzUsername: listeningRow?.listenbrainz_username ?? '',
          },
          community: {
            authorUsername,
          },
          about: mapArtistProfileRow(aboutRow),
        },
      });
    } catch (error) {
      sendServerError(
        res,
        'api/admin/export',
        'Erro ao gerar backup JSON do portfólio.',
        error,
      );
    }
  });

  // Fallback 404 para rotas /api desconhecidas
  router.use((_req: AuthenticatedRequest, res) => {
    res.status(404).json({ error: 'Rota de API não encontrada.' });
  });

  return router;
}

export function createStandaloneApiApp(): Express {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  const router = createApiRouter();
  app.use('/api', router);
  app.use('/', router);
  return app;
}
