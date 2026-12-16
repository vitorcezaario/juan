import {
  type ChangeEvent,
  type FormEvent,
  useEffect,
  useRef,
  useState,
} from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  Camera,
  Eye,
  KeyRound,
  LogOut,
  Plus,
  Trash2,
  UserPen,
  X,
} from 'lucide-react';
import { SketchBox, SketchDivider } from './SketchPrimitives';
import { VisitorAvatar } from './VisitorAvatar';
import { VisitorProfileCardModal } from './VisitorProfileCardModal';
import {
  useVisitorAuth,
  type VisitorSocialLink,
  type VisitorSocialPlatform,
} from '../contexts/VisitorAuthContext';
import { FIELD_LIMITS } from '../lib/portfolioData';
import { useBodyScrollLock } from '../lib/useBodyScrollLock';

const SOCIAL_PLATFORM_OPTIONS: ReadonlyArray<{
  value: VisitorSocialPlatform;
  label: string;
  placeholder: string;
}> = [
  { value: 'instagram', label: 'Instagram', placeholder: '@usuario ou https://instagram.com/...' },
  { value: 'x', label: 'X / Twitter', placeholder: '@usuario ou https://x.com/...' },
  { value: 'tiktok', label: 'TikTok', placeholder: '@usuario ou https://tiktok.com/@...' },
  { value: 'spotify', label: 'Spotify', placeholder: 'https://open.spotify.com/user/...' },
  { value: 'youtube', label: 'YouTube', placeholder: '@canal ou https://youtube.com/...' },
  { value: 'letterboxd', label: 'Letterboxd', placeholder: 'usuario ou https://letterboxd.com/...' },
  { value: 'github', label: 'GitHub', placeholder: 'usuario ou https://github.com/...' },
  { value: 'website', label: 'Site / Portfólio', placeholder: 'https://seusite.com' },
];

function getPlatformMeta(platform: VisitorSocialPlatform) {
  return (
    SOCIAL_PLATFORM_OPTIONS.find((opt) => opt.value === platform) ??
    SOCIAL_PLATFORM_OPTIONS[SOCIAL_PLATFORM_OPTIONS.length - 1]
  );
}

export function VisitorAccountMenu() {
  const prefersReducedMotion = useReducedMotion();
  const {
    ready,
    user,
    isSignedIn,
    modalOpen,
    modalMode,
    modalReason,
    profileCardUsername,
    openAuthModal,
    closeAuthModal,
    setModalMode,
    openProfileCard,
    closeProfileCard,
    loginAccount,
    registerAccount,
    updateProfile,
    uploadAvatar,
    removeAvatar,
    logoutAccount,
  } = useVisitorAuth();

  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  // Fechar dropdown ao clicar fora ou apertar Escape
  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMenuOpen(false);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [menuOpen]);

  return (
    <>
      <div ref={menuRef} className="relative shrink-0">
        <button
          type="button"
          onClick={() => {
            if (isSignedIn) {
              setMenuOpen((prev) => !prev);
            } else {
              openAuthModal('login');
            }
          }}
          aria-expanded={isSignedIn ? menuOpen : modalOpen}
          aria-haspopup={isSignedIn ? 'menu' : 'dialog'}
          aria-label={
            isSignedIn && user
              ? `Conta @${user.username}`
              : 'Entrar ou criar conta'
          }
          title={
            isSignedIn && user
              ? `@${user.username} — sua conta`
              : 'Entrar ou criar conta'
          }
          className="sketch-boil-hover inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-full bg-[var(--page-surface)]/85 opacity-85 shadow-xs transition-all duration-150 hover:scale-105 hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--page-ink)] sm:h-10 sm:w-10 sm:bg-transparent sm:opacity-80 sm:shadow-none"
        >
          {ready && isSignedIn && user ? (
            <VisitorAvatar
              src={user.avatarUrl}
              name={user.displayName}
              username={user.username}
              size="sm"
              accentRing
              className="sketch-boil-target"
            />
          ) : (
            <svg
              viewBox="0 0 28 28"
              aria-hidden="true"
              className="sketch-boil-target h-6 w-6 overflow-visible"
              fill="none"
            >
              <path
                d="M 14.3 3.0 C 20.8 2.5, 25.4 7.5, 25.0 14.2 C 24.6 20.7, 19.8 25.3, 13.5 24.9 C 7.2 24.5, 2.8 19.6, 3.1 13.4 C 3.4 7.2, 8.1 3.4, 14.3 3.0 Z"
                fill="var(--page-surface)"
                stroke="var(--page-ink)"
                strokeWidth="1.9"
                strokeLinecap="round"
              />
              <circle
                cx="14"
                cy="11.2"
                r="3.1"
                stroke="var(--page-ink)"
                strokeWidth="1.75"
              />
              <path
                d="M 8.6 20.1 C 9.7 16.9, 11.9 15.8, 14.1 15.8 C 16.3 15.8, 18.4 17.0, 19.4 20.1"
                stroke="var(--page-ink)"
                strokeWidth="1.75"
                strokeLinecap="round"
              />
            </svg>
          )}
        </button>

        {/* Mini-menu compacto quando o visitante já está logado */}
        <AnimatePresence>
          {isSignedIn && user && menuOpen && (
            <motion.div
              role="menu"
              aria-label="Menu da conta"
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
              className="absolute top-12 right-0 z-40 w-56 origin-top-right"
            >
              <SketchBox
                variant="c"
                crosshatchShadow
                className="paper-sheet-grain"
                contentClassName="flex flex-col gap-1 p-2.5"
              >
                <div className="flex items-center gap-2.5 px-1.5 py-1">
                  <VisitorAvatar
                    src={user.avatarUrl}
                    name={user.displayName}
                    username={user.username}
                    size="md"
                    accentRing
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-sketch text-[15px] leading-snug text-[var(--page-ink)]">
                      {user.displayName}
                    </p>
                    <p className="truncate font-sans text-[11px] text-[var(--page-ink-soft)]">
                      @{user.username}
                    </p>
                  </div>
                </div>

                <SketchDivider className="my-0.5 opacity-45" />

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    openProfileCard(user.username);
                  }}
                  className="flex min-h-[36px] w-full cursor-pointer items-center gap-2 px-2 py-1.5 text-left font-sans text-xs text-[var(--page-ink-soft)] transition-colors hover:bg-[var(--page-hover-tint)] hover:text-[var(--page-ink)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--page-ink)]"
                >
                  <Eye className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>Ver meu perfil público</span>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    openAuthModal('profile');
                  }}
                  className="flex min-h-[36px] w-full cursor-pointer items-center gap-2 px-2 py-1.5 text-left font-sans text-xs text-[var(--page-ink-soft)] transition-colors hover:bg-[var(--page-hover-tint)] hover:text-[var(--page-ink)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--page-ink)]"
                >
                  <UserPen className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>Editar perfil e redes</span>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    void logoutAccount();
                  }}
                  className="flex min-h-[36px] w-full cursor-pointer items-center gap-2 px-2 py-1.5 text-left font-sans text-xs text-[var(--page-accent)] transition-colors hover:bg-[var(--page-hover-tint)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--page-ink)]"
                >
                  <LogOut className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>Sair da conta</span>
                </button>
              </SketchBox>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Modal de autenticação / edição de perfil */}
      <AnimatePresence>
        {modalOpen && (
          <VisitorAuthModal
            mode={isSignedIn ? 'profile' : modalMode}
            reason={modalReason}
            onModeChange={setModalMode}
            onClose={closeAuthModal}
            onLogin={loginAccount}
            onRegister={registerAccount}
            onUpdateProfile={updateProfile}
            onUploadAvatar={uploadAvatar}
            onRemoveAvatar={removeAvatar}
            onLogout={logoutAccount}
          />
        )}
      </AnimatePresence>

      {/* Ficha pública de qualquer visitante clicado */}
      <AnimatePresence>
        {profileCardUsername && (
          <VisitorProfileCardModal
            username={profileCardUsername}
            onClose={closeProfileCard}
          />
        )}
      </AnimatePresence>
    </>
  );
}

interface EditableSocialRow {
  id: string;
  platform: VisitorSocialPlatform;
  label: string;
  url: string;
}

interface VisitorAuthModalProps {
  mode: 'login' | 'register' | 'profile';
  reason: string | null;
  onModeChange: (mode: 'login' | 'register' | 'profile') => void;
  onClose: () => void;
  onLogin: (input: { username: string; password: string }) => Promise<unknown>;
  onRegister: (input: {
    username: string;
    displayName?: string;
    password: string;
  }) => Promise<unknown>;
  onUpdateProfile: (input: {
    displayName?: string;
    bio?: string;
    location?: string;
    pronouns?: string;
    socialLinks?: VisitorSocialLink[];
    currentPassword?: string;
    newPassword?: string;
  }) => Promise<{ passwordChanged: boolean }>;
  onUploadAvatar: (file: File) => Promise<unknown>;
  onRemoveAvatar: () => Promise<unknown>;
  onLogout: () => Promise<void>;
}

function toEditableSocialRows(links: VisitorSocialLink[]): EditableSocialRow[] {
  return links.map((link, idx) => ({
    id: `soc_${idx}_${link.platform}`,
    platform: link.platform,
    label: link.label,
    url: link.url,
  }));
}

function VisitorAuthModal({
  mode,
  reason,
  onModeChange,
  onClose,
  onLogin,
  onRegister,
  onUpdateProfile,
  onUploadAvatar,
  onRemoveAvatar,
  onLogout,
}: VisitorAuthModalProps) {
  useBodyScrollLock(true);
  const prefersReducedMotion = useReducedMotion();
  const { user, openProfileCard } = useVisitorAuth();

  const fileInputRef = useRef<HTMLInputElement>(null);

  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState(user?.displayName ?? '');
  const [bio, setBio] = useState(user?.bio ?? '');
  const [location, setLocation] = useState(user?.location ?? '');
  const [pronouns, setPronouns] = useState(user?.pronouns ?? '');
  const [socialRows, setSocialRows] = useState<EditableSocialRow[]>(() =>
    toEditableSocialRows(user?.socialLinks ?? []),
  );

  const [password, setPassword] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [showPasswordChange, setShowPasswordChange] = useState(false);

  const [avatarBusy, setAvatarBusy] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    setDisplayName(user.displayName);
    setBio(user.bio);
    setLocation(user.location);
    setPronouns(user.pronouns);
    setSocialRows(toEditableSocialRows(user.socialLinks));
  }, [user]);

  useEffect(() => {
    setError(null);
    setStatusMessage(null);
  }, [mode]);

  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [onClose]);

  const handleAvatarFileChange = async (
    event: ChangeEvent<HTMLInputElement>,
  ) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || avatarBusy) return;

    setError(null);
    setStatusMessage(null);
    setAvatarBusy(true);
    try {
      await onUploadAvatar(file);
      setStatusMessage('Foto de perfil atualizada!');
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Não foi possível enviar a foto escolhida.',
      );
    } finally {
      setAvatarBusy(false);
    }
  };

  const handleAvatarRemove = async () => {
    if (avatarBusy) return;
    setError(null);
    setStatusMessage(null);
    setAvatarBusy(true);
    try {
      await onRemoveAvatar();
      setStatusMessage('Foto de perfil removida.');
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Não foi possível remover a foto agora.',
      );
    } finally {
      setAvatarBusy(false);
    }
  };

  const handleAddSocialRow = (platform: VisitorSocialPlatform) => {
    if (socialRows.length >= FIELD_LIMITS.userMaxSocialLinks) return;
    const meta = getPlatformMeta(platform);
    setSocialRows((prev) => [
      ...prev,
      {
        id: `soc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        platform,
        label: meta.label,
        url: '',
      },
    ]);
  };

  const handleUpdateSocialRow = (
    id: string,
    patch: Partial<Omit<EditableSocialRow, 'id'>>,
  ) => {
    setSocialRows((prev) =>
      prev.map((row) => {
        if (row.id !== id) return row;
        const next = { ...row, ...patch };
        if (patch.platform && patch.platform !== row.platform) {
          const prevDefault = getPlatformMeta(row.platform).label;
          if (!row.label.trim() || row.label === prevDefault) {
            next.label = getPlatformMeta(patch.platform).label;
          }
        }
        return next;
      }),
    );
  };

  const handleRemoveSocialRow = (id: string) => {
    setSocialRows((prev) => prev.filter((row) => row.id !== id));
  };

  const handleAuthSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (submitting) return;
    setError(null);
    setStatusMessage(null);
    setSubmitting(true);

    try {
      if (mode === 'register') {
        await onRegister({
          username,
          displayName,
          password,
        });
      } else if (mode === 'login') {
        await onLogin({
          username,
          password,
        });
      } else if (mode === 'profile') {
        const cleanedSocials: VisitorSocialLink[] = socialRows
          .map((row) => ({
            platform: row.platform,
            label: row.label.trim() || getPlatformMeta(row.platform).label,
            url: row.url.trim(),
          }))
          .filter((row) => row.url.length > 0);

        const res = await onUpdateProfile({
          displayName,
          bio,
          location,
          pronouns,
          socialLinks: cleanedSocials,
          ...(showPasswordChange && newPassword
            ? { currentPassword, newPassword }
            : {}),
        });
        setCurrentPassword('');
        setNewPassword('');
        setShowPasswordChange(false);
        setStatusMessage(
          res.passwordChanged
            ? 'Perfil, redes e senha atualizados com sucesso.'
            : 'Perfil salvo com sucesso!',
        );
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Não foi possível concluir agora. Tente novamente.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  const usedPlatforms = new Set(socialRows.map((row) => row.platform));
  const quickAddPlatforms: VisitorSocialPlatform[] = [
    'instagram',
    'x',
    'tiktok',
    'spotify',
    'website',
  ].filter(
    (p): p is VisitorSocialPlatform =>
      p === 'website' || !usedPlatforms.has(p as VisitorSocialPlatform),
  );

  return (
    <motion.div
      role="dialog"
      aria-modal="true"
      aria-label={
        mode === 'profile'
          ? 'Editar perfil no caderno'
          : mode === 'register'
            ? 'Criar conta no caderno'
            : 'Entrar na sua conta'
      }
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.16 }}
      onClick={onClose}
      className="fixed inset-0 z-[90] flex items-center justify-center bg-[var(--page-scrim)] p-3 backdrop-blur-[1px] sm:p-4"
    >
      <motion.div
        initial={
          prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 10, scale: 0.98 }
        }
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={
          prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 8, scale: 0.98 }
        }
        transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
        onClick={(e) => e.stopPropagation()}
        className={`w-full pr-1.5 pb-1.5 ${
          mode === 'profile' ? 'max-w-[500px]' : 'max-w-[420px]'
        }`}
      >
        <SketchBox
          variant="b"
          doubleFrame
          cornerTicks
          crosshatchShadow
          className="paper-sheet-grain w-full"
          contentClassName="flex max-h-[88vh] flex-col gap-4 overflow-y-auto px-5 py-6 sm:px-7 sm:py-7"
        >
          {/* Cabeçalho */}
          <div className="flex items-start justify-between gap-3">
            <div className="flex flex-col gap-0.5">
              <h2 className="font-sketch text-xl leading-snug text-[var(--page-ink)] sm:text-2xl">
                {mode === 'profile'
                  ? 'seu perfil'
                  : mode === 'register'
                    ? 'criar conta'
                    : 'entrar no caderno'}
              </h2>
              <p className="font-sans text-xs text-[var(--page-ink-soft)]">
                {mode === 'profile' && user
                  ? `@${user.username} · foto, bio e redes visíveis na sua ficha`
                  : 'comente nas artes, recomendações e assine o caderno de recados'}
              </p>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar janela de conta"
              className="inline-flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center text-[var(--page-ink-soft)] transition-colors hover:text-[var(--page-ink)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--page-ink)]"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          {reason && mode !== 'profile' && (
            <p className="border border-[var(--page-ink)]/25 bg-[var(--page-surface-inner)]/50 px-3 py-2 font-sans text-xs text-[var(--page-ink)]">
              {reason}
            </p>
          )}

          {/* Abas Entrar / Criar conta */}
          {mode !== 'profile' && (
            <div
              role="tablist"
              aria-label="Tipo de acesso"
              className="grid grid-cols-2 gap-1 border border-[var(--page-ink)]/25 bg-[var(--page-surface-inner)]/45 p-1"
            >
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'login'}
                onClick={() => onModeChange('login')}
                className={`min-h-[38px] cursor-pointer px-3 py-1.5 font-sans text-xs font-medium whitespace-nowrap transition-colors ${
                  mode === 'login'
                    ? 'bg-[var(--page-ink)] text-[var(--page-bg)]'
                    : 'text-[var(--page-ink-soft)] hover:text-[var(--page-ink)]'
                }`}
              >
                Entrar
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'register'}
                onClick={() => onModeChange('register')}
                className={`min-h-[38px] cursor-pointer px-3 py-1.5 font-sans text-xs font-medium whitespace-nowrap transition-colors ${
                  mode === 'register'
                    ? 'bg-[var(--page-ink)] text-[var(--page-bg)]'
                    : 'text-[var(--page-ink-soft)] hover:text-[var(--page-ink)]'
                }`}
              >
                Criar conta
              </button>
            </div>
          )}

          <form
            onSubmit={(e) => void handleAuthSubmit(e)}
            className="flex flex-col gap-4"
          >
            {mode !== 'profile' ? (
              <>
                <label className="flex flex-col gap-1 font-sans text-xs text-[var(--page-ink-soft)]">
                  <span>Usuário (@) *</span>
                  <input
                    type="text"
                    required
                    autoFocus
                    autoComplete="username"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    maxLength={FIELD_LIMITS.userUsernameMax}
                    placeholder="ex.: clara_ink"
                    className="min-h-[42px] w-full border border-[var(--page-ink)]/35 bg-[var(--page-surface)] px-3 py-2 font-sans text-sm text-[var(--page-ink)] focus:border-[var(--page-ink)] focus:outline-none"
                  />
                  {mode === 'register' && (
                    <span className="text-[11px] opacity-80">
                      3 a 24 caracteres · letras sem acento, números, ponto ou underline
                    </span>
                  )}
                </label>

                {mode === 'register' && (
                  <label className="flex flex-col gap-1 font-sans text-xs text-[var(--page-ink-soft)]">
                    <span>Nome de exibição (opcional)</span>
                    <input
                      type="text"
                      autoComplete="name"
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      maxLength={FIELD_LIMITS.userDisplayNameMax}
                      placeholder="Como prefere aparecer nos recados"
                      className="min-h-[42px] w-full border border-[var(--page-ink)]/35 bg-[var(--page-surface)] px-3 py-2 font-sans text-sm text-[var(--page-ink)] focus:border-[var(--page-ink)] focus:outline-none"
                    />
                  </label>
                )}

                <label className="flex flex-col gap-1 font-sans text-xs text-[var(--page-ink-soft)]">
                  <span>Senha *</span>
                  <input
                    type="password"
                    required
                    autoComplete={
                      mode === 'register' ? 'new-password' : 'current-password'
                    }
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    minLength={mode === 'register' ? 8 : 1}
                    maxLength={128}
                    placeholder={
                      mode === 'register'
                        ? 'Mínimo 8 caracteres'
                        : 'Digite sua senha'
                    }
                    className="min-h-[42px] w-full border border-[var(--page-ink)]/35 bg-[var(--page-surface)] px-3 py-2 font-sans text-sm text-[var(--page-ink)] focus:border-[var(--page-ink)] focus:outline-none"
                  />
                </label>
              </>
            ) : (
              <>
                {/* Foto de perfil */}
                <div className="flex flex-wrap items-center gap-4 border-b border-[var(--page-ink)]/14 pb-4">
                  <VisitorAvatar
                    src={user?.avatarUrl}
                    name={displayName || user?.displayName}
                    username={user?.username}
                    size="xl"
                    accentRing
                  />

                  <div className="flex min-w-0 flex-1 flex-col gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept="image/png,image/jpeg,image/webp,image/gif,image/avif"
                        onChange={(e) => void handleAvatarFileChange(e)}
                        className="sr-only"
                        aria-label="Selecionar foto de perfil"
                      />
                      <button
                        type="button"
                        disabled={avatarBusy}
                        onClick={() => fileInputRef.current?.click()}
                        className="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 border border-[var(--page-ink)] bg-[var(--page-surface)] px-3.5 py-1.5 font-sans text-xs font-medium whitespace-nowrap text-[var(--page-ink)] transition-colors hover:bg-[var(--page-hover-tint)] disabled:opacity-55"
                      >
                        <Camera className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>
                          {avatarBusy
                            ? 'Salvando foto...'
                            : user?.avatarUrl
                              ? 'Trocar foto'
                              : 'Enviar foto'}
                        </span>
                      </button>

                      {user?.avatarUrl && (
                        <button
                          type="button"
                          disabled={avatarBusy}
                          onClick={() => void handleAvatarRemove()}
                          className="inline-flex min-h-[38px] cursor-pointer items-center gap-1 px-2 py-1.5 font-sans text-xs text-[var(--page-accent)] hover:underline disabled:opacity-55"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Remover</span>
                        </button>
                      )}
                    </div>
                    <p className="font-sans text-[11px] leading-snug text-[var(--page-ink-soft)]">
                      JPG, PNG ou WebP · recortada automaticamente em quadrado
                    </p>
                  </div>
                </div>

                {/* Informações básicas */}
                <div className="flex flex-col gap-3">
                  <label className="flex flex-col gap-1 font-sans text-xs text-[var(--page-ink-soft)]">
                    <span>Nome de exibição *</span>
                    <input
                      type="text"
                      required
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      maxLength={FIELD_LIMITS.userDisplayNameMax}
                      className="min-h-[40px] w-full border border-[var(--page-ink)]/35 bg-[var(--page-surface)] px-3 py-1.5 font-sans text-sm text-[var(--page-ink)] focus:border-[var(--page-ink)] focus:outline-none"
                    />
                  </label>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <label className="flex flex-col gap-1 font-sans text-xs text-[var(--page-ink-soft)]">
                      <span>Pronomes (opcional)</span>
                      <input
                        type="text"
                        value={pronouns}
                        onChange={(e) => setPronouns(e.target.value)}
                        maxLength={FIELD_LIMITS.userPronounsMax}
                        placeholder="ex.: ela/dela, ele/dele"
                        className="min-h-[40px] w-full border border-[var(--page-ink)]/35 bg-[var(--page-surface)] px-3 py-1.5 font-sans text-sm text-[var(--page-ink)] focus:border-[var(--page-ink)] focus:outline-none"
                      />
                    </label>

                    <label className="flex flex-col gap-1 font-sans text-xs text-[var(--page-ink-soft)]">
                      <span>Cidade / onde está (opcional)</span>
                      <input
                        type="text"
                        value={location}
                        onChange={(e) => setLocation(e.target.value)}
                        maxLength={FIELD_LIMITS.userLocationMax}
                        placeholder="ex.: Curitiba - PR"
                        className="min-h-[40px] w-full border border-[var(--page-ink)]/35 bg-[var(--page-surface)] px-3 py-1.5 font-sans text-sm text-[var(--page-ink)] focus:border-[var(--page-ink)] focus:outline-none"
                      />
                    </label>
                  </div>

                  <label className="flex flex-col gap-1 font-sans text-xs text-[var(--page-ink-soft)]">
                    <div className="flex items-center justify-between gap-2">
                      <span>Sobre você / bio (opcional)</span>
                      <span className="text-[11px] tabular-nums opacity-75">
                        {bio.length}/{FIELD_LIMITS.userBioMax}
                      </span>
                    </div>
                    <textarea
                      rows={3}
                      value={bio}
                      onChange={(e) => setBio(e.target.value)}
                      maxLength={FIELD_LIMITS.userBioMax}
                      placeholder="Um pouco sobre você, o que desenha, ouve ou gosta por aqui..."
                      className="w-full resize-y border border-[var(--page-ink)]/35 bg-[var(--page-surface)] px-3 py-2 font-sans text-sm leading-relaxed text-[var(--page-ink)] focus:border-[var(--page-ink)] focus:outline-none"
                    />
                  </label>
                </div>

                {/* Redes sociais e links */}
                <div className="flex flex-col gap-2.5 border-t border-[var(--page-ink)]/14 pt-3.5">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="font-sketch text-sm text-[var(--page-ink)]">
                      redes sociais e links
                    </span>
                    <span className="font-sans text-[11px] tabular-nums text-[var(--page-ink-soft)]">
                      {socialRows.length}/{FIELD_LIMITS.userMaxSocialLinks}
                    </span>
                  </div>

                  {socialRows.length > 0 && (
                    <div className="flex flex-col gap-2.5">
                      {socialRows.map((row) => {
                        const meta = getPlatformMeta(row.platform);
                        return (
                          <div
                            key={row.id}
                            className="flex flex-col gap-1.5 border-b border-dashed border-[var(--page-ink)]/14 pb-2.5 last:border-b-0 last:pb-0"
                          >
                            <div className="flex items-center gap-2">
                              <select
                                value={row.platform}
                                onChange={(e) =>
                                  handleUpdateSocialRow(row.id, {
                                    platform: e.target
                                      .value as VisitorSocialPlatform,
                                  })
                                }
                                aria-label="Rede social"
                                className="min-h-[38px] w-36 shrink-0 border border-[var(--page-ink)]/35 bg-[var(--page-surface)] px-2.5 py-1 font-sans text-xs text-[var(--page-ink)] focus:border-[var(--page-ink)] focus:outline-none"
                              >
                                {SOCIAL_PLATFORM_OPTIONS.map((opt) => (
                                  <option key={opt.value} value={opt.value}>
                                    {opt.label}
                                  </option>
                                ))}
                              </select>

                              <input
                                type="text"
                                value={row.url}
                                onChange={(e) =>
                                  handleUpdateSocialRow(row.id, {
                                    url: e.target.value,
                                  })
                                }
                                maxLength={FIELD_LIMITS.userSocialUrlMax}
                                placeholder={meta.placeholder}
                                aria-label={`Link ou usuário de ${meta.label}`}
                                className="min-h-[38px] min-w-0 flex-1 border border-[var(--page-ink)]/35 bg-[var(--page-surface)] px-2.5 py-1 font-sans text-xs text-[var(--page-ink)] focus:border-[var(--page-ink)] focus:outline-none"
                              />

                              <button
                                type="button"
                                onClick={() => handleRemoveSocialRow(row.id)}
                                aria-label={`Remover ${row.label}`}
                                title="Remover link"
                                className="inline-flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center text-[var(--page-ink-soft)] transition-colors hover:text-[var(--page-accent)]"
                              >
                                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                            </div>

                            {row.platform === 'website' && (
                              <input
                                type="text"
                                value={row.label}
                                onChange={(e) =>
                                  handleUpdateSocialRow(row.id, {
                                    label: e.target.value,
                                  })
                                }
                                maxLength={FIELD_LIMITS.userSocialLabelMax}
                                placeholder="Nome do link (ex.: Portfólio, Behance, Blog)"
                                aria-label="Rótulo do link"
                                className="min-h-[34px] w-full border border-[var(--page-ink)]/25 bg-[var(--page-surface)] px-2.5 py-1 font-sans text-xs text-[var(--page-ink)] focus:border-[var(--page-ink)] focus:outline-none"
                              />
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {socialRows.length < FIELD_LIMITS.userMaxSocialLinks && (
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 pt-0.5 font-sans text-xs">
                      {quickAddPlatforms.slice(0, 4).map((platform) => {
                        const meta = getPlatformMeta(platform);
                        return (
                          <button
                            key={platform}
                            type="button"
                            onClick={() => handleAddSocialRow(platform)}
                            className="inline-flex min-h-[32px] cursor-pointer items-center gap-1 text-[var(--page-ink-soft)] underline decoration-dotted underline-offset-4 transition-colors hover:text-[var(--page-ink)]"
                          >
                            <Plus className="h-3 w-3" aria-hidden="true" />
                            <span>{meta.label}</span>
                          </button>
                        );
                      })}
                      <button
                        type="button"
                        onClick={() => handleAddSocialRow('youtube')}
                        className="inline-flex min-h-[32px] cursor-pointer items-center gap-1 text-[var(--page-ink-soft)] underline decoration-dotted underline-offset-4 transition-colors hover:text-[var(--page-ink)]"
                      >
                        <Plus className="h-3 w-3" aria-hidden="true" />
                        <span>Outra rede</span>
                      </button>
                    </div>
                  )}
                </div>

                {/* Troca de senha opcional */}
                <div className="flex flex-col gap-3 border-t border-[var(--page-ink)]/14 pt-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setShowPasswordChange((prev) => !prev)}
                      className="inline-flex w-fit cursor-pointer items-center gap-1.5 font-sans text-xs text-[var(--page-ink-soft)] underline decoration-dotted underline-offset-4 transition-colors hover:text-[var(--page-ink)]"
                    >
                      <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>
                        {showPasswordChange
                          ? 'Cancelar troca de senha'
                          : 'Alterar senha'}
                      </span>
                    </button>

                    {user && (
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          openProfileCard(user.username);
                        }}
                        className="inline-flex w-fit cursor-pointer items-center gap-1.5 font-sans text-xs text-[var(--page-ink-soft)] underline decoration-dotted underline-offset-4 transition-colors hover:text-[var(--page-ink)]"
                      >
                        <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Ver como os outros veem</span>
                      </button>
                    )}
                  </div>

                  {showPasswordChange && (
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <label className="flex flex-col gap-1 font-sans text-xs text-[var(--page-ink-soft)]">
                        <span>Senha atual</span>
                        <input
                          type="password"
                          autoComplete="current-password"
                          value={currentPassword}
                          onChange={(e) => setCurrentPassword(e.target.value)}
                          className="min-h-[40px] w-full border border-[var(--page-ink)]/35 bg-[var(--page-surface)] px-3 py-1.5 font-sans text-sm text-[var(--page-ink)] focus:border-[var(--page-ink)] focus:outline-none"
                        />
                      </label>
                      <label className="flex flex-col gap-1 font-sans text-xs text-[var(--page-ink-soft)]">
                        <span>Nova senha (mín. 8)</span>
                        <input
                          type="password"
                          autoComplete="new-password"
                          value={newPassword}
                          onChange={(e) => setNewPassword(e.target.value)}
                          minLength={8}
                          maxLength={128}
                          className="min-h-[40px] w-full border border-[var(--page-ink)]/35 bg-[var(--page-surface)] px-3 py-1.5 font-sans text-sm text-[var(--page-ink)] focus:border-[var(--page-ink)] focus:outline-none"
                        />
                      </label>
                    </div>
                  )}
                </div>
              </>
            )}

            {error && (
              <p
                role="alert"
                className="font-sans text-xs text-[var(--page-accent)]"
              >
                {error}
              </p>
            )}

            {statusMessage && (
              <p
                role="status"
                className="border border-[var(--page-ink)]/25 bg-[var(--page-surface-inner)]/50 px-3 py-2 font-sans text-xs text-[var(--page-ink)]"
              >
                {statusMessage}
              </p>
            )}

            <div className="mt-1 flex items-center justify-between gap-3">
              {mode === 'profile' ? (
                <button
                  type="button"
                  onClick={() => void onLogout()}
                  className="inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 px-2 font-sans text-xs text-[var(--page-accent)] hover:underline"
                >
                  <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Sair</span>
                </button>
              ) : (
                <span className="font-sans text-[11px] text-[var(--page-ink-soft)]">
                  {mode === 'register'
                    ? 'sem e-mail obrigatório'
                    : 'acesso rápido'}
                </span>
              )}

              <button
                type="submit"
                disabled={submitting || avatarBusy}
                className="inline-flex min-h-[42px] cursor-pointer items-center justify-center border-[1.5px] border-[var(--page-ink)] bg-[var(--page-ink)] px-5 py-2 font-sans text-xs font-medium whitespace-nowrap text-[var(--page-bg)] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-55"
              >
                {submitting
                  ? 'Salvando...'
                  : mode === 'profile'
                    ? 'Salvar perfil'
                    : mode === 'register'
                      ? 'Criar conta'
                      : 'Entrar'}
              </button>
            </div>
          </form>
        </SketchBox>
      </motion.div>
    </motion.div>
  );
}
