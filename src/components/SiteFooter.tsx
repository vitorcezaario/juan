import type { MouseEvent } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Loader2, Pause, Play, Volume2, VolumeX, X } from 'lucide-react';
import { DrawnVinylDisc } from './DrawnVinylDisc';
import { SketchDivider } from './SketchPrimitives';
import { ThemeMenu, type SiteTheme } from './ThemeMenu';
import type { PageRoute } from './SiteNav';
import { useEffectsPreference } from '../contexts/EffectsPreferenceContext';
import {
  seekPreviewAudio,
  stopPreviewAudio,
  togglePreviewMute,
  togglePreviewPlayPause,
  usePreviewAudioState,
} from '../lib/previewAudio';

interface SiteFooterProps {
  theme: SiteTheme;
  onThemeChange: (theme: SiteTheme) => void;
  currentRoute: PageRoute;
  onNavigate: (route: PageRoute) => void;
}

function formatSeconds(sec: number): string {
  const safe = Number.isFinite(sec) && sec > 0 ? Math.floor(sec) : 0;
  const minutes = Math.floor(safe / 60);
  const seconds = safe % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

export function SiteFooter({
  theme,
  onThemeChange,
  currentRoute,
  onNavigate,
}: SiteFooterProps) {
  const audioState = usePreviewAudioState();
  const { effectsPaused, shouldReduceEffects, toggleEffectsPaused } =
    useEffectsPreference();

  const activeTrack = audioState.track;
  const hasMiniplayer = Boolean(
    activeTrack &&
      (activeTrack.provider === 'itunes' ||
        activeTrack.provider === 'deezer') &&
      audioState.status !== 'idle',
  );
  const isPlaying = audioState.status === 'playing';
  const isLoading = audioState.status === 'loading';

  const progressPct =
    audioState.duration > 0
      ? Math.max(
          0,
          Math.min(100, (audioState.currentTime / audioState.duration) * 100),
        )
      : 0;

  const handleScrub = (event: MouseEvent<HTMLButtonElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    const ratio = (event.clientX - rect.left) / rect.width;
    seekPreviewAudio(ratio);
  };

  return (
    <footer
      aria-label="Controles do rodapé"
      className="relative z-20 mt-auto w-full max-w-[900px] pt-6 sm:pt-8"
    >
      <div className="opacity-35">
        <SketchDivider orientation="horizontal" variant="a" dashed />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 pt-3">
        {/* Miniplayer discreto de vinil (aparece suavemente enquanto houver prévia ativa) */}
        <AnimatePresence initial={false}>
          {hasMiniplayer && activeTrack && (
            <motion.div
              key="footer-vinyl-miniplayer"
              initial={
                shouldReduceEffects ? { opacity: 0 } : { opacity: 0, y: 5 }
              }
              animate={{ opacity: 1, y: 0 }}
              exit={shouldReduceEffects ? { opacity: 0 } : { opacity: 0, y: 5 }}
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              role="region"
              aria-label="Miniplayer de prévia musical"
              className="flex min-w-0 flex-1 items-center gap-2.5 border border-[var(--page-ink)]/25 bg-[var(--page-surface)]/80 px-2.5 py-1.5 sm:max-w-[420px]"
            >
              {/* Mini vinil desenhado girando */}
              <div
                aria-hidden="true"
                className={`h-7 w-7 shrink-0 ${
                  isPlaying && !shouldReduceEffects
                    ? 'animate-[spin_9s_linear_infinite]'
                    : ''
                }`}
              >
                <DrawnVinylDisc compact />
              </div>

              {/* Botão Play / Pause */}
              <button
                type="button"
                onClick={() => togglePreviewPlayPause(activeTrack)}
                aria-label={
                  isPlaying
                    ? `Pausar prévia de ${activeTrack.title}`
                    : `Tocar prévia de ${activeTrack.title}`
                }
                className="inline-flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center border border-[var(--page-ink)]/35 bg-[var(--page-surface-inner)]/65 text-[var(--page-ink)] transition-colors hover:border-[var(--page-ink)] hover:bg-[var(--page-ink)] hover:text-[var(--page-bg)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--page-ink)]"
              >
                {isLoading ? (
                  <Loader2
                    className="h-3.5 w-3.5 animate-spin"
                    aria-hidden="true"
                  />
                ) : isPlaying ? (
                  <Pause className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                ) : (
                  <Play
                    className="h-3.5 w-3.5 translate-x-[0.5px] fill-current"
                    aria-hidden="true"
                  />
                )}
              </button>

              {/* Título + barra fina clicável + tempo */}
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <div className="flex items-baseline justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      if (currentRoute !== '/recomendacoes') {
                        onNavigate('/recomendacoes');
                      }
                    }}
                    title={
                      currentRoute !== '/recomendacoes'
                        ? 'Ir para Recomendações'
                        : `${activeTrack.title}${activeTrack.artistName ? ` — ${activeTrack.artistName}` : ''}`
                    }
                    className={`min-w-0 truncate text-left text-xs leading-tight text-[var(--page-ink)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--page-ink)] ${
                      currentRoute !== '/recomendacoes'
                        ? 'cursor-pointer hover:underline hover:underline-offset-2'
                        : 'cursor-default'
                    }`}
                  >
                    <span className="font-medium">{activeTrack.title}</span>
                    {activeTrack.artistName && (
                      <span className="text-[var(--page-ink-soft)]">
                        {' · '}
                        {activeTrack.artistName}
                      </span>
                    )}
                  </button>
                  <span className="shrink-0 text-[10px] tabular-nums text-[var(--page-ink-soft)]">
                    {formatSeconds(audioState.currentTime)} /{' '}
                    {formatSeconds(audioState.duration)}
                  </span>
                </div>

                <button
                  type="button"
                  onClick={handleScrub}
                  aria-label="Avançar ou voltar na prévia de 30 segundos"
                  className="group/bar relative flex h-3 w-full cursor-pointer items-center focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--page-ink)]"
                >
                  <span className="block h-[3px] w-full overflow-hidden bg-[var(--page-ink)]/18">
                    <span
                      style={{ width: `${progressPct}%` }}
                      className="block h-full bg-[var(--page-accent)] transition-[width] duration-150 ease-linear"
                    />
                  </span>
                </button>
              </div>

              {/* Mudo e Fechar */}
              <div className="flex shrink-0 items-center gap-0.5">
                <button
                  type="button"
                  onClick={togglePreviewMute}
                  aria-label={audioState.muted ? 'Ativar som' : 'Silenciar prévia'}
                  title={audioState.muted ? 'Ativar som' : 'Silenciar'}
                  className="inline-flex h-8 w-8 cursor-pointer items-center justify-center text-[var(--page-ink-soft)] transition-colors hover:bg-[var(--page-hover-tint)] hover:text-[var(--page-ink)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--page-ink)]"
                >
                  {audioState.muted ? (
                    <VolumeX className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={stopPreviewAudio}
                  aria-label="Parar e fechar miniplayer"
                  title="Fechar player"
                  className="inline-flex h-8 w-8 cursor-pointer items-center justify-center text-[var(--page-ink-soft)] transition-colors hover:bg-[var(--page-hover-tint)] hover:text-[var(--page-accent)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--page-ink)]"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Controles discretos do rodapé: pausar efeitos visuais + seletor de tema */}
        <div className="ml-auto flex items-center gap-2 sm:gap-3">
          <button
            type="button"
            onClick={toggleEffectsPaused}
            aria-pressed={effectsPaused}
            title={
              effectsPaused
                ? 'Reativar efeitos sutis de movimento'
                : 'Pausar efeitos visuais (vinil girando, paralaxe e película)'
            }
            className={`inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 px-2 py-1 text-xs whitespace-nowrap transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--page-ink)] ${
              effectsPaused
                ? 'text-[var(--page-accent)]'
                : 'text-[var(--page-ink-soft)] hover:text-[var(--page-ink)]'
            }`}
          >
            <svg
              viewBox="0 0 18 18"
              aria-hidden="true"
              className="h-4 w-4 shrink-0"
              fill="none"
            >
              {effectsPaused ? (
                <>
                  <circle
                    cx="9"
                    cy="9"
                    r="6.2"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    strokeDasharray="2.4 2.2"
                  />
                  <path
                    d="M 7.3 6.5 L 7.3 11.5 M 10.7 6.5 L 10.7 11.5"
                    stroke="currentColor"
                    strokeWidth="1.6"
                    strokeLinecap="round"
                  />
                </>
              ) : (
                <>
                  <path
                    d="M 4.2 9 C 4.2 6.2, 6.4 4.1, 9.2 4.1 C 11.8 4.1, 13.8 5.9, 13.9 8.5 C 14 11.4, 11.9 13.8, 9 13.9 C 6.8 14, 5.1 12.7, 4.5 10.9"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                  />
                  <circle cx="9" cy="9" r="1.7" fill="currentColor" />
                </>
              )}
            </svg>
            <span className="font-sketch text-[15px] leading-none">
              {effectsPaused ? 'efeitos pausados' : 'pausar efeitos'}
            </span>
          </button>

          <span
            aria-hidden="true"
            className="h-3.5 w-px bg-[var(--page-ink)]/20"
          />

          <ThemeMenu
            theme={theme}
            onChange={onThemeChange}
            placement="inline"
          />
        </div>
      </div>
    </footer>
  );
}
