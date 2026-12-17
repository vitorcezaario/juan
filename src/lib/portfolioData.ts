import {
  apiFetch,
  notifyTopicChanged,
  subscribeTopicChange,
} from './apiClient';
import {
  deleteMediaAsset,
  extractMediaId,
  syncMediaPublished,
  uploadImageToMediaCollection,
} from './mediaStore';
import { preloadImageSources } from './artworkManifest';
import type { SketchVariant } from '../components/SketchPrimitives';

// Limites sincronizados com os validadores do servidor SQL
export const FIELD_LIMITS = {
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
  maxUploadBytes: 25 * 1024 * 1024,
  guestbookAuthor: 48,
  guestbookLocation: 48,
  guestbookMessage: 280,
  commentBody: 500,
  userUsernameMax: 24,
  userDisplayNameMax: 40,
  userBioMax: 240,
  userLocationMax: 60,
  userPronounsMax: 30,
  userStatusNoteMax: 90,
  userMaxSocialLinks: 5,
  userSocialLabelMax: 32,
  userSocialUrlMax: 300,
  blogTitleMax: 140,
  blogBodyMax: 8000,
  blogMoodMax: 60,
  blogListeningMax: 100,
  blogMaxTags: 5,
  blogTagMax: 24,
  blogMaxGallery: 6,
  diaryQuestionMax: 360,
  diaryAnswerMax: 2000,
  aboutDisplayName: 80,
  aboutRole: 120,
  aboutBio: 2000,
  aboutEmail: 160,
  maxAboutLinks: 8,
} as const;

const IMAGE_URL_PATTERN = /^(https:\/\/|\/|media:\/\/).+/;
const OPTIONAL_HTTPS_URL_PATTERN = /^(|https:\/\/.+)$/;
const VALID_VARIANTS: SketchVariant[] = ['a', 'b', 'c', 'd'];
const RASTER_IMAGE_EXT_PATTERN = /\.(png|jpe?g|jfif|webp|gif|avif|bmp)$/i;

export interface ExternalLinkItem {
  label: string;
  url: string;
}

export interface MediaPhotoItem {
  imageUrl: string;
  storagePath?: string;
  caption?: string;
}

export type DiscographyReleaseType = 'album' | 'single';

export interface DiscographyItem {
  title: string;
  releaseType?: DiscographyReleaseType;
  year?: string;
  coverUrl?: string;
  storagePath?: string;
  listenUrl?: string;
}

export type PreviewTrackProvider = 'itunes' | 'deezer' | 'spotify' | 'soundcloud';

export interface PreviewTrack {
  provider: PreviewTrackProvider;
  trackId?: string;
  title: string;
  artistName: string;
  artworkUrl?: string;
  audioUrl?: string;
  embedUrl?: string;
  sourceUrl?: string;
}

export interface SpotifyPreviewResolution {
  primaryMatch: PreviewTrack | null;
  candidates: PreviewTrack[];
  spotifyFallback: PreviewTrack;
  resolvedTitle: string;
  resolvedArtist: string;
  matchedVia: 'odesli' | 'search' | 'fallback';
}

export interface ArtworkRecord {
  id: string;
  title?: string;
  alt: string;
  imageUrl: string;
  storagePath?: string;
  width: number;
  height: number;
  variant: SketchVariant;
  sortOrder: number;
  published: boolean;
  featured?: boolean;
  createdAt?: number;
  updatedAt?: number;
  likeCount?: number;
  weeklyLikeCount?: number;
  likedByMe?: boolean;
}

export interface PhotoRecord {
  id: string;
  caption?: string;
  location?: string;
  date?: string;
  alt: string;
  imageUrl: string;
  storagePath?: string;
  width: number;
  height: number;
  variant: SketchVariant;
  sortOrder: number;
  published: boolean;
  createdAt?: number;
  updatedAt?: number;
}

export type RecommendationCategory = 'artist' | 'album';

export interface RecommendationRecord {
  id: string;
  category?: RecommendationCategory;
  album: string;
  artist: string;
  year?: string;
  city?: string;
  members?: string;
  coverUrl: string;
  storagePath?: string;
  rating: number;
  note?: string;
  listenUrl?: string;
  spotifyUrl?: string;
  soundcloudUrl?: string;
  instagramUrl?: string;
  bandLinks?: ExternalLinkItem[];
  bandPhotos?: MediaPhotoItem[];
  discography?: DiscographyItem[];
  previewTrack?: PreviewTrack | null;
  width: number;
  height: number;
  variant: SketchVariant;
  sortOrder: number;
  published: boolean;
  featured?: boolean;
  createdAt?: number;
  updatedAt?: number;
}

export type SignatureStroke = Array<[number, number]>;

export interface GuestbookEntryRecord {
  id: string;
  author: string;
  location?: string;
  message: string;
  signatureStrokes: SignatureStroke[];
  variant: SketchVariant;
  published: boolean;
  createdAt: number;
  userId?: string;
  username?: string;
  avatarUrl?: string;
}

export type CommentTargetType = 'artwork' | 'recommendation' | 'blog';

export type VisitorAccentInk = 'crimson' | 'cobalt' | 'ochre' | 'graphite';

export interface CommentRecord {
  id: string;
  targetType: CommentTargetType;
  targetId: string;
  parentId?: string;
  userId: string;
  username: string;
  displayName: string;
  avatarUrl?: string;
  accentInk?: VisitorAccentInk;
  body: string;
  published: boolean;
  createdAt: number;
  updatedAt?: number;
  isOwner?: boolean;
  isSiteAuthor?: boolean;
}

export interface AdminCommentRecord extends CommentRecord {
  targetLabel: string;
}

export interface CommentCountsMap {
  artwork: Record<string, number>;
  recommendation: Record<string, number>;
  blog: Record<string, number>;
}

export interface BlogGalleryImage {
  url: string;
  storagePath?: string;
  width: number;
  height: number;
  caption?: string;
}

export interface BlogPostRecord {
  id: string;
  slug: string;
  title: string;
  body: string;
  mood: string;
  listeningTo: string;
  imageUrl: string;
  storagePath: string;
  width: number;
  height: number;
  tags: string[];
  gallery: BlogGalleryImage[];
  previewTrack?: PreviewTrack | null;
  variant: SketchVariant;
  pinned: boolean;
  published: boolean;
  createdAt: number;
  updatedAt: number;
  likeCount: number;
  likedByMe: boolean;
  bookmarkedByMe?: boolean;
  commentCount: number;
}

export interface BlogPostInput {
  title: string;
  body: string;
  mood?: string;
  listeningTo?: string;
  imageUrl?: string;
  storagePath?: string;
  width?: number;
  height?: number;
  tags?: string[];
  gallery?: BlogGalleryImage[];
  previewTrack?: PreviewTrack | null;
  variant?: SketchVariant;
  pinned?: boolean;
  published?: boolean;
}

export type BookmarkTargetType = 'artwork' | 'blog';

export interface SavedProfileItem {
  id: string;
  targetType: BookmarkTargetType;
  targetId: string;
  title: string;
  slug: string;
  imageUrl: string;
  excerpt: string;
  mood: string;
  savedAt: number;
}

export interface VisitorNotificationRecord {
  id: string;
  kind: 'comment_reply' | 'qa_answered';
  actorUsername: string;
  actorDisplayName: string;
  actorAvatarUrl: string;
  targetType: string;
  targetId: string;
  targetSlug: string;
  targetLabel: string;
  excerpt: string;
  readAt: number;
  createdAt: number;
}

export interface DiaryQuestionRecord {
  id: string;
  userId: string;
  authorUsername: string;
  authorDisplayName: string;
  authorAvatarUrl: string;
  authorAccentInk?: VisitorAccentInk;
  question: string;
  answer: string;
  published: boolean;
  answeredAt: number;
  createdAt: number;
}

export interface GuestbookSubmissionInput {
  author: string;
  location?: string;
  message: string;
  signatureStrokes?: SignatureStroke[];
  variant?: SketchVariant;
  website?: string;
}

export interface ArtistProfileRecord {
  displayName: string;
  role: string;
  city: string;
  bio: string;
  avatarUrl: string;
  avatarStoragePath: string;
  avatarWidth: number;
  avatarHeight: number;
  contactEmail: string;
  instagramUrl: string;
  links: ExternalLinkItem[];
  updatedAt?: number;
}

export const EMPTY_ARTIST_PROFILE: ArtistProfileRecord = {
  displayName: '',
  role: '',
  city: '',
  bio: '',
  avatarUrl: '',
  avatarStoragePath: '',
  avatarWidth: 0,
  avatarHeight: 0,
  contactEmail: '',
  instagramUrl: '',
  links: [],
  updatedAt: 0,
};

export type PortfolioCollectionName =
  | 'artworks'
  | 'photos'
  | 'recommendations';

function sanitizeVariant(value?: string): SketchVariant {
  if (value && VALID_VARIANTS.includes(value as SketchVariant)) {
    return value as SketchVariant;
  }
  return 'a';
}

function clampDimension(value: number): number {
  const rounded = Math.round(Number.isFinite(value) ? value : 1200);
  return Math.max(1, Math.min(FIELD_LIMITS.maxDimension, rounded));
}

function clampSortOrder(value: number): number {
  const n = Math.round(Number.isFinite(value) ? value : 0);
  return Math.max(0, Math.min(1000000, n));
}

function clampString(value: string | undefined, max: number): string {
  return (value ?? '').trim().slice(0, max);
}

function sortRecords<T extends { sortOrder: number; createdAt?: number }>(
  items: T[],
): T[] {
  return [...items].sort((a, b) => {
    if (a.sortOrder !== b.sortOrder) {
      return a.sortOrder - b.sortOrder;
    }
    return (a.createdAt ?? 0) - (b.createdAt ?? 0);
  });
}

export function extractImageDimensionsFromFile(
  file: File,
): Promise<{ width: number; height: number }> {
  return new Promise((resolve) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const dims = {
        width: clampDimension(img.naturalWidth || 1200),
        height: clampDimension(img.naturalHeight || 1200),
      };
      URL.revokeObjectURL(objectUrl);
      resolve(dims);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      resolve({ width: 1200, height: 1200 });
    };
    img.src = objectUrl;
  });
}

export function extractImageDimensionsFromUrl(
  url: string,
): Promise<{ width: number; height: number }> {
  return new Promise((resolve) => {
    const img = new Image();
    img.referrerPolicy = 'no-referrer';
    img.onload = () => {
      resolve({
        width: clampDimension(img.naturalWidth || 1200),
        height: clampDimension(img.naturalHeight || 1200),
      });
    };
    img.onerror = () => {
      resolve({ width: 1200, height: 1200 });
    };
    img.src = url;
  });
}

export function validateImageFile(file: File): string | null {
  const type = (file.type || '').toLowerCase();
  const isSvg = type === 'image/svg+xml' || /\.svg$/i.test(file.name);
  const isValidImage =
    !isSvg &&
    (type.startsWith('image/') ||
      (!type && RASTER_IMAGE_EXT_PATTERN.test(file.name)));

  if (!isValidImage) {
    return 'Formato não suportado. Envie uma imagem PNG, JPG, WebP, GIF ou AVIF.';
  }
  if (file.size > FIELD_LIMITS.maxUploadBytes) {
    return 'Arquivo acima do limite de 25 MB.';
  }
  return null;
}

export function validateImageUrl(url: string): string | null {
  const trimmed = url.trim();
  if (!trimmed) {
    return 'Selecione uma imagem do computador.';
  }
  if (trimmed.length > FIELD_LIMITS.imageUrl) {
    return 'A referência da imagem excede o limite permitido.';
  }
  if (!IMAGE_URL_PATTERN.test(trimmed)) {
    return 'Referência de imagem inválida.';
  }
  return null;
}

export function normalizeInstagramUrl(value?: string): string {
  const trimmed = (value ?? '').replace(/[\r\n]+/g, '').trim();
  if (!trimmed) return '';
  if (/^https:\/\//i.test(trimmed)) {
    return trimmed
      .replace(/^https:\/\//i, 'https://')
      .slice(0, FIELD_LIMITS.listenUrl);
  }
  if (/^http:\/\//i.test(trimmed)) {
    return trimmed
      .replace(/^http:\/\//i, 'https://')
      .slice(0, FIELD_LIMITS.listenUrl);
  }
  const handle = trimmed
    .replace(/^@/, '')
    .replace(/^(www\.)?instagram\.com\//i, '')
    .replace(/\/+$/, '');
  if (!handle) return '';
  return `https://instagram.com/${handle}`.slice(0, FIELD_LIMITS.listenUrl);
}

export function normalizeHttpsUrl(value?: string): string {
  const trimmed = (value ?? '').replace(/[\r\n]+/g, '').trim();
  if (!trimmed) return '';
  if (/^https:\/\//i.test(trimmed)) {
    return trimmed
      .replace(/^https:\/\//i, 'https://')
      .slice(0, FIELD_LIMITS.listenUrl);
  }
  if (/^http:\/\//i.test(trimmed)) {
    return trimmed
      .replace(/^http:\/\//i, 'https://')
      .slice(0, FIELD_LIMITS.listenUrl);
  }
  if (
    !/^[a-zA-Z][a-zA-Z0-9+.-]*:/i.test(trimmed) &&
    !/\s/.test(trimmed) &&
    trimmed.includes('.')
  ) {
    return `https://${trimmed}`.slice(0, FIELD_LIMITS.listenUrl);
  }
  return trimmed.slice(0, FIELD_LIMITS.listenUrl);
}

export function validateOptionalHttpsUrl(
  url: string,
  fieldLabel = 'O link',
): string | null {
  const trimmed = normalizeHttpsUrl(url);
  if (!trimmed) return null;
  if (trimmed.length > FIELD_LIMITS.listenUrl) {
    return `${fieldLabel} excede o limite permitido.`;
  }
  if (!OPTIONAL_HTTPS_URL_PATTERN.test(trimmed)) {
    return `${fieldLabel} precisa começar com https://.`;
  }
  return null;
}

export function validateOptionalListenUrl(url: string): string | null {
  return validateOptionalHttpsUrl(url, 'O link para ouvir');
}

function sanitizeLinkList(
  items: ExternalLinkItem[] | undefined,
  maxItems: number,
): ExternalLinkItem[] {
  if (!Array.isArray(items)) return [];
  const cleaned: ExternalLinkItem[] = [];
  for (const item of items) {
    if (cleaned.length >= maxItems) break;
    const url = normalizeHttpsUrl(item.url);
    if (!url || !OPTIONAL_HTTPS_URL_PATTERN.test(url)) continue;
    const fallbackLabel = url
      .replace(/^https:\/\/(www\.)?/i, '')
      .split('/')[0]
      .slice(0, FIELD_LIMITS.linkLabel);
    const label =
      clampString(item.label, FIELD_LIMITS.linkLabel) || fallbackLabel || 'Link';
    cleaned.push({ label, url });
  }
  return cleaned;
}

function sanitizeMediaList(
  items: MediaPhotoItem[] | undefined,
  maxItems: number,
): MediaPhotoItem[] {
  if (!Array.isArray(items)) return [];
  const cleaned: MediaPhotoItem[] = [];
  for (const item of items) {
    if (cleaned.length >= maxItems) break;
    const imageUrl = (item.imageUrl ?? '')
      .trim()
      .slice(0, FIELD_LIMITS.imageUrl);
    if (!imageUrl || !IMAGE_URL_PATTERN.test(imageUrl)) continue;
    cleaned.push({
      imageUrl,
      storagePath: clampString(item.storagePath, FIELD_LIMITS.storagePath),
      caption: clampString(item.caption, FIELD_LIMITS.caption),
    });
  }
  return cleaned;
}

function sanitizeDiscographyList(
  items: DiscographyItem[] | undefined,
  maxItems: number,
): DiscographyItem[] {
  if (!Array.isArray(items)) return [];
  const cleaned: DiscographyItem[] = [];
  for (const item of items) {
    if (cleaned.length >= maxItems) break;
    const title = clampString(item.title, FIELD_LIMITS.album);
    if (!title) continue;
    const coverUrlRaw = (item.coverUrl ?? '')
      .trim()
      .slice(0, FIELD_LIMITS.imageUrl);
    const coverUrl =
      coverUrlRaw && IMAGE_URL_PATTERN.test(coverUrlRaw) ? coverUrlRaw : '';
    const listenUrlRaw = normalizeHttpsUrl(item.listenUrl);
    const listenUrl =
      listenUrlRaw && OPTIONAL_HTTPS_URL_PATTERN.test(listenUrlRaw)
        ? listenUrlRaw
        : '';
    cleaned.push({
      title,
      releaseType: item.releaseType === 'single' ? 'single' : 'album',
      year: clampString(item.year, FIELD_LIMITS.year),
      coverUrl,
      storagePath: clampString(item.storagePath, FIELD_LIMITS.storagePath),
      listenUrl,
    });
  }
  return cleaned;
}

export function collectRecommendationStoragePaths(
  item: Pick<
    RecommendationRecord,
    'storagePath' | 'coverUrl' | 'bandPhotos' | 'discography'
  >,
): string[] {
  const paths = new Set<string>();
  const addRef = (refPath?: string) => {
    if (!refPath) return;
    const mediaId = extractMediaId(refPath);
    if (mediaId) {
      paths.add(`media/${mediaId}`);
    } else if (refPath.trim()) {
      paths.add(refPath.trim());
    }
  };
  addRef(item.storagePath);
  if (item.coverUrl && extractMediaId(item.coverUrl)) addRef(item.coverUrl);
  for (const photo of item.bandPhotos ?? []) {
    addRef(photo.storagePath);
    if (photo.imageUrl && extractMediaId(photo.imageUrl)) addRef(photo.imageUrl);
  }
  for (const disc of item.discography ?? []) {
    addRef(disc.storagePath);
    if (disc.coverUrl && extractMediaId(disc.coverUrl)) addRef(disc.coverUrl);
  }
  return Array.from(paths);
}

export async function uploadPortfolioImage(
  file: File,
  published: boolean,
  onProgress?: (percent: number) => void,
): Promise<{ url: string; storagePath: string; width: number; height: number }> {
  const validationError = validateImageFile(file);
  if (validationError) {
    throw new Error(validationError);
  }
  return uploadImageToMediaCollection(file, published, onProgress);
}

async function deleteStoredImageIfPresent(storagePath?: string): Promise<void> {
  if (!storagePath) return;
  if (extractMediaId(storagePath)) {
    await deleteMediaAsset(storagePath);
  }
}

// ============================================================================
// Cache em memória + sessionStorage (stale-while-revalidate) + Bootstrap único
// ============================================================================
const PUBLIC_CACHE_STORAGE_KEY = 'fr0ggyart-public-cache-v1';
const CACHE_FRESH_TTL_MS = 20_000;

interface PublicPortfolioCache {
  artworks: ArtworkRecord[] | null;
  photos: PhotoRecord[] | null;
  recommendations: RecommendationRecord[] | null;
  listening: ListeningSettingsRecord | null;
  about: ArtistProfileRecord | null;
  timestamps: {
    artworks: number;
    photos: number;
    recommendations: number;
    listening: number;
    about: number;
  };
}

function normalizeArtistProfileRecord(raw: unknown): ArtistProfileRecord {
  if (!raw || typeof raw !== 'object') {
    return { ...EMPTY_ARTIST_PROFILE, links: [] };
  }
  const obj = raw as Record<string, unknown>;
  const rawLinks = Array.isArray(obj.links)
    ? (obj.links as ExternalLinkItem[])
    : [];
  const avatarUrlRaw =
    typeof obj.avatarUrl === 'string'
      ? obj.avatarUrl.trim().slice(0, FIELD_LIMITS.imageUrl)
      : '';
  const avatarUrl =
    avatarUrlRaw && IMAGE_URL_PATTERN.test(avatarUrlRaw) ? avatarUrlRaw : '';

  return {
    displayName:
      typeof obj.displayName === 'string'
        ? clampString(obj.displayName, FIELD_LIMITS.aboutDisplayName)
        : '',
    role:
      typeof obj.role === 'string'
        ? clampString(obj.role, FIELD_LIMITS.aboutRole)
        : '',
    city:
      typeof obj.city === 'string'
        ? clampString(obj.city, FIELD_LIMITS.city)
        : '',
    bio:
      typeof obj.bio === 'string'
        ? obj.bio.trim().slice(0, FIELD_LIMITS.aboutBio)
        : '',
    avatarUrl,
    avatarStoragePath:
      typeof obj.avatarStoragePath === 'string'
        ? clampString(obj.avatarStoragePath, FIELD_LIMITS.storagePath)
        : '',
    avatarWidth:
      typeof obj.avatarWidth === 'number' && obj.avatarWidth > 0
        ? clampDimension(obj.avatarWidth)
        : 0,
    avatarHeight:
      typeof obj.avatarHeight === 'number' && obj.avatarHeight > 0
        ? clampDimension(obj.avatarHeight)
        : 0,
    contactEmail:
      typeof obj.contactEmail === 'string'
        ? clampString(obj.contactEmail, FIELD_LIMITS.aboutEmail)
        : '',
    instagramUrl:
      typeof obj.instagramUrl === 'string'
        ? normalizeInstagramUrl(obj.instagramUrl)
        : '',
    links: sanitizeLinkList(rawLinks, FIELD_LIMITS.maxAboutLinks),
    updatedAt: typeof obj.updatedAt === 'number' ? obj.updatedAt : 0,
  };
}

function readInitialSessionCache(): PublicPortfolioCache {
  const empty: PublicPortfolioCache = {
    artworks: null,
    photos: null,
    recommendations: null,
    listening: null,
    about: null,
    timestamps: {
      artworks: 0,
      photos: 0,
      recommendations: 0,
      listening: 0,
      about: 0,
    },
  };
  if (typeof window === 'undefined') return empty;
  try {
    const raw = window.sessionStorage.getItem(PUBLIC_CACHE_STORAGE_KEY);
    if (!raw) return empty;
    const parsed = JSON.parse(raw) as Partial<PublicPortfolioCache>;
    return {
      artworks: Array.isArray(parsed.artworks) ? parsed.artworks : null,
      photos: Array.isArray(parsed.photos) ? parsed.photos : null,
      recommendations: Array.isArray(parsed.recommendations)
        ? parsed.recommendations
        : null,
      listening:
        parsed.listening &&
        typeof parsed.listening.listenbrainzUsername === 'string'
          ? parsed.listening
          : null,
      about:
        parsed.about && typeof parsed.about === 'object'
          ? normalizeArtistProfileRecord(parsed.about)
          : null,
      // Marca timestamps como 0 para sempre revalidar em segundo plano após reload da página
      timestamps: {
        artworks: 0,
        photos: 0,
        recommendations: 0,
        listening: 0,
        about: 0,
      },
    };
  } catch {
    return empty;
  }
}

const publicCache: PublicPortfolioCache = readInitialSessionCache();
let bootstrapInFlight: Promise<void> | null = null;

type PublicCacheTopic = PortfolioCollectionName | 'listening' | 'about';
const cacheHydratedListeners = new Map<PublicCacheTopic, Set<() => void>>();

function subscribeCacheHydrated(
  topic: PublicCacheTopic,
  listener: () => void,
): () => void {
  let set = cacheHydratedListeners.get(topic);
  if (!set) {
    set = new Set();
    cacheHydratedListeners.set(topic, set);
  }
  set.add(listener);
  return () => {
    set?.delete(listener);
  };
}

function notifyCacheHydrated(topic: PublicCacheTopic): void {
  const set = cacheHydratedListeners.get(topic);
  if (!set) return;
  for (const listener of set) {
    listener();
  }
}

function persistSessionCache(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(
      PUBLIC_CACHE_STORAGE_KEY,
      JSON.stringify({
        artworks: publicCache.artworks,
        photos: publicCache.photos,
        recommendations: publicCache.recommendations,
        listening: publicCache.listening,
        about: publicCache.about,
      }),
    );
  } catch {
    // Ignora caso sessionStorage esteja cheio ou bloqueado
  }
}

function invalidatePublicTopicCache(topic: PublicCacheTopic): void {
  publicCache.timestamps[topic] = 0;
  notifyTopicChanged(topic);
}

export function hasCachedPublishedArtworks(): boolean {
  return publicCache.artworks !== null;
}

export function getCachedPublishedArtworks(): ArtworkRecord[] {
  return publicCache.artworks ?? [];
}

export function getCachedPublishedPhotos(): PhotoRecord[] {
  return publicCache.photos ?? [];
}

export function hasCachedPublishedRecommendations(): boolean {
  return publicCache.recommendations !== null;
}

export function getCachedPublishedRecommendations(): RecommendationRecord[] {
  return publicCache.recommendations ?? [];
}

export function getCachedListeningSettings(): ListeningSettingsRecord | null {
  return publicCache.listening;
}

export function hasCachedArtistProfile(): boolean {
  return publicCache.about !== null;
}

export function getCachedArtistProfile(): ArtistProfileRecord {
  return publicCache.about ?? EMPTY_ARTIST_PROFILE;
}

/**
 * Busca todo o conteúdo público em 1 única requisição paralela (/api/bootstrap)
 * durante a tela de carregamento e pré-aquece as imagens principais no navegador.
 */
export function prefetchPublicPortfolio(): Promise<void> {
  const now = Date.now();
  const allFresh =
    publicCache.artworks !== null &&
    publicCache.photos !== null &&
    publicCache.recommendations !== null &&
    publicCache.listening !== null &&
    publicCache.about !== null &&
    now - publicCache.timestamps.artworks < CACHE_FRESH_TTL_MS &&
    now - publicCache.timestamps.photos < CACHE_FRESH_TTL_MS &&
    now - publicCache.timestamps.recommendations < CACHE_FRESH_TTL_MS &&
    now - publicCache.timestamps.listening < CACHE_FRESH_TTL_MS &&
    now - publicCache.timestamps.about < CACHE_FRESH_TTL_MS;

  if (allFresh) {
    return Promise.resolve();
  }

  if (bootstrapInFlight) {
    return bootstrapInFlight;
  }

  bootstrapInFlight = (async () => {
    try {
      const data = await apiFetch<{
        artworks?: ArtworkRecord[];
        photos?: PhotoRecord[];
        recommendations?: RecommendationRecord[];
        listening?: { listenbrainzUsername?: unknown };
        about?: unknown;
        commentCounts?: {
          artwork?: Record<string, number>;
          recommendation?: Record<string, number>;
          blog?: Record<string, number>;
        };
        latestDiaryPublishedAt?: number;
      }>('/api/bootstrap');

      const ts = Date.now();
      const artworks = sortRecords(
        Array.isArray(data?.artworks) ? data.artworks : [],
      );
      const photos = sortRecords(
        Array.isArray(data?.photos) ? data.photos : [],
      );
      const recommendations = sortRecords(
        Array.isArray(data?.recommendations) ? data.recommendations : [],
      );
      const username =
        typeof data?.listening?.listenbrainzUsername === 'string'
          ? normalizeListenBrainzUsername(data.listening.listenbrainzUsername)
          : '';
      const about = normalizeArtistProfileRecord(data?.about);

      publicCache.artworks = artworks;
      publicCache.photos = photos;
      publicCache.recommendations = recommendations;
      publicCache.listening = { listenbrainzUsername: username };
      publicCache.about = about;
      publicCache.timestamps.artworks = ts;
      publicCache.timestamps.photos = ts;
      publicCache.timestamps.recommendations = ts;
      publicCache.timestamps.listening = ts;
      publicCache.timestamps.about = ts;
      hydrateCommentCounts(data?.commentCounts);
      if (typeof data?.latestDiaryPublishedAt === 'number') {
        updateLatestDiaryPublishedAt(data.latestDiaryPublishedAt);
      }
      persistSessionCache();

      // Notifica assinantes já montados (evita tela vazia caso o fetch individual tenha falhado antes do bootstrap)
      notifyCacheHydrated('artworks');
      notifyCacheHydrated('photos');
      notifyCacheHydrated('recommendations');
      notifyCacheHydrated('listening');
      notifyCacheHydrated('about');

      // Pré-aquece as primeiras imagens em paralelo enquanto o usuário ainda vê o loading ou navega
      preloadImageSources([
        ...artworks.slice(0, 3).map((a) => a.imageUrl),
        ...photos.slice(0, 4).map((p) => p.imageUrl),
        ...recommendations.slice(0, 6).map((r) => r.coverUrl),
        ...(about.avatarUrl ? [about.avatarUrl] : []),
      ]);
    } catch {
      // Fallback silencioso: cada página ainda consulta seu endpoint individual
    } finally {
      bootstrapInFlight = null;
    }
  })();

  return bootstrapInFlight;
}

// ============================================================================
// Assinaturas reativas via API SQL (públicas com SWR + admin sempre fresco)
// ============================================================================
function subscribePublicCollection<
  T extends { id: string; sortOrder: number; createdAt?: number },
>(
  topic: PortfolioCollectionName,
  endpoint: string,
  getCached: () => T[] | null,
  setCached: (items: T[], ts: number) => void,
  onData: (items: T[]) => void,
  onError?: (error: Error) => void,
): () => void {
  let active = true;
  let retryTimer = 0;

  const cached = getCached();
  if (cached !== null) {
    onData(cached);
  }

  const load = async (forceFresh = false, attempt = 0) => {
    try {
      if (!forceFresh && bootstrapInFlight) {
        await bootstrapInFlight;
        if (!active) return;
        const afterBootstrap = getCached();
        if (
          afterBootstrap !== null &&
          Date.now() - publicCache.timestamps[topic] < CACHE_FRESH_TTL_MS
        ) {
          onData(afterBootstrap);
          return;
        }
      }

      if (
        !forceFresh &&
        getCached() !== null &&
        Date.now() - publicCache.timestamps[topic] < CACHE_FRESH_TTL_MS
      ) {
        const current = getCached();
        if (current !== null) {
          onData(current);
        }
        return;
      }

      const url = forceFresh ? `${endpoint}?fresh=1` : endpoint;
      const res = await apiFetch<{ items: T[] }>(url, {
        cache: forceFresh ? 'no-store' : 'default',
      });
      if (!active) return;
      const sorted = sortRecords(Array.isArray(res?.items) ? res.items : []);
      setCached(sorted, Date.now());
      persistSessionCache();
      onData(sorted);
    } catch (error) {
      if (!active) return;
      if (attempt === 0) {
        retryTimer = window.setTimeout(() => {
          if (active) {
            void load(forceFresh, 1);
          }
        }, 850);
        return;
      }
      onError?.(error instanceof Error ? error : new Error(String(error)));
    }
  };

  void load(false, 0);
  const unsubscribeTopic = subscribeTopicChange(topic, () => {
    void load(true, 0);
  });
  const unsubscribeHydrated = subscribeCacheHydrated(topic, () => {
    if (!active) return;
    const latest = getCached();
    if (latest !== null) {
      onData(latest);
    }
  });

  return () => {
    active = false;
    window.clearTimeout(retryTimer);
    unsubscribeTopic();
    unsubscribeHydrated();
  };
}

function subscribeAdminCollectionEndpoint<
  T extends { id: string; sortOrder: number; createdAt?: number },
>(
  topic: PortfolioCollectionName,
  endpoint: string,
  onData: (items: T[]) => void,
  onError?: (error: Error) => void,
): () => void {
  let active = true;

  const load = async () => {
    try {
      const res = await apiFetch<{ items: T[] }>(endpoint, {
        requireAuth: true,
        cache: 'no-store',
      });
      if (!active) return;
      onData(sortRecords(Array.isArray(res?.items) ? res.items : []));
    } catch (error) {
      if (!active) return;
      onError?.(error instanceof Error ? error : new Error(String(error)));
    }
  };

  void load();
  const unsubscribeTopic = subscribeTopicChange(topic, () => {
    void load();
  });

  return () => {
    active = false;
    unsubscribeTopic();
  };
}

export function subscribePublishedArtworks(
  onData: (items: ArtworkRecord[]) => void,
  onError?: (error: Error) => void,
): () => void {
  return subscribePublicCollection(
    'artworks',
    '/api/artworks',
    () => publicCache.artworks,
    (items, ts) => {
      publicCache.artworks = items;
      publicCache.timestamps.artworks = ts;
    },
    onData,
    onError,
  );
}

export function subscribePublishedPhotos(
  onData: (items: PhotoRecord[]) => void,
  onError?: (error: Error) => void,
): () => void {
  return subscribePublicCollection(
    'photos',
    '/api/photos',
    () => publicCache.photos,
    (items, ts) => {
      publicCache.photos = items;
      publicCache.timestamps.photos = ts;
    },
    onData,
    onError,
  );
}

export function subscribePublishedRecommendations(
  onData: (items: RecommendationRecord[]) => void,
  onError?: (error: Error) => void,
): () => void {
  return subscribePublicCollection(
    'recommendations',
    '/api/recommendations',
    () => publicCache.recommendations,
    (items, ts) => {
      publicCache.recommendations = items;
      publicCache.timestamps.recommendations = ts;
    },
    onData,
    onError,
  );
}

export function subscribeAllCollectionAdmin<
  T extends { id: string; sortOrder: number; createdAt?: number },
>(
  collectionName: PortfolioCollectionName,
  onData: (items: T[]) => void,
  onError?: (error: Error) => void,
): () => void {
  return subscribeAdminCollectionEndpoint(
    collectionName,
    `/api/admin/${collectionName}`,
    onData,
    onError,
  );
}

// ============================================================================
// CRUD — Artes
// ============================================================================
export interface ArtworkInput {
  title?: string;
  alt: string;
  imageUrl: string;
  storagePath?: string;
  width: number;
  height: number;
  variant: SketchVariant;
  sortOrder: number;
  published: boolean;
  featured?: boolean;
}

export async function createArtwork(input: ArtworkInput): Promise<string> {
  const urlErr = validateImageUrl(input.imageUrl);
  if (urlErr) throw new Error(urlErr);

  const title = clampString(input.title, FIELD_LIMITS.title);
  const alt =
    clampString(input.alt, FIELD_LIMITS.alt) || title || 'Arte do mural';

  const res = await apiFetch<{ id: string }>('/api/artworks', {
    method: 'POST',
    requireAuth: true,
    body: {
      title,
      alt,
      imageUrl: input.imageUrl.trim(),
      storagePath: clampString(input.storagePath, FIELD_LIMITS.storagePath),
      width: clampDimension(input.width),
      height: clampDimension(input.height),
      variant: sanitizeVariant(input.variant),
      sortOrder: clampSortOrder(input.sortOrder),
      published: Boolean(input.published),
      featured: Boolean(input.featured),
    },
  });

  await syncMediaPublished(input.storagePath, Boolean(input.published));
  invalidatePublicTopicCache('artworks');
  return res.id;
}

export async function updateArtwork(
  id: string,
  input: ArtworkInput,
  previousStoragePath?: string,
): Promise<void> {
  const urlErr = validateImageUrl(input.imageUrl);
  if (urlErr) throw new Error(urlErr);

  const title = clampString(input.title, FIELD_LIMITS.title);
  const alt =
    clampString(input.alt, FIELD_LIMITS.alt) || title || 'Arte do mural';
  const nextStoragePath = clampString(
    input.storagePath,
    FIELD_LIMITS.storagePath,
  );
  const nextPublished = Boolean(input.published);

  await apiFetch(`/api/artworks/${encodeURIComponent(id)}`, {
    method: 'PUT',
    requireAuth: true,
    body: {
      title,
      alt,
      imageUrl: input.imageUrl.trim(),
      storagePath: nextStoragePath,
      width: clampDimension(input.width),
      height: clampDimension(input.height),
      variant: sanitizeVariant(input.variant),
      sortOrder: clampSortOrder(input.sortOrder),
      published: nextPublished,
      featured: Boolean(input.featured),
    },
  });

  await syncMediaPublished(nextStoragePath, nextPublished);
  if (previousStoragePath && previousStoragePath !== nextStoragePath) {
    await deleteStoredImageIfPresent(previousStoragePath);
  }
  invalidatePublicTopicCache('artworks');
}

export async function toggleArtworkFeatured(
  id: string,
  featured: boolean,
): Promise<void> {
  await apiFetch(`/api/artworks/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    requireAuth: true,
    body: { featured },
  });
  invalidatePublicTopicCache('artworks');
}

export async function deleteArtwork(item: ArtworkRecord): Promise<void> {
  await apiFetch(`/api/artworks/${encodeURIComponent(item.id)}`, {
    method: 'DELETE',
    requireAuth: true,
  });
  await deleteStoredImageIfPresent(item.storagePath);
  invalidatePublicTopicCache('artworks');
}

export async function toggleArtworkLike(
  artworkId: string,
): Promise<{ liked: boolean; likeCount: number; weeklyLikeCount: number }> {
  const res = await apiFetch<{
    liked: boolean;
    likeCount: number;
    weeklyLikeCount: number;
  }>(`/api/artworks/${encodeURIComponent(artworkId)}/like`, {
    method: 'POST',
    cache: 'no-store',
  });
  if (publicCache.artworks) {
    publicCache.artworks = publicCache.artworks.map((item) =>
      item.id === artworkId
        ? {
            ...item,
            likedByMe: res.liked,
            likeCount: res.likeCount,
            weeklyLikeCount: res.weeklyLikeCount,
          }
        : item,
    );
    persistSessionCache();
    notifyCacheHydrated('artworks');
  }
  return res;
}

export function invalidateArtworksLikeState(): void {
  invalidatePublicTopicCache('artworks');
}

// ============================================================================
// CRUD — Fotos
// ============================================================================
export interface PhotoInput {
  caption?: string;
  location?: string;
  date?: string;
  alt: string;
  imageUrl: string;
  storagePath?: string;
  width: number;
  height: number;
  variant: SketchVariant;
  sortOrder: number;
  published: boolean;
}

export async function createPhoto(input: PhotoInput): Promise<string> {
  const urlErr = validateImageUrl(input.imageUrl);
  if (urlErr) throw new Error(urlErr);

  const caption = clampString(input.caption, FIELD_LIMITS.caption);
  const alt =
    clampString(input.alt, FIELD_LIMITS.alt) || caption || 'Fotografia da galeria';

  const res = await apiFetch<{ id: string }>('/api/photos', {
    method: 'POST',
    requireAuth: true,
    body: {
      caption,
      location: clampString(input.location, FIELD_LIMITS.location),
      date: clampString(input.date, FIELD_LIMITS.date),
      alt,
      imageUrl: input.imageUrl.trim(),
      storagePath: clampString(input.storagePath, FIELD_LIMITS.storagePath),
      width: clampDimension(input.width),
      height: clampDimension(input.height),
      variant: sanitizeVariant(input.variant),
      sortOrder: clampSortOrder(input.sortOrder),
      published: Boolean(input.published),
    },
  });

  await syncMediaPublished(input.storagePath, Boolean(input.published));
  invalidatePublicTopicCache('photos');
  return res.id;
}

export async function updatePhoto(
  id: string,
  input: PhotoInput,
  previousStoragePath?: string,
): Promise<void> {
  const urlErr = validateImageUrl(input.imageUrl);
  if (urlErr) throw new Error(urlErr);

  const caption = clampString(input.caption, FIELD_LIMITS.caption);
  const alt =
    clampString(input.alt, FIELD_LIMITS.alt) || caption || 'Fotografia da galeria';
  const nextStoragePath = clampString(
    input.storagePath,
    FIELD_LIMITS.storagePath,
  );
  const nextPublished = Boolean(input.published);

  await apiFetch(`/api/photos/${encodeURIComponent(id)}`, {
    method: 'PUT',
    requireAuth: true,
    body: {
      caption,
      location: clampString(input.location, FIELD_LIMITS.location),
      date: clampString(input.date, FIELD_LIMITS.date),
      alt,
      imageUrl: input.imageUrl.trim(),
      storagePath: nextStoragePath,
      width: clampDimension(input.width),
      height: clampDimension(input.height),
      variant: sanitizeVariant(input.variant),
      sortOrder: clampSortOrder(input.sortOrder),
      published: nextPublished,
    },
  });

  await syncMediaPublished(nextStoragePath, nextPublished);
  if (previousStoragePath && previousStoragePath !== nextStoragePath) {
    await deleteStoredImageIfPresent(previousStoragePath);
  }
  invalidatePublicTopicCache('photos');
}

export async function deletePhoto(item: PhotoRecord): Promise<void> {
  await apiFetch(`/api/photos/${encodeURIComponent(item.id)}`, {
    method: 'DELETE',
    requireAuth: true,
  });
  await deleteStoredImageIfPresent(item.storagePath);
  invalidatePublicTopicCache('photos');
}

// ============================================================================
// CRUD — Recomendações / Bandas & Álbuns
// ============================================================================
export interface RecommendationInput {
  category?: RecommendationCategory;
  album: string;
  artist: string;
  year?: string;
  city?: string;
  members?: string;
  coverUrl: string;
  storagePath?: string;
  rating: number;
  note?: string;
  listenUrl?: string;
  spotifyUrl?: string;
  soundcloudUrl?: string;
  instagramUrl?: string;
  bandLinks?: ExternalLinkItem[];
  bandPhotos?: MediaPhotoItem[];
  discography?: DiscographyItem[];
  previewTrack?: PreviewTrack | null;
  width: number;
  height: number;
  variant: SketchVariant;
  sortOrder: number;
  published: boolean;
  featured?: boolean;
}

function sanitizeRecommendationCategory(
  value?: string,
): RecommendationCategory {
  return value === 'album' ? 'album' : 'artist';
}

function buildRecommendationFields(input: RecommendationInput) {
  const category = sanitizeRecommendationCategory(input.category);
  const artist = clampString(input.artist, FIELD_LIMITS.artist);
  if (!artist) throw new Error('Informe o nome da banda ou artista.');
  const rawAlbum = clampString(input.album, FIELD_LIMITS.album);
  if (category === 'album' && !rawAlbum) {
    throw new Error('Informe o nome do álbum.');
  }
  const album = rawAlbum || artist;

  const urlErr = validateImageUrl(input.coverUrl);
  if (urlErr) throw new Error(urlErr);

  const listenUrl = normalizeHttpsUrl(input.listenUrl);
  const spotifyUrl = normalizeHttpsUrl(input.spotifyUrl);
  const soundcloudUrl = normalizeHttpsUrl(input.soundcloudUrl);
  const instagramUrl = normalizeInstagramUrl(input.instagramUrl);

  const urlChecks: Array<[string, string]> = [
    [listenUrl, 'O link para ouvir'],
    [spotifyUrl, 'O link do Spotify'],
    [soundcloudUrl, 'O link do SoundCloud'],
    [instagramUrl, 'O Instagram da banda'],
  ];
  for (const [val, label] of urlChecks) {
    const err = validateOptionalHttpsUrl(val, label);
    if (err) throw new Error(err);
  }

  const rating = Math.max(1, Math.min(5, Math.round(input.rating || 5)));
  const bandLinks = sanitizeLinkList(input.bandLinks, FIELD_LIMITS.maxBandLinks);
  const bandPhotos = sanitizeMediaList(
    input.bandPhotos,
    FIELD_LIMITS.maxBandPhotos,
  );
  const discography = sanitizeDiscographyList(
    input.discography,
    FIELD_LIMITS.maxDiscography,
  );

  return {
    category,
    album,
    artist,
    year: clampString(input.year, FIELD_LIMITS.year),
    city: clampString(input.city, FIELD_LIMITS.city),
    members: clampString(input.members, FIELD_LIMITS.members),
    coverUrl: input.coverUrl.trim(),
    storagePath: clampString(input.storagePath, FIELD_LIMITS.storagePath),
    rating,
    note: clampString(input.note, FIELD_LIMITS.note),
    listenUrl,
    spotifyUrl,
    soundcloudUrl,
    instagramUrl,
    bandLinks,
    bandPhotos,
    discography,
    previewTrack: input.previewTrack ?? null,
    width: clampDimension(input.width),
    height: clampDimension(input.height),
    variant: sanitizeVariant(input.variant),
    sortOrder: clampSortOrder(input.sortOrder),
    published: Boolean(input.published),
    featured: Boolean(input.featured),
  };
}

export async function createRecommendation(
  input: RecommendationInput,
): Promise<string> {
  const fields = buildRecommendationFields(input);
  const res = await apiFetch<{ id: string }>('/api/recommendations', {
    method: 'POST',
    requireAuth: true,
    body: fields,
  });

  const mediaPaths = collectRecommendationStoragePaths(fields);
  await Promise.allSettled(
    mediaPaths.map((path) => syncMediaPublished(path, fields.published)),
  );
  invalidatePublicTopicCache('recommendations');
  return res.id;
}

export async function updateRecommendation(
  id: string,
  input: RecommendationInput,
  previousStoragePaths: string[] = [],
): Promise<void> {
  const fields = buildRecommendationFields(input);
  await apiFetch(`/api/recommendations/${encodeURIComponent(id)}`, {
    method: 'PUT',
    requireAuth: true,
    body: fields,
  });

  const nextPaths = collectRecommendationStoragePaths(fields);
  const nextSet = new Set(nextPaths);
  await Promise.allSettled(
    nextPaths.map((path) => syncMediaPublished(path, fields.published)),
  );
  const removedPaths = previousStoragePaths.filter((p) => p && !nextSet.has(p));
  await Promise.allSettled(
    removedPaths.map((path) => deleteStoredImageIfPresent(path)),
  );
  invalidatePublicTopicCache('recommendations');
}

export async function syncRecommendationBandPhotos(
  id: string,
  bandPhotos: MediaPhotoItem[],
  published: boolean,
  removedStoragePaths: string[] = [],
): Promise<MediaPhotoItem[]> {
  const sanitized = sanitizeMediaList(bandPhotos, FIELD_LIMITS.maxBandPhotos);
  await apiFetch(`/api/recommendations/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    requireAuth: true,
    body: { bandPhotos: sanitized },
  });

  const nextRefs = sanitized
    .map((p) => p.storagePath || p.imageUrl)
    .filter((refPath) => Boolean(extractMediaId(refPath)));
  await Promise.allSettled(
    nextRefs.map((refPath) => syncMediaPublished(refPath, published)),
  );
  await Promise.allSettled(
    removedStoragePaths.map((refPath) => deleteStoredImageIfPresent(refPath)),
  );
  invalidatePublicTopicCache('recommendations');
  return sanitized;
}

export async function syncRecommendationDiscography(
  id: string,
  discography: DiscographyItem[],
  published: boolean,
  removedStoragePaths: string[] = [],
): Promise<DiscographyItem[]> {
  const sanitized = sanitizeDiscographyList(
    discography,
    FIELD_LIMITS.maxDiscography,
  );
  await apiFetch(`/api/recommendations/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    requireAuth: true,
    body: { discography: sanitized },
  });

  const nextRefs = sanitized
    .map((d) => d.storagePath || d.coverUrl)
    .filter((refPath): refPath is string => Boolean(extractMediaId(refPath)));
  await Promise.allSettled(
    nextRefs.map((refPath) => syncMediaPublished(refPath, published)),
  );
  await Promise.allSettled(
    removedStoragePaths.map((refPath) => deleteStoredImageIfPresent(refPath)),
  );
  invalidatePublicTopicCache('recommendations');
  return sanitized;
}

export async function deleteRecommendation(
  item: RecommendationRecord,
): Promise<void> {
  await apiFetch(`/api/recommendations/${encodeURIComponent(item.id)}`, {
    method: 'DELETE',
    requireAuth: true,
  });
  const mediaPaths = collectRecommendationStoragePaths(item);
  await Promise.allSettled(
    mediaPaths.map((path) => deleteStoredImageIfPresent(path)),
  );
  invalidatePublicTopicCache('recommendations');
}

// ============================================================================
// Ações rápidas de curadoria (reordenar, publicar/ocultar e destacar)
// ============================================================================
export async function toggleRecommendationFeatured(
  id: string,
  featured: boolean,
): Promise<void> {
  await apiFetch(`/api/recommendations/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    requireAuth: true,
    body: { featured },
  });
  invalidatePublicTopicCache('recommendations');
}

export async function togglePublished(
  collectionName: PortfolioCollectionName,
  id: string,
  published: boolean,
  storagePaths?: string | string[],
): Promise<void> {
  await apiFetch(`/api/${collectionName}/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    requireAuth: true,
    body: { published },
  });
  const paths = Array.isArray(storagePaths)
    ? storagePaths
    : storagePaths
      ? [storagePaths]
      : [];
  await Promise.allSettled(
    paths.map((path) => syncMediaPublished(path, published)),
  );
  invalidatePublicTopicCache(collectionName);
}

export async function swapItemsOrder(
  collectionName: PortfolioCollectionName,
  items: Array<{ id: string; sortOrder: number }>,
  indexA: number,
  indexB: number,
): Promise<void> {
  if (
    indexA < 0 ||
    indexB < 0 ||
    indexA >= items.length ||
    indexB >= items.length ||
    indexA === indexB
  ) {
    return;
  }

  const reordered = [...items];
  const [moved] = reordered.splice(indexA, 1);
  reordered.splice(indexB, 0, moved);

  const order = reordered.map((item, idx) => ({
    id: item.id,
    sortOrder: (idx + 1) * 10,
  }));

  await apiFetch(`/api/${collectionName}/reorder`, {
    method: 'POST',
    requireAuth: true,
    body: { order },
  });
  invalidatePublicTopicCache(collectionName);
}

// ============================================================================
// Configurações públicas de escuta (ListenBrainz)
// ============================================================================
const LISTENBRAINZ_USERNAME_PATTERN = /^[a-zA-Z0-9._-]{0,64}$/;

export interface ListeningSettingsRecord {
  listenbrainzUsername: string;
}

export function normalizeListenBrainzUsername(raw: string): string {
  const cleaned = raw.trim().replace(/^@/, '');
  const profileMatch = cleaned.match(
    /^https?:\/\/(?:www\.)?listenbrainz\.org\/user\/([a-zA-Z0-9._-]{1,64})\/?.*$/i,
  );
  return (profileMatch ? profileMatch[1] : cleaned).slice(0, 64);
}

export function subscribeListeningSettings(
  onData: (settings: ListeningSettingsRecord | null) => void,
  onError?: (error: Error) => void,
): () => void {
  let active = true;

  if (publicCache.listening !== null) {
    onData(publicCache.listening);
  }

  const load = async (forceFresh = false) => {
    try {
      if (!forceFresh && bootstrapInFlight) {
        await bootstrapInFlight;
        if (!active) return;
        if (
          publicCache.listening !== null &&
          Date.now() - publicCache.timestamps.listening < CACHE_FRESH_TTL_MS
        ) {
          onData(publicCache.listening);
          return;
        }
      }

      if (
        !forceFresh &&
        publicCache.listening !== null &&
        Date.now() - publicCache.timestamps.listening < CACHE_FRESH_TTL_MS
      ) {
        return;
      }

      const data = await apiFetch<{ listenbrainzUsername?: unknown }>(
        forceFresh ? '/api/settings/listening?fresh=1' : '/api/settings/listening',
        { cache: forceFresh ? 'no-store' : 'default' },
      );
      if (!active) return;
      const username =
        typeof data?.listenbrainzUsername === 'string'
          ? normalizeListenBrainzUsername(data.listenbrainzUsername)
          : '';
      const next = { listenbrainzUsername: username };
      publicCache.listening = next;
      publicCache.timestamps.listening = Date.now();
      persistSessionCache();
      onData(next);
    } catch (error) {
      if (!active) return;
      if (onError) {
        onError(error instanceof Error ? error : new Error(String(error)));
      } else {
        onData({ listenbrainzUsername: '' });
      }
    }
  };

  void load(false);
  const unsubscribeTopic = subscribeTopicChange('listening', () => {
    void load(true);
  });

  return () => {
    active = false;
    unsubscribeTopic();
  };
}

export async function saveListeningSettings(rawUsername: string): Promise<string> {
  const normalized = normalizeListenBrainzUsername(rawUsername);
  if (!LISTENBRAINZ_USERNAME_PATTERN.test(normalized)) {
    throw new Error(
      'Usuário inválido. Use apenas letras, números, ponto, traço ou sublinhado.',
    );
  }

  const res = await apiFetch<{ listenbrainzUsername: string }>(
    '/api/settings/listening',
    {
      method: 'PUT',
      requireAuth: true,
      body: { listenbrainzUsername: normalized },
    },
  );
  invalidatePublicTopicCache('listening');
  return res.listenbrainzUsername;
}

// ============================================================================
// Perfil "Sobre o artista" (público + edição administrativa)
// ============================================================================
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validateOptionalContactEmail(email: string): string | null {
  const trimmed = email.trim();
  if (!trimmed) return null;
  if (trimmed.length > FIELD_LIMITS.aboutEmail) {
    return 'O e-mail de contato excede o limite permitido.';
  }
  if (!EMAIL_PATTERN.test(trimmed)) {
    return 'Informe um endereço de e-mail válido.';
  }
  return null;
}

export function subscribeArtistProfile(
  onData: (profile: ArtistProfileRecord) => void,
  onError?: (error: Error) => void,
): () => void {
  let active = true;
  let retryTimer = 0;

  if (publicCache.about !== null) {
    onData(publicCache.about);
  }

  const load = async (forceFresh = false, attempt = 0) => {
    try {
      if (!forceFresh && bootstrapInFlight) {
        await bootstrapInFlight;
        if (!active) return;
        if (
          publicCache.about !== null &&
          Date.now() - publicCache.timestamps.about < CACHE_FRESH_TTL_MS
        ) {
          onData(publicCache.about);
          return;
        }
      }

      if (
        !forceFresh &&
        publicCache.about !== null &&
        Date.now() - publicCache.timestamps.about < CACHE_FRESH_TTL_MS
      ) {
        onData(publicCache.about);
        return;
      }

      const data = await apiFetch<unknown>(
        forceFresh ? '/api/settings/about?fresh=1' : '/api/settings/about',
        { cache: forceFresh ? 'no-store' : 'default' },
      );
      if (!active) return;
      const normalized = normalizeArtistProfileRecord(data);
      publicCache.about = normalized;
      publicCache.timestamps.about = Date.now();
      persistSessionCache();
      onData(normalized);
    } catch (error) {
      if (!active) return;
      if (attempt === 0) {
        retryTimer = window.setTimeout(() => {
          if (active) {
            void load(forceFresh, 1);
          }
        }, 850);
        return;
      }
      if (onError) {
        onError(error instanceof Error ? error : new Error(String(error)));
      } else {
        onData(EMPTY_ARTIST_PROFILE);
      }
    }
  };

  void load(false, 0);
  const unsubscribeTopic = subscribeTopicChange('about', () => {
    void load(true, 0);
  });
  const unsubscribeHydrated = subscribeCacheHydrated('about', () => {
    if (!active) return;
    if (publicCache.about !== null) {
      onData(publicCache.about);
    }
  });

  return () => {
    active = false;
    window.clearTimeout(retryTimer);
    unsubscribeTopic();
    unsubscribeHydrated();
  };
}

export interface ArtistProfileInput {
  displayName: string;
  role: string;
  city: string;
  bio: string;
  avatarUrl: string;
  avatarStoragePath: string;
  avatarWidth: number;
  avatarHeight: number;
  contactEmail: string;
  instagramUrl: string;
  links: ExternalLinkItem[];
}

export async function saveArtistProfile(
  input: ArtistProfileInput,
  previousAvatarStoragePath?: string,
): Promise<ArtistProfileRecord> {
  const emailErr = validateOptionalContactEmail(input.contactEmail);
  if (emailErr) throw new Error(emailErr);

  const normalizedInstagram = normalizeInstagramUrl(input.instagramUrl);
  const igErr = validateOptionalHttpsUrl(
    normalizedInstagram,
    'O link do Instagram',
  );
  if (igErr) throw new Error(igErr);

  const avatarUrl = input.avatarUrl.trim();
  if (avatarUrl) {
    const imgErr = validateImageUrl(avatarUrl);
    if (imgErr) throw new Error(imgErr);
  }

  const nextStoragePath = avatarUrl
    ? clampString(input.avatarStoragePath, FIELD_LIMITS.storagePath)
    : '';

  const payload = {
    displayName: clampString(input.displayName, FIELD_LIMITS.aboutDisplayName),
    role: clampString(input.role, FIELD_LIMITS.aboutRole),
    city: clampString(input.city, FIELD_LIMITS.city),
    bio: input.bio.trim().slice(0, FIELD_LIMITS.aboutBio),
    avatarUrl,
    avatarStoragePath: nextStoragePath,
    avatarWidth: avatarUrl ? clampDimension(input.avatarWidth || 800) : 0,
    avatarHeight: avatarUrl ? clampDimension(input.avatarHeight || 800) : 0,
    contactEmail: clampString(input.contactEmail, FIELD_LIMITS.aboutEmail),
    instagramUrl: normalizedInstagram,
    links: sanitizeLinkList(input.links, FIELD_LIMITS.maxAboutLinks),
  };

  const saved = await apiFetch<ArtistProfileRecord>('/api/settings/about', {
    method: 'PUT',
    requireAuth: true,
    body: payload,
  });

  if (nextStoragePath) {
    await syncMediaPublished(nextStoragePath, true);
  }
  if (
    previousAvatarStoragePath &&
    previousAvatarStoragePath !== nextStoragePath
  ) {
    await deleteStoredImageIfPresent(previousAvatarStoragePath);
  }

  const normalized = normalizeArtistProfileRecord(saved);
  publicCache.about = normalized;
  publicCache.timestamps.about = Date.now();
  persistSessionCache();
  invalidatePublicTopicCache('about');
  return normalized;
}

// ============================================================================
// Backup completo em JSON (somente administrador autenticado)
// ============================================================================
export interface PortfolioBackupPayload {
  schemaVersion: number;
  exportedAt: string;
  counts: {
    artworks: number;
    photos: number;
    recommendations: number;
    guestbook?: number;
  };
  artworks: ArtworkRecord[];
  photos: PhotoRecord[];
  recommendations: RecommendationRecord[];
  guestbook?: GuestbookEntryRecord[];
  settings: {
    listening: ListeningSettingsRecord;
    about?: ArtistProfileRecord;
  };
}

export async function exportPortfolioBackupJson(): Promise<{
  filename: string;
  counts: PortfolioBackupPayload['counts'];
}> {
  const payload = await apiFetch<PortfolioBackupPayload>('/api/admin/export', {
    requireAuth: true,
    cache: 'no-store',
  });

  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}`;
  const filename = `fr0ggyart-backup-${stamp}.json`;

  const jsonText = JSON.stringify(payload, null, 2);
  const blob = new Blob([jsonText], { type: 'application/json;charset=utf-8' });
  const blobUrl = URL.createObjectURL(blob);

  try {
    const link = document.createElement('a');
    link.href = blobUrl;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
  }

  return {
    filename,
    counts: payload.counts,
  };
}

// ============================================================================
// Prévias musicais (resolução Spotify -> iTunes/Deezer + busca + renovação Deezer)
// ============================================================================
export async function resolveSpotifyPreview(
  url: string,
  artistHint = '',
): Promise<SpotifyPreviewResolution> {
  return apiFetch<SpotifyPreviewResolution>(
    '/api/admin/music-preview/resolve-spotify',
    {
      method: 'POST',
      requireAuth: true,
      cache: 'no-store',
      body: { url: url.trim(), artistHint: artistHint.trim() },
    },
  );
}

export async function resolveSoundCloudPreview(
  url: string,
  artistHint = '',
  titleHint = '',
): Promise<PreviewTrack> {
  const res = await apiFetch<{ track: PreviewTrack }>(
    '/api/admin/music-preview/resolve-soundcloud',
    {
      method: 'POST',
      requireAuth: true,
      cache: 'no-store',
      body: {
        url: url.trim(),
        artistHint: artistHint.trim(),
        titleHint: titleHint.trim(),
      },
    },
  );
  return res.track;
}

export async function searchMusicPreviews(
  query: string,
  artistHint = '',
): Promise<PreviewTrack[]> {
  const params = new URLSearchParams({ q: query.trim() });
  if (artistHint.trim()) params.set('artist', artistHint.trim());
  const res = await apiFetch<{ items: PreviewTrack[] }>(
    `/api/admin/music-preview/search?${params.toString()}`,
    {
      requireAuth: true,
      cache: 'no-store',
    },
  );
  return Array.isArray(res?.items) ? res.items : [];
}

export async function resolveDeezerPreviewAudio(trackId: string): Promise<{
  audioUrl: string;
  title: string;
  artistName: string;
  artworkUrl: string;
}> {
  return apiFetch<{
    audioUrl: string;
    title: string;
    artistName: string;
    artworkUrl: string;
  }>(`/api/music-preview/deezer/${encodeURIComponent(trackId)}`, {
    cache: 'default',
  });
}

// ============================================================================
// Caderno de recados e assinaturas (público + moderação administrativa)
// ============================================================================
let cachedPublishedGuestbook: GuestbookEntryRecord[] | null = null;

export function hasCachedPublishedGuestbook(): boolean {
  return cachedPublishedGuestbook !== null;
}

export function getCachedPublishedGuestbook(): GuestbookEntryRecord[] {
  return cachedPublishedGuestbook ?? [];
}

export function subscribePublishedGuestbook(
  onData: (items: GuestbookEntryRecord[]) => void,
  onError?: (error: Error) => void,
): () => void {
  let active = true;

  if (cachedPublishedGuestbook !== null) {
    onData(cachedPublishedGuestbook);
  }

  const load = async () => {
    try {
      const res = await apiFetch<{ items: GuestbookEntryRecord[] }>(
        '/api/guestbook',
        { cache: 'no-store' },
      );
      if (!active) return;
      const items = Array.isArray(res?.items) ? res.items : [];
      cachedPublishedGuestbook = items;
      onData(items);
    } catch (error) {
      if (!active) return;
      onError?.(error instanceof Error ? error : new Error(String(error)));
    }
  };

  void load();
  const unsubscribe = subscribeTopicChange('guestbook', () => {
    void load();
  });

  return () => {
    active = false;
    unsubscribe();
  };
}

export function subscribeAdminGuestbook(
  onData: (items: GuestbookEntryRecord[]) => void,
  onError?: (error: Error) => void,
): () => void {
  let active = true;

  const load = async () => {
    try {
      const res = await apiFetch<{ items: GuestbookEntryRecord[] }>(
        '/api/admin/guestbook',
        { requireAuth: true, cache: 'no-store' },
      );
      if (!active) return;
      onData(Array.isArray(res?.items) ? res.items : []);
    } catch (error) {
      if (!active) return;
      onError?.(error instanceof Error ? error : new Error(String(error)));
    }
  };

  void load();
  const unsubscribe = subscribeTopicChange('guestbook', () => {
    void load();
  });

  return () => {
    active = false;
    unsubscribe();
  };
}

export async function submitGuestbookEntry(
  input: GuestbookSubmissionInput,
): Promise<{ entry: GuestbookEntryRecord | null; pendingApproval: boolean }> {
  const res = await apiFetch<{
    ok: boolean;
    pendingApproval?: boolean;
    entry?: GuestbookEntryRecord;
    ignored?: boolean;
  }>('/api/guestbook', {
    method: 'POST',
    cache: 'no-store',
    body: {
      author: clampString(input.author, FIELD_LIMITS.guestbookAuthor),
      location: clampString(input.location, FIELD_LIMITS.guestbookLocation),
      message: clampString(input.message, FIELD_LIMITS.guestbookMessage),
      signatureStrokes: input.signatureStrokes ?? [],
      variant: sanitizeVariant(input.variant),
      website: input.website ?? '',
    },
  });

  if (res?.entry) {
    if (res.entry.published) {
      cachedPublishedGuestbook = [
        res.entry,
        ...(cachedPublishedGuestbook ?? []).filter(
          (item) => item.id !== res.entry?.id,
        ),
      ];
    }
    notifyTopicChanged('guestbook');
    return {
      entry: res.entry,
      pendingApproval: Boolean(res.pendingApproval ?? !res.entry.published),
    };
  }
  return { entry: null, pendingApproval: true };
}

export async function toggleGuestbookEntryPublished(
  id: string,
  published: boolean,
): Promise<void> {
  await apiFetch(`/api/guestbook/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    requireAuth: true,
    body: { published },
  });
  cachedPublishedGuestbook = null;
  notifyTopicChanged('guestbook');
}

export async function deleteGuestbookEntry(id: string): Promise<void> {
  await apiFetch(`/api/guestbook/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    requireAuth: true,
  });
  cachedPublishedGuestbook = null;
  notifyTopicChanged('guestbook');
}

// ============================================================================
// Comentários em artes, recomendações e diário (com respostas de 1 nível)
// ============================================================================
let cachedCommentCounts: CommentCountsMap = {
  artwork: {},
  recommendation: {},
  blog: {},
};
const commentCountListeners = new Set<(counts: CommentCountsMap) => void>();

function emitCommentCounts(): void {
  const snapshot: CommentCountsMap = {
    artwork: { ...cachedCommentCounts.artwork },
    recommendation: { ...cachedCommentCounts.recommendation },
    blog: { ...cachedCommentCounts.blog },
  };
  for (const listener of commentCountListeners) {
    listener(snapshot);
  }
}

function hydrateCommentCounts(
  raw?: {
    artwork?: Record<string, number>;
    recommendation?: Record<string, number>;
    blog?: Record<string, number>;
  } | null,
): void {
  if (!raw || typeof raw !== 'object') return;
  cachedCommentCounts = {
    artwork:
      raw.artwork && typeof raw.artwork === 'object' ? { ...raw.artwork } : {},
    recommendation:
      raw.recommendation && typeof raw.recommendation === 'object'
        ? { ...raw.recommendation }
        : {},
    blog: raw.blog && typeof raw.blog === 'object' ? { ...raw.blog } : {},
  };
  emitCommentCounts();
}

export function getCachedCommentCounts(): CommentCountsMap {
  return {
    artwork: { ...cachedCommentCounts.artwork },
    recommendation: { ...cachedCommentCounts.recommendation },
    blog: { ...cachedCommentCounts.blog },
  };
}

export function subscribeCommentCounts(
  onChange: (counts: CommentCountsMap) => void,
): () => void {
  commentCountListeners.add(onChange);
  onChange(getCachedCommentCounts());
  return () => {
    commentCountListeners.delete(onChange);
  };
}

export function setCachedItemCommentCount(
  targetType: CommentTargetType,
  targetId: string,
  count: number,
): void {
  const safeCount = Math.max(0, Math.round(count));
  if (safeCount === 0) {
    delete cachedCommentCounts[targetType][targetId];
  } else {
    cachedCommentCounts[targetType][targetId] = safeCount;
  }
  emitCommentCounts();
}

export function adjustCachedItemCommentCount(
  targetType: CommentTargetType,
  targetId: string,
  delta: number,
): void {
  const current = cachedCommentCounts[targetType][targetId] ?? 0;
  setCachedItemCommentCount(targetType, targetId, current + delta);
}

export async function fetchItemComments(
  targetType: CommentTargetType,
  targetId: string,
): Promise<CommentRecord[]> {
  const res = await apiFetch<{ items: CommentRecord[] }>(
    `/api/comments?targetType=${encodeURIComponent(targetType)}&targetId=${encodeURIComponent(targetId)}`,
    { cache: 'no-store' },
  );
  const items = Array.isArray(res?.items) ? res.items : [];
  setCachedItemCommentCount(targetType, targetId, items.length);
  return items;
}

export async function createItemComment(input: {
  targetType: CommentTargetType;
  targetId: string;
  parentId?: string;
  body: string;
}): Promise<CommentRecord> {
  const res = await apiFetch<{ comment: CommentRecord }>('/api/comments', {
    method: 'POST',
    cache: 'no-store',
    body: {
      targetType: input.targetType,
      targetId: input.targetId,
      ...(input.parentId ? { parentId: input.parentId } : {}),
      body: input.body.trim().slice(0, FIELD_LIMITS.commentBody),
    },
  });
  adjustCachedItemCommentCount(input.targetType, input.targetId, 1);
  notifyTopicChanged('comments');
  if (input.targetType === 'blog') {
    notifyTopicChanged('blog');
  }
  return res.comment;
}

export async function deleteItemComment(
  id: string,
  target?: { targetType: CommentTargetType; targetId: string },
): Promise<void> {
  await apiFetch(`/api/comments/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    cache: 'no-store',
  });
  if (target) {
    adjustCachedItemCommentCount(target.targetType, target.targetId, -1);
  }
  notifyTopicChanged('comments');
  if (target?.targetType === 'blog') {
    notifyTopicChanged('blog');
  }
}

export function subscribeAdminComments(
  onData: (items: AdminCommentRecord[]) => void,
  onError?: (err: Error) => void,
): () => void {
  let active = true;

  const load = async () => {
    try {
      const res = await apiFetch<{ items: AdminCommentRecord[] }>(
        '/api/admin/comments',
        { requireAuth: true, cache: 'no-store' },
      );
      if (!active) return;
      onData(Array.isArray(res?.items) ? res.items : []);
    } catch (error) {
      if (!active) return;
      onError?.(
        error instanceof Error
          ? error
          : new Error('Erro ao carregar comentários.'),
      );
    }
  };

  void load();
  const unsubscribe = subscribeTopicChange('comments', () => {
    void load();
  });

  return () => {
    active = false;
    unsubscribe();
  };
}

export async function toggleAdminCommentPublished(
  id: string,
  published: boolean,
  target?: { targetType: CommentTargetType; targetId: string },
): Promise<void> {
  await apiFetch(`/api/admin/comments/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    requireAuth: true,
    body: { published },
  });
  if (target) {
    adjustCachedItemCommentCount(
      target.targetType,
      target.targetId,
      published ? 1 : -1,
    );
  }
  notifyTopicChanged('comments');
  if (target?.targetType === 'blog') {
    notifyTopicChanged('blog');
  }
}

export async function deleteAdminComment(
  id: string,
  wasPublished: boolean,
  target?: { targetType: CommentTargetType; targetId: string },
): Promise<void> {
  await apiFetch(`/api/admin/comments/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    requireAuth: true,
  });
  if (target && wasPublished) {
    adjustCachedItemCommentCount(target.targetType, target.targetId, -1);
  }
  notifyTopicChanged('comments');
  if (target?.targetType === 'blog') {
    notifyTopicChanged('blog');
  }
}

// ============================================================================
// Diário / Blog Pessoal do Artista (leitura pública + curtidas + CRUD Estúdio)
// ============================================================================
let cachedPublishedBlogPosts: BlogPostRecord[] | null = null;

export function getCachedPublishedBlogPosts(): BlogPostRecord[] | null {
  return cachedPublishedBlogPosts;
}

export function subscribePublishedBlogPosts(
  onData: (items: BlogPostRecord[]) => void,
  onError?: (error: Error) => void,
): () => void {
  let active = true;

  if (cachedPublishedBlogPosts) {
    onData(cachedPublishedBlogPosts);
  }

  const load = async () => {
    try {
      const res = await apiFetch<{ items: BlogPostRecord[] }>('/api/blog', {
        cache: 'no-store',
      });
      if (!active) return;
      const items = Array.isArray(res?.items) ? res.items : [];
      cachedPublishedBlogPosts = items;
      let latestCreatedAt = 0;
      for (const item of items) {
        setCachedItemCommentCount('blog', item.id, item.commentCount);
        if (item.createdAt > latestCreatedAt) {
          latestCreatedAt = item.createdAt;
        }
      }
      if (latestCreatedAt > 0) {
        updateLatestDiaryPublishedAt(latestCreatedAt);
      }
      onData(items);
    } catch (error) {
      if (!active) return;
      onError?.(
        error instanceof Error
          ? error
          : new Error('Erro ao carregar entradas do diário.'),
      );
    }
  };

  void load();
  const unsubscribe = subscribeTopicChange('blog', () => {
    void load();
  });

  return () => {
    active = false;
    unsubscribe();
  };
}

export async function fetchBlogPostBySlugOrId(
  slugOrId: string,
): Promise<BlogPostRecord | null> {
  const res = await apiFetch<{ post: BlogPostRecord }>(
    `/api/blog/${encodeURIComponent(slugOrId)}`,
    { cache: 'no-store' },
  );
  return res?.post ?? null;
}

export async function toggleBlogPostLike(
  postId: string,
): Promise<{ liked: boolean; likeCount: number }> {
  const res = await apiFetch<{ liked: boolean; likeCount: number }>(
    `/api/blog/${encodeURIComponent(postId)}/like`,
    {
      method: 'POST',
      cache: 'no-store',
    },
  );
  if (cachedPublishedBlogPosts) {
    cachedPublishedBlogPosts = cachedPublishedBlogPosts.map((item) =>
      item.id === postId
        ? { ...item, likedByMe: res.liked, likeCount: res.likeCount }
        : item,
    );
  }
  return res;
}

export function subscribeAdminBlogPosts(
  onData: (items: BlogPostRecord[]) => void,
  onError?: (error: Error) => void,
): () => void {
  let active = true;

  const load = async () => {
    try {
      const res = await apiFetch<{ items: BlogPostRecord[] }>('/api/admin/blog', {
        requireAuth: true,
        cache: 'no-store',
      });
      if (!active) return;
      onData(Array.isArray(res?.items) ? res.items : []);
    } catch (error) {
      if (!active) return;
      onError?.(
        error instanceof Error
          ? error
          : new Error('Erro ao carregar o diário no Estúdio.'),
      );
    }
  };

  void load();
  const unsubscribe = subscribeTopicChange('blog', () => {
    void load();
  });

  return () => {
    active = false;
    unsubscribe();
  };
}

export async function createBlogPost(
  input: BlogPostInput,
  imageFile?: File | null,
): Promise<BlogPostRecord> {
  let imageUrl = input.imageUrl ?? '';
  let storagePath = input.storagePath ?? '';
  let width = input.width ?? 0;
  let height = input.height ?? 0;
  const gallery: BlogGalleryImage[] = Array.isArray(input.gallery)
    ? [...input.gallery]
    : [];

  if (imageFile) {
    const uploaded = await uploadImageToMediaCollection(
      imageFile,
      input.published ?? true,
    );
    imageUrl = uploaded.url;
    storagePath = uploaded.storagePath;
    width = uploaded.width;
    height = uploaded.height;
    if (!gallery.some((img) => img.url === uploaded.url)) {
      gallery.unshift({
        url: uploaded.url,
        storagePath: uploaded.storagePath,
        width: uploaded.width,
        height: uploaded.height,
        caption: '',
      });
    }
  } else if (gallery.length > 0 && !imageUrl) {
    imageUrl = gallery[0].url;
    storagePath = gallery[0].storagePath ?? '';
    width = gallery[0].width;
    height = gallery[0].height;
  }

  const res = await apiFetch<{ post: BlogPostRecord }>('/api/admin/blog', {
    method: 'POST',
    requireAuth: true,
    body: {
      title: clampString(input.title, FIELD_LIMITS.blogTitleMax),
      body: input.body.trim().slice(0, FIELD_LIMITS.blogBodyMax),
      mood: clampString(input.mood, FIELD_LIMITS.blogMoodMax),
      listeningTo: clampString(input.listeningTo, FIELD_LIMITS.blogListeningMax),
      imageUrl,
      storagePath,
      width,
      height,
      tags: input.tags ?? [],
      gallery: gallery.slice(0, FIELD_LIMITS.blogMaxGallery),
      previewTrack: input.previewTrack ?? null,
      variant: sanitizeVariant(input.variant),
      pinned: Boolean(input.pinned),
      published: input.published ?? true,
    },
  });

  cachedPublishedBlogPosts = null;
  notifyTopicChanged('blog');
  return res.post;
}

export async function updateBlogPost(
  id: string,
  input: Partial<BlogPostInput>,
  imageFile?: File | null,
  removeImage = false,
): Promise<BlogPostRecord> {
  const payload: Record<string, unknown> = {};
  if (input.title !== undefined) {
    payload.title = clampString(input.title, FIELD_LIMITS.blogTitleMax);
  }
  if (input.body !== undefined) {
    payload.body = input.body.trim().slice(0, FIELD_LIMITS.blogBodyMax);
  }
  if (input.mood !== undefined) {
    payload.mood = clampString(input.mood, FIELD_LIMITS.blogMoodMax);
  }
  if (input.listeningTo !== undefined) {
    payload.listeningTo = clampString(
      input.listeningTo,
      FIELD_LIMITS.blogListeningMax,
    );
  }
  if (input.tags !== undefined) {
    payload.tags = input.tags;
  }
  if (input.gallery !== undefined) {
    const nextGallery = input.gallery.slice(0, FIELD_LIMITS.blogMaxGallery);
    payload.gallery = nextGallery;
    if (nextGallery.length > 0) {
      payload.imageUrl = nextGallery[0].url;
      payload.storagePath = nextGallery[0].storagePath ?? '';
      payload.width = nextGallery[0].width;
      payload.height = nextGallery[0].height;
    } else {
      payload.imageUrl = '';
      payload.storagePath = '';
      payload.width = 0;
      payload.height = 0;
    }
  }
  if (input.previewTrack !== undefined) {
    payload.previewTrack = input.previewTrack;
  }
  if (input.variant !== undefined) {
    payload.variant = sanitizeVariant(input.variant);
  }
  if (input.pinned !== undefined) {
    payload.pinned = Boolean(input.pinned);
  }
  if (input.published !== undefined) {
    payload.published = Boolean(input.published);
  }

  if (imageFile) {
    const uploaded = await uploadImageToMediaCollection(
      imageFile,
      input.published ?? true,
    );
    payload.imageUrl = uploaded.url;
    payload.storagePath = uploaded.storagePath;
    payload.width = uploaded.width;
    payload.height = uploaded.height;
  } else if (removeImage) {
    payload.imageUrl = '';
    payload.storagePath = '';
    payload.width = 0;
    payload.height = 0;
    payload.gallery = [];
  }

  const res = await apiFetch<{ post: BlogPostRecord }>(
    `/api/admin/blog/${encodeURIComponent(id)}`,
    {
      method: 'PATCH',
      requireAuth: true,
      body: payload,
    },
  );

  cachedPublishedBlogPosts = null;
  notifyTopicChanged('blog');
  return res.post;
}

export async function deleteBlogPost(id: string): Promise<void> {
  await apiFetch(`/api/admin/blog/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    requireAuth: true,
  });
  cachedPublishedBlogPosts = null;
  notifyTopicChanged('blog');
  notifyTopicChanged('comments');
}

export async function fetchAdminCommunitySettings(): Promise<{
  authorUsername: string;
}> {
  return apiFetch<{ authorUsername: string }>('/api/admin/community-settings', {
    requireAuth: true,
    cache: 'no-store',
  });
}

export async function saveAdminCommunitySettings(
  authorUsername: string,
): Promise<{ authorUsername: string }> {
  const res = await apiFetch<{ authorUsername: string }>(
    '/api/admin/community-settings',
    {
      method: 'PUT',
      requireAuth: true,
      body: { authorUsername },
    },
  );
  notifyTopicChanged('comments');
  notifyTopicChanged('blog');
  return res;
}

// ============================================================================
// Indicador discreto de novidades não lidas no Diário
// ============================================================================
const DIARY_LAST_SEEN_KEY = 'fr0ggyart-diary-last-seen-v1';
let latestDiaryPublishedAt = 0;
const diaryNewsListeners = new Set<(hasUnread: boolean) => void>();

function readDiaryLastSeen(): number {
  if (typeof window === 'undefined') return 0;
  try {
    const raw = window.localStorage.getItem(DIARY_LAST_SEEN_KEY);
    const num = Number(raw);
    return Number.isFinite(num) && num > 0 ? num : 0;
  } catch {
    return 0;
  }
}

export function hasUnreadDiaryNews(): boolean {
  if (latestDiaryPublishedAt <= 0) return false;
  return latestDiaryPublishedAt > readDiaryLastSeen();
}

function emitDiaryNews(): void {
  const unread = hasUnreadDiaryNews();
  for (const listener of diaryNewsListeners) {
    listener(unread);
  }
}

export function updateLatestDiaryPublishedAt(ts: number): void {
  if (!Number.isFinite(ts) || ts <= 0) return;
  if (ts !== latestDiaryPublishedAt) {
    latestDiaryPublishedAt = ts;
    emitDiaryNews();
  }
}

export function markDiaryVisited(): void {
  if (typeof window === 'undefined') return;
  try {
    const stamp = Math.max(Date.now(), latestDiaryPublishedAt);
    window.localStorage.setItem(DIARY_LAST_SEEN_KEY, String(stamp));
  } catch {
    // Ignora caso localStorage esteja indisponível
  }
  emitDiaryNews();
}

export function subscribeDiaryNewsIndicator(
  listener: (hasUnread: boolean) => void,
): () => void {
  diaryNewsListeners.add(listener);
  listener(hasUnreadDiaryNews());
  return () => {
    diaryNewsListeners.delete(listener);
  };
}

// ============================================================================
// Favoritos / Salvos do visitante (artes e notas do diário)
// ============================================================================
let cachedBookmarkSets: {
  artworkIds: Set<string>;
  blogIds: Set<string>;
  loaded: boolean;
} = {
  artworkIds: new Set(),
  blogIds: new Set(),
  loaded: false,
};

const bookmarkListeners = new Set<
  (state: { artworkIds: Set<string>; blogIds: Set<string> }) => void
>();

function emitBookmarks(): void {
  const snapshot = {
    artworkIds: new Set(cachedBookmarkSets.artworkIds),
    blogIds: new Set(cachedBookmarkSets.blogIds),
  };
  for (const listener of bookmarkListeners) {
    listener(snapshot);
  }
}

export function clearCachedBookmarks(): void {
  cachedBookmarkSets = {
    artworkIds: new Set(),
    blogIds: new Set(),
    loaded: false,
  };
  emitBookmarks();
}

export async function refreshMyBookmarks(): Promise<{
  artworkIds: string[];
  blogIds: string[];
}> {
  const res = await apiFetch<{ artworkIds: string[]; blogIds: string[] }>(
    '/api/bookmarks',
    { cache: 'no-store' },
  );
  const artworkIds = Array.isArray(res?.artworkIds) ? res.artworkIds : [];
  const blogIds = Array.isArray(res?.blogIds) ? res.blogIds : [];
  cachedBookmarkSets = {
    artworkIds: new Set(artworkIds),
    blogIds: new Set(blogIds),
    loaded: true,
  };
  emitBookmarks();
  return { artworkIds, blogIds };
}

export function subscribeMyBookmarks(
  onChange: (state: { artworkIds: Set<string>; blogIds: Set<string> }) => void,
): () => void {
  bookmarkListeners.add(onChange);
  onChange({
    artworkIds: new Set(cachedBookmarkSets.artworkIds),
    blogIds: new Set(cachedBookmarkSets.blogIds),
  });
  return () => {
    bookmarkListeners.delete(onChange);
  };
}

export async function toggleUserBookmark(
  targetType: BookmarkTargetType,
  targetId: string,
): Promise<{ bookmarked: boolean }> {
  const res = await apiFetch<{ bookmarked: boolean }>('/api/bookmarks/toggle', {
    method: 'POST',
    cache: 'no-store',
    body: { targetType, targetId },
  });
  const set =
    targetType === 'artwork'
      ? cachedBookmarkSets.artworkIds
      : cachedBookmarkSets.blogIds;
  if (res.bookmarked) {
    set.add(targetId);
  } else {
    set.delete(targetId);
  }
  cachedBookmarkSets.loaded = true;
  if (targetType === 'blog' && cachedPublishedBlogPosts) {
    cachedPublishedBlogPosts = cachedPublishedBlogPosts.map((item) =>
      item.id === targetId ? { ...item, bookmarkedByMe: res.bookmarked } : item,
    );
  }
  emitBookmarks();
  notifyTopicChanged('bookmarks');
  return res;
}

// ============================================================================
// Notificações do visitante (sininho na barra superior)
// ============================================================================
export async function fetchMyNotifications(): Promise<{
  items: VisitorNotificationRecord[];
  unreadCount: number;
}> {
  const res = await apiFetch<{
    items: VisitorNotificationRecord[];
    unreadCount: number;
  }>('/api/notifications', { cache: 'no-store' });
  return {
    items: Array.isArray(res?.items) ? res.items : [],
    unreadCount: Number(res?.unreadCount ?? 0) || 0,
  };
}

export async function markNotificationAsRead(id: string): Promise<void> {
  await apiFetch(`/api/notifications/${encodeURIComponent(id)}/read`, {
    method: 'POST',
    cache: 'no-store',
  });
  notifyTopicChanged('notifications');
}

export async function markAllNotificationsAsRead(): Promise<void> {
  await apiFetch('/api/notifications/read-all', {
    method: 'POST',
    cache: 'no-store',
  });
  notifyTopicChanged('notifications');
}

// ============================================================================
// Caixinha de Perguntas do Artista no Diário (Q&A)
// ============================================================================
let cachedPublishedDiaryQuestions: DiaryQuestionRecord[] | null = null;

export function getCachedPublishedDiaryQuestions(): DiaryQuestionRecord[] | null {
  return cachedPublishedDiaryQuestions;
}

export function subscribePublishedDiaryQuestions(
  onData: (items: DiaryQuestionRecord[]) => void,
  onError?: (error: Error) => void,
): () => void {
  let active = true;

  if (cachedPublishedDiaryQuestions) {
    onData(cachedPublishedDiaryQuestions);
  }

  const load = async () => {
    try {
      const res = await apiFetch<{ items: DiaryQuestionRecord[] }>(
        '/api/diary-questions',
        { cache: 'no-store' },
      );
      if (!active) return;
      const items = Array.isArray(res?.items) ? res.items : [];
      cachedPublishedDiaryQuestions = items;
      onData(items);
    } catch (error) {
      if (!active) return;
      onError?.(
        error instanceof Error
          ? error
          : new Error('Erro ao carregar a caixinha de perguntas.'),
      );
    }
  };

  void load();
  const unsubscribe = subscribeTopicChange('diary_questions', () => {
    void load();
  });

  return () => {
    active = false;
    unsubscribe();
  };
}

export async function submitDiaryQuestion(
  question: string,
): Promise<DiaryQuestionRecord> {
  const res = await apiFetch<{ item: DiaryQuestionRecord }>(
    '/api/diary-questions',
    {
      method: 'POST',
      cache: 'no-store',
      body: { question: question.trim().slice(0, FIELD_LIMITS.diaryQuestionMax) },
    },
  );
  notifyTopicChanged('diary_questions');
  return res.item;
}

export function subscribeAdminDiaryQuestions(
  onData: (items: DiaryQuestionRecord[]) => void,
  onError?: (error: Error) => void,
): () => void {
  let active = true;

  const load = async () => {
    try {
      const res = await apiFetch<{ items: DiaryQuestionRecord[] }>(
        '/api/admin/diary-questions',
        { requireAuth: true, cache: 'no-store' },
      );
      if (!active) return;
      onData(Array.isArray(res?.items) ? res.items : []);
    } catch (error) {
      if (!active) return;
      onError?.(
        error instanceof Error
          ? error
          : new Error('Erro ao carregar perguntas no Estúdio.'),
      );
    }
  };

  void load();
  const unsubscribe = subscribeTopicChange('diary_questions', () => {
    void load();
  });

  return () => {
    active = false;
    unsubscribe();
  };
}

export async function updateAdminDiaryQuestion(
  id: string,
  input: { answer?: string; published?: boolean },
): Promise<DiaryQuestionRecord> {
  const res = await apiFetch<{ item: DiaryQuestionRecord }>(
    `/api/admin/diary-questions/${encodeURIComponent(id)}`,
    {
      method: 'PATCH',
      requireAuth: true,
      body: input,
    },
  );
  cachedPublishedDiaryQuestions = null;
  notifyTopicChanged('diary_questions');
  return res.item;
}

export async function deleteAdminDiaryQuestion(id: string): Promise<void> {
  await apiFetch(`/api/admin/diary-questions/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    requireAuth: true,
  });
  cachedPublishedDiaryQuestions = null;
  notifyTopicChanged('diary_questions');
}


