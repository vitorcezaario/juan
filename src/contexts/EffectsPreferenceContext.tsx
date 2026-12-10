import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { useReducedMotion } from 'motion/react';

const EFFECTS_PAUSED_STORAGE_KEY = 'fr0ggyart-effects-paused';

interface EffectsPreferenceValue {
  /** Preferência explícita do visitante de pausar efeitos visuais no rodapé */
  effectsPaused: boolean;
  /** Verdadeiro quando o visitante pausou efeitos OU o sistema pede movimento reduzido */
  shouldReduceEffects: boolean;
  /** Alterna a pausa manual dos efeitos visuais */
  toggleEffectsPaused: () => void;
}

const EffectsPreferenceContext = createContext<EffectsPreferenceValue | null>(
  null,
);

function readInitialEffectsPaused(): boolean {
  try {
    return window.localStorage.getItem(EFFECTS_PAUSED_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function EffectsPreferenceProvider({
  children,
}: {
  children: ReactNode;
}) {
  const prefersReducedMotion = Boolean(useReducedMotion());
  const [effectsPaused, setEffectsPaused] = useState<boolean>(
    readInitialEffectsPaused,
  );

  useEffect(() => {
    try {
      window.localStorage.setItem(
        EFFECTS_PAUSED_STORAGE_KEY,
        effectsPaused ? '1' : '0',
      );
    } catch {
      // Ignora caso localStorage esteja indisponível
    }
  }, [effectsPaused]);

  const toggleEffectsPaused = useCallback(() => {
    setEffectsPaused((prev) => !prev);
  }, []);

  const value = useMemo<EffectsPreferenceValue>(
    () => ({
      effectsPaused,
      shouldReduceEffects: effectsPaused || prefersReducedMotion,
      toggleEffectsPaused,
    }),
    [effectsPaused, prefersReducedMotion, toggleEffectsPaused],
  );

  return (
    <EffectsPreferenceContext.Provider value={value}>
      {children}
    </EffectsPreferenceContext.Provider>
  );
}

export function useEffectsPreference(): EffectsPreferenceValue {
  const ctx = useContext(EffectsPreferenceContext);
  const prefersReducedMotion = Boolean(useReducedMotion());

  if (!ctx) {
    return {
      effectsPaused: false,
      shouldReduceEffects: prefersReducedMotion,
      toggleEffectsPaused: () => {},
    };
  }
  return ctx;
}
