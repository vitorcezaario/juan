import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AnimatePresence,
  motion,
  useReducedMotion,
  useScroll,
  useSpring,
} from 'motion/react';
import {
  ArrowLeft,
  ArrowRight,
  Bookmark,
  BookOpen,
  Check,
  ChevronLeft,
  ChevronRight,
  HelpCircle,
  Link2,
  MessageCircle,
  Minimize2,
  PenLine,
  Pin,
  Search,
  Send,
  X,
} from 'lucide-react';
import {
  FIELD_LIMITS,
  fetchBlogPostBySlugOrId,
  markDiaryVisited,
  submitDiaryQuestion,
  subscribeMyBookmarks,
  subscribePublishedBlogPosts,
  subscribePublishedDiaryQuestions,
  toggleBlogPostLike,
  toggleUserBookmark,
  type BlogGalleryImage,
  type BlogPostRecord,
  type DiaryQuestionRecord,
} from '../lib/portfolioData';
import { useResolvedMediaUrl } from '../lib/mediaStore';
import {
  useVisitorAuth,
  dispatchAppNavigate,
} from '../contexts/VisitorAuthContext';
import { useAdminAuth } from '../contexts/AdminAuthContext';
import { useBodyScrollLock } from '../lib/useBodyScrollLock';
import { SketchBox, SketchDivider } from '../components/SketchPrimitives';
import { TactilePaperTilt } from '../components/TactilePaperTilt';
import { ItemCommentsSection } from '../components/ItemCommentsSection';
import { ArtistPreviewPlayer } from '../components/ArtistPreviewPlayer';
import { VisitorAvatar } from '../components/VisitorAvatar';

export type DiarySection = 'notas' | 'caixinha';

interface DiarioPageProps {
  activeSlug?: string | null;
  initialSection?: DiarySection;
  onOpenAdmin?: () => void;
}

function formatDiaryDate(timestamp: number): string {
  if (!Number.isFinite(timestamp) || timestamp <= 0) return '';
  try {
    return new Intl.DateTimeFormat('pt-BR', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    })
      .format(new Date(timestamp))
      .replace(/\.$/, '');
  } catch {
    return '';
  }
}

function estimateReadingMinutes(text: string): number {
  const words = text
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;
  return Math.max(1, Math.round(words / 185));
}

function getPostImages(post: BlogPostRecord): BlogGalleryImage[] {
  if (Array.isArray(post.gallery) && post.gallery.length > 0) {
    return post.gallery.filter((img) => Boolean(img?.url));
  }
  if (post.imageUrl) {
    return [
      {
        url: post.imageUrl,
        storagePath: post.storagePath,
        width: post.width,
        height: post.height,
        caption: '',
      },
    ];
  }
  return [];
}

/** Coração rabiscado à mão que preenche com tinta carmesim quando curtido */
function SketchHeartStamp({
  liked,
  className = 'h-[17px] w-[17px]',
}: {
  liked: boolean;
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      className={`overflow-visible transition-transform duration-150 ${liked ? 'scale-110' : ''} ${className}`}
      fill="none"
    >
      <path
        d="M 12.1 20.1 C 8.4 17.1, 4.1 13.7, 3.6 9.3 C 3.3 6.5, 5.4 4.5, 7.9 4.7 C 9.8 4.9, 11.2 6.2, 12.0 7.7 C 12.9 6.0, 14.5 4.6, 16.4 4.7 C 19.0 4.8, 20.8 6.9, 20.4 9.7 C 19.8 13.9, 15.6 17.3, 12.1 20.1 Z"
        fill={liked ? 'var(--page-accent)' : 'none'}
        fillOpacity={liked ? 0.24 : 0}
        stroke={liked ? 'var(--page-accent)' : 'var(--page-ink)'}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {liked && (
        <path
          d="M 7.6 10.6 C 9.2 12.4, 11.1 14.3, 12.2 16.2 M 16.1 9.5 C 14.8 11.2, 13.4 12.9, 12.1 14.8"
          stroke="var(--page-accent)"
          strokeWidth="1.5"
          strokeLinecap="round"
          opacity="0.85"
        />
      )}
    </svg>
  );
}

/** Caderninho aberto desenhado à mão para o cabeçalho do diário */
function SketchDiaryHeaderIcon() {
  return (
    <svg
      viewBox="0 0 28 24"
      aria-hidden="true"
      className="h-6 w-7 shrink-0 overflow-visible"
      fill="none"
    >
      <path
        d="M 3.2 5.4 C 7.2 4.3, 11.2 4.9, 13.8 6.6 L 13.9 19.4 C 11.1 17.8, 7.1 17.4, 3.4 18.6 Z"
        stroke="var(--page-ink)"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M 24.8 5.2 C 20.7 4.2, 16.8 4.9, 13.9 6.6 L 13.9 19.4 C 16.8 17.8, 20.9 17.5, 24.6 18.7 Z"
        stroke="var(--page-ink)"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M 6.0 9.6 L 11.2 9.9 M 6.1 13.1 L 10.7 13.3 M 16.9 9.8 L 21.8 9.5 M 16.9 13.2 L 21.2 13.0"
        stroke="var(--page-accent)"
        strokeWidth="1.35"
        strokeLinecap="round"
        opacity="0.8"
      />
    </svg>
  );
}

/** Barra fina de progresso de leitura no topo da janela */
function ReadingProgressBar() {
  const prefersReducedMotion = useReducedMotion();
  const { scrollYProgress } = useScroll();
  const smoothProgress = useSpring(scrollYProgress, {
    stiffness: 180,
    damping: 30,
    restDelta: 0.001,
  });

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-x-0 top-0 z-[75] h-[3px] bg-[var(--page-ink)]/10"
    >
      <motion.div
        style={{ scaleX: prefersReducedMotion ? scrollYProgress : smoothProgress }}
        className="h-full w-full origin-left bg-[var(--page-accent)]"
      />
    </div>
  );
}

/** Renderiza parágrafos e citações simples (> texto) usando bindings seguros do React */
function DiaryBodyProse({
  text,
  readingMode = false,
}: {
  text: string;
  readingMode?: boolean;
}) {
  const blocks = useMemo(() => {
    return text
      .split(/\n{2,}/)
      .map((chunk) => chunk.trim())
      .filter(Boolean);
  }, [text]);

  return (
    <div
      className={`flex flex-col ${readingMode ? 'max-w-[66ch] gap-5' : 'max-w-[68ch] gap-4'}`}
    >
      {blocks.map((block, index) => {
        if (block.startsWith('> ')) {
          const quoteText = block
            .split('\n')
            .map((line) => line.replace(/^>\s?/, ''))
            .join('\n');
          return (
            <blockquote
              key={index}
              className={`my-1 bg-[var(--page-surface)]/80 px-4 py-3 italic whitespace-pre-line text-[var(--page-ink-soft)] ${
                readingMode
                  ? 'text-[16px] leading-[1.82]'
                  : 'text-[15px] leading-[1.72]'
              }`}
            >
              “{quoteText}”
            </blockquote>
          );
        }
        return (
          <p
            key={index}
            className={`whitespace-pre-line break-words text-[var(--page-ink)]/94 ${
              readingMode
                ? 'text-[16.5px] leading-[1.86]'
                : 'text-[15.5px] leading-[1.74]'
            }`}
          >
            {block}
          </p>
        );
      })}
    </div>
  );
}

function DiaryThumbButton({
  image,
  alt,
  active,
  onSelect,
}: {
  image: BlogGalleryImage;
  alt: string;
  active: boolean;
  onSelect: () => void;
}) {
  const { resolvedUrl } = useResolvedMediaUrl(image.url, { preferDirect: true });
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [image.url, resolvedUrl]);

  if (!resolvedUrl || failed) return null;

  return (
    <button
      type="button"
      onClick={onSelect}
      aria-label={alt}
      aria-pressed={active}
      className={`relative h-14 w-14 shrink-0 cursor-pointer overflow-hidden border bg-[var(--page-surface)] p-0.5 transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--page-ink)] sm:h-16 sm:w-16 ${
        active
          ? 'border-[var(--page-accent)] shadow-[2px_2px_0_var(--page-hatch)]'
          : 'border-[var(--page-ink)]/30 opacity-75 hover:border-[var(--page-ink)] hover:opacity-100'
      }`}
    >
      <img
        src={resolvedUrl}
        alt={alt}
        loading="lazy"
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className="h-full w-full object-cover"
      />
    </button>
  );
}

function DiaryEntryGallery({
  images,
  postTitle,
  variant,
  onExpand,
}: {
  images: BlogGalleryImage[];
  postTitle: string;
  variant: BlogPostRecord['variant'];
  onExpand: (index: number) => void;
}) {
  const [activeIndex, setActiveIndex] = useState(0);
  const safeIndex = activeIndex < images.length ? activeIndex : 0;
  const current = images[safeIndex];
  const { resolvedUrl } = useResolvedMediaUrl(current?.url ?? '', {
    preferDirect: true,
  });
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [current?.url, resolvedUrl]);

  if (!current || !resolvedUrl || failed) return null;

  return (
    <div className="flex w-full max-w-[580px] flex-col gap-2.5">
      <TactilePaperTilt maxTilt={2.0} className="w-full">
        <button
          type="button"
          onClick={() => onExpand(safeIndex)}
          aria-label={`Ampliar imagem ${safeIndex + 1} de ${images.length} da entrada: ${postTitle}`}
          className="group block w-full cursor-zoom-in text-left focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--page-ink)]"
        >
          <SketchBox
            variant={variant}
            className="overflow-hidden bg-[var(--page-surface)] p-2.5 sm:p-3"
          >
            <img
              src={resolvedUrl}
              alt={current.caption || postTitle}
              loading="lazy"
              referrerPolicy="no-referrer"
              onError={() => setFailed(true)}
              className="max-h-[460px] w-full object-contain transition-transform duration-200 group-hover:scale-[1.01]"
            />
          </SketchBox>
        </button>
      </TactilePaperTilt>

      {(current.caption || images.length > 1) && (
        <div className="flex flex-wrap items-baseline justify-between gap-2 px-0.5 text-xs text-[var(--page-ink-soft)]">
          <span className="italic">
            {current.caption || `recorte ${safeIndex + 1} de ${images.length}`}
          </span>
          {images.length > 1 && (
            <span className="tabular-nums opacity-75">
              {safeIndex + 1} / {images.length}
            </span>
          )}
        </div>
      )}

      {images.length > 1 && (
        <div className="flex flex-wrap items-center gap-2 pt-0.5">
          {images.map((img, idx) => (
            <DiaryThumbButton
              key={`${img.url}-${idx}`}
              image={img}
              alt={img.caption || `${postTitle} — imagem ${idx + 1}`}
              active={idx === safeIndex}
              onSelect={() => setActiveIndex(idx)}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function ResolvedLightboxImage({
  image,
  fallbackAlt,
}: {
  image: BlogGalleryImage;
  fallbackAlt: string;
}) {
  const { resolvedUrl } = useResolvedMediaUrl(image.url, { preferDirect: true });
  if (!resolvedUrl) return null;
  return (
    <img
      src={resolvedUrl}
      alt={image.caption || fallbackAlt}
      referrerPolicy="no-referrer"
      className="max-h-[78dvh] max-w-[84vw] object-contain"
    />
  );
}

export function DiarioPage({
  activeSlug = null,
  initialSection = 'notas',
  onOpenAdmin,
}: DiarioPageProps) {
  const prefersReducedMotion = useReducedMotion();
  const { isSignedIn, openAuthModal, openProfileCard } = useVisitorAuth();
  const { isAdmin } = useAdminAuth();

  const [section, setSection] = useState<DiarySection>(initialSection);
  const [posts, setPosts] = useState<BlogPostRecord[]>([]);
  const [focusedPost, setFocusedPost] = useState<BlogPostRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Busca e filtro por tags no feed contínuo
  const [searchQuery, setSearchQuery] = useState('');
  const [activeTag, setActiveTag] = useState<string | null>(null);

  // Modo leitura focado (na página da nota)
  const [readingMode, setReadingMode] = useState(false);

  // Curtidas, salvos e comentários
  const [expandedComments, setExpandedComments] = useState<
    Record<string, boolean>
  >({});
  const [likingIds, setLikingIds] = useState<Record<string, boolean>>({});
  const [bookmarkingIds, setBookmarkingIds] = useState<Record<string, boolean>>(
    {},
  );
  const [savedBlogIds, setSavedBlogIds] = useState<Set<string>>(new Set());
  const [actionError, setActionError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Lightbox multi-imagem navegável
  const [lightbox, setLightbox] = useState<{
    images: BlogGalleryImage[];
    index: number;
    postTitle: string;
  } | null>(null);

  // Caixinha de perguntas (Q&A)
  const [questions, setQuestions] = useState<DiaryQuestionRecord[]>([]);
  const [questionsLoading, setQuestionsLoading] = useState(true);
  const [questionDraft, setQuestionDraft] = useState('');
  const [sendingQuestion, setSendingQuestion] = useState(false);
  const [questionFeedback, setQuestionFeedback] = useState<string | null>(null);
  const [questionError, setQuestionError] = useState<string | null>(null);

  useBodyScrollLock(Boolean(lightbox));

  // Sincroniza aba inicial quando vem da URL (?aba=caixinha)
  useEffect(() => {
    setSection(initialSection);
  }, [initialSection]);

  // Limpa o marcador discreto de novidade ao abrir o Diário
  useEffect(() => {
    markDiaryVisited();
  }, [activeSlug, posts.length]);

  // Assina favoritos do visitante
  useEffect(() => {
    return subscribeMyBookmarks(({ blogIds }) => {
      setSavedBlogIds(blogIds);
    });
  }, []);

  // Mantém a lista publicada sincronizada (usada no feed e para nota anterior/próxima)
  useEffect(() => {
    const unsub = subscribePublishedBlogPosts(
      (items) => {
        setPosts(items);
        if (!activeSlug) {
          setLoading(false);
          setError(null);
        }
      },
      (err) => {
        if (!activeSlug) {
          setError(err.message);
          setLoading(false);
        }
      },
    );
    return unsub;
  }, [activeSlug]);

  // Carrega entrada única quando há slug ativo
  useEffect(() => {
    if (!activeSlug) {
      setFocusedPost(null);
      setReadingMode(false);
      return;
    }

    let active = true;
    setLoading(true);
    setError(null);
    void fetchBlogPostBySlugOrId(activeSlug)
      .then((post) => {
        if (!active) return;
        if (!post) {
          setError('Esta página do diário não foi encontrada.');
          setFocusedPost(null);
        } else {
          setFocusedPost(post);
        }
      })
      .catch((err) => {
        if (!active) return;
        setError(
          err instanceof Error
            ? err.message
            : 'Não foi possível carregar esta entrada do diário.',
        );
        setFocusedPost(null);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [activeSlug]);

  // Assina perguntas respondidas da caixinha
  useEffect(() => {
    const unsub = subscribePublishedDiaryQuestions(
      (items) => {
        setQuestions(items);
        setQuestionsLoading(false);
      },
      () => {
        setQuestionsLoading(false);
      },
    );
    return unsub;
  }, []);

  // Navegação de teclado do lightbox multi-imagem
  useEffect(() => {
    if (!lightbox) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setLightbox(null);
      } else if (event.key === 'ArrowRight' && lightbox.images.length > 1) {
        setLightbox((prev) =>
          prev
            ? { ...prev, index: (prev.index + 1) % prev.images.length }
            : null,
        );
      } else if (event.key === 'ArrowLeft' && lightbox.images.length > 1) {
        setLightbox((prev) =>
          prev
            ? {
                ...prev,
                index:
                  (prev.index - 1 + prev.images.length) % prev.images.length,
              }
            : null,
        );
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [lightbox]);

  const handleSelectSection = (next: DiarySection) => {
    setSection(next);
    if (typeof window !== 'undefined' && !activeSlug) {
      const targetUrl = next === 'caixinha' ? '/diario?aba=caixinha' : '/diario';
      window.history.replaceState(null, '', targetUrl);
    }
  };

  // Tags únicas disponíveis nos posts publicados
  const availableTags = useMemo(() => {
    const counts = new Map<string, number>();
    for (const post of posts) {
      for (const rawTag of post.tags ?? []) {
        const tag = rawTag.trim().toLowerCase();
        if (!tag) continue;
        counts.set(tag, (counts.get(tag) ?? 0) + 1);
      }
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([tag]) => tag);
  }, [posts]);

  // Feed filtrado por busca textual + tag
  const filteredPosts = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return posts.filter((post) => {
      if (activeTag) {
        const hasTag = (post.tags ?? []).some(
          (t) => t.trim().toLowerCase() === activeTag,
        );
        if (!hasTag) return false;
      }
      if (!query) return true;
      const haystack = [
        post.title,
        post.body,
        post.mood,
        post.listeningTo,
        ...(post.tags ?? []),
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(query);
    });
  }, [posts, searchQuery, activeTag]);

  // Entrada anterior e próxima no modo de página única
  const adjacentEntries = useMemo(() => {
    if (!focusedPost || posts.length < 2) {
      return { newer: null as BlogPostRecord | null, older: null as BlogPostRecord | null };
    }
    const idx = posts.findIndex((item) => item.id === focusedPost.id);
    if (idx === -1) {
      return { newer: null, older: null };
    }
    return {
      newer: idx > 0 ? posts[idx - 1] : null,
      older: idx < posts.length - 1 ? posts[idx + 1] : null,
    };
  }, [focusedPost, posts]);

  const handleToggleLike = useCallback(
    async (post: BlogPostRecord) => {
      if (likingIds[post.id]) return;
      if (!isSignedIn) {
        openAuthModal(
          'login',
          'Entre ou crie uma conta rápida para curtir as entradas do diário.',
        );
        return;
      }

      setActionError(null);
      const nextLiked = !post.likedByMe;
      const nextCount = Math.max(0, post.likeCount + (nextLiked ? 1 : -1));

      const applyLocal = (liked: boolean, likeCount: number) => {
        setPosts((prev) =>
          prev.map((item) =>
            item.id === post.id ? { ...item, likedByMe: liked, likeCount } : item,
          ),
        );
        setFocusedPost((prev) =>
          prev && prev.id === post.id
            ? { ...prev, likedByMe: liked, likeCount }
            : prev,
        );
      };

      applyLocal(nextLiked, nextCount);
      setLikingIds((prev) => ({ ...prev, [post.id]: true }));

      try {
        const res = await toggleBlogPostLike(post.id);
        applyLocal(res.liked, res.likeCount);
      } catch (err) {
        applyLocal(post.likedByMe, post.likeCount);
        setActionError(
          err instanceof Error
            ? err.message
            : 'Não foi possível registrar sua curtida agora.',
        );
      } finally {
        setLikingIds((prev) => ({ ...prev, [post.id]: false }));
      }
    },
    [isSignedIn, likingIds, openAuthModal],
  );

  const handleToggleBookmark = useCallback(
    async (post: BlogPostRecord) => {
      if (bookmarkingIds[post.id]) return;
      if (!isSignedIn) {
        openAuthModal(
          'login',
          'Entre ou crie uma conta rápida para salvar notas do diário na sua ficha.',
        );
        return;
      }

      setActionError(null);
      setBookmarkingIds((prev) => ({ ...prev, [post.id]: true }));
      try {
        const res = await toggleUserBookmark('blog', post.id);
        setFocusedPost((prev) =>
          prev && prev.id === post.id
            ? { ...prev, bookmarkedByMe: res.bookmarked }
            : prev,
        );
      } catch (err) {
        setActionError(
          err instanceof Error
            ? err.message
            : 'Não foi possível atualizar seus salvos agora.',
        );
      } finally {
        setBookmarkingIds((prev) => ({ ...prev, [post.id]: false }));
      }
    },
    [bookmarkingIds, isSignedIn, openAuthModal],
  );

  const handleCopyPermalink = async (post: BlogPostRecord) => {
    const url = `${window.location.origin}/diario/${encodeURIComponent(post.slug)}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedId(post.id);
      window.setTimeout(() => {
        setCopiedId((current) => (current === post.id ? null : current));
      }, 2000);
    } catch {
      dispatchAppNavigate(`/diario/${post.slug}`);
    }
  };

  const handleSubmitQuestion = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!isSignedIn) {
      openAuthModal(
        'login',
        'Entre ou crie uma conta rápida para enviar uma pergunta ao artista.',
      );
      return;
    }

    const trimmed = questionDraft.trim();
    if (trimmed.length < 4) {
      setQuestionError('Escreva uma pergunta um pouquinho maior.');
      return;
    }

    setSendingQuestion(true);
    setQuestionError(null);
    setQuestionFeedback(null);
    try {
      await submitDiaryQuestion(trimmed);
      setQuestionDraft('');
      setQuestionFeedback(
        'Pergunta enviada ao caderno do artista! Quando ele responder, você recebe um aviso no sininho.',
      );
    } catch (err) {
      setQuestionError(
        err instanceof Error
          ? err.message
          : 'Não foi possível enviar sua pergunta agora.',
      );
    } finally {
      setSendingQuestion(false);
    }
  };

  const handleClickTag = (tag: string, isFocused: boolean) => {
    const normalized = tag.trim().toLowerCase();
    if (isFocused) {
      setActiveTag(normalized);
      setSection('notas');
      dispatchAppNavigate('/diario');
      return;
    }
    setActiveTag((current) => (current === normalized ? null : normalized));
  };

  const renderEntry = (post: BlogPostRecord, isFocused: boolean) => {
    const dateLabel = formatDiaryDate(post.createdAt);
    const readMinutes = estimateReadingMinutes(post.body);
    const commentsOpen =
      (isFocused && !readingMode) || Boolean(expandedComments[post.id]);
    const images = getPostImages(post);
    const isBookmarked =
      isSignedIn &&
      (savedBlogIds.has(post.id) || Boolean(post.bookmarkedByMe));

    return (
      <article
        key={post.id}
        className={`flex w-full flex-col gap-4 py-2 sm:gap-5 ${
          isFocused && readingMode ? 'mx-auto max-w-[66ch] py-4 sm:py-6' : ''
        }`}
      >
        <header className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[var(--page-ink-soft)]">
            {post.pinned && (
              <>
                <span className="inline-flex items-center gap-1 font-medium text-[var(--page-accent)]">
                  <Pin className="h-3 w-3" aria-hidden="true" />
                  <span>fixado</span>
                </span>
                <span aria-hidden="true" className="opacity-40">
                  ·
                </span>
              </>
            )}
            {dateLabel && (
              <time
                dateTime={new Date(post.createdAt).toISOString()}
                className="tabular-nums"
              >
                {dateLabel}
              </time>
            )}
            <span aria-hidden="true" className="opacity-40">
              ·
            </span>
            <span className="tabular-nums">~{readMinutes} min de leitura</span>
            {post.mood && (
              <>
                <span aria-hidden="true" className="opacity-40">
                  ·
                </span>
                <span>humor: {post.mood}</span>
              </>
            )}
            {post.listeningTo && (
              <>
                <span aria-hidden="true" className="opacity-40">
                  ·
                </span>
                <span>ouvindo: {post.listeningTo}</span>
              </>
            )}
          </div>

          {isFocused ? (
            <h1
              className={`font-sketch text-balance text-[var(--page-ink)] ${
                readingMode
                  ? 'text-[28px] leading-[1.18] sm:text-[36px]'
                  : 'text-[26px] leading-[1.2] sm:text-[32px]'
              }`}
            >
              {post.title}
            </h1>
          ) : (
            <h2 className="font-sketch text-[23px] leading-[1.24] text-balance text-[var(--page-ink)] sm:text-[27px]">
              <a
                href={`/diario/${post.slug}`}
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
                  dispatchAppNavigate(`/diario/${post.slug}`);
                }}
                className="underline-offset-4 transition-colors hover:text-[var(--page-accent)] hover:underline"
              >
                {post.title}
              </a>
            </h2>
          )}

          {post.tags && post.tags.length > 0 && (
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 pt-0.5">
              {post.tags.map((tag) => {
                const normalized = tag.trim().toLowerCase();
                const selected = !isFocused && activeTag === normalized;
                return (
                  <button
                    key={normalized}
                    type="button"
                    onClick={() => handleClickTag(normalized, isFocused)}
                    className={`cursor-pointer text-xs underline-offset-3 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--page-ink)] ${
                      selected
                        ? 'text-[var(--page-accent)] underline'
                        : 'text-[var(--page-ink-soft)] hover:text-[var(--page-accent)] hover:underline'
                    }`}
                  >
                    #{normalized}
                  </button>
                );
              })}
            </div>
          )}
        </header>

        {images.length > 0 && (
          <DiaryEntryGallery
            images={images}
            postTitle={post.title}
            variant={post.variant}
            onExpand={(index) =>
              setLightbox({ images, index, postTitle: post.title })
            }
          />
        )}

        {post.previewTrack && (
          <div className="w-full max-w-[540px]">
            <ArtistPreviewPlayer
              track={post.previewTrack}
              fallbackArtist={post.listeningTo}
            />
          </div>
        )}

        <DiaryBodyProse text={post.body} readingMode={isFocused && readingMode} />

        {/* Rodapé tátil da entrada: curtir + salvar + comentários + abrir foco + link */}
        <footer className="flex flex-wrap items-center gap-x-3 gap-y-2 pt-1">
          <button
            type="button"
            disabled={Boolean(likingIds[post.id])}
            onClick={() => void handleToggleLike(post)}
            aria-pressed={post.likedByMe}
            className={`inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 px-2.5 py-1 text-sm whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--page-ink)] ${
              post.likedByMe
                ? 'sketch-stamp-btn-secondary border-[var(--page-accent)] text-[var(--page-accent)]'
                : 'sketch-stamp-btn-secondary text-[var(--page-ink)]'
            }`}
          >
            <SketchHeartStamp liked={post.likedByMe} />
            <span className="font-sketch text-[14px] leading-none">
              {post.likedByMe ? 'curtido' : 'curtir'}
            </span>
            {post.likeCount > 0 && (
              <span className="text-xs tabular-nums opacity-80">
                · {post.likeCount}
              </span>
            )}
          </button>

          <button
            type="button"
            disabled={Boolean(bookmarkingIds[post.id])}
            onClick={() => void handleToggleBookmark(post)}
            aria-pressed={isBookmarked}
            className={`sketch-stamp-btn-secondary inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 px-2.5 py-1 text-sm whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--page-ink)] ${
              isBookmarked
                ? 'border-[var(--page-accent)] text-[var(--page-accent)]'
                : 'text-[var(--page-ink)]'
            }`}
          >
            <Bookmark
              className={`h-3.5 w-3.5 ${isBookmarked ? 'fill-current' : ''}`}
              aria-hidden="true"
            />
            <span className="font-sketch text-[14px] leading-none">
              {isBookmarked ? 'salvo' : 'salvar'}
            </span>
          </button>

          {!isFocused && (
            <button
              type="button"
              onClick={() =>
                setExpandedComments((prev) => ({
                  ...prev,
                  [post.id]: !prev[post.id],
                }))
              }
              aria-expanded={commentsOpen}
              className="sketch-stamp-btn-secondary inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 px-3 py-1 whitespace-nowrap"
            >
              <MessageCircle
                className="h-3.5 w-3.5 text-[var(--page-ink)]"
                aria-hidden="true"
              />
              <span className="font-sketch text-[14px] leading-none">
                {commentsOpen ? 'esconder conversa' : 'comentários'}
              </span>
              {post.commentCount > 0 && (
                <span className="text-xs tabular-nums opacity-80">
                  · {post.commentCount}
                </span>
              )}
            </button>
          )}

          {!isFocused && (
            <button
              type="button"
              onClick={() => {
                setReadingMode(true);
                dispatchAppNavigate(`/diario/${post.slug}`);
              }}
              className="inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 px-1.5 text-xs whitespace-nowrap text-[var(--page-ink-soft)] transition-colors hover:text-[var(--page-ink)]"
            >
              <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
              <span>ler focado</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => void handleCopyPermalink(post)}
            className="inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 px-1.5 text-xs whitespace-nowrap text-[var(--page-ink-soft)] transition-colors hover:text-[var(--page-ink)]"
          >
            {copiedId === post.id ? (
              <>
                <Check
                  className="h-3.5 w-3.5 text-[var(--page-accent)]"
                  aria-hidden="true"
                />
                <span className="text-[var(--page-accent)]">link copiado</span>
              </>
            ) : (
              <>
                <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>copiar link</span>
              </>
            )}
          </button>
        </footer>

        <AnimatePresence initial={false}>
          {commentsOpen && (
            <motion.div
              key={`comments-${post.id}`}
              initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -4 }}
              transition={{ duration: 0.15, ease: [0.16, 1, 0.3, 1] }}
              className="pt-2"
            >
              <SketchBox
                variant="b"
                className="bg-[var(--page-surface)]/85 px-4 py-4 sm:px-5 sm:py-5"
              >
                <ItemCommentsSection
                  targetType="blog"
                  targetId={post.id}
                  heading="conversa sobre esta página"
                  emptyMessage="ninguém comentou ainda — puxe assunto por aqui."
                  compact={!isFocused}
                />
              </SketchBox>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Navegação entre notas quando estiver lendo uma entrada específica */}
        {isFocused && (adjacentEntries.newer || adjacentEntries.older) && (
          <nav
            aria-label="Outras páginas do diário"
            className="mt-4 flex flex-col gap-3 pt-2"
          >
            <SketchDivider orientation="horizontal" variant="a" dashed className="opacity-45" />
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {adjacentEntries.newer ? (
                <button
                  type="button"
                  onClick={() =>
                    dispatchAppNavigate(`/diario/${adjacentEntries.newer!.slug}`)
                  }
                  className="sketch-note-slip group flex cursor-pointer flex-col items-start gap-1 px-4 py-3 text-left transition-colors hover:border-[var(--page-ink)]"
                >
                  <span className="inline-flex items-center gap-1 text-xs text-[var(--page-ink-soft)]">
                    <ArrowLeft className="h-3 w-3" aria-hidden="true" />
                    <span>nota mais recente</span>
                  </span>
                  <span className="font-sketch text-[15px] leading-snug text-[var(--page-ink)] group-hover:text-[var(--page-accent)]">
                    {adjacentEntries.newer.title}
                  </span>
                </button>
              ) : (
                <div className="hidden sm:block" />
              )}

              {adjacentEntries.older && (
                <button
                  type="button"
                  onClick={() =>
                    dispatchAppNavigate(`/diario/${adjacentEntries.older!.slug}`)
                  }
                  className="sketch-note-slip group flex cursor-pointer flex-col items-end gap-1 px-4 py-3 text-right transition-colors hover:border-[var(--page-ink)]"
                >
                  <span className="inline-flex items-center gap-1 text-xs text-[var(--page-ink-soft)]">
                    <span>nota anterior</span>
                    <ArrowRight className="h-3 w-3" aria-hidden="true" />
                  </span>
                  <span className="font-sketch text-[15px] leading-snug text-[var(--page-ink)] group-hover:text-[var(--page-accent)]">
                    {adjacentEntries.older.title}
                  </span>
                </button>
              )}
            </div>
          </nav>
        )}
      </article>
    );
  };

  const showReadingProgress = Boolean(activeSlug && focusedPost);

  return (
    <section
      aria-label="Diário do artista"
      className={`mx-auto flex w-full flex-col gap-6 py-2 sm:py-4 ${
        readingMode && activeSlug ? 'max-w-[700px]' : 'max-w-[740px]'
      }`}
    >
      {showReadingProgress && <ReadingProgressBar />}

      {/* Cabeçalho editorial do diário */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-col gap-1">
          {activeSlug ? (
            <button
              type="button"
              onClick={() => {
                setReadingMode(false);
                dispatchAppNavigate('/diario');
              }}
              className="font-sketch inline-flex w-fit cursor-pointer items-center gap-1.5 text-[15px] text-[var(--page-ink-soft)] transition-colors hover:text-[var(--page-accent)]"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>voltar ao diário</span>
            </button>
          ) : (
            <>
              <div className="flex items-center gap-2.5">
                <SketchDiaryHeaderIcon />
                <h1 className="font-sketch text-[26px] leading-none text-[var(--page-ink)] sm:text-[30px]">
                  diário
                </h1>
              </div>
              <p className="text-sm leading-relaxed text-[var(--page-ink-soft)]">
                Anotações de processo, rascunhos, músicas no fone e conversas direto do caderno.
              </p>
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {activeSlug && focusedPost && (
            <button
              type="button"
              onClick={() => setReadingMode((prev) => !prev)}
              aria-pressed={readingMode}
              className={`sketch-stamp-btn-secondary font-sketch inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 px-3 py-1 text-[13.5px] whitespace-nowrap ${
                readingMode
                  ? 'border-[var(--page-accent)] text-[var(--page-accent)]'
                  : ''
              }`}
            >
              {readingMode ? (
                <>
                  <Minimize2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>sair do modo leitura</span>
                </>
              ) : (
                <>
                  <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>modo leitura</span>
                </>
              )}
            </button>
          )}

          {isAdmin && onOpenAdmin && !(activeSlug && readingMode) && (
            <button
              type="button"
              onClick={onOpenAdmin}
              className="sketch-stamp-btn-secondary font-sketch inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 px-3.5 py-1 text-[14px] whitespace-nowrap"
            >
              <PenLine className="h-3.5 w-3.5" aria-hidden="true" />
              <span>escrever no estúdio</span>
            </button>
          )}
        </div>
      </div>

      {/* Alternador entre Notas do Diário e Caixinha de Perguntas */}
      {!activeSlug && (
        <div
          role="tablist"
          aria-label="Seções do diário"
          className="flex flex-wrap items-center gap-2 border-b border-dashed border-[var(--page-ink)]/25 pb-3"
        >
          <button
            type="button"
            role="tab"
            aria-selected={section === 'notas'}
            onClick={() => handleSelectSection('notas')}
            className={`font-sketch inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 px-3.5 py-1 text-[14.5px] transition-colors ${
              section === 'notas'
                ? 'sketch-stamp-btn'
                : 'sketch-stamp-btn-secondary text-[var(--page-ink-soft)] hover:text-[var(--page-ink)]'
            }`}
          >
            <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
            <span>notas</span>
            {posts.length > 0 && (
              <span className="text-xs tabular-nums opacity-75">
                · {posts.length}
              </span>
            )}
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={section === 'caixinha'}
            onClick={() => handleSelectSection('caixinha')}
            className={`font-sketch inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 px-3.5 py-1 text-[14.5px] transition-colors ${
              section === 'caixinha'
                ? 'sketch-stamp-btn'
                : 'sketch-stamp-btn-secondary text-[var(--page-ink-soft)] hover:text-[var(--page-ink)]'
            }`}
          >
            <HelpCircle className="h-3.5 w-3.5" aria-hidden="true" />
            <span>caixinha de perguntas</span>
            {questions.length > 0 && (
              <span className="text-xs tabular-nums opacity-75">
                · {questions.length}
              </span>
            )}
          </button>
        </div>
      )}

      {actionError && (
        <p role="alert" className="text-xs font-medium text-[var(--page-accent)]">
          {actionError}
        </p>
      )}

      {/* Conteúdo principal */}
      {activeSlug ? (
        loading ? (
          <div className="flex flex-col gap-5 py-4">
            <div className="h-6 w-2/3 animate-pulse bg-[var(--page-ink)]/10" />
            <div className="h-4 w-full animate-pulse bg-[var(--page-ink)]/8" />
            <div className="h-4 w-5/6 animate-pulse bg-[var(--page-ink)]/8" />
          </div>
        ) : error || !focusedPost ? (
          <div className="sketch-note-slip flex flex-col gap-2 px-5 py-4">
            <p className="font-sketch text-base text-[var(--page-ink)]">
              {error || 'Esta página do diário não foi encontrada.'}
            </p>
            <button
              type="button"
              onClick={() => dispatchAppNavigate('/diario')}
              className="sketch-stamp-btn-secondary font-sketch mt-1 inline-flex w-fit cursor-pointer items-center px-3.5 py-1 text-sm"
            >
              ver todas as páginas do diário
            </button>
          </div>
        ) : (
          renderEntry(focusedPost, true)
        )
      ) : section === 'caixinha' ? (
        /* ================================================================
         * Seção: Caixinha de Perguntas do Artista (Q&A)
         * ================================================================ */
        <div className="flex flex-col gap-6">
          <SketchBox
            variant="a"
            className="bg-[var(--page-surface)]/90 px-4 py-4 sm:px-5 sm:py-5"
          >
            <div className="flex flex-col gap-3">
              <div className="flex flex-col gap-1">
                <h2 className="font-sketch text-[20px] leading-tight text-[var(--page-ink)]">
                  mande uma pergunta pro caderno
                </h2>
                <p className="text-sm leading-relaxed text-[var(--page-ink-soft)]">
                  Curioso sobre materiais, processo de desenho, música ou bastidores? Mande sua pergunta — quando o artista responder, ela aparece aqui e avisa no seu sininho.
                </p>
              </div>

              {isSignedIn ? (
                <form
                  onSubmit={(e) => void handleSubmitQuestion(e)}
                  className="flex flex-col gap-3"
                >
                  <textarea
                    value={questionDraft}
                    onChange={(e) => {
                      setQuestionDraft(e.target.value);
                      if (questionError) setQuestionError(null);
                    }}
                    maxLength={FIELD_LIMITS.diaryQuestionMax}
                    rows={3}
                    placeholder="Escreva sua pergunta para o artista..."
                    aria-label="Sua pergunta para o artista"
                    className="w-full resize-y border border-[var(--page-ink)]/35 bg-[var(--page-bg)]/60 px-3 py-2.5 text-sm leading-relaxed text-[var(--page-ink)] placeholder:text-[var(--page-ink-soft)]/70 focus:border-[var(--page-ink)] focus:outline-none"
                  />

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs tabular-nums text-[var(--page-ink-soft)]">
                      {questionDraft.trim().length} / {FIELD_LIMITS.diaryQuestionMax}
                    </span>

                    <button
                      type="submit"
                      disabled={sendingQuestion || questionDraft.trim().length < 4}
                      className="sketch-stamp-btn font-sketch inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 px-4 py-1 text-[14px] disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <Send className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>
                        {sendingQuestion ? 'enviando...' : 'enviar pergunta'}
                      </span>
                    </button>
                  </div>

                  {questionError && (
                    <p role="alert" className="text-xs text-[var(--page-accent)]">
                      {questionError}
                    </p>
                  )}
                  {questionFeedback && (
                    <p
                      role="status"
                      className="text-xs text-[var(--page-ink)]"
                    >
                      {questionFeedback}
                    </p>
                  )}
                </form>
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-dashed border-[var(--page-ink)]/20 pt-3">
                  <p className="text-xs text-[var(--page-ink-soft)]">
                    Entre com sua conta de visitante para mandar perguntas e receber aviso quando forem respondidas.
                  </p>
                  <button
                    type="button"
                    onClick={() =>
                      openAuthModal(
                        'login',
                        'Entre ou crie uma conta rápida para mandar uma pergunta na caixinha do diário.',
                      )
                    }
                    className="sketch-stamp-btn font-sketch inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 px-4 py-1 text-[14px]"
                  >
                    <span>entrar para perguntar</span>
                  </button>
                </div>
              )}
            </div>
          </SketchBox>

          {questionsLoading ? (
            <div className="flex flex-col gap-4 py-2">
              <div className="h-24 w-full animate-pulse bg-[var(--page-ink)]/8" />
              <div className="h-24 w-full animate-pulse bg-[var(--page-ink)]/8" />
            </div>
          ) : questions.length === 0 ? (
            <div className="sketch-note-slip flex flex-col gap-1.5 px-5 py-5">
              <p className="font-sketch text-base text-[var(--page-ink)]">
                a caixinha ainda está esperando a primeira resposta...
              </p>
              <p className="text-sm text-[var(--page-ink-soft)]">
                Assim que o artista responder às perguntas enviadas, a conversa aparece aqui.
              </p>
            </div>
          ) : (
            <div className="flex flex-col gap-4">
              {questions.map((item, idx) => (
                <article
                  key={item.id}
                  className="sketch-note-slip flex flex-col gap-3 px-4 py-4 sm:px-5 sm:py-5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => openProfileCard(item.authorUsername)}
                      className="group inline-flex cursor-pointer items-center gap-2 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--page-ink)]"
                    >
                      <VisitorAvatar
                        src={item.authorAvatarUrl}
                        name={item.authorDisplayName}
                        username={item.authorUsername}
                        size="xs"
                        frame="sketch"
                      />
                      <span className="text-xs text-[var(--page-ink-soft)] group-hover:text-[var(--page-accent)] group-hover:underline">
                        @{item.authorUsername} perguntou
                      </span>
                    </button>
                    {item.createdAt > 0 && (
                      <time
                        dateTime={new Date(item.createdAt).toISOString()}
                        className="text-xs tabular-nums text-[var(--page-ink-soft)]"
                      >
                        {formatDiaryDate(item.createdAt)}
                      </time>
                    )}
                  </div>

                  <p className="font-sketch text-[18px] leading-snug whitespace-pre-line text-[var(--page-ink)]">
                    “{item.question}”
                  </p>

                  <SketchDivider
                    orientation="horizontal"
                    variant={idx % 2 === 0 ? 'a' : 'b'}
                    dashed
                    className="opacity-35"
                  />

                  <div className="flex flex-col gap-1.5">
                    <div className="flex flex-wrap items-center gap-x-2 text-xs text-[var(--page-accent)]">
                      <span>resposta do artista</span>
                      {item.answeredAt > 0 && (
                        <>
                          <span aria-hidden="true" className="opacity-45">
                            ·
                          </span>
                          <time
                            dateTime={new Date(item.answeredAt).toISOString()}
                            className="tabular-nums text-[var(--page-ink-soft)]"
                          >
                            {formatDiaryDate(item.answeredAt)}
                          </time>
                        </>
                      )}
                    </div>
                    <p className="text-[15px] leading-[1.72] whitespace-pre-line text-[var(--page-ink)]/92">
                      {item.answer}
                    </p>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      ) : loading ? (
        <div className="flex flex-col gap-5 py-4">
          <div className="h-6 w-2/3 animate-pulse bg-[var(--page-ink)]/10" />
          <div className="h-4 w-full animate-pulse bg-[var(--page-ink)]/8" />
          <div className="h-4 w-5/6 animate-pulse bg-[var(--page-ink)]/8" />
        </div>
      ) : error ? (
        <div className="sketch-note-slip flex flex-col gap-2 px-5 py-4">
          <p className="font-sketch text-base text-[var(--page-ink)]">{error}</p>
        </div>
      ) : posts.length === 0 ? (
        <div className="sketch-note-slip flex flex-col items-start gap-2.5 px-5 py-6">
          <p className="font-sketch text-lg text-[var(--page-ink)]">
            as primeiras páginas do diário ainda estão secando...
          </p>
          <p className="text-sm leading-relaxed text-[var(--page-ink-soft)]">
            Logo mais entram anotações de processo, rascunhos de caderno e textos do artista por aqui.
          </p>
          {isAdmin && onOpenAdmin && (
            <button
              type="button"
              onClick={onOpenAdmin}
              className="sketch-stamp-btn font-sketch mt-1 inline-flex min-h-[38px] cursor-pointer items-center gap-2 px-4 py-1 text-[14.5px]"
            >
              <PenLine className="h-3.5 w-3.5" aria-hidden="true" />
              <span>escrever primeira página</span>
            </button>
          )}
        </div>
      ) : (
        /* ================================================================
         * Seção: Feed contínuo de notas com busca e filtro por tags
         * ================================================================ */
        <div className="flex flex-col gap-5">
          {/* Barra de busca + tags */}
          <div className="flex flex-col gap-3">
            <div className="relative flex items-center">
              <Search
                className="pointer-events-none absolute left-3 h-4 w-4 text-[var(--page-ink-soft)]"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="buscar notas por título, humor, música ou assunto..."
                aria-label="Buscar entradas no diário"
                className="min-h-[42px] w-full border border-[var(--page-ink)]/30 bg-[var(--page-surface)]/75 py-2 pr-9 pl-9 text-sm text-[var(--page-ink)] placeholder:text-[var(--page-ink-soft)]/70 focus:border-[var(--page-ink)] focus:outline-none"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Limpar busca"
                  className="absolute right-2 inline-flex h-7 w-7 cursor-pointer items-center justify-center text-[var(--page-ink-soft)] hover:text-[var(--page-ink)]"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )}
            </div>

            {availableTags.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setActiveTag(null)}
                  aria-pressed={activeTag === null}
                  className={`cursor-pointer border px-2.5 py-1 text-xs transition-colors ${
                    activeTag === null
                      ? 'border-[var(--page-ink)] bg-[var(--page-ink)] text-[var(--page-bg)]'
                      : 'border-[var(--page-ink)]/25 bg-[var(--page-surface)]/70 text-[var(--page-ink-soft)] hover:border-[var(--page-ink)] hover:text-[var(--page-ink)]'
                  }`}
                >
                  todas
                </button>
                {availableTags.map((tag) => {
                  const selected = activeTag === tag;
                  return (
                    <button
                      key={tag}
                      type="button"
                      onClick={() =>
                        setActiveTag((current) => (current === tag ? null : tag))
                      }
                      aria-pressed={selected}
                      className={`cursor-pointer border px-2.5 py-1 text-xs transition-colors ${
                        selected
                          ? 'border-[var(--page-accent)] bg-[var(--page-accent)] text-[var(--page-bg)]'
                          : 'border-[var(--page-ink)]/25 bg-[var(--page-surface)]/70 text-[var(--page-ink-soft)] hover:border-[var(--page-ink)] hover:text-[var(--page-ink)]'
                      }`}
                    >
                      #{tag}
                    </button>
                  );
                })}
              </div>
            )}

            {(searchQuery.trim() || activeTag) && (
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--page-ink-soft)]">
                <span>
                  {filteredPosts.length}{' '}
                  {filteredPosts.length === 1
                    ? 'nota encontrada'
                    : 'notas encontradas'}
                  {activeTag ? ` em #${activeTag}` : ''}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setActiveTag(null);
                  }}
                  className="cursor-pointer underline underline-offset-2 hover:text-[var(--page-accent)]"
                >
                  limpar filtros
                </button>
              </div>
            )}
          </div>

          {filteredPosts.length === 0 ? (
            <div className="sketch-note-slip flex flex-col items-start gap-2 px-5 py-5">
              <p className="font-sketch text-base text-[var(--page-ink)]">
                nenhuma página combinou com esse filtro.
              </p>
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setActiveTag(null);
                }}
                className="sketch-stamp-btn-secondary font-sketch inline-flex cursor-pointer items-center px-3.5 py-1 text-sm"
              >
                mostrar todas as notas
              </button>
            </div>
          ) : (
            <div className="flex flex-col">
              {filteredPosts.map((post, idx) => (
                <div key={post.id} className="flex flex-col">
                  {idx > 0 && (
                    <SketchDivider
                      orientation="horizontal"
                      variant={idx % 2 === 0 ? 'a' : 'b'}
                      dashed
                      className="my-5 opacity-45 sm:my-6"
                    />
                  )}
                  {renderEntry(post, false)}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Lightbox navegável para recortes/rascunhos do diário */}
      <AnimatePresence>
        {lightbox && lightbox.images[lightbox.index] && (
          <motion.div
            key="diary-image-lightbox"
            role="dialog"
            aria-modal="true"
            aria-label={lightbox.postTitle}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
            onClick={() => setLightbox(null)}
            className="fixed inset-0 z-[110] flex items-center justify-center bg-[var(--page-scrim)] p-4 backdrop-blur-[2px]"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="relative flex max-h-[92dvh] max-w-[92vw] flex-col items-center gap-2.5"
            >
              <button
                type="button"
                onClick={() => setLightbox(null)}
                aria-label="Fechar imagem ampliada"
                className="sketch-stamp-btn-secondary absolute -top-3 -right-3 z-20 inline-flex h-10 w-10 cursor-pointer items-center justify-center"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>

              {lightbox.images.length > 1 && (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      setLightbox((prev) =>
                        prev
                          ? {
                              ...prev,
                              index:
                                (prev.index - 1 + prev.images.length) %
                                prev.images.length,
                            }
                          : null,
                      )
                    }
                    aria-label="Imagem anterior"
                    className="sketch-stamp-btn-secondary absolute top-1/2 -left-3 z-20 inline-flex h-10 w-10 -translate-y-1/2 cursor-pointer items-center justify-center sm:-left-12"
                  >
                    <ChevronLeft className="h-5 w-5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setLightbox((prev) =>
                        prev
                          ? {
                              ...prev,
                              index: (prev.index + 1) % prev.images.length,
                            }
                          : null,
                      )
                    }
                    aria-label="Próxima imagem"
                    className="sketch-stamp-btn-secondary absolute top-1/2 -right-3 z-20 inline-flex h-10 w-10 -translate-y-1/2 cursor-pointer items-center justify-center sm:-right-12"
                  >
                    <ChevronRight className="h-5 w-5" aria-hidden="true" />
                  </button>
                </>
              )}

              <SketchBox
                variant="a"
                className="bg-[var(--page-surface)] p-2.5 sm:p-3"
              >
                <ResolvedLightboxImage
                  image={lightbox.images[lightbox.index]}
                  fallbackAlt={lightbox.postTitle}
                />
              </SketchBox>

              {(lightbox.images[lightbox.index].caption ||
                lightbox.images.length > 1) && (
                <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 bg-[var(--page-surface)]/95 px-3 py-1.5 text-xs text-[var(--page-ink)]">
                  {lightbox.images[lightbox.index].caption && (
                    <span className="italic">
                      {lightbox.images[lightbox.index].caption}
                    </span>
                  )}
                  {lightbox.images.length > 1 && (
                    <span className="tabular-nums text-[var(--page-ink-soft)]">
                      {lightbox.index + 1} / {lightbox.images.length}
                    </span>
                  )}
                </div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
}
