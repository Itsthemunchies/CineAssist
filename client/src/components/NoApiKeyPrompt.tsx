typescript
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