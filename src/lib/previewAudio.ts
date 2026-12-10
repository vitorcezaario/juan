import { useSyncExternalStore } from 'react';
import {
  resolveDeezerPreviewAudio,
  type PreviewTrack,
} from './portfolioData';

export type PreviewPlaybackStatus =
  | 'idle'
  | 'loading'
  | 'playing'
  | 'paused'
  | 'ended'
  | 'blocked'
  | 'error';

export interface PreviewAudioSnapshot {
  activeKey: string | null;
  track: PreviewTrack | null;
  status: PreviewPlaybackStatus;
  currentTime: number;
  duration: number;
  muted: boolean;
  errorMessage: string | null;
}

const DEFAULT_SNAPSHOT: PreviewAudioSnapshot = {
  activeKey: null,
  track: null,
  status: 'idle',
  currentTime: 0,
  duration: 30,
  muted: false,
  errorMessage: null,
};

let audioEl: HTMLAudioElement | null = null;
let snapshot: PreviewAudioSnapshot = { ...DEFAULT_SNAPSHOT };
let requestSeq = 0;
let resolvedAudioUrl: string | null = null;
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) {
    listener();
  }
}

function updateSnapshot(patch: Partial<PreviewAudioSnapshot>): void {
  snapshot = { ...snapshot, ...patch };
  emit();
}

export function getPreviewTrackKey(track: PreviewTrack | null | undefined): string {
  if (!track) return '';
  return `${track.provider}:${track.trackId || track.audioUrl || track.embedUrl || track.title}`;
}

function ensureAudioElement(): HTMLAudioElement | null {
  if (typeof window === 'undefined' || typeof Audio === 'undefined') {
    return null;
  }
  if (!audioEl) {
    const el = new Audio();
    el.preload = 'auto';
    el.volume = 0.72;

    el.addEventListener('loadedmetadata', () => {
      const dur =
        Number.isFinite(el.duration) && el.duration > 0 ? el.duration : 30;
      updateSnapshot({ duration: dur });
    });

    el.addEventListener('timeupdate', () => {
      if (!snapshot.activeKey) return;
      const dur =
        Number.isFinite(el.duration) && el.duration > 0
          ? el.duration
          : snapshot.duration;
      updateSnapshot({
        currentTime: Number.isFinite(el.currentTime) ? el.currentTime : 0,
        duration: dur,
      });
    });

    el.addEventListener('playing', () => {
      if (!snapshot.activeKey) return;
      updateSnapshot({ status: 'playing', errorMessage: null });
    });

    el.addEventListener('pause', () => {
      if (!snapshot.activeKey) return;
      if (el.ended || snapshot.status === 'ended' || snapshot.status === 'idle') {
        return;
      }
      if (snapshot.status === 'playing' || snapshot.status === 'loading') {
        updateSnapshot({ status: 'paused' });
      }
    });

    el.addEventListener('ended', () => {
      if (!snapshot.activeKey) return;
      updateSnapshot({
        status: 'ended',
        currentTime: snapshot.duration,
      });
    });

    el.addEventListener('error', () => {
      if (!snapshot.activeKey) return;
      updateSnapshot({
        status: 'error',
        errorMessage: 'Não foi possível carregar o áudio da prévia.',
      });
    });

    audioEl = el;
  }
  return audioEl;
}

function attemptPlay(el: HTMLAudioElement, seq: number): void {
  const playPromise = el.play();
  if (playPromise && typeof playPromise.then === 'function') {
    playPromise
      .then(() => {
        if (seq !== requestSeq) {
          el.pause();
          return;
        }
        updateSnapshot({ status: 'playing', errorMessage: null });
      })
      .catch((err: unknown) => {
        if (seq !== requestSeq) return;
        const name =
          err && typeof err === 'object' && 'name' in err
            ? String((err as { name?: unknown }).name)
            : '';
        if (name === 'NotAllowedError') {
          updateSnapshot({ status: 'blocked', errorMessage: null });
        } else if (name !== 'AbortError') {
          updateSnapshot({
            status: 'error',
            errorMessage: 'Não foi possível iniciar o áudio automaticamente.',
          });
        }
      });
  }
}

export function stopPreviewAudio(): void {
  requestSeq += 1;
  resolvedAudioUrl = null;
  if (audioEl) {
    audioEl.pause();
    audioEl.removeAttribute('src');
    audioEl.load();
  }
  snapshot = {
    ...DEFAULT_SNAPSHOT,
    muted: snapshot.muted,
  };
  emit();
}

/**
 * Inicia a prévia de 30 segundos sincronamente dentro do gesto de clique do usuário
 * (essencial para liberar autoplay no Chrome, Safari e navegadores móveis).
 */
export function startPreviewFromGesture(
  track: PreviewTrack | null | undefined,
): void {
  if (!track || (track.provider !== 'itunes' && track.provider !== 'deezer')) {
    stopPreviewAudio();
    return;
  }

  const el = ensureAudioElement();
  if (!el) return;

  const key = getPreviewTrackKey(track);
  requestSeq += 1;
  const currentSeq = requestSeq;

  el.pause();
  el.muted = snapshot.muted;
  resolvedAudioUrl = null;

  if (track.provider === 'itunes' && track.audioUrl) {
    resolvedAudioUrl = track.audioUrl;
    updateSnapshot({
      activeKey: key,
      track,
      status: 'loading',
      currentTime: 0,
      duration: 30,
      errorMessage: null,
    });
    el.src = track.audioUrl;
    el.currentTime = 0;
    attemptPlay(el, currentSeq);
    return;
  }

  if (track.provider === 'deezer') {
    // Se já veio com URL fresca (ex.: recém-retornada da busca no admin), toca imediatamente
    if (track.audioUrl) {
      resolvedAudioUrl = track.audioUrl;
      updateSnapshot({
        activeKey: key,
        track,
        status: 'loading',
        currentTime: 0,
        duration: 30,
        errorMessage: null,
      });
      el.src = track.audioUrl;
      el.currentTime = 0;
      attemptPlay(el, currentSeq);
      return;
    }

    if (!track.trackId) {
      updateSnapshot({
        activeKey: key,
        track,
        status: 'error',
        errorMessage: 'Faixa sem identificador de áudio.',
      });
      return;
    }

    updateSnapshot({
      activeKey: key,
      track,
      status: 'loading',
      currentTime: 0,
      duration: 30,
      errorMessage: null,
    });

    void resolveDeezerPreviewAudio(track.trackId)
      .then((fresh) => {
        if (currentSeq !== requestSeq) return;
        resolvedAudioUrl = fresh.audioUrl;
        el.src = fresh.audioUrl;
        el.currentTime = 0;
        attemptPlay(el, currentSeq);
      })
      .catch(() => {
        if (currentSeq !== requestSeq) return;
        updateSnapshot({
          status: 'error',
          errorMessage: 'Prévia temporariamente indisponível.',
        });
      });
  }
}

export function togglePreviewPlayPause(
  track: PreviewTrack | null | undefined,
): void {
  if (!track || (track.provider !== 'itunes' && track.provider !== 'deezer')) {
    return;
  }
  const key = getPreviewTrackKey(track);
  const el = ensureAudioElement();
  if (!el) return;

  if (snapshot.activeKey !== key || !resolvedAudioUrl) {
    startPreviewFromGesture(track);
    return;
  }

  if (snapshot.status === 'playing') {
    el.pause();
    updateSnapshot({ status: 'paused' });
    return;
  }

  if (snapshot.status === 'ended') {
    el.currentTime = 0;
    updateSnapshot({ currentTime: 0, status: 'loading' });
  }

  const seq = requestSeq;
  attemptPlay(el, seq);
}

export function seekPreviewAudio(ratio: number): void {
  const el = audioEl;
  if (!el || !snapshot.activeKey) return;
  const clamped = Math.max(0, Math.min(1, ratio));
  const dur =
    Number.isFinite(el.duration) && el.duration > 0
      ? el.duration
      : snapshot.duration;
  const targetTime = clamped * dur;
  el.currentTime = targetTime;
  updateSnapshot({ currentTime: targetTime });
}

export function togglePreviewMute(): void {
  const nextMuted = !snapshot.muted;
  if (audioEl) {
    audioEl.muted = nextMuted;
  }
  updateSnapshot({ muted: nextMuted });
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): PreviewAudioSnapshot {
  return snapshot;
}

export function usePreviewAudioState(): PreviewAudioSnapshot {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
