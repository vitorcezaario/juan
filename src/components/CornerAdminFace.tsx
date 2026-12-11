import { useEffect, useId, useRef, useState } from 'react';
import { motion } from 'motion/react';
import type { SiteTheme } from './ThemeMenu';

const CORNER_FACE_SRC = '/assets/art/corner-face.jpg';
const DOUBLE_CLICK_WINDOW_MS = 650;
const SINGLE_CLICK_SMILE_MS = 1050;
const DOUBLE_CLICK_NAV_DELAY_MS = 260;

/**
 * RGB normalizado (0..1 em sRGB) correspondente a --page-ink de cada tema,
 * extraindo apenas o traço preto da foto xerox sobre o fundo do tema ativo.
 */
const THEME_INK_RGB: Record<SiteTheme, readonly [number, number, number]> = {
  papel: [0.067, 0.063, 0.063], // #111010
  bic: [0.078, 0.129, 0.722], // #1421B8
  amarelo: [0.094, 0.047, 0.016], // #180C04
  creme: [0.094, 0.075, 0.063], // #181310
  escuro: [0.945, 0.925, 0.886], // #F1ECE2
};

interface CornerAdminFaceProps {
  theme: SiteTheme;
  onOpenAdmin: () => void;
}

export function CornerAdminFace({ theme, onOpenAdmin }: CornerAdminFaceProps) {
  const uid = useId().replace(/:/g, '');
  const filterId = `corner-face-ink-${uid}`;
  const edgeFadeMaskId = `corner-face-fade-${uid}`;
  const edgeFadeGradId = `corner-face-grad-${uid}`;

  const [isSmiling, setIsSmiling] = useState(false);
  const [bounceCount, setBounceCount] = useState(0);

  const lastClickRef = useRef<number>(0);
  const smileTimerRef = useRef<number | null>(null);
  const navTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (smileTimerRef.current !== null) {
        window.clearTimeout(smileTimerRef.current);
      }
      if (navTimerRef.current !== null) {
        window.clearTimeout(navTimerRef.current);
      }
    };
  }, []);

  const handleClick = () => {
    const now = Date.now();
    const isSecondClick =
      lastClickRef.current > 0 &&
      now - lastClickRef.current <= DOUBLE_CLICK_WINDOW_MS;

    if (smileTimerRef.current !== null) {
      window.clearTimeout(smileTimerRef.current);
      smileTimerRef.current = null;
    }

    setIsSmiling(true);
    setBounceCount((c) => c + 1);

    if (isSecondClick) {
      lastClickRef.current = 0;
      if (navTimerRef.current !== null) {
        window.clearTimeout(navTimerRef.current);
      }
      navTimerRef.current = window.setTimeout(() => {
        navTimerRef.current = null;
        onOpenAdmin();
      }, DOUBLE_CLICK_NAV_DELAY_MS);
      return;
    }

    lastClickRef.current = now;
    smileTimerRef.current = window.setTimeout(() => {
      setIsSmiling(false);
      smileTimerRef.current = null;
    }, SINGLE_CLICK_SMILE_MS);
  };

  const [r, g, b] = THEME_INK_RGB[theme];

  return (
    <div className="absolute top-2 left-3 z-30 sm:top-10 sm:left-10 md:top-11 md:left-11">
      <button
        type="button"
        onClick={handleClick}
        aria-label="Acesso do estúdio"
        className="group inline-flex min-h-[40px] min-w-[40px] cursor-pointer touch-manipulation items-center justify-center border-0 bg-transparent p-0.5 outline-none select-none focus-visible:outline-1 focus-visible:outline-offset-4 focus-visible:outline-[var(--page-ink)]/35 sm:min-h-[44px] sm:min-w-[44px]"
      >
        <motion.div
          key={bounceCount}
          initial={
            bounceCount > 0
              ? { y: 2, rotate: -5, scale: 0.94 }
              : { y: 0, rotate: -1.4, scale: 1 }
          }
          animate={
            isSmiling
              ? {
                  y: [2, -3, 0],
                  rotate: [-5, 4, -1.5],
                  scale: [0.94, 1.06, 1],
                }
              : { y: 0, rotate: -1.4, scale: 1 }
          }
          transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
          className={`relative w-[26px] origin-bottom transition-opacity duration-150 sm:w-[44px] ${
            isSmiling ? 'opacity-95' : 'opacity-72 group-hover:opacity-92'
          }`}
        >
          <svg
            viewBox="0 0 146 208"
            className="block h-auto w-full overflow-visible"
            aria-hidden="true"
          >
            <defs>
              <filter id={filterId} colorInterpolationFilters="sRGB">
                <feColorMatrix
                  type="matrix"
                  values={`
                    0      0      0      0  ${r}
                    0      0      0      0  ${g}
                    0      0      0      0  ${b}
                   -0.55  -0.55  -0.55   0  1.45
                  `}
                />
              </filter>

              <radialGradient id={edgeFadeGradId} cx="50%" cy="54%" r="54%">
                <stop offset="56%" stopColor="white" stopOpacity="1" />
                <stop offset="84%" stopColor="white" stopOpacity="0.65" />
                <stop offset="100%" stopColor="black" stopOpacity="0" />
              </radialGradient>

              <mask id={edgeFadeMaskId}>
                <rect
                  x="0"
                  y="0"
                  width="146"
                  height="208"
                  fill={`url(#${edgeFadeGradId})`}
                />
              </mask>
            </defs>

            {/* Foto xerox suavizada nas bordas para fundir no papel */}
            <image
              href={CORNER_FACE_SRC}
              x="0"
              y="0"
              width="146"
              height="208"
              preserveAspectRatio="xMidYMid slice"
              filter={`url(#${filterId})`}
              mask={`url(#${edgeFadeMaskId})`}
            />

            {/* Rabisco simples feito à mão sobre a foto quando clicado */}
            {isSmiling && (
              <g>
                {/* Apaga os olhos sérios originais mantendo cabelo e sobrancelhas */}
                <path
                  d="M 2 62 Q 30 57 60 62 L 59 98 Q 30 102 2 96 Z"
                  fill="var(--page-bg)"
                />
                <path
                  d="M 85 59 Q 114 54 144 60 L 144 95 Q 114 99 86 94 Z"
                  fill="var(--page-bg)"
                />

                {/* Olhinhos rabiscados à caneta (^ ^) levemente tortinhos */}
                <path
                  d="M 11 84 C 21 67, 36 65, 51 82"
                  fill="none"
                  stroke="var(--page-ink)"
                  strokeWidth="6"
                  strokeLinecap="round"
                />
                <path
                  d="M 15 82 C 25 70, 36 70, 48 84"
                  fill="none"
                  stroke="var(--page-ink)"
                  strokeWidth="2.6"
                  strokeLinecap="round"
                  opacity="0.5"
                />

                <path
                  d="M 92 80 C 103 63, 121 62, 136 79"
                  fill="none"
                  stroke="var(--page-ink)"
                  strokeWidth="6"
                  strokeLinecap="round"
                />
                <path
                  d="M 96 79 C 107 67, 119 66, 133 81"
                  fill="none"
                  stroke="var(--page-ink)"
                  strokeWidth="2.6"
                  strokeLinecap="round"
                  opacity="0.5"
                />

                {/* Bochechinha rabiscada com risquinhos diagonais (///) */}
                <path
                  d="M 14 115 L 22 104 M 22 117 L 30 106 M 30 117 L 38 108"
                  fill="none"
                  stroke="var(--page-accent)"
                  strokeWidth="3.8"
                  strokeLinecap="round"
                  opacity="0.78"
                />
                <path
                  d="M 107 114 L 115 103 M 115 116 L 123 105 M 123 116 L 131 107"
                  fill="none"
                  stroke="var(--page-accent)"
                  strokeWidth="3.8"
                  strokeLinecap="round"
                  opacity="0.78"
                />

                {/* Apaga a boca séria original */}
                <path
                  d="M 18 157 Q 73 153 128 157 L 126 205 Q 73 208 20 205 Z"
                  fill="var(--page-bg)"
                />

                {/* Sorrisinho desenhado à caneta, simples, fechado e levemente torto */}
                <path
                  d="M 47 175 C 58 192, 86 193, 99 173"
                  fill="none"
                  stroke="var(--page-ink)"
                  strokeWidth="5.5"
                  strokeLinecap="round"
                />
                <path
                  d="M 51 178 C 61 189, 83 190, 95 176"
                  fill="none"
                  stroke="var(--page-ink)"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                  opacity="0.48"
                />
                <path
                  d="M 43 176 L 48 171 M 98 170 L 103 175"
                  fill="none"
                  stroke="var(--page-ink)"
                  strokeWidth="3"
                  strokeLinecap="round"
                  opacity="0.65"
                />
              </g>
            )}
          </svg>
        </motion.div>
      </button>
    </div>
  );
}
