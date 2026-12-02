import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  SketchArrow,
  SketchBox,
  SketchScribbleDot,
} from '../components/SketchPrimitives';
import { ListenBrainzNowPlaying } from '../components/ListenBrainzNowPlaying';
import { DrawnVinylDisc } from '../components/DrawnVinylDisc';
import { GalleryArtworkImage } from '../components/GalleryArtworkImage';
import {
  BandDossierModal,
  type BandDossierSlot,
} from '../components/BandDossierModal';
import { usePreloadGalleryImages } from '../lib/artworkManifest';
import {
  subscribePublishedRecommendations,
  type RecommendationRecord,
} from '../lib/portfolioData';

// Estrutura limpa exibida enquanto nenhum disco foi publicado no banco de dados
const EMPTY_LP_SLOTS: BandDossierSlot[] = [
  { id: 'lp-1', variant: 'a' },
  { id: 'lp-2', variant: 'b' },
  { id: 'lp-3', variant: 'c' },
  { id: 'lp-4', variant: 'd' },
];

export function RecomendacoesPage() {
  const prefersReducedMotion = useReducedMotion();
  const [recommendations, setRecommendations] = useState<
    RecommendationRecord[]
  >([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [direction, setDirection] = useState(1);
  const [selectedBand, setSelectedBand] = useState<BandDossierSlot | null>(
    null,
  );
  const touchStartXRef = useRef<number | null>(null);

  useEffect(() => {
    return subscribePublishedRecommendations(
      (items) => setRecommendations(items),
      () => {},
    );
  }, []);

  const slots = useMemo<BandDossierSlot[]>(() => {
    if (recommendations.length === 0) return EMPTY_LP_SLOTS;
    return recommendations.map((rec) => ({
      id: rec.id,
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
      rating: rec.rating,
    }));
  }, [recommendations]);

  const total = slots.length;
  const hasMultiple = total > 1;
  const safeIndex = total > 0 ? currentIndex % total : 0;
  const activeLp = slots[safeIndex];
  const prevLp = slots[(safeIndex - 1 + total) % total];
  const nextLp = slots[(safeIndex + 1) % total];

  // Mantém o modal sincronizado em tempo real caso o admin edite a banda aberta
  const syncedSelectedBand = useMemo(() => {
    if (!selectedBand) return null;
    return slots.find((s) => s.id === selectedBand.id) ?? selectedBand;
  }, [selectedBand, slots]);

  const activeBandSummary = useMemo(() => {
    if (!activeLp?.artist) return '';
    const parts: string[] = [];
    const discCount = activeLp.discography?.length ?? 0;
    const mediaCount = activeLp.bandPhotos?.length ?? 0;
    if (discCount > 0) {
      parts.push(`${discCount} ${discCount === 1 ? 'disco' : 'discos'}`);
    }
    if (mediaCount > 0) {
      parts.push(`${mediaCount} ${mediaCount === 1 ? 'mídia' : 'mídias'}`);
    }
    return parts.join(' · ');
  }, [activeLp]);

  useEffect(() => {
    if (currentIndex >= total) {
      setCurrentIndex(0);
    }
  }, [currentIndex, total]);

  // Pré-carrega e pré-decodifica as capas adjacentes para navegação fluida
  usePreloadGalleryImages(
    hasMultiple ? [prevLp?.coverSrc, nextLp?.coverSrc] : [],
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
    const handleKeyDown = (event: KeyboardEvent) => {
      if (selectedBand) return;
      if (event.key === 'ArrowLeft') {
        goPrev();
      } else if (event.key === 'ArrowRight') {
        goNext();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [goNext, goPrev, selectedBand]);

  const handleTouchStart = (event: React.TouchEvent<HTMLDivElement>) => {
    touchStartXRef.current = event.touches[0]?.clientX ?? null;
  };

  const handleTouchEnd = (event: React.TouchEvent<HTMLDivElement>) => {
    if (touchStartXRef.current === null) return;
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
      aria-label="Mural de recomendações de bandas e discos"
      className="flex w-full flex-col items-center gap-3.5 sm:gap-4"
    >
      {/* Linha principal: seta esquerda + capa do LP com vinil saindo + seta direita */}
      <div className="flex w-full items-center justify-center gap-4 sm:gap-8">
        {hasMultiple && (
          <button
            type="button"
            onClick={goPrev}
            aria-label="Disco anterior"
            className="sketch-boil-hover hidden h-12 w-12 shrink-0 cursor-pointer items-center justify-center rounded-full text-[var(--page-ink)] transition-transform duration-150 hover:-translate-x-1 hover:bg-[var(--page-hover-tint)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--page-ink)] sm:inline-flex"
          >
            <span className="sketch-boil-target">
              <SketchArrow direction="left" />
            </span>
          </button>
        )}

        {/* Área do LP clicável */}
        <div
          onTouchStart={handleTouchStart}
          onTouchEnd={handleTouchEnd}
          className="flex w-full max-w-[540px] items-center justify-center pr-8 pb-2 sm:pr-14"
        >
          <AnimatePresence mode="wait" initial={false} custom={direction}>
            <motion.button
              key={activeLp.id}
              type="button"
              custom={direction}
              onClick={() => setSelectedBand(activeLp)}
              aria-label={
                activeLp.artist
                  ? `Abrir ficha completa da banda ${activeLp.artist}`
                  : `Abrir informações do disco ${safeIndex + 1} de ${total}`
              }
              initial={
                prefersReducedMotion
                  ? { opacity: 0 }
                  : {
                      opacity: 0,
                      x: direction * 28,
                      rotate: direction * 0.8,
                    }
              }
              animate={{ opacity: 1, x: 0, rotate: 0 }}
              exit={
                prefersReducedMotion
                  ? { opacity: 0 }
                  : {
                      opacity: 0,
                      x: direction * -28,
                      rotate: direction * -0.8,
                    }
              }
              transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
              className="group relative aspect-square w-full max-w-[310px] max-h-[40dvh] cursor-pointer text-left focus-visible:outline-2 focus-visible:outline-offset-8 focus-visible:outline-[var(--page-ink)] sm:max-w-[350px] sm:max-h-[43dvh]"
            >
              {/* Disco de vinil desenhado à mão espiando pela lateral direita da capa */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute top-1/2 right-0 z-0 h-[88%] w-[88%] translate-x-[22%] -translate-y-1/2 transition-transform duration-300 ease-out group-hover:translate-x-[31%] group-hover:rotate-[14deg] motion-reduce:transition-none motion-reduce:group-hover:rotate-0 sm:translate-x-[26%] sm:group-hover:translate-x-[36%]"
              >
                <DrawnVinylDisc />
              </div>

              {/* Capa quadrada do LP na frente com hachura e vinco de lombada */}
              <div className="relative z-10 h-full w-full">
                <SketchBox
                  variant={activeLp.variant}
                  doubleFrame
                  photoCorners
                  crosshatchShadow
                  bleedHover
                  className="h-full w-full"
                  contentClassName="relative flex h-full w-full items-center justify-center overflow-hidden p-4 sm:p-5"
                >
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute top-2 bottom-2 left-3 z-20 w-[1.5px] bg-[var(--page-ink)]/18"
                  />

                  {activeLp.coverSrc ? (
                    <GalleryArtworkImage
                      src={activeLp.coverSrc}
                      alt={
                        activeLp.artist ||
                        activeLp.album ||
                        `Capa do disco ${safeIndex + 1}`
                      }
                      width={activeLp.width}
                      height={activeLp.height}
                      priority
                      sizes="(max-width: 640px) 310px, 350px"
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="h-full w-full bg-[var(--page-surface-inner)]/55" />
                  )}
                </SketchBox>
              </div>
            </motion.button>
          </AnimatePresence>
        </div>

        {hasMultiple && (
          <button
            type="button"
            onClick={goNext}
            aria-label="Próximo disco"
            className="sketch-boil-hover hidden h-12 w-12 shrink-0 cursor-pointer items-center justify-center rounded-full text-[var(--page-ink)] transition-transform duration-150 hover:translate-x-1 hover:bg-[var(--page-hover-tint)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--page-ink)] sm:inline-flex"
          >
            <span className="sketch-boil-target">
              <SketchArrow direction="right" />
            </span>
          </button>
        )}
      </div>

      {/* Identificação rápida da banda + convite para abrir ficha */}
      <div className="flex flex-col items-center gap-0.5 text-center">
        {activeLp.artist && (
          <button
            type="button"
            onClick={() => setSelectedBand(activeLp)}
            className="cursor-pointer transition-colors hover:text-[var(--page-accent)] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--page-ink)]"
          >
            <p className="font-sketch text-xl text-[var(--page-ink)]">
              {activeLp.artist}
            </p>
            {(activeLp.city ||
              (activeLp.album && activeLp.album !== activeLp.artist)) && (
              <p className="text-xs text-[var(--page-ink-soft)]">
                {[
                  activeLp.album && activeLp.album !== activeLp.artist
                    ? activeLp.album
                    : '',
                  activeLp.city || '',
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            )}
            {activeBandSummary && (
              <p className="mt-0.5 text-[11px] text-[var(--page-ink-soft)] opacity-80">
                {activeBandSummary}
              </p>
            )}
          </button>
        )}

        <button
          type="button"
          onClick={() => setSelectedBand(activeLp)}
          className="group/hint font-sketch inline-flex min-h-[34px] cursor-pointer items-center gap-2 px-3 py-0.5 text-[15px] text-[var(--page-ink-soft)] opacity-85 transition-all duration-150 hover:text-[var(--page-ink)] hover:opacity-100 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--page-ink)]"
        >
          <svg
            viewBox="0 0 26 24"
            aria-hidden="true"
            className="h-5 w-5 shrink-0 transition-transform duration-150 group-hover/hint:-translate-y-0.5 group-hover/hint:text-[var(--page-accent)]"
            fill="none"
          >
            <path
              d="M 4 19.5 C 5.5 11.5, 11 7, 19.5 6.2"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
            />
            <path
              d="M 14.5 3.4 C 16.5 4.8, 18.2 5.6, 20.2 6.2 C 18.4 7.7, 17.2 9.2, 16.2 11.2"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          <span className="relative">
            {activeLp.artist
              ? 'clique no disco para ver ficha completa'
              : 'clique no disco para saber mais'}
            <span
              aria-hidden="true"
              className="block h-[2.5px] w-full origin-left scale-x-0 bg-[var(--page-accent)] transition-transform duration-150 group-hover/hint:scale-x-100"
            />
          </span>
        </button>
      </div>

      {/* Controles inferiores: bolinhas rabiscadas à mão (+ setas no mobile) */}
      {hasMultiple && (
        <div className="flex items-center justify-center gap-4">
          <button
            type="button"
            onClick={goPrev}
            aria-label="Disco anterior"
            className="inline-flex h-11 w-11 items-center justify-center rounded-full text-[var(--page-ink)] transition-colors duration-150 hover:bg-[var(--page-hover-tint)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--page-ink)] sm:hidden"
          >
            <SketchArrow direction="left" />
          </button>

          <div
            role="tablist"
            aria-label="Selecionar disco"
            className="flex flex-wrap items-center justify-center gap-2"
          >
            {slots.map((slot, index) => {
              const isActive = index === safeIndex;
              return (
                <button
                  key={slot.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  aria-label={
                    slot.artist
                      ? `Ir para ${slot.artist}`
                      : `Ir para disco ${index + 1}`
                  }
                  onClick={() => goTo(index)}
                  className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-full transition-transform duration-150 hover:scale-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--page-ink)]"
                >
                  <SketchScribbleDot active={isActive} />
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={goNext}
            aria-label="Próximo disco"
            className="inline-flex h-11 w-11 items-center justify-center rounded-full text-[var(--page-ink)] transition-colors duration-150 hover:bg-[var(--page-hover-tint)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--page-ink)] sm:hidden"
          >
            <SketchArrow direction="right" />
          </button>
        </div>
      )}

      {/* Última música ouvida via ListenBrainz (oculto automaticamente se não configurado) */}
      <ListenBrainzNowPlaying />

      {/* Ficha completa da banda ao clicar no disco */}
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
