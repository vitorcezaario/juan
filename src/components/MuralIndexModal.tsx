import { useEffect, useMemo, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { SketchBox, SketchDivider } from './SketchPrimitives';
import { GalleryArtworkImage } from './GalleryArtworkImage';
import { useBodyScrollLock } from '../lib/useBodyScrollLock';

export interface MuralIndexItem {
  id: string;
  index: number;
  title?: string;
  alt?: string;
  imageSrc?: string;
  width?: number;
  height?: number;
  createdAt?: number;
}

interface MuralIndexModalProps {
  items: MuralIndexItem[];
  activeIndex: number;
  initialQuery?: string;
  onQueryChange?: (query: string) => void;
  onSelect: (index: number) => void;
  onClose: () => void;
}

type IndexSortMode = 'mural' | 'recent';

function normalizeArtworkSearch(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function matchesArtworkQuery(
  item: { index: number; title?: string; alt?: string },
  rawQuery: string,
): boolean {
  const query = normalizeArtworkSearch(rawQuery);
  if (!query) return true;

  const num = String(item.index + 1);
  const padded = num.padStart(2, '0');
  const numericQuery = query.replace(/^#/, '');

  if (
    /^\d+$/.test(numericQuery) &&
    (num === numericQuery || padded === numericQuery || padded.includes(numericQuery))
  ) {
    return true;
  }

  const fields = [item.title, item.alt, `#${padded}`, `#${num}`];
  return fields.some(
    (field) => field && normalizeArtworkSearch(field).includes(query),
  );
}

export function MuralIndexModal({
  items,
  activeIndex,
  initialQuery = '',
  onQueryChange,
  onSelect,
  onClose,
}: MuralIndexModalProps) {
  useBodyScrollLock(true);
  const prefersReducedMotion = useReducedMotion();
  const [query, setQuery] = useState(initialQuery);
  const [sortMode, setSortMode] = useState<IndexSortMode>('mural');
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const handleQueryUpdate = (nextValue: string) => {
    setQuery(nextValue);
    onQueryChange?.(nextValue);
  };

  const orderedItems = useMemo(() => {
    if (sortMode === 'mural') return items;
    return [...items].sort((a, b) => {
      const aTime = a.createdAt ?? 0;
      const bTime = b.createdAt ?? 0;
      if (aTime !== bTime) return bTime - aTime;
      return b.index - a.index;
    });
  }, [items, sortMode]);

  const filteredItems = useMemo(() => {
    if (!query.trim()) return orderedItems;
    return orderedItems.filter((item) => matchesArtworkQuery(item, query));
  }, [orderedItems, query]);

  return (
    <motion.div
      role="dialog"
      aria-modal="true"
      aria-label="Índice de artes do mural"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.16 }}
      onClick={onClose}
      className="fixed inset-0 z-40 flex items-center justify-center bg-[var(--page-scrim)] px-3 py-4 backdrop-blur-[2px] sm:px-5 sm:py-6"
    >
      <motion.div
        initial={
          prefersReducedMotion
            ? { opacity: 0 }
            : { opacity: 0, y: 10, scale: 0.98 }
        }
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={
          prefersReducedMotion
            ? { opacity: 0 }
            : { opacity: 0, y: 8, scale: 0.985 }
        }
        transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
        onClick={(event) => event.stopPropagation()}
        className="w-full max-w-[820px] pr-2 pb-2"
      >
        <SketchBox
          variant="a"
          doubleFrame
          cornerTicks
          crosshatchShadow
          className="paper-sheet-grain w-full"
          contentClassName="relative flex max-h-[84dvh] flex-col overflow-hidden px-5 py-6 sm:px-12 sm:py-10"
        >
          {/* Cabeçalho fixo */}
          <div className="mb-3.5 flex shrink-0 items-center justify-between gap-3">
            <div className="flex items-baseline gap-2.5">
              <h2 className="font-sketch text-xl text-[var(--page-ink)] sm:text-2xl">
                índice do mural
              </h2>
              <span className="font-sans text-xs tabular-nums text-[var(--page-ink-soft)] opacity-75">
                {query.trim()
                  ? `${filteredItems.length} de ${items.length}`
                  : `${items.length} ${items.length === 1 ? 'arte' : 'artes'}`}
              </span>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar índice do mural"
              className="group/close inline-flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-full text-[var(--page-ink)] transition-colors duration-150 hover:bg-[var(--page-hover-tint)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--page-ink)]"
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
                  opacity="0.65"
                />
              </svg>
            </button>
          </div>

          {/* Barra de busca + seletor de ordenação (ordem do mural ou mais recentes) */}
          <div className="mb-4 flex shrink-0 flex-col gap-3 sm:flex-row sm:items-end sm:justify-between sm:gap-5">
            <div className="relative flex flex-1 items-center gap-2 pb-2">
              <svg
                viewBox="0 0 24 24"
                fill="none"
                aria-hidden="true"
                className="h-4 w-4 shrink-0 text-[var(--page-ink-soft)] opacity-70"
              >
                <path
                  d="M 10.8 3.6 C 15.1 3.3, 18.0 6.7, 17.7 10.9 C 17.4 15.0, 14.1 17.9, 10.1 17.6 C 6.0 17.3, 3.2 14.0, 3.5 10.0 C 3.8 6.1, 6.9 3.9, 10.8 3.6 Z"
                  stroke="currentColor"
                  strokeWidth="1.95"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <path
                  d="M 15.8 15.7 Q 18.2 18.0, 20.6 20.5"
                  stroke="currentColor"
                  strokeWidth="2.1"
                  strokeLinecap="round"
                />
              </svg>

              <input
                ref={inputRef}
                type="text"
                inputMode="search"
                enterKeyHint="search"
                autoComplete="off"
                spellCheck={false}
                value={query}
                onChange={(e) => handleQueryUpdate(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && filteredItems.length > 0) {
                    e.preventDefault();
                    onSelect(filteredItems[0].index);
                    onClose();
                  } else if (e.key === 'Escape' && query) {
                    e.preventDefault();
                    e.stopPropagation();
                    handleQueryUpdate('');
                  }
                }}
                placeholder="buscar por título, detalhe ou #número..."
                aria-label="Buscar arte no índice do mural"
                className="font-sketch w-full appearance-none bg-transparent text-[16px] leading-normal text-[var(--page-ink)] placeholder:text-[var(--page-ink-soft)]/55 focus:outline-none"
              />

              {query && (
                <button
                  type="button"
                  onClick={() => {
                    handleQueryUpdate('');
                    inputRef.current?.focus({ preventScroll: true });
                  }}
                  aria-label="Limpar busca"
                  className="inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center text-[var(--page-ink-soft)] transition-colors hover:text-[var(--page-ink)]"
                >
                  <svg
                    viewBox="0 0 16 16"
                    className="h-3.5 w-3.5"
                    fill="none"
                    aria-hidden="true"
                  >
                    <path
                      d="M 3.5 3.6 L 12.6 12.4 M 12.4 3.5 L 3.6 12.6"
                      stroke="currentColor"
                      strokeWidth="1.8"
                      strokeLinecap="round"
                    />
                  </svg>
                </button>
              )}

              <svg
                viewBox="0 0 400 8"
                preserveAspectRatio="none"
                aria-hidden="true"
                className="pointer-events-none absolute right-0 bottom-0 left-0 h-[6px] w-full overflow-visible"
              >
                <path
                  d="M 2 4.4 C 102 2.4, 212 6.0, 314 3.5 C 352 2.7, 378 5.2, 398 4.1"
                  fill="none"
                  stroke={query.trim() ? 'var(--page-accent)' : 'var(--page-ink)'}
                  strokeWidth="1.6"
                  strokeLinecap="round"
                  vectorEffect="non-scaling-stroke"
                  opacity={query.trim() ? '0.8' : '0.45'}
                />
              </svg>
            </div>

            <div
              role="group"
              aria-label="Ordenação do índice"
              className="flex shrink-0 items-center gap-3 self-start text-xs sm:self-auto"
            >
              <button
                type="button"
                onClick={() => setSortMode('mural')}
                aria-pressed={sortMode === 'mural'}
                className={`font-sketch cursor-pointer px-1 py-0.5 text-[15px] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--page-ink)] ${
                  sortMode === 'mural'
                    ? 'text-[var(--page-ink)] underline decoration-[var(--page-accent)] decoration-2 underline-offset-4'
                    : 'text-[var(--page-ink-soft)] opacity-65 hover:text-[var(--page-ink)] hover:opacity-100'
                }`}
              >
                ordem do mural
              </button>
              <span aria-hidden="true" className="text-[var(--page-ink-soft)] opacity-35">
                ·
              </span>
              <button
                type="button"
                onClick={() => setSortMode('recent')}
                aria-pressed={sortMode === 'recent'}
                className={`font-sketch cursor-pointer px-1 py-0.5 text-[15px] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--page-ink)] ${
                  sortMode === 'recent'
                    ? 'text-[var(--page-ink)] underline decoration-[var(--page-accent)] decoration-2 underline-offset-4'
                    : 'text-[var(--page-ink-soft)] opacity-65 hover:text-[var(--page-ink)] hover:opacity-100'
                }`}
              >
                mais recentes
              </button>
            </div>
          </div>

          {/* Grade rolável de miniaturas */}
          <div className="min-h-0 flex-1 overflow-y-auto pr-1.5">
            {filteredItems.length === 0 ? (
              <div className="mx-auto flex max-w-[320px] flex-col items-center gap-3 py-12 text-center">
                <p className="font-sketch text-lg text-[var(--page-ink)]">
                  nenhuma arte encontrada para &ldquo;{query.trim()}&rdquo;
                </p>
                <div className="w-24 opacity-40">
                  <SketchDivider orientation="horizontal" variant="a" dashed />
                </div>
                <button
                  type="button"
                  onClick={() => {
                    handleQueryUpdate('');
                    inputRef.current?.focus({ preventScroll: true });
                  }}
                  className="font-sketch cursor-pointer px-2 py-1 text-base text-[var(--page-accent)] underline underline-offset-4 hover:opacity-80"
                >
                  limpar busca
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-3 pb-2 sm:grid-cols-3 md:grid-cols-4">
                {filteredItems.map((item) => {
                  const isCurrent = item.index === activeIndex;
                  const numLabel = String(item.index + 1).padStart(2, '0');
                  const displayTitle =
                    item.title || item.alt || `Arte ${numLabel}`;

                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        onSelect(item.index);
                        onClose();
                      }}
                      aria-current={isCurrent ? 'true' : undefined}
                      aria-label={`Abrir arte ${numLabel}: ${displayTitle}`}
                      className={`group flex cursor-pointer flex-col gap-1.5 border p-2 text-left transition-all duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--page-ink)] ${
                        isCurrent
                          ? 'border-[var(--page-accent)] bg-[var(--page-accent-soft)]/35'
                          : 'border-[var(--page-ink)]/22 bg-[var(--page-surface-inner)]/30 hover:border-[var(--page-ink)] hover:bg-[var(--page-hover-tint)]'
                      }`}
                    >
                      <div className="relative aspect-square w-full overflow-hidden bg-[var(--page-surface-inner)]/65">
                        {item.imageSrc ? (
                          <GalleryArtworkImage
                            src={item.imageSrc}
                            alt={item.alt || displayTitle}
                            width={item.width}
                            height={item.height}
                            sizes="(max-width: 640px) 42vw, 180px"
                            pictureClassName="absolute inset-0 block h-full w-full"
                            className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.04]"
                          />
                        ) : null}

                        <span
                          className={`font-sketch pointer-events-none absolute top-1.5 left-1.5 px-1.5 py-0.5 text-[11px] leading-none tabular-nums ${
                            isCurrent
                              ? 'bg-[var(--page-accent)] text-[var(--page-bg)]'
                              : 'bg-[var(--page-surface)]/88 text-[var(--page-ink)]'
                          }`}
                        >
                          #{numLabel}
                        </span>
                      </div>

                      <div className="min-w-0 px-0.5">
                        <p
                          className={`font-sketch truncate text-[14px] leading-snug ${
                            isCurrent
                              ? 'text-[var(--page-accent)]'
                              : 'text-[var(--page-ink)] group-hover:text-[var(--page-accent)]'
                          }`}
                        >
                          {displayTitle}
                        </p>
                        {item.title && item.alt && item.alt !== item.title && (
                          <p className="truncate text-[10.5px] leading-tight text-[var(--page-ink-soft)] opacity-75">
                            {item.alt}
                          </p>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </SketchBox>
      </motion.div>
    </motion.div>
  );
}
