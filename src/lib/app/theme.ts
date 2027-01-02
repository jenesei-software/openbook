export type ThemeMode = 'auto' | 'light' | 'dark';
export type PrimaryColor =
  'red' | 'pink' | 'grape' | 'violet' | 'indigo' | 'blue' | 'cyan' | 'teal' | 'green' | 'lime' | 'yellow' | 'orange';
export type ThemePreset = 'classic' | 'warm' | 'cool' | 'tinted';

export const PRIMARY_COLOR_HEX: Record<PrimaryColor, string> = {
  red: '#e03131',
  pink: '#d6336c',
  grape: '#9c36b5',
  violet: '#6741d9',
  indigo: '#3b5bdb',
  blue: '#1971c2',
  cyan: '#0c8599',
  teal: '#099268',
  green: '#2f9e44',
  lime: '#66a80f',
  yellow: '#f08c00',
  orange: '#e8590c',
};

export const PRIMARY_COLORS = Object.keys(PRIMARY_COLOR_HEX) as PrimaryColor[];
export const THEME_PRESETS: ThemePreset[] = ['classic', 'warm', 'cool', 'tinted'];

const RADIUS: Record<ThemePreset, string> = {
  classic: '0.5rem',
  warm: '0.75rem',
  cool: '0.25rem',
  tinted: '0.5rem',
};

export interface Appearance {
  theme: ThemeMode;
  primaryColor: PrimaryColor;
  themePreset: ThemePreset;
}

export const DEFAULT_APPEARANCE: Appearance = {
  theme: 'auto',
  primaryColor: 'blue',
  themePreset: 'classic',
};

function resolveMode(mode: ThemeMode): 'light' | 'dark' {
  if (mode === 'light' || mode === 'dark') return mode;
  if (typeof window === 'undefined') return 'light';
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function applyAppearance(appearance: Appearance): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const mode = resolveMode(appearance.theme);
  root.dataset.theme = mode;
  root.classList.toggle('dark', mode === 'dark');
  root.classList.toggle('light', mode === 'light');
  root.dataset.preset = appearance.themePreset;
  root.style.colorScheme = mode;
  root.style.setProperty('--accent', PRIMARY_COLOR_HEX[appearance.primaryColor] ?? PRIMARY_COLOR_HEX.blue);
  root.style.setProperty('--accent-foreground', '#ffffff');
  root.style.setProperty('--radius', RADIUS[appearance.themePreset] ?? RADIUS.classic);
}

export function watchAppearanceTheme(mode: ThemeMode, apply: () => void): () => void {
  if (mode !== 'auto' || typeof window === 'undefined') return () => undefined;
  const media = window.matchMedia('(prefers-color-scheme: dark)');
  const listener = () => apply();
  media.addEventListener('change', listener);
  return () => media.removeEventListener('change', listener);
}
