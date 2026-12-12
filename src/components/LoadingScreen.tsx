import { useEffect, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import type { SiteTheme } from './ThemeMenu';

const LOADING_IMAGE_SRC = '/assets/art/loading-character.jpeg';

/**
 * RGB normalizado (0..1 em sRGB) correspondente a --page-ink de cada tema,
 * usado nos filtros SVG que extraem o traço de tinta da ilustração original.
 */
const THEME_INK_FILTERS: ReadonlyArray<{
  theme: SiteTheme;
  rgb: readonly [number, number, number];
}> = [
  { theme: 'papel', rgb: [0.067, 0.063, 0.063] }, // #111010
  { theme: 'bic', rgb: [0.078, 0.129, 0.722] }, // #1421B8
  { theme: 'amarelo', rgb: [0.094, 0.047, 0.016] }, // #180C04
  { theme: 'creme', rgb: [0.094, 0.075, 0.063] }, // #181310
  { theme: 'escuro', rgb: [0.945, 0.925, 0.886] }, // #F1ECE2
];

interface LoadingScreenProps {
  theme: SiteTheme;
  onComplete: () => void;
  durationMs?: number;
}

export function LoadingScreen({
  theme,
  onComplete,
  durationMs = 1500,
}: LoadingScreenProps) {
  const prefersReducedMotion = useReducedMotion() === true;
  const [progress, setProgress] = useState(0);
  const [imageError, setImageError] = useState(false);
  const [isBlinking, setIsBlinking] = useState(false);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const imageReadyRef = useRef(false);

  useEffect(() => {
    if (imgRef.current?.complete && imgRef.current.naturalWidth > 0) {
      imageReadyRef.current = true;
    }

    // Garante que o loading nunca trave caso o evento onLoad já tenha ocorrido
    const fallbackTimer = window.setTimeout(() => {
      imageReadyRef.current = true;
    }, 500);

    return () => window.clearTimeout(fallbackTimer);
  }, []);

  // Piscada sempre ativa (inclusive em PCs Windows com animações do sistema reduzidas)
  useEffect(() => {
    const timers: number[] = [];
    const scheduleBlink = (startMs: number, holdMs = 185) => {
      timers.push(window.setTimeout(() => setIsBlinking(true), startMs));
      timers.push(
        window.setTimeout(() => setIsBlinking(false), startMs + holdMs),
      );
    };

    scheduleBlink(380, 175);
    scheduleBlink(1020, 175);

    return () => {
      timers.forEach((id) => window.clearTimeout(id));
    };
  }, []);

  useEffect(() => {
    const startTime = performance.now();
    let frameId = 0;
    let completionTimer = 0;
    let completed = false;

    const finishOnce = () => {
      if (completed) return;
      completed = true;
      cancelAnimationFrame(frameId);
      window.clearTimeout(completionTimer);
      window.clearTimeout(hardSafetyTimer);
      onComplete();
    };

    // Segurança absoluta: mesmo se requestAnimationFrame for pausado no mobile/webview, o loading conclui
    const hardSafetyTimer = window.setTimeout(
      finishOnce,
      durationMs + (prefersReducedMotion ? 500 : 750),
    );

    const tick = (now: number) => {
      if (completed) return;
      const elapsed = now - startTime;
      const linear = Math.min(elapsed / durationMs, 1);

      if (linear >= 1 && !imageReadyRef.current) {
        setProgress(95);
        frameId = requestAnimationFrame(tick);
        return;
      }

      // Curva suave de preenchimento para a barra riscada à mão
      const eased = 1 - Math.pow(1 - linear, 1.45);
      setProgress(Math.min(100, eased * 100));

      if (linear < 1) {
        frameId = requestAnimationFrame(tick);
      } else {
        completionTimer = window.setTimeout(
          finishOnce,
          prefersReducedMotion ? 100 : 140,
        );
      }
    };

    frameId = requestAnimationFrame(tick);

    return () => {
      completed = true;
      cancelAnimationFrame(frameId);
      window.clearTimeout(completionTimer);
      window.clearTimeout(hardSafetyTimer);
    };
  }, [durationMs, onComplete, prefersReducedMotion]);

  const roundedProgress = Math.round(progress);

  return (
    <motion.div
      data-loading-theme={theme}
      role="status"
      aria-live="polite"
      aria-label={`Carregando página, ${roundedProgress}%`}
      initial={{ opacity: 1, y: 0 }}
      exit={
        prefersReducedMotion
          ? { opacity: 0, transition: { duration: 0.22 } }
          : {
              y: '-100%',
              transition: {
                duration: 0.42,
                ease: [0.22, 1, 0.36, 1],
              },
            }
      }
      className="loading-canvas fixed inset-0 z-50 flex flex-col items-center justify-center overflow-hidden px-6 text-[var(--page-ink)] select-none"
    >
      {/* Textura sutil de papel na cor da tinta ativa */}
      <div
        aria-hidden="true"
        className="loading-paper-grain pointer-events-none absolute inset-0 opacity-75"
      />

      <motion.div
        initial={{ opacity: 0, scale: 0.94, y: 12 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ duration: 0.38, ease: [0.16, 1, 0.3, 1] }}
        className="relative z-10 flex w-full max-w-[380px] flex-col items-center sm:max-w-[420px]"
      >
        {/* Ilustração integrada ao fundo do tema atual */}
        <div className="relative flex w-full items-center justify-center">
          {!imageError ? (
            <div className="sketch-portrait-wiggle relative aspect-[1229/1600] w-[min(80vw,360px,calc(60vh*1229/1600))]">
              <img
                ref={imgRef}
                src={LOADING_IMAGE_SRC}
                alt="Ilustração do personagem"
                width={1229}
                height={1600}
                decoding="sync"
                fetchPriority="high"
                referrerPolicy="no-referrer"
                onLoad={() => {
                  imageReadyRef.current = true;
                }}
                onError={() => {
                  setImageError(true);
                  imageReadyRef.current = true;
                }}
                className="sketch-ink-cutout sketch-edge-blend block h-full w-full object-fill"
                draggable={false}
              />

              {/* Filtros de extração de tinta por tema + piscada sincronizada dos olhos */}
              <svg
                viewBox="0 0 1229 1600"
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 h-full w-full"
              >
                <defs>
                  {THEME_INK_FILTERS.map(({ theme: t, rgb: [r, g, b] }) => (
                    <filter
                      key={t}
                      id={`sketch-ink-extract-${t}`}
                      colorInterpolationFilters="sRGB"
                    >
                      <feColorMatrix
                        type="matrix"
                        values={`
                          0      0      0      0  ${r}
                          0      0      0      0  ${g}
                          0      0      0      0  ${b}
                         -0.373 -1.254 -0.127  0  1.175
                        `}
                      />
                    </filter>
                  ))}
                </defs>

                <g className={isBlinking ? 'opacity-100' : 'opacity-0'}>
                  <path
                    d="M 450 795 Q 497 792 544 796 L 542 831 Q 496 835 452 830 Z"
                    fill="var(--page-bg)"
                  />
                  <path
                    d="M 677 795 Q 710 792 744 796 L 743 831 Q 710 834 678 830 Z"
                    fill="var(--page-bg)"
                  />

                  <path
                    d="M 460 809 Q 496 818 532 808"
                    fill="none"
                    stroke="var(--page-ink)"
                    strokeWidth="6.5"
                    strokeLinecap="round"
                  />
                  <path
                    d="M 468 812 Q 497 819 525 811"
                    fill="none"
                    stroke="var(--page-ink-soft)"
                    strokeWidth="2.8"
                    strokeLinecap="round"
                    opacity="0.55"
                  />

                  <path
                    d="M 681 809 Q 710 817 739 808"
                    fill="none"
                    stroke="var(--page-ink)"
                    strokeWidth="6.5"
                    strokeLinecap="round"
                  />
                  <path
                    d="M 687 812 Q 710 818 733 811"
                    fill="none"
                    stroke="var(--page-ink-soft)"
                    strokeWidth="2.8"
                    strokeLinecap="round"
                    opacity="0.55"
                  />
                </g>
              </svg>
            </div>
          ) : (
            <div className="flex h-64 w-52 items-center justify-center border border-[var(--page-ink)]/25 bg-[var(--page-surface-inner)] text-sm font-medium text-[var(--page-ink)]">
              Ilustração indisponível
            </div>
          )}
        </div>
      </motion.div>
    </motion.div>
  );
}
