import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { ZoomIn, ZoomOut } from 'lucide-react';
import { GalleryArtworkImage } from './GalleryArtworkImage';
import {
  SketchArrow,
  SketchDivider,
  SketchPaginationDots,
} from './SketchPrimitives';
import { useEffectsPreference } from '../contexts/EffectsPreferenceContext';
import { usePreloadGalleryImages } from '../lib/artworkManifest';
import type { PhotoRecord } from '../lib/portfolioData';
import { useBodyScrollLock } from '../lib/useBodyScrollLock';

interface PhotoLightboxProps {
  photos: PhotoRecord[];
  selectedIndex: number | null;
  direction: number;
  onClose: () => void;
  onPrev: () => void;
  onNext: () => void;
  onSelectIndex: (index: number) => void;
}

const ZOOM_SCALE = 2.15;

export function PhotoLightbox({
  photos,
  selectedIndex,
  direction,
  onClose,
  onPrev,
  onNext,
  onSelectIndex,
}: PhotoLightboxProps) {
  const prefersReducedMotion = useReducedMotion();
  const { shouldReduceEffects } = useEffectsPreference();
  const reduceMotion = Boolean(prefersReducedMotion || shouldReduceEffects);
  const total = photos.length;
  const safeIndex =
    selectedIndex !== null && selectedIndex >= 0 && selectedIndex < total
      ? selectedIndex
      : null;
  const activePhoto = safeIndex !== null ? photos[safeIndex] : null;
  const isOpen = Boolean(activePhoto && safeIndex !== null);

  useBodyScrollLock(isOpen);

  const [isZoomed, setIsZoomed] = useState(false);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isPanning, setIsPanning] = useState(false);

  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const imageFrameRef = useRef<HTMLDivElement | null>(null);
  const thumbRefs = useRef<Array<HTMLButtonElement | null>>([]);

  // Rastreamento de ponteiro para distinguir clique (zoom ou fechar) de arrasto (pan ou swipe)
  const pointerStateRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originPanX: number;
    originPanY: number;
    startedOnImage: boolean;
    moved: boolean;
  } | null>(null);

  const prevIndex =
    safeIndex !== null && total > 1 ? (safeIndex - 1 + total) % total : null;
  const nextIndex =
    safeIndex !== null && total > 1 ? (safeIndex + 1) % total : null;

  usePreloadGalleryImages([
    prevIndex !== null ? photos[prevIndex]?.imageUrl : undefined,
    nextIndex !== null ? photos[nextIndex]?.imageUrl : undefined,
  ]);

  const resetZoom = useCallback(() => {
    setIsZoomed(false);
    setPan({ x: 0, y: 0 });
    setIsPanning(false);
    pointerStateRef.current = null;
  }, []);

  const toggleZoom = useCallback(() => {
    setIsZoomed((prev) => {
      if (prev) {
        setPan({ x: 0, y: 0 });
        setIsPanning(false);
        return false;
      }
      return true;
    });
  }, []);

  // Reseta zoom e deslocamento sempre que trocar de foto ou fechar
  useEffect(() => {
    resetZoom();
  }, [activePhoto?.id, isOpen, resetZoom]);

  // Move foco para o visor ao abrir e restaura para o card de origem ao fechar
  useEffect(() => {
    if (!isOpen) return;
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    const rafId = window.requestAnimationFrame(() => {
      closeBtnRef.current?.focus({ preventScroll: true });
    });
    return () => {
      window.cancelAnimationFrame(rafId);
      previousFocusRef.current?.focus({ preventScroll: true });
      previousFocusRef.current = null;
    };
  }, [isOpen]);

  // Mantém a miniatura ativa visível na tira de contato
  useEffect(() => {
    if (safeIndex === null) return;
    const activeThumb = thumbRefs.current[safeIndex];
    activeThumb?.scrollIntoView({
      behavior: reduceMotion ? 'auto' : 'smooth',
      inline: 'center',
      block: 'nearest',
    });
  }, [reduceMotion, safeIndex]);

  // Atalhos de teclado: ESC, setas, Home/End, +/-/0 para zoom
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault();
        onPrev();
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        onNext();
      } else if (event.key === 'Home' && total > 1) {
        event.preventDefault();
        onSelectIndex(0);
      } else if (event.key === 'End' && total > 1) {
        event.preventDefault();
        onSelectIndex(total - 1);
      } else if (event.key === '+' || event.key === '=') {
        event.preventDefault();
        setIsZoomed(true);
      } else if (event.key === '-' || event.key === '0') {
        event.preventDefault();
        resetZoom();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose, onNext, onPrev, onSelectIndex, resetZoom, total]);

  const clampPan = useCallback((nextX: number, nextY: number) => {
    const rect = stageRef.current?.getBoundingClientRect();
    const maxX = rect ? rect.width * 0.45 : 320;
    const maxY = rect ? rect.height * 0.45 : 260;
    return {
      x: Math.max(-maxX, Math.min(maxX, nextX)),
      y: Math.max(-maxY, Math.min(maxY, nextY)),
    };
  }, []);

  const handleStagePointerDown = (
    event: React.PointerEvent<HTMLDivElement>,
  ) => {
    if (event.button !== 0) return;
    event.stopPropagation();

    const startedOnImage = Boolean(
      imageFrameRef.current &&
        event.target instanceof Node &&
        imageFrameRef.current.contains(event.target),
    );

    if (isZoomed) {
      event.currentTarget.setPointerCapture(event.pointerId);
      setIsPanning(true);
    }

    pointerStateRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      originPanX: pan.x,
      originPanY: pan.y,
      startedOnImage,
      moved: false,
    };
  };

  const handleStagePointerMove = (
    event: React.PointerEvent<HTMLDivElement>,
  ) => {
    const state = pointerStateRef.current;
    if (!state || state.pointerId !== event.pointerId) return;

    const dx = event.clientX - state.startX;
    const dy = event.clientY - state.startY;
    if (Math.hypot(dx, dy) > 6) {
      state.moved = true;
    }

    if (isZoomed) {
      event.preventDefault();
      setPan(clampPan(state.originPanX + dx, state.originPanY + dy));
    }
  };

  const handleStagePointerUp = (event: React.PointerEvent<HTMLDivElement>) => {
    const state = pointerStateRef.current;
    pointerStateRef.current = null;
    setIsPanning(false);

    if (
      isZoomed &&
      event.currentTarget.hasPointerCapture(event.pointerId)
    ) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }

    if (!state) return;

    // Clique/toque sem arrasto: na foto alterna zoom; fora da foto fecha o visor
    if (!state.moved) {
      if (state.startedOnImage) {
        toggleZoom();
      } else {
        onClose();
      }
      return;
    }

    // Arrasto em 1x: swipe horizontal navega, arrasto para baixo fecha
    if (!isZoomed) {
      const dx = event.clientX - state.startX;
      const dy = event.clientY - state.startY;

      if (Math.abs(dx) > 44 && Math.abs(dx) > Math.abs(dy) * 1.15) {
        if (total > 1) {
          if (dx > 0) {
            onPrev();
          } else {
            onNext();
          }
        }
      } else if (dy > 95 && dy > Math.abs(dx) * 1.4) {
        onClose();
      }
    }
  };

  const handleStagePointerCancel = () => {
    pointerStateRef.current = null;
    setIsPanning(false);
  };

  if (typeof document === 'undefined') {
    return null;
  }

  const counterText =
    safeIndex !== null
      ? `${String(safeIndex + 1).padStart(2, '0')} / ${String(total).padStart(2, '0')}`
      : '';

  const lightboxNode = (
    <AnimatePresence>
      {isOpen && activePhoto && safeIndex !== null && (
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-label={`Visualização ampliada da foto ${safeIndex + 1} de ${total}`}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          onClick={onClose}
          className="fixed inset-0 z-[95] flex flex-col bg-[#0d0c0c]/94 text-[#f4efe6] backdrop-blur-md select-none"
        >
          {/* Barra superior limpa: contador tabular à esquerda, zoom e fechar à direita */}
          <div
            onClick={(event) => event.stopPropagation()}
            className="flex shrink-0 items-center justify-between gap-4 px-4 pt-3 pb-2 sm:px-7 sm:pt-4"
          >
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="font-sketch shrink-0 text-[15px] tracking-[0.06em] text-[#f4efe6]/85 tabular-nums">
                {counterText}
              </span>
              {isZoomed && (
                <>
                  <span aria-hidden="true" className="text-[#f4efe6]/35">
                    ·
                  </span>
                  <span className="font-sketch shrink-0 text-[13px] text-[#f4efe6]/70 tabular-nums">
                    2×
                  </span>
                </>
              )}
            </div>

            <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
              <button
                type="button"
                onClick={toggleZoom}
                aria-label={isZoomed ? 'Ajustar foto à tela' : 'Ampliar foto'}
                aria-pressed={isZoomed}
                className="inline-flex min-h-[44px] min-w-[44px] cursor-pointer items-center justify-center gap-2 rounded-full px-3 text-[#f4efe6]/90 transition-colors duration-150 hover:bg-[#f4efe6]/12 hover:text-[#f4efe6] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f4efe6]"
              >
                {isZoomed ? (
                  <ZoomOut className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
                ) : (
                  <ZoomIn className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
                )}
                <span className="font-sketch hidden text-[14px] whitespace-nowrap sm:inline">
                  {isZoomed ? 'ajustar' : 'ampliar'}
                </span>
              </button>

              <button
                ref={closeBtnRef}
                type="button"
                onClick={onClose}
                aria-label="Fechar visualização ampliada"
                className="group/close inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-full text-[#f4efe6]/90 transition-colors duration-150 hover:bg-[#f4efe6]/12 hover:text-[#f4efe6] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f4efe6]"
              >
                <svg
                  viewBox="0 0 24 24"
                  aria-hidden="true"
                  className="h-5 w-5 transition-transform duration-150 group-hover/close:rotate-6"
                  fill="none"
                >
                  <path
                    d="M 5.5 6.2 L 18.5 18 M 18 5.8 L 5.8 18.2"
                    stroke="currentColor"
                    strokeWidth="2.4"
                    strokeLinecap="round"
                  />
                  <path
                    d="M 6.5 5.4 L 17.6 18.6"
                    stroke="var(--page-accent)"
                    strokeWidth="1.2"
                    strokeLinecap="round"
                    opacity="0.85"
                  />
                </svg>
              </button>
            </div>
          </div>

          {/* Palco central desobstruído com a fotografia em alta resolução */}
          <div className="relative flex min-h-0 flex-1 items-center justify-center px-3 py-1 sm:px-6 sm:py-2">
            {total > 1 && (
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  onPrev();
                }}
                aria-label="Foto anterior"
                className="sketch-boil-hover mr-2 hidden h-12 w-12 shrink-0 cursor-pointer items-center justify-center rounded-full text-[#f4efe6]/85 transition-all duration-150 hover:-translate-x-1 hover:bg-[#f4efe6]/12 hover:text-[#f4efe6] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f4efe6] sm:inline-flex"
              >
                <span className="sketch-boil-target">
                  <SketchArrow direction="left" />
                </span>
              </button>
            )}

            <div
              ref={stageRef}
              onClick={(event) => event.stopPropagation()}
              onPointerDown={handleStagePointerDown}
              onPointerMove={handleStagePointerMove}
              onPointerUp={handleStagePointerUp}
              onPointerCancel={handleStagePointerCancel}
              className={`relative flex h-full w-full max-w-[min(94vw,1220px)] touch-none items-center justify-center overflow-hidden ${
                isZoomed ? (isPanning ? 'cursor-grabbing' : 'cursor-grab') : ''
              }`}
            >
              <AnimatePresence mode="wait" custom={direction}>
                <motion.div
                  key={activePhoto.id}
                  custom={direction}
                  initial={
                    reduceMotion
                      ? { opacity: 0 }
                      : {
                          opacity: 0,
                          x: direction * 14,
                          scale: 0.99,
                          filter:
                            'brightness(1.16) contrast(0.86) sepia(0.28) blur(3px)',
                        }
                  }
                  animate={
                    reduceMotion
                      ? { opacity: 1 }
                      : {
                          opacity: 1,
                          x: 0,
                          scale: 1,
                          filter:
                            'brightness(1) contrast(1) sepia(0) blur(0px)',
                        }
                  }
                  exit={
                    reduceMotion
                      ? { opacity: 0 }
                      : {
                          opacity: 0,
                          x: direction * -14,
                          scale: 0.992,
                          filter: 'brightness(0.92) sepia(0.14) blur(1.5px)',
                        }
                  }
                  transition={
                    reduceMotion
                      ? { duration: 0.14 }
                      : {
                          duration: 0.36,
                          ease: [0.22, 1, 0.36, 1],
                          filter: { duration: 0.44, ease: [0.22, 1, 0.36, 1] },
                        }
                  }
                  className="flex h-full w-full items-center justify-center"
                >
                  <motion.div
                    ref={imageFrameRef}
                    animate={{
                      x: pan.x,
                      y: pan.y,
                      scale: isZoomed ? ZOOM_SCALE : 1,
                    }}
                    transition={
                      isPanning || reduceMotion
                        ? { duration: 0 }
                        : { duration: 0.2, ease: [0.16, 1, 0.3, 1] }
                    }
                    className={`relative flex max-h-full max-w-full items-center justify-center will-change-transform ${
                      isZoomed
                        ? isPanning
                          ? 'cursor-grabbing'
                          : 'cursor-grab'
                        : 'cursor-zoom-in'
                    }`}
                  >
                    <GalleryArtworkImage
                      src={activePhoto.imageUrl}
                      alt={
                        activePhoto.alt ||
                        activePhoto.caption ||
                        `Foto ${safeIndex + 1}`
                      }
                      width={activePhoto.width}
                      height={activePhoto.height}
                      priority
                      sizes="(max-width: 640px) 96vw, 90vw"
                      pictureClassName="flex max-h-full max-w-full items-center justify-center"
                      className="max-h-[calc(100dvh-13.5rem)] w-auto max-w-full object-contain shadow-[0_18px_50px_rgba(0,0,0,0.55)] ring-1 ring-[#f4efe6]/12 sm:max-h-[calc(100dvh-14.5rem)]"
                    />
                    {/* Véu quente de revelação analógica que se dissipa ao fixar a cópia */}
                    {!reduceMotion && (
                      <motion.span
                        aria-hidden="true"
                        initial={{ opacity: 0.24 }}
                        animate={{ opacity: 0 }}
                        transition={{ duration: 0.48, ease: [0.22, 1, 0.36, 1] }}
                        className="pointer-events-none absolute inset-0 bg-[#f3e5c8] mix-blend-soft-light"
                      />
                    )}
                  </motion.div>
                </motion.div>
              </AnimatePresence>
            </div>

            {total > 1 && (
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  onNext();
                }}
                aria-label="Próxima foto"
                className="sketch-boil-hover ml-2 hidden h-12 w-12 shrink-0 cursor-pointer items-center justify-center rounded-full text-[#f4efe6]/85 transition-all duration-150 hover:translate-x-1 hover:bg-[#f4efe6]/12 hover:text-[#f4efe6] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f4efe6] sm:inline-flex"
              >
                <span className="sketch-boil-target">
                  <SketchArrow direction="right" />
                </span>
              </button>
            )}
          </div>

          {/* Rodapé do visor: legenda + metadados limpos + tira de contato / controles mobile */}
          <div
            onClick={(event) => event.stopPropagation()}
            className="flex shrink-0 flex-col items-center gap-2.5 px-4 pt-2 pb-4 sm:gap-3 sm:px-7 sm:pb-5"
          >
            <AnimatePresence mode="wait">
              <motion.div
                key={`meta-${activePhoto.id}`}
                initial={{ opacity: 0, y: reduceMotion ? 0 : 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                transition={{
                  duration: reduceMotion ? 0.12 : 0.26,
                  ease: [0.22, 1, 0.36, 1],
                }}
                className="flex w-full justify-center"
              >
                {activePhoto.caption ||
                activePhoto.location ||
                activePhoto.date ? (
                  <div className="font-sketch flex max-w-[min(92vw,760px)] flex-wrap items-center justify-center gap-x-2.5 gap-y-0.5 text-center text-[15px] leading-snug text-[#f4efe6]">
                    {activePhoto.caption && <span>{activePhoto.caption}</span>}
                    {activePhoto.location && (
                      <>
                        {activePhoto.caption && (
                          <span aria-hidden="true" className="text-[#f4efe6]/40">
                            ·
                          </span>
                        )}
                        <span className="text-[14px] text-[#f4efe6]/70">
                          {activePhoto.location}
                        </span>
                      </>
                    )}
                    {activePhoto.date && (
                      <>
                        {(activePhoto.caption || activePhoto.location) && (
                          <span aria-hidden="true" className="text-[#f4efe6]/40">
                            ·
                          </span>
                        )}
                        <span className="text-[14px] text-[#f4efe6]/70 tabular-nums">
                          {activePhoto.date}
                        </span>
                      </>
                    )}
                  </div>
                ) : (
                  <div className="w-24 opacity-35">
                    <SketchDivider orientation="horizontal" variant="b" dashed />
                  </div>
                )}
              </motion.div>
            </AnimatePresence>

            {total > 1 && (
              <>
                {/* Controles táteis no mobile */}
                <div className="flex items-center justify-center gap-2 sm:hidden">
                  <button
                    type="button"
                    onClick={onPrev}
                    aria-label="Foto anterior"
                    className="inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-full text-[#f4efe6]/90 transition-colors duration-150 hover:bg-[#f4efe6]/12 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f4efe6]"
                  >
                    <SketchArrow direction="left" />
                  </button>

                  <SketchPaginationDots
                    total={total}
                    activeIndex={safeIndex}
                    onSelect={onSelectIndex}
                    ariaLabel="Selecionar foto"
                    itemLabel="foto"
                    maxVisible={7}
                    className="px-1.5 py-1 text-[#f4efe6]"
                    buttonClassName="h-8 w-8"
                  />

                  <button
                    type="button"
                    onClick={onNext}
                    aria-label="Próxima foto"
                    className="inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-full text-[#f4efe6]/90 transition-colors duration-150 hover:bg-[#f4efe6]/12 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f4efe6]"
                  >
                    <SketchArrow direction="right" />
                  </button>
                </div>

                {/* Tira de contato (miniaturas) em tablet/desktop para salto rápido */}
                <div
                  role="tablist"
                  aria-label="Miniaturas da galeria"
                  className="hidden max-w-[min(90vw,780px)] items-center gap-2 overflow-x-auto px-1 py-1 sm:flex"
                >
                  {photos.map((thumb, idx) => {
                    const isActive = idx === safeIndex;
                    return (
                      <button
                        key={thumb.id}
                        ref={(el) => {
                          thumbRefs.current[idx] = el;
                        }}
                        type="button"
                        role="tab"
                        aria-selected={isActive}
                        aria-label={
                          thumb.caption
                            ? `Ver foto ${idx + 1}: ${thumb.caption}`
                            : `Ver foto ${idx + 1} de ${total}`
                        }
                        onClick={() => onSelectIndex(idx)}
                        className={`relative h-11 w-14 shrink-0 cursor-pointer overflow-hidden transition-all duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f4efe6] ${
                          isActive
                            ? 'opacity-100 ring-2 ring-[#f4efe6]'
                            : 'opacity-45 ring-1 ring-[#f4efe6]/20 hover:opacity-80'
                        }`}
                      >
                        <GalleryArtworkImage
                          src={thumb.imageUrl}
                          alt=""
                          width={thumb.width}
                          height={thumb.height}
                          sizes="64px"
                          className="h-full w-full object-cover"
                        />
                        {isActive && (
                          <span
                            aria-hidden="true"
                            className="pointer-events-none absolute inset-x-0 bottom-0 h-[2.5px] bg-[var(--page-accent)]"
                          />
                        )}
                      </button>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );

  return createPortal(lightboxNode, document.body);
}
