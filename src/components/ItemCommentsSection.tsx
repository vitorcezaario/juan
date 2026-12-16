import { type FormEvent, useCallback, useEffect, useState } from 'react';
import { MessageSquare, Send, Trash2 } from 'lucide-react';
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
import { VisitorAvatar } from './VisitorAvatar';

interface ItemCommentsSectionProps {
  targetType: CommentTargetType;
  targetId: string;
  heading?: string;
  emptyMessage?: string;
  compact?: boolean;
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

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (submitting) return;
    if (!isSignedIn) {
      openAuthModal('login', 'Entre ou crie uma conta para publicar um comentário.');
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
      setComments((prev) => prev.filter((item) => item.id !== comment.id));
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

  return (
    <div className={`flex w-full flex-col ${compact ? 'gap-3' : 'gap-4'}`}>
      {/* Cabeçalho simples sem cápsulas */}
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="font-sketch flex items-center gap-1.5 text-base text-[var(--page-ink)]">
          <MessageSquare className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{heading}</span>
          {!loading && (
            <span className="font-sans text-xs tabular-nums text-[var(--page-ink-soft)] opacity-75">
              · {comments.length}
            </span>
          )}
        </h3>

        {isSignedIn && user && (
          <span className="font-sans text-[11px] text-[var(--page-ink-soft)]">
            comentando como{' '}
            <strong className="font-medium text-[var(--page-ink)]">
              @{user.username}
            </strong>
          </span>
        )}
      </div>

      {/* Formulário ou convite discreto para entrar */}
      {isSignedIn && user ? (
        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="flex flex-col gap-2"
        >
          <textarea
            rows={2}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            maxLength={FIELD_LIMITS.commentBody}
            placeholder={
              targetType === 'artwork'
                ? 'Escreva o que achou desta arte...'
                : 'Compartilhe o que achou desta recomendação...'
            }
            aria-label="Escrever comentário"
            className="w-full resize-y border border-[var(--page-ink)]/30 bg-[var(--page-surface)] px-3 py-2 font-sans text-sm leading-relaxed text-[var(--page-ink)] placeholder:text-[var(--page-ink-soft)]/60 focus:border-[var(--page-ink)] focus:outline-none"
          />

          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-sans text-[11px] tabular-nums text-[var(--page-ink-soft)]">
              {body.length}/{FIELD_LIMITS.commentBody}
            </span>

            <button
              type="submit"
              disabled={submitting || body.trim().length < 2}
              className="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 border-[1.5px] border-[var(--page-ink)] bg-[var(--page-ink)] px-4 py-1.5 font-sans text-xs font-medium whitespace-nowrap text-[var(--page-bg)] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Send className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{submitting ? 'Enviando...' : 'Comentar'}</span>
            </button>
          </div>
        </form>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2.5 border border-dashed border-[var(--page-ink)]/28 bg-[var(--page-surface-inner)]/30 px-3.5 py-2.5">
          <p className="font-sans text-xs text-[var(--page-ink-soft)]">
            Entre ou crie uma conta rápida para comentar aqui.
          </p>
          <div className="flex items-center gap-3 font-sans text-xs">
            <button
              type="button"
              onClick={() =>
                openAuthModal(
                  'login',
                  targetType === 'artwork'
                    ? 'Entre ou crie uma conta para comentar nesta arte.'
                    : 'Entre ou crie uma conta para comentar nesta recomendação.',
                )
              }
              className="min-h-[36px] cursor-pointer font-medium text-[var(--page-ink)] underline underline-offset-4 transition-colors hover:text-[var(--page-accent)]"
            >
              Entrar
            </button>
            <span aria-hidden="true" className="opacity-35">
              ·
            </span>
            <button
              type="button"
              onClick={() =>
                openAuthModal(
                  'register',
                  targetType === 'artwork'
                    ? 'Crie uma conta rápida para comentar nas artes.'
                    : 'Crie uma conta rápida para comentar nas recomendações.',
                )
              }
              className="min-h-[36px] cursor-pointer font-medium text-[var(--page-accent)] underline underline-offset-4 transition-opacity hover:opacity-80"
            >
              Criar conta
            </button>
          </div>
        </div>
      )}

      {submitError && (
        <p role="alert" className="font-sans text-xs text-[var(--page-accent)]">
          {submitError}
        </p>
      )}

      {/* Lista de comentários */}
      {loading ? (
        <p className="py-2 font-sketch text-sm text-[var(--page-ink-soft)] opacity-75">
          carregando comentários...
        </p>
      ) : loadError ? (
        <div className="flex items-center justify-between gap-2 py-2 font-sans text-xs text-[var(--page-accent)]">
          <span>{loadError}</span>
          <button
            type="button"
            onClick={() => void loadComments()}
            className="cursor-pointer underline"
          >
            tentar de novo
          </button>
        </div>
      ) : comments.length === 0 ? (
        <p className="py-1 font-sketch text-sm text-[var(--page-ink-soft)] opacity-70">
          {emptyMessage}
        </p>
      ) : (
        <ul className="flex flex-col divide-y divide-[var(--page-ink)]/14">
          {comments.map((comment) => {
            const canDelete = Boolean(comment.isOwner || isAdmin);
            const timeLabel = formatCommentTime(comment.createdAt);
            const showDistinctDisplayName =
              comment.displayName &&
              comment.displayName.toLowerCase() !==
                comment.username.toLowerCase();

            return (
              <li
                key={comment.id}
                className="flex items-start gap-2.5 py-3 first:pt-1 last:pb-0"
              >
                <button
                  type="button"
                  onClick={() => openProfileCard(comment.username)}
                  aria-label={`Ver perfil de @${comment.username}`}
                  title={`Ver perfil de @${comment.username}`}
                  className="mt-0.5 shrink-0 cursor-pointer rounded-full transition-transform hover:scale-105 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--page-ink)]"
                >
                  <VisitorAvatar
                    src={comment.avatarUrl}
                    name={comment.displayName}
                    username={comment.username}
                    size="sm"
                  />
                </button>

                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <div className="flex items-baseline justify-between gap-2">
                    <div className="flex min-w-0 flex-wrap items-baseline gap-x-1.5 gap-y-0.5 font-sans text-xs">
                      <button
                        type="button"
                        onClick={() => openProfileCard(comment.username)}
                        className="cursor-pointer text-left font-medium text-[var(--page-ink)] hover:text-[var(--page-accent)] hover:underline"
                      >
                        {showDistinctDisplayName
                          ? comment.displayName
                          : `@${comment.username}`}
                      </button>
                      {showDistinctDisplayName && (
                        <button
                          type="button"
                          onClick={() => openProfileCard(comment.username)}
                          className="cursor-pointer text-[11px] text-[var(--page-ink-soft)] hover:text-[var(--page-ink)] hover:underline"
                        >
                          @{comment.username}
                        </button>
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

                    {canDelete && (
                      <button
                        type="button"
                        disabled={deletingId === comment.id}
                        onClick={() => void handleDelete(comment)}
                        aria-label="Apagar comentário"
                        title="Apagar comentário"
                        className="inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 px-1.5 font-sans text-[11px] text-[var(--page-ink-soft)] opacity-75 transition-colors hover:text-[var(--page-accent)] hover:opacity-100 disabled:opacity-40"
                      >
                        <Trash2 className="h-3 w-3" aria-hidden="true" />
                        <span>
                          {deletingId === comment.id ? 'apagando...' : 'apagar'}
                        </span>
                      </button>
                    )}
                  </div>

                  <p className="font-sans text-sm leading-relaxed whitespace-pre-line break-words text-[var(--page-ink)]/92">
                    {comment.body}
                  </p>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
