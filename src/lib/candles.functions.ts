import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export type Candle = {
  time: number; // ms
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
};

const InputSchema = z.object({
  pair: z.string().min(2).max(32),
  limit: z.number().int().min(20).max(500).optional(),
});

// Map UI pairs to Binance symbols (USDT quote)
function toBinanceSymbol(pair: string): string | null {
  const p = pair.replace("-OTC", "");
  // e.g. BTC/USDT -> BTCUSDT, BTC/USD -> BTCUSDT
  const m = p.match(/^([A-Z]{2,6})\/([A-Z]{3,6})$/);
  if (!m) return null;
  const base = m[1];
  let quote = m[2];
  if (quote === "USD") quote = "USDT";
  const cryptos = ["BTC","ETH","BNB","SOL","XRP","ADA","DOGE","AVAX","MATIC","LTC","DOT","LINK"];
  if (!cryptos.includes(base)) return null;
  return `${base}${quote}`;
}

function isForex(pair: string): { from: string; to: string } | null {
  const p = pair.replace("-OTC", "");
  const fxBases = ["EUR","GBP","USD","AUD","NZD","CHF","JPY","CAD"];
  const m = p.match(/^([A-Z]{3})\/([A-Z]{3})$/);
  if (!m) return null;
  if (!fxBases.includes(m[1]) || !fxBases.includes(m[2])) return null;
  return { from: m[1], to: m[2] };
}

function isMetal(pair: string): string | null {
  const p = pair.replace("-OTC", "");
  if (p === "GOLD") return "XAU/USD";
  if (p === "SILVER") return "XAG/USD";
  return null;
}

async function fetchBinance(symbol: string, limit: number): Promise<Candle[]> {
  const url = `https://api.binance.com/api/v3/klines?symbol=${symbol}&interval=1m&limit=${limit}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Binance ${res.status}`);
  const raw = (await res.json()) as unknown[][];
  return raw.map((k) => ({
    time: Number(k[0]),
    open: Number(k[1]),
    high: Number(k[2]),
    low: Number(k[3]),
    close: Number(k[4]),
    volume: Number(k[5]),
  }));
}

async function fetchBybit(symbol: string, limit: number): Promise<Candle[]> {
  const url = `https://api.bybit.com/v5/market/kline?category=spot&symbol=${symbol}&interval=1&limit=${limit}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Bybit ${res.status}`);
  const json = (await res.json()) as { result?: { list?: string[][] } };
  const list = json.result?.list ?? [];
  // Bybit returns newest first
  return list.slice().reverse().map((k) => ({
    time: Number(k[0]),
    open: Number(k[1]),
    high: Number(k[2]),
    low: Number(k[3]),
    close: Number(k[4]),
    volume: Number(k[5]),
  }));
}

async function fetchTwelveData(symbol: string, limit: number): Promise<Candle[]> {
  const key = process.env.TWELVE_DATA_API_KEY;
  if (!key) throw new Error("Forex data unavailable: missing TWELVE_DATA_API_KEY");
  const url = `https://api.twelvedata.com/time_series?symbol=${encodeURIComponent(symbol)}&interval=1min&outputsize=${limit}&apikey=${key}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`TwelveData ${res.status}`);
  const json = (await res.json()) as {
    status?: string;
    message?: string;
    values?: { datetime: string; open: string; high: string; low: string; close: string; volume?: string }[];
  };
  if (json.status === "error" || !json.values) {
    throw new Error(`TwelveData: ${json.message || "no data"}`);
  }
  // values newest first
  return json.values.slice().reverse().map((v) => ({
    time: new Date(v.datetime + "Z").getTime(),
    open: Number(v.open),
    high: Number(v.high),
    low: Number(v.low),
    close: Number(v.close),
    volume: Number(v.volume ?? 0),
  }));
}

export const fetchCandles = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => InputSchema.parse(data))
  .handler(async ({ data }): Promise<{ candles: Candle[]; source: string; error?: string }> => {
    const { pair } = data;
    const limit = data.limit ?? 120;

    // 10s server-side cache to avoid API rate limits
    const cacheKey = `${pair}:${limit}`;
    const cached = candleCache.get(cacheKey);
    if (cached && Date.now() - cached.ts < 10_000) {
      return cached.payload;
    }
    // On API failure, fall back to last known good cache (any age)
    const staleFallback = (): { candles: Candle[]; source: string; error?: string } => {
      if (cached) return { ...cached.payload, source: cached.payload.source + "-cached" };
      return { candles: [], source: "none", error: "Market data temporarily unavailable" };
    };

    const binanceSym = toBinanceSymbol(pair);
    if (binanceSym) {
      try {
        const candles = await fetchBinance(binanceSym, limit);
        const payload = { candles, source: "binance" };
        candleCache.set(cacheKey, { ts: Date.now(), payload });
        return payload;
      } catch {
        try {
          const candles = await fetchBybit(binanceSym, limit);
          const payload = { candles, source: "bybit" };
          candleCache.set(cacheKey, { ts: Date.now(), payload });
          return payload;
        } catch {
          return staleFallback();
        }
      }
    }

    const metal = isMetal(pair);
    if (metal) {
      try {
        const candles = await fetchTwelveData(metal, limit);
        const payload = { candles, source: "twelvedata" };
        candleCache.set(cacheKey, { ts: Date.now(), payload });
        return payload;
      } catch {
        return staleFallback();
      }
    }

    const fx = isForex(pair);
    if (fx) {
      try {
        const candles = await fetchTwelveData(`${fx.from}/${fx.to}`, limit);
        const payload = { candles, source: "twelvedata" };
        candleCache.set(cacheKey, { ts: Date.now(), payload });
        return payload;
      } catch {
        return staleFallback();
      }
    }

    return { candles: [], source: "none", error: `Unsupported pair: ${pair}` };
  });

const candleCache = new Map<string, { ts: number; payload: { candles: Candle[]; source: string } }>();