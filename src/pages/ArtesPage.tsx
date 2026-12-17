import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Bookmark } from 'lucide-react';
import {
  SketchArrow,
  SketchBox,
  SketchDivider,
  SketchPaginationDots,
  type SketchVariant,
} from '../components/SketchPrimitives';
import { GalleryArtworkImage } from '../components/GalleryArtworkImage';
import { TactilePaperTilt } from '../components/TactilePaperTilt';
import { useAdminAuth } from '../contexts/AdminAuthContext';
import { useVisitorAuth } from '../contexts/VisitorAuthContext';
import { useEffectsPreference } from '../contexts/EffectsPreferenceContext';
import { usePreloadGalleryImages } from '../lib/artworkManifest';
import {
  MuralIndexModal,
  matchesArtworkQuery,
  type MuralIndexItem,
} from '../components/MuralIndexModal';
import { ItemCommentsSection } from '../components/ItemCommentsSection';
import {
  getCachedCommentCounts,
  getCachedPublishedArtworks,
  hasCachedPublishedArtworks,
  subscribeCommentCounts,
  subscribeMyBookmarks,
  subscribePublishedArtworks,
  toggleArtworkLike,
  toggleUserBookmark,
  type ArtworkRecord,
  type CommentCountsMap,
} from '../lib/portfolioData';

export interface MuralSlot {
  id: string;
  variant: SketchVariant;
  imageSrc?: string;
  alt?: string;
  title?: string;
  width?: number;
  height?: number;
  createdAt?: number;
  likeCount?: number;
  weeklyLikeCount?: number;
  likedByMe?: boolean;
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
  const { isSignedIn, openAuthModal } = useVisitorAuth();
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
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [isCommentsOpen, setIsCommentsOpen] = useState(false);
  const [isIndexOpen, setIsIndexOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [commentCounts, setCommentCounts] = useState<CommentCountsMap>(
    getCachedCommentCounts,
  );
  const [savedArtworkIds, setSavedArtworkIds] = useState<Set<string>>(
    new Set(),
  );
  const [bookmarkBusy, setBookmarkBusy] = useState(false);
  const [likingIds, setLikingIds] = useState<Record<string, boolean>>({});
  const [likeError, setLikeError] = useState<string | null>(null);
  const touchStartXRef = useRef<number | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const muralTopRef = useRef<HTMLDivElement | null>(null);
  const handledDeepLinkRef = useRef(false);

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

  useEffect(() => {
    return subscribeCommentCounts(setCommentCounts);
  }, []);

  useEffect(() => {
    return subscribeMyBookmarks(({ artworkIds }) => {
      setSavedArtworkIds(artworkIds);
    });
  }, []);

  // Permite abrir diretamente uma arte salva pelo link /?arte=<id>
  useEffect(() => {
    if (handledDeepLinkRef.current || artworks.length === 0) return;
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const targetId = params.get('arte');
    if (!targetId) return;
    const idx = artworks.findIndex((item) => item.id === targetId);
    if (idx >= 0) {
      handledDeepLinkRef.current = true;
      setCurrentIndex(idx);
      params.delete('arte');
      const nextSearch = params.toString();
      const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}`;
      window.history.replaceState(null, '', nextUrl);
    }
  }, [artworks]);

  useEffect(() => {
    if (isSearchOpen) {
      const raf = window.requestAnimationFrame(() => {
        searchInputRef.current?.focus({ preventScroll: true });
      });
      return () => window.cancelAnimationFrame(raf);
    }
  }, [isSearchOpen]);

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
      createdAt: art.createdAt,
      likeCount: art.likeCount ?? 0,
      weeklyLikeCount: art.weeklyLikeCount ?? 0,
      likedByMe: Boolean(art.likedByMe),
    }));
  }, [artworks, hasLoaded]);

  const featuredHighlightState = useMemo(() => {
    if (artworks.length === 0) {
      return {
        mode: 'empty' as const,
        items: [] as Array<{ artwork: ArtworkRecord; index: number }>,
      };
    }

    const indexed = artworks.map((artwork, index) => ({ artwork, index }));
    const selectedByArtist = indexed.filter(({ artwork }) =>
      Boolean(artwork.featured),
    );
    if (selectedByArtist.length > 0) {
      return {
        mode: 'featured' as const,
        items: selectedByArtist.slice(0, 3),
      };
    }

    return { mode: 'starter' as const, items: indexed.slice(0, 3) };
  }, [artworks]);

  const hasPublishedArtworks = artworks.length > 0;
  const total = slots.length;
  const hasMultiple = total > 1;
  const safeIndex = currentIndex % total;
  const activeSlot = slots[safeIndex];
  const prevSlot = slots[(safeIndex - 1 + total) % total];
  const nextSlot = slots[(safeIndex + 1) % total];

  const indexItems = useMemo<MuralIndexItem[]>(() => {
    if (!hasPublishedArtworks) return [];
    return slots.map((slot, index) => ({
      id: slot.id,
      index,
      title: slot.title,
      alt: slot.alt,
      imageSrc: slot.imageSrc,
      width: slot.width,
      height: slot.height,
      createdAt: slot.createdAt,
    }));
  }, [hasPublishedArtworks, slots]);

  const latestArtworkIndex = useMemo(() => {
    if (indexItems.length === 0) return 0;
    let bestIdx = indexItems.length - 1;
    let bestTime = indexItems[bestIdx]?.createdAt ?? 0;
    for (let i = 0; i < indexItems.length; i += 1) {
      const t = indexItems[i].createdAt ?? 0;
      if (t > bestTime) {
        bestTime = t;
        bestIdx = i;
      }
    }
    return bestIdx;
  }, [indexItems]);

  const trimmedQuery = searchQuery.trim();
  const matchingIndexItems = useMemo(() => {
    if (!trimmedQuery) return [];
    return indexItems.filter((item) => matchesArtworkQuery(item, trimmedQuery));
  }, [indexItems, trimmedQuery]);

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
    (index: number, scrollToStage = false) => {
      if (index !== safeIndex) {
        setDirection(index > safeIndex ? 1 : -1);
        setCurrentIndex(index);
      }
      if (scrollToStage && muralTopRef.current) {
        const rect = muralTopRef.current.getBoundingClientRect();
        if (rect.top < 16 || rect.top > window.innerHeight * 0.45) {
          muralTopRef.current.scrollIntoView({
            behavior: reduceMotion ? 'auto' : 'smooth',
            block: 'start',
          });
        }
      }
    },
    [reduceMotion, safeIndex],
  );

  const handleToggleSearch = () => {
    if (isSearchOpen) {
      setIsSearchOpen(false);
      if (searchQuery) {
        setSearchQuery('');
      }
      return;
    }
    setIsCommentsOpen(false);
    setIsSearchOpen(true);
  };

  const handleToggleComments = () => {
    setIsCommentsOpen((prev) => {
      const next = !prev;
      if (next) {
        setIsSearchOpen(false);
      }
      return next;
    });
  };

  const activeCommentCount = hasPublishedArtworks
    ? commentCounts.artwork[activeSlot.id] ?? 0
    : 0;
  const activeLikeCount = hasPublishedArtworks ? activeSlot.likeCount ?? 0 : 0;
  const isActiveArtworkLiked =
    hasPublishedArtworks && isSignedIn && Boolean(activeSlot.likedByMe);
  const isActiveArtworkSaved =
    hasPublishedArtworks && isSignedIn && savedArtworkIds.has(activeSlot.id);

  const handleToggleArtworkLike = useCallback(
    async (artworkId: string) => {
      if (!hasPublishedArtworks || likingIds[artworkId]) return;
      if (!isSignedIn) {
        openAuthModal(
          'login',
          'Entre ou crie uma conta rápida para curtir as artes do mural.',
        );
        return;
      }

      const target = artworks.find((item) => item.id === artworkId);
      if (!target) return;

      setLikeError(null);
      const prevLiked = Boolean(target.likedByMe);
      const prevTotal = target.likeCount ?? 0;
      const prevWeekly = target.weeklyLikeCount ?? 0;
      const nextLiked = !prevLiked;
      const delta = nextLiked ? 1 : -1;

      const applyLocal = (
        liked: boolean,
        likeCount: number,
        weeklyLikeCount: number,
      ) => {
        setArtworks((prev) =>
          prev.map((item) =>
            item.id === artworkId
              ? { ...item, likedByMe: liked, likeCount, weeklyLikeCount }
              : item,
          ),
        );
      };

      applyLocal(
        nextLiked,
        Math.max(0, prevTotal + delta),
        Math.max(0, prevWeekly + delta),
      );
      setLikingIds((prev) => ({ ...prev, [artworkId]: true }));

      try {
        const res = await toggleArtworkLike(artworkId);
        applyLocal(res.liked, res.likeCount, res.weeklyLikeCount);
      } catch (err) {
        applyLocal(prevLiked, prevTotal, prevWeekly);
        setLikeError(
          err instanceof Error
            ? err.message
            : 'Não foi possível atualizar sua curtida agora.',
        );
      } finally {
        setLikingIds((prev) => ({ ...prev, [artworkId]: false }));
      }
    },
    [artworks, hasPublishedArtworks, isSignedIn, likingIds, openAuthModal],
  );

  const handleToggleArtworkBookmark = useCallback(async () => {
    if (!hasPublishedArtworks || bookmarkBusy) return;
    if (!isSignedIn) {
      openAuthModal(
        'login',
        'Entre ou crie uma conta rápida para salvar artes na sua ficha.',
      );
      return;
    }
    setBookmarkBusy(true);
    try {
      await toggleUserBookmark('artwork', activeSlot.id);
    } catch {
      // Silencioso para manter o mural fluido
    } finally {
      setBookmarkBusy(false);
    }
  }, [
    activeSlot.id,
    bookmarkBusy,
    hasPublishedArtworks,
    isSignedIn,
    openAuthModal,
  ]);

  useEffect(() => {
    if (!hasMultiple) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (isIndexOpen) return;
      const target = event.target as HTMLElement | null;
      const isEditable = Boolean(
        target &&
          (target.tagName === 'INPUT' ||
            target.tagName === 'TEXTAREA' ||
            target.isContentEditable),
      );
      if (isEditable) return;

      if (event.key === '/' && hasPublishedArtworks) {
        event.preventDefault();
        setIsSearchOpen(true);
        return;
      }

      if (event.key === 'ArrowLeft') {
        goPrev();
      } else if (event.key === 'ArrowRight') {
        goNext();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [goNext, goPrev, hasMultiple, hasPublishedArtworks, isIndexOpen]);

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
      <div
        ref={muralTopRef}
        className="flex w-full scroll-mt-8 items-center justify-center gap-4 sm:gap-8"
      >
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

      {/* Controles inferiores: bolinhas em janela deslizante (+ setas no mobile) + índice, busca e comentários */}
      {(hasMultiple || hasPublishedArtworks) && (
        <div className="flex w-full flex-col items-center gap-2">
          {hasMultiple && (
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
                onSelect={(idx) => goTo(idx)}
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
          )}

          {/* Barra discreta de índice visual + lupa de busca rápida + comentários */}
          {hasPublishedArtworks && (
            <div className="flex flex-wrap items-center justify-center gap-x-2.5 gap-y-1 text-[var(--page-ink-soft)]">
              {hasMultiple && (
                <>
                  <button
                    type="button"
                    onClick={() => setIsIndexOpen(true)}
                    aria-label={`Abrir índice visual de todas as ${total} artes`}
                    title="Ver todas as artes (índice)"
                    className="font-sketch sketch-boil-hover inline-flex min-h-[34px] cursor-pointer items-center gap-1.5 px-2 py-0.5 text-[13px] tracking-[0.06em] tabular-nums opacity-80 transition-colors hover:text-[var(--page-ink)] hover:opacity-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--page-ink)]"
                  >
                    <SketchGridIndexIcon className="sketch-boil-target h-3.5 w-3.5" />
                    <span aria-live="polite">
                      {String(safeIndex + 1).padStart(2, '0')} /{' '}
                      {String(total).padStart(2, '0')}
                    </span>
                  </button>

                  <span aria-hidden="true" className="text-xs opacity-35">
                    ·
                  </span>

                  <button
                    type="button"
                    onClick={handleToggleSearch}
                    aria-expanded={isSearchOpen}
                    aria-controls="mural-search-drawer"
                    aria-label={isSearchOpen ? 'Fechar busca de artes' : 'Buscar arte específica'}
                    title={isSearchOpen ? 'Fechar busca' : 'Buscar arte (atalho: /)'}
                    className={`font-sketch sketch-boil-hover inline-flex min-h-[34px] cursor-pointer items-center gap-1.5 px-2 py-0.5 text-[14px] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--page-ink)] ${
                      isSearchOpen || trimmedQuery
                        ? 'text-[var(--page-accent)] opacity-100'
                        : 'opacity-80 hover:text-[var(--page-ink)] hover:opacity-100'
                    }`}
                  >
                    <SketchSearchIcon className="sketch-boil-target h-3.5 w-3.5" />
                    <span>buscar</span>
                  </button>

                  <span aria-hidden="true" className="text-xs opacity-35">
                    ·
                  </span>
                </>
              )}

              <button
                type="button"
                disabled={Boolean(likingIds[activeSlot.id])}
                onClick={() => void handleToggleArtworkLike(activeSlot.id)}
                aria-pressed={isActiveArtworkLiked}
                aria-label={
                  isActiveArtworkLiked
                    ? `Remover curtida desta arte (${activeLikeCount})`
                    : `Curtir esta arte (${activeLikeCount})`
                }
                className={`font-sketch sketch-boil-hover inline-flex min-h-[34px] cursor-pointer items-center gap-1.5 px-2 py-0.5 text-[14px] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--page-ink)] ${
                  isActiveArtworkLiked
                    ? 'text-[var(--page-accent)] opacity-100'
                    : 'opacity-80 hover:text-[var(--page-ink)] hover:opacity-100'
                }`}
              >
                <SketchHeartIcon
                  liked={isActiveArtworkLiked}
                  className="sketch-boil-target h-3.5 w-3.5"
                />
                <span>{isActiveArtworkLiked ? 'curtido' : 'curtir'}</span>
                {activeLikeCount > 0 && (
                  <span className="text-[11px] tabular-nums opacity-75">
                    · {activeLikeCount}
                  </span>
                )}
              </button>

              <span aria-hidden="true" className="text-xs opacity-35">
                ·
              </span>

              <button
                type="button"
                onClick={handleToggleComments}
                aria-expanded={isCommentsOpen}
                aria-controls="mural-comments-drawer"
                aria-label={
                  isCommentsOpen
                    ? 'Fechar comentários desta arte'
                    : `Ver comentários desta arte (${activeCommentCount})`
                }
                className={`font-sketch sketch-boil-hover inline-flex min-h-[34px] cursor-pointer items-center gap-1.5 px-2 py-0.5 text-[14px] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--page-ink)] ${
                  isCommentsOpen
                    ? 'text-[var(--page-accent)] opacity-100'
                    : 'opacity-80 hover:text-[var(--page-ink)] hover:opacity-100'
                }`}
              >
                <SketchCommentIcon className="sketch-boil-target h-3.5 w-3.5" />
                <span>comentários</span>
                {activeCommentCount > 0 && (
                  <span className="text-[11px] tabular-nums opacity-75">
                    · {activeCommentCount}
                  </span>
                )}
              </button>

              <span aria-hidden="true" className="text-xs opacity-35">
                ·
              </span>

              <button
                type="button"
                disabled={bookmarkBusy}
                onClick={() => void handleToggleArtworkBookmark()}
                aria-pressed={isActiveArtworkSaved}
                aria-label={
                  isActiveArtworkSaved
                    ? 'Remover esta arte dos salvos'
                    : 'Salvar esta arte na sua ficha'
                }
                className={`font-sketch sketch-boil-hover inline-flex min-h-[34px] cursor-pointer items-center gap-1.5 px-2 py-0.5 text-[14px] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--page-ink)] ${
                  isActiveArtworkSaved
                    ? 'text-[var(--page-accent)] opacity-100'
                    : 'opacity-80 hover:text-[var(--page-ink)] hover:opacity-100'
                }`}
              >
                <Bookmark
                  className={`h-3.5 w-3.5 ${isActiveArtworkSaved ? 'fill-current' : ''}`}
                  aria-hidden="true"
                />
                <span>{isActiveArtworkSaved ? 'salvo' : 'salvar'}</span>
              </button>
            </div>
          )}

          {/* Busca rápida expansível estilo caderno com resultados em miniatura */}
          <AnimatePresence initial={false}>
            {isSearchOpen && hasPublishedArtworks && (
              <motion.div
                id="mural-search-drawer"
                initial={
                  reduceMotion
                    ? { opacity: 0 }
                    : { opacity: 0, height: 0, y: -4 }
                }
                animate={{ opacity: 1, height: 'auto', y: 0 }}
                exit={
                  reduceMotion
                    ? { opacity: 0 }
                    : { opacity: 0, height: 0, y: -4 }
                }
                transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                className="w-full max-w-[540px] overflow-hidden px-2"
              >
                <div className="flex flex-col gap-3 pt-1 pb-2">
                  <div className="relative flex items-center gap-2 pb-2">
                    <SketchSearchIcon className="h-4 w-4 shrink-0 text-[var(--page-ink-soft)] opacity-70" />
                    <input
                      ref={searchInputRef}
                      type="text"
                      inputMode="search"
                      enterKeyHint="search"
                      autoComplete="off"
                      spellCheck={false}
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && matchingIndexItems.length > 0) {
                          e.preventDefault();
                          const currentMatchPos = matchingIndexItems.findIndex(
                            (m) => m.index === safeIndex,
                          );
                          const nextMatch =
                            currentMatchPos >= 0
                              ? matchingIndexItems[
                                  (currentMatchPos + 1) % matchingIndexItems.length
                                ]
                              : matchingIndexItems[0];
                          goTo(nextMatch.index, true);
                          searchInputRef.current?.blur();
                        } else if (e.key === 'Escape') {
                          e.preventDefault();
                          if (searchQuery) {
                            setSearchQuery('');
                          } else {
                            setIsSearchOpen(false);
                          }
                        }
                      }}
                      placeholder="buscar por título, detalhe ou #número..."
                      aria-label="Buscar arte no mural"
                      className="font-sketch w-full appearance-none bg-transparent text-[16px] leading-normal text-[var(--page-ink)] placeholder:text-[var(--page-ink-soft)]/55 focus:outline-none"
                    />

                    {trimmedQuery && (
                      <span className="shrink-0 font-sans text-[11px] tabular-nums text-[var(--page-ink-soft)]">
                        {matchingIndexItems.length}
                      </span>
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        if (searchQuery) {
                          setSearchQuery('');
                          searchInputRef.current?.focus({ preventScroll: true });
                        } else {
                          setIsSearchOpen(false);
                        }
                      }}
                      aria-label={searchQuery ? 'Limpar busca' : 'Fechar busca'}
                      className="inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center text-[var(--page-ink-soft)] transition-colors hover:text-[var(--page-ink)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--page-ink)]"
                    >
                      <svg
                        viewBox="0 0 16 16"
                        className="h-3.5 w-3.5"
                        fill="none"
                        aria-hidden="true"
                      >
                        <path
                          d="M 3.5 3.6 L 12.6 12.4 M 12.4 3.5 L 3.6 12.6"
                          stroke="currentColor"
                          strokeWidth="1.8"
                          strokeLinecap="round"
                        />
                      </svg>
                    </button>

                    <svg
                      viewBox="0 0 400 8"
                      preserveAspectRatio="none"
                      aria-hidden="true"
                      className="pointer-events-none absolute right-0 bottom-0 left-0 h-[6px] w-full overflow-visible"
                    >
                      <path
                        d="M 2 4.4 C 102 2.4, 212 6.0, 314 3.5 C 352 2.7, 378 5.2, 398 4.1"
                        fill="none"
                        stroke={
                          trimmedQuery ? 'var(--page-accent)' : 'var(--page-ink)'
                        }
                        strokeWidth="1.65"
                        strokeLinecap="round"
                        vectorEffect="non-scaling-stroke"
                        opacity={trimmedQuery ? '0.8' : '0.48'}
                      />
                    </svg>
                  </div>

                  {/* Atalhos rápidos quando a busca está vazia (ótimo para testar uploads recentes) */}
                  {!trimmedQuery ? (
                    <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-center">
                      <button
                        type="button"
                        onClick={() => goTo(latestArtworkIndex, true)}
                        className="font-sketch cursor-pointer px-1.5 py-0.5 text-[14px] text-[var(--page-ink-soft)] underline decoration-[var(--page-ink)]/30 underline-offset-4 transition-colors hover:text-[var(--page-accent)] hover:decoration-[var(--page-accent)]"
                      >
                        ir para mais recente (#
                        {String(latestArtworkIndex + 1).padStart(2, '0')})
                      </button>
                      <span aria-hidden="true" className="text-xs opacity-35">
                        ·
                      </span>
                      <button
                        type="button"
                        onClick={() => setIsIndexOpen(true)}
                        className="font-sketch cursor-pointer px-1.5 py-0.5 text-[14px] text-[var(--page-ink-soft)] underline decoration-[var(--page-ink)]/30 underline-offset-4 transition-colors hover:text-[var(--page-ink)]"
                      >
                        abrir índice visual ({total})
                      </button>
                    </div>
                  ) : matchingIndexItems.length === 0 ? (
                    <div className="flex flex-col items-center gap-1.5 py-2 text-center">
                      <p className="font-sketch text-[15px] text-[var(--page-ink-soft)]">
                        nenhuma arte encontrada para &ldquo;{trimmedQuery}&rdquo;
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setSearchQuery('');
                          searchInputRef.current?.focus({ preventScroll: true });
                        }}
                        className="font-sketch cursor-pointer text-[14px] text-[var(--page-accent)] underline underline-offset-4 hover:opacity-80"
                      >
                        limpar busca
                      </button>
                    </div>
                  ) : (
                    <div className="flex flex-col gap-2">
                      <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                        {matchingIndexItems.slice(0, 6).map((item) => {
                          const isCurrent = item.index === safeIndex;
                          const numLabel = String(item.index + 1).padStart(
                            2,
                            '0',
                          );
                          const displayTitle =
                            item.title || item.alt || `Arte ${numLabel}`;

                          return (
                            <button
                              key={item.id}
                              type="button"
                              onClick={() => goTo(item.index, true)}
                              aria-current={isCurrent ? 'true' : undefined}
                              className={`group flex min-w-0 cursor-pointer items-center gap-2.5 border px-2 py-1.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--page-ink)] ${
                                isCurrent
                                  ? 'border-[var(--page-accent)] bg-[var(--page-accent-soft)]/35'
                                  : 'border-[var(--page-ink)]/22 bg-[var(--page-surface)]/85 hover:border-[var(--page-ink)] hover:bg-[var(--page-hover-tint)]'
                              }`}
                            >
                              <div className="relative h-10 w-10 shrink-0 overflow-hidden border border-[var(--page-ink)]/18 bg-[var(--page-surface-inner)]/60">
                                {item.imageSrc ? (
                                  <GalleryArtworkImage
                                    src={item.imageSrc}
                                    alt={item.alt || displayTitle}
                                    width={item.width}
                                    height={item.height}
                                    sizes="40px"
                                    pictureClassName="absolute inset-0 block h-full w-full"
                                    className="h-full w-full object-cover"
                                  />
                                ) : null}
                              </div>
                              <div className="min-w-0 flex-1">
                                <div className="flex items-baseline gap-1.5">
                                  <span
                                    className={`font-sketch shrink-0 text-[12px] tabular-nums ${
                                      isCurrent
                                        ? 'text-[var(--page-accent)]'
                                        : 'text-[var(--page-ink-soft)] opacity-75'
                                    }`}
                                  >
                                    #{numLabel}
                                  </span>
                                  <p
                                    className={`font-sketch truncate text-[15px] leading-tight ${
                                      isCurrent
                                        ? 'text-[var(--page-accent)]'
                                        : 'text-[var(--page-ink)] group-hover:text-[var(--page-accent)]'
                                    }`}
                                  >
                                    {displayTitle}
                                  </p>
                                </div>
                                {item.title &&
                                  item.alt &&
                                  item.alt !== item.title && (
                                    <p className="truncate text-[11px] text-[var(--page-ink-soft)] opacity-75">
                                      {item.alt}
                                    </p>
                                  )}
                              </div>
                            </button>
                          );
                        })}
                      </div>

                      {matchingIndexItems.length > 6 && (
                        <button
                          type="button"
                          onClick={() => setIsIndexOpen(true)}
                          className="font-sketch self-center cursor-pointer px-2 py-0.5 text-[14px] text-[var(--page-accent)] underline underline-offset-4 hover:opacity-80"
                        >
                          ver todos os {matchingIndexItems.length} resultados no
                          índice
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Folha expansível de comentários para a arte selecionada */}
          <AnimatePresence initial={false}>
            {isCommentsOpen && hasPublishedArtworks && (
              <motion.div
                id="mural-comments-drawer"
                initial={
                  reduceMotion
                    ? { opacity: 0 }
                    : { opacity: 0, height: 0, y: -4 }
                }
                animate={{ opacity: 1, height: 'auto', y: 0 }}
                exit={
                  reduceMotion
                    ? { opacity: 0 }
                    : { opacity: 0, height: 0, y: -4 }
                }
                transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                className="w-full max-w-[620px] overflow-hidden px-1 pt-1.5"
              >
                <div className="pr-1.5 pb-1.5">
                  <SketchBox
                    variant={activeSlot.variant}
                    crosshatchShadow={false}
                    className="w-full"
                    contentClassName="px-4 py-4 sm:px-6 sm:py-5"
                  >
                    <ItemCommentsSection
                      targetType="artwork"
                      targetId={activeSlot.id}
                      heading={
                        activeSlot.title
                          ? `comentários · ${activeSlot.title}`
                          : `comentários · arte #${String(safeIndex + 1).padStart(2, '0')}`
                      }
                      emptyMessage="nenhum comentário nesta arte ainda."
                      compact
                    />
                  </SketchBox>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
          {/* Erro discreto ao curtir */}
          {likeError && (
            <p role="alert" className="text-xs text-[var(--page-accent)]">
              {likeError}
            </p>
          )}
        </div>
      )}

      {/* Seção de destaques: até as 3 primeiras artes selecionadas pelo artista */}
      {hasPublishedArtworks && featuredHighlightState.items.length > 0 && (
        <section
          aria-labelledby="featured-artworks-heading"
          className="mt-3 flex w-full max-w-[820px] flex-col items-center gap-5 pt-2 sm:mt-5"
        >
          <SketchDivider
            orientation="horizontal"
            variant="a"
            dashed
            className="w-full max-w-[740px] opacity-40"
          />

          <div className="flex w-full flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between">
            <div className="flex items-center gap-2">
              <SketchStarIcon className="h-4 w-4 shrink-0 text-[var(--page-accent)]" />
              <h2
                id="featured-artworks-heading"
                className="font-sketch text-[22px] leading-tight text-balance text-[var(--page-ink)] sm:text-[24px]"
              >
                destaques
              </h2>
            </div>

            <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5 text-xs text-[var(--page-ink-soft)]">
              <p>
                {featuredHighlightState.mode === 'featured'
                  ? 'seleção do artista · clique para abrir no mural'
                  : 'seleção inicial do mural · clique para abrir'}
              </p>
              {isAdmin && onOpenAdmin && (
                <button
                  type="button"
                  onClick={onOpenAdmin}
                  className="font-sketch cursor-pointer text-[var(--page-accent)] underline decoration-[var(--page-accent)]/50 underline-offset-4 transition-opacity hover:opacity-80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--page-ink)]"
                >
                  escolher destaques
                </button>
              )}
            </div>
          </div>

          <div
            className={`grid w-full gap-4 sm:gap-5 ${
              featuredHighlightState.items.length === 1
                ? 'max-w-[300px] grid-cols-1'
                : featuredHighlightState.items.length === 2
                  ? 'max-w-[560px] grid-cols-1 sm:grid-cols-2'
                  : 'grid-cols-1 sm:grid-cols-3'
            }`}
          >
            {featuredHighlightState.items.map(({ artwork, index }) => {
              const isCurrent = index === safeIndex;
              const numLabel = String(index + 1).padStart(2, '0');
              const displayTitle = artwork.title || `Arte #${numLabel}`;
              const totalLikes = artwork.likeCount ?? 0;
              const isLiked = isSignedIn && Boolean(artwork.likedByMe);
              const commentsCount = commentCounts.artwork[artwork.id] ?? 0;
              const likesText =
                totalLikes > 0
                  ? `${totalLikes} ${totalLikes === 1 ? 'curtida' : 'curtidas'}`
                  : 'curtir';

              return (
                <article key={artwork.id} className="flex min-w-0 flex-col">
                  <TactilePaperTilt maxTilt={1.8} className="h-full w-full">
                    <SketchBox
                      variant={artwork.variant}
                      crosshatchShadow={false}
                      bleedHover
                      className={`h-full w-full bg-[var(--page-surface)]/85 transition-colors ${
                        isCurrent ? 'ring-1 ring-[var(--page-accent)]/40' : ''
                      }`}
                      contentClassName="flex h-full flex-col gap-2.5 p-2.5 sm:p-3"
                    >
                      <button
                        type="button"
                        onClick={() => goTo(index, true)}
                        aria-label={`Abrir ${displayTitle} no mural`}
                        className="group relative aspect-[4/3] w-full cursor-pointer overflow-hidden border border-[var(--page-ink)]/18 bg-[var(--page-surface-inner)]/60 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--page-ink)]"
                      >
                        <GalleryArtworkImage
                          src={artwork.imageUrl}
                          alt={artwork.alt || displayTitle}
                          width={artwork.width}
                          height={artwork.height}
                          sizes="(max-width: 640px) 90vw, 260px"
                          pictureClassName="absolute inset-0 block h-full w-full"
                          className="h-full w-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.03] motion-reduce:transform-none"
                        />
                      </button>

                      <div className="flex min-w-0 flex-1 flex-col justify-between gap-1.5 px-0.5">
                        <button
                          type="button"
                          onClick={() => goTo(index, true)}
                          className="group flex min-w-0 cursor-pointer items-baseline gap-1.5 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--page-ink)]"
                        >
                          <span
                            className={`font-sketch shrink-0 text-[12px] tabular-nums ${
                              isCurrent
                                ? 'text-[var(--page-accent)]'
                                : 'text-[var(--page-ink-soft)] opacity-75'
                            }`}
                          >
                            #{numLabel}
                          </span>
                          <span
                            className={`font-sketch truncate text-[16px] leading-snug underline-offset-4 group-hover:underline ${
                              isCurrent
                                ? 'text-[var(--page-accent)]'
                                : 'text-[var(--page-ink)] group-hover:text-[var(--page-accent)]'
                            }`}
                          >
                            {displayTitle}
                          </span>
                        </button>

                        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-xs text-[var(--page-ink-soft)]">
                          <button
                            type="button"
                            disabled={Boolean(likingIds[artwork.id])}
                            onClick={(event) => {
                              event.stopPropagation();
                              void handleToggleArtworkLike(artwork.id);
                            }}
                            aria-pressed={isLiked}
                            aria-label={
                              isLiked
                                ? `Remover curtida de ${displayTitle}`
                                : `Curtir ${displayTitle}`
                            }
                            className={`inline-flex min-h-[30px] cursor-pointer items-center gap-1.5 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--page-ink)] ${
                              isLiked
                                ? 'text-[var(--page-accent)]'
                                : 'hover:text-[var(--page-ink)]'
                            }`}
                          >
                            <SketchHeartIcon
                              liked={isLiked}
                              className="h-3.5 w-3.5 shrink-0"
                            />
                            <span className="tabular-nums">{likesText}</span>
                          </button>

                          {commentsCount > 0 ? (
                            <span className="tabular-nums opacity-75">
                              {commentsCount}{' '}
                              {commentsCount === 1
                                ? 'comentário'
                                : 'comentários'}
                            </span>
                          ) : isCurrent ? (
                            <span className="text-[11px] text-[var(--page-accent)] opacity-85">
                              no mural agora
                            </span>
                          ) : null}
                        </div>
                      </div>
                    </SketchBox>
                  </TactilePaperTilt>
                </article>
              );
            })}
          </div>
        </section>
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

      {/* Modal de folha de contato / índice visual do mural */}
      <AnimatePresence>
        {isIndexOpen && hasPublishedArtworks && (
          <MuralIndexModal
            items={indexItems}
            activeIndex={safeIndex}
            initialQuery={searchQuery}
            onQueryChange={setSearchQuery}
            onSelect={(idx) => goTo(idx, true)}
            onClose={() => setIsIndexOpen(false)}
          />
        )}
      </AnimatePresence>
    </section>
  );
}

function SketchSearchIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <path
        d="M 10.8 3.6 C 15.1 3.3, 18.0 6.7, 17.7 10.9 C 17.4 15.0, 14.1 17.9, 10.1 17.6 C 6.0 17.3, 3.2 14.0, 3.5 10.0 C 3.8 6.1, 6.9 3.9, 10.8 3.6 Z"
        stroke="currentColor"
        strokeWidth="1.95"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M 15.8 15.7 Q 18.2 18.0, 20.6 20.5"
        stroke="currentColor"
        strokeWidth="2.1"
        strokeLinecap="round"
      />
    </svg>
  );
}

function SketchGridIndexIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <path
        d="M 2.6 3.0 L 8.5 2.7 L 8.3 8.5 L 2.8 8.6 Z M 11.4 2.8 L 17.3 3.1 L 17.1 8.6 L 11.5 8.4 Z M 2.7 11.5 L 8.4 11.3 L 8.6 17.2 L 2.9 17.0 Z M 11.5 11.4 L 17.2 11.6 L 17.0 17.3 L 11.3 17.1 Z"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function SketchCommentIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 22 22"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <path
        d="M 3.2 4.8 C 7.6 3.9, 14.5 4.0, 18.8 4.9 C 19.3 8.5, 19.2 12.1, 18.6 15.1 C 15.1 15.6, 11.4 15.6, 8.6 15.4 L 4.6 18.8 L 5.1 15.1 C 3.8 14.9, 3.1 14.5, 2.9 13.6 C 2.7 10.6, 2.8 7.6, 3.2 4.8 Z"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function SketchHeartIcon({
  liked,
  className,
}: {
  liked: boolean;
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <path
        d="M 12.1 20.1 C 8.4 17.1, 4.1 13.7, 3.6 9.3 C 3.3 6.5, 5.4 4.5, 7.9 4.7 C 9.8 4.9, 11.2 6.2, 12.0 7.7 C 12.9 6.0, 14.5 4.6, 16.4 4.7 C 19.0 4.8, 20.8 6.9, 20.4 9.7 C 19.8 13.9, 15.6 17.3, 12.1 20.1 Z"
        fill={liked ? 'currentColor' : 'none'}
        fillOpacity={liked ? 0.24 : 0}
        stroke="currentColor"
        strokeWidth="1.95"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {liked && (
        <path
          d="M 7.8 10.7 C 9.3 12.4, 11.1 14.2, 12.2 16.0 M 16.0 9.6 C 14.7 11.2, 13.4 12.9, 12.1 14.7"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          opacity="0.85"
        />
      )}
    </svg>
  );
}

function SketchStarIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <path
        d="M 12.1 2.9 L 14.8 8.7 L 21.1 9.5 L 16.4 13.8 L 17.6 20.1 L 12.0 17.0 L 6.3 20.0 L 7.5 13.7 L 2.9 9.4 L 9.2 8.6 Z"
        fill="currentColor"
        fillOpacity={0.22}
        stroke="currentColor"
        strokeWidth="1.85"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

