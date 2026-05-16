typescript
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