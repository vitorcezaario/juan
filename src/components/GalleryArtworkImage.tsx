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
 * - Resolve referências media:// armazenadas no Firestore com cache em sessão
 * - Entrega variante WebP matematicamente lossless via <picture> quando gerada no build
 * - Injeta width/height intrínsecos (do Firestore ou manifesto) para evitar layout shift (CLS = 0)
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
  const { resolvedUrl } = useResolvedMediaUrl(src);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const onDimensionsLoadedRef = useRef(onDimensionsLoaded);
  onDimensionsLoadedRef.current = onDimensionsLoaded;
  const [loadedSrc, setLoadedSrc] = useState<string | null>(null);

  const isLoaded = Boolean(resolvedUrl && loadedSrc === resolvedUrl);
  const resolvedWidth = width ?? entry?.width;
  const resolvedHeight = height ?? entry?.height;

  useEffect(() => {
    const img = imgRef.current;
    if (resolvedUrl && img && img.complete && img.naturalWidth > 0) {
      setLoadedSrc(resolvedUrl);
      onDimensionsLoadedRef.current?.({
        width: img.naturalWidth,
        height: img.naturalHeight,
      });
    }
  }, [resolvedUrl, entry?.webp]);

  if (!resolvedUrl) {
    return <div className={pictureClassName} aria-hidden="true" />;
  }

  return (
    <picture className={pictureClassName}>
      {entry?.webp ? (
        <source srcSet={entry.webp} type="image/webp" sizes={sizes} />
      ) : null}
      <img
        ref={imgRef}
        src={resolvedUrl}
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
          setLoadedSrc(resolvedUrl);
          const img = event.currentTarget;
          if (img.naturalWidth > 0 && img.naturalHeight > 0) {
            onDimensionsLoaded?.({
              width: img.naturalWidth,
              height: img.naturalHeight,
            });
          }
        }}
        onError={() => setLoadedSrc(resolvedUrl)}
        className={`${className} transition-opacity duration-200 ${
          isLoaded ? 'opacity-100' : 'opacity-0'
        }`}
      />
    </picture>
  );
}
