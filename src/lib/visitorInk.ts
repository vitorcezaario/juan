import type { VisitorAccentInk } from './portfolioData';

export interface VisitorInkOption {
  id: VisitorAccentInk;
  label: string;
  cssVar: string;
}

export const VISITOR_INK_OPTIONS: readonly VisitorInkOption[] = [
  { id: 'crimson', label: 'carmesim', cssVar: 'var(--ink-mark-crimson)' },
  { id: 'cobalt', label: 'caneta bic', cssVar: 'var(--ink-mark-cobalt)' },
  { id: 'ochre', label: 'ocre', cssVar: 'var(--ink-mark-ochre)' },
  { id: 'graphite', label: 'grafite', cssVar: 'var(--ink-mark-graphite)' },
] as const;

export function getVisitorInkColor(ink?: VisitorAccentInk | string): string {
  switch (ink) {
    case 'cobalt':
      return 'var(--ink-mark-cobalt)';
    case 'ochre':
      return 'var(--ink-mark-ochre)';
    case 'graphite':
      return 'var(--ink-mark-graphite)';
    case 'crimson':
    default:
      return 'var(--ink-mark-crimson)';
  }
}
