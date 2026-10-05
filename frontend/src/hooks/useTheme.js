import { useState, useEffect, useCallback } from 'react';

// Light is the default surface (design-system-v2); dark is an opt-in override of the same tokens (styles/tokens.css,
// :root[data-theme="dark"]). The choice lives in localStorage and is applied before first paint by applyTheme() in main.jsx.
const KEY = 'pp_theme';
export const readTheme = () => { try { return localStorage.getItem(KEY) === 'dark' ? 'dark' : 'light'; } catch { return 'light'; } };
export const applyTheme = (t = readTheme()) => { document.documentElement.setAttribute('data-theme', t); };

export default function useTheme() {
  const [theme, setTheme] = useState(readTheme);
  useEffect(() => { applyTheme(theme); try { localStorage.setItem(KEY, theme); } catch { /* private mode: still applies for this session */ } }, [theme]);
  const toggleTheme = useCallback(() => setTheme(t => (t === 'dark' ? 'light' : 'dark')), []);
  return { theme, toggleTheme };
}
