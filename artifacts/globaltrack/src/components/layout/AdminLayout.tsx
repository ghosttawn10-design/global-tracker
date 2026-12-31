import { ReactNode, useEffect, useMemo, useState } from "react";
import { Link, useLocation } from "wouter";
import { Globe2, LayoutDashboard, Truck, BarChart3, MessageSquare, MessageCircle, Star, Settings, LogOut, Sun, Moon, Sparkles } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { useAdminLogout } from "@workspace/api-client-react";
import { adminFetch } from "@/lib/admin-api";

const navItems = [
  { href: "/admin", icon: LayoutDashboard, label: "Dashboard" },
  { href: "/admin/shipments", icon: Truck, label: "Shipments" },
  { href: "/admin/chat", icon: MessageCircle, label: "Chat" },
  { href: "/admin/analytics", icon: BarChart3, label: "Analytics" },
  { href: "/admin/contacts", icon: MessageSquare, label: "Contacts" },
  { href: "/admin/testimonials", icon: Star, label: "Testimonials" },
  { href: "/admin/settings", icon: Settings, label: "Settings" },
];

function isActive(current: string, target: string) {
  if (target === "/admin") return current === "/admin";
  return current.startsWith(target);
}

export function AdminLayout({ children }: { children: ReactNode }) {
  const [location] = useLocation();
  const { logout } = useAuth();
  const [themeMode, setThemeModeState] = useState<"dark" | "light" | "smart">("smart");
  const [chatUnread, setChatUnread] = useState(0);
  const { mutate: doLogout } = useAdminLogout({
    mutation: { onSuccess: () => logout() },
  });

  useEffect(() => {
    let active = true;
    const loadUnread = async () => {
      try {
        const res = await adminFetch("/chat/admin/unread-count");
        if (!res.ok || !active) return;
        const data = (await res.json()) as { unreadCount?: number };
        if (active) setChatUnread(Number(data.unreadCount ?? 0));
      } catch {
        // ignore
      }
    };
    loadUnread();
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible") loadUnread();
    }, 10000);
    window.addEventListener("gt-chat-unread-updated", loadUnread);
    return () => {
      active = false;
      window.clearInterval(id);
      window.removeEventListener("gt-chat-unread-updated", loadUnread);
    };
  }, []);

  useEffect(() => {
    const read = () => {
      try {
        const raw = localStorage.getItem("gt_theme_mode");
        if (raw === "dark" || raw === "light" || raw === "smart") setThemeModeState(raw);
        else setThemeModeState("smart");
      } catch {
        setThemeModeState("smart");
      }
    };
    read();
    window.addEventListener("gt-theme-mode", read);
    return () => window.removeEventListener("gt-theme-mode", read);
  }, []);

  const ThemeIcon = useMemo(() => {
    if (themeMode === "dark") return Moon;
    if (themeMode === "light") return Sun;
    return Sparkles;
  }, [themeMode]);

  const themeLabel = useMemo(() => {
    if (themeMode === "dark") return "Dark";
    if (themeMode === "light") return "Light";
    return "Smart";
  }, [themeMode]);

  const cycleTheme = () => {
    const next = themeMode === "dark" ? "light" : themeMode === "light" ? "smart" : "dark";
    setThemeModeState(next);
    const setter = (window as any).setThemeMode as ((m: string) => void) | undefined;
    if (typeof setter === "function") setter(next);
    else {
      try { localStorage.setItem("gt_theme_mode", next); } catch { /* ignore */ }
      window.dispatchEvent(new Event("gt-theme-mode"));
    }
  };

  return (
    <div className="flex min-h-screen bg-background">
      {/* Desktop Sidebar */}
      <aside className="w-60 border-r border-border bg-card/50 flex-col hidden md:flex shrink-0">
        <div className="p-5 border-b border-border/50">
          <Link href="/" className="flex items-center gap-2.5 group">
            <div className="w-8 h-8 rounded-lg bg-primary flex items-center justify-center shrink-0">
              <Globe2 className="h-4 w-4 text-white" />
            </div>
            <div>
              <div className="font-bold text-sm leading-tight">GlobalTrack</div>
              <div className="text-[10px] text-muted-foreground font-medium uppercase tracking-wider">Admin</div>
            </div>
          </Link>
        </div>

        <nav className="flex-1 p-3 space-y-0.5">
          {navItems.map((item) => {
            const active = isActive(location, item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-all duration-150 ${
                  active
                    ? "bg-primary text-white shadow-sm"
                    : "text-muted-foreground hover:text-foreground hover:bg-muted/70"
                }`}
              >
                <item.icon className={`h-4 w-4 shrink-0 ${active ? "text-white" : ""}`} />
                <span className="flex-1">{item.label}</span>
                {item.href === "/admin/chat" && chatUnread > 0 && (
                  <span
                    className={`min-w-[20px] h-5 px-1.5 rounded-full text-[10px] font-bold flex items-center justify-center ${
                      active ? "bg-white text-primary" : "bg-red-500 text-white"
                    }`}
                  >
                    {chatUnread > 99 ? "99+" : chatUnread}
                  </span>
                )}
              </Link>
            );
          })}
        </nav>

        <div className="p-3 border-t border-border/50">
          <button
            onClick={() => doLogout()}
            className="flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium text-muted-foreground hover:text-destructive hover:bg-destructive/8 w-full transition-all duration-150"
          >
            <LogOut className="h-4 w-4 shrink-0" />
            Sign Out
          </button>
        </div>
      </aside>

      {/* Mobile */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Desktop Top Bar */}
        <header className="hidden md:flex border-b border-border bg-card/80 backdrop-blur-xl px-5 h-14 items-center justify-end sticky top-0 z-40">
          <button
            type="button"
            onClick={cycleTheme}
            className="flex items-center gap-2 text-xs text-muted-foreground hover:text-foreground transition-colors"
            aria-label={`Theme: ${themeLabel}. Click to change.`}
            title={`Theme: ${themeLabel}`}
          >
            <ThemeIcon className="h-4 w-4" />
            <span className="hidden lg:inline">{themeLabel}</span>
          </button>
        </header>

        {/* Mobile Top Bar */}
        <header className="md:hidden border-b border-border bg-card/80 backdrop-blur-xl px-4 h-14 flex items-center justify-between sticky top-0 z-40">
          <Link href="/" className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-lg bg-primary flex items-center justify-center">
              <Globe2 className="h-3.5 w-3.5 text-white" />
            </div>
            <span className="font-bold text-sm">GT Admin</span>
          </Link>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={cycleTheme}
              className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground transition-colors"
              aria-label={`Theme: ${themeLabel}. Tap to change.`}
              title={`Theme: ${themeLabel}`}
            >
              <ThemeIcon className="h-4 w-4" />
              <span className="hidden sm:inline">{themeLabel}</span>
            </button>
            <button
              onClick={() => doLogout()}
              className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-destructive transition-colors"
            >
              <LogOut className="h-4 w-4" />
              <span className="hidden sm:inline">Sign Out</span>
            </button>
          </div>
        </header>

        <main className="flex-1 overflow-auto pb-20 md:pb-0">{children}</main>

        {/* Mobile Bottom Nav */}
        <nav className="md:hidden fixed bottom-0 left-0 right-0 z-50 bg-card/95 backdrop-blur-xl border-t border-border/60">
          <div className="grid grid-cols-7 h-16">
            {navItems.map((item) => {
              const active = isActive(location, item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`relative flex flex-col items-center justify-center gap-0.5 transition-colors ${
                    active ? "text-primary" : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <div className="relative">
                    <item.icon className={`h-4 w-4 ${active ? "text-primary" : ""}`} />
                    {item.href === "/admin/chat" && chatUnread > 0 && (
                      <span className="absolute -top-1.5 -right-2 min-w-[14px] h-[14px] px-0.5 rounded-full bg-red-500 text-white text-[8px] font-bold flex items-center justify-center">
                        {chatUnread > 9 ? "9+" : chatUnread}
                      </span>
                    )}
                  </div>
                  <span className="text-[8px] font-medium truncate max-w-full px-0.5">{item.label}</span>
                  {active && (
                    <div className="absolute bottom-0 w-7 h-0.5 bg-primary rounded-t-full" />
                  )}
                </Link>
              );
            })}
          </div>
        </nav>
      </div>
    </div>
  );
}
