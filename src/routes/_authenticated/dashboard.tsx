import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Zap, Activity, Timer, MinusCircle,
  Cpu, Gauge, Radio, Wifi, Search, ArrowUpRight, ArrowDownRight,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { Progress } from "@/components/ui/progress";
import { TRADING_PAIRS } from "@/lib/pairs";
import { generateSignal, getTrendStrength, prefetchSignal, type SignalResult } from "@/lib/signal-engine";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { toast } from "sonner";
import { lazy, Suspense } from "react";
const TradingViewChart = lazy(() => import("@/components/app/TradingViewChart"));

export const Route = createFileRoute("/_authenticated/dashboard")({
  component: DashboardPage,
});

function DashboardPage() {
  const { user } = useAuth();
  const [pair, setPair] = useState<string>(TRADING_PAIRS[0]);
  const [analyzing, setAnalyzing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [signal, setSignal] = useState<SignalResult | null>(null);
  const [signalAt, setSignalAt] = useState<number | null>(null);
  const [agoLabel, setAgoLabel] = useState("");
  const [countdown, setCountdown] = useState(0);
  const [trend, setTrend] = useState(50);
  const [cooldown, setCooldown] = useState(0);
  const [latency, setLatency] = useState<number | null>(null);
  const [lastScan, setLastScan] = useState<number | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    let cancelled = false;
    const update = async () => {
      const t0 = performance.now();
      try {
        const t = await getTrendStrength(pair);
        if (!cancelled) {
          setTrend(t);
          setLatency(Math.round(performance.now() - t0));
          setLastScan(Date.now());
        }
      } catch { /* ignore */ }
    };
    update();
    const id = setInterval(update, 15000);
    return () => { cancelled = true; clearInterval(id); };
  }, [pair]);

  useEffect(() => {
    let cancelled = false;
    const tick = () => { if (!cancelled) prefetchSignal(pair); };
    tick();
    const id = setInterval(tick, 6000);
    return () => { cancelled = true; clearInterval(id); };
  }, [pair]);

  useEffect(() => {
    if (countdown <= 0) return;
    const id = setInterval(() => setCountdown((c) => Math.max(0, c - 1)), 1000);
    return () => clearInterval(id);
  }, [countdown]);

  useEffect(() => {
    if (cooldown <= 0) return;
    const id = setInterval(() => setCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => clearInterval(id);
  }, [cooldown]);

  // "updated Ns ago" ticker
  useEffect(() => {
    const fmt = () => {
      if (!signalAt) return setAgoLabel("");
      const s = Math.max(0, Math.round((Date.now() - signalAt) / 1000));
      setAgoLabel(s < 60 ? `${s}s ago` : `${Math.round(s/60)}m ago`);
    };
    fmt();
    const id = setInterval(fmt, 1000);
    return () => clearInterval(id);
  }, [signalAt]);

  const onAnalyze = async () => {
    if (analyzing || cooldown > 0) return;
    setAnalyzing(true);
    setSignal(null);
    setProgress(0);
    setCooldown(5);
    const start = Date.now();
    const total = 1800;
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = setInterval(() => {
      const p = Math.min(100, ((Date.now() - start) / total) * 100);
      setProgress(p);
      if (p >= 100 && timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
    }, 80);

    const [result] = await Promise.all([
      generateSignal(pair).catch((e) => ({ error: (e as Error).message })),
      new Promise((r) => setTimeout(r, total)),
    ]);
    setAnalyzing(false);

    if ("error" in result) {
      toast.error(result.error || "Market data unavailable. Try again.");
      setSignal(null);
      return;
    }

    setSignal(result);
    setSignalAt(Date.now());
    const secsToNext = Math.max(1, Math.round((result.nextCandleTime - Date.now()) / 1000));
    setCountdown(secsToNext);

    if (user && result.direction !== "NEUTRAL") {
      const { error } = await supabase.from("signals").insert({
        user_id: user.id,
        pair,
        direction: result.direction,
        confidence: result.confidence,
        reasoning: result.reasoning,
        entry_price: result.indicators.price,
        result: "PENDING",
      });
      if (error) toast.error("Could not save signal");
    }
  };

  const isUp = signal?.direction === "UP";
  const isNeutral = signal?.direction === "NEUTRAL";

  const trendBars = useMemo(
    () => Array.from({ length: 24 }, (_, i) => 18 + ((trend + i * 7) % 80)),
    [trend],
  );

  const marketState = useMemo(() => {
    if (!signal) return { label: "Scanning", color: "text-muted-foreground", dot: "bg-muted-foreground" };
    const atr = signal.indicators.atr_pct;
    if (atr > 0.6) return { label: "Volatile", color: "text-signal-down", dot: "bg-signal-down" };
    if (atr < 0.12) return { label: "Sideways", color: "text-muted-foreground", dot: "bg-muted-foreground" };
    return { label: "Trending", color: "text-signal-up", dot: "bg-signal-up" };
  }, [signal]);

  const nextCandleLabel = signal
    ? new Date(signal.nextCandleTime).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
    : "";

  const lastScanLabel = lastScan
    ? `${Math.max(0, Math.round((Date.now() - lastScan) / 1000))}s ago`
    : "—";

  return (
    <div className="space-y-5">
      {/* Top status strip */}
      <header className="surface rounded-md px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="live-dot" />
          <div>
            <div className="text-[10px] uppercase tracking-[0.16em] text-muted-foreground">AI Signal Engine</div>
            <div className="text-sm font-medium">Active • 1-minute timeframe</div>
          </div>
        </div>
        <div className="flex items-center gap-4 text-[11px] font-mono tabular text-muted-foreground">
          <span className="inline-flex items-center gap-1.5"><Wifi size={12} /> {latency != null ? `${latency}ms` : "—"}</span>
          <span className="inline-flex items-center gap-1.5"><Radio size={12} /> {TRADING_PAIRS.length} pairs</span>
          <span className="inline-flex items-center gap-1.5"><Cpu size={12} /> v1.0</span>
        </div>
      </header>

      {/* Main 3-column grid */}
      <div className="grid lg:grid-cols-12 gap-4">
        {/* Left/center: signal */}
        <section id="live-signals" className="lg:col-span-8 surface rounded-md overflow-hidden">
          {/* Card header */}
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 border-b border-border/50">
            <div className="flex items-center gap-3">
              <div>
                <div className="text-[10px] uppercase tracking-[0.16em] text-muted-foreground">Active pair</div>
                <div className="mt-0.5 text-lg font-mono font-semibold tracking-wide">{pair}</div>
              </div>
            </div>
            <div className="flex gap-2 items-center">
              <Select value={pair} onValueChange={(v) => { setPair(v); setSignal(null); setSignalAt(null); }}>
                <SelectTrigger className="w-[170px] h-9 font-mono text-sm"><SelectValue /></SelectTrigger>
                <SelectContent className="max-h-72">
                  {TRADING_PAIRS.map((p) => <SelectItem key={p} value={p} className="font-mono">{p}</SelectItem>)}
                </SelectContent>
              </Select>
              <Button
                onClick={onAnalyze}
                disabled={analyzing || cooldown > 0}
                size="sm"
                className="h-9 bg-primary text-primary-foreground hover:bg-primary/90 font-medium"
              >
                <Zap size={14} className="mr-1.5" />
                {analyzing ? "Analyzing…" : cooldown > 0 ? `Wait ${cooldown}s` : "Generate signal"}
              </Button>
            </div>
          </div>

          {/* Signal stage */}
          <div className="px-5 py-6 min-h-[280px] flex items-center justify-center relative">
            {analyzing && (
              <div className="w-full max-w-sm space-y-3 text-center">
                <div className="text-[11px] uppercase tracking-[0.16em] text-muted-foreground flex items-center justify-center gap-2">
                  <Search size={12} className="animate-pulse" /> Scanning RSI · MACD · EMA · Momentum
                </div>
                <Progress value={progress} className="h-1" />
                <div className="text-[11px] text-muted-foreground font-mono tabular">{Math.round(progress)}%</div>
              </div>
            )}

            {!analyzing && !signal && (
              <div className="text-center text-muted-foreground text-sm">
                <Activity className="mx-auto mb-3 opacity-50" size={28} />
                Press <span className="text-foreground font-medium">Generate signal</span> to run analysis on {pair}.
              </div>
            )}

            {!analyzing && signal && (
              <div className="w-full grid sm:grid-cols-[1fr_auto] items-center gap-6">
                <div>
                  {isNeutral ? (
                    <>
                      <div className="text-[10px] uppercase tracking-[0.16em] text-muted-foreground">Decision</div>
                      <div className="mt-1 flex items-center gap-3">
                        <MinusCircle size={22} className="text-muted-foreground" />
                        <span className="text-2xl font-semibold text-muted-foreground">No strong signal</span>
                      </div>
                      <div className="mt-1 text-xs text-muted-foreground">Wait for next candle • {pair}</div>
                    </>
                  ) : (
                    <>
                      <div className="text-[10px] uppercase tracking-[0.16em] text-muted-foreground">Decision</div>
                      <div className="mt-1 flex items-baseline gap-3">
                        <span className={`text-4xl font-bold tracking-tight ${isUp ? "text-signal-up" : "text-signal-down"}`}>
                          {signal.direction}
                        </span>
                        <span className="font-mono text-sm text-muted-foreground tabular">{signal.confidence}% conf.</span>
                      </div>
                      <div className="mt-3 inline-flex items-center gap-3 text-[11px] text-muted-foreground font-mono tabular">
                        <span className="inline-flex items-center gap-1.5 px-2 py-1 rounded border border-border/50">
                          <Timer size={11} /> {nextCandleLabel}
                        </span>
                        {countdown > 0 && <span>in {countdown}s</span>}
                        {agoLabel && (
                          <span className="inline-flex items-center gap-1.5">
                            <span className="live-dot" /> updated {agoLabel}
                          </span>
                        )}
                        <span className="opacity-60">src: {signal.source}</span>
                      </div>
                    </>
                  )}
                </div>

                {!isNeutral && (
                  <div
                    className="w-20 h-20 rounded-md flex items-center justify-center border"
                    style={{
                      borderColor: isUp ? "color-mix(in oklab, var(--signal-up) 50%, transparent)" : "color-mix(in oklab, var(--signal-down) 50%, transparent)",
                      background: isUp ? "color-mix(in oklab, var(--signal-up) 12%, transparent)" : "color-mix(in oklab, var(--signal-down) 12%, transparent)",
                      boxShadow: isUp ? "var(--shadow-glow-up)" : "var(--shadow-glow-down)",
                    }}
                  >
                    {isUp
                      ? <ArrowUpRight className="text-signal-up" size={36} />
                      : <ArrowDownRight className="text-signal-down" size={36} />}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Indicators */}
          {signal && (
            <div className="border-t border-border/50 px-5 py-4 grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
              <Stat label="Price" value={signal.indicators.price.toFixed(5)} />
              <Stat label="RSI" value={signal.indicators.rsi.toFixed(1)} />
              <Stat label="MACD H" value={signal.indicators.macd_hist.toFixed(4)} />
              <Stat label="EMA" value={signal.indicators.ema_trend} />
              <Stat label="StochRSI" value={isNaN(signal.indicators.stoch_rsi) ? "—" : signal.indicators.stoch_rsi.toFixed(0)} />
              <Stat label="BB Pos" value={(signal.indicators.bb_position * 100).toFixed(0) + "%"} />
              <Stat label="Momentum" value={signal.indicators.momentum.toFixed(2) + "%"} />
              <Stat label="ATR" value={signal.indicators.atr_pct.toFixed(3) + "%"} />
            </div>
          )}

          {signal && (
            <div className="px-5 pb-4 text-[12px] text-muted-foreground leading-relaxed border-t border-border/50 pt-3">
              {signal.reasoning}
            </div>
          )}
        </section>

        {/* Right system widgets */}
        <aside id="system-health" className="lg:col-span-4 space-y-4">
          <Widget label="Bot Status" value={
            <span className="inline-flex items-center gap-2 text-signal-up">
              <span className="live-dot" /> ACTIVE
            </span>
          } sub="Streaming 1m candles" icon={Cpu} />

          <Widget label="API Latency" value={
            <span className="font-mono tabular">{latency != null ? `${latency}ms` : "—"}</span>
          } sub={latency != null && latency < 800 ? "Healthy" : latency != null ? "Degraded" : "Measuring…"} icon={Gauge} />

          <Widget label="Market Condition" value={
            <span className={`inline-flex items-center gap-2 ${marketState.color}`}>
              <span className={`w-1.5 h-1.5 rounded-full ${marketState.dot}`} />
              {marketState.label}
            </span>
          } sub={signal ? `ATR ${signal.indicators.atr_pct.toFixed(3)}%` : "Awaiting scan"} icon={Activity} />

          <Widget label="Last Scan" value={
            <span className="font-mono tabular text-foreground">{lastScanLabel}</span>
          } sub="Refresh every 15s" icon={Radio} />

          {/* Trend strength */}
          <div id="market-pairs" className="surface rounded-md p-4">
            <div className="flex items-center justify-between">
              <div className="text-[10px] uppercase tracking-[0.16em] text-muted-foreground">Trend Strength</div>
              <div className="font-mono text-sm tabular">{trend}<span className="text-muted-foreground">/100</span></div>
            </div>
            <div className="mt-3 flex items-end gap-[3px] h-14">
              {trendBars.map((h, i) => (
                <div
                  key={i}
                  className="flex-1 rounded-[1px] transition-all"
                  style={{
                    height: `${h}%`,
                    background: h > 60 ? "var(--signal-up)" : h < 40 ? "var(--signal-down)" : "color-mix(in oklab, var(--muted-foreground) 60%, transparent)",
                    opacity: 0.45 + (i / trendBars.length) * 0.5,
                  }}
                />
              ))}
            </div>
            <div className="mt-2 text-[10px] text-muted-foreground">{pair} · 1m</div>
          </div>
        </aside>
      </div>

      {/* Chart */}
      <Suspense fallback={<div className="surface rounded-md h-[460px]" />}>
        <TradingViewChart pair={pair} />
      </Suspense>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded border border-border/50 px-3 py-2 bg-background/40">
      <div className="text-[10px] uppercase tracking-wider text-muted-foreground">{label}</div>
      <div className="font-mono tabular text-sm mt-0.5 text-foreground">{value}</div>
    </div>
  );
}

function Widget({
  label, value, sub, icon: Icon,
}: { label: string; value: React.ReactNode; sub?: string; icon: typeof Cpu }) {
  return (
    <div className="surface rounded-md p-4">
      <div className="flex items-center justify-between">
        <div className="text-[10px] uppercase tracking-[0.16em] text-muted-foreground">{label}</div>
        <Icon size={13} className="text-muted-foreground" />
      </div>
      <div className="mt-2 text-base font-semibold">{value}</div>
      {sub && <div className="mt-0.5 text-[11px] text-muted-foreground">{sub}</div>}
    </div>
  );
}
