import { getDb } from './db.ts';

export interface ListeningTrackPayload {
  title: string;
  artist: string;
  album: string | null;
  coverUrl: string | null;
  trackUrl: string | null;
  isNowPlaying: boolean;
  playedAtUnix: number | null;
}

export interface ListeningApiResponse {
  configured: boolean;
  username?: string;
  profileUrl?: string;
  track: ListeningTrackPayload | null;
  error?: string;
}

interface RawListenBrainzListen {
  listened_at?: unknown;
  playing_now?: unknown;
  track_metadata?: {
    track_name?: unknown;
    artist_name?: unknown;
    release_name?: unknown;
    additional_info?: {
      origin_url?: unknown;
      spotify_id?: unknown;
      spotify_album_id?: unknown;
      recording_mbid?: unknown;
      release_mbid?: unknown;
    };
    mbid_mapping?: {
      caa_id?: unknown;
      caa_release_mbid?: unknown;
      recording_mbid?: unknown;
      release_mbid?: unknown;
    };
  };
}

interface RawListenBrainzPayload {
  payload?: {
    count?: unknown;
    playing_now?: unknown;
    listens?: RawListenBrainzListen[];
  };
  code?: unknown;
  error?: unknown;
}

const LISTENBRAINZ_API_BASE = 'https://api.listenbrainz.org/1/user';
const SPOTIFY_OEMBED_BASE = 'https://open.spotify.com/oembed';
const USERNAME_PATTERN = /^[a-zA-Z0-9._-]{1,64}$/;
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CACHE_TTL_MS = 25_000;
const COVER_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const FETCH_TIMEOUT_MS = 8_000;
const DB_CACHE_ROW_ID = 'listening_cache';

const cachedResults = new Map<
  string,
  { expiresAt: number; data: ListeningApiResponse }
>();
const lastGoodResults = new Map<string, ListeningApiResponse>();
const spotifyCoverCache = new Map<
  string,
  { expiresAt: number; coverUrl: string | null }
>();
let lastPersistedSignature = '';

function setBoundedCacheEntry<K, V>(
  map: Map<K, V>,
  key: K,
  value: V,
  maxSize: number,
): void {
  if (map.has(key)) {
    map.delete(key);
  }
  map.set(key, value);
  while (map.size > maxSize) {
    const oldestKey = map.keys().next().value;
    if (oldestKey === undefined) break;
    map.delete(oldestKey);
  }
}

function readEnvUsername(): string {
  const names = ['LISTENBRAINZ_USERNAME', 'LISTEN_BRAINZ_USERNAME'];
  for (const name of names) {
    const raw = process.env[name]?.trim();
    if (raw) {
      return raw.replace(/^['"]+|['"]+$/g, '').trim();
    }
  }
  return '';
}

export function normalizeListenBrainzUsername(raw: string): string {
  const cleaned = raw.trim().replace(/^@/, '');
  const profileMatch = cleaned.match(
    /^https?:\/\/(?:www\.)?listenbrainz\.org\/user\/([a-zA-Z0-9._-]{1,64})\/?.*$/i,
  );
  return profileMatch ? profileMatch[1] : cleaned;
}

function sanitizeHttpUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

function extractSpotifyUrl(
  originUrl: unknown,
  spotifyId: unknown,
  spotifyAlbumId: unknown,
): string | null {
  const candidates = [originUrl, spotifyId, spotifyAlbumId];
  for (const candidate of candidates) {
    const safe = sanitizeHttpUrl(candidate);
    if (!safe) continue;
    try {
      const parsed = new URL(safe);
      if (
        parsed.hostname === 'open.spotify.com' &&
        (parsed.pathname.startsWith('/track/') ||
          parsed.pathname.startsWith('/album/'))
      ) {
        return `https://open.spotify.com${parsed.pathname}`;
      }
    } catch {
      // ignora URL malformada
    }
  }
  return null;
}

async function fetchSpotifyOEmbedCover(
  spotifyUrl: string,
): Promise<string | null> {
  const now = Date.now();
  const cached = spotifyCoverCache.get(spotifyUrl);
  if (cached && cached.expiresAt > now) {
    return cached.coverUrl;
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 3_500);
  try {
    const oembedUrl = `${SPOTIFY_OEMBED_BASE}?url=${encodeURIComponent(spotifyUrl)}`;
    const response = await fetch(oembedUrl, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        'User-Agent': 'fr0ggyArt/1.0',
      },
      signal: controller.signal,
    });
    if (!response.ok) {
      setBoundedCacheEntry(
        spotifyCoverCache,
        spotifyUrl,
        {
          expiresAt: now + 10 * 60 * 1000,
          coverUrl: null,
        },
        200,
      );
      return null;
    }
    const data = (await response.json()) as { thumbnail_url?: unknown };
    const coverUrl = sanitizeHttpUrl(data.thumbnail_url);
    setBoundedCacheEntry(
      spotifyCoverCache,
      spotifyUrl,
      {
        expiresAt: now + COVER_CACHE_TTL_MS,
        coverUrl,
      },
      200,
    );
    return coverUrl;
  } catch {
    return null;
  } finally {
    clearTimeout(timeoutId);
  }
}

function buildCoverArtArchiveUrl(listen: RawListenBrainzListen): string | null {
  const mapping = listen.track_metadata?.mbid_mapping;
  if (!mapping) return null;

  const releaseMbid =
    typeof mapping.caa_release_mbid === 'string'
      ? mapping.caa_release_mbid.trim()
      : typeof mapping.release_mbid === 'string'
        ? mapping.release_mbid.trim()
        : '';

  if (!UUID_PATTERN.test(releaseMbid)) return null;

  const caaId =
    typeof mapping.caa_id === 'number' && Number.isFinite(mapping.caa_id)
      ? String(Math.trunc(mapping.caa_id))
      : typeof mapping.caa_id === 'string' && /^\d+$/.test(mapping.caa_id.trim())
        ? mapping.caa_id.trim()
        : null;

  if (caaId) {
    return `https://coverartarchive.org/release/${releaseMbid}/${caaId}-250.jpg`;
  }
  return `https://coverartarchive.org/release/${releaseMbid}/front-250`;
}

async function fetchJsonWithTimeout<T>(url: string): Promise<{
  ok: boolean;
  status: number;
  data: T | null;
}> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        'User-Agent': 'fr0ggyArt/1.0',
      },
      signal: controller.signal,
    });
    let data: T | null = null;
    try {
      data = (await response.json()) as T;
    } catch {
      data = null;
    }
    return { ok: response.ok, status: response.status, data };
  } catch {
    return { ok: false, status: 0, data: null };
  } finally {
    clearTimeout(timeoutId);
  }
}

async function fetchJsonWithRetry<T>(url: string): Promise<{
  ok: boolean;
  status: number;
  data: T | null;
}> {
  const first = await fetchJsonWithTimeout<T>(url);
  if (first.ok || first.status === 404 || first.status === 400) {
    return first;
  }
  // Nova tentativa rápida em caso de oscilação momentânea do ListenBrainz
  await new Promise((resolve) => setTimeout(resolve, 350));
  return fetchJsonWithTimeout<T>(url);
}

function pickFirstValidListen(
  listens: RawListenBrainzListen[] | undefined,
): RawListenBrainzListen | undefined {
  if (!Array.isArray(listens)) return undefined;
  return listens.find((item) => {
    const title =
      typeof item?.track_metadata?.track_name === 'string'
        ? item.track_metadata.track_name.trim()
        : '';
    const artist =
      typeof item?.track_metadata?.artist_name === 'string'
        ? item.track_metadata.artist_name.trim()
        : '';
    return Boolean(title && artist);
  });
}

async function readPersistedFallback(
  expectedUsernameLower: string,
): Promise<ListeningApiResponse | null> {
  try {
    const db = await getDb();
    const row = await db.queryOne<{ listenbrainz_username: string }>(
      'SELECT listenbrainz_username FROM fr0ggy_site_settings WHERE id = $1',
      [DB_CACHE_ROW_ID],
    );
    if (!row?.listenbrainz_username) return null;
    const parsed = JSON.parse(row.listenbrainz_username) as {
      username?: string;
      profileUrl?: string;
      track?: ListeningTrackPayload | null;
    };
    if (
      !parsed ||
      typeof parsed.username !== 'string' ||
      parsed.username.toLowerCase() !== expectedUsernameLower ||
      !parsed.track?.title ||
      !parsed.track?.artist
    ) {
      return null;
    }
    return {
      configured: true,
      username: parsed.username,
      profileUrl: parsed.profileUrl,
      track: {
        ...parsed.track,
        // Em fallback persistido nunca afirma "ouvindo agora"
        isNowPlaying: false,
      },
    };
  } catch {
    return null;
  }
}

async function persistLastGoodTrack(data: ListeningApiResponse): Promise<void> {
  if (!data.username || !data.track) return;
  const signature = `${data.username.toLowerCase()}|${data.track.title}|${data.track.artist}|${data.track.playedAtUnix ?? ''}`;
  if (signature === lastPersistedSignature) return;
  try {
    const db = await getDb();
    const snapshot = JSON.stringify({
      username: data.username,
      profileUrl: data.profileUrl,
      track: {
        ...data.track,
        isNowPlaying: false,
      },
    });
    await db.execute(
      `INSERT INTO fr0ggy_site_settings (id, listenbrainz_username, updated_at)
       VALUES ($1, $2, $3)
       ON CONFLICT (id) DO UPDATE SET
         listenbrainz_username = EXCLUDED.listenbrainz_username,
         updated_at = EXCLUDED.updated_at`,
      [DB_CACHE_ROW_ID, snapshot, Date.now()],
    );
    lastPersistedSignature = signature;
  } catch {
    // Nunca quebra a resposta se o cache persistente falhar
  }
}

async function getStaleOrPersistedFallback(
  cacheKey: string,
): Promise<ListeningApiResponse | null> {
  const inMemory = lastGoodResults.get(cacheKey);
  if (inMemory?.track) {
    return {
      ...inMemory,
      track: {
        ...inMemory.track,
        isNowPlaying: false,
      },
    };
  }
  const persisted = await readPersistedFallback(cacheKey);
  if (persisted?.track) {
    setBoundedCacheEntry(lastGoodResults, cacheKey, persisted, 50);
    return persisted;
  }
  return null;
}

export async function fetchLatestListenBrainzTrack(
  requestedUsername?: string,
): Promise<{
  status: number;
  body: ListeningApiResponse;
}> {
  const rawInput = requestedUsername?.trim() || readEnvUsername();
  const username = normalizeListenBrainzUsername(rawInput);

  if (!username) {
    return {
      status: 200,
      body: {
        configured: false,
        track: null,
      },
    };
  }

  if (!USERNAME_PATTERN.test(username)) {
    return {
      status: 400,
      body: {
        configured: false,
        track: null,
        error: 'Nome de usuário do ListenBrainz inválido.',
      },
    };
  }

  const cacheKey = username.toLowerCase();
  const profileUrl = `https://listenbrainz.org/user/${encodeURIComponent(username)}/`;
  const now = Date.now();

  const cached = cachedResults.get(cacheKey);
  if (cached && cached.expiresAt > now) {
    return { status: 200, body: cached.data };
  }

  try {
    const encodedUser = encodeURIComponent(username);
    const [playingNowRes, recentRes] = await Promise.all([
      fetchJsonWithTimeout<RawListenBrainzPayload>(
        `${LISTENBRAINZ_API_BASE}/${encodedUser}/playing-now`,
      ),
      fetchJsonWithRetry<RawListenBrainzPayload>(
        `${LISTENBRAINZ_API_BASE}/${encodedUser}/listens?count=3`,
      ),
    ]);

    if (recentRes.status === 404 || playingNowRes.status === 404) {
      return {
        status: 404,
        body: {
          configured: true,
          username,
          profileUrl,
          track: null,
          error: 'Usuário não encontrado no ListenBrainz.',
        },
      };
    }

    if (recentRes.status === 429 || playingNowRes.status === 429) {
      const stale = await getStaleOrPersistedFallback(cacheKey);
      if (stale) {
        return { status: 200, body: stale };
      }
      return {
        status: 429,
        body: {
          configured: true,
          username,
          profileUrl,
          track: null,
          error:
            'Limite de consultas ao ListenBrainz atingido temporariamente. Tente novamente em instantes.',
        },
      };
    }

    if (!recentRes.ok && !playingNowRes.ok) {
      const stale = await getStaleOrPersistedFallback(cacheKey);
      if (stale) {
        return { status: 200, body: stale };
      }
      return {
        status: 502,
        body: {
          configured: true,
          username,
          profileUrl,
          track: null,
          error: 'Não foi possível consultar o ListenBrainz agora.',
        },
      };
    }

    const playingNowListen = playingNowRes.ok
      ? pickFirstValidListen(playingNowRes.data?.payload?.listens)
      : undefined;
    const recentListen = recentRes.ok
      ? pickFirstValidListen(recentRes.data?.payload?.listens)
      : undefined;

    const chosen = playingNowListen ?? recentListen;
    const isNowPlaying = Boolean(playingNowListen);

    if (!chosen || !chosen.track_metadata) {
      const stale = await getStaleOrPersistedFallback(cacheKey);
      if (stale) {
        return { status: 200, body: stale };
      }
      const emptyData: ListeningApiResponse = {
        configured: true,
        username,
        profileUrl,
        track: null,
      };
      setBoundedCacheEntry(
        cachedResults,
        cacheKey,
        {
          expiresAt: now + CACHE_TTL_MS,
          data: emptyData,
        },
        50,
      );
      return { status: 200, body: emptyData };
    }

    const meta = chosen.track_metadata;
    const title =
      typeof meta.track_name === 'string' ? meta.track_name.trim() : '';
    const artist =
      typeof meta.artist_name === 'string' ? meta.artist_name.trim() : '';
    const album =
      typeof meta.release_name === 'string' && meta.release_name.trim()
        ? meta.release_name.trim()
        : null;

    const playedAtRaw = Number(chosen.listened_at);
    const playedAtUnix =
      !isNowPlaying && Number.isFinite(playedAtRaw) && playedAtRaw > 0
        ? Math.trunc(playedAtRaw)
        : null;

    const addInfo = meta.additional_info;
    const spotifyUrl = extractSpotifyUrl(
      addInfo?.origin_url,
      addInfo?.spotify_id,
      addInfo?.spotify_album_id,
    );
    const originUrl = sanitizeHttpUrl(addInfo?.origin_url);
    const trackUrl = spotifyUrl ?? originUrl ?? profileUrl;

    let coverUrl: string | null = null;
    if (spotifyUrl) {
      coverUrl = await fetchSpotifyOEmbedCover(spotifyUrl);
    }
    if (!coverUrl) {
      coverUrl = buildCoverArtArchiveUrl(chosen);
    }

    const data: ListeningApiResponse = {
      configured: true,
      username,
      profileUrl,
      track:
        title && artist
          ? {
              title,
              artist,
              album,
              coverUrl,
              trackUrl,
              isNowPlaying,
              playedAtUnix,
            }
          : null,
    };

    setBoundedCacheEntry(
      cachedResults,
      cacheKey,
      {
        expiresAt: now + CACHE_TTL_MS,
        data,
      },
      50,
    );
    if (data.track) {
      setBoundedCacheEntry(lastGoodResults, cacheKey, data, 50);
      void persistLastGoodTrack(data);
    }

    return { status: 200, body: data };
  } catch {
    const stale = await getStaleOrPersistedFallback(cacheKey);
    if (stale) {
      return { status: 200, body: stale };
    }
    return {
      status: 502,
      body: {
        configured: true,
        username,
        profileUrl,
        track: null,
        error: 'Não foi possível conectar ao ListenBrainz no momento.',
      },
    };
  }
}
