import { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { LoadingScreen } from './components/LoadingScreen';
import { CornerAdminFace } from './components/CornerAdminFace';
import { FilmScratchOverlay } from './components/FilmScratchOverlay';
import { SiteFooter } from './components/SiteFooter';
import { SiteNav, type PageRoute } from './components/SiteNav';
import { ThemeMenu, type SiteTheme } from './components/ThemeMenu';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AdminAuthProvider } from './contexts/AdminAuthContext';
import {
  EffectsPreferenceProvider,
  useEffectsPreference,
} from './contexts/EffectsPreferenceContext';
import { prefetchPublicPortfolio } from './lib/portfolioData';
import { stopPreviewAudio } from './lib/previewAudio';
import { ArtesPage } from './pages/ArtesPage';
import { FotosPage } from './pages/FotosPage';
import { RecomendacoesPage } from './pages/RecomendacoesPage';
import { RecadosPage } from './pages/RecadosPage';
import { SobrePage } from './pages/SobrePage';

const AdminPage = lazy(() =>
  import('./pages/AdminPage').then((mod) => ({ default: mod.AdminPage })),
);

const STUDIO_SEO = {
  title: 'Estúdio — fr0ggyArt',
  description: 'Painel administrativo privado do portfólio fr0ggyArt.',
  robots: 'noindex, nofollow',
} as const;

const THEME_STORAGE_KEY = 'fr0ggyart-theme';

const THEME_META_COLORS: Record<SiteTheme, string> = {
  papel: '#F4F1EA',
  bic: '#F2F4F8',
  amarelo: '#F6CF1C',
  creme: '#EAE1D0',
  escuro: '#111010',
};

const ROUTE_SEO: Record<
  PageRoute,
  { title: string; description: string; robots: string }
> = {
  '/': {
    title: 'fr0ggyArt — Artes, Fotografias e Recomendações Musicais',
    description:
      'Portfólio autoral fr0ggyArt com mural de artes originais, galeria de fotos, recomendações de artistas e álbuns com prévias de 30s e caderno de recados.',
    robots: 'index, follow',
  },
  '/fotos': {
    title: 'Fotos — fr0ggyArt',
    description:
      'Galeria fotográfica autoral de fr0ggyArt com revelações e registros visuais em estética de caderno analógico.',
    robots: 'index, follow',
  },
  '/recomendacoes': {
    title: 'Recomendações — fr0ggyArt',
    description:
      'Recomendações musicais de artistas e álbuns por fr0ggyArt, com fichas completas, discografia e prévias de 30 segundos.',
    robots: 'index, follow',
  },
  '/recados': {
    title: 'Caderno de Recados — fr0ggyArt',
    description:
      'Deixe um bilhete curto ou assinatura desenhada à mão no caderno de recados de fr0ggyArt.',
    robots: 'index, follow',
  },
  '/sobre': {
    title: 'Sobre — fr0ggyArt',
    description:
      'Conheça o artista por trás de fr0ggyArt, sua trajetória, referências e canais de contato.',
    robots: 'index, follow',
  },
};

function upsertMetaTag(
  selector: string,
  attrName: 'name' | 'property',
  attrValue: string,
  content: string,
): void {
  let el = document.querySelector<HTMLMetaElement>(selector);
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attrName, attrValue);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

function isKnownPublicPath(pathname: string): boolean {
  const normalized = pathname.replace(/\/+$/, '') || '/';
  return (
    normalized === '/' ||
    normalized === '/fotos' ||
    normalized === '/recomendacoes' ||
    normalized === '/recados' ||
    normalized === '/sobre'
  );
}

function resolveRoute(pathname: string): PageRoute {
  const normalized = pathname.replace(/\/+$/, '') || '/';
  if (normalized === '/fotos') {
    return '/fotos';
  }
  if (normalized === '/recomendacoes') {
    return '/recomendacoes';
  }
  if (normalized === '/recados') {
    return '/recados';
  }
  if (normalized === '/sobre') {
    return '/sobre';
  }
  return '/';
}

function resolveInitialTheme(): SiteTheme {
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (
      saved === 'papel' ||
      saved === 'bic' ||
      saved === 'amarelo' ||
      saved === 'creme' ||
      saved === 'escuro'
    ) {
      return saved;
    }
  } catch {
    // Ignora caso storage esteja indisponível
  }
  return 'papel';
}

export default function App() {
  return (
    <ErrorBoundary>
      <EffectsPreferenceProvider>
        <AdminAuthProvider>
          <AppShell />
        </AdminAuthProvider>
      </EffectsPreferenceProvider>
    </ErrorBoundary>
  );
}

function AppShell() {
  const prefersReducedMotion = useReducedMotion();
  const { shouldReduceEffects } = useEffectsPreference();
  const [currentRoute, setCurrentRoute] = useState<PageRoute>(() =>
    resolveRoute(window.location.pathname),
  );
  const [isStudioOpen, setIsStudioOpen] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [theme, setTheme] = useState<SiteTheme>(resolveInitialTheme);

  // Redireciona silenciosamente caminhos não públicos (incluindo /admin) para /
  useEffect(() => {
    if (!isKnownPublicPath(window.location.pathname)) {
      window.history.replaceState(null, '', '/');
    }
  }, []);

  useEffect(() => {
    if (isStudioOpen) {
      stopPreviewAudio();
    }
  }, [isStudioOpen]);

  useEffect(() => {
    const seo = isStudioOpen ? STUDIO_SEO : ROUTE_SEO[currentRoute];
    document.title = seo.title;
    upsertMetaTag('meta[name="description"]', 'name', 'description', seo.description);
    upsertMetaTag('meta[name="robots"]', 'name', 'robots', seo.robots);
    upsertMetaTag('meta[property="og:title"]', 'property', 'og:title', seo.title);
    upsertMetaTag(
      'meta[property="og:description"]',
      'property',
      'og:description',
      seo.description,
    );
    upsertMetaTag('meta[name="twitter:title"]', 'name', 'twitter:title', seo.title);
    upsertMetaTag(
      'meta[name="twitter:description"]',
      'name',
      'twitter:description',
      seo.description,
    );

    if (!isStudioOpen) {
      const canonicalUrl = `${window.location.origin}${currentRoute === '/' ? '/' : currentRoute}`;
      upsertMetaTag('meta[property="og:url"]', 'property', 'og:url', canonicalUrl);
      let canonicalLink = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
      if (!canonicalLink) {
        canonicalLink = document.createElement('link');
        canonicalLink.setAttribute('rel', 'canonical');
        document.head.appendChild(canonicalLink);
      }
      canonicalLink.setAttribute('href', canonicalUrl);
    }
  }, [currentRoute, isStudioOpen]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', THEME_META_COLORS[theme]);
    }
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // Ignora erro de armazenamento
    }
  }, [theme]);

  useEffect(() => {
    void prefetchPublicPortfolio();
  }, []);

  useEffect(() => {
    const handlePopState = () => {
      if (!isKnownPublicPath(window.location.pathname)) {
        window.history.replaceState(null, '', '/');
      }
      setIsStudioOpen(false);
      setCurrentRoute(resolveRoute(window.location.pathname));
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const handleNavigate = useCallback(
    (route: PageRoute) => {
      setIsStudioOpen(false);
      if (route !== currentRoute) {
        window.history.pushState(null, '', route);
        setCurrentRoute(route);
      }
      window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
    },
    [currentRoute],
  );

  const handleOpenStudio = useCallback(() => {
    stopPreviewAudio();
    setIsStudioOpen(true);
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
  }, []);

  const handleCloseStudio = useCallback(() => {
    setIsStudioOpen(false);
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
  }, []);

  const handleLoadingComplete = useCallback(() => {
    setIsLoading(false);
  }, []);

  return (
    <div className="relative min-h-dvh w-full overflow-x-hidden bg-[var(--page-bg)] text-[var(--page-ink)] transition-colors duration-200">
      <a
        href="#conteudo-principal"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[120] focus:border-2 focus:border-[var(--page-ink)] focus:bg-[var(--page-surface)] focus:px-3.5 focus:py-2 focus:text-xs focus:font-medium focus:text-[var(--page-ink)] focus:shadow-md"
      >
        Pular para o conteúdo
      </a>

      <AnimatePresence mode="wait">
        {isLoading && (
          <LoadingScreen
            theme={theme}
            onComplete={handleLoadingComplete}
          />
        )}
      </AnimatePresence>

      {/* Ruído analógico fino + poeira e arranhões de película 16mm (respeita pausa de efeitos) */}
      <div aria-hidden="true" className="site-noise-overlay" />
      {!shouldReduceEffects && <FilmScratchOverlay />}

      {/* Rostinho discreto no canto superior esquerdo: sorri ao clicar e abre o estúdio em memória com clique duplo */}
      {!isLoading && !isStudioOpen && (
        <CornerAdminFace
          theme={theme}
          onOpenAdmin={handleOpenStudio}
        />
      )}

      {/* Menu discreto no canto superior direito para escolher a cor/tinta do site */}
      {!isLoading && (
        <ThemeMenu theme={theme} onChange={setTheme} placement="floating" />
      )}

      <div className="paper-sheet-grain group/sheet relative flex min-h-dvh w-full flex-col items-center overflow-hidden bg-[var(--page-bg)] px-3.5 pt-2 pb-6 transition-colors duration-200 sm:px-10 sm:pt-5 sm:pb-7">
        {/* Borda expressionista de folha de animação/caderno (exibida em tablet/desktop para manter o mobile limpo e aberto) */}
        <svg
          aria-hidden="true"
          viewBox="5 5 990 990"
          preserveAspectRatio="none"
          className={`pointer-events-none absolute inset-3.5 z-0 hidden h-[calc(100%-28px)] w-[calc(100%-28px)] overflow-visible sm:block ${
            shouldReduceEffects
              ? ''
              : 'transition-transform duration-300 ease-out group-hover/sheet:scale-[0.996] group-hover/sheet:rotate-[-0.14deg] motion-reduce:transition-none motion-reduce:group-hover/sheet:scale-100 motion-reduce:group-hover/sheet:rotate-0'
          }`}
        >
          <defs>
            <filter
              id="notebook-sketch-border-filter"
              x="-2%"
              y="-2%"
              width="104%"
              height="104%"
            >
              <feTurbulence
                type="fractalNoise"
                baseFrequency="0.016 0.022"
                numOctaves="3"
                seed="11"
                result="paperNoise"
              />
              <feDisplacementMap
                in="SourceGraphic"
                in2="paperNoise"
                scale="4.6"
                xChannelSelector="R"
                yChannelSelector="G"
              />
            </filter>
          </defs>

          <g filter="url(#notebook-sketch-border-filter)">
            {/* Traço principal denso em nanquim irregular */}
            <path
              d="M 8 11 C 235 4, 505 15, 765 6 C 875 4, 955 11, 991 9 C 996 245, 986 520, 994 780 C 995 890, 988 955, 991 991 C 745 996, 485 986, 230 994 C 125 995, 48 989, 9 991 C 4 745, 14 490, 6 230 C 5 125, 11 52, 8 11 Z"
              fill="none"
              stroke="var(--page-ink)"
              strokeWidth="2.35"
              strokeLinecap="round"
              strokeLinejoin="round"
              vectorEffect="non-scaling-stroke"
              opacity="0.82"
            />
            {/* Segunda passada nervosa de esboço */}
            <path
              d="M 14 16 C 280 12, 540 19, 815 13 C 905 11, 962 16, 985 15 C 989 275, 982 545, 987 805 C 989 905, 983 960, 985 985 C 725 990, 465 982, 205 987 C 110 989, 44 984, 15 985 C 11 720, 18 465, 13 210 C 11 115, 16 55, 14 16 Z"
              fill="none"
              stroke="var(--page-ink-soft)"
              strokeWidth="1.15"
              strokeLinecap="round"
              strokeLinejoin="round"
              vectorEffect="non-scaling-stroke"
              opacity="0.34"
            />
            {/* Traços sutis de hachura nos cantos livres da folha */}
            <path
              d="M 958 10 L 990 42 M 972 10 L 990 28 M 10 958 L 42 990 M 10 972 L 28 990 M 958 990 L 990 958 M 972 990 L 990 972"
              fill="none"
              stroke="var(--page-ink)"
              strokeWidth="1.2"
              strokeLinecap="round"
              vectorEffect="non-scaling-stroke"
              opacity="0.32"
            />
          </g>
        </svg>

        {/* Marca sutil de registro de folha de animação 2D no canto inferior esquerdo */}
        <CornerRegistrationMark className="bottom-5 left-5 sm:bottom-6 sm:left-6" />

        {!isStudioOpen && (
          <header className="relative z-10 w-full max-w-[900px] pt-10 sm:pt-0">
            <SiteNav
              currentRoute={currentRoute}
              onNavigate={handleNavigate}
            />
          </header>
        )}

        <main
          id="conteudo-principal"
          tabIndex={-1}
          className={`relative z-10 flex w-full flex-1 justify-center focus:outline-none ${
            isStudioOpen
              ? 'max-w-[1080px] items-start pt-4 sm:pt-6'
              : currentRoute === '/fotos'
                ? 'max-w-[1040px] items-start pt-2.5 pb-4 sm:items-center sm:pt-5 sm:pb-6'
                : currentRoute === '/recomendacoes'
                  ? 'max-w-[1000px] items-start pt-2.5 pb-4 sm:items-center sm:pt-4 sm:pb-6'
                  : 'max-w-[900px] items-start pt-2.5 pb-4 sm:items-center sm:pt-4 sm:pb-6'
          }`}
        >
          <AnimatePresence mode="wait">
            <motion.div
              key={isStudioOpen ? 'studio' : currentRoute}
              initial={
                prefersReducedMotion || shouldReduceEffects
                  ? { opacity: 0 }
                  : { opacity: 0, y: 6 }
              }
              animate={{ opacity: 1, y: 0 }}
              exit={
                prefersReducedMotion || shouldReduceEffects
                  ? { opacity: 0 }
                  : { opacity: 0, y: -6 }
              }
              transition={{ duration: 0.12, ease: [0.16, 1, 0.3, 1] }}
              className="w-full"
            >
              {isStudioOpen ? (
                <Suspense
                  fallback={
                    <section
                      aria-label="Área administrativa"
                      className="flex min-h-[60dvh] w-full items-center justify-center"
                    >
                      <p className="font-sketch text-lg text-[var(--page-ink-soft)]">
                        abrindo estúdio...
                      </p>
                    </section>
                  }
                >
                  <AdminPage
                    onBackToSite={handleCloseStudio}
                    onNavigate={(route) => handleNavigate(route)}
                  />
                </Suspense>
              ) : currentRoute === '/recomendacoes' ? (
                <RecomendacoesPage />
              ) : currentRoute === '/recados' ? (
                <RecadosPage />
              ) : currentRoute === '/fotos' ? (
                <FotosPage />
              ) : currentRoute === '/sobre' ? (
                <SobrePage onOpenAdmin={handleOpenStudio} />
              ) : (
                <ArtesPage onOpenAdmin={handleOpenStudio} />
              )}
            </motion.div>
          </AnimatePresence>
        </main>

        {/* Rodapé discreto com miniplayer de vinil e botão de pausar efeitos */}
        {!isLoading && !isStudioOpen && (
          <SiteFooter
            currentRoute={currentRoute}
            onNavigate={handleNavigate}
          />
        )}
      </div>
    </div>
  );
}

/** Pequena cruz de registro de prancheta de animação 2D (marca puramente estrutural) */
function CornerRegistrationMark({ className }: { className: string }) {
  return (
    <svg
      viewBox="0 0 18 18"
      aria-hidden="true"
      className={`pointer-events-none fixed z-10 hidden h-3.5 w-3.5 opacity-30 sm:block ${className}`}
      fill="none"
    >
      <path
        d="M 9 1.5 L 8.7 16.5 M 1.5 9.2 L 16.5 8.8"
        stroke="var(--page-ink)"
        strokeWidth="1.4"
        strokeLinecap="round"
      />
      <circle
        cx="9"
        cy="9"
        r="3.2"
        stroke="var(--page-ink)"
        strokeWidth="1.15"
      />
    </svg>
  );
}
