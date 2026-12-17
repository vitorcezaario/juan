import { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { LoadingScreen } from './components/LoadingScreen';
import { CornerAdminFace } from './components/CornerAdminFace';
import { FilmScratchOverlay } from './components/FilmScratchOverlay';
import { NotebookFrame } from './components/NotebookFrame';
import { SiteFooter } from './components/SiteFooter';
import { SiteNav, type PageRoute } from './components/SiteNav';
import { ThemeMenu, type SiteTheme } from './components/ThemeMenu';
import { VisitorAccountMenu } from './components/VisitorAccountMenu';
import { VisitorNotificationsBell } from './components/VisitorNotificationsBell';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AdminAuthProvider } from './contexts/AdminAuthContext';
import {
  APP_NAVIGATE_EVENT,
  VisitorAuthProvider,
} from './contexts/VisitorAuthContext';
import {
  EffectsPreferenceProvider,
  useEffectsPreference,
} from './contexts/EffectsPreferenceContext';
import { prefetchPublicPortfolio } from './lib/portfolioData';
import { stopPreviewAudio } from './lib/previewAudio';
import { ArtesPage } from './pages/ArtesPage';
import { DiarioPage } from './pages/DiarioPage';
import { FotosPage } from './pages/FotosPage';
import { ProfilePage } from './pages/ProfilePage';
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
  '/diario': {
    title: 'Diário — fr0ggyArt',
    description:
      'Notas de caderno, bastidores de desenho, reflexões e músicas do momento no diário pessoal de fr0ggyArt.',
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

type AppView =
  | { kind: 'page'; route: PageRoute; search?: string }
  | { kind: 'diary-entry'; slug: string }
  | { kind: 'profile'; username: string };

const PROFILE_PATH_RE = /^\/@([a-z0-9][a-z0-9._-]{2,23})$/i;
const DIARY_ENTRY_PATH_RE = /^\/diario\/([a-z0-9][a-z0-9-]{0,79})$/i;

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

function parseAppView(rawUrl: string): AppView | null {
  const [pathnamePart, searchPart = ''] = rawUrl.split('?');
  const normalized = pathnamePart.replace(/\/+$/, '') || '/';
  const search = searchPart ? `?${searchPart}` : '';
  if (
    normalized === '/' ||
    normalized === '/fotos' ||
    normalized === '/recomendacoes' ||
    normalized === '/diario' ||
    normalized === '/recados' ||
    normalized === '/sobre'
  ) {
    return {
      kind: 'page',
      route: normalized,
      ...((normalized === '/diario' || normalized === '/') && search
        ? { search }
        : {}),
    };
  }

  const diaryMatch = DIARY_ENTRY_PATH_RE.exec(normalized);
  if (diaryMatch) {
    return { kind: 'diary-entry', slug: diaryMatch[1].toLowerCase() };
  }

  const profileMatch = PROFILE_PATH_RE.exec(normalized);
  if (profileMatch) {
    return { kind: 'profile', username: profileMatch[1].toLowerCase() };
  }

  return null;
}

function isKnownPublicPath(pathname: string): boolean {
  return parseAppView(pathname) !== null;
}

function resolveAppView(pathname: string): AppView {
  return parseAppView(pathname) ?? { kind: 'page', route: '/' };
}

function getAppViewPath(view: AppView): string {
  if (view.kind === 'diary-entry') return `/diario/${view.slug}`;
  if (view.kind === 'profile') return `/@${view.username}`;
  return `${view.route}${view.search ?? ''}`;
}

function getAppViewNavRoute(view: AppView): PageRoute | null {
  if (view.kind === 'page') return view.route;
  if (view.kind === 'diary-entry') return '/diario';
  return null;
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
          <VisitorAuthProvider>
            <AppShell />
          </VisitorAuthProvider>
        </AdminAuthProvider>
      </EffectsPreferenceProvider>
    </ErrorBoundary>
  );
}

function AppShell() {
  const prefersReducedMotion = useReducedMotion();
  const { shouldReduceEffects } = useEffectsPreference();
  const [currentView, setCurrentView] = useState<AppView>(() =>
    resolveAppView(`${window.location.pathname}${window.location.search}`),
  );
  const [isStudioOpen, setIsStudioOpen] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [theme, setTheme] = useState<SiteTheme>(resolveInitialTheme);

  const navRoute = getAppViewNavRoute(currentView);
  const viewKey = getAppViewPath(currentView);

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
    const seo = isStudioOpen
      ? STUDIO_SEO
      : currentView.kind === 'profile'
        ? {
            title: `@${currentView.username} — fr0ggyArt`,
            description: `Ficha pública de @${currentView.username} no caderno de fr0ggyArt.`,
            robots: 'index, follow',
          }
        : currentView.kind === 'diary-entry'
          ? ROUTE_SEO['/diario']
          : ROUTE_SEO[currentView.route];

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
      const canonicalPath = getAppViewPath(currentView);
      const canonicalUrl = `${window.location.origin}${canonicalPath}`;
      upsertMetaTag('meta[property="og:url"]', 'property', 'og:url', canonicalUrl);
      let canonicalLink = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
      if (!canonicalLink) {
        canonicalLink = document.createElement('link');
        canonicalLink.setAttribute('rel', 'canonical');
        document.head.appendChild(canonicalLink);
      }
      canonicalLink.setAttribute('href', canonicalUrl);
    }
  }, [currentView, isStudioOpen]);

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

  const navigateToPath = useCallback((rawPath: string) => {
    const nextView = resolveAppView(rawPath);
    const nextPath = getAppViewPath(nextView);
    setIsStudioOpen(false);
    const currentFull = `${window.location.pathname}${window.location.search}`;
    if (currentFull !== nextPath) {
      window.history.pushState(null, '', nextPath);
    }
    setCurrentView(nextView);
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
  }, []);

  useEffect(() => {
    const handlePageShow = (event: PageTransitionEvent) => {
      if (event.persisted) {
        setIsLoading(false);
        void prefetchPublicPortfolio();
      }
    };

    const handlePopState = () => {
      if (!isKnownPublicPath(window.location.pathname)) {
        window.history.replaceState(null, '', '/');
      }
      setIsStudioOpen(false);
      setCurrentView(
        resolveAppView(`${window.location.pathname}${window.location.search}`),
      );
    };

    const handleCustomNavigate = (event: Event) => {
      const detail = (event as CustomEvent<{ path?: string }>).detail;
      if (detail && typeof detail.path === 'string') {
        navigateToPath(detail.path);
      }
    };

    window.addEventListener('pageshow', handlePageShow);
    window.addEventListener('popstate', handlePopState);
    window.addEventListener(APP_NAVIGATE_EVENT, handleCustomNavigate);
    return () => {
      window.removeEventListener('pageshow', handlePageShow);
      window.removeEventListener('popstate', handlePopState);
      window.removeEventListener(APP_NAVIGATE_EVENT, handleCustomNavigate);
    };
  }, [navigateToPath]);

  const handleNavigate = useCallback(
    (route: PageRoute) => {
      navigateToPath(route);
    },
    [navigateToPath],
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

      <AnimatePresence>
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

      {/* Acesso discreto à conta de visitante, sininho de notificações e seletor de cor/tinta */}
      {!isLoading && (
        <div className="absolute top-2 right-3 z-30 flex items-center gap-1.5 sm:fixed sm:top-11 sm:right-10 sm:gap-2 md:top-12 md:right-11">
          {!isStudioOpen && <VisitorNotificationsBell />}
          {!isStudioOpen && <VisitorAccountMenu />}
          <ThemeMenu theme={theme} onChange={setTheme} placement="corner" />
        </div>
      )}

      <div className="paper-sheet-grain relative flex min-h-dvh w-full flex-col items-center overflow-hidden bg-[var(--page-bg)] px-3.5 pt-2 pb-6 transition-colors duration-200 sm:px-14 sm:pt-11 sm:pb-10 md:px-16 md:pt-12 md:pb-11">
        {/* Borda animada de folha de caderno em 4 arestas de espessura fixa (nunca sobrepõe as abas em páginas altas) */}
        <NotebookFrame animated={!prefersReducedMotion && !shouldReduceEffects} />

        {/* Marca sutil de registro de folha de animação 2D no canto inferior esquerdo */}
        <CornerRegistrationMark className="bottom-10 left-10 md:bottom-11 md:left-11" />

        {!isStudioOpen && (
          <header className="relative z-10 w-full max-w-[900px] pt-10 sm:px-12 sm:pt-0 md:px-14">
            <SiteNav
              currentRoute={navRoute}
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
              : navRoute === '/fotos'
                ? 'max-w-[1040px] items-start pt-2.5 pb-4 sm:items-center sm:pt-5 sm:pb-6'
                : navRoute === '/recomendacoes'
                  ? 'max-w-[1000px] items-start pt-2.5 pb-4 sm:items-center sm:pt-5 sm:pb-6'
                  : currentView.kind === 'profile' || navRoute === '/diario'
                    ? 'max-w-[900px] items-start pt-2.5 pb-4 sm:pt-5 sm:pb-6'
                    : 'max-w-[900px] items-start pt-2.5 pb-4 sm:items-center sm:pt-5 sm:pb-6'
          }`}
        >
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={isStudioOpen ? 'studio' : viewKey}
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
              ) : currentView.kind === 'profile' ? (
                <ProfilePage username={currentView.username} />
              ) : currentView.kind === 'diary-entry' ? (
                <DiarioPage
                  activeSlug={currentView.slug}
                  onOpenAdmin={handleOpenStudio}
                />
              ) : currentView.route === '/diario' ? (
                <DiarioPage
                  initialSection={
                    new URLSearchParams(currentView.search ?? '').get('aba') ===
                    'caixinha'
                      ? 'caixinha'
                      : 'notas'
                  }
                  onOpenAdmin={handleOpenStudio}
                />
              ) : currentView.route === '/recomendacoes' ? (
                <RecomendacoesPage />
              ) : currentView.route === '/recados' ? (
                <RecadosPage />
              ) : currentView.route === '/fotos' ? (
                <FotosPage />
              ) : currentView.route === '/sobre' ? (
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
            currentRoute={navRoute}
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
