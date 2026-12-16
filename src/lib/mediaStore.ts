import { useEffect, useState } from 'react';
import { apiFetch, getAdminToken } from './apiClient';

export const MEDIA_URL_PREFIX = 'media://';
const VALID_ID_PATTERN = /^[a-zA-Z0-9_-]{1,128}$/;
const DATA_URL_PATTERN = /^data:image\/(webp|png|jpeg);base64,[A-Za-z0-9+/=]+$/;
const MAX_MEDIA_DATA_URL_CHARS = 880_000;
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

export function getDirectMediaFileUrl(src?: string | null): string | null {
  if (!src) return null;
  if (!isMediaUrl(src)) return src;
  const mediaId = extractMediaId(src);
  return mediaId ? `/api/media/${encodeURIComponent(mediaId)}/file` : null;
}

export function getCachedMediaUrl(
  src?: string | null,
  preferDirect = false,
): string | null {
  if (!src) return null;
  if (!isMediaUrl(src)) return src;
  const cached = mediaCache.get(src);
  if (cached) return cached;
  if (preferDirect || !getAdminToken()) {
    return getDirectMediaFileUrl(src);
  }
  return null;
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
 * Prepara a imagem para persistência direta na tabela media_assets do banco SQL:
 * - Arquivos PNG/JPG/WebP de até 640 KB são preservados bit-a-bit (100% lossless).
 * - Arquivos maiores ou em outros formatos são convertidos para WebP em alta nitidez.
 */
async function prepareImagePayload(file: File): Promise<PreparedMediaPayload> {
  if (!isSupportedRasterImageFile(file)) {
    throw new Error(
      'Formato não suportado. Envie uma imagem PNG, JPG, WebP, GIF ou AVIF.',
    );
  }

  const img = await loadHtmlImageFromFile(file);
  const naturalWidth = Math.max(
    1,
    Math.min(20000, Math.round(img.naturalWidth || 1200)),
  );
  const naturalHeight = Math.max(
    1,
    Math.min(20000, Math.round(img.naturalHeight || 1200)),
  );

  if (
    LOSSLESS_PASSTHROUGH_MIME_TYPES.has(file.type) &&
    file.size <= LOSSLESS_PASSTHROUGH_MAX_BYTES
  ) {
    const rawDataUrl = await readFileAsDataUrl(file);
    if (
      rawDataUrl.length <= MAX_MEDIA_DATA_URL_CHARS &&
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

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Não foi possível processar a imagem neste navegador.');
  }

  const maxEdges = [1800, 1500, 1280, 1024, 860, 720];
  const qualities = [0.92, 0.86, 0.8, 0.72, 0.64, 0.56];
  const supportsWebpExport = canvas
    .toDataURL('image/webp')
    .startsWith('data:image/webp');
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
        encoded.length <= MAX_MEDIA_DATA_URL_CHARS &&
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

const MAX_AVATAR_DATA_URL_CHARS = 220_000;

/**
 * Recorta a imagem selecionada em quadrado centralizado e compacta em WebP/JPEG
 * nítido para foto de perfil de visitante (até 360x360, leve no banco SQL).
 */
export async function prepareVisitorAvatarPayload(
  file: File,
): Promise<PreparedMediaPayload> {
  if (!isSupportedRasterImageFile(file)) {
    throw new Error(
      'Formato não suportado. Escolha uma foto PNG, JPG, WebP, GIF ou AVIF.',
    );
  }

  const img = await loadHtmlImageFromFile(file);
  const naturalWidth = Math.max(1, img.naturalWidth || 360);
  const naturalHeight = Math.max(1, img.naturalHeight || 360);

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Não foi possível processar a imagem neste navegador.');
  }

  const supportsWebpExport = canvas
    .toDataURL('image/webp')
    .startsWith('data:image/webp');
  const targetMime: 'image/webp' | 'image/jpeg' = supportsWebpExport
    ? 'image/webp'
    : 'image/jpeg';

  // Recorte centralizado 1:1
  const side = Math.min(naturalWidth, naturalHeight);
  const sx = Math.max(0, Math.floor((naturalWidth - side) / 2));
  const sy = Math.max(0, Math.floor((naturalHeight - side) / 2));

  const sizes = [360, 280, 220];
  const qualities = [0.88, 0.8, 0.7, 0.6];

  for (const targetSize of sizes) {
    const dim = Math.min(targetSize, Math.max(128, Math.round(side)));
    canvas.width = dim;
    canvas.height = dim;
    ctx.clearRect(0, 0, dim, dim);
    if (targetMime === 'image/jpeg') {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, dim, dim);
    }
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, sx, sy, side, side, 0, 0, dim, dim);

    for (const quality of qualities) {
      const encoded = canvas.toDataURL(targetMime, quality);
      if (
        encoded.length <= MAX_AVATAR_DATA_URL_CHARS &&
        DATA_URL_PATTERN.test(encoded)
      ) {
        return {
          dataUrl: encoded,
          mimeType: targetMime,
          width: dim,
          height: dim,
        };
      }
    }
  }

  throw new Error(
    'Não foi possível compactar a foto escolhida. Tente outra imagem menor.',
  );
}

export async function uploadImageToMediaCollection(
  file: File,
  published: boolean,
  onProgress?: (percent: number) => void,
): Promise<{ url: string; storagePath: string; width: number; height: number }> {
  onProgress?.(18);
  const prepared = await prepareImagePayload(file);
  onProgress?.(58);

  const created = await apiFetch<{
    id: string;
    url: string;
    storagePath: string;
    width: number;
    height: number;
  }>('/api/media', {
    method: 'POST',
    requireAuth: true,
    body: {
      dataUrl: prepared.dataUrl,
      mimeType: prepared.mimeType,
      width: prepared.width,
      height: prepared.height,
      published: Boolean(published),
    },
  });

  mediaCache.set(created.url, prepared.dataUrl);
  onProgress?.(100);

  return {
    url: created.url,
    storagePath: created.storagePath,
    width: created.width,
    height: created.height,
  };
}

export async function resolveMediaUrl(
  src: string,
  preferDirect = false,
): Promise<string | null> {
  if (!src) return null;
  if (!isMediaUrl(src)) return src;

  const cached = mediaCache.get(src);
  if (cached) return cached;

  const mediaId = extractMediaId(src);
  if (!mediaId) return null;

  if (preferDirect || !getAdminToken()) {
    return `/api/media/${encodeURIComponent(mediaId)}/file`;
  }

  const existingRequest = inFlightRequests.get(src);
  if (existingRequest) {
    return existingRequest;
  }

  const request = (async () => {
    try {
      const data = await apiFetch<{ dataUrl?: unknown }>(
        `/api/media/${encodeURIComponent(mediaId)}`,
      );
      if (
        typeof data?.dataUrl === 'string' &&
        DATA_URL_PATTERN.test(data.dataUrl)
      ) {
        mediaCache.set(src, data.dataUrl);
        return data.dataUrl;
      }
      return null;
    } catch {
      return null;
    } finally {
      inFlightRequests.delete(src);
    }
  })();

  inFlightRequests.set(src, request);
  return request;
}

export function useResolvedMediaUrl(
  src?: string | null,
  options?: { preferDirect?: boolean },
): {
  resolvedUrl: string | null;
  loading: boolean;
} {
  const preferDirect = options?.preferDirect === true;

  const [state, setState] = useState<{
    source: string | null;
    resolvedUrl: string | null;
    loading: boolean;
  }>(() => {
    const normalized = src ?? null;
    const immediate = getCachedMediaUrl(normalized, preferDirect);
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

    const immediate = getCachedMediaUrl(normalized, preferDirect);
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

    void resolveMediaUrl(normalized, preferDirect).then((url) => {
      if (!cancelled) {
        setState({ source: normalized, resolvedUrl: url, loading: false });
      }
    });

    return () => {
      cancelled = true;
    };
  }, [src, preferDirect]);

  if ((src ?? null) !== state.source) {
    const immediate = getCachedMediaUrl(src, preferDirect);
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
    await apiFetch(`/api/media/${encodeURIComponent(mediaId)}`, {
      method: 'PATCH',
      requireAuth: true,
      body: { published: Boolean(published) },
    });
  } catch {
    // Mídia inexistente ou já removida; ignora com segurança
  }
}

export async function deleteMediaAsset(storagePath?: string): Promise<void> {
  const mediaId = extractMediaId(storagePath);
  if (!mediaId) return;

  mediaCache.delete(`${MEDIA_URL_PREFIX}${mediaId}`);
  try {
    await apiFetch(`/api/media/${encodeURIComponent(mediaId)}`, {
      method: 'DELETE',
      requireAuth: true,
    });
  } catch {
    // Mídia já removida ou inexistente; ignora com segurança
  }
}
