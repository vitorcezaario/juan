import { useEffect, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import {
  Disc3,
  ExternalLink,
  Image as ImageIcon,
  Instagram,
  MapPin,
  Music2,
  Users,
} from 'lucide-react';
import {
  SketchBox,
  SketchDivider,
  type SketchVariant,
} from './SketchPrimitives';
import { DrawnVinylDisc } from './DrawnVinylDisc';
import { GalleryArtworkImage } from './GalleryArtworkImage';
import { ArtistPreviewPlayer } from './ArtistPreviewPlayer';
import { ItemCommentsSection } from './ItemCommentsSection';
import type {
  RecommendationCategory,
  RecommendationRecord,
} from '../lib/portfolioData';
import {
  getPreviewTrackKey,
  usePreviewAudioState,
} from '../lib/previewAudio';
import { useBodyScrollLock } from '../lib/useBodyScrollLock';
import { useEffectsPreference } from '../contexts/EffectsPreferenceContext';

export interface BandDossierSlot {
  id: string;
  category?: RecommendationCategory;
  variant: SketchVariant;
  coverSrc?: string;
  width?: number;
  height?: number;
  artist?: string;
  album?: string;
  year?: string;
  city?: string;
  members?: string;
  note?: string;
  listenUrl?: string;
  spotifyUrl?: string;
  soundcloudUrl?: string;
  instagramUrl?: string;
  bandLinks?: RecommendationRecord['bandLinks'];
  bandPhotos?: RecommendationRecord['bandPhotos'];
  discography?: RecommendationRecord['discography'];
  previewTrack?: RecommendationRecord['previewTrack'];
  rating?: number;
  featured?: boolean;
}

interface BandDossierModalProps {
  band: BandDossierSlot;
  onClose: () => void;
}

export function BandDossierModal({ band, onClose }: BandDossierModalProps) {
  useBodyScrollLock(true);
  const prefersReducedMotion = useReducedMotion();
  const { shouldReduceEffects } = useEffectsPreference();
  const audioState = usePreviewAudioState();
  const [zoomedPhoto, setZoomedPhoto] = useState<{
    src: string;
    caption?: string;
  } | null>(null);

  const discsRef = useRef<HTMLDivElement | null>(null);
  const mediaRef = useRef<HTMLDivElement | null>(null);

  const discography = band.discography ?? [];
  const bandPhotos = band.bandPhotos ?? [];
  const bandLinks = band.bandLinks ?? [];

  const isPreviewSpinning = Boolean(
    !shouldReduceEffects &&
      band.previewTrack &&
      audioState.activeKey === getPreviewTrackKey(band.previewTrack) &&
      audioState.status === 'playing',
  );

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (zoomedPhoto) {
        setZoomedPhoto(null);
      } else {
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose, zoomedPhoto]);

  const primaryActions: Array<{
    label: string;
    href: string;
    icon: 'music' | 'instagram' | 'external';
  }> = [];

  if (band.spotifyUrl) {
    primaryActions.push({
      label: 'Spotify',
      href: band.spotifyUrl,
      icon: 'music',
    });
  }
  if (band.soundcloudUrl) {
    primaryActions.push({
      label: 'SoundCloud',
      href: band.soundcloudUrl,
      icon: 'music',
    });
  }
  if (band.instagramUrl) {
    primaryActions.push({
      label: 'Instagram',
      href: band.instagramUrl,
      icon: 'instagram',
    });
  }
  if (
    band.listenUrl &&
    band.listenUrl !== band.spotifyUrl &&
    band.listenUrl !== band.soundcloudUrl
  ) {
    primaryActions.push({
      label: 'Ouvir',
      href: band.listenUrl,
      icon: 'music',
    });
  }
  for (const extra of bandLinks) {
    primaryActions.push({
      label: extra.label,
      href: extra.url,
      icon: 'external',
    });
  }

  const hasBothSections = discography.length > 0 && bandPhotos.length > 0;

  const isAlbum = band.category === 'album';
  const hasAudioPreview = Boolean(
    band.previewTrack &&
      (band.previewTrack.audioUrl ||
        band.previewTrack.embedUrl ||
        band.previewTrack.sourceUrl),
  );
  const showVinyl = hasAudioPreview;
  const primaryTitle = isAlbum ? band.album || band.artist : band.artist;
  const secondaryLine = isAlbum
    ? [band.artist, band.year].filter(Boolean).join(' · ')
    : [
        band.album && band.album !== band.artist ? band.album : '',
        band.year || '',
      ]
        .filter(Boolean)
        .join(' · ');

  return (
    <motion.div
      role="dialog"
      aria-modal="true"
      aria-label={isAlbum ? 'Ficha do álbum' : 'Ficha completa do artista'}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.18 }}
      onClick={onClose}
      className="fixed inset-0 z-40 flex items-center justify-center bg-[var(--page-scrim)] px-3 py-4 backdrop-blur-[2px] sm:px-5 sm:py-6"
    >
      <motion.div
        initial={
          prefersReducedMotion
            ? { opacity: 0 }
            : { opacity: 0, y: 12, scale: 0.97, rotate: -0.3 }
        }
        animate={{ opacity: 1, y: 0, scale: 1, rotate: 0 }}
        exit={
          prefersReducedMotion
            ? { opacity: 0 }
            : { opacity: 0, y: 8, scale: 0.98 }
        }
        transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
        onClick={(event) => event.stopPropagation()}
        className="w-full max-w-[840px] pr-2 pb-2"
      >
        <SketchBox
          variant={band.variant}
          doubleFrame
          cornerTicks
          crosshatchShadow
          className="paper-sheet-grain w-full"
          contentClassName="relative flex max-h-[86dvh] flex-col overflow-hidden px-5 py-6 sm:px-16 sm:py-14"
        >
          {/* Barra superior fixa */}
          <div className="mb-3 flex shrink-0 items-center justify-between gap-3">
            <span className="font-sketch text-xs tracking-wide text-[var(--page-ink-soft)] opacity-75">
              {isAlbum ? 'ficha do álbum' : 'ficha do artista'}
            </span>

            <button
              type="button"
              onClick={onClose}
              aria-label={
                isAlbum
                  ? 'Fechar detalhes do álbum'
                  : 'Fechar detalhes do artista'
              }
              className="group/close inline-flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-full text-[var(--page-ink)] transition-colors duration-150 hover:bg-[var(--page-hover-tint)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--page-ink)]"
            >
              <svg
                viewBox="0 0 24 24"
                aria-hidden="true"
                className="h-5 w-5 transition-transform duration-150 group-hover/close:rotate-6"
                fill="none"
              >
                <path
                  d="M 5.5 6.2 L 18.5 18 M 18 5.8 L 5.8 18.2"
                  stroke="currentColor"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                />
                <path
                  d="M 6.5 5.4 L 17.6 18.6"
                  stroke="var(--page-accent)"
                  strokeWidth="1.2"
                  strokeLinecap="round"
                  opacity="0.65"
                />
              </svg>
            </button>
          </div>

          {/* Conteúdo rolável unificado */}
          <div className="flex-1 overflow-y-auto px-1.5 pr-3 sm:px-2 sm:pr-4">
            <div className="flex flex-col gap-6 pb-2">
              {/* 1. Cabeçalho: capa (+ vinil apenas quando houver prévia de áudio cadastrada), identidade e links */}
              <div className="grid grid-cols-1 items-center gap-6 sm:grid-cols-[185px_1fr] sm:gap-8">
                <div className="relative mx-auto aspect-square w-full max-w-[165px] sm:max-w-[185px]">
                  {showVinyl && (
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute top-1/2 right-0 z-0 h-[86%] w-[86%] translate-x-[24%] -translate-y-1/2"
                    >
                      <div
                        className={`h-full w-full ${
                          isPreviewSpinning ? 'animate-[spin_9s_linear_infinite]' : ''
                        }`}
                      >
                        <DrawnVinylDisc />
                      </div>
                    </div>
                  )}
                  <div className="absolute inset-0 z-10 h-full w-full">
                    <SketchBox
                      variant={band.variant}
                      crosshatchShadow={false}
                      photoCorners
                      className="h-full w-full"
                      contentClassName="flex h-full w-full items-center justify-center p-2.5"
                    >
                      <div className="relative h-full w-full overflow-hidden bg-[var(--page-surface-inner)]/55">
                        {band.coverSrc ? (
                          <GalleryArtworkImage
                            src={band.coverSrc}
                            alt={band.artist || band.album || 'Capa do artista'}
                            width={band.width}
                            height={band.height}
                            priority
                            sizes="185px"
                            pictureClassName="absolute inset-0 block h-full w-full"
                            className="h-full w-full object-cover object-center"
                          />
                        ) : null}
                      </div>
                    </SketchBox>
                  </div>
                </div>

                <div
                  className={`flex flex-col gap-3 ${showVinyl ? 'sm:pl-4' : ''}`}
                >
                  <div className="flex flex-col gap-1">
                    {primaryTitle ? (
                      <h2 className="font-sketch text-2xl leading-tight text-[var(--page-ink)] sm:text-[28px]">
                        {primaryTitle}
                      </h2>
                    ) : (
                      <div className="w-3/4">
                        <SketchDivider orientation="horizontal" variant="a" />
                      </div>
                    )}

                    {secondaryLine ? (
                      <p className="text-sm text-[var(--page-ink-soft)]">
                        {secondaryLine}
                      </p>
                    ) : null}
                  </div>

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-[var(--page-ink-soft)]">
                    <SketchStars count={5} filled={band.rating ?? 0} />
                    {band.city && (
                      <span className="inline-flex items-center gap-1 font-medium text-[var(--page-ink)]">
                        <MapPin
                          className="h-3.5 w-3.5 shrink-0"
                          aria-hidden="true"
                        />
                        <span>{band.city}</span>
                      </span>
                    )}
                  </div>

                  {band.members && (
                    <div className="flex items-start gap-2 text-xs leading-relaxed text-[var(--page-ink)]">
                      <Users
                        className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--page-ink-soft)]"
                        aria-hidden="true"
                      />
                      <p>
                        <span className="text-[var(--page-ink-soft)]">
                          Integrantes:{' '}
                        </span>
                        {band.members}
                      </p>
                    </div>
                  )}

                  {/* Barra direta de links (Spotify, SoundCloud, Insta e Links extras) */}
                  {primaryActions.length > 0 && (
                    <div className="flex flex-wrap gap-2 pt-1">
                      {primaryActions.map((action, idx) => (
                        <a
                          key={`${action.label}-${idx}`}
                          href={action.href}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="font-sketch inline-flex min-h-[34px] items-center gap-1.5 border border-[var(--page-ink)]/55 bg-[var(--page-surface-inner)]/45 px-3 py-1 text-sm text-[var(--page-ink)] transition-colors hover:border-[var(--page-ink)] hover:bg-[var(--page-hover-tint)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--page-ink)]"
                        >
                          {action.icon === 'instagram' ? (
                            <Instagram
                              className="h-3.5 w-3.5 shrink-0"
                              aria-hidden="true"
                            />
                          ) : action.icon === 'music' ? (
                            <Music2
                              className="h-3.5 w-3.5 shrink-0"
                              aria-hidden="true"
                            />
                          ) : (
                            <ExternalLink
                              className="h-3.5 w-3.5 shrink-0"
                              aria-hidden="true"
                            />
                          )}
                          <span>{action.label}</span>
                        </a>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Prévia musical (30s no player próprio ou fallback compacto Spotify/SoundCloud) */}
              {band.previewTrack && (
                <ArtistPreviewPlayer
                  track={band.previewTrack}
                  fallbackArtist={band.artist}
                />
              )}

              {/* Atalho rápido de rolagem quando há discos e mídias */}
              {hasBothSections && (
                <div className="flex flex-wrap items-center gap-2 border-y border-[var(--page-ink)]/15 py-2">
                  <span className="text-[11px] text-[var(--page-ink-soft)]">
                    ir para:
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      discsRef.current?.scrollIntoView({
                        behavior: 'smooth',
                        block: 'start',
                      })
                    }
                    className="font-sketch inline-flex cursor-pointer items-baseline gap-1 border border-[var(--page-ink)]/25 bg-[var(--page-surface-inner)]/35 px-2.5 py-0.5 text-xs text-[var(--page-ink)] transition-colors hover:border-[var(--page-ink)] hover:bg-[var(--page-hover-tint)]"
                  >
                    <span>álbuns e singles</span>
                    <span className="font-sans text-[10px] tabular-nums opacity-70">
                      {discography.length}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      mediaRef.current?.scrollIntoView({
                        behavior: 'smooth',
                        block: 'start',
                      })
                    }
                    className="font-sketch inline-flex cursor-pointer items-baseline gap-1 border border-[var(--page-ink)]/25 bg-[var(--page-surface-inner)]/35 px-2.5 py-0.5 text-xs text-[var(--page-ink)] transition-colors hover:border-[var(--page-ink)] hover:bg-[var(--page-hover-tint)]"
                  >
                    <span>mídias</span>
                    <span className="font-sans text-[10px] tabular-nums opacity-70">
                      {bandPhotos.length}
                    </span>
                  </button>
                </div>
              )}

              {/* Comentário / anotação sobre a banda */}
              {band.note ? (
                <p className="text-sm leading-relaxed whitespace-pre-line text-[var(--page-ink)] sm:text-[15px]">
                  {band.note}
                </p>
              ) : !band.artist ? (
                <div className="flex flex-col gap-3 opacity-60">
                  <SketchDivider orientation="horizontal" variant="a" dashed />
                  <div className="w-11/12">
                    <SketchDivider
                      orientation="horizontal"
                      variant="b"
                      dashed
                    />
                  </div>
                  <div className="w-4/5">
                    <SketchDivider
                      orientation="horizontal"
                      variant="c"
                      dashed
                    />
                  </div>
                </div>
              ) : null}

              {/* 2. Capas dos álbuns e músicas */}
              {discography.length > 0 && (
                <div ref={discsRef} className="flex flex-col gap-2.5">
                  <SketchDivider orientation="horizontal" variant="a" dashed />
                  <h3 className="font-sketch flex items-center gap-1.5 text-base text-[var(--page-ink)]">
                    <Disc3 className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>capas dos álbuns e singles ({discography.length})</span>
                  </h3>
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    {discography.map((disc, idx) => (
                      <DiscographyCard key={`${disc.title}-${idx}`} disc={disc} />
                    ))}
                  </div>
                </div>
              )}

              {/* 3. Mídias da banda (fotos e posters de shows juntos) */}
              {bandPhotos.length > 0 && (
                <div ref={mediaRef} className="flex flex-col gap-2.5">
                  <SketchDivider orientation="horizontal" variant="b" dashed />
                  <h3 className="font-sketch flex items-center gap-1.5 text-base text-[var(--page-ink)]">
                    <ImageIcon className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>
                      {isAlbum || hasAudioPreview || discography.length > 0
                        ? `mídias · fotos e shows (${bandPhotos.length})`
                        : `galeria e mídias (${bandPhotos.length})`}
                    </span>
                  </h3>
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                    {bandPhotos.map((photo, idx) => (
                      <button
                        key={`${photo.imageUrl}-${idx}`}
                        type="button"
                        onClick={() =>
                          setZoomedPhoto({
                            src: photo.imageUrl,
                            caption: photo.caption,
                          })
                        }
                        className="group flex cursor-zoom-in flex-col gap-1.5 border border-[var(--page-ink)]/25 bg-[var(--page-surface-inner)]/30 p-2 text-left transition-colors hover:border-[var(--page-ink)]"
                      >
                        <div className="relative aspect-[4/3] w-full overflow-hidden bg-[var(--page-surface-inner)]/60">
                          <GalleryArtworkImage
                            src={photo.imageUrl}
                            alt={
                              photo.caption ||
                              `Mídia ${idx + 1} de ${band.artist || 'banda'}`
                            }
                            pictureClassName="absolute inset-0 block h-full w-full"
                            className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
                          />
                        </div>
                        {photo.caption && (
                          <span className="truncate text-[11px] text-[var(--page-ink-soft)]">
                            {photo.caption}
                          </span>
                        )}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* 4. Comentários dos visitantes */}
              <div className="flex flex-col gap-3">
                <SketchDivider orientation="horizontal" variant="c" dashed />
                <ItemCommentsSection
                  targetType="recommendation"
                  targetId={band.id}
                  heading="comentários"
                  emptyMessage="nenhum comentário sobre esta recomendação ainda."
                />
              </div>
            </div>
          </div>
        </SketchBox>
      </motion.div>

      {/* Ampliação rápida de foto ou poster */}
      {zoomedPhoto && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Imagem ampliada"
          onClick={(e) => {
            e.stopPropagation();
            setZoomedPhoto(null);
          }}
          className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-3 bg-black/80 p-4 backdrop-blur-xs"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[84dvh] max-w-[92vw] flex-col items-center gap-2"
          >
            <div className="max-h-[76dvh] max-w-[90vw] overflow-hidden border-2 border-[var(--page-surface)] bg-[var(--page-surface)] p-1.5">
              <GalleryArtworkImage
                src={zoomedPhoto.src}
                alt={zoomedPhoto.caption || 'Imagem ampliada'}
                priority
                className="max-h-[73dvh] max-w-[86vw] object-contain"
              />
            </div>
            {zoomedPhoto.caption && (
              <p className="font-sketch text-sm text-white/90">
                {zoomedPhoto.caption}
              </p>
            )}
            <button
              type="button"
              onClick={() => setZoomedPhoto(null)}
              className="font-sketch cursor-pointer border border-white/40 px-3 py-1 text-xs text-white/90 hover:bg-white/10"
            >
              fechar imagem
            </button>
          </div>
        </div>
      )}
    </motion.div>
  );
}

function DiscographyCard({
  disc,
}: {
  disc: NonNullable<RecommendationRecord['discography']>[number];
}) {
  const isSingle = disc.releaseType === 'single';
  const typeLabel = isSingle ? 'Single' : 'Álbum';

  const inner = (
    <div className="group flex h-full flex-col gap-1.5 border border-[var(--page-ink)]/25 bg-[var(--page-surface-inner)]/30 p-2 transition-colors hover:border-[var(--page-ink)]">
      <div className="relative flex aspect-square w-full items-center justify-center overflow-hidden bg-[var(--page-surface-inner)]/70">
        {disc.coverUrl ? (
          <GalleryArtworkImage
            src={disc.coverUrl}
            alt={disc.title}
            pictureClassName="absolute inset-0 block h-full w-full"
            className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
          />
        ) : (
          <Disc3
            className="h-8 w-8 text-[var(--page-ink-soft)] opacity-45"
            aria-hidden="true"
          />
        )}
      </div>
      <div className="flex min-w-0 flex-1 flex-col justify-between gap-1.5">
        <p className="line-clamp-2 text-xs font-medium text-[var(--page-ink)]">
          {disc.title}
        </p>
        <div className="flex items-center justify-between gap-1.5 text-[11px] text-[var(--page-ink-soft)]">
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            <span
              className={`inline-flex shrink-0 items-center border px-1.5 py-0.5 text-[10px] leading-none font-medium tracking-wide uppercase ${
                isSingle
                  ? 'border-[var(--page-accent)]/55 bg-[var(--page-accent-soft)]/55 text-[var(--page-ink)]'
                  : 'border-[var(--page-ink)]/30 bg-[var(--page-surface)]/80 text-[var(--page-ink-soft)]'
              }`}
            >
              {typeLabel}
            </span>
            {disc.year && <span className="truncate">{disc.year}</span>}
          </div>
          {disc.listenUrl && (
            <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
          )}
        </div>
      </div>
    </div>
  );

  if (disc.listenUrl) {
    return (
      <a
        href={disc.listenUrl}
        target="_blank"
        rel="noopener noreferrer"
        className="block focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--page-ink)]"
      >
        {inner}
      </a>
    );
  }
  return inner;
}

export function SketchStars({
  count = 5,
  filled = 0,
}: {
  count?: number;
  filled?: number;
}) {
  return (
    <div
      aria-label={filled > 0 ? `Nota ${filled} de ${count}` : undefined}
      aria-hidden={filled === 0 ? true : undefined}
      className="flex items-center gap-1.5"
    >
      {Array.from({ length: count }).map((_, index) => {
        const isFilled = index < filled;
        return (
          <svg
            key={index}
            viewBox="0 0 20 20"
            className="h-4.5 w-4.5 overflow-visible"
            fill="none"
          >
            <path
              d="M 10.1 2.2 L 12.2 7.2 L 17.6 7.7 L 13.4 11.2 L 14.7 16.5 L 10 13.6 L 5.3 16.4 L 6.6 11.1 L 2.5 7.5 L 7.8 7.1 Z"
              fill={isFilled ? 'var(--page-accent)' : 'none'}
              fillOpacity={isFilled ? '0.8' : '0'}
              stroke="var(--page-ink)"
              strokeWidth="1.75"
              strokeLinecap="round"
              strokeLinejoin="round"
              opacity={isFilled ? '1' : '0.65'}
            />
          </svg>
        );
      })}
    </div>
  );
}
