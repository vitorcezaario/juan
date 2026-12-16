import { type FormEvent, useEffect, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { PenLine, Send } from 'lucide-react';
import {
  SketchBox,
  SketchDivider,
  type SketchVariant,
} from '../components/SketchPrimitives';
import { SignaturePad, SignatureSvg } from '../components/SignaturePad';
import { TactilePaperTilt } from '../components/TactilePaperTilt';
import { VisitorAvatar } from '../components/VisitorAvatar';
import { useVisitorAuth } from '../contexts/VisitorAuthContext';
import {
  FIELD_LIMITS,
  getCachedPublishedGuestbook,
  hasCachedPublishedGuestbook,
  submitGuestbookEntry,
  subscribePublishedGuestbook,
  type GuestbookEntryRecord,
  type SignatureStroke,
} from '../lib/portfolioData';

const VARIANTS: SketchVariant[] = ['a', 'b', 'c', 'd'];

const NOTE_TILT_PATTERN = [
  'sm:-rotate-[0.65deg] sm:hover:rotate-0',
  'sm:rotate-[0.55deg] sm:hover:rotate-0',
  'sm:-rotate-[0.45deg] sm:hover:rotate-0',
  'sm:rotate-[0.6deg] sm:hover:rotate-0',
];

function formatGuestbookDate(timestamp: number): string {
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

export function RecadosPage() {
  const prefersReducedMotion = useReducedMotion();
  const { user, isSignedIn, openAuthModal, openProfileCard } = useVisitorAuth();
  const [entries, setEntries] = useState<GuestbookEntryRecord[]>(
    getCachedPublishedGuestbook,
  );
  const [hasLoaded, setHasLoaded] = useState<boolean>(
    hasCachedPublishedGuestbook,
  );
  const [composerOpen, setComposerOpen] = useState(false);

  const [author, setAuthor] = useState('');
  const [location, setLocation] = useState('');
  const [message, setMessage] = useState('');
  const [signatureStrokes, setSignatureStrokes] = useState<SignatureStroke[]>(
    [],
  );
  const [websiteHoneypot, setWebsiteHoneypot] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmationText, setConfirmationText] = useState<string | null>(null);

  useEffect(() => {
    if (user) {
      setAuthor((prev) => (prev.trim() ? prev : user.displayName));
      if (user.location) {
        setLocation((prev) => (prev.trim() ? prev : user.location));
      }
    }
  }, [user]);

  useEffect(() => {
    return subscribePublishedGuestbook(
      (items) => {
        setEntries(items);
        setHasLoaded(true);
      },
      () => {
        setHasLoaded(true);
      },
    );
  }, []);

  // Se o caderno ainda estiver vazio quando terminar de carregar, abre o compositor automaticamente
  useEffect(() => {
    if (hasLoaded && entries.length === 0) {
      setComposerOpen(true);
    }
  }, [entries.length, hasLoaded]);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (submitting) return;

    if (!isSignedIn || !user) {
      openAuthModal('login', 'Entre ou crie uma conta para assinar o caderno de recados.');
      return;
    }

    const cleanAuthor = author.trim() || user.displayName;
    const cleanMessage = message.trim();
    if (!cleanAuthor) {
      setFormError('Escreva seu nome ou apelido para assinar o caderno.');
      return;
    }
    if (cleanMessage.length < 2) {
      setFormError('Deixe um recado curto antes de enviar.');
      return;
    }

    setFormError(null);
    setConfirmationText(null);
    setSubmitting(true);

    try {
      const chosenVariant = VARIANTS[entries.length % VARIANTS.length];
      await submitGuestbookEntry({
        author: cleanAuthor,
        location: location.trim(),
        message: cleanMessage,
        signatureStrokes,
        variant: chosenVariant,
        website: websiteHoneypot,
      });

      setAuthor(user.displayName);
      setLocation('');
      setMessage('');
      setSignatureStrokes([]);
      setWebsiteHoneypot('');
      setComposerOpen(false);
      setConfirmationText(
        'Recado enviado! Ele aparecerá no caderno assim que for aprovado.',
      );
    } catch (err) {
      setFormError(
        err instanceof Error
          ? err.message
          : 'Não foi possível enviar seu recado agora.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section
      aria-label="Caderno de recados e assinaturas"
      className="flex w-full flex-col items-center gap-5"
    >
      <div className="w-full max-w-[780px] pr-2 pb-2">
        <SketchBox
          variant="c"
          doubleFrame
          cornerTicks
          crosshatchShadow
          className="w-full"
          contentClassName="flex min-h-[340px] w-full flex-col gap-5 px-4 py-6 sm:min-h-[450px] sm:gap-6 sm:px-14 sm:py-12"
        >
          {/* Cabeçalho poético do caderno */}
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-col gap-1">
              <h1 className="font-sketch text-2xl leading-tight text-[var(--page-ink)] sm:text-[26px]">
                caderno de recados
              </h1>
              <p className="text-xs leading-relaxed text-[var(--page-ink-soft)] sm:text-[13px]">
                deixe um bilhete curto ou uma assinatura à mão na passagem por aqui
              </p>
            </div>

            <button
              type="button"
              onClick={() => {
                setComposerOpen((prev) => !prev);
                setFormError(null);
                setConfirmationText(null);
              }}
              aria-expanded={composerOpen}
              className={`inline-flex min-h-[42px] shrink-0 cursor-pointer items-center gap-2 border-[1.5px] px-4 py-2 text-xs font-medium whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--page-ink)] ${
                composerOpen
                  ? 'border-[var(--page-ink)] bg-[var(--page-surface-inner)]/70 text-[var(--page-ink)]'
                  : 'border-[var(--page-ink)] bg-[var(--page-ink)] text-[var(--page-bg)] hover:opacity-90'
              }`}
            >
              <PenLine className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{composerOpen ? 'Fechar folha' : 'Assinar caderno'}</span>
            </button>
          </div>

          {confirmationText && (
            <p
              role="status"
              className="border border-[var(--page-ink)]/30 bg-[var(--page-surface-inner)]/55 px-3.5 py-2 text-xs text-[var(--page-ink)]"
            >
              {confirmationText}
            </p>
          )}

          {/* Folha dobrável de assinatura (exige conta logada para enviar) */}
          <AnimatePresence initial={false}>
            {composerOpen && (
              !isSignedIn || !user ? (
                <motion.div
                  key="guestbook-auth-gate"
                  initial={
                    prefersReducedMotion
                      ? { opacity: 0 }
                      : { opacity: 0, y: -6 }
                  }
                  animate={{ opacity: 1, y: 0 }}
                  exit={
                    prefersReducedMotion
                      ? { opacity: 0 }
                      : { opacity: 0, y: -6 }
                  }
                  transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                  className="flex flex-col gap-3 border border-dashed border-[var(--page-ink)]/30 bg-[var(--page-surface-inner)]/30 p-5 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex flex-col gap-1">
                    <p className="font-sketch text-base text-[var(--page-ink)]">
                      entre com uma conta para assinar o caderno
                    </p>
                    <p className="font-sans text-xs leading-relaxed text-[var(--page-ink-soft)]">
                      seu @usuário fica vinculado ao bilhete e à sua assinatura desenhada à mão.
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        openAuthModal(
                          'login',
                          'Entre na sua conta para assinar o caderno de recados.',
                        )
                      }
                      className="inline-flex min-h-[40px] cursor-pointer items-center border border-[var(--page-ink)] px-4 py-1.5 font-sans text-xs font-medium whitespace-nowrap text-[var(--page-ink)] transition-colors hover:bg-[var(--page-hover-tint)]"
                    >
                      Entrar
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        openAuthModal(
                          'register',
                          'Crie uma conta rápida para deixar seu recado e assinatura.',
                        )
                      }
                      className="inline-flex min-h-[40px] cursor-pointer items-center border border-[var(--page-ink)] bg-[var(--page-ink)] px-4 py-1.5 font-sans text-xs font-medium whitespace-nowrap text-[var(--page-bg)] transition-opacity hover:opacity-90"
                    >
                      Criar conta
                    </button>
                  </div>
                </motion.div>
              ) : (
              <motion.form
                key="guestbook-composer"
                onSubmit={(e) => void handleSubmit(e)}
                initial={
                  prefersReducedMotion
                    ? { opacity: 0 }
                    : { opacity: 0, y: -6 }
                }
                animate={{ opacity: 1, y: 0 }}
                exit={
                  prefersReducedMotion
                    ? { opacity: 0 }
                    : { opacity: 0, y: -6 }
                }
                transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                className="flex flex-col gap-3.5 border border-[var(--page-ink)]/30 bg-[var(--page-surface-inner)]/30 p-4 sm:p-5"
              >
                {/* Campo oculto antispam (invisível para pessoas) */}
                <div aria-hidden="true" className="sr-only">
                  <label>
                    Site
                    <input
                      type="text"
                      name="website"
                      tabIndex={-1}
                      autoComplete="off"
                      value={websiteHoneypot}
                      onChange={(e) => setWebsiteHoneypot(e.target.value)}
                    />
                  </label>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--page-ink)]/12 pb-2 font-sans text-xs text-[var(--page-ink-soft)]">
                  <span className="inline-flex items-center gap-2">
                    <VisitorAvatar
                      src={user.avatarUrl}
                      name={user.displayName}
                      username={user.username}
                      size="xs"
                      accentRing
                    />
                    <span>
                      assinando como{' '}
                      <strong className="font-medium text-[var(--page-ink)]">
                        @{user.username}
                      </strong>
                    </span>
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="flex flex-col gap-1 text-xs text-[var(--page-ink-soft)]">
                    <span>Nome na assinatura *</span>
                    <input
                      type="text"
                      required
                      value={author}
                      onChange={(e) => setAuthor(e.target.value)}
                      maxLength={FIELD_LIMITS.guestbookAuthor}
                      placeholder={user.displayName}
                      className="min-h-[40px] w-full border border-[var(--page-ink)]/35 bg-[var(--page-surface)] px-3 py-1.5 text-sm text-[var(--page-ink)] focus:border-[var(--page-ink)] focus:outline-none"
                    />
                  </label>

                  <label className="flex flex-col gap-1 text-xs text-[var(--page-ink-soft)]">
                    <span>De onde você passa (opcional)</span>
                    <input
                      type="text"
                      value={location}
                      onChange={(e) => setLocation(e.target.value)}
                      maxLength={FIELD_LIMITS.guestbookLocation}
                      placeholder="Ex.: Belo Horizonte - MG"
                      className="min-h-[40px] w-full border border-[var(--page-ink)]/35 bg-[var(--page-surface)] px-3 py-1.5 text-sm text-[var(--page-ink)] focus:border-[var(--page-ink)] focus:outline-none"
                    />
                  </label>
                </div>

                <label className="flex flex-col gap-1 text-xs text-[var(--page-ink-soft)]">
                  <div className="flex items-center justify-between gap-2">
                    <span>Seu recado *</span>
                    <span className="text-[11px] tabular-nums opacity-75">
                      {message.length} / {FIELD_LIMITS.guestbookMessage}
                    </span>
                  </div>
                  <textarea
                    rows={3}
                    required
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    maxLength={FIELD_LIMITS.guestbookMessage}
                    aria-describedby="guestbook-privacy-notice"
                    placeholder="Escreva uma nota curta, uma música ou algo que chamou atenção..."
                    className="w-full resize-y border border-[var(--page-ink)]/35 bg-[var(--page-surface)] px-3 py-2 text-sm leading-relaxed text-[var(--page-ink)] focus:border-[var(--page-ink)] focus:outline-none"
                  />
                </label>

                <SignaturePad
                  strokes={signatureStrokes}
                  onChange={setSignatureStrokes}
                  disabled={submitting}
                />

                {formError && (
                  <p role="alert" className="text-xs text-[var(--page-accent)]">
                    {formError}
                  </p>
                )}

                <p
                  id="guestbook-privacy-notice"
                  className="text-[11px] leading-relaxed text-[var(--page-ink-soft)] opacity-85"
                >
                  Aviso de privacidade (LGPD): nome, recado e assinatura passam
                  por aprovação para exibição pública neste caderno. Não envie
                  dados pessoais sensíveis (como telefone, endereço completo,
                  CPF ou e-mail).
                </p>

                <div className="flex flex-wrap items-center justify-end gap-2 pt-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    {entries.length > 0 && (
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => {
                          setComposerOpen(false);
                          setFormError(null);
                        }}
                        className="inline-flex min-h-[40px] cursor-pointer items-center px-3.5 py-2 text-xs text-[var(--page-ink-soft)] hover:text-[var(--page-ink)]"
                      >
                        Cancelar
                      </button>
                    )}
                    <button
                      type="submit"
                      disabled={submitting}
                      className="inline-flex min-h-[42px] cursor-pointer items-center gap-1.5 border border-[var(--page-ink)] bg-[var(--page-ink)] px-5 py-2 text-xs font-medium whitespace-nowrap text-[var(--page-bg)] transition-opacity hover:opacity-90 disabled:cursor-wait disabled:opacity-55"
                    >
                      <Send className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>
                        {submitting ? 'Enviando...' : 'Enviar para aprovação'}
                      </span>
                    </button>
                  </div>
                </div>
              </motion.form>
              )
            )}
          </AnimatePresence>

          <SketchDivider orientation="horizontal" variant="b" dashed />

          {/* Parede de bilhetes e assinaturas */}
          {!hasLoaded && entries.length === 0 ? (
            <div aria-hidden="true" className="min-h-[180px] w-full" />
          ) : entries.length === 0 ? (
            <div className="mx-auto flex max-w-[340px] flex-col items-center gap-2 py-8 text-center">
              <p className="font-sketch text-lg text-[var(--page-ink)]">
                o caderno ainda está em branco
              </p>
              <p className="text-xs leading-relaxed text-[var(--page-ink-soft)]">
                deixe a primeira assinatura ou um rabisco na folha acima.
              </p>
            </div>
          ) : (
            <div
              className={
                entries.length === 1
                  ? 'mx-auto grid w-full max-w-[440px] grid-cols-1 gap-5'
                  : 'grid w-full grid-cols-1 gap-5 sm:grid-cols-2 sm:gap-6'
              }
            >
              {entries.map((entry, idx) => {
                const tiltClass =
                  NOTE_TILT_PATTERN[idx % NOTE_TILT_PATTERN.length];
                const formattedDate = formatGuestbookDate(entry.createdAt);
                const metaParts = [entry.location, formattedDate].filter(
                  Boolean,
                );

                return (
                  <motion.article
                    key={entry.id}
                    initial={
                      prefersReducedMotion
                        ? { opacity: 0 }
                        : { opacity: 0, y: 10 }
                    }
                    animate={{ opacity: 1, y: 0 }}
                    transition={{
                      duration: 0.22,
                      delay: prefersReducedMotion
                        ? 0
                        : Math.min(idx, 6) * 0.03,
                      ease: [0.16, 1, 0.3, 1],
                    }}
                    className={`transition-transform duration-200 ease-out motion-reduce:transform-none ${tiltClass}`}
                  >
                    <TactilePaperTilt
                      maxTilt={2.5}
                      className="h-full w-full pr-1.5 pb-1.5"
                    >
                      <SketchBox
                        variant={entry.variant}
                        photoCorners
                        crosshatchShadow={false}
                        bleedHover
                        className="h-full w-full"
                        contentClassName="flex h-full flex-col justify-between gap-4 px-5 py-5"
                      >
                        <p className="whitespace-pre-line text-sm leading-relaxed text-[var(--page-ink)]">
                          {entry.message}
                        </p>

                        <div className="flex flex-col gap-2">
                          {entry.signatureStrokes.length > 0 && (
                            <div className="border-t border-dashed border-[var(--page-ink)]/18 pt-2.5">
                              <SignatureSvg
                                strokes={entry.signatureStrokes}
                                label={`Assinatura à mão de ${entry.author}`}
                                className="h-14 w-full max-w-[240px]"
                              />
                            </div>
                          )}

                          <footer className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 border-t border-[var(--page-ink)]/12 pt-2">
                            {entry.username ? (
                              <button
                                type="button"
                                onClick={() => openProfileCard(entry.username!)}
                                title={`Ver perfil de @${entry.username}`}
                                className="group inline-flex min-w-0 cursor-pointer items-center gap-2 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--page-ink)]"
                              >
                                <VisitorAvatar
                                  src={entry.avatarUrl}
                                  name={entry.author}
                                  username={entry.username}
                                  size="xs"
                                />
                                <span className="flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
                                  <span className="font-sketch text-[15px] text-[var(--page-ink)] group-hover:text-[var(--page-accent)] group-hover:underline">
                                    {entry.author}
                                  </span>
                                  <span className="font-sans text-[11px] text-[var(--page-ink-soft)]">
                                    @{entry.username}
                                  </span>
                                </span>
                              </button>
                            ) : (
                              <span className="font-sketch text-[15px] text-[var(--page-ink)]">
                                {entry.author}
                              </span>
                            )}
                            {metaParts.length > 0 && (
                              <span className="text-[11px] tabular-nums text-[var(--page-ink-soft)]">
                                {metaParts.join(' · ')}
                              </span>
                            )}
                          </footer>
                        </div>
                      </SketchBox>
                    </TactilePaperTilt>
                  </motion.article>
                );
              })}
            </div>
          )}
        </SketchBox>
      </div>
    </section>
  );
}
