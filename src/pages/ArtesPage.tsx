import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  SketchArrow,
  SketchBox,
  SketchPaginationDots,
  type SketchVariant,
} from '../components/SketchPrimitives';
import { GalleryArtworkImage } from '../components/GalleryArtworkImage';
import { TactilePaperTilt } from '../components/TactilePaperTilt';
import { useAdminAuth } from '../contexts/AdminAuthContext';
import { useEffectsPreference } from '../contexts/EffectsPreferenceContext';
import { usePreloadGalleryImages } from '../lib/artworkManifest';
import {
  getCachedPublishedArtworks,
  hasCachedPublishedArtworks,
  subscribePublishedArtworks,
  type ArtworkRecord,
} from '../lib/portfolioData';

export interface MuralSlot {
  id: string;
  variant: SketchVariant;
  imageSrc?: string;
  alt?: string;
  title?: string;
  width?: number;
  height?: number;
}

interface ArtesPageProps {
  onOpenAdmin?: () => void;
}

// Estrutura limpa exibida enquanto nenhuma arte foi publicada no banco de dados
const EMPTY_MURAL_SLOTS: MuralSlot[] = [
  { id: 'slot-1', variant: 'a' },
  { id: 'slot-2', variant: 'b' },
  { id: 'slot-3', variant: 'c' },
  { id: 'slot-4', variant: 'd' },
];

interface AdaptiveFrameLayout {
  wrapperClass: string;
  aspectClass: string;
  sizes: string;
}

/**
 * Escolhe a proporção da moldura mais próxima da imagem real, mantendo limites
 * equilibrados (entre 2:3 vertical e 16:9 horizontal) para que nenhuma arte
 * fique estreita demais ou achatada demais na tela.
 */
function getAdaptiveMuralFrame(
  width?: number,
  height?: number,
): AdaptiveFrameLayout {
  if (!width || !height || width <= 0 || height <= 0) {
    return {
      wrapperClass: 'w-[min(100%,520px,60dvh)]',
      aspectClass: 'aspect-square',
      sizes: '(max-width: 640px) 92vw, 520px',
    };
  }

  const ratio = width / height;

  if (ratio < 0.71) {
    return {
      wrapperClass: 'w-[min(100%,390px,calc(62dvh*0.6667))]',
      aspectClass: 'aspect-[2/3]',
      sizes: '(max-width: 640px) 84vw, 390px',
    };
  }
  if (ratio < 0.78) {
    return {
      wrapperClass: 'w-[min(100%,430px,calc(62dvh*0.75))]',
      aspectClass: 'aspect-[3/4]',
      sizes: '(max-width: 640px) 88vw, 430px',
    };
  }
  if (ratio < 0.9) {
    return {
      wrapperClass: 'w-[min(100%,465px,calc(62dvh*0.8))]',
      aspectClass: 'aspect-[4/5]',
      sizes: '(max-width: 640px) 90vw, 465px',
    };
  }
  if (ratio <= 1.12) {
    return {
      wrapperClass: 'w-[min(100%,520px,60dvh)]',
      aspectClass: 'aspect-square',
      sizes: '(max-width: 640px) 92vw, 520px',
    };
  }
  if (ratio < 1.3) {
    return {
      wrapperClass: 'w-[min(100%,580px,calc(60dvh*1.25))]',
      aspectClass: 'aspect-[5/4]',
      sizes: '(max-width: 640px) 92vw, 580px',
    };
  }
  if (ratio < 1.43) {
    return {
      wrapperClass: 'w-[min(100%,610px,calc(60dvh*1.3333))]',
      aspectClass: 'aspect-[4/3]',
      sizes: '(max-width: 640px) 92vw, 610px',
    };
  }
  if (ratio < 1.64) {
    return {
      wrapperClass: 'w-[min(100%,650px,calc(58dvh*1.5))]',
      aspectClass: 'aspect-[3/2]',
      sizes: '(max-width: 640px) 94vw, 650px',
    };
  }
  return {
    wrapperClass: 'w-[min(100%,690px,calc(56dvh*1.7778))]',
    aspectClass: 'aspect-[16/9]',
    sizes: '(max-width: 640px) 94vw, 690px',
  };
}

function isCoarsePointerDevice(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(hover: none), (pointer: coarse)').matches;
}

export function ArtesPage({ onOpenAdmin }: ArtesPageProps) {
  const prefersReducedMotion = useReducedMotion();
  const { shouldReduceEffects } = useEffectsPreference();
  const [isTouchDevice] = useState<boolean>(isCoarsePointerDevice);
  const reduceMotion = Boolean(prefersReducedMotion || shouldReduceEffects);
  const disableBlurFilter = reduceMotion || isTouchDevice;
  const { isAdmin } = useAdminAuth();
  const [artworks, setArtworks] = useState<ArtworkRecord[]>(
    getCachedPublishedArtworks,
  );
  const [hasLoaded, setHasLoaded] = useState<boolean>(
    hasCachedPublishedArtworks,
  );
  const [measuredDims, setMeasuredDims] = useState<
    Record<string, { width: number; height: number }>
  >({});
  const [currentIndex, setCurrentIndex] = useState(0);
  const [direction, setDirection] = useState(1);
  const touchStartXRef = useRef<number | null>(null);

  useEffect(() => {
    return subscribePublishedArtworks(
      (items) => {
        setArtworks(items);
        setHasLoaded(true);
      },
      () => {
        // Mantém moldura limpa caso o banco esteja momentaneamente indisponível
        setHasLoaded(true);
      },
    );
  }, []);

  const slots = useMemo<MuralSlot[]>(() => {
    if (artworks.length === 0) {
      return hasLoaded ? EMPTY_MURAL_SLOTS : [{ id: 'loading-slot', variant: 'a' }];
    }
    return artworks.map((art) => ({
      id: art.id,
      variant: art.variant,
      imageSrc: art.imageUrl,
      alt: art.alt,
      title: art.title,
      width: art.width,
      height: art.height,
    }));
  }, [artworks, hasLoaded]);

  const total = slots.length;
  const hasMultiple = total > 1;
  const safeIndex = currentIndex % total;
  const activeSlot = slots[safeIndex];
  const prevSlot = slots[(safeIndex - 1 + total) % total];
  const nextSlot = slots[(safeIndex + 1) % total];

  const activeDims = measuredDims[activeSlot.id] ?? {
    width: activeSlot.width,
    height: activeSlot.height,
  };

  const frameLayout = useMemo(
    () =>
      activeSlot.imageSrc
        ? getAdaptiveMuralFrame(activeDims.width, activeDims.height)
        : getAdaptiveMuralFrame(),
    [activeSlot.imageSrc, activeDims.width, activeDims.height],
  );

  const handleDimensionsLoaded = useCallback(
    (slotId: string, dims: { width: number; height: number }) => {
      setMeasuredDims((prev) => {
        const current = prev[slotId];
        if (
          current &&
          current.width === dims.width &&
          current.height === dims.height
        ) {
          return prev;
        }
        return { ...prev, [slotId]: dims };
      });
    },
    [],
  );

  useEffect(() => {
    if (currentIndex >= total) {
      setCurrentIndex(0);
    }
  }, [currentIndex, total]);

  // Pré-carrega e pré-decodifica as artes adjacentes para troca instantânea no mural
  usePreloadGalleryImages(
    hasMultiple ? [prevSlot.imageSrc, nextSlot.imageSrc] : [],
  );

  const goPrev = useCallback(() => {
    if (total <= 1) return;
    setDirection(-1);
    setCurrentIndex((prev) => (prev - 1 + total) % total);
  }, [total]);

  const goNext = useCallback(() => {
    if (total <= 1) return;
    setDirection(1);
    setCurrentIndex((prev) => (prev + 1) % total);
  }, [total]);

  const goTo = useCallback(
    (index: number) => {
      if (index === safeIndex) return;
      setDirection(index > safeIndex ? 1 : -1);
      setCurrentIndex(index);
    },
    [safeIndex],
  );

  useEffect(() => {
    if (!hasMultiple) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'ArrowLeft') {
        goPrev();
      } else if (event.key === 'ArrowRight') {
        goNext();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [goNext, goPrev, hasMultiple]);

  const handleTouchStart = (event: React.TouchEvent<HTMLDivElement>) => {
    if (!hasMultiple) return;
    touchStartXRef.current = event.touches[0]?.clientX ?? null;
  };

  const handleTouchEnd = (event: React.TouchEvent<HTMLDivElement>) => {
    if (!hasMultiple || touchStartXRef.current === null) return;
    const endX = event.changedTouches[0]?.clientX ?? touchStartXRef.current;
    const deltaX = endX - touchStartXRef.current;
    touchStartXRef.current = null;

    if (Math.abs(deltaX) > 40) {
      if (deltaX > 0) {
        goPrev();
      } else {
        goNext();
      }
    }
  };

  return (
    <section
      aria-label="Mural de artes"
      className="flex w-full flex-col items-center gap-4 sm:gap-5"
    >
      <h1 className="sr-only">Mural de artes — fr0ggyArt</h1>

      {/* Linha principal: seta esquerda + mural adaptável com hachura + seta direita */}
      <div className="flex w-full items-center justify-center gap-4 sm:gap-8">
        {hasMultiple && (
          <button
            type="button"
            onClick={goPrev}
            aria-label="Arte anterior"
            className="sketch-boil-hover hidden h-12 w-12 shrink-0 cursor-pointer items-center justify-center rounded-full text-[var(--page-ink)] transition-transform duration-150 hover:-translate-x-1 hover:bg-[var(--page-hover-tint)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--page-ink)] sm:inline-flex"
          >
            <span className="sketch-boil-target">
              <SketchArrow direction="left" />
            </span>
          </button>
        )}

        {/* Mural centralizado que se adapta à proporção da imagem dentro de limites equilibrados */}
        <div
          onTouchStart={handleTouchStart}
          onTouchEnd={handleTouchEnd}
          className={`shrink-0 pr-2 pb-2 transition-[width] duration-300 ease-out motion-reduce:transition-none ${
            frameLayout.wrapperClass
          } ${hasMultiple ? 'sm:max-w-[calc(100%-10rem)]' : ''}`}
        >
          <TactilePaperTilt maxTilt={2} className="w-full">
            <SketchBox
              variant={activeSlot.variant}
              doubleFrame
              cornerTicks
              photoCorners
              crosshatchShadow
              bleedHover
              label={`Mural de artes, quadro ${safeIndex + 1} de ${total}`}
              className={`w-full ${frameLayout.aspectClass}`}
              contentClassName="relative h-full w-full overflow-hidden p-0"
            >
              {!hasLoaded && artworks.length === 0 ? (
                <div className="absolute inset-4 bg-[var(--page-surface-inner)]/55 sm:inset-7" />
              ) : (
                <AnimatePresence mode="wait" initial={false} custom={direction}>
                  <motion.div
                    key={activeSlot.id}
                    custom={direction}
                    initial={
                      disableBlurFilter
                        ? {
                            opacity: 0,
                            x: reduceMotion ? 0 : direction * 12,
                          }
                        : {
                            opacity: 0,
                            x: direction * 18,
                            scale: 0.99,
                            rotate: direction * 0.45,
                            filter:
                              'brightness(1.06) contrast(0.91) saturate(0.88) blur(2.2px)',
                          }
                    }
                    animate={
                      disableBlurFilter
                        ? { opacity: 1, x: 0 }
                        : {
                            opacity: 1,
                            x: 0,
                            scale: 1,
                            rotate: 0,
                            filter:
                              'brightness(1) contrast(1) saturate(1) blur(0px)',
                          }
                    }
                    exit={
                      disableBlurFilter
                        ? {
                            opacity: 0,
                            x: reduceMotion ? 0 : direction * -12,
                          }
                        : {
                            opacity: 0,
                            x: direction * -18,
                            scale: 0.992,
                            rotate: direction * -0.45,
                            filter: 'contrast(0.94) blur(1.4px)',
                          }
                    }
                    transition={
                      disableBlurFilter
                        ? { duration: reduceMotion ? 0.14 : 0.2, ease: [0.22, 1, 0.36, 1] }
                        : {
                            duration: 0.34,
                            ease: [0.22, 1, 0.36, 1],
                            filter: { duration: 0.42, ease: [0.22, 1, 0.36, 1] },
                          }
                    }
                    className={`absolute flex items-center justify-center overflow-hidden ${
                      activeSlot.imageSrc
                        ? 'inset-2.5 sm:inset-5'
                        : 'inset-4 bg-[var(--page-surface-inner)]/55 sm:inset-7'
                    }`}
                  >
                    {activeSlot.imageSrc ? (
                      <>
                        <GalleryArtworkImage
                          src={activeSlot.imageSrc}
                          alt={activeSlot.alt ?? `Arte ${safeIndex + 1}`}
                          width={activeDims.width}
                          height={activeDims.height}
                          priority
                          sizes={frameLayout.sizes}
                          onDimensionsLoaded={(dims) =>
                            handleDimensionsLoaded(activeSlot.id, dims)
                          }
                          pictureClassName="absolute inset-0 flex h-full w-full items-center justify-center"
                          className="h-full w-full object-contain transition-[transform,filter] duration-350 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:scale-[1.014] group-hover:contrast-[1.03] motion-reduce:transform-none"
                        />
                        {/* Brilho sutil de tinta fresca deslizando no hover */}
                        {!disableBlurFilter && (
                          <span
                            aria-hidden="true"
                            className="wet-ink-sheen pointer-events-none absolute inset-0"
                          />
                        )}
                        {/* Véu de tinta fresca absorvendo suavemente na revelação da arte */}
                        {!disableBlurFilter && (
                          <motion.span
                            aria-hidden="true"
                            initial={{ opacity: 0.42, scale: 0.97 }}
                            animate={{ opacity: 0, scale: 1.03 }}
                            transition={{
                              duration: 0.5,
                              ease: [0.22, 1, 0.36, 1],
                            }}
                            className="wet-ink-wash-veil pointer-events-none absolute inset-0"
                          />
                        )}
                      </>
                    ) : (
                      <div className="h-full w-full" />
                    )}
                  </motion.div>
                </AnimatePresence>
              )}
            </SketchBox>
          </TactilePaperTilt>
        </div>

        {hasMultiple && (
          <button
            type="button"
            onClick={goNext}
            aria-label="Próxima arte"
            className="sketch-boil-hover hidden h-12 w-12 shrink-0 cursor-pointer items-center justify-center rounded-full text-[var(--page-ink)] transition-transform duration-150 hover:translate-x-1 hover:bg-[var(--page-hover-tint)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--page-ink)] sm:inline-flex"
          >
            <span className="sketch-boil-target">
              <SketchArrow direction="right" />
            </span>
          </button>
        )}
      </div>

      {/* Título opcional discreto quando preenchido pelo artista */}
      <AnimatePresence mode="wait">
        {activeSlot.title && (
          <motion.p
            key={`title-${activeSlot.id}`}
            initial={{ opacity: 0, y: reduceMotion ? 0 : 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={{
              duration: reduceMotion ? 0.12 : 0.24,
              ease: [0.22, 1, 0.36, 1],
            }}
            className="font-sketch text-[15px] text-[var(--page-ink-soft)]"
          >
            {activeSlot.title}
          </motion.p>
        )}
      </AnimatePresence>

      {/* Controles inferiores: bolinhas em janela deslizante (+ setas no mobile) */}
      {hasMultiple && (
        <div className="flex flex-col items-center gap-1.5">
          <div className="flex items-center justify-center gap-2 sm:gap-4">
            <button
              type="button"
              onClick={goPrev}
              aria-label="Arte anterior"
              className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[var(--page-ink)] transition-colors duration-150 hover:bg-[var(--page-hover-tint)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--page-ink)] sm:hidden"
            >
              <SketchArrow direction="left" />
            </button>

            <SketchPaginationDots
              total={total}
              activeIndex={safeIndex}
              onSelect={goTo}
              ariaLabel="Selecionar quadro do mural"
              itemLabel="arte"
              maxVisible={7}
            />

            <button
              type="button"
              onClick={goNext}
              aria-label="Próxima arte"
              className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[var(--page-ink)] transition-colors duration-150 hover:bg-[var(--page-hover-tint)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--page-ink)] sm:hidden"
            >
              <SketchArrow direction="right" />
            </button>
          </div>

          {total > 7 && (
            <span
              aria-live="polite"
              className="font-sketch text-[12px] tracking-[0.08em] text-[var(--page-ink-soft)] opacity-75"
            >
              {String(safeIndex + 1).padStart(2, '0')} /{' '}
              {String(total).padStart(2, '0')}
            </span>
          )}
        </div>
      )}

      {/* Atalho discreto exibido apenas para o administrador autenticado */}
      {isAdmin && onOpenAdmin && (
        <button
          type="button"
          onClick={onOpenAdmin}
          className="font-sketch cursor-pointer text-xs text-[var(--page-ink-soft)] underline decoration-[var(--page-ink)]/40 underline-offset-4 transition-colors hover:text-[var(--page-ink)] hover:decoration-[var(--page-accent)] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--page-ink)]"
        >
          gerenciar mural
        </button>
      )}
    </section>
  );
}
