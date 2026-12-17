import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  ChevronLeft,
  ChevronRight,
  Heart,
  Layers,
  Maximize2,
  MessageCircle,
  Music2,
  Pin,
} from 'lucide-react';
import type { BlogGalleryImage, BlogPostRecord } from '../lib/portfolioData';
import { useResolvedMediaUrl } from '../lib/mediaStore';
import {
  SketchBox,
  SketchPaginationDots,
} from './SketchPrimitives';

interface DiaryCarouselImageProps {
  image: BlogGalleryImage;
  fallbackAlt: string;
  onImageError?: () => void;
}

function DiaryCarouselImage({
  image,
  fallbackAlt,
  onImageError,
}: DiaryCarouselImageProps) {
  const { resolvedUrl } = useResolvedMediaUrl(image.url, { preferDirect: true });
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [image.url, resolvedUrl]);

  if (!resolvedUrl || failed) {
    return (
      <div className="flex aspect-[4/3] w-full flex-col items-center justify-center gap-1.5 bg-[var(--page-surface-inner)]/70 px-6 text-center">
        <span className="font-sketch text-sm text-[var(--page-ink-soft)]">
          recorte indisponível no momento
        </span>
      </div>
    );
  }

  return (
    <img
      src={resolvedUrl}
      alt={image.caption || fallbackAlt}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => {
        setFailed(true);
        onImageError?.();
      }}
      className="max-h-[540px] min-h-[240px] w-full object-contain select-none"
    />
  );
}

interface DiaryFeedCarouselProps {
  images: BlogGalleryImage[];
  postTitle: string;
  onExpand: (index: number) => void;
  onDoubleTapLike?: () => void;
  showHeartBurst?: boolean;
  compact?: boolean;
}

/**
 * Carrossel editorial inspirado no Instagram adaptado à estética analógica:
 * suporta deslize por toque, setas laterais, bolinhas rabiscadas, contador discreto,
 * clique duplo para curtir e botão para ampliar no lightbox.
 */
export function DiaryFeedCarousel({
  images,
  postTitle,
  onExpand,
  onDoubleTapLike,
  showHeartBurst = false,
  compact = false,
}: DiaryFeedCarouselProps) {
  const prefersReducedMotion = useReducedMotion();
  const [activeIndex, setActiveIndex] = useState(0);
  const touchStartXRef = useRef<number | null>(null);
  const lastTapRef = useRef<number>(0);

  const total = images.length;
  const safeIndex = activeIndex < total ? activeIndex : 0;
  const current = images[safeIndex];

  if (!current) return null;

  const goPrev = () => {
    if (total <= 1) return;
    setActiveIndex((prev) => (prev - 1 + total) % total);
  };

  const goNext = () => {
    if (total <= 1) return;
    setActiveIndex((prev) => (prev + 1) % total);
  };

  const handleTouchStart = (event: React.TouchEvent<HTMLDivElement>) => {
    if (total <= 1) return;
    touchStartXRef.current = event.touches[0]?.clientX ?? null;
  };

  const handleTouchEnd = (event: React.TouchEvent<HTMLDivElement>) => {
    if (total <= 1 || touchStartXRef.current === null) return;
    const endX = event.changedTouches[0]?.clientX ?? touchStartXRef.current;
    const deltaX = endX - touchStartXRef.current;
    touchStartXRef.current = null;
    if (Math.abs(deltaX) > 40) {
      if (deltaX > 0) goPrev();
      else goNext();
    }
  };

  const handleSurfaceClick = () => {
    if (!onDoubleTapLike) return;
    const now = Date.now();
    if (now - lastTapRef.current < 320) {
      lastTapRef.current = 0;
      onDoubleTapLike();
    } else {
      lastTapRef.current = now;
    }
  };

  return (
    <div className="flex w-full flex-col gap-2">
      <div
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
        onClick={handleSurfaceClick}
        className={`group/media relative flex w-full items-center justify-center overflow-hidden border-y border-[var(--page-ink)]/18 bg-[var(--page-surface-inner)]/65 ${
          compact ? 'max-h-[480px]' : 'max-h-[540px]'
        }`}
      >
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={`${current.url}-${safeIndex}`}
            initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0.45 }}
            animate={{ opacity: 1 }}
            exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0.45 }}
            transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
            className="flex w-full items-center justify-center"
          >
            <DiaryCarouselImage image={current} fallbackAlt={postTitle} />
          </motion.div>
        </AnimatePresence>

        {/* Coração rabiscado momentâneo ao dar toque duplo na foto */}
        <AnimatePresence>
          {showHeartBurst && (
            <motion.div
              key="double-tap-heart"
              aria-hidden="true"
              initial={
                prefersReducedMotion
                  ? { opacity: 0 }
                  : { opacity: 0, scale: 0.55, rotate: -6 }
              }
              animate={
                prefersReducedMotion
                  ? { opacity: 0.95 }
                  : { opacity: 0.96, scale: 1.08, rotate: 0 }
              }
              exit={
                prefersReducedMotion
                  ? { opacity: 0 }
                  : { opacity: 0, scale: 1.24 }
              }
              transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
              className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center"
            >
              <svg
                viewBox="0 0 24 24"
                className="h-20 w-20 drop-shadow-[0_4px_14px_rgba(0,0,0,0.35)]"
                fill="none"
              >
                <path
                  d="M 12.1 20.1 C 8.4 17.1, 4.1 13.7, 3.6 9.3 C 3.3 6.5, 5.4 4.5, 7.9 4.7 C 9.8 4.9, 11.2 6.2, 12.0 7.7 C 12.9 6.0, 14.5 4.6, 16.4 4.7 C 19.0 4.8, 20.8 6.9, 20.4 9.7 C 19.8 13.9, 15.6 17.3, 12.1 20.1 Z"
                  fill="var(--page-accent)"
                  stroke="#FAF8F3"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Botão ampliar no canto inferior direito */}
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            onExpand(safeIndex);
          }}
          aria-label={`Ampliar imagem ${safeIndex + 1} de ${total} da nota ${postTitle}`}
          title="Ampliar imagem"
          className="absolute right-2.5 bottom-2.5 z-10 inline-flex h-9 w-9 cursor-pointer items-center justify-center border border-white/25 bg-black/60 text-white backdrop-blur-[2px] transition-opacity duration-150 hover:bg-black/80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white sm:opacity-80 sm:group-hover/media:opacity-100"
        >
          <Maximize2 className="h-4 w-4" aria-hidden="true" />
        </button>

        {/* Contador discreto no canto superior direito quando houver várias imagens */}
        {total > 1 && (
          <span
            aria-live="polite"
            className="pointer-events-none absolute top-2.5 right-2.5 z-10 bg-black/65 px-2 py-0.5 text-[11px] tabular-nums text-white backdrop-blur-[2px]"
          >
            {safeIndex + 1} / {total}
          </span>
        )}

        {/* Setas laterais do carrossel */}
        {total > 1 && (
          <>
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                goPrev();
              }}
              aria-label="Imagem anterior do carrossel"
              className="absolute top-1/2 left-2.5 z-10 inline-flex h-10 w-10 -translate-y-1/2 cursor-pointer items-center justify-center border border-white/25 bg-black/55 text-white backdrop-blur-[2px] transition-opacity duration-150 hover:bg-black/80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white sm:opacity-80 sm:group-hover/media:opacity-100"
            >
              <ChevronLeft className="h-5 w-5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                goNext();
              }}
              aria-label="Próxima imagem do carrossel"
              className="absolute top-1/2 right-2.5 z-10 inline-flex h-10 w-10 -translate-y-1/2 cursor-pointer items-center justify-center border border-white/25 bg-black/55 text-white backdrop-blur-[2px] transition-opacity duration-150 hover:bg-black/80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white sm:opacity-80 sm:group-hover/media:opacity-100"
            >
              <ChevronRight className="h-5 w-5" aria-hidden="true" />
            </button>
          </>
        )}
      </div>

      {/* Bolinhas rabiscadas de paginação + legenda da foto ativa */}
      {(total > 1 || current.caption) && (
        <div className="flex flex-col items-center gap-1 px-4">
          {total > 1 && (
            <SketchPaginationDots
              total={total}
              activeIndex={safeIndex}
              onSelect={setActiveIndex}
              ariaLabel={`Selecionar imagem da nota ${postTitle}`}
              itemLabel="foto"
              maxVisible={6}
              buttonClassName="h-6 w-6"
            />
          )}
          {current.caption && (
            <p className="text-center text-xs italic text-[var(--page-ink-soft)]">
              {current.caption}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

interface DiaryGridTileProps {
  post: BlogPostRecord;
  images: BlogGalleryImage[];
  dateLabel: string;
  onOpen: (slug: string) => void;
}

/**
 * Cartão quadrado estilo grade do Instagram para explorar o diário visualmente.
 * Notas com foto destacam o recorte; notas só de texto viram folhas pautadas editoriais.
 */
export function DiaryGridTile({
  post,
  images,
  dateLabel,
  onOpen,
}: DiaryGridTileProps) {
  const cover = images[0];
  const { resolvedUrl } = useResolvedMediaUrl(cover?.url ?? '', {
    preferDirect: true,
  });
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [cover?.url, resolvedUrl]);

  const hasPhoto = Boolean(cover && resolvedUrl && !failed);
  const excerpt = post.body
    .replace(/^>\s?/gm, '')
    .replace(/\s+/g, ' ')
    .trim();

  return (
    <button
      type="button"
      onClick={() => onOpen(post.slug)}
      aria-label={`Abrir nota do diário: ${post.title}`}
      className="group relative block aspect-square w-full cursor-pointer text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--page-ink)]"
    >
      <SketchBox
        variant={post.variant}
        crosshatchShadow={false}
        bleedHover
        className="h-full w-full overflow-hidden bg-[var(--page-surface)]"
        contentClassName="relative h-full w-full overflow-hidden p-0"
      >
        {hasPhoto && resolvedUrl ? (
          <>
            <img
              src={resolvedUrl}
              alt={cover?.caption || post.title}
              loading="lazy"
              decoding="async"
              referrerPolicy="no-referrer"
              onError={() => setFailed(true)}
              className="h-full w-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.04] motion-reduce:transform-none"
            />
            {/* Gradiente medido no rodapé da foto para legibilidade garantida */}
            <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/80 via-black/25 to-transparent opacity-85 transition-opacity duration-200 group-hover:opacity-95" />

            {/* Indicadores discretos no canto superior (fixado / carrossel / música) */}
            {(post.pinned || images.length > 1 || post.previewTrack) && (
              <div className="pointer-events-none absolute top-2 right-2 z-10 flex items-center gap-1.5 text-white drop-shadow-[0_1px_3px_rgba(0,0,0,0.8)]">
                {post.pinned && <Pin className="h-3.5 w-3.5" aria-hidden="true" />}
                {post.previewTrack && (
                  <Music2 className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                {images.length > 1 && (
                  <Layers className="h-3.5 w-3.5" aria-hidden="true" />
                )}
              </div>
            )}

            <div className="absolute inset-x-0 bottom-0 z-10 flex flex-col gap-1 p-2.5 text-white sm:p-3">
              <p className="font-sketch line-clamp-2 text-[14px] leading-snug sm:text-[15px]">
                {post.title}
              </p>
              <div className="flex items-center justify-between gap-2 text-[11px] tabular-nums text-white/85">
                <span className="truncate">{dateLabel}</span>
                <span className="inline-flex shrink-0 items-center gap-2">
                  {post.likeCount > 0 && (
                    <span className="inline-flex items-center gap-0.5">
                      <Heart className="h-3 w-3 fill-current" aria-hidden="true" />
                      {post.likeCount}
                    </span>
                  )}
                  {post.commentCount > 0 && (
                    <span className="inline-flex items-center gap-0.5">
                      <MessageCircle className="h-3 w-3" aria-hidden="true" />
                      {post.commentCount}
                    </span>
                  )}
                </span>
              </div>
            </div>
          </>
        ) : (
          /* Cartão editorial pautado para notas escritas sem imagem */
          <div className="sketch-notebook-lined flex h-full w-full flex-col justify-between bg-[var(--page-surface)] p-3 sm:p-3.5">
            <div className="flex items-center justify-between gap-1.5 text-[11px] text-[var(--page-ink-soft)]">
              <span className="truncate tabular-nums">{dateLabel}</span>
              <span className="inline-flex shrink-0 items-center gap-1 text-[var(--page-accent)]">
                {post.pinned && <Pin className="h-3 w-3" aria-hidden="true" />}
                {post.previewTrack && (
                  <Music2 className="h-3 w-3" aria-hidden="true" />
                )}
              </span>
            </div>

            <div className="my-auto flex flex-col gap-1.5 py-1">
              <p className="font-sketch line-clamp-2 text-[15px] leading-snug text-[var(--page-ink)] transition-colors group-hover:text-[var(--page-accent)] sm:text-[16px]">
                {post.title}
              </p>
              {excerpt && (
                <p className="line-clamp-3 text-[12px] leading-relaxed text-[var(--page-ink-soft)]">
                  {excerpt}
                </p>
              )}
            </div>

            <div className="flex items-center justify-between gap-2 border-t border-dashed border-[var(--page-ink)]/20 pt-1.5 text-[11px] tabular-nums text-[var(--page-ink-soft)]">
              <span className="truncate">
                {post.mood ? post.mood : 'nota de texto'}
              </span>
              <span className="inline-flex shrink-0 items-center gap-2">
                {post.likeCount > 0 && (
                  <span className="inline-flex items-center gap-0.5">
                    <Heart className="h-3 w-3" aria-hidden="true" />
                    {post.likeCount}
                  </span>
                )}
                {post.commentCount > 0 && (
                  <span className="inline-flex items-center gap-0.5">
                    <MessageCircle className="h-3 w-3" aria-hidden="true" />
                    {post.commentCount}
                  </span>
                )}
              </span>
            </div>
          </div>
        )}
      </SketchBox>
    </button>
  );
}
