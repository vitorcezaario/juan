import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { SketchBox, SketchDivider } from '../components/SketchPrimitives';
import { ListenBrainzNowPlaying } from '../components/ListenBrainzNowPlaying';
import { DrawnVinylDisc } from '../components/DrawnVinylDisc';
import { GalleryArtworkImage } from '../components/GalleryArtworkImage';
import { TactilePaperTilt } from '../components/TactilePaperTilt';
import {
  BandDossierModal,
  SketchStars,
  type BandDossierSlot,
} from '../components/BandDossierModal';
import { usePreloadGalleryImages } from '../lib/artworkManifest';
import {
  getCachedCommentCounts,
  getCachedPublishedRecommendations,
  hasCachedPublishedRecommendations,
  subscribeCommentCounts,
  subscribePublishedRecommendations,
  type CommentCountsMap,
  type RecommendationCategory,
  type RecommendationRecord,
} from '../lib/portfolioData';
import {
  CardPreviewPlayButton,
  MiniSketchEqualizer,
} from '../components/CardPreviewPlayButton';
import {
  getPreviewTrackKey,
  startPreviewFromGesture,
  stopPreviewAudio,
  usePreviewAudioState,
} from '../lib/previewAudio';
import { useEffectsPreference } from '../contexts/EffectsPreferenceContext';

const RECOMMENDATION_TABS: {
  id: RecommendationCategory;
  label: string;
}[] = [
  { id: 'artist', label: 'artistas' },
  { id: 'album', label: 'álbuns' },
];

const ITEMS_PER_PAGE = 9;

function normalizeSearchText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function sortFeaturedFirst(items: BandDossierSlot[]): BandDossierSlot[] {
  return [...items].sort((a, b) => {
    const aFeatured = a.featured ? 1 : 0;
    const bFeatured = b.featured ? 1 : 0;
    return bFeatured - aFeatured;
  });
}

function buildVisiblePageNumbers(
  current: number,
  total: number,
): Array<number | 'ellipsis'> {
  if (total <= 6) {
    return Array.from({ length: total }, (_, i) => i + 1);
  }
  const pages: Array<number | 'ellipsis'> = [1];
  const start = Math.max(2, current - 1);
  const end = Math.min(total - 1, current + 1);

  if (start > 2) pages.push('ellipsis');
  for (let p = start; p <= end; p += 1) {
    pages.push(p);
  }
  if (end < total - 1) pages.push('ellipsis');
  pages.push(total);
  return pages;
}

export function RecomendacoesPage() {
  const prefersReducedMotion = useReducedMotion();
  const { shouldReduceEffects } = useEffectsPreference();
  const audioState = usePreviewAudioState();
  const [recommendations, setRecommendations] = useState<
    RecommendationRecord[]
  >(getCachedPublishedRecommendations);
  const [hasLoadedRecommendations, setHasLoadedRecommendations] = useState(
    hasCachedPublishedRecommendations,
  );
  const [activeCategory, setActiveCategory] =
    useState<RecommendationCategory>('artist');
  const [selectedBand, setSelectedBand] = useState<BandDossierSlot | null>(
    null,
  );
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [commentCounts, setCommentCounts] = useState<CommentCountsMap>(
    getCachedCommentCounts,
  );

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const stageTopRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    return subscribeCommentCounts(setCommentCounts);
  }, []);

  useEffect(() => {
    return subscribePublishedRecommendations(
      (items) => {
        setRecommendations(items);
        setHasLoadedRecommendations(true);
      },
      () => {
        setHasLoadedRecommendations(true);
      },
    );
  }, []);

  useEffect(() => {
    if (isSearchOpen) {
      const raf = window.requestAnimationFrame(() => {
        searchInputRef.current?.focus({ preventScroll: true });
      });
      return () => window.cancelAnimationFrame(raf);
    }
  }, [isSearchOpen]);

  const allSlots = useMemo<BandDossierSlot[]>(() => {
    return recommendations.map((rec) => ({
      id: rec.id,
      category: rec.category === 'album' ? 'album' : 'artist',
      variant: rec.variant,
      coverSrc: rec.coverUrl,
      width: rec.width,
      height: rec.height,
      artist: rec.artist,
      album: rec.album,
      year: rec.year,
      city: rec.city,
      members: rec.members,
      note: rec.note,
      listenUrl: rec.listenUrl,
      spotifyUrl: rec.spotifyUrl,
      soundcloudUrl: rec.soundcloudUrl,
      instagramUrl: rec.instagramUrl,
      bandLinks: rec.bandLinks ?? [],
      bandPhotos: rec.bandPhotos ?? [],
      discography: rec.discography ?? [],
      previewTrack: rec.previewTrack ?? null,
      rating: rec.rating,
      featured: Boolean(rec.featured),
    }));
  }, [recommendations]);

  const artistSlots = useMemo(
    () =>
      sortFeaturedFirst(allSlots.filter((item) => item.category !== 'album')),
    [allSlots],
  );
  const albumSlots = useMemo(
    () =>
      sortFeaturedFirst(allSlots.filter((item) => item.category === 'album')),
    [allSlots],
  );

  const categorySlots = activeCategory === 'album' ? albumSlots : artistSlots;
  const normalizedQuery = useMemo(
    () => normalizeSearchText(searchQuery),
    [searchQuery],
  );

  const matchesSearch = (item: BandDossierSlot, query: string): boolean => {
    const searchableParts = [
      item.artist,
      item.album,
      item.city,
      item.year,
      item.members,
      item.note,
      ...(item.discography ?? []).map((d) => d.title),
    ];
    return searchableParts.some(
      (part) => part && normalizeSearchText(part).includes(query),
    );
  };

  const filteredSlots = useMemo(() => {
    if (!normalizedQuery) return categorySlots;
    return categorySlots.filter((item) => matchesSearch(item, normalizedQuery));
  }, [categorySlots, normalizedQuery]);

  const otherCategory: RecommendationCategory =
    activeCategory === 'album' ? 'artist' : 'album';
  const otherCategorySlots =
    otherCategory === 'album' ? albumSlots : artistSlots;
  const otherCategoryMatchCount = useMemo(() => {
    if (!normalizedQuery) return 0;
    return otherCategorySlots.filter((item) =>
      matchesSearch(item, normalizedQuery),
    ).length;
  }, [normalizedQuery, otherCategorySlots]);

  const totalPages = Math.max(
    1,
    Math.ceil(filteredSlots.length / ITEMS_PER_PAGE),
  );
  const safePage = Math.min(currentPage, totalPages);

  const paginatedSlots = useMemo(() => {
    const start = (safePage - 1) * ITEMS_PER_PAGE;
    return filteredSlots.slice(start, start + ITEMS_PER_PAGE);
  }, [filteredSlots, safePage]);

  // Pré-carrega capas da página atual para abertura instantânea
  usePreloadGalleryImages(
    useMemo(
      () => paginatedSlots.map((slot) => slot.coverSrc),
      [paginatedSlots],
    ),
  );

  // Mantém o modal sincronizado em tempo real caso o admin edite o item aberto
  const syncedSelectedBand = useMemo(() => {
    if (!selectedBand) return null;
    return allSlots.find((s) => s.id === selectedBand.id) ?? selectedBand;
  }, [selectedBand, allSlots]);

  const counts: Record<RecommendationCategory, number> = {
    artist: artistSlots.length,
    album: albumSlots.length,
  };

  const handleCategoryChange = (nextCategory: RecommendationCategory) => {
    if (nextCategory === activeCategory) return;
    setActiveCategory(nextCategory);
    setCurrentPage(1);
  };

  const handleSearchChange = (value: string) => {
    setSearchQuery(value);
    setCurrentPage(1);
  };

  const handleToggleSearch = () => {
    if (isSearchOpen) {
      setIsSearchOpen(false);
      if (searchQuery) {
        setSearchQuery('');
        setCurrentPage(1);
      }
      return;
    }
    setIsSearchOpen(true);
  };

  const handlePageChange = (nextPage: number) => {
    const clamped = Math.max(1, Math.min(totalPages, nextPage));
    if (clamped === safePage) return;
    setCurrentPage(clamped);
    if (stageTopRef.current) {
      const rect = stageTopRef.current.getBoundingClientRect();
      if (rect.top < 24) {
        stageTopRef.current.scrollIntoView({
          behavior: prefersReducedMotion ? 'auto' : 'smooth',
          block: 'start',
        });
      }
    }
  };

  const slotCount = paginatedSlots.length;
  const isCompactTwoByTwo = slotCount === 4;
  const gridContainerClass =
    slotCount === 1
      ? 'mx-auto flex w-full max-w-[260px] justify-center'
      : slotCount === 2 || isCompactTwoByTwo
        ? 'mx-auto grid w-full max-w-[490px] grid-cols-2 gap-x-4 gap-y-5 sm:gap-x-7 sm:gap-y-7'
        : 'flex w-full flex-wrap justify-center gap-x-4 gap-y-5 sm:gap-x-6 sm:gap-y-7';

  const cardWidthClass =
    slotCount === 1
      ? 'w-full'
      : slotCount === 2 || isCompactTwoByTwo
        ? 'w-full'
        : 'w-[calc(50%-0.5rem)] sm:w-[calc((100%-3rem)/3)]';

  const hasActiveSearch = Boolean(normalizedQuery);
  const pageNumbers = useMemo(
    () => buildVisiblePageNumbers(safePage, totalPages),
    [safePage, totalPages],
  );

  return (
    <section
      aria-label="Recomendações de artistas e álbuns"
      className="flex w-full flex-col items-center gap-4 sm:gap-5"
    >
      <h1 className="sr-only">Recomendações musicais — fr0ggyArt</h1>
      {/* Bloco central seguindo o esboço: abas ARTISTAS e ÁLBUNS + botão de busca discreto */}
      <div
        ref={stageTopRef}
        className="flex w-full max-w-[740px] scroll-mt-10 flex-col items-center"
      >
        <div className="relative mb-3 flex w-full items-center justify-center px-11 sm:px-12">
          <div
            role="tablist"
            aria-label="Tipo de recomendação"
            className="flex items-center justify-center gap-5 sm:gap-24"
          >
            {RECOMMENDATION_TABS.map((tab) => {
              const isActive = activeCategory === tab.id;
              const count = counts[tab.id];

              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  id={`rec-tab-${tab.id}`}
                  aria-selected={isActive}
                  aria-controls={`rec-panel-${tab.id}`}
                  onClick={() => handleCategoryChange(tab.id)}
                  className={`font-sketch sketch-boil-hover relative inline-flex min-h-[44px] cursor-pointer items-baseline gap-2 px-3 py-1.5 text-[20px] tracking-[0.02em] whitespace-nowrap transition-all duration-150 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--page-ink)] sm:text-[23px] ${
                    isActive
                      ? 'text-[var(--page-ink)]'
                      : 'text-[var(--page-ink-soft)] opacity-60 hover:text-[var(--page-ink)] hover:opacity-100'
                  }`}
                >
                  <span className="sketch-boil-target relative z-10">
                    {tab.label}
                  </span>
                  {count > 0 && (
                    <span className="font-sans text-xs tabular-nums opacity-65">
                      {count}
                    </span>
                  )}

                  {isActive && (
                    <motion.svg
                      layoutId="active-rec-category-underline"
                      viewBox="0 0 120 16"
                      preserveAspectRatio="none"
                      aria-hidden="true"
                      transition={
                        prefersReducedMotion
                          ? { duration: 0 }
                          : { duration: 0.2, ease: [0.16, 1, 0.3, 1] }
                      }
                      className="sketch-ink-bleed pointer-events-none absolute -right-1 -bottom-0.5 -left-1 h-3.5 w-[calc(100%+8px)] overflow-visible"
                    >
                      <path
                        d="M 4 9.5 C 34 6.8, 82 11.2, 116 8.2"
                        fill="none"
                        stroke="var(--page-accent)"
                        strokeWidth="5.5"
                        strokeLinecap="round"
                        vectorEffect="non-scaling-stroke"
                        opacity="0.34"
                      />
                      <path
                        d="M 2 10.2 C 34 7.8, 76 11.8, 118 8.8"
                        fill="none"
                        stroke="var(--page-ink)"
                        strokeWidth="2.2"
                        strokeLinecap="round"
                        vectorEffect="non-scaling-stroke"
                      />
                    </motion.svg>
                  )}
                </button>
              );
            })}
          </div>

          {/* Botão de busca artesanal alinhado à direita da barra de abas */}
          <button
            type="button"
            onClick={handleToggleSearch}
            aria-expanded={isSearchOpen}
            aria-controls="recomendacoes-search-bar"
            aria-label={
              isSearchOpen
                ? 'Fechar busca'
                : activeCategory === 'album'
                  ? 'Buscar álbuns'
                  : 'Buscar artistas'
            }
            title={
              isSearchOpen
                ? 'Fechar busca'
                : activeCategory === 'album'
                  ? 'Buscar álbuns'
                  : 'Buscar artistas'
            }
            className={`sketch-boil-hover absolute right-1 inline-flex h-10 w-10 cursor-pointer items-center justify-center transition-all duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--page-ink)] sm:right-2 ${
              isSearchOpen || hasActiveSearch
                ? 'text-[var(--page-accent)] opacity-100'
                : 'text-[var(--page-ink-soft)] opacity-70 hover:text-[var(--page-ink)] hover:opacity-100'
            }`}
          >
            <SketchSearchIcon className="sketch-boil-target h-5 w-5" />
            {hasActiveSearch && !isSearchOpen && (
              <span
                aria-hidden="true"
                className="absolute top-2 right-2 h-1.5 w-1.5 rounded-full bg-[var(--page-accent)]"
              />
            )}
          </button>
        </div>

        {/* Barra de busca expansível estilo caderno */}
        <AnimatePresence initial={false}>
          {isSearchOpen && (
            <motion.div
              id="recomendacoes-search-bar"
              initial={
                prefersReducedMotion
                  ? { opacity: 0 }
                  : { opacity: 0, height: 0, y: -4 }
              }
              animate={{ opacity: 1, height: 'auto', y: 0 }}
              exit={
                prefersReducedMotion
                  ? { opacity: 0 }
                  : { opacity: 0, height: 0, y: -4 }
              }
              transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
              className="mb-3 w-full max-w-[440px] overflow-hidden px-2"
            >
              <div className="relative flex items-center gap-2 pt-0.5 pb-2.5">
                <SketchSearchIcon className="h-4 w-4 shrink-0 text-[var(--page-ink-soft)] opacity-70" />
                <input
                  ref={searchInputRef}
                  type="text"
                  inputMode="search"
                  enterKeyHint="search"
                  autoComplete="off"
                  spellCheck={false}
                  value={searchQuery}
                  onChange={(e) => handleSearchChange(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      e.preventDefault();
                      if (searchQuery) {
                        handleSearchChange('');
                      } else {
                        setIsSearchOpen(false);
                      }
                    }
                  }}
                  placeholder={
                    activeCategory === 'album'
                      ? 'buscar álbum, artista ou ano...'
                      : 'buscar artista, cidade ou disco...'
                  }
                  aria-label={
                    activeCategory === 'album'
                      ? 'Buscar álbuns recomendados'
                      : 'Buscar artistas recomendados'
                  }
                  className="font-sketch w-full appearance-none bg-transparent text-[16px] leading-normal text-[var(--page-ink)] placeholder:text-[var(--page-ink-soft)]/55 focus:outline-none"
                />
                {hasActiveSearch && (
                  <span className="shrink-0 font-sans text-[11px] tabular-nums text-[var(--page-ink-soft)]">
                    {filteredSlots.length}
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => {
                    if (searchQuery) {
                      handleSearchChange('');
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

                {/* Linha sublinhada desenhada à mão na base do campo de busca */}
                <svg
                  viewBox="0 0 400 8"
                  preserveAspectRatio="none"
                  aria-hidden="true"
                  className="pointer-events-none absolute right-0 bottom-0.5 left-0 h-[6px] w-full overflow-visible"
                >
                  <path
                    d="M 2 4.4 C 102 2.4, 212 6.0, 314 3.5 C 352 2.7, 378 5.2, 398 4.1"
                    fill="none"
                    stroke={
                      hasActiveSearch ? 'var(--page-accent)' : 'var(--page-ink)'
                    }
                    strokeWidth="1.65"
                    strokeLinecap="round"
                    vectorEffect="non-scaling-stroke"
                    opacity={hasActiveSearch ? '0.8' : '0.5'}
                  />
                </svg>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Caixa principal emoldurada (palco das recomendações de Artistas ou Álbuns) */}
        <div
          role="tabpanel"
          id={`rec-panel-${activeCategory}`}
          aria-labelledby={`rec-tab-${activeCategory}`}
          className="w-full pr-2 pb-2"
        >
          <h2 className="sr-only">
            {activeCategory === 'album'
              ? 'Álbuns recomendados'
              : 'Artistas recomendados'}
          </h2>
          <SketchBox
            variant={activeCategory === 'artist' ? 'a' : 'b'}
            doubleFrame
            cornerTicks
            crosshatchShadow
            className="w-full"
            contentClassName="flex min-h-[260px] w-full flex-col justify-center px-4 py-6 sm:min-h-[340px] sm:px-14 sm:py-10"
          >
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={`${activeCategory}-${safePage}`}
                initial={
                  prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 6 }
                }
                animate={{ opacity: 1, y: 0 }}
                exit={
                  prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -6 }
                }
                transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                className="w-full"
              >
                {!hasLoadedRecommendations && categorySlots.length === 0 ? (
                  <div
                    aria-hidden="true"
                    className="min-h-[260px] w-full"
                  />
                ) : categorySlots.length === 0 ? (
                  <div className="mx-auto flex max-w-[320px] flex-col items-center gap-3 py-10 text-center">
                    {activeCategory === 'album' && (
                      <div
                        aria-hidden="true"
                        className="mb-1 h-16 w-16 opacity-80"
                      >
                        <DrawnVinylDisc compact />
                      </div>
                    )}
                    <p className="font-sketch text-xl text-[var(--page-ink)]">
                      {activeCategory === 'album'
                        ? 'nenhum álbum recomendado ainda'
                        : 'nenhum artista recomendado ainda'}
                    </p>
                    <div className="w-32 opacity-40">
                      <SketchDivider
                        orientation="horizontal"
                        variant={activeCategory === 'album' ? 'b' : 'a'}
                        dashed
                      />
                    </div>
                  </div>
                ) : paginatedSlots.length === 0 ? (
                  <div className="mx-auto flex max-w-[360px] flex-col items-center gap-3 py-10 text-center">
                    <p className="font-sketch text-xl text-[var(--page-ink)]">
                      {activeCategory === 'album'
                        ? `nenhum álbum encontrado para "${searchQuery.trim()}"`
                        : `nenhum artista encontrado para "${searchQuery.trim()}"`}
                    </p>
                    <div className="w-28 opacity-40">
                      <SketchDivider
                        orientation="horizontal"
                        variant="a"
                        dashed
                      />
                    </div>
                    <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1">
                      {otherCategoryMatchCount > 0 && (
                        <button
                          type="button"
                          onClick={() => handleCategoryChange(otherCategory)}
                          className="font-sketch cursor-pointer px-2 py-1 text-base text-[var(--page-ink)] underline underline-offset-4 transition-colors hover:text-[var(--page-accent)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--page-ink)]"
                        >
                          ver {otherCategoryMatchCount}{' '}
                          {otherCategoryMatchCount === 1
                            ? 'resultado'
                            : 'resultados'}{' '}
                          em {otherCategory === 'album' ? 'álbuns' : 'artistas'}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          handleSearchChange('');
                          searchInputRef.current?.focus({ preventScroll: true });
                        }}
                        className="font-sketch cursor-pointer px-2 py-1 text-base text-[var(--page-accent)] underline underline-offset-4 transition-opacity hover:opacity-80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--page-ink)]"
                      >
                        limpar busca
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className={gridContainerClass}>
                    {paginatedSlots.map((item) => {
                      const isAlbum = activeCategory === 'album';
                      const isFeatured = Boolean(item.featured);
                      const heading = isAlbum
                        ? item.album || item.artist || 'Álbum'
                        : item.artist || 'Artista';

                      const metaParts: string[] = [];
                      if (isAlbum) {
                        if (item.artist) metaParts.push(item.artist);
                        if (item.year) metaParts.push(item.year);
                      } else {
                        if (item.city) metaParts.push(item.city);
                        const discCount = item.discography?.length ?? 0;
                        const mediaCount = item.bandPhotos?.length ?? 0;
                        if (discCount > 0) {
                          metaParts.push(
                            `${discCount} ${discCount === 1 ? 'disco' : 'discos'}`,
                          );
                        }
                        if (mediaCount > 0) {
                          metaParts.push(
                            `${mediaCount} ${mediaCount === 1 ? 'mídia' : 'mídias'}`,
                          );
                        }
                      }
                      const hasPreview = Boolean(
                        item.previewTrack &&
                          (item.previewTrack.audioUrl ||
                            item.previewTrack.embedUrl ||
                            item.previewTrack.sourceUrl),
                      );
                      const isDirectPreview = Boolean(
                        item.previewTrack &&
                          (item.previewTrack.provider === 'itunes' ||
                            item.previewTrack.provider === 'deezer'),
                      );
                      const isThisCardActive = Boolean(
                        isDirectPreview &&
                          item.previewTrack &&
                          audioState.activeKey ===
                            getPreviewTrackKey(item.previewTrack),
                      );
                      const isThisCardPlaying =
                        isThisCardActive && audioState.status === 'playing';
                      const isThisCardLoading =
                        isThisCardActive && audioState.status === 'loading';
                      const cardProgressPct =
                        isThisCardActive && audioState.duration > 0
                          ? Math.max(
                              0,
                              Math.min(
                                100,
                                (audioState.currentTime / audioState.duration) *
                                  100,
                              ),
                            )
                          : 0;

                      if (hasPreview && !isThisCardPlaying && !isThisCardLoading) {
                        metaParts.push('prévia 30s');
                      }
                      const recCommentCount =
                        commentCounts.recommendation[item.id] ?? 0;
                      if (recCommentCount > 0) {
                        metaParts.push(
                          `${recCommentCount} ${recCommentCount === 1 ? 'coment.' : 'coments.'}`,
                        );
                      }

                      const openCardDossier = () => {
                        setSelectedBand(item);
                        if (item.previewTrack) {
                          if (!isThisCardPlaying && !isThisCardLoading) {
                            startPreviewFromGesture(item.previewTrack);
                          }
                        } else {
                          stopPreviewAudio();
                        }
                      };

                      return (
                        <div
                          key={item.id}
                          className={`group relative flex flex-col items-center gap-2.5 text-center transition-transform duration-150 hover:-translate-y-0.5 ${cardWidthClass}`}
                        >
                          {/* Área da capa em proporção 1:1 padronizada + selo artesanal de destaque + Play/Pause */}
                          <div className="relative aspect-square w-full">
                            {isFeatured && (
                              <span
                                title="Destaque"
                                aria-label="Destaque"
                                className="sketch-ink-bleed pointer-events-none absolute -top-2 -left-2 z-30 inline-flex h-6 w-6 items-center justify-center sm:-top-2.5 sm:-left-2.5 sm:h-7 sm:w-7"
                              >
                                <FeaturedSketchStar className="h-full w-full" />
                              </span>
                            )}

                            <button
                              type="button"
                              onClick={openCardDossier}
                              aria-label={
                                isAlbum
                                  ? `Abrir ficha do álbum ${heading}${isFeatured ? ' (destaque)' : ''}`
                                  : `Abrir ficha completa de ${heading}${isFeatured ? ' (destaque)' : ''}`
                              }
                              className={`absolute top-0 bottom-0 left-0 block cursor-pointer text-left focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--page-ink)] ${
                                isAlbum && hasPreview
                                  ? 'right-4 sm:right-5'
                                  : 'right-0'
                              }`}
                            >
                              {hasPreview && (
                                <div
                                  aria-hidden="true"
                                  className={`pointer-events-none absolute top-1/2 right-0 z-0 h-[84%] w-[84%] -translate-y-1/2 transition-all duration-300 ease-out motion-reduce:transition-none ${
                                    isAlbum
                                      ? isThisCardPlaying
                                        ? 'translate-x-[16%] opacity-100'
                                        : 'translate-x-[4%] opacity-100 group-hover:translate-x-[14%] group-hover:rotate-[10deg] motion-reduce:group-hover:rotate-0'
                                      : isThisCardPlaying
                                        ? 'translate-x-[15%] opacity-100'
                                        : isThisCardActive &&
                                            audioState.status === 'paused'
                                          ? 'translate-x-[10%] opacity-90'
                                          : 'translate-x-0 opacity-0 group-hover:translate-x-[10%] group-hover:opacity-75'
                                  }`}
                                >
                                  <div
                                    className={`h-full w-full ${
                                      isThisCardPlaying && !shouldReduceEffects
                                        ? 'animate-[spin_10s_linear_infinite]'
                                        : ''
                                    }`}
                                  >
                                    <DrawnVinylDisc compact />
                                  </div>
                                </div>
                              )}

                              <TactilePaperTilt
                                maxTilt={3.5}
                                className="relative z-10 h-full w-full"
                              >
                                <SketchBox
                                  variant={item.variant}
                                  doubleFrame={isFeatured}
                                  photoCorners
                                  crosshatchShadow={false}
                                  bleedHover
                                  className="h-full w-full"
                                  contentClassName="relative flex h-full w-full items-center justify-center overflow-hidden p-2 sm:p-2.5"
                                >
                                  {isAlbum && (
                                    <div
                                      aria-hidden="true"
                                      className="pointer-events-none absolute top-1.5 bottom-1.5 left-2 z-20 w-[1.5px] bg-[var(--page-ink)]/18"
                                    />
                                  )}
                                  <div className="relative h-full w-full overflow-hidden bg-[var(--page-surface-inner)]/50">
                                    {item.coverSrc ? (
                                      <GalleryArtworkImage
                                        src={item.coverSrc}
                                        alt={heading}
                                        width={item.width}
                                        height={item.height}
                                        sizes="(max-width: 640px) 44vw, 220px"
                                        pictureClassName="absolute inset-0 block h-full w-full"
                                        className="h-full w-full object-cover object-center transition-transform duration-200 group-hover:scale-[1.03]"
                                      />
                                    ) : null}
                                  </div>

                                  {/* Barra fina de progresso de 30s na base interna da capa enquanto toca */}
                                  {isThisCardActive &&
                                    (isThisCardPlaying ||
                                      audioState.status === 'paused') && (
                                      <div
                                        aria-hidden="true"
                                        className="pointer-events-none absolute right-2 bottom-2 left-2 z-20 h-[3px] overflow-hidden bg-[var(--page-surface)]/75 sm:right-2.5 sm:bottom-2.5 sm:left-2.5"
                                      >
                                        <div
                                          style={{
                                            width: `${cardProgressPct}%`,
                                          }}
                                          className="h-full bg-[var(--page-accent)] transition-[width] duration-150 ease-linear"
                                        />
                                      </div>
                                    )}
                                </SketchBox>
                              </TactilePaperTilt>
                            </button>

                            {/* Botão animado de Play/Pause fixado no canto inferior direito da capa */}
                            {hasPreview && item.previewTrack && (
                              <div
                                className={`absolute bottom-2.5 z-20 sm:bottom-4 ${
                                  isAlbum
                                    ? 'right-6 sm:right-9'
                                    : 'right-2.5 sm:right-4'
                                }`}
                              >
                                <CardPreviewPlayButton
                                  track={item.previewTrack}
                                  artistLabel={heading}
                                  onOpenFallback={openCardDossier}
                                />
                              </div>
                            )}
                          </div>

                          {/* Título e metadados limpos abaixo da imagem (também clicáveis para abrir a ficha) */}
                          <button
                            type="button"
                            onClick={openCardDossier}
                            className="flex w-full min-w-0 cursor-pointer flex-col items-center gap-0.5 px-1 text-center focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--page-ink)]"
                          >
                            <p
                              className={`font-sketch relative inline-block max-w-full truncate text-[18px] leading-snug transition-colors group-hover:text-[var(--page-accent)] ${
                                isThisCardPlaying
                                  ? 'text-[var(--page-accent)]'
                                  : 'text-[var(--page-ink)]'
                              }`}
                            >
                              {heading}
                              {isFeatured && (
                                <span
                                  aria-hidden="true"
                                  className="pointer-events-none absolute right-0 -bottom-0.5 left-0 h-[3px] bg-[var(--page-accent)]/28"
                                />
                              )}
                            </p>
                            {isThisCardPlaying ? (
                              <p className="flex w-full items-center justify-center gap-1.5 truncate text-xs text-[var(--page-ink)]">
                                <MiniSketchEqualizer />
                                <span className="truncate">
                                  {item.previewTrack?.title || 'tocando prévia'}
                                </span>
                              </p>
                            ) : isThisCardLoading ? (
                              <p className="w-full truncate text-xs text-[var(--page-ink-soft)]">
                                carregando prévia...
                              </p>
                            ) : metaParts.length > 0 ? (
                              <p className="hidden w-full truncate text-xs text-[var(--page-ink-soft)] sm:block">
                                {metaParts.join(' · ')}
                              </p>
                            ) : null}
                            {isAlbum && item.rating ? (
                              <div className="mt-0.5 scale-[0.82] opacity-85">
                                <SketchStars count={5} filled={item.rating} />
                              </div>
                            ) : null}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </motion.div>
            </AnimatePresence>

            {/* Paginação automática estilo folhas de caderno (só aparece quando passa de 1 página) */}
            {totalPages > 1 && (
              <nav
                aria-label="Páginas de recomendações"
                className="mt-7 flex w-full flex-col items-center gap-3.5 sm:mt-9"
              >
                <div className="w-40 opacity-35">
                  <SketchDivider orientation="horizontal" variant="b" dashed />
                </div>

                <div className="flex items-center justify-center gap-2 sm:gap-4">
                  <button
                    type="button"
                    onClick={() => handlePageChange(safePage - 1)}
                    disabled={safePage <= 1}
                    aria-label="Página anterior"
                    className="font-sketch sketch-boil-hover inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 px-2.5 py-1 text-[16px] text-[var(--page-ink)] transition-opacity hover:text-[var(--page-accent)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--page-ink)] disabled:cursor-not-allowed disabled:opacity-28 disabled:hover:text-[var(--page-ink)]"
                  >
                    <svg
                      viewBox="0 0 18 14"
                      className="sketch-boil-target h-3.5 w-4"
                      fill="none"
                      aria-hidden="true"
                    >
                      <path
                        d="M 16 7.2 Q 9 6.5, 2.5 7.1 M 7.2 2.4 Q 4.5 5.1, 2.2 7.1 Q 4.8 9.2, 7.5 11.6"
                        stroke="currentColor"
                        strokeWidth="1.75"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                    <span className="hidden sm:inline">anterior</span>
                  </button>

                  <div className="flex items-center gap-1 sm:gap-1.5">
                    {pageNumbers.map((entry, idx) =>
                      entry === 'ellipsis' ? (
                        <span
                          key={`ellipsis-${idx}`}
                          aria-hidden="true"
                          className="font-sketch px-1 text-base text-[var(--page-ink-soft)] opacity-55"
                        >
                          ...
                        </span>
                      ) : (
                        <button
                          key={entry}
                          type="button"
                          onClick={() => handlePageChange(entry)}
                          aria-current={entry === safePage ? 'page' : undefined}
                          aria-label={`Ir para página ${entry}`}
                          className={`font-sketch relative inline-flex h-9 min-w-[34px] cursor-pointer items-center justify-center px-1.5 text-[17px] tabular-nums transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--page-ink)] ${
                            entry === safePage
                              ? 'text-[var(--page-ink)]'
                              : 'text-[var(--page-ink-soft)] opacity-60 hover:text-[var(--page-ink)] hover:opacity-100'
                          }`}
                        >
                          <span>{entry}</span>
                          {entry === safePage && (
                            <svg
                              viewBox="0 0 28 8"
                              preserveAspectRatio="none"
                              aria-hidden="true"
                              className="sketch-ink-bleed pointer-events-none absolute right-0.5 bottom-0.5 left-0.5 h-2 w-[calc(100%-4px)] overflow-visible"
                            >
                              <path
                                d="M 2 4.6 C 10 2.5, 19 6.2, 26 4.0"
                                fill="none"
                                stroke="var(--page-accent)"
                                strokeWidth="3.2"
                                strokeLinecap="round"
                                opacity="0.55"
                              />
                              <path
                                d="M 1.5 5.1 C 10 3.4, 18 6.4, 26.5 4.4"
                                fill="none"
                                stroke="var(--page-ink)"
                                strokeWidth="1.5"
                                strokeLinecap="round"
                              />
                            </svg>
                          )}
                        </button>
                      ),
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => handlePageChange(safePage + 1)}
                    disabled={safePage >= totalPages}
                    aria-label="Próxima página"
                    className="font-sketch sketch-boil-hover inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 px-2.5 py-1 text-[16px] text-[var(--page-ink)] transition-opacity hover:text-[var(--page-accent)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--page-ink)] disabled:cursor-not-allowed disabled:opacity-28 disabled:hover:text-[var(--page-ink)]"
                  >
                    <span className="hidden sm:inline">próxima</span>
                    <svg
                      viewBox="0 0 18 14"
                      className="sketch-boil-target h-3.5 w-4"
                      fill="none"
                      aria-hidden="true"
                    >
                      <path
                        d="M 2 7.1 Q 9 6.6, 15.5 7.2 M 10.6 2.4 Q 13.3 5.1, 15.8 7.2 Q 13.1 9.2, 10.4 11.6"
                        stroke="currentColor"
                        strokeWidth="1.75"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                  </button>
                </div>
              </nav>
            )}
          </SketchBox>
        </div>
      </div>

      {/* Última música ouvida via ListenBrainz (oculto automaticamente se não configurado) */}
      <ListenBrainzNowPlaying />

      {/* Ficha completa do artista ou do álbum ao clicar */}
      <AnimatePresence>
        {syncedSelectedBand && (
          <BandDossierModal
            band={syncedSelectedBand}
            onClose={() => setSelectedBand(null)}
          />
        )}
      </AnimatePresence>
    </section>
  );
}

/** Lupa minimalista desenhada à mão para a busca de recomendações */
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

/** Estrelinha rabiscada à mão em tinta carmesim para artistas/álbuns em destaque */
function FeaturedSketchStar({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 28 28"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <path
        d="M 14.1 2.8 L 17.1 10.0 L 25.0 10.5 L 18.8 15.6 L 20.8 23.4 L 14.0 19.0 L 7.1 23.6 L 9.2 15.8 L 3.0 10.7 L 10.9 10.1 Z"
        fill="var(--page-accent)"
        stroke="var(--page-ink)"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M 13.7 5.2 L 16.0 10.8 L 22.0 11.2"
        stroke="var(--page-bg)"
        strokeWidth="1.05"
        strokeLinecap="round"
        opacity="0.65"
      />
    </svg>
  );
}
