import { type PointerEvent, type ReactNode, useRef, useState } from 'react';
import {
  motion,
  useMotionTemplate,
  useMotionValue,
  useSpring,
} from 'motion/react';
import { useEffectsPreference } from '../contexts/EffectsPreferenceContext';

interface TactilePaperTiltProps {
  children: ReactNode;
  className?: string;
  /** Inclinação máxima em graus (mantida baixa para efeito poético e sutil). */
  maxTilt?: number;
  /** Exibe um reflexo de luz difusa bem discreto sobre a superfície do papel. */
  paperSheen?: boolean;
}

const SPRING_CONFIG = {
  stiffness: 220,
  damping: 24,
  mass: 0.55,
};

/**
 * Paralaxe física sutil para objetos de papel (fotos polaroid, capas de discos,
 * bilhetes assinados e moldura do mural). Usa apenas MotionValues + mola suave
 * (sem re-renders por pixel), respeita `prefers-reduced-motion` e a pausa manual
 * de efeitos no rodapé, e desliga automaticamente em telas de toque.
 */
function isTouchOnlyDevice(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(hover: none), (pointer: coarse)').matches;
}

export function TactilePaperTilt({
  children,
  className = '',
  maxTilt = 3.5,
  paperSheen = true,
}: TactilePaperTiltProps) {
  const { shouldReduceEffects } = useEffectsPreference();
  const [disableTilt] = useState<boolean>(isTouchOnlyDevice);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [isHovering, setIsHovering] = useState(false);

  const rawRotateX = useMotionValue(0);
  const rawRotateY = useMotionValue(0);
  const rawSheenX = useMotionValue(50);
  const rawSheenY = useMotionValue(50);

  const rotateX = useSpring(rawRotateX, SPRING_CONFIG);
  const rotateY = useSpring(rawRotateY, SPRING_CONFIG);
  const sheenX = useSpring(rawSheenX, SPRING_CONFIG);
  const sheenY = useSpring(rawSheenY, SPRING_CONFIG);

  const sheenBackground = useMotionTemplate`radial-gradient(circle at ${sheenX}% ${sheenY}%, rgba(255, 255, 255, 0.24) 0%, rgba(255, 255, 255, 0) 64%)`;

  if (shouldReduceEffects || disableTilt) {
    return <div className={className}>{children}</div>;
  }

  const handlePointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerType !== 'mouse') return;
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const px = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
    const py = Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height));

    // Inclinação física natural: aproximar o cursor de uma borda pressiona levemente o papel
    rawRotateY.set((px - 0.5) * maxTilt * 2);
    rawRotateX.set((0.5 - py) * maxTilt * 2);
    rawSheenX.set(px * 100);
    rawSheenY.set(py * 100);
    if (!isHovering) setIsHovering(true);
  };

  const handlePointerLeave = () => {
    rawRotateX.set(0);
    rawRotateY.set(0);
    rawSheenX.set(50);
    rawSheenY.set(50);
    setIsHovering(false);
  };

  return (
    <div
      ref={containerRef}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      style={{ perspective: 950 }}
      className={className}
    >
      <motion.div
        style={{
          rotateX,
          rotateY,
          transformStyle: 'preserve-3d',
        }}
        className="relative h-full w-full will-change-transform"
      >
        {children}

        {paperSheen && (
          <motion.div
            aria-hidden="true"
            style={{
              background: sheenBackground,
              opacity: isHovering ? 0.34 : 0,
            }}
            className="pointer-events-none absolute inset-0 z-20 transition-opacity duration-200"
          />
        )}
      </motion.div>
    </div>
  );
}
