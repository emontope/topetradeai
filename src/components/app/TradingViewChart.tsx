import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";

// Map UI pair labels to TradingView symbols
function mapSymbol(pair: string): { symbol: string | null; isForex: boolean } {
  const p = pair.toUpperCase();

  // Crypto USDT -> Binance
  const cryptoUsdt = p.match(/^([A-Z]+)\/USDT$/);
  if (cryptoUsdt) return { symbol: `BINANCE:${cryptoUsdt[1]}USDT`, isForex: false };

  // OTC crypto -> Binance USDT
  const cryptoOtc = p.match(/^(BTC|ETH)\/USD-OTC$/);
  if (cryptoOtc) return { symbol: `BINANCE:${cryptoOtc[1]}USDT`, isForex: false };

  // Gold / Silver OTC -> OANDA
  if (p === "GOLD-OTC") return { symbol: "OANDA:XAUUSD", isForex: true };
  if (p === "SILVER-OTC") return { symbol: "OANDA:XAGUSD", isForex: true };

  // Forex (real or OTC) -> OANDA
  const forex = p.replace("-OTC", "").match(/^([A-Z]{3})\/([A-Z]{3})$/);
  if (forex) return { symbol: `OANDA:${forex[1]}${forex[2]}`, isForex: true };

  return { symbol: null, isForex: false };
}

function isForexMarketClosed(): boolean {
  // FX market closed Fri 22:00 UTC -> Sun 22:00 UTC (approx)
  const now = new Date();
  const day = now.getUTCDay(); // 0 Sun, 6 Sat
  const hour = now.getUTCHours();
  if (day === 6) return true;
  if (day === 0 && hour < 22) return true;
  if (day === 5 && hour >= 22) return true;
  return false;
}

function ChartInner({ symbol }: { symbol: string }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const containerId = useMemo(
    () => `tv_${Math.random().toString(36).slice(2)}`,
    [],
  );

  useEffect(() => {
    let cancelled = false;
    const SCRIPT_SRC = "https://s3.tradingview.com/tv.js";

    const init = () => {
      if (cancelled) return;
      const w = window as unknown as { TradingView?: { widget: new (cfg: Record<string, unknown>) => unknown } };
      if (!w.TradingView || !containerRef.current) return;
      containerRef.current.innerHTML = "";
      const inner = document.createElement("div");
      inner.id = containerId;
      inner.style.height = "100%";
      inner.style.width = "100%";
      containerRef.current.appendChild(inner);
      new w.TradingView.widget({
        autosize: true,
        symbol,
        interval: "1",
        timezone: "Etc/UTC",
        theme: "dark",
        style: "1",
        locale: "en",
        toolbar_bg: "#0a0a0a",
        enable_publishing: false,
        allow_symbol_change: false,
        hide_side_toolbar: true,
        backgroundColor: "rgba(10,10,10,1)",
        gridColor: "rgba(255,255,255,0.05)",
        container_id: containerId,
      });
    };

    const existing = document.querySelector<HTMLScriptElement>(`script[src="${SCRIPT_SRC}"]`);
    if (existing) {
      if ((window as unknown as { TradingView?: unknown }).TradingView) init();
      else existing.addEventListener("load", init, { once: true });
    } else {
      const s = document.createElement("script");
      s.src = SCRIPT_SRC;
      s.async = true;
      s.onload = init;
      document.head.appendChild(s);
    }

    return () => {
      cancelled = true;
      if (containerRef.current) containerRef.current.innerHTML = "";
    };
  }, [symbol, containerId]);

  return <div ref={containerRef} className="h-full w-full" />;
}

export default function TradingViewChart({ pair }: { pair: string }) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    // Defer mounting one tick so it doesn't block initial dashboard paint
    const id = window.setTimeout(() => setMounted(true), 50);
    return () => window.clearTimeout(id);
  }, []);

  const { symbol, isForex } = useMemo(() => mapSymbol(pair), [pair]);

  const closed = isForex && isForexMarketClosed();

  return (
    <div className="glass rounded-2xl p-4 md:p-5">
      <div className="flex items-center justify-between mb-3">
        <div>
          <div className="text-xs uppercase tracking-wider text-muted-foreground">Live chart</div>
          <div className="text-sm font-mono mt-0.5">{pair} • 1m</div>
        </div>
        <div className="text-[10px] uppercase tracking-wider text-muted-foreground">TradingView</div>
      </div>
      <div className="h-[420px] w-full rounded-xl overflow-hidden border border-border/40 bg-background/60 relative">
        {!symbol && (
          <div className="absolute inset-0 flex items-center justify-center text-sm text-muted-foreground">
            Live chart unavailable for this pair
          </div>
        )}
        {symbol && closed && (
          <div className="absolute inset-0 flex items-center justify-center text-sm text-muted-foreground">
            Market off — live chart unavailable
          </div>
        )}
        {symbol && !closed && mounted && <ChartInner symbol={symbol} />}
      </div>
    </div>
  );
}

export const LazyTradingViewChart = lazy(() => Promise.resolve({ default: TradingViewChart }));

export function TradingViewChartLazy(props: { pair: string }) {
  return (
    <Suspense fallback={<div className="glass rounded-2xl p-6 h-[480px]" />}>
      <LazyTradingViewChart {...props} />
    </Suspense>
  );
}