import { useEffect, useState, type FormEvent } from 'react';
import { ExternalLink, Music2 } from 'lucide-react';
import { ApiError, apiFetch } from '../lib/apiClient';
import {
  normalizeListenBrainzUsername,
  saveListeningSettings,
  subscribeListeningSettings,
} from '../lib/portfolioData';
import { SketchBox } from './SketchPrimitives';

export function ListeningSettingsPanel() {
  const [savedUsername, setSavedUsername] = useState('');
  const [inputValue, setInputValue] = useState('');
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    return subscribeListeningSettings(
      (settings) => {
        const next = settings?.listenbrainzUsername ?? '';
        setSavedUsername(next);
        setInputValue((prev) => (prev === '' && next ? next : prev));
      },
      () => {},
    );
  }, []);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setErrorMsg(null);
    setFeedback(null);
    setSaving(true);
    try {
      const normalized = normalizeListenBrainzUsername(inputValue);
      if (normalized) {
        // Verifica rapidamente se o usuário existe no ListenBrainz antes de salvar (requisição autenticada de admin)
        try {
          await apiFetch(
            `/api/listenbrainz/recent?user=${encodeURIComponent(normalized)}`,
            {
              requireAuth: true,
              headers: { Accept: 'application/json' },
            },
          );
        } catch (checkErr) {
          if (checkErr instanceof ApiError && checkErr.status === 404) {
            setErrorMsg(
              `Usuário "${normalized}" não encontrado no ListenBrainz. Confira o nome exato do perfil.`,
            );
            return;
          }
          if (checkErr instanceof ApiError && checkErr.status === 400) {
            setErrorMsg(checkErr.message);
            return;
          }
          // Se o ListenBrainz estiver temporariamente fora (502/rede), permite salvar mesmo assim
        }
      }

      const persisted = await saveListeningSettings(normalized);
      setSavedUsername(persisted);
      setInputValue(persisted);
      setFeedback(
        persisted
          ? `Conectado ao perfil "${persisted}". O cartão "ouvindo agora" já aparece em Recomendações.`
          : 'Cartão "ouvindo agora" ocultado do site.',
      );
    } catch (error) {
      setErrorMsg(
        error instanceof Error
          ? error.message
          : 'Não foi possível salvar o usuário do ListenBrainz.',
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="pr-2 pb-2">
      <SketchBox
        variant="c"
        crosshatchShadow={false}
        contentClassName="flex flex-col gap-3 p-4 sm:p-5"
      >
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="flex items-center gap-2">
            <Music2
              className="h-4 w-4 shrink-0 text-[var(--page-accent)]"
              aria-hidden="true"
            />
            <h2 className="font-sketch text-lg text-[var(--page-ink)]">
              ouvindo agora (ListenBrainz + Spotify)
            </h2>
          </div>

          <a
            href="https://listenbrainz.org/settings/music-services/details/"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-xs text-[var(--page-ink-soft)] underline underline-offset-4 hover:text-[var(--page-accent)]"
          >
            <span>Conectar Spotify no ListenBrainz</span>
            <ExternalLink className="h-3 w-3" aria-hidden="true" />
          </a>
        </div>

        <p className="text-xs leading-relaxed text-[var(--page-ink-soft)]">
          100% gratuito e sem precisar de chave de API: crie sua conta em{' '}
          <strong className="font-medium text-[var(--page-ink)]">
            listenbrainz.org
          </strong>
          , vincule seu Spotify (ou Last.fm) nas configurações de serviços de
          música de lá e cole abaixo seu nome de usuário público. Deixe vazio
          para ocultar o cartão.
        </p>

        <form
          onSubmit={handleSubmit}
          className="flex flex-col gap-2 sm:flex-row sm:items-center"
        >
          <input
            type="text"
            value={inputValue}
            onChange={(e) => {
              setInputValue(e.target.value);
              setFeedback(null);
              setErrorMsg(null);
            }}
            placeholder="seu_usuario ou https://listenbrainz.org/user/seu_usuario"
            maxLength={140}
            aria-label="Nome de usuário público no ListenBrainz"
            className="min-h-[40px] flex-1 border border-[var(--page-ink)]/35 bg-[var(--page-surface-inner)]/60 px-3 py-1.5 text-sm text-[var(--page-ink)] placeholder:text-[var(--page-ink-soft)]/60 focus:border-[var(--page-ink)] focus:outline-none"
          />

          <div className="flex items-center gap-2">
            <button
              type="submit"
              disabled={saving}
              className="font-sketch inline-flex min-h-[40px] cursor-pointer items-center justify-center border-2 border-[var(--page-ink)] bg-[var(--page-surface-inner)] px-4 py-1 text-base text-[var(--page-ink)] transition-colors hover:bg-[var(--page-hover-tint)] disabled:cursor-wait disabled:opacity-60"
            >
              {saving ? 'salvando...' : 'salvar'}
            </button>

            {savedUsername && (
              <button
                type="button"
                disabled={saving}
                onClick={async () => {
                  setErrorMsg(null);
                  setFeedback(null);
                  setSaving(true);
                  try {
                    await saveListeningSettings('');
                    setSavedUsername('');
                    setInputValue('');
                    setFeedback('Cartão "ouvindo agora" ocultado do site.');
                  } catch (error) {
                    setErrorMsg(
                      error instanceof Error
                        ? error.message
                        : 'Não foi possível desativar o "ouvindo agora".',
                    );
                  } finally {
                    setSaving(false);
                  }
                }}
                className="inline-flex min-h-[40px] cursor-pointer items-center justify-center border border-[var(--page-ink)]/35 px-3 py-1 text-xs text-[var(--page-ink-soft)] transition-colors hover:bg-[var(--page-hover-tint)] hover:text-[var(--page-ink)] disabled:cursor-wait disabled:opacity-60"
              >
                {saving ? 'desativando...' : 'Desativar'}
              </button>
            )}
          </div>
        </form>

        {errorMsg && (
          <p role="alert" className="text-xs text-[var(--page-accent)]">
            {errorMsg}
          </p>
        )}
        {feedback && (
          <p role="status" className="text-xs text-[var(--page-ink)]">
            {feedback}
          </p>
        )}
      </SketchBox>
    </div>
  );
}
