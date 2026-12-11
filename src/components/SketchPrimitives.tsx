import type { ReactNode } from 'react';

export type SketchVariant = 'a' | 'b' | 'c' | 'd';

interface SketchBoxProps {
  variant?: SketchVariant;
  className?: string;
  contentClassName?: string;
  children?: ReactNode;
  label?: string;
  /** Adiciona moldura interna dupla irregular (estilo recorte/passe-partout de zine) */
  doubleFrame?: boolean;
  /** Adiciona pequenos riscos de hachura diagonal nos cantos */
  cornerTicks?: boolean;
  /** Adiciona sombra deslocada em hachura de caneta (estética quadrinho/animação underground) */
  crosshatchShadow?: boolean;
  /** Adiciona cantoneiras desenhadas à mão no interior da moldura (sem conteúdo falso) */
  photoCorners?: boolean;
  /** Adiciona leve sangramento de tinta colorida ao passar o mouse */
  bleedHover?: boolean;
}

interface BoxEdgePaths {
  topPrimary: string;
  topSecondary: string;
  bottomPrimary: string;
  bottomSecondary: string;
  leftPrimary: string;
  leftSecondary: string;
  rightPrimary: string;
  rightSecondary: string;
  doubleTop: string;
  doubleBottom: string;
  doubleLeft: string;
  doubleRight: string;
}

/**
 * Traços feitos à mão livre em faixas de espessura fixa em pixels:
 * - Arestas externas usam viewBox 1000×8 (horizontal) / 8×1000 (vertical) para que o
 *   tremor orgânico nunca estique verticalmente sobre o conteúdo em cartões altos no celular.
 * - A moldura interna dupla usa viewBox 1000×6 / 6×1000 em faixa fixa (~9.5px da borda),
 *   mantendo cantos cruzados sutis em qualquer proporção de tela.
 */
const BOX_EDGE_PATHS: Record<SketchVariant, BoxEdgePaths> = {
  a: {
    topPrimary:
      'M 0 2.1 C 180 0.9, 410 3.0, 660 1.4 C 810 0.9, 910 2.5, 1000 1.9',
    topSecondary:
      'M 18 3.6 C 260 2.5, 620 4.3, 982 3.2',
    bottomPrimary:
      'M 0 6.1 C 210 5.0, 480 7.0, 740 5.4 C 860 5.1, 940 6.4, 1000 5.8',
    bottomSecondary:
      'M 18 4.4 C 300 5.4, 670 3.8, 982 4.8',
    leftPrimary:
      'M 2.1 0 C 0.9 220, 2.9 510, 1.3 760 C 1.0 870, 2.4 940, 1.9 1000',
    leftSecondary:
      'M 3.6 18 C 2.6 310, 4.2 660, 3.2 982',
    rightPrimary:
      'M 5.9 0 C 7.0 240, 5.1 540, 6.6 790 C 6.9 890, 5.5 950, 6.0 1000',
    rightSecondary:
      'M 4.4 18 C 5.3 330, 3.9 670, 4.8 982',
    doubleTop:
      'M 0 2.7 C 240 1.8, 560 3.6, 820 2.2 C 910 1.9, 960 3.0, 1000 2.6',
    doubleBottom:
      'M 0 3.4 C 280 4.2, 610 2.4, 860 3.7 C 930 3.9, 970 3.0, 1000 3.3',
    doubleLeft:
      'M 2.6 0 C 1.8 290, 3.5 620, 2.2 860 C 2.0 930, 2.9 970, 2.6 1000',
    doubleRight:
      'M 3.4 0 C 4.2 270, 2.5 600, 3.8 850 C 4.0 920, 3.0 965, 3.3 1000',
  },
  b: {
    topPrimary:
      'M 0 1.8 C 230 3.0, 520 1.0, 780 2.5 C 890 2.8, 950 1.6, 1000 2.1',
    topSecondary:
      'M 18 3.2 C 310 4.4, 650 2.4, 982 3.7',
    bottomPrimary:
      'M 0 5.7 C 250 6.9, 540 4.9, 800 6.4 C 900 6.7, 955 5.4, 1000 6.0',
    bottomSecondary:
      'M 18 4.8 C 330 3.7, 680 5.4, 982 4.3',
    leftPrimary:
      'M 1.9 0 C 3.0 250, 1.0 540, 2.5 800 C 2.8 900, 1.5 950, 2.0 1000',
    leftSecondary:
      'M 3.3 18 C 4.3 320, 2.5 670, 3.7 982',
    rightPrimary:
      'M 6.1 0 C 5.0 260, 6.9 560, 5.4 820 C 5.1 910, 6.4 955, 5.9 1000',
    rightSecondary:
      'M 4.7 18 C 3.7 310, 5.4 660, 4.3 982',
    doubleTop:
      'M 0 2.5 C 290 3.6, 620 1.8, 860 3.1 C 930 3.3, 970 2.3, 1000 2.6',
    doubleBottom:
      'M 0 3.3 C 260 2.4, 590 4.2, 840 2.8 C 920 2.5, 965 3.6, 1000 3.4',
    doubleLeft:
      'M 2.5 0 C 3.5 310, 1.8 640, 3.1 870 C 3.3 935, 2.3 970, 2.6 1000',
    doubleRight:
      'M 3.3 0 C 2.4 290, 4.1 620, 2.8 860 C 2.6 930, 3.6 970, 3.4 1000',
  },
  c: {
    topPrimary:
      'M 0 2.3 C 210 1.1, 490 2.6, 760 1.1 C 870 0.9, 940 2.4, 1000 2.0',
    topSecondary:
      'M 18 3.8 C 280 2.6, 680 2.5, 982 3.5',
    bottomPrimary:
      'M 0 6.2 C 230 5.1, 510 6.6, 770 5.2 C 880 5.0, 945 6.4, 1000 5.9',
    bottomSecondary:
      'M 18 4.2 C 290 5.3, 690 4.6, 982 4.9',
    leftPrimary:
      'M 2.2 0 C 1.1 260, 2.8 530, 1.4 790 C 1.1 890, 2.3 945, 1.9 1000',
    leftSecondary:
      'M 3.7 18 C 2.5 340, 3.9 650, 3.1 982',
    rightPrimary:
      'M 5.8 0 C 6.8 280, 5.1 570, 6.5 830 C 6.8 910, 5.6 955, 6.1 1000',
    rightSecondary:
      'M 4.3 18 C 5.4 350, 4.0 660, 4.9 982',
    doubleTop:
      'M 0 2.8 C 220 1.9, 540 3.4, 800 2.0 C 895 1.8, 955 2.9, 1000 2.5',
    doubleBottom:
      'M 0 3.2 C 250 4.1, 570 2.6, 830 3.9 C 915 4.1, 965 3.1, 1000 3.5',
    doubleLeft:
      'M 2.7 0 C 1.9 260, 3.4 580, 2.0 830 C 1.8 915, 2.9 965, 2.5 1000',
    doubleRight:
      'M 3.2 0 C 4.1 250, 2.6 580, 3.9 840 C 4.1 920, 3.1 965, 3.5 1000',
  },
  d: {
    topPrimary:
      'M 0 1.9 C 260 0.9, 550 2.9, 820 1.3 C 905 1.0, 955 2.2, 1000 1.7',
    topSecondary:
      'M 18 3.4 C 320 2.3, 670 4.0, 982 3.1',
    bottomPrimary:
      'M 0 5.8 C 270 6.8, 560 4.8, 830 6.3 C 910 6.6, 955 5.4, 1000 6.1',
    bottomSecondary:
      'M 18 4.6 C 310 5.5, 680 3.9, 982 4.7',
    leftPrimary:
      'M 2.0 0 C 2.9 270, 1.0 570, 2.2 820 C 2.4 910, 1.4 955, 1.8 1000',
    leftSecondary:
      'M 3.5 18 C 4.2 310, 2.6 670, 3.4 982',
    rightPrimary:
      'M 6.0 0 C 5.1 250, 6.9 560, 5.7 810 C 5.5 905, 6.5 955, 6.1 1000',
    rightSecondary:
      'M 4.5 18 C 3.8 320, 5.3 680, 4.6 982',
    doubleTop:
      'M 0 2.4 C 270 1.7, 580 3.5, 840 2.1 C 920 1.9, 965 2.9, 1000 2.7',
    doubleBottom:
      'M 0 3.5 C 290 4.1, 600 2.5, 850 3.8 C 925 4.0, 965 3.1, 1000 3.2',
    doubleLeft:
      'M 2.4 0 C 1.8 280, 3.5 600, 2.1 850 C 1.9 925, 2.9 965, 2.7 1000',
    doubleRight:
      'M 3.5 0 C 4.1 290, 2.5 610, 3.8 855 C 4.0 925, 3.1 965, 3.2 1000',
  },
};

export function SketchBox({
  variant = 'a',
  className = '',
  contentClassName = 'p-4',
  children,
  label,
  doubleFrame = false,
  cornerTicks = false,
  crosshatchShadow = true,
  photoCorners = false,
  bleedHover = false,
}: SketchBoxProps) {
  const edges = BOX_EDGE_PATHS[variant];

  return (
    <div
      aria-label={label}
      className={`sketch-boil-hover group relative flex flex-col bg-[var(--page-surface)] transition-colors duration-150 ${
        bleedHover ? 'hover:bg-[var(--page-surface)]' : ''
      } ${className}`}
    >
      {/* Sombra deslocada feita com hachura cruzada de caneta */}
      {crosshatchShadow && (
        <div
          aria-hidden="true"
          className="sketch-crosshatch pointer-events-none absolute inset-0 -z-10 translate-x-[7px] translate-y-[7px] opacity-80 transition-[transform,opacity] duration-250 ease-out group-hover:translate-x-[9px] group-hover:translate-y-[9px] group-hover:opacity-95 group-focus-visible:translate-x-[9px] group-focus-visible:translate-y-[9px] motion-reduce:transition-none"
        />
      )}

      {/* Sangramento orgânico de tinta fresca nas bordas ao interagir */}
      {bleedHover && (
        <div
          aria-hidden="true"
          className="wet-ink-bleed pointer-events-none absolute -inset-2 -z-20 rounded-[3px] blur-[9px]"
        />
      )}

      {/* Moldura vetorial expressionista em 4 arestas de espessura fixa (nunca invade o conteúdo em telas altas) */}
      <div
        aria-hidden="true"
        className="sketch-boil-target pointer-events-none absolute inset-0 z-20 overflow-visible"
      >
        {/* Aresta superior */}
        <svg
          viewBox="0 0 1000 8"
          preserveAspectRatio="none"
          className="absolute top-0 right-[2px] left-[2px] h-[8px] w-[calc(100%-4px)] overflow-visible"
        >
          <path
            d={edges.topSecondary}
            fill="none"
            stroke="var(--page-ink-soft)"
            strokeWidth="1.2"
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
            opacity="0.34"
          />
          <path
            d={edges.topPrimary}
            fill="none"
            stroke="var(--page-ink)"
            strokeWidth="2.4"
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
            opacity="0.96"
          />
        </svg>

        {/* Aresta inferior */}
        <svg
          viewBox="0 0 1000 8"
          preserveAspectRatio="none"
          className="absolute right-[2px] bottom-0 left-[2px] h-[8px] w-[calc(100%-4px)] overflow-visible"
        >
          <path
            d={edges.bottomSecondary}
            fill="none"
            stroke="var(--page-ink-soft)"
            strokeWidth="1.2"
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
            opacity="0.34"
          />
          <path
            d={edges.bottomPrimary}
            fill="none"
            stroke="var(--page-ink)"
            strokeWidth="2.4"
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
            opacity="0.96"
          />
        </svg>

        {/* Aresta esquerda */}
        <svg
          viewBox="0 0 8 1000"
          preserveAspectRatio="none"
          className="absolute top-[2px] bottom-[2px] left-0 h-[calc(100%-4px)] w-[8px] overflow-visible"
        >
          <path
            d={edges.leftSecondary}
            fill="none"
            stroke="var(--page-ink-soft)"
            strokeWidth="1.2"
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
            opacity="0.34"
          />
          <path
            d={edges.leftPrimary}
            fill="none"
            stroke="var(--page-ink)"
            strokeWidth="2.4"
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
            opacity="0.96"
          />
        </svg>

        {/* Aresta direita */}
        <svg
          viewBox="0 0 8 1000"
          preserveAspectRatio="none"
          className="absolute top-[2px] right-0 bottom-[2px] h-[calc(100%-4px)] w-[8px] overflow-visible"
        >
          <path
            d={edges.rightSecondary}
            fill="none"
            stroke="var(--page-ink-soft)"
            strokeWidth="1.2"
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
            opacity="0.34"
          />
          <path
            d={edges.rightPrimary}
            fill="none"
            stroke="var(--page-ink)"
            strokeWidth="2.4"
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
            opacity="0.96"
          />
        </svg>

        {/* Ultrapasses de caneta em escala fixa nos 4 cantos */}
        <BoxCornerOvershoot position="tl" />
        <BoxCornerOvershoot position="tr" />
        <BoxCornerOvershoot position="br" />
        <BoxCornerOvershoot position="bl" />

        {/* Moldura interna dupla em faixa fixa (~9.5px da borda), sem esticar em cartões altos */}
        {doubleFrame && (
          <>
            <svg
              viewBox="0 0 1000 6"
              preserveAspectRatio="none"
              className="absolute top-[7px] right-[8px] left-[8px] h-[6px] w-[calc(100%-16px)] overflow-visible"
            >
              <path
                d={edges.doubleTop}
                fill="none"
                stroke="var(--page-ink-soft)"
                strokeWidth="1.2"
                strokeLinecap="round"
                vectorEffect="non-scaling-stroke"
                opacity="0.52"
              />
            </svg>
            <svg
              viewBox="0 0 1000 6"
              preserveAspectRatio="none"
              className="absolute right-[8px] bottom-[7px] left-[8px] h-[6px] w-[calc(100%-16px)] overflow-visible"
            >
              <path
                d={edges.doubleBottom}
                fill="none"
                stroke="var(--page-ink-soft)"
                strokeWidth="1.2"
                strokeLinecap="round"
                vectorEffect="non-scaling-stroke"
                opacity="0.52"
              />
            </svg>
            <svg
              viewBox="0 0 6 1000"
              preserveAspectRatio="none"
              className="absolute top-[8px] bottom-[8px] left-[7px] h-[calc(100%-16px)] w-[6px] overflow-visible"
            >
              <path
                d={edges.doubleLeft}
                fill="none"
                stroke="var(--page-ink-soft)"
                strokeWidth="1.2"
                strokeLinecap="round"
                vectorEffect="non-scaling-stroke"
                opacity="0.52"
              />
            </svg>
            <svg
              viewBox="0 0 6 1000"
              preserveAspectRatio="none"
              className="absolute top-[8px] right-[7px] bottom-[8px] h-[calc(100%-16px)] w-[6px] overflow-visible"
            >
              <path
                d={edges.doubleRight}
                fill="none"
                stroke="var(--page-ink-soft)"
                strokeWidth="1.2"
                strokeLinecap="round"
                vectorEffect="non-scaling-stroke"
                opacity="0.52"
              />
            </svg>
          </>
        )}
      </div>

      {/* Hachuras diagonais rabiscadas nos cantos (ocultas no mobile para visual mais limpo) */}
      {cornerTicks && (
        <>
          <svg
            viewBox="0 0 24 24"
            aria-hidden="true"
            className="pointer-events-none absolute top-2 left-2 z-20 hidden h-4 w-4 opacity-55 sm:block"
          >
            <path
              d="M 2 10 L 10 2 M 2 16 L 16 2 M 3 21 L 21 3"
              fill="none"
              stroke="var(--page-ink)"
              strokeWidth="1.45"
              strokeLinecap="round"
            />
          </svg>
          <svg
            viewBox="0 0 24 24"
            aria-hidden="true"
            className="pointer-events-none absolute right-2 bottom-2 z-20 hidden h-4 w-4 opacity-55 sm:block"
          >
            <path
              d="M 22 14 L 14 22 M 22 8 L 8 22 M 21 3 L 3 21"
              fill="none"
              stroke="var(--page-ink)"
              strokeWidth="1.45"
              strokeLinecap="round"
            />
          </svg>
        </>
      )}

      {/* Cantoneiras físicas de caderno / álbum dentro do quadro vazio */}
      {photoCorners && (
        <>
          <PhotoCornerMark className="top-3.5 left-3.5" />
          <PhotoCornerMark className="top-3.5 right-3.5 rotate-90" />
          <PhotoCornerMark className="right-3.5 bottom-3.5 rotate-180" />
          <PhotoCornerMark className="bottom-3.5 left-3.5 -rotate-90" />
        </>
      )}

      {/* Espaço interno pronto para receber imagens e conteúdo */}
      <div className={`relative z-10 min-h-0 flex-1 ${contentClassName}`}>
        {children}
      </div>
    </div>
  );
}

const CORNER_OVERSHOOTS: Record<
  'tl' | 'tr' | 'br' | 'bl',
  { posClass: string; d: string }
> = {
  tl: {
    posClass: 'top-0 left-0',
    d: 'M -2.2 2.2 L 7.4 1.9 M 1.9 -2.2 L 2.2 7.4',
  },
  tr: {
    posClass: 'top-0 right-0',
    d: 'M 4.6 2.0 L 14.2 1.8 M 9.9 -2.2 L 10.2 7.4',
  },
  br: {
    posClass: 'right-0 bottom-0',
    d: 'M 4.6 10.1 L 14.2 9.8 M 9.8 4.6 L 10.2 14.2',
  },
  bl: {
    posClass: 'bottom-0 left-0',
    d: 'M -2.2 9.9 L 7.4 10.2 M 1.8 4.6 L 2.2 14.2',
  },
};

function BoxCornerOvershoot({ position }: { position: 'tl' | 'tr' | 'br' | 'bl' }) {
  const { posClass, d } = CORNER_OVERSHOOTS[position];
  return (
    <svg
      viewBox="0 0 12 12"
      aria-hidden="true"
      className={`pointer-events-none absolute h-[12px] w-[12px] overflow-visible ${posClass}`}
      fill="none"
    >
      <path
        d={d}
        stroke="var(--page-ink)"
        strokeWidth="1.45"
        strokeLinecap="round"
        opacity="0.65"
      />
    </svg>
  );
}

function PhotoCornerMark({ className }: { className: string }) {
  return (
    <svg
      viewBox="0 0 22 22"
      aria-hidden="true"
      className={`pointer-events-none absolute z-20 h-4 w-4 opacity-45 transition-opacity duration-200 group-hover:opacity-75 group-focus-visible:opacity-75 ${className}`}
      fill="none"
    >
      <path
        d="M 2 18 C 2.4 11, 2 6, 2.5 2.4 C 6.5 2, 12 2.4, 18.5 2.1"
        stroke="var(--page-ink)"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M 2.5 9.5 L 9.5 2.5"
        stroke="var(--page-ink-soft)"
        strokeWidth="1.15"
        strokeLinecap="round"
        opacity="0.7"
      />
    </svg>
  );
}

interface SketchDividerProps {
  orientation?: 'horizontal' | 'vertical';
  variant?: 'a' | 'b' | 'c';
  dashed?: boolean;
  className?: string;
}

const HORIZONTAL_DIVIDERS: Record<
  'a' | 'b' | 'c',
  { primary: string; secondary: string }
> = {
  a: {
    primary: 'M 0.5 6.4 C 24 3.8, 49 8.1, 74 5.0 C 86 3.9, 94 6.9, 99.5 5.6',
    secondary: 'M 2.5 8.2 C 31 6.1, 62 8.9, 97.5 7.1',
  },
  b: {
    primary: 'M 0.6 5.2 C 28 7.7, 56 3.7, 82 6.9 C 90 7.7, 95 5.0, 99.4 6.1',
    secondary: 'M 4 7.5 C 34 8.7, 67 5.7, 96 8.0',
  },
  c: {
    primary: 'M 0.4 6.1 C 19 7.4, 42 4.3, 68 6.6 C 82 7.5, 92 4.7, 99.6 5.8',
    secondary: 'M 1.8 4.3 C 35 3.5, 69 5.4, 98.2 4.1',
  },
};

const VERTICAL_DIVIDERS: Record<
  'a' | 'b' | 'c',
  { primary: string; secondary: string }
> = {
  a: {
    primary: 'M 6.2 0.5 C 4.2 26, 7.8 51, 5.4 76 C 4.4 87, 6.7 94, 5.8 99.5',
    secondary: 'M 8.0 2.5 C 6.6 32, 8.6 66, 7.3 97.5',
  },
  b: {
    primary: 'M 5.4 0.5 C 7.4 29, 4.1 58, 6.8 83 C 7.5 90, 5.2 95, 6.1 99.5',
    secondary: 'M 4.1 3.0 C 5.5 35, 3.6 68, 4.9 97.0',
  },
  c: {
    primary: 'M 6.0 0.4 C 7.1 21, 4.6 45, 6.4 70 C 7.3 84, 4.9 93, 5.9 99.6',
    secondary: 'M 7.8 2.0 C 8.4 36, 6.7 69, 7.7 98.0',
  },
};

export function SketchDivider({
  orientation = 'horizontal',
  variant = 'a',
  dashed = false,
  className = '',
}: SketchDividerProps) {
  if (orientation === 'vertical') {
    const paths = VERTICAL_DIVIDERS[variant];
    return (
      <div
        aria-hidden="true"
        className={`flex h-full w-4 items-stretch justify-center ${className}`}
      >
        <svg
          viewBox="0 0 12 100"
          preserveAspectRatio="none"
          className="h-full w-full overflow-visible"
        >
          {!dashed && (
            <path
              d={paths.secondary}
              fill="none"
              stroke="var(--page-ink-soft)"
              strokeWidth="1.05"
              strokeLinecap="round"
              vectorEffect="non-scaling-stroke"
              opacity="0.28"
            />
          )}
          <path
            d={paths.primary}
            fill="none"
            stroke="var(--page-ink)"
            strokeWidth={dashed ? '1.6' : '2.1'}
            strokeLinecap="round"
            strokeDasharray={dashed ? '5 6' : undefined}
            vectorEffect="non-scaling-stroke"
            opacity={dashed ? '0.58' : '0.88'}
          />
        </svg>
      </div>
    );
  }

  const paths = HORIZONTAL_DIVIDERS[variant];
  return (
    <div
      aria-hidden="true"
      className={`flex h-3.5 w-full items-center ${className}`}
    >
      <svg
        viewBox="0 0 100 12"
        preserveAspectRatio="none"
        className="h-full w-full overflow-visible"
      >
        {!dashed && (
          <path
            d={paths.secondary}
            fill="none"
            stroke="var(--page-ink-soft)"
            strokeWidth="1.05"
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
            opacity="0.28"
          />
        )}
        <path
          d={paths.primary}
          fill="none"
          stroke="var(--page-ink)"
          strokeWidth={dashed ? '1.55' : '2.1'}
          strokeLinecap="round"
          strokeDasharray={dashed ? '5 6' : undefined}
          vectorEffect="non-scaling-stroke"
          opacity={dashed ? '0.54' : '0.88'}
        />
      </svg>
    </div>
  );
}

/** Seta expressiva rabiscada com traço duplo e ponta angulosa */
export function SketchArrow({ direction }: { direction: 'left' | 'right' }) {
  return (
    <svg
      viewBox="0 0 32 32"
      aria-hidden="true"
      className="h-7 w-7 overflow-visible"
      fill="none"
    >
      {direction === 'left' ? (
        <>
          {/* Risco secundário nervoso */}
          <path
            d="M 25 16.9 C 19 15.8, 13 17.1, 7.4 16.4"
            stroke="var(--page-ink-soft)"
            strokeWidth="1.25"
            strokeLinecap="round"
            opacity="0.42"
          />
          {/* Traço principal da haste */}
          <path
            d="M 25.5 16.1 C 19 15.6, 13.5 16.4, 6.8 15.9"
            stroke="var(--page-ink)"
            strokeWidth="2.55"
            strokeLinecap="round"
          />
          {/* Ponta angulosa estilo bico de pena */}
          <path
            d="M 15.2 7.8 C 12.1 10.8, 9.4 13.2, 6.2 15.9 C 9.6 18.6, 12.4 21.1, 15.6 24.3"
            stroke="var(--page-ink)"
            strokeWidth="2.55"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M 14.3 9.8 L 8.2 15.8 L 14.4 22.4"
            stroke="var(--page-accent)"
            strokeWidth="1.35"
            strokeLinecap="round"
            strokeLinejoin="round"
            opacity="0.7"
          />
        </>
      ) : (
        <>
          <path
            d="M 7 15.3 C 13 16.4, 19 15.1, 24.6 15.8"
            stroke="var(--page-ink-soft)"
            strokeWidth="1.25"
            strokeLinecap="round"
            opacity="0.42"
          />
          <path
            d="M 6.5 16.1 C 13 16.6, 18.5 15.8, 25.2 16.3"
            stroke="var(--page-ink)"
            strokeWidth="2.55"
            strokeLinecap="round"
          />
          <path
            d="M 16.8 7.8 C 19.9 10.8, 22.6 13.2, 25.8 16.1 C 22.4 18.6, 19.6 21.1, 16.4 24.3"
            stroke="var(--page-ink)"
            strokeWidth="2.55"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M 17.7 9.8 L 23.8 16.0 L 17.6 22.4"
            stroke="var(--page-accent)"
            strokeWidth="1.35"
            strokeLinecap="round"
            strokeLinejoin="round"
            opacity="0.7"
          />
        </>
      )}
    </svg>
  );
}

/** Bolinha rabiscada de paginação com preenchimento hachurado estilo caneta esferográfica */
export function SketchScribbleDot({ active }: { active: boolean }) {
  return (
    <svg
      viewBox="0 0 22 22"
      aria-hidden="true"
      className={`h-4.5 w-4.5 overflow-visible ${active ? 'sketch-ink-bleed' : ''}`}
      fill="none"
    >
      {active && (
        <>
          {/* Sangramento suave da caneta marca-texto */}
          <circle
            cx="11"
            cy="11"
            r="8.2"
            fill="var(--page-accent-soft)"
          />
          {/* Preenchimento rabiscado em zigue-zague (como o nariz hachurado na referência) */}
          <path
            d="M 5.8 8.4 L 13.8 4.8 M 4.8 11.4 L 16.4 6.6 M 5.2 14.3 L 17.1 9.5 M 6.8 16.5 L 16.5 12.6 M 9.5 17.7 L 15.4 15.3"
            stroke="var(--page-accent)"
            strokeWidth="1.95"
            strokeLinecap="round"
          />
        </>
      )}
      <path
        d="M 11.2 3.2 C 15.8 2.8, 19.0 6.4, 18.7 11.1 C 18.4 15.6, 15.1 18.9, 10.6 18.7 C 6.0 18.5, 3.0 15.1, 3.3 10.6 C 3.6 6.2, 6.8 3.6, 11.2 3.2 Z"
        stroke="var(--page-ink)"
        strokeWidth={active ? '2.25' : '1.65'}
        strokeLinecap="round"
        strokeLinejoin="round"
        opacity={active ? '1' : '0.48'}
      />
    </svg>
  );
}

interface SketchPaginationDotsProps {
  total: number;
  activeIndex: number;
  onSelect: (index: number) => void;
  ariaLabel: string;
  itemLabel: string;
  /** Máximo de bolinhas exibidas simultaneamente em janela deslizante */
  maxVisible?: number;
  className?: string;
  buttonClassName?: string;
}

/**
 * Paginação em bolinhas rabiscadas com janela deslizante.
 * Mantém no máximo `maxVisible` pontos em uma única linha e reduz levemente
 * os pontos das extremidades quando há mais itens fora da janela.
 */
export function SketchPaginationDots({
  total,
  activeIndex,
  onSelect,
  ariaLabel,
  itemLabel,
  maxVisible = 7,
  className = '',
  buttonClassName = 'h-7 w-7 sm:h-8 sm:w-8',
}: SketchPaginationDotsProps) {
  if (total <= 1) return null;

  const safeActive = Math.max(0, Math.min(activeIndex, total - 1));
  const windowSize = Math.min(total, Math.max(3, maxVisible));
  const half = Math.floor(windowSize / 2);
  const start = Math.max(0, Math.min(safeActive - half, total - windowSize));
  const end = start + windowSize - 1;
  const hasOverflowLeft = start > 0;
  const hasOverflowRight = end < total - 1;

  const indices: number[] = [];
  for (let i = start; i <= end; i += 1) {
    indices.push(i);
  }

  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={`flex flex-nowrap items-center justify-center gap-1 sm:gap-1.5 ${className}`}
    >
      {indices.map((index) => {
        const isActive = index === safeActive;

        let edgeVisualClass = 'scale-100 opacity-100';
        if (!isActive) {
          if (
            (hasOverflowLeft && index === start) ||
            (hasOverflowRight && index === end)
          ) {
            edgeVisualClass = 'scale-[0.58] opacity-55';
          } else if (
            (hasOverflowLeft && index === start + 1) ||
            (hasOverflowRight && index === end - 1)
          ) {
            edgeVisualClass = 'scale-[0.82] opacity-80';
          }
        }

        return (
          <button
            key={index}
            type="button"
            role="tab"
            aria-selected={isActive}
            aria-label={`Ir para ${itemLabel} ${index + 1} de ${total}`}
            onClick={() => onSelect(index)}
            className={`inline-flex shrink-0 cursor-pointer items-center justify-center rounded-full transition-all duration-200 ease-out hover:scale-110 hover:opacity-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--page-ink)] ${buttonClassName} ${edgeVisualClass}`}
          >
            <SketchScribbleDot active={isActive} />
          </button>
        );
      })}
    </div>
  );
}
