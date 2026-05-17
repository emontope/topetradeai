import { Link, Outlet, useRouterState, useNavigate } from "@tanstack/react-router";
import { LayoutDashboard, History, User, LifeBuoy, LogOut } from "lucide-react";
import { Logo } from "./Logo";
import { useAuth } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";

const NAV = [
  { to: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { to: "/history", label: "History", icon: History },
  { to: "/profile", label: "Profile", icon: User },
  { to: "/support", label: "Support", icon: LifeBuoy },
] as const;

export function AppShell() {
  const { user, signOut } = useAuth();
  const navigate = useNavigate();
  const path = useRouterState({ select: (s) => s.location.pathname });

  const handleLogout = async () => {
    await signOut();
    toast.success("Signed out");
    navigate({ to: "/login" });
  };

  return (
    <div className="min-h-screen flex flex-col md:flex-row">
      {/* Sidebar */}
      <aside className="md:w-64 md:min-h-screen glass border-r border-border/60 p-5 md:sticky md:top-0">
        <div className="flex items-center justify-between md:block">
          <Link to="/dashboard"><Logo /></Link>
        </div>
        <nav className="mt-8 hidden md:flex flex-col gap-1">
          {NAV.map((item) => {
            const active = path.startsWith(item.to);
            const Icon = item.icon;
            return (
              <Link
                key={item.to}
                to={item.to}
                preload="intent"
                className={`flex items-center gap-3 px-4 py-3 rounded-xl text-sm font-medium transition-all ${
                  active
                    ? "bg-primary/15 text-primary border border-primary/30"
                    : "text-muted-foreground hover:text-foreground hover:bg-secondary/50"
                }`}
              >
                <Icon size={18} />
                {item.label}
              </Link>
            );
          })}
        </nav>

        <div className="mt-8 hidden md:block">
          <div className="glass rounded-xl p-3 text-xs">
            <div className="text-muted-foreground">Signed in as</div>
            <div className="text-foreground font-medium truncate">{user?.email}</div>
            <Button variant="ghost" size="sm" className="w-full mt-3 justify-start" onClick={handleLogout}>
              <LogOut size={14} className="mr-2" /> Sign out
            </Button>
          </div>
        </div>

        {/* Mobile nav */}
        <nav className="md:hidden flex gap-1 mt-4 overflow-x-auto">
          {NAV.map((item) => {
            const active = path.startsWith(item.to);
            const Icon = item.icon;
            return (
              <Link
                key={item.to}
                to={item.to}
                preload="intent"
                className={`flex items-center gap-2 px-3 py-2 rounded-lg text-xs whitespace-nowrap ${
                  active ? "bg-primary/15 text-primary" : "text-muted-foreground"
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
      <main className="flex-1 p-5 md:p-8 max-w-[1400px] mx-auto w-full">
        <Outlet />
        <footer className="mt-12 pt-8 border-t border-border/40 text-xs text-muted-foreground text-center">
          This platform provides AI-generated trading signals for educational purposes only.
          Trading involves risk. No signal is guaranteed.
        </footer>
      </main>
    </div>
  );
}