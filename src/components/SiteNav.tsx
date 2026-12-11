import { motion, useReducedMotion } from 'motion/react';
import { SketchDivider } from './SketchPrimitives';

export type PageRoute = '/' | '/fotos' | '/recomendacoes' | '/recados' | '/sobre';

interface SiteNavProps {
  currentRoute: PageRoute;
  onNavigate: (route: PageRoute) => void;
}

const PRIMARY_NAV_ITEMS: { route: PageRoute; label: string }[] = [
  { route: '/', label: 'artes' },
  { route: '/fotos', label: 'fotos' },
  { route: '/recomendacoes', label: 'recomendações' },
  { route: '/recados', label: 'recados' },
];

const ABOUT_NAV_ITEM: { route: PageRoute; label: string } = {
  route: '/sobre',
  label: 'sobre',
};

export function SiteNav({ currentRoute, onNavigate }: SiteNavProps) {
  const prefersReducedMotion = useReducedMotion();

  const renderLink = (item: { route: PageRoute; label: string }) => {
    const isActive = currentRoute === item.route;

    return (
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
        className={`font-sketch sketch-boil-hover relative inline-flex min-h-[42px] items-center px-2 py-1.5 text-[18px] tracking-[0.015em] whitespace-nowrap transition-all duration-150 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--page-ink)] sm:min-h-[44px] sm:px-2.5 sm:text-[23px] ${
          isActive
            ? 'text-[var(--page-ink)]'
            : 'text-[var(--page-ink-soft)] opacity-60 hover:-rotate-1 hover:text-[var(--page-ink)] hover:opacity-100'
        }`}
      >
        <span className="sketch-boil-target relative z-10">{item.label}</span>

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
            className="sketch-ink-bleed pointer-events-none absolute -right-1 -bottom-0.5 -left-1 h-4 w-[calc(100%+8px)] overflow-visible sm:-bottom-1"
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
    );
  };

  return (
    <div className="flex w-full flex-col items-center">
      <nav
        aria-label="Páginas do site"
        className="flex w-full max-w-[330px] flex-col sm:flex-row sm:w-auto sm:max-w-none sm:flex-wrap sm:items-center sm:justify-center sm:gap-x-8 sm:gap-y-1"
      >
        <div className="relative grid grid-cols-2 sm:contents">
          {/* Pequena marca de junção desenhada à mão no cruzamento das divisórias (apenas mobile) */}
          <svg
            viewBox="0 0 12 12"
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-1/2 z-10 h-3 w-3 -translate-x-1/2 -translate-y-1/2 text-[var(--page-ink)] opacity-40 sm:hidden"
            fill="none"
          >
            <path
              d="M 6.1 1.5 L 5.9 10.5 M 1.5 6.1 L 10.5 5.9"
              stroke="currentColor"
              strokeWidth="1.4"
              strokeLinecap="round"
            />
          </svg>

          {PRIMARY_NAV_ITEMS.map((item, index) => {
            const mobileDividerClass =
              index === 0
                ? 'border-r border-b border-dashed border-[var(--page-ink)]/22 sm:border-0'
                : index === 1
                  ? 'border-b border-dashed border-[var(--page-ink)]/22 sm:border-0'
                  : index === 2
                    ? 'border-r border-dashed border-[var(--page-ink)]/22 sm:border-0'
                    : '';

            return (
              <div
                key={item.route}
                className={`flex items-center justify-center px-2 py-0.5 sm:contents ${mobileDividerClass}`}
              >
                {renderLink(item)}
              </div>
            );
          })}
        </div>

        <div className="flex items-center justify-center border-t border-dashed border-[var(--page-ink)]/22 px-2 py-0.5 sm:contents sm:border-0">
          {renderLink(ABOUT_NAV_ITEM)}
        </div>
      </nav>

      {/* Linha sutil de caneta separando o cabeçalho do palco principal */}
      <div className="mt-2.5 w-full max-w-[330px] opacity-35 sm:mt-1.5 sm:max-w-[440px]">
        <SketchDivider orientation="horizontal" variant="a" />
      </div>
    </div>
  );
}
