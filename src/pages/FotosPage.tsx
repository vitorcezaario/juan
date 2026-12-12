import { useCallback, useEffect, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { Maximize2 } from 'lucide-react';
import { SketchBox, SketchDivider } from '../components/SketchPrimitives';
import { GalleryArtworkImage } from '../components/GalleryArtworkImage';
import { PhotoLightbox } from '../components/PhotoLightbox';
import { TactilePaperTilt } from '../components/TactilePaperTilt';
import { useEffectsPreference } from '../contexts/EffectsPreferenceContext';
import {
  getCachedPublishedPhotos,
  subscribePublishedPhotos,
  type PhotoRecord,
} from '../lib/portfolioData';

const TILT_PATTERN = [
  'sm:-rotate-[0.9deg] sm:hover:rotate-0',
  'sm:rotate-[0.7deg] sm:hover:rotate-0',
  'sm:-rotate-[0.5deg] sm:hover:rotate-0',
  'sm:rotate-[0.8deg] sm:hover:rotate-0',
  'sm:-rotate-[0.7deg] sm:hover:rotate-0',
  'sm:rotate-[0.6deg] sm:hover:rotate-0',
];

const TAPE_PATTERN = [
  '-rotate-[2.5deg]',
  'rotate-[1.8deg]',
  '-rotate-[1.4deg]',
  'rotate-[2.2deg]',
  '-rotate-[2deg]',
  'rotate-[1.5deg]',
];

function isCoarsePointerDevice(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(hover: none), (pointer: coarse)').matches;
}

export function FotosPage() {
  const prefersReducedMotion = useReducedMotion();
  const { shouldReduceEffects } = useEffectsPreference();
  const [isTouchDevice] = useState<boolean>(isCoarsePointerDevice);
  const reduceMotion = Boolean(prefersReducedMotion || shouldReduceEffects);
  const disableBlurFilter = reduceMotion || isTouchDevice;
  const [photos, setPhotos] = useState<PhotoRecord[]>(getCachedPublishedPhotos);
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
  const [direction, setDirection] = useState(1);

  useEffect(() => {
    return subscribePublishedPhotos(
      (items) => {
        setPhotos(items);
      },
      () => {
        // Mantém página limpa caso o banco esteja temporariamente indisponível
      },
    );
  }, []);

  const total = photos.length;
  const safeSelectedIndex =
    selectedIndex !== null && selectedIndex < total ? selectedIndex : null;

  const openPhoto = useCallback((index: number) => {
    setDirection(1);
    setSelectedIndex(index);
  }, []);

  const closeLightbox = useCallback(() => {
    setSelectedIndex(null);
  }, []);

  const goPrev = useCallback(() => {
    if (total === 0) return;
    setDirection(-1);
    setSelectedIndex((prev) =>
      prev === null ? null : (prev - 1 + total) % total,
    );
  }, [total]);

  const goNext = useCallback(() => {
    if (total === 0) return;
    setDirection(1);
    setSelectedIndex((prev) => (prev === null ? null : (prev + 1) % total));
  }, [total]);

  const goTo = useCallback(
    (index: number) => {
      if (safeSelectedIndex === null || index === safeSelectedIndex) return;
      setDirection(index > safeSelectedIndex ? 1 : -1);
      setSelectedIndex(index);
    },
    [safeSelectedIndex],
  );

  // Enquanto o artista ainda não subiu nenhuma foto real pelo /admin, mantém a página limpa
  if (photos.length === 0) {
    return (
      <section
        aria-label="Fotos"
        className="flex min-h-[52dvh] w-full flex-col items-center justify-center"
      >
        <h1 className="sr-only">Galeria de fotos — fr0ggyArt</h1>
      </section>
    );
  }

  return (
    <section
      aria-label="Galeria de fotos"
      className="flex w-full flex-col items-center"
    >
      <h1 className="sr-only">Galeria de fotos — fr0ggyArt</h1>

      {/* Grade de revelações / fotos presas com fita no caderno */}
      <div
        className={`grid w-full px-0.5 pt-2 pb-3 sm:px-1 sm:pt-3 sm:pb-4 ${
          photos.length === 1
            ? 'max-w-[580px] grid-cols-1'
            : 'max-w-[980px] grid-cols-1 gap-x-7 gap-y-7 sm:grid-cols-2 sm:gap-x-8 sm:gap-y-10'
        }`}
      >
        {photos.map((photo, index) => {
          const frameNumber = String(index + 1).padStart(2, '0');
          const tiltClass = TILT_PATTERN[index % TILT_PATTERN.length];
          const tapeClass = TAPE_PATTERN[index % TAPE_PATTERN.length];

          return (
            <motion.button
              key={photo.id}
              type="button"
              onClick={() => openPhoto(index)}
              aria-label={
                photo.caption
                  ? `Ampliar foto ${frameNumber}: ${photo.caption}`
                  : `Ampliar foto ${frameNumber} de ${total}`
              }
              initial={
                disableBlurFilter
                  ? { opacity: 0, y: reduceMotion ? 0 : 6 }
                  : {
                      opacity: 0,
                      y: 8,
                      filter:
                        'brightness(1.14) contrast(0.88) sepia(0.24) blur(2px)',
                    }
              }
              animate={
                disableBlurFilter
                  ? { opacity: 1, y: 0 }
                  : {
                      opacity: 1,
                      y: 0,
                      filter: 'brightness(1) contrast(1) sepia(0) blur(0px)',
                    }
              }
              transition={{
                duration: disableBlurFilter ? 0.2 : 0.42,
                delay: disableBlurFilter ? 0 : Math.min(index, 6) * 0.055,
                ease: [0.22, 1, 0.36, 1],
              }}
              className={`group relative w-full cursor-zoom-in pr-2 pb-2 text-left transition-transform duration-200 ease-out hover:-translate-y-1 focus-visible:outline-2 focus-visible:outline-offset-6 focus-visible:outline-[var(--page-ink)] motion-reduce:transform-none ${tiltClass}`}
            >
              <SketchTapeStrip className={tapeClass} />

              <TactilePaperTilt maxTilt={3.5} className="w-full">
                <SketchBox
                  variant={photo.variant}
                  photoCorners
                  crosshatchShadow
                  bleedHover
                  className="w-full"
                  contentClassName="flex flex-col p-2.5 pb-2.5 sm:p-4 sm:pb-3.5"
                >
                  <div className="relative aspect-[4/3] w-full overflow-hidden bg-[var(--page-surface-inner)]/60">
                    <GalleryArtworkImage
                      src={photo.imageUrl}
                      alt={photo.alt || photo.caption || `Foto ${frameNumber}`}
                      width={photo.width}
                      height={photo.height}
                      priority={index < 4}
                      sizes={
                        photos.length === 1
                          ? '(max-width: 640px) 92vw, 560px'
                          : '(max-width: 640px) 92vw, 460px'
                      }
                      pictureClassName="absolute inset-0 block h-full w-full"
                      className="h-full w-full object-cover transition-[transform,filter] duration-350 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:scale-[1.032] group-hover:contrast-[1.03] group-hover:saturate-[1.05] motion-reduce:transform-none"
                    />

                    {/* Brilho úmido suave de tinta fresca deslizando no hover */}
                    {!disableBlurFilter && (
                      <span
                        aria-hidden="true"
                        className="wet-ink-sheen pointer-events-none absolute inset-0"
                      />
                    )}

                    {/* Véu de tinta fresca absorvendo suavemente na revelação inicial */}
                    {!disableBlurFilter && (
                      <motion.span
                        aria-hidden="true"
                        initial={{ opacity: 0.36, scale: 0.98 }}
                        animate={{ opacity: 0, scale: 1.03 }}
                        transition={{
                          duration: 0.52,
                          delay: Math.min(index, 6) * 0.055,
                          ease: [0.22, 1, 0.36, 1],
                        }}
                        className="wet-ink-wash-veil pointer-events-none absolute inset-0"
                      />
                    )}

                    {/* Indicação discreta de ampliação ao passar o mouse ou focar */}
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute right-2.5 bottom-2.5 inline-flex h-8 w-8 scale-95 items-center justify-center rounded-full bg-[#0d0c0c]/74 text-[#f4efe6] opacity-0 backdrop-blur-[2px] transition-[opacity,transform] duration-200 ease-out group-hover:scale-100 group-hover:opacity-100 group-focus-visible:scale-100 group-focus-visible:opacity-100"
                    >
                      <Maximize2 className="h-3.5 w-3.5" />
                    </span>
                  </div>

                  <div className="mt-2.5 flex items-center justify-between gap-2 px-0.5">
                    <span className="font-sketch text-[13px] tracking-[0.06em] text-[var(--page-ink-soft)] opacity-75 tabular-nums transition-colors duration-200 group-hover:text-[var(--page-ink)] group-hover:opacity-100">
                      {frameNumber}
                    </span>

                    {photo.caption ? (
                      <span className="font-sketch truncate text-[14px] text-[var(--page-ink)] transition-colors duration-200 group-hover:text-[var(--page-ink)]">
                        {photo.caption}
                      </span>
                    ) : (
                      <div className="w-14 opacity-45 transition-opacity duration-200 group-hover:opacity-75">
                        <SketchDivider
                          orientation="horizontal"
                          variant={photo.variant === 'd' ? 'c' : photo.variant}
                          dashed
                        />
                      </div>
                    )}
                  </div>
                </SketchBox>
              </TactilePaperTilt>
            </motion.button>
          );
        })}
      </div>

      {/* Modo de visualização ampliada (lightbox em tela cheia via portal) */}
      <PhotoLightbox
        photos={photos}
        selectedIndex={safeSelectedIndex}
        direction={direction}
        onClose={closeLightbox}
        onPrev={goPrev}
        onNext={goNext}
        onSelectIndex={goTo}
      />
    </section>
  );
}

function SketchTapeStrip({ className = '' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 64 20"
      aria-hidden="true"
      className={`pointer-events-none absolute -top-2.5 left-1/2 z-30 h-4.5 w-14 -translate-x-1/2 opacity-80 ${className}`}
      fill="none"
    >
      <path
        d="M 4 3.5 L 59.5 2.5 L 62 9 L 58.5 16.5 L 3.5 17.5 L 1.5 10.5 Z"
        fill="var(--page-surface)"
        fillOpacity="0.88"
        stroke="var(--page-ink)"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M 10 7.5 L 53 6.8 M 14 12.2 L 49 11.7"
        stroke="var(--page-ink-soft)"
        strokeWidth="0.9"
        strokeLinecap="round"
        opacity="0.32"
      />
    </svg>
  );
}
