import {
  type ChangeEvent,
  type FormEvent,
  useEffect,
  useRef,
  useState,
} from 'react';
import {
  Eye,
  EyeOff,
  ImagePlus,
  Pencil,
  Pin,
  PinOff,
  Trash2,
  X,
} from 'lucide-react';
import { SketchBox, SketchDivider, type SketchVariant } from './SketchPrimitives';
import { useResolvedMediaUrl } from '../lib/mediaStore';
import {
  createBlogPost,
  deleteBlogPost,
  FIELD_LIMITS,
  updateBlogPost,
  validateImageFile,
  type BlogPostRecord,
} from '../lib/portfolioData';

interface AdminBlogManagerProps {
  posts: BlogPostRecord[];
  openNewSignal: number;
  onStatus: (message: string) => void;
  onError: (message: string) => void;
}

const VARIANTS: SketchVariant[] = ['a', 'b', 'c', 'd'];

function BlogThumb({ src, alt }: { src: string; alt: string }) {
  const { resolvedUrl } = useResolvedMediaUrl(src);
  if (!resolvedUrl) {
    return (
      <div
        aria-hidden="true"
        className="h-16 w-16 shrink-0 animate-pulse border border-[var(--page-ink)]/20 bg-[var(--page-surface-inner)]/70"
      />
    );
  }
  return (
    <img
      src={resolvedUrl}
      alt={alt}
      referrerPolicy="no-referrer"
      decoding="async"
      className="h-16 w-16 shrink-0 border border-[var(--page-ink)]/30 object-cover"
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

export function AdminBlogManager({
  posts,
  openNewSignal,
  onStatus,
  onError,
}: AdminBlogManagerProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const composerRef = useRef<HTMLDivElement | null>(null);

  const [composerOpen, setComposerOpen] = useState(false);
  const [editingPost, setEditingPost] = useState<BlogPostRecord | null>(null);

  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [mood, setMood] = useState('');
  const [listeningTo, setListeningTo] = useState('');
  const [variant, setVariant] = useState<SketchVariant>('a');
  const [pinned, setPinned] = useState(false);
  const [published, setPublished] = useState(true);

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [filePreviewUrl, setFilePreviewUrl] = useState<string | null>(null);
  const [existingImageUrl, setExistingImageUrl] = useState('');
  const [removeExistingImage, setRemoveExistingImage] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const { resolvedUrl: resolvedExistingImage } = useResolvedMediaUrl(
    removeExistingImage ? '' : existingImageUrl,
  );

  useEffect(() => {
    return () => {
      if (filePreviewUrl) URL.revokeObjectURL(filePreviewUrl);
    };
  }, [filePreviewUrl]);

  const resetComposer = () => {
    setEditingPost(null);
    setTitle('');
    setBody('');
    setMood('');
    setListeningTo('');
    setVariant(VARIANTS[posts.length % VARIANTS.length]);
    setPinned(false);
    setPublished(true);
    setSelectedFile(null);
    setFilePreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
    setExistingImageUrl('');
    setRemoveExistingImage(false);
    setFormError(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  useEffect(() => {
    if (openNewSignal === 0) return;
    resetComposer();
    setComposerOpen(true);
    window.requestAnimationFrame(() => {
      composerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openNewSignal]);

  const openEdit = (post: BlogPostRecord) => {
    setEditingPost(post);
    setTitle(post.title);
    setBody(post.body);
    setMood(post.mood);
    setListeningTo(post.listeningTo);
    setVariant(post.variant);
    setPinned(post.pinned);
    setPublished(post.published);
    setSelectedFile(null);
    setFilePreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
    setExistingImageUrl(post.imageUrl || '');
    setRemoveExistingImage(false);
    setFormError(null);
    setComposerOpen(true);
    window.requestAnimationFrame(() => {
      composerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  };

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    const validationError = validateImageFile(file);
    if (validationError) {
      setFormError(validationError);
      return;
    }

    setFormError(null);
    setSelectedFile(file);
    setRemoveExistingImage(false);
    setFilePreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return URL.createObjectURL(file);
    });
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (submitting) return;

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
            variant,
            pinned,
            published,
          },
          selectedFile,
          removeExistingImage && !selectedFile,
        );
        onStatus(
          published
            ? 'Entrada do diário atualizada!'
            : 'Rascunho do diário atualizado.',
        );
      } else {
        await createBlogPost(
          {
            title: cleanTitle,
            body: cleanBody,
            mood,
            listeningTo,
            variant,
            pinned,
            published,
          },
          selectedFile,
        );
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

  const activePreviewUrl = filePreviewUrl || resolvedExistingImage || null;

  return (
    <div className="flex flex-col gap-5">
      {/* Editor / Compositor de entrada do diário */}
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
                {editingPost ? 'editar entrada do diário' : 'nova entrada no diário'}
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
              className="flex flex-col gap-3.5"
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

              {/* Imagem opcional (recorte polaroid) */}
              <div className="flex flex-col gap-2">
                <span className="font-sketch text-[13.5px] text-[var(--page-ink)]">
                  recorte ou foto anexa{' '}
                  <span className="text-[11px] text-[var(--page-ink-soft)]">
                    (opcional)
                  </span>
                </span>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif,image/avif"
                  onChange={handleFileChange}
                  className="sr-only"
                />

                {activePreviewUrl ? (
                  <div className="flex flex-wrap items-center gap-3 border border-dashed border-[var(--page-ink)]/30 bg-[var(--page-surface-inner)]/50 p-2.5">
                    <img
                      src={activePreviewUrl}
                      alt="Prévia do recorte da entrada"
                      className="h-20 w-24 border border-[var(--page-ink)]/30 object-cover"
                    />
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="inline-flex min-h-[34px] cursor-pointer items-center gap-1.5 border border-[var(--page-ink)]/35 px-3 py-1 text-xs text-[var(--page-ink)] hover:bg-[var(--page-hover-tint)]"
                      >
                        <ImagePlus className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Trocar imagem</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedFile(null);
                          setFilePreviewUrl((prev) => {
                            if (prev) URL.revokeObjectURL(prev);
                            return null;
                          });
                          setRemoveExistingImage(true);
                        }}
                        className="inline-flex min-h-[34px] cursor-pointer items-center gap-1 px-2.5 py-1 text-xs text-[var(--page-accent)] hover:underline"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Remover</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex min-h-[40px] w-fit cursor-pointer items-center gap-2 border border-dashed border-[var(--page-ink)]/40 px-3.5 py-1.5 text-xs text-[var(--page-ink-soft)] transition-colors hover:border-[var(--page-ink)] hover:text-[var(--page-ink)]"
                  >
                    <ImagePlus className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Colar uma foto, rascunho ou captura na nota</span>
                  </button>
                )}
              </div>

              <SketchDivider orientation="horizontal" variant="a" dashed className="opacity-40" />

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
                    <span>Publicar no diário (desmarque para salvar rascunho)</span>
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
                    disabled={submitting}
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
                    disabled={submitting}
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
                <p role="alert" className="text-xs font-medium text-[var(--page-accent)]">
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
                        {post.commentCount === 1 ? 'comentário' : 'comentários'}
                      </p>

                      {(post.mood || post.listeningTo) && (
                        <p className="text-[11px] italic text-[var(--page-ink-soft)]">
                          {[
                            post.mood ? `clima: ${post.mood}` : '',
                            post.listeningTo ? `ouvindo: ${post.listeningTo}` : '',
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
                      aria-label={post.pinned ? 'Desafixar entrada' : 'Fixar entrada no topo'}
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
                        post.published ? 'Mover para rascunho' : 'Publicar no diário'
                      }
                      title={post.published ? 'Tornar rascunho' : 'Publicar'}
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
    </div>
  );
}
