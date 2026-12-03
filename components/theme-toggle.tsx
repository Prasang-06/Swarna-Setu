"use client";

import { useEffect, useState } from "react";
import { Moon, Sun } from "lucide-react";

const THEME_STORAGE_KEY = "aurivon-theme";
const LEGACY_THEME_STORAGE_KEY = "swarnasetu-theme";
const THEME_CHANGED_EVENT = "aurivon-theme-changed";

export function readPreferredTheme(): "dark" | "light" {
  if (typeof window === "undefined") {
    return "light";
  }
  try {
    const saved =
      window.localStorage.getItem(THEME_STORAGE_KEY) ||
      window.localStorage.getItem(LEGACY_THEME_STORAGE_KEY);
    if (saved === "dark" || saved === "light") {
      return saved;
    }
    if (window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches) {
      return "dark";
    }
  } catch {
    // Ignore storage access errors
  }
  return "light";
}

interface ThemeToggleProps {
  compact?: boolean;
  showLabel?: boolean;
  className?: string;
}

export function ThemeToggle({ compact = false, showLabel = false, className = "" }: ThemeToggleProps) {
  const [dark, setDark] = useState(false);

  useEffect(() => {
    const sync = () => {
      const active =
        document.documentElement.dataset.theme === "dark" ||
        readPreferredTheme() === "dark";
      setDark(active);
      document.documentElement.dataset.theme = active ? "dark" : "light";
    };
    sync();

    const onThemeEvent = () => {
      setDark(document.documentElement.dataset.theme === "dark");
    };
    window.addEventListener(THEME_CHANGED_EVENT, onThemeEvent);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(THEME_CHANGED_EVENT, onThemeEvent);
      window.removeEventListener("storage", sync);
    };
  }, []);

  function handleToggle() {
    const next = !dark;
    const value = next ? "dark" : "light";
    setDark(next);
    document.documentElement.dataset.theme = value;
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, value);
      window.localStorage.setItem(LEGACY_THEME_STORAGE_KEY, value);
    } catch {
      // Ignore private browsing storage error
    }
    window.dispatchEvent(new CustomEvent(THEME_CHANGED_EVENT, { detail: value }));
  }

  return (
    <button
      type="button"
      className={`${showLabel ? "button button--quiet button--sm" : "icon-button"} theme-toggle ${className}`.trim()}
      onClick={handleToggle}
      aria-label={dark ? "Switch to light mode" : "Switch to dark mode"}
      aria-pressed={dark}
      title={dark ? "Switch to light mode" : "Switch to dark mode"}
      style={compact && !showLabel ? { width: 34, height: 34 } : undefined}
    >
      {dark ? <Sun size={16} aria-hidden="true" /> : <Moon size={16} aria-hidden="true" />}
      {showLabel && <span>{dark ? "Light Theme" : "Dark Theme"}</span>}
    </button>
  );
}
