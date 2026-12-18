import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

// Theme and density are display preferences, stored in localStorage. No tokens or
// session data go there.
export type ThemeChoice = "dark" | "light" | "system";
export type Density = "comfortable" | "compact";

interface PrefsValue {
  theme: ThemeChoice;
  resolved: "dark" | "light";
  setTheme: (t: ThemeChoice) => void;
  density: Density;
  setDensity: (d: Density) => void;
}

const PrefsContext = createContext<PrefsValue | null>(null);
const THEME_KEY = "roadmap.theme";
const DENSITY_KEY = "roadmap.density";

function readStored<T extends string>(key: string, allowed: readonly T[], fallback: T): T {
  const value = typeof localStorage === "undefined" ? null : localStorage.getItem(key);
  return allowed.includes(value as T) ? (value as T) : fallback;
}

function systemTheme(): "dark" | "light" {
  return window.matchMedia?.("(prefers-color-scheme: light)").matches ? "light" : "dark";
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<ThemeChoice>(() =>
    readStored<ThemeChoice>(THEME_KEY, ["dark", "light", "system"], "light"),
  );
  const [density, setDensityState] = useState<Density>(() =>
    readStored<Density>(DENSITY_KEY, ["comfortable", "compact"], "comfortable"),
  );
  const [system, setSystem] = useState<"dark" | "light">(systemTheme);

  useEffect(() => {
    const mq = window.matchMedia?.("(prefers-color-scheme: light)");
    const onChange = () => setSystem(systemTheme());
    mq?.addEventListener("change", onChange);
    return () => mq?.removeEventListener("change", onChange);
  }, []);

  const resolved = theme === "system" ? system : theme;

  useEffect(() => {
    document.documentElement.dataset.theme = resolved;
  }, [resolved]);

  const value: PrefsValue = {
    theme,
    resolved,
    density,
    setTheme: (t) => {
      localStorage.setItem(THEME_KEY, t);
      setThemeState(t);
    },
    setDensity: (d) => {
      localStorage.setItem(DENSITY_KEY, d);
      setDensityState(d);
    },
  };
  return <PrefsContext.Provider value={value}>{children}</PrefsContext.Provider>;
}

export function usePrefs(): PrefsValue {
  const ctx = useContext(PrefsContext);
  if (!ctx) throw new Error("usePrefs must be used inside ThemeProvider");
  return ctx;
}
