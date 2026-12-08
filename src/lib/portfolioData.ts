import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Timestamp,
} from 'firebase/firestore';
import { deleteObject, ref } from 'firebase/storage';
import {
  auth,
  db,
  handleFirestoreError,
  OperationType,
  storage,
} from './firebase';
import {
  deleteMediaAsset,
  extractMediaId,
  syncMediaPublished,
  uploadImageToMediaCollection,
} from './mediaStore';
import type { SketchVariant } from '../components/SketchPrimitives';

// Limites sincronizados exatamente com firebase-blueprint.json e firestore.rules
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
  maxUploadBytes: 25 * 1024 * 1024, // 25 MB na entrada antes do preparo de alta nitidez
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

export interface DiscographyItem {
  title: string;
  year?: string;
  coverUrl?: string;
  storagePath?: string;
  listenUrl?: string;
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
  ownerId: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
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
  ownerId: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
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
  width: number;
  height: number;
  variant: SketchVariant;
  sortOrder: number;
  published: boolean;
  ownerId: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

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
  const n = Number.isFinite(value) ? value : 0;
  return Math.max(0, Math.min(1000000, n));
}

function clampString(value: string | undefined, max: number): string {
  return (value ?? '').trim().slice(0, max);
}

function generateValidId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now()}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '');
}

function sortRecords<T extends { sortOrder: number; createdAt?: Timestamp }>(
  items: T[],
): T[] {
  return [...items].sort((a, b) => {
    if (a.sortOrder !== b.sortOrder) {
      return a.sortOrder - b.sortOrder;
    }
    const aMs = a.createdAt?.toMillis?.() ?? 0;
    const bMs = b.createdAt?.toMillis?.() ?? 0;
    return aMs - bMs;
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
  // Auto-completa https:// se o usuário colou apenas domínio (ex: open.spotify.com/...)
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

/**
 * Envia a imagem direto para a coleção dedicada /media/{mediaId} no Firestore,
 * funcionando imediatamente sem precisar ativar bucket pago no Firebase Storage.
 */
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
    return;
  }
  try {
    await deleteObject(ref(storage, storagePath));
  } catch {
    // Arquivo já removido ou URL externa; ignora com segurança
  }
}

// ============================================================================
// Assinaturas em tempo real (públicas e admin)
// ============================================================================
export function subscribePublishedArtworks(
  onData: (items: ArtworkRecord[]) => void,
  onError?: (error: Error) => void,
): () => void {
  const colPath = 'artworks';
  const q = query(collection(db, colPath), where('published', '==', true));
  return onSnapshot(
    q,
    (snapshot) => {
      const items = snapshot.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<ArtworkRecord, 'id'>),
      }));
      onData(sortRecords(items));
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, colPath);
      } catch (wrapped) {
        onError?.(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    },
  );
}

export function subscribePublishedPhotos(
  onData: (items: PhotoRecord[]) => void,
  onError?: (error: Error) => void,
): () => void {
  const colPath = 'photos';
  const q = query(collection(db, colPath), where('published', '==', true));
  return onSnapshot(
    q,
    (snapshot) => {
      const items = snapshot.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<PhotoRecord, 'id'>),
      }));
      onData(sortRecords(items));
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, colPath);
      } catch (wrapped) {
        onError?.(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    },
  );
}

export function subscribePublishedRecommendations(
  onData: (items: RecommendationRecord[]) => void,
  onError?: (error: Error) => void,
): () => void {
  const colPath = 'recommendations';
  const q = query(collection(db, colPath), where('published', '==', true));
  return onSnapshot(
    q,
    (snapshot) => {
      const items = snapshot.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<RecommendationRecord, 'id'>),
      }));
      onData(sortRecords(items));
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, colPath);
      } catch (wrapped) {
        onError?.(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    },
  );
}

export function subscribeAllCollectionAdmin<
  T extends { id: string; sortOrder: number; createdAt?: Timestamp },
>(
  collectionName: PortfolioCollectionName,
  onData: (items: T[]) => void,
  onError?: (error: Error) => void,
): () => void {
  const q = query(collection(db, collectionName));
  return onSnapshot(
    q,
    (snapshot) => {
      const items = snapshot.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<T, 'id'>),
      })) as T[];
      onData(sortRecords(items));
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, collectionName);
      } catch (wrapped) {
        onError?.(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    },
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
}

export async function createArtwork(input: ArtworkInput): Promise<string> {
  const user = auth.currentUser;
  if (!user) throw new Error('Faça login como administrador para salvar.');

  const urlErr = validateImageUrl(input.imageUrl);
  if (urlErr) throw new Error(urlErr);

  const id = generateValidId('art');
  const docPath = `artworks/${id}`;
  const title = clampString(input.title, FIELD_LIMITS.title);
  const alt =
    clampString(input.alt, FIELD_LIMITS.alt) || title || 'Arte do mural';

  const payload: Record<string, unknown> = {
    title,
    alt,
    imageUrl: input.imageUrl.trim(),
    storagePath: clampString(input.storagePath, FIELD_LIMITS.storagePath),
    width: clampDimension(input.width),
    height: clampDimension(input.height),
    variant: sanitizeVariant(input.variant),
    sortOrder: clampSortOrder(input.sortOrder),
    published: Boolean(input.published),
    ownerId: user.uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'artworks', id), payload);
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, docPath);
  }
}

export async function updateArtwork(
  id: string,
  input: ArtworkInput,
  previousStoragePath?: string,
): Promise<void> {
  const urlErr = validateImageUrl(input.imageUrl);
  if (urlErr) throw new Error(urlErr);

  const docPath = `artworks/${id}`;
  const title = clampString(input.title, FIELD_LIMITS.title);
  const alt =
    clampString(input.alt, FIELD_LIMITS.alt) || title || 'Arte do mural';
  const nextStoragePath = clampString(
    input.storagePath,
    FIELD_LIMITS.storagePath,
  );
  const nextPublished = Boolean(input.published);

  try {
    await updateDoc(doc(db, 'artworks', id), {
      title,
      alt,
      imageUrl: input.imageUrl.trim(),
      storagePath: nextStoragePath,
      width: clampDimension(input.width),
      height: clampDimension(input.height),
      variant: sanitizeVariant(input.variant),
      sortOrder: clampSortOrder(input.sortOrder),
      published: nextPublished,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, docPath);
  }

  await syncMediaPublished(nextStoragePath, nextPublished);
  if (previousStoragePath && previousStoragePath !== nextStoragePath) {
    await deleteStoredImageIfPresent(previousStoragePath);
  }
}

export async function deleteArtwork(item: ArtworkRecord): Promise<void> {
  const docPath = `artworks/${item.id}`;
  try {
    await deleteDoc(doc(db, 'artworks', item.id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, docPath);
  }
  await deleteStoredImageIfPresent(item.storagePath);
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
  const user = auth.currentUser;
  if (!user) throw new Error('Faça login como administrador para salvar.');

  const urlErr = validateImageUrl(input.imageUrl);
  if (urlErr) throw new Error(urlErr);

  const id = generateValidId('foto');
  const docPath = `photos/${id}`;
  const caption = clampString(input.caption, FIELD_LIMITS.caption);
  const alt =
    clampString(input.alt, FIELD_LIMITS.alt) || caption || 'Fotografia da galeria';

  const payload: Record<string, unknown> = {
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
    ownerId: user.uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'photos', id), payload);
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, docPath);
  }
}

export async function updatePhoto(
  id: string,
  input: PhotoInput,
  previousStoragePath?: string,
): Promise<void> {
  const urlErr = validateImageUrl(input.imageUrl);
  if (urlErr) throw new Error(urlErr);

  const docPath = `photos/${id}`;
  const caption = clampString(input.caption, FIELD_LIMITS.caption);
  const alt =
    clampString(input.alt, FIELD_LIMITS.alt) || caption || 'Fotografia da galeria';
  const nextStoragePath = clampString(
    input.storagePath,
    FIELD_LIMITS.storagePath,
  );
  const nextPublished = Boolean(input.published);

  try {
    await updateDoc(doc(db, 'photos', id), {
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
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, docPath);
  }

  await syncMediaPublished(nextStoragePath, nextPublished);
  if (previousStoragePath && previousStoragePath !== nextStoragePath) {
    await deleteStoredImageIfPresent(previousStoragePath);
  }
}

export async function deletePhoto(item: PhotoRecord): Promise<void> {
  const docPath = `photos/${item.id}`;
  try {
    await deleteDoc(doc(db, 'photos', item.id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, docPath);
  }
  await deleteStoredImageIfPresent(item.storagePath);
}

// ============================================================================
// CRUD — Recomendações / Bandas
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
  width: number;
  height: number;
  variant: SketchVariant;
  sortOrder: number;
  published: boolean;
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
    width: clampDimension(input.width),
    height: clampDimension(input.height),
    variant: sanitizeVariant(input.variant),
    sortOrder: clampSortOrder(input.sortOrder),
    published: Boolean(input.published),
  };
}

export async function createRecommendation(
  input: RecommendationInput,
): Promise<string> {
  const user = auth.currentUser;
  if (!user) throw new Error('Faça login como administrador para salvar.');

  const fields = buildRecommendationFields(input);
  const id = generateValidId('lp');
  const docPath = `recommendations/${id}`;

  const createPayload: Record<string, unknown> = {
    category: fields.category,
    album: fields.album,
    artist: fields.artist,
    coverUrl: fields.coverUrl,
    rating: fields.rating,
    width: fields.width,
    height: fields.height,
    variant: fields.variant,
    sortOrder: Math.round(fields.sortOrder),
    published: fields.published,
    ownerId: user.uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (fields.year) createPayload.year = fields.year;
  if (fields.city) createPayload.city = fields.city;
  if (fields.members) createPayload.members = fields.members;
  if (fields.storagePath) createPayload.storagePath = fields.storagePath;
  if (fields.note) createPayload.note = fields.note;
  if (fields.listenUrl) createPayload.listenUrl = fields.listenUrl;
  if (fields.spotifyUrl) createPayload.spotifyUrl = fields.spotifyUrl;
  if (fields.soundcloudUrl) createPayload.soundcloudUrl = fields.soundcloudUrl;
  if (fields.instagramUrl) createPayload.instagramUrl = fields.instagramUrl;
  if (fields.bandLinks.length > 0) createPayload.bandLinks = fields.bandLinks;
  if (fields.bandPhotos.length > 0) createPayload.bandPhotos = fields.bandPhotos;
  if (fields.discography.length > 0) {
    createPayload.discography = fields.discography;
  }

  try {
    await setDoc(doc(db, 'recommendations', id), createPayload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, docPath);
  }

  const mediaPaths = collectRecommendationStoragePaths(fields);
  await Promise.allSettled(
    mediaPaths.map((path) => syncMediaPublished(path, fields.published)),
  );
  return id;
}

export async function updateRecommendation(
  id: string,
  input: RecommendationInput,
  previousStoragePaths: string[] = [],
): Promise<void> {
  const fields = buildRecommendationFields(input);
  const docPath = `recommendations/${id}`;

  try {
    await updateDoc(doc(db, 'recommendations', id), {
      ...fields,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, docPath);
  }

  const nextPaths = collectRecommendationStoragePaths(fields);
  const nextSet = new Set(nextPaths);
  await Promise.allSettled(
    nextPaths.map((path) => syncMediaPublished(path, fields.published)),
  );
  const removedPaths = previousStoragePaths.filter((p) => p && !nextSet.has(p));
  await Promise.allSettled(
    removedPaths.map((path) => deleteStoredImageIfPresent(path)),
  );
}

export async function syncRecommendationBandPhotos(
  id: string,
  bandPhotos: MediaPhotoItem[],
  published: boolean,
  removedStoragePaths: string[] = [],
): Promise<MediaPhotoItem[]> {
  const sanitized = sanitizeMediaList(bandPhotos, FIELD_LIMITS.maxBandPhotos);
  const docPath = `recommendations/${id}`;
  try {
    await updateDoc(doc(db, 'recommendations', id), {
      bandPhotos: sanitized,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, docPath);
  }

  const nextRefs = sanitized
    .map((p) => p.storagePath || p.imageUrl)
    .filter((refPath) => Boolean(extractMediaId(refPath)));
  await Promise.all(
    nextRefs.map((refPath) => syncMediaPublished(refPath, published)),
  );
  await Promise.all(
    removedStoragePaths.map((refPath) => deleteStoredImageIfPresent(refPath)),
  );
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
  const docPath = `recommendations/${id}`;
  try {
    await updateDoc(doc(db, 'recommendations', id), {
      discography: sanitized,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, docPath);
  }

  const nextRefs = sanitized
    .map((d) => d.storagePath || d.coverUrl)
    .filter((refPath): refPath is string => Boolean(extractMediaId(refPath)));
  await Promise.all(
    nextRefs.map((refPath) => syncMediaPublished(refPath, published)),
  );
  await Promise.all(
    removedStoragePaths.map((refPath) => deleteStoredImageIfPresent(refPath)),
  );
  return sanitized;
}

export async function deleteRecommendation(
  item: RecommendationRecord,
): Promise<void> {
  const docPath = `recommendations/${item.id}`;
  try {
    await deleteDoc(doc(db, 'recommendations', item.id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, docPath);
  }
  const mediaPaths = collectRecommendationStoragePaths(item);
  await Promise.all(mediaPaths.map((path) => deleteStoredImageIfPresent(path)));
}

// ============================================================================
// Ações rápidas de curadoria (reordenar e publicar/ocultar)
// ============================================================================
export async function togglePublished(
  collectionName: PortfolioCollectionName,
  id: string,
  published: boolean,
  storagePaths?: string | string[],
): Promise<void> {
  const docPath = `${collectionName}/${id}`;
  try {
    await updateDoc(doc(db, collectionName, id), {
      published,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, docPath);
  }
  const paths = Array.isArray(storagePaths)
    ? storagePaths
    : storagePaths
      ? [storagePaths]
      : [];
  await Promise.all(paths.map((path) => syncMediaPublished(path, published)));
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

  const batch = writeBatch(db);
  reordered.forEach((item, idx) => {
    const nextOrder = (idx + 1) * 10;
    if (item.sortOrder !== nextOrder) {
      batch.update(doc(db, collectionName, item.id), {
        sortOrder: nextOrder,
        updatedAt: serverTimestamp(),
      });
    }
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, collectionName);
  }
}

// ============================================================================
// Configurações públicas de escuta (ListenBrainz — sem segredos nem PII)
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
  const docRef = doc(db, 'siteSettings', 'listening');
  return onSnapshot(
    docRef,
    (snapshot) => {
      if (!snapshot.exists()) {
        onData({ listenbrainzUsername: '' });
        return;
      }
      const data = snapshot.data() as { listenbrainzUsername?: unknown };
      const username =
        typeof data.listenbrainzUsername === 'string'
          ? normalizeListenBrainzUsername(data.listenbrainzUsername)
          : '';
      onData({ listenbrainzUsername: username });
    },
    (error) => {
      if (onError) {
        onError(error);
      } else {
        onData({ listenbrainzUsername: '' });
      }
    },
  );
}

export async function saveListeningSettings(rawUsername: string): Promise<string> {
  const uid = auth.currentUser?.uid;
  if (!uid) {
    throw new Error('Faça login como administrador para salvar.');
  }

  const normalized = normalizeListenBrainzUsername(rawUsername);
  if (!LISTENBRAINZ_USERNAME_PATTERN.test(normalized)) {
    throw new Error(
      'Usuário inválido. Use apenas letras, números, ponto, traço ou sublinhado.',
    );
  }

  const docPath = 'siteSettings/listening';
  const docRef = doc(db, 'siteSettings', 'listening');

  try {
    const existing = await getDoc(docRef);
    if (existing.exists()) {
      await updateDoc(docRef, {
        listenbrainzUsername: normalized,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(docRef, {
        listenbrainzUsername: normalized,
        ownerId: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return normalized;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, docPath);
  }
}
