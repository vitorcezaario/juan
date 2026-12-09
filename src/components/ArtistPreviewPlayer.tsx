import { useRef, type KeyboardEvent, type MouseEvent } from 'react';
import {
  Loader2,
  Pause,
  Play,
  RotateCcw,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { PreviewTrack } from '../lib/portfolioData';
import {
  getPreviewTrackKey,
  seekPreviewAudio,
  startPreviewFromGesture,
  togglePreviewMute,
  togglePreviewPlayPause,
  usePreviewAudioState,
} from '../lib/previewAudio';

function formatSeconds(seconds: number): string {
  const safe = Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : 0;
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

function isSafeEmbedIframeUrl(raw?: string): boolean {
  if (!raw) return false;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (host === 'open.spotify.com') {
      return /^\/embed\/(track|album|artist)\/[A-Za-z0-9]{10,40}$/.test(
        parsed.pathname,
      );
    }
    if (host === 'w.soundcloud.com' && parsed.pathname.startsWith('/player/')) {
      const target = parsed.searchParams.get('url') ?? '';
      return /^https:\/\/(www\.|m\.)?soundcloud\.com\/.+/.test(target);
    }
    return false;
  } catch {
    return false;
  }
}

interface ArtistPreviewPlayerProps {
  track: PreviewTrack;
  fallbackArtist?: string;
}

export function ArtistPreviewPlayer({
  track,
  fallbackArtist = '',
}: ArtistPreviewPlayerProps) {
  const audioState = usePreviewAudioState();
  const barRef = useRef<HTMLDivElement | null>(null);

  // Modo fallback: player compacto oficial do Spotify ou SoundCloud
  if (track.provider === 'spotify' || track.provider === 'soundcloud') {
    if (!isSafeEmbedIframeUrl(track.embedUrl)) return null;
    const isSpotify = track.provider === 'spotify';

    return (
      <div className="flex flex-col gap-1.5 border border-[var(--page-ink)]/30 bg-[var(--page-surface-inner)]/35 p-2.5">
        <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
          <span className="font-sketch text-[var(--page-ink)]">
            prévia musical
          </span>
          <span className="truncate text-[11px] text-[var(--page-ink-soft)]">
            {[
              track.title,
              track.artistName || fallbackArtist,
              isSpotify ? 'Spotify' : 'SoundCloud',
            ]
              .filter(Boolean)
              .join(' · ')}
          </span>
        </div>
        <iframe
          title={`Prévia musical: ${track.title}`}
          src={track.embedUrl}
          width="100%"
          height={isSpotify ? 152 : 120}
          loading="lazy"
          allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
          className="w-full border-0 bg-[var(--page-surface)]"
        />
      </div>
    );
  }

  // Modo principal: player próprio desenhado de prévia 30s (iTunes / Deezer)
  const trackKey = getPreviewTrackKey(track);
  const isCurrent = audioState.activeKey === trackKey;
  const status = isCurrent ? audioState.status : 'idle';
  const duration = isCurrent && audioState.duration > 0 ? audioState.duration : 30;
  const currentTime = isCurrent ? Math.min(audioState.currentTime, duration) : 0;
  const progressPct = duration > 0 ? (currentTime / duration) * 100 : 0;
  const isPlaying = status === 'playing';
  const isLoading = status === 'loading';
  const isEnded = status === 'ended';

  const handleSeekClick = (event: MouseEvent<HTMLDivElement>) => {
    const rect = barRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return;
    const ratio = (event.clientX - rect.left) / rect.width;
    if (!isCurrent) {
      startPreviewFromGesture(track);
      return;
    }
    seekPreviewAudio(ratio);
  };

  const handleSeekKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!isCurrent) return;
    const step = 3 / Math.max(duration, 1);
    if (event.key === 'ArrowRight') {
      event.preventDefault();
      seekPreviewAudio(Math.min(1, currentTime / duration + step));
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      seekPreviewAudio(Math.max(0, currentTime / duration - step));
    }
  };

  const displayArtist = track.artistName || fallbackArtist;
  const statusText =
    status === 'loading'
      ? 'carregando prévia...'
      : status === 'blocked'
        ? 'clique para ouvir a prévia de 30s'
        : status === 'ended'
          ? 'prévia encerrada · clique para ouvir novamente'
          : status === 'error'
            ? audioState.errorMessage || 'prévia indisponível no momento'
            : null;

  return (
    <div
      aria-label={`Player de prévia musical: ${track.title}`}
      className="flex flex-col gap-2 border border-[var(--page-ink)]/35 bg-[var(--page-surface-inner)]/45 px-3 py-2.5 sm:px-3.5"
    >
      <div className="flex items-center gap-3">
        {/* Botão Play / Pause / Replay (>= 44px de alvo de toque) */}
        <button
          type="button"
          onClick={() => togglePreviewPlayPause(track)}
          aria-label={
            isPlaying
              ? `Pausar prévia de ${track.title}`
              : isEnded
                ? `Ouvir novamente ${track.title}`
                : `Tocar prévia de ${track.title}`
          }
          className={`inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center border transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--page-ink)] ${
            isPlaying
              ? 'border-[var(--page-ink)] bg-[var(--page-ink)] text-[var(--page-bg)]'
              : 'border-[var(--page-ink)]/70 bg-[var(--page-surface)] text-[var(--page-ink)] hover:border-[var(--page-ink)] hover:bg-[var(--page-hover-tint)]'
          }`}
        >
          {isLoading ? (
            <Loader2 className="h-4.5 w-4.5 animate-spin" aria-hidden="true" />
          ) : isPlaying ? (
            <Pause className="h-4.5 w-4.5" aria-hidden="true" />
          ) : isEnded ? (
            <RotateCcw className="h-4.5 w-4.5" aria-hidden="true" />
          ) : (
            <Play className="ml-0.5 h-4.5 w-4.5" aria-hidden="true" />
          )}
        </button>

        {/* Identidade da faixa + barra de progresso interativa */}
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <div className="flex items-baseline justify-between gap-2">
            <div className="flex min-w-0 items-baseline gap-1.5">
              <span className="truncate font-sans text-xs font-medium text-[var(--page-ink)] sm:text-[13px]">
                {track.title}
              </span>
              {displayArtist && (
                <>
                  <span
                    aria-hidden="true"
                    className="shrink-0 text-[11px] text-[var(--page-ink-soft)] opacity-60"
                  >
                    ·
                  </span>
                  <span className="truncate font-sans text-[11px] text-[var(--page-ink-soft)]">
                    {displayArtist}
                  </span>
                </>
              )}
            </div>

            <span className="shrink-0 font-sans text-[11px] tabular-nums text-[var(--page-ink-soft)]">
              {formatSeconds(currentTime)} / {formatSeconds(duration)}
            </span>
          </div>

          <div
            ref={barRef}
            role="slider"
            tabIndex={0}
            aria-label="Progresso da prévia"
            aria-valuemin={0}
            aria-valuemax={Math.round(duration)}
            aria-valuenow={Math.round(currentTime)}
            onClick={handleSeekClick}
            onKeyDown={handleSeekKeyDown}
            className="group/bar relative flex h-3.5 w-full cursor-pointer items-center focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--page-ink)]"
          >
            <div className="relative h-1.5 w-full overflow-hidden border border-[var(--page-ink)]/25 bg-[var(--page-surface)]">
              <div
                style={{ width: `${Math.max(0, Math.min(100, progressPct))}%` }}
                className="h-full bg-[var(--page-accent)] transition-[width] duration-100 ease-linear"
              />
            </div>
          </div>
        </div>

        {/* Controle de mudo */}
        <button
          type="button"
          onClick={togglePreviewMute}
          aria-label={audioState.muted ? 'Ativar som' : 'Silenciar prévia'}
          className="inline-flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center border border-transparent text-[var(--page-ink-soft)] transition-colors hover:border-[var(--page-ink)]/30 hover:bg-[var(--page-surface)] hover:text-[var(--page-ink)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--page-ink)]"
        >
          {audioState.muted ? (
            <VolumeX className="h-4 w-4" aria-hidden="true" />
          ) : (
            <Volume2 className="h-4 w-4" aria-hidden="true" />
          )}
        </button>
      </div>

      {statusText && (
        <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--page-ink-soft)]">
          <span>{statusText}</span>
          {status === 'error' && (
            <button
              type="button"
              onClick={() => startPreviewFromGesture(track)}
              className="shrink-0 cursor-pointer underline underline-offset-2 hover:text-[var(--page-ink)]"
            >
              tentar de novo
            </button>
          )}
        </div>
      )}
    </div>
  );
}
