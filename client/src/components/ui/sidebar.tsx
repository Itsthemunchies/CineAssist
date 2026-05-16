import * as React from "react";
import { PanelLeft } from "lucide-react";
import { cn } from "@/lib/utils";

type SidebarState = "expanded" | "collapsed";

type SidebarContextValue = {
  state: SidebarState;
  toggleSidebar: () => void;
};

const SidebarContext = React.createContext<SidebarContextValue | null>(null);

export function useSidebar() {
  const ctx = React.useContext(SidebarContext);
  if (!ctx) throw new Error("useSidebar must be used within SidebarProvider");
  return ctx;
}

export function SidebarProvider({ children, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  const [state, setState] = React.useState<SidebarState>("expanded");
  const toggleSidebar = React.useCallback(() => {
    setState((prev) => (prev === "expanded" ? "collapsed" : "expanded"));
  }, []);

  return (
    <SidebarContext.Provider value={{ state, toggleSidebar }}>
      <div {...props}>{children}</div>
    </SidebarContext.Provider>
  );
}

type SidebarProps = React.HTMLAttributes<HTMLDivElement> & {
  collapsible?: "icon";
  disableTransition?: boolean;
};

export function Sidebar({ className, disableTransition, ...props }: SidebarProps) {
  const { state } = useSidebar();
  const collapsed = state === "collapsed";

  return (
    <aside
      data-collapsible={collapsed ? "icon" : "none"}
      className={cn(
        "group flex h-screen flex-col border-r bg-card text-card-foreground",
        disableTransition ? "" : "transition-[width] duration-200",
        collapsed ? "w-16" : "w-[var(--sidebar-width,280px)]",
        className
      )}
      {...props}
    />
  );
}

export function SidebarHeader({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("flex items-center border-b px-2", className)} {...props} />;
}

export function SidebarContent({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("flex-1 overflow-auto", className)} {...props} />;
}

export function SidebarFooter({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("border-t", className)} {...props} />;
}

export function SidebarInset({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("flex min-h-screen flex-1 flex-col", className)} {...props} />;
}

export function SidebarMenu({ className, ...props }: React.HTMLAttributes<HTMLUListElement>) {
  return <ul className={cn("space-y-1", className)} {...props} />;
}

export function SidebarMenuItem({ className, ...props }: React.HTMLAttributes<HTMLLIElement>) {
  return <li className={cn(className)} {...props} />;
}

type SidebarMenuButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  isActive?: boolean;
  tooltip?: string;
};

export function SidebarMenuButton({ className, isActive, tooltip, children, ...props }: SidebarMenuButtonProps) {
  const { state } = useSidebar();
  const collapsed = state === "collapsed";

  return (
    <button
      className={cn(
        "group/menu flex w-full items-center gap-2 rounded-md px-2 text-sm hover:bg-accent",
        isActive ? "bg-accent text-accent-foreground" : "text-muted-foreground",
        collapsed ? "justify-center" : "justify-start",
        className
      )}
      title={collapsed ? tooltip : undefined}
      {...props}
    >
      {children}
    </button>
  );
}

export function SidebarTrigger({ className, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  const { toggleSidebar } = useSidebar();
  return (
    <button
      type="button"
      onClick={toggleSidebar}
      className={cn("inline-flex items-center justify-center", className)}
      {...props}
    >
      <PanelLeft className="h-4 w-4" />
    </button>
  );
}
