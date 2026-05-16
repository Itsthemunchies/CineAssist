typescript
import { useState, useEffect, useMemo, useRef, useCallback } from "react";
import { useLocation } from "wouter";
import { usePreferences } from "@/contexts/PreferencesContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Slider } from "@/components/ui/slider";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  ArrowLeft,
  Bot,
  User,
  Palette,
  Volume2,
  Image,
  Check,
  Trash2,
  Upload,
  Video,
} from "lucide-react";
import { motion } from "framer-motion";
import { SENSOR_FORMATS, FOCAL_LENGTHS, ASPECT_RATIOS } from "@/lib/filmmaker-constants";

const ACCENT_PRESETS = [
  { name: "Green", value: "#4ade80" },
  { name: "Blue", value: "#60a5fa" },
  { name: "Purple", value: "#a78bfa" },
  { name: "Pink", value: "#f472b6" },
  { name: "Orange", value: "#fb923c" },
  { name: "Red", value: "#f87171" },
  { name: "Cyan", value: "#22d3ee" },
  { name: "Yellow", value: "#facc15" },
];

export default function SettingsPage() {
  const [, setLocation] = useLocation();
  const { prefs, updatePrefs } = usePreferences();
  const [saved, setSaved] = useState(false);

  // Available TTS voices
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  useEffect(() => {
    if (!window.speechSynthesis) return;
    const load = () => {
      const v = window.speechSynthesis.getVoices();
      if (v.length > 0) setVoices(v);
    };
    load();
    window.speechSynthesis.addEventListener("voiceschanged", load);
    return () =>
      window.speechSynthesis.removeEventListener("voiceschanged", load);
  }, []);

  // Language groups for Asian voices
  const ASIAN_LANG_GROUPS = [
    { prefix: "th", label: "Thai (ภาษาไทย)", sample: "สวัสดีค่ะ ยินดีต้อนรับ" },
    { prefix: "ja", label: "Japanese (日本語)", sample: "こんにちは、よろしくお願いします" },
    { prefix: "ko", label: "Korean (한국어)", sample: "안녕하세요, 반갑습니다" },
    { prefix: "zh", label: "Chinese (中文)", sample: "你好，很高兴认识你" },
    { prefix: "vi", label: "Vietnamese (Tiếng Việt)", sample: "Xin chào, rất vui được gặp bạn" },
    { prefix: "id", label: "Indonesian (Bahasa)", sample: "Halo, senang bertemu dengan Anda" },
    { prefix: "ms", label: "Malay (Bahasa Melayu)", sample: "Helo, selamat datang" },
  ];

  const englishVoices = useMemo(
    () => voices.filter((v) => v.lang.startsWith("en")),
    [voices]
  );

  const asianVoiceGroups = useMemo(() => {
    return ASIAN_LANG_GROUPS.map((group) => ({
      ...group,
      voices: voices.filter((v) => v.lang.startsWith(group.prefix)),
    })).filter((g) => g.voices.length > 0);
  }, [voices]);

  // Fallback preset names for Asian voices when browser has none
  const ASIAN_PRESETS = [
    { id: "th-TH-PremwadeeNeural", label: "Premwadee — Thai Female (Warm)", lang: "Thai" },
    { id: "th-TH-AcharaNeural", label: "Achara — Thai Female (Clear)", lang: "Thai" },
    { id: "th-TH-NiwatNeural", label: "Niwat — Thai Male (Deep)", lang: "Thai" },
    { id: "th-TH-MonNeural", label: "Mon — Thai Female (Soft)", lang: "Thai" },
    { id: "th-TH-SomsiNeural", label: "Somsi — Thai Female (Bright)", lang: "Thai" },
    { id: "th-TH-KomsiNeural", label: "Komsi — Thai Female (Gentle)", lang: "Thai" },
    { id: "ja-JP-NanamiNeural", label: "Nanami — Japanese Female", lang: "Japanese" },
    { id: "ja-JP-AoiNeural", label: "Aoi — Japanese Female", lang: "Japanese" },
    { id: "ko-KR-SunHiNeural", label: "SunHi — Korean Female", lang: "Korean" },
    { id: "ko-KR-YuJinNeural", label: "YuJin — Korean Female", lang: "Korean" },
    { id: "zh-CN-XiaoxiaoNeural", label: "Xiaoxiao — Mandarin Female", lang: "Chinese" },
    { id: "zh-CN-XiaoyiNeural", label: "Xiaoyi — Mandarin Female", lang: "Chinese" },
    { id: "zh-TW-HsiaoChenNeural", label: "HsiaoChen — Taiwanese Female", lang: "Chinese (TW)" },
    { id: "vi-VN-HoaiMyNeural", label: "HoaiMy — Vietnamese Female", lang: "Vietnamese" },
  ];

  const previewVoice = useCallback((voiceName: string) => {
    if (!window.speechSynthesis) return;
    window.speechSynthesis.cancel();
    const utt = new SpeechSynthesisUtterance();
    const voice = voices.find((v) => v.name === voiceName);
    if (voice) {
      utt.voice = voice;
      const group = ASIAN_LANG_GROUPS.find((g) => voice.lang.startsWith(g.prefix));
      utt.text = group ? group.sample : "Hello! This is a voice preview.";
    } else {
      utt.text = "Hello! This is a voice preview.";
    }
    utt.rate = prefs.ttsRate;
    window.speechSynthesis.speak(utt);
  }, [voices, prefs.ttsRate]);

  // Wallpaper file upload
  const wallpaperFileRef = useRef<HTMLInputElement>(null);
  const [wallpaperUploading, setWallpaperUploading] = useState(false);

  const handleWallpaperFile = useCallback((file: File) => {
    if (!file) return;
    const isVideo = file.type.startsWith("video/");
    setWallpaperUploading(true);
    const reader = new FileReader();
    reader.onload = (e) => {
      const dataUrl = e.target?.result as string;
      updatePrefs({ chatWallpaper: dataUrl, chatWallpaperIsVideo: isVideo });
      showSaved();
      setWallpaperUploading(false);
    };
    reader.readAsDataURL(file);
  }, [updatePrefs]);

  const showSaved = () => {
    setSaved(true);
    setTimeout(() => setSaved(false), 1500);
  };

  return (
    <div className="flex flex-col h-full bg-background">
      {/* Header */}
      <div className="flex items-center gap-3 px-4 py-3 border-b border-border bg-card/80 backdrop-blur-sm flex-shrink-0">
        <Button
          variant="ghost"
          size="icon"
          className="h-8 w-8"
          onClick={() => setLocation("/")}
        >
          <ArrowLeft size={18} />
        </Button>
        <h1 className="text-base font-semibold">Settings</h1>
        {saved && (
          <motion.span
            initial={{ opacity: 0, scale: 0.8 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0 }}
            className="ml-auto flex items-center gap-1 text-xs text-primary"
          >
            <Check size={14} /> Saved
          </motion.span>
        )}
      </div>

      {/* Settings content */}
      <div className="flex-1 overflow-y-auto p-4 space-y-6 pb-28">
        {/* AI Name */}
        <section className="space-y-3">
          <div className="flex items-center gap-2">
            <Bot size={16} className="text-primary" />
            <h2 className="text-sm font-semibold">AI Assistant</h2>
          </div>
          <div className="space-y-2">
            <Label className="text-xs text-muted-foreground">
              Name your AI
            </Label>
            <Input
              value={prefs.aiName}
              onChange={(e) => {
                updatePrefs({ aiName: e.target.value });
                showSaved();
              }}
              placeholder="CineAssist"
              className="bg-secondary/50 border-border"
            />
          </div>
        </section>

        {/* User Name */}
        <section className="space-y-3 pt-4 border-t border-border">
          <div className="flex items-center gap-2">
            <User size={16} className="text-primary" />
            <h2 className="text-sm font-semibold">Your Profile</h2>
          </div>
          <div className="space-y-2">
            <Label className="text-xs text-muted-foreground">Your name</Label>
            <Input
              value={prefs.userName}
              onChange={(e) => {
                updatePrefs({ userName: e.target.value });
                showSaved();
              }}
              placeholder="Enter your name"
              className="bg-secondary/50 border-border"
            />
            <p className="text-[10px] text-muted-foreground">
              The AI will address you by this name in conversation.
            </p>
          </div>
        </section>

        {/* Voice Settings */}
        <section className="space-y-3 pt-4 border-t border-border">
          <div className="flex items-center gap-2">
            <Volume2 size={16} className="text-primary" />
            <h2 className="text-sm font-semibold">Voice</h2>
          </div>

          <div className="flex items-center justify-between">
            <Label className="text-xs text-muted-foreground">
              Voice responses
            </Label>
            <Switch
              checked={prefs.ttsEnabled}
              onCheckedChange={(checked) => {
                updatePrefs({ ttsEnabled: checked });
                showSaved();
              }}
            />
          </div>

          {prefs.ttsEnabled && (
            <>
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label className="text-xs text-muted-foreground">Preferred voice</Label>
                  {prefs.ttsVoiceName && prefs.ttsVoiceName !== "auto" && (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-6 text-[10px] text-primary px-2"
                      onClick={() => previewVoice(prefs.ttsVoiceName)}
                    >
                      ▶ Preview
                    </Button>
                  )}
                </div>
                <Select
                  value={prefs.ttsVoiceName || "auto"}
                  onValueChange={(v) => {
                    updatePrefs({ ttsVoiceName: v === "auto" ? "" : v });
                    showSaved();
                    if (v !== "auto") previewVoice(v);
                  }}
                >
                  <SelectTrigger className="bg-secondary/50 border-border">
                    <SelectValue placeholder="Auto (female preferred)" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="auto">Auto (female preferred)</SelectItem>
                    {/* English voices */}
                    {englishVoices.length > 0 && (
                      <>
                        <div className="px-2 py-1 text-[10px] text-muted-foreground font-semibold uppercase tracking-wider">English</div>
                        {englishVoices.map((v) => (
                          <SelectItem key={v.name} value={v.name}>{v.name}</SelectItem>
                        ))}
                      </>
                    )}
                    {/* Asian voices detected in browser */}
                    {asianVoiceGroups.map((group) => (
                      <>
                        <div key={group.prefix + "-header"} className="px-2 py-1 text-[10px] text-muted-foreground font-semibold uppercase tracking-wider">{group.label}</div>
                        {group.voices.map((v) => (
                          <SelectItem key={v.name} value={v.name}>{v.name}</SelectItem>
                        ))}
                      </>
                    ))}
                    {/* Fallback presets when browser has no Asian voices */}
                    {asianVoiceGroups.length === 0 && (
                      <>
                        <div className="px-2 py-1 text-[10px] text-muted-foreground font-semibold uppercase tracking-wider">Asian Voices (Preset Names)</div>
                        {ASIAN_PRESETS.map((v) => (
                          <SelectItem key={v.id} value={v.id}>
                            {v.label}
                          </SelectItem>
                        ))}
                      </>
                    )}
                  </SelectContent>
                </Select>
                <p className="text-[10px] text-muted-foreground">
                  Selecting a voice plays a preview. Available voices depend on your device and browser.
                </p>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label className="text-xs text-muted-foreground">
                    Speech rate
                  </Label>
                  <span className="text-xs font-mono text-muted-foreground">
                    {prefs.ttsRate.toFixed(1)}x
                  </span>
                </div>
                <Slider
                  min={0.5}
                  max={2.0}
                  step={0.1}
                  value={[prefs.ttsRate]}
                  onValueChange={([v]) => {
                    updatePrefs({ ttsRate: v });
                    showSaved();
                  }}
                />
              </div>
            </>
          )}
        </section>

        {/* Accent Color */}
        <section className="space-y-3 pt-4 border-t border-border">
          <div className="flex items-center gap-2">
            <Palette size={16} className="text-primary" />
            <h2 className="text-sm font-semibold">Accent Color</h2>
          </div>
          <div className="flex flex-wrap gap-3">
            {ACCENT_PRESETS.map((preset) => (
              <button
                key={preset.value}
                onClick={() => {
                  updatePrefs({ accentColor: preset.value });
                  showSaved();
                }}
                className={`w-10 h-10 rounded-xl border-2 transition-all ${
                  prefs.accentColor === preset.value
                    ? "border-white scale-110"
                    : "border-transparent hover:scale-105"
                }`}
                style={{ backgroundColor: preset.value }}
                title={preset.name}
              />
            ))}
          </div>
          <div className="flex items-center gap-2">
            <Label className="text-xs text-muted-foreground">Custom:</Label>
            <input
              type="color"
              value={prefs.accentColor}
              onChange={(e) => {
                updatePrefs({ accentColor: e.target.value });
                showSaved();
              }}
              className="w-8 h-8 rounded-lg border border-border cursor-pointer bg-transparent"
            />
            <span className="text-xs font-mono text-muted-foreground">
              {prefs.accentColor}
            </span>
          </div>
        </section>

        {/* Chat Wallpaper */}
        <section className="space-y-3 pt-4 border-t border-border">
          <div className="flex items-center gap-2">
            <Image size={16} className="text-primary" />
            <h2 className="text-sm font-semibold">Chat Wallpaper</h2>
          </div>
          <div className="space-y-2">
            <input
              ref={wallpaperFileRef}
              type="file"
              accept="image/*,video/*"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) handleWallpaperFile(file);
                e.target.value = "";
              }}
            />
            <div className="flex gap-2">
              <Button
                variant="outline"
                className="flex-1 gap-2 text-xs h-9"
                onClick={() => wallpaperFileRef.current?.click()}
                disabled={wallpaperUploading}
              >
                <Upload size={13} />
                {wallpaperUploading ? "Loading..." : "Upload Image"}
              </Button>
              <Button
                variant="outline"
                className="flex-1 gap-2 text-xs h-9"
                onClick={() => {
                  if (wallpaperFileRef.current) {
                    wallpaperFileRef.current.accept = "video/*";
                    wallpaperFileRef.current.click();
                    setTimeout(() => {
                      if (wallpaperFileRef.current) wallpaperFileRef.current.accept = "image/*,video/*";
                    }, 500);
                  }
                }}
              >
                <Video size={13} />
                Upload Video
              </Button>
            </div>
            <Input
              value={prefs.chatWallpaper?.startsWith("data:") ? "" : (prefs.chatWallpaper || "")}
              onChange={(e) => {
                updatePrefs({ chatWallpaper: e.target.value, chatWallpaperIsVideo: false });
                showSaved();
              }}
              placeholder="Or paste an image URL..."
              className="bg-secondary/50 border-border text-xs"
            />
            {prefs.chatWallpaper && (
              <div className="relative rounded-xl overflow-hidden border border-border">
                {prefs.chatWallpaperIsVideo ? (
                  <video
                    src={prefs.chatWallpaper}
                    className="w-full h-24 object-cover"
                    autoPlay muted loop playsInline
                  />
                ) : (
                  <img
                    src={prefs.chatWallpaper}
                    alt="Wallpaper preview"
                    className="w-full h-24 object-cover"
                    onError={(e) => { (e.target as HTMLImageElement).style.display = "none"; }}
                  />
                )}
                <div className="absolute top-2 left-2 bg-black/60 text-white text-[9px] px-1.5 py-0.5 rounded-full">
                  {prefs.chatWallpaperIsVideo ? "VIDEO" : "IMAGE"}
                </div>
                <Button
                  variant="destructive"
                  size="icon"
                  className="absolute top-2 right-2 h-6 w-6"
                  onClick={() => {
                    updatePrefs({ chatWallpaper: "", chatWallpaperIsVideo: false });
                    showSaved();
                  }}
                >
                  <Trash2 size={12} />
                </Button>
              </div>
            )}
            <p className="text-[10px] text-muted-foreground">
              Upload an image or video, or paste a URL. Videos loop silently.
            </p>
          </div>
        </section>

        {/* Default Camera Settings */}
        <section className="space-y-3 pt-4 border-t border-border">
          <div className="flex items-center gap-2">
            <Palette size={16} className="text-primary" />
            <h2 className="text-sm font-semibold">Default Camera Settings</h2>
          </div>

          <div className="space-y-2">
            <Label className="text-xs text-muted-foreground">
              Default sensor format
            </Label>
            <Select
              value={prefs.defaultSensor}
              onValueChange={(v) => {
                updatePrefs({ defaultSensor: v });
                showSaved();
              }}
            >
              <SelectTrigger className="bg-secondary/50 border-border">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {SENSOR_FORMATS.map((s) => (
                  <SelectItem key={s.name} value={s.name}>
                    {s.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2">
            <Label className="text-xs text-muted-foreground">
              Default focal length
            </Label>
            <Select
              value={String(prefs.defaultLens)}
              onValueChange={(v) => {
                updatePrefs({ defaultLens: Number(v) });
                showSaved();
              }}
            >
              <SelectTrigger className="bg-secondary/50 border-border">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {FOCAL_LENGTHS.map((fl) => (
                  <SelectItem key={fl} value={String(fl)}>
                    {fl}mm
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2">
            <Label className="text-xs text-muted-foreground">
              Default aspect ratio
            </Label>
            <Select
              value={prefs.defaultAspectRatio}
              onValueChange={(v) => {
                updatePrefs({ defaultAspectRatio: v });
                showSaved();
              }}
            >
              <SelectTrigger className="bg-secondary/50 border-border">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {ASPECT_RATIOS.map((ar) => (
                  <SelectItem key={ar.name} value={ar.name}>
                    {ar.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </section>

        {/* Danger Zone */}
        <section className="space-y-3 pt-4 border-t border-border">
          <h2 className="text-sm font-semibold text-destructive">
            Danger Zone
          </h2>
          <Button
            variant="outline"
            className="w-full border-destructive/30 text-destructive hover:bg-destructive/10"
            onClick={() => {
              if (confirm("Clear all chat history? This cannot be undone.")) {
                localStorage.removeItem("cineassist_chat_history");
                showSaved();
              }
            }}
          >
            <Trash2 size={14} className="mr-2" />
            Clear Chat History
          </Button>
          <Button
            variant="outline"
            className="w-full border-destructive/30 text-destructive hover:bg-destructive/10"
            onClick={() => {
              if (confirm("Reset all settings to defaults? This cannot be undone.")) {
                localStorage.removeItem("cineassist_preferences");
                window.location.reload();
              }
            }}
          >
            <Trash2 size={14} className="mr-2" />
            Reset All Settings
          </Button>
        </section>
      </div>
    </div>
  );
}