import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Timestamp,
} from 'firebase/firestore';
import {
  deleteObject,
  getDownloadURL,
  ref,
  uploadBytesResumable,
} from 'firebase/storage';
import {
  auth,
  db,
  handleFirestoreError,
  OperationType,
  storage,
} from './firebase';
import type { SketchVariant } from '../components/SketchPrimitives';

// Limites sincronizados exatamente com firebase-blueprint.json e firestore.rules
export const FIELD_LIMITS = {
  title: 120,
  alt: 200,
  caption: 160,
  location: 100,
  date: 40,
  album: 140,
  artist: 120,
  year: 10,
  note: 800,
  imageUrl: 2048,
  listenUrl: 1024,
  storagePath: 300,
  maxDimension: 20000,
  maxUploadBytes: 25 * 1024 * 1024, // 25 MB para preservar artes originais sem perda
} as const;

const IMAGE_URL_PATTERN = /^(https:\/\/|\/).+/;
const OPTIONAL_HTTPS_URL_PATTERN = /^(|https:\/\/.+)$/;
const VALID_VARIANTS: SketchVariant[] = ['a', 'b', 'c', 'd'];
const ALLOWED_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
]);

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

export interface RecommendationRecord {
  id: string;
  album: string;
  artist: string;
  year?: string;
  coverUrl: string;
  storagePath?: string;
  rating: number;
  note?: string;
  listenUrl?: string;
  width: number;
  height: number;
  variant: SketchVariant;
  sortOrder: number;
  published: boolean;
  ownerId: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type PortfolioCollectionName = 'artworks' | 'photos' | 'recommendations';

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
  if (!ALLOWED_MIME_TYPES.has(file.type)) {
    return 'Formato não suportado. Envie PNG, JPG/JPEG ou WebP original.';
  }
  if (file.size > FIELD_LIMITS.maxUploadBytes) {
    return 'Arquivo acima do limite de 25 MB.';
  }
  return null;
}

export function validateImageUrl(url: string): string | null {
  const trimmed = url.trim();
  if (!trimmed) {
    return 'Selecione uma imagem ou informe uma URL válida.';
  }
  if (trimmed.length > FIELD_LIMITS.imageUrl) {
    return 'A URL da imagem excede o limite permitido.';
  }
  if (!IMAGE_URL_PATTERN.test(trimmed)) {
    return 'A URL da imagem deve começar com https:// ou /.';
  }
  return null;
}

export function validateOptionalListenUrl(url: string): string | null {
  const trimmed = url.trim();
  if (!trimmed) return null;
  if (trimmed.length > FIELD_LIMITS.listenUrl) {
    return 'O link para ouvir excede o limite permitido.';
  }
  if (!OPTIONAL_HTTPS_URL_PATTERN.test(trimmed)) {
    return 'O link para ouvir precisa começar com https://.';
  }
  return null;
}

/**
 * Envia o arquivo original sem recompressão destrutiva direto para o Firebase Storage,
 * preservando resolução e qualidade originais da obra.
 */
export async function uploadOriginalImageToStorage(
  file: File,
  folder: 'artworks' | 'photos' | 'covers',
  onProgress?: (percent: number) => void,
): Promise<{ url: string; storagePath: string; width: number; height: number }> {
  const validationError = validateImageFile(file);
  if (validationError) {
    throw new Error(validationError);
  }

  const dims = await extractImageDimensionsFromFile(file);
  const extFromName = file.name.split('.').pop()?.toLowerCase() ?? '';
  const safeExt =
    extFromName === 'png' || extFromName === 'jpg' || extFromName === 'jpeg' || extFromName === 'webp'
      ? extFromName
      : file.type === 'image/png'
        ? 'png'
        : file.type === 'image/webp'
          ? 'webp'
          : 'jpg';

  const storagePath = `portfolio/${folder}/${generateValidId(folder)}.${safeExt}`;
  const fileRef = ref(storage, storagePath);

  const downloadUrl = await new Promise<string>((resolve, reject) => {
    const task = uploadBytesResumable(fileRef, file, {
      contentType: file.type,
      cacheControl: 'public, max-age=31536000, immutable',
    });

    task.on(
      'state_changed',
      (snapshot) => {
        if (snapshot.totalBytes > 0) {
          const pct = Math.round(
            (snapshot.bytesTransferred / snapshot.totalBytes) * 100,
          );
          onProgress?.(pct);
        }
      },
      (error) => {
        reject(error);
      },
      async () => {
        try {
          const url = await getDownloadURL(task.snapshot.ref);
          resolve(url);
        } catch (urlError) {
          reject(urlError);
        }
      },
    );
  });

  return {
    url: downloadUrl,
    storagePath,
    width: dims.width,
    height: dims.height,
  };
}

async function deleteStorageFileIfPresent(storagePath?: string): Promise<void> {
  if (!storagePath) return;
  try {
    await deleteObject(ref(storage, storagePath));
  } catch {
    // Arquivo já removido ou storage externo; ignora com segurança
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
): Promise<void> {
  const urlErr = validateImageUrl(input.imageUrl);
  if (urlErr) throw new Error(urlErr);

  const docPath = `artworks/${id}`;
  const title = clampString(input.title, FIELD_LIMITS.title);
  const alt =
    clampString(input.alt, FIELD_LIMITS.alt) || title || 'Arte do mural';

  try {
    await updateDoc(doc(db, 'artworks', id), {
      title,
      alt,
      imageUrl: input.imageUrl.trim(),
      storagePath: clampString(input.storagePath, FIELD_LIMITS.storagePath),
      width: clampDimension(input.width),
      height: clampDimension(input.height),
      variant: sanitizeVariant(input.variant),
      sortOrder: clampSortOrder(input.sortOrder),
      published: Boolean(input.published),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, docPath);
  }
}

export async function deleteArtwork(item: ArtworkRecord): Promise<void> {
  const docPath = `artworks/${item.id}`;
  try {
    await deleteDoc(doc(db, 'artworks', item.id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, docPath);
  }
  await deleteStorageFileIfPresent(item.storagePath);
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
): Promise<void> {
  const urlErr = validateImageUrl(input.imageUrl);
  if (urlErr) throw new Error(urlErr);

  const docPath = `photos/${id}`;
  const caption = clampString(input.caption, FIELD_LIMITS.caption);
  const alt =
    clampString(input.alt, FIELD_LIMITS.alt) || caption || 'Fotografia da galeria';

  try {
    await updateDoc(doc(db, 'photos', id), {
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
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, docPath);
  }
}

export async function deletePhoto(item: PhotoRecord): Promise<void> {
  const docPath = `photos/${item.id}`;
  try {
    await deleteDoc(doc(db, 'photos', item.id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, docPath);
  }
  await deleteStorageFileIfPresent(item.storagePath);
}

// ============================================================================
// CRUD — Recomendações de LPs
// ============================================================================
export interface RecommendationInput {
  album: string;
  artist: string;
  year?: string;
  coverUrl: string;
  storagePath?: string;
  rating: number;
  note?: string;
  listenUrl?: string;
  width: number;
  height: number;
  variant: SketchVariant;
  sortOrder: number;
  published: boolean;
}

export async function createRecommendation(
  input: RecommendationInput,
): Promise<string> {
  const user = auth.currentUser;
  if (!user) throw new Error('Faça login como administrador para salvar.');

  const album = clampString(input.album, FIELD_LIMITS.album);
  const artist = clampString(input.artist, FIELD_LIMITS.artist);
  if (!album) throw new Error('Informe o nome do álbum.');
  if (!artist) throw new Error('Informe o nome do artista.');

  const urlErr = validateImageUrl(input.coverUrl);
  if (urlErr) throw new Error(urlErr);

  const listenErr = validateOptionalListenUrl(input.listenUrl ?? '');
  if (listenErr) throw new Error(listenErr);

  const id = generateValidId('lp');
  const docPath = `recommendations/${id}`;
  const rating = Math.max(1, Math.min(5, Math.round(input.rating || 5)));

  const payload: Record<string, unknown> = {
    album,
    artist,
    year: clampString(input.year, FIELD_LIMITS.year),
    coverUrl: input.coverUrl.trim(),
    storagePath: clampString(input.storagePath, FIELD_LIMITS.storagePath),
    rating,
    note: clampString(input.note, FIELD_LIMITS.note),
    listenUrl: clampString(input.listenUrl, FIELD_LIMITS.listenUrl),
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
    await setDoc(doc(db, 'recommendations', id), payload);
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, docPath);
  }
}

export async function updateRecommendation(
  id: string,
  input: RecommendationInput,
): Promise<void> {
  const album = clampString(input.album, FIELD_LIMITS.album);
  const artist = clampString(input.artist, FIELD_LIMITS.artist);
  if (!album) throw new Error('Informe o nome do álbum.');
  if (!artist) throw new Error('Informe o nome do artista.');

  const urlErr = validateImageUrl(input.coverUrl);
  if (urlErr) throw new Error(urlErr);

  const listenErr = validateOptionalListenUrl(input.listenUrl ?? '');
  if (listenErr) throw new Error(listenErr);

  const docPath = `recommendations/${id}`;
  const rating = Math.max(1, Math.min(5, Math.round(input.rating || 5)));

  try {
    await updateDoc(doc(db, 'recommendations', id), {
      album,
      artist,
      year: clampString(input.year, FIELD_LIMITS.year),
      coverUrl: input.coverUrl.trim(),
      storagePath: clampString(input.storagePath, FIELD_LIMITS.storagePath),
      rating,
      note: clampString(input.note, FIELD_LIMITS.note),
      listenUrl: clampString(input.listenUrl, FIELD_LIMITS.listenUrl),
      width: clampDimension(input.width),
      height: clampDimension(input.height),
      variant: sanitizeVariant(input.variant),
      sortOrder: clampSortOrder(input.sortOrder),
      published: Boolean(input.published),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, docPath);
  }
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
  await deleteStorageFileIfPresent(item.storagePath);
}

// ============================================================================
// Ações rápidas de curadoria (reordenar e publicar/ocultar)
// ============================================================================
export async function togglePublished(
  collectionName: PortfolioCollectionName,
  id: string,
  published: boolean,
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
