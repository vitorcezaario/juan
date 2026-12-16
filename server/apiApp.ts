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
  generateId,
  isValidCommentTargetType,
  isValidId,
  safeJsonParseArray,
  sanitizeDiscographyList,
  sanitizeLinkList,
  sanitizeMediaList,
  sanitizePreviewTrack,
  sanitizeSignatureStrokes,
  sanitizeVariant,
  SERVER_LIMITS,
  validateCommentBody,
  validateGuestbookSubmission,
  validateImageUrl,
  validateListenBrainzUsername,
  validateMediaUploadPayload,
  validateOptionalHttpsUrl,
  validateVisitorAvatarPayload,
  type CommentTargetType,
  type SanitizedDiscItem,
  type SanitizedLink,
  type SanitizedMediaPhoto,
  type SanitizedPreviewTrack,
  type SignatureStroke,
} from './validators.ts';
import {
  checkVisitorAuthRateLimit,
  checkVisitorAvatarRateLimit,
  checkVisitorCommentRateLimit,
  clearVisitorSessionCookie,
  getPublicVisitorProfileByUsername,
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

function serializeVisitorUser(user: VisitorUserProfile) {
  return {
    id: user.id,
    username: user.username,
    displayName: user.displayName,
    bio: user.bio,
    location: user.location,
    pronouns: user.pronouns,
    avatarUrl: user.avatarUrl,
    socialLinks: user.socialLinks,
    createdAt: user.createdAt,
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
) {
  const userId = String(row.user_id ?? '');
  const username = String(row.username ?? '');
  return {
    id: String(row.id),
    targetType: (row.target_type === 'recommendation'
      ? 'recommendation'
      : 'artwork') as CommentTargetType,
    targetId: String(row.target_id ?? ''),
    userId,
    username,
    displayName: String(row.user_display_name || row.display_name || username),
    avatarUrl: String(row.user_avatar_url ?? ''),
    body: String(row.body ?? ''),
    published: toBool(row.published),
    createdAt: Number(row.created_at ?? 0),
    updatedAt: Number(row.updated_at ?? 0),
    isOwner: Boolean(viewerUserId && userId && viewerUserId === userId),
  };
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

function mapArtworkRow(row: Record<string, unknown>) {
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
    createdAt: Number(row.created_at ?? 0),
    updatedAt: Number(row.updated_at ?? 0),
  };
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
      const [
        artworkRows,
        photoRows,
        recRows,
        listeningRow,
        aboutRow,
        commentCountRows,
      ] = await Promise.all([
        db.query(
          'SELECT * FROM artworks WHERE published = 1 ORDER BY sort_order ASC, created_at ASC',
        ),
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
      ]);

      const commentCounts: {
        artwork: Record<string, number>;
        recommendation: Record<string, number>;
      } = { artwork: {}, recommendation: {} };

      for (const row of commentCountRows) {
        const count = Number(row.cnt ?? 0);
        if (!Number.isFinite(count) || count <= 0) continue;
        if (row.target_type === 'artwork') {
          commentCounts.artwork[String(row.target_id)] = count;
        } else if (row.target_type === 'recommendation') {
          commentCounts.recommendation[String(row.target_id)] = count;
        }
      }

      setPublicListCache(req, res);
      res.json({
        artworks: artworkRows.map(mapArtworkRow),
        photos: photoRows.map(mapPhotoRow),
        recommendations: recRows.map(mapRecommendationRow),
        listening: {
          listenbrainzUsername: listeningRow?.listenbrainz_username ?? '',
        },
        about: mapArtistProfileRow(aboutRow),
        commentCounts,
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
      const rows = await db.query(
        'SELECT * FROM artworks WHERE published = 1 ORDER BY sort_order ASC, created_at ASC',
      );
      setPublicListCache(req, res);
      res.json({ items: rows.map(mapArtworkRow) });
    } catch {
      res.status(500).json({ error: 'Erro ao carregar artes.' });
    }
  });

  router.get('/admin/artworks', requireAdminAuth, async (_req, res) => {
    try {
      const db = await getDb();
      const rows = await db.query(
        'SELECT * FROM artworks ORDER BY sort_order ASC, created_at ASC',
      );
      res.setHeader('Cache-Control', 'no-store');
      res.json({ items: rows.map(mapArtworkRow) });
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
          (id, title, alt, image_url, storage_path, width, height, variant, sort_order, published, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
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
             published = $9, updated_at = $10
         WHERE id = $11`,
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
      if (typeof body.published !== 'boolean') {
        res.status(400).json({ error: 'Nenhum campo válido para atualizar.' });
        return;
      }
      const db = await getDb();
      const result = await db.execute(
        'UPDATE artworks SET published = $1, updated_at = $2 WHERE id = $3',
        [body.published ? 1 : 0, Date.now(), id],
      );
      if (result.changes === 0) {
        res.status(404).json({ error: 'Arte não encontrada.' });
        return;
      }
      res.json({ ok: true });
    } catch {
      res.status(500).json({ error: 'Erro ao atualizar visibilidade da arte.' });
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
      const session = await resolveVisitorSession(req);
      res.setHeader('Cache-Control', 'no-store');
      res.json({
        authenticated: Boolean(session),
        user: session ? serializeVisitorUser(session.user) : null,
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

      setVisitorSessionCookie(req, res, result.token);
      res.status(201).json({
        user: serializeVisitorUser(result.user),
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

      setVisitorSessionCookie(req, res, result.token);
      res.json({
        user: serializeVisitorUser(result.user),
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

      res.json({
        user: serializeVisitorUser(result.user),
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
      res.status(201).json({
        user: serializeVisitorUser(result.user),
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
      res.json({
        user: serializeVisitorUser(result.user),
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
      const profile = await getPublicVisitorProfileByUsername(
        String(req.params.username ?? ''),
      );
      if (!profile) {
        res.status(404).json({ error: 'Perfil não encontrado.' });
        return;
      }
      res.setHeader(
        'Cache-Control',
        'public, max-age=15, stale-while-revalidate=60',
      );
      res.json({ profile });
    } catch {
      res.status(500).json({ error: 'Erro ao carregar perfil do visitante.' });
    }
  });

  // ===========================================================================
  // Comentários em artes e recomendações (publicação imediata + moderação)
  // ===========================================================================
  router.get('/comments', async (req, res) => {
    try {
      const targetType = req.query.targetType;
      const targetId = req.query.targetId;
      if (!isValidCommentTargetType(targetType) || !isValidId(targetId)) {
        res.status(400).json({ error: 'Alvo de comentários inválido.' });
        return;
      }

      const [db, session] = await Promise.all([
        getDb(),
        resolveVisitorSession(req),
      ]);
      const rows = await db.query(
        `SELECT
           c.*,
           u.avatar_url AS user_avatar_url,
           u.display_name AS user_display_name
         FROM item_comments c
         LEFT JOIN site_users u ON u.id = c.user_id
         WHERE c.target_type = $1 AND c.target_id = $2 AND c.published = 1
         ORDER BY c.created_at DESC
         LIMIT 100`,
        [targetType, targetId],
      );

      res.setHeader('Cache-Control', 'no-store');
      res.json({
        items: rows.map((row) => mapCommentRow(row, session?.user.id)),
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

      const db = await getDb();
      const targetExists =
        body.targetType === 'artwork'
          ? await db.queryOne<{ id: string }>(
              'SELECT id FROM artworks WHERE id = $1 AND published = 1',
              [body.targetId],
            )
          : await db.queryOne<{ id: string }>(
              'SELECT id FROM recommendations WHERE id = $1 AND published = 1',
              [body.targetId],
            );

      if (!targetExists) {
        res.status(404).json({ error: 'O item selecionado não foi encontrado.' });
        return;
      }

      const id = generateId('cmt');
      const now = Date.now();
      await db.execute(
        `INSERT INTO item_comments
          (id, target_type, target_id, user_id, username, display_name, body, published, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
        [
          id,
          body.targetType,
          body.targetId,
          session.user.id,
          session.user.username,
          session.user.displayName,
          textCheck.body,
          1,
          now,
          now,
        ],
      );

      res.setHeader('Cache-Control', 'no-store');
      res.status(201).json({
        comment: {
          id,
          targetType: body.targetType,
          targetId: body.targetId,
          userId: session.user.id,
          username: session.user.username,
          displayName: session.user.displayName,
          avatarUrl: session.user.avatarUrl,
          body: textCheck.body,
          published: true,
          createdAt: now,
          updatedAt: now,
          isOwner: true,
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

      await db.execute('DELETE FROM item_comments WHERE id = $1', [id]);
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
      const db = await getDb();
      const [commentRows, artworkRows, recRows] = await Promise.all([
        db.query(
          'SELECT * FROM item_comments ORDER BY created_at DESC LIMIT 300',
        ),
        db.query<{ id: string; title: string; alt: string }>(
          'SELECT id, title, alt FROM artworks',
        ),
        db.query<{ id: string; artist: string; album: string; category: string }>(
          'SELECT id, artist, album, category FROM recommendations',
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

      const items = commentRows.map((row) => {
        const mapped = mapCommentRow(row);
        const targetLabel =
          mapped.targetType === 'artwork'
            ? artworkLabelMap.get(mapped.targetId) ?? 'Arte removida'
            : recLabelMap.get(mapped.targetId) ?? 'Recomendação removida';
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
        'DELETE FROM item_comments WHERE id = $1',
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
        guestbookRows,
        commentRows,
        listeningRow,
        aboutRow,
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
      ]);

      const artworks = artworkRows.map(mapArtworkRow);
      const photos = photoRows.map(mapPhotoRow);
      const recommendations = recRows.map(mapRecommendationRow);
      const guestbook = guestbookRows.map(mapGuestbookRow);
      const comments = commentRows.map((row) => mapCommentRow(row));

      await recordSecurityEvent(
        'backup_exported',
        summarizeDeviceFromRequest(req),
        `Backup JSON (${artworks.length} artes, ${photos.length} fotos, ${recommendations.length} rec., ${guestbook.length} recados, ${comments.length} comentários)`,
      );

      res.setHeader('Cache-Control', 'no-store');
      res.json({
        schemaVersion: 3,
        exportedAt: new Date().toISOString(),
        counts: {
          artworks: artworks.length,
          photos: photos.length,
          recommendations: recommendations.length,
          guestbook: guestbook.length,
          comments: comments.length,
        },
        artworks,
        photos,
        recommendations,
        guestbook,
        comments,
        settings: {
          listening: {
            listenbrainzUsername: listeningRow?.listenbrainz_username ?? '',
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
