import { useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  ArrowLeft,
  Check,
  Link2,
  MessageCircle,
  PenLine,
  Pin,
  X,
} from 'lucide-react';
import {
  fetchBlogPostBySlugOrId,
  subscribePublishedBlogPosts,
  toggleBlogPostLike,
  type BlogPostRecord,
} from '../lib/portfolioData';
import { useResolvedMediaUrl } from '../lib/mediaStore';
import { useVisitorAuth, dispatchAppNavigate } from '../contexts/VisitorAuthContext';
import { useAdminAuth } from '../contexts/AdminAuthContext';
import { useBodyScrollLock } from '../lib/useBodyScrollLock';
import { SketchBox, SketchDivider } from '../components/SketchPrimitives';
import { TactilePaperTilt } from '../components/TactilePaperTilt';
import { ItemCommentsSection } from '../components/ItemCommentsSection';

interface DiarioPageProps {
  activeSlug?: string | null;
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

/** Renderiza parágrafos e citações simples (> texto) usando bindings seguros do React */
function DiaryBodyProse({ text }: { text: string }) {
  const blocks = useMemo(() => {
    return text
      .split(/\n{2,}/)
      .map((chunk) => chunk.trim())
      .filter(Boolean);
  }, [text]);

  return (
    <div className="flex max-w-[68ch] flex-col gap-4">
      {blocks.map((block, index) => {
        if (block.startsWith('> ')) {
          const quoteText = block
            .split('\n')
            .map((line) => line.replace(/^>\s?/, ''))
            .join('\n');
          return (
            <blockquote
              key={index}
              className="my-1 bg-[var(--page-surface)]/80 px-4 py-3 text-[15px] leading-[1.72] italic whitespace-pre-line text-[var(--page-ink-soft)]"
            >
              “{quoteText}”
            </blockquote>
          );
        }
        return (
          <p
            key={index}
            className="text-[15.5px] leading-[1.74] whitespace-pre-line break-words text-[var(--page-ink)]/94"
          >
            {block}
          </p>
        );
      })}
    </div>
  );
}

function DiaryEntryImage({
  imageUrl,
  alt,
  variant,
  onExpand,
}: {
  imageUrl: string;
  alt: string;
  variant: BlogPostRecord['variant'];
  onExpand: (src: string, title: string) => void;
}) {
  const { resolvedUrl: resolvedSrc } = useResolvedMediaUrl(imageUrl);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [imageUrl, resolvedSrc]);

  if (!imageUrl || failed || !resolvedSrc) return null;

  return (
    <TactilePaperTilt maxTilt={2.2} className="w-full max-w-[560px]">
      <button
        type="button"
        onClick={() => onExpand(resolvedSrc, alt)}
        aria-label={`Ampliar imagem da entrada: ${alt}`}
        className="group block w-full cursor-zoom-in text-left focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--page-ink)]"
      >
        <SketchBox
          variant={variant}
          className="overflow-hidden bg-[var(--page-surface)] p-2.5 sm:p-3"
        >
          <img
            src={resolvedSrc}
            alt={alt}
            loading="lazy"
            referrerPolicy="no-referrer"
            onError={() => setFailed(true)}
            className="max-h-[460px] w-full object-contain transition-transform duration-200 group-hover:scale-[1.01]"
          />
        </SketchBox>
      </button>
    </TactilePaperTilt>
  );
}

export function DiarioPage({ activeSlug = null, onOpenAdmin }: DiarioPageProps) {
  const prefersReducedMotion = useReducedMotion();
  const { isSignedIn, openAuthModal } = useVisitorAuth();
  const { isAdmin } = useAdminAuth();

  const [posts, setPosts] = useState<BlogPostRecord[]>([]);
  const [focusedPost, setFocusedPost] = useState<BlogPostRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [expandedComments, setExpandedComments] = useState<
    Record<string, boolean>
  >({});
  const [likingIds, setLikingIds] = useState<Record<string, boolean>>({});
  const [likeError, setLikeError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [lightboxImage, setLightboxImage] = useState<{
    src: string;
    title: string;
  } | null>(null);

  useBodyScrollLock(Boolean(lightboxImage));

  useEffect(() => {
    if (activeSlug) {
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
    }

    setFocusedPost(null);
    setLoading(true);
    setError(null);
    const unsub = subscribePublishedBlogPosts(
      (items) => {
        setPosts(items);
        setLoading(false);
        setError(null);
      },
      (err) => {
        setError(err.message);
        setLoading(false);
      },
    );
    return unsub;
  }, [activeSlug]);

  useEffect(() => {
    if (!lightboxImage) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setLightboxImage(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [lightboxImage]);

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

      setLikeError(null);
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
        setLikeError(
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

  const renderEntry = (post: BlogPostRecord, isFocused: boolean) => {
    const dateLabel = formatDiaryDate(post.createdAt);
    const commentsOpen = isFocused || Boolean(expandedComments[post.id]);

    return (
      <article
        key={post.id}
        className="flex w-full flex-col gap-4 py-2 sm:gap-5"
      >
        <header className="flex flex-col gap-1.5">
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
            <h1 className="font-sketch text-[26px] leading-[1.2] text-balance text-[var(--page-ink)] sm:text-[32px]">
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
        </header>

        {post.imageUrl && (
          <DiaryEntryImage
            imageUrl={post.imageUrl}
            alt={post.title}
            variant={post.variant}
            onExpand={(src, title) => setLightboxImage({ src, title })}
          />
        )}

        <DiaryBodyProse text={post.body} />

        {/* Rodapé tátil da entrada: curtir carimbado + comentários + link direto */}
        <footer className="flex flex-wrap items-center gap-x-4 gap-y-2 pt-1">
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
      </article>
    );
  };

  return (
    <section
      aria-label="Diário do artista"
      className="mx-auto flex w-full max-w-[740px] flex-col gap-6 py-2 sm:py-4"
    >
      {/* Cabeçalho editorial do diário */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-col gap-1">
          {activeSlug ? (
            <button
              type="button"
              onClick={() => dispatchAppNavigate('/diario')}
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
                Anotações de processo, rascunhos, bastidores e ideias soltas direto do caderno.
              </p>
            </>
          )}
        </div>

        {isAdmin && onOpenAdmin && (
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

      {likeError && (
        <p role="alert" className="text-xs font-medium text-[var(--page-accent)]">
          {likeError}
        </p>
      )}

      {loading ? (
        <div className="flex flex-col gap-5 py-4">
          <div className="h-6 w-2/3 animate-pulse bg-[var(--page-ink)]/10" />
          <div className="h-4 w-full animate-pulse bg-[var(--page-ink)]/8" />
          <div className="h-4 w-5/6 animate-pulse bg-[var(--page-ink)]/8" />
        </div>
      ) : error ? (
        <div className="sketch-note-slip flex flex-col gap-2 px-5 py-4">
          <p className="font-sketch text-base text-[var(--page-ink)]">{error}</p>
          {activeSlug && (
            <button
              type="button"
              onClick={() => dispatchAppNavigate('/diario')}
              className="sketch-stamp-btn-secondary font-sketch mt-1 inline-flex w-fit cursor-pointer items-center px-3.5 py-1 text-sm"
            >
              ver todas as páginas do diário
            </button>
          )}
        </div>
      ) : activeSlug && focusedPost ? (
        renderEntry(focusedPost, true)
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
        <div className="flex flex-col">
          {posts.map((post, idx) => (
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

      {/* Lightbox limpo para ampliar recortes/rascunhos do diário */}
      <AnimatePresence>
        {lightboxImage && (
          <motion.div
            key="diary-image-lightbox"
            role="dialog"
            aria-modal="true"
            aria-label={lightboxImage.title}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
            onClick={() => setLightboxImage(null)}
            className="fixed inset-0 z-[110] flex items-center justify-center bg-[var(--page-scrim)] p-4 backdrop-blur-[2px]"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="relative max-h-[90dvh] max-w-[92vw]"
            >
              <button
                type="button"
                onClick={() => setLightboxImage(null)}
                aria-label="Fechar imagem ampliada"
                className="sketch-stamp-btn-secondary absolute -top-3 -right-3 z-10 inline-flex h-10 w-10 cursor-pointer items-center justify-center"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
              <SketchBox
                variant="a"
                className="bg-[var(--page-surface)] p-2.5 sm:p-3"
              >
                <img
                  src={lightboxImage.src}
                  alt={lightboxImage.title}
                  referrerPolicy="no-referrer"
                  className="max-h-[82dvh] max-w-[86vw] object-contain"
                />
              </SketchBox>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
}
