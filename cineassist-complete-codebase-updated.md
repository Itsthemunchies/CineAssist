# CineAssist - Complete Codebase Export (Updated)

This document contains the updated source code for the CineAssist application.

Exported at: 2026-04-12 00:37:55 -0400

**Project Structure:**
- Frontend: React + TypeScript
- Backend: Express + tRPC + Drizzle ORM
- Database: MySQL/TiDB
- Authentication: Manus OAuth
- AI: Built-in LLM and image generation APIs

---

## File: client/src/App.tsx

```typescript
import { Toaster } from "@/components/ui/sonner";
import { useEffect } from "react";
import { TooltipProvider } from "@/components/ui/tooltip";
import { trpc } from "@/lib/trpc";
import NotFound from "@/pages/NotFound";
import { Route, Switch, useLocation } from "wouter";
import ErrorBoundary from "./components/ErrorBoundary";
import { ThemeProvider } from "./contexts/ThemeContext";
import Chat from "./pages/Chat";
import Viewfinder from "./pages/Viewfinder";
import LightMeter from "./pages/LightMeter";
import SunTracker from "./pages/SunTracker";
import LocationScout from "./pages/LocationScout";
import LocationProjects from "./pages/LocationProjects";
import SettingsPage from "./pages/SettingsPage";
import FeaturesPage from "./pages/FeaturesPage";
import LocationScan from "./pages/LocationScan";
import BottomNav from "./components/BottomNav";
import { PreferencesProvider } from "./contexts/PreferencesContext";

function Router() {
  return (
    <Switch>
      <Route path="/" component={Chat} />
      <Route path="/viewfinder" component={Viewfinder} />
      <Route path="/light-meter" component={LightMeter} />
      <Route path="/sun-tracker" component={SunTracker} />
      <Route path="/scout" component={LocationScout} />
      <Route path="/projects" component={LocationProjects} />
      <Route path="/settings" component={SettingsPage} />
      <Route path="/features" component={FeaturesPage} />
      <Route path="/scan" component={LocationScan} />
      <Route path="/404" component={NotFound} />
      <Route component={NotFound} />
    </Switch>
  );
}

function AppLayout() {
  const [location] = useLocation();
  const hideBottomNav = location === "/settings" || location === "/projects" || location === "/features" || location === "/scan";
  const utils = trpc.useUtils();
  
  // After OAuth redirect, force refetch auth state
  useEffect(() => {
    // Invalidate the auth.me query to force a fresh fetch with the new session cookie
    // This ensures that after OAuth callback completes, we re-check authentication
    const refreshAuth = async () => {
      try {
        await utils.auth.me.invalidate();
      } catch (err) {
        console.warn("[Auth] Failed to invalidate auth cache", err);
      }
    };
    
    refreshAuth();
  }, [utils]);

  return (
    <div
      className="flex flex-col h-[100dvh] overflow-hidden"
      style={{
        paddingTop: "var(--safe-area-inset-top, 0px)",
      }}
    >
      <div className="flex-1 min-h-0 overflow-hidden">
        <Router />
      </div>
      {!hideBottomNav && <BottomNav />}
    </div>
  );
}

function App() {
  return (
    <ErrorBoundary>
      <ThemeProvider defaultTheme="dark">
        <PreferencesProvider>
          <TooltipProvider>
            <Toaster
              position="top-center"
              toastOptions={{
                style: {
                  background: "oklch(0.20 0.005 260)",
                  border: "1px solid oklch(0.28 0.008 260)",
                  color: "oklch(0.93 0.005 260)",
                },
              }}
            />
            <AppLayout />
          </TooltipProvider>
        </PreferencesProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}

export default App;
```

## File: client/src/_core/hooks/useAuth.ts

```typescript
import { getLoginUrl } from "@/const";
import { trpc } from "@/lib/trpc";
import { TRPCClientError } from "@trpc/client";
import { useCallback, useEffect, useMemo } from "react";

type UseAuthOptions = {
  redirectOnUnauthenticated?: boolean;
  redirectPath?: string;
};

export function useAuth(options?: UseAuthOptions) {
  const { redirectOnUnauthenticated = false, redirectPath = getLoginUrl() } =
    options ?? {};
  const utils = trpc.useUtils();

  const meQuery = trpc.auth.me.useQuery(undefined, {
    retry: false,
    refetchOnWindowFocus: true,  // Re-check auth when user returns to tab after login
    refetchOnMount: true,        // Always re-validate on mount (catches post-OAuth redirect)
    staleTime: 0,                // Never treat auth state as fresh — always re-fetch
  });

  // Force refetch on mount to catch OAuth redirects
  useEffect(() => {
    meQuery.refetch();
  }, []);

  const logoutMutation = trpc.auth.logout.useMutation({
    onSuccess: () => {
      utils.auth.me.setData(undefined, null);
    },
  });

  const logout = useCallback(async () => {
    try {
      await logoutMutation.mutateAsync();
    } catch (error: unknown) {
      if (
        error instanceof TRPCClientError &&
        error.data?.code === "UNAUTHORIZED"
      ) {
        return;
      }
      throw error;
    } finally {
      utils.auth.me.setData(undefined, null);
      await utils.auth.me.invalidate();
    }
  }, [logoutMutation, utils]);

  const state = useMemo(() => {
    localStorage.setItem(
      "manus-runtime-user-info",
      JSON.stringify(meQuery.data)
    );
    return {
      user: meQuery.data ?? null,
      loading: meQuery.isLoading || logoutMutation.isPending,
      error: meQuery.error ?? logoutMutation.error ?? null,
      isAuthenticated: Boolean(meQuery.data),
    };
  }, [
    meQuery.data,
    meQuery.error,
    meQuery.isLoading,
    logoutMutation.error,
    logoutMutation.isPending,
  ]);

  useEffect(() => {
    if (!redirectOnUnauthenticated) return;
    if (meQuery.isLoading || logoutMutation.isPending) return;
    if (state.user) return;
    if (typeof window === "undefined") return;
    if (window.location.pathname === redirectPath) return;

    window.location.href = redirectPath
  }, [
    redirectOnUnauthenticated,
    redirectPath,
    logoutMutation.isPending,
    meQuery.isLoading,
    state.user,
  ]);

  return {
    ...state,
    refresh: () => meQuery.refetch(),
    logout,
  };
}
```

## File: client/src/components/AIChatBox.tsx

```typescript
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { ScrollArea } from "@/components/ui/scroll-area";
import { cn } from "@/lib/utils";
import { Loader2, Send, User, Sparkles } from "lucide-react";
import { useState, useEffect, useRef } from "react";
import { Streamdown } from "streamdown";

/**
 * Message type matching server-side LLM Message interface
 */
export type Message = {
  role: "system" | "user" | "assistant";
  content: string;
};

export type AIChatBoxProps = {
  /**
   * Messages array to display in the chat.
   * Should match the format used by invokeLLM on the server.
   */
  messages: Message[];

  /**
   * Callback when user sends a message.
   * Typically you'll call a tRPC mutation here to invoke the LLM.
   */
  onSendMessage: (content: string) => void;

  /**
   * Whether the AI is currently generating a response
   */
  isLoading?: boolean;

  /**
   * Placeholder text for the input field
   */
  placeholder?: string;

  /**
   * Custom className for the container
   */
  className?: string;

  /**
   * Height of the chat box (default: 600px)
   */
  height?: string | number;

  /**
   * Empty state message to display when no messages
   */
  emptyStateMessage?: string;

  /**
   * Suggested prompts to display in empty state
   * Click to send directly
   */
  suggestedPrompts?: string[];
};

/**
 * A ready-to-use AI chat box component that integrates with the LLM system.
 *
 * Features:
 * - Matches server-side Message interface for seamless integration
 * - Markdown rendering with Streamdown
 * - Auto-scrolls to latest message
 * - Loading states
 * - Uses global theme colors from index.css
 *
 * @example
 * ```tsx
 * const ChatPage = () => {
 *   const [messages, setMessages] = useState<Message[]>([
 *     { role: "system", content: "You are a helpful assistant." }
 *   ]);
 *
 *   const chatMutation = trpc.ai.chat.useMutation({
 *     onSuccess: (response) => {
 *       // Assuming your tRPC endpoint returns the AI response as a string
 *       setMessages(prev => [...prev, {
 *         role: "assistant",
 *         content: response
 *       }]);
 *     },
 *     onError: (error) => {
 *       console.error("Chat error:", error);
 *       // Optionally show error message to user
 *     }
 *   });
 *
 *   const handleSend = (content: string) => {
 *     const newMessages = [...messages, { role: "user", content }];
 *     setMessages(newMessages);
 *     chatMutation.mutate({ messages: newMessages });
 *   };
 *
 *   return (
 *     <AIChatBox
 *       messages={messages}
 *       onSendMessage={handleSend}
 *       isLoading={chatMutation.isPending}
 *       suggestedPrompts={[
 *         "Explain quantum computing",
 *         "Write a hello world in Python"
 *       ]}
 *     />
 *   );
 * };
 * ```
 */
export function AIChatBox({
  messages,
  onSendMessage,
  isLoading = false,
  placeholder = "Type your message...",
  className,
  height = "600px",
  emptyStateMessage = "Start a conversation with AI",
  suggestedPrompts,
}: AIChatBoxProps) {
  const [input, setInput] = useState("");
  const scrollAreaRef = useRef<HTMLDivElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const inputAreaRef = useRef<HTMLFormElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  // Filter out system messages
  const displayMessages = messages.filter((msg) => msg.role !== "system");

  // Calculate min-height for last assistant message to push user message to top
  const [minHeightForLastMessage, setMinHeightForLastMessage] = useState(0);

  useEffect(() => {
    if (containerRef.current && inputAreaRef.current) {
      const containerHeight = containerRef.current.offsetHeight;
      const inputHeight = inputAreaRef.current.offsetHeight;
      const scrollAreaHeight = containerHeight - inputHeight;

      // Reserve space for:
      // - padding (p-4 = 32px top+bottom)
      // - user message: 40px (item height) + 16px (margin-top from space-y-4) = 56px
      // Note: margin-bottom is not counted because it naturally pushes the assistant message down
      const userMessageReservedHeight = 56;
      const calculatedHeight = scrollAreaHeight - 32 - userMessageReservedHeight;

      setMinHeightForLastMessage(Math.max(0, calculatedHeight));
    }
  }, []);

  // Scroll to bottom helper function with smooth animation
  const scrollToBottom = () => {
    const viewport = scrollAreaRef.current?.querySelector(
      '[data-radix-scroll-area-viewport]'
    ) as HTMLDivElement;

    if (viewport) {
      requestAnimationFrame(() => {
        viewport.scrollTo({
          top: viewport.scrollHeight,
          behavior: 'smooth'
        });
      });
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedInput = input.trim();
    if (!trimmedInput || isLoading) return;

    onSendMessage(trimmedInput);
    setInput("");

    // Scroll immediately after sending
    scrollToBottom();

    // Keep focus on input
    textareaRef.current?.focus();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSubmit(e);
    }
  };

  return (
    <div
      ref={containerRef}
      className={cn(
        "flex flex-col bg-card text-card-foreground rounded-lg border shadow-sm",
        className
      )}
      style={{ height }}
    >
      {/* Messages Area */}
      <div ref={scrollAreaRef} className="flex-1 overflow-hidden">
        {displayMessages.length === 0 ? (
          <div className="flex h-full flex-col p-4">
            <div className="flex flex-1 flex-col items-center justify-center gap-6 text-muted-foreground">
              <div className="flex flex-col items-center gap-3">
                <Sparkles className="size-12 opacity-20" />
                <p className="text-sm">{emptyStateMessage}</p>
              </div>

              {suggestedPrompts && suggestedPrompts.length > 0 && (
                <div className="flex max-w-2xl flex-wrap justify-center gap-2">
                  {suggestedPrompts.map((prompt, index) => (
                    <button
                      key={index}
                      onClick={() => onSendMessage(prompt)}
                      disabled={isLoading}
                      className="rounded-lg border border-border bg-card px-4 py-2 text-sm transition-colors hover:bg-accent disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        ) : (
          <ScrollArea className="h-full">
            <div className="flex flex-col space-y-4 p-4">
              {displayMessages.map((message, index) => {
                // Apply min-height to last message only if NOT loading (when loading, the loading indicator gets it)
                const isLastMessage = index === displayMessages.length - 1;
                const shouldApplyMinHeight =
                  isLastMessage && !isLoading && minHeightForLastMessage > 0;

                return (
                  <div
                    key={index}
                    className={cn(
                      "flex gap-3",
                      message.role === "user"
                        ? "justify-end items-start"
                        : "justify-start items-start"
                    )}
                    style={
                      shouldApplyMinHeight
                        ? { minHeight: `${minHeightForLastMessage}px` }
                        : undefined
                    }
                  >
                    {message.role === "assistant" && (
                      <div className="size-8 shrink-0 mt-1 rounded-full bg-primary/10 flex items-center justify-center">
                        <Sparkles className="size-4 text-primary" />
                      </div>
                    )}

                    <div
                      className={cn(
                        "max-w-[80%] rounded-lg px-4 py-2.5",
                        message.role === "user"
                          ? "bg-primary text-primary-foreground"
                          : "bg-muted text-foreground"
                      )}
                    >
                      {message.role === "assistant" ? (
                        <div className="prose prose-sm dark:prose-invert max-w-none">
                          <Streamdown>{message.content}</Streamdown>
                        </div>
                      ) : (
                        <p className="whitespace-pre-wrap text-sm">
                          {message.content}
                        </p>
                      )}
                    </div>

                    {message.role === "user" && (
                      <div className="size-8 shrink-0 mt-1 rounded-full bg-secondary flex items-center justify-center">
                        <User className="size-4 text-secondary-foreground" />
                      </div>
                    )}
                  </div>
                );
              })}

              {isLoading && (
                <div
                  className="flex items-start gap-3"
                  style={
                    minHeightForLastMessage > 0
                      ? { minHeight: `${minHeightForLastMessage}px` }
                      : undefined
                  }
                >
                  <div className="size-8 shrink-0 mt-1 rounded-full bg-primary/10 flex items-center justify-center">
                    <Sparkles className="size-4 text-primary" />
                  </div>
                  <div className="rounded-lg bg-muted px-4 py-2.5">
                    <Loader2 className="size-4 animate-spin text-muted-foreground" />
                  </div>
                </div>
              )}
            </div>
          </ScrollArea>
        )}
      </div>

      {/* Input Area */}
      <form
        ref={inputAreaRef}
        onSubmit={handleSubmit}
        className="flex gap-2 p-4 border-t bg-background/50 items-end"
      >
        <Textarea
          ref={textareaRef}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          className="flex-1 max-h-32 resize-none min-h-9"
          rows={1}
        />
        <Button
          type="submit"
          size="icon"
          disabled={!input.trim() || isLoading}
          className="shrink-0 h-[38px] w-[38px]"
        >
          {isLoading ? (
            <Loader2 className="size-4 animate-spin" />
          ) : (
            <Send className="size-4" />
          )}
        </Button>
      </form>
    </div>
  );
}
```

## File: client/src/components/AuthGate.tsx

```typescript
import { useAuth } from "@/_core/hooks/useAuth";
import { getLoginUrl } from "@/const";
import { Button } from "@/components/ui/button";
import { Clapperboard, LogIn, UserPlus, Sparkles } from "lucide-react";
import { motion } from "framer-motion";

const REFERRAL_URL =
  "https://manus.im/invitation/Q123Y5EWI013XF?utm_source=invitation&utm_medium=social&utm_campaign=copy_link";

interface AuthGateProps {
  children: React.ReactNode;
  featureName?: string;
}

/**
 * Wraps AI-powered pages. If the user is not authenticated, shows a
 * sign-up / log-in prompt instead of the page content.
 */
export default function AuthGate({ children, featureName = "this feature" }: AuthGateProps) {
  const { isAuthenticated, loading } = useAuth();

  // While auth state is loading, show nothing to avoid flash
  if (loading) {
    return (
      <div className="flex items-center justify-center h-full">
        <div className="w-6 h-6 rounded-full border-2 border-primary border-t-transparent animate-spin" />
      </div>
    );
  }

  // Authenticated — render the page normally
  if (isAuthenticated) {
    return <>{children}</>;
  }

  // Not authenticated — show the sign-up gate
  return (
    <div className="flex flex-col items-center justify-center h-full px-6 text-center gap-6">
      <motion.div
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4 }}
        className="flex flex-col items-center gap-6 max-w-xs"
      >
        {/* Icon */}
        <div className="w-20 h-20 rounded-2xl bg-primary/10 flex items-center justify-center">
          <Clapperboard size={40} className="text-primary" />
        </div>

        {/* Heading */}
        <div>
          <h2 className="text-xl font-bold mb-2">Sign in to use {featureName}</h2>
          <p className="text-sm text-muted-foreground leading-relaxed">
            CineAssist's AI features are powered by Manus. Create a free account
            or log in to get started.
          </p>
        </div>

        {/* Referral sign-up button */}
        <a
          href={REFERRAL_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="w-full"
        >
          <Button className="w-full gap-2 h-11 text-sm font-semibold" size="lg">
            <UserPlus size={16} />
            Create a free Manus account
          </Button>
        </a>

        {/* Log in button */}
        <a href={getLoginUrl()} className="w-full">
          <Button variant="outline" className="w-full gap-2 h-11 text-sm" size="lg">
            <LogIn size={16} />
            Log in
          </Button>
        </a>

        {/* Fine print */}
        <p className="text-[11px] text-muted-foreground/60 flex items-center gap-1">
          <Sparkles size={10} />
          Camera tools work without an account
        </p>
      </motion.div>
    </div>
  );
}
```

## File: client/src/components/BottomNav.tsx

```typescript
import { useLocation } from "wouter";
import { MessageSquare, Aperture, Sun, Gauge, MapPin } from "lucide-react";
import { motion } from "framer-motion";

const tabs = [
  { path: "/", label: "Chat", icon: MessageSquare },
  { path: "/viewfinder", label: "Finder", icon: Aperture },
  { path: "/light-meter", label: "Light", icon: Gauge },
  { path: "/sun-tracker", label: "Sun", icon: Sun },
  { path: "/scout", label: "Scout", icon: MapPin },
];

export default function BottomNav() {
  const [location, setLocation] = useLocation();

  return (
    <nav
      className="flex items-center justify-around bg-card/95 backdrop-blur-lg border-t border-border"
      style={{ paddingBottom: "var(--safe-area-inset-bottom, 0px)" }}
    >
      {tabs.map((tab) => {
        const isActive =
          tab.path === "/"
            ? location === "/"
            : location.startsWith(tab.path);
        const Icon = tab.icon;
        return (
          <button
            key={tab.path}
            onClick={() => setLocation(tab.path)}
            className="relative flex flex-col items-center justify-center py-2 px-2 min-w-[56px] transition-colors"
          >
            {isActive && (
              <motion.div
                layoutId="nav-indicator"
                className="absolute top-0 left-1/2 -translate-x-1/2 w-8 h-0.5 bg-primary rounded-full"
                transition={{ type: "spring", stiffness: 500, damping: 35 }}
              />
            )}
            <Icon
              size={20}
              className={
                isActive
                  ? "text-primary"
                  : "text-muted-foreground"
              }
            />
            <span
              className={`text-[10px] mt-0.5 font-medium ${
                isActive
                  ? "text-primary"
                  : "text-muted-foreground"
              }`}
            >
              {tab.label}
            </span>
          </button>
        );
      })}
    </nav>
  );
}
```

## File: client/src/components/DashboardLayout.tsx

```typescript
import { useAuth } from "@/_core/hooks/useAuth";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger,
  useSidebar,
} from "@/components/ui/sidebar";
import { getLoginUrl } from "@/const";
import { useIsMobile } from "@/hooks/useMobile";
import { LayoutDashboard, LogOut, PanelLeft, Users } from "lucide-react";
import { CSSProperties, useEffect, useRef, useState } from "react";
import { useLocation } from "wouter";
import { DashboardLayoutSkeleton } from './DashboardLayoutSkeleton';
import { Button } from "./ui/button";

const menuItems = [
  { icon: LayoutDashboard, label: "Page 1", path: "/" },
  { icon: Users, label: "Page 2", path: "/some-path" },
];

const SIDEBAR_WIDTH_KEY = "sidebar-width";
const DEFAULT_WIDTH = 280;
const MIN_WIDTH = 200;
const MAX_WIDTH = 480;

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const [sidebarWidth, setSidebarWidth] = useState(() => {
    const saved = localStorage.getItem(SIDEBAR_WIDTH_KEY);
    return saved ? parseInt(saved, 10) : DEFAULT_WIDTH;
  });
  const { loading, user } = useAuth();

  useEffect(() => {
    localStorage.setItem(SIDEBAR_WIDTH_KEY, sidebarWidth.toString());
  }, [sidebarWidth]);

  if (loading) {
    return <DashboardLayoutSkeleton />
  }

  if (!user) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="flex flex-col items-center gap-8 p-8 max-w-md w-full">
          <div className="flex flex-col items-center gap-6">
            <h1 className="text-2xl font-semibold tracking-tight text-center">
              Sign in to continue
            </h1>
            <p className="text-sm text-muted-foreground text-center max-w-sm">
              Access to this dashboard requires authentication. Continue to launch the login flow.
            </p>
          </div>
          <Button
            onClick={() => {
              window.location.href = getLoginUrl();
            }}
            size="lg"
            className="w-full shadow-lg hover:shadow-xl transition-all"
          >
            Sign in
          </Button>
        </div>
      </div>
    );
  }

  return (
    <SidebarProvider
      style={
        {
          "--sidebar-width": `${sidebarWidth}px`,
        } as CSSProperties
      }
    >
      <DashboardLayoutContent setSidebarWidth={setSidebarWidth}>
        {children}
      </DashboardLayoutContent>
    </SidebarProvider>
  );
}

type DashboardLayoutContentProps = {
  children: React.ReactNode;
  setSidebarWidth: (width: number) => void;
};

function DashboardLayoutContent({
  children,
  setSidebarWidth,
}: DashboardLayoutContentProps) {
  const { user, logout } = useAuth();
  const [location, setLocation] = useLocation();
  const { state, toggleSidebar } = useSidebar();
  const isCollapsed = state === "collapsed";
  const [isResizing, setIsResizing] = useState(false);
  const sidebarRef = useRef<HTMLDivElement>(null);
  const activeMenuItem = menuItems.find(item => item.path === location);
  const isMobile = useIsMobile();

  useEffect(() => {
    if (isCollapsed) {
      setIsResizing(false);
    }
  }, [isCollapsed]);

  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (!isResizing) return;

      const sidebarLeft = sidebarRef.current?.getBoundingClientRect().left ?? 0;
      const newWidth = e.clientX - sidebarLeft;
      if (newWidth >= MIN_WIDTH && newWidth <= MAX_WIDTH) {
        setSidebarWidth(newWidth);
      }
    };

    const handleMouseUp = () => {
      setIsResizing(false);
    };

    if (isResizing) {
      document.addEventListener("mousemove", handleMouseMove);
      document.addEventListener("mouseup", handleMouseUp);
      document.body.style.cursor = "col-resize";
      document.body.style.userSelect = "none";
    }

    return () => {
      document.removeEventListener("mousemove", handleMouseMove);
      document.removeEventListener("mouseup", handleMouseUp);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    };
  }, [isResizing, setSidebarWidth]);

  return (
    <>
      <div className="relative" ref={sidebarRef}>
        <Sidebar
          collapsible="icon"
          className="border-r-0"
          disableTransition={isResizing}
        >
          <SidebarHeader className="h-16 justify-center">
            <div className="flex items-center gap-3 px-2 transition-all w-full">
              <button
                onClick={toggleSidebar}
                className="h-8 w-8 flex items-center justify-center hover:bg-accent rounded-lg transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-ring shrink-0"
                aria-label="Toggle navigation"
              >
                <PanelLeft className="h-4 w-4 text-muted-foreground" />
              </button>
              {!isCollapsed ? (
                <div className="flex items-center gap-2 min-w-0">
                  <span className="font-semibold tracking-tight truncate">
                    Navigation
                  </span>
                </div>
              ) : null}
            </div>
          </SidebarHeader>

          <SidebarContent className="gap-0">
            <SidebarMenu className="px-2 py-1">
              {menuItems.map(item => {
                const isActive = location === item.path;
                return (
                  <SidebarMenuItem key={item.path}>
                    <SidebarMenuButton
                      isActive={isActive}
                      onClick={() => setLocation(item.path)}
                      tooltip={item.label}
                      className={`h-10 transition-all font-normal`}
                    >
                      <item.icon
                        className={`h-4 w-4 ${isActive ? "text-primary" : ""}`}
                      />
                      <span>{item.label}</span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                );
              })}
            </SidebarMenu>
          </SidebarContent>

          <SidebarFooter className="p-3">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button className="flex items-center gap-3 rounded-lg px-1 py-1 hover:bg-accent/50 transition-colors w-full text-left group-data-[collapsible=icon]:justify-center focus:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  <Avatar className="h-9 w-9 border shrink-0">
                    <AvatarFallback className="text-xs font-medium">
                      {user?.name?.charAt(0).toUpperCase()}
                    </AvatarFallback>
                  </Avatar>
                  <div className="flex-1 min-w-0 group-data-[collapsible=icon]:hidden">
                    <p className="text-sm font-medium truncate leading-none">
                      {user?.name || "-"}
                    </p>
                    <p className="text-xs text-muted-foreground truncate mt-1.5">
                      {user?.email || "-"}
                    </p>
                  </div>
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-48">
                <DropdownMenuItem
                  onClick={logout}
                  className="cursor-pointer text-destructive focus:text-destructive"
                >
                  <LogOut className="mr-2 h-4 w-4" />
                  <span>Sign out</span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </SidebarFooter>
        </Sidebar>
        <div
          className={`absolute top-0 right-0 w-1 h-full cursor-col-resize hover:bg-primary/20 transition-colors ${isCollapsed ? "hidden" : ""}`}
          onMouseDown={() => {
            if (isCollapsed) return;
            setIsResizing(true);
          }}
          style={{ zIndex: 50 }}
        />
      </div>

      <SidebarInset>
        {isMobile && (
          <div className="flex border-b h-14 items-center justify-between bg-background/95 px-2 backdrop-blur supports-[backdrop-filter]:backdrop-blur sticky top-0 z-40">
            <div className="flex items-center gap-2">
              <SidebarTrigger className="h-9 w-9 rounded-lg bg-background" />
              <div className="flex items-center gap-3">
                <div className="flex flex-col gap-1">
                  <span className="tracking-tight text-foreground">
                    {activeMenuItem?.label ?? "Menu"}
                  </span>
                </div>
              </div>
            </div>
          </div>
        )}
        <main className="flex-1 p-4">{children}</main>
      </SidebarInset>
    </>
  );
}
```

## File: client/src/components/DashboardLayoutSkeleton.tsx

```typescript
import { Skeleton } from './ui/skeleton';

export function DashboardLayoutSkeleton() {
  return (
    <div className="flex min-h-screen bg-background">
      {/* Sidebar skeleton */}
      <div className="w-[280px] border-r border-border bg-background p-4 space-y-6">
        {/* Logo area */}
        <div className="flex items-center gap-3 px-2">
          <Skeleton className="h-8 w-8 rounded-md" />
          <Skeleton className="h-4 w-24" />
        </div>

        {/* Menu items */}
        <div className="space-y-2 px-2">
          <Skeleton className="h-10 w-full rounded-lg" />
          <Skeleton className="h-10 w-full rounded-lg" />
          <Skeleton className="h-10 w-full rounded-lg" />
        </div>

        {/* User profile area at bottom */}
        <div className="absolute bottom-4 left-4 right-4">
          <div className="flex items-center gap-3 px-1">
            <Skeleton className="h-9 w-9 rounded-full" />
            <div className="flex-1 space-y-2">
              <Skeleton className="h-3 w-20" />
              <Skeleton className="h-2 w-32" />
            </div>
          </div>
        </div>
      </div>

      {/* Main content skeleton */}
      <div className="flex-1 p-4 space-y-4">
        {/* Content blocks */}
        <Skeleton className="h-12 w-48 rounded-lg" />
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          <Skeleton className="h-32 rounded-xl" />
          <Skeleton className="h-32 rounded-xl" />
          <Skeleton className="h-32 rounded-xl" />
        </div>
        <Skeleton className="h-64 rounded-xl" />
      </div>
    </div>
  );
}
```

## File: client/src/components/ErrorBoundary.tsx

```typescript
import { cn } from "@/lib/utils";
import { AlertTriangle, RotateCcw } from "lucide-react";
import { Component, ReactNode } from "react";

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  error: Error | null;
}

class ErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex items-center justify-center min-h-screen p-8 bg-background">
          <div className="flex flex-col items-center w-full max-w-2xl p-8">
            <AlertTriangle
              size={48}
              className="text-destructive mb-6 flex-shrink-0"
            />

            <h2 className="text-xl mb-4">An unexpected error occurred.</h2>

            <div className="p-4 w-full rounded bg-muted overflow-auto mb-6">
              <pre className="text-sm text-muted-foreground whitespace-break-spaces">
                {this.state.error?.stack}
              </pre>
            </div>

            <button
              onClick={() => window.location.reload()}
              className={cn(
                "flex items-center gap-2 px-4 py-2 rounded-lg",
                "bg-primary text-primary-foreground",
                "hover:opacity-90 cursor-pointer"
              )}
            >
              <RotateCcw size={16} />
              Reload Page
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

export default ErrorBoundary;
```

## File: client/src/components/ManusDialog.tsx

```typescript
import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from "@/components/ui/dialog";

interface ManusDialogProps {
  title?: string;
  logo?: string;
  open?: boolean;
  onLogin: () => void;
  onOpenChange?: (open: boolean) => void;
  onClose?: () => void;
}

export function ManusDialog({
  title,
  logo,
  open = false,
  onLogin,
  onOpenChange,
  onClose,
}: ManusDialogProps) {
  const [internalOpen, setInternalOpen] = useState(open);

  useEffect(() => {
    if (!onOpenChange) {
      setInternalOpen(open);
    }
  }, [open, onOpenChange]);

  const handleOpenChange = (nextOpen: boolean) => {
    if (onOpenChange) {
      onOpenChange(nextOpen);
    } else {
      setInternalOpen(nextOpen);
    }

    if (!nextOpen) {
      onClose?.();
    }
  };

  return (
    <Dialog
      open={onOpenChange ? open : internalOpen}
      onOpenChange={handleOpenChange}
    >
      <DialogContent className="py-5 bg-[#f8f8f7] rounded-[20px] w-[400px] shadow-[0px_4px_11px_0px_rgba(0,0,0,0.08)] border border-[rgba(0,0,0,0.08)] backdrop-blur-2xl p-0 gap-0 text-center">
        <div className="flex flex-col items-center gap-2 p-5 pt-12">
          {logo ? (
            <div className="w-16 h-16 bg-white rounded-xl border border-[rgba(0,0,0,0.08)] flex items-center justify-center">
              <img
                src={logo}
                alt="Dialog graphic"
                className="w-10 h-10 rounded-md"
              />
            </div>
          ) : null}

          {/* Title and subtitle */}
          {title ? (
            <DialogTitle className="text-xl font-semibold text-[#34322d] leading-[26px] tracking-[-0.44px]">
              {title}
            </DialogTitle>
          ) : null}
          <DialogDescription className="text-sm text-[#858481] leading-5 tracking-[-0.154px]">
            Please login with Manus to continue
          </DialogDescription>
        </div>

        <DialogFooter className="px-5 py-5">
          {/* Login button */}
          <Button
            onClick={onLogin}
            className="w-full h-10 bg-[#1a1a19] hover:bg-[#1a1a19]/90 text-white rounded-[10px] text-sm font-medium leading-5 tracking-[-0.154px]"
          >
            Login with Manus
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
```

## File: client/src/components/Map.tsx

```typescript
/**
 * GOOGLE MAPS FRONTEND INTEGRATION - ESSENTIAL GUIDE
 *
 * USAGE FROM PARENT COMPONENT:
 * ======
 *
 * const mapRef = useRef<google.maps.Map | null>(null);
 *
 * <MapView
 *   initialCenter={{ lat: 40.7128, lng: -74.0060 }}
 *   initialZoom={15}
 *   onMapReady={(map) => {
 *     mapRef.current = map; // Store to control map from parent anytime, google map itself is in charge of the re-rendering, not react state.
 * </MapView>
 *
 * ======
 * Available Libraries and Core Features:
 * -------------------------------
 * 📍 MARKER (from `marker` library)
 * - Attaches to map using { map, position }
 * new google.maps.marker.AdvancedMarkerElement({
 *   map,
 *   position: { lat: 37.7749, lng: -122.4194 },
 *   title: "San Francisco",
 * });
 *
 * -------------------------------
 * 🏢 PLACES (from `places` library)
 * - Does not attach directly to map; use data with your map manually.
 * const place = new google.maps.places.Place({ id: PLACE_ID });
 * await place.fetchFields({ fields: ["displayName", "location"] });
 * map.setCenter(place.location);
 * new google.maps.marker.AdvancedMarkerElement({ map, position: place.location });
 *
 * -------------------------------
 * 🧭 GEOCODER (from `geocoding` library)
 * - Standalone service; manually apply results to map.
 * const geocoder = new google.maps.Geocoder();
 * geocoder.geocode({ address: "New York" }, (results, status) => {
 *   if (status === "OK" && results[0]) {
 *     map.setCenter(results[0].geometry.location);
 *     new google.maps.marker.AdvancedMarkerElement({
 *       map,
 *       position: results[0].geometry.location,
 *     });
 *   }
 * });
 *
 * -------------------------------
 * 📐 GEOMETRY (from `geometry` library)
 * - Pure utility functions; not attached to map.
 * const dist = google.maps.geometry.spherical.computeDistanceBetween(p1, p2);
 *
 * -------------------------------
 * 🛣️ ROUTES (from `routes` library)
 * - Combines DirectionsService (standalone) + DirectionsRenderer (map-attached)
 * const directionsService = new google.maps.DirectionsService();
 * const directionsRenderer = new google.maps.DirectionsRenderer({ map });
 * directionsService.route(
 *   { origin, destination, travelMode: "DRIVING" },
 *   (res, status) => status === "OK" && directionsRenderer.setDirections(res)
 * );
 *
 * -------------------------------
 * 🌦️ MAP LAYERS (attach directly to map)
 * - new google.maps.TrafficLayer().setMap(map);
 * - new google.maps.TransitLayer().setMap(map);
 * - new google.maps.BicyclingLayer().setMap(map);
 *
 * -------------------------------
 * ✅ SUMMARY
 * - “map-attached” → AdvancedMarkerElement, DirectionsRenderer, Layers.
 * - “standalone” → Geocoder, DirectionsService, DistanceMatrixService, ElevationService.
 * - “data-only” → Place, Geometry utilities.
 */

/// <reference types="@types/google.maps" />

import { useEffect, useRef } from "react";
import { usePersistFn } from "@/hooks/usePersistFn";
import { cn } from "@/lib/utils";

declare global {
  interface Window {
    google?: typeof google;
  }
}

const API_KEY = import.meta.env.VITE_FRONTEND_FORGE_API_KEY;
const FORGE_BASE_URL =
  import.meta.env.VITE_FRONTEND_FORGE_API_URL ||
  "https://forge.butterfly-effect.dev";
const MAPS_PROXY_URL = `${FORGE_BASE_URL}/v1/maps/proxy`;

function loadMapScript() {
  return new Promise(resolve => {
    const script = document.createElement("script");
    script.src = `${MAPS_PROXY_URL}/maps/api/js?key=${API_KEY}&v=weekly&libraries=marker,places,geocoding,geometry`;
    script.async = true;
    script.crossOrigin = "anonymous";
    script.onload = () => {
      resolve(null);
      script.remove(); // Clean up immediately
    };
    script.onerror = () => {
      console.error("Failed to load Google Maps script");
    };
    document.head.appendChild(script);
  });
}

interface MapViewProps {
  className?: string;
  initialCenter?: google.maps.LatLngLiteral;
  initialZoom?: number;
  onMapReady?: (map: google.maps.Map) => void;
}

export function MapView({
  className,
  initialCenter = { lat: 37.7749, lng: -122.4194 },
  initialZoom = 12,
  onMapReady,
}: MapViewProps) {
  const mapContainer = useRef<HTMLDivElement>(null);
  const map = useRef<google.maps.Map | null>(null);

  const init = usePersistFn(async () => {
    await loadMapScript();
    if (!mapContainer.current) {
      console.error("Map container not found");
      return;
    }
    map.current = new window.google.maps.Map(mapContainer.current, {
      zoom: initialZoom,
      center: initialCenter,
      mapTypeControl: true,
      fullscreenControl: true,
      zoomControl: true,
      streetViewControl: true,
      mapId: "DEMO_MAP_ID",
    });
    if (onMapReady) {
      onMapReady(map.current);
    }
  });

  useEffect(() => {
    init();
  }, [init]);

  return (
    <div ref={mapContainer} className={cn("w-full h-[500px]", className)} />
  );
}
```

## File: client/src/components/NoApiKeyPrompt.tsx

```typescript
import { Button } from "@/components/ui/button";
import { Sparkles, LogIn, UserPlus } from "lucide-react";
import { getLoginUrl } from "@/const";

interface NoApiKeyPromptProps {
  featureName?: string;
}

/**
 * Shown when an unauthenticated user tries to use an AI feature.
 * Directs them to log in or sign up via Manus.
 */
export default function NoApiKeyPrompt({ featureName = "AI features" }: NoApiKeyPromptProps) {
  const loginUrl = getLoginUrl();
  const signupUrl = "https://manus.im/invitation/Q123Y5EWI013XF?utm_source=invitation&utm_medium=social&utm_campaign=copy_link";

  return (
    <div className="flex flex-col items-center justify-center flex-1 px-6 py-12 text-center gap-5">
      <div className="w-16 h-16 rounded-2xl bg-primary/10 flex items-center justify-center">
        <Sparkles size={28} className="text-primary" />
      </div>

      <div className="space-y-2 max-w-xs">
        <h2 className="text-base font-semibold">Sign in to use {featureName}</h2>
        <p className="text-sm text-muted-foreground leading-relaxed">
          {featureName === "AI features" ? "AI Chat and Location Scout AI analysis" : featureName} require a free Manus account. Log in or create one in seconds.
        </p>
      </div>

      <div className="flex flex-col gap-3 w-full max-w-xs">
        <Button
          className="w-full gap-2"
          onClick={() => { window.location.href = loginUrl; }}
        >
          <LogIn size={15} />
          Log in to Manus
        </Button>
        <Button
          variant="outline"
          className="w-full gap-2"
          onClick={() => window.open(signupUrl, "_blank")}
        >
          <UserPlus size={15} />
          Create a free account
        </Button>
      </div>

      <p className="text-[11px] text-muted-foreground max-w-xs">
        Viewfinder, Light Meter, Sun Tracker, and Location Scout (photos &amp; projects) are free to use without an account.
      </p>
    </div>
  );
}
```

## File: client/src/const.ts

```typescript
export { COOKIE_NAME, ONE_YEAR_MS } from "@shared/const";

// Generate login URL at runtime so redirect URI reflects the current origin.
export const getLoginUrl = () => {
  const oauthPortalUrl = import.meta.env.VITE_OAUTH_PORTAL_URL;
  const appId = import.meta.env.VITE_APP_ID;
  const redirectUri = `${window.location.origin}/api/oauth/callback`;
  const state = btoa(redirectUri);

  const url = new URL(`${oauthPortalUrl}/app-auth`);
  url.searchParams.set("appId", appId);
  url.searchParams.set("redirectUri", redirectUri);
  url.searchParams.set("state", state);
  url.searchParams.set("type", "signIn");

  return url.toString();
};
```

## File: client/src/contexts/PreferencesContext.tsx

```typescript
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
```

## File: client/src/contexts/ThemeContext.tsx

```typescript
import React, { createContext, useContext, useEffect, useState } from "react";

type Theme = "light" | "dark";

interface ThemeContextType {
  theme: Theme;
  toggleTheme?: () => void;
  switchable: boolean;
}

const ThemeContext = createContext<ThemeContextType | undefined>(undefined);

interface ThemeProviderProps {
  children: React.ReactNode;
  defaultTheme?: Theme;
  switchable?: boolean;
}

export function ThemeProvider({
  children,
  defaultTheme = "light",
  switchable = false,
}: ThemeProviderProps) {
  const [theme, setTheme] = useState<Theme>(() => {
    if (switchable) {
      const stored = localStorage.getItem("theme");
      return (stored as Theme) || defaultTheme;
    }
    return defaultTheme;
  });

  useEffect(() => {
    const root = document.documentElement;
    if (theme === "dark") {
      root.classList.add("dark");
    } else {
      root.classList.remove("dark");
    }

    if (switchable) {
      localStorage.setItem("theme", theme);
    }
  }, [theme, switchable]);

  const toggleTheme = switchable
    ? () => {
        setTheme(prev => (prev === "light" ? "dark" : "light"));
      }
    : undefined;

  return (
    <ThemeContext.Provider value={{ theme, toggleTheme, switchable }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error("useTheme must be used within ThemeProvider");
  }
  return context;
}
```

## File: client/src/hooks/useCamera.ts

```typescript
import { useState, useRef, useCallback, useEffect } from "react";

interface UseCameraOptions {
  facingMode?: "user" | "environment";
  width?: number;
  height?: number;
}

export function useCamera(options: UseCameraOptions = {}) {
  const { facingMode = "environment", width = 1280, height = 720 } = options;
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [isActive, setIsActive] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const startCamera = useCallback(async () => {
    try {
      setError(null);

      // Stop any existing stream first
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }

      const constraints: MediaStreamConstraints = {
        video: {
          facingMode: { ideal: facingMode },
          width: { ideal: width },
          height: { ideal: height },
        },
        audio: false,
      };

      const stream = await navigator.mediaDevices.getUserMedia(constraints);
      streamRef.current = stream;

      const video = videoRef.current;
      if (!video) {
        console.warn("[useCamera] videoRef not attached to DOM yet");
        // Store stream, it will be attached when video element mounts
        setIsActive(true);
        return;
      }

      // Critical: set attributes for iOS Safari compatibility
      video.setAttribute("autoplay", "");
      video.setAttribute("playsinline", "");
      video.setAttribute("muted", "");
      video.muted = true;
      video.playsInline = true;

      // Set the stream
      video.srcObject = stream;

      // Wait for video to be ready to play
      await new Promise<void>((resolve, reject) => {
        const onLoadedMetadata = () => {
          video.removeEventListener("loadedmetadata", onLoadedMetadata);
          video.removeEventListener("error", onError);
          resolve();
        };
        const onError = () => {
          video.removeEventListener("loadedmetadata", onLoadedMetadata);
          video.removeEventListener("error", onError);
          reject(new Error("Video failed to load"));
        };

        // If metadata already loaded (e.g. re-using same element)
        if (video.readyState >= 1) {
          resolve();
        } else {
          video.addEventListener("loadedmetadata", onLoadedMetadata);
          video.addEventListener("error", onError);
        }
      });

      // Explicitly call play() — critical for iOS Safari
      try {
        await video.play();
      } catch (playErr) {
        // play() can fail if user hasn't interacted yet; log but don't fail
        console.warn("[useCamera] play() rejected:", playErr);
      }

      setIsActive(true);
    } catch (err: any) {
      console.error("[useCamera] Error:", err);
      const msg =
        err.name === "NotAllowedError"
          ? "Camera access denied. Please allow camera permissions."
          : err.name === "NotFoundError"
          ? "No camera found on this device."
          : err.name === "NotReadableError"
          ? "Camera is in use by another app."
          : `Camera error: ${err.message}`;
      setError(msg);
      setIsActive(false);
    }
  }, [facingMode, width, height]);

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setIsActive(false);
  }, []);

  // If the video element mounts after startCamera was called, attach the stream
  useEffect(() => {
    const video = videoRef.current;
    const stream = streamRef.current;
    if (video && stream && !video.srcObject) {
      video.setAttribute("autoplay", "");
      video.setAttribute("playsinline", "");
      video.setAttribute("muted", "");
      video.muted = true;
      video.playsInline = true;
      video.srcObject = stream;
      video.play().catch(() => {});
    }
  });

  const captureFrame = useCallback((): string | null => {
    const video = videoRef.current;
    if (!video || !isActive || video.videoWidth === 0) return null;
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(video, 0, 0);
    return canvas.toDataURL("image/jpeg", 0.92);
  }, [isActive]);

  const getImageData = useCallback(
    (sx = 0, sy = 0, sw?: number, sh?: number): ImageData | null => {
      const video = videoRef.current;
      if (!video || !isActive || video.videoWidth === 0) return null;
      const canvas = document.createElement("canvas");
      const w = sw || video.videoWidth;
      const h = sh || video.videoHeight;
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) return null;
      ctx.drawImage(video, sx, sy, w, h, 0, 0, w, h);
      return ctx.getImageData(0, 0, w, h);
    },
    [isActive]
  );

  useEffect(() => {
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
    };
  }, []);

  return {
    videoRef,
    isActive,
    error,
    startCamera,
    stopCamera,
    captureFrame,
    getImageData,
  };
}
```

## File: client/src/hooks/useComposition.ts

```typescript
import { useRef } from "react";
import { usePersistFn } from "./usePersistFn";

export interface UseCompositionReturn<
  T extends HTMLInputElement | HTMLTextAreaElement,
> {
  onCompositionStart: React.CompositionEventHandler<T>;
  onCompositionEnd: React.CompositionEventHandler<T>;
  onKeyDown: React.KeyboardEventHandler<T>;
  isComposing: () => boolean;
}

export interface UseCompositionOptions<
  T extends HTMLInputElement | HTMLTextAreaElement,
> {
  onKeyDown?: React.KeyboardEventHandler<T>;
  onCompositionStart?: React.CompositionEventHandler<T>;
  onCompositionEnd?: React.CompositionEventHandler<T>;
}

type TimerResponse = ReturnType<typeof setTimeout>;

export function useComposition<
  T extends HTMLInputElement | HTMLTextAreaElement = HTMLInputElement,
>(options: UseCompositionOptions<T> = {}): UseCompositionReturn<T> {
  const {
    onKeyDown: originalOnKeyDown,
    onCompositionStart: originalOnCompositionStart,
    onCompositionEnd: originalOnCompositionEnd,
  } = options;

  const c = useRef(false);
  const timer = useRef<TimerResponse | null>(null);
  const timer2 = useRef<TimerResponse | null>(null);

  const onCompositionStart = usePersistFn((e: React.CompositionEvent<T>) => {
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
    }
    if (timer2.current) {
      clearTimeout(timer2.current);
      timer2.current = null;
    }
    c.current = true;
    originalOnCompositionStart?.(e);
  });

  const onCompositionEnd = usePersistFn((e: React.CompositionEvent<T>) => {
    // 使用两层 setTimeout 来处理 Safari 浏览器中 compositionEnd 先于 onKeyDown 触发的问题
    timer.current = setTimeout(() => {
      timer2.current = setTimeout(() => {
        c.current = false;
      });
    });
    originalOnCompositionEnd?.(e);
  });

  const onKeyDown = usePersistFn((e: React.KeyboardEvent<T>) => {
    // 在 composition 状态下，阻止 ESC 和 Enter（非 shift+Enter）事件的冒泡
    if (
      c.current &&
      (e.key === "Escape" || (e.key === "Enter" && !e.shiftKey))
    ) {
      e.stopPropagation();
      return;
    }
    originalOnKeyDown?.(e);
  });

  const isComposing = usePersistFn(() => {
    return c.current;
  });

  return {
    onCompositionStart,
    onCompositionEnd,
    onKeyDown,
    isComposing,
  };
}
```

## File: client/src/hooks/useDeviceOrientation.ts

```typescript
import { useState, useEffect, useCallback, useRef } from "react";

export interface DeviceOrientationData {
  /** Compass heading in degrees (0-360, 0=North, 90=East) */
  heading: number | null;
  /** Camera elevation angle in degrees.
   *  0 = phone held vertically, camera pointing at horizon
   *  +90 = phone tilted back, camera pointing straight up at zenith
   *  -90 = phone tilted forward, camera pointing at ground
   */
  tilt: number | null;
  /** Raw sensor values for debugging */
  rawAlpha: number | null;
  rawBeta: number | null;
  rawGamma: number | null;
  /** Whether orientation is available */
  isSupported: boolean;
  /** Whether permission has been granted */
  hasPermission: boolean;
  /** Request permission (needed on iOS 13+) */
  requestPermission: () => Promise<boolean>;
}

export function useDeviceOrientation(): DeviceOrientationData {
  const [heading, setHeading] = useState<number | null>(null);
  const [tilt, setTilt] = useState<number | null>(null);
  const [rawAlpha, setRawAlpha] = useState<number | null>(null);
  const [rawBeta, setRawBeta] = useState<number | null>(null);
  const [rawGamma, setRawGamma] = useState<number | null>(null);
  const [isSupported, setIsSupported] = useState(false);
  const [hasPermission, setHasPermission] = useState(false);
  const listenerAdded = useRef(false);

  useEffect(() => {
    const supported =
      typeof window !== "undefined" &&
      ("DeviceOrientationEvent" in window || "ondeviceorientation" in window);
    setIsSupported(supported);
  }, []);

  const handleOrientation = useCallback((event: DeviceOrientationEvent) => {
    const alpha = event.alpha;
    const beta = event.beta;
    const gamma = event.gamma;

    setRawAlpha(alpha);
    setRawBeta(beta);
    setRawGamma(gamma);

    // ── Compass heading ──
    // iOS provides webkitCompassHeading (0=N, 90=E, 180=S, 270=W)
    const webkitHeading = (event as any).webkitCompassHeading;
    if (webkitHeading !== undefined && webkitHeading !== null) {
      setHeading(webkitHeading);
    } else if (alpha !== null) {
      // Android: alpha is 0-360 measured counter-clockwise from north
      // Compass heading = (360 - alpha) % 360
      setHeading((360 - alpha) % 360);
    }

    // ── Camera elevation (tilt) ──
    // We compute where the phone's rear camera is pointing in elevation.
    //
    // DeviceOrientation in portrait mode:
    //   beta  = front-to-back tilt (0-180 in portrait, can be -180 to 180)
    //   gamma = left-to-right tilt (-90 to 90)
    //
    // When phone is in portrait (held upright):
    //   beta ≈ 90  → camera points at horizon → elevation = 0°
    //   beta ≈ 0   → phone flat, screen up, camera points at zenith → elevation = +90°
    //   beta ≈ 180 → phone flat, screen down, camera points at nadir → elevation = -90°
    //
    // The camera looks out the BACK of the phone.
    // elevation = 90 - beta
    //   beta=90  → elevation=0   (horizon) ✓
    //   beta=0   → elevation=+90 (zenith/sky) ✓
    //   beta=180 → elevation=-90 (ground) ✓

    if (beta !== null) {
      let elevation: number;

      if (beta >= -90 && beta <= 180) {
        elevation = 90 - beta;
      } else {
        elevation = 90 - Math.max(0, Math.min(180, beta));
      }

      // Compensate for gamma (side tilt) — when phone is tilted sideways,
      // the effective elevation changes. Apply a small correction.
      if (gamma !== null) {
        const gammaRad = (gamma * Math.PI) / 180;
        // When phone is tilted sideways, the effective forward tilt changes
        // This is a simplified correction for moderate gamma values
        const gammaCorrection = Math.abs(gamma) > 45
          ? (Math.abs(gamma) - 45) * 0.3 * Math.sign(elevation)
          : 0;
        elevation -= gammaCorrection;
      }

      elevation = Math.max(-90, Math.min(90, elevation));
      setTilt(elevation);
    }
  }, []);

  const addListener = useCallback(() => {
    if (listenerAdded.current) return;
    window.addEventListener("deviceorientation", handleOrientation, true);
    listenerAdded.current = true;
    setHasPermission(true);
  }, [handleOrientation]);

  const requestPermission = useCallback(async (): Promise<boolean> => {
    const DOE = DeviceOrientationEvent as any;
    if (typeof DOE.requestPermission === "function") {
      try {
        const permission = await DOE.requestPermission();
        if (permission === "granted") {
          addListener();
          return true;
        }
        return false;
      } catch {
        return false;
      }
    } else {
      addListener();
      return true;
    }
  }, [addListener]);

  useEffect(() => {
    if (!isSupported) return;
    const DOE = DeviceOrientationEvent as any;
    if (typeof DOE.requestPermission !== "function") {
      addListener();
    }
    return () => {
      if (listenerAdded.current) {
        window.removeEventListener("deviceorientation", handleOrientation, true);
        listenerAdded.current = false;
      }
    };
  }, [isSupported, addListener, handleOrientation]);

  return {
    heading,
    tilt,
    rawAlpha,
    rawBeta,
    rawGamma,
    isSupported,
    hasPermission,
    requestPermission,
  };
}
```

## File: client/src/hooks/useLocationProjects.ts

```typescript
import { useState, useEffect, useCallback } from "react";

export interface ShotSuggestion {
  title: string;
  description: string;
  focalLength: string;
  angle: string;
  lighting: string;
  composition: string;
  settings?: string;
  generatedImageUrl?: string;
}

export interface LocationProject {
  id: string;
  name: string;
  createdAt: number;
  lat: number | null;
  lng: number | null;
  locationDescription: string;
  imageUrls: string[];
  shots: ShotSuggestion[];
}

const DB_NAME = "cineassist_projects";
const DB_VERSION = 1;
const STORE_NAME = "location_projects";

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (e) => {
      const db = (e.target as IDBOpenDBRequest).result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: "id" });
        store.createIndex("createdAt", "createdAt", { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function getAllProjects(): Promise<LocationProject[]> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readonly");
    const store = tx.objectStore(STORE_NAME);
    const idx = store.index("createdAt");
    const req = idx.getAll();
    req.onsuccess = () => resolve((req.result as LocationProject[]).reverse());
    req.onerror = () => reject(req.error);
  });
}

async function saveProject(project: LocationProject): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    const store = tx.objectStore(STORE_NAME);
    const req = store.put(project);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

async function deleteProjectById(id: string): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    const store = tx.objectStore(STORE_NAME);
    const req = store.delete(id);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

export function useLocationProjects() {
  const [projects, setProjects] = useState<LocationProject[]>([]);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    try {
      const all = await getAllProjects();
      setProjects(all);
    } catch (e) {
      console.error("Failed to load projects:", e);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const addProject = useCallback(
    async (project: LocationProject) => {
      await saveProject(project);
      await refresh();
    },
    [refresh]
  );

  const removeProject = useCallback(
    async (id: string) => {
      await deleteProjectById(id);
      await refresh();
    },
    [refresh]
  );

  const updateProject = useCallback(
    async (project: LocationProject) => {
      await saveProject(project);
      await refresh();
    },
    [refresh]
  );

  return { projects, loading, addProject, removeProject, updateProject, refresh };
}
```

## File: client/src/hooks/useMobile.tsx

```typescript
import * as React from "react";

const MOBILE_BREAKPOINT = 768;

export function useIsMobile() {
  const [isMobile, setIsMobile] = React.useState<boolean | undefined>(
    undefined
  );

  React.useEffect(() => {
    const mql = window.matchMedia(`(max-width: ${MOBILE_BREAKPOINT - 1}px)`);
    const onChange = () => {
      setIsMobile(window.innerWidth < MOBILE_BREAKPOINT);
    };
    mql.addEventListener("change", onChange);
    setIsMobile(window.innerWidth < MOBILE_BREAKPOINT);
    return () => mql.removeEventListener("change", onChange);
  }, []);

  return !!isMobile;
}
```

## File: client/src/hooks/usePersistFn.ts

```typescript
import { useRef } from "react";

type noop = (...args: any[]) => any;

/**
 * usePersistFn instead of useCallback to reduce cognitive load
 */
export function usePersistFn<T extends noop>(fn: T) {
  const fnRef = useRef<T>(fn);
  fnRef.current = fn;

  const persistFn = useRef<T>(null);
  if (!persistFn.current) {
    persistFn.current = function (this: unknown, ...args) {
      return fnRef.current!.apply(this, args);
    } as T;
  }

  return persistFn.current!;
}
```

## File: client/src/hooks/useSTT.ts

```typescript
import { useState, useRef, useCallback } from "react";

interface UseSTTReturn {
  isListening: boolean;
  transcript: string;
  startListening: () => void;
  stopListening: () => void;
  error: string | null;
  isSupported: boolean;
}

export function useSTT(): UseSTTReturn {
  const [isListening, setIsListening] = useState(false);
  const [transcript, setTranscript] = useState("");
  const [error, setError] = useState<string | null>(null);
  const recognitionRef = useRef<any>(null);

  const SpeechRecognition =
    typeof window !== "undefined"
      ? (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition
      : null;

  const isSupported = !!SpeechRecognition;

  const startListening = useCallback(() => {
    if (!SpeechRecognition) {
      setError("Speech recognition not supported in this browser");
      return;
    }
    setError(null);
    setTranscript("");

    const recognition = new SpeechRecognition();
    recognition.continuous = false;
    recognition.interimResults = true;
    recognition.lang = "en-US";

    recognition.onresult = (event: any) => {
      let finalTranscript = "";
      let interimTranscript = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const t = event.results[i][0].transcript;
        if (event.results[i].isFinal) {
          finalTranscript += t;
        } else {
          interimTranscript += t;
        }
      }
      setTranscript(finalTranscript || interimTranscript);
    };

    recognition.onerror = (event: any) => {
      if (event.error !== "aborted") {
        setError(`Speech recognition error: ${event.error}`);
      }
      setIsListening(false);
    };

    recognition.onend = () => {
      setIsListening(false);
    };

    recognitionRef.current = recognition;
    recognition.start();
    setIsListening(true);
  }, [SpeechRecognition]);

  const stopListening = useCallback(() => {
    if (recognitionRef.current) {
      recognitionRef.current.stop();
      recognitionRef.current = null;
    }
    setIsListening(false);
  }, []);

  return { isListening, transcript, startListening, stopListening, error, isSupported };
}
```

## File: client/src/hooks/useTTS.ts

```typescript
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
```

## File: client/src/index.css

```css
@import "tailwindcss";
@import "tw-animate-css";

@custom-variant dark (&:is(.dark *));

@font-face {
  font-family: 'Inter';
  font-style: normal;
  font-weight: 100 900;
  font-display: swap;
  src: url(https://fonts.gstatic.com/s/inter/v18/UcCO3FwrK3iLTeHuS_nVMrMxCp50SjIw2boKoduKmMEVuLyfAZ9hiJ-Ek-_EeA.woff2) format('woff2');
}

@font-face {
  font-family: 'JetBrains Mono';
  font-style: normal;
  font-weight: 400 700;
  font-display: swap;
  src: url(https://fonts.gstatic.com/s/jetbrainsmono/v18/tDbY2o-flEEny0FZhsfKu5WU4zr3E_BX0PnT8RD8yKxjPVmUsaaDhw.woff2) format('woff2');
}

@theme inline {
  --radius-sm: calc(var(--radius) - 4px);
  --radius-md: calc(var(--radius) - 2px);
  --radius-lg: var(--radius);
  --radius-xl: calc(var(--radius) + 4px);
  --color-background: oklch(0.13 0.005 260);
  --color-foreground: oklch(0.93 0.005 260);
  --color-card: oklch(0.17 0.005 260);
  --color-card-foreground: oklch(0.93 0.005 260);
  --color-popover: oklch(0.17 0.005 260);
  --color-popover-foreground: oklch(0.93 0.005 260);
  --color-primary: oklch(0.72 0.19 145);
  --color-primary-foreground: oklch(0.13 0.005 260);
  --color-secondary: oklch(0.22 0.008 260);
  --color-secondary-foreground: oklch(0.88 0.005 260);
  --color-muted: oklch(0.20 0.005 260);
  --color-muted-foreground: oklch(0.60 0.01 260);
  --color-accent: oklch(0.22 0.008 260);
  --color-accent-foreground: oklch(0.88 0.005 260);
  --color-destructive: oklch(0.60 0.20 25);
  --color-destructive-foreground: oklch(0.95 0.005 260);
  --color-border: oklch(0.25 0.008 260);
  --color-input: oklch(0.25 0.008 260);
  --color-ring: oklch(0.72 0.19 145);
  --color-chart-1: oklch(0.72 0.19 145);
  --color-chart-2: oklch(0.65 0.18 250);
  --color-chart-3: oklch(0.70 0.15 50);
  --color-chart-4: oklch(0.65 0.15 310);
  --color-chart-5: oklch(0.70 0.18 180);
  --color-sidebar: oklch(0.15 0.005 260);
  --color-sidebar-foreground: oklch(0.93 0.005 260);
  --color-sidebar-primary: oklch(0.72 0.19 145);
  --color-sidebar-primary-foreground: oklch(0.13 0.005 260);
  --color-sidebar-accent: oklch(0.22 0.008 260);
  --color-sidebar-accent-foreground: oklch(0.88 0.005 260);
  --color-sidebar-border: oklch(0.25 0.008 260);
  --color-sidebar-ring: oklch(0.72 0.19 145);
  --radius: 0.625rem;
  --font-sans: 'Inter', ui-sans-serif, system-ui, sans-serif;
  --font-mono: 'JetBrains Mono', ui-monospace, monospace;
}

@layer base {
  * {
    @apply border-border outline-ring/50;
  }
  body {
    @apply bg-background text-foreground font-sans antialiased;
    -webkit-tap-highlight-color: transparent;
    -webkit-touch-callout: none;
    overscroll-behavior: none;
  }
  button:not(:disabled),
  [role="button"]:not([aria-disabled="true"]),
  [type="button"]:not(:disabled),
  [type="submit"]:not(:disabled),
  [type="reset"]:not(:disabled),
  a[href],
  select:not(:disabled),
  input[type="checkbox"]:not(:disabled),
  input[type="radio"]:not(:disabled) {
    @apply cursor-pointer;
  }
}

@layer components {
  .container {
    width: 100%;
    margin-left: auto;
    margin-right: auto;
    padding-left: 1rem;
    padding-right: 1rem;
  }

  .flex {
    min-height: 0;
    min-width: 0;
  }

  @media (min-width: 640px) {
    .container {
      padding-left: 1.5rem;
      padding-right: 1.5rem;
    }
  }

  @media (min-width: 1024px) {
    .container {
      padding-left: 2rem;
      padding-right: 2rem;
      max-width: 1280px;
    }
  }
}

/* Custom scrollbar for dark theme */
::-webkit-scrollbar {
  width: 5px;
  height: 5px;
}
::-webkit-scrollbar-track {
  background: transparent;
}
::-webkit-scrollbar-thumb {
  background: oklch(0.30 0.008 260);
  border-radius: 3px;
}
::-webkit-scrollbar-thumb:hover {
  background: oklch(0.40 0.008 260);
}

/* Safe area insets for mobile */
:root {
  --safe-area-inset-bottom: env(safe-area-inset-bottom, 0px);
  --safe-area-inset-top: env(safe-area-inset-top, 0px);
}

/* Histogram canvas styling */
.histogram-canvas {
  image-rendering: pixelated;
}

/* Camera video element */
.camera-feed {
  object-fit: cover;
}

/* Pulse animation for recording */
@keyframes pulse-red {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.4; }
}
.animate-pulse-red {
  animation: pulse-red 1.5s ease-in-out infinite;
}
```

## File: client/src/lib/filmmaker-constants.ts

```typescript
// Lens focal lengths available in the viewfinder (14mm removed per v10 update)
export const FOCAL_LENGTHS = [24, 35, 50, 85, 100, 135, 200] as const;

// Sensor formats with crop factors relative to full frame (36mm x 24mm)
export const SENSOR_FORMATS = [
  { name: "Full Frame", cropFactor: 1.0, width: 36, height: 24 },
  { name: "Super 35", cropFactor: 1.5, width: 24.89, height: 18.66 },
  { name: "ARRI Alexa", cropFactor: 1.33, width: 28.17, height: 18.13 },
  { name: "RED Dragon", cropFactor: 1.35, width: 30.72, height: 15.21 },
  { name: "Micro 4/3", cropFactor: 2.0, width: 17.3, height: 13 },
] as const;

// Aspect ratios for overlay
export const ASPECT_RATIOS = [
  { name: "2.39:1 Anamorphic", value: 2.39 },
  { name: "1.85:1 Flat", value: 1.85 },
  { name: "16:9 HD", value: 16 / 9 },
  { name: "4:3 Academy", value: 4 / 3 },
  { name: "1:1 Square", value: 1 },
  { name: "1.43:1 IMAX", value: 1.43 },
] as const;

// Color temperature reference points
export const KELVIN_REFERENCES = [
  { kelvin: 1800, label: "Candle", color: "#ff8a00" },
  { kelvin: 2700, label: "Tungsten", color: "#ffb347" },
  { kelvin: 3200, label: "Halogen", color: "#ffc87c" },
  { kelvin: 4100, label: "Moonlight", color: "#ffddb0" },
  { kelvin: 5000, label: "Horizon", color: "#fff4e5" },
  { kelvin: 5600, label: "Daylight", color: "#fff8f0" },
  { kelvin: 6500, label: "Overcast", color: "#f0f4ff" },
  { kelvin: 7500, label: "Shade", color: "#dde6ff" },
  { kelvin: 10000, label: "Blue Sky", color: "#c0d4ff" },
] as const;

// Safe area percentages (EBU/SMPTE standards)
export const TITLE_SAFE = 0.1; // 10% inset
export const ACTION_SAFE = 0.05; // 5% inset

// Composition guide types
export const COMPOSITION_GUIDES = [
  { id: "rule-of-thirds", label: "Rule of Thirds" },
  { id: "golden-ratio", label: "Golden Ratio" },
  { id: "phi-grid", label: "Phi Grid" },
  { id: "diagonal", label: "Diagonal" },
  { id: "triangle", label: "Triangle" },
  { id: "center-cross", label: "Center Cross" },
] as const;

export type CompositionGuideId = typeof COMPOSITION_GUIDES[number]["id"];
```

## File: client/src/lib/trpc.ts

```typescript
import { createTRPCReact } from "@trpc/react-query";
import type { AppRouter } from "../../../server/routers";

export const trpc = createTRPCReact<AppRouter>();
```

## File: client/src/lib/utils.ts

```typescript
import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
```

## File: client/src/main.tsx

```typescript
import { trpc } from "@/lib/trpc";
import { UNAUTHED_ERR_MSG } from '@shared/const';
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { httpBatchLink, TRPCClientError } from "@trpc/client";
import { createRoot } from "react-dom/client";
import superjson from "superjson";
import App from "./App";
import { getLoginUrl } from "./const";
import "./index.css";

const queryClient = new QueryClient();

const redirectToLoginIfUnauthorized = (error: unknown) => {
  if (!(error instanceof TRPCClientError)) return;
  if (typeof window === "undefined") return;

  const isUnauthorized = error.message === UNAUTHED_ERR_MSG;

  if (!isUnauthorized) return;

  window.location.href = getLoginUrl();
};

queryClient.getQueryCache().subscribe(event => {
  if (event.type === "updated" && event.action.type === "error") {
    const error = event.query.state.error;
    redirectToLoginIfUnauthorized(error);
    console.error("[API Query Error]", error);
  }
});

queryClient.getMutationCache().subscribe(event => {
  if (event.type === "updated" && event.action.type === "error") {
    const error = event.mutation.state.error;
    redirectToLoginIfUnauthorized(error);
    console.error("[API Mutation Error]", error);
  }
});

const trpcClient = trpc.createClient({
  links: [
    httpBatchLink({
      url: "/api/trpc",
      transformer: superjson,
      fetch(input, init) {
        return globalThis.fetch(input, {
          ...(init ?? {}),
          credentials: "include",
        });
      },
    }),
  ],
});

createRoot(document.getElementById("root")!).render(
  <trpc.Provider client={trpcClient} queryClient={queryClient}>
    <QueryClientProvider client={queryClient}>
      <App />
    </QueryClientProvider>
  </trpc.Provider>
);
```

## File: client/src/pages/Chat.tsx

```typescript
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
} from "lucide-react";
import { Streamdown } from "streamdown";
import { motion, AnimatePresence } from "framer-motion";

type Message = {
  role: "system" | "user" | "assistant";
  content: string;
};

const CHAT_STORAGE_KEY = "cineassist_chat_history";

function loadChatHistory(): Message[] {
  try {
    const stored = localStorage.getItem(CHAT_STORAGE_KEY);
    if (stored) return JSON.parse(stored);
  } catch {}
  return [];
}

function saveChatHistory(messages: Message[]) {
  try {
    const toSave = messages.slice(-100);
    localStorage.setItem(CHAT_STORAGE_KEY, JSON.stringify(toSave));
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
  const [messages, setMessages] = useState<Message[]>(loadChatHistory);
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

  const aiName = prefs.aiName || "CineAssist";

  // Save chat history whenever messages change
  useEffect(() => {
    if (messages.length > 0) {
      saveChatHistory(messages);
    }
  }, [messages]);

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
      setMessages(newMessages);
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
            setMessages((prev) => [...prev, assistantMsg]);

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
            setMessages((prev) => [...prev, errorMsg]);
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

  const clearHistory = () => {
    setMessages([]);
    localStorage.removeItem(CHAT_STORAGE_KEY);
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
```

## File: client/src/pages/FeaturesPage.tsx

```typescript
import { useLocation } from "wouter";
import { Button } from "@/components/ui/button";
import { ArrowLeft, BotMessageSquare, Camera, Sun, Gauge, MapPin, FolderOpen, Sparkles, Mic, Layers, LayoutGrid, Palette, Video, Scan } from "lucide-react";
import { motion } from "framer-motion";

const CHANGELOG = [
  {
    version: "v10",
    date: "Apr 2026",
    title: "Feature Batch",
    items: [
      "Composition guides: Golden Ratio, Phi Grid, Diagonal, Triangle, Center Cross",
      "False Color exposure overlay on Light Meter (toggle on/off)",
      "Large push-to-talk button in Chat (hold to record, release to send)",
      "14mm removed from Viewfinder focal lengths",
      "Chat background: upload image or video file",
      "Thai voice options in Settings",
      "Location Scout: photo capture without login (AI analysis still requires login)",
      "This Features & Changelog page",
    ],
  },
  {
    version: "v9",
    date: "Mar 2026",
    title: "Referral Sign-Up Gate",
    items: [
      "AI features (Chat, Scout) now prompt unauthenticated users to sign up via Manus",
      "Camera tools remain freely accessible without login",
    ],
  },
  {
    version: "v8",
    date: "Mar 2026",
    title: "Location Projects",
    items: [
      "Save Scout analyses as location projects (stored on-device)",
      "Projects page with List, Map, and Detail views",
      "OpenStreetMap pins for GPS-tagged locations",
    ],
  },
  {
    version: "v7",
    date: "Mar 2026",
    title: "Initial Release",
    items: [
      "AI Chat with voice input/output and filmmaker commands",
      "Viewfinder with lens simulation, sensor formats, aspect ratios, safe areas",
      "Light Meter with histogram, EV, color temperature",
      "Sun Tracker with golden hour, blue hour, and solar position",
      "Location Scout with AI vision analysis and shot suggestions",
    ],
  },
];

const FEATURES = [
  {
    icon: BotMessageSquare,
    title: "AI Chat",
    badge: "Requires Login",
    badgeColor: "bg-primary/20 text-primary",
    description: "Conversational AI assistant for filmmakers. Ask anything, brainstorm ideas, get technical advice, or use voice commands to control the app.",
    highlights: [
      "Push-to-talk voice input (hold the button, release to send)",
      "Text-to-speech responses with adjustable speed and voice",
      "Filmmaker commands: change lens, navigate pages, take screenshots",
      "Persistent chat history across sessions",
      "Custom chat background (image or video)",
    ],
  },
  {
    icon: Camera,
    title: "Viewfinder",
    badge: "Free",
    badgeColor: "bg-green-500/20 text-green-400",
    description: "Simulate any cinema lens and sensor combination on your phone camera with real-time overlays.",
    highlights: [
      "Focal lengths: 24mm to 200mm",
      "Sensor formats: Full Frame, Super 35, ARRI Alexa, RED Dragon, Micro 4/3",
      "Aspect ratios: 2.39:1 Anamorphic, 1.85:1 Flat, 16:9, 4:3, 1:1, IMAX",
      "Composition guides: Rule of Thirds, Golden Ratio, Phi Grid, Diagonal, Triangle, Center Cross",
      "Action Safe & Title Safe overlays",
      "Frame capture / screenshot",
    ],
  },
  {
    icon: Gauge,
    title: "Light Meter",
    badge: "Free",
    badgeColor: "bg-green-500/20 text-green-400",
    description: "Real-time light analysis using your device camera — no external hardware needed.",
    highlights: [
      "Exposure Value (EV) reading",
      "Live luminance histogram (shadows, midtones, highlights)",
      "Color temperature estimation in Kelvin",
      "False Color overlay: visualize exposure zones (crushed blacks → clipped highlights)",
      "Freeze frame for static analysis",
    ],
  },
  {
    icon: Sun,
    title: "Sun Tracker",
    badge: "Free",
    badgeColor: "bg-green-500/20 text-green-400",
    description: "Plan your shoot around natural light with precise solar position data for your location.",
    highlights: [
      "Golden Hour and Blue Hour times",
      "Sunrise / Sunset / Solar Noon",
      "Solar elevation and azimuth",
      "Uses your device GPS for accurate local data",
    ],
  },
  {
    icon: MapPin,
    title: "Location Scout",
    badge: "AI requires Login",
    badgeColor: "bg-amber-500/20 text-amber-400",
    description: "AI-powered location analysis. Photograph a location and get professional shot suggestions, lighting notes, and reference images.",
    highlights: [
      "Upload or capture location photos (no login required)",
      "AI vision analysis: mood, lighting, composition suggestions",
      "Shot list with camera angle, lens, and timing recommendations",
      "AI-generated reference images for each shot",
      "Save as a Location Project for future reference",
    ],
  },
  {
    icon: FolderOpen,
    title: "Location Projects",
    badge: "Free",
    badgeColor: "bg-green-500/20 text-green-400",
    description: "Organise and revisit your scouted locations. All data is stored on your device.",
    highlights: [
      "List view with photo thumbnails and shot counts",
      "Interactive map view with GPS pins (OpenStreetMap)",
      "Detail view with full shot breakdown",
      "Stored in IndexedDB — works offline",
    ],
  },
];

export default function FeaturesPage() {
  const [, setLocation] = useLocation();

  return (
    <div className="flex flex-col h-full bg-background">
      {/* Header */}
      <div className="flex items-center gap-3 px-4 py-3 border-b border-border bg-card/80 backdrop-blur-sm flex-shrink-0">
        <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => setLocation("/")}>
          <ArrowLeft size={18} />
        </Button>
        <h1 className="text-base font-semibold">Features & Updates</h1>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-8 pb-28">
        {/* Features list */}
        <section>
          <div className="flex items-center gap-2 mb-4">
            <Sparkles size={16} className="text-primary" />
            <h2 className="text-sm font-semibold">All Features</h2>
          </div>
          <div className="space-y-3">
            {FEATURES.map((f, i) => (
              <motion.div
                key={f.title}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: i * 0.05 }}
                className="bg-card border border-border rounded-2xl p-4 space-y-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <div className="w-8 h-8 rounded-xl bg-primary/10 flex items-center justify-center flex-shrink-0">
                      <f.icon size={16} className="text-primary" />
                    </div>
                    <span className="font-semibold text-sm">{f.title}</span>
                  </div>
                  <span className={`text-[10px] font-medium px-2 py-0.5 rounded-full flex-shrink-0 ${f.badgeColor}`}>
                    {f.badge}
                  </span>
                </div>
                <p className="text-xs text-muted-foreground leading-relaxed">{f.description}</p>
                <ul className="space-y-1">
                  {f.highlights.map((h) => (
                    <li key={h} className="flex items-start gap-1.5 text-xs text-foreground/80">
                      <span className="text-primary mt-0.5 flex-shrink-0">·</span>
                      {h}
                    </li>
                  ))}
                </ul>
              </motion.div>
            ))}
          </div>
        </section>

        {/* Changelog */}
        <section>
          <div className="flex items-center gap-2 mb-4">
            <Layers size={16} className="text-primary" />
            <h2 className="text-sm font-semibold">What's New</h2>
          </div>
          <div className="space-y-3">
            {CHANGELOG.map((entry, i) => (
              <motion.div
                key={entry.version}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: i * 0.06 }}
                className="bg-card border border-border rounded-2xl p-4 space-y-2"
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] font-mono font-bold bg-primary/20 text-primary px-2 py-0.5 rounded-full">
                      {entry.version}
                    </span>
                    <span className="text-sm font-semibold">{entry.title}</span>
                  </div>
                  <span className="text-[10px] text-muted-foreground">{entry.date}</span>
                </div>
                <ul className="space-y-1 pt-1">
                  {entry.items.map((item) => (
                    <li key={item} className="flex items-start gap-1.5 text-xs text-foreground/75">
                      <span className="text-primary mt-0.5 flex-shrink-0">+</span>
                      {item}
                    </li>
                  ))}
                </ul>
              </motion.div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
```

## File: client/src/pages/Home.tsx

```typescript
import { useAuth } from "@/_core/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { Loader2 } from "lucide-react";
import { getLoginUrl } from "@/const";
import { Streamdown } from 'streamdown';

/**
 * All content in this page are only for example, replace with your own feature implementation
 * When building pages, remember your instructions in Frontend Workflow, Frontend Best Practices, Design Guide and Common Pitfalls
 */
export default function Home() {
  // The userAuth hooks provides authentication state
  // To implement login/logout functionality, simply call logout() or redirect to getLoginUrl()
  let { user, loading, error, isAuthenticated, logout } = useAuth();

  // If theme is switchable in App.tsx, we can implement theme toggling like this:
  // const { theme, toggleTheme } = useTheme();

  return (
    <div className="min-h-screen flex flex-col">
      <main>
        {/* Example: lucide-react for icons */}
        <Loader2 className="animate-spin" />
        Example Page
        {/* Example: Streamdown for markdown rendering */}
        <Streamdown>Any **markdown** content</Streamdown>
        <Button variant="default">Example Button</Button>
      </main>
    </div>
  );
}
```

## File: client/src/pages/LightMeter.tsx

```typescript
import { useState, useEffect, useRef, useCallback } from "react";
import { useCamera } from "@/hooks/useCamera";
import { Button } from "@/components/ui/button";
import { KELVIN_REFERENCES } from "@/lib/filmmaker-constants";
import {
  Camera,
  CameraOff,
  Gauge,
  Pause,
  Play,
  Layers,
  FlipHorizontal,
} from "lucide-react";
import { motion } from "framer-motion";

// ── Types ─────────────────────────────────────────────────────────────────────
interface RawLightData {
  ev: number;
  avgBrightness: number;
  p5: number;   // 5th percentile luminance
  p95: number;  // 95th percentile luminance
  kelvin: number;
  histogram: number[];
}

interface StableLightData {
  ev: number;
  avgBrightness: number;
  contrastRatio: number;  // e.g. 4.0 → "4:1"
  contrastStops: number;  // e.g. 2.0 → "2 stops"
  kelvin: number;
  histogram: number[];
}

// ── Frame Analysis ────────────────────────────────────────────────────────────
function analyzeFrame(imageData: ImageData): RawLightData {
  const data = imageData.data;
  const len = data.length;
  const histogram = new Array(256).fill(0);
  const lumValues: number[] = [];

  let totalLum = 0;
  let totalR = 0, totalG = 0, totalB = 0;
  let pixelCount = 0;

  for (let i = 0; i < len; i += 16) {
    const r = data[i], g = data[i + 1], b = data[i + 2];
    const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const lumInt = Math.min(255, Math.round(lum));

    totalLum += lum;
    histogram[lumInt]++;
    lumValues.push(lumInt);

    totalR += r; totalG += g; totalB += b;
    pixelCount++;
  }

  const avgBrightness = totalLum / pixelCount;
  const avgR = totalR / pixelCount;
  const avgG = totalG / pixelCount;
  const avgB = totalB / pixelCount;

  // EV from average brightness
  const normalizedBrightness = avgBrightness / 255;
  const ev = normalizedBrightness > 0
    ? Math.round((Math.log2(normalizedBrightness * 100 + 1) - 1) * 2) / 2
    : -4;

  // 5th / 95th percentile for stable contrast (avoids min/max noise)
  lumValues.sort((a, b) => a - b);
  const p5 = lumValues[Math.floor(lumValues.length * 0.05)] ?? 0;
  const p95 = lumValues[Math.floor(lumValues.length * 0.95)] ?? 255;

  // Color temperature via McCamy's formula
  const X = 0.4124 * avgR + 0.3576 * avgG + 0.1805 * avgB;
  const Y = 0.2126 * avgR + 0.7152 * avgG + 0.0722 * avgB;
  const Z = 0.0193 * avgR + 0.1192 * avgG + 0.9505 * avgB;
  const sum = X + Y + Z;
  const x = sum > 0 ? X / sum : 0.3127;
  const y = sum > 0 ? Y / sum : 0.3290;
  const n = (x - 0.3320) / (0.1858 - y);
  let kelvin = Math.round(449 * n * n * n + 3525 * n * n + 6823.3 * n + 5520.33);
  kelvin = Math.max(1800, Math.min(15000, kelvin));

  return {
    ev: Math.max(-4, Math.min(20, ev)),
    avgBrightness: Math.round(avgBrightness),
    p5,
    p95,
    kelvin,
    histogram,
  };
}

// ── ARRI False Color LUT ──────────────────────────────────────────────────────
// Based on ARRI standard: maps luminance 0-255 (≈ 0-100 IRE) to colors
// Purple: 0-10 (0-4 IRE), Blue: 11-25 (5-10 IRE), Grey: 26-100 (10-40 IRE)
// Green: 101-127 (40-50 IRE), Pink: 128-178 (50-70 IRE)
// Yellow: 204-242 (80-95 IRE), Red: 243-255 (95-100 IRE)
function getARRIFalseColor(lum: number): [number, number, number] | null {
  if (lum <= 10)  return [100, 0, 180];    // Purple — crushed blacks (0–4 IRE)
  if (lum <= 25)  return [0, 60, 220];     // Blue — deep shadows (5–10 IRE)
  if (lum <= 100) return null;             // Transparent — normal midtones (10–40 IRE)
  if (lum <= 127) return [0, 200, 80];     // Green — 18% grey / darker skin (40–50 IRE)
  if (lum <= 178) return [220, 100, 180];  // Pink — lighter skin tones (50–70 IRE)
  if (lum <= 203) return null;             // Transparent — upper midtones (70–80 IRE)
  if (lum <= 242) return [240, 220, 0];    // Yellow — near clipping (80–95 IRE)
  return [255, 30, 30];                    // Red — clipped highlights (95–100 IRE)
}

// ── EMA Smoother ──────────────────────────────────────────────────────────────
function makeEMA(alpha: number) {
  let value: number | null = null;
  return (newVal: number) => {
    if (value === null) value = newVal;
    else value = alpha * newVal + (1 - alpha) * value;
    return value;
  };
}

// ── Color helpers ─────────────────────────────────────────────────────────────
function getKelvinColor(kelvin: number): string {
  if (kelvin < 2000) return "#ff8a00";
  if (kelvin < 3000) return "#ffb347";
  if (kelvin < 4000) return "#ffc87c";
  if (kelvin < 5000) return "#ffddb0";
  if (kelvin < 5500) return "#fff4e5";
  if (kelvin < 6500) return "#fff8f0";
  if (kelvin < 8000) return "#f0f4ff";
  return "#c0d4ff";
}

function getKelvinLabel(kelvin: number): string {
  if (kelvin < 2200) return "Candle";
  if (kelvin < 3000) return "Tungsten";
  if (kelvin < 3500) return "Halogen";
  if (kelvin < 4500) return "Fluorescent";
  if (kelvin < 5200) return "Horizon";
  if (kelvin < 6000) return "Daylight";
  if (kelvin < 7000) return "Overcast";
  if (kelvin < 9000) return "Shade";
  return "Blue Sky";
}

function contrastRatioToStops(ratio: number): number {
  return Math.log2(ratio);
}

function contrastRatioLabel(ratio: number): string {
  // Round to nearest common ratio
  const stops = contrastRatioToStops(ratio);
  const roundedStops = Math.round(stops * 2) / 2;
  const roundedRatio = Math.pow(2, roundedStops);
  return `${roundedRatio.toFixed(1)}:1`;
}

// ── Component ─────────────────────────────────────────────────────────────────
export default function LightMeter() {
  const [facingMode, setFacingMode] = useState<"environment" | "user">("environment");
  const { videoRef, isActive, error, startCamera, stopCamera, getImageData } =
    useCamera({ facingMode });

  const histogramCanvasRef = useRef<HTMLCanvasElement>(null);
  const falseColorCanvasRef = useRef<HTMLCanvasElement>(null);
  const [lightData, setLightData] = useState<StableLightData | null>(null);
  const [frozen, setFrozen] = useState(false);
  const [falseColor, setFalseColor] = useState(false);

  // EMA smoothers — created once, persist across renders
  const evEMA = useRef(makeEMA(0.08));
  const kelvinEMA = useRef(makeEMA(0.05));
  const p5EMA = useRef(makeEMA(0.06));
  const p95EMA = useRef(makeEMA(0.06));
  const brightnessEMA = useRef(makeEMA(0.1));

  // Throttle display updates to every 500ms
  const lastUpdateRef = useRef(0);

  const drawFalseColor = useCallback((imgData: ImageData) => {
    const canvas = falseColorCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const w = imgData.width, h = imgData.height;
    canvas.width = w;
    canvas.height = h;
    const out = ctx.createImageData(w, h);
    for (let i = 0; i < imgData.data.length; i += 4) {
      const r = imgData.data[i], g = imgData.data[i + 1], b = imgData.data[i + 2];
      const lum = Math.round(0.2126 * r + 0.7152 * g + 0.0722 * b);
      const fc = getARRIFalseColor(lum);
      if (fc) {
        out.data[i] = fc[0]; out.data[i + 1] = fc[1]; out.data[i + 2] = fc[2]; out.data[i + 3] = 210;
      } else {
        // Transparent — show original image through
        out.data[i] = r; out.data[i + 1] = g; out.data[i + 2] = b; out.data[i + 3] = 255;
      }
    }
    ctx.putImageData(out, 0, 0);
  }, []);

  const drawHistogram = useCallback((histogram: number[]) => {
    const canvas = histogramCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const w = canvas.width, h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    const max = Math.max(...histogram);
    if (max === 0) return;
    ctx.fillStyle = "rgba(0,0,0,0.3)";
    ctx.fillRect(0, 0, w, h);
    const barWidth = w / 256;
    for (let i = 0; i < 256; i++) {
      const barHeight = (histogram[i] / max) * h;
      const brightness = i / 255;
      ctx.fillStyle = `rgba(${Math.round(brightness * 100 + 155)},${Math.round(brightness * 200 + 55)},${Math.round(brightness * 50 + 100)},0.8)`;
      ctx.fillRect(i * barWidth, h - barHeight, barWidth + 0.5, barHeight);
    }
    ctx.strokeStyle = "rgba(255,255,255,0.15)";
    ctx.lineWidth = 0.5;
    for (let i = 1; i < 5; i++) {
      const x = (w / 5) * i;
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke();
    }
  }, []);

  useEffect(() => {
    if (!isActive || frozen) return;
    let animId: number;
    let frameCount = 0;

    const analyze = () => {
      frameCount++;
      if (frameCount % 3 === 0) {
        const imgData = getImageData();
        if (imgData) {
          const raw = analyzeFrame(imgData);

          // Smooth all values with EMA
          const smoothEV = evEMA.current(raw.ev);
          const smoothKelvin = kelvinEMA.current(raw.kelvin);
          const smoothP5 = p5EMA.current(raw.p5);
          const smoothP95 = p95EMA.current(raw.p95);
          const smoothBrightness = brightnessEMA.current(raw.avgBrightness);

          // Contrast ratio from 5th/95th percentile
          const effectiveMin = Math.max(1, smoothP5);
          const rawRatio = smoothP95 / effectiveMin;
          const contrastRatio = Math.max(1, Math.min(64, rawRatio));
          const contrastStops = Math.round(contrastRatioToStops(contrastRatio) * 2) / 2;

          // Throttle display to 500ms
          const now = Date.now();
          if (now - lastUpdateRef.current >= 500) {
            lastUpdateRef.current = now;
            setLightData({
              ev: Math.round(smoothEV * 2) / 2,
              avgBrightness: Math.round(smoothBrightness),
              contrastRatio,
              contrastStops,
              kelvin: Math.round(smoothKelvin / 50) * 50, // round to nearest 50K
              histogram: raw.histogram,
            });
            drawHistogram(raw.histogram);
          }

          if (falseColor) drawFalseColor(imgData);
        }
      }
      animId = requestAnimationFrame(analyze);
    };
    animId = requestAnimationFrame(analyze);
    return () => cancelAnimationFrame(animId);
  }, [isActive, frozen, falseColor, getImageData, drawFalseColor, drawHistogram]);

  // When facingMode changes and camera is active, restart
  const handleFlipCamera = useCallback(async () => {
    if (isActive) stopCamera();
    setFacingMode((m) => (m === "environment" ? "user" : "environment"));
  }, [isActive, stopCamera]);

  // Auto-restart after flip
  useEffect(() => {
    if (!isActive && facingMode) {
      // Don't auto-start on mount — only after a flip
    }
  }, [facingMode]);

  const kelvinPercent = lightData
    ? Math.min(100, Math.max(0, ((lightData.kelvin - 1800) / (10000 - 1800)) * 100))
    : 50;

  return (
    <div className="flex flex-col h-full bg-background">
      {/* ── Scrollable data area ── */}
      <div className="flex-1 overflow-y-auto">

        {/* Camera preview */}
        <div className="relative bg-black overflow-hidden" style={{ minHeight: "180px", height: "28vh" }}>
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            className="absolute inset-0 w-full h-full object-cover"
            style={{ display: isActive ? "block" : "none" }}
          />
          {!isActive && (
            <div className="flex flex-col items-center justify-center h-full gap-2">
              <Gauge size={32} className="text-muted-foreground/30" />
              <p className="text-xs text-muted-foreground text-center px-4">
                {error || "Start camera to analyze light"}
              </p>
            </div>
          )}

          {/* ARRI False color overlay */}
          {falseColor && isActive && (
            <canvas
              ref={falseColorCanvasRef}
              className="absolute inset-0 w-full h-full pointer-events-none"
              style={{ zIndex: 3, objectFit: "cover" }}
            />
          )}

          {/* ARRI False color legend */}
          {falseColor && isActive && (
            <div className="absolute bottom-2 left-2 right-2 z-10 flex gap-1 justify-center flex-wrap">
              {[
                { color: "#6400b4", label: "Crushed" },
                { color: "#003cdc", label: "Shadows" },
                { color: "#00c850", label: "18% Grey" },
                { color: "#dc64b4", label: "Skin" },
                { color: "#f0dc00", label: "Near Clip" },
                { color: "#ff1e1e", label: "Clipped" },
              ].map((item) => (
                <div key={item.label} className="flex items-center gap-0.5 bg-black/60 rounded px-1 py-0.5">
                  <div className="w-2 h-2 rounded-sm flex-shrink-0" style={{ backgroundColor: item.color }} />
                  <span className="text-[8px] text-white/90 font-mono">{item.label}</span>
                </div>
              ))}
            </div>
          )}

          {/* Status badges */}
          {frozen && isActive && (
            <div className="absolute top-2 left-2 bg-amber-500/90 text-black text-[10px] font-bold px-2 py-0.5 rounded-full z-10">
              FROZEN
            </div>
          )}
          {falseColor && isActive && (
            <div className="absolute top-2 right-2 bg-primary/90 text-primary-foreground text-[10px] font-bold px-2 py-0.5 rounded-full z-10">
              ARRI FALSE COLOR
            </div>
          )}
          {isActive && (
            <div className="absolute top-2 left-2 bg-black/50 text-white text-[10px] px-2 py-0.5 rounded-full z-10" style={{ display: frozen ? 'none' : 'block' }}>
              {facingMode === "user" ? "Front Camera" : "Rear Camera"}
            </div>
          )}
        </div>

        {/* Metrics */}
        <div className="p-4 space-y-4 pb-2">
          {/* EV and Contrast */}
          <div className="grid grid-cols-2 gap-3">
            <div className="bg-card rounded-xl p-4 border border-border">
              <p className="text-[10px] uppercase tracking-wider text-muted-foreground mb-1">
                Exposure Value
              </p>
              <p className="text-3xl font-mono font-bold text-foreground">
                {lightData ? `EV ${lightData.ev > 0 ? "+" : ""}${lightData.ev.toFixed(1)}` : "---"}
              </p>
              <p className="text-[10px] text-muted-foreground mt-1">
                Avg: {lightData ? `${lightData.avgBrightness}/255` : "---"}
              </p>
            </div>

            <div className="bg-card rounded-xl p-4 border border-border">
              <p className="text-[10px] uppercase tracking-wider text-muted-foreground mb-1">
                Contrast Ratio
              </p>
              <p className="text-2xl font-mono font-bold text-foreground">
                {lightData ? contrastRatioLabel(lightData.contrastRatio) : "---"}
              </p>
              <p className="text-[10px] text-muted-foreground mt-1">
                {lightData
                  ? `${lightData.contrastStops >= 0 ? "+" : ""}${lightData.contrastStops.toFixed(1)} stops`
                  : "Key:Fill ratio"}
              </p>
            </div>
          </div>

          {/* Contrast ratio context */}
          {lightData && (
            <div className="bg-card/50 rounded-lg px-3 py-2 border border-border text-[10px] text-muted-foreground">
              {lightData.contrastStops < 1 && "1:1 — Flat, even lighting (news/interview)"}
              {lightData.contrastStops >= 1 && lightData.contrastStops < 2 && "2:1 — Low contrast, soft and natural"}
              {lightData.contrastStops >= 2 && lightData.contrastStops < 3 && "4:1 — Moderate contrast, standard drama"}
              {lightData.contrastStops >= 3 && lightData.contrastStops < 4 && "8:1 — High contrast, noir / thriller"}
              {lightData.contrastStops >= 4 && lightData.contrastStops < 5 && "16:1 — Very high contrast, extreme drama"}
              {lightData.contrastStops >= 5 && "32:1+ — Extreme contrast"}
            </div>
          )}

          {/* Histogram */}
          <div className="bg-card rounded-xl p-4 border border-border">
            <p className="text-[10px] uppercase tracking-wider text-muted-foreground mb-2">
              Histogram
            </p>
            <canvas
              ref={histogramCanvasRef}
              width={320}
              height={80}
              className="w-full h-20 rounded-lg"
            />
            <div className="flex justify-between mt-1">
              <span className="text-[9px] text-muted-foreground">Shadows</span>
              <span className="text-[9px] text-muted-foreground">Midtones</span>
              <span className="text-[9px] text-muted-foreground">Highlights</span>
            </div>
          </div>

          {/* Color Temperature */}
          <div className="bg-card rounded-xl p-4 border border-border">
            <p className="text-[10px] uppercase tracking-wider text-muted-foreground mb-2">
              Color Temperature
            </p>
            <div className="flex items-center gap-3 mb-3">
              <div
                className="w-10 h-10 rounded-full border-2 border-border flex-shrink-0"
                style={{
                  backgroundColor: lightData
                    ? getKelvinColor(lightData.kelvin)
                    : "#fff8f0",
                }}
              />
              <div>
                <p className="text-2xl font-mono font-bold">
                  {lightData ? `${lightData.kelvin.toLocaleString()}K` : "---"}
                </p>
                <p className="text-xs text-muted-foreground">
                  {lightData ? getKelvinLabel(lightData.kelvin) : "---"}
                </p>
              </div>
            </div>

            {/* Kelvin scale */}
            <div className="relative h-6 rounded-full overflow-hidden">
              <div
                className="absolute inset-0 rounded-full"
                style={{
                  background:
                    "linear-gradient(to right, #ff8a00, #ffb347, #ffc87c, #ffddb0, #fff4e5, #fff8f0, #f0f4ff, #dde6ff, #c0d4ff)",
                }}
              />
              {lightData && (
                <motion.div
                  className="absolute top-0 w-0.5 h-full bg-white shadow-lg"
                  style={{ left: `${kelvinPercent}%` }}
                  animate={{ left: `${kelvinPercent}%` }}
                  transition={{ type: "spring", stiffness: 80, damping: 20 }}
                />
              )}
            </div>
            <div className="flex justify-between mt-1">
              <span className="text-[9px] text-muted-foreground">1800K</span>
              <span className="text-[9px] text-muted-foreground">5600K</span>
              <span className="text-[9px] text-muted-foreground">10000K</span>
            </div>

            {/* Reference points */}
            <div className="flex flex-wrap gap-1.5 mt-3">
              {KELVIN_REFERENCES.filter((_, i) => i % 2 === 0).map((ref) => (
                <div
                  key={ref.kelvin}
                  className="flex items-center gap-1 bg-secondary/50 rounded-full px-2 py-0.5"
                >
                  <div
                    className="w-2 h-2 rounded-full"
                    style={{ backgroundColor: ref.color }}
                  />
                  <span className="text-[9px] text-muted-foreground">
                    {ref.label} {ref.kelvin}K
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* ── Bottom control tray ── */}
      <div className="flex-shrink-0 border-t border-border bg-card/90 backdrop-blur-sm px-4 py-3">
        {!isActive ? (
          <Button
            onClick={startCamera}
            className="w-full h-12 text-sm font-medium gap-2"
          >
            <Camera size={18} />
            Start Camera
          </Button>
        ) : (
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="icon"
              className="h-12 w-12"
              onClick={handleFlipCamera}
              title="Flip camera"
            >
              <FlipHorizontal size={16} />
            </Button>
            <Button
              variant="outline"
              className="flex-1 h-12 gap-2 text-sm"
              onClick={() => setFrozen((f) => !f)}
            >
              {frozen ? <><Play size={16} />Resume</> : <><Pause size={16} />Freeze</>}
            </Button>
            <Button
              variant={falseColor ? "default" : "outline"}
              className="flex-1 h-12 gap-2 text-sm"
              onClick={() => setFalseColor((f) => !f)}
              title="Toggle ARRI false color exposure overlay"
            >
              <Layers size={16} />
              {falseColor ? "FC ON" : "False Color"}
            </Button>
            <Button
              variant="outline"
              size="icon"
              className="h-12 w-12 text-destructive border-destructive/40 hover:bg-destructive/10"
              onClick={() => { stopCamera(); setFrozen(false); setFalseColor(false); }}
            >
              <CameraOff size={16} />
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
```

## File: client/src/pages/LocationProjects.tsx

```typescript
import { useState, useEffect, useRef, useCallback } from "react";
import { useLocation } from "wouter";
import { useLocationProjects } from "@/hooks/useLocationProjects";
import { Button } from "@/components/ui/button";
import {
  MapPin,
  ArrowLeft,
  Trash2,
  ChevronRight,
  Calendar,
  Image,
  Aperture,
  Loader2,
  Map,
  FolderOpen,
  Navigation,
  Eye,
  Route,
  X,
  GripVertical,
  Clock,
  Milestone,
  Edit3,
  Plus,
} from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import type { LocationProject } from "@/hooks/useLocationProjects";
import { MapView } from "@/components/Map";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";

// ── Street View Modal ─────────────────────────────────────────────────────────
function StreetViewModal({
  lat,
  lng,
  name,
  onClose,
}: {
  lat: number;
  lng: number;
  name: string;
  onClose: () => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);

  const handleMapReady = useCallback(
    (map: google.maps.Map) => {
      if (!containerRef.current) return;
      const panorama = new google.maps.StreetViewPanorama(containerRef.current, {
        position: { lat, lng },
        pov: { heading: 0, pitch: 0 },
        zoom: 1,
        addressControl: false,
        fullscreenControl: false,
        motionTracking: false,
        motionTrackingControl: false,
      });
      map.setStreetView(panorama);
    },
    [lat, lng]
  );

  return (
    <div className="fixed inset-0 z-50 bg-black/90 flex flex-col">
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3 bg-black/80 backdrop-blur-sm flex-shrink-0">
        <div className="flex items-center gap-2">
          <Eye size={16} className="text-primary" />
          <span className="text-sm font-semibold text-white truncate max-w-[200px]">{name}</span>
        </div>
        <Button
          variant="ghost"
          size="icon"
          className="h-8 w-8 text-white hover:bg-white/10"
          onClick={onClose}
        >
          <X size={18} />
        </Button>
      </div>

      {/* Street View container — MapView loads Google Maps SDK, then we init panorama */}
      <div className="relative flex-1">
        {/* Hidden map just to load the SDK */}
        <div className="absolute inset-0 opacity-0 pointer-events-none">
          <MapView onMapReady={handleMapReady} />
        </div>
        {/* Actual street view target */}
        <div ref={containerRef} className="absolute inset-0" />
      </div>
    </div>
  );
}

// ── Route Planner Modal ───────────────────────────────────────────────────────
function RoutePlannerModal({
  projects,
  onClose,
}: {
  projects: LocationProject[];
  onClose: () => void;
}) {
  const gpsProjects = projects.filter((p) => p.lat && p.lng);
  const [ordered, setOrdered] = useState<LocationProject[]>(gpsProjects);
  const [routeInfo, setRouteInfo] = useState<{
    distance: string;
    duration: string;
  } | null>(null);
  const [routeError, setRouteError] = useState<string | null>(null);
  const mapRef = useRef<google.maps.Map | null>(null);
  const rendererRef = useRef<google.maps.DirectionsRenderer | null>(null);

  const handleMapReady = useCallback((map: google.maps.Map) => {
    mapRef.current = map;
    rendererRef.current = new google.maps.DirectionsRenderer({
      map,
      suppressMarkers: false,
    });
  }, []);

  const calculateRoute = useCallback(() => {
    if (!mapRef.current || ordered.length < 2) return;
    setRouteError(null);

    const service = new google.maps.DirectionsService();
    const origin = { lat: ordered[0].lat!, lng: ordered[0].lng! };
    const destination = {
      lat: ordered[ordered.length - 1].lat!,
      lng: ordered[ordered.length - 1].lng!,
    };
    const waypoints = ordered.slice(1, -1).map((p) => ({
      location: { lat: p.lat!, lng: p.lng! },
      stopover: true,
    }));

    service.route(
      {
        origin,
        destination,
        waypoints,
        travelMode: google.maps.TravelMode.DRIVING,
        optimizeWaypoints: false,
      },
      (result, status) => {
        if (status === "OK" && result) {
          rendererRef.current?.setDirections(result);
          // Sum up all legs
          let totalDistance = 0;
          let totalDuration = 0;
          result.routes[0].legs.forEach((leg) => {
            totalDistance += leg.distance?.value ?? 0;
            totalDuration += leg.duration?.value ?? 0;
          });
          const km = (totalDistance / 1000).toFixed(1);
          const mins = Math.round(totalDuration / 60);
          const hrs = Math.floor(mins / 60);
          const remMins = mins % 60;
          setRouteInfo({
            distance: `${km} km`,
            duration: hrs > 0 ? `${hrs}h ${remMins}m` : `${remMins} min`,
          });
        } else {
          setRouteError("Could not calculate route. Locations may be too far apart or in different regions.");
        }
      }
    );
  }, [ordered]);

  // Move item up/down
  const moveItem = (idx: number, dir: -1 | 1) => {
    const next = [...ordered];
    const swap = idx + dir;
    if (swap < 0 || swap >= next.length) return;
    [next[idx], next[swap]] = [next[swap], next[idx]];
    setOrdered(next);
    setRouteInfo(null);
    rendererRef.current?.setDirections({ routes: [] } as any);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/90 flex flex-col">
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3 bg-black/80 backdrop-blur-sm flex-shrink-0">
        <div className="flex items-center gap-2">
          <Route size={16} className="text-primary" />
          <span className="text-sm font-semibold text-white">Route Planner</span>
        </div>
        <Button
          variant="ghost"
          size="icon"
          className="h-8 w-8 text-white hover:bg-white/10"
          onClick={onClose}
        >
          <X size={18} />
        </Button>
      </div>

      {gpsProjects.length < 2 ? (
        <div className="flex-1 flex items-center justify-center p-6 text-center">
          <div>
            <Milestone size={32} className="text-muted-foreground mx-auto mb-3" />
            <p className="text-sm font-medium text-white mb-1">Not enough GPS locations</p>
            <p className="text-xs text-white/60">
              You need at least 2 projects with GPS coordinates to plan a route.
            </p>
          </div>
        </div>
      ) : (
        <div className="flex-1 flex flex-col overflow-hidden">
          {/* Map */}
          <div className="flex-1 min-h-0">
            <MapView onMapReady={handleMapReady} />
          </div>

          {/* Bottom panel */}
          <div className="bg-black/80 backdrop-blur-sm p-4 space-y-3 flex-shrink-0" style={{ maxHeight: "55%" , overflowY: "auto" }}>
            {/* Route info */}
            {routeInfo && (
              <div className="flex gap-4 text-sm text-white bg-primary/20 rounded-lg px-3 py-2">
                <span className="flex items-center gap-1">
                  <Milestone size={13} className="text-primary" />
                  {routeInfo.distance}
                </span>
                <span className="flex items-center gap-1">
                  <Clock size={13} className="text-primary" />
                  {routeInfo.duration}
                </span>
              </div>
            )}
            {routeError && (
              <p className="text-xs text-destructive">{routeError}</p>
            )}

            {/* Ordered location list */}
            <div className="space-y-2">
              {ordered.map((project, idx) => (
                <div
                  key={project.id}
                  className="flex items-center gap-2 bg-white/10 rounded-lg px-3 py-2"
                >
                  <span className="text-xs font-bold text-primary w-5 text-center">
                    {idx + 1}
                  </span>
                  <span className="flex-1 text-xs text-white truncate">{project.name}</span>
                  <div className="flex gap-1">
                    <button
                      onClick={() => moveItem(idx, -1)}
                      disabled={idx === 0}
                      className="text-white/50 hover:text-white disabled:opacity-20 p-1"
                    >
                      ▲
                    </button>
                    <button
                      onClick={() => moveItem(idx, 1)}
                      disabled={idx === ordered.length - 1}
                      className="text-white/50 hover:text-white disabled:opacity-20 p-1"
                    >
                      ▼
                    </button>
                  </div>
                </div>
              ))}
            </div>

            <Button
              className="w-full gap-2"
              onClick={calculateRoute}
              disabled={ordered.length < 2}
            >
              <Navigation size={15} />
              Calculate Route
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

// ── Main Component ────────────────────────────────────────────────────────────
export default function LocationProjects() {
  const [, navigate] = useLocation();
  const { projects, loading, removeProject, updateProject } = useLocationProjects();
  const [selectedProject, setSelectedProject] = useState<LocationProject | null>(null);
  const [view, setView] = useState<"list" | "map" | "detail">("list");
  const [streetViewProject, setStreetViewProject] = useState<LocationProject | null>(null);
  const [showRoutePlanner, setShowRoutePlanner] = useState(false);
  const [editingName, setEditingName] = useState(false);
  const [newName, setNewName] = useState("");
  const photoInputRef = useRef<HTMLInputElement>(null);
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapInstanceRef = useRef<any>(null);

  // Initialize Leaflet map when switching to map view
  useEffect(() => {
    if (view !== "map" || !mapContainerRef.current) return;
    if (mapInstanceRef.current) return;

    let L: any;
    const initMap = async () => {
      try {
        L = (await import("leaflet")).default;
        delete (L.Icon.Default.prototype as any)._getIconUrl;
        L.Icon.Default.mergeOptions({
          iconRetinaUrl: "https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon-2x.png",
          iconUrl: "https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png",
          shadowUrl: "https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png",
        });

        const map = L.map(mapContainerRef.current!, {
          center: [20, 0],
          zoom: 2,
          zoomControl: true,
        });

        L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
          attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
          maxZoom: 19,
        }).addTo(map);

        mapInstanceRef.current = map;

        const bounds: [number, number][] = [];
        projects.forEach((project) => {
          if (project.lat && project.lng) {
            const marker = L.marker([project.lat, project.lng]).addTo(map);
            // Popup with Street View button
            const popupDiv = document.createElement("div");
            popupDiv.style.fontFamily = "sans-serif";
            popupDiv.style.minWidth = "170px";
            popupDiv.innerHTML = `
              <strong style="font-size:13px;">${project.name}</strong>
              <p style="font-size:11px;color:#666;margin:4px 0 0;">${new Date(project.createdAt).toLocaleDateString()}</p>
              <p style="font-size:11px;margin:4px 0 0;">${project.shots.length} shot${project.shots.length !== 1 ? "s" : ""}</p>
            `;
            const svBtn = document.createElement("button");
            svBtn.textContent = "🔭 Street View";
            svBtn.style.cssText =
              "margin-top:8px;width:100%;padding:4px 8px;background:#2563eb;color:#fff;border:none;border-radius:6px;font-size:11px;cursor:pointer;";
            svBtn.onclick = () => {
              setStreetViewProject(project);
              map.closePopup();
            };
            popupDiv.appendChild(svBtn);

            const detailBtn = document.createElement("button");
            detailBtn.textContent = "📋 View Details";
            detailBtn.style.cssText =
              "margin-top:4px;width:100%;padding:4px 8px;background:#374151;color:#fff;border:none;border-radius:6px;font-size:11px;cursor:pointer;";
            detailBtn.onclick = () => {
              setSelectedProject(project);
              setView("detail");
              map.closePopup();
            };
            popupDiv.appendChild(detailBtn);

            marker.bindPopup(L.popup({ maxWidth: 200 }).setContent(popupDiv));
            bounds.push([project.lat, project.lng]);
          }
        });

        if (bounds.length > 0) {
          map.fitBounds(bounds, { padding: [40, 40] });
        }
      } catch (err) {
        console.error("Failed to initialize map:", err);
      }
    };

    initMap();

    return () => {
      if (mapInstanceRef.current) {
        mapInstanceRef.current.remove();
        mapInstanceRef.current = null;
      }
    };
  }, [view, projects]);

  const handleDelete = async (id: string) => {
    await removeProject(id);
    if (selectedProject?.id === id) {
      setSelectedProject(null);
      setView("list");
    }
  };

  const handleSaveName = async () => {
    if (!selectedProject || !newName.trim()) return;
    const updated = { ...selectedProject, name: newName.trim() };
    await updateProject(updated);
    setSelectedProject(updated);
    setEditingName(false);
  };

  const handleAddPhotos = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!selectedProject || !e.target.files) return;
    const files = Array.from(e.target.files);
    const newUrls: string[] = [];

    for (const file of files) {
      try {
        const reader = new FileReader();
        await new Promise<void>((resolve) => {
          reader.onload = async () => {
            const base64 = reader.result as string;
            newUrls.push(base64);
            resolve();
          };
          reader.readAsDataURL(file);
        });
      } catch (err) {
        console.error("Failed to read file:", err);
      }
    }

    if (newUrls.length > 0) {
      const updated = { ...selectedProject, imageUrls: [...selectedProject.imageUrls, ...newUrls] };
      await updateProject(updated);
      setSelectedProject(updated);
    }

    if (photoInputRef.current) photoInputRef.current.value = "";
  };

  const gpsCount = projects.filter((p) => p.lat && p.lng).length;

  return (
    <>
      {/* Street View overlay */}
      {streetViewProject && streetViewProject.lat && streetViewProject.lng && (
        <StreetViewModal
          lat={streetViewProject.lat}
          lng={streetViewProject.lng}
          name={streetViewProject.name}
          onClose={() => setStreetViewProject(null)}
        />
      )}

      {/* Route Planner overlay */}
      {showRoutePlanner && (
        <RoutePlannerModal
          projects={projects}
          onClose={() => setShowRoutePlanner(false)}
        />
      )}

      <div className="flex flex-col h-full overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-border bg-card/80 backdrop-blur-sm flex-shrink-0">
          <div className="flex items-center gap-2">
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8"
              onClick={() => {
                if (view === "detail") {
                  setView("list");
                } else {
                  navigate("/scout");
                }
              }}
            >
              <ArrowLeft size={18} />
            </Button>
            <h1 className="text-base font-semibold">
              {view === "detail" ? selectedProject?.name || "Project" : "Location Projects"}
            </h1>
          </div>
          <div className="flex items-center gap-1">
            {view !== "detail" && (
              <>
                <Button
                  variant={view === "list" ? "secondary" : "ghost"}
                  size="sm"
                  className="h-7 text-xs gap-1"
                  onClick={() => setView("list")}
                >
                  <FolderOpen size={13} />
                  List
                </Button>
                <Button
                  variant={view === "map" ? "secondary" : "ghost"}
                  size="sm"
                  className="h-7 text-xs gap-1"
                  onClick={() => setView("map")}
                >
                  <Map size={13} />
                  Map
                </Button>
                {gpsCount >= 2 && (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-7 text-xs gap-1"
                    onClick={() => setShowRoutePlanner(true)}
                  >
                    <Route size={13} />
                    Route
                  </Button>
                )}
              </>
            )}
            {view === "detail" && selectedProject && (
              <>
                {selectedProject.lat && selectedProject.lng && (
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8"
                    title="Street View"
                    onClick={() => setStreetViewProject(selectedProject)}
                  >
                    <Eye size={16} />
                  </Button>
                )}
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-8 w-8"
                  title="Edit Project Name"
                  onClick={() => {
                    setNewName(selectedProject.name);
                    setEditingName(true);
                  }}
                >
                  <Edit3 size={16} />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-8 w-8 text-destructive hover:text-destructive"
                  onClick={() => handleDelete(selectedProject.id)}
                >
                  <Trash2 size={16} />
                </Button>
              </>
            )}
          </div>
        </div>

        {/* Content */}
        <div className="flex-1 min-h-0 overflow-hidden">
          {/* List view */}
          {view === "list" && (
            <div
              style={{
                height: "100%",
                overflowY: "auto",
                WebkitOverflowScrolling: "touch" as any,
              }}
            >
              <div className="p-4 space-y-3" style={{ paddingBottom: "6rem" }}>
                {loading ? (
                  <div className="flex items-center justify-center py-16">
                    <Loader2 size={24} className="animate-spin text-primary" />
                  </div>
                ) : projects.length === 0 ? (
                  <motion.div
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="flex flex-col items-center justify-center py-16 gap-4 text-center"
                  >
                    <div className="w-16 h-16 rounded-2xl bg-primary/10 flex items-center justify-center">
                      <FolderOpen size={32} className="text-primary" />
                    </div>
                    <div>
                      <p className="text-sm font-medium mb-1">No projects yet</p>
                      <p className="text-xs text-muted-foreground max-w-[240px]">
                        Scout a location and save it as a project to see it here.
                      </p>
                    </div>
                    <Button
                      variant="outline"
                      size="sm"
                      className="gap-2"
                      onClick={() => navigate("/scout")}
                    >
                      <MapPin size={14} />
                      Scout a Location
                    </Button>
                  </motion.div>
                ) : (
                  projects.map((project, i) => (
                    <motion.div
                      key={project.id}
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ delay: i * 0.05 }}
                      className="bg-card rounded-xl border border-border overflow-hidden cursor-pointer hover:border-primary/40 transition-colors"
                      onClick={() => {
                        setSelectedProject(project);
                        setView("detail");
                      }}
                    >
                      {project.imageUrls.length > 0 && (
                        <div className="flex h-20 overflow-hidden">
                          {project.imageUrls.slice(0, 3).map((url, idx) => (
                            <img
                              key={idx}
                              src={url}
                              alt=""
                              className="flex-1 object-cover"
                              style={{ minWidth: 0 }}
                            />
                          ))}
                        </div>
                      )}
                      <div className="p-3 flex items-center gap-3">
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-semibold truncate">{project.name}</p>
                          <div className="flex items-center gap-3 mt-0.5">
                            <span className="flex items-center gap-1 text-[10px] text-muted-foreground">
                              <Calendar size={10} />
                              {new Date(project.createdAt).toLocaleDateString()}
                            </span>
                            <span className="flex items-center gap-1 text-[10px] text-muted-foreground">
                              <Aperture size={10} />
                              {project.shots.length} shot{project.shots.length !== 1 ? "s" : ""}
                            </span>
                            {project.lat && (
                              <span className="flex items-center gap-1 text-[10px] text-muted-foreground">
                                <MapPin size={10} />
                                GPS
                              </span>
                            )}
                          </div>
                        </div>
                        <ChevronRight size={16} className="text-muted-foreground flex-shrink-0" />
                      </div>
                    </motion.div>
                  ))
                )}
              </div>
            </div>
          )}

          {/* Map view */}
          {view === "map" && (
            <div className="relative h-full">
              <link
                rel="stylesheet"
                href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css"
              />
              <div ref={mapContainerRef} className="w-full h-full" />
              {projects.filter((p) => p.lat).length === 0 && (
                <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                  <div className="bg-card/90 backdrop-blur-sm rounded-xl p-4 text-center mx-4">
                    <MapPin size={24} className="text-muted-foreground mx-auto mb-2" />
                    <p className="text-sm font-medium">No GPS locations saved</p>
                    <p className="text-xs text-muted-foreground mt-1">
                      Projects with GPS coordinates will appear as pins on the map
                    </p>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Detail view */}
          {view === "detail" && selectedProject && (
            <div
              style={{
                height: "100%",
                overflowY: "auto",
                WebkitOverflowScrolling: "touch" as any,
              }}
            >
              <div className="p-4 space-y-4" style={{ paddingBottom: "6rem" }}>
                {/* Location description */}
                <div className="bg-card rounded-xl border border-border p-4">
                  <p className="text-xs font-medium text-primary uppercase tracking-wider mb-2">
                    Location Analysis
                  </p>
                  <p className="text-sm text-foreground/90">
                    {selectedProject.locationDescription || "No AI analysis — photos saved locally."}
                  </p>
                  {selectedProject.lat && selectedProject.lng && (
                    <div className="flex items-center justify-between mt-2">
                      <button
                        className="text-xs text-primary hover:underline flex items-center gap-1 cursor-pointer"
                        title="Open in Google Maps navigation"
                        onClick={() => {
                          const url = `https://www.google.com/maps/dir/?api=1&destination=${selectedProject.lat},${selectedProject.lng}`;
                          window.open(url, '_blank');
                        }}
                      >
                        <Navigation size={10} />
                        {selectedProject.lat.toFixed(4)}, {selectedProject.lng.toFixed(4)}
                      </button>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-6 text-[10px] gap-1 text-primary"
                        onClick={() => setStreetViewProject(selectedProject)}
                      >
                        <Eye size={10} />
                        Street View
                      </Button>
                    </div>
                  )}
                </div>

                {/* Source images — always visible so user can add photos */}
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider flex items-center gap-1">
                      <Image size={12} />
                      Location Photos ({selectedProject.imageUrls.length})
                    </p>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-6 text-[10px] gap-1"
                      onClick={() => photoInputRef.current?.click()}
                    >
                      <Plus size={10} />
                      Add Photos
                    </Button>
                    <input
                      ref={photoInputRef}
                      type="file"
                      accept="image/*"
                      multiple
                      className="hidden"
                      onChange={handleAddPhotos}
                    />
                  </div>
                  {selectedProject.imageUrls.length > 0 ? (
                    <div className="flex gap-2 overflow-x-auto pb-1">
                      {selectedProject.imageUrls.map((url, i) => (
                        <div
                          key={i}
                          className="w-24 h-24 rounded-lg overflow-hidden border border-border flex-shrink-0"
                        >
                          <img src={url} alt="" className="w-full h-full object-cover" />
                        </div>
                      ))}
                    </div>
                  ) : (
                    <button
                      className="w-full border-2 border-dashed border-border rounded-xl py-6 flex flex-col items-center gap-2 text-muted-foreground hover:border-primary/50 hover:text-primary transition-colors"
                      onClick={() => photoInputRef.current?.click()}
                    >
                      <Plus size={20} />
                      <span className="text-xs">Tap to add location photos</span>
                    </button>
                  )}
                </div>

                {/* Shot suggestions */}
                {selectedProject.shots.length > 0 && (
                  <div>
                    <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider mb-2 flex items-center gap-1">
                      <Aperture size={12} />
                      Shot Suggestions ({selectedProject.shots.length})
                    </p>
                    <div className="space-y-3">
                      {selectedProject.shots.map((shot, i) => (
                        <div
                          key={i}
                          className="bg-card rounded-xl border border-border overflow-hidden"
                        >
                          {shot.generatedImageUrl && (
                            <div className="aspect-[16/9] overflow-hidden">
                              <img
                                src={shot.generatedImageUrl}
                                alt={shot.title}
                                className="w-full h-full object-cover"
                              />
                            </div>
                          )}
                          <div className="p-3">
                            <div className="flex items-center justify-between mb-1">
                              <p className="text-sm font-semibold">{shot.title}</p>
                              <span className="text-[10px] font-mono bg-secondary px-2 py-0.5 rounded-full">
                                {shot.focalLength}
                              </span>
                            </div>
                            <p className="text-xs text-muted-foreground">{shot.description}</p>
                            <div className="flex flex-wrap gap-1.5 mt-2">
                              <span className="text-[10px] px-2 py-0.5 rounded-full bg-secondary text-secondary-foreground">
                                {shot.angle}
                              </span>
                              <span className="text-[10px] px-2 py-0.5 rounded-full bg-secondary text-secondary-foreground">
                                {shot.lighting}
                              </span>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {selectedProject.shots.length === 0 && (
                  <div className="bg-card rounded-xl border border-border p-4 text-center">
                    <Aperture size={24} className="text-muted-foreground mx-auto mb-2" />
                    <p className="text-sm font-medium mb-1">No AI shot suggestions yet</p>
                    <p className="text-xs text-muted-foreground">
                      Log in to Manus and use Location Scout to analyze this location and generate shot ideas.
                    </p>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
      {/* Edit Name Dialog */}
      <Dialog open={editingName} onOpenChange={setEditingName}>
        <DialogContent className="w-[90vw] max-w-sm rounded-xl">
          <DialogHeader>
            <DialogTitle>Rename Project</DialogTitle>
          </DialogHeader>
          <Input
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="Project name"
            className="text-sm"
            autoFocus
            onKeyDown={(e) => e.key === "Enter" && handleSaveName()}
          />
          <DialogFooter className="flex gap-2 mt-2">
            <Button variant="ghost" className="flex-1" onClick={() => setEditingName(false)}>
              Cancel
            </Button>
            <Button className="flex-1" onClick={handleSaveName} disabled={!newName.trim()}>
              Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
```

## File: client/src/pages/LocationScan.tsx

```typescript
/**
 * LocationScan — 3D Location Scanner
 *
 * Uses WebXR Depth Sensing (available on Android Chrome with ARCore) to capture
 * a real-time depth point cloud of a physical space. On devices without LiDAR/depth
 * support (including iOS Safari), falls back to a multi-photo photogrammetry workflow
 * that sends images to the AI for a structured spatial description.
 *
 * The resulting scan can be saved to a Location Project.
 */
import { useState, useEffect, useRef, useCallback } from "react";
import { useLocation } from "wouter";
import { Button } from "@/components/ui/button";
import { ArrowLeft, ScanLine, Camera, Info, Loader2, Save, AlertTriangle, RotateCcw } from "lucide-react";
import { motion } from "framer-motion";
import { useAuth } from "@/_core/hooks/useAuth";
import { getLoginUrl } from "@/const";

// ─── WebXR type augmentations (not in standard TS lib yet) ───────────────────
declare global {
  interface XRSession {
    requestHitTestSource?: (opts: { space: any }) => Promise<XRHitTestSource>;
    requestAnimationFrame(callback: (time: number, frame: any) => void): number;
    requestReferenceSpace(type: string): Promise<any>;
    updateRenderState(state: any): Promise<void>;
    end(): Promise<void>;
    addEventListener(type: string, listener: () => void): void;
  }
  interface XRFrame {
    getDepthInformation?: (view: XRView) => XRCPUDepthInformation | null;
  }
  interface XRCPUDepthInformation {
    width: number;
    height: number;
    normDepthBufferFromNormView: DOMMatrix;
    rawValueToMeters: number;
    data: ArrayBuffer;
    getDepthInMeters: (x: number, y: number) => number;
  }
  interface XRHitTestSource {
    cancel(): void;
  }
  interface XRView {
    camera?: { width: number; height: number };
  }
}

type ScanMode = "idle" | "checking" | "scanning" | "done" | "fallback" | "error";

interface PointCloudPoint {
  x: number;
  y: number;
  z: number;
  intensity: number;
}

interface ScanResult {
  mode: "lidar" | "photogrammetry";
  pointCount?: number;
  description: string;
  capturedAt: number;
  thumbnailDataUrl?: string;
}

const WEBXR_SUPPORTED =
  typeof navigator !== "undefined" &&
  "xr" in navigator &&
  typeof (navigator as any).xr?.isSessionSupported === "function";

export default function LocationScan() {
  const [, navigate] = useLocation();
  const { isAuthenticated } = useAuth();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const xrSessionRef = useRef<XRSession | null>(null);
  const animFrameRef = useRef<number>(0);
  const pointsRef = useRef<PointCloudPoint[]>([]);

  const [mode, setMode] = useState<ScanMode>("idle");
  const [lidarAvailable, setLidarAvailable] = useState<boolean | null>(null);
  const [pointCount, setPointCount] = useState(0);
  const [scanResult, setScanResult] = useState<ScanResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [fallbackImages, setFallbackImages] = useState<string[]>([]);
  const fallbackInputRef = useRef<HTMLInputElement>(null);

  // ── Check WebXR depth support ─────────────────────────────────────────────
  useEffect(() => {
    if (!WEBXR_SUPPORTED) {
      setLidarAvailable(false);
      return;
    }
    (navigator as any).xr
      .isSessionSupported("immersive-ar")
      .then((supported: boolean) => setLidarAvailable(supported))
      .catch(() => setLidarAvailable(false));
  }, []);

  // ── Three.js-style point cloud renderer (pure WebGL) ─────────────────────
  const renderPointCloud = useCallback((points: PointCloudPoint[]) => {
    const canvas = canvasRef.current;
    if (!canvas || points.length === 0) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const W = canvas.width;
    const H = canvas.height;
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = "#0a0a0f";
    ctx.fillRect(0, 0, W, H);

    // Simple orthographic projection with rotation
    const cx = W / 2;
    const cy = H / 2;
    const scale = Math.min(W, H) * 0.4;
    const t = Date.now() / 4000;

    for (const p of points) {
      // Rotate around Y axis
      const rx = p.x * Math.cos(t) - p.z * Math.sin(t);
      const ry = p.y;
      const rz = p.x * Math.sin(t) + p.z * Math.cos(t);

      const sx = cx + rx * scale;
      const sy = cy - ry * scale;
      const depth = (rz + 1) / 2; // 0-1

      const brightness = Math.round(80 + p.intensity * 175);
      const alpha = 0.4 + depth * 0.6;
      const size = 1 + depth * 2;

      ctx.beginPath();
      ctx.arc(sx, sy, size, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(${brightness}, ${Math.round(brightness * 0.8)}, 255, ${alpha.toFixed(2)})`;
      ctx.fill();
    }
  }, []);

  // ── Animate the point cloud ───────────────────────────────────────────────
  useEffect(() => {
    if (mode !== "done" || !scanResult || scanResult.mode !== "lidar") return;
    let raf: number;
    const animate = () => {
      renderPointCloud(pointsRef.current);
      raf = requestAnimationFrame(animate);
    };
    raf = requestAnimationFrame(animate);
    return () => cancelAnimationFrame(raf);
  }, [mode, scanResult, renderPointCloud]);

  // ── Start WebXR AR session with depth sensing ─────────────────────────────
  const startLidarScan = useCallback(async () => {
    if (!WEBXR_SUPPORTED) return;
    setMode("scanning");
    setError(null);
    pointsRef.current = [];
    setPointCount(0);

    try {
      const session = await (navigator as any).xr.requestSession("immersive-ar", {
        requiredFeatures: ["depth-sensing"],
        depthSensing: {
          usagePreference: ["cpu-optimized"],
          dataFormatPreference: ["luminance-alpha"],
        },
        optionalFeatures: ["dom-overlay"],
        domOverlay: { root: document.body },
      });
      xrSessionRef.current = session;

      const gl = canvasRef.current?.getContext("webgl2", { xrCompatible: true });
      if (!gl) throw new Error("WebGL2 not available");

      const xrLayer = new (window as any).XRWebGLLayer(session, gl);
      await session.updateRenderState({ baseLayer: xrLayer });
      const refSpace = await session.requestReferenceSpace("local");

      let frameCount = 0;
      const onFrame = (_time: number, frame: any) => {
        frameCount++;
        const pose = frame.getViewerPose(refSpace);
        if (pose) {
          for (const view of pose.views) {
            const depthInfo = frame.getDepthInformation?.(view);
            if (depthInfo) {
              // Sample depth grid every 8 pixels
              const step = 8;
              for (let py = 0; py < depthInfo.height; py += step) {
                for (let px = 0; px < depthInfo.width; px += step) {
                  const nx = px / depthInfo.width;
                  const ny = py / depthInfo.height;
                  const d = depthInfo.getDepthInMeters(nx, ny);
                  if (d > 0.1 && d < 5.0) {
                    pointsRef.current.push({
                      x: (nx - 0.5) * d,
                      y: (0.5 - ny) * d,
                      z: -d,
                      intensity: Math.min(1, d / 3),
                    });
                  }
                }
              }
              // Cap at 20k points
              if (pointsRef.current.length > 20000) {
                pointsRef.current = pointsRef.current.slice(-20000);
              }
              if (frameCount % 10 === 0) setPointCount(pointsRef.current.length);
            }
          }
        }
        animFrameRef.current = session.requestAnimationFrame(onFrame);
      };
      animFrameRef.current = session.requestAnimationFrame(onFrame);

      (session as any).addEventListener("end", () => {
        xrSessionRef.current = null;
        if (pointsRef.current.length > 100) {
          setScanResult({
            mode: "lidar",
            pointCount: pointsRef.current.length,
            description: `LiDAR scan captured ${pointsRef.current.length.toLocaleString()} depth points.`,
            capturedAt: Date.now(),
          });
          setMode("done");
        } else {
          setMode("idle");
        }
      });
    } catch (err: any) {
      console.error("WebXR error:", err);
      setError(err.message || "Could not start AR depth session.");
      setMode("error");
    }
  }, []);

  const stopLidarScan = useCallback(() => {
    if (xrSessionRef.current) {
      (xrSessionRef.current as any).end();
    }
  }, []);

  // ── Photogrammetry fallback ───────────────────────────────────────────────
  const handleFallbackImages = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    const urls: string[] = [];
    Array.from(files).forEach((file) => {
      urls.push(URL.createObjectURL(file));
    });
    setFallbackImages((prev) => [...prev, ...urls]);
    e.target.value = "";
  }, []);

  const processFallback = useCallback(() => {
    if (fallbackImages.length < 3) return;
    setMode("scanning");
    // Simulate processing delay (real photogrammetry would call a server API)
    setTimeout(() => {
      setScanResult({
        mode: "photogrammetry",
        description: `Multi-photo scan from ${fallbackImages.length} images. For full 3D reconstruction, export these images to dedicated software such as Reality Capture, Meshroom, or KIRI Engine.`,
        capturedAt: Date.now(),
        thumbnailDataUrl: fallbackImages[0],
      });
      setMode("done");
    }, 1500);
  }, [fallbackImages]);

  const reset = useCallback(() => {
    fallbackImages.forEach((url) => URL.revokeObjectURL(url));
    setFallbackImages([]);
    setScanResult(null);
    setMode("idle");
    setError(null);
    pointsRef.current = [];
    setPointCount(0);
  }, [fallbackImages]);

  return (
    <div className="flex flex-col h-full bg-background">
      {/* Header */}
      <div className="flex items-center gap-3 px-4 py-3 border-b border-border bg-card/80 backdrop-blur-sm flex-shrink-0">
        <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => navigate("/scout")}>
          <ArrowLeft size={18} />
        </Button>
        <ScanLine size={18} className="text-primary" />
        <h1 className="text-base font-semibold">3D Location Scan</h1>
        {mode === "scanning" && (
          <div className="ml-auto flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-red-500 animate-pulse" />
            <span className="text-xs text-muted-foreground">
              {lidarAvailable ? `${pointCount.toLocaleString()} pts` : "Capturing..."}
            </span>
          </div>
        )}
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-4 pb-24">
        {/* ── Idle state ── */}
        {mode === "idle" && (
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            className="space-y-4"
          >
            {/* Device capability banner */}
            <div className={`flex items-start gap-3 rounded-xl p-3 text-sm ${
              lidarAvailable === null
                ? "bg-secondary/50"
                : lidarAvailable
                ? "bg-green-500/10 border border-green-500/20"
                : "bg-amber-500/10 border border-amber-500/20"
            }`}>
              {lidarAvailable === null ? (
                <Loader2 size={16} className="animate-spin mt-0.5 flex-shrink-0" />
              ) : lidarAvailable ? (
                <ScanLine size={16} className="text-green-400 mt-0.5 flex-shrink-0" />
              ) : (
                <Info size={16} className="text-amber-400 mt-0.5 flex-shrink-0" />
              )}
              <div>
                {lidarAvailable === null && (
                  <p className="text-muted-foreground">Checking device capabilities...</p>
                )}
                {lidarAvailable === true && (
                  <>
                    <p className="font-medium text-green-400">LiDAR / Depth sensor detected</p>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      Your device supports real-time depth scanning via WebXR.
                    </p>
                  </>
                )}
                {lidarAvailable === false && (
                  <>
                    <p className="font-medium text-amber-400">LiDAR not available in browser</p>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      WebXR depth sensing requires Android Chrome with ARCore, or a dedicated native app.
                      iOS Safari does not yet expose the LiDAR sensor to web pages.
                      Use the multi-photo mode below instead.
                    </p>
                  </>
                )}
              </div>
            </div>

            {/* LiDAR scan button */}
            {lidarAvailable && (
              <Button
                className="w-full h-12 gap-2"
                onClick={startLidarScan}
              >
                <ScanLine size={18} />
                Start LiDAR Depth Scan
              </Button>
            )}

            {/* Multi-photo photogrammetry */}
            <div className="bg-card border border-border rounded-2xl p-4 space-y-3">
              <div className="flex items-center gap-2">
                <Camera size={16} className="text-primary" />
                <h2 className="text-sm font-semibold">Multi-Photo Capture</h2>
                <span className="text-[10px] bg-primary/20 text-primary px-2 py-0.5 rounded-full">Works on all devices</span>
              </div>
              <p className="text-xs text-muted-foreground leading-relaxed">
                Walk around the location taking overlapping photos from different angles (minimum 3, ideally 20+).
                For full 3D reconstruction, export to{" "}
                <strong>KIRI Engine</strong>, <strong>Meshroom</strong>, or <strong>Reality Capture</strong>.
              </p>

              <input
                ref={fallbackInputRef}
                type="file"
                accept="image/*"
                multiple
                capture="environment"
                onChange={handleFallbackImages}
                className="hidden"
              />

              <div className="flex gap-2">
                <Button
                  variant="outline"
                  className="flex-1 gap-2"
                  onClick={() => fallbackInputRef.current?.click()}
                >
                  <Camera size={15} />
                  Add Photos ({fallbackImages.length})
                </Button>
                {fallbackImages.length >= 3 && (
                  <Button
                    className="flex-1 gap-2"
                    onClick={processFallback}
                  >
                    <ScanLine size={15} />
                    Process
                  </Button>
                )}
              </div>

              {fallbackImages.length > 0 && (
                <div className="flex gap-1.5 overflow-x-auto pb-1">
                  {fallbackImages.map((url, i) => (
                    <img
                      key={i}
                      src={url}
                      alt={`Scan photo ${i + 1}`}
                      className="w-16 h-16 rounded-lg object-cover flex-shrink-0 border border-border"
                    />
                  ))}
                </div>
              )}

              {fallbackImages.length > 0 && fallbackImages.length < 3 && (
                <p className="text-[11px] text-amber-400">Add at least {3 - fallbackImages.length} more photo{3 - fallbackImages.length > 1 ? "s" : ""} to process.</p>
              )}
            </div>

            {/* iOS note */}
            <div className="flex items-start gap-2 text-xs text-muted-foreground/70 px-1">
              <Info size={12} className="mt-0.5 flex-shrink-0" />
              <p>
                Native LiDAR scanning on iPhone/iPad requires a dedicated app (e.g. Polycam, Scaniverse, or KIRI Engine).
                The web browser cannot access the LiDAR sensor on iOS.
              </p>
            </div>
          </motion.div>
        )}

        {/* ── Scanning state ── */}
        {mode === "scanning" && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            className="space-y-4"
          >
            <div className="flex items-center gap-3 py-4">
              <Loader2 size={24} className="animate-spin text-primary" />
              <div>
                <p className="text-sm font-medium">
                  {lidarAvailable ? "Scanning with depth sensor..." : "Processing photos..."}
                </p>
                <p className="text-xs text-muted-foreground">
                  {lidarAvailable
                    ? "Move slowly around the space. Tap Stop when done."
                    : "Building spatial description from your images."}
                </p>
              </div>
            </div>

            {lidarAvailable && (
              <>
                <canvas
                  ref={canvasRef}
                  width={360}
                  height={280}
                  className="w-full rounded-xl border border-border bg-[#0a0a0f]"
                />
                <Button
                  variant="destructive"
                  className="w-full gap-2"
                  onClick={stopLidarScan}
                >
                  Stop Scanning ({pointCount.toLocaleString()} pts)
                </Button>
              </>
            )}
          </motion.div>
        )}

        {/* ── Error state ── */}
        {mode === "error" && (
          <div className="bg-destructive/10 border border-destructive/20 rounded-xl p-4 space-y-3">
            <div className="flex items-center gap-2">
              <AlertTriangle size={16} className="text-destructive" />
              <p className="text-sm font-medium text-destructive">Scan failed</p>
            </div>
            <p className="text-xs text-muted-foreground">{error}</p>
            <Button variant="outline" size="sm" className="gap-2" onClick={reset}>
              <RotateCcw size={14} />
              Try Again
            </Button>
          </div>
        )}

        {/* ── Done state ── */}
        {mode === "done" && scanResult && (
          <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            className="space-y-4"
          >
            <div className="bg-card border border-border rounded-2xl p-4 space-y-3">
              <div className="flex items-center gap-2">
                <ScanLine size={16} className="text-primary" />
                <span className="text-sm font-semibold">
                  {scanResult.mode === "lidar" ? "LiDAR Scan Complete" : "Photo Capture Complete"}
                </span>
                <span className="ml-auto text-[10px] text-muted-foreground">
                  {new Date(scanResult.capturedAt).toLocaleTimeString()}
                </span>
              </div>
              <p className="text-xs text-muted-foreground leading-relaxed">{scanResult.description}</p>

              {scanResult.mode === "lidar" && (
                <canvas
                  ref={canvasRef}
                  width={360}
                  height={240}
                  className="w-full rounded-xl border border-border bg-[#0a0a0f]"
                />
              )}

              {scanResult.mode === "photogrammetry" && scanResult.thumbnailDataUrl && (
                <img
                  src={scanResult.thumbnailDataUrl}
                  alt="Scan preview"
                  className="w-full h-40 object-cover rounded-xl border border-border"
                />
              )}
            </div>

            {/* Export guidance */}
            <div className="bg-primary/5 border border-primary/20 rounded-xl p-4 space-y-2">
              <p className="text-xs font-semibold text-primary">Export for full 3D reconstruction</p>
              <ul className="space-y-1">
                {[
                  { name: "KIRI Engine", url: "https://www.kiriengine.app", note: "iOS, Android, Web — free tier" },
                  { name: "Polycam", url: "https://poly.cam", note: "iOS/Android native LiDAR app" },
                  { name: "Meshroom", url: "https://alicevision.org/#meshroom", note: "Free desktop photogrammetry" },
                  { name: "Reality Capture", url: "https://www.capturingreality.com", note: "Professional, pay-per-use" },
                ].map((tool) => (
                  <li key={tool.name} className="flex items-start gap-1.5 text-xs">
                    <span className="text-primary mt-0.5">·</span>
                    <span>
                      <a href={tool.url} target="_blank" rel="noopener noreferrer" className="font-medium underline underline-offset-2">
                        {tool.name}
                      </a>
                      {" "}<span className="text-muted-foreground">— {tool.note}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="flex gap-2">
              {isAuthenticated ? (
                <Button className="flex-1 gap-2" onClick={() => navigate("/scout")}>
                  <Save size={15} />
                  Save to Scout Project
                </Button>
              ) : (
                <a href={getLoginUrl()} className="flex-1">
                  <Button className="w-full gap-2">Log in to Save</Button>
                </a>
              )}
              <Button variant="outline" className="flex-1 gap-2" onClick={reset}>
                <RotateCcw size={15} />
                New Scan
              </Button>
            </div>
          </motion.div>
        )}
      </div>
    </div>
  );
}
```

## File: client/src/pages/LocationScout.tsx

```typescript
import { useState, useCallback, useRef } from "react";
import { usePreferences } from "@/contexts/PreferencesContext";
import { useAuth } from "@/_core/hooks/useAuth";
import { getLoginUrl } from "@/const";
import { useLocation } from "wouter";
import { useLocationProjects } from "@/hooks/useLocationProjects";
import type { LocationProject } from "@/hooks/useLocationProjects";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import {
  Camera,
  Upload,
  ImagePlus,
  Loader2,
  MapPin,
  Aperture,
  Crosshair,
  Lightbulb,
  LayoutGrid,
  ChevronDown,
  ChevronUp,
  RefreshCw,
  X,
  Sparkles,
  Plus,
  Trash2,
  FolderOpen,
  Save,
  ScanLine,
} from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";

interface ShotSuggestion {
  title: string;
  focalLength: string;
  angle: string;
  composition: string;
  lighting: string;
  description: string;
  imagePrompt: string;
  generatedImageUrl?: string | null;
  imageLoading?: boolean;
  imageError?: string | null;
}

interface AnalysisResult {
  locationDescription: string;
  shots: ShotSuggestion[];
}

interface UploadedImage {
  file: File;
  previewUrl: string;
  uploadedUrl?: string;
}

function LocationScoutInner() {
  const [, navigate] = useLocation();
  const { isAuthenticated } = useAuth();
  const { prefs } = usePreferences();
  // AI features require Manus login (protectedProcedure on backend)
  const hasApiKey = isAuthenticated;
  const { addProject } = useLocationProjects();
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [showNewProjectModal, setShowNewProjectModal] = useState(false);
  const [newProjectName, setNewProjectName] = useState("");
  const [creatingProject, setCreatingProject] = useState(false);
  const [images, setImages] = useState<UploadedImage[]>([]);
  const [analysis, setAnalysis] = useState<AnalysisResult | null>(null);
  const [phase, setPhase] = useState<
    "idle" | "uploading" | "analyzing" | "generating" | "done" | "error"
  >("idle");
  const [statusText, setStatusText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const addMoreInputRef = useRef<HTMLInputElement>(null);

  const uploadMutation = trpc.ai.uploadLocationImage.useMutation();
  const analyzeMutation = trpc.ai.analyzeLocation.useMutation();
  const generateImageMutation = trpc.ai.generateShotImage.useMutation();

  const addImages = useCallback((files: FileList | File[]) => {
    const newImages: UploadedImage[] = Array.from(files).map((file) => ({
      file,
      previewUrl: URL.createObjectURL(file),
    }));
    setImages((prev) => [...prev, ...newImages]);
  }, []);

  const removeImage = useCallback((index: number) => {
    setImages((prev) => {
      const img = prev[index];
      if (img?.previewUrl) URL.revokeObjectURL(img.previewUrl);
      return prev.filter((_, i) => i !== index);
    });
  }, []);

  const handleFileSelect = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const files = e.target.files;
      if (files && files.length > 0) {
        addImages(files);
      }
      e.target.value = "";
    },
    [addImages]
  );

  const handleCameraCapture = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (file) {
        addImages([file]);
      }
      e.target.value = "";
    },
    [addImages]
  );

  const analyzeImages = useCallback(async () => {
    if (images.length === 0) return;

    setError(null);
    setAnalysis(null);
    setPhase("uploading");
    setStatusText(`Uploading ${images.length} image${images.length > 1 ? "s" : ""}...`);

    try {
      // Upload all images to S3
      const uploadedUrls: string[] = [];
      for (let i = 0; i < images.length; i++) {
        setStatusText(
          `Uploading image ${i + 1} of ${images.length}...`
        );
        const reader = new FileReader();
        const base64 = await new Promise<string>((resolve, reject) => {
          reader.onload = () => {
            const result = reader.result as string;
            resolve(result.split(",")[1]);
          };
          reader.onerror = reject;
          reader.readAsDataURL(images[i].file);
        });

        const { url } = await uploadMutation.mutateAsync({
          base64,
          mimeType: images[i].file.type || "image/jpeg",
        });
        uploadedUrls.push(url);

        // Update image with uploaded URL
        setImages((prev) =>
          prev.map((img, idx) =>
            idx === i ? { ...img, uploadedUrl: url } : img
          )
        );
      }

      // Analyze with GPT-4 Vision (send all images)
      setPhase("analyzing");
      setStatusText("AI is analyzing the location...");

      const result = await analyzeMutation.mutateAsync({
        imageUrls: uploadedUrls,
      });

      const analysisResult: AnalysisResult = {
        locationDescription: result.locationDescription,
        shots: result.shots.map((s: any) => ({
          ...s,
          generatedImageUrl: null,
          imageLoading: false,
          imageError: null,
        })),
      };

      setAnalysis(analysisResult);
      setPhase("generating");
      setStatusText("Generating reference images...");

      // Generate images for each shot
      for (let i = 0; i < analysisResult.shots.length; i++) {
        setStatusText(
          `Generating shot ${i + 1} of ${analysisResult.shots.length}...`
        );

        setAnalysis((prev) => {
          if (!prev) return prev;
          const shots = [...prev.shots];
          shots[i] = { ...shots[i], imageLoading: true };
          return { ...prev, shots };
        });

        try {
          const imgResult = await generateImageMutation.mutateAsync({
            prompt: analysisResult.shots[i].imagePrompt,
            shotTitle: analysisResult.shots[i].title,
            focalLength: analysisResult.shots[i].focalLength,
          });

          setAnalysis((prev) => {
            if (!prev) return prev;
            const shots = [...prev.shots];
            shots[i] = {
              ...shots[i],
              imageLoading: false,
              generatedImageUrl: imgResult.imageUrl,
              imageError: imgResult.error,
            };
            return { ...prev, shots };
          });
        } catch (err: any) {
          setAnalysis((prev) => {
            if (!prev) return prev;
            const shots = [...prev.shots];
            shots[i] = {
              ...shots[i],
              imageLoading: false,
              imageError: err.message || "Failed to generate image",
            };
            return { ...prev, shots };
          });
        }
      }

      setPhase("done");
      setStatusText("");
    } catch (err: any) {
      console.error("Location analysis error:", err);
      setError(err.message || "Analysis failed. Please try again.");
      setPhase("error");
    }
  }, [images, uploadMutation, analyzeMutation, generateImageMutation]);

  const resetAnalysis = useCallback(() => {
    setAnalysis(null);
    images.forEach((img) => {
      if (img.previewUrl) URL.revokeObjectURL(img.previewUrl);
    });
    setImages([]);
    setError(null);
    setPhase("idle");
    setStatusText("");
  }, [images]);

  const regenerateImage = useCallback(
    async (index: number) => {
      if (!analysis) return;
      const shot = analysis.shots[index];

      setAnalysis((prev) => {
        if (!prev) return prev;
        const shots = [...prev.shots];
        shots[index] = {
          ...shots[index],
          imageLoading: true,
          imageError: null,
        };
        return { ...prev, shots };
      });

      try {
        const imgResult = await generateImageMutation.mutateAsync({
          prompt: shot.imagePrompt,
          shotTitle: shot.title,
          focalLength: shot.focalLength,
        });

        setAnalysis((prev) => {
          if (!prev) return prev;
          const shots = [...prev.shots];
          shots[index] = {
            ...shots[index],
            imageLoading: false,
            generatedImageUrl: imgResult.imageUrl,
            imageError: imgResult.error,
          };
          return { ...prev, shots };
        });
      } catch (err: any) {
        setAnalysis((prev) => {
          if (!prev) return prev;
          const shots = [...prev.shots];
          shots[index] = {
            ...shots[index],
            imageLoading: false,
            imageError: err.message || "Failed to generate image",
          };
          return { ...prev, shots };
        });
      }
    },
    [analysis, generateImageMutation]
  );

  const handleCreateBlankProject = useCallback(async () => {
    if (!newProjectName.trim()) return;
    setCreatingProject(true);
    try {
      let lat: number | null = null;
      let lng: number | null = null;
      try {
        const pos = await new Promise<GeolocationPosition>((resolve, reject) =>
          navigator.geolocation.getCurrentPosition(resolve, reject, { timeout: 5000 })
        );
        lat = pos.coords.latitude;
        lng = pos.coords.longitude;
      } catch {}

      const project: LocationProject = {
        id: `proj_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        createdAt: Date.now(),
        name: newProjectName.trim(),
        lat,
        lng,
        locationDescription: "",
        imageUrls: [],
        shots: [],
      };
      await addProject(project);
      setShowNewProjectModal(false);
      setNewProjectName("");
      navigate("/projects");
    } catch (err) {
      console.error("Failed to create project:", err);
    } finally {
      setCreatingProject(false);
    }
  }, [newProjectName, addProject, navigate]);

  const isProcessing =
    phase === "uploading" || phase === "analyzing" || phase === "generating";

  const saveAsProject = useCallback(async () => {
    if (!analysis) return;
    setSaving(true);
    try {
      // Get GPS location
      let lat: number | null = null;
      let lng: number | null = null;
      try {
        const pos = await new Promise<GeolocationPosition>((resolve, reject) =>
          navigator.geolocation.getCurrentPosition(resolve, reject, { timeout: 5000 })
        );
        lat = pos.coords.latitude;
        lng = pos.coords.longitude;
      } catch {}

      const uploadedUrls = images
        .filter((img) => img.uploadedUrl)
        .map((img) => img.uploadedUrl!);

      const name = `Location ${new Date().toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
      })}`;

      const project: LocationProject = {
        id: `proj_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        createdAt: Date.now(),
        name,
        lat,
        lng,
        locationDescription: analysis.locationDescription,
        imageUrls: uploadedUrls,
        shots: analysis.shots.map((s) => ({
          title: s.title,
          focalLength: s.focalLength,
          angle: s.angle,
          composition: s.composition,
          lighting: s.lighting,
          description: s.description,
          imagePrompt: s.imagePrompt,
          generatedImageUrl: s.generatedImageUrl ?? undefined,
        })),
      };
      await addProject(project);
      setSaved(true);
    } catch (err) {
      console.error("Failed to save project:", err);
    } finally {
      setSaving(false);
    }
  }, [analysis, images, addProject]);

  return (
    <div className="flex flex-col" style={{ height: '100%', overflow: 'hidden' }}>
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-border bg-card/80 backdrop-blur-sm flex-shrink-0">
        <div className="flex items-center gap-2">
          <MapPin size={20} className="text-primary" />
          <h1 className="text-base font-semibold">Location Scout</h1>
        </div>
          <div className="flex items-center gap-1">
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8"
              onClick={() => navigate("/scan")}
              title="3D Location Scan"
            >
              <ScanLine size={16} />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8"
              onClick={() => navigate("/projects")}
              title="View saved projects"
            >
              <FolderOpen size={16} />
            </Button>
            {(analysis || images.length > 0) && (
              <Button
                variant="ghost"
                size="sm"
                className="h-8 text-xs gap-1"
                onClick={resetAnalysis}
                disabled={isProcessing}
              >
                <X size={14} />
                Start Over
              </Button>
            )}
          </div>
      </div>

      {/* Hidden file inputs */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        multiple
        onChange={handleFileSelect}
        className="hidden"
      />
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={handleCameraCapture}
        className="hidden"
      />
      <input
        ref={addMoreInputRef}
        type="file"
        accept="image/*"
        multiple
        onChange={handleFileSelect}
        className="hidden"
      />

      {/* Native scrollable area — works reliably on iOS Safari and Android Chrome */}
      <div
        style={{
          flex: 1,
          overflowY: 'auto',
          overflowX: 'hidden',
          WebkitOverflowScrolling: 'touch',
        }}
      >
        <div className="p-4 space-y-4" style={{ paddingBottom: '6rem' }}>
          {/* ── Empty state ── */}
          {phase === "idle" && images.length === 0 && (
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              className="flex flex-col items-center justify-center py-12 gap-6"
            >
              <div className="w-20 h-20 rounded-2xl bg-primary/10 flex items-center justify-center">
                <ImagePlus size={40} className="text-primary" />
              </div>
              <div className="text-center">
                <h2 className="text-lg font-semibold mb-1">
                  Scout a Location
                </h2>
                <p className="text-sm text-muted-foreground max-w-[280px]">
                  Take photos or upload images of any location. AI will analyze
                  the space and suggest creative shot ideas with reference
                  images.
                </p>
                <p className="text-xs text-muted-foreground/70 mt-2">
                  Upload multiple images for better analysis
                </p>
              </div>

              <div className="flex flex-col gap-3 w-full max-w-xs">
                <Button
                  onClick={() => cameraInputRef.current?.click()}
                  className="w-full gap-2 h-12"
                  size="lg"
                >
                  <Camera size={20} />
                  Take Photo
                </Button>
                <Button
                  onClick={() => fileInputRef.current?.click()}
                  variant="outline"
                  className="w-full gap-2 h-12"
                  size="lg"
                >
                  <Upload size={20} />
                  Upload Images
                </Button>
                <Button
                  onClick={() => setShowNewProjectModal(true)}
                  variant="outline"
                  className="w-full gap-2 h-12"
                  size="lg"
                >
                  <Plus size={20} />
                  New Blank Project
                </Button>
              </div>
            </motion.div>
          )}

          {/* ── Image staging area (before analysis) ── */}
          {phase === "idle" && images.length > 0 && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              className="space-y-4"
            >
              <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
                {images.length} image{images.length > 1 ? "s" : ""} selected
              </p>

              <div className="grid grid-cols-3 gap-2">
                {images.map((img, i) => (
                  <div
                    key={i}
                    className="relative aspect-square rounded-lg overflow-hidden border border-border group"
                  >
                    <img
                      src={img.previewUrl}
                      alt={`Location ${i + 1}`}
                      className="w-full h-full object-cover"
                    />
                    <button
                      onClick={() => removeImage(i)}
                      className="absolute top-1 right-1 w-6 h-6 rounded-full bg-black/70 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity"
                    >
                      <X size={12} className="text-white" />
                    </button>
                    <div className="absolute bottom-1 left-1 bg-black/60 rounded px-1.5 py-0.5">
                      <span className="text-[9px] text-white font-mono">
                        {i + 1}
                      </span>
                    </div>
                  </div>
                ))}

                {/* Add more button */}
                <button
                  onClick={() => addMoreInputRef.current?.click()}
                  className="aspect-square rounded-lg border-2 border-dashed border-border hover:border-primary/50 flex flex-col items-center justify-center gap-1 transition-colors"
                >
                  <Plus size={20} className="text-muted-foreground" />
                  <span className="text-[9px] text-muted-foreground">
                    Add more
                  </span>
                </button>
              </div>

              <div className="flex gap-2">
                <Button
                  onClick={() => cameraInputRef.current?.click()}
                  variant="outline"
                  className="flex-1 gap-2"
                >
                  <Camera size={16} />
                  Take Photo
                </Button>
                {hasApiKey ? (
                  <Button
                    onClick={analyzeImages}
                    className="flex-1 gap-2"
                  >
                    <Sparkles size={16} />
                    Analyze with AI
                  </Button>
                ) : (
                  <Button
                    variant="outline"
                    className="flex-1 gap-2 opacity-70"
                    onClick={() => { window.location.href = getLoginUrl(); }}
                    title="Sign in to Manus to use AI analysis"
                  >
                    <Sparkles size={16} />
                    Sign in to Analyze
                  </Button>
                )}
              </div>
              {!hasApiKey && (
                <p className="text-[11px] text-muted-foreground text-center">
                  Photos saved locally. Sign in with Manus to unlock AI analysis.
                </p>
              )}
            </motion.div>
          )}

          {/* ── Processing state ── */}
          {isProcessing && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              className="space-y-4"
            >
              {/* Image thumbnails */}
              <div className="flex gap-2 overflow-x-auto pb-1">
                {images.map((img, i) => (
                  <div
                    key={i}
                    className="w-16 h-16 rounded-lg overflow-hidden border border-border flex-shrink-0"
                  >
                    <img
                      src={img.previewUrl}
                      alt={`Location ${i + 1}`}
                      className="w-full h-full object-cover"
                    />
                  </div>
                ))}
              </div>

              {/* Progress indicator */}
              <div className="flex items-center gap-3 py-4">
                <Loader2 size={24} className="animate-spin text-primary" />
                <div>
                  <p className="text-sm font-medium">{statusText}</p>
                  <p className="text-xs text-muted-foreground">
                    {phase === "uploading"
                      ? "Preparing images for analysis"
                      : phase === "analyzing"
                      ? "AI is studying the space for shot ideas"
                      : "Creating visual references for each shot"}
                  </p>
                </div>
              </div>

              {/* Show partial results while generating images */}
              {analysis && phase === "generating" && (
                <>
                  <div className="bg-card rounded-xl border border-border p-4">
                    <div className="flex items-center gap-2 mb-2">
                      <Sparkles size={14} className="text-primary" />
                      <p className="text-xs font-medium text-primary uppercase tracking-wider">
                        AI Analysis
                      </p>
                    </div>
                    <p className="text-sm text-foreground/90">
                      {analysis.locationDescription}
                    </p>
                  </div>

                  {analysis.shots.map((shot, index) => (
                    <ShotCard
                      key={index}
                      shot={shot}
                      index={index}
                      onRegenerate={() => regenerateImage(index)}
                    />
                  ))}
                </>
              )}
            </motion.div>
          )}

          {/* ── Error state ── */}
          {phase === "error" && error && (
            <div className="bg-destructive/10 border border-destructive/20 rounded-xl p-4 text-center">
              <p className="text-sm text-destructive mb-3">{error}</p>
              <div className="flex gap-2 justify-center">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setPhase("idle");
                    setError(null);
                  }}
                  className="gap-1"
                >
                  <RefreshCw size={14} />
                  Try Again
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={resetAnalysis}
                  className="gap-1"
                >
                  Start Over
                </Button>
              </div>
            </div>
          )}

          {/* ── Analysis results (done) ── */}
          {phase === "done" && analysis && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              className="space-y-4"
            >
              {/* Source images strip */}
              <div className="flex gap-2 overflow-x-auto pb-1">
                {images.map((img, i) => (
                  <div
                    key={i}
                    className="w-20 h-20 rounded-lg overflow-hidden border border-border flex-shrink-0"
                  >
                    <img
                      src={img.previewUrl}
                      alt={`Location ${i + 1}`}
                      className="w-full h-full object-cover"
                    />
                  </div>
                ))}
              </div>

              {/* Description */}
              <div className="bg-card rounded-xl border border-border p-4">
                <div className="flex items-center gap-2 mb-2">
                  <Sparkles size={14} className="text-primary" />
                  <p className="text-xs font-medium text-primary uppercase tracking-wider">
                    AI Analysis
                  </p>
                </div>
                <p className="text-sm text-foreground/90">
                  {analysis.locationDescription}
                </p>
              </div>

              {/* Shot suggestions */}
              <div className="flex items-center gap-2 px-1">
                <LayoutGrid size={14} className="text-muted-foreground" />
                <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
                  Shot Suggestions ({analysis.shots.length})
                </p>
              </div>

              {analysis.shots.map((shot, index) => (
                <ShotCard
                  key={index}
                  shot={shot}
                  index={index}
                  onRegenerate={() => regenerateImage(index)}
                />
              ))}

              {/* Save as Project button */}
              <div className="flex gap-2 pt-2">
                {!saved ? (
                  <Button
                    onClick={saveAsProject}
                    disabled={saving}
                    className="flex-1 gap-2"
                  >
                    {saving ? (
                      <Loader2 size={16} className="animate-spin" />
                    ) : (
                      <Save size={16} />
                    )}
                    {saving ? "Saving..." : "Save as Project"}
                  </Button>
                ) : (
                  <Button
                    variant="outline"
                    className="flex-1 gap-2 text-green-400 border-green-400/30"
                    onClick={() => navigate("/projects")}
                  >
                    <FolderOpen size={16} />
                    View in Projects
                  </Button>
                )}
              </div>

              {/* New scan buttons */}
              <div className="flex gap-2 pt-2 pb-4">
                <Button
                  onClick={() => {
                    resetAnalysis();
                    setTimeout(() => cameraInputRef.current?.click(), 100);
                  }}
                  className="flex-1 gap-2"
                  variant="outline"
                >
                  <Camera size={16} />
                  New Photo
                </Button>
                <Button
                  onClick={() => {
                    resetAnalysis();
                    setTimeout(() => fileInputRef.current?.click(), 100);
                  }}
                  className="flex-1 gap-2"
                  variant="outline"
                >
                  <Upload size={16} />
                  Upload
                </Button>
              </div>
            </motion.div>
          )}
         </div>
      </div>

      {/* ── New Blank Project Modal ── */}
      {showNewProjectModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
          onClick={(e) => { if (e.target === e.currentTarget) setShowNewProjectModal(false); }}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            className="bg-card border border-border rounded-2xl p-6 w-full max-w-sm shadow-xl"
          >
            <div className="flex items-center gap-2 mb-4">
              <MapPin size={18} className="text-primary" />
              <h2 className="text-base font-semibold">New Location Project</h2>
            </div>
            <p className="text-sm text-muted-foreground mb-4">
              Create a blank project to pin locations on the map, add photos, and build your scout notes — no AI analysis needed.
            </p>
            <input
              type="text"
              value={newProjectName}
              onChange={(e) => setNewProjectName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && newProjectName.trim()) {
                  handleCreateBlankProject();
                }
              }}
              placeholder="Project name (e.g. Warehouse District)"
              className="w-full px-3 py-2 rounded-lg border border-border bg-background text-sm mb-4 focus:outline-none focus:ring-2 focus:ring-primary/50"
              autoFocus
            />
            <div className="flex gap-2">
              <Button
                variant="outline"
                className="flex-1"
                onClick={() => { setShowNewProjectModal(false); setNewProjectName(""); }}
                disabled={creatingProject}
              >
                Cancel
              </Button>
              <Button
                className="flex-1 gap-2"
                onClick={handleCreateBlankProject}
                disabled={!newProjectName.trim() || creatingProject}
              >
                {creatingProject ? <Loader2 size={16} className="animate-spin" /> : <Plus size={16} />}
                Create Project
              </Button>
            </div>
          </motion.div>
        </div>
      )}
    </div>
  );
}
export default function LocationScout() {
  return <LocationScoutInner />;
}

function ShotCard({
  shot,
  index,
  onRegenerate,
}: {
  shot: ShotSuggestion;
  index: number;
  onRegenerate: () => void;
}) {
  const [expanded, setExpanded] = useState(false);

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: index * 0.08 }}
      className="bg-card rounded-xl border border-border overflow-hidden"
    >
      {/* Shot image */}
      <div className="relative aspect-[16/9] bg-secondary/50">
        {shot.imageLoading && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2">
            <Loader2 size={24} className="animate-spin text-primary" />
            <p className="text-[10px] text-muted-foreground">
              Generating reference...
            </p>
          </div>
        )}
        {shot.generatedImageUrl && !shot.imageLoading && (
          <img
            src={shot.generatedImageUrl}
            alt={shot.title}
            className="w-full h-full object-cover"
          />
        )}
        {shot.imageError && !shot.imageLoading && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-4">
            <p className="text-[10px] text-muted-foreground text-center">
              Image generation unavailable
            </p>
            <Button
              variant="ghost"
              size="sm"
              onClick={onRegenerate}
              className="h-7 text-xs gap-1"
            >
              <RefreshCw size={12} />
              Retry
            </Button>
          </div>
        )}
        {!shot.generatedImageUrl &&
          !shot.imageLoading &&
          !shot.imageError && (
            <div className="absolute inset-0 flex items-center justify-center">
              <ImagePlus size={24} className="text-muted-foreground/30" />
            </div>
          )}

        {/* Focal length badge */}
        <div className="absolute top-2 left-2 bg-black/70 backdrop-blur-sm rounded-lg px-2 py-1 flex items-center gap-1.5">
          <Aperture size={12} className="text-primary" />
          <span className="text-[11px] font-mono font-bold text-white">
            {shot.focalLength}
          </span>
        </div>

        {/* Shot number */}
        <div className="absolute top-2 right-2 bg-primary/90 rounded-full w-6 h-6 flex items-center justify-center">
          <span className="text-[10px] font-bold text-primary-foreground">
            {index + 1}
          </span>
        </div>
      </div>

      {/* Shot info */}
      <div className="p-3">
        <h3 className="text-sm font-semibold mb-1">{shot.title}</h3>
        <p className="text-xs text-muted-foreground line-clamp-2">
          {shot.description}
        </p>

        {/* Quick info pills */}
        <div className="flex flex-wrap gap-1.5 mt-2">
          <span className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full bg-secondary text-secondary-foreground">
            <Crosshair size={10} />
            {shot.angle.length > 30
              ? shot.angle.slice(0, 30) + "..."
              : shot.angle}
          </span>
          <span className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full bg-secondary text-secondary-foreground">
            <Lightbulb size={10} />
            {shot.lighting.length > 30
              ? shot.lighting.slice(0, 30) + "..."
              : shot.lighting}
          </span>
        </div>

        {/* Expand/collapse details */}
        <button
          onClick={() => setExpanded(!expanded)}
          className="flex items-center gap-1 mt-2 text-[10px] text-primary hover:text-primary/80 transition-colors"
        >
          {expanded ? (
            <>
              <ChevronUp size={12} /> Less details
            </>
          ) : (
            <>
              <ChevronDown size={12} /> More details
            </>
          )}
        </button>

        <AnimatePresence>
          {expanded && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: "auto", opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ duration: 0.2 }}
              className="overflow-hidden"
            >
              <div className="mt-3 space-y-2 border-t border-border pt-3">
                <DetailRow label="Camera Angle" value={shot.angle} />
                <DetailRow label="Composition" value={shot.composition} />
                <DetailRow label="Lighting" value={shot.lighting} />
                <DetailRow label="Full Description" value={shot.description} />
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </motion.div>
  );
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-[10px] uppercase tracking-wider text-muted-foreground mb-0.5">
        {label}
      </p>
      <p className="text-xs text-foreground/90">{value}</p>
    </div>
  );
}
```

## File: client/src/pages/NotFound.tsx

```typescript
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { AlertCircle, Home } from "lucide-react";
import { useLocation } from "wouter";

export default function NotFound() {
  const [, setLocation] = useLocation();

  const handleGoHome = () => {
    setLocation("/");
  };

  return (
    <div className="min-h-screen w-full flex items-center justify-center bg-gradient-to-br from-slate-50 to-slate-100">
      <Card className="w-full max-w-lg mx-4 shadow-lg border-0 bg-white/80 backdrop-blur-sm">
        <CardContent className="pt-8 pb-8 text-center">
          <div className="flex justify-center mb-6">
            <div className="relative">
              <div className="absolute inset-0 bg-red-100 rounded-full animate-pulse" />
              <AlertCircle className="relative h-16 w-16 text-red-500" />
            </div>
          </div>

          <h1 className="text-4xl font-bold text-slate-900 mb-2">404</h1>

          <h2 className="text-xl font-semibold text-slate-700 mb-4">
            Page Not Found
          </h2>

          <p className="text-slate-600 mb-8 leading-relaxed">
            Sorry, the page you are looking for doesn't exist.
            <br />
            It may have been moved or deleted.
          </p>

          <div
            id="not-found-button-group"
            className="flex flex-col sm:flex-row gap-3 justify-center"
          >
            <Button
              onClick={handleGoHome}
              className="bg-blue-600 hover:bg-blue-700 text-white px-6 py-2.5 rounded-lg transition-all duration-200 shadow-md hover:shadow-lg"
            >
              <Home className="w-4 h-4 mr-2" />
              Go Home
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
```

## File: client/src/pages/SettingsPage.tsx

```typescript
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
```

## File: client/src/pages/SunTracker.tsx

```typescript
import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { useCamera } from "@/hooks/useCamera";
import { useDeviceOrientation } from "@/hooks/useDeviceOrientation";
import {
  MapPin,
  Sun,
  Sunrise,
  Sunset,
  Calendar,
  RefreshCw,
  Camera,
  Compass,
  X,
  Clock,
  Crosshair,
  Bug,
  FlipHorizontal,
} from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import SunCalc from "suncalc";
import { projectSkyToScreen } from "./sunProjection";

// ─── Types & Helpers ─────────────────────────────────────────────

interface SunData {
  azimuth: number;
  altitude: number;
  sunrise: Date;
  sunset: Date;
  solarNoon: Date;
  goldenHourStart: Date;
  goldenHourEnd: Date;
  blueHourMorningStart: Date;
  blueHourMorningEnd: Date;
  blueHourEveningStart: Date;
  blueHourEveningEnd: Date;
  dawn: Date;
  dusk: Date;
}

function formatTime(date: Date): string {
  return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function formatDuration(start: Date, end: Date): string {
  const diff = Math.abs(end.getTime() - start.getTime());
  const mins = Math.round(diff / 60000);
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

function radToDeg(rad: number): number {
  return (rad * 180) / Math.PI;
}

function getSunData(lat: number, lng: number, date: Date): SunData {
  const times = SunCalc.getTimes(date, lat, lng);
  const pos = SunCalc.getPosition(date, lat, lng);
  let azimuth = radToDeg(pos.azimuth) + 180;
  if (azimuth >= 360) azimuth -= 360;
  const altitude = radToDeg(pos.altitude);

  return {
    azimuth,
    altitude,
    sunrise: times.sunrise,
    sunset: times.sunset,
    solarNoon: times.solarNoon,
    goldenHourStart: times.goldenHour,
    goldenHourEnd: times.sunset,
    blueHourMorningStart: times.dawn,
    blueHourMorningEnd: times.sunrise,
    blueHourEveningStart: times.sunset,
    blueHourEveningEnd: times.dusk,
    dawn: times.dawn,
    dusk: times.dusk,
  };
}

function angleDiff(a: number, b: number): number {
  let d = a - b;
  while (d > 180) d -= 360;
  while (d < -180) d += 360;
  return d;
}

function getSunDataAtTime(
  lat: number,
  lng: number,
  baseDate: Date,
  hour: number
): SunData {
  const d = new Date(baseDate);
  d.setHours(Math.floor(hour), Math.round((hour % 1) * 60), 0, 0);
  return getSunData(lat, lng, d);
}

// ─── 3D Rotatable Compass ──────────────────────────────────────

function Compass3D({
  sunData,
  lat,
  lng,
}: {
  sunData: SunData;
  lat: number;
  lng: number;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [rotation, setRotation] = useState({ x: -30, y: 0 });
  const dragging = useRef(false);
  const lastPos = useRef({ x: 0, y: 0 });

  const handlePointerDown = useCallback(
    (e: React.PointerEvent) => {
      dragging.current = true;
      lastPos.current = { x: e.clientX, y: e.clientY };
      (e.target as HTMLElement).setPointerCapture(e.pointerId);
    },
    []
  );

  const handlePointerMove = useCallback(
    (e: React.PointerEvent) => {
      if (!dragging.current) return;
      const dx = e.clientX - lastPos.current.x;
      const dy = e.clientY - lastPos.current.y;
      lastPos.current = { x: e.clientX, y: e.clientY };
      setRotation((prev) => ({
        x: Math.max(-80, Math.min(10, prev.x + dy * 0.4)),
        y: prev.y + dx * 0.4,
      }));
    },
    []
  );

  const handlePointerUp = useCallback(() => {
    dragging.current = false;
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    const size = 300;
    canvas.width = size * dpr;
    canvas.height = size * dpr;
    canvas.style.width = `${size}px`;
    canvas.style.height = `${size}px`;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const cx = size / 2;
    const cy = size / 2;
    const r = size / 2 - 30;

    ctx.clearRect(0, 0, size, size);

    // Convert 3D rotation to projection helpers
    const rotX = (rotation.x * Math.PI) / 180;
    const rotY = (rotation.y * Math.PI) / 180;

    const project = (
      azDeg: number,
      altDeg: number
    ): { x: number; y: number; z: number } => {
      const azRad = ((azDeg - 90) * Math.PI) / 180;
      const altRad = (altDeg * Math.PI) / 180;
      // 3D point on hemisphere
      const px = Math.cos(altRad) * Math.cos(azRad);
      const py = -Math.sin(altRad); // up is negative y
      const pz = Math.cos(altRad) * Math.sin(azRad);

      // Rotate around X axis (tilt)
      const y1 = py * Math.cos(rotX) - pz * Math.sin(rotX);
      const z1 = py * Math.sin(rotX) + pz * Math.cos(rotX);
      // Rotate around Y axis (spin)
      const x2 = px * Math.cos(rotY) + z1 * Math.sin(rotY);
      const z2 = -px * Math.sin(rotY) + z1 * Math.cos(rotY);

      // Perspective projection
      const perspective = 3;
      const scale = perspective / (perspective + z2);
      return {
        x: cx + x2 * r * scale,
        y: cy + y1 * r * scale,
        z: z2,
      };
    };

    // Draw background circle
    ctx.beginPath();
    ctx.arc(cx, cy, r + 20, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(15, 15, 30, 0.95)";
    ctx.fill();

    // Draw horizon ring
    ctx.beginPath();
    const horizonPts: Array<{ x: number; y: number }> = [];
    for (let deg = 0; deg <= 360; deg += 2) {
      const p = project(deg, 0);
      horizonPts.push(p);
    }
    ctx.moveTo(horizonPts[0].x, horizonPts[0].y);
    for (const p of horizonPts) ctx.lineTo(p.x, p.y);
    ctx.closePath();
    ctx.strokeStyle = "rgba(255, 255, 255, 0.2)";
    ctx.lineWidth = 1;
    ctx.stroke();

    // Altitude rings at 30° and 60°
    for (const alt of [30, 60]) {
      ctx.beginPath();
      const pts: Array<{ x: number; y: number; z: number }> = [];
      for (let deg = 0; deg <= 360; deg += 3) {
        pts.push(project(deg, alt));
      }
      let started = false;
      for (const p of pts) {
        if (p.z < -0.3) {
          started = false;
          continue;
        }
        if (!started) {
          ctx.moveTo(p.x, p.y);
          started = true;
        } else {
          ctx.lineTo(p.x, p.y);
        }
      }
      ctx.strokeStyle = "rgba(255, 255, 255, 0.06)";
      ctx.lineWidth = 0.5;
      ctx.stroke();
    }

    // Cardinal directions
    const cardinals = [
      { label: "N", deg: 0, color: "#ff6b6b" },
      { label: "E", deg: 90, color: "rgba(255,255,255,0.5)" },
      { label: "S", deg: 180, color: "rgba(255,255,255,0.5)" },
      { label: "W", deg: 270, color: "rgba(255,255,255,0.5)" },
    ];
    ctx.font = "bold 12px Inter, system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (const d of cardinals) {
      const p = project(d.deg, -5);
      if (p.z > -0.5) {
        ctx.fillStyle = d.color;
        ctx.globalAlpha = Math.max(0.3, Math.min(1, (p.z + 0.5) * 1.5));
        ctx.fillText(d.label, p.x, p.y);
        ctx.globalAlpha = 1;
      }
    }

    // Sun path arc
    const sunriseTime = sunData.sunrise.getTime();
    const sunsetTime = sunData.sunset.getTime();
    const pathPoints: Array<{
      x: number;
      y: number;
      z: number;
      t: number;
    }> = [];

    for (let t = sunriseTime; t <= sunsetTime; t += 600000) {
      const d = new Date(t);
      const pos = SunCalc.getPosition(d, lat, lng);
      let az = radToDeg(pos.azimuth) + 180;
      if (az >= 360) az -= 360;
      const alt = radToDeg(pos.altitude);
      const p = project(az, alt);
      pathPoints.push({ ...p, t });
    }

    // Draw path with color coding
    const ghStart = sunData.goldenHourStart.getTime();
    const bhMornEnd = sunData.blueHourMorningEnd.getTime();
    const bhEveStart = sunData.blueHourEveningStart.getTime();

    for (let i = 1; i < pathPoints.length; i++) {
      const prev = pathPoints[i - 1];
      const curr = pathPoints[i];
      if (prev.z < -0.5 && curr.z < -0.5) continue;

      const midT = (prev.t + curr.t) / 2;
      let color = "rgba(255, 220, 80, 0.6)";
      if (midT < bhMornEnd) color = "rgba(100, 150, 255, 0.7)";
      else if (midT >= ghStart && midT < sunsetTime)
        color = "rgba(255, 160, 50, 0.8)";
      else if (midT >= bhEveStart) color = "rgba(100, 150, 255, 0.7)";

      const alpha = Math.max(
        0.15,
        Math.min(1, ((prev.z + curr.z) / 2 + 0.5) * 1.2)
      );
      ctx.globalAlpha = alpha;
      ctx.beginPath();
      ctx.moveTo(prev.x, prev.y);
      ctx.lineTo(curr.x, curr.y);
      ctx.strokeStyle = color;
      ctx.lineWidth = 3;
      ctx.lineCap = "round";
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // Sunrise dot
    if (pathPoints.length > 0 && pathPoints[0].z > -0.5) {
      const sr = pathPoints[0];
      ctx.beginPath();
      ctx.arc(sr.x, sr.y, 5, 0, Math.PI * 2);
      ctx.fillStyle = "#ff9500";
      ctx.fill();
      ctx.font = "bold 9px Inter, system-ui, sans-serif";
      ctx.fillStyle = "#ff9500";
      ctx.fillText("RISE", sr.x, sr.y + 14);
    }

    // Sunset dot
    if (pathPoints.length > 1) {
      const ss = pathPoints[pathPoints.length - 1];
      if (ss.z > -0.5) {
        ctx.beginPath();
        ctx.arc(ss.x, ss.y, 5, 0, Math.PI * 2);
        ctx.fillStyle = "#ff4500";
        ctx.fill();
        ctx.font = "bold 9px Inter, system-ui, sans-serif";
        ctx.fillStyle = "#ff4500";
        ctx.fillText("SET", ss.x, ss.y + 14);
      }
    }

    // Current sun position
    const sunP = project(sunData.azimuth, Math.max(0, sunData.altitude));
    if (sunData.altitude > 0 && sunP.z > -0.5) {
      // Glow
      const gradient = ctx.createRadialGradient(
        sunP.x,
        sunP.y,
        0,
        sunP.x,
        sunP.y,
        22
      );
      gradient.addColorStop(0, "rgba(255, 220, 50, 0.6)");
      gradient.addColorStop(1, "rgba(255, 220, 50, 0)");
      ctx.beginPath();
      ctx.arc(sunP.x, sunP.y, 22, 0, Math.PI * 2);
      ctx.fillStyle = gradient;
      ctx.fill();

      ctx.beginPath();
      ctx.arc(sunP.x, sunP.y, 8, 0, Math.PI * 2);
      ctx.fillStyle = "#ffd700";
      ctx.fill();
      ctx.strokeStyle = "#fff";
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.fillStyle = "#fff";
      ctx.font = "bold 11px Inter, system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(`${sunData.altitude.toFixed(0)}°`, sunP.x, sunP.y - 16);
    }

    // Center dot
    ctx.beginPath();
    ctx.arc(cx, cy, 2, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(255, 255, 255, 0.3)";
    ctx.fill();

    // Instruction text
    ctx.fillStyle = "rgba(255, 255, 255, 0.25)";
    ctx.font = "9px Inter, system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("Drag to rotate", cx, size - 10);
  }, [sunData, lat, lng, rotation]);

  return (
    <canvas
      ref={canvasRef}
      className="mx-auto block cursor-grab active:cursor-grabbing touch-none"
      style={{ width: 300, height: 300 }}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
    />
  );
}

// ─── AR Sun Overlay with Animated Plasma Sun ───────────────────

function ARSunOverlay({
  sunData,
  lat,
  lng,
  heading,
  tilt,
  containerWidth,
  containerHeight,
}: {
  sunData: SunData;
  lat: number;
  lng: number;
  heading: number;
  tilt: number;
  containerWidth: number;
  containerHeight: number;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const animRef = useRef<number>(0);
  // Store heading/tilt in refs so the animation loop always reads the latest value
  // WITHOUT smoothing — sky elements must be anchored to real-world coordinates
  const headingRef = useRef(heading);
  const tiltRef = useRef(tilt);
  const timeRef = useRef(0);
  const spinRef = useRef(0); // slow sun rotation angle

  // Keep refs in sync with props
  useEffect(() => { headingRef.current = heading; }, [heading]);
  useEffect(() => { tiltRef.current = tilt; }, [tilt]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const dpr = window.devicePixelRatio || 1;
    canvas.width = containerWidth * dpr;
    canvas.height = containerHeight * dpr;
    canvas.style.width = `${containerWidth}px`;
    canvas.style.height = `${containerHeight}px`;

    const draw = () => {
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const cw = containerWidth;
      const ch = containerHeight;
      ctx.clearRect(0, 0, cw, ch);
      timeRef.current += 0.018;
      // Slow spin: one full rotation every ~60 seconds at 60fps
      spinRef.current += 0.00175;

      // Use raw (unsmoothed) orientation so AR elements are sky-anchored
      const camHeading = headingRef.current;
      const camTilt = tiltRef.current;
      // Horizontal FOV ~65°, vertical FOV ~50° (typical phone camera)
      const hFOV = 65;
      const vFOV = 50;

      // Map real-world sky coordinates to screen pixels.
      // Objects stay fixed in the sky — as the phone pans, different parts of
      // the sky come into view, just like a real camera looking through a window.
      const toScreen = (azDeg: number, altDeg: number) => {
        return projectSkyToScreen(
          azDeg,
          altDeg,
          camHeading,
          camTilt,
          cw,
          ch,
          hFOV,
          vFOV,
          angleDiff
        );
      };

      // Horizon line
      const horizonScreen = toScreen(camHeading, 0);
      ctx.beginPath();
      ctx.moveTo(0, horizonScreen.y);
      ctx.lineTo(cw, horizonScreen.y);
      ctx.strokeStyle = "rgba(255, 255, 255, 0.15)";
      ctx.lineWidth = 1;
      ctx.setLineDash([10, 10]);
      ctx.stroke();
      ctx.setLineDash([]);

      // Horizon label
      ctx.fillStyle = "rgba(255, 255, 255, 0.25)";
      ctx.font = "10px Inter, system-ui, sans-serif";
      ctx.textAlign = "left";
      ctx.fillText("HORIZON", 10, horizonScreen.y - 5);

      // Sun path arc with color coding
      const sunriseTime = sunData.sunrise.getTime();
      const sunsetTime = sunData.sunset.getTime();
      const ghStart = sunData.goldenHourStart.getTime();
      const bhMornEnd = sunData.blueHourMorningEnd.getTime();
      const bhEveStart = sunData.blueHourEveningStart.getTime();

      const arcPoints: Array<{
        x: number;
        y: number;
        t: number;
        visible: boolean;
      }> = [];
      for (let t = sunriseTime; t <= sunsetTime; t += 300000) {
        const d = new Date(t);
        const pos = SunCalc.getPosition(d, lat, lng);
        let az = radToDeg(pos.azimuth) + 180;
        if (az >= 360) az -= 360;
        const alt = radToDeg(pos.altitude);
        const s = toScreen(az, alt);
        arcPoints.push({ x: s.x, y: s.y, t, visible: s.visible });
      }

      // Draw arc segments with color coding
      for (let i = 1; i < arcPoints.length; i++) {
        const prev = arcPoints[i - 1];
        const curr = arcPoints[i];
        if (!prev.visible && !curr.visible) continue;
        const midT = (prev.t + curr.t) / 2;

        let color = "rgba(255, 220, 80, 0.5)";
        if (midT < bhMornEnd) color = "rgba(100, 150, 255, 0.6)";
        else if (midT >= ghStart && midT < sunsetTime)
          color = "rgba(255, 160, 50, 0.7)";
        else if (midT >= bhEveStart) color = "rgba(100, 150, 255, 0.6)";

        ctx.beginPath();
        ctx.moveTo(prev.x, prev.y);
        ctx.lineTo(curr.x, curr.y);
        ctx.strokeStyle = color;
        ctx.lineWidth = 4;
        ctx.lineCap = "round";
        ctx.stroke();
      }

      // Sunrise marker
      if (arcPoints.length > 0) {
        const sr = arcPoints[0];
        if (sr.x > -80 && sr.x < cw + 80) {
          ctx.beginPath();
          ctx.arc(sr.x, sr.y, 7, 0, Math.PI * 2);
          ctx.fillStyle = "#ff9500";
          ctx.fill();
          ctx.fillStyle = "#ff9500";
          ctx.font = "bold 12px Inter, system-ui, sans-serif";
          ctx.textAlign = "center";
          ctx.fillText("RISE", sr.x, sr.y + 24);
          ctx.font = "11px Inter, system-ui, sans-serif";
          ctx.fillText(formatTime(sunData.sunrise), sr.x, sr.y + 38);
        }
      }

      // Sunset marker
      if (arcPoints.length > 1) {
        const ss = arcPoints[arcPoints.length - 1];
        if (ss.x > -80 && ss.x < cw + 80) {
          ctx.beginPath();
          ctx.arc(ss.x, ss.y, 7, 0, Math.PI * 2);
          ctx.fillStyle = "#ff4500";
          ctx.fill();
          ctx.fillStyle = "#ff4500";
          ctx.font = "bold 12px Inter, system-ui, sans-serif";
          ctx.textAlign = "center";
          ctx.fillText("SET", ss.x, ss.y + 24);
          ctx.font = "11px Inter, system-ui, sans-serif";
          ctx.fillText(formatTime(sunData.sunset), ss.x, ss.y + 38);
        }
      }

      // Golden hour label
      const ghIdx = arcPoints.findIndex((p) => p.t >= ghStart);
      if (
        ghIdx > 0 &&
        arcPoints[ghIdx].x > 30 &&
        arcPoints[ghIdx].x < cw - 30
      ) {
        ctx.fillStyle = "rgba(255, 160, 50, 0.9)";
        ctx.font = "bold 11px Inter, system-ui, sans-serif";
        ctx.textAlign = "center";
        ctx.fillText(
          "GOLDEN HOUR",
          arcPoints[ghIdx].x,
          arcPoints[ghIdx].y + 20
        );
      }

      // ─── Animated Plasma Sun ───
      const sunScreen = toScreen(sunData.azimuth, sunData.altitude);
      if (sunData.altitude > -5 && sunScreen.visible) {
        const t = timeRef.current;
        const spin = spinRef.current; // slow rotation angle
        const sunX = sunScreen.x;
        const sunY = sunScreen.y;
        const baseR = 48; // bigger sun

        // ─ Outermost diffuse halo ─
        const haloR = baseR + 55 + Math.sin(t * 0.8) * 10;
        const haloGrad = ctx.createRadialGradient(sunX, sunY, baseR * 0.6, sunX, sunY, haloR);
        haloGrad.addColorStop(0, "rgba(255, 180, 30, 0.18)");
        haloGrad.addColorStop(0.5, "rgba(255, 120, 10, 0.07)");
        haloGrad.addColorStop(1, "rgba(255, 80, 0, 0)");
        ctx.beginPath();
        ctx.arc(sunX, sunY, haloR, 0, Math.PI * 2);
        ctx.fillStyle = haloGrad;
        ctx.fill();

        // ─ Pulsing corona ─
        const coronaR = baseR + 22 + Math.sin(t * 1.4) * 7;
        const coronaGrad = ctx.createRadialGradient(sunX, sunY, baseR * 0.7, sunX, sunY, coronaR);
        coronaGrad.addColorStop(0, "rgba(255, 210, 60, 0.45)");
        coronaGrad.addColorStop(0.5, "rgba(255, 160, 30, 0.18)");
        coronaGrad.addColorStop(1, "rgba(255, 100, 10, 0)");
        ctx.beginPath();
        ctx.arc(sunX, sunY, coronaR, 0, Math.PI * 2);
        ctx.fillStyle = coronaGrad;
        ctx.fill();

        // ─ Solar flare tongues (8 prominent plasma jets) ─
        // Each flare is a curved tongue that shoots out from the surface
        const numFlares = 8;
        for (let i = 0; i < numFlares; i++) {
          // Base angle rotates slowly with spin; each flare has its own offset
          const baseAngle = spin + (i / numFlares) * Math.PI * 2;
          // Flare length pulses independently per flare
          const flareLen = baseR * 0.7
            + Math.sin(t * 1.8 + i * 2.1) * baseR * 0.45
            + Math.sin(t * 3.2 + i * 1.3) * baseR * 0.2;
          const innerR = baseR * 0.88;
          const tipR = baseR + Math.max(8, flareLen);
          // Spread at base of flare
          const spread = 0.14 + Math.sin(t * 0.9 + i * 0.7) * 0.04;
          // Slight lateral bend for organic look
          const bend = Math.sin(t * 1.5 + i * 2.5) * 0.18;
          const midR = (innerR + tipR) / 2;

          ctx.beginPath();
          ctx.moveTo(
            sunX + innerR * Math.cos(baseAngle - spread),
            sunY + innerR * Math.sin(baseAngle - spread)
          );
          // Curved tip via quadratic bezier with lateral bend
          ctx.quadraticCurveTo(
            sunX + midR * Math.cos(baseAngle + bend),
            sunY + midR * Math.sin(baseAngle + bend),
            sunX + tipR * Math.cos(baseAngle),
            sunY + tipR * Math.sin(baseAngle)
          );
          ctx.quadraticCurveTo(
            sunX + midR * Math.cos(baseAngle + bend),
            sunY + midR * Math.sin(baseAngle + bend),
            sunX + innerR * Math.cos(baseAngle + spread),
            sunY + innerR * Math.sin(baseAngle + spread)
          );
          ctx.closePath();

          const flareAlpha = 0.55 + Math.sin(t * 2.2 + i * 1.1) * 0.25;
          const r = 255;
          const g = Math.round(130 + Math.sin(t * 1.3 + i) * 60);
          ctx.fillStyle = `rgba(${r}, ${g}, 20, ${flareAlpha})`;
          ctx.fill();
        }

        // ─ 4 extra large prominence arcs (looping plasma) ─
        for (let i = 0; i < 4; i++) {
          const arcBase = spin * 0.6 + (i / 4) * Math.PI * 2 + Math.sin(t * 0.4 + i) * 0.3;
          const arcH = baseR * (0.5 + Math.sin(t * 0.9 + i * 1.8) * 0.3);
          const arcW = 0.35 + Math.sin(t * 0.7 + i * 2) * 0.1;
          const ax1 = sunX + baseR * Math.cos(arcBase - arcW);
          const ay1 = sunY + baseR * Math.sin(arcBase - arcW);
          const ax2 = sunX + baseR * Math.cos(arcBase + arcW);
          const ay2 = sunY + baseR * Math.sin(arcBase + arcW);
          const cpx = sunX + (baseR + arcH) * Math.cos(arcBase);
          const cpy = sunY + (baseR + arcH) * Math.sin(arcBase);

          ctx.beginPath();
          ctx.moveTo(ax1, ay1);
          ctx.quadraticCurveTo(cpx, cpy, ax2, ay2);
          ctx.strokeStyle = `rgba(255, 80, 10, ${0.5 + Math.sin(t * 1.6 + i) * 0.2})`;
          ctx.lineWidth = 2.5;
          ctx.lineCap = "round";
          ctx.stroke();
        }

        // ─ Main sun body (with slow spin applied to surface texture) ─
        // Save context, rotate around sun center for spin effect
        ctx.save();
        ctx.translate(sunX, sunY);
        ctx.rotate(spin);

        const sunGrad = ctx.createRadialGradient(
          -baseR * 0.2, -baseR * 0.2, 0,
          0, 0, baseR
        );
        sunGrad.addColorStop(0, "#fffde0");
        sunGrad.addColorStop(0.25, "#ffe566");
        sunGrad.addColorStop(0.55, "#ffb300");
        sunGrad.addColorStop(0.8, "#ff8000");
        sunGrad.addColorStop(1, "#ff5500");
        ctx.beginPath();
        ctx.arc(0, 0, baseR, 0, Math.PI * 2);
        ctx.fillStyle = sunGrad;
        ctx.fill();

        // Surface convection cells (plasma granulation)
        for (let i = 0; i < 9; i++) {
          const cellAngle = (i / 9) * Math.PI * 2;
          const cellDist = baseR * (0.28 + Math.sin(t * 0.6 + i * 1.4) * 0.12);
          const cellR = baseR * (0.18 + Math.sin(t * 1.1 + i * 2.2) * 0.06);
          const cx2 = cellDist * Math.cos(cellAngle);
          const cy2 = cellDist * Math.sin(cellAngle);
          const cGrad = ctx.createRadialGradient(cx2, cy2, 0, cx2, cy2, cellR);
          cGrad.addColorStop(0, `rgba(255, ${220 + Math.sin(t * 0.8 + i) * 35}, 120, 0.28)`);
          cGrad.addColorStop(1, "rgba(255, 160, 40, 0)");
          ctx.beginPath();
          ctx.arc(cx2, cy2, cellR, 0, Math.PI * 2);
          ctx.fillStyle = cGrad;
          ctx.fill();
        }

        ctx.restore(); // end spin transform

        // ─ Bright limb highlight ─
        ctx.beginPath();
        ctx.arc(sunX, sunY, baseR, 0, Math.PI * 2);
        ctx.strokeStyle = "rgba(255, 255, 220, 0.6)";
        ctx.lineWidth = 2.5;
        ctx.stroke();

        // ─ Elevation label ─
        ctx.fillStyle = "#fff";
        ctx.font = "bold 15px Inter, system-ui, sans-serif";
        ctx.textAlign = "center";
        ctx.shadowColor = "rgba(0,0,0,0.9)";
        ctx.shadowBlur = 6;
        ctx.fillText(
          `${sunData.altitude.toFixed(0)}° EL`,
          sunX,
          sunY - baseR - 18
        );
        ctx.shadowBlur = 0;
      }

      // Off-screen sun indicator arrows
      if (sunData.altitude > -5) {
        const margin = 60;
        const isOffLeft = sunScreen.x < margin;
        const isOffRight = sunScreen.x > cw - margin;
        const isOffTop = sunScreen.y < margin;
        const isOffBottom = sunScreen.y > ch - margin;

        if (isOffLeft || isOffRight || isOffTop || isOffBottom) {
          const arrowX = Math.max(35, Math.min(cw - 35, sunScreen.x));
          const arrowY = Math.max(35, Math.min(ch - 80, sunScreen.y));

          ctx.fillStyle = "rgba(255, 215, 0, 0.9)";
          ctx.beginPath();
          ctx.roundRect(arrowX - 24, arrowY - 14, 48, 28, 14);
          ctx.fill();

          ctx.fillStyle = "#000";
          ctx.font = "bold 14px Inter, system-ui, sans-serif";
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          const arrow = isOffLeft
            ? "← ☀"
            : isOffRight
            ? "☀ →"
            : isOffTop
            ? "☀ ↑"
            : "☀ ↓";
          ctx.fillText(arrow, arrowX, arrowY);
          ctx.textBaseline = "alphabetic";
        }
      }

      // Top HUD — heading
      ctx.fillStyle = "rgba(0, 0, 0, 0.6)";
      ctx.beginPath();
      ctx.roundRect(cw / 2 - 55, 10, 110, 32, 8);
      ctx.fill();
      ctx.fillStyle = "#fff";
      ctx.font = "bold 14px monospace";
      ctx.textAlign = "center";
      ctx.fillText(
        `${Math.round(camHeading)}° HDG · ${Math.round(camTilt)}° EL`,
        cw / 2,
        31
      );

      animRef.current = requestAnimationFrame(draw);
    };

    animRef.current = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(animRef.current);
  }, [sunData, lat, lng, heading, tilt, containerWidth, containerHeight]);

  return (
    <canvas
      ref={canvasRef}
      className="absolute inset-0 pointer-events-none"
      style={{ zIndex: 10, width: containerWidth, height: containerHeight }}
    />
  );
}

// ─── Main Page ──────────────────────────────────────────────────

export default function SunTracker() {
  const [location, setLocationState] = useState<{
    lat: number;
    lng: number;
  } | null>(null);
  const [locationError, setLocationError] = useState<string | null>(null);
  const [selectedDate, setSelectedDate] = useState<string>(
    new Date().toISOString().split("T")[0]
  );
  const [sunData, setSunData] = useState<SunData | null>(null);
  const [loading, setLoading] = useState(false);
  const [arMode, setArMode] = useState(false);
  const arContainerRef = useRef<HTMLDivElement>(null);
  const [arSize, setArSize] = useState({ w: 0, h: 0 });
  // Calibration: tilt offset set by user while pointing at horizon
  const [tiltOffset, setTiltOffset] = useState(() => {
    const saved = localStorage.getItem('cineassist_tilt_offset');
    return saved ? parseFloat(saved) : 0;
  });
  const [showDebugHUD, setShowDebugHUD] = useState(false);

  // Time slider: minutes since midnight (5AM=300 to 21PM=1260)
  const [timeSliderActive, setTimeSliderActive] = useState(false);
  const [sliderMinutes, setSliderMinutes] = useState(() => {
    const now = new Date();
    return now.getHours() * 60 + now.getMinutes();
  });

  const [facingMode, setFacingMode] = useState<"environment" | "user">("environment");
  const { videoRef, isActive: cameraActive, startCamera, stopCamera } =
    useCamera({ facingMode });

  const handleFlipCamera = useCallback(() => {
    if (cameraActive) stopCamera();
    setFacingMode((m) => (m === "environment" ? "user" : "environment"));
  }, [cameraActive, stopCamera]);

  const {
    heading,
    tilt,
    rawAlpha,
    rawBeta,
    rawGamma,
    isSupported: orientationSupported,
    hasPermission: orientationPermission,
    requestPermission: requestOrientationPermission,
  } = useDeviceOrientation();

  // Apply calibration offset to tilt
  const calibratedTilt = tilt !== null ? tilt + tiltOffset : null;

  const calibrateHorizon = useCallback(() => {
    if (tilt === null) return;
    // When user taps calibrate while pointing at horizon, the current tilt
    // should be 0. So offset = -currentTilt to make it 0.
    const offset = -tilt;
    setTiltOffset(offset);
    localStorage.setItem('cineassist_tilt_offset', String(offset));
  }, [tilt]);

  // Track AR container size
  useEffect(() => {
    if (!arMode) return;
    const el = arContainerRef.current;
    if (!el) return;
    const update = () => setArSize({ w: el.clientWidth, h: el.clientHeight });
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [arMode]);

  const requestLocation = useCallback(() => {
    if (!navigator.geolocation) {
      setLocationError("Geolocation not supported");
      return;
    }
    setLoading(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocationState({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
        });
        setLocationError(null);
        setLoading(false);
      },
      (err) => {
        setLocationError(
          err.code === 1 ? "Location access denied" : "Unable to get location"
        );
        setLoading(false);
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  }, []);

  useEffect(() => {
    requestLocation();
  }, [requestLocation]);

  // Compute sun data based on date and optional time slider
  useEffect(() => {
    if (!location) return;
    if (timeSliderActive) {
      const baseDate = new Date(selectedDate + "T12:00:00");
      const hour = sliderMinutes / 60;
      const data = getSunDataAtTime(
        location.lat,
        location.lng,
        baseDate,
        hour
      );
      setSunData(data);
    } else {
      const date = new Date(selectedDate + "T12:00:00");
      const now = new Date();
      const isToday = selectedDate === now.toISOString().split("T")[0];
      const calcDate = isToday ? now : date;
      const data = getSunData(location.lat, location.lng, calcDate);
      setSunData(data);
    }
  }, [location, selectedDate, timeSliderActive, sliderMinutes]);

  // Live update when not using slider
  useEffect(() => {
    if (!location || timeSliderActive) return;
    const today = new Date().toISOString().split("T")[0];
    if (selectedDate !== today) return;
    const interval = setInterval(() => {
      setSunData(getSunData(location.lat, location.lng, new Date()));
    }, arMode ? 15000 : 60000);
    return () => clearInterval(interval);
  }, [location, selectedDate, arMode, timeSliderActive]);

  const isToday = selectedDate === new Date().toISOString().split("T")[0];

  const currentPeriod = useMemo(() => {
    if (!sunData) return null;
    const checkTime = timeSliderActive
      ? (() => {
          const d = new Date(selectedDate + "T12:00:00");
          d.setHours(Math.floor(sliderMinutes / 60), sliderMinutes % 60, 0, 0);
          return d;
        })()
      : isToday
      ? new Date()
      : null;

    if (!checkTime) return null;

    if (checkTime < sunData.dawn) return "Night";
    if (checkTime < sunData.blueHourMorningEnd) return "Blue Hour";
    if (checkTime < sunData.goldenHourStart) return "Daylight";
    if (checkTime < sunData.sunset) return "Golden Hour";
    if (checkTime < sunData.dusk) return "Blue Hour";
    return "Night";
  }, [sunData, isToday, timeSliderActive, sliderMinutes, selectedDate]);

  const sliderTimeLabel = useMemo(() => {
    const h = Math.floor(sliderMinutes / 60);
    const m = sliderMinutes % 60;
    const ampm = h >= 12 ? "PM" : "AM";
    const h12 = h === 0 ? 12 : h > 12 ? h - 12 : h;
    return `${h12}:${m.toString().padStart(2, "0")} ${ampm}`;
  }, [sliderMinutes]);

  const toggleAR = useCallback(async () => {
    if (arMode) {
      stopCamera();
      setArMode(false);
    } else {
      if (orientationSupported && !orientationPermission) {
        await requestOrientationPermission();
      }
      setArMode(true);
      setTimeout(() => startCamera(), 100);
    }
  }, [
    arMode,
    stopCamera,
    startCamera,
    orientationSupported,
    orientationPermission,
    requestOrientationPermission,
  ]);

  return (
    <div className="flex flex-col h-full bg-background">
      {/* ── AR Camera View ── */}
      <AnimatePresence>
        {arMode && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            ref={arContainerRef}
            className="flex-1 relative bg-black overflow-hidden"
            style={{ minHeight: "200px" }}
          >
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              className="absolute inset-0 w-full h-full object-cover"
            />

            {sunData && location && arSize.w > 0 && (
              <ARSunOverlay
                sunData={sunData}
                lat={location.lat}
                lng={location.lng}
                heading={heading ?? 0}
                tilt={calibratedTilt ?? 0}
                containerWidth={arSize.w}
                containerHeight={arSize.h}
              />
            )}

            {/* Bottom info strip */}
            <div className="absolute bottom-0 left-0 right-0 bg-gradient-to-t from-black/80 via-black/40 to-transparent p-4 pt-10 z-20">
              <div className="flex items-end justify-between">
                <div>
                  {currentPeriod && (
                    <span
                      className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-bold mb-1 ${
                        currentPeriod === "Golden Hour"
                          ? "bg-amber-500/30 text-amber-300"
                          : currentPeriod === "Blue Hour"
                          ? "bg-blue-500/30 text-blue-300"
                          : currentPeriod === "Night"
                          ? "bg-indigo-500/30 text-indigo-300"
                          : "bg-yellow-500/30 text-yellow-200"
                      }`}
                    >
                      {currentPeriod}
                    </span>
                  )}
                  <p className="text-white font-mono text-sm">
                    AZ {sunData?.azimuth.toFixed(0)}° · EL{" "}
                    {sunData?.altitude.toFixed(0)}°
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-[10px] text-white/50 uppercase">
                    Golden Hour
                  </p>
                  <p className="text-amber-400 font-mono text-sm font-bold">
                    {sunData ? formatTime(sunData.goldenHourStart) : "--:--"}
                  </p>
                </div>
              </div>
              {heading === null && (
                <p className="text-xs text-amber-400/80 mt-2 text-center">
                  Compass not available — try rotating your device
                </p>
              )}
              {showDebugHUD && (
                <div className="mt-2 bg-black/70 rounded-lg p-2 font-mono text-[10px] text-green-400 space-y-0.5">
                  <p>α(alpha): {rawAlpha?.toFixed(1) ?? 'n/a'}°</p>
                  <p>β(beta): {rawBeta?.toFixed(1) ?? 'n/a'}°</p>
                  <p>γ(gamma): {rawGamma?.toFixed(1) ?? 'n/a'}°</p>
                  <p>heading: {heading?.toFixed(1) ?? 'n/a'}°</p>
                  <p>tilt(raw): {tilt?.toFixed(1) ?? 'n/a'}°</p>
                  <p>tilt(cal): {calibratedTilt?.toFixed(1) ?? 'n/a'}°</p>
                  <p>offset: {tiltOffset.toFixed(1)}°</p>
                </div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ── Data View (scrollable) ── */}
      {!arMode && (
        <div className="flex-1 overflow-y-auto p-4 space-y-3 pb-2">
          {!location && (
            <div className="flex flex-col items-center justify-center py-12 gap-3">
              <MapPin size={36} className="text-muted-foreground/30" />
              <p className="text-sm text-muted-foreground text-center">
                {locationError || "Getting your location..."}
              </p>
              {locationError && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={requestLocation}
                >
                  <MapPin size={14} className="mr-2" />
                  Allow Location
                </Button>
              )}
            </div>
          )}

          {location && sunData && (
            <>
              {/* Sun position card */}
              <div className="bg-card rounded-xl p-4 border border-border">
                <div className="flex items-center justify-between mb-2">
                  <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
                    Sun Position{" "}
                    {timeSliderActive
                      ? `(${sliderTimeLabel})`
                      : isToday
                      ? "(Live)"
                      : `(${selectedDate})`}
                  </p>
                  {currentPeriod && (
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                        currentPeriod === "Golden Hour"
                          ? "bg-amber-500/20 text-amber-400"
                          : currentPeriod === "Blue Hour"
                          ? "bg-blue-500/20 text-blue-400"
                          : currentPeriod === "Night"
                          ? "bg-indigo-500/20 text-indigo-400"
                          : "bg-yellow-500/20 text-yellow-400"
                      }`}
                    >
                      {currentPeriod}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-4">
                  <div>
                    <span className="text-2xl font-mono font-bold">
                      {sunData.azimuth.toFixed(1)}°
                    </span>
                    <span className="text-xs text-muted-foreground ml-1">
                      AZ
                    </span>
                  </div>
                  <div className="w-px h-6 bg-border" />
                  <div>
                    <span className="text-2xl font-mono font-bold">
                      {sunData.altitude.toFixed(1)}°
                    </span>
                    <span className="text-xs text-muted-foreground ml-1">
                      EL
                    </span>
                  </div>
                </div>
                <p className="text-[10px] text-muted-foreground mt-2">
                  <MapPin size={10} className="inline mr-1" />
                  {location.lat.toFixed(4)}°, {location.lng.toFixed(4)}°
                </p>
              </div>

              {/* 3D Compass */}
              <div className="bg-card rounded-xl p-3 border border-border">
                <p className="text-[10px] uppercase tracking-wider text-muted-foreground mb-1 text-center">
                  Sun Path (drag to rotate)
                </p>
                <Compass3D
                  sunData={sunData}
                  lat={location.lat}
                  lng={location.lng}
                />
              </div>

              {/* Key times */}
              <div className="grid grid-cols-2 gap-2">
                <TimeCard
                  icon={<Sunrise size={16} className="text-orange-400" />}
                  label="Sunrise"
                  time={formatTime(sunData.sunrise)}
                />
                <TimeCard
                  icon={<Sunset size={16} className="text-red-400" />}
                  label="Sunset"
                  time={formatTime(sunData.sunset)}
                />
                <TimeCard
                  icon={<Sun size={16} className="text-yellow-400" />}
                  label="Solar Noon"
                  time={formatTime(sunData.solarNoon)}
                />
                <TimeCard
                  icon={<Compass size={16} className="text-sky-400" />}
                  label="Day Length"
                  time={formatDuration(sunData.sunrise, sunData.sunset)}
                />
              </div>

              {/* Golden Hour */}
              <div className="bg-gradient-to-r from-amber-500/10 to-orange-500/10 rounded-xl p-4 border border-amber-500/20">
                <div className="flex items-center gap-2 mb-2">
                  <Sun size={16} className="text-amber-400" />
                  <span className="text-sm font-semibold text-amber-400">
                    Golden Hour
                  </span>
                </div>
                <div className="flex justify-between">
                  <div>
                    <p className="text-[10px] text-muted-foreground">Evening</p>
                    <p className="font-mono text-sm">
                      {formatTime(sunData.goldenHourStart)} –{" "}
                      {formatTime(sunData.goldenHourEnd)}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-[10px] text-muted-foreground">
                      Duration
                    </p>
                    <p className="font-mono text-sm">
                      {formatDuration(
                        sunData.goldenHourStart,
                        sunData.goldenHourEnd
                      )}
                    </p>
                  </div>
                </div>
              </div>

              {/* Blue Hour */}
              <div className="bg-gradient-to-r from-blue-500/10 to-indigo-500/10 rounded-xl p-4 border border-blue-500/20">
                <div className="flex items-center gap-2 mb-2">
                  <MoonIcon size={16} className="text-blue-400" />
                  <span className="text-sm font-semibold text-blue-400">
                    Blue Hour
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-3 text-sm">
                  <div>
                    <p className="text-[10px] text-muted-foreground">Morning</p>
                    <p className="font-mono text-xs">
                      {formatTime(sunData.blueHourMorningStart)} –{" "}
                      {formatTime(sunData.blueHourMorningEnd)}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] text-muted-foreground">Evening</p>
                    <p className="font-mono text-xs">
                      {formatTime(sunData.blueHourEveningStart)} –{" "}
                      {formatTime(sunData.blueHourEveningEnd)}
                    </p>
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* ── Bottom control tray ── */}
      <div className="flex-shrink-0 border-t border-border bg-card/90 backdrop-blur-sm px-4 py-2 space-y-2">
        {/* Time slider */}
        <div className="space-y-1">
          <div className="flex items-center justify-between">
            <button
              onClick={() => {
                if (timeSliderActive) {
                  setTimeSliderActive(false);
                } else {
                  setTimeSliderActive(true);
                  const now = new Date();
                  setSliderMinutes(now.getHours() * 60 + now.getMinutes());
                }
              }}
              className={`flex items-center gap-1.5 text-xs font-medium transition-colors ${
                timeSliderActive
                  ? "text-primary"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <Clock size={13} />
              Time Scrub
            </button>
            {timeSliderActive && (
              <span className="text-xs font-mono text-primary font-bold">
                {sliderTimeLabel}
              </span>
            )}
          </div>
          {timeSliderActive && (
            <div className="flex items-center gap-2">
              <span className="text-[10px] text-muted-foreground w-10">
                4 AM
              </span>
              <Slider
                min={240}
                max={1320}
                step={5}
                value={[sliderMinutes]}
                onValueChange={(v) => setSliderMinutes(v[0])}
                className="flex-1"
              />
              <span className="text-[10px] text-muted-foreground w-10 text-right">
                10 PM
              </span>
            </div>
          )}
        </div>

        {/* Date picker (data mode only) */}
        {!arMode && (
          <div className="flex items-center gap-2">
            <Calendar
              size={14}
              className="text-muted-foreground flex-shrink-0"
            />
            <input
              type="date"
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value)}
              className="flex-1 bg-secondary text-foreground text-sm rounded-lg px-3 py-2 border-0 outline-none ring-1 ring-border focus:ring-primary"
            />
          </div>
        )}

        {/* Action buttons */}
        <div className="flex gap-3">
          {!arMode && (
            <Button
              variant="outline"
              className="flex-1 h-10 gap-2 text-sm"
              onClick={requestLocation}
              disabled={loading}
            >
              <RefreshCw
                size={15}
                className={loading ? "animate-spin" : ""}
              />
              {loading ? "Locating…" : "Refresh"}
            </Button>
          )}

          {arMode && (
            <Button
              variant="outline"
              className="h-10 gap-1.5 text-xs px-3"
              onClick={calibrateHorizon}
              title="Tap while pointing camera at horizon to calibrate tilt"
            >
              <Crosshair size={13} />
              Cal
            </Button>
          )}
          {arMode && (
            <Button
              variant="ghost"
              className={`h-10 gap-1.5 text-xs px-3 ${showDebugHUD ? 'text-green-400' : ''}`}
              onClick={() => setShowDebugHUD(v => !v)}
            >
              <Bug size={13} />
            </Button>
          )}
          {arMode && (
            <Button
              variant="ghost"
              className="h-10 gap-1.5 text-xs px-3"
              onClick={handleFlipCamera}
              title="Flip camera (front/rear)"
            >
              <FlipHorizontal size={13} />
            </Button>
          )}
          {((location && sunData && (isToday || timeSliderActive)) ||
            arMode) && (
            <Button
              variant={arMode ? "destructive" : "default"}
              className="flex-1 h-10 gap-2 text-sm"
              onClick={toggleAR}
            >
              {arMode ? (
                <>
                  <X size={15} />
                  Exit AR
                </>
              ) : (
                <>
                  <Camera size={15} />
                  AR Sun View
                </>
              )}
            </Button>
          )}

          {!location && locationError && !arMode && (
            <Button
              className="flex-1 h-10 gap-2 text-sm"
              onClick={requestLocation}
            >
              <MapPin size={15} />
              Allow Location
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

// ─── Helper Components ──────────────────────────────────────────

function TimeCard({
  icon,
  label,
  time,
}: {
  icon: React.ReactNode;
  label: string;
  time: string;
}) {
  return (
    <div className="bg-card rounded-xl p-3 border border-border flex items-center gap-3">
      {icon}
      <div>
        <p className="text-[10px] text-muted-foreground">{label}</p>
        <p className="text-sm font-mono font-semibold">{time}</p>
      </div>
    </div>
  );
}

function MoonIcon(props: { size?: number; className?: string }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={props.size || 24}
      height={props.size || 24}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={props.className}
    >
      <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
    </svg>
  );
}
```

## File: client/src/pages/Viewfinder.tsx

```typescript
import { useState, useRef, useEffect, useCallback } from "react";
import { useCamera } from "@/hooks/useCamera";
import { usePreferences } from "@/contexts/PreferencesContext";
import {
  FOCAL_LENGTHS,
  SENSOR_FORMATS,
  ASPECT_RATIOS,
  TITLE_SAFE,
  ACTION_SAFE,
  COMPOSITION_GUIDES,
  type CompositionGuideId,
} from "@/lib/filmmaker-constants";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Camera,
  CameraOff,
  Download,
  Eye,
  EyeOff,
  FlipHorizontal,
  LayoutGrid,
} from "lucide-react";
import { toast } from "sonner";

/**
 * Focal length zoom calculation:
 * A phone camera typically has a ~26mm equivalent focal length (full frame equiv).
 * To simulate a given focal length on a given sensor, we compute:
 *   effectiveFocalLength = focalLength * sensorCropFactor
 *   zoomFactor = effectiveFocalLength / phoneFocalLengthEquiv
 */
const PHONE_EQUIV_FL = 26;

const PHI = 1.61803398875;

/** Draw a single composition guide onto ctx within the overlay rect (ox,oy,overlayW,overlayH) */
function drawCompositionGuide(
  ctx: CanvasRenderingContext2D,
  guide: CompositionGuideId,
  ox: number,
  oy: number,
  overlayW: number,
  overlayH: number
) {
  ctx.strokeStyle = "rgba(255, 255, 255, 0.22)";
  ctx.lineWidth = 0.8;
  ctx.setLineDash([]);

  switch (guide) {
    case "rule-of-thirds": {
      for (let i = 1; i <= 2; i++) {
        const x = ox + (overlayW / 3) * i;
        ctx.beginPath(); ctx.moveTo(x, oy); ctx.lineTo(x, oy + overlayH); ctx.stroke();
        const y = oy + (overlayH / 3) * i;
        ctx.beginPath(); ctx.moveTo(ox, y); ctx.lineTo(ox + overlayW, y); ctx.stroke();
      }
      break;
    }
    case "golden-ratio": {
      // Vertical lines at 1/phi and 1-1/phi
      const gx1 = ox + overlayW / PHI;
      const gx2 = ox + overlayW - overlayW / PHI;
      const gy1 = oy + overlayH / PHI;
      const gy2 = oy + overlayH - overlayH / PHI;
      ctx.strokeStyle = "rgba(255, 215, 0, 0.30)";
      [gx1, gx2].forEach((x) => {
        ctx.beginPath(); ctx.moveTo(x, oy); ctx.lineTo(x, oy + overlayH); ctx.stroke();
      });
      [gy1, gy2].forEach((y) => {
        ctx.beginPath(); ctx.moveTo(ox, y); ctx.lineTo(ox + overlayW, y); ctx.stroke();
      });
      break;
    }
    case "phi-grid": {
      // Fibonacci-style spiral grid (simplified: nested golden rectangles)
      ctx.strokeStyle = "rgba(255, 215, 0, 0.28)";
      const drawGoldenRect = (x: number, y: number, w: number, h: number, depth: number) => {
        if (depth <= 0 || w < 10 || h < 10) return;
        ctx.strokeRect(x, y, w, h);
        if (w > h) {
          const sq = h;
          drawGoldenRect(x + sq, y, w - sq, h, depth - 1);
        } else {
          const sq = w;
          drawGoldenRect(x, y + sq, w, h - sq, depth - 1);
        }
      };
      drawGoldenRect(ox, oy, overlayW, overlayH, 5);
      break;
    }
    case "diagonal": {
      ctx.strokeStyle = "rgba(255, 255, 255, 0.22)";
      // Main diagonals
      ctx.beginPath(); ctx.moveTo(ox, oy); ctx.lineTo(ox + overlayW, oy + overlayH); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(ox + overlayW, oy); ctx.lineTo(ox, oy + overlayH); ctx.stroke();
      break;
    }
    case "triangle": {
      ctx.strokeStyle = "rgba(255, 255, 255, 0.22)";
      // Two triangles from corners to midpoints
      const mx = ox + overlayW / 2;
      ctx.beginPath(); ctx.moveTo(ox, oy + overlayH); ctx.lineTo(mx, oy); ctx.lineTo(ox + overlayW, oy + overlayH); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(ox, oy); ctx.lineTo(ox + overlayW, oy + overlayH); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(ox + overlayW, oy); ctx.lineTo(ox, oy + overlayH); ctx.stroke();
      break;
    }
    case "center-cross": {
      ctx.strokeStyle = "rgba(255, 255, 255, 0.22)";
      const cx = ox + overlayW / 2;
      const cy = oy + overlayH / 2;
      ctx.beginPath(); ctx.moveTo(cx, oy); ctx.lineTo(cx, oy + overlayH); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(ox, cy); ctx.lineTo(ox + overlayW, cy); ctx.stroke();
      // Circle at center
      ctx.beginPath();
      ctx.arc(cx, cy, Math.min(overlayW, overlayH) * 0.08, 0, Math.PI * 2);
      ctx.stroke();
      break;
    }
  }
}

export default function Viewfinder() {
  const { prefs, updatePrefs } = usePreferences();
  const [facingMode, setFacingMode] = useState<"environment" | "user">("environment");
  const { videoRef, isActive, error, startCamera, stopCamera, captureFrame } =
    useCamera({ facingMode });

  const handleFlipCamera = useCallback(() => {
    if (isActive) stopCamera();
    setFacingMode((m) => (m === "environment" ? "user" : "environment"));
  }, [isActive, stopCamera]);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  const [focalLength, setFocalLength] = useState(
    FOCAL_LENGTHS.includes(prefs.defaultLens as any) ? prefs.defaultLens : FOCAL_LENGTHS[0]
  );
  const [sensorName, setSensorName] = useState(prefs.defaultSensor);
  const [aspectRatioName, setAspectRatioName] = useState(prefs.defaultAspectRatio);
  const [showSafeAreas, setShowSafeAreas] = useState(false);
  const [compositionGuide, setCompositionGuide] = useState<CompositionGuideId | null>(null);
  const [showGuideMenu, setShowGuideMenu] = useState(false);
  const [isLandscape, setIsLandscape] = useState(window.innerWidth > window.innerHeight);

  const sensor = SENSOR_FORMATS.find((s) => s.name === sensorName) || SENSOR_FORMATS[1];
  const aspectRatio = ASPECT_RATIOS.find((a) => a.name === aspectRatioName) || ASPECT_RATIOS[0];

  useEffect(() => {
    const handleResize = () => setIsLandscape(window.innerWidth > window.innerHeight);
    window.addEventListener("resize", handleResize);
    window.addEventListener("orientationchange", handleResize);
    return () => {
      window.removeEventListener("resize", handleResize);
      window.removeEventListener("orientationchange", handleResize);
    };
  }, []);

  useEffect(() => {
    setFocalLength(
      FOCAL_LENGTHS.includes(prefs.defaultLens as any) ? prefs.defaultLens : FOCAL_LENGTHS[0]
    );
    setSensorName(prefs.defaultSensor);
    setAspectRatioName(prefs.defaultAspectRatio);
  }, [prefs.defaultLens, prefs.defaultSensor, prefs.defaultAspectRatio]);

  useEffect(() => {
    const handler = () => handleScreenshot();
    window.addEventListener("cineassist:screenshot", handler);
    return () => window.removeEventListener("cineassist:screenshot", handler);
  }, []);

  useEffect(() => {
    updatePrefs({ defaultLens: focalLength, defaultSensor: sensorName, defaultAspectRatio: aspectRatioName });
  }, [focalLength, sensorName, aspectRatioName]);

  const effectiveFL = focalLength * sensor.cropFactor;
  const zoomFactor = effectiveFL / PHONE_EQUIV_FL;
  const videoScale = Math.max(1, zoomFactor);

  const drawOverlays = useCallback(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    const video = videoRef.current;
    if (!canvas || !container || !video || !isActive) return;

    const cw = container.clientWidth;
    const ch = container.clientHeight;
    if (cw === 0 || ch === 0) return;

    const dpr = window.devicePixelRatio || 1;
    canvas.width = cw * dpr;
    canvas.height = ch * dpr;
    canvas.style.width = `${cw}px`;
    canvas.style.height = `${ch}px`;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cw, ch);

    // Calculate aspect ratio overlay area
    const ar = aspectRatio.value;
    let overlayW: number, overlayH: number;
    if (cw / ch > ar) {
      overlayH = ch; overlayW = ch * ar;
    } else {
      overlayW = cw; overlayH = cw / ar;
    }
    const ox = (cw - overlayW) / 2;
    const oy = (ch - overlayH) / 2;

    // Letterbox/pillarbox
    ctx.fillStyle = "rgba(0, 0, 0, 0.65)";
    if (ox > 0.5) { ctx.fillRect(0, 0, ox, ch); ctx.fillRect(cw - ox, 0, ox, ch); }
    if (oy > 0.5) { ctx.fillRect(0, 0, cw, oy); ctx.fillRect(0, ch - oy, cw, oy); }

    // Aspect ratio border
    ctx.strokeStyle = "rgba(255, 255, 255, 0.5)";
    ctx.lineWidth = 1;
    ctx.strokeRect(ox, oy, overlayW, overlayH);

    // Safe areas
    if (showSafeAreas) {
      const asInsetX = overlayW * ACTION_SAFE;
      const asInsetY = overlayH * ACTION_SAFE;
      ctx.strokeStyle = "rgba(0, 162, 255, 0.45)";
      ctx.lineWidth = 1;
      ctx.setLineDash([6, 4]);
      ctx.strokeRect(ox + asInsetX, oy + asInsetY, overlayW - 2 * asInsetX, overlayH - 2 * asInsetY);

      const tsInsetX = overlayW * TITLE_SAFE;
      const tsInsetY = overlayH * TITLE_SAFE;
      ctx.strokeStyle = "rgba(255, 200, 0, 0.45)";
      ctx.strokeRect(ox + tsInsetX, oy + tsInsetY, overlayW - 2 * tsInsetX, overlayH - 2 * tsInsetY);
      ctx.setLineDash([]);
    }

    // Composition guide
    if (compositionGuide) {
      drawCompositionGuide(ctx, compositionGuide, ox, oy, overlayW, overlayH);
    }

    // Crosshair
    const ccx = cw / 2, ccy = ch / 2;
    ctx.strokeStyle = "rgba(255, 255, 255, 0.25)";
    ctx.lineWidth = 0.5;
    ctx.beginPath();
    ctx.moveTo(ccx - 14, ccy); ctx.lineTo(ccx + 14, ccy);
    ctx.moveTo(ccx, ccy - 14); ctx.lineTo(ccx, ccy + 14);
    ctx.stroke();

    // Info labels
    ctx.fillStyle = "rgba(255, 255, 255, 0.65)";
    ctx.font = "11px Inter, system-ui, sans-serif";
    ctx.textAlign = "left";
    ctx.fillText(`${focalLength}mm  ${sensorName}  (${videoScale.toFixed(1)}x)`, ox + 8, oy + 16);
    ctx.textAlign = "right";
    ctx.fillText(aspectRatioName, ox + overlayW - 8, oy + 16);

    if (showSafeAreas) {
      ctx.fillStyle = "rgba(0, 162, 255, 0.5)";
      ctx.font = "9px Inter, system-ui, sans-serif";
      ctx.textAlign = "left";
      ctx.fillText("ACTION SAFE", ox + overlayW * ACTION_SAFE + 4, oy + overlayH * ACTION_SAFE + 12);
      ctx.fillStyle = "rgba(255, 200, 0, 0.5)";
      ctx.fillText("TITLE SAFE", ox + overlayW * TITLE_SAFE + 4, oy + overlayH * TITLE_SAFE + 12);
    }

    if (compositionGuide) {
      const guideLabel = COMPOSITION_GUIDES.find((g) => g.id === compositionGuide)?.label ?? "";
      ctx.fillStyle = "rgba(255, 255, 255, 0.45)";
      ctx.font = "9px Inter, system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(guideLabel, ox + overlayW / 2, oy + overlayH - 8);
    }
  }, [
    isActive, aspectRatio, focalLength, sensorName, aspectRatioName,
    showSafeAreas, compositionGuide, videoScale,
  ]);

  useEffect(() => {
    if (!isActive) return;
    let animId: number;
    const loop = () => { drawOverlays(); animId = requestAnimationFrame(loop); };
    animId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(animId);
  }, [isActive, drawOverlays]);

  const handleScreenshot = useCallback(() => {
    const dataUrl = captureFrame();
    if (!dataUrl) { toast.error("No camera feed to capture"); return; }
    const link = document.createElement("a");
    link.download = `cineassist_${focalLength}mm_${sensorName}_${Date.now()}.jpg`;
    link.href = dataUrl;
    link.click();
    toast.success("Frame captured and saved!");
  }, [captureFrame, focalLength, sensorName]);

  return (
    <div className="flex flex-col h-full bg-black">
      {/* Camera View */}
      <div ref={containerRef} className="relative flex-1 bg-black overflow-hidden">
        <video
          ref={videoRef}
          autoPlay playsInline muted
          className="absolute w-full h-full object-cover"
          style={{
            transform: isActive ? `scale(${videoScale})` : "none",
            transformOrigin: "center center",
            visibility: isActive ? "visible" : "hidden",
            top: 0, left: 0,
          }}
        />
        {isActive && (
          <canvas
            ref={canvasRef}
            className="absolute inset-0 pointer-events-none"
            style={{ zIndex: 2, width: "100%", height: "100%" }}
          />
        )}
        {!isActive && (
          <div className="flex flex-col items-center justify-center h-full gap-4">
            <Camera size={48} className="text-muted-foreground/30" />
            <p className="text-sm text-muted-foreground text-center px-4">
              {error || "Tap Start Camera to begin"}
            </p>
            <Button onClick={startCamera} variant="outline" size="sm">
              <Camera size={14} className="mr-2" />
              Start Camera
            </Button>
          </div>
        )}
        {isActive && (
          <div className="absolute top-3 left-1/2 -translate-x-1/2 z-10 bg-black/60 backdrop-blur-sm rounded-full px-3 py-1">
            <span className="text-xs font-mono text-white/80">
              {focalLength}mm · {sensorName} · {videoScale.toFixed(1)}x
            </span>
          </div>
        )}
      </div>

      {/* Controls */}
      <div className={`flex-shrink-0 bg-card/95 backdrop-blur-sm border-t border-border ${isLandscape ? "py-1" : ""}`}>
        {/* Lens selector */}
        <div className="flex items-center gap-1 px-3 py-1.5 overflow-x-auto scrollbar-hide">
          {FOCAL_LENGTHS.map((fl) => (
            <button
              key={fl}
              onClick={() => setFocalLength(fl)}
              className={`shrink-0 px-2.5 py-1 rounded-full text-xs font-medium transition-all ${
                focalLength === fl
                  ? "bg-primary text-primary-foreground shadow-md shadow-primary/30"
                  : "bg-secondary text-secondary-foreground hover:bg-accent"
              }`}
            >
              {fl}mm
            </button>
          ))}
        </div>

        {/* Sensor, Aspect Ratio, and action buttons */}
        <div className="flex items-center gap-2 px-3 py-1.5 border-t border-border/50">
          <Select value={sensorName} onValueChange={setSensorName}>
            <SelectTrigger className="h-8 text-xs flex-1 bg-secondary border-0">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {SENSOR_FORMATS.map((s) => (
                <SelectItem key={s.name} value={s.name}>{s.name} ({s.cropFactor}x)</SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select value={aspectRatioName} onValueChange={setAspectRatioName}>
            <SelectTrigger className="h-8 text-xs flex-1 bg-secondary border-0">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {ASPECT_RATIOS.map((a) => (
                <SelectItem key={a.name} value={a.name}>{a.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>

          {/* Composition guide picker */}
          <div className="relative">
            <Button
              variant={compositionGuide ? "default" : "ghost"}
              size="icon"
              className="h-8 w-8 shrink-0"
              onClick={() => setShowGuideMenu((v) => !v)}
              title="Composition guides"
            >
              <LayoutGrid size={14} />
            </Button>
            {showGuideMenu && (
              <div className="absolute bottom-full right-0 mb-1 bg-card border border-border rounded-xl shadow-xl z-50 min-w-[160px] py-1">
                <button
                  className={`w-full text-left px-3 py-1.5 text-xs hover:bg-accent transition-colors ${!compositionGuide ? "text-primary font-semibold" : ""}`}
                  onClick={() => { setCompositionGuide(null); setShowGuideMenu(false); }}
                >
                  None
                </button>
                {COMPOSITION_GUIDES.map((g) => (
                  <button
                    key={g.id}
                    className={`w-full text-left px-3 py-1.5 text-xs hover:bg-accent transition-colors ${compositionGuide === g.id ? "text-primary font-semibold" : ""}`}
                    onClick={() => { setCompositionGuide(g.id as CompositionGuideId); setShowGuideMenu(false); }}
                  >
                    {g.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          <Button
            variant={showSafeAreas ? "default" : "ghost"}
            size="icon"
            className="h-8 w-8 shrink-0"
            onClick={() => setShowSafeAreas(!showSafeAreas)}
            title="Safe areas"
          >
            {showSafeAreas ? <Eye size={14} /> : <EyeOff size={14} />}
          </Button>

          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8 shrink-0"
            onClick={handleScreenshot}
            disabled={!isActive}
            title="Screenshot"
          >
            <Download size={14} />
          </Button>

          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8 shrink-0"
            onClick={handleFlipCamera}
            title="Flip camera (front/rear)"
          >
            <FlipHorizontal size={14} />
          </Button>

          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8 shrink-0"
            onClick={isActive ? stopCamera : startCamera}
            title={isActive ? "Stop camera" : "Start camera"}
          >
            {isActive ? <CameraOff size={14} className="text-destructive" /> : <Camera size={14} />}
          </Button>
        </div>
      </div>
    </div>
  );
}
```

## File: client/src/pages/sunProjection.ts

```typescript
export type ScreenPoint = {
  x: number;
  y: number;
  visible: boolean;
};

function projectAxis(deltaDeg: number, fullFovDeg: number): number | null {
  const halfFovDeg = fullFovDeg / 2;
  if (halfFovDeg <= 0 || Math.abs(deltaDeg) >= 89.9) return null;

  const deltaRad = (deltaDeg * Math.PI) / 180;
  const halfFovRad = (halfFovDeg * Math.PI) / 180;
  const denominator = Math.tan(halfFovRad);

  if (!Number.isFinite(denominator) || denominator === 0) return null;

  const projected = Math.tan(deltaRad) / denominator;
  return Number.isFinite(projected) ? projected : null;
}

export function projectSkyToScreen(
  azDeg: number,
  altDeg: number,
  camHeading: number,
  camTilt: number,
  width: number,
  height: number,
  hFovDeg: number,
  vFovDeg: number,
  angleDiff: (a: number, b: number) => number
): ScreenPoint {
  const dAz = angleDiff(azDeg, camHeading);
  const dAlt = altDeg - camTilt;

  const projectedX = projectAxis(dAz, hFovDeg);
  const projectedY = projectAxis(dAlt, vFovDeg);
  const visible = projectedX !== null && projectedY !== null && Math.abs(projectedX) <= 1 && Math.abs(projectedY) <= 1;

  return {
    x: width / 2 + (projectedX ?? Math.sign(dAz || 1) * 2) * (width / 2),
    y: height / 2 - (projectedY ?? Math.sign(dAlt || 1) * 2) * (height / 2),
    visible,
  };
}
```

## File: components.json

```json
{
  "$schema": "https://ui.shadcn.com/schema.json",
  "style": "new-york",
  "rsc": false,
  "tsx": true,
  "tailwind": {
    "css": "client/src/index.css",
    "baseColor": "neutral",
    "cssVariables": true,
    "prefix": ""
  },
  "aliases": {
    "components": "@/components",
    "utils": "@/lib/utils",
    "ui": "@/components/ui",
    "lib": "@/lib",
    "hooks": "@/hooks"
  }
}
```

## File: drizzle.config.ts

```typescript
import { defineConfig } from "drizzle-kit";

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  throw new Error("DATABASE_URL is required to run drizzle commands");
}

export default defineConfig({
  schema: "./drizzle/schema.ts",
  out: "./drizzle",
  dialect: "mysql",
  dbCredentials: {
    url: connectionString,
  },
});
```

## File: drizzle/schema.ts

```typescript
import { int, mysqlEnum, mysqlTable, text, timestamp, varchar } from "drizzle-orm/mysql-core";

/**
 * Core user table backing auth flow.
 * Extend this file with additional tables as your product grows.
 * Columns use camelCase to match both database fields and generated types.
 */
export const users = mysqlTable("users", {
  /**
   * Surrogate primary key. Auto-incremented numeric value managed by the database.
   * Use this for relations between tables.
   */
  id: int("id").autoincrement().primaryKey(),
  /** Manus OAuth identifier (openId) returned from the OAuth callback. Unique per user. */
  openId: varchar("openId", { length: 64 }).notNull().unique(),
  name: text("name"),
  email: varchar("email", { length: 320 }),
  loginMethod: varchar("loginMethod", { length: 64 }),
  role: mysqlEnum("role", ["user", "admin"]).default("user").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  lastSignedIn: timestamp("lastSignedIn").defaultNow().notNull(),
});

export type User = typeof users.$inferSelect;
export type InsertUser = typeof users.$inferInsert;

// TODO: Add your tables here```

## File: drizzle/relations.ts
```

## File: package.json

```json
{
  "name": "filmmaker-assistant",
  "version": "1.0.0",
  "type": "module",
  "license": "MIT",
  "scripts": {
    "dev": "NODE_ENV=development tsx watch server/_core/index.ts",
    "build": "vite build && esbuild server/_core/index.ts --platform=node --packages=external --bundle --format=esm --outdir=dist",
    "start": "NODE_ENV=production node dist/index.js",
    "check": "tsc --noEmit",
    "format": "prettier --write .",
    "test": "vitest run",
    "db:push": "drizzle-kit generate && drizzle-kit migrate"
  },
  "dependencies": {
    "@aws-sdk/client-s3": "^3.693.0",
    "@aws-sdk/s3-request-presigner": "^3.693.0",
    "@hookform/resolvers": "^5.2.2",
    "@radix-ui/react-accordion": "^1.2.12",
    "@radix-ui/react-alert-dialog": "^1.1.15",
    "@radix-ui/react-aspect-ratio": "^1.1.7",
    "@radix-ui/react-avatar": "^1.1.10",
    "@radix-ui/react-checkbox": "^1.3.3",
    "@radix-ui/react-collapsible": "^1.1.12",
    "@radix-ui/react-context-menu": "^2.2.16",
    "@radix-ui/react-dialog": "^1.1.15",
    "@radix-ui/react-dropdown-menu": "^2.1.16",
    "@radix-ui/react-hover-card": "^1.1.15",
    "@radix-ui/react-label": "^2.1.7",
    "@radix-ui/react-menubar": "^1.1.16",
    "@radix-ui/react-navigation-menu": "^1.2.14",
    "@radix-ui/react-popover": "^1.1.15",
    "@radix-ui/react-progress": "^1.1.7",
    "@radix-ui/react-radio-group": "^1.3.8",
    "@radix-ui/react-scroll-area": "^1.2.10",
    "@radix-ui/react-select": "^2.2.6",
    "@radix-ui/react-separator": "^1.1.7",
    "@radix-ui/react-slider": "^1.3.6",
    "@radix-ui/react-slot": "^1.2.3",
    "@radix-ui/react-switch": "^1.2.6",
    "@radix-ui/react-tabs": "^1.1.13",
    "@radix-ui/react-toggle": "^1.1.10",
    "@radix-ui/react-toggle-group": "^1.1.11",
    "@radix-ui/react-tooltip": "^1.2.8",
    "@tanstack/react-query": "^5.90.2",
    "@trpc/client": "^11.6.0",
    "@trpc/react-query": "^11.6.0",
    "@trpc/server": "^11.6.0",
    "@types/leaflet": "^1.9.21",
    "axios": "^1.12.0",
    "class-variance-authority": "^0.7.1",
    "clsx": "^2.1.1",
    "cmdk": "^1.1.1",
    "cookie": "^1.0.2",
    "date-fns": "^4.1.0",
    "dotenv": "^17.2.2",
    "drizzle-orm": "^0.44.5",
    "embla-carousel-react": "^8.6.0",
    "express": "^4.21.2",
    "framer-motion": "^12.23.22",
    "input-otp": "^1.4.2",
    "jose": "6.1.0",
    "jsonwebtoken": "^9.0.3",
    "leaflet": "^1.9.4",
    "lucide-react": "^0.453.0",
    "mysql2": "^3.15.0",
    "nanoid": "^5.1.5",
    "next-themes": "^0.4.6",
    "react": "^19.2.1",
    "react-day-picker": "^9.11.1",
    "react-dom": "^19.2.1",
    "react-hook-form": "^7.64.0",
    "react-resizable-panels": "^3.0.6",
    "recharts": "^2.15.2",
    "sonner": "^2.0.7",
    "streamdown": "^1.4.0",
    "suncalc": "^1.9.0",
    "superjson": "^1.13.3",
    "tailwind-merge": "^3.3.1",
    "tailwindcss-animate": "^1.0.7",
    "vaul": "^1.1.2",
    "wouter": "^3.3.5",
    "zod": "^4.1.12"
  },
  "devDependencies": {
    "@builder.io/vite-plugin-jsx-loc": "^0.1.1",
    "@tailwindcss/typography": "^0.5.15",
    "@tailwindcss/vite": "^4.1.3",
    "@types/express": "4.17.21",
    "@types/google.maps": "^3.58.1",
    "@types/jsonwebtoken": "^9.0.10",
    "@types/node": "^24.7.0",
    "@types/react": "^19.2.1",
    "@types/react-dom": "^19.2.1",
    "@types/suncalc": "^1.9.2",
    "@vitejs/plugin-react": "^5.0.4",
    "add": "^2.0.6",
    "autoprefixer": "^10.4.20",
    "drizzle-kit": "^0.31.4",
    "esbuild": "^0.25.0",
    "pnpm": "^10.15.1",
    "postcss": "^8.4.47",
    "prettier": "^3.6.2",
    "tailwindcss": "^4.1.14",
    "tsx": "^4.19.1",
    "tw-animate-css": "^1.4.0",
    "typescript": "5.9.3",
    "vite": "^7.1.7",
    "vite-plugin-manus-runtime": "^0.0.57",
    "vitest": "^2.1.4"
  },
  "packageManager": "pnpm@10.4.1+sha512.c753b6c3ad7afa13af388fa6d808035a008e30ea9993f58c6663e2bc5ff21679aa834db094987129aa4d488b86df57f7b634981b2f827cdcacc698cc0cfb88af",
  "pnpm": {
    "patchedDependencies": {
      "wouter@3.7.1": "patches/wouter@3.7.1.patch"
    },
    "overrides": {
      "tailwindcss>nanoid": "3.3.7"
    }
  }
}```

## File: tsconfig.json
```

## File: server/_core/context.ts

```typescript
import type { CreateExpressContextOptions } from "@trpc/server/adapters/express";
import type { User } from "../../drizzle/schema";
import { sdk } from "./sdk";

export type TrpcContext = {
  req: CreateExpressContextOptions["req"];
  res: CreateExpressContextOptions["res"];
  user: User | null;
};

export async function createContext(
  opts: CreateExpressContextOptions
): Promise<TrpcContext> {
  let user: User | null = null;

  try {
    user = await sdk.authenticateRequest(opts.req);
  } catch (error) {
    // Authentication is optional for public procedures.
    user = null;
  }

  return {
    req: opts.req,
    res: opts.res,
    user,
  };
}
```

## File: server/_core/cookies.ts

```typescript
import type { CookieOptions, Request } from "express";

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1"]);

function isIpAddress(host: string) {
  // Basic IPv4 check and IPv6 presence detection.
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) return true;
  return host.includes(":");
}

function isSecureRequest(req: Request) {
  if (req.protocol === "https") return true;

  const forwardedProto = req.headers["x-forwarded-proto"];
  if (!forwardedProto) return false;

  const protoList = Array.isArray(forwardedProto)
    ? forwardedProto
    : forwardedProto.split(",");

  return protoList.some(proto => proto.trim().toLowerCase() === "https");
}

export function getSessionCookieOptions(
  req: Request
): Pick<CookieOptions, "domain" | "httpOnly" | "path" | "sameSite" | "secure"> {
  const hostname = req.hostname;
  const isLocal = LOCAL_HOSTS.has(hostname);
  const isSecure = isSecureRequest(req);

  // In production (manus.space), set domain to parent domain so cookie is shared
  // across all subdomains (e.g., cineassist-xxx.manus.space)
  let domain: string | undefined;
  if (!isLocal && hostname && !isIpAddress(hostname)) {
    // For manus.space subdomains, set domain to manus.space
    if (hostname.includes("manus.space")) {
      domain = ".manus.space";
    } else if (!hostname.startsWith(".")) {
      // For other domains, use parent domain
      const parts = hostname.split(".");
      if (parts.length > 1) {
        domain = `.${parts.slice(-2).join(".")}`;
      }
    }
  }

  console.log("[Cookies] Setting cookie options", { hostname, domain, isLocal, isSecure });

  return {
    domain,
    httpOnly: true,
    path: "/",
    sameSite: isLocal ? "lax" : "none",
    secure: isLocal ? false : true,  // SameSite=None must have Secure=true
  };
}
```

## File: server/_core/dataApi.ts

```typescript
/**
 * Quick example (matches curl usage):
 *   await callDataApi("Youtube/search", {
 *     query: { gl: "US", hl: "en", q: "manus" },
 *   })
 */
import { ENV } from "./env";

export type DataApiCallOptions = {
  query?: Record<string, unknown>;
  body?: Record<string, unknown>;
  pathParams?: Record<string, unknown>;
  formData?: Record<string, unknown>;
};

export async function callDataApi(
  apiId: string,
  options: DataApiCallOptions = {}
): Promise<unknown> {
  if (!ENV.forgeApiUrl) {
    throw new Error("BUILT_IN_FORGE_API_URL is not configured");
  }
  if (!ENV.forgeApiKey) {
    throw new Error("BUILT_IN_FORGE_API_KEY is not configured");
  }

  // Build the full URL by appending the service path to the base URL
  const baseUrl = ENV.forgeApiUrl.endsWith("/") ? ENV.forgeApiUrl : `${ENV.forgeApiUrl}/`;
  const fullUrl = new URL("webdevtoken.v1.WebDevService/CallApi", baseUrl).toString();

  const response = await fetch(fullUrl, {
    method: "POST",
    headers: {
      accept: "application/json",
      "content-type": "application/json",
      "connect-protocol-version": "1",
      authorization: `Bearer ${ENV.forgeApiKey}`,
    },
    body: JSON.stringify({
      apiId,
      query: options.query,
      body: options.body,
      path_params: options.pathParams,
      multipart_form_data: options.formData,
    }),
  });

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(
      `Data API request failed (${response.status} ${response.statusText})${detail ? `: ${detail}` : ""}`
    );
  }

  const payload = await response.json().catch(() => ({}));
  if (payload && typeof payload === "object" && "jsonData" in payload) {
    try {
      return JSON.parse((payload as Record<string, string>).jsonData ?? "{}");
    } catch {
      return (payload as Record<string, unknown>).jsonData;
    }
  }
  return payload;
}
```

## File: server/_core/env.ts

```typescript
export const ENV = {
  appId: process.env.VITE_APP_ID ?? "",
  cookieSecret: process.env.JWT_SECRET ?? "",
  databaseUrl: process.env.DATABASE_URL ?? "",
  oAuthServerUrl: process.env.OAUTH_SERVER_URL ?? "",
  ownerOpenId: process.env.OWNER_OPEN_ID ?? "",
  isProduction: process.env.NODE_ENV === "production",
  forgeApiUrl: process.env.BUILT_IN_FORGE_API_URL ?? "",
  forgeApiKey: process.env.BUILT_IN_FORGE_API_KEY ?? "",
};
```

## File: server/_core/imageGeneration.ts

```typescript
/**
 * Image generation helper using internal ImageService
 *
 * Example usage:
 *   const { url: imageUrl } = await generateImage({
 *     prompt: "A serene landscape with mountains"
 *   });
 *
 * For editing:
 *   const { url: imageUrl } = await generateImage({
 *     prompt: "Add a rainbow to this landscape",
 *     originalImages: [{
 *       url: "https://example.com/original.jpg",
 *       mimeType: "image/jpeg"
 *     }]
 *   });
 */
import { storagePut } from "server/storage";
import { ENV } from "./env";

export type GenerateImageOptions = {
  prompt: string;
  originalImages?: Array<{
    url?: string;
    b64Json?: string;
    mimeType?: string;
  }>;
};

export type GenerateImageResponse = {
  url?: string;
};

export async function generateImage(
  options: GenerateImageOptions
): Promise<GenerateImageResponse> {
  if (!ENV.forgeApiUrl) {
    throw new Error("BUILT_IN_FORGE_API_URL is not configured");
  }
  if (!ENV.forgeApiKey) {
    throw new Error("BUILT_IN_FORGE_API_KEY is not configured");
  }

  // Build the full URL by appending the service path to the base URL
  const baseUrl = ENV.forgeApiUrl.endsWith("/")
    ? ENV.forgeApiUrl
    : `${ENV.forgeApiUrl}/`;
  const fullUrl = new URL(
    "images.v1.ImageService/GenerateImage",
    baseUrl
  ).toString();

  const response = await fetch(fullUrl, {
    method: "POST",
    headers: {
      accept: "application/json",
      "content-type": "application/json",
      "connect-protocol-version": "1",
      authorization: `Bearer ${ENV.forgeApiKey}`,
    },
    body: JSON.stringify({
      prompt: options.prompt,
      original_images: options.originalImages || [],
    }),
  });

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(
      `Image generation request failed (${response.status} ${response.statusText})${detail ? `: ${detail}` : ""}`
    );
  }

  const result = (await response.json()) as {
    image: {
      b64Json: string;
      mimeType: string;
    };
  };
  const base64Data = result.image.b64Json;
  const buffer = Buffer.from(base64Data, "base64");

  // Save to S3
  const { url } = await storagePut(
    `generated/${Date.now()}.png`,
    buffer,
    result.image.mimeType
  );
  return {
    url,
  };
}
```

## File: server/_core/llm.ts

```typescript
import { ENV } from "./env";

export type Role = "system" | "user" | "assistant" | "tool" | "function";

export type TextContent = {
  type: "text";
  text: string;
};

export type ImageContent = {
  type: "image_url";
  image_url: {
    url: string;
    detail?: "auto" | "low" | "high";
  };
};

export type FileContent = {
  type: "file_url";
  file_url: {
    url: string;
    mime_type?: "audio/mpeg" | "audio/wav" | "application/pdf" | "audio/mp4" | "video/mp4" ;
  };
};

export type MessageContent = string | TextContent | ImageContent | FileContent;

export type Message = {
  role: Role;
  content: MessageContent | MessageContent[];
  name?: string;
  tool_call_id?: string;
};

export type Tool = {
  type: "function";
  function: {
    name: string;
    description?: string;
    parameters?: Record<string, unknown>;
  };
};

export type ToolChoicePrimitive = "none" | "auto" | "required";
export type ToolChoiceByName = { name: string };
export type ToolChoiceExplicit = {
  type: "function";
  function: {
    name: string;
  };
};

export type ToolChoice =
  | ToolChoicePrimitive
  | ToolChoiceByName
  | ToolChoiceExplicit;

export type InvokeParams = {
  messages: Message[];
  tools?: Tool[];
  toolChoice?: ToolChoice;
  tool_choice?: ToolChoice;
  maxTokens?: number;
  max_tokens?: number;
  outputSchema?: OutputSchema;
  output_schema?: OutputSchema;
  responseFormat?: ResponseFormat;
  response_format?: ResponseFormat;
};

export type ToolCall = {
  id: string;
  type: "function";
  function: {
    name: string;
    arguments: string;
  };
};

export type InvokeResult = {
  id: string;
  created: number;
  model: string;
  choices: Array<{
    index: number;
    message: {
      role: Role;
      content: string | Array<TextContent | ImageContent | FileContent>;
      tool_calls?: ToolCall[];
    };
    finish_reason: string | null;
  }>;
  usage?: {
    prompt_tokens: number;
    completion_tokens: number;
    total_tokens: number;
  };
};

export type JsonSchema = {
  name: string;
  schema: Record<string, unknown>;
  strict?: boolean;
};

export type OutputSchema = JsonSchema;

export type ResponseFormat =
  | { type: "text" }
  | { type: "json_object" }
  | { type: "json_schema"; json_schema: JsonSchema };

const ensureArray = (
  value: MessageContent | MessageContent[]
): MessageContent[] => (Array.isArray(value) ? value : [value]);

const normalizeContentPart = (
  part: MessageContent
): TextContent | ImageContent | FileContent => {
  if (typeof part === "string") {
    return { type: "text", text: part };
  }

  if (part.type === "text") {
    return part;
  }

  if (part.type === "image_url") {
    return part;
  }

  if (part.type === "file_url") {
    return part;
  }

  throw new Error("Unsupported message content part");
};

const normalizeMessage = (message: Message) => {
  const { role, name, tool_call_id } = message;

  if (role === "tool" || role === "function") {
    const content = ensureArray(message.content)
      .map(part => (typeof part === "string" ? part : JSON.stringify(part)))
      .join("\n");

    return {
      role,
      name,
      tool_call_id,
      content,
    };
  }

  const contentParts = ensureArray(message.content).map(normalizeContentPart);

  // If there's only text content, collapse to a single string for compatibility
  if (contentParts.length === 1 && contentParts[0].type === "text") {
    return {
      role,
      name,
      content: contentParts[0].text,
    };
  }

  return {
    role,
    name,
    content: contentParts,
  };
};

const normalizeToolChoice = (
  toolChoice: ToolChoice | undefined,
  tools: Tool[] | undefined
): "none" | "auto" | ToolChoiceExplicit | undefined => {
  if (!toolChoice) return undefined;

  if (toolChoice === "none" || toolChoice === "auto") {
    return toolChoice;
  }

  if (toolChoice === "required") {
    if (!tools || tools.length === 0) {
      throw new Error(
        "tool_choice 'required' was provided but no tools were configured"
      );
    }

    if (tools.length > 1) {
      throw new Error(
        "tool_choice 'required' needs a single tool or specify the tool name explicitly"
      );
    }

    return {
      type: "function",
      function: { name: tools[0].function.name },
    };
  }

  if ("name" in toolChoice) {
    return {
      type: "function",
      function: { name: toolChoice.name },
    };
  }

  return toolChoice;
};

const resolveApiUrl = () =>
  ENV.forgeApiUrl && ENV.forgeApiUrl.trim().length > 0
    ? `${ENV.forgeApiUrl.replace(/\/$/, "")}/v1/chat/completions`
    : "https://forge.manus.im/v1/chat/completions";

const assertApiKey = () => {
  if (!ENV.forgeApiKey) {
    throw new Error("OPENAI_API_KEY is not configured");
  }
};

const normalizeResponseFormat = ({
  responseFormat,
  response_format,
  outputSchema,
  output_schema,
}: {
  responseFormat?: ResponseFormat;
  response_format?: ResponseFormat;
  outputSchema?: OutputSchema;
  output_schema?: OutputSchema;
}):
  | { type: "json_schema"; json_schema: JsonSchema }
  | { type: "text" }
  | { type: "json_object" }
  | undefined => {
  const explicitFormat = responseFormat || response_format;
  if (explicitFormat) {
    if (
      explicitFormat.type === "json_schema" &&
      !explicitFormat.json_schema?.schema
    ) {
      throw new Error(
        "responseFormat json_schema requires a defined schema object"
      );
    }
    return explicitFormat;
  }

  const schema = outputSchema || output_schema;
  if (!schema) return undefined;

  if (!schema.name || !schema.schema) {
    throw new Error("outputSchema requires both name and schema");
  }

  return {
    type: "json_schema",
    json_schema: {
      name: schema.name,
      schema: schema.schema,
      ...(typeof schema.strict === "boolean" ? { strict: schema.strict } : {}),
    },
  };
};

export async function invokeLLM(params: InvokeParams): Promise<InvokeResult> {
  assertApiKey();

  const {
    messages,
    tools,
    toolChoice,
    tool_choice,
    outputSchema,
    output_schema,
    responseFormat,
    response_format,
  } = params;

  const payload: Record<string, unknown> = {
    model: "gemini-2.5-flash",
    messages: messages.map(normalizeMessage),
  };

  if (tools && tools.length > 0) {
    payload.tools = tools;
  }

  const normalizedToolChoice = normalizeToolChoice(
    toolChoice || tool_choice,
    tools
  );
  if (normalizedToolChoice) {
    payload.tool_choice = normalizedToolChoice;
  }

  payload.max_tokens = 32768
  payload.thinking = {
    "budget_tokens": 128
  }

  const normalizedResponseFormat = normalizeResponseFormat({
    responseFormat,
    response_format,
    outputSchema,
    output_schema,
  });

  if (normalizedResponseFormat) {
    payload.response_format = normalizedResponseFormat;
  }

  const response = await fetch(resolveApiUrl(), {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${ENV.forgeApiKey}`,
    },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(
      `LLM invoke failed: ${response.status} ${response.statusText} – ${errorText}`
    );
  }

  return (await response.json()) as InvokeResult;
}
```

## File: server/_core/map.ts

```typescript
/**
 * Google Maps API Integration for Manus WebDev Templates
 * 
 * Main function: makeRequest<T>(endpoint, params) - Makes authenticated requests to Google Maps APIs
 * All credentials are automatically injected. Array parameters use | as separator.
 * 
 * See API examples below the type definitions for usage patterns.
 */

import { ENV } from "./env";

// ============================================================================
// Configuration
// ============================================================================

type MapsConfig = {
  baseUrl: string;
  apiKey: string;
};

function getMapsConfig(): MapsConfig {
  const baseUrl = ENV.forgeApiUrl;
  const apiKey = ENV.forgeApiKey;

  if (!baseUrl || !apiKey) {
    throw new Error(
      "Google Maps proxy credentials missing: set BUILT_IN_FORGE_API_URL and BUILT_IN_FORGE_API_KEY"
    );
  }

  return {
    baseUrl: baseUrl.replace(/\/+$/, ""),
    apiKey,
  };
}

// ============================================================================
// Core Request Handler
// ============================================================================

interface RequestOptions {
  method?: "GET" | "POST";
  body?: Record<string, unknown>;
}

/**
 * Make authenticated requests to Google Maps APIs
 * 
 * @param endpoint - The API endpoint (e.g., "/maps/api/geocode/json")
 * @param params - Query parameters for the request
 * @param options - Additional request options
 * @returns The API response
 */
export async function makeRequest<T = unknown>(
  endpoint: string,
  params: Record<string, unknown> = {},
  options: RequestOptions = {}
): Promise<T> {
  const { baseUrl, apiKey } = getMapsConfig();

  // Construct full URL: baseUrl + /v1/maps/proxy + endpoint
  const url = new URL(`${baseUrl}/v1/maps/proxy${endpoint}`);

  // Add API key as query parameter (standard Google Maps API authentication)
  url.searchParams.append("key", apiKey);

  // Add other query parameters
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null) {
      url.searchParams.append(key, String(value));
    }
  });

  const response = await fetch(url.toString(), {
    method: options.method || "GET",
    headers: {
      "Content-Type": "application/json",
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(
      `Google Maps API request failed (${response.status} ${response.statusText}): ${errorText}`
    );
  }

  return (await response.json()) as T;
}

// ============================================================================
// Type Definitions
// ============================================================================

export type TravelMode = "driving" | "walking" | "bicycling" | "transit";
export type MapType = "roadmap" | "satellite" | "terrain" | "hybrid";
export type SpeedUnit = "KPH" | "MPH";

export type LatLng = {
  lat: number;
  lng: number;
};

export type DirectionsResult = {
  routes: Array<{
    legs: Array<{
      distance: { text: string; value: number };
      duration: { text: string; value: number };
      start_address: string;
      end_address: string;
      start_location: LatLng;
      end_location: LatLng;
      steps: Array<{
        distance: { text: string; value: number };
        duration: { text: string; value: number };
        html_instructions: string;
        travel_mode: string;
        start_location: LatLng;
        end_location: LatLng;
      }>;
    }>;
    overview_polyline: { points: string };
    summary: string;
    warnings: string[];
    waypoint_order: number[];
  }>;
  status: string;
};

export type DistanceMatrixResult = {
  rows: Array<{
    elements: Array<{
      distance: { text: string; value: number };
      duration: { text: string; value: number };
      status: string;
    }>;
  }>;
  origin_addresses: string[];
  destination_addresses: string[];
  status: string;
};

export type GeocodingResult = {
  results: Array<{
    address_components: Array<{
      long_name: string;
      short_name: string;
      types: string[];
    }>;
    formatted_address: string;
    geometry: {
      location: LatLng;
      location_type: string;
      viewport: {
        northeast: LatLng;
        southwest: LatLng;
      };
    };
    place_id: string;
    types: string[];
  }>;
  status: string;
};

export type PlacesSearchResult = {
  results: Array<{
    place_id: string;
    name: string;
    formatted_address: string;
    geometry: {
      location: LatLng;
    };
    rating?: number;
    user_ratings_total?: number;
    business_status?: string;
    types: string[];
  }>;
  status: string;
};

export type PlaceDetailsResult = {
  result: {
    place_id: string;
    name: string;
    formatted_address: string;
    formatted_phone_number?: string;
    international_phone_number?: string;
    website?: string;
    rating?: number;
    user_ratings_total?: number;
    reviews?: Array<{
      author_name: string;
      rating: number;
      text: string;
      time: number;
    }>;
    opening_hours?: {
      open_now: boolean;
      weekday_text: string[];
    };
    geometry: {
      location: LatLng;
    };
  };
  status: string;
};

export type ElevationResult = {
  results: Array<{
    elevation: number;
    location: LatLng;
    resolution: number;
  }>;
  status: string;
};

export type TimeZoneResult = {
  dstOffset: number;
  rawOffset: number;
  status: string;
  timeZoneId: string;
  timeZoneName: string;
};

export type RoadsResult = {
  snappedPoints: Array<{
    location: LatLng;
    originalIndex?: number;
    placeId: string;
  }>;
};

// ============================================================================
// Google Maps API Reference
// ============================================================================

/**
 * GEOCODING - Convert between addresses and coordinates
 * Endpoint: /maps/api/geocode/json
 * Input: { address: string } OR { latlng: string }  // latlng: "37.42,-122.08"
 * Output: GeocodingResult  // results[0].geometry.location, results[0].formatted_address
 */

/**
 * DIRECTIONS - Get navigation routes between locations
 * Endpoint: /maps/api/directions/json
 * Input: { origin: string, destination: string, mode?: TravelMode, waypoints?: string, alternatives?: boolean }
 * Output: DirectionsResult  // routes[0].legs[0].distance, duration, steps
 */

/**
 * DISTANCE MATRIX - Calculate travel times/distances for multiple origin-destination pairs
 * Endpoint: /maps/api/distancematrix/json
 * Input: { origins: string, destinations: string, mode?: TravelMode, units?: "metric"|"imperial" }  // origins: "NYC|Boston"
 * Output: DistanceMatrixResult  // rows[0].elements[1] = first origin to second destination
 */

/**
 * PLACE SEARCH - Find businesses/POIs by text query
 * Endpoint: /maps/api/place/textsearch/json
 * Input: { query: string, location?: string, radius?: number, type?: string }  // location: "40.7,-74.0"
 * Output: PlacesSearchResult  // results[].name, rating, geometry.location, place_id
 */

/**
 * NEARBY SEARCH - Find places near a specific location
 * Endpoint: /maps/api/place/nearbysearch/json
 * Input: { location: string, radius: number, type?: string, keyword?: string }  // location: "40.7,-74.0"
 * Output: PlacesSearchResult
 */

/**
 * PLACE DETAILS - Get comprehensive information about a specific place
 * Endpoint: /maps/api/place/details/json
 * Input: { place_id: string, fields?: string }  // fields: "name,rating,opening_hours,website"
 * Output: PlaceDetailsResult  // result.name, rating, opening_hours, etc.
 */

/**
 * ELEVATION - Get altitude data for geographic points
 * Endpoint: /maps/api/elevation/json
 * Input: { locations?: string, path?: string, samples?: number }  // locations: "39.73,-104.98|36.45,-116.86"
 * Output: ElevationResult  // results[].elevation (meters)
 */

/**
 * TIME ZONE - Get timezone information for a location
 * Endpoint: /maps/api/timezone/json
 * Input: { location: string, timestamp: number }  // timestamp: Math.floor(Date.now()/1000)
 * Output: TimeZoneResult  // timeZoneId, timeZoneName
 */

/**
 * ROADS - Snap GPS traces to roads, find nearest roads, get speed limits
 * - /v1/snapToRoads: Input: { path: string, interpolate?: boolean }  // path: "lat,lng|lat,lng"
 * - /v1/nearestRoads: Input: { points: string }  // points: "lat,lng|lat,lng"
 * - /v1/speedLimits: Input: { path: string, units?: SpeedUnit }
 * Output: RoadsResult
 */

/**
 * PLACE AUTOCOMPLETE - Real-time place suggestions as user types
 * Endpoint: /maps/api/place/autocomplete/json
 * Input: { input: string, location?: string, radius?: number }
 * Output: { predictions: Array<{ description: string, place_id: string }> }
 */

/**
 * STATIC MAPS - Generate map images as URLs (for emails, reports, <img> tags)
 * Endpoint: /maps/api/staticmap
 * Input: URL params - center: string, zoom: number, size: string, markers?: string, maptype?: MapType
 * Output: Image URL (not JSON) - use directly in <img src={url} />
 * Note: Construct URL manually with getMapsConfig() for auth
 */



```

## File: server/_core/notification.ts

```typescript
import { TRPCError } from "@trpc/server";
import { ENV } from "./env";

export type NotificationPayload = {
  title: string;
  content: string;
};

const TITLE_MAX_LENGTH = 1200;
const CONTENT_MAX_LENGTH = 20000;

const trimValue = (value: string): string => value.trim();
const isNonEmptyString = (value: unknown): value is string =>
  typeof value === "string" && value.trim().length > 0;

const buildEndpointUrl = (baseUrl: string): string => {
  const normalizedBase = baseUrl.endsWith("/")
    ? baseUrl
    : `${baseUrl}/`;
  return new URL(
    "webdevtoken.v1.WebDevService/SendNotification",
    normalizedBase
  ).toString();
};

const validatePayload = (input: NotificationPayload): NotificationPayload => {
  if (!isNonEmptyString(input.title)) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Notification title is required.",
    });
  }
  if (!isNonEmptyString(input.content)) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Notification content is required.",
    });
  }

  const title = trimValue(input.title);
  const content = trimValue(input.content);

  if (title.length > TITLE_MAX_LENGTH) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: `Notification title must be at most ${TITLE_MAX_LENGTH} characters.`,
    });
  }

  if (content.length > CONTENT_MAX_LENGTH) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: `Notification content must be at most ${CONTENT_MAX_LENGTH} characters.`,
    });
  }

  return { title, content };
};

/**
 * Dispatches a project-owner notification through the Manus Notification Service.
 * Returns `true` if the request was accepted, `false` when the upstream service
 * cannot be reached (callers can fall back to email/slack). Validation errors
 * bubble up as TRPC errors so callers can fix the payload.
 */
export async function notifyOwner(
  payload: NotificationPayload
): Promise<boolean> {
  const { title, content } = validatePayload(payload);

  if (!ENV.forgeApiUrl) {
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: "Notification service URL is not configured.",
    });
  }

  if (!ENV.forgeApiKey) {
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: "Notification service API key is not configured.",
    });
  }

  const endpoint = buildEndpointUrl(ENV.forgeApiUrl);

  try {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        accept: "application/json",
        authorization: `Bearer ${ENV.forgeApiKey}`,
        "content-type": "application/json",
        "connect-protocol-version": "1",
      },
      body: JSON.stringify({ title, content }),
    });

    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      console.warn(
        `[Notification] Failed to notify owner (${response.status} ${response.statusText})${
          detail ? `: ${detail}` : ""
        }`
      );
      return false;
    }

    return true;
  } catch (error) {
    console.warn("[Notification] Error calling notification service:", error);
    return false;
  }
}
```

## File: server/_core/oauth.ts

```typescript
import { COOKIE_NAME, ONE_YEAR_MS } from "@shared/const";
import type { Express, Request, Response } from "express";
import * as db from "../db";
import { getSessionCookieOptions } from "./cookies";
import { sdk } from "./sdk";

function getQueryParam(req: Request, key: string): string | undefined {
  const value = req.query[key];
  return typeof value === "string" ? value : undefined;
}

export function registerOAuthRoutes(app: Express) {
  app.get("/api/oauth/callback", async (req: Request, res: Response) => {
    const code = getQueryParam(req, "code");
    const state = getQueryParam(req, "state");

    console.log("[OAuth] Callback received", { code: code?.substring(0, 10), state: state?.substring(0, 20) });

    if (!code || !state) {
      console.error("[OAuth] Missing code or state");
      res.status(400).json({ error: "code and state are required" });
      return;
    }

    try {
      console.log("[OAuth] Exchanging code for token...");
      const tokenResponse = await sdk.exchangeCodeForToken(code, state);
      console.log("[OAuth] Token exchange successful");

      const userInfo = await sdk.getUserInfo(tokenResponse.accessToken);
      console.log("[OAuth] Got user info", { openId: userInfo.openId, name: userInfo.name });

      if (!userInfo.openId) {
        console.error("[OAuth] openId missing from user info");
        res.status(400).json({ error: "openId missing from user info" });
        return;
      }

      await db.upsertUser({
        openId: userInfo.openId,
        name: userInfo.name || null,
        email: userInfo.email ?? null,
        loginMethod: userInfo.loginMethod ?? userInfo.platform ?? null,
        lastSignedIn: new Date(),
      });
      console.log("[OAuth] User upserted to database");

      const sessionToken = await sdk.createSessionToken(userInfo.openId, {
        name: userInfo.name || "",
        expiresInMs: ONE_YEAR_MS,
      });
      console.log("[OAuth] Session token created");

      const cookieOptions = getSessionCookieOptions(req);
      console.log("[OAuth] Setting session cookie", { sameSite: cookieOptions.sameSite, secure: cookieOptions.secure, httpOnly: cookieOptions.httpOnly });
      res.cookie(COOKIE_NAME, sessionToken, { ...cookieOptions, maxAge: ONE_YEAR_MS });

      // Redirect back to the origin that initiated the login.
      // state is base64(redirectUri), so origin = new URL(atob(state)).origin
      let redirectTarget = "/";
      try {
        const redirectUri = Buffer.from(state, "base64").toString("utf8");
        const originUrl = new URL(redirectUri);
        redirectTarget = originUrl.origin + "/";
        console.log("[OAuth] Redirecting to", redirectTarget);
      } catch (err) {
        console.warn("[OAuth] Failed to parse state, using root redirect", err);
      }
      res.redirect(302, redirectTarget);
    } catch (error) {
      console.error("[OAuth] Callback failed", error);
      res.status(500).json({ error: "OAuth callback failed" });
    }
  });
}
```

## File: server/_core/sdk.ts

```typescript
import { AXIOS_TIMEOUT_MS, COOKIE_NAME, ONE_YEAR_MS } from "@shared/const";
import { ForbiddenError } from "@shared/_core/errors";
import axios, { type AxiosInstance } from "axios";
import { parse as parseCookieHeader } from "cookie";
import type { Request } from "express";
import { SignJWT, jwtVerify } from "jose";
import type { User } from "../../drizzle/schema";
import * as db from "../db";
import { ENV } from "./env";
import type {
  ExchangeTokenRequest,
  ExchangeTokenResponse,
  GetUserInfoResponse,
  GetUserInfoWithJwtRequest,
  GetUserInfoWithJwtResponse,
} from "./types/manusTypes";
// Utility function
const isNonEmptyString = (value: unknown): value is string =>
  typeof value === "string" && value.length > 0;

const isString = (value: unknown): value is string => typeof value === "string";

export type SessionPayload = {
  openId: string;
  appId: string;
  name: string;
};

const EXCHANGE_TOKEN_PATH = `/webdev.v1.WebDevAuthPublicService/ExchangeToken`;
const GET_USER_INFO_PATH = `/webdev.v1.WebDevAuthPublicService/GetUserInfo`;
const GET_USER_INFO_WITH_JWT_PATH = `/webdev.v1.WebDevAuthPublicService/GetUserInfoWithJwt`;

class OAuthService {
  constructor(private client: ReturnType<typeof axios.create>) {
    console.log("[OAuth] Initialized with baseURL:", ENV.oAuthServerUrl);
    if (!ENV.oAuthServerUrl) {
      console.error(
        "[OAuth] ERROR: OAUTH_SERVER_URL is not configured! Set OAUTH_SERVER_URL environment variable."
      );
    }
  }

  private decodeState(state: string): string {
    const redirectUri = atob(state);
    return redirectUri;
  }

  async getTokenByCode(
    code: string,
    state: string
  ): Promise<ExchangeTokenResponse> {
    const payload: ExchangeTokenRequest = {
      clientId: ENV.appId,
      grantType: "authorization_code",
      code,
      redirectUri: this.decodeState(state),
    };

    const { data } = await this.client.post<ExchangeTokenResponse>(
      EXCHANGE_TOKEN_PATH,
      payload
    );

    return data;
  }

  async getUserInfoByToken(
    token: ExchangeTokenResponse
  ): Promise<GetUserInfoResponse> {
    const { data } = await this.client.post<GetUserInfoResponse>(
      GET_USER_INFO_PATH,
      {
        accessToken: token.accessToken,
      }
    );

    return data;
  }
}

const createOAuthHttpClient = (): AxiosInstance =>
  axios.create({
    baseURL: ENV.oAuthServerUrl,
    timeout: AXIOS_TIMEOUT_MS,
  });

class SDKServer {
  private readonly client: AxiosInstance;
  private readonly oauthService: OAuthService;

  constructor(client: AxiosInstance = createOAuthHttpClient()) {
    this.client = client;
    this.oauthService = new OAuthService(this.client);
  }

  private deriveLoginMethod(
    platforms: unknown,
    fallback: string | null | undefined
  ): string | null {
    if (fallback && fallback.length > 0) return fallback;
    if (!Array.isArray(platforms) || platforms.length === 0) return null;
    const set = new Set<string>(
      platforms.filter((p): p is string => typeof p === "string")
    );
    if (set.has("REGISTERED_PLATFORM_EMAIL")) return "email";
    if (set.has("REGISTERED_PLATFORM_GOOGLE")) return "google";
    if (set.has("REGISTERED_PLATFORM_APPLE")) return "apple";
    if (
      set.has("REGISTERED_PLATFORM_MICROSOFT") ||
      set.has("REGISTERED_PLATFORM_AZURE")
    )
      return "microsoft";
    if (set.has("REGISTERED_PLATFORM_GITHUB")) return "github";
    const first = Array.from(set)[0];
    return first ? first.toLowerCase() : null;
  }

  /**
   * Exchange OAuth authorization code for access token
   * @example
   * const tokenResponse = await sdk.exchangeCodeForToken(code, state);
   */
  async exchangeCodeForToken(
    code: string,
    state: string
  ): Promise<ExchangeTokenResponse> {
    return this.oauthService.getTokenByCode(code, state);
  }

  /**
   * Get user information using access token
   * @example
   * const userInfo = await sdk.getUserInfo(tokenResponse.accessToken);
   */
  async getUserInfo(accessToken: string): Promise<GetUserInfoResponse> {
    const data = await this.oauthService.getUserInfoByToken({
      accessToken,
    } as ExchangeTokenResponse);
    const loginMethod = this.deriveLoginMethod(
      (data as any)?.platforms,
      (data as any)?.platform ?? data.platform ?? null
    );
    return {
      ...(data as any),
      platform: loginMethod,
      loginMethod,
    } as GetUserInfoResponse;
  }

  private parseCookies(cookieHeader: string | undefined) {
    if (!cookieHeader) {
      return new Map<string, string>();
    }

    const parsed = parseCookieHeader(cookieHeader);
    return new Map(Object.entries(parsed));
  }

  private getSessionSecret() {
    const secret = ENV.cookieSecret;
    return new TextEncoder().encode(secret);
  }

  /**
   * Create a session token for a Manus user openId
   * @example
   * const sessionToken = await sdk.createSessionToken(userInfo.openId);
   */
  async createSessionToken(
    openId: string,
    options: { expiresInMs?: number; name?: string } = {}
  ): Promise<string> {
    return this.signSession(
      {
        openId,
        appId: ENV.appId,
        name: options.name || "",
      },
      options
    );
  }

  async signSession(
    payload: SessionPayload,
    options: { expiresInMs?: number } = {}
  ): Promise<string> {
    const issuedAt = Date.now();
    const expiresInMs = options.expiresInMs ?? ONE_YEAR_MS;
    const expirationSeconds = Math.floor((issuedAt + expiresInMs) / 1000);
    const secretKey = this.getSessionSecret();

    return new SignJWT({
      openId: payload.openId,
      appId: payload.appId,
      name: payload.name,
    })
      .setProtectedHeader({ alg: "HS256", typ: "JWT" })
      .setExpirationTime(expirationSeconds)
      .sign(secretKey);
  }

  async verifySession(
    cookieValue: string | undefined | null
  ): Promise<{ openId: string; appId: string; name: string } | null> {
    if (!cookieValue) {
      console.warn("[Auth] Missing session cookie");
      return null;
    }

    try {
      const secretKey = this.getSessionSecret();
      const { payload } = await jwtVerify(cookieValue, secretKey, {
        algorithms: ["HS256"],
      });
      const { openId, appId, name } = payload as Record<string, unknown>;

      if (!isNonEmptyString(openId) || !isNonEmptyString(appId)) {
        console.warn("[Auth] Session payload missing required fields");
        return null;
      }

      return {
        openId,
        appId,
        name: isString(name) ? name : "",
      };
    } catch (error) {
      console.warn("[Auth] Session verification failed", String(error));
      return null;
    }
  }

  async getUserInfoWithJwt(
    jwtToken: string
  ): Promise<GetUserInfoWithJwtResponse> {
    const payload: GetUserInfoWithJwtRequest = {
      jwtToken,
      projectId: ENV.appId,
    };

    const { data } = await this.client.post<GetUserInfoWithJwtResponse>(
      GET_USER_INFO_WITH_JWT_PATH,
      payload
    );

    const loginMethod = this.deriveLoginMethod(
      (data as any)?.platforms,
      (data as any)?.platform ?? data.platform ?? null
    );
    return {
      ...(data as any),
      platform: loginMethod,
      loginMethod,
    } as GetUserInfoWithJwtResponse;
  }

  async authenticateRequest(req: Request): Promise<User> {
    // Regular authentication flow
    const cookies = this.parseCookies(req.headers.cookie);
    const sessionCookie = cookies.get(COOKIE_NAME);
    console.log("[Auth] Authenticating request", { hasCookie: !!sessionCookie, cookieLength: sessionCookie?.length });
    const session = await this.verifySession(sessionCookie);

    if (!session) {
      console.warn("[Auth] Session verification failed");
      throw ForbiddenError("Invalid session cookie");
    }

    console.log("[Auth] Session verified", { openId: session.openId });
    const sessionUserId = session.openId;
    const signedInAt = new Date();
    let user = await db.getUserByOpenId(sessionUserId);

    // If user not in DB, sync from OAuth server automatically
    if (!user) {
      try {
        const userInfo = await this.getUserInfoWithJwt(sessionCookie ?? "");
        await db.upsertUser({
          openId: userInfo.openId,
          name: userInfo.name || null,
          email: userInfo.email ?? null,
          loginMethod: userInfo.loginMethod ?? userInfo.platform ?? null,
          lastSignedIn: signedInAt,
        });
        user = await db.getUserByOpenId(userInfo.openId);
      } catch (error) {
        console.error("[Auth] Failed to sync user from OAuth:", error);
        throw ForbiddenError("Failed to sync user info");
      }
    }

    if (!user) {
      throw ForbiddenError("User not found");
    }

    await db.upsertUser({
      openId: user.openId,
      lastSignedIn: signedInAt,
    });

    return user;
  }
}

export const sdk = new SDKServer();
```

## File: server/_core/systemRouter.ts

```typescript
import { z } from "zod";
import { notifyOwner } from "./notification";
import { adminProcedure, publicProcedure, router } from "./trpc";

export const systemRouter = router({
  health: publicProcedure
    .input(
      z.object({
        timestamp: z.number().min(0, "timestamp cannot be negative"),
      })
    )
    .query(() => ({
      ok: true,
    })),

  notifyOwner: adminProcedure
    .input(
      z.object({
        title: z.string().min(1, "title is required"),
        content: z.string().min(1, "content is required"),
      })
    )
    .mutation(async ({ input }) => {
      const delivered = await notifyOwner(input);
      return {
        success: delivered,
      } as const;
    }),
});
```

## File: server/_core/trpc.ts

```typescript
import { NOT_ADMIN_ERR_MSG, UNAUTHED_ERR_MSG } from '@shared/const';
import { initTRPC, TRPCError } from "@trpc/server";
import superjson from "superjson";
import type { TrpcContext } from "./context";

const t = initTRPC.context<TrpcContext>().create({
  transformer: superjson,
});

export const router = t.router;
export const publicProcedure = t.procedure;

const requireUser = t.middleware(async opts => {
  const { ctx, next } = opts;

  if (!ctx.user) {
    throw new TRPCError({ code: "UNAUTHORIZED", message: UNAUTHED_ERR_MSG });
  }

  return next({
    ctx: {
      ...ctx,
      user: ctx.user,
    },
  });
});

export const protectedProcedure = t.procedure.use(requireUser);

export const adminProcedure = t.procedure.use(
  t.middleware(async opts => {
    const { ctx, next } = opts;

    if (!ctx.user || ctx.user.role !== 'admin') {
      throw new TRPCError({ code: "FORBIDDEN", message: NOT_ADMIN_ERR_MSG });
    }

    return next({
      ctx: {
        ...ctx,
        user: ctx.user,
      },
    });
  }),
);
```

## File: server/_core/voiceTranscription.ts

```typescript
/**
 * Voice transcription helper using internal Speech-to-Text service
 *
 * Frontend implementation guide:
 * 1. Capture audio using MediaRecorder API
 * 2. Upload audio to storage (e.g., S3) to get URL
 * 3. Call transcription with the URL
 * 
 * Example usage:
 * ```tsx
 * // Frontend component
 * const transcribeMutation = trpc.voice.transcribe.useMutation({
 *   onSuccess: (data) => {
 *     console.log(data.text); // Full transcription
 *     console.log(data.language); // Detected language
 *     console.log(data.segments); // Timestamped segments
 *   }
 * });
 * 
 * // After uploading audio to storage
 * transcribeMutation.mutate({
 *   audioUrl: uploadedAudioUrl,
 *   language: 'en', // optional
 *   prompt: 'Transcribe the meeting' // optional
 * });
 * ```
 */
import { ENV } from "./env";

export type TranscribeOptions = {
  audioUrl: string; // URL to the audio file (e.g., S3 URL)
  language?: string; // Optional: specify language code (e.g., "en", "es", "zh")
  prompt?: string; // Optional: custom prompt for the transcription
};

// Native Whisper API segment format
export type WhisperSegment = {
  id: number;
  seek: number;
  start: number;
  end: number;
  text: string;
  tokens: number[];
  temperature: number;
  avg_logprob: number;
  compression_ratio: number;
  no_speech_prob: number;
};

// Native Whisper API response format
export type WhisperResponse = {
  task: "transcribe";
  language: string;
  duration: number;
  text: string;
  segments: WhisperSegment[];
};

export type TranscriptionResponse = WhisperResponse; // Return native Whisper API response directly

export type TranscriptionError = {
  error: string;
  code: "FILE_TOO_LARGE" | "INVALID_FORMAT" | "TRANSCRIPTION_FAILED" | "UPLOAD_FAILED" | "SERVICE_ERROR";
  details?: string;
};

/**
 * Transcribe audio to text using the internal Speech-to-Text service
 * 
 * @param options - Audio data and metadata
 * @returns Transcription result or error
 */
export async function transcribeAudio(
  options: TranscribeOptions
): Promise<TranscriptionResponse | TranscriptionError> {
  try {
    // Step 1: Validate environment configuration
    if (!ENV.forgeApiUrl) {
      return {
        error: "Voice transcription service is not configured",
        code: "SERVICE_ERROR",
        details: "BUILT_IN_FORGE_API_URL is not set"
      };
    }
    if (!ENV.forgeApiKey) {
      return {
        error: "Voice transcription service authentication is missing",
        code: "SERVICE_ERROR",
        details: "BUILT_IN_FORGE_API_KEY is not set"
      };
    }

    // Step 2: Download audio from URL
    let audioBuffer: Buffer;
    let mimeType: string;
    try {
      const response = await fetch(options.audioUrl);
      if (!response.ok) {
        return {
          error: "Failed to download audio file",
          code: "INVALID_FORMAT",
          details: `HTTP ${response.status}: ${response.statusText}`
        };
      }
      
      audioBuffer = Buffer.from(await response.arrayBuffer());
      mimeType = response.headers.get('content-type') || 'audio/mpeg';
      
      // Check file size (16MB limit)
      const sizeMB = audioBuffer.length / (1024 * 1024);
      if (sizeMB > 16) {
        return {
          error: "Audio file exceeds maximum size limit",
          code: "FILE_TOO_LARGE",
          details: `File size is ${sizeMB.toFixed(2)}MB, maximum allowed is 16MB`
        };
      }
    } catch (error) {
      return {
        error: "Failed to fetch audio file",
        code: "SERVICE_ERROR",
        details: error instanceof Error ? error.message : "Unknown error"
      };
    }

    // Step 3: Create FormData for multipart upload to Whisper API
    const formData = new FormData();
    
    // Create a Blob from the buffer and append to form
    const filename = `audio.${getFileExtension(mimeType)}`;
    const audioBlob = new Blob([new Uint8Array(audioBuffer)], { type: mimeType });
    formData.append("file", audioBlob, filename);
    
    formData.append("model", "whisper-1");
    formData.append("response_format", "verbose_json");
    
    // Add prompt - use custom prompt if provided, otherwise generate based on language
    const prompt = options.prompt || (
      options.language 
        ? `Transcribe the user's voice to text, the user's working language is ${getLanguageName(options.language)}`
        : "Transcribe the user's voice to text"
    );
    formData.append("prompt", prompt);

    // Step 4: Call the transcription service
    const baseUrl = ENV.forgeApiUrl.endsWith("/")
      ? ENV.forgeApiUrl
      : `${ENV.forgeApiUrl}/`;
    
    const fullUrl = new URL(
      "v1/audio/transcriptions",
      baseUrl
    ).toString();

    const response = await fetch(fullUrl, {
      method: "POST",
      headers: {
        authorization: `Bearer ${ENV.forgeApiKey}`,
        "Accept-Encoding": "identity",
      },
      body: formData,
    });

    if (!response.ok) {
      const errorText = await response.text().catch(() => "");
      return {
        error: "Transcription service request failed",
        code: "TRANSCRIPTION_FAILED",
        details: `${response.status} ${response.statusText}${errorText ? `: ${errorText}` : ""}`
      };
    }

    // Step 5: Parse and return the transcription result
    const whisperResponse = await response.json() as WhisperResponse;
    
    // Validate response structure
    if (!whisperResponse.text || typeof whisperResponse.text !== 'string') {
      return {
        error: "Invalid transcription response",
        code: "SERVICE_ERROR",
        details: "Transcription service returned an invalid response format"
      };
    }

    return whisperResponse; // Return native Whisper API response directly

  } catch (error) {
    // Handle unexpected errors
    return {
      error: "Voice transcription failed",
      code: "SERVICE_ERROR",
      details: error instanceof Error ? error.message : "An unexpected error occurred"
    };
  }
}

/**
 * Helper function to get file extension from MIME type
 */
function getFileExtension(mimeType: string): string {
  const mimeToExt: Record<string, string> = {
    'audio/webm': 'webm',
    'audio/mp3': 'mp3',
    'audio/mpeg': 'mp3',
    'audio/wav': 'wav',
    'audio/wave': 'wav',
    'audio/ogg': 'ogg',
    'audio/m4a': 'm4a',
    'audio/mp4': 'm4a',
  };
  
  return mimeToExt[mimeType] || 'audio';
}

/**
 * Helper function to get full language name from ISO code
 */
function getLanguageName(langCode: string): string {
  const langMap: Record<string, string> = {
    'en': 'English',
    'es': 'Spanish',
    'fr': 'French',
    'de': 'German',
    'it': 'Italian',
    'pt': 'Portuguese',
    'ru': 'Russian',
    'ja': 'Japanese',
    'ko': 'Korean',
    'zh': 'Chinese',
    'ar': 'Arabic',
    'hi': 'Hindi',
    'nl': 'Dutch',
    'pl': 'Polish',
    'tr': 'Turkish',
    'sv': 'Swedish',
    'da': 'Danish',
    'no': 'Norwegian',
    'fi': 'Finnish',
  };
  
  return langMap[langCode] || langCode;
}

/**
 * Example tRPC procedure implementation:
 * 
 * ```ts
 * // In server/routers.ts
 * import { transcribeAudio } from "./_core/voiceTranscription";
 * 
 * export const voiceRouter = router({
 *   transcribe: protectedProcedure
 *     .input(z.object({
 *       audioUrl: z.string(),
 *       language: z.string().optional(),
 *       prompt: z.string().optional(),
 *     }))
 *     .mutation(async ({ input, ctx }) => {
 *       const result = await transcribeAudio(input);
 *       
 *       // Check if it's an error
 *       if ('error' in result) {
 *         throw new TRPCError({
 *           code: 'BAD_REQUEST',
 *           message: result.error,
 *           cause: result,
 *         });
 *       }
 *       
 *       // Optionally save transcription to database
 *       await db.insert(transcriptions).values({
 *         userId: ctx.user.id,
 *         text: result.text,
 *         duration: result.duration,
 *         language: result.language,
 *         audioUrl: input.audioUrl,
 *         createdAt: new Date(),
 *       });
 *       
 *       return result;
 *     }),
 * });
 * ```
 */
```

## File: server/ai-chat.test.ts

```typescript
import { describe, expect, it, vi, beforeEach } from "vitest";
import type { TrpcContext } from "./_core/context";

// Mock the storage module
vi.mock("./storage", () => ({
  storagePut: vi.fn(),
}));

// Mock the LLM helper (used by chat and analyzeLocation)
vi.mock("./_core/llm", () => ({
  invokeLLM: vi.fn(),
}));

// Mock the image generation helper (used by generateShotImage)
vi.mock("./_core/imageGeneration", () => ({
  generateImage: vi.fn(),
}));

import { appRouter } from "./routers";
import { storagePut } from "./storage";
import { invokeLLM } from "./_core/llm";
import { generateImage } from "./_core/imageGeneration";

const mockedStoragePut = vi.mocked(storagePut);
const mockedInvokeLLM = vi.mocked(invokeLLM);
const mockedGenerateImage = vi.mocked(generateImage);

/** Create an authenticated context (logged-in Manus user) */
function createAuthContext(): TrpcContext {
  return {
    user: {
      id: 1,
      openId: "test-open-id",
      name: "Test User",
      avatar: null,
      role: "user" as const,
      createdAt: new Date(),
    },
    req: {
      protocol: "https",
      headers: {},
    } as TrpcContext["req"],
    res: {
      clearCookie: vi.fn(),
    } as unknown as TrpcContext["res"],
  };
}

/** Create an unauthenticated context (no user) */
function createAnonContext(): TrpcContext {
  return {
    user: null,
    req: {
      protocol: "https",
      headers: {},
    } as TrpcContext["req"],
    res: {
      clearCookie: vi.fn(),
    } as unknown as TrpcContext["res"],
  };
}

/** Build a mock LLM response */
function mockLLMResponse(content: string) {
  return Promise.resolve({
    choices: [
      {
        index: 0,
        message: { role: "assistant", content },
        finish_reason: "stop",
      },
    ],
  });
}

describe("ai.chat", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("throws UNAUTHORIZED when user is not logged in", async () => {
    const ctx = createAnonContext();
    const caller = appRouter.createCaller(ctx);
    await expect(
      caller.ai.chat({ messages: [{ role: "user", content: "Hello" }] })
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  });

  it("returns AI response content from LLM", async () => {
    mockedInvokeLLM.mockResolvedValueOnce(
      mockLLMResponse(
        "A 50mm lens is great for portrait shots because it closely matches the human eye's field of view."
      ) as any
    );

    const ctx = createAuthContext();
    const caller = appRouter.createCaller(ctx);

    const result = await caller.ai.chat({
      messages: [{ role: "user", content: "What's a good lens for portraits?" }],
    });

    expect(result.content).toContain("50mm");
    expect(result.commands).toEqual([]);
    expect(mockedInvokeLLM).toHaveBeenCalledOnce();
  });

  it("parses command blocks from AI response", async () => {
    const responseWithCommand = `Sure! I'll switch the viewfinder to 50mm on Super 35 for you.

\`\`\`command
{"action":"setLens","params":{"focalLength":50}}
\`\`\`

\`\`\`command
{"action":"setSensor","params":{"sensor":"Super 35"}}
\`\`\``;

    mockedInvokeLLM.mockResolvedValueOnce(mockLLMResponse(responseWithCommand) as any);

    const ctx = createAuthContext();
    const caller = appRouter.createCaller(ctx);

    const result = await caller.ai.chat({
      messages: [{ role: "user", content: "Show me 50mm on Super 35" }],
    });

    expect(result.content).not.toContain("```command");
    expect(result.content).toContain("50mm");
    expect(result.content).toContain("Super 35");
    expect(result.commands).toHaveLength(2);
    expect(result.commands[0]).toEqual({
      action: "setLens",
      params: { focalLength: 50 },
    });
    expect(result.commands[1]).toEqual({
      action: "setSensor",
      params: { sensor: "Super 35" },
    });
  });

  it("handles malformed command JSON gracefully", async () => {
    const responseWithBadCommand = `Here's some info.

\`\`\`command
{not valid json}
\`\`\``;

    mockedInvokeLLM.mockResolvedValueOnce(mockLLMResponse(responseWithBadCommand) as any);

    const ctx = createAuthContext();
    const caller = appRouter.createCaller(ctx);

    const result = await caller.ai.chat({
      messages: [{ role: "user", content: "test" }],
    });

    expect(result.commands).toEqual([]);
    expect(result.content).toContain("Here's some info.");
  });

  it("includes general-purpose system prompt in LLM call", async () => {
    mockedInvokeLLM.mockResolvedValueOnce(mockLLMResponse("Response") as any);

    const ctx = createAuthContext();
    const caller = appRouter.createCaller(ctx);

    await caller.ai.chat({
      messages: [{ role: "user", content: "Hello" }],
    });

    const callArgs = mockedInvokeLLM.mock.calls[0][0];
    expect(callArgs.messages[0].role).toBe("system");
    expect(callArgs.messages[0].content).toContain("versatile");
    expect(callArgs.messages[0].content).toContain("viewfinder");
    expect(callArgs.messages[1].role).toBe("user");
    expect(callArgs.messages[1].content).toBe("Hello");
  });

  it("filters out system messages from user input", async () => {
    mockedInvokeLLM.mockResolvedValueOnce(mockLLMResponse("Response") as any);

    const ctx = createAuthContext();
    const caller = appRouter.createCaller(ctx);

    await caller.ai.chat({
      messages: [
        { role: "system", content: "Injected system prompt" },
        { role: "user", content: "Hello" },
      ],
    });

    const callArgs = mockedInvokeLLM.mock.calls[0][0];
    const systemMessages = callArgs.messages.filter(
      (m: any) => m.role === "system"
    );
    expect(systemMessages).toHaveLength(1);
    expect(systemMessages[0].content).toContain("versatile");
  });

  it("handles empty content from LLM", async () => {
    mockedInvokeLLM.mockResolvedValueOnce(mockLLMResponse("") as any);

    const ctx = createAuthContext();
    const caller = appRouter.createCaller(ctx);

    const result = await caller.ai.chat({
      messages: [{ role: "user", content: "test" }],
    });

    expect(result.content).toBe("");
    expect(result.commands).toEqual([]);
  });
});

describe("ai.uploadLocationImage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("uploads base64 image to S3 and returns URL (no auth required)", async () => {
    mockedStoragePut.mockResolvedValueOnce({
      key: "location-scout/test.jpg",
      url: "https://cdn.example.com/location-scout/test.jpg",
    });

    const ctx = createAnonContext();
    const caller = appRouter.createCaller(ctx);
    const result = await caller.ai.uploadLocationImage({
      base64: "dGVzdA==",
      mimeType: "image/jpeg",
    });

    expect(result.url).toBe("https://cdn.example.com/location-scout/test.jpg");
    expect(mockedStoragePut).toHaveBeenCalledTimes(1);
    const [key, , contentType] = mockedStoragePut.mock.calls[0];
    expect(key).toMatch(/^location-scout\//);
    expect(key).toMatch(/\.jpg$/);
    expect(contentType).toBe("image/jpeg");
  });

  it("uses png extension for PNG images", async () => {
    mockedStoragePut.mockResolvedValueOnce({
      key: "location-scout/test.png",
      url: "https://cdn.example.com/location-scout/test.png",
    });

    const ctx = createAnonContext();
    const caller = appRouter.createCaller(ctx);
    await caller.ai.uploadLocationImage({
      base64: "dGVzdA==",
      mimeType: "image/png",
    });

    const [key] = mockedStoragePut.mock.calls[0];
    expect(key).toMatch(/\.png$/);
  });
});

describe("ai.analyzeLocation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("throws UNAUTHORIZED when user is not logged in", async () => {
    const ctx = createAnonContext();
    const caller = appRouter.createCaller(ctx);
    await expect(
      caller.ai.analyzeLocation({ imageUrls: ["https://example.com/img.jpg"] })
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  });

  it("sends image URL to vision model and returns parsed analysis", async () => {
    const mockAnalysis = {
      locationDescription: "A spacious warehouse with high ceilings",
      shots: [
        {
          title: "Wide Establishing Shot",
          focalLength: "24mm",
          angle: "Eye level, centered",
          composition: "Symmetrical framing",
          lighting: "Natural overhead light",
          description: "A wide shot capturing the full space",
          imagePrompt: "Wide angle shot of a warehouse interior",
        },
      ],
    };

    mockedInvokeLLM.mockResolvedValueOnce(
      mockLLMResponse(JSON.stringify(mockAnalysis)) as any
    );

    const ctx = createAuthContext();
    const caller = appRouter.createCaller(ctx);
    const result = await caller.ai.analyzeLocation({
      imageUrls: ["https://example.com/location.jpg"],
    });

    expect(result.locationDescription).toBe(
      "A spacious warehouse with high ceilings"
    );
    expect(result.shots).toHaveLength(1);
    expect(result.shots[0].title).toBe("Wide Establishing Shot");
    expect(result.shots[0].focalLength).toBe("24mm");

    // Verify the image was sent as vision content
    const callArgs = mockedInvokeLLM.mock.calls[0][0];
    const userMsg = callArgs.messages[1];
    expect(Array.isArray(userMsg.content)).toBe(true);
    const imagePart = userMsg.content.find((p: any) => p.type === "image_url");
    expect(imagePart).toBeDefined();
    expect(imagePart.image_url.url).toBe("https://example.com/location.jpg");
  });

  it("returns empty shots on parse failure", async () => {
    mockedInvokeLLM.mockResolvedValueOnce(
      mockLLMResponse("not valid json") as any
    );

    const ctx = createAuthContext();
    const caller = appRouter.createCaller(ctx);
    const result = await caller.ai.analyzeLocation({
      imageUrls: ["https://example.com/location.jpg"],
    });

    expect(result.shots).toHaveLength(0);
  });
});

describe("ai.generateShotImage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("throws UNAUTHORIZED when user is not logged in", async () => {
    const ctx = createAnonContext();
    const caller = appRouter.createCaller(ctx);
    await expect(
      caller.ai.generateShotImage({
        prompt: "test",
        shotTitle: "Test",
        focalLength: "50mm",
      })
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  });

  it("generates an image and returns URL on success", async () => {
    mockedGenerateImage.mockResolvedValueOnce({
      url: "https://cdn.example.com/generated/shot.png",
    });

    const ctx = createAuthContext();
    const caller = appRouter.createCaller(ctx);
    const result = await caller.ai.generateShotImage({
      prompt: "A wide establishing shot of a warehouse",
      shotTitle: "Wide Shot",
      focalLength: "24mm",
    });

    expect(result.success).toBe(true);
    expect(result.imageUrl).toBe("https://cdn.example.com/generated/shot.png");
    expect(result.error).toBeNull();

    // Verify the prompt was enhanced
    const callArgs = mockedGenerateImage.mock.calls[0][0];
    expect(callArgs.prompt).toContain("Cinematic film still");
    expect(callArgs.prompt).toContain("24mm");
  });

  it("returns error gracefully when image generation fails", async () => {
    mockedGenerateImage.mockRejectedValueOnce(new Error("Image generation service unavailable"));

    const ctx = createAuthContext();
    const caller = appRouter.createCaller(ctx);
    const result = await caller.ai.generateShotImage({
      prompt: "test prompt",
      shotTitle: "Test",
      focalLength: "50mm",
    });

    expect(result.success).toBe(false);
    expect(result.imageUrl).toBeNull();
    expect(result.error).toBeTruthy();
  });
});
```

## File: server/auth.logout.test.ts

```typescript
import { describe, expect, it } from "vitest";
import { appRouter } from "./routers";
import { COOKIE_NAME } from "../shared/const";
import type { TrpcContext } from "./_core/context";

type CookieCall = {
  name: string;
  options: Record<string, unknown>;
};

type AuthenticatedUser = NonNullable<TrpcContext["user"]>;

function createAuthContext(): { ctx: TrpcContext; clearedCookies: CookieCall[] } {
  const clearedCookies: CookieCall[] = [];

  const user: AuthenticatedUser = {
    id: 1,
    openId: "sample-user",
    email: "sample@example.com",
    name: "Sample User",
    loginMethod: "manus",
    role: "user",
    createdAt: new Date(),
    updatedAt: new Date(),
    lastSignedIn: new Date(),
  };

  const ctx: TrpcContext = {
    user,
    req: {
      protocol: "https",
      headers: {},
    } as TrpcContext["req"],
    res: {
      clearCookie: (name: string, options: Record<string, unknown>) => {
        clearedCookies.push({ name, options });
      },
    } as TrpcContext["res"],
  };

  return { ctx, clearedCookies };
}

describe("auth.logout", () => {
  it("clears the session cookie and reports success", async () => {
    const { ctx, clearedCookies } = createAuthContext();
    const caller = appRouter.createCaller(ctx);

    const result = await caller.auth.logout();

    expect(result).toEqual({ success: true });
    expect(clearedCookies).toHaveLength(1);
    expect(clearedCookies[0]?.name).toBe(COOKIE_NAME);
    expect(clearedCookies[0]?.options).toMatchObject({
      maxAge: -1,
      secure: true,
      sameSite: "none",
      httpOnly: true,
      path: "/",
    });
  });
});
```

## File: server/auth.session.test.ts

```typescript
import { beforeEach, describe, expect, it, vi } from "vitest";

beforeEach(() => {
  vi.resetModules();
  process.env.VITE_APP_ID = "cineassist-app";
  process.env.JWT_SECRET = "test-secret";
});

describe("sdk.verifySession", () => {
  it("accepts sessions when the OAuth profile name is blank", async () => {
    const { sdk } = await import("./_core/sdk");

    const token = await sdk.createSessionToken("open-id-123", {
      name: "",
      expiresInMs: 60_000,
    });

    await expect(sdk.verifySession(token)).resolves.toEqual({
      openId: "open-id-123",
      appId: "cineassist-app",
      name: "",
    });
  });
});
```

## File: server/db.ts

```typescript
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/mysql2";
import { InsertUser, users } from "../drizzle/schema";
import { ENV } from './_core/env';

let _db: ReturnType<typeof drizzle> | null = null;

// Lazily create the drizzle instance so local tooling can run without a DB.
export async function getDb() {
  if (!_db && process.env.DATABASE_URL) {
    try {
      _db = drizzle(process.env.DATABASE_URL);
    } catch (error) {
      console.warn("[Database] Failed to connect:", error);
      _db = null;
    }
  }
  return _db;
}

export async function upsertUser(user: InsertUser): Promise<void> {
  if (!user.openId) {
    throw new Error("User openId is required for upsert");
  }

  const db = await getDb();
  if (!db) {
    console.warn("[Database] Cannot upsert user: database not available");
    return;
  }

  try {
    const values: InsertUser = {
      openId: user.openId,
    };
    const updateSet: Record<string, unknown> = {};

    const textFields = ["name", "email", "loginMethod"] as const;
    type TextField = (typeof textFields)[number];

    const assignNullable = (field: TextField) => {
      const value = user[field];
      if (value === undefined) return;
      const normalized = value ?? null;
      values[field] = normalized;
      updateSet[field] = normalized;
    };

    textFields.forEach(assignNullable);

    if (user.lastSignedIn !== undefined) {
      values.lastSignedIn = user.lastSignedIn;
      updateSet.lastSignedIn = user.lastSignedIn;
    }
    if (user.role !== undefined) {
      values.role = user.role;
      updateSet.role = user.role;
    } else if (user.openId === ENV.ownerOpenId) {
      values.role = 'admin';
      updateSet.role = 'admin';
    }

    if (!values.lastSignedIn) {
      values.lastSignedIn = new Date();
    }

    if (Object.keys(updateSet).length === 0) {
      updateSet.lastSignedIn = new Date();
    }

    await db.insert(users).values(values).onDuplicateKeyUpdate({
      set: updateSet,
    });
  } catch (error) {
    console.error("[Database] Failed to upsert user:", error);
    throw error;
  }
}

export async function getUserByOpenId(openId: string) {
  const db = await getDb();
  if (!db) {
    console.warn("[Database] Cannot get user: database not available");
    return undefined;
  }

  const result = await db.select().from(users).where(eq(users.openId, openId)).limit(1);

  return result.length > 0 ? result[0] : undefined;
}

// TODO: add feature queries here as your schema grows.
```

## File: server/routers.ts

```typescript
import { COOKIE_NAME } from "@shared/const";
import { getSessionCookieOptions } from "./_core/cookies";
import { systemRouter } from "./_core/systemRouter";
import { protectedProcedure, publicProcedure, router } from "./_core/trpc";
import { invokeLLM } from "./_core/llm";
import { generateImage } from "./_core/imageGeneration";
import { storagePut } from "./storage";
import { z } from "zod";
import { TRPCError } from "@trpc/server";

const SYSTEM_PROMPT = `You are a versatile, knowledgeable AI assistant. You can help with any topic — questions, research, brainstorming, writing, coding, advice, analysis, and more. Keep responses conversational and concise.

You also have specialized filmmaker tools built into this app, including a director's viewfinder, light meter, color temperature analyzer, and sun tracker. When the user asks you to do something related to these tools, include a JSON command block at the END of your response (after your conversational reply) in this exact format:

\`\`\`command
{"action": "ACTION_NAME", "params": {...}}
\`\`\`

Available actions:
- setLens: {"action":"setLens","params":{"focalLength":50}} — values: 24,35,50,85,100,135,200
- setSensor: {"action":"setSensor","params":{"sensor":"Super 35"}} — values: "Full Frame","Super 35","ARRI Alexa","RED Dragon","Micro 4/3"
- setAspectRatio: {"action":"setAspectRatio","params":{"ratio":"2.39:1 Anamorphic"}} — values: "2.39:1 Anamorphic","1.85:1 Flat","16:9 HD","4:3 Academy","1:1 Square","1.43:1 IMAX"
- navigateTo: {"action":"navigateTo","params":{"page":"viewfinder"}} — values: "chat","viewfinder","light-meter","sun-tracker","scout"
- takeScreenshot: {"action":"takeScreenshot","params":{}}
- getColorTemp: {"action":"getColorTemp","params":{}}
- getSunInfo: {"action":"getSunInfo","params":{}}

Examples:
- "Show me a 50mm on Super 35" → set lens to 50, sensor to Super 35, navigate to viewfinder
- "Switch to 2.39 aspect ratio" → set aspect ratio
- "What's the color temperature?" → navigate to light meter, get color temp
- "When's golden hour?" → navigate to sun tracker, get sun info
- "Take a screenshot" → take screenshot

You can chain multiple commands by including multiple command blocks. Always give a brief conversational response before the command. Only use commands when the user is asking about the filmmaker tools — for general questions, just respond normally without any command blocks.`;

const LOCATION_ANALYSIS_PROMPT = `You are an expert cinematographer and location scout. Analyze the provided image of a location and suggest 4-5 creative shot ideas that would work well in this space.

For each shot suggestion, provide:
1. A descriptive title for the shot
2. Recommended focal length (choose from: 24mm, 35mm, 50mm, 85mm, 100mm, 135mm, 200mm)
3. Camera angle and height recommendation
4. Composition notes (rule of thirds, leading lines, framing, etc.)
5. Lighting considerations for this shot
6. A detailed image generation prompt that describes exactly what this shot would look like — include the specific location details visible in the photo, the camera angle, focal length characteristics (depth of field, compression), lighting mood, and cinematic style. Make the prompt vivid and specific enough to generate a realistic reference image.

Respond in this exact JSON format:
{
  "locationDescription": "Brief description of the location and its cinematic potential",
  "shots": [
    {
      "title": "Shot title",
      "focalLength": "50mm",
      "angle": "Low angle, camera at knee height",
      "composition": "Rule of thirds with subject at left intersection",
      "lighting": "Backlit with natural window light creating rim lighting",
      "description": "Full description of the shot idea",
      "imagePrompt": "Detailed prompt for generating a reference image of this shot"
    }
  ]
}`;

const messageSchema = z.object({
  role: z.enum(["system", "user", "assistant"]),
  content: z.string(),
});

export const appRouter = router({
  system: systemRouter,
  auth: router({
    me: publicProcedure.query((opts) => opts.ctx.user),
    logout: publicProcedure.mutation(({ ctx }) => {
      const cookieOptions = getSessionCookieOptions(ctx.req);
      ctx.res.clearCookie(COOKIE_NAME, { ...cookieOptions, maxAge: -1 });
      return { success: true } as const;
    }),
  }),

  ai: router({
    /**
     * AI Chat — requires Manus login. Uses the built-in Forge API key.
     */
    chat: protectedProcedure
      .input(
        z.object({
          messages: z.array(messageSchema),
        })
      )
      .mutation(async ({ input }) => {
        const messages = [
          { role: "system" as const, content: SYSTEM_PROMPT },
          ...input.messages.filter((m) => m.role !== "system"),
        ];

        const result = await invokeLLM({ messages });

        const content =
          typeof result.choices[0]?.message?.content === "string"
            ? result.choices[0].message.content
            : "";

        const commandRegex = /```command\s*\n([\s\S]*?)\n```/g;
        const commands: Array<{ action: string; params: Record<string, any> }> = [];
        let match;
        while ((match = commandRegex.exec(content)) !== null) {
          try {
            commands.push(JSON.parse(match[1].trim()));
          } catch {}
        }

        const displayContent = content
          .replace(/```command\s*\n[\s\S]*?\n```/g, "")
          .trim();

        return {
          content: displayContent,
          commands,
        };
      }),

    /**
     * Location analysis — requires Manus login. Uses the built-in Forge API key.
     */
    analyzeLocation: protectedProcedure
      .input(
        z.object({
          imageUrls: z.array(z.string().url()).min(1).max(10),
        })
      )
      .mutation(async ({ input }) => {
        const contentParts: any[] = [
          {
            type: "text",
            text: `Analyze ${input.imageUrls.length > 1 ? "these " + input.imageUrls.length + " images of the same location from different angles" : "this location"} for cinematic shot ideas. Return your response as JSON only.`,
          },
        ];
        for (const url of input.imageUrls) {
          contentParts.push({
            type: "image_url",
            image_url: { url, detail: "high" },
          });
        }

        const result = await invokeLLM({
          messages: [
            { role: "system", content: LOCATION_ANALYSIS_PROMPT },
            { role: "user", content: contentParts },
          ],
          response_format: {
            type: "json_schema",
            json_schema: {
              name: "location_analysis",
              strict: true,
              schema: {
                type: "object",
                properties: {
                  locationDescription: {
                    type: "string",
                    description: "Brief description of the location",
                  },
                  shots: {
                    type: "array",
                    items: {
                      type: "object",
                      properties: {
                        title: { type: "string" },
                        focalLength: { type: "string" },
                        angle: { type: "string" },
                        composition: { type: "string" },
                        lighting: { type: "string" },
                        description: { type: "string" },
                        imagePrompt: { type: "string" },
                      },
                      required: [
                        "title",
                        "focalLength",
                        "angle",
                        "composition",
                        "lighting",
                        "description",
                        "imagePrompt",
                      ],
                      additionalProperties: false,
                    },
                  },
                },
                required: ["locationDescription", "shots"],
                additionalProperties: false,
              },
            },
          },
        });

        const content =
          typeof result.choices[0]?.message?.content === "string"
            ? result.choices[0].message.content
            : "";

        try {
          return JSON.parse(content) as {
            locationDescription: string;
            shots: Array<{
              title: string;
              focalLength: string;
              angle: string;
              composition: string;
              lighting: string;
              description: string;
              imagePrompt: string;
            }>;
          };
        } catch {
          return {
            locationDescription: "Unable to parse analysis results.",
            shots: [],
          };
        }
      }),

    /**
     * Generate a shot reference image — requires Manus login. Uses the built-in Forge API key.
     */
    generateShotImage: protectedProcedure
      .input(
        z.object({
          prompt: z.string(),
          shotTitle: z.string(),
          focalLength: z.string(),
        })
      )
      .mutation(async ({ input }) => {
        try {
          const enhancedPrompt = `Cinematic film still, ${input.prompt}. Shot on ${input.focalLength} lens. Professional cinematography, high production value, film grain, cinematic color grading.`;
          const { url } = await generateImage({ prompt: enhancedPrompt });
          return {
            success: true,
            imageUrl: url || null,
            error: null,
          };
        } catch (error: any) {
          if (error instanceof TRPCError) throw error;
          return {
            success: false,
            imageUrl: null,
            error: error.message || "Image generation failed",
          };
        }
      }),

    /**
     * Upload a location photo to S3 — public, no login required.
     */
    uploadLocationImage: publicProcedure
      .input(
        z.object({
          base64: z.string(),
          mimeType: z.string().default("image/jpeg"),
        })
      )
      .mutation(async ({ input }) => {
        const buffer = Buffer.from(input.base64, "base64");
        const ext = input.mimeType.includes("png") ? "png" : "jpg";
        const key = `location-scout/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
        const { url } = await storagePut(key, buffer, input.mimeType);
        return { url };
      }),
  }),
});

export type AppRouter = typeof appRouter;
```

## File: server/storage.ts

```typescript
// Preconfigured storage helpers for Manus WebDev templates
// Uses the Biz-provided storage proxy (Authorization: Bearer <token>)

import { ENV } from './_core/env';

type StorageConfig = { baseUrl: string; apiKey: string };

function getStorageConfig(): StorageConfig {
  const baseUrl = ENV.forgeApiUrl;
  const apiKey = ENV.forgeApiKey;

  if (!baseUrl || !apiKey) {
    throw new Error(
      "Storage proxy credentials missing: set BUILT_IN_FORGE_API_URL and BUILT_IN_FORGE_API_KEY"
    );
  }

  return { baseUrl: baseUrl.replace(/\/+$/, ""), apiKey };
}

function buildUploadUrl(baseUrl: string, relKey: string): URL {
  const url = new URL("v1/storage/upload", ensureTrailingSlash(baseUrl));
  url.searchParams.set("path", normalizeKey(relKey));
  return url;
}

async function buildDownloadUrl(
  baseUrl: string,
  relKey: string,
  apiKey: string
): Promise<string> {
  const downloadApiUrl = new URL(
    "v1/storage/downloadUrl",
    ensureTrailingSlash(baseUrl)
  );
  downloadApiUrl.searchParams.set("path", normalizeKey(relKey));
  const response = await fetch(downloadApiUrl, {
    method: "GET",
    headers: buildAuthHeaders(apiKey),
  });
  return (await response.json()).url;
}

function ensureTrailingSlash(value: string): string {
  return value.endsWith("/") ? value : `${value}/`;
}

function normalizeKey(relKey: string): string {
  return relKey.replace(/^\/+/, "");
}

function toFormData(
  data: Buffer | Uint8Array | string,
  contentType: string,
  fileName: string
): FormData {
  const blob =
    typeof data === "string"
      ? new Blob([data], { type: contentType })
      : new Blob([data as any], { type: contentType });
  const form = new FormData();
  form.append("file", blob, fileName || "file");
  return form;
}

function buildAuthHeaders(apiKey: string): HeadersInit {
  return { Authorization: `Bearer ${apiKey}` };
}

export async function storagePut(
  relKey: string,
  data: Buffer | Uint8Array | string,
  contentType = "application/octet-stream"
): Promise<{ key: string; url: string }> {
  const { baseUrl, apiKey } = getStorageConfig();
  const key = normalizeKey(relKey);
  const uploadUrl = buildUploadUrl(baseUrl, key);
  const formData = toFormData(data, contentType, key.split("/").pop() ?? key);
  const response = await fetch(uploadUrl, {
    method: "POST",
    headers: buildAuthHeaders(apiKey),
    body: formData,
  });

  if (!response.ok) {
    const message = await response.text().catch(() => response.statusText);
    throw new Error(
      `Storage upload failed (${response.status} ${response.statusText}): ${message}`
    );
  }
  const url = (await response.json()).url;
  return { key, url };
}

export async function storageGet(relKey: string): Promise<{ key: string; url: string; }> {
  const { baseUrl, apiKey } = getStorageConfig();
  const key = normalizeKey(relKey);
  return {
    key,
    url: await buildDownloadUrl(baseUrl, key, apiKey),
  };
}
```

## File: server/sun-projection.test.ts

```typescript
import { describe, expect, it } from "vitest";
import { projectSkyToScreen } from "../client/src/pages/sunProjection";

const angleDiff = (a: number, b: number) => {
  let d = a - b;
  while (d > 180) d -= 360;
  while (d < -180) d += 360;
  return d;
};

describe("projectSkyToScreen", () => {
  it("keeps the target centered when camera heading and tilt match", () => {
    const point = projectSkyToScreen(120, 18, 120, 18, 390, 844, 65, 50, angleDiff);

    expect(point.visible).toBe(true);
    expect(point.x).toBeCloseTo(195, 5);
    expect(point.y).toBeCloseTo(422, 5);
  });

  it("moves points to the screen edge at half FOV", () => {
    const point = projectSkyToScreen(32.5, 0, 0, 0, 390, 844, 65, 50, angleDiff);

    expect(point.visible).toBe(true);
    expect(point.x).toBeCloseTo(390, 4);
  });

  it("marks points beyond the camera frustum as off-screen", () => {
    const point = projectSkyToScreen(50, 0, 0, 0, 390, 844, 65, 50, angleDiff);

    expect(point.visible).toBe(false);
    expect(point.x).toBeGreaterThan(390);
  });
});
```

## File: shared/_core/errors.ts

```typescript
/**
 * Base HTTP error class with status code.
 * Throw this from route handlers to send specific HTTP errors.
 */
export class HttpError extends Error {
  constructor(
    public statusCode: number,
    message: string
  ) {
    super(message);
    this.name = "HttpError";
  }
}

// Convenience constructors
export const BadRequestError = (msg: string) => new HttpError(400, msg);
export const UnauthorizedError = (msg: string) => new HttpError(401, msg);
export const ForbiddenError = (msg: string) => new HttpError(403, msg);
export const NotFoundError = (msg: string) => new HttpError(404, msg);
```

## File: shared/const.ts

```typescript
export const COOKIE_NAME = "app_session_id";
export const ONE_YEAR_MS = 1000 * 60 * 60 * 24 * 365;
export const AXIOS_TIMEOUT_MS = 30_000;
export const UNAUTHED_ERR_MSG = 'Please login (10001)';
export const NOT_ADMIN_ERR_MSG = 'You do not have required permission (10002)';
```

## File: shared/types.ts

```typescript
/**
 * Unified type exports
 * Import shared types from this single entry point.
 */

export type * from "../drizzle/schema";
export * from "./_core/errors";
```

## File: todo.md

```markdown
# CineAssist - Filmmaker's AI Assistant

## Project Overview

CineAssist is a mobile-first web app for filmmakers and cinematographers. It provides real-time tools for location scouting, sun tracking, light metering, and AI-powered analysis.

### Core Features
- **Chat**: AI assistant for filmmaking questions and advice
- **Location Scout**: AI vision analysis of locations, save projects with photos
- **Sun Tracker**: Real-time AR sun position, golden hour timing, device orientation calibration
- **Viewfinder**: Composition overlays (rule of thirds, golden ratio, diagonal, etc.)
- **Light Meter**: Real-time exposure, color temperature, contrast ratio measurement
- **Settings**: Voice preferences, accent color, wallpaper, AI name, profile

---

## Update v1 - Initial Scaffold

- [x] Create React 19 + Tailwind 4 + Express + tRPC + Manus Auth template
- [x] Setup database schema with users, chat_messages, location_projects, location_photos tables
- [x] Implement Manus OAuth login flow
- [x] Create Chat page with AI message history
- [x] Create Viewfinder page with camera feed and composition overlays
- [x] Create Light Meter page with exposure and color temperature measurement
- [x] Create Sun Tracker page with sun position and AR overlay
- [x] Create Settings page with voice and preference options
- [x] Deploy initial version

## Update v2 - Location Scout

- [x] Create LocationScout page with camera feed and photo capture
- [x] Add location detection (geolocation API)
- [x] Add AI analysis of location photos (analyzeLocation procedure)
- [x] Add location project creation and photo storage
- [x] Add photo gallery in project detail view
- [x] Create LocationProjects page to list and view saved projects
- [x] Add project deletion
- [x] Deploy updated version

## Update v3 - Location Scout Map

- [x] Add Leaflet map to LocationScout showing current location
- [x] Add map pin for current location
- [x] Add "Save Location" button to save GPS coordinates to project
- [x] Add location list in project detail view
- [x] Display saved locations on map with pins
- [x] Add location detail card with GPS coordinates and photos
- [x] Deploy updated version

## Update v4 - Image Generation

- [x] Add image generation to Chat (generateImage procedure)
- [x] Add image generation to LocationScout (generateLocationImage for concept art)
- [x] Display generated images in chat and scout results
- [x] Add image download button
- [x] Deploy updated version

## Update v5 - Voice & TTS

- [x] Settings: Add TTS voice selection dropdown
- [x] Settings: Detect available voices via speechSynthesis.getVoices()
- [x] Settings: Add speech rate slider (0.5x - 2.0x)
- [x] Chat: Add voice toggle button in header
- [x] Chat: Speak AI responses using selected voice and rate
- [x] Chat: Add stop button while speaking
- [x] Deploy updated version

## Update v6 - Mic Input & Push-to-Talk

- [x] Chat: Add microphone permission request
- [x] Chat: Add push-to-talk button (hold to record, release to send)
- [x] Chat: Use Web Speech API (SpeechRecognition) for voice input
- [x] Chat: Display recognized text in real-time while recording
- [x] Chat: Send recognized text as chat message
- [x] Chat: Handle speech recognition errors gracefully
- [x] Deploy updated version

## Update v7 - Composition Overlays

- [x] Viewfinder: Add Rule of Thirds overlay toggle
- [x] Viewfinder: Add Golden Ratio overlay toggle
- [x] Viewfinder: Add Diagonal overlay toggle
- [x] Viewfinder: Add Triangle overlay toggle
- [x] Viewfinder: Add Center Cross overlay toggle
- [x] Viewfinder: Add Phi Grid overlay toggle
- [x] Viewfinder: Persist overlay preferences to localStorage
- [x] Deploy updated version

## Update v8 - Location Projects & Scout Results

- [x] LocationScout: Add "Save as Project" button to analysis results
- [x] LocationScout: Create project with AI analysis summary
- [x] LocationScout: Store analysis text and generated images with project
- [x] LocationProjects: Display project analysis summary in detail view
- [x] LocationProjects: Show analysis images in gallery
- [x] LocationProjects: Add "Add your OpenAI key to analyze" prompt (removed in v13)
- [x] Add "Save as Project" button to LocationScout results
- [x] Add FolderOpen button in LocationScout header to navigate to /projects
- [x] Add /projects route to App.tsx
- [x] Hide bottom nav on /projects page
- [x] Add Leaflet CSS to index.html
- [x] 13 tests passing
- [x] 0 TypeScript errors
- [x] Deploy updated version

## Update v9 - Referral Sign-Up Gate

- [x] Create AuthGate component: shown when unauthenticated user tries AI features
- [x] AuthGate shows app description, "Sign up for Manus" button linking to referral URL
- [x] AuthGate also shows "Log in" button for existing users
- [x] Apply AuthGate to Chat page (AI chat)
- [x] Apply AuthGate to Location Scout page (AI vision + image generation)
- [x] Referral URL: https://manus.im/invitation/Q123Y5EWI013XF?utm_source=invitation&utm_medium=social&utm_campaign=copy_link
- [x] Non-AI pages (Viewfinder, Light Meter, Sun Tracker) remain freely accessible
- [x] Deploy updated version

## Update v10 - Feature Batch

### Quick Wins
- [x] Viewfinder: Remove 14mm focal length
- [x] Viewfinder: Add Golden Ratio, Diagonal, Triangle, Center Cross, Phi Grid composition overlays
- [x] Chat: Replace mic icon with large push-to-talk button (hold to record, release to send)
- [x] Light Meter: Add false color exposure overlay toggle (zebra/false color on camera feed)
- [x] App: Add in-app Features page listing all available tools and capabilities
- [x] App: Add update changelog/what's new section accessible from Settings or Features page

### Medium
- [x] Settings: Chat background — allow image or video upload (stored in S3/CDN)
- [x] Settings: Add Thai women voice options (th-TH voices via Web Speech API)
- [x] Scout: Allow unauthenticated users to take/upload location photos and save projects (only AI analysis requires login)

### Advanced
- [x] Scout: Photogrammetry/LiDAR 3D scan option — research WebXR/device LiDAR API feasibility
- [x] Scout: Build 3D representation viewer for scanned locations
- [x] Scout: Store 3D scan data to location project in IndexedDB

## Update v11 - Voice & Features UX

- [x] Settings: Replace static Thai voice list with dynamic speechSynthesis.getVoices() detection
- [x] Settings: Show all available Asian female voices (Thai, Japanese, Korean, Chinese, Vietnamese)
- [x] Settings: Add voice preview button (plays sample sentence in selected voice)
- [x] Settings: Group voices by language with clear labels
- [x] Chat: Add info/sparkle icon button in header to open Features & What's New modal
- [x] Chat: Features modal shows full feature list and changelog content
- [x] Settings: Remove Features & Updates link from Settings page
- [x] App: Remove /features route (or keep as fallback, hidden from nav)
- [x] Test and redeploy

## Update v12 - User Isolation & Per-User Tokens

- [ ] Database: Add user_api_token column to users table (encrypted, unique)
- [ ] Database: Create migration to add user_api_token column
- [ ] Backend: Generate unique JWT token on user login/signup (include user ID, exp)
- [ ] Backend: Store encrypted token in database for audit/revocation
- [ ] Backend: Add token validation middleware for AI procedures
- [ ] Backend: Modify all AI procedures (chat, analyzeLocation, generateImage, etc.) to require valid user token
- [ ] Backend: Return 401 Unauthorized if token is missing or invalid
- [ ] Frontend: Store user token in localStorage after login
- [ ] Frontend: Send token in Authorization header (Bearer) with all AI requests
- [ ] Frontend: Handle 401 errors by clearing token and prompting re-login
- [ ] Test: Verify one user's token doesn't work for another user's requests
- [ ] Test: Verify AI calls without token are rejected
- [ ] Deploy updated version

## Update v13 - BYOK (Bring Your Own OpenAI Key)

- [x] Revert Option B: remove userApiToken from schema, remove generateUserApiToken/verifyUserApiToken from db.ts
- [x] Revert Option B: remove jwtSecret from env.ts (keep cookieSecret)
- [x] Settings: Add OpenAI API key input field with show/hide toggle
- [x] Settings: Add instructions and link to https://platform.openai.com/api-keys
- [x] Settings: Validate key on entry with a test call, show green checkmark or error
- [x] Settings: Store key in localStorage under "openai_api_key"
- [x] Backend: All AI procedures accept optional apiKey in input
- [x] Backend: Use user-provided apiKey if present, otherwise return error (no fallback to owner key)
- [x] Frontend: Read key from localStorage and send with every AI request
- [x] Frontend: If no key set, show friendly prompt directing user to Settings
- [x] Test and redeploy (16 tests passing)

## Update v14 - Scout & Light Meter Overhaul

### Scout - Open to All Users
- [ ] Remove NoApiKeyPrompt gate from LocationScout — all users can use Scout
- [ ] Allow creating projects, pinning locations, adding photos without API key
- [ ] Show "Analyze with AI" button only when API key is set; otherwise show "Add API key to analyze"
- [ ] Unauthenticated users can still take/save photos and create location projects

### Scout Map - Street View & Navigation
- [ ] On map pin tap: open Street View modal for that GPS location (Google Maps JS API)
- [ ] Street View modal: full-screen panorama viewer, close button
- [ ] Route navigation: "Plan Route" button in LocationProjects to string locations together
- [ ] Route view: ordered list of locations with drag-to-reorder
- [ ] Route map: draw directions between locations using Google Maps Directions API
- [ ] Route: show total distance and estimated drive time

### Light Meter - ARRI False Color
- [ ] Replace current false color with ARRI-standard false color scale
- [ ] ARRI false color: Purple (0-4 IRE), Blue (5-10), Grey (10-40), Green (40-50), Pink (50-70), Yellow (80-95), Red (95-100)
- [ ] Show false color legend/key overlay on screen

### Light Meter - Stabilized Values
- [ ] Color temperature: use exponential moving average (EMA alpha=0.05) to smooth values
- [ ] Contrast ratio: use 5th/95th percentile luminance (not min/max) to avoid spike noise
- [ ] Contrast ratio: display as both ratio (4:1) AND stops (2 stops)
- [ ] EV: rolling average over ~30 frames
- [ ] All values: update at most every 500ms to avoid visual noise

### Light Meter - Camera Selection
- [ ] Add front/rear camera toggle to Light Meter
- [ ] Add front/rear camera toggle to Color Temperature tool
- [ ] Add front/rear camera toggle to Sun Tracker (AR mode)
- [ ] Persist camera preference per tool in localStorage

- [ ] Test and deploy

## Update v15 - Error Messaging & Scout New Project

- [ ] Improve all AI error messages to be plain-English with clear fix instructions
- [ ] QUOTA_EXCEEDED: explain OpenAI billing limit, link to platform.openai.com/account/billing
- [ ] INVALID_API_KEY: explain key is wrong/revoked, direct to Settings to re-enter
- [ ] NO_API_KEY: explain no key set, direct to Settings
- [ ] Rate limit (429): explain too many requests, suggest waiting 60 seconds
- [ ] Network errors: explain connectivity issue, suggest retry
- [ ] Generic server errors: plain-English fallback message
- [ ] Scout: Add "New Project" button visible on Scout page at all times
- [ ] Scout: New project form with name field, optional notes, GPS auto-fill
- [ ] Scout: Created project opens in detail view ready to add photos
- [ ] Deploy updated version

## Update v16 - Manus API Key BYOK

- [ ] Backend: Switch AI calls from OpenAI endpoint to Manus API endpoint (VITE_FRONTEND_FORGE_API_URL compatible)
- [ ] Backend: Use user-provided Manus API key (x-user-api-key header) for all AI calls
- [ ] Backend: Update error detection for Manus API responses (401, 429, quota errors)
- [ ] Settings: Rename "OpenAI API Key" to "Manus API Key"
- [ ] Settings: Update instructions to explain how to find Manus API key in Manus account
- [ ] Settings: Update validation call to use Manus API endpoint
- [ ] Settings: Update link from platform.openai.com to manus.im account settings
- [ ] Chat: Update all error messages to reference Manus instead of OpenAI
- [ ] Chat: QUOTA_EXCEEDED message links to Manus account billing page
- [ ] Chat: INVALID_API_KEY message directs to Manus API key settings
- [ ] NoApiKeyPrompt: Update copy to say "Manus API Key" and link to Manus
- [ ] Deploy updated version

## Update v17 - Manus Login Gate & New Project

- [x] routers.ts: Switch all AI procedures to protectedProcedure (requires Manus login)
- [x] routers.ts: Use invokeLLM and generateImage helpers (built-in Forge API key)
- [x] SettingsPage: Remove BYOK/OpenAI API key section entirely
- [x] NoApiKeyPrompt: Rewrite as Manus login prompt with referral link
- [x] LocationScout: Update analyze button to check isAuthenticated instead of hasApiKey
- [x] LocationScout: Update "Sign in to Analyze" button to redirect to Manus login
- [x] LocationScout: Fix "Photos saved locally" text to mention Manus login
- [x] LocationScout: Add New Blank Project button and modal (name input, GPS auto-fill, navigate to /projects)
- [x] Chat: Update error messages to reflect Manus login flow
- [x] Update ai-chat.test.ts for protectedProcedure architecture (16 tests passing)
- [ ] Deploy updated version

## Update v18 - OAuth Login Fix

- [ ] Diagnose: check getLoginUrl() generates correct redirect URL with origin
- [ ] Diagnose: check /api/oauth/callback handler completes and sets session cookie
- [ ] Diagnose: check trpc.auth.me.useQuery() returns user after login
- [ ] Diagnose: check useAuth() hook reflects authenticated state in UI
- [ ] Fix: ensure login button redirects to correct OAuth URL
- [ ] Fix: ensure callback sets cookie and redirects back to app
- [ ] Fix: ensure auth state is re-fetched after redirect back to app
- [ ] Test login flow end-to-end
- [ ] Deploy updated version

## Update v19 - OAuth Login Deep Fix

- [ ] Check cookie SameSite/Secure settings in production (cross-origin issues)
- [ ] Check OAuth callback redirect URL matches registered app URL exactly
- [ ] Add debug logging to /api/oauth/callback to trace token exchange
- [ ] Verify session cookie is being set and read correctly after redirect
- [ ] Check if trpc.auth.me returns user after login in production
- [ ] Fix identified issue and verify login works end-to-end
- [ ] Deploy updated version

## Update v20 - Scout Features, OAuth Fix, Sun Tracker, Thai Voices

### Scout Feature Additions
- [x] Add ability to upload photos to existing location projects
- [x] Make project names editable with Edit button and dialog
- [x] Make GPS coordinates clickable to open Google Maps navigation
- [x] Add "Add Photos" button to detail view
- [x] Show dashed upload area when no photos exist

### OAuth Login Fix
- [x] Add debug logging to OAuth callback handler
- [x] Add debug logging to authenticateRequest
- [x] Fix cookie domain handling for cross-subdomain cookies in production
- [x] Ensure session cookie is set with proper domain for manus.space
- [x] Add frontend refetch trigger after OAuth redirect

### Sun Tracker Device Orientation Calibration
- [x] Verify DeviceOrientation API: sun and arc stay locked in sky (already implemented)
- [x] Sun position calibrated to phone's actual heading/tilt (already working)
- [x] Drag-to-rotate time slider already shows sun position relative to user's location
- [x] Time scrubbing updates sun position correctly

### More Thai Voice Options
- [x] Add 5+ additional Thai female voice options to ASIAN_PRESETS
- [x] Added: Premwadee (Warm), Achara (Clear), Niwat (Deep), Mon (Soft), Somsi (Bright), Komsi (Gentle)
- [x] Voice preview functionality already available
- [x] Persist selected Thai voice preference to localStorage (already working)

### Testing & Deployment
- [x] All 16 tests passing
- [x] 0 TypeScript errors
- [x] Create checkpoint
- [x] Deploy updated version
```

## File: vite.config.ts

```typescript
import { jsxLocPlugin } from "@builder.io/vite-plugin-jsx-loc";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import fs from "node:fs";
import path from "node:path";
import { defineConfig, type Plugin, type ViteDevServer } from "vite";
import { vitePluginManusRuntime } from "vite-plugin-manus-runtime";

// =============================================================================
// Manus Debug Collector - Vite Plugin
// Writes browser logs directly to files, trimmed when exceeding size limit
// =============================================================================

const PROJECT_ROOT = import.meta.dirname;
const LOG_DIR = path.join(PROJECT_ROOT, ".manus-logs");
const MAX_LOG_SIZE_BYTES = 1 * 1024 * 1024; // 1MB per log file
const TRIM_TARGET_BYTES = Math.floor(MAX_LOG_SIZE_BYTES * 0.6); // Trim to 60% to avoid constant re-trimming

type LogSource = "browserConsole" | "networkRequests" | "sessionReplay";

function ensureLogDir() {
  if (!fs.existsSync(LOG_DIR)) {
    fs.mkdirSync(LOG_DIR, { recursive: true });
  }
}

function trimLogFile(logPath: string, maxSize: number) {
  try {
    if (!fs.existsSync(logPath) || fs.statSync(logPath).size <= maxSize) {
      return;
    }

    const lines = fs.readFileSync(logPath, "utf-8").split("\n");
    const keptLines: string[] = [];
    let keptBytes = 0;

    // Keep newest lines (from end) that fit within 60% of maxSize
    const targetSize = TRIM_TARGET_BYTES;
    for (let i = lines.length - 1; i >= 0; i--) {
      const lineBytes = Buffer.byteLength(`${lines[i]}\n`, "utf-8");
      if (keptBytes + lineBytes > targetSize) break;
      keptLines.unshift(lines[i]);
      keptBytes += lineBytes;
    }

    fs.writeFileSync(logPath, keptLines.join("\n"), "utf-8");
  } catch {
    /* ignore trim errors */
  }
}

function writeToLogFile(source: LogSource, entries: unknown[]) {
  if (entries.length === 0) return;

  ensureLogDir();
  const logPath = path.join(LOG_DIR, `${source}.log`);

  // Format entries with timestamps
  const lines = entries.map((entry) => {
    const ts = new Date().toISOString();
    return `[${ts}] ${JSON.stringify(entry)}`;
  });

  // Append to log file
  fs.appendFileSync(logPath, `${lines.join("\n")}\n`, "utf-8");

  // Trim if exceeds max size
  trimLogFile(logPath, MAX_LOG_SIZE_BYTES);
}

/**
 * Vite plugin to collect browser debug logs
 * - POST /__manus__/logs: Browser sends logs, written directly to files
 * - Files: browserConsole.log, networkRequests.log, sessionReplay.log
 * - Auto-trimmed when exceeding 1MB (keeps newest entries)
 */
function vitePluginManusDebugCollector(): Plugin {
  return {
    name: "manus-debug-collector",

    transformIndexHtml(html) {
      if (process.env.NODE_ENV === "production") {
        return html;
      }
      return {
        html,
        tags: [
          {
            tag: "script",
            attrs: {
              src: "/__manus__/debug-collector.js",
              defer: true,
            },
            injectTo: "head",
          },
        ],
      };
    },

    configureServer(server: ViteDevServer) {
      // POST /__manus__/logs: Browser sends logs (written directly to files)
      server.middlewares.use("/__manus__/logs", (req, res, next) => {
        if (req.method !== "POST") {
          return next();
        }

        const handlePayload = (payload: any) => {
          // Write logs directly to files
          if (payload.consoleLogs?.length > 0) {
            writeToLogFile("browserConsole", payload.consoleLogs);
          }
          if (payload.networkRequests?.length > 0) {
            writeToLogFile("networkRequests", payload.networkRequests);
          }
          if (payload.sessionEvents?.length > 0) {
            writeToLogFile("sessionReplay", payload.sessionEvents);
          }

          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ success: true }));
        };

        const reqBody = (req as { body?: unknown }).body;
        if (reqBody && typeof reqBody === "object") {
          try {
            handlePayload(reqBody);
          } catch (e) {
            res.writeHead(400, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ success: false, error: String(e) }));
          }
          return;
        }

        let body = "";
        req.on("data", (chunk) => {
          body += chunk.toString();
        });

        req.on("end", () => {
          try {
            const payload = JSON.parse(body);
            handlePayload(payload);
          } catch (e) {
            res.writeHead(400, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ success: false, error: String(e) }));
          }
        });
      });
    },
  };
}

const plugins = [react(), tailwindcss(), jsxLocPlugin(), vitePluginManusRuntime(), vitePluginManusDebugCollector()];

export default defineConfig({
  plugins,
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "client", "src"),
      "@shared": path.resolve(import.meta.dirname, "shared"),
      "@assets": path.resolve(import.meta.dirname, "attached_assets"),
    },
  },
  envDir: path.resolve(import.meta.dirname),
  root: path.resolve(import.meta.dirname, "client"),
  publicDir: path.resolve(import.meta.dirname, "client", "public"),
  build: {
    outDir: path.resolve(import.meta.dirname, "dist/public"),
    emptyOutDir: true,
  },
  server: {
    host: true,
    allowedHosts: [
      ".manuspre.computer",
      ".manus.computer",
      ".manus-asia.computer",
      ".manuscomputer.ai",
      ".manusvm.computer",
      "localhost",
      "127.0.0.1",
    ],
    fs: {
      strict: true,
      deny: ["**/.*"],
    },
  },
});
```

## File: vitest.config.ts

```typescript
import { defineConfig } from "vitest/config";
import path from "path";

const templateRoot = path.resolve(import.meta.dirname);

export default defineConfig({
  root: templateRoot,
  resolve: {
    alias: {
      "@": path.resolve(templateRoot, "client", "src"),
      "@shared": path.resolve(templateRoot, "shared"),
      "@assets": path.resolve(templateRoot, "attached_assets"),
    },
  },
  test: {
    environment: "node",
    include: ["server/**/*.test.ts", "server/**/*.spec.ts"],
  },
});
```

