/**
 * @file src/variantInteractionConfig.ts
 * Variant-aware configuration for all six VestMind pages.
 * Supports public, authenticated, and auth-gated state resolution.
 */

export type PageVariantType = 'public' | 'authenticated';
export type PageState = 'public' | 'authenticated' | 'auth-gated';

export interface PageVariantConfig {
  url: string;
  expectedState: PageState;
  storageStatePath?: string;
  requiresAuth: boolean;
  prohibitedKeywords?: string[];
  safeSelectors?: string[];
}

export interface PageDefinitionConfig {
  id: string;
  name: string;
  description: string;
  variants: Partial<Record<PageVariantType, PageVariantConfig>>;
}

export const SIX_PAGES_VARIANT_CONFIG: PageDefinitionConfig[] = [
  {
    id: 'vest-home',
    name: 'VestMind Home',
    description: 'VestMind public landing and homepage',
    variants: {
      public: {
        url: 'https://vestmind.in/',
        expectedState: 'public',
        requiresAuth: false,
      },
    },
  },
  {
    id: 'vest-call',
    name: 'VestCall',
    description: 'Stock intelligence & conversational research',
    variants: {
      public: {
        url: 'https://vestmind.in/stock-intel',
        expectedState: 'public',
        requiresAuth: false,
      },
      authenticated: {
        url: 'https://vestmind.in/stock-intel',
        expectedState: 'authenticated',
        storageStatePath: '.auth/vest.json',
        requiresAuth: true,
      },
    },
  },
  {
    id: 'vest-folio',
    name: 'VestFolio',
    description: 'Portfolio analysis and performance insights',
    variants: {
      public: {
        url: 'https://vestmind.in/portfolio-analysis#overview',
        expectedState: 'public',
        requiresAuth: false,
      },
      authenticated: {
        url: 'https://vestmind.in/portfolio-analysis#overview',
        expectedState: 'authenticated',
        storageStatePath: '.auth/vest.json',
        requiresAuth: true,
      },
    },
  },
  {
    id: 'vest-fire',
    name: 'VestFire',
    description: 'Financial independence and FIRE calculator',
    variants: {
      public: {
        url: 'https://vestmind.in/fire-number',
        expectedState: 'public',
        requiresAuth: false,
      },
      authenticated: {
        url: 'https://vestmind.in/fire-number',
        expectedState: 'authenticated',
        storageStatePath: '.auth/vest.json',
        requiresAuth: true,
      },
    },
  },
  {
    id: 'vest-studio',
    name: 'VestStudio',
    description: 'Portfolio Studio management & asset allocation',
    variants: {
      authenticated: {
        url: 'https://vestmind.in/portfolio-studio',
        expectedState: 'authenticated',
        storageStatePath: '.auth/vest.json',
        requiresAuth: true,
      },
    },
  },
  {
    id: 'vest-monitor',
    name: 'VestMonitor',
    description: 'Portfolio real-time tracking and monitoring',
    variants: {
      authenticated: {
        url: 'https://vestmind.in/portfolio-monitor',
        expectedState: 'authenticated',
        storageStatePath: '.auth/vest.json',
        requiresAuth: true,
      },
    },
  },
];

export function getVariantConfig(pageId: string, variant: PageVariantType): PageVariantConfig | null {
  const page = SIX_PAGES_VARIANT_CONFIG.find((p) => p.id === pageId);
  if (!page) return null;
  return page.variants[variant] ?? null;
}
