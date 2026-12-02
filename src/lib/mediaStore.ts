import { useEffect, useState } from 'react';
import {
  deleteDoc,
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from './firebase';

export const MEDIA_URL_PREFIX = 'media://';
const VALID_ID_PATTERN = /^[a-zA-Z0-9_-]{1,128}$/;
const DATA_URL_PATTERN = /^data:image\/(webp|png|jpeg);base64,[A-Za-z0-9+/=]+$/;
const MAX_FIRESTORE_DATA_URL_CHARS = 880_000;
const LOSSLESS_PASSTHROUGH_MAX_BYTES = 640 * 1024;
const LOSSLESS_PASSTHROUGH_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
]);
const RASTER_IMAGE_EXT_PATTERN = /\.(png|jpe?g|jfif|webp|gif|avif|bmp)$/i;

function isSupportedRasterImageFile(file: File): boolean {
  const type = (file.type || '').toLowerCase();
  if (type === 'image/svg+xml') return false;
  if (type.startsWith('image/')) return true;
  if (!type && RASTER_IMAGE_EXT_PATTERN.test(file.name)) return true;
  return false;
}

const mediaCache = new Map<string, string>();
const inFlightRequests = new Map<string, Promise<string | null>>();

export function isMediaUrl(src?: string | null): boolean {
  return typeof src === 'string' && src.startsWith(MEDIA_URL_PREFIX);
}

export function extractMediaId(ref?: string | null): string | null {
  if (!ref) return null;
  let candidate = '';
  if (ref.startsWith(MEDIA_URL_PREFIX)) {
    candidate = ref.slice(MEDIA_URL_PREFIX.length);
  } else if (ref.startsWith('media/')) {
    candidate = ref.slice('media/'.length);
  } else {
    return null;
  }
  return VALID_ID_PATTERN.test(candidate) ? candidate : null;
}

export function getCachedMediaUrl(src?: string | null): string | null {
  if (!src) return null;
  if (!isMediaUrl(src)) return src;
  return mediaCache.get(src) ?? null;
}

function generateMediaId(): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `med_${Date.now()}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '');
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Não foi possível ler o arquivo de imagem.'));
      }
    };
    reader.onerror = () => {
      reject(new Error('Erro ao ler o arquivo de imagem selecionado.'));
    };
    reader.readAsDataURL(file);
  });
}

function loadHtmlImageFromFile(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Arquivo de imagem corrompido ou não suportado.'));
    };
    img.src = objectUrl;
  });
}

interface PreparedMediaPayload {
  dataUrl: string;
  mimeType: 'image/webp' | 'image/png' | 'image/jpeg';
  width: number;
  height: number;
}

/**
 * Prepara a imagem para persistência direta no Firestore (/media/{mediaId}):
 * - Arquivos PNG/JPG/WebP de até 640 KB são preservados bit-a-bit (100% lossless).
 * - Arquivos maiores ou em outros formatos (GIF, AVIF, JFIF, BMP) são convertidos
 *   para WebP em alta resolução respeitando o limite de 1 MB por documento no Firestore.
 */
async function prepareImagePayload(file: File): Promise<PreparedMediaPayload> {
  if (!isSupportedRasterImageFile(file)) {
    throw new Error('Formato não suportado. Envie uma imagem PNG, JPG, WebP, GIF ou AVIF.');
  }

  const img = await loadHtmlImageFromFile(file);
  const naturalWidth = Math.max(1, Math.min(20000, Math.round(img.naturalWidth || 1200)));
  const naturalHeight = Math.max(1, Math.min(20000, Math.round(img.naturalHeight || 1200)));

  // Caminho 100% lossless para arquivos que já cabem confortavelmente no documento
  if (
    LOSSLESS_PASSTHROUGH_MIME_TYPES.has(file.type) &&
    file.size <= LOSSLESS_PASSTHROUGH_MAX_BYTES
  ) {
    const rawDataUrl = await readFileAsDataUrl(file);
    if (
      rawDataUrl.length <= MAX_FIRESTORE_DATA_URL_CHARS &&
      DATA_URL_PATTERN.test(rawDataUrl)
    ) {
      const mimeType = (
        file.type === 'image/png'
          ? 'image/png'
          : file.type === 'image/webp'
            ? 'image/webp'
            : 'image/jpeg'
      ) as PreparedMediaPayload['mimeType'];

      return {
        dataUrl: rawDataUrl,
        mimeType,
        width: naturalWidth,
        height: naturalHeight,
      };
    }
  }

  // Caminho de alta fidelidade via canvas -> WebP (com fallback JPEG se o navegador não exportar WebP)
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Não foi possível processar a imagem neste navegador.');
  }

  const maxEdges = [1800, 1500, 1280, 1024, 860, 720];
  const qualities = [0.92, 0.86, 0.80, 0.72, 0.64, 0.56];
  const supportsWebpExport =
    canvas.toDataURL('image/webp').startsWith('data:image/webp');
  const targetMime: 'image/webp' | 'image/jpeg' = supportsWebpExport
    ? 'image/webp'
    : 'image/jpeg';

  for (const maxEdge of maxEdges) {
    const longestSide = Math.max(naturalWidth, naturalHeight);
    const scale = longestSide > maxEdge ? maxEdge / longestSide : 1;
    const targetWidth = Math.max(1, Math.round(naturalWidth * scale));
    const targetHeight = Math.max(1, Math.round(naturalHeight * scale));

    canvas.width = targetWidth;
    canvas.height = targetHeight;
    ctx.clearRect(0, 0, targetWidth, targetHeight);
    if (targetMime === 'image/jpeg') {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, targetWidth, targetHeight);
    }
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

    for (const quality of qualities) {
      const encoded = canvas.toDataURL(targetMime, quality);
      if (
        encoded.length <= MAX_FIRESTORE_DATA_URL_CHARS &&
        DATA_URL_PATTERN.test(encoded)
      ) {
        return {
          dataUrl: encoded,
          mimeType: targetMime,
          width: targetWidth,
          height: targetHeight,
        };
      }
    }
  }

  throw new Error(
    'A imagem é pesada demais para salvar. Tente uma versão com resolução menor.',
  );
}

export async function uploadImageToMediaCollection(
  file: File,
  published: boolean,
  onProgress?: (percent: number) => void,
): Promise<{ url: string; storagePath: string; width: number; height: number }> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Faça login como administrador para enviar imagens.');
  }

  onProgress?.(18);
  const prepared = await prepareImagePayload(file);
  onProgress?.(58);

  const mediaId = generateMediaId();
  const docPath = `media/${mediaId}`;

  try {
    await setDoc(doc(db, 'media', mediaId), {
      dataUrl: prepared.dataUrl,
      mimeType: prepared.mimeType,
      width: prepared.width,
      height: prepared.height,
      published: Boolean(published),
      ownerId: user.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, docPath);
  }

  const mediaUrl = `${MEDIA_URL_PREFIX}${mediaId}`;
  mediaCache.set(mediaUrl, prepared.dataUrl);
  onProgress?.(100);

  return {
    url: mediaUrl,
    storagePath: docPath,
    width: prepared.width,
    height: prepared.height,
  };
}

export async function resolveMediaUrl(src: string): Promise<string | null> {
  if (!src) return null;
  if (!isMediaUrl(src)) return src;

  const cached = mediaCache.get(src);
  if (cached) return cached;

  const mediaId = extractMediaId(src);
  if (!mediaId) return null;

  const existingRequest = inFlightRequests.get(src);
  if (existingRequest) {
    return existingRequest;
  }

  const request = (async () => {
    try {
      const snap = await getDoc(doc(db, 'media', mediaId));
      if (!snap.exists()) return null;
      const data = snap.data() as { dataUrl?: unknown };
      if (typeof data.dataUrl === 'string' && DATA_URL_PATTERN.test(data.dataUrl)) {
        mediaCache.set(src, data.dataUrl);
        return data.dataUrl;
      }
      return null;
    } catch (error) {
      try {
        handleFirestoreError(error, OperationType.GET, `media/${mediaId}`);
      } catch {
        return null;
      }
      return null;
    } finally {
      inFlightRequests.delete(src);
    }
  })();

  inFlightRequests.set(src, request);
  return request;
}

export function useResolvedMediaUrl(src?: string | null): {
  resolvedUrl: string | null;
  loading: boolean;
} {
  const [state, setState] = useState<{
    source: string | null;
    resolvedUrl: string | null;
    loading: boolean;
  }>(() => {
    const normalized = src ?? null;
    const immediate = getCachedMediaUrl(normalized);
    return {
      source: normalized,
      resolvedUrl: immediate,
      loading: Boolean(normalized && isMediaUrl(normalized) && !immediate),
    };
  });

  useEffect(() => {
    const normalized = src ?? null;
    if (!normalized) {
      setState({ source: null, resolvedUrl: null, loading: false });
      return;
    }

    const immediate = getCachedMediaUrl(normalized);
    if (immediate) {
      setState({ source: normalized, resolvedUrl: immediate, loading: false });
      return;
    }

    if (!isMediaUrl(normalized)) {
      setState({ source: normalized, resolvedUrl: normalized, loading: false });
      return;
    }

    let cancelled = false;
    setState({ source: normalized, resolvedUrl: null, loading: true });

    void resolveMediaUrl(normalized).then((url) => {
      if (!cancelled) {
        setState({ source: normalized, resolvedUrl: url, loading: false });
      }
    });

    return () => {
      cancelled = true;
    };
  }, [src]);

  // Evita retornar URL antiga durante a renderização do frame em que `src` mudou
  if ((src ?? null) !== state.source) {
    const immediate = getCachedMediaUrl(src);
    return {
      resolvedUrl: immediate,
      loading: Boolean(src && isMediaUrl(src) && !immediate),
    };
  }

  return {
    resolvedUrl: state.resolvedUrl,
    loading: state.loading,
  };
}

export async function syncMediaPublished(
  storagePath: string | undefined,
  published: boolean,
): Promise<void> {
  const mediaId = extractMediaId(storagePath);
  if (!mediaId) return;

  try {
    await updateDoc(doc(db, 'media', mediaId), {
      published: Boolean(published),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (message.includes('No document to update') || message.includes('not-found')) {
      return;
    }
    handleFirestoreError(error, OperationType.UPDATE, `media/${mediaId}`);
  }
}

export async function deleteMediaAsset(storagePath?: string): Promise<void> {
  const mediaId = extractMediaId(storagePath);
  if (!mediaId) return;

  mediaCache.delete(`${MEDIA_URL_PREFIX}${mediaId}`);
  try {
    await deleteDoc(doc(db, 'media', mediaId));
  } catch {
    // Mídia já removida ou inexistente; ignora com segurança
  }
}
