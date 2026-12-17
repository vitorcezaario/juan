import {
  type ChangeEvent,
  type FormEvent,
  type KeyboardEvent,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Check,
  Eye,
  EyeOff,
  HelpCircle,
  ImagePlus,
  Loader2,
  Music2,
  Pencil,
  Pin,
  PinOff,
  Plus,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import {
  SketchBox,
  SketchDivider,
  type SketchVariant,
} from './SketchPrimitives';
import { AdminPreviewTrackEditor } from './AdminPreviewTrackEditor';
import {
  uploadImageToMediaCollection,
  useResolvedMediaUrl,
} from '../lib/mediaStore';
import {
  createBlogPost,
  deleteAdminDiaryQuestion,
  deleteBlogPost,
  FIELD_LIMITS,
  subscribeAdminDiaryQuestions,
  updateAdminDiaryQuestion,
  updateBlogPost,
  validateImageFile,
  type BlogGalleryImage,
  type BlogPostRecord,
  type DiaryQuestionRecord,
  type PreviewTrack,
} from '../lib/portfolioData';

interface AdminBlogManagerProps {
  posts: BlogPostRecord[];
  openNewSignal: number;
  onStatus: (message: string) => void;
  onError: (message: string) => void;
}

type StudioDiarySubtab = 'posts' | 'questions';

const VARIANTS: SketchVariant[] = ['a', 'b', 'c', 'd'];

function BlogThumb({
  src,
  alt,
  className = 'h-16 w-16',
}: {
  src: string;
  alt: string;
  className?: string;
}) {
  const { resolvedUrl } = useResolvedMediaUrl(src, { preferDirect: true });
  if (!resolvedUrl) {
    return (
      <div
        aria-hidden="true"
        className={`${className} shrink-0 animate-pulse border border-[var(--page-ink)]/20 bg-[var(--page-surface-inner)]/70`}
      />
    );
  }
  return (
    <img
      src={resolvedUrl}
      alt={alt}
      referrerPolicy="no-referrer"
      decoding="async"
      className={`${className} shrink-0 border border-[var(--page-ink)]/30 object-cover`}
    />
  );
}

function formatAdminBlogDate(timestamp: number): string {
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

function normalizeTagInput(raw: string): string {
  return raw
    .trim()
    .replace(/^#+/, '')
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9à-ÿ_-]/gi, '')
    .slice(0, FIELD_LIMITS.blogTagMax);
}

function getInitialGallery(post: BlogPostRecord): BlogGalleryImage[] {
  if (Array.isArray(post.gallery) && post.gallery.length > 0) {
    return post.gallery.map((img) => ({
      url: img.url,
      storagePath: img.storagePath ?? '',
      width: img.width,
      height: img.height,
      caption: img.caption ?? '',
    }));
  }
  if (post.imageUrl) {
    return [
      {
        url: post.imageUrl,
        storagePath: post.storagePath ?? '',
        width: post.width,
        height: post.height,
        caption: '',
      },
    ];
  }
  return [];
}

export function AdminBlogManager({
  posts,
  openNewSignal,
  onStatus,
  onError,
}: AdminBlogManagerProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const composerRef = useRef<HTMLDivElement | null>(null);

  const [subtab, setSubtab] = useState<StudioDiarySubtab>('posts');
  const [composerOpen, setComposerOpen] = useState(false);
  const [editingPost, setEditingPost] = useState<BlogPostRecord | null>(null);

  // Campos da nota
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [mood, setMood] = useState('');
  const [listeningTo, setListeningTo] = useState('');
  const [tags, setTags] = useState<string[]>([]);
  const [tagDraft, setTagDraft] = useState('');
  const [gallery, setGallery] = useState<BlogGalleryImage[]>([]);
  const [uploadingGallery, setUploadingGallery] = useState(false);
  const [previewTrack, setPreviewTrack] = useState<PreviewTrack | null>(null);
  const [showMusicEditor, setShowMusicEditor] = useState(false);
  const [variant, setVariant] = useState<SketchVariant>('a');
  const [pinned, setPinned] = useState(false);
  const [published, setPublished] = useState(true);

  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Caixinha de perguntas (Q&A)
  const [questions, setQuestions] = useState<DiaryQuestionRecord[]>([]);
  const [questionsLoading, setQuestionsLoading] = useState(true);
  const [answerDrafts, setAnswerDrafts] = useState<Record<string, string>>({});
  const [savingQuestionId, setSavingQuestionId] = useState<string | null>(null);
  const [confirmDeleteQuestionId, setConfirmDeleteQuestionId] = useState<
    string | null
  >(null);

  useEffect(() => {
    const unsub = subscribeAdminDiaryQuestions(
      (items) => {
        setQuestions(items);
        setQuestionsLoading(false);
        setAnswerDrafts((prev) => {
          const next = { ...prev };
          for (const q of items) {
            if (next[q.id] === undefined) {
              next[q.id] = q.answer ?? '';
            }
          }
          return next;
        });
      },
      (err) => {
        setQuestionsLoading(false);
        onError(err.message);
      },
    );
    return unsub;
  }, [onError]);

  const pendingQuestionsCount = useMemo(
    () => questions.filter((q) => !q.published || !q.answer.trim()).length,
    [questions],
  );

  const sortedQuestions = useMemo(() => {
    return [...questions].sort((a, b) => {
      const aPending = !a.published || !a.answer.trim() ? 0 : 1;
      const bPending = !b.published || !b.answer.trim() ? 0 : 1;
      if (aPending !== bPending) return aPending - bPending;
      return b.createdAt - a.createdAt;
    });
  }, [questions]);

  const resetComposer = () => {
    setEditingPost(null);
    setTitle('');
    setBody('');
    setMood('');
    setListeningTo('');
    setTags([]);
    setTagDraft('');
    setGallery([]);
    setPreviewTrack(null);
    setShowMusicEditor(false);
    setVariant(VARIANTS[posts.length % VARIANTS.length]);
    setPinned(false);
    setPublished(true);
    setFormError(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  useEffect(() => {
    if (openNewSignal === 0) return;
    setSubtab('posts');
    resetComposer();
    setComposerOpen(true);
    window.requestAnimationFrame(() => {
      composerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openNewSignal]);

  const openEdit = (post: BlogPostRecord) => {
    setSubtab('posts');
    setEditingPost(post);
    setTitle(post.title);
    setBody(post.body);
    setMood(post.mood);
    setListeningTo(post.listeningTo);
    setTags(Array.isArray(post.tags) ? [...post.tags] : []);
    setTagDraft('');
    setGallery(getInitialGallery(post));
    setPreviewTrack(post.previewTrack ?? null);
    setShowMusicEditor(Boolean(post.previewTrack));
    setVariant(post.variant);
    setPinned(post.pinned);
    setPublished(post.published);
    setFormError(null);
    setComposerOpen(true);
    window.requestAnimationFrame(() => {
      composerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  };

  const addTagFromDraft = (raw = tagDraft) => {
    const parts = raw
      .split(',')
      .map((part) => normalizeTagInput(part))
      .filter(Boolean);
    if (parts.length === 0) {
      setTagDraft('');
      return;
    }
    setTags((prev) => {
      const next = [...prev];
      for (const part of parts) {
        if (next.length >= FIELD_LIMITS.blogMaxTags) break;
        if (!next.includes(part)) next.push(part);
      }
      return next;
    });
    setTagDraft('');
  };

  const handleTagKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter' || event.key === ',') {
      event.preventDefault();
      addTagFromDraft();
    }
  };

  const handleGalleryUpload = async (event: ChangeEvent<HTMLInputElement>) => {
    const fileList = event.target.files;
    event.target.value = '';
    if (!fileList || fileList.length === 0) return;

    const remainingSlots = FIELD_LIMITS.blogMaxGallery - gallery.length;
    if (remainingSlots <= 0) {
      setFormError(
        `Limite de ${FIELD_LIMITS.blogMaxGallery} imagens por nota atingido.`,
      );
      return;
    }

    const files = Array.from(fileList).slice(0, remainingSlots);
    for (const file of files) {
      const validationError = validateImageFile(file);
      if (validationError) {
        setFormError(validationError);
        return;
      }
    }

    setFormError(null);
    setUploadingGallery(true);
    try {
      const uploadedItems: BlogGalleryImage[] = [];
      for (const file of files) {
        const uploaded = await uploadImageToMediaCollection(file, published);
        uploadedItems.push({
          url: uploaded.url,
          storagePath: uploaded.storagePath,
          width: uploaded.width,
          height: uploaded.height,
          caption: '',
        });
      }
      setGallery((prev) =>
        [...prev, ...uploadedItems].slice(0, FIELD_LIMITS.blogMaxGallery),
      );
    } catch (err) {
      setFormError(
        err instanceof Error
          ? err.message
          : 'Não foi possível enviar uma das imagens.',
      );
    } finally {
      setUploadingGallery(false);
    }
  };

  const moveGalleryItem = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= gallery.length) return;
    setGallery((prev) => {
      const next = [...prev];
      const [item] = next.splice(index, 1);
      next.splice(target, 0, item);
      return next;
    });
  };

  const updateGalleryCaption = (index: number, caption: string) => {
    setGallery((prev) =>
      prev.map((item, idx) =>
        idx === index
          ? { ...item, caption: caption.slice(0, FIELD_LIMITS.caption) }
          : item,
      ),
    );
  };

  const removeGalleryItem = (index: number) => {
    setGallery((prev) => prev.filter((_, idx) => idx !== index));
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (submitting || uploadingGallery) return;

    const cleanTitle = title.trim();
    const cleanBody = body.trim();
    if (!cleanTitle) {
      setFormError('Escreva um título para a entrada do diário.');
      return;
    }
    if (cleanBody.length < 2) {
      setFormError('Escreva o texto da entrada.');
      return;
    }

    // Inclui eventual tag ainda digitada no campo
    const finalTags = [...tags];
    if (tagDraft.trim()) {
      for (const part of tagDraft.split(',')) {
        const clean = normalizeTagInput(part);
        if (
          clean &&
          !finalTags.includes(clean) &&
          finalTags.length < FIELD_LIMITS.blogMaxTags
        ) {
          finalTags.push(clean);
        }
      }
    }

    const cover = gallery[0];

    setSubmitting(true);
    setFormError(null);
    try {
      if (editingPost) {
        await updateBlogPost(
          editingPost.id,
          {
            title: cleanTitle,
            body: cleanBody,
            mood,
            listeningTo,
            tags: finalTags,
            gallery,
            imageUrl: cover?.url ?? '',
            storagePath: cover?.storagePath ?? '',
            width: cover?.width ?? 0,
            height: cover?.height ?? 0,
            previewTrack,
            variant,
            pinned,
            published,
          },
          null,
          gallery.length === 0,
        );
        onStatus(
          published
            ? 'Entrada do diário atualizada!'
            : 'Rascunho do diário atualizado.',
        );
      } else {
        await createBlogPost({
          title: cleanTitle,
          body: cleanBody,
          mood,
          listeningTo,
          tags: finalTags,
          gallery,
          imageUrl: cover?.url ?? '',
          storagePath: cover?.storagePath ?? '',
          width: cover?.width ?? 0,
          height: cover?.height ?? 0,
          previewTrack,
          variant,
          pinned,
          published,
        });
        onStatus(
          published
            ? 'Nova nota publicada no diário!'
            : 'Rascunho salvo no diário.',
        );
      }
      resetComposer();
      setComposerOpen(false);
    } catch (err) {
      setFormError(
        err instanceof Error
          ? err.message
          : 'Não foi possível salvar esta entrada agora.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleQuickToggle = async (
    post: BlogPostRecord,
    patch: { published?: boolean; pinned?: boolean },
    successMessage: string,
  ) => {
    try {
      await updateBlogPost(post.id, patch);
      onStatus(successMessage);
    } catch (err) {
      onError(
        err instanceof Error
          ? err.message
          : 'Não foi possível atualizar a entrada.',
      );
    }
  };

  const handleDelete = async (post: BlogPostRecord) => {
    try {
      await deleteBlogPost(post.id);
      setConfirmDeleteId(null);
      if (editingPost?.id === post.id) {
        resetComposer();
        setComposerOpen(false);
      }
      onStatus('Entrada removida do diário.');
    } catch (err) {
      onError(
        err instanceof Error
          ? err.message
          : 'Não foi possível excluir a entrada.',
      );
    }
  };

  const handleSaveQuestion = async (
    question: DiaryQuestionRecord,
    nextPublished: boolean,
  ) => {
    const answerText = (answerDrafts[question.id] ?? '').trim();
    if (nextPublished && !answerText) {
      onError('Escreva uma resposta antes de publicar na caixinha.');
      return;
    }

    setSavingQuestionId(question.id);
    try {
      await updateAdminDiaryQuestion(question.id, {
        answer: answerText,
        published: nextPublished,
      });
      onStatus(
        nextPublished
          ? 'Resposta publicada na caixinha e leitor avisado no sininho!'
          : 'Pergunta ocultada da caixinha pública.',
      );
    } catch (err) {
      onError(
        err instanceof Error
          ? err.message
          : 'Não foi possível salvar a resposta agora.',
      );
    } finally {
      setSavingQuestionId(null);
    }
  };

  const handleDeleteQuestion = async (id: string) => {
    try {
      await deleteAdminDiaryQuestion(id);
      setConfirmDeleteQuestionId(null);
      onStatus('Pergunta removida da caixinha.');
    } catch (err) {
      onError(
        err instanceof Error
          ? err.message
          : 'Não foi possível excluir a pergunta.',
      );
    }
  };

  return (
    <div className="flex flex-col gap-5">
      {/* Sub-abas internas do Diário no Estúdio */}
      <div
        role="tablist"
        aria-label="Gerenciamento do diário"
        className="flex flex-wrap items-center gap-2 border-b border-dashed border-[var(--page-ink)]/25 pb-3"
      >
        <button
          type="button"
          role="tab"
          aria-selected={subtab === 'posts'}
          onClick={() => setSubtab('posts')}
          className={`font-sketch inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 border px-3.5 py-1 text-[14.5px] transition-colors ${
            subtab === 'posts'
              ? 'border-[var(--page-ink)] bg-[var(--page-ink)] text-[var(--page-bg)]'
              : 'border-[var(--page-ink)]/30 bg-[var(--page-surface)] text-[var(--page-ink-soft)] hover:border-[var(--page-ink)] hover:text-[var(--page-ink)]'
          }`}
        >
          <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
          <span>entradas do diário</span>
          <span className="text-xs tabular-nums opacity-75">· {posts.length}</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={subtab === 'questions'}
          onClick={() => setSubtab('questions')}
          className={`font-sketch inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 border px-3.5 py-1 text-[14.5px] transition-colors ${
            subtab === 'questions'
              ? 'border-[var(--page-ink)] bg-[var(--page-ink)] text-[var(--page-bg)]'
              : 'border-[var(--page-ink)]/30 bg-[var(--page-surface)] text-[var(--page-ink-soft)] hover:border-[var(--page-ink)] hover:text-[var(--page-ink)]'
          }`}
        >
          <HelpCircle className="h-3.5 w-3.5" aria-hidden="true" />
          <span>caixinha de perguntas</span>
          {pendingQuestionsCount > 0 ? (
            <span
              className={`text-xs font-medium tabular-nums ${
                subtab === 'questions'
                  ? 'opacity-90'
                  : 'text-[var(--page-accent)]'
              }`}
            >
              · {pendingQuestionsCount}{' '}
              {pendingQuestionsCount === 1 ? 'nova' : 'novas'}
            </span>
          ) : (
            <span className="text-xs tabular-nums opacity-75">
              · {questions.length}
            </span>
          )}
        </button>
      </div>

      {subtab === 'questions' ? (
        /* ================================================================
         * Sub-aba: Moderar e responder Caixinha de Perguntas
         * ================================================================ */
        questionsLoading ? (
          <div className="flex flex-col gap-3 py-4">
            <div className="h-24 w-full animate-pulse bg-[var(--page-ink)]/8" />
            <div className="h-24 w-full animate-pulse bg-[var(--page-ink)]/8" />
          </div>
        ) : sortedQuestions.length === 0 ? (
          <div className="pr-2 pb-2">
            <SketchBox
              variant="c"
              crosshatchShadow={false}
              contentClassName="flex min-h-[200px] flex-col items-center justify-center gap-2 p-8 text-center"
            >
              <p className="font-sketch text-xl text-[var(--page-ink)]">
                nenhuma pergunta na caixinha ainda
              </p>
              <p className="max-w-[400px] text-xs leading-relaxed text-[var(--page-ink-soft)]">
                Quando os visitantes enviarem perguntas pela aba “caixinha de perguntas” no Diário, elas aparecem aqui para você responder e publicar.
              </p>
            </SketchBox>
          </div>
        ) : (
          <div className="flex flex-col gap-3.5">
            {sortedQuestions.map((q) => {
              const draft = answerDrafts[q.id] ?? '';
              const isSaving = savingQuestionId === q.id;
              const isDeleting = confirmDeleteQuestionId === q.id;
              const dateLabel = formatAdminBlogDate(q.createdAt);

              return (
                <div key={q.id} className="pr-1.5 pb-1.5">
                  <SketchBox
                    variant={q.published ? 'a' : 'b'}
                    crosshatchShadow={false}
                    contentClassName="flex flex-col gap-3 p-4 sm:p-5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span className="font-medium text-[var(--page-ink)]">
                          @{q.authorUsername}
                        </span>
                        {dateLabel && (
                          <>
                            <span aria-hidden="true" className="opacity-40">
                              ·
                            </span>
                            <span className="tabular-nums text-[var(--page-ink-soft)]">
                              {dateLabel}
                            </span>
                          </>
                        )}
                        <span aria-hidden="true" className="opacity-40">
                          ·
                        </span>
                        <span
                          className={
                            q.published
                              ? 'text-[var(--page-ink-soft)]'
                              : 'font-medium text-[var(--page-accent)]'
                          }
                        >
                          {q.published
                            ? 'publicada no diário'
                            : q.answer.trim()
                              ? 'oculta (rascunho)'
                              : 'aguardando resposta'}
                        </span>
                      </div>

                      {isDeleting ? (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => void handleDeleteQuestion(q.id)}
                            className="cursor-pointer bg-[var(--page-accent)] px-2.5 py-1 text-xs font-medium text-white"
                          >
                            confirmar
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteQuestionId(null)}
                            className="cursor-pointer px-2 py-1 text-xs text-[var(--page-ink-soft)] hover:text-[var(--page-ink)]"
                          >
                            não
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteQuestionId(q.id)}
                          aria-label="Excluir pergunta"
                          title="Excluir pergunta"
                          className="inline-flex h-8 w-8 cursor-pointer items-center justify-center text-[var(--page-ink-soft)] hover:text-[var(--page-accent)]"
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        </button>
                      )}
                    </div>

                    <p className="font-sketch text-lg leading-snug whitespace-pre-line text-[var(--page-ink)]">
                      “{q.question}”
                    </p>

                    <label className="flex flex-col gap-1">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="font-sketch text-[13.5px] text-[var(--page-ink)]">
                          sua resposta
                        </span>
                        <span className="text-[11px] tabular-nums text-[var(--page-ink-soft)]">
                          {draft.length}/{FIELD_LIMITS.diaryAnswerMax}
                        </span>
                      </div>
                      <textarea
                        rows={3}
                        value={draft}
                        onChange={(e) =>
                          setAnswerDrafts((prev) => ({
                            ...prev,
                            [q.id]: e.target.value,
                          }))
                        }
                        maxLength={FIELD_LIMITS.diaryAnswerMax}
                        placeholder="Escreva sua resposta para o leitor..."
                        className="sketch-field w-full resize-y px-3 py-2 text-xs leading-relaxed"
                      />
                    </label>

                    <div className="flex flex-wrap items-center justify-end gap-2">
                      {q.published && (
                        <button
                          type="button"
                          disabled={isSaving}
                          onClick={() => void handleSaveQuestion(q, false)}
                          className="inline-flex min-h-[34px] cursor-pointer items-center gap-1.5 border border-[var(--page-ink)]/35 px-3 py-1 text-xs text-[var(--page-ink-soft)] hover:border-[var(--page-ink)] hover:text-[var(--page-ink)] disabled:opacity-50"
                        >
                          <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>ocultar</span>
                        </button>
                      )}

                      <button
                        type="button"
                        disabled={isSaving || !draft.trim()}
                        onClick={() => void handleSaveQuestion(q, true)}
                        className="font-sketch inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 border-2 border-[var(--page-ink)] bg-[var(--page-ink)] px-4 py-1 text-sm text-[var(--page-bg)] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        <Check className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>
                          {isSaving
                            ? 'salvando...'
                            : q.published
                              ? 'atualizar resposta'
                              : 'salvar e publicar'}
                        </span>
                      </button>
                    </div>
                  </SketchBox>
                </div>
              );
            })}
          </div>
        )
      ) : (
        /* ================================================================
         * Sub-aba: Entradas do Diário (compositor + lista)
         * ================================================================ */
        <>
          {composerOpen && (
            <div ref={composerRef} className="pr-1.5 pb-1.5">
              <SketchBox
                variant="b"
                doubleFrame
                crosshatchShadow
                className="paper-sheet-grain"
                contentClassName="flex flex-col gap-4 p-5 sm:p-6"
              >
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-sketch text-xl text-[var(--page-ink)]">
                    {editingPost
                      ? 'editar entrada do diário'
                      : 'nova entrada no diário'}
                  </h2>
                  <button
                    type="button"
                    onClick={() => {
                      resetComposer();
                      setComposerOpen(false);
                    }}
                    aria-label="Fechar editor do diário"
                    className="inline-flex h-8 w-8 cursor-pointer items-center justify-center text-[var(--page-ink-soft)] hover:bg-[var(--page-hover-tint)] hover:text-[var(--page-ink)]"
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>

                <form
                  onSubmit={(e) => void handleSubmit(e)}
                  className="flex flex-col gap-4"
                >
                  <label className="flex flex-col gap-1">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="font-sketch text-[14.5px] text-[var(--page-ink)]">
                        título da nota *
                      </span>
                      <span className="text-[11px] tabular-nums text-[var(--page-ink-soft)]">
                        {title.length}/{FIELD_LIMITS.blogTitleMax}
                      </span>
                    </div>
                    <input
                      type="text"
                      required
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      maxLength={FIELD_LIMITS.blogTitleMax}
                      placeholder="ex.: sobre rabiscar de madrugada sem cobrança"
                      className="sketch-field min-h-[40px] w-full px-3 py-1.5 text-sm"
                    />
                  </label>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <label className="flex flex-col gap-1">
                      <span className="font-sketch text-[13.5px] text-[var(--page-ink)]">
                        clima / humor{' '}
                        <span className="text-[11px] text-[var(--page-ink-soft)]">
                          (opcional)
                        </span>
                      </span>
                      <input
                        type="text"
                        value={mood}
                        onChange={(e) => setMood(e.target.value)}
                        maxLength={FIELD_LIMITS.blogMoodMax}
                        placeholder="ex.: chuvoso e tranquilo"
                        className="sketch-field min-h-[38px] w-full px-3 py-1 text-xs"
                      />
                    </label>

                    <label className="flex flex-col gap-1">
                      <span className="font-sketch text-[13.5px] text-[var(--page-ink)]">
                        ouvindo enquanto escrevo{' '}
                        <span className="text-[11px] text-[var(--page-ink-soft)]">
                          (opcional)
                        </span>
                      </span>
                      <input
                        type="text"
                        value={listeningTo}
                        onChange={(e) => setListeningTo(e.target.value)}
                        maxLength={FIELD_LIMITS.blogListeningMax}
                        placeholder="ex.: Elliot Smith — Between the Bars"
                        className="sketch-field min-h-[38px] w-full px-3 py-1 text-xs"
                      />
                    </label>
                  </div>

                  {/* Tags para busca e filtro no diário */}
                  <div className="flex flex-col gap-1.5">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="font-sketch inline-flex items-center gap-1.5 text-[13.5px] text-[var(--page-ink)]">
                        <Tag className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>tags / assuntos</span>
                        <span className="text-[11px] text-[var(--page-ink-soft)]">
                          (opcional, até {FIELD_LIMITS.blogMaxTags})
                        </span>
                      </span>
                      <span className="text-[11px] tabular-nums text-[var(--page-ink-soft)]">
                        {tags.length}/{FIELD_LIMITS.blogMaxTags}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="text"
                        value={tagDraft}
                        onChange={(e) => setTagDraft(e.target.value)}
                        onKeyDown={handleTagKeyDown}
                        disabled={tags.length >= FIELD_LIMITS.blogMaxTags}
                        maxLength={FIELD_LIMITS.blogTagMax}
                        placeholder="ex.: processo, rascunho, música (Enter ou vírgula)"
                        className="sketch-field min-h-[36px] min-w-[200px] flex-1 px-3 py-1 text-xs disabled:opacity-55"
                      />
                      <button
                        type="button"
                        disabled={
                          !tagDraft.trim() ||
                          tags.length >= FIELD_LIMITS.blogMaxTags
                        }
                        onClick={() => addTagFromDraft()}
                        className="inline-flex min-h-[36px] cursor-pointer items-center gap-1 border border-[var(--page-ink)]/40 px-3 py-1 text-xs text-[var(--page-ink)] hover:border-[var(--page-ink)] hover:bg-[var(--page-hover-tint)] disabled:cursor-not-allowed disabled:opacity-45"
                      >
                        <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Adicionar</span>
                      </button>
                    </div>

                    {tags.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5 pt-1">
                        {tags.map((tag) => (
                          <button
                            key={tag}
                            type="button"
                            onClick={() =>
                              setTags((prev) => prev.filter((t) => t !== tag))
                            }
                            aria-label={`Remover tag ${tag}`}
                            className="inline-flex cursor-pointer items-center gap-1 border border-[var(--page-ink)]/35 bg-[var(--page-surface)] px-2 py-0.5 text-xs text-[var(--page-ink)] hover:border-[var(--page-accent)] hover:text-[var(--page-accent)]"
                          >
                            <span>#{tag}</span>
                            <X className="h-3 w-3" aria-hidden="true" />
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  <label className="flex flex-col gap-1">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="font-sketch text-[14.5px] text-[var(--page-ink)]">
                        texto da página *
                      </span>
                      <span className="text-[11px] tabular-nums text-[var(--page-ink-soft)]">
                        {body.length}/{FIELD_LIMITS.blogBodyMax}
                      </span>
                    </div>
                    <textarea
                      rows={8}
                      required
                      value={body}
                      onChange={(e) => setBody(e.target.value)}
                      maxLength={FIELD_LIMITS.blogBodyMax}
                      placeholder="Escreva como numa página de caderno ou blog das antigas. Linhas em branco separam parágrafos; comece uma linha com > para destacar uma citação."
                      className="sketch-field sketch-notebook-lined w-full resize-y px-3.5 py-2 text-sm leading-[1.72]"
                    />
                  </label>

                  {/* Galeria de múltiplas imagens (até 6 recortes/rascunhos) */}
                  <div className="flex flex-col gap-2">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <span className="font-sketch text-[13.5px] text-[var(--page-ink)]">
                        galeria de recortes e fotos{' '}
                        <span className="text-[11px] text-[var(--page-ink-soft)]">
                          (opcional, até {FIELD_LIMITS.blogMaxGallery} imagens)
                        </span>
                      </span>
                      <span className="text-[11px] tabular-nums text-[var(--page-ink-soft)]">
                        {gallery.length}/{FIELD_LIMITS.blogMaxGallery}
                      </span>
                    </div>

                    <input
                      ref={fileInputRef}
                      type="file"
                      multiple
                      accept="image/png,image/jpeg,image/webp,image/gif,image/avif"
                      onChange={(e) => void handleGalleryUpload(e)}
                      className="sr-only"
                    />

                    {gallery.length > 0 && (
                      <div className="flex flex-col gap-2">
                        {gallery.map((img, idx) => (
                          <div
                            key={`${img.url}-${idx}`}
                            className="flex flex-wrap items-center gap-3 border border-dashed border-[var(--page-ink)]/30 bg-[var(--page-surface-inner)]/50 p-2.5 sm:flex-nowrap"
                          >
                            <BlogThumb
                              src={img.url}
                              alt={img.caption || `Recorte ${idx + 1}`}
                              className="h-16 w-20"
                            />
                            <div className="flex min-w-0 flex-1 flex-col gap-1">
                              <span className="text-[11px] text-[var(--page-ink-soft)]">
                                {idx === 0
                                  ? 'Capa da nota (1ª imagem)'
                                  : `Imagem ${idx + 1}`}
                              </span>
                              <input
                                type="text"
                                value={img.caption ?? ''}
                                onChange={(e) =>
                                  updateGalleryCaption(idx, e.target.value)
                                }
                                maxLength={FIELD_LIMITS.caption}
                                placeholder="Legenda opcional para este recorte..."
                                className="sketch-field min-h-[34px] w-full px-2.5 py-1 text-xs"
                              />
                            </div>
                            <div className="flex shrink-0 items-center gap-1">
                              <button
                                type="button"
                                disabled={idx === 0}
                                onClick={() => moveGalleryItem(idx, -1)}
                                aria-label="Mover imagem para esquerda"
                                title="Mover para antes"
                                className="inline-flex h-8 w-8 cursor-pointer items-center justify-center border border-[var(--page-ink)]/25 text-[var(--page-ink)] hover:border-[var(--page-ink)] disabled:cursor-not-allowed disabled:opacity-35"
                              >
                                <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                disabled={idx === gallery.length - 1}
                                onClick={() => moveGalleryItem(idx, 1)}
                                aria-label="Mover imagem para direita"
                                title="Mover para depois"
                                className="inline-flex h-8 w-8 cursor-pointer items-center justify-center border border-[var(--page-ink)]/25 text-[var(--page-ink)] hover:border-[var(--page-ink)] disabled:cursor-not-allowed disabled:opacity-35"
                              >
                                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                onClick={() => removeGalleryItem(idx)}
                                aria-label="Remover imagem"
                                title="Remover"
                                className="inline-flex h-8 w-8 cursor-pointer items-center justify-center text-[var(--page-ink-soft)] hover:text-[var(--page-accent)]"
                              >
                                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    {gallery.length < FIELD_LIMITS.blogMaxGallery && (
                      <button
                        type="button"
                        disabled={uploadingGallery}
                        onClick={() => fileInputRef.current?.click()}
                        className="inline-flex min-h-[40px] w-fit cursor-pointer items-center gap-2 border border-dashed border-[var(--page-ink)]/40 px-3.5 py-1.5 text-xs text-[var(--page-ink-soft)] transition-colors hover:border-[var(--page-ink)] hover:text-[var(--page-ink)] disabled:cursor-wait disabled:opacity-60"
                      >
                        {uploadingGallery ? (
                          <Loader2
                            className="h-3.5 w-3.5 animate-spin"
                            aria-hidden="true"
                          />
                        ) : (
                          <ImagePlus className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                        <span>
                          {uploadingGallery
                            ? 'Enviando imagem...'
                            : gallery.length === 0
                              ? 'Colar fotos, rascunhos ou capturas na nota'
                              : 'Adicionar mais imagens'}
                        </span>
                      </button>
                    )}
                  </div>

                  {/* Prévia musical opcional na nota */}
                  <div className="flex flex-col gap-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-sketch inline-flex items-center gap-1.5 text-[13.5px] text-[var(--page-ink)]">
                        <Music2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>trilha sonora / prévia musical</span>
                        <span className="text-[11px] text-[var(--page-ink-soft)]">
                          (opcional)
                        </span>
                      </span>
                      {!showMusicEditor && !previewTrack && (
                        <button
                          type="button"
                          onClick={() => setShowMusicEditor(true)}
                          className="cursor-pointer text-xs text-[var(--page-ink-soft)] underline underline-offset-2 hover:text-[var(--page-ink)]"
                        >
                          anexar música nesta nota
                        </button>
                      )}
                    </div>

                    {(showMusicEditor || previewTrack) && (
                      <AdminPreviewTrackEditor
                        value={previewTrack}
                        artistHint={listeningTo}
                        onChange={(next) => setPreviewTrack(next)}
                      />
                    )}
                  </div>

                  <SketchDivider
                    orientation="horizontal"
                    variant="a"
                    dashed
                    className="opacity-40"
                  />

                  {/* Opções de publicação e fixação */}
                  <div className="flex flex-wrap items-center justify-between gap-4">
                    <div className="flex flex-wrap items-center gap-5">
                      <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-[var(--page-ink)]">
                        <input
                          type="checkbox"
                          checked={published}
                          onChange={(e) => setPublished(e.target.checked)}
                          className="h-4 w-4 accent-[var(--page-ink)]"
                        />
                        <span>
                          Publicar no diário (desmarque para salvar rascunho)
                        </span>
                      </label>

                      <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-[var(--page-ink)]">
                        <input
                          type="checkbox"
                          checked={pinned}
                          onChange={(e) => setPinned(e.target.checked)}
                          className="h-4 w-4 accent-[var(--page-accent)]"
                        />
                        <span>Fixar no topo</span>
                      </label>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={submitting || uploadingGallery}
                        onClick={() => {
                          resetComposer();
                          setComposerOpen(false);
                        }}
                        className="inline-flex min-h-[38px] cursor-pointer items-center border border-[var(--page-ink)]/30 px-3.5 py-1 text-xs text-[var(--page-ink-soft)] hover:text-[var(--page-ink)]"
                      >
                        Cancelar
                      </button>
                      <button
                        type="submit"
                        disabled={submitting || uploadingGallery}
                        className="font-sketch inline-flex min-h-[38px] cursor-pointer items-center border-2 border-[var(--page-ink)] bg-[var(--page-ink)] px-5 py-1 text-base text-[var(--page-bg)] transition-opacity hover:opacity-90 disabled:opacity-55"
                      >
                        {submitting
                          ? 'salvando...'
                          : editingPost
                            ? 'salvar alterações'
                            : published
                              ? 'publicar nota'
                              : 'salvar rascunho'}
                      </button>
                    </div>
                  </div>

                  {formError && (
                    <p
                      role="alert"
                      className="text-xs font-medium text-[var(--page-accent)]"
                    >
                      {formError}
                    </p>
                  )}
                </form>
              </SketchBox>
            </div>
          )}

          {/* Lista de entradas do diário */}
          {posts.length === 0 ? (
            <div className="pr-2 pb-2">
              <SketchBox
                variant="c"
                crosshatchShadow={false}
                contentClassName="flex min-h-[210px] flex-col items-center justify-center gap-2.5 p-8 text-center"
              >
                <p className="font-sketch text-xl text-[var(--page-ink)]">
                  nenhuma página escrita no diário ainda
                </p>
                <p className="max-w-[380px] text-xs leading-relaxed text-[var(--page-ink-soft)]">
                  Clique em “nova entrada” acima para escrever sobre bastidores, processo criativo, descobertas ou pensamentos do dia.
                </p>
              </SketchBox>
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              {posts.map((post) => {
                const isDeleting = confirmDeleteId === post.id;
                const dateLabel = formatAdminBlogDate(post.createdAt);
                const photoCount =
                  post.gallery && post.gallery.length > 0
                    ? post.gallery.length
                    : post.imageUrl
                      ? 1
                      : 0;
                const excerpt =
                  post.body.length > 180
                    ? `${post.body.slice(0, 180).trim()}...`
                    : post.body;

                return (
                  <div key={post.id} className="pr-1.5 pb-1.5">
                    <SketchBox
                      variant={post.variant}
                      crosshatchShadow={false}
                      contentClassName="flex flex-wrap items-start justify-between gap-3.5 p-4 sm:flex-nowrap"
                    >
                      <div className="flex min-w-0 flex-1 items-start gap-3.5">
                        {post.imageUrl && (
                          <BlogThumb src={post.imageUrl} alt={post.title} />
                        )}

                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                            <h3 className="font-sketch text-lg leading-snug text-[var(--page-ink)]">
                              {post.title}
                            </h3>
                            {post.pinned && (
                              <span className="text-[11px] font-medium text-[var(--page-accent)]">
                                · fixada
                              </span>
                            )}
                            {!post.published && (
                              <span className="text-[11px] font-medium text-[var(--page-accent)]">
                                · rascunho
                              </span>
                            )}
                          </div>

                          <p className="text-[11px] tabular-nums text-[var(--page-ink-soft)]">
                            /diario/{post.slug}
                            {dateLabel ? ` · ${dateLabel}` : ''}
                            {' · '}
                            {post.likeCount}{' '}
                            {post.likeCount === 1 ? 'curtida' : 'curtidas'}
                            {' · '}
                            {post.commentCount}{' '}
                            {post.commentCount === 1
                              ? 'comentário'
                              : 'comentários'}
                            {photoCount > 1 ? ` · ${photoCount} fotos` : ''}
                            {post.previewTrack ? ' · prévia musical' : ''}
                          </p>

                          {(post.mood ||
                            post.listeningTo ||
                            (post.tags && post.tags.length > 0)) && (
                            <p className="text-[11px] italic text-[var(--page-ink-soft)]">
                              {[
                                post.mood ? `clima: ${post.mood}` : '',
                                post.listeningTo
                                  ? `ouvindo: ${post.listeningTo}`
                                  : '',
                                post.tags && post.tags.length > 0
                                  ? post.tags.map((t) => `#${t}`).join(' ')
                                  : '',
                              ]
                                .filter(Boolean)
                                .join(' · ')}
                            </p>
                          )}

                          <p className="line-clamp-2 text-xs leading-relaxed text-[var(--page-ink)]/90">
                            {excerpt}
                          </p>
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          onClick={() =>
                            void handleQuickToggle(
                              post,
                              { pinned: !post.pinned },
                              post.pinned
                                ? 'Entrada desafixada do topo.'
                                : 'Entrada fixada no topo do diário.',
                            )
                          }
                          aria-label={
                            post.pinned
                              ? 'Desafixar entrada'
                              : 'Fixar entrada no topo'
                          }
                          title={post.pinned ? 'Desafixar' : 'Fixar no topo'}
                          className={`inline-flex h-9 w-9 cursor-pointer items-center justify-center transition-colors hover:bg-[var(--page-hover-tint)] ${
                            post.pinned
                              ? 'text-[var(--page-accent)]'
                              : 'text-[var(--page-ink-soft)] hover:text-[var(--page-ink)]'
                          }`}
                        >
                          {post.pinned ? (
                            <PinOff className="h-4 w-4" aria-hidden="true" />
                          ) : (
                            <Pin className="h-4 w-4" aria-hidden="true" />
                          )}
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            void handleQuickToggle(
                              post,
                              { published: !post.published },
                              post.published
                                ? 'Entrada movida para rascunho.'
                                : 'Entrada publicada no diário!',
                            )
                          }
                          aria-label={
                            post.published
                              ? 'Mover para rascunho'
                              : 'Publicar no diário'
                          }
                          title={
                            post.published ? 'Tornar rascunho' : 'Publicar'
                          }
                          className="inline-flex h-9 w-9 cursor-pointer items-center justify-center text-[var(--page-ink-soft)] transition-colors hover:bg-[var(--page-hover-tint)] hover:text-[var(--page-ink)]"
                        >
                          {post.published ? (
                            <Eye className="h-4 w-4" aria-hidden="true" />
                          ) : (
                            <EyeOff
                              className="h-4 w-4 text-[var(--page-accent)]"
                              aria-hidden="true"
                            />
                          )}
                        </button>

                        <button
                          type="button"
                          onClick={() => openEdit(post)}
                          aria-label={`Editar ${post.title}`}
                          title="Editar entrada"
                          className="inline-flex h-9 w-9 cursor-pointer items-center justify-center text-[var(--page-ink-soft)] transition-colors hover:bg-[var(--page-hover-tint)] hover:text-[var(--page-ink)]"
                        >
                          <Pencil className="h-4 w-4" aria-hidden="true" />
                        </button>

                        {isDeleting ? (
                          <div className="flex items-center gap-1 pl-1">
                            <button
                              type="button"
                              onClick={() => void handleDelete(post)}
                              className="cursor-pointer bg-[var(--page-accent)] px-2.5 py-1 text-xs font-medium text-white"
                            >
                              confirmar
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="cursor-pointer px-2 py-1 text-xs text-[var(--page-ink-soft)] hover:text-[var(--page-ink)]"
                            >
                              não
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(post.id)}
                            aria-label={`Excluir ${post.title}`}
                            title="Excluir entrada"
                            className="inline-flex h-9 w-9 cursor-pointer items-center justify-center text-[var(--page-ink-soft)] transition-colors hover:bg-[var(--page-hover-tint)] hover:text-[var(--page-accent)]"
                          >
                            <Trash2 className="h-4 w-4" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    </SketchBox>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}
    </div>
  );
}
