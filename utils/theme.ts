// Light or dark, saved on the account and remembered on this device so the next load
// starts in the right theme before React runs (see the script at the top of index.html).
export type Theme = 'light' | 'dark';
const THEME_KEY = 'amsquare_theme';

export function applyTheme(theme: Theme) {
  const dark = theme === 'dark';
  document.documentElement.classList.toggle('dark', dark);
  try { localStorage.setItem(THEME_KEY, theme); } catch { /* private mode */ }
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', dark ? '#0e100f' : '#F2F2F2');
}

export const isDark = () => typeof document !== 'undefined' && document.documentElement.classList.contains('dark');
