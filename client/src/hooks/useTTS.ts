typescript
import { useState, useRef, useCallback, useEffect } from "react";
import { usePreferences } from "../contexts/PreferencesContext";

export function useTTS() {
  const { prefs, updatePrefs } = usePreferences();
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isMuted, setIsMuted] = useState(!prefs.ttsEnabled);
  const utteranceRef = useRef<SpeechSynthesisUtterance | null>(null);
  const voicesRef = useRef<SpeechSynthesisVoice[]>([]);
  const voicesLoaded = useRef(false);

  // Keep muted state in sync with prefs (e.g. changed from Settings page)
  useEffect(() => {
    setIsMuted(!prefs.ttsEnabled);
  }, [prefs.ttsEnabled]);

  // Load voices with retry — some browsers load voices asynchronously
  useEffect(() => {
    if (typeof window === "undefined" || !window.speechSynthesis) return;

    const loadVoices = () => {
      const voices = window.speechSynthesis.getVoices();
      if (voices.length > 0) {
        voicesRef.current = voices;
        voicesLoaded.current = true;
      }
    };

    loadVoices();
    window.speechSynthesis.addEventListener("voiceschanged", loadVoices);

    // Some browsers need a small delay
    const timer = setTimeout(loadVoices, 500);

    return () => {
      window.speechSynthesis.removeEventListener("voiceschanged", loadVoices);
      clearTimeout(timer);
    };
  }, []);

  const getPreferredVoice = useCallback((): SpeechSynthesisVoice | null => {
    // Try loading voices again if not loaded yet
    if (!voicesLoaded.current && window.speechSynthesis) {
      voicesRef.current = window.speechSynthesis.getVoices();
      if (voicesRef.current.length > 0) voicesLoaded.current = true;
    }

    const voices = voicesRef.current;
    if (!voices.length) return null;

    // If user has a saved preference, use it
    if (prefs.ttsVoiceName) {
      const saved = voices.find((v) => v.name === prefs.ttsVoiceName);
      if (saved) return saved;
    }

    // Prioritize female English voices
    const femaleKeywords = [
      "samantha", "karen", "victoria", "zira", "susan", "hazel",
      "fiona", "moira", "tessa", "female", "woman",
    ];
    const englishVoices = voices.filter((v) => v.lang.startsWith("en"));

    for (const kw of femaleKeywords) {
      const match = englishVoices.find((v) =>
        v.name.toLowerCase().includes(kw)
      );
      if (match) return match;
    }

    return englishVoices[0] || voices[0] || null;
  }, [prefs.ttsVoiceName]);

  const speak = useCallback(
    (text: string) => {
      if (isMuted || !window.speechSynthesis) return;

      // Strip markdown formatting for cleaner speech
      const cleanText = text
        .replace(/#{1,6}\s/g, "")
        .replace(/\*\*([^*]+)\*\*/g, "$1")
        .replace(/\*([^*]+)\*/g, "$1")
        .replace(/`([^`]+)`/g, "$1")
        .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
        .replace(/^[-*]\s/gm, "")
        .replace(/\n{2,}/g, ". ")
        .replace(/\n/g, " ")
        .trim();

      if (!cleanText) return;

      // Cancel any ongoing speech
      window.speechSynthesis.cancel();

      // Small delay after cancel to ensure the engine is ready
      setTimeout(() => {
        const utterance = new SpeechSynthesisUtterance(cleanText);
        const voice = getPreferredVoice();
        if (voice) {
          utterance.voice = voice;
          if (!prefs.ttsVoiceName) {
            updatePrefs({ ttsVoiceName: voice.name });
          }
        }
        utterance.rate = prefs.ttsRate;
        utterance.pitch = 1.0;
        utterance.volume = 1.0;

        utterance.onstart = () => setIsSpeaking(true);
        utterance.onend = () => setIsSpeaking(false);
        utterance.onerror = (e) => {
          // Don't treat 'interrupted' or 'canceled' as errors
          if (e.error !== "interrupted" && e.error !== "canceled") {
            console.warn("TTS error:", e.error);
          }
          setIsSpeaking(false);
        };

        utteranceRef.current = utterance;
        window.speechSynthesis.speak(utterance);
      }, 50);
    },
    [isMuted, getPreferredVoice, prefs.ttsRate, prefs.ttsVoiceName, updatePrefs]
  );

  const stop = useCallback(() => {
    window.speechSynthesis?.cancel();
    setIsSpeaking(false);
  }, []);

  const toggleMute = useCallback(() => {
    setIsMuted((prev) => {
      const next = !prev;
      updatePrefs({ ttsEnabled: !next });
      if (next) {
        window.speechSynthesis?.cancel();
        setIsSpeaking(false);
      }
      return next;
    });
  }, [updatePrefs]);

  return { speak, stop, isSpeaking, isMuted, toggleMute };
}