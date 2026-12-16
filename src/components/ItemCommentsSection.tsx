import {
  type FormEvent,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { CornerDownRight, Send, Trash2 } from 'lucide-react';
import {
  createItemComment,
  deleteAdminComment,
  deleteItemComment,
  fetchItemComments,
  FIELD_LIMITS,
  type CommentRecord,
  type CommentTargetType,
} from '../lib/portfolioData';
import { subscribeTopicChange } from '../lib/apiClient';
import { useVisitorAuth } from '../contexts/VisitorAuthContext';
import { useAdminAuth } from '../contexts/AdminAuthContext';
import { SketchDivider } from './SketchPrimitives';
import { VisitorAvatar } from './VisitorAvatar';

interface ItemCommentsSectionProps {
  targetType: CommentTargetType;
  targetId: string;
  heading?: string;
  emptyMessage?: string;
  compact?: boolean;
}

/** Balão de conversa desenhado à mão livre combinando com o traço do mural */
function SketchBubbleIcon({ className = 'h-4 w-4' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      className={`overflow-visible ${className}`}
      fill="none"
    >
      <path
        d="M 4.4 6.2 C 9.2 4.8, 15.6 5.0, 19.6 6.4 C 20.8 9.8, 20.6 13.6, 19.3 16.5 C 16.4 17.4, 13.3 17.6, 10.6 17.2 L 6.3 20.2 L 7.1 16.7 C 5.3 16.2, 4.1 14.9, 3.8 12.6 C 3.5 10.2, 3.8 7.9, 4.4 6.2 Z"
        stroke="var(--page-ink)"
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M 8.1 10.4 C 10.6 10.1, 13.4 10.4, 15.9 10.2"
        stroke="var(--page-accent)"
        strokeWidth="1.45"
        strokeLinecap="round"
        opacity="0.82"
      />
      <path
        d="M 8.2 13.4 C 10.1 13.2, 12.0 13.5, 13.6 13.3"
        stroke="var(--page-ink-soft)"
        strokeWidth="1.3"
        strokeLinecap="round"
        opacity="0.65"
      />
    </svg>
  );
}

function formatCommentTime(timestamp: number): string {
  if (!Number.isFinite(timestamp) || timestamp <= 0) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (diffSec < 60) return 'agora';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `há ${diffMin} min`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `há ${diffHour}h`;
  const diffDay = Math.floor(diffHour / 24);
  if (diffDay < 7) return `há ${diffDay}d`;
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

function placeholderForTarget(targetType: CommentTargetType): string {
  if (targetType === 'artwork') return 'Anote aqui o que achou desta arte...';
  if (targetType === 'blog') return 'Deixe um comentário nesta página do diário...';
  return 'Deixe uma nota sobre esta recomendação...';
}

function loginReasonForTarget(
  targetType: CommentTargetType,
  mode: 'login' | 'register',
): string {
  if (targetType === 'artwork') {
    return mode === 'register'
      ? 'Crie uma conta rápida para comentar nas artes.'
      : 'Entre ou crie uma conta para comentar nesta arte.';
  }
  if (targetType === 'blog') {
    return mode === 'register'
      ? 'Crie uma conta rápida para conversar no diário.'
      : 'Entre ou crie uma conta para comentar nesta entrada do diário.';
  }
  return mode === 'register'
    ? 'Crie uma conta rápida para comentar nas recomendações.'
    : 'Entre ou crie uma conta para comentar nesta recomendação.';
}

export function ItemCommentsSection({
  targetType,
  targetId,
  heading = 'comentários',
  emptyMessage = 'nenhum comentário por aqui ainda.',
  compact = false,
}: ItemCommentsSectionProps) {
  const { user, isSignedIn, openAuthModal, openProfileCard } = useVisitorAuth();
  const { isAdmin } = useAdminAuth();

  const [comments, setComments] = useState<CommentRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [body, setBody] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const [replyingTo, setReplyingTo] = useState<{
    rootId: string;
    username: string;
  } | null>(null);
  const [replyBody, setReplyBody] = useState('');
  const [submittingReply, setSubmittingReply] = useState(false);

  const loadComments = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const items = await fetchItemComments(targetType, targetId);
      setComments(items);
    } catch (err) {
      setLoadError(
        err instanceof Error
          ? err.message
          : 'Não foi possível carregar os comentários.',
      );
    } finally {
      setLoading(false);
    }
  }, [targetId, targetType]);

  useEffect(() => {
    void loadComments();
    return subscribeTopicChange('comments', () => {
      void loadComments();
    });
  }, [loadComments, user?.id]);

  // Agrupa comentários principais (mais recentes primeiro) + respostas de 1 nível (cronológicas)
  const threadedComments = useMemo(() => {
    const byId = new Set(comments.map((c) => c.id));
    const roots: CommentRecord[] = [];
    const repliesMap = new Map<string, CommentRecord[]>();

    for (const c of comments) {
      const parentId = c.parentId?.trim() || '';
      if (parentId && byId.has(parentId)) {
        const list = repliesMap.get(parentId) ?? [];
        list.push(c);
        repliesMap.set(parentId, list);
      } else {
        roots.push(c);
      }
    }

    roots.sort((a, b) => b.createdAt - a.createdAt);
    for (const [key, list] of repliesMap.entries()) {
      list.sort((a, b) => a.createdAt - b.createdAt);
      repliesMap.set(key, list);
    }

    return roots.map((root) => ({
      root,
      replies: repliesMap.get(root.id) ?? [],
    }));
  }, [comments]);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (submitting) return;
    if (!isSignedIn) {
      openAuthModal('login', loginReasonForTarget(targetType, 'login'));
      return;
    }

    const clean = body.trim();
    if (clean.length < 2) {
      setSubmitError('Escreva um comentário curto antes de enviar.');
      return;
    }

    setSubmitError(null);
    setSubmitting(true);
    try {
      const created = await createItemComment({
        targetType,
        targetId,
        body: clean,
      });
      setComments((prev) => [created, ...prev.filter((c) => c.id !== created.id)]);
      setBody('');
    } catch (err) {
      setSubmitError(
        err instanceof Error
          ? err.message
          : 'Não foi possível publicar seu comentário agora.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitReply = async (event: FormEvent) => {
    event.preventDefault();
    if (submittingReply || !replyingTo) return;
    if (!isSignedIn) {
      openAuthModal('login', 'Entre ou crie uma conta para responder.');
      return;
    }

    const clean = replyBody.trim();
    if (clean.length < 2) {
      setSubmitError('Escreva uma resposta curta antes de enviar.');
      return;
    }

    setSubmitError(null);
    setSubmittingReply(true);
    try {
      const created = await createItemComment({
        targetType,
        targetId,
        parentId: replyingTo.rootId,
        body: clean,
      });
      setComments((prev) => [created, ...prev.filter((c) => c.id !== created.id)]);
      setReplyBody('');
      setReplyingTo(null);
    } catch (err) {
      setSubmitError(
        err instanceof Error
          ? err.message
          : 'Não foi possível publicar sua resposta agora.',
      );
    } finally {
      setSubmittingReply(false);
    }
  };

  const handleDelete = async (comment: CommentRecord) => {
    if (deletingId) return;
    setDeletingId(comment.id);
    setSubmitError(null);
    try {
      if (!comment.isOwner && isAdmin) {
        await deleteAdminComment(comment.id, comment.published, {
          targetType,
          targetId,
        });
      } else {
        await deleteItemComment(comment.id, { targetType, targetId });
      }
      setComments((prev) =>
        prev.filter(
          (item) => item.id !== comment.id && item.parentId !== comment.id,
        ),
      );
      if (replyingTo?.rootId === comment.id) {
        setReplyingTo(null);
        setReplyBody('');
      }
    } catch (err) {
      setSubmitError(
        err instanceof Error
          ? err.message
          : 'Não foi possível apagar o comentário.',
      );
    } finally {
      setDeletingId(null);
    }
  };

  const openReplyBox = (rootId: string, username: string) => {
    if (!isSignedIn) {
      openAuthModal('login', `Entre ou crie uma conta para responder @${username}.`);
      return;
    }
    setSubmitError(null);
    if (replyingTo?.rootId === rootId) {
      setReplyingTo(null);
      setReplyBody('');
      return;
    }
    setReplyingTo({ rootId, username });
    setReplyBody('');
  };

  const renderCommentRow = (
    comment: CommentRecord,
    rootId: string,
    isReply: boolean,
  ) => {
    const canDelete = Boolean(comment.isOwner || isAdmin);
    const timeLabel = formatCommentTime(comment.createdAt);
    const showDistinctDisplayName =
      comment.displayName &&
      comment.displayName.toLowerCase() !== comment.username.toLowerCase();

    return (
      <div
        className={`flex items-start gap-3 ${isReply ? 'py-2' : 'py-2.5'}`}
      >
        <button
          type="button"
          onClick={() => openProfileCard(comment.username)}
          aria-label={`Abrir caderninho de @${comment.username}`}
          title={`Abrir caderninho de @${comment.username}`}
          className="sketch-boil-hover mt-0.5 shrink-0 cursor-pointer rounded-full transition-transform hover:scale-105 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--page-ink)]"
        >
          <VisitorAvatar
            src={comment.avatarUrl}
            name={comment.displayName}
            username={comment.username}
            size={isReply ? 'xs' : 'sm'}
            accentRing={Boolean(comment.isSiteAuthor)}
            className="sketch-boil-target"
          />
        </button>

        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <div className="flex items-baseline justify-between gap-2">
            <div className="flex min-w-0 flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
              <button
                type="button"
                onClick={() => openProfileCard(comment.username)}
                className={`font-sketch cursor-pointer text-left leading-snug text-[var(--page-ink)] underline-offset-4 transition-colors hover:text-[var(--page-accent)] hover:underline ${
                  isReply ? 'text-[14px]' : 'text-[15px]'
                }`}
              >
                {showDistinctDisplayName
                  ? comment.displayName
                  : `@${comment.username}`}
              </button>
              {showDistinctDisplayName && (
                <button
                  type="button"
                  onClick={() => openProfileCard(comment.username)}
                  className="cursor-pointer text-[11.5px] text-[var(--page-ink-soft)] transition-colors hover:text-[var(--page-ink)] hover:underline"
                >
                  @{comment.username}
                </button>
              )}
              {comment.isSiteAuthor && (
                <>
                  <span
                    aria-hidden="true"
                    className="text-[11px] text-[var(--page-ink-soft)] opacity-45"
                  >
                    ·
                  </span>
                  <span className="font-sketch text-[12.5px] text-[var(--page-accent)]">
                    autor
                  </span>
                </>
              )}
              {timeLabel && (
                <>
                  <span
                    aria-hidden="true"
                    className="text-[11px] text-[var(--page-ink-soft)] opacity-45"
                  >
                    ·
                  </span>
                  <span className="text-[11px] text-[var(--page-ink-soft)] opacity-80">
                    {timeLabel}
                  </span>
                </>
              )}
            </div>

            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                onClick={() => openReplyBox(rootId, comment.username)}
                className="font-sketch inline-flex h-7 cursor-pointer items-center gap-1 px-1.5 text-[12.5px] text-[var(--page-ink-soft)] opacity-75 transition-colors hover:text-[var(--page-accent)] hover:opacity-100"
              >
                <CornerDownRight className="h-3 w-3" aria-hidden="true" />
                <span>responder</span>
              </button>

              {canDelete && (
                <button
                  type="button"
                  disabled={deletingId === comment.id}
                  onClick={() => void handleDelete(comment)}
                  aria-label="Apagar comentário"
                  title="Apagar comentário"
                  className="font-sketch inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 px-1.5 text-[12.5px] text-[var(--page-ink-soft)] opacity-75 transition-colors hover:text-[var(--page-accent)] hover:opacity-100 disabled:opacity-40"
                >
                  <Trash2 className="h-3 w-3" aria-hidden="true" />
                  <span>
                    {deletingId === comment.id ? 'apagando...' : 'apagar'}
                  </span>
                </button>
              )}
            </div>
          </div>

          <p className="text-[14px] leading-[1.68] whitespace-pre-line break-words text-[var(--page-ink)]/94">
            {comment.body}
          </p>
        </div>
      </div>
    );
  };

  return (
    <div className={`flex w-full flex-col ${compact ? 'gap-3.5' : 'gap-4'}`}>
      {/* Cabeçalho artesanal com balão desenhado à mão */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-sketch flex items-center gap-2 text-[17px] text-[var(--page-ink)]">
          <SketchBubbleIcon className="h-[18px] w-[18px] shrink-0" />
          <span>{heading}</span>
          {!loading && (
            <span className="text-xs tabular-nums text-[var(--page-ink-soft)] opacity-75">
              · {comments.length}
            </span>
          )}
        </h3>

        {isSignedIn && user && (
          <button
            type="button"
            onClick={() => openProfileCard(user.username)}
            className="inline-flex cursor-pointer items-center gap-1.5 text-[11.5px] text-[var(--page-ink-soft)] transition-colors hover:text-[var(--page-ink)]"
          >
            <VisitorAvatar
              src={user.avatarUrl}
              name={user.displayName}
              username={user.username}
              size="xs"
              accentRing
            />
            <span>
              como{' '}
              <strong className="font-medium text-[var(--page-ink)]">
                @{user.username}
              </strong>
            </span>
          </button>
        )}
      </div>

      {/* Folha pautada para comentar ou bilhete de convite */}
      {isSignedIn && user ? (
        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="flex flex-col gap-2.5"
        >
          <textarea
            rows={2}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            maxLength={FIELD_LIMITS.commentBody}
            placeholder={placeholderForTarget(targetType)}
            aria-label="Escrever comentário"
            className="sketch-field sketch-notebook-lined w-full resize-y px-3.5 py-1.5 text-[14px] placeholder:text-[var(--page-ink-soft)]/55"
          />

          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] tabular-nums text-[var(--page-ink-soft)] opacity-80">
              {body.length}/{FIELD_LIMITS.commentBody}
            </span>

            <button
              type="submit"
              disabled={submitting || body.trim().length < 2}
              className="sketch-stamp-btn font-sketch inline-flex min-h-[38px] cursor-pointer items-center gap-2 px-4 py-1 text-[14.5px] whitespace-nowrap disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Send className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{submitting ? 'enviando...' : 'comentar'}</span>
            </button>
          </div>
        </form>
      ) : (
        <div className="sketch-note-slip flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-col gap-0.5">
            <p className="font-sketch text-[15px] leading-snug text-[var(--page-ink)]">
              quer deixar uma nota por aqui?
            </p>
            <p className="text-xs text-[var(--page-ink-soft)]">
              Entre ou crie uma conta rápida com seu @usuário para comentar e responder.
            </p>
          </div>

          <div className="flex shrink-0 items-center gap-2.5">
            <button
              type="button"
              onClick={() =>
                openAuthModal('login', loginReasonForTarget(targetType, 'login'))
              }
              className="sketch-stamp-btn-secondary font-sketch inline-flex min-h-[36px] cursor-pointer items-center px-3.5 py-1 text-[14px] whitespace-nowrap"
            >
              entrar
            </button>
            <button
              type="button"
              onClick={() =>
                openAuthModal(
                  'register',
                  loginReasonForTarget(targetType, 'register'),
                )
              }
              className="sketch-stamp-btn font-sketch inline-flex min-h-[36px] cursor-pointer items-center px-3.5 py-1 text-[14px] whitespace-nowrap"
            >
              criar conta
            </button>
          </div>
        </div>
      )}

      {submitError && (
        <p role="alert" className="text-xs font-medium text-[var(--page-accent)]">
          {submitError}
        </p>
      )}

      {/* Lista de comentários com respostas de 1 nível e traços rabiscados */}
      {loading ? (
        <p className="py-2 font-sketch text-sm text-[var(--page-ink-soft)] opacity-75">
          folheando comentários...
        </p>
      ) : loadError ? (
        <div className="flex items-center justify-between gap-2 py-2 text-xs text-[var(--page-accent)]">
          <span>{loadError}</span>
          <button
            type="button"
            onClick={() => void loadComments()}
            className="font-sketch cursor-pointer text-sm underline"
          >
            tentar de novo
          </button>
        </div>
      ) : threadedComments.length === 0 ? (
        <p className="py-1 font-sketch text-sm text-[var(--page-ink-soft)] opacity-75">
          {emptyMessage}
        </p>
      ) : (
        <ul className="flex flex-col">
          {threadedComments.map(({ root, replies }, idx) => {
            const isReplyingHere = replyingTo?.rootId === root.id;

            return (
              <li key={root.id} className="flex flex-col">
                {idx > 0 && (
                  <SketchDivider
                    orientation="horizontal"
                    variant={idx % 2 === 0 ? 'a' : 'c'}
                    dashed
                    className="my-0.5 opacity-35"
                  />
                )}

                {renderCommentRow(root, root.id, false)}

                {/* Respostas agrupadas em 1 nível com fio fino pontilhado */}
                {(replies.length > 0 || isReplyingHere) && (
                  <div className="ml-5 border-l border-dashed border-[var(--page-ink)]/28 pl-3.5 sm:ml-7 sm:pl-4">
                    {replies.map((reply) => (
                      <div key={reply.id}>
                        {renderCommentRow(reply, root.id, true)}
                      </div>
                    ))}

                    {isReplyingHere && isSignedIn && (
                      <form
                        onSubmit={(e) => void handleSubmitReply(e)}
                        className="mt-1.5 mb-2.5 flex flex-col gap-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-sketch text-[13px] text-[var(--page-ink-soft)]">
                            respondendo{' '}
                            <span className="text-xs font-medium text-[var(--page-ink)]">
                              @{replyingTo.username}
                            </span>
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setReplyingTo(null);
                              setReplyBody('');
                            }}
                            className="font-sketch cursor-pointer text-xs text-[var(--page-ink-soft)] hover:text-[var(--page-accent)]"
                          >
                            cancelar
                          </button>
                        </div>

                        <textarea
                          rows={2}
                          autoFocus
                          value={replyBody}
                          onChange={(e) => setReplyBody(e.target.value)}
                          maxLength={FIELD_LIMITS.commentBody}
                          placeholder={`Escreva sua resposta para @${replyingTo.username}...`}
                          aria-label={`Responder @${replyingTo.username}`}
                          className="sketch-field sketch-notebook-lined w-full resize-y px-3 py-1.5 text-[13.5px] placeholder:text-[var(--page-ink-soft)]/55"
                        />

                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] tabular-nums text-[var(--page-ink-soft)] opacity-75">
                            {replyBody.length}/{FIELD_LIMITS.commentBody}
                          </span>
                          <button
                            type="submit"
                            disabled={submittingReply || replyBody.trim().length < 2}
                            className="sketch-stamp-btn font-sketch inline-flex min-h-[34px] cursor-pointer items-center gap-1.5 px-3.5 py-0.5 text-[13.5px] whitespace-nowrap disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            <Send className="h-3 w-3" aria-hidden="true" />
                            <span>
                              {submittingReply ? 'enviando...' : 'responder'}
                            </span>
                          </button>
                        </div>
                      </form>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
