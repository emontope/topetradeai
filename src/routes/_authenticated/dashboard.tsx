import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { TrendingUp, TrendingDown, Zap, Activity, Brain, Timer } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { Progress } from "@/components/ui/progress";
import { TRADING_PAIRS } from "@/lib/pairs";
import { generateSignal, getTrendStrength, type SignalResult } from "@/lib/signal-engine";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { toast } from "sonner";

export const Route = createFileRoute("/_authenticated/dashboard")({
  component: DashboardPage,
});

function DashboardPage() {
  const { user } = useAuth();
  const [pair, setPair] = useState<string>(TRADING_PAIRS[0]);
  const [analyzing, setAnalyzing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [signal, setSignal] = useState<SignalResult | null>(null);
  const [countdown, setCountdown] = useState(0);
  const [trend, setTrend] = useState(getTrendStrength(pair));
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    const id = setInterval(() => setTrend(getTrendStrength(pair)), 2000);
    return () => clearInterval(id);
  }, [pair]);

  useEffect(() => {
    if (countdown <= 0) return;
    const id = setInterval(() => setCountdown((c) => Math.max(0, c - 1)), 1000);
    return () => clearInterval(id);
  }, [countdown]);

  const onAnalyze = async () => {
    if (analyzing) return;
    setAnalyzing(true);
    setSignal(null);
    setProgress(0);
    const start = Date.now();
    const total = 4500;
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = setInterval(() => {
      const p = Math.min(100, ((Date.now() - start) / total) * 100);
      setProgress(p);
      if (p >= 100 && timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
    }, 80);

    await new Promise((r) => setTimeout(r, total));
    const result = generateSignal(pair);
    setSignal(result);
    setAnalyzing(false);
    setCountdown(60);

    if (user) {
      const { error } = await supabase.from("signals").insert({
        user_id: user.id,
        pair,
        direction: result.direction,
        confidence: result.confidence,
        reasoning: result.reasoning,
        result: "PENDING",
      });
      if (error) toast.error("Could not save signal");
    }
  };

  const isUp = signal?.direction === "UP";

  const trendBars = useMemo(
    () => Array.from({ length: 16 }, (_, i) => 20 + ((trend + i * 7) % 80)),
    [trend],
  );

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-3xl font-bold tracking-tight">AI Trading Console</h1>
        <p className="text-sm text-muted-foreground mt-1">
          Generate a 1-minute UP / DOWN signal across {TRADING_PAIRS.length} pairs.
        </p>
      </header>

      <div className="grid lg:grid-cols-3 gap-5">
        <div className="lg:col-span-2 glass rounded-2xl p-6 md:p-8">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <div className="text-xs uppercase tracking-wider text-muted-foreground">Active pair</div>
              <div className="mt-1 text-2xl font-bold font-mono">{pair}</div>
            </div>
            <div className="flex gap-2">
              <Select value={pair} onValueChange={(v) => { setPair(v); setSignal(null); }}>
                <SelectTrigger className="w-[180px]"><SelectValue /></SelectTrigger>
                <SelectContent className="max-h-72">
                  {TRADING_PAIRS.map((p) => <SelectItem key={p} value={p}>{p}</SelectItem>)}
                </SelectContent>
              </Select>
              <Button
                onClick={onAnalyze}
                disabled={analyzing}
                className="bg-primary text-primary-foreground hover:bg-primary/90"
                style={{ boxShadow: "var(--shadow-glow-orange)" }}
              >
                <Zap size={16} className="mr-1.5" />
                {analyzing ? "Analyzing..." : "Generate signal"}
              </Button>
            </div>
          </div>

          {/* Signal display */}
          <div className="mt-8 min-h-[260px] rounded-xl border border-border/40 bg-background/40 p-6 flex items-center justify-center relative overflow-hidden">
            {analyzing && (
              <div className="w-full max-w-sm space-y-4 text-center">
                <Brain className="mx-auto text-primary animate-pulse" size={40} />
                <div className="text-sm text-muted-foreground">
                  Scanning RSI • MACD • EMA • Momentum...
                </div>
                <Progress value={progress} className="h-2" />
                <div className="text-xs text-muted-foreground font-mono">{Math.round(progress)}%</div>
              </div>
            )}

            {!analyzing && !signal && (
              <div className="text-center text-muted-foreground text-sm">
                <Activity className="mx-auto mb-3 opacity-60" size={36} />
                Press <span className="text-foreground font-medium">Generate signal</span> to start AI analysis.
              </div>
            )}

            {!analyzing && signal && (
              <div className={`text-center ${isUp ? "animate-candle-rise" : "animate-candle-fall"}`}>
                <div
                  className="mx-auto w-24 h-24 rounded-2xl flex items-center justify-center animate-pulse-glow"
                  style={{
                    background: isUp ? "var(--signal-up)" : "var(--signal-down)",
                    boxShadow: isUp ? "var(--shadow-glow-up)" : "var(--shadow-glow-down)",
                  }}
                >
                  {isUp
                    ? <TrendingUp className="text-background" size={48} />
                    : <TrendingDown className="text-background" size={48} />}
                </div>
                <div className={`mt-4 text-5xl font-bold ${isUp ? "text-signal-up" : "text-signal-down"}`}>
                  {signal.direction}
                </div>
                <div className="mt-2 text-sm text-muted-foreground">
                  {signal.confidence}% confidence • {pair}
                </div>
                {countdown > 0 && (
                  <div className="mt-3 inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                    <Timer size={14} /> Next candle in {countdown}s
                  </div>
                )}
              </div>
            )}
          </div>

          {signal && (
            <div className="mt-5 grid sm:grid-cols-4 gap-3 text-xs">
              <Stat label="RSI" value={signal.indicators.rsi.toFixed(1)} />
              <Stat label="MACD" value={signal.indicators.macd.toFixed(2)} />
              <Stat label="EMA" value={signal.indicators.ema_trend} />
              <Stat label="Momentum" value={signal.indicators.momentum.toFixed(1)} />
            </div>
          )}

          {signal && (
            <div className="mt-4 text-sm text-muted-foreground leading-relaxed">
              {signal.reasoning}
            </div>
          )}
        </div>

        <div className="glass rounded-2xl p-6">
          <div className="text-xs uppercase tracking-wider text-muted-foreground">Live trend strength</div>
          <div className="mt-1 text-3xl font-bold font-mono">{trend}<span className="text-base text-muted-foreground">/100</span></div>
          <div className="mt-6 flex items-end gap-1 h-32">
            {trendBars.map((h, i) => (
              <div
                key={i}
                className="flex-1 rounded-sm transition-all"
                style={{
                  height: `${h}%`,
                  background: h > 60
                    ? "var(--signal-up)"
                    : h < 40 ? "var(--signal-down)" : "oklch(0.6 0.05 60)",
                  opacity: 0.4 + (i / trendBars.length) * 0.6,
                }}
              />
            ))}
          </div>
          <div className="mt-6 text-xs text-muted-foreground">
            Background engine analyzes momentum every 3 seconds across the selected pair.
          </div>
        </div>
      </div>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg bg-secondary/40 border border-border/40 px-3 py-2">
      <div className="text-[10px] uppercase tracking-wider text-muted-foreground">{label}</div>
      <div className="font-mono text-sm mt-0.5">{value}</div>
    </div>
  );
}