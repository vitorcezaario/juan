import { Fragment, useEffect, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { SketchDivider } from './SketchPrimitives';
import { subscribeDiaryNewsIndicator } from '../lib/portfolioData';

export type PageRoute =
  | '/'
  | '/fotos'
  | '/recomendacoes'
  | '/diario'
  | '/recados'
  | '/sobre';

interface SiteNavProps {
  currentRoute: PageRoute | null;
  onNavigate: (route: PageRoute) => void;
}

const NAV_ITEMS: { route: PageRoute; label: string }[] = [
  { route: '/', label: 'artes' },
  { route: '/fotos', label: 'fotos' },
  { route: '/recomendacoes', label: 'recomendações' },
  { route: '/diario', label: 'diário' },
  { route: '/recados', label: 'recados' },
  { route: '/sobre', label: 'sobre' },
];

export function SiteNav({ currentRoute, onNavigate }: SiteNavProps) {
  const prefersReducedMotion = useReducedMotion();
  const [hasUnreadDiary, setHasUnreadDiary] = useState(false);

  useEffect(() => {
    return subscribeDiaryNewsIndicator(setHasUnreadDiary);
  }, []);

  return (
    <div className="flex w-full flex-col items-center">
      <nav
        aria-label="Páginas do site"
        className="flex w-full items-center justify-between gap-1 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:w-auto sm:flex-nowrap sm:justify-center sm:gap-x-5 sm:overflow-visible sm:pb-0 md:gap-x-8"
      >
        {NAV_ITEMS.map((item, index) => {
          const isActive = currentRoute === item.route;

          return (
            <Fragment key={item.route}>
              {index > 0 && (
                <span
                  aria-hidden="true"
                  className="h-3.5 w-px shrink-0 bg-[var(--page-ink)]/22 sm:hidden"
                />
              )}

              <a
                href={item.route}
                aria-current={isActive ? 'page' : undefined}
                onClick={(event) => {
                  if (
                    event.metaKey ||
                    event.ctrlKey ||
                    event.shiftKey ||
                    event.altKey ||
                    event.button !== 0
                  ) {
                    return;
                  }
                  event.preventDefault();
                  onNavigate(item.route);
                }}
                className={`font-sketch sketch-boil-hover relative inline-flex min-h-[38px] shrink-0 items-center px-1 py-1 text-[15px] tracking-[0.01em] whitespace-nowrap transition-all duration-150 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--page-ink)] sm:min-h-[44px] sm:px-2 sm:py-1.5 sm:text-[19px] md:px-2.5 md:text-[22px] md:tracking-[0.015em] ${
                  isActive
                    ? 'text-[var(--page-ink)]'
                    : 'text-[var(--page-ink-soft)] opacity-60 hover:-rotate-1 hover:text-[var(--page-ink)] hover:opacity-100'
                }`}
              >
                <span className="sketch-boil-target relative z-10 inline-flex items-start gap-1">
                  <span>{item.label}</span>
                  {item.route === '/diario' && hasUnreadDiary && !isActive && (
                    <span
                      title="Novas notas no diário"
                      className="relative -mt-0.5 inline-flex shrink-0 items-center"
                    >
                      <svg
                        viewBox="0 0 10 10"
                        aria-hidden="true"
                        className="h-2.5 w-2.5 overflow-visible"
                      >
                        <path
                          d="M 5.2 1.4 C 7.4 1.2, 8.9 3.0, 8.6 5.2 C 8.3 7.4, 6.6 8.8, 4.5 8.5 C 2.3 8.2, 1.1 6.5, 1.4 4.4 C 1.7 2.4, 3.2 1.5, 5.2 1.4 Z"
                          fill="var(--page-accent)"
                        />
                      </svg>
                      <span className="sr-only">(novidades não lidas)</span>
                    </span>
                  )}
                </span>

                {isActive && (
                  <motion.svg
                    layoutId="active-page-sketch-underline"
                    viewBox="0 0 120 18"
                    preserveAspectRatio="none"
                    aria-hidden="true"
                    transition={
                      prefersReducedMotion
                        ? { duration: 0 }
                        : { duration: 0.22, ease: [0.16, 1, 0.3, 1] }
                    }
                    className="sketch-ink-bleed pointer-events-none absolute -right-0.5 -bottom-0.5 -left-0.5 h-3.5 w-[calc(100%+4px)] overflow-visible sm:-right-1 sm:-bottom-1 sm:-left-1 sm:h-4 sm:w-[calc(100%+8px)]"
                  >
                    {/* Mancha de marcador sangrando (referência rosa/carmesim dos desenhos) */}
                    <path
                      d="M 4 10.5 C 34 7.4, 82 12.2, 116 8.8"
                      fill="none"
                      stroke="var(--page-accent)"
                      strokeWidth="6.5"
                      strokeLinecap="round"
                      vectorEffect="non-scaling-stroke"
                      opacity="0.34"
                    />
                    {/* Rabisco irregular de caneta por cima */}
                    <path
                      d="M 1 11.4 C 32 8.6, 74 13.0, 119 9.5"
                      fill="none"
                      stroke="var(--page-ink)"
                      strokeWidth="2.35"
                      strokeLinecap="round"
                      vectorEffect="non-scaling-stroke"
                    />
                    {/* Segunda passada nervosa fina */}
                    <path
                      d="M 6 13.8 C 42 11.8, 86 14.2, 113 12.1"
                      fill="none"
                      stroke="var(--page-ink-soft)"
                      strokeWidth="1.15"
                      strokeLinecap="round"
                      vectorEffect="non-scaling-stroke"
                      opacity="0.65"
                    />
                  </motion.svg>
                )}
              </a>
            </Fragment>
          );
        })}
      </nav>

      {/* Linha sutil de caneta separando o cabeçalho do palco principal */}
      <div className="mt-1 w-full opacity-30 sm:mt-1.5 sm:max-w-[440px] sm:opacity-35">
        <SketchDivider orientation="horizontal" variant="a" />
      </div>
    </div>
  );
}
