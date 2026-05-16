typescript
import { useState, useEffect, useRef, useCallback } from "react";
import AuthGate from "@/components/AuthGate";
import NoApiKeyPrompt from "@/components/NoApiKeyPrompt";
import { trpc } from "@/lib/trpc";
import { useLocation } from "wouter";
import { useTTS } from "@/hooks/useTTS";
import { useSTT } from "@/hooks/useSTT";
import { usePreferences } from "@/contexts/PreferencesContext";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Mic,
  Send,
  Volume2,
  VolumeX,
  Square,
  Sparkles,
  User,
  Loader2,
  BotMessageSquare,
  Settings,
  Info,
  Layers,
  BotMessageSquare as BotIcon,
  Camera,
  Sun,
  Gauge,
  MapPin,
  FolderOpen,
  Plus,
  Pencil,
  Trash2,
} from "lucide-react";
import { Streamdown } from "streamdown";
import { motion, AnimatePresence } from "framer-motion";

type Message = {
  role: "system" | "user" | "assistant";
  content: string;
};

type Conversation = {
  id: string;
  title?: string;
  messages: Message[];
  createdAt: number;
  updatedAt: number;
};

type ConversationsState = {
  conversations: Conversation[];
  activeConversationId: string;
};

const CONVERSATIONS_STORAGE_KEY = "cineassist_chat_conversations";
const LEGACY_CHAT_STORAGE_KEY = "cineassist_chat_history";

function createConversation(): Conversation {
  const now = Date.now();
  return {
    id: `conv_${now}_${Math.random().toString(36).slice(2, 8)}`,
    messages: [],
    createdAt: now,
    updatedAt: now,
  };
}

function loadConversationsState(): ConversationsState {
  try {
    const stored = localStorage.getItem(CONVERSATIONS_STORAGE_KEY);
    if (stored) {
      const parsed = JSON.parse(stored) as ConversationsState;
      if (
        parsed &&
        Array.isArray(parsed.conversations) &&
        typeof parsed.activeConversationId === "string"
      ) {
        const hasActive = parsed.conversations.some(
          (c) => c.id === parsed.activeConversationId
        );
        if (hasActive && parsed.conversations.length > 0) return parsed;
      }
    }
  } catch {}

  // One-time migration from single-chat history.
  try {
    const legacy = localStorage.getItem(LEGACY_CHAT_STORAGE_KEY);
    const legacyMessages = legacy ? (JSON.parse(legacy) as Message[]) : [];
    const initial = createConversation();
    initial.messages = Array.isArray(legacyMessages) ? legacyMessages : [];
    return {
      conversations: [initial],
      activeConversationId: initial.id,
    };
  } catch {}

  const initial = createConversation();
  return {
    conversations: [initial],
    activeConversationId: initial.id,
  };
}

function saveConversationsState(state: ConversationsState) {
  try {
    const toSave: ConversationsState = {
      ...state,
      conversations: state.conversations.map((conversation) => ({
        ...conversation,
        messages: conversation.messages.slice(-100),
      })),
    };
    localStorage.setItem(CONVERSATIONS_STORAGE_KEY, JSON.stringify(toSave));
  } catch {}
}

const SUGGESTED_PROMPTS = [
  "Help me brainstorm ideas",
  "Explain three-point lighting",
  "When's golden hour today?",
  "Show me 85mm on Full Frame",
  "Write a professional email",
  "What's the best lens for portraits?",
];

function ChatInner() {
  const [conversationState, setConversationState] =
    useState<ConversationsState>(loadConversationsState);
  const [input, setInput] = useState("");
  const [, setLocation] = useLocation();
  const scrollRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const { speak, stop: stopTTS, isSpeaking, isMuted, toggleMute } = useTTS();
  const {
    isListening,
    transcript,
    startListening,
    stopListening,
    isSupported: sttSupported,
  } = useSTT();
  const { prefs, updatePrefs } = usePreferences();

  const chatMutation = trpc.ai.chat.useMutation();
  const activeConversation =
    conversationState.conversations.find(
      (conversation) => conversation.id === conversationState.activeConversationId
    ) || conversationState.conversations[0];
  const messages = activeConversation?.messages || [];

  const aiName = prefs.aiName || "CineAssist";

  // Save conversations whenever state changes
  useEffect(() => {
    saveConversationsState(conversationState);
  }, [conversationState]);

  // Handle STT transcript — auto-send when listening stops
  useEffect(() => {
    if (transcript && !isListening) {
      setInput(transcript);
      if (transcript.trim()) {
        handleSend(transcript.trim());
      }
    }
  }, [transcript, isListening]);

  const scrollToBottom = useCallback(() => {
    if (scrollRef.current) {
      requestAnimationFrame(() => {
        scrollRef.current?.scrollTo({
          top: scrollRef.current.scrollHeight,
          behavior: "smooth",
        });
      });
    }
  }, []);

  useEffect(() => {
    scrollToBottom();
  }, [messages, chatMutation.isPending, scrollToBottom]);

  const executeCommands = useCallback(
    (commands: Array<{ action: string; params: Record<string, any> }>) => {
      for (const cmd of commands) {
        switch (cmd.action) {
          case "setLens":
            updatePrefs({ defaultLens: cmd.params.focalLength });
            break;
          case "setSensor":
            updatePrefs({ defaultSensor: cmd.params.sensor });
            break;
          case "setAspectRatio":
            updatePrefs({ defaultAspectRatio: cmd.params.ratio });
            break;
          case "navigateTo":
            setTimeout(() => {
              const page = cmd.params.page;
              if (page === "chat") setLocation("/");
              else setLocation(`/${page}`);
            }, 500);
            break;
          case "takeScreenshot":
            window.dispatchEvent(new CustomEvent("cineassist:screenshot"));
            break;
          case "getColorTemp":
            setTimeout(() => setLocation("/light-meter"), 500);
            break;
          case "getSunInfo":
            setTimeout(() => setLocation("/sun-tracker"), 500);
            break;
        }
      }
    },
    [setLocation, updatePrefs]
  );

  const handleSend = useCallback(
    (content?: string) => {
      const text = (content || input).trim();
      if (!text || chatMutation.isPending) return;

      const userMsg: Message = { role: "user", content: text };
      const newMessages = [...messages, userMsg];
      setConversationState((prev) => ({
        ...prev,
        conversations: prev.conversations.map((conversation) =>
          conversation.id === prev.activeConversationId
            ? {
                ...conversation,
                messages: newMessages,
                updatedAt: Date.now(),
              }
            : conversation
        ),
      }));
      setInput("");

      // Build messages with user/AI name context
      const contextMessages = [...newMessages];
      if (prefs.userName) {
        contextMessages.unshift({
          role: "system" as const,
          content: `The user's name is "${prefs.userName}". Address them by name occasionally.`,
        });
      }

      chatMutation.mutate(
        { messages: contextMessages },
        {
          onSuccess: (data) => {
            const assistantMsg: Message = {
              role: "assistant",
              content: data.content,
            };
            setConversationState((prev) => ({
              ...prev,
              conversations: prev.conversations.map((conversation) =>
                conversation.id === prev.activeConversationId
                  ? {
                      ...conversation,
                      messages: [...conversation.messages, assistantMsg],
                      updatedAt: Date.now(),
                    }
                  : conversation
              ),
            }));

            // Speak the response if TTS is enabled
            if (data.content) {
              speak(data.content);
            }

            // Execute any commands
            if (data.commands && data.commands.length > 0) {
              executeCommands(data.commands);
            }
          },
          onError: (error) => {
            let content = `Something went wrong. Please try again in a moment.`;
            const msg = (error.message ?? "").toLowerCase();
            if (error.data?.code === "UNAUTHORIZED" || msg.includes("unauthorized") || msg.includes("not authenticated")) {
              content = "You need to be signed in to use AI Chat. Please log in with your Manus account and try again.";
            } else if (msg.includes("quota") || msg.includes("rate limit") || msg.includes("429")) {
              content = "The AI service is temporarily over capacity. This usually resolves in a few seconds — please try again shortly.";
            } else if (msg.includes("network") || msg.includes("fetch") || msg.includes("connect")) {
              content = "Unable to reach the AI service. Please check your internet connection and try again.";
            } else if (msg.includes("timeout")) {
              content = "The request took too long to complete. Please try again — shorter messages tend to respond faster.";
            } else if (error.message) {
              content = `Something went wrong: ${error.message}. Please try again.`;
            }
            const errorMsg: Message = { role: "assistant", content };
            setConversationState((prev) => ({
              ...prev,
              conversations: prev.conversations.map((conversation) =>
                conversation.id === prev.activeConversationId
                  ? {
                      ...conversation,
                      messages: [...conversation.messages, errorMsg],
                      updatedAt: Date.now(),
                    }
                  : conversation
              ),
            }));
          },
        }
      );
    },
    [input, messages, chatMutation, speak, executeCommands, prefs.userName]
  );

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const displayMessages = messages.filter((m) => m.role !== "system");

  const getConversationLabel = (conversation: Conversation, index: number) =>
    conversation.title?.trim() || `Untitled ${index + 1}`;

  const createNewConversation = () => {
    const nextConversation = createConversation();
    setConversationState((prev) => ({
      conversations: [nextConversation, ...prev.conversations],
      activeConversationId: nextConversation.id,
    }));
    setInput("");
    stopTTS();
  };

  const renameConversation = (conversationId: string) => {
    const target = conversationState.conversations.find((c) => c.id === conversationId);
    if (!target) return;
    const nextTitle = window.prompt(
      "Name this conversation (leave blank to remove the name):",
      target.title || ""
    );
    if (nextTitle === null) return;
    setConversationState((prev) => ({
      ...prev,
      conversations: prev.conversations.map((conversation) =>
        conversation.id === conversationId
          ? {
              ...conversation,
              title: nextTitle.trim() || undefined,
              updatedAt: Date.now(),
            }
          : conversation
      ),
    }));
  };

  const deleteConversation = (conversationId: string) => {
    const target = conversationState.conversations.find((c) => c.id === conversationId);
    if (!target) return;
    const label =
      target.title?.trim() || "this untitled conversation";
    if (!window.confirm(`Delete ${label}? This cannot be undone.`)) return;
    setConversationState((prev) => {
      const remaining = prev.conversations.filter((c) => c.id !== conversationId);
      if (remaining.length > 0) {
        const nextActiveId =
          prev.activeConversationId === conversationId
            ? remaining[0].id
            : prev.activeConversationId;
        return {
          conversations: remaining,
          activeConversationId: nextActiveId,
        };
      }
      const fallback = createConversation();
      return {
        conversations: [fallback],
        activeConversationId: fallback.id,
      };
    });
    stopTTS();
  };

  const clearHistory = () => {
    setConversationState((prev) => ({
      ...prev,
      conversations: prev.conversations.map((conversation) =>
        conversation.id === prev.activeConversationId
          ? { ...conversation, messages: [], updatedAt: Date.now() }
          : conversation
      ),
    }));
    stopTTS();
  };

  const [featuresOpen, setFeaturesOpen] = useState(false);

  // Chat wallpaper style (image uses CSS background, video uses a positioned <video> element)
  const wallpaperStyle = prefs.chatWallpaper && !prefs.chatWallpaperIsVideo
    ? {
        backgroundImage: `url(${prefs.chatWallpaper})`,
        backgroundSize: "cover",
        backgroundPosition: "center",
      }
    : {};

  return (
    <div className="flex flex-col h-full bg-background">
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-border bg-card/80 backdrop-blur-sm flex-shrink-0">
        <div className="flex items-center gap-2">
          <BotMessageSquare size={20} className="text-primary" />
          <h1 className="text-base font-semibold">{aiName}</h1>
        </div>
        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="sm"
            className="h-8 text-xs"
            onClick={createNewConversation}
            title="Start a new conversation"
          >
            <Plus size={14} className="mr-1" />
            New Chat
          </Button>
          {/* TTS toggle — always visible */}
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8"
            onClick={toggleMute}
            title={isMuted ? "Enable voice responses" : "Disable voice responses"}
          >
            {isMuted ? (
              <VolumeX size={16} className="text-muted-foreground" />
            ) : (
              <Volume2 size={16} className="text-primary" />
            )}
          </Button>
          {isSpeaking && (
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8"
              onClick={stopTTS}
              title="Stop speaking"
            >
              <Square size={14} className="text-destructive" />
            </Button>
          )}
          {messages.length > 0 && (
            <Button
              variant="ghost"
              size="sm"
              className="h-8 text-xs text-muted-foreground"
              onClick={clearHistory}
            >
              Clear
            </Button>
          )}
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8"
            onClick={() => setFeaturesOpen(true)}
            title="Features & What's New"
          >
            <Info size={16} className="text-muted-foreground" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8"
            onClick={() => setLocation("/settings")}
            title="Settings"
          >
            <Settings size={16} className="text-muted-foreground" />
          </Button>
        </div>
      </div>
      <div className="border-b border-border bg-card/50 px-2 py-2 overflow-x-auto">
        <div className="flex items-center gap-2 min-w-max">
          {conversationState.conversations.map((conversation, index) => {
            const isActive =
              conversation.id === conversationState.activeConversationId;
            return (
              <div
                key={conversation.id}
                className={`flex items-center gap-1 rounded-lg border px-2 py-1 ${
                  isActive
                    ? "border-primary bg-primary/10"
                    : "border-border bg-background/70"
                }`}
              >
                <button
                  type="button"
                  onClick={() =>
                    setConversationState((prev) => ({
                      ...prev,
                      activeConversationId: conversation.id,
                    }))
                  }
                  className={`text-xs max-w-[160px] truncate ${
                    isActive ? "text-primary font-medium" : "text-foreground"
                  }`}
                  title={getConversationLabel(conversation, index)}
                >
                  {getConversationLabel(conversation, index)}
                </button>
                <button
                  type="button"
                  onClick={() => renameConversation(conversation.id)}
                  className="p-1 rounded hover:bg-accent text-muted-foreground hover:text-foreground"
                  title="Rename conversation"
                >
                  <Pencil size={12} />
                </button>
                <button
                  type="button"
                  onClick={() => deleteConversation(conversation.id)}
                  className="p-1 rounded hover:bg-destructive/10 text-muted-foreground hover:text-destructive"
                  title="Delete conversation"
                >
                  <Trash2 size={12} />
                </button>
              </div>
            );
          })}
        </div>
      </div>

      {/* Features & Updates modal */}
      <Dialog open={featuresOpen} onOpenChange={setFeaturesOpen}>
        <DialogContent className="max-w-sm w-full max-h-[85dvh] flex flex-col p-0 gap-0">
          <DialogHeader className="px-4 py-3 border-b border-border flex-shrink-0">
            <DialogTitle className="flex items-center gap-2 text-sm font-semibold">
              <Sparkles size={16} className="text-primary" />
              Features &amp; What's New
            </DialogTitle>
          </DialogHeader>
          <div className="flex-1 overflow-y-auto p-4 space-y-6">
            {/* Features */}
            <section className="space-y-3">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">All Features</p>
              {[
                { icon: BotIcon, title: "AI Chat", badge: "Requires Login", badgeColor: "bg-primary/20 text-primary", desc: "Conversational AI with voice input/output and filmmaker commands." },
                { icon: Camera, title: "Viewfinder", badge: "Free", badgeColor: "bg-green-500/20 text-green-400", desc: "Simulate any cinema lens & sensor with real-time composition overlays." },
                { icon: Gauge, title: "Light Meter", badge: "Free", badgeColor: "bg-green-500/20 text-green-400", desc: "EV, histogram, color temperature, and False Color overlay." },
                { icon: Sun, title: "Sun Tracker", badge: "Free", badgeColor: "bg-green-500/20 text-green-400", desc: "Golden hour, blue hour, and solar position for your GPS location." },
                { icon: MapPin, title: "Location Scout", badge: "AI requires Login", badgeColor: "bg-amber-500/20 text-amber-400", desc: "AI vision analysis with shot suggestions and reference images." },
                { icon: FolderOpen, title: "Location Projects", badge: "Free", badgeColor: "bg-green-500/20 text-green-400", desc: "Save scouted locations with map pins. Stored on-device." },
              ].map((f) => (
                <div key={f.title} className="flex items-start gap-3 bg-card border border-border rounded-xl p-3">
                  <div className="w-8 h-8 rounded-xl bg-primary/10 flex items-center justify-center flex-shrink-0">
                    <f.icon size={15} className="text-primary" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-0.5">
                      <span className="text-xs font-semibold">{f.title}</span>
                      <span className={`text-[9px] font-medium px-1.5 py-0.5 rounded-full ${f.badgeColor}`}>{f.badge}</span>
                    </div>
                    <p className="text-[11px] text-muted-foreground leading-relaxed">{f.desc}</p>
                  </div>
                </div>
              ))}
            </section>

            {/* Changelog */}
            <section className="space-y-3">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                <Layers size={11} /> What's New
              </p>
              {[
                { version: "v11", date: "Apr 2026", title: "Voice & Features UX", items: ["Expanded Asian female voices (Thai, Japanese, Korean, Chinese, Vietnamese) with live browser detection", "Voice preview button in Settings", "Features & Updates moved to Chat header (this modal)"] },
                { version: "v10", date: "Apr 2026", title: "Feature Batch", items: ["Composition guides: Golden Ratio, Phi Grid, Diagonal, Triangle, Center Cross", "False Color overlay on Light Meter", "Large push-to-talk button in Chat", "Chat background: image or video upload", "3D Location Scan page (WebXR + multi-photo)"] },
                { version: "v9", date: "Mar 2026", title: "Sign-Up Gate", items: ["AI features prompt unauthenticated users to sign up", "Camera tools remain freely accessible"] },
                { version: "v8", date: "Mar 2026", title: "Location Projects", items: ["Save Scout analyses as location projects", "Projects page with List, Map, and Detail views"] },
                { version: "v7", date: "Mar 2026", title: "Initial Release", items: ["AI Chat, Viewfinder, Light Meter, Sun Tracker, Location Scout"] },
              ].map((entry) => (
                <div key={entry.version} className="bg-card border border-border rounded-xl p-3 space-y-1.5">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className="text-[9px] font-mono font-bold bg-primary/20 text-primary px-1.5 py-0.5 rounded-full">{entry.version}</span>
                      <span className="text-xs font-semibold">{entry.title}</span>
                    </div>
                    <span className="text-[10px] text-muted-foreground">{entry.date}</span>
                  </div>
                  <ul className="space-y-0.5">
                    {entry.items.map((item) => (
                      <li key={item} className="flex items-start gap-1.5 text-[11px] text-foreground/75">
                        <span className="text-primary mt-0.5 flex-shrink-0">+</span>
                        {item}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </section>
          </div>
        </DialogContent>
      </Dialog>

      {/* Messages area */}
      <div
        ref={scrollRef}
        className="flex-1 overflow-y-auto relative"
        style={wallpaperStyle}
      >
        {/* Video wallpaper */}
        {prefs.chatWallpaper && prefs.chatWallpaperIsVideo && (
          <video
            src={prefs.chatWallpaper}
            autoPlay muted loop playsInline
            className="absolute inset-0 w-full h-full object-cover pointer-events-none"
            style={{ zIndex: 0 }}
          />
        )}
        {displayMessages.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-6 px-4">
            <div className="flex flex-col items-center gap-3">
              <div className="w-16 h-16 rounded-2xl bg-primary/10 flex items-center justify-center">
                <BotMessageSquare size={32} className="text-primary" />
              </div>
              <h2 className="text-lg font-semibold">{aiName}</h2>
              <p className="text-sm text-muted-foreground text-center max-w-[280px]">
                Your AI assistant for anything — plus built-in filmmaker tools.
                Ask questions, brainstorm, or use voice commands.
              </p>
            </div>
            <div className="flex flex-wrap justify-center gap-2 max-w-sm">
              {SUGGESTED_PROMPTS.map((prompt, i) => (
                <button
                  key={i}
                  onClick={() => handleSend(prompt)}
                  disabled={chatMutation.isPending}
                  className="rounded-full border border-border bg-card px-3 py-1.5 text-xs transition-colors hover:bg-accent disabled:opacity-50"
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-3 p-4 pb-2">
            <AnimatePresence initial={false}>
              {displayMessages.map((msg, i) => (
                <motion.div
                  key={i}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.2 }}
                  className={`flex gap-2.5 ${
                    msg.role === "user" ? "justify-end" : "justify-start"
                  }`}
                >
                  {msg.role === "assistant" && (
                    <div className="size-7 shrink-0 mt-1 rounded-full bg-primary/10 flex items-center justify-center">
                      <Sparkles size={14} className="text-primary" />
                    </div>
                  )}
                  <div
                    className={`max-w-[82%] rounded-2xl px-3.5 py-2.5 ${
                      msg.role === "user"
                        ? "bg-primary text-primary-foreground"
                        : "bg-card border border-border"
                    }`}
                  >
                    {msg.role === "assistant" ? (
                      <div className="prose prose-sm prose-invert max-w-none text-sm">
                        <Streamdown>{msg.content}</Streamdown>
                      </div>
                    ) : (
                      <p className="text-sm whitespace-pre-wrap">
                        {msg.content}
                      </p>
                    )}
                  </div>
                  {msg.role === "user" && (
                    <div className="size-7 shrink-0 mt-1 rounded-full bg-secondary flex items-center justify-center">
                      <User size={14} className="text-secondary-foreground" />
                    </div>
                  )}
                </motion.div>
              ))}
            </AnimatePresence>

            {chatMutation.isPending && (
              <motion.div
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                className="flex items-start gap-2.5"
              >
                <div className="size-7 shrink-0 mt-1 rounded-full bg-primary/10 flex items-center justify-center">
                  <Sparkles size={14} className="text-primary" />
                </div>
                <div className="rounded-2xl bg-card border border-border px-4 py-3">
                  <div className="flex gap-1">
                    <span
                      className="w-1.5 h-1.5 rounded-full bg-muted-foreground animate-bounce"
                      style={{ animationDelay: "0ms" }}
                    />
                    <span
                      className="w-1.5 h-1.5 rounded-full bg-muted-foreground animate-bounce"
                      style={{ animationDelay: "150ms" }}
                    />
                    <span
                      className="w-1.5 h-1.5 rounded-full bg-muted-foreground animate-bounce"
                      style={{ animationDelay: "300ms" }}
                    />
                  </div>
                </div>
              </motion.div>
            )}
          </div>
        )}
      </div>

      {/* Input Area */}
      <div className="border-t border-border bg-card/80 backdrop-blur-sm p-3 flex-shrink-0">
        {/* Push-to-talk listening indicator */}
        {isListening && (
          <div className="flex items-center gap-2 mb-2 px-2">
            <span className="w-2 h-2 rounded-full bg-red-500 animate-pulse" />
            <span className="text-xs text-muted-foreground">
              {transcript ? `"${transcript}"` : "Listening — release to send"}
            </span>
          </div>
        )}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleSend();
          }}
          className="flex items-end gap-2"
        >
          <Textarea
            ref={textareaRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Ask me anything..."
            className="flex-1 max-h-24 resize-none min-h-10 bg-secondary/50 border-0 rounded-xl text-sm py-2.5"
            rows={1}
          />
          <Button
            type="submit"
            size="icon"
            disabled={!input.trim() || chatMutation.isPending}
            className="shrink-0 h-10 w-10 rounded-xl"
          >
            {chatMutation.isPending ? (
              <Loader2 size={16} className="animate-spin" />
            ) : (
              <Send size={16} />
            )}
          </Button>
        </form>

        {/* Large push-to-talk button */}
        {sttSupported && (
          <div className="mt-2 flex justify-center">
            <button
              type="button"
              onPointerDown={(e) => { e.preventDefault(); startListening(); }}
              onPointerUp={(e) => { e.preventDefault(); stopListening(); }}
              onPointerLeave={() => { if (isListening) stopListening(); }}
              className={`relative flex items-center justify-center gap-2 rounded-2xl font-semibold text-sm select-none transition-all duration-150 ${
                isListening
                  ? "bg-red-500 text-white shadow-lg shadow-red-500/40 scale-105 px-6 py-3 w-full"
                  : "bg-secondary text-secondary-foreground hover:bg-primary/10 hover:text-primary px-6 py-3 w-full"
              }`}
            >
              {isListening ? (
                <>
                  <span className="w-2.5 h-2.5 rounded-full bg-white animate-pulse" />
                  <span>Recording — release to send</span>
                </>
              ) : (
                <>
                  <Mic size={16} />
                  <span>Hold to Talk</span>
                </>
              )}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

function ChatWithKeyCheck() {
  const { prefs } = usePreferences();
  if (!prefs.openAiApiKey) {
    return <NoApiKeyPrompt featureName="AI Chat" />;
  }
  return <ChatInner />;
}

export default function Chat() {
  return (
    <AuthGate featureName="AI Chat">
      <ChatWithKeyCheck />
    </AuthGate>
  );
}
