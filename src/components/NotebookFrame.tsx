interface NotebookFrameProps {
  animated?: boolean;
}

/**
 * Moldura de folha de caderno desenhada à mão com 4 arestas independentes em escala fixa:
 * evita que páginas altas (/fotos, /recomendacoes) estiquem o traço superior para cima das abas,
 * mantendo margem uniforme de 14px + 10px de traço em todas as telas (tablet/desktop).
 */
export function NotebookFrame({ animated = true }: NotebookFrameProps) {
  const liveClass = animated ? 'notebook-frame-live' : '';
  const liveAltClass = animated ? 'notebook-frame-live-alt' : '';

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-3.5 z-0 hidden overflow-visible sm:block"
    >
      {/* Aresta superior — altura fixa de 10px para nunca invadir o cabeçalho */}
      <svg
        viewBox="0 0 1000 10"
        preserveAspectRatio="none"
        className="absolute top-0 right-0 left-0 h-[10px] w-full overflow-visible"
      >
        <path
          d="M 1 3.4 C 165 2.0, 345 4.4, 520 2.7 C 690 1.9, 855 4.1, 999 3.0"
          fill="none"
          stroke="var(--page-ink)"
          strokeWidth="2.1"
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
          opacity="0.82"
          className={liveClass}
        />
        <path
          d="M 8 6.8 C 195 5.6, 410 7.6, 635 6.0 C 795 5.4, 915 7.1, 992 6.4"
          fill="none"
          stroke="var(--page-ink-soft)"
          strokeWidth="1.05"
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
          opacity="0.32"
          className={liveAltClass}
        />
      </svg>

      {/* Aresta inferior — altura fixa de 10px */}
      <svg
        viewBox="0 0 1000 10"
        preserveAspectRatio="none"
        className="absolute right-0 bottom-0 left-0 h-[10px] w-full overflow-visible"
      >
        <path
          d="M 1 6.7 C 190 7.9, 395 5.6, 610 7.4 C 785 8.0, 910 6.1, 999 7.0"
          fill="none"
          stroke="var(--page-ink)"
          strokeWidth="2.1"
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
          opacity="0.82"
          className={liveAltClass}
        />
        <path
          d="M 9 3.4 C 225 4.4, 465 2.5, 705 4.1 C 845 4.6, 935 3.1, 992 3.7"
          fill="none"
          stroke="var(--page-ink-soft)"
          strokeWidth="1.05"
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
          opacity="0.32"
          className={liveClass}
        />
      </svg>

      {/* Aresta esquerda — largura fixa de 10px */}
      <svg
        viewBox="0 0 10 1000"
        preserveAspectRatio="none"
        className="absolute top-0 bottom-0 left-0 h-full w-[10px] overflow-visible"
      >
        <path
          d="M 3.3 1 C 2.1 190, 4.3 410, 2.7 630 C 2.0 795, 4.0 915, 3.1 999"
          fill="none"
          stroke="var(--page-ink)"
          strokeWidth="2.1"
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
          opacity="0.82"
          className={liveAltClass}
        />
        <path
          d="M 6.7 8 C 5.8 235, 7.5 485, 6.1 735 C 5.6 860, 7.2 945, 6.4 992"
          fill="none"
          stroke="var(--page-ink-soft)"
          strokeWidth="1.05"
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
          opacity="0.32"
          className={liveClass}
        />
      </svg>

      {/* Aresta direita — largura fixa de 10px */}
      <svg
        viewBox="0 0 10 1000"
        preserveAspectRatio="none"
        className="absolute top-0 right-0 bottom-0 h-full w-[10px] overflow-visible"
      >
        <path
          d="M 6.8 1 C 7.9 215, 5.7 455, 7.4 685 C 8.0 825, 6.1 930, 7.0 999"
          fill="none"
          stroke="var(--page-ink)"
          strokeWidth="2.1"
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
          opacity="0.82"
          className={liveClass}
        />
        <path
          d="M 3.4 8 C 4.3 250, 2.5 520, 4.0 760 C 4.5 875, 3.0 950, 3.7 992"
          fill="none"
          stroke="var(--page-ink-soft)"
          strokeWidth="1.05"
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
          opacity="0.32"
          className={liveAltClass}
        />
      </svg>

      {/* Cantos delicados em escala fixa (18x18px) sem esticar em páginas compridas */}
      <CornerHatch className="top-0.5 left-0.5" />
      <CornerHatch className="top-0.5 right-0.5 rotate-90" />
      <CornerHatch className="right-0.5 bottom-0.5 rotate-180" />
      <CornerHatch className="bottom-0.5 left-0.5 -rotate-90" />
    </div>
  );
}

function CornerHatch({ className }: { className: string }) {
  return (
    <svg
      viewBox="0 0 20 20"
      aria-hidden="true"
      className={`absolute h-[18px] w-[18px] overflow-visible opacity-38 ${className}`}
      fill="none"
    >
      {/* Pequenos ultrapasses artesanais de caneta no encontro dos cantos */}
      <path
        d="M -2 2.8 L 5.5 2.4 M 2.8 -2 L 2.5 5.5"
        stroke="var(--page-ink)"
        strokeWidth="1.35"
        strokeLinecap="round"
        opacity="0.72"
      />
      {/* Hachura diagonal curta e contida no canto */}
      <path
        d="M 4 11.5 L 11.5 4 M 4 16 L 16 4"
        stroke="var(--page-ink)"
        strokeWidth="1.05"
        strokeLinecap="round"
        opacity="0.65"
      />
    </svg>
  );
}
