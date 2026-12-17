import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { CheckCheck } from 'lucide-react';
import { SketchBox, SketchDivider } from './SketchPrimitives';
import { VisitorAvatar } from './VisitorAvatar';
import {
  dispatchAppNavigate,
  useVisitorAuth,
} from '../contexts/VisitorAuthContext';
import { subscribeTopicChange } from '../lib/apiClient';
import {
  fetchMyNotifications,
  markAllNotificationsAsRead,
  markNotificationAsRead,
  type VisitorNotificationRecord,
} from '../lib/portfolioData';

function formatRelativeTime(timestamp: number): string {
  if (!timestamp) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (diffSec < 60) return 'agora';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} min`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr} h`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 30) return `${diffDay} d`;
  return new Date(timestamp).toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: 'short',
  });
}

function getNotificationHref(item: VisitorNotificationRecord): string {
  if (item.targetType === 'diary_qa') return '/diario?aba=caixinha';
  if (item.targetType === 'blog') {
    return item.targetSlug ? `/diario/${item.targetSlug}` : '/diario';
  }
  if (item.targetType === 'recommendation') return '/recomendacoes';
  if (item.targetType === 'artwork') return '/';
  return '/diario';
}

export function VisitorNotificationsBell() {
  const prefersReducedMotion = useReducedMotion();
  const { ready, isSignedIn, user } = useVisitorAuth();

  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<VisitorNotificationRecord[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const [markingAll, setMarkingAll] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const loadNotifications = useCallback(async (showSpinner = false) => {
    if (!isSignedIn) {
      setItems([]);
      setUnreadCount(0);
      return;
    }
    if (showSpinner) setLoading(true);
    try {
      const res = await fetchMyNotifications();
      setItems(res.items);
      setUnreadCount(res.unreadCount);
    } catch {
      // Mantém estado anterior silenciosamente
    } finally {
      if (showSpinner) setLoading(false);
    }
  }, [isSignedIn]);

  useEffect(() => {
    if (!ready || !isSignedIn) {
      setItems([]);
      setUnreadCount(0);
      setOpen(false);
      return;
    }

    void loadNotifications(false);
    const unsub = subscribeTopicChange('notifications', () => {
      void loadNotifications(false);
    });

    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void loadNotifications(false);
      }
    }, 60_000);

    return () => {
      unsub();
      window.clearInterval(intervalId);
    };
  }, [ready, isSignedIn, user?.id, loadNotifications]);

  useEffect(() => {
    if (!open) return;
    void loadNotifications(items.length === 0);

    const onPointerDown = (event: PointerEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, loadNotifications, items.length]);

  if (!ready || !isSignedIn || !user) return null;

  const handleOpenItem = (item: VisitorNotificationRecord) => {
    setOpen(false);
    if (!item.readAt) {
      setItems((prev) =>
        prev.map((row) =>
          row.id === item.id ? { ...row, readAt: Date.now() } : row,
        ),
      );
      setUnreadCount((prev) => Math.max(0, prev - 1));
      void markNotificationAsRead(item.id).catch(() => {});
    }
    dispatchAppNavigate(getNotificationHref(item));
  };

  const handleMarkAllRead = async () => {
    if (markingAll || unreadCount === 0) return;
    setMarkingAll(true);
    try {
      await markAllNotificationsAsRead();
      const now = Date.now();
      setItems((prev) =>
        prev.map((row) => (row.readAt ? row : { ...row, readAt: now })),
      );
      setUnreadCount(0);
    } catch {
      // Ignora falha temporária
    } finally {
      setMarkingAll(false);
    }
  };

  const badgeLabel = unreadCount > 9 ? '9+' : String(unreadCount);

  return (
    <div ref={containerRef} className="relative shrink-0">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label={
          unreadCount > 0
            ? `Notificações (${unreadCount} não lidas)`
            : 'Notificações'
        }
        title={
          unreadCount > 0
            ? `${unreadCount} ${unreadCount === 1 ? 'notificação nova' : 'notificações novas'}`
            : 'Notificações'
        }
        className="sketch-boil-hover relative inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-full bg-[var(--page-surface)]/85 opacity-85 shadow-xs transition-all duration-150 hover:scale-105 hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--page-ink)] sm:h-10 sm:w-10 sm:bg-transparent sm:opacity-80 sm:shadow-none"
      >
        <svg
          viewBox="0 0 28 28"
          aria-hidden="true"
          className="sketch-boil-target h-6 w-6 overflow-visible"
          fill="none"
        >
          {/* Aro circular irregular de caderno */}
          <path
            d="M 14.2 3.1 C 20.6 2.7, 25.1 7.6, 24.8 14.1 C 24.4 20.5, 19.7 25.1, 13.6 24.8 C 7.4 24.4, 2.9 19.5, 3.2 13.4 C 3.5 7.4, 8.2 3.4, 14.2 3.1 Z"
            fill="var(--page-surface)"
            stroke="var(--page-ink)"
            strokeWidth="1.8"
            strokeLinecap="round"
          />
          {/* Sininho desenhado à mão */}
          <path
            d="M 10.3 15.8 C 10.4 11.4, 11.5 9.1, 14.0 9.0 C 16.5 9.0, 17.6 11.4, 17.8 15.8 L 19.1 17.6 L 8.9 17.7 Z"
            stroke="var(--page-ink)"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M 12.6 18.0 C 12.9 19.3, 15.1 19.3, 15.4 18.0"
            stroke="var(--page-ink)"
            strokeWidth="1.5"
            strokeLinecap="round"
          />
          <path
            d="M 14.0 7.4 L 14.0 8.9"
            stroke="var(--page-ink)"
            strokeWidth="1.6"
            strokeLinecap="round"
          />
        </svg>

        {unreadCount > 0 && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute -top-0.5 -right-0.5 inline-flex min-h-[17px] min-w-[17px] items-center justify-center rounded-full border border-[var(--page-surface)] bg-[var(--page-accent)] px-1 font-sketch text-[10px] leading-none text-[var(--page-surface)]"
          >
            {badgeLabel}
          </span>
        )}
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            role="menu"
            aria-label="Suas notificações"
            initial={
              prefersReducedMotion
                ? { opacity: 0 }
                : { opacity: 0, y: -4, scale: 0.97 }
            }
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={
              prefersReducedMotion
                ? { opacity: 0 }
                : { opacity: 0, y: -4, scale: 0.97 }
            }
            transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
            className="absolute top-12 right-0 z-40 w-[300px] origin-top-right pr-1.5 pb-1.5 sm:w-[340px]"
          >
            <SketchBox
              variant="b"
              crosshatchShadow
              className="paper-sheet-grain"
              contentClassName="flex max-h-[70vh] flex-col gap-2 p-3.5"
            >
              <div className="flex items-center justify-between gap-2 px-0.5">
                <span className="font-sketch text-[17px] leading-tight text-[var(--page-ink)]">
                  notificações
                </span>
                {unreadCount > 0 && (
                  <button
                    type="button"
                    disabled={markingAll}
                    onClick={() => void handleMarkAllRead()}
                    className="font-sketch inline-flex cursor-pointer items-center gap-1 text-[12px] text-[var(--page-ink-soft)] underline decoration-dotted underline-offset-4 transition-colors hover:text-[var(--page-accent)] disabled:opacity-50"
                  >
                    <CheckCheck className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>marcar lidas</span>
                  </button>
                )}
              </div>

              <SketchDivider className="opacity-45" dashed />

              {loading && items.length === 0 ? (
                <p className="py-5 text-center font-sketch text-[13.5px] text-[var(--page-ink-soft)]">
                  folheando recados...
                </p>
              ) : items.length === 0 ? (
                <p className="px-1 py-5 text-center font-sketch text-[13.5px] leading-relaxed text-[var(--page-ink-soft)]">
                  nenhuma novidade por enquanto — quando responderem um
                  comentário seu ou o artista responder na caixinha, aparece
                  aqui.
                </p>
              ) : (
                <div className="flex flex-col gap-1 overflow-y-auto pr-0.5">
                  {items.map((item) => {
                    const isUnread = !item.readAt;
                    const headline =
                      item.kind === 'qa_answered'
                        ? `${item.actorDisplayName || 'fr0ggy'} respondeu sua pergunta na caixinha`
                        : `@${item.actorUsername} respondeu você em "${item.targetLabel}"`;

                    return (
                      <button
                        key={item.id}
                        type="button"
                        role="menuitem"
                        onClick={() => handleOpenItem(item)}
                        className={`flex w-full cursor-pointer items-start gap-2.5 px-2 py-2 text-left transition-colors hover:bg-[var(--page-hover-tint)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--page-ink)] ${
                          isUnread
                            ? 'bg-[var(--page-hover-tint)]/65'
                            : 'opacity-80'
                        }`}
                      >
                        <VisitorAvatar
                          src={item.actorAvatarUrl}
                          name={item.actorDisplayName || item.actorUsername}
                          username={item.actorUsername}
                          size="sm"
                          className="mt-0.5 shrink-0"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-start justify-between gap-2">
                            <p className="font-sketch text-[13px] leading-snug text-[var(--page-ink)]">
                              {headline}
                            </p>
                            {isUnread && (
                              <span
                                aria-label="Não lida"
                                className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-[var(--page-accent)]"
                              />
                            )}
                          </div>
                          {item.excerpt && (
                            <p className="mt-0.5 line-clamp-2 font-sketch text-[12px] leading-snug text-[var(--page-ink-soft)]">
                              “{item.excerpt}”
                            </p>
                          )}
                          <span className="mt-0.5 block font-sketch text-[11px] text-[var(--page-ink-soft)] opacity-75">
                            {formatRelativeTime(item.createdAt)}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </SketchBox>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
