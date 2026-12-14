// Sistema de diseño compartido. Componentes (Radix + Tailwind) se añaden en la Fase 5 sobre estos tokens.
export const THEMES = ['light', 'dark'] as const;
export type Theme = (typeof THEMES)[number];
