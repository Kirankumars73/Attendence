export interface GlassThemeTokens {
  mode: 'dark' | 'light';
  bg: string;
  bgElev: string;
  text: string;
  text2: string;
  text3: string;
  glass: string;
  glassStrong: string;
  glassBorder: string;
  glassHighlight: string;
  glassSolid: string;
  blurIntensity: number;
  radii: { sm: number; md: number; lg: number };
  spacing: { xs: number; sm: number; md: number; lg: number; xl: number; xxl: number };
}

export const DARK_TOKENS: GlassThemeTokens = {
  mode: 'dark',
  bg: '#000000',
  bgElev: '#0b0b0b',
  text: '#ffffff',
  text2: 'rgba(255,255,255,0.66)',
  text3: 'rgba(255,255,255,0.42)',
  glass: 'rgba(255,255,255,0.07)',
  glassStrong: 'rgba(255,255,255,0.12)',
  glassBorder: 'rgba(255,255,255,0.16)',
  glassHighlight: 'rgba(255,255,255,0.22)',
  glassSolid: '#141414',
  blurIntensity: 48,
  radii: { sm: 12, md: 16, lg: 24 },
  spacing: { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 },
};

export const LIGHT_TOKENS: GlassThemeTokens = {
  mode: 'light',
  bg: '#ffffff',
  bgElev: '#f5f5f5',
  text: '#000000',
  text2: 'rgba(0,0,0,0.66)',
  text3: 'rgba(0,0,0,0.42)',
  glass: 'rgba(0,0,0,0.05)',
  glassStrong: 'rgba(0,0,0,0.09)',
  glassBorder: 'rgba(0,0,0,0.14)',
  glassHighlight: 'rgba(255,255,255,0.70)',
  glassSolid: '#efefef',
  blurIntensity: 48,
  radii: { sm: 12, md: 16, lg: 24 },
  spacing: { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 },
};

export function getThemeTokens(mode: 'dark' | 'light'): GlassThemeTokens {
  return mode === 'light' ? LIGHT_TOKENS : DARK_TOKENS;
}
