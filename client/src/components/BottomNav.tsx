typescript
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