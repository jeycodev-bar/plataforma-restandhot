/**
 * Mapa de dependencias permitidas entre módulos (fuente de verdad de la arquitectura).
 * Corrección respecto a la Fase 2: `availability` y `recommendations` son módulos puros SIN dependencias;
 * `catalog`, `menus` y `discovery` dependen de ellos. Así se evita el ciclo catalog↔availability y discovery↔recommendations.
 * Nuevo módulo `lodging` (ADR-014).
 */
export const MODULES = {
  audit: [],
  categories: [],
  analytics: [],
  geolocation: [],
  availability: [],
  recommendations: [],
  iam: ['audit'],
  users: ['iam'],
  notifications: ['users'],
  establishments: ['iam', 'categories', 'geolocation', 'audit'],
  media: ['iam'],
  catalog: ['iam', 'establishments', 'media', 'availability'],
  menus: ['iam', 'establishments', 'catalog', 'availability'],
  lodging: ['iam', 'establishments', 'media', 'availability'],
  promotions: ['iam', 'establishments', 'catalog'],
  reviews: ['iam', 'audit', 'users', 'establishments'],
  favorites: ['users', 'establishments'],
  discovery: [
    'establishments',
    'catalog',
    'menus',
    'lodging',
    'reviews',
    'geolocation',
    'recommendations',
  ],
  administration: [
    'iam',
    'audit',
    'users',
    'establishments',
    'categories',
    'geolocation',
    'media',
    'reviews',
    'analytics',
    'notifications',
  ],
} as const satisfies Record<string, readonly string[]>;

export type ModuleName = keyof typeof MODULES;
