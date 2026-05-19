import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export type Candle = {
  time: number;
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

const COMMON_HEADERS: HeadersInit = {
  "Accept": "application/json",
  "User-Agent": "Mozilla/5.0 (compatible; TopeTradeAI/1.0)",
};

function toBinanceSymbol(pair: string): string | null {
  const p = pair.replace("-OTC", "");
  const m = p.match(/^([A-Z]{2,6})\/([A-Z]{3,6})$/);
  if (!m) return null;
  const base = m[1];
  let quote = m[2];
  if (quote === "USD") quote = "USDT";
  const cryptos = ["BTC","ETH","BNB","SOL","XRP","ADA","DOGE","AVAX","MATIC","LTC","DOT","LINK"];
  if (!cryptos.includes(base)) return null;
  return `${base}${quote}`;
}

const COINGECKO_IDS: Record<string, string> = {
  BTC: "bitcoin", ETH: "ethereum", BNB: "binancecoin", SOL: "solana",
  XRP: "ripple", ADA: "cardano", DOGE: "dogecoin", AVAX: "avalanche-2",
  MATIC: "matic-network", LTC: "litecoin", DOT: "polkadot", LINK: "chainlink",
};

function toCoingeckoId(pair: string): string | null {
  const p = pair.replace("-OTC", "");
  const m = p.match(/^([A-Z]{2,6})\//);
  if (!m) return null;
  return COINGECKO_IDS[m[1]] ?? null;
}

function isForex(pair: string): { from: string; to: string } | null {
  const p = pair.replace("-OTC", "");
  const fxBases = ["EUR","GBP","USD","AUD","NZD","CHF","JPY","CAD"];
  const m = p.match(/^([A-Z]{3})\/([A-Z]{3})$/);
  if (!m) return null;
  if (!fxBases.includes(m[1]) || !fxBases.includes(m[2])) return null;
  return { from: m[1], to: m[2] };
}

function isMetal(pair: string): { td: string; yahoo: string } | null {
  const p = pair.replace("-OTC", "");
  if (p === "GOLD") return { td: "XAU/USD", yahoo: "GC=F" };
  if (p === "SILVER") return { td: "XAG/USD", yahoo: "SI=F" };
  return null;
}

async function fetchJson(url: string, label: string): Promise<any> {
  const res = await fetch(url, { headers: COMMON_HEADERS });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`${label} HTTP ${res.status}: ${text.slice(0, 120)}`);
  }
  return res.json();
}

async function fetchBinanceSpot(symbol: string, limit: number): Promise<Candle[]> {
  const url = `https://api.binance.com/api/v3/klines?symbol=${symbol}&interval=1m&limit=${limit}`;
  const raw = await fetchJson(url, "Binance-Spot") as unknown[][];
  return raw.map((k) => ({
    time: Number(k[0]), open: Number(k[1]), high: Number(k[2]),
    low: Number(k[3]), close: Number(k[4]), volume: Number(k[5]),
  }));
}

async function fetchBinanceFutures(symbol: string, limit: number): Promise<Candle[]> {
  const url = `https://fapi.binance.com/fapi/v1/klines?symbol=${symbol}&interval=1m&limit=${limit}`;
  const raw = await fetchJson(url, "Binance-Futures") as unknown[][];
  return raw.map((k) => ({
    time: Number(k[0]), open: Number(k[1]), high: Number(k[2]),
    low: Number(k[3]), close: Number(k[4]), volume: Number(k[5]),
  }));
}

async function fetchBybit(symbol: string, limit: number): Promise<Candle[]> {
  const url = `https://api.bybit.com/v5/market/kline?category=spot&symbol=${symbol}&interval=1&limit=${limit}`;
  const json = await fetchJson(url, "Bybit") as { result?: { list?: string[][] } };
  const list = json.result?.list ?? [];
  return list.slice().reverse().map((k) => ({
    time: Number(k[0]), open: Number(k[1]), high: Number(k[2]),
    low: Number(k[3]), close: Number(k[4]), volume: Number(k[5]),
  }));
}

async function fetchCoingecko(id: string): Promise<Candle[]> {
  // OHLC: returns 30-min candles for 1-day window. We'll use it as a fallback.
  const url = `https://api.coingecko.com/api/v3/coins/${id}/ohlc?vs_currency=usd&days=1`;
  const raw = await fetchJson(url, "CoinGecko") as number[][];
  return raw.map((k) => ({
    time: Number(k[0]), open: Number(k[1]), high: Number(k[2]),
    low: Number(k[3]), close: Number(k[4]), volume: 0,
  }));
}

async function fetchTwelveData(symbol: string, limit: number): Promise<Candle[]> {
  const key = process.env.TWELVE_DATA_API_KEY;
  if (!key) throw new Error("TwelveData: missing API key");
  const url = `https://api.twelvedata.com/time_series?symbol=${encodeURIComponent(symbol)}&interval=1min&outputsize=${limit}&apikey=${key}`;
  const json = await fetchJson(url, "TwelveData") as {
    status?: string; message?: string; code?: number;
    values?: { datetime: string; open: string; high: string; low: string; close: string; volume?: string }[];
  };
  if (json.status === "error" || !json.values) {
    throw new Error(`TwelveData: ${json.message || "no data"}`);
  }
  return json.values.slice().reverse().map((v) => ({
    time: new Date(v.datetime + "Z").getTime(),
    open: Number(v.open), high: Number(v.high),
    low: Number(v.low), close: Number(v.close),
    volume: Number(v.volume ?? 0),
  }));
}

async function fetchYahoo(yahooSym: string): Promise<Candle[]> {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(yahooSym)}?interval=1m&range=1d`;
  const json = await fetchJson(url, "Yahoo") as {
    chart?: { result?: Array<{
      timestamp?: number[];
      indicators?: { quote?: Array<{ open?: number[]; high?: number[]; low?: number[]; close?: number[]; volume?: number[] }> };
    }>; error?: { description?: string } };
  };
  const err = json.chart?.error?.description;
  if (err) throw new Error(`Yahoo: ${err}`);
  const r = json.chart?.result?.[0];
  const ts = r?.timestamp;
  const q = r?.indicators?.quote?.[0];
  if (!ts || !q || !q.close) throw new Error("Yahoo: no data");
  const out: Candle[] = [];
  for (let i = 0; i < ts.length; i++) {
    const c = q.close?.[i], o = q.open?.[i], h = q.high?.[i], l = q.low?.[i];
    if (c == null || o == null || h == null || l == null) continue;
    out.push({
      time: ts[i] * 1000, open: o, high: h, low: l, close: c,
      volume: q.volume?.[i] ?? 0,
    });
  }
  if (out.length === 0) throw new Error("Yahoo: empty");
  return out;
}

function yahooForexSym(from: string, to: string): string {
  // USD pairs are special-cased on Yahoo.
  if (from === "USD") return `${to}=X`;
  return `${from}${to}=X`;
}

async function tryChain(
  attempts: Array<{ name: string; run: () => Promise<Candle[]> }>,
  errors: string[],
): Promise<{ candles: Candle[]; source: string } | null> {
  for (const a of attempts) {
    try {
      const candles = await a.run();
      if (candles.length >= 20) return { candles, source: a.name };
      errors.push(`${a.name}: too few candles (${candles.length})`);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      errors.push(`${a.name}: ${msg}`);
      console.error(`[candles] ${a.name} failed:`, msg);
    }
  }
  return null;
}

const candleCache = new Map<string, { ts: number; payload: { candles: Candle[]; source: string } }>();
const FRESH_MS = 10_000;
const STALE_MS = 120_000;

export const fetchCandles = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => InputSchema.parse(data))
  .handler(async ({ data }): Promise<{ candles: Candle[]; source: string; error?: string }> => {
    const { pair } = data;
    const limit = data.limit ?? 120;
    const cacheKey = `${pair}:${limit}`;
    const cached = candleCache.get(cacheKey);
    if (cached && Date.now() - cached.ts < FRESH_MS) {
      return cached.payload;
    }

    const errors: string[] = [];
    let result: { candles: Candle[]; source: string } | null = null;

    const binanceSym = toBinanceSymbol(pair);
    if (binanceSym) {
      const cgId = toCoingeckoId(pair);
      result = await tryChain([
        { name: "binance", run: () => fetchBinanceSpot(binanceSym, limit) },
        { name: "binance-futures", run: () => fetchBinanceFutures(binanceSym, limit) },
        { name: "bybit", run: () => fetchBybit(binanceSym, limit) },
        ...(cgId ? [{ name: "coingecko", run: () => fetchCoingecko(cgId) }] : []),
      ], errors);
    } else {
      const metal = isMetal(pair);
      const fx = isForex(pair);
      if (metal) {
        result = await tryChain([
          { name: "twelvedata", run: () => fetchTwelveData(metal.td, limit) },
          { name: "yahoo", run: () => fetchYahoo(metal.yahoo) },
        ], errors);
      } else if (fx) {
        result = await tryChain([
          { name: "twelvedata", run: () => fetchTwelveData(`${fx.from}/${fx.to}`, limit) },
          { name: "yahoo", run: () => fetchYahoo(yahooForexSym(fx.from, fx.to)) },
        ], errors);
      } else {
        return { candles: [], source: "none", error: `Unsupported pair: ${pair}` };
      }
    }

    if (result) {
      candleCache.set(cacheKey, { ts: Date.now(), payload: result });
      return result;
    }

    // Stale cache fallback (up to 2 minutes)
    if (cached && Date.now() - cached.ts < STALE_MS) {
      console.warn(`[candles] all APIs failed for ${pair}, serving stale cache`);
      return { ...cached.payload, source: cached.payload.source + "-cached" };
    }

    console.error(`[candles] all sources failed for ${pair}:`, errors.join(" | "));
    return { candles: [], source: "none", error: "Market data unavailable. Please try again." };
  });
