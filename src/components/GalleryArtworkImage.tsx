import { useEffect, useRef, useState } from 'react';
import { useArtworkManifestEntry } from '../lib/artworkManifest';
import { useResolvedMediaUrl } from '../lib/mediaStore';

interface GalleryArtworkImageProps {
  src: string;
  alt: string;
  width?: number;
  height?: number;
  className?: string;
  pictureClassName?: string;
  priority?: boolean;
  sizes?: string;
  onDimensionsLoaded?: (dims: { width: number; height: number }) => void;
}

/**
 * Renderizador performático sem perda de qualidade para artes originais da galeria:
 * - Resolve referências media:// servidas em binário com cache de navegador
 * - Entrega variante WebP matematicamente lossless via <picture> quando gerada no build
 * - Injeta width/height intrínsecos para evitar layout shift (CLS = 0)
 * - Decodificação assíncrona com transição suave e exibição imediata se já estiver em cache
 */
export function GalleryArtworkImage({
  src,
  alt,
  width,
  height,
  className = '',
  pictureClassName = 'flex h-full w-full items-center justify-center',
  priority = false,
  sizes,
  onDimensionsLoaded,
}: GalleryArtworkImageProps) {
  const entry = useArtworkManifestEntry(src);
  const { resolvedUrl } = useResolvedMediaUrl(src, { preferDirect: true });
  const imgRef = useRef<HTMLImageElement | null>(null);
  const onDimensionsLoadedRef = useRef(onDimensionsLoaded);
  onDimensionsLoadedRef.current = onDimensionsLoaded;
  const [loadedSrc, setLoadedSrc] = useState<string | null>(null);
  const [retryNonce, setRetryNonce] = useState(0);
  const retryTimerRef = useRef<number | null>(null);

  const activeUrl =
    resolvedUrl && retryNonce > 0 && resolvedUrl.startsWith('/api/media/')
      ? `${resolvedUrl}${resolvedUrl.includes('?') ? '&' : '?'}r=${retryNonce}`
      : resolvedUrl;

  const isLoaded = Boolean(activeUrl && loadedSrc === activeUrl);
  const resolvedWidth = width ?? entry?.width;
  const resolvedHeight = height ?? entry?.height;

  useEffect(() => {
    setRetryNonce(0);
    if (retryTimerRef.current !== null) {
      window.clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
  }, [resolvedUrl]);

  useEffect(() => {
    if (!activeUrl) return;

    const img = imgRef.current;
    if (img && img.complete && img.naturalWidth > 0) {
      setLoadedSrc(activeUrl);
      onDimensionsLoadedRef.current?.({
        width: img.naturalWidth,
        height: img.naturalHeight,
      });
      return;
    }

    // Garante que uma imagem já carregada em cache no Safari/mobile nunca fique presa em opacity-0
    const revealFallback = window.setTimeout(() => {
      setLoadedSrc((prev) => (prev === activeUrl ? prev : activeUrl));
    }, 900);

    return () => {
      window.clearTimeout(revealFallback);
    };
  }, [activeUrl, entry?.webp]);

  useEffect(() => {
    return () => {
      if (retryTimerRef.current !== null) {
        window.clearTimeout(retryTimerRef.current);
      }
    };
  }, []);

  if (!activeUrl) {
    return <div className={pictureClassName} aria-hidden="true" />;
  }

  return (
    <picture className={pictureClassName}>
      {entry?.webp ? (
        <source srcSet={entry.webp} type="image/webp" sizes={sizes} />
      ) : null}
      <img
        ref={imgRef}
        src={activeUrl}
        alt={alt}
        width={resolvedWidth}
        height={resolvedHeight}
        sizes={sizes}
        loading={priority ? 'eager' : 'lazy'}
        decoding="async"
        fetchPriority={priority ? 'high' : 'auto'}
        referrerPolicy="no-referrer"
        draggable={false}
        onLoad={(event) => {
          setLoadedSrc(activeUrl);
          const img = event.currentTarget;
          if (img.naturalWidth > 0 && img.naturalHeight > 0) {
            onDimensionsLoaded?.({
              width: img.naturalWidth,
              height: img.naturalHeight,
            });
          }
        }}
        onError={() => {
          if (
            retryNonce === 0 &&
            resolvedUrl &&
            resolvedUrl.startsWith('/api/media/')
          ) {
            retryTimerRef.current = window.setTimeout(() => {
              setRetryNonce(1);
            }, 650);
            return;
          }
          setLoadedSrc(activeUrl);
        }}
        className={`${className} transition-opacity duration-150 ${
          isLoaded ? 'opacity-100' : 'opacity-0'
        }`}
      />
    </picture>
  );
}
