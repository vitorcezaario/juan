import { useCallback, useEffect, useState, type FormEvent } from 'react';
import QRCode from 'qrcode';
import {
  Check,
  Copy,
  Download,
  KeyRound,
  LogOut,
  Monitor,
  RefreshCw,
  ShieldCheck,
  ShieldOff,
  X,
} from 'lucide-react';
import { apiFetch } from '../lib/apiClient';
import { SketchBox, SketchDivider } from './SketchPrimitives';

interface MfaStatus {
  enabled: boolean;
  enabledAt: number;
  recoveryCodesRemaining: number;
  hasPendingSetup: boolean;
}

interface AdminSessionItem {
  id: string;
  username: string;
  deviceLabel: string;
  createdAt: number;
  lastSeenAt: number;
  expiresAt: number;
  isCurrent: boolean;
}

interface SecurityEvent {
  id: string;
  eventType: string;
  deviceLabel: string;
  detail: string;
  createdAt: number;
}

interface SecurityOverviewResponse {
  mfa: MfaStatus;
  sessions: AdminSessionItem[];
  events: SecurityEvent[];
  maxSessions: number;
}

interface MfaSetupResponse {
  otpauthUri: string;
  manualSecret: string;
  accountName: string;
  issuer: string;
}

interface MfaConfirmResponse {
  ok: true;
  recoveryCodes: string[];
}

interface AdminSecurityPanelProps {
  onClose: () => void;
  onAllSessionsRevoked: () => void;
}

const EVENT_LABELS: Record<string, string> = {
  login_success: 'Login realizado',
  login_failed: 'Tentativa de login negada',
  mfa_failed: 'Código 2FA inválido',
  mfa_enabled: '2FA ativado',
  mfa_disabled: '2FA desativado',
  mfa_recovery_used: 'Código de recuperação usado',
  logout: 'Saída manual',
  sessions_revoked: 'Sessões encerradas',
  backup_exported: 'Backup JSON baixado',
  item_deleted: 'Item removido',
};

function formatDateTime(ts: number): string {
  if (!ts || !Number.isFinite(ts)) return '—';
  try {
    return new Intl.DateTimeFormat('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      year: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(ts));
  } catch {
    return '—';
  }
}

export function AdminSecurityPanel({
  onClose,
  onAllSessionsRevoked,
}: AdminSecurityPanelProps) {
  const [loading, setLoading] = useState(true);
  const [overview, setOverview] = useState<SecurityOverviewResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Fluxo de ativação 2FA
  const [setupStage, setSetupStage] = useState<
    'idle' | 'password' | 'scan' | 'recovery'
  >('idle');
  const [setupPassword, setSetupPassword] = useState('');
  const [setupData, setSetupData] = useState<MfaSetupResponse | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [confirmCode, setConfirmCode] = useState('');
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);
  const [copiedKey, setCopiedKey] = useState(false);
  const [copiedRecovery, setCopiedRecovery] = useState(false);

  // Fluxo de desativação 2FA
  const [disableOpen, setDisableOpen] = useState(false);
  const [disablePassword, setDisablePassword] = useState('');
  const [disableCode, setDisableCode] = useState('');

  // Sessões & histórico
  const [busyAction, setBusyAction] = useState(false);
  const [confirmRevokeAll, setConfirmRevokeAll] = useState(false);
  const [showAllEvents, setShowAllEvents] = useState(false);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiFetch<SecurityOverviewResponse>('/api/admin/security', {
        requireAuth: true,
      });
      setOverview(data);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Não foi possível carregar os dados de segurança.',
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const handleStartSetup = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setNotice(null);
    if (!setupPassword) {
      setError('Digite sua senha atual para iniciar a configuração do 2FA.');
      return;
    }
    setBusyAction(true);
    try {
      const res = await apiFetch<MfaSetupResponse>('/api/admin/2fa/setup', {
        method: 'POST',
        requireAuth: true,
        body: { currentPassword: setupPassword },
      });
      const dataUrl = await QRCode.toDataURL(res.otpauthUri, {
        width: 220,
        margin: 2,
        errorCorrectionLevel: 'M',
        color: {
          dark: '#111111',
          light: '#ffffff',
        },
      });
      setSetupData(res);
      setQrDataUrl(dataUrl);
      setSetupPassword('');
      setConfirmCode('');
      setSetupStage('scan');
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Não foi possível iniciar a configuração do 2FA.',
      );
    } finally {
      setBusyAction(false);
    }
  };

  const handleConfirmSetup = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setNotice(null);
    const cleaned = confirmCode.replace(/\s+/g, '');
    if (!/^\d{6}$/.test(cleaned)) {
      setError('Digite os 6 números exibidos no seu aplicativo autenticador.');
      return;
    }
    setBusyAction(true);
    try {
      const res = await apiFetch<MfaConfirmResponse>('/api/admin/2fa/confirm', {
        method: 'POST',
        requireAuth: true,
        body: { code: cleaned },
      });
      setRecoveryCodes(res.recoveryCodes);
      setSetupData(null);
      setQrDataUrl(null);
      setConfirmCode('');
      setSetupStage('recovery');
      setNotice(
        '2FA ativado! Sua sessão atual continua conectada — o código de 6 dígitos será pedido a partir do próximo login.',
      );
      await loadOverview();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Não foi possível confirmar o código do autenticador.',
      );
    } finally {
      setBusyAction(false);
    }
  };

  const handleDisableMfa = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setNotice(null);
    if (!disablePassword || !disableCode.trim()) {
      setError('Informe sua senha atual e um código válido para desativar o 2FA.');
      return;
    }
    setBusyAction(true);
    try {
      await apiFetch('/api/admin/2fa/disable', {
        method: 'POST',
        requireAuth: true,
        body: {
          currentPassword: disablePassword,
          code: disableCode.trim(),
        },
      });
      setDisableOpen(false);
      setDisablePassword('');
      setDisableCode('');
      setSetupStage('idle');
      setRecoveryCodes([]);
      setNotice('Autenticação em 2 fatores desativada.');
      await loadOverview();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Não foi possível desativar o 2FA.',
      );
    } finally {
      setBusyAction(false);
    }
  };

  const handleCopyText = async (text: string, kind: 'key' | 'recovery') => {
    try {
      await navigator.clipboard.writeText(text);
      if (kind === 'key') {
        setCopiedKey(true);
        window.setTimeout(() => setCopiedKey(false), 2000);
      } else {
        setCopiedRecovery(true);
        window.setTimeout(() => setCopiedRecovery(false), 2000);
      }
    } catch {
      setError('Não foi possível copiar automaticamente. Selecione e copie manualmente.');
    }
  };

  const handleDownloadRecoveryCodes = () => {
    const content = [
      'fr0ggyArt — Códigos de recuperação 2FA (uso único)',
      `Gerado em: ${new Date().toLocaleString('pt-BR')}`,
      '',
      'Guarde estes códigos em local seguro. Cada código funciona apenas uma vez:',
      '',
      ...recoveryCodes.map((code, i) => `${i + 1}. ${code}`),
      '',
    ].join('\n');
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `fr0ggyart-codigos-2fa-${new Date().toISOString().slice(0, 10)}.txt`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleRevokeSession = async (sessionId: string) => {
    setBusyAction(true);
    setError(null);
    setNotice(null);
    try {
      await apiFetch(`/api/admin/sessions/${encodeURIComponent(sessionId)}`, {
        method: 'DELETE',
        requireAuth: true,
      });
      setNotice('Sessão encerrada.');
      await loadOverview();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Não foi possível encerrar a sessão.',
      );
    } finally {
      setBusyAction(false);
    }
  };

  const handleRevokeOthers = async () => {
    setBusyAction(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch<{ ok: true; revokedCount: number }>(
        '/api/admin/sessions/revoke-others',
        {
          method: 'POST',
          requireAuth: true,
        },
      );
      setNotice(
        res.revokedCount === 0
          ? 'Nenhuma outra sessão estava ativa.'
          : `${res.revokedCount} ${res.revokedCount === 1 ? 'outra sessão foi encerrada' : 'outras sessões foram encerradas'}.`,
      );
      await loadOverview();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Não foi possível encerrar outras sessões.',
      );
    } finally {
      setBusyAction(false);
    }
  };

  const handleRevokeAll = async () => {
    setBusyAction(true);
    setError(null);
    try {
      await apiFetch('/api/admin/sessions/revoke-all', {
        method: 'POST',
        requireAuth: true,
      });
      onAllSessionsRevoked();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Não foi possível encerrar todas as sessões.',
      );
      setBusyAction(false);
    }
  };

  const visibleEvents = overview
    ? showAllEvents
      ? overview.events
      : overview.events.slice(0, 8)
    : [];
  const otherSessionsCount = overview
    ? overview.sessions.filter((s) => !s.isCurrent).length
    : 0;

  return (
    <div className="pr-1.5 pb-1.5">
      <SketchBox
        variant="b"
        crosshatchShadow={false}
        contentClassName="flex flex-col gap-5 p-5 sm:p-6"
      >
        {/* Cabeçalho do painel */}
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-[var(--page-ink)]" aria-hidden="true" />
            <div>
              <h2 className="font-sketch text-xl leading-tight text-[var(--page-ink)]">
                segurança da conta
              </h2>
              <p className="text-[11px] text-[var(--page-ink-soft)]">
                2FA por aplicativo autenticador, sessões ativas e histórico de acessos
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => void loadOverview()}
              disabled={loading || busyAction}
              aria-label="Atualizar dados de segurança"
              className="inline-flex h-8 w-8 cursor-pointer items-center justify-center border border-[var(--page-ink)]/30 text-[var(--page-ink-soft)] transition-colors hover:bg-[var(--page-hover-tint)] hover:text-[var(--page-ink)] disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar painel de segurança"
              className="inline-flex h-8 w-8 cursor-pointer items-center justify-center border border-[var(--page-ink)]/30 text-[var(--page-ink-soft)] transition-colors hover:bg-[var(--page-hover-tint)] hover:text-[var(--page-ink)]"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {error && (
          <p
            role="alert"
            className="border border-[var(--page-accent)]/50 bg-[var(--page-accent-soft)] px-3 py-2 text-xs text-[var(--page-ink)]"
          >
            {error}
          </p>
        )}

        {notice && (
          <p
            role="status"
            className="border border-[var(--page-ink)]/30 bg-[var(--page-surface-inner)]/60 px-3 py-2 text-xs text-[var(--page-ink)]"
          >
            {notice}
          </p>
        )}

        {loading && !overview ? (
          <p className="py-4 text-center text-xs text-[var(--page-ink-soft)]">
            carregando informações de segurança...
          </p>
        ) : overview ? (
          <>
            {/* ============================================================= */}
            {/* BLOCO 1: Autenticação em 2 Fatores (2FA TOTP)                 */}
            {/* ============================================================= */}
            <div className="flex flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-col gap-0.5">
                  <div className="flex items-center gap-2">
                    <KeyRound className="h-4 w-4 text-[var(--page-ink)]" aria-hidden="true" />
                    <h3 className="text-sm font-semibold text-[var(--page-ink)]">
                      Autenticação em 2 fatores (2FA)
                    </h3>
                    <span
                      className={`border px-2 py-0.5 text-[11px] font-medium ${
                        overview.mfa.enabled
                          ? 'border-[var(--page-ink)] bg-[var(--page-ink)] text-[var(--page-bg)]'
                          : 'border-[var(--page-ink)]/35 text-[var(--page-ink-soft)]'
                      }`}
                    >
                      {overview.mfa.enabled ? 'Ativo' : 'Desativado'}
                    </span>
                  </div>
                  <p className="text-xs leading-relaxed text-[var(--page-ink-soft)]">
                    {overview.mfa.enabled
                      ? `Protegido desde ${formatDateTime(overview.mfa.enabledAt)} · ${overview.mfa.recoveryCodesRemaining} de 8 códigos de recuperação disponíveis.`
                      : 'Funciona com Google Authenticator, Authy, 1Password ou Senhas do iPhone. Ativar não desconecta esta sessão.'}
                  </p>
                </div>

                {!overview.mfa.enabled && setupStage === 'idle' && (
                  <button
                    type="button"
                    onClick={() => {
                      setError(null);
                      setNotice(null);
                      setSetupStage('password');
                    }}
                    className="font-sketch inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 border-2 border-[var(--page-ink)] bg-[var(--page-ink)] px-4 py-1 text-base text-[var(--page-bg)] transition-opacity hover:opacity-90"
                  >
                    <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                    <span>ativar 2fa</span>
                  </button>
                )}

                {overview.mfa.enabled && !disableOpen && setupStage !== 'recovery' && (
                  <button
                    type="button"
                    onClick={() => {
                      setError(null);
                      setNotice(null);
                      setDisableOpen(true);
                    }}
                    className="inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 border border-[var(--page-ink)]/35 px-3 py-1 text-xs text-[var(--page-ink-soft)] transition-colors hover:border-[var(--page-accent)] hover:text-[var(--page-accent)]"
                  >
                    <ShieldOff className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Desativar 2FA</span>
                  </button>
                )}
              </div>

              {/* Etapa 1: Confirmar senha atual para iniciar setup */}
              {!overview.mfa.enabled && setupStage === 'password' && (
                <form
                  onSubmit={handleStartSetup}
                  className="flex flex-col gap-3 border border-[var(--page-ink)]/25 bg-[var(--page-surface-inner)]/40 p-4"
                >
                  <p className="text-xs text-[var(--page-ink)]">
                    Confirme sua senha atual para gerar o QR Code exclusivo da sua conta:
                  </p>
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <input
                      type="password"
                      autoComplete="current-password"
                      value={setupPassword}
                      onChange={(e) => setSetupPassword(e.target.value)}
                      placeholder="Senha atual do admin"
                      required
                      maxLength={128}
                      className="min-h-[40px] flex-1 border border-[var(--page-ink)]/40 bg-[var(--page-surface)] px-3 py-1.5 text-sm text-[var(--page-ink)] focus:border-[var(--page-ink)] focus:outline-none"
                    />
                    <div className="flex items-center gap-2">
                      <button
                        type="submit"
                        disabled={busyAction}
                        className="font-sketch inline-flex min-h-[40px] cursor-pointer items-center justify-center border-2 border-[var(--page-ink)] bg-[var(--page-ink)] px-4 py-1 text-base text-[var(--page-bg)] disabled:opacity-60"
                      >
                        {busyAction ? 'gerando...' : 'continuar'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setSetupStage('idle');
                          setSetupPassword('');
                          setError(null);
                        }}
                        className="inline-flex min-h-[40px] cursor-pointer items-center px-2.5 text-xs text-[var(--page-ink-soft)] hover:text-[var(--page-ink)]"
                      >
                        Cancelar
                      </button>
                    </div>
                  </div>
                </form>
              )}

              {/* Etapa 2: Escanear QR Code + confirmar 6 dígitos */}
              {!overview.mfa.enabled && setupStage === 'scan' && setupData && (
                <div className="flex flex-col gap-4 border border-[var(--page-ink)]/30 bg-[var(--page-surface-inner)]/40 p-4">
                  <div className="flex flex-col items-center gap-4 sm:flex-row sm:items-start">
                    {qrDataUrl && (
                      <div className="shrink-0 border-2 border-[var(--page-ink)] bg-white p-2">
                        <img
                          src={qrDataUrl}
                          alt="QR Code para cadastrar o 2FA no aplicativo autenticador"
                          width={180}
                          height={180}
                          className="block h-[180px] w-[180px]"
                        />
                      </div>
                    )}

                    <div className="flex min-w-0 flex-1 flex-col gap-2.5 text-left">
                      <p className="text-xs leading-relaxed text-[var(--page-ink)]">
                        <strong>1.</strong> Abra o Google Authenticator, Authy, 1Password ou o app
                        Senhas do iPhone e escaneie este QR Code. Ele aparecerá como{' '}
                        <span className="font-mono text-[11px]">
                          {setupData.issuer} ({setupData.accountName})
                        </span>
                        .
                      </p>

                      <div className="flex flex-col gap-1">
                        <span className="text-[11px] text-[var(--page-ink-soft)]">
                          Ou digite a chave manual:
                        </span>
                        <div className="flex items-center gap-2">
                          <code className="flex-1 overflow-x-auto border border-[var(--page-ink)]/25 bg-[var(--page-surface)] px-2.5 py-1.5 font-mono text-xs tracking-wider text-[var(--page-ink)]">
                            {setupData.manualSecret}
                          </code>
                          <button
                            type="button"
                            onClick={() =>
                              void handleCopyText(
                                setupData.manualSecret.replace(/\s+/g, ''),
                                'key',
                              )
                            }
                            className="inline-flex min-h-[34px] shrink-0 cursor-pointer items-center gap-1 border border-[var(--page-ink)]/35 px-2.5 text-xs text-[var(--page-ink)] hover:bg-[var(--page-hover-tint)]"
                          >
                            {copiedKey ? (
                              <Check className="h-3.5 w-3.5" aria-hidden="true" />
                            ) : (
                              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                            )}
                            <span>{copiedKey ? 'Copiado' : 'Copiar'}</span>
                          </button>
                        </div>
                      </div>

                      <form
                        onSubmit={handleConfirmSetup}
                        className="mt-1 flex flex-col gap-2"
                      >
                        <label className="text-xs font-medium text-[var(--page-ink)]">
                          <strong>2.</strong> Digite o código de 6 dígitos gerado pelo aplicativo:
                        </label>
                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            type="text"
                            inputMode="numeric"
                            autoComplete="one-time-code"
                            value={confirmCode}
                            onChange={(e) =>
                              setConfirmCode(e.target.value.replace(/[^\d\s]/g, '').slice(0, 7))
                            }
                            placeholder="000 000"
                            required
                            className="min-h-[40px] w-36 border border-[var(--page-ink)]/45 bg-[var(--page-surface)] px-3 py-1.5 text-center font-mono text-base tracking-widest text-[var(--page-ink)] focus:border-[var(--page-ink)] focus:outline-none"
                          />
                          <button
                            type="submit"
                            disabled={busyAction}
                            className="font-sketch inline-flex min-h-[40px] cursor-pointer items-center border-2 border-[var(--page-ink)] bg-[var(--page-ink)] px-4 py-1 text-base text-[var(--page-bg)] disabled:opacity-60"
                          >
                            {busyAction ? 'validando...' : 'confirmar e ativar'}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setSetupStage('idle');
                              setSetupData(null);
                              setQrDataUrl(null);
                              setConfirmCode('');
                              setError(null);
                            }}
                            className="inline-flex min-h-[40px] cursor-pointer items-center px-2 text-xs text-[var(--page-ink-soft)] hover:text-[var(--page-ink)]"
                          >
                            Cancelar
                          </button>
                        </div>
                      </form>
                    </div>
                  </div>
                </div>
              )}

              {/* Etapa 3: Exibir os 8 códigos de recuperação uma única vez */}
              {setupStage === 'recovery' && recoveryCodes.length > 0 && (
                <div className="flex flex-col gap-3 border-2 border-[var(--page-ink)] bg-[var(--page-surface-inner)]/55 p-4">
                  <div>
                    <p className="text-xs font-semibold text-[var(--page-ink)]">
                      Guarde seus 8 códigos de recuperação (uso único)
                    </p>
                    <p className="mt-0.5 text-[11px] leading-relaxed text-[var(--page-ink-soft)]">
                      Eles aparecem apenas agora. Se você trocar ou perder o celular, use
                      qualquer um destes códigos para entrar no painel.
                    </p>
                  </div>

                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    {recoveryCodes.map((code) => (
                      <code
                        key={code}
                        className="border border-[var(--page-ink)]/25 bg-[var(--page-surface)] px-2 py-1.5 text-center font-mono text-xs font-semibold tracking-wider text-[var(--page-ink)]"
                      >
                        {code}
                      </code>
                    ))}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          void handleCopyText(recoveryCodes.join('\n'), 'recovery')
                        }
                        className="inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 border border-[var(--page-ink)]/40 px-3 py-1 text-xs font-medium text-[var(--page-ink)] hover:bg-[var(--page-hover-tint)]"
                      >
                        {copiedRecovery ? (
                          <Check className="h-3.5 w-3.5" aria-hidden="true" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                        <span>{copiedRecovery ? 'Códigos copiados' : 'Copiar todos'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleDownloadRecoveryCodes}
                        className="inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 border border-[var(--page-ink)]/40 px-3 py-1 text-xs font-medium text-[var(--page-ink)] hover:bg-[var(--page-hover-tint)]"
                      >
                        <Download className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Baixar .txt</span>
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setSetupStage('idle');
                        setRecoveryCodes([]);
                      }}
                      className="font-sketch inline-flex min-h-[36px] cursor-pointer items-center border-2 border-[var(--page-ink)] bg-[var(--page-ink)] px-4 py-1 text-sm text-[var(--page-bg)]"
                    >
                      já salvei
                    </button>
                  </div>
                </div>
              )}

              {/* Formulário protegido para desativar 2FA */}
              {overview.mfa.enabled && disableOpen && (
                <form
                  onSubmit={handleDisableMfa}
                  className="flex flex-col gap-3 border border-[var(--page-accent)]/45 bg-[var(--page-accent-soft)]/50 p-4"
                >
                  <p className="text-xs font-medium text-[var(--page-ink)]">
                    Para desativar o 2FA, confirme sua senha atual e um código de 6 dígitos
                    (ou código de recuperação):
                  </p>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <input
                      type="password"
                      autoComplete="current-password"
                      value={disablePassword}
                      onChange={(e) => setDisablePassword(e.target.value)}
                      placeholder="Senha atual"
                      required
                      maxLength={128}
                      className="min-h-[40px] border border-[var(--page-ink)]/40 bg-[var(--page-surface)] px-3 py-1.5 text-sm text-[var(--page-ink)] focus:border-[var(--page-ink)] focus:outline-none"
                    />
                    <input
                      type="text"
                      autoComplete="one-time-code"
                      value={disableCode}
                      onChange={(e) => setDisableCode(e.target.value.slice(0, 16))}
                      placeholder="Código 6 dígitos ou XXXX-XXXX"
                      required
                      className="min-h-[40px] border border-[var(--page-ink)]/40 bg-[var(--page-surface)] px-3 py-1.5 font-mono text-sm text-[var(--page-ink)] focus:border-[var(--page-ink)] focus:outline-none"
                    />
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="submit"
                      disabled={busyAction}
                      className="inline-flex min-h-[38px] cursor-pointer items-center border-2 border-[var(--page-accent)] bg-[var(--page-accent)] px-4 py-1 text-xs font-semibold text-white disabled:opacity-60"
                    >
                      {busyAction ? 'Desativando...' : 'Confirmar desativação'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setDisableOpen(false);
                        setDisablePassword('');
                        setDisableCode('');
                        setError(null);
                      }}
                      className="inline-flex min-h-[38px] cursor-pointer items-center px-3 text-xs text-[var(--page-ink-soft)] hover:text-[var(--page-ink)]"
                    >
                      Cancelar
                    </button>
                  </div>
                </form>
              )}
            </div>

            <SketchDivider orientation="horizontal" variant="c" dashed />

            {/* ============================================================= */}
            {/* BLOCO 2: Sessões Ativas                                       */}
            {/* ============================================================= */}
            <div className="flex flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Monitor className="h-4 w-4 text-[var(--page-ink)]" aria-hidden="true" />
                  <h3 className="text-sm font-semibold text-[var(--page-ink)]">
                    Sessões ativas ({overview.sessions.length}/{overview.maxSessions})
                  </h3>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {otherSessionsCount > 0 && (
                    <button
                      type="button"
                      disabled={busyAction}
                      onClick={() => void handleRevokeOthers()}
                      className="inline-flex min-h-[34px] cursor-pointer items-center gap-1.5 border border-[var(--page-ink)]/35 px-3 py-1 text-xs text-[var(--page-ink)] transition-colors hover:bg-[var(--page-hover-tint)] disabled:opacity-50"
                    >
                      <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Encerrar outras ({otherSessionsCount})</span>
                    </button>
                  )}

                  {!confirmRevokeAll ? (
                    <button
                      type="button"
                      disabled={busyAction}
                      onClick={() => setConfirmRevokeAll(true)}
                      className="inline-flex min-h-[34px] cursor-pointer items-center px-2.5 py-1 text-xs text-[var(--page-ink-soft)] hover:text-[var(--page-accent)]"
                    >
                      Encerrar todas
                    </button>
                  ) : (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={busyAction}
                        onClick={() => void handleRevokeAll()}
                        className="inline-flex min-h-[34px] cursor-pointer items-center border border-[var(--page-accent)] bg-[var(--page-accent)] px-2.5 py-1 text-xs font-medium text-white"
                      >
                        Confirmar sair de tudo
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmRevokeAll(false)}
                        className="inline-flex min-h-[34px] cursor-pointer items-center px-2 text-xs text-[var(--page-ink-soft)]"
                      >
                        Cancelar
                      </button>
                    </div>
                  )}
                </div>
              </div>

              <div className="flex flex-col gap-2">
                {overview.sessions.map((session) => (
                  <div
                    key={session.id}
                    className="flex flex-wrap items-center justify-between gap-2 border border-[var(--page-ink)]/20 bg-[var(--page-surface)]/70 px-3 py-2 text-xs"
                  >
                    <div className="flex min-w-0 flex-col gap-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium text-[var(--page-ink)]">
                          {session.deviceLabel}
                        </span>
                        {session.isCurrent && (
                          <span className="border border-[var(--page-ink)]/45 px-1.5 py-0.5 text-[10px] font-medium text-[var(--page-ink)]">
                            este dispositivo
                          </span>
                        )}
                      </div>
                      <span className="text-[11px] tabular-nums text-[var(--page-ink-soft)]">
                        Entrou {formatDateTime(session.createdAt)} · expira{' '}
                        {formatDateTime(session.expiresAt)}
                      </span>
                    </div>

                    {!session.isCurrent && (
                      <button
                        type="button"
                        disabled={busyAction}
                        onClick={() => void handleRevokeSession(session.id)}
                        className="inline-flex min-h-[32px] cursor-pointer items-center border border-[var(--page-ink)]/30 px-2.5 py-1 text-[11px] text-[var(--page-ink-soft)] hover:border-[var(--page-accent)] hover:text-[var(--page-accent)]"
                      >
                        Encerrar
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>

            <SketchDivider orientation="horizontal" variant="a" dashed />

            {/* ============================================================= */}
            {/* BLOCO 3: Histórico Recente de Segurança                       */}
            {/* ============================================================= */}
            <div className="flex flex-col gap-2.5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-[var(--page-ink)]">
                  Histórico recente
                </h3>
                {overview.events.length > 8 && (
                  <button
                    type="button"
                    onClick={() => setShowAllEvents((prev) => !prev)}
                    className="cursor-pointer text-xs text-[var(--page-ink-soft)] underline underline-offset-4 hover:text-[var(--page-ink)]"
                  >
                    {showAllEvents
                      ? 'Mostrar menos'
                      : `Ver todos (${overview.events.length})`}
                  </button>
                )}
              </div>

              {visibleEvents.length === 0 ? (
                <p className="text-xs text-[var(--page-ink-soft)]">
                  Nenhum evento de segurança registrado ainda.
                </p>
              ) : (
                <div className="flex max-h-[260px] flex-col divide-y divide-[var(--page-ink)]/12 overflow-y-auto border border-[var(--page-ink)]/18 bg-[var(--page-surface)]/55">
                  {visibleEvents.map((ev) => {
                    const isWarning =
                      ev.eventType === 'login_failed' ||
                      ev.eventType === 'mfa_failed' ||
                      ev.eventType === 'mfa_disabled';
                    return (
                      <div
                        key={ev.id}
                        className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 px-3 py-2 text-xs"
                      >
                        <div className="min-w-0 flex-1">
                          <span
                            className={`font-medium ${
                              isWarning
                                ? 'text-[var(--page-accent)]'
                                : 'text-[var(--page-ink)]'
                            }`}
                          >
                            {EVENT_LABELS[ev.eventType] ?? ev.eventType}
                          </span>
                          {ev.detail && (
                            <span className="text-[var(--page-ink-soft)]">
                              {' '}
                              — {ev.detail}
                            </span>
                          )}
                        </div>
                        <span className="shrink-0 text-[11px] tabular-nums text-[var(--page-ink-soft)]">
                          {ev.deviceLabel ? `${ev.deviceLabel} · ` : ''}
                          {formatDateTime(ev.createdAt)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </>
        ) : null}
      </SketchBox>
    </div>
  );
}
