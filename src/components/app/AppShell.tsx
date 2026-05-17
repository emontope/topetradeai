import { Link, Outlet, useRouterState, useNavigate } from "@tanstack/react-router";
import { LayoutDashboard, BarChart3, Activity, Cpu, Globe2, Gauge, User, LifeBuoy, LogOut } from "lucide-react";
import { Logo } from "./Logo";
import { useAuth } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";

type NavItem = { to: string; label: string; icon: typeof LayoutDashboard; hash?: string };

const TRADING: NavItem[] = [
  { to: "/dashboard", label: "Overview", icon: LayoutDashboard },
  { to: "/dashboard", label: "Live Signals", icon: Activity, hash: "live-signals" },
  { to: "/history",   label: "Performance", icon: BarChart3 },
];

const SYSTEM: NavItem[] = [
  { to: "/dashboard", label: "Bot Status",   icon: Cpu,   hash: "system-health" },
  { to: "/dashboard", label: "Market Pairs", icon: Globe2, hash: "market-pairs" },
  { to: "/dashboard", label: "API Health",   icon: Gauge,  hash: "system-health" },
];

const ACCOUNT: NavItem[] = [
  { to: "/profile", label: "Profile", icon: User },
  { to: "/support", label: "Support", icon: LifeBuoy },
];

export function AppShell() {
  const { user, signOut } = useAuth();
  const navigate = useNavigate();
  const path = useRouterState({ select: (s) => s.location.pathname });

  const handleLogout = async () => {
    await signOut();
    toast.success("Signed out");
    navigate({ to: "/login" });
  };

  const renderGroup = (label: string, items: NavItem[]) => (
    <div className="mt-6">
      <div className="px-3 mb-2 text-[10px] uppercase tracking-[0.14em] text-muted-foreground/70 font-medium">
        {label}
      </div>
      <div className="flex flex-col gap-0.5">
        {items.map((item) => {
          const active = !item.hash && path === item.to;
          const Icon = item.icon;
          return (
            <Link
              key={item.label}
              to={item.to}
              hash={item.hash}
              preload="intent"
              className={`group flex items-center gap-3 px-3 py-2 rounded-md text-[13px] font-medium transition-colors ${
                active
                  ? "bg-primary/10 text-foreground border-l-2 border-primary"
                  : "text-muted-foreground hover:text-foreground hover:bg-secondary/40 border-l-2 border-transparent"
              }`}
            >
              <Icon size={15} className={active ? "text-primary" : "text-muted-foreground group-hover:text-foreground"} />
              {item.label}
            </Link>
          );
        })}
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex flex-col md:flex-row">
      {/* Sidebar */}
      <aside className="md:w-60 md:min-h-screen bg-sidebar/80 border-r border-border/60 px-3 py-4 md:sticky md:top-0">
        <div className="flex items-center justify-between px-2 md:block">
          <Link to="/dashboard"><Logo /></Link>
        </div>
        <nav className="hidden md:block">
          {renderGroup("Trading", TRADING)}
          {renderGroup("System", SYSTEM)}
          {renderGroup("Account", ACCOUNT)}
        </nav>

        <div className="mt-8 hidden md:block px-2">
          <div className="surface rounded-md p-3 text-xs">
            <div className="flex items-center gap-2">
              <span className="live-dot" />
              <span className="text-[11px] uppercase tracking-wider text-muted-foreground">Engine online</span>
            </div>
            <div className="mt-2 text-foreground font-medium truncate text-[12px]">{user?.email}</div>
            <Button variant="ghost" size="sm" className="w-full mt-2 justify-start h-7 px-2 text-muted-foreground hover:text-foreground" onClick={handleLogout}>
              <LogOut size={13} className="mr-2" /> Sign out
            </Button>
          </div>
        </div>

        {/* Mobile nav */}
        <nav className="md:hidden flex gap-1 mt-3 overflow-x-auto">
          {[...TRADING.slice(0, 1), ...TRADING.slice(2), ...ACCOUNT].map((item) => {
            const active = path === item.to;
            const Icon = item.icon;
            return (
              <Link
                key={item.label}
                to={item.to}
                preload="intent"
                className={`flex items-center gap-2 px-3 py-2 rounded-md text-xs whitespace-nowrap border ${
                  active ? "bg-primary/10 text-foreground border-primary/40" : "text-muted-foreground border-transparent"
                }`}
              >
                <Icon size={14} /> {item.label}
              </Link>
            );
          })}
          <Button variant="ghost" size="sm" onClick={handleLogout}>
            <LogOut size={14} />
          </Button>
        </nav>
      </aside>

      {/* Main */}
      <main className="flex-1 p-4 md:p-6 max-w-[1500px] mx-auto w-full">
        <Outlet />
        <footer className="mt-12 pt-6 border-t border-border/40 text-[11px] text-muted-foreground/80 text-center">
          This platform provides AI-generated trading signals for educational purposes only.
          Trading involves risk. No signal is guaranteed.
        </footer>
      </main>
    </div>
  );
}