typescript
import React, { createContext, useContext, useState, useEffect, useCallback } from "react";

export interface UserPreferences {
  defaultSensor: string;
  defaultLens: number;
  defaultAspectRatio: string;
  ttsEnabled: boolean;
  ttsVoiceName: string;
  ttsRate: number;
  // Settings page additions
  aiName: string;
  userName: string;
  accentColor: string;
  chatWallpaper: string;
  chatWallpaperIsVideo: boolean;
  openAiApiKey: string;
}

const DEFAULT_PREFS: UserPreferences = {
  defaultSensor: "Super 35",
  defaultLens: 50,
  defaultAspectRatio: "2.39:1 Anamorphic",
  ttsEnabled: true,
  ttsVoiceName: "",
  ttsRate: 1.0,
  aiName: "CineAssist",
  userName: "",
  accentColor: "#4ade80",
  chatWallpaper: "",
  chatWallpaperIsVideo: false,
  openAiApiKey: "",
};

const STORAGE_KEY = "cineassist_preferences";

interface PreferencesContextType {
  prefs: UserPreferences;
  updatePrefs: (partial: Partial<UserPreferences>) => void;
}

const PreferencesContext = createContext<PreferencesContextType>({
  prefs: DEFAULT_PREFS,
  updatePrefs: () => {},
});

export function PreferencesProvider({ children }: { children: React.ReactNode }) {
  const [prefs, setPrefs] = useState<UserPreferences>(() => {
    try {
      const stored = localStorage.getItem(STORAGE_KEY);
      if (stored) {
        return { ...DEFAULT_PREFS, ...JSON.parse(stored) };
      }
    } catch {}
    return DEFAULT_PREFS;
  });

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
    } catch {}
  }, [prefs]);

  // Apply accent color as CSS custom property
  useEffect(() => {
    if (prefs.accentColor) {
      document.documentElement.style.setProperty("--user-accent", prefs.accentColor);
    }
  }, [prefs.accentColor]);

  const updatePrefs = useCallback((partial: Partial<UserPreferences>) => {
    setPrefs((prev) => ({ ...prev, ...partial }));
  }, []);

  return (
    <PreferencesContext.Provider value={{ prefs, updatePrefs }}>
      {children}
    </PreferencesContext.Provider>
  );
}

export function usePreferences() {
  return useContext(PreferencesContext);
}