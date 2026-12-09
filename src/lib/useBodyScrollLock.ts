import { useEffect } from 'react';

let activeScrollLocks = 0;
let previousOverflow = '';

/**
 * Trava a rolagem do documento enquanto houver qualquer modal ou lightbox aberto.
 * Usa contagem de referências para suportar modais aninhados sem liberar cedo demais.
 */
export function useBodyScrollLock(locked: boolean): void {
  useEffect(() => {
    if (!locked || typeof document === 'undefined') return;

    if (activeScrollLocks === 0) {
      previousOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
    }
    activeScrollLocks += 1;

    return () => {
      activeScrollLocks = Math.max(0, activeScrollLocks - 1);
      if (activeScrollLocks === 0) {
        document.body.style.overflow = previousOverflow;
      }
    };
  }, [locked]);
}
