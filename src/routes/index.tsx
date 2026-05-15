import { createFileRoute } from "@tanstack/react-router";
import { Link, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { useAuth } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";
import { Logo } from "@/components/app/Logo";
import { ArrowRight, Brain, Zap, ShieldCheck, TrendingUp, TrendingDown } from "lucide-react";

export const Route = createFileRoute("/")({
  component: Index,
});

function Index() {
  const { user, loading } = useAuth();
  const navigate = useNavigate();

  useEffect(() => {
    if (!loading && user) navigate({ to: "/dashboard" });
  }, [user, loading, navigate]);

  return (
    <div className="min-h-screen">
      <header className="px-6 md:px-12 py-6 flex items-center justify-between max-w-7xl mx-auto">
        <Logo />
        <div className="flex items-center gap-2">
          <Link to="/login"><Button variant="ghost">Sign in</Button></Link>
          <Link to="/signup">
            <Button className="bg-primary text-primary-foreground hover:bg-primary/90" style={{ boxShadow: "var(--shadow-glow-orange)" }}>
              Get started <ArrowRight size={16} className="ml-1" />
            </Button>
          </Link>
        </div>
      </header>

      <section className="px-6 md:px-12 pt-12 md:pt-24 pb-16 max-w-7xl mx-auto text-center">
        <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full glass text-xs text-muted-foreground mb-6">
          <span className="w-2 h-2 rounded-full bg-signal-up animate-pulse" />
          AI engine analyzing 25+ pairs in real time
        </div>
        <h1 className="text-5xl md:text-7xl font-bold tracking-tight leading-[1.05]">
          Predict the next candle
          <br />
          with <span className="text-gradient-orange">AI precision</span>
        </h1>
        <p className="mt-6 max-w-2xl mx-auto text-lg text-muted-foreground">
          Tope Trade AI fuses RSI, MACD, EMA and momentum into instant
          UP / DOWN signals on a 1-minute timeframe across Forex, Crypto and OTC pairs.
        </p>
        <div className="mt-10 flex flex-wrap justify-center gap-3">
          <Link to="/signup">
            <Button size="lg" className="bg-primary text-primary-foreground hover:bg-primary/90 h-12 px-8 text-base"
              style={{ boxShadow: "var(--shadow-glow-orange)" }}>
              Launch Dashboard <ArrowRight size={18} className="ml-2" />
            </Button>
          </Link>
          <Link to="/login">
            <Button size="lg" variant="outline" className="h-12 px-8 text-base">I have an account</Button>
          </Link>
        </div>

        {/* Hero signal preview */}
        <div className="mt-16 grid md:grid-cols-2 gap-4 max-w-3xl mx-auto">
          <div className="glass rounded-2xl p-6 text-left animate-float-soft">
            <div className="text-xs text-muted-foreground">EUR/USD • 1m</div>
            <div className="mt-3 flex items-center gap-3">
              <div className="w-12 h-12 rounded-xl flex items-center justify-center" style={{ background: "var(--signal-up)", boxShadow: "var(--shadow-glow-up)" }}>
                <TrendingUp className="text-background" />
              </div>
              <div>
                <div className="text-2xl font-bold text-signal-up">UP</div>
                <div className="text-xs text-muted-foreground">87% confidence</div>
              </div>
            </div>
          </div>
          <div className="glass rounded-2xl p-6 text-left animate-float-soft" style={{ animationDelay: "0.4s" }}>
            <div className="text-xs text-muted-foreground">BTC/USDT • 1m</div>
            <div className="mt-3 flex items-center gap-3">
              <div className="w-12 h-12 rounded-xl flex items-center justify-center" style={{ background: "var(--signal-down)", boxShadow: "var(--shadow-glow-down)" }}>
                <TrendingDown className="text-background" />
              </div>
              <div>
                <div className="text-2xl font-bold text-signal-down">DOWN</div>
                <div className="text-xs text-muted-foreground">79% confidence</div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="px-6 md:px-12 pb-24 max-w-6xl mx-auto grid md:grid-cols-3 gap-4">
        {[
          { icon: Brain, title: "Multi-indicator AI", desc: "RSI + MACD + EMA + momentum fused into one probabilistic call." },
          { icon: Zap, title: "4-5 second response", desc: "Background engine pre-warms signals so results appear instantly." },
          { icon: ShieldCheck, title: "Educational only", desc: "We never execute trades. Signals are analytical, transparent and logged." },
        ].map((f) => (
          <div key={f.title} className="glass rounded-2xl p-6">
            <div className="w-10 h-10 rounded-lg flex items-center justify-center bg-primary/15 text-primary mb-3">
              <f.icon size={20} />
            </div>
            <div className="font-semibold">{f.title}</div>
            <div className="text-sm text-muted-foreground mt-1">{f.desc}</div>
          </div>
        ))}
      </section>

      <footer className="px-6 py-8 text-center text-xs text-muted-foreground border-t border-border/40">
        For educational purposes only. Trading involves risk. No signal is guaranteed.
      </footer>
    </div>
  );
}
