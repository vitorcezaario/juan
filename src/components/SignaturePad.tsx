import { type PointerEvent, useRef, useState } from 'react';
import { Eraser, Undo2 } from 'lucide-react';
import type { SignatureStroke } from '../lib/portfolioData';

export const SIGNATURE_WIDTH = 360;
export const SIGNATURE_HEIGHT = 110;
const MAX_STROKES = 24;
const MAX_POINTS_PER_STROKE = 120;
const MAX_TOTAL_POINTS = 900;
const MIN_POINT_DISTANCE = 2.4;

/**
 * Converte uma sequência de coordenadas numéricas [x, y] em caminho SVG suave
 * usando curvas quadráticas pelos pontos médios (efeito de caneta nanquim).
 */
function strokeToSmoothPath(points: SignatureStroke): string {
  if (points.length < 2) return '';
  if (points.length === 2) {
    const [p0, p1] = points;
    return `M ${p0[0]} ${p0[1]} L ${p1[0]} ${p1[1]}`;
  }

  let d = `M ${points[0][0]} ${points[0][1]}`;
  for (let i = 1; i < points.length - 1; i += 1) {
    const curr = points[i];
    const next = points[i + 1];
    const midX = Math.round(((curr[0] + next[0]) / 2) * 10) / 10;
    const midY = Math.round(((curr[1] + next[1]) / 2) * 10) / 10;
    d += ` Q ${curr[0]} ${curr[1]} ${midX} ${midY}`;
  }
  const last = points[points.length - 1];
  d += ` L ${last[0]} ${last[1]}`;
  return d;
}

function countTotalPoints(strokes: SignatureStroke[]): number {
  let total = 0;
  for (const s of strokes) total += s.length;
  return total;
}

interface SignatureSvgProps {
  strokes: SignatureStroke[];
  className?: string;
  strokeWidth?: number;
  label?: string;
}

/**
 * Renderiza uma assinatura vetorial salva com a cor da tinta do tema ativo.
 */
export function SignatureSvg({
  strokes,
  className = 'h-12 w-full',
  strokeWidth = 2.2,
  label = 'Assinatura à mão',
}: SignatureSvgProps) {
  if (!strokes || strokes.length === 0) return null;

  return (
    <svg
      viewBox={`0 0 ${SIGNATURE_WIDTH} ${SIGNATURE_HEIGHT}`}
      role="img"
      aria-label={label}
      preserveAspectRatio="xMidYMid meet"
      className={className}
      fill="none"
    >
      {strokes.map((stroke, idx) => {
        const d = strokeToSmoothPath(stroke);
        if (!d) return null;
        return (
          <path
            key={idx}
            d={d}
            stroke="var(--page-ink)"
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
          />
        );
      })}
    </svg>
  );
}

interface SignaturePadProps {
  strokes: SignatureStroke[];
  onChange: (next: SignatureStroke[]) => void;
  disabled?: boolean;
}

/**
 * Tirinha de papel tátil para visitantes rabiscarem uma assinatura ou pequeno
 * desenho à mão livre (mouse, trackpad ou dedo), salvo apenas como números.
 */
export function SignaturePad({
  strokes,
  onChange,
  disabled = false,
}: SignaturePadProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [activeStroke, setActiveStroke] = useState<SignatureStroke | null>(null);
  const activeStrokeRef = useRef<SignatureStroke | null>(null);
  const isDrawingRef = useRef(false);

  const totalSavedPoints = countTotalPoints(strokes);
  const limitReached =
    strokes.length >= MAX_STROKES || totalSavedPoints >= MAX_TOTAL_POINTS;

  const getLogicalPoint = (
    event: PointerEvent<SVGSVGElement>,
  ): [number, number] | null => {
    const svg = svgRef.current;
    if (!svg) return null;
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const x = ((event.clientX - rect.left) / rect.width) * SIGNATURE_WIDTH;
    const y = ((event.clientY - rect.top) / rect.height) * SIGNATURE_HEIGHT;
    return [
      Math.round(Math.max(0, Math.min(SIGNATURE_WIDTH, x)) * 10) / 10,
      Math.round(Math.max(0, Math.min(SIGNATURE_HEIGHT, y)) * 10) / 10,
    ];
  };

  const handlePointerDown = (event: PointerEvent<SVGSVGElement>) => {
    if (disabled || limitReached) return;
    if (event.button !== 0 && event.pointerType === 'mouse') return;
    const point = getLogicalPoint(event);
    if (!point) return;

    event.currentTarget.setPointerCapture(event.pointerId);
    isDrawingRef.current = true;
    const nextStroke: SignatureStroke = [point];
    activeStrokeRef.current = nextStroke;
    setActiveStroke(nextStroke);
  };

  const handlePointerMove = (event: PointerEvent<SVGSVGElement>) => {
    if (!isDrawingRef.current || disabled) return;
    const point = getLogicalPoint(event);
    if (!point) return;

    const prev = activeStrokeRef.current;
    if (!prev || prev.length === 0) {
      const nextStroke: SignatureStroke = [point];
      activeStrokeRef.current = nextStroke;
      setActiveStroke(nextStroke);
      return;
    }
    if (
      prev.length >= MAX_POINTS_PER_STROKE ||
      totalSavedPoints + prev.length >= MAX_TOTAL_POINTS
    ) {
      return;
    }
    const last = prev[prev.length - 1];
    const dx = point[0] - last[0];
    const dy = point[1] - last[1];
    if (Math.hypot(dx, dy) < MIN_POINT_DISTANCE) {
      return;
    }
    const nextStroke: SignatureStroke = [...prev, point];
    activeStrokeRef.current = nextStroke;
    setActiveStroke(nextStroke);
  };

  const finishStroke = () => {
    if (!isDrawingRef.current) return;
    isDrawingRef.current = false;

    const committed = activeStrokeRef.current;
    activeStrokeRef.current = null;
    setActiveStroke(null);

    if (committed && committed.length >= 2) {
      onChange([...strokes, committed]);
    } else if (committed && committed.length === 1) {
      // Permite um pontinho intencional (ex.: pingo no "i" ou olhinho de rabisco)
      const [px, py] = committed[0];
      const dotEnd: [number, number] = [
        Math.min(SIGNATURE_WIDTH, Math.round((px + 0.8) * 10) / 10),
        py,
      ];
      onChange([...strokes, [committed[0], dotEnd]]);
    }
  };

  const hasAnyStroke = strokes.length > 0 || Boolean(activeStroke);

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between gap-2 text-xs text-[var(--page-ink-soft)]">
        <span>Assinatura ou rabisco à mão (opcional)</span>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={disabled || strokes.length === 0}
            onClick={() => onChange(strokes.slice(0, -1))}
            className="inline-flex min-h-[28px] cursor-pointer items-center gap-1 border border-[var(--page-ink)]/25 px-2 py-0.5 text-[11px] whitespace-nowrap text-[var(--page-ink)] transition-colors hover:border-[var(--page-ink)] hover:bg-[var(--page-hover-tint)] disabled:cursor-not-allowed disabled:opacity-35"
          >
            <Undo2 className="h-3 w-3" aria-hidden="true" />
            <span>Desfazer</span>
          </button>
          <button
            type="button"
            disabled={disabled || strokes.length === 0}
            onClick={() => onChange([])}
            className="inline-flex min-h-[28px] cursor-pointer items-center gap-1 border border-[var(--page-ink)]/25 px-2 py-0.5 text-[11px] whitespace-nowrap text-[var(--page-ink)] transition-colors hover:border-[var(--page-ink)] hover:bg-[var(--page-hover-tint)] disabled:cursor-not-allowed disabled:opacity-35"
          >
            <Eraser className="h-3 w-3" aria-hidden="true" />
            <span>Limpar</span>
          </button>
        </div>
      </div>

      <div className="relative overflow-hidden border border-dashed border-[var(--page-ink)]/40 bg-[var(--page-surface)]">
        {/* Linha de base sutil para guiar a assinatura */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute right-4 bottom-5 left-4 border-b border-dotted border-[var(--page-ink)]/20"
        />

        {!hasAnyStroke && (
          <span
            aria-hidden="true"
            className="font-sketch pointer-events-none absolute inset-0 flex items-center justify-center text-sm text-[var(--page-ink-soft)] opacity-50 select-none"
          >
            rabisque ou assine aqui com o mouse ou dedo
          </span>
        )}

        <svg
          ref={svgRef}
          viewBox={`0 0 ${SIGNATURE_WIDTH} ${SIGNATURE_HEIGHT}`}
          role="application"
          aria-label="Área para desenhar assinatura à mão"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={finishStroke}
          onPointerCancel={finishStroke}
          className={`block h-[106px] w-full touch-none select-none ${
            disabled || limitReached ? 'cursor-not-allowed' : 'cursor-crosshair'
          }`}
          fill="none"
        >
          {strokes.map((stroke, idx) => (
            <path
              key={idx}
              d={strokeToSmoothPath(stroke)}
              stroke="var(--page-ink)"
              strokeWidth={2.2}
              strokeLinecap="round"
              strokeLinejoin="round"
              vectorEffect="non-scaling-stroke"
            />
          ))}
          {activeStroke && activeStroke.length >= 2 && (
            <path
              d={strokeToSmoothPath(activeStroke)}
              stroke="var(--page-accent)"
              strokeWidth={2.2}
              strokeLinecap="round"
              strokeLinejoin="round"
              vectorEffect="non-scaling-stroke"
            />
          )}
        </svg>
      </div>

      {limitReached && (
        <p className="text-[11px] text-[var(--page-ink-soft)]">
          Limite de traços da assinatura atingido — use Desfazer ou Limpar se quiser refazer.
        </p>
      )}
    </div>
  );
}
