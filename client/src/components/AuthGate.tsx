typescript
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