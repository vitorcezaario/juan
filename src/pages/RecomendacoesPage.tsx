import { useEffect, useMemo, useState } from 'react';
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
  getCachedPublishedRecommendations,
  hasCachedPublishedRecommendations,
  subscribePublishedRecommendations,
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
    }));
  }, [recommendations]);

  const artistSlots = useMemo(
    () => allSlots.filter((item) => item.category !== 'album'),
    [allSlots],
  );
  const albumSlots = useMemo(
    () => allSlots.filter((item) => item.category === 'album'),
    [allSlots],
  );

  const visibleSlots = activeCategory === 'album' ? albumSlots : artistSlots;

  // Pré-carrega capas visíveis para abertura instantânea
  usePreloadGalleryImages(
    useMemo(
      () => visibleSlots.slice(0, 8).map((slot) => slot.coverSrc),
      [visibleSlots],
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

  const gridColsClass =
    visibleSlots.length === 1
      ? 'mx-auto grid w-full max-w-[300px] grid-cols-1 gap-5 sm:gap-6'
      : visibleSlots.length === 2
        ? 'mx-auto grid w-full max-w-[540px] grid-cols-2 gap-4 sm:gap-6'
        : 'grid w-full grid-cols-2 gap-4 sm:grid-cols-3 sm:gap-6';

  return (
    <section
      aria-label="Recomendações de artistas e álbuns"
      className="flex w-full flex-col items-center gap-4 sm:gap-5"
    >
      <h1 className="sr-only">Recomendações musicais — fr0ggyArt</h1>
      {/* Bloco central seguindo o esboço: abas ARTISTAS e ÁLBUNS alinhadas acima da moldura */}
      <div className="flex w-full max-w-[740px] flex-col items-center">
        <div
          role="tablist"
          aria-label="Tipo de recomendação"
          className="mb-3 flex w-full items-center justify-around px-2 sm:justify-center sm:gap-28"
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
                onClick={() => setActiveCategory(tab.id)}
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
            contentClassName="flex min-h-[320px] w-full flex-col justify-center px-4 py-6 sm:min-h-[450px] sm:px-14 sm:py-12"
          >
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={activeCategory}
                initial={
                  prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 6 }
                }
                animate={{ opacity: 1, y: 0 }}
                exit={
                  prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -6 }
                }
                transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                className="w-full"
              >
                {!hasLoadedRecommendations && visibleSlots.length === 0 ? (
                  <div
                    aria-hidden="true"
                    className="min-h-[260px] w-full"
                  />
                ) : visibleSlots.length === 0 ? (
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
                ) : (
                  <div className={gridColsClass}>
                    {visibleSlots.map((item) => {
                      const isAlbum = activeCategory === 'album';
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
                          className="group relative flex flex-col items-center gap-2.5 text-center transition-transform duration-150 hover:-translate-y-0.5"
                        >
                          {/* Área da capa + botão de abrir ficha + botão animado de Play/Pause como irmãos semânticos */}
                          <div
                            className={`relative aspect-square w-full ${
                              isAlbum && hasPreview ? 'pr-4 sm:pr-5' : ''
                            }`}
                          >
                            <button
                              type="button"
                              onClick={openCardDossier}
                              aria-label={
                                isAlbum
                                  ? `Abrir ficha do álbum ${heading}`
                                  : `Abrir ficha completa de ${heading}`
                              }
                              className="block h-full w-full cursor-pointer text-left focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--page-ink)]"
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
                                  {item.coverSrc ? (
                                    <GalleryArtworkImage
                                      src={item.coverSrc}
                                      alt={heading}
                                      width={item.width}
                                      height={item.height}
                                      sizes="(max-width: 640px) 44vw, 220px"
                                      className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
                                    />
                                  ) : (
                                    <div className="h-full w-full bg-[var(--page-surface-inner)]/60" />
                                  )}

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
                                className={`absolute bottom-3.5 z-20 sm:bottom-4 ${
                                  isAlbum
                                    ? 'right-7.5 sm:right-9'
                                    : 'right-3.5 sm:right-4'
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
                              className={`font-sketch w-full truncate text-[18px] leading-snug transition-colors group-hover:text-[var(--page-accent)] ${
                                isThisCardPlaying
                                  ? 'text-[var(--page-accent)]'
                                  : 'text-[var(--page-ink)]'
                              }`}
                            >
                              {heading}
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
