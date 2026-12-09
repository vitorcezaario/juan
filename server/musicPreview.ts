export type PreviewProvider = 'itunes' | 'deezer' | 'spotify' | 'soundcloud';

export interface MusicPreviewTrack {
  provider: PreviewProvider;
  trackId?: string;
  title: string;
  artistName: string;
  artworkUrl?: string;
  audioUrl?: string;
  embedUrl?: string;
  sourceUrl?: string;
}

export interface SpotifyResolveResponse {
  primaryMatch: MusicPreviewTrack | null;
  candidates: MusicPreviewTrack[];
  spotifyFallback: MusicPreviewTrack;
  resolvedTitle: string;
  resolvedArtist: string;
  matchedVia: 'odesli' | 'search' | 'fallback';
}

const REQUEST_TIMEOUT_MS = 5500;
const DEEZER_CACHE_TTL_MS = 10 * 60 * 1000; // 10 min (links assinados do Deezer expiram)
const MAX_CACHE_ENTRIES = 200;

interface CachedDeezerAudio {
  audioUrl: string;
  title: string;
  artistName: string;
  artworkUrl: string;
  expiresAt: number;
}

const deezerAudioCache = new Map<string, CachedDeezerAudio>();

function setBoundedCache<K, V>(map: Map<K, V>, key: K, value: V): void {
  if (map.has(key)) {
    map.delete(key);
  }
  map.set(key, value);
  while (map.size > MAX_CACHE_ENTRIES) {
    const oldestKey = map.keys().next().value;
    if (oldestKey === undefined) break;
    map.delete(oldestKey);
  }
}

export function isAllowedPreviewAudioUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return (
      host.endsWith('.mzstatic.com') ||
      host === 'mzstatic.com' ||
      host.endsWith('.itunes.apple.com') ||
      host.endsWith('.dzcdn.net') ||
      host === 'dzcdn.net' ||
      host.endsWith('.deezer.com')
    );
  } catch {
    return false;
  }
}

export function isAllowedPreviewArtworkUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return (
      host.endsWith('.mzstatic.com') ||
      host.endsWith('.dzcdn.net') ||
      host.endsWith('.scdn.co') ||
      host === 'i.scdn.co' ||
      host.endsWith('.sndcdn.com')
    );
  } catch {
    return false;
  }
}

export function isAllowedEmbedUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (host === 'open.spotify.com' && parsed.pathname.startsWith('/embed/')) {
      return /^\/embed\/(track|album|artist)\/[A-Za-z0-9]{10,40}$/.test(
        parsed.pathname,
      );
    }
    if (host === 'w.soundcloud.com' && parsed.pathname.startsWith('/player/')) {
      const targetUrl = parsed.searchParams.get('url') ?? '';
      return parseSoundCloudUrl(targetUrl) !== null;
    }
    return false;
  } catch {
    return false;
  }
}

export interface ParsedSpotifyUrl {
  entityType: 'track' | 'album' | 'artist';
  spotifyId: string;
  canonicalUrl: string;
  embedUrl: string;
}

export function parseSpotifyUrl(raw: string): ParsedSpotifyUrl | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    const host = parsed.hostname.toLowerCase();
    if (host !== 'open.spotify.com') return null;

    const match = parsed.pathname.match(
      /^\/(?:intl-[a-z0-9-]+\/)?(?:embed\/)?(track|album|artist)\/([A-Za-z0-9]{10,40})(?:\/|$)/i,
    );
    if (!match) return null;

    const entityType = match[1].toLowerCase() as 'track' | 'album' | 'artist';
    const spotifyId = match[2];
    return {
      entityType,
      spotifyId,
      canonicalUrl: `https://open.spotify.com/${entityType}/${spotifyId}`,
      embedUrl: `https://open.spotify.com/embed/${entityType}/${spotifyId}?utm_source=generator`,
    };
  } catch {
    return null;
  }
}

export function parseSoundCloudUrl(
  raw: string,
): { canonicalUrl: string; embedUrl: string } | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    const host = parsed.hostname.toLowerCase();
    if (
      host !== 'soundcloud.com' &&
      host !== 'www.soundcloud.com' &&
      host !== 'm.soundcloud.com'
    ) {
      return null;
    }
    const cleanPath = parsed.pathname.replace(/\/+$/, '');
    if (!cleanPath || cleanPath === '/') return null;

    const canonicalUrl = `https://soundcloud.com${cleanPath}`;
    const embedUrl = `https://w.soundcloud.com/player/?url=${encodeURIComponent(
      canonicalUrl,
    )}&color=%23111010&auto_play=false&hide_related=true&show_comments=false&show_user=true&show_reposts=false&show_teaser=false`;
    return { canonicalUrl, embedUrl };
  } catch {
    return null;
  }
}

async function fetchJsonWithTimeout<T>(url: string): Promise<T | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      method: 'GET',
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        'User-Agent': 'fr0ggyArt/1.0 (Music Preview Resolver)',
      },
    });
    if (!response.ok) return null;
    return (await response.json()) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function normalizeMatchText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function scoreCandidateMatch(
  candidate: MusicPreviewTrack,
  targetTitle: string,
  targetArtist: string,
): number {
  const normTargetTitle = normalizeMatchText(targetTitle);
  const normTargetArtist = normalizeMatchText(targetArtist);
  const normTitle = normalizeMatchText(candidate.title);
  const normArtist = normalizeMatchText(candidate.artistName);

  let score = candidate.provider === 'itunes' ? 6 : 0; // preferência leve ao iTunes por URL estável

  if (normTargetTitle) {
    if (normTitle === normTargetTitle) score += 60;
    else if (
      normTitle.includes(normTargetTitle) ||
      normTargetTitle.includes(normTitle)
    ) {
      score += 36;
    } else {
      const words = normTargetTitle.split(' ').filter((w) => w.length > 2);
      const hits = words.filter((w) => normTitle.includes(w)).length;
      if (words.length > 0) score += Math.round((hits / words.length) * 28);
    }
  }

  if (normTargetArtist) {
    if (normArtist === normTargetArtist) score += 50;
    else if (
      normArtist.includes(normTargetArtist) ||
      normTargetArtist.includes(normArtist)
    ) {
      score += 32;
    } else {
      const words = normTargetArtist.split(' ').filter((w) => w.length > 2);
      const hits = words.filter((w) => normArtist.includes(w)).length;
      if (words.length > 0) score += Math.round((hits / words.length) * 24);
    }
  }

  return score;
}

interface ItunesTrackResult {
  wrapperType?: string;
  kind?: string;
  trackId?: number;
  trackName?: string;
  artistName?: string;
  previewUrl?: string;
  artworkUrl100?: string;
  artworkUrl60?: string;
  trackViewUrl?: string;
}

interface ItunesSearchResponse {
  resultCount?: number;
  results?: ItunesTrackResult[];
}

function mapItunesResult(item: ItunesTrackResult): MusicPreviewTrack | null {
  const previewUrl =
    typeof item.previewUrl === 'string' ? item.previewUrl.trim() : '';
  if (!previewUrl || !isAllowedPreviewAudioUrl(previewUrl)) return null;

  const title = typeof item.trackName === 'string' ? item.trackName.trim() : '';
  const artistName =
    typeof item.artistName === 'string' ? item.artistName.trim() : '';
  if (!title) return null;

  const rawArt = item.artworkUrl100 || item.artworkUrl60 || '';
  const artworkUrl = isAllowedPreviewArtworkUrl(rawArt) ? rawArt : undefined;
  const trackId =
    typeof item.trackId === 'number' && Number.isFinite(item.trackId)
      ? String(Math.trunc(item.trackId))
      : undefined;

  return {
    provider: 'itunes',
    trackId,
    title: title.slice(0, 140),
    artistName: artistName.slice(0, 140),
    artworkUrl,
    audioUrl: previewUrl,
    sourceUrl:
      typeof item.trackViewUrl === 'string' &&
      item.trackViewUrl.startsWith('https://')
        ? item.trackViewUrl.slice(0, 400)
        : undefined,
  };
}

async function lookupItunesById(
  trackId: string,
): Promise<MusicPreviewTrack | null> {
  if (!/^\d{1,15}$/.test(trackId)) return null;
  for (const countryParam of ['&country=BR', '']) {
    const data = await fetchJsonWithTimeout<ItunesSearchResponse>(
      `https://itunes.apple.com/lookup?id=${trackId}&entity=song${countryParam}`,
    );
    const items = Array.isArray(data?.results) ? data.results : [];
    for (const item of items) {
      const mapped = mapItunesResult(item);
      if (mapped) return mapped;
    }
  }
  return null;
}

async function searchItunes(query: string, limit = 6): Promise<MusicPreviewTrack[]> {
  const trimmed = query.trim().slice(0, 140);
  if (!trimmed) return [];
  const data = await fetchJsonWithTimeout<ItunesSearchResponse>(
    `https://itunes.apple.com/search?term=${encodeURIComponent(
      trimmed,
    )}&entity=song&country=BR&limit=${limit}`,
  );
  const items = Array.isArray(data?.results) ? data.results : [];
  const out: MusicPreviewTrack[] = [];
  for (const item of items) {
    const mapped = mapItunesResult(item);
    if (mapped) out.push(mapped);
  }
  return out;
}

interface DeezerTrackPayload {
  id?: number;
  title?: string;
  title_short?: string;
  preview?: string;
  link?: string;
  artist?: { name?: string };
  album?: { cover_medium?: string; cover_small?: string };
}

interface DeezerSearchResponse {
  data?: DeezerTrackPayload[];
}

function mapDeezerResult(item: DeezerTrackPayload): MusicPreviewTrack | null {
  const preview = typeof item.preview === 'string' ? item.preview.trim() : '';
  if (!preview || !isAllowedPreviewAudioUrl(preview)) return null;

  const trackId =
    typeof item.id === 'number' && Number.isFinite(item.id)
      ? String(Math.trunc(item.id))
      : '';
  if (!trackId) return null;

  const title = (item.title || item.title_short || '').trim();
  const artistName = (item.artist?.name || '').trim();
  if (!title) return null;

  const rawArt = item.album?.cover_medium || item.album?.cover_small || '';
  const artworkUrl = isAllowedPreviewArtworkUrl(rawArt) ? rawArt : undefined;

  setBoundedCache(deezerAudioCache, trackId, {
    audioUrl: preview,
    title: title.slice(0, 140),
    artistName: artistName.slice(0, 140),
    artworkUrl: artworkUrl ?? '',
    expiresAt: Date.now() + DEEZER_CACHE_TTL_MS,
  });

  return {
    provider: 'deezer',
    trackId,
    title: title.slice(0, 140),
    artistName: artistName.slice(0, 140),
    artworkUrl,
    audioUrl: preview,
    sourceUrl:
      typeof item.link === 'string' && item.link.startsWith('https://')
        ? item.link.slice(0, 400)
        : undefined,
  };
}

async function lookupDeezerById(
  trackId: string,
): Promise<MusicPreviewTrack | null> {
  if (!/^\d{1,15}$/.test(trackId)) return null;
  const data = await fetchJsonWithTimeout<DeezerTrackPayload>(
    `https://api.deezer.com/track/${trackId}`,
  );
  if (!data) return null;
  return mapDeezerResult(data);
}

async function searchDeezer(query: string, limit = 6): Promise<MusicPreviewTrack[]> {
  const trimmed = query.trim().slice(0, 140);
  if (!trimmed) return [];
  const data = await fetchJsonWithTimeout<DeezerSearchResponse>(
    `https://api.deezer.com/search?q=${encodeURIComponent(trimmed)}&limit=${limit}`,
  );
  const items = Array.isArray(data?.data) ? data.data : [];
  const out: MusicPreviewTrack[] = [];
  for (const item of items) {
    const mapped = mapDeezerResult(item);
    if (mapped) out.push(mapped);
  }
  return out;
}

export async function resolveDeezerTrackAudio(trackId: string): Promise<{
  audioUrl: string;
  title: string;
  artistName: string;
  artworkUrl: string;
} | null> {
  if (!/^\d{1,15}$/.test(trackId)) return null;
  const cached = deezerAudioCache.get(trackId);
  if (cached && cached.expiresAt > Date.now()) {
    return {
      audioUrl: cached.audioUrl,
      title: cached.title,
      artistName: cached.artistName,
      artworkUrl: cached.artworkUrl,
    };
  }
  const fresh = await lookupDeezerById(trackId);
  if (!fresh?.audioUrl) return null;
  return {
    audioUrl: fresh.audioUrl,
    title: fresh.title,
    artistName: fresh.artistName,
    artworkUrl: fresh.artworkUrl ?? '',
  };
}

function deduplicateCandidates(
  tracks: MusicPreviewTrack[],
  limit = 8,
): MusicPreviewTrack[] {
  const seen = new Set<string>();
  const out: MusicPreviewTrack[] = [];
  for (const track of tracks) {
    const key = `${track.provider}:${track.trackId || normalizeMatchText(track.title)}:${normalizeMatchText(track.artistName)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(track);
    if (out.length >= limit) break;
  }
  return out;
}

export async function searchPreviewTracks(
  query: string,
  artistHint = '',
): Promise<MusicPreviewTrack[]> {
  const trimmed = query.trim().slice(0, 140);
  if (!trimmed) return [];

  const [itunesResults, deezerResults] = await Promise.all([
    searchItunes(trimmed, 6),
    searchDeezer(trimmed, 6),
  ]);

  const combined = deduplicateCandidates([...itunesResults, ...deezerResults], 10);
  if (artistHint.trim()) {
    combined.sort(
      (a, b) =>
        scoreCandidateMatch(b, trimmed, artistHint) -
        scoreCandidateMatch(a, trimmed, artistHint),
    );
  }
  return combined.slice(0, 8);
}

interface OdesliEntity {
  id?: string;
  type?: string;
  title?: string;
  artistName?: string;
  thumbnailUrl?: string;
  apiProvider?: string;
}

interface OdesliResponse {
  entityUniqueId?: string;
  linksByPlatform?: Record<
    string,
    { entityUniqueId?: string; url?: string } | undefined
  >;
  entitiesByUniqueId?: Record<string, OdesliEntity | undefined>;
}

interface SpotifyOEmbedResponse {
  title?: string;
  thumbnail_url?: string;
}

function extractNumericId(raw?: string): string | null {
  if (!raw) return null;
  const match = raw.match(/(\d{5,15})$/);
  return match ? match[1] : null;
}

export async function resolveSpotifyToPreview(
  rawSpotifyUrl: string,
  artistHint = '',
): Promise<
  | { ok: true; data: SpotifyResolveResponse }
  | { ok: false; error: string }
> {
  const parsed = parseSpotifyUrl(rawSpotifyUrl);
  if (!parsed) {
    return {
      ok: false,
      error:
        'Cole um link válido do Spotify (ex.: https://open.spotify.com/track/...).',
    };
  }

  const cleanArtistHint = artistHint.trim().slice(0, 120);

  // Busca Odesli (mapeamento exato de IDs entre plataformas) e Spotify oEmbed em paralelo
  const [odesli, oembed] = await Promise.all([
    parsed.entityType === 'track'
      ? fetchJsonWithTimeout<OdesliResponse>(
          `https://api.song.link/v1-alpha.1/links?url=${encodeURIComponent(
            parsed.canonicalUrl,
          )}&userCountry=BR`,
        )
      : Promise.resolve(null),
    fetchJsonWithTimeout<SpotifyOEmbedResponse>(
      `https://open.spotify.com/oembed?url=${encodeURIComponent(
        parsed.canonicalUrl,
      )}`,
    ),
  ]);

  const primaryEntity =
    (odesli?.entityUniqueId &&
      odesli.entitiesByUniqueId?.[odesli.entityUniqueId]) ||
    Object.values(odesli?.entitiesByUniqueId ?? {}).find(
      (e) => e?.title || e?.artistName,
    );

  const resolvedTitle = (
    primaryEntity?.title ||
    oembed?.title ||
    (parsed.entityType === 'artist' ? cleanArtistHint : '') ||
    'Faixa do Spotify'
  )
    .trim()
    .slice(0, 140);

  const resolvedArtist = (primaryEntity?.artistName || cleanArtistHint)
    .trim()
    .slice(0, 140);

  const rawThumb = primaryEntity?.thumbnailUrl || oembed?.thumbnail_url || '';
  const resolvedArtwork = isAllowedPreviewArtworkUrl(rawThumb)
    ? rawThumb
    : undefined;

  const spotifyFallback: MusicPreviewTrack = {
    provider: 'spotify',
    trackId: parsed.spotifyId,
    title: resolvedTitle,
    artistName: resolvedArtist,
    artworkUrl: resolvedArtwork,
    embedUrl: parsed.embedUrl,
    sourceUrl: parsed.canonicalUrl,
  };

  // Se o link for de perfil de artista ou álbum (não de uma faixa específica), tenta buscar faixas pelo nome/artista
  if (parsed.entityType !== 'track') {
    const query = [resolvedTitle !== resolvedArtist ? resolvedTitle : '', resolvedArtist]
      .filter(Boolean)
      .join(' ')
      .trim();
    const candidates = query
      ? await searchPreviewTracks(query, resolvedArtist)
      : [];
    return {
      ok: true,
      data: {
        primaryMatch: candidates[0] ?? null,
        candidates,
        spotifyFallback,
        resolvedTitle,
        resolvedArtist,
        matchedVia: candidates.length > 0 ? 'search' : 'fallback',
      },
    };
  }

  // Camada 1: Lookup exato por ID via Odesli (iTunes + Deezer em paralelo)
  const itunesKey =
    odesli?.linksByPlatform?.itunes?.entityUniqueId ||
    odesli?.linksByPlatform?.appleMusic?.entityUniqueId;
  const itunesEntity = itunesKey
    ? odesli?.entitiesByUniqueId?.[itunesKey]
    : undefined;
  const itunesId =
    extractNumericId(itunesEntity?.id) || extractNumericId(itunesKey);

  const deezerKey = odesli?.linksByPlatform?.deezer?.entityUniqueId;
  const deezerEntity = deezerKey
    ? odesli?.entitiesByUniqueId?.[deezerKey]
    : undefined;
  const deezerId =
    extractNumericId(deezerEntity?.id) || extractNumericId(deezerKey);

  const [exactItunes, exactDeezer] = await Promise.all([
    itunesId ? lookupItunesById(itunesId) : Promise.resolve(null),
    deezerId ? lookupDeezerById(deezerId) : Promise.resolve(null),
  ]);

  const exactMatches: MusicPreviewTrack[] = [];
  if (exactItunes) {
    exactMatches.push({ ...exactItunes, sourceUrl: parsed.canonicalUrl });
  }
  if (exactDeezer) {
    exactMatches.push({ ...exactDeezer, sourceUrl: parsed.canonicalUrl });
  }

  if (exactMatches.length > 0) {
    return {
      ok: true,
      data: {
        primaryMatch: exactMatches[0],
        candidates: exactMatches,
        spotifyFallback,
        resolvedTitle: exactMatches[0].title || resolvedTitle,
        resolvedArtist: exactMatches[0].artistName || resolvedArtist,
        matchedVia: 'odesli',
      },
    };
  }

  // Camada 2: Busca por metadados (título do Spotify + artista) no iTunes BR e Deezer
  const searchQuery = [resolvedTitle, resolvedArtist].filter(Boolean).join(' ').trim();
  const searched = searchQuery
    ? await searchPreviewTracks(searchQuery, resolvedArtist)
    : [];

  // Ordena priorizando correspondência exata de título e artista
  const ranked = [...searched]
    .map((track) => ({
      track: { ...track, sourceUrl: parsed.canonicalUrl },
      score: scoreCandidateMatch(track, resolvedTitle, resolvedArtist),
    }))
    .sort((a, b) => b.score - a.score);

  const best = ranked[0] && ranked[0].score >= 30 ? ranked[0].track : null;
  const candidates = ranked.map((entry) => entry.track).slice(0, 6);

  return {
    ok: true,
    data: {
      primaryMatch: best,
      candidates,
      spotifyFallback,
      resolvedTitle,
      resolvedArtist,
      matchedVia: best ? 'search' : 'fallback',
    },
  };
}
