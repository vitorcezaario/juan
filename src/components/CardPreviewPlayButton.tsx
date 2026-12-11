import { AnimatePresence, motion } from 'motion/react';
import { Loader2, Pause, Play } from 'lucide-react';
import type { PreviewTrack } from '../lib/portfolioData';
import {
  getPreviewTrackKey,
  togglePreviewPlayPause,
  usePreviewAudioState,
} from '../lib/previewAudio';
import { useEffectsPreference } from '../contexts/EffectsPreferenceContext';

interface CardPreviewPlayButtonProps {
  track: PreviewTrack;
  artistLabel: string;
  onOpenFallback?: () => void;
}

/**
 * Botão animado de Play/Pause no estilo carimbo/caderno fixado no canto da capa
 * do card de artista para tocar ou pausar a prévia de 30s diretamente na grade.
 */
export function CardPreviewPlayButton({
  track,
  artistLabel,
  onOpenFallback,
}: CardPreviewPlayButtonProps) {
  const { shouldReduceEffects: prefersReducedMotion } = useEffectsPreference();
  const audioState = usePreviewAudioState();

  const isDirectAudio =
    track.provider === 'itunes' || track.provider === 'deezer';
  const trackKey = getPreviewTrackKey(track);
  const isCurrent = isDirectAudio && audioState.activeKey === trackKey;
  const status = isCurrent ? audioState.status : 'idle';
  const isPlaying = status === 'playing';
  const isLoading = status === 'loading';
  const isActive = isPlaying || isLoading || status === 'paused';

  const duration = isCurrent && audioState.duration > 0 ? audioState.duration : 30;
  const currentTime = isCurrent
    ? Math.min(Math.max(audioState.currentTime, 0), duration)
    : 0;
  const progress = duration > 0 ? currentTime / duration : 0;

  // Perímetro do quadrado SVG (viewBox 44x44, rect 40x40 => perímetro = 160)
  const perimeter = 160;
  const dashOffset = perimeter * (1 - Math.max(0, Math.min(1, progress)));

  const handleClick = () => {
    if (!isDirectAudio) {
      onOpenFallback?.();
      return;
    }
    togglePreviewPlayPause(track);
  };

  const iconKey = isLoading ? 'loading' : isPlaying ? 'pause' : 'play';

  return (
    <motion.button
      type="button"
      onClick={handleClick}
      aria-label={
        isDirectAudio
          ? isPlaying
            ? `Pausar prévia de 30 segundos de ${artistLabel}`
            : `Tocar prévia de 30 segundos de ${artistLabel}`
          : `Abrir prévia musical de ${artistLabel}`
      }
      aria-pressed={isDirectAudio ? isPlaying : undefined}
      title={
        isDirectAudio
          ? isPlaying
            ? `Pausar ${track.title}`
            : `Ouvir prévia 30s · ${track.title}`
          : `Ouvir ${track.title}`
      }
      whileHover={prefersReducedMotion ? undefined : { scale: 1.07, y: -1 }}
      whileTap={prefersReducedMotion ? undefined : { scale: 0.92 }}
      transition={{ type: 'spring', stiffness: 460, damping: 24 }}
      className={`group/play relative inline-flex h-7 w-7 cursor-pointer items-center justify-center border-[1.5px] transition-colors duration-150 after:absolute after:-inset-2 after:content-[''] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--page-ink)] sm:h-11 sm:w-11 sm:after:hidden ${
        isPlaying
          ? 'border-[var(--page-ink)] bg-[var(--page-ink)] text-[var(--page-bg)] shadow-[1.5px_1.5px_0_var(--page-accent)] sm:shadow-[2px_2px_0_var(--page-accent)]'
          : 'border-[var(--page-ink)]/90 bg-[var(--page-surface)]/85 text-[var(--page-ink)] shadow-[1.5px_1.5px_0_var(--page-ink)] hover:bg-[var(--page-ink)] hover:text-[var(--page-bg)] sm:border-[var(--page-ink)] sm:bg-[var(--page-surface)]/95 sm:shadow-[2px_2px_0_var(--page-ink)]'
      }`}
    >
      {/* Traço de progresso de 30s contornando o botão enquanto ativo */}
      {isActive && (
        <svg
          viewBox="0 0 44 44"
          aria-hidden="true"
          className="pointer-events-none absolute -inset-[2px] h-[calc(100%+4px)] w-[calc(100%+4px)]"
        >
          <rect
            x="2"
            y="2"
            width="40"
            height="40"
            fill="none"
            stroke="var(--page-accent)"
            strokeWidth="2.5"
            strokeDasharray={perimeter}
            strokeDashoffset={dashOffset}
            className="transition-[stroke-dashoffset] duration-150 ease-linear"
          />
        </svg>
      )}

      {/* Transição animada entre Play, Loading e Pause */}
      <AnimatePresence mode="wait" initial={false}>
        <motion.span
          key={iconKey}
          initial={
            prefersReducedMotion
              ? { opacity: 0 }
              : { opacity: 0, scale: 0.65, rotate: -18 }
          }
          animate={{ opacity: 1, scale: 1, rotate: 0 }}
          exit={
            prefersReducedMotion
              ? { opacity: 0 }
              : { opacity: 0, scale: 0.65, rotate: 18 }
          }
          transition={{ duration: 0.14, ease: [0.16, 1, 0.3, 1] }}
          className="relative z-10 inline-flex items-center justify-center"
        >
          {isLoading ? (
            <Loader2 className="h-3 w-3 animate-spin sm:h-4 sm:w-4" aria-hidden="true" />
          ) : isPlaying ? (
            <Pause className="h-3 w-3 fill-current sm:h-4 sm:w-4" aria-hidden="true" />
          ) : (
            <Play className="ml-0.5 h-3 w-3 fill-current sm:h-4 sm:w-4" aria-hidden="true" />
          )}
        </motion.span>
      </AnimatePresence>
    </motion.button>
  );
}

/**
 * Barrinhas sutis de equalizador desenhado para indicar visualmente qual card
 * está tocando no momento (estáticas se o usuário prefere movimento reduzido).
 */
export function MiniSketchEqualizer() {
  const { shouldReduceEffects: prefersReducedMotion } = useEffectsPreference();

  if (prefersReducedMotion) {
    return (
      <span
        aria-hidden="true"
        className="inline-flex h-2.5 items-end gap-[2px] text-[var(--page-accent)]"
      >
        <span className="h-1.5 w-[2px] bg-current" />
        <span className="h-2.5 w-[2px] bg-current" />
        <span className="h-2 w-[2px] bg-current" />
      </span>
    );
  }

  return (
    <span
      aria-hidden="true"
      className="inline-flex h-2.5 items-end gap-[2px] text-[var(--page-accent)]"
    >
      <motion.span
        className="w-[2px] origin-bottom bg-current"
        animate={{ height: ['35%', '100%', '45%', '85%', '35%'] }}
        transition={{ duration: 0.9, repeat: Infinity, ease: 'easeInOut' }}
      />
      <motion.span
        className="w-[2px] origin-bottom bg-current"
        animate={{ height: ['90%', '40%', '100%', '50%', '90%'] }}
        transition={{
          duration: 0.78,
          repeat: Infinity,
          ease: 'easeInOut',
          delay: 0.12,
        }}
      />
      <motion.span
        className="w-[2px] origin-bottom bg-current"
        animate={{ height: ['50%', '85%', '30%', '95%', '50%'] }}
        transition={{
          duration: 0.85,
          repeat: Infinity,
          ease: 'easeInOut',
          delay: 0.24,
        }}
      />
    </span>
  );
}
