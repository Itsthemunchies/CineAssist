typescript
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