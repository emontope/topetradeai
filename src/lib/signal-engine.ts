import { fetchCandles, type Candle } from "./candles.functions";
import { rsi, macd, ema, sma, bollinger, stochasticSlow, momentum, atr } from "./indicators";

export type SignalDirection = "UP" | "DOWN" | "NEUTRAL";
export type SignalTier = "STRONG" | "GOOD" | "MODERATE" | "WEAK" | "PRICE_ACTION" | "NONE";

export interface SignalResult {
  direction: SignalDirection;
  confidence: number;
  tier: SignalTier;
  tierLabel: string;
  reasoning: string;
  nextCandleTime: number;
  pair: string;
  source: string;
  indicatorsUsed: string[];
  indicators: {
    rsi: number;
    macd: number;
    macd_hist: number;
    ema_trend: "bullish" | "bearish" | "neutral";
    ema9: number;
    ema21: number;
    ema50: number;
    sma20: number;
    bb_position: number;
    stoch_rsi: number;
    momentum: number;
    atr_pct: number;
    price: number;
  };
}

type Bias = "BULLISH" | "BEARISH" | "NEUTRAL";
const last = <T,>(a: T[]) => a[a.length - 1];

/* ---------------- Indicator decisions (lenient — must rarely be NEUTRAL) ---------------- */

function emaBias(closes: number[]): { bias: Bias; e5: number; e13: number; e50: number } {
  const e5 = last(ema(closes, 5));
  const e13 = last(ema(closes, 13));
  const e50 = last(ema(closes, 50));
  // 3-line stack
  if (e5 > e13 && e13 > e50) return { bias: "BULLISH", e5, e13, e50 };
  if (e5 < e13 && e13 < e50) return { bias: "BEARISH", e5, e13, e50 };
  // 2-line agreement (fast pair)
  if (e5 > e13) return { bias: "BULLISH", e5, e13, e50 };
  if (e5 < e13) return { bias: "BEARISH", e5, e13, e50 };
  return { bias: "NEUTRAL", e5, e13, e50 };
}

function rsiBias(closes: number[]): { bias: Bias; value: number } {
  const r = rsi(closes, 14);
  const v = last(r);
  if (isNaN(v)) return { bias: "NEUTRAL", value: 50 };
  if (v > 52) return { bias: "BULLISH", value: v };
  if (v < 48) return { bias: "BEARISH", value: v };
  return { bias: "NEUTRAL", value: v };
}

function macdBias(closes: number[]): { bias: Bias; macd: number; hist: number } {
  const { macdLine, signalLine, histogram } = macd(closes, 12, 26, 9);
  const m = last(macdLine), s = last(signalLine), h = last(histogram);
  if (isNaN(m) || isNaN(s)) return { bias: "NEUTRAL", macd: 0, hist: 0 };
  if (m > s || h > 0) return { bias: "BULLISH", macd: m, hist: h };
  if (m < s || h < 0) return { bias: "BEARISH", macd: m, hist: h };
  return { bias: "NEUTRAL", macd: m, hist: h };
}

function bollingerBias(closes: number[]): { bias: Bias; pos: number } {
  const bb = bollinger(closes, 20, 2);
  const price = last(closes);
  const upper = last(bb.upper), lower = last(bb.lower), mid = last(bb.mid);
  const pos = (price - lower) / ((upper - lower) || 1);
  if (isNaN(mid)) return { bias: "NEUTRAL", pos: 0.5 };
  // Below mid → mean-reversion up bias; above mid → reversion down bias.
  // Strong overshoot flips (touching upper = momentum continuation? we keep simple)
  if (price < mid) return { bias: "BULLISH", pos };
  if (price > mid) return { bias: "BEARISH", pos };
  return { bias: "NEUTRAL", pos };
}

function stochBias(highs: number[], lows: number[], closes: number[]): { bias: Bias; k: number } {
  const { k, d } = stochasticSlow(highs, lows, closes, 14, 3, 3);
  const kc = last(k), dc = last(d);
  if (isNaN(kc) || isNaN(dc)) return { bias: "NEUTRAL", k: 50 };
  if (kc > dc) return { bias: "BULLISH", k: kc };
  if (kc < dc) return { bias: "BEARISH", k: kc };
  return { bias: "NEUTRAL", k: kc };
}

/* ---------------- Price action factors ---------------- */

function priceActionFactors(candles: Candle[], ema5Last: number) {
  const c = last(candles);
  const range = (c.high - c.low) || 1e-9;
  const body = Math.abs(c.close - c.open);
  const upperWick = c.high - Math.max(c.open, c.close);
  const lowerWick = Math.min(c.open, c.close) - c.low;

  let bull = 0, bear = 0;
  const notes: string[] = [];

  // 1. Last 3 candle direction
  const last3 = candles.slice(-3);
  const up3 = last3.filter((k) => k.close > k.open).length;
  if (up3 >= 2) { bull++; notes.push("3-bar up"); }
  else if (up3 <= 1) { bear++; notes.push("3-bar down"); }

  // 2. Candle body size (>50% of range)
  if (body / range > 0.5) {
    if (c.close > c.open) { bull++; notes.push("strong body"); }
    else { bear++; notes.push("strong body"); }
  }

  // 3. Wick rejection
  if (lowerWick > body && lowerWick / range > 0.35) { bull++; notes.push("lower-wick rejection"); }
  if (upperWick > body && upperWick / range > 0.35) { bear++; notes.push("upper-wick rejection"); }

  // 4. Price vs EMA5
  if (c.close > ema5Last) bull++;
  else if (c.close < ema5Last) bear++;

  // 5. Range expansion (current range > avg of prev 5)
  const prev5 = candles.slice(-6, -1);
  const avgRange = prev5.reduce((s, k) => s + (k.high - k.low), 0) / prev5.length;
  if (range > avgRange * 1.2) {
    if (c.close > c.open) { bull++; notes.push("range expansion"); }
    else { bear++; notes.push("range expansion"); }
  }

  // 6. Close position within range
  const closePos = (c.close - c.low) / range;
  if (closePos > 0.6) bull++;
  else if (closePos < 0.4) bear++;

  const dir: Bias = bull > bear ? "BULLISH" : bear > bull ? "BEARISH" : "NEUTRAL";
  const aligned = Math.max(bull, bear);
  return { dir, bull, bear, aligned, note: notes.slice(0, 3).join(", ") || "price action bias" };
}

/* ---------------- Master analyze ---------------- */

function analyze(candles: Candle[], pair: string, source: string): SignalResult {
  const closes = candles.map((c) => c.close);
  const highs = candles.map((c) => c.high);
  const lows = candles.map((c) => c.low);

  const e = emaBias(closes);
  const r = rsiBias(closes);
  const m = macdBias(closes);
  const b = bollingerBias(closes);
  const s = stochBias(highs, lows, closes);

  const indicators = [
    { name: "EMA", bias: e.bias },
    { name: "RSI", bias: r.bias },
    { name: "MACD", bias: m.bias },
    { name: "BB", bias: b.bias },
    { name: "Stoch", bias: s.bias },
  ];

  const bull = indicators.filter((i) => i.bias === "BULLISH");
  const bear = indicators.filter((i) => i.bias === "BEARISH");

  let direction: SignalDirection = "NEUTRAL";
  let agreeing: typeof indicators = [];
  if (bull.length > bear.length) { direction = "UP"; agreeing = bull; }
  else if (bear.length > bull.length) { direction = "DOWN"; agreeing = bear; }

  // Volatility check (only block on extreme conditions)
  const atrArr = atr(highs, lows, closes, 14);
  const price = last(closes);
  const atrPct = (last(atrArr) / price) * 100;
  const trulyFlat = atrPct < 0.005; // extremely low only

  // Stats for UI
  const bb = bollinger(closes, 20, 2);
  const bbPos = (price - last(bb.lower)) / ((last(bb.upper) - last(bb.lower)) || 1);
  const mom = last(momentum(closes, 10));
  const s20 = last(sma(closes, 20));
  const pa = priceActionFactors(candles, e.e5);

  let tier: SignalTier = "NONE";
  let confidence = 0;
  let tierLabel = "NO SIGNAL";
  let reasonParts: string[] = [];
  let usedNames: string[] = agreeing.map((i) => i.name);

  const aligned = agreeing.length;

  if (trulyFlat) {
    tier = "NONE";
    direction = "NEUTRAL";
  } else if (aligned >= 4) {
    tier = "STRONG"; tierLabel = "STRONG SIGNAL";
    confidence = aligned === 5 ? 92 : 85;
    if (pa.dir === (direction === "UP" ? "BULLISH" : "BEARISH")) confidence = Math.min(95, confidence + 3);
    reasonParts.push(`${aligned}/5 indicators aligned`);
  } else if (aligned === 3) {
    tier = "GOOD"; tierLabel = "GOOD SIGNAL";
    confidence = 72;
    if (pa.dir === (direction === "UP" ? "BULLISH" : "BEARISH")) confidence = Math.min(79, confidence + 5);
    reasonParts.push(`3/5 indicators aligned`);
  } else if (aligned === 2) {
    // confirm with last 3 candle trend
    const last3 = candles.slice(-3);
    const up3 = last3.filter((k) => k.close > k.open).length;
    const trend3Up = up3 >= 2;
    const trend3Down = up3 <= 1;
    const confirms = (direction === "UP" && trend3Up) || (direction === "DOWN" && trend3Down);
    if (confirms || pa.dir === (direction === "UP" ? "BULLISH" : "BEARISH")) {
      tier = "MODERATE"; tierLabel = "MODERATE SIGNAL";
      confidence = 60;
      reasonParts.push(`2/5 indicators + 3-candle trend confirms`);
    }
  } else if (aligned === 1) {
    // 3/5 of last 5 candles same direction?
    const last5 = candles.slice(-5);
    const up5 = last5.filter((k) => k.close > k.open).length;
    const momUp = up5 >= 3;
    const momDown = up5 <= 2;
    const confirms = (direction === "UP" && momUp) || (direction === "DOWN" && momDown);
    if (confirms) {
      tier = "WEAK"; tierLabel = "WEAK SIGNAL";
      confidence = 52;
      reasonParts.push(`1 indicator + 5-candle momentum confirms`);
    }
  }

  // Price action fallback (if no tier yet and PA has 3+ aligned factors)
  if (tier === "NONE" && !trulyFlat && pa.dir !== "NEUTRAL" && pa.aligned >= 3) {
    direction = pa.dir === "BULLISH" ? "UP" : "DOWN";
    tier = "WEAK"; tierLabel = "PRICE ACTION SIGNAL";
    confidence = Math.min(58, 50 + pa.aligned);
    usedNames = ["Price Action"];
    reasonParts.push(`Price action: ${pa.note}`);
  }

  // Last-resort fallback: use whichever side has more votes (or PA), tiny confidence
  if (tier === "NONE" && !trulyFlat) {
    let dirGuess: SignalDirection = "NEUTRAL";
    if (bull.length > bear.length) dirGuess = "UP";
    else if (bear.length > bull.length) dirGuess = "DOWN";
    else if (pa.dir === "BULLISH") dirGuess = "UP";
    else if (pa.dir === "BEARISH") dirGuess = "DOWN";
    else if (price > s20) dirGuess = "UP";
    else if (price < s20) dirGuess = "DOWN";

    if (dirGuess !== "NEUTRAL") {
      direction = dirGuess;
      tier = "WEAK"; tierLabel = "WEAK SIGNAL";
      confidence = 51;
      usedNames = agreeing.length ? agreeing.map((i) => i.name) : ["Trend bias"];
      reasonParts.push("Lean from composite + trend bias");
    }
  }

  if (tier === "NONE") {
    direction = "NEUTRAL";
    confidence = 0;
    reasonParts.push(`Market flat (ATR ${atrPct.toFixed(3)}%)`);
  }

  const now = Date.now();
  const nextCandleTime = Math.floor(now / 60000) * 60000 + 60000;

  const reasoning = tier === "NONE"
    ? `NO SIGNAL — ${reasonParts.join(", ")}.`
    : `${tierLabel} · ${reasonParts.join(" · ")} · RSI ${r.value.toFixed(1)}, MACD hist ${m.hist >= 0 ? "+" : ""}${m.hist.toFixed(4)}, ATR ${atrPct.toFixed(3)}%.`;

  return {
    direction,
    confidence,
    tier,
    tierLabel,
    reasoning,
    nextCandleTime,
    pair,
    source,
    indicatorsUsed: usedNames,
    indicators: {
      rsi: r.value,
      macd: m.macd,
      macd_hist: m.hist,
      ema_trend: e.bias === "BULLISH" ? "bullish" : e.bias === "BEARISH" ? "bearish" : "neutral",
      ema9: e.e5, ema21: e.e13, ema50: e.e50,
      sma20: s20,
      bb_position: bbPos,
      stoch_rsi: s.k,
      momentum: isNaN(mom) ? 0 : mom,
      atr_pct: atrPct,
      price,
    },
  };
}

/* ---------------- Public API + cache ---------------- */

const signalCache = new Map<string, { result: SignalResult; ts: number }>();
const CACHE_MS = 30_000;

export async function generateSignal(pair: string): Promise<SignalResult | { error: string }> {
  const cached = signalCache.get(pair);
  if (cached && Date.now() - cached.ts < CACHE_MS && cached.result.nextCandleTime > Date.now()) {
    return cached.result;
  }
  try {
    const { candles, source, error } = await fetchCandles({ data: { pair, limit: 120 } });
    if (error || candles.length < 30) {
      if (cached) return cached.result;
      return { error: "Market data unavailable. Try again." };
    }
    const result = analyze(candles, pair, source);
    signalCache.set(pair, { result, ts: Date.now() });
    return result;
  } catch {
    if (cached) return cached.result;
    return { error: "Market data unavailable. Try again." };
  }
}

export async function prefetchSignal(pair: string): Promise<void> {
  try {
    const { candles, source, error } = await fetchCandles({ data: { pair, limit: 120 } });
    if (error || candles.length < 30) return;
    const result = analyze(candles, pair, source);
    signalCache.set(pair, { result, ts: Date.now() });
  } catch { /* ignore */ }
}

export async function getTrendStrength(pair: string): Promise<number> {
  try {
    const { candles } = await fetchCandles({ data: { pair, limit: 60 } });
    if (candles.length < 30) return 50;
    const closes = candles.map((c) => c.close);
    const s = sma(closes, 20);
    const price = closes[closes.length - 1];
    const smaV = s[s.length - 1];
    const pct = ((price - smaV) / smaV) * 100;
    return Math.max(0, Math.min(100, Math.round(50 + pct * 50)));
  } catch {
    return 50;
  }
}
