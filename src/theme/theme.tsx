import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
} from "react";
import type { ReactNode } from "react";

export type ThemeMode = "dark" | "light" | "system";
export type ResolvedTheme = "dark" | "light";

const THEME_KEY = "docscan.ui.theme.v1";
const darkQuery = "(prefers-color-scheme: dark)";

const validMode = (value: unknown): value is ThemeMode =>
  value === "dark" || value === "light" || value === "system";

function getStoredMode(): ThemeMode {
  try {
    const stored = window.localStorage.getItem(THEME_KEY);
    if (validMode(stored)) return stored;
  } catch { /* private browsing / blocked storage */ }
  // User requested a dark appearance across Scanviora AI by default.
  return "dark";
}

function isSystemDark(): boolean {
  return typeof window !== "undefined" &&
    typeof window.matchMedia === "function" && window.matchMedia(darkQuery).matches;
}

function resolveMode(mode: ThemeMode): ResolvedTheme {
  return mode === "system" ? (isSystemDark() ? "dark" : "light") : mode;
}

function setRootTheme(resolved: ResolvedTheme) {
  if (typeof document === "undefined") return;
  document.documentElement.setAttribute("data-docscan-theme", resolved);
  document.documentElement.style.colorScheme = resolved;
}

// Apply preference before the first React paint where possible.
if (typeof window !== "undefined") setRootTheme(resolveMode(getStoredMode()));

type ThemeContextValue = {
  mode: ThemeMode;
  resolved: ResolvedTheme;
  setMode: (mode: ThemeMode) => void;
};
const ThemeContext = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [mode, setModeState] = useState<ThemeMode>(getStoredMode);
  const [systemDark, setSystemDark] = useState(isSystemDark);
  const resolved: ResolvedTheme = mode === "system" ? (systemDark ? "dark" : "light") : mode;

  const setMode = useCallback((nextMode: ThemeMode) => {
    if (!validMode(nextMode)) return;
    setModeState(nextMode);
    setRootTheme(resolveMode(nextMode));
    try { window.localStorage.setItem(THEME_KEY, nextMode); } catch { /* volatile preference */ }
  }, []);

  useLayoutEffect(() => { setRootTheme(resolved); }, [resolved]);

  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia(darkQuery);
    const update = () => setSystemDark(mq.matches);
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    const sync = (event: StorageEvent) => {
      if (event.key === THEME_KEY) {
        setModeState(validMode(event.newValue) ? event.newValue : "dark");
      }
    };
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, []);

  const value = useMemo(() => ({ mode, resolved, setMode }), [mode, resolved, setMode]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  const value = useContext(ThemeContext);
  if (!value) throw new Error("useTheme must be used within ThemeProvider");
  return value;
}
