import { type PointerEvent, useRef, useState } from 'react';
import { Eraser, Undo2 } from 'lucide-react';
import type { SignatureStroke } from '../lib/portfolioData';

export const SIGNATURE_WIDTH = 360;
export const SIGNATURE_HEIGHT = 110;
const MAX_STROKES = 24;
const MAX_POINTS_PER_STROKE = 120;
const MAX_TOTAL_POINTS = 900;
const MAX_LIVE_RAW_POINTS = 640;
const MIN_CAPTURE_DISTANCE = 1.1;

type Point2D = [number, number];

function roundCoord(value: number, max: number): number {
  return Math.round(Math.max(0, Math.min(max, value)) * 10) / 10;
}

function roundTenth(value: number): number {
  return Math.round(value * 10) / 10;
}

function dist2D(a: Point2D, b: Point2D): number {
  return Math.hypot(b[0] - a[0], b[1] - a[1]);
}

/**
 * Remove pontos consecutivos praticamente idênticos para evitar divisões
 * degeneradas ou quinas artificiais nas tangentes da spline.
 */
function deduplicateAdjacentPoints(
  points: SignatureStroke,
  minDist = 0.25,
): SignatureStroke {
  if (points.length <= 2) return points;
  const out: SignatureStroke = [points[0]];
  for (let i = 1; i < points.length - 1; i += 1) {
    if (dist2D(out[out.length - 1], points[i]) >= minDist) {
      out.push(points[i]);
    }
  }
  const last = points[points.length - 1];
  if (dist2D(out[out.length - 1], last) >= 0.05 || out.length === 1) {
    out.push(last);
  }
  return out;
}

/**
 * Passada leve de suavização gaussiana [0.25, 0.5, 0.25] preservando
 * exatamente os pontos inicial e final do traço (sem encolher a assinatura).
 */
function smoothStrokePoints(
  points: SignatureStroke,
  iterations = 1,
): SignatureStroke {
  if (points.length < 3) return points;
  let current = points;
  for (let pass = 0; pass < iterations; pass += 1) {
    const next: SignatureStroke = [current[0]];
    for (let i = 1; i < current.length - 1; i += 1) {
      const prev = current[i - 1];
      const curr = current[i];
      const after = current[i + 1];
      const x = roundCoord(
        prev[0] * 0.25 + curr[0] * 0.5 + after[0] * 0.25,
        SIGNATURE_WIDTH,
      );
      const y = roundCoord(
        prev[1] * 0.25 + curr[1] * 0.5 + after[1] * 0.25,
        SIGNATURE_HEIGHT,
      );
      next.push([x, y]);
    }
    next.push(current[current.length - 1]);
    current = next;
  }
  return current;
}

function perpendicularDistance(
  point: Point2D,
  lineStart: Point2D,
  lineEnd: Point2D,
): number {
  const dx = lineEnd[0] - lineStart[0];
  const dy = lineEnd[1] - lineStart[1];
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-8) return dist2D(point, lineStart);
  const t = Math.max(
    0,
    Math.min(
      1,
      ((point[0] - lineStart[0]) * dx + (point[1] - lineStart[1]) * dy) / lenSq,
    ),
  );
  const projX = lineStart[0] + t * dx;
  const projY = lineStart[1] + t * dy;
  return Math.hypot(point[0] - projX, point[1] - projY);
}

/**
 * Simplificação Ramer–Douglas–Peucker (RDP): remove pontos redundantes sem
 * perder curvas ou laços da assinatura, mantendo o vetor compacto e limpo.
 */
function simplifyStrokeRDP(
  points: SignatureStroke,
  epsilon: number,
): SignatureStroke {
  if (points.length <= 2) return points;

  const keep = new Uint8Array(points.length);
  keep[0] = 1;
  keep[points.length - 1] = 1;

  const stack: Array<[number, number]> = [[0, points.length - 1]];
  while (stack.length > 0) {
    const range = stack.pop();
    if (!range) break;
    const [start, end] = range;
    if (end - start <= 1) continue;

    let maxDist = 0;
    let maxIdx = start;
    const startPt = points[start];
    const endPt = points[end];

    for (let i = start + 1; i < end; i += 1) {
      const d = perpendicularDistance(points[i], startPt, endPt);
      if (d > maxDist) {
        maxDist = d;
        maxIdx = i;
      }
    }

    if (maxDist > epsilon) {
      keep[maxIdx] = 1;
      stack.push([start, maxIdx], [maxIdx, end]);
    }
  }

  const result: SignatureStroke = [];
  for (let i = 0; i < points.length; i += 1) {
    if (keep[i]) result.push(points[i]);
  }
  return result;
}

/**
 * Finaliza um traço capturado: aplica suavização leve + RDP adaptativo para
 * caber dentro do limite do servidor preservando todas as curvas importantes.
 */
function finalizeStrokeForStorage(
  rawPoints: SignatureStroke,
  maxAllowedPoints: number,
): SignatureStroke {
  const cleaned = deduplicateAdjacentPoints(rawPoints, 0.35);
  if (cleaned.length <= 2) return cleaned;

  const smoothed = smoothStrokePoints(cleaned, 1);
  const targetMax = Math.max(2, Math.min(MAX_POINTS_PER_STROKE, maxAllowedPoints));

  let epsilon = 0.4;
  let simplified = simplifyStrokeRDP(smoothed, epsilon);
  while (simplified.length > targetMax && epsilon < 6) {
    epsilon *= 1.35;
    simplified = simplifyStrokeRDP(smoothed, epsilon);
  }

  if (simplified.length > targetMax) {
    // Reamostragem uniforme de segurança mantendo início e fim exatos
    const resampled: SignatureStroke = [];
    const lastIdx = simplified.length - 1;
    for (let i = 0; i < targetMax; i += 1) {
      const idx = Math.round((i / (targetMax - 1)) * lastIdx);
      resampled.push(simplified[idx]);
    }
    return resampled;
  }

  return simplified;
}

/**
 * Converte uma sequência de coordenadas numéricas [x, y] em caminho SVG suave
 * usando spline Catmull–Rom centrípeta (α = 0.5) convertida para curvas
 * cúbicas de Bézier (C). Garante continuidade C¹, sem pontas serrilhadas,
 * sem laços artificiais (overshoot) e sem cortes abruptos em traços rápidos.
 */
function strokeToSmoothPath(rawPoints: SignatureStroke): string {
  const points = deduplicateAdjacentPoints(rawPoints, 0.2);
  if (points.length < 2) return '';
  if (points.length === 2) {
    const [p0, p1] = points;
    return `M ${roundTenth(p0[0])} ${roundTenth(p0[1])} L ${roundTenth(p1[0])} ${roundTenth(p1[1])}`;
  }

  const n = points.length;
  let d = `M ${roundTenth(points[0][0])} ${roundTenth(points[0][1])}`;

  for (let i = 0; i < n - 1; i += 1) {
    const p1 = points[i];
    const p2 = points[i + 1];
    // Pontos fantasmas refletidos nas extremidades mantêm tangente natural na entrada e saída
    const p0: Point2D =
      i === 0 ? [2 * p1[0] - p2[0], 2 * p1[1] - p2[1]] : points[i - 1];
    const p3: Point2D =
      i + 2 < n ? points[i + 2] : [2 * p2[0] - p1[0], 2 * p2[1] - p1[1]];

    // Parametrização centrípeta (α = 0.5): d_k = ||P_k - P_{k-1}||^0.5
    const segLen1 = dist2D(p0, p1);
    const segLen2 = dist2D(p1, p2);
    const segLen3 = dist2D(p2, p3);
    const d1 = Math.sqrt(Math.max(segLen1, 1e-4));
    const d2 = Math.sqrt(Math.max(segLen2, 1e-4));
    const d3 = Math.sqrt(Math.max(segLen3, 1e-4));

    const denom1 = 3 * (d1 + d2);
    const denom2 = 3 * (d2 + d3);

    let t1x = ((d2 * d2) / d1) * (p1[0] - p0[0]) + d1 * (p2[0] - p1[0]);
    let t1y = ((d2 * d2) / d1) * (p1[1] - p0[1]) + d1 * (p2[1] - p1[1]);
    t1x /= denom1;
    t1y /= denom1;

    let t2x = d3 * (p2[0] - p1[0]) + ((d2 * d2) / d3) * (p3[0] - p2[0]);
    let t2y = d3 * (p2[1] - p1[1]) + ((d2 * d2) / d3) * (p3[1] - p2[1]);
    t2x /= denom2;
    t2y /= denom2;

    // Limita o comprimento do vetor de controle para impedir qualquer "barriga" em quinas bruscas
    const maxHandle = segLen2 * 0.48;
    const h1Len = Math.hypot(t1x, t1y);
    if (h1Len > maxHandle && h1Len > 1e-6) {
      const k = maxHandle / h1Len;
      t1x *= k;
      t1y *= k;
    }
    const h2Len = Math.hypot(t2x, t2y);
    if (h2Len > maxHandle && h2Len > 1e-6) {
      const k = maxHandle / h2Len;
      t2x *= k;
      t2y *= k;
    }

    const c1x = roundTenth(p1[0] + t1x);
    const c1y = roundTenth(p1[1] + t1y);
    const c2x = roundTenth(p2[0] - t2x);
    const c2y = roundTenth(p2[1] - t2y);
    const endX = roundTenth(p2[0]);
    const endY = roundTenth(p2[1]);

    d += ` C ${c1x} ${c1y}, ${c2x} ${c2y}, ${endX} ${endY}`;
  }

  return d;
}

function countTotalPoints(strokes: SignatureStroke[]): number {
  let total = 0;
  for (const s of strokes) total += s.length;
  return total;
}

/**
 * Converte clientX/clientY para o sistema de coordenadas real do viewBox do SVG
 * usando a matriz inversa (getScreenCTM), evitando qualquer deslocamento ou
 * distorção causada por proporção, zoom ou transformações CSS.
 */
function clientToSvgPoint(
  svg: SVGSVGElement,
  clientX: number,
  clientY: number,
): Point2D | null {
  const ctm = svg.getScreenCTM();
  if (ctm) {
    const pt = svg.createSVGPoint();
    pt.x = clientX;
    pt.y = clientY;
    const local = pt.matrixTransform(ctm.inverse());
    if (Number.isFinite(local.x) && Number.isFinite(local.y)) {
      return [
        roundCoord(local.x, SIGNATURE_WIDTH),
        roundCoord(local.y, SIGNATURE_HEIGHT),
      ];
    }
  }

  // Fallback respeitando preserveAspectRatio="xMidYMid meet"
  const rect = svg.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return null;
  const scale = Math.min(
    rect.width / SIGNATURE_WIDTH,
    rect.height / SIGNATURE_HEIGHT,
  );
  const renderedWidth = SIGNATURE_WIDTH * scale;
  const renderedHeight = SIGNATURE_HEIGHT * scale;
  const offsetX = (rect.width - renderedWidth) / 2;
  const offsetY = (rect.height - renderedHeight) / 2;

  const x = (clientX - rect.left - offsetX) / scale;
  const y = (clientY - rect.top - offsetY) / scale;
  return [roundCoord(x, SIGNATURE_WIDTH), roundCoord(y, SIGNATURE_HEIGHT)];
}

interface SignatureSvgProps {
  strokes: SignatureStroke[];
  className?: string;
  strokeWidth?: number;
  strokeColor?: string;
  label?: string;
}

/**
 * Renderiza uma assinatura vetorial salva com a cor da tinta do tema ativo.
 */
export function SignatureSvg({
  strokes,
  className = 'h-12 w-full',
  strokeWidth = 2.2,
  strokeColor = 'var(--page-ink)',
  label = 'Assinatura à mão',
}: SignatureSvgProps) {
  if (!strokes || strokes.length === 0) return null;

  return (
    <svg
      viewBox={`0 0 ${SIGNATURE_WIDTH} ${SIGNATURE_HEIGHT}`}
      role="img"
      aria-label={label}
      preserveAspectRatio="xMidYMid meet"
      shapeRendering="geometricPrecision"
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
            stroke={strokeColor}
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
  strokeColor?: string;
  heading?: string;
  placeholder?: string;
}

/**
 * Tirinha de papel tátil para visitantes rabiscarem uma assinatura ou pequeno
 * desenho à mão livre (mouse, trackpad ou dedo), salvo apenas como números.
 */
export function SignaturePad({
  strokes,
  onChange,
  disabled = false,
  strokeColor = 'var(--page-ink)',
  heading = 'Assinatura ou rabisco à mão (opcional)',
  placeholder = 'rabisque ou assine aqui com o mouse ou dedo',
}: SignaturePadProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [activeStroke, setActiveStroke] = useState<SignatureStroke | null>(null);
  const activeStrokeRef = useRef<SignatureStroke | null>(null);
  const filteredCursorRef = useRef<Point2D | null>(null);
  const activePointerIdRef = useRef<number | null>(null);

  const totalSavedPoints = countTotalPoints(strokes);
  const remainingPointBudget = Math.max(0, MAX_TOTAL_POINTS - totalSavedPoints);
  const limitReached =
    strokes.length >= MAX_STROKES || remainingPointBudget < 2;

  /**
   * Estabilização em tempo real (EMA adaptativo à velocidade):
   * - Em movimentos lentos, filtra o micro-tremor de mouse/dedo (α ≈ 0.45).
   * - Em rabiscos rápidos, acompanha de perto o ponteiro sem atraso (α ≈ 0.82).
   */
  const pushStabilizedSample = (
    rawPoint: Point2D,
    current: SignatureStroke,
  ): SignatureStroke => {
    if (current.length >= MAX_LIVE_RAW_POINTS) {
      return current;
    }

    const prevFiltered = filteredCursorRef.current;
    if (!prevFiltered || current.length === 0) {
      filteredCursorRef.current = rawPoint;
      return [rawPoint];
    }

    const rawDelta = dist2D(prevFiltered, rawPoint);
    if (rawDelta < 0.35) {
      return current;
    }

    const speedFactor = Math.min(1, rawDelta / 12);
    const alpha = 0.45 + speedFactor * 0.37;
    const stabilized: Point2D = [
      roundCoord(
        prevFiltered[0] + (rawPoint[0] - prevFiltered[0]) * alpha,
        SIGNATURE_WIDTH,
      ),
      roundCoord(
        prevFiltered[1] + (rawPoint[1] - prevFiltered[1]) * alpha,
        SIGNATURE_HEIGHT,
      ),
    ];
    filteredCursorRef.current = stabilized;

    const lastRecorded = current[current.length - 1];
    if (dist2D(lastRecorded, stabilized) < MIN_CAPTURE_DISTANCE) {
      return current;
    }

    return [...current, stabilized];
  };

  const handlePointerDown = (event: PointerEvent<SVGSVGElement>) => {
    if (disabled || limitReached) return;
    if (event.button !== 0 && event.pointerType === 'mouse') return;
    if (activePointerIdRef.current !== null) return;

    const svg = svgRef.current;
    if (!svg) return;
    const point = clientToSvgPoint(svg, event.clientX, event.clientY);
    if (!point) return;

    event.preventDefault();
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Alguns navegadores móveis podem recusar capture em toques sintéticos
    }
    activePointerIdRef.current = event.pointerId;
    filteredCursorRef.current = point;
    const nextStroke: SignatureStroke = [point];
    activeStrokeRef.current = nextStroke;
    setActiveStroke(nextStroke);
  };

  const handlePointerMove = (event: PointerEvent<SVGSVGElement>) => {
    if (disabled || activePointerIdRef.current !== event.pointerId) return;
    const svg = svgRef.current;
    if (!svg) return;

    let working = activeStrokeRef.current ?? [];
    const nativeEvt = event.nativeEvent;
    const samples =
      typeof nativeEvt.getCoalescedEvents === 'function'
        ? nativeEvt.getCoalescedEvents()
        : [nativeEvt];
    const eventsToProcess = samples.length > 0 ? samples : [nativeEvt];

    let changed = false;
    for (const sample of eventsToProcess) {
      const point = clientToSvgPoint(svg, sample.clientX, sample.clientY);
      if (!point) continue;
      const updated = pushStabilizedSample(point, working);
      if (updated !== working) {
        working = updated;
        changed = true;
      }
    }

    if (changed) {
      activeStrokeRef.current = working;
      setActiveStroke(working);
    }
  };

  const finishStroke = (event: PointerEvent<SVGSVGElement>) => {
    if (activePointerIdRef.current !== event.pointerId) return;
    activePointerIdRef.current = null;

    const svg = svgRef.current;
    let rawCommitted = activeStrokeRef.current;
    if (
      svg &&
      rawCommitted &&
      rawCommitted.length > 0 &&
      event.type === 'pointerup'
    ) {
      const endPoint = clientToSvgPoint(svg, event.clientX, event.clientY);
      if (endPoint) {
        const last = rawCommitted[rawCommitted.length - 1];
        if (dist2D(last, endPoint) >= 0.4) {
          rawCommitted = [...rawCommitted, endPoint];
        }
      }
    }

    if (
      event.currentTarget.hasPointerCapture &&
      event.currentTarget.hasPointerCapture(event.pointerId)
    ) {
      try {
        event.currentTarget.releasePointerCapture(event.pointerId);
      } catch {
        // Ignora se já foi liberado
      }
    }

    filteredCursorRef.current = null;
    activeStrokeRef.current = null;
    setActiveStroke(null);

    if (rawCommitted && rawCommitted.length >= 2) {
      const finalized = finalizeStrokeForStorage(
        rawCommitted,
        Math.min(MAX_POINTS_PER_STROKE, remainingPointBudget),
      );
      if (finalized.length >= 2) {
        onChange([...strokes, finalized]);
      }
    } else if (rawCommitted && rawCommitted.length === 1) {
      // Permite um pontinho intencional (ex.: pingo no "i" ou olhinho de rabisco)
      const [px, py] = rawCommitted[0];
      const dotEnd: Point2D = [
        Math.min(SIGNATURE_WIDTH, Math.round((px + 0.8) * 10) / 10),
        py,
      ];
      onChange([...strokes, [rawCommitted[0], dotEnd]]);
    }
  };

  const hasAnyStroke = strokes.length > 0 || Boolean(activeStroke);

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between gap-2 text-xs text-[var(--page-ink-soft)]">
        <span>{heading}</span>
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
          className="pointer-events-none absolute right-4 bottom-[22%] left-4 border-b border-dotted border-[var(--page-ink)]/20"
        />

        {!hasAnyStroke && (
          <span
            aria-hidden="true"
            className="font-sketch pointer-events-none absolute inset-0 flex items-center justify-center px-3 text-center text-sm text-[var(--page-ink-soft)] opacity-50 select-none"
          >
            {placeholder}
          </span>
        )}

        <svg
          ref={svgRef}
          viewBox={`0 0 ${SIGNATURE_WIDTH} ${SIGNATURE_HEIGHT}`}
          preserveAspectRatio="xMidYMid meet"
          shapeRendering="geometricPrecision"
          role="application"
          aria-label="Área para desenhar assinatura à mão"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={finishStroke}
          onPointerCancel={finishStroke}
          onLostPointerCapture={finishStroke}
          className={`block aspect-[360/110] w-full touch-none select-none ${
            disabled || limitReached ? 'cursor-not-allowed' : 'cursor-crosshair'
          }`}
          fill="none"
        >
          {strokes.map((stroke, idx) => (
            <path
              key={idx}
              d={strokeToSmoothPath(stroke)}
              stroke={strokeColor}
              strokeWidth={2.2}
              strokeLinecap="round"
              strokeLinejoin="round"
              vectorEffect="non-scaling-stroke"
            />
          ))}
          {activeStroke && activeStroke.length === 1 && (
            <circle
              cx={activeStroke[0][0]}
              cy={activeStroke[0][1]}
              r={1.1}
              fill={strokeColor}
            />
          )}
          {activeStroke && activeStroke.length >= 2 && (
            <path
              d={strokeToSmoothPath(activeStroke)}
              stroke={strokeColor}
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
