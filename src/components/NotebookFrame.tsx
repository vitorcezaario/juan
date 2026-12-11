interface NotebookFrameProps {
  animated?: boolean;
}

interface EdgeFramePaths {
  main: string;
  ghost: string;
  accent: string;
}

/**
 * 3 quadros desenhados à mão livre para cada aresta (viewBox 1000x22 ou 22x1000).
 * - O traço principal oscila com tremor orgânico de nanquim entre ~3.5px e ~11.5px.
 * - O contra-traço solto passeia livremente entre ~8.5px e ~18.5px (dando o molho
 *   imperfeito de caderno), mas nunca ultrapassa a faixa fixa de 22px, garantindo
 *   respiro limpo acima das abas e ao redor dos botões dos cantos em qualquer altura.
 */
const TOP_FRAMES: readonly [EdgeFramePaths, EdgeFramePaths, EdgeFramePaths] = [
  {
    main: 'M 4 7.2 Q 52 4.6, 108 8.3 T 218 5.2 Q 282 9.4, 344 6.1 T 462 9.1 Q 536 4.4, 608 8.4 T 732 5.3 Q 802 9.5, 874 5.9 T 996 7.0',
    ghost:
      'M 10 13.8 C 86 17.6, 162 9.8, 254 14.9 C 348 18.4, 434 10.6, 536 15.7 C 632 18.6, 730 11.0, 838 15.8 C 902 18.0, 954 12.2, 990 13.5',
    accent: 'M 192 5.8 Q 248 4.2, 304 7.6 M 674 6.2 Q 736 4.3, 796 7.9',
  },
  {
    main: 'M 4 6.3 Q 58 9.2, 114 5.4 T 226 8.8 Q 290 4.6, 352 8.2 T 474 5.2 Q 546 9.6, 616 5.8 T 740 8.9 Q 814 4.8, 882 8.5 T 996 6.4',
    ghost:
      'M 11 11.9 C 94 15.6, 178 18.3, 268 12.4 C 362 9.4, 448 17.9, 548 13.0 C 646 9.8, 744 17.8, 846 12.8 C 908 10.5, 956 16.4, 989 14.2',
    accent: 'M 218 8.4 Q 272 6.0, 326 8.8 M 692 8.2 Q 748 5.5, 812 8.4',
  },
  {
    main: 'M 4 8.0 Q 48 5.8, 102 7.5 T 212 6.4 Q 276 10.0, 338 5.2 T 456 8.3 Q 528 5.4, 602 9.2 T 724 6.0 Q 796 8.8, 868 5.0 T 996 7.7',
    ghost:
      'M 9 15.2 C 82 11.4, 158 17.5, 248 13.6 C 340 10.2, 428 17.0, 526 14.4 C 626 11.2, 724 18.4, 828 14.0 C 896 11.6, 950 17.2, 991 12.6',
    accent: 'M 176 7.2 Q 232 5.4, 288 8.4 M 656 7.4 Q 718 4.8, 780 8.1',
  },
];

const BOTTOM_FRAMES: readonly [EdgeFramePaths, EdgeFramePaths, EdgeFramePaths] = [
  {
    main: 'M 4 14.8 Q 62 17.4, 122 13.6 T 236 16.9 Q 304 12.8, 372 16.2 T 494 13.2 Q 566 17.5, 638 13.8 T 758 16.8 Q 832 12.6, 900 16.1 T 996 15.0',
    ghost:
      'M 10 8.6 C 92 4.8, 174 11.8, 266 7.1 C 362 3.8, 452 11.4, 552 6.4 C 650 3.7, 748 11.2, 850 6.5 C 912 4.4, 958 9.8, 990 8.4',
    accent: 'M 254 16.4 Q 312 18.0, 368 14.7 M 716 16.1 Q 778 17.8, 836 14.3',
  },
  {
    main: 'M 4 15.6 Q 56 12.9, 116 16.6 T 228 13.4 Q 294 17.5, 360 13.9 T 482 16.9 Q 554 12.6, 628 16.3 T 748 13.3 Q 822 17.2, 892 13.8 T 996 15.5',
    ghost:
      'M 11 10.2 C 98 6.4, 182 4.0, 274 9.6 C 368 12.6, 456 4.4, 556 9.2 C 654 12.4, 752 4.6, 854 9.4 C 916 11.6, 960 5.8, 989 7.8',
    accent: 'M 278 13.8 Q 332 16.2, 386 13.4 M 734 13.9 Q 792 16.5, 852 13.6',
  },
  {
    main: 'M 4 14.1 Q 50 16.5, 108 14.4 T 218 15.8 Q 284 12.2, 348 16.8 T 468 13.8 Q 540 16.7, 614 13.0 T 736 16.2 Q 808 13.4, 880 17.0 T 996 14.4',
    ghost:
      'M 9 7.0 C 86 10.8, 164 4.8, 254 8.6 C 348 12.0, 436 5.2, 536 7.8 C 636 11.0, 734 3.9, 838 8.2 C 904 10.6, 954 5.0, 991 9.5',
    accent: 'M 232 15.2 Q 290 17.0, 346 14.0 M 694 15.0 Q 756 17.4, 818 14.2',
  },
];

const LEFT_FRAMES: readonly [EdgeFramePaths, EdgeFramePaths, EdgeFramePaths] = [
  {
    main: 'M 7.0 4 Q 4.5 64, 8.4 132 T 5.1 264 Q 9.5 344, 5.9 422 T 9.1 564 Q 4.4 648, 8.5 728 T 5.4 858 Q 9.2 924, 6.9 996',
    ghost:
      'M 13.8 10 C 17.8 98, 9.8 188, 15.0 288 C 18.5 392, 10.4 494, 15.8 602 C 18.6 708, 10.8 814, 15.4 912 C 17.2 952, 12.6 974, 13.6 990',
    accent: 'M 6.0 212 Q 4.2 280, 7.6 346 M 6.4 676 Q 4.3 744, 7.9 808',
  },
  {
    main: 'M 6.3 4 Q 9.2 72, 5.4 140 T 8.9 274 Q 4.7 354, 8.3 432 T 5.2 576 Q 9.6 660, 5.7 738 T 8.8 866 Q 4.8 932, 6.4 996',
    ghost:
      'M 12.0 11 C 15.8 106, 18.3 200, 12.4 298 C 9.4 402, 17.9 504, 13.0 612 C 9.8 718, 17.8 822, 12.8 918 C 10.8 954, 16.0 976, 14.2 989',
    accent: 'M 8.4 238 Q 6.0 302, 8.8 368 M 8.1 698 Q 5.6 762, 8.4 824',
  },
  {
    main: 'M 7.9 4 Q 5.8 58, 7.6 124 T 6.3 254 Q 9.9 334, 5.2 412 T 8.4 554 Q 5.4 638, 9.2 718 T 6.0 848 Q 8.8 916, 7.6 996',
    ghost:
      'M 15.2 9 C 11.4 92, 17.6 180, 13.6 278 C 10.2 382, 17.0 484, 14.4 590 C 11.2 698, 18.4 804, 14.0 904 C 11.8 946, 17.0 972, 12.6 991',
    accent: 'M 7.2 196 Q 5.4 260, 8.4 326 M 7.4 656 Q 4.9 722, 8.1 786',
  },
];

const RIGHT_FRAMES: readonly [EdgeFramePaths, EdgeFramePaths, EdgeFramePaths] = [
  {
    main: 'M 15.0 4 Q 17.5 68, 13.6 138 T 16.9 272 Q 12.6 352, 16.1 432 T 13.0 574 Q 17.6 656, 13.5 736 T 16.7 864 Q 12.8 928, 15.1 996',
    ghost:
      'M 8.4 10 C 4.4 102, 12.0 194, 7.0 294 C 3.6 398, 11.6 500, 6.2 608 C 3.5 714, 11.2 818, 6.6 916 C 4.8 954, 9.6 976, 8.5 990',
    accent: 'M 16.1 244 Q 17.9 312, 14.5 376 M 15.8 704 Q 17.8 770, 14.2 834',
  },
  {
    main: 'M 15.7 4 Q 12.8 74, 16.6 144 T 13.2 280 Q 17.4 360, 13.8 438 T 16.8 582 Q 12.5 664, 16.3 742 T 13.3 870 Q 17.2 934, 15.6 996',
    ghost:
      'M 10.1 11 C 6.3 108, 3.8 202, 9.7 302 C 12.7 406, 4.2 508, 9.1 616 C 12.3 722, 4.3 826, 9.3 922 C 11.3 956, 6.0 978, 7.8 989',
    accent: 'M 13.7 268 Q 16.1 334, 13.3 398 M 14.0 726 Q 16.5 788, 13.7 848',
  },
  {
    main: 'M 14.2 4 Q 16.4 62, 14.4 128 T 15.8 260 Q 12.1 340, 16.8 418 T 13.7 560 Q 16.7 644, 12.9 724 T 16.1 854 Q 13.3 920, 14.4 996',
    ghost:
      'M 6.9 9 C 10.7 96, 4.5 184, 8.5 284 C 11.9 388, 5.1 490, 7.7 596 C 10.9 704, 3.7 810, 8.1 910 C 10.3 950, 5.1 974, 9.5 991',
    accent: 'M 14.9 224 Q 16.7 288, 13.7 352 M 14.7 682 Q 17.2 748, 14.0 810',
  },
];

interface CornerFramePaths {
  cross: string;
  hatches: string;
}

const CORNER_FRAMES: Record<
  'tl' | 'tr' | 'br' | 'bl',
  readonly [CornerFramePaths, CornerFramePaths, CornerFramePaths]
> = {
  tl: [
    {
      cross: 'M 1.6 7.3 Q 6.4 6.5, 13.2 7.4 M 7.1 1.4 Q 6.5 6.8, 7.4 13.6',
      hatches: 'M 8.6 15.2 L 15.4 8.2 M 9.2 19.6 L 19.4 9.0 M 14.0 19.2 L 19.2 13.8',
    },
    {
      cross: 'M 2.1 6.4 Q 6.8 7.3, 13.6 6.5 M 6.4 1.9 Q 7.3 6.5, 6.6 13.2',
      hatches: 'M 8.1 14.6 L 14.8 7.9 M 8.8 19.1 L 19.0 8.5 M 13.5 18.8 L 18.8 13.4',
    },
    {
      cross: 'M 1.3 8.0 Q 6.1 6.9, 12.8 7.8 M 7.8 1.2 Q 6.8 7.1, 7.7 14.0',
      hatches: 'M 9.0 15.6 L 15.8 8.7 M 9.6 20.0 L 19.8 9.5 M 14.3 19.5 L 19.5 14.2',
    },
  ],
  tr: [
    {
      cross: 'M 24.4 7.0 Q 19.4 6.4, 12.6 7.5 M 18.9 1.5 Q 19.5 6.9, 18.6 13.5',
      hatches: 'M 17.4 15.0 L 10.6 8.3 M 16.8 19.4 L 6.6 9.1 M 12.2 18.8 L 7.0 13.7',
    },
    {
      cross: 'M 23.9 6.3 Q 19.0 7.2, 12.2 6.5 M 19.6 2.0 Q 18.7 6.7, 19.4 13.1',
      hatches: 'M 17.9 14.5 L 11.2 7.8 M 17.2 18.9 L 7.1 8.6 M 12.7 18.4 L 7.4 13.2',
    },
    {
      cross: 'M 24.7 7.8 Q 19.7 6.8, 13.1 7.9 M 18.2 1.3 Q 19.2 7.2, 18.3 13.9',
      hatches: 'M 17.0 15.5 L 10.2 8.8 M 16.3 19.8 L 6.2 9.6 M 11.8 19.2 L 6.6 14.1',
    },
  ],
  br: [
    {
      cross: 'M 24.5 18.9 Q 19.5 19.5, 12.8 18.5 M 19.0 24.5 Q 19.5 19.1, 18.6 12.4',
      hatches: 'M 17.3 10.8 L 10.7 17.6 M 16.7 6.5 L 6.7 16.9 M 12.0 7.2 L 6.9 12.4',
    },
    {
      cross: 'M 24.0 19.6 Q 19.1 18.7, 12.4 19.5 M 19.6 24.0 Q 18.8 19.3, 19.4 12.8',
      hatches: 'M 17.8 11.4 L 11.3 18.1 M 17.1 7.0 L 7.2 17.4 M 12.5 7.6 L 7.3 12.8',
    },
    {
      cross: 'M 24.8 18.2 Q 19.8 19.2, 13.2 18.1 M 18.3 24.7 Q 19.2 18.8, 18.3 12.0',
      hatches: 'M 16.9 10.4 L 10.3 17.1 M 16.2 6.1 L 6.3 16.4 M 11.6 6.8 L 6.5 12.0',
    },
  ],
  bl: [
    {
      cross: 'M 1.5 18.8 Q 6.5 19.5, 13.3 18.6 M 7.0 24.5 Q 6.5 19.2, 7.4 12.5',
      hatches: 'M 8.7 10.9 L 15.3 17.7 M 9.3 6.6 L 19.3 16.9 M 13.8 7.3 L 19.0 12.4',
    },
    {
      cross: 'M 2.0 19.5 Q 6.9 18.7, 13.7 19.4 M 6.4 24.0 Q 7.2 19.4, 6.6 12.9',
      hatches: 'M 8.2 11.5 L 14.7 18.2 M 8.9 7.1 L 18.8 17.4 M 13.3 7.7 L 18.6 12.8',
    },
    {
      cross: 'M 1.2 18.1 Q 6.2 19.1, 12.9 18.2 M 7.7 24.7 Q 6.8 18.9, 7.7 12.1',
      hatches: 'M 9.1 10.5 L 15.7 17.2 M 9.8 6.2 L 19.7 16.5 M 14.2 6.9 L 19.4 12.0',
    },
  ],
};

const FRAME_CLASSES = ['notebook-boil-f1', 'notebook-boil-f2', 'notebook-boil-f3'] as const;

/**
 * Moldura animada de caderno feita à mão livre em 3 quadros de line-boil:
 * - Mantém toda a imperfeição orgânica de nanquim + rabisco duplo solto + cantos assimétricos
 * - Usa 4 arestas independentes em faixa fixa de 22px (nunca estica em páginas altas nem invade as abas)
 */
export function NotebookFrame({ animated = true }: NotebookFrameProps) {
  const frameIndices = animated ? ([0, 1, 2] as const) : ([0] as const);

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-3 z-0 hidden overflow-visible sm:block md:inset-3.5"
    >
      {/* Aresta superior — faixa fixa de 22px */}
      <svg
        viewBox="0 0 1000 22"
        preserveAspectRatio="none"
        className="absolute top-0 right-0 left-0 h-[22px] w-full overflow-visible"
      >
        {frameIndices.map((idx) => (
          <EdgeGroup
            key={idx}
            paths={TOP_FRAMES[idx]}
            className={animated ? FRAME_CLASSES[idx] : undefined}
          />
        ))}
      </svg>

      {/* Aresta inferior — faixa fixa de 22px */}
      <svg
        viewBox="0 0 1000 22"
        preserveAspectRatio="none"
        className="absolute right-0 bottom-0 left-0 h-[22px] w-full overflow-visible"
      >
        {frameIndices.map((idx) => (
          <EdgeGroup
            key={idx}
            paths={BOTTOM_FRAMES[idx]}
            className={animated ? FRAME_CLASSES[idx] : undefined}
          />
        ))}
      </svg>

      {/* Aresta esquerda — faixa fixa de 22px */}
      <svg
        viewBox="0 0 22 1000"
        preserveAspectRatio="none"
        className="absolute top-0 bottom-0 left-0 h-full w-[22px] overflow-visible"
      >
        {frameIndices.map((idx) => (
          <EdgeGroup
            key={idx}
            paths={LEFT_FRAMES[idx]}
            className={animated ? FRAME_CLASSES[idx] : undefined}
          />
        ))}
      </svg>

      {/* Aresta direita — faixa fixa de 22px */}
      <svg
        viewBox="0 0 22 1000"
        preserveAspectRatio="none"
        className="absolute top-0 right-0 bottom-0 h-full w-[22px] overflow-visible"
      >
        {frameIndices.map((idx) => (
          <EdgeGroup
            key={idx}
            paths={RIGHT_FRAMES[idx]}
            className={animated ? FRAME_CLASSES[idx] : undefined}
          />
        ))}
      </svg>

      {/* 4 cantos desenhados individualmente em escala fixa (26x26px) */}
      <SketchCorner
        corner="tl"
        animated={animated}
        className="top-0 left-0"
      />
      <SketchCorner
        corner="tr"
        animated={animated}
        className="top-0 right-0"
      />
      <SketchCorner
        corner="br"
        animated={animated}
        className="right-0 bottom-0"
      />
      <SketchCorner
        corner="bl"
        animated={animated}
        className="bottom-0 left-0"
      />
    </div>
  );
}

function EdgeGroup({
  paths,
  className,
}: {
  paths: EdgeFramePaths;
  className?: string;
}) {
  return (
    <g className={className} fill="none" strokeLinecap="round" strokeLinejoin="round">
      {/* Traço principal em nanquim com tremor orgânico de mão livre */}
      <path
        d={paths.main}
        stroke="var(--page-ink)"
        strokeWidth="2.15"
        vectorEffect="non-scaling-stroke"
        opacity="0.86"
      />
      {/* Contra-traço solto em grafite/caneta que passeia imperfeitamente sem sair da margem segura */}
      <path
        d={paths.ghost}
        stroke="var(--page-ink-soft)"
        strokeWidth="1.05"
        vectorEffect="non-scaling-stroke"
        opacity="0.4"
      />
      {/* Pequenos reforços de pressão de caneta ao longo da borda */}
      <path
        d={paths.accent}
        stroke="var(--page-ink)"
        strokeWidth="1.2"
        vectorEffect="non-scaling-stroke"
        opacity="0.46"
      />
    </g>
  );
}

function SketchCorner({
  corner,
  animated,
  className,
}: {
  corner: 'tl' | 'tr' | 'br' | 'bl';
  animated: boolean;
  className: string;
}) {
  const frames = CORNER_FRAMES[corner];
  const frameIndices = animated ? ([0, 1, 2] as const) : ([0] as const);

  return (
    <svg
      viewBox="0 0 26 26"
      aria-hidden="true"
      className={`absolute h-[26px] w-[26px] overflow-visible ${className}`}
      fill="none"
    >
      {frameIndices.map((idx) => (
        <g
          key={idx}
          className={animated ? FRAME_CLASSES[idx] : undefined}
          strokeLinecap="round"
        >
          {/* Ultrapasses de caneta no encontro dos traços */}
          <path
            d={frames[idx].cross}
            stroke="var(--page-ink)"
            strokeWidth="1.45"
            opacity="0.62"
          />
          {/* Hachura diagonal solta feita à mão no vértice */}
          <path
            d={frames[idx].hatches}
            stroke="var(--page-ink-soft)"
            strokeWidth="1.0"
            opacity="0.34"
          />
        </g>
      ))}
    </svg>
  );
}
