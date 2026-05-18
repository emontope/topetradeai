import { fetchCandles, type Candle } from "./candles.functions";
import { rsi, macd, ema, sma, bollinger, stochasticSlow, momentum, atr } from "./indicators";

export type SignalDirection = "UP" | "DOWN" | "NEUTRAL";
export type SignalTier = "HIGH" | "MODERATE" | "LOW" | "NONE";

export interface SignalResult {
  direction: SignalDirection;
  confidence: number; // 0-100
  tier: SignalTier;
  reasoning: string;
  nextCandleTime: number; // ms timestamp of the next 1-minute candle
  pair: string;
  source: string;
  indicators: {
    rsi: number;
    macd: number;
    macd_hist: number;
    ema_trend: "bullish" | "bearish" | "neutral";
    ema9: number;   // kept for UI compat (=ema5 here)
    ema21: number;  // kept for UI compat (=ema13 here)
    ema50: number;
    sma20: number;
    bb_position: number;
    stoch_rsi: number; // kept for UI compat (= %K of classic Stoch here)
    momentum: number;
    atr_pct: number;
    price: number;
  };
}

function last<T>(a: T[]): T { return a[a.length - 1]; }
function prev<T>(a: T[]): T { return a[a.length - 2]; }
type Vote = "UP" | "DOWN" | "NONE";

/* ---------------- Per-indicator decisions ---------------- */

function emaVote(closes: number[]) {
  const e5  = last(ema(closes, 5));
  const e13 = last(ema(closes, 13));
  const e50 = last(ema(closes, 50));
  if (e5 > e13 && e13 > e50) return { vote: "UP" as Vote, e5, e13, e50 };
  if (e5 < e13 && e13 < e50) return { vote: "DOWN" as Vote, e5, e13, e50 };
  return { vote: "NONE" as Vote, e5, e13, e50 };
}

function rsiVote(closes: number[]) {
  const r = rsi(closes, 14);
  const cur = last(r), prv = prev(r);
  let vote: Vote = "NONE";
  if (!isNaN(cur)) {
    const crossUp30 = prv <= 30 && cur > 30;
    const crossDn70 = prv >= 70 && cur < 70;
    if (crossUp30 || cur > 50) vote = "UP";
    if (crossDn70 || cur < 50) vote = vote === "UP" ? "NONE" : "DOWN";
  }
  return { vote, value: cur };
}

function macdVote(closes: number[]) {
  const { macdLine, signalLine, histogram } = macd(closes, 12, 26, 9);
  const m = last(macdLine), s = last(signalLine);
  const pm = prev(macdLine), ps = prev(signalLine);
  let vote: Vote = "NONE";
  const bullCross = pm <= ps && m > s;
  const bearCross = pm >= ps && m < s;
  if (bullCross) vote = "UP";
  else if (bearCross) vote = "DOWN";
  // Persistence: if no fresh cross, lean with histogram sign + rising/falling
  else if (last(histogram) > 0 && last(histogram) > prev(histogram)) vote = "UP";
  else if (last(histogram) < 0 && last(histogram) < prev(histogram)) vote = "DOWN";
  return { vote, macd: m, hist: last(histogram) };
}

function bollingerVote(closes: number[]) {
  const bb = bollinger(closes, 20, 2);
  const price = last(closes);
  const prevPrice = prev(closes);
  const lower = last(bb.lower), upper = last(bb.upper);
  const prevLower = prev(bb.lower), prevUpper = prev(bb.upper);
  const pos = (price - lower) / ((upper - lower) || 1);
  let vote: Vote = "NONE";
  // Lower-band bounce: prev close at/below lower, current closed back above
  if (prevPrice <= prevLower * 1.001 && price > lower) vote = "UP";
  // Upper-band rejection
  else if (prevPrice >= prevUpper * 0.999 && price < upper) vote = "DOWN";
  return { vote, pos };
}

function stochVote(highs: number[], lows: number[], closes: number[]) {
  const { k, d } = stochasticSlow(highs, lows, closes, 5, 3, 3);
  const kc = last(k), dc = last(d), kp = prev(k), dp = prev(d);
  let vote: Vote = "NONE";
  if (!isNaN(kc) && !isNaN(dc) && !isNaN(kp) && !isNaN(dp)) {
    const bullCross = kp <= dp && kc > dc && kc < 25;
    const bearCross = kp >= dp && kc < dc && kc > 75;
    if (bullCross) vote = "UP";
    else if (bearCross) vote = "DOWN";
    // Mild lean if already pointing
    else if (kc > dc && kc < 80) vote = "UP";
    else if (kc < dc && kc > 20) vote = "DOWN";
  }
  return { vote, k: kc };
}

/* ---------------- Price action fallback ---------------- */

function priceAction(candles: Candle[]) {
  const closes = candles.map((c) => c.close);
  const last5 = candles.slice(-5);
  const last10 = candles.slice(-10);
  let bull = 0, bear = 0;
  const notes: string[] = [];

  // 1. Body strength on most recent candle
  const cLast = last(candles);
  const range = cLast.high - cLast.low || 1e-9;
  const body = Math.abs(cLast.close - cLast.open);
  const bodyPct = body / range;
  if (bodyPct > 0.6) {
    if (cLast.close > cLast.open) { bull++; notes.push("strong bull body"); }
    else { bear++; notes.push("strong bear body"); }
  }

  // 2. Wick rejection
  const upperWick = cLast.high - Math.max(cLast.open, cLast.close);
  const lowerWick = Math.min(cLast.open, cLast.close) - cLast.low;
  if (lowerWick > body * 1.5 && lowerWick / range > 0.4) { bull++; notes.push("lower-wick rejection"); }
  if (upperWick > body * 1.5 && upperWick / range > 0.4) { bear++; notes.push("upper-wick rejection"); }

  // 3. Last 5 momentum direction
  const drift5 = last5[last5.length - 1].close - last5[0].close;
  if (drift5 > 0) bull++; else if (drift5 < 0) bear++;

  // 4. Last 10 trend
  const drift10 = last10[last10.length - 1].close - last10[0].close;
  if (drift10 > 0) bull++; else if (drift10 < 0) bear++;

  // 5. EMA slope
  const e21 = ema(closes, 21);
  const slope = last(e21) - e21[e21.length - 4];
  if (slope > 0) bull++; else if (slope < 0) bear++;

  // 6. Micro breakout vs 5-candle high/low
  const prior5 = candles.slice(-6, -1);
  const hh = Math.max(...prior5.map((c) => c.high));
  const ll = Math.min(...prior5.map((c) => c.low));
  if (cLast.close > hh) { bull++; notes.push("micro breakout up"); }
  if (cLast.close < ll) { bear++; notes.push("micro breakout down"); }

  // 7. Support / resistance proximity (within 0.1% of recent SR)
  const proximityPct = 0.001;
  const nearSupport = Math.abs(cLast.close - ll) / cLast.close < proximityPct;
  const nearResistance = Math.abs(hh - cLast.close) / cLast.close < proximityPct;
  if (nearSupport && cLast.close > cLast.open) { bull++; notes.push("bounce at support"); }
  if (nearResistance && cLast.close < cLast.open) { bear++; notes.push("rejection at resistance"); }

  const dir: Vote = bull > bear ? "UP" : bear > bull ? "DOWN" : "NONE";
  const aligned = Math.max(bull, bear);
  const note = notes.slice(0, 3).join(", ") || (dir === "UP" ? "bullish bias" : dir === "DOWN" ? "bearish bias" : "flat");
  return { dir, bull, bear, aligned, note };
}

/* ---------------- Master analyze ---------------- */

function analyze(candles: Candle[], pair: string, source: string): SignalResult {
  const closes = candles.map((c) => c.close);
  const highs  = candles.map((c) => c.high);
  const lows   = candles.map((c) => c.low);

  const ev = emaVote(closes);
  const rv = rsiVote(closes);
  const mv = macdVote(closes);
  const bv = bollingerVote(closes);
  const sv = stochVote(highs, lows, closes);

  const votes: { name: string; vote: Vote }[] = [
    { name: "EMA",  vote: ev.vote },
    { name: "RSI",  vote: rv.vote },
    { name: "MACD", vote: mv.vote },
    { name: "BB",   vote: bv.vote },
    { name: "Stoch", vote: sv.vote },
  ];
  const upVotes   = votes.filter((v) => v.vote === "UP").length;
  const downVotes = votes.filter((v) => v.vote === "DOWN").length;

  let direction: SignalDirection = "NEUTRAL";
  let aligned = 0;
  let alignedNames: string[] = [];
  if (upVotes > downVotes)      { direction = "UP";   aligned = upVotes;   alignedNames = votes.filter(v => v.vote === "UP").map(v => v.name); }
  else if (downVotes > upVotes) { direction = "DOWN"; aligned = downVotes; alignedNames = votes.filter(v => v.vote === "DOWN").map(v => v.name); }

  // Volatility / anti-loss filters
  const atrArr = atr(highs, lows, closes, 14);
  const price = last(closes);
  const atrPct = (last(atrArr) / price) * 100;
  const tooVolatile = atrPct > 1.5;
  const tooFlat = atrPct < 0.015;

  // Indicator-derived stats kept for UI compatibility
  const rsiV = rv.value;
  const macdHist = mv.hist;
  const bb = bollinger(closes, 20, 2);
  const bbPos = (price - last(bb.lower)) / ((last(bb.upper) - last(bb.lower)) || 1);
  const mom = last(momentum(closes, 10));
  const s20 = last(sma(closes, 20));

  // ---- Tiered decision ----
  const pa = priceAction(candles);
  let tier: SignalTier = "NONE";
  let confidence = 0;
  const reasonParts: string[] = [];

  if (tooVolatile || tooFlat || direction === "NEUTRAL") {
    // try PA-only path before giving up
    if (!tooVolatile && !tooFlat && pa.aligned >= 5 && pa.dir !== "NONE") {
      direction = pa.dir as SignalDirection;
      tier = "LOW";
      confidence = Math.min(59, 50 + (pa.aligned - 5) * 2);
      reasonParts.push(`Price action ${pa.aligned} factors (${pa.note})`);
    } else {
      tier = "NONE";
      direction = "NEUTRAL";
      confidence = 0;
    }
  } else if (aligned >= 3) {
    tier = "HIGH";
    // 3→75, 4→85, 5→95 base, +0..5 from PA agreement
    const base = 75 + (aligned - 3) * 10;
    const paBoost = pa.dir === direction ? Math.min(5, pa.aligned) : 0;
    confidence = Math.min(95, base + paBoost);
    reasonParts.push(`${aligned}/5 indicators (${alignedNames.join(", ")})`);
  } else if (aligned === 2) {
    // need PA confirmation in same direction
    if (pa.dir === direction && pa.aligned >= 3) {
      tier = "MODERATE";
      confidence = Math.min(74, 60 + pa.aligned * 2);
      reasonParts.push(`${aligned}/5 indicators (${alignedNames.join(", ")}) + PA confirms (${pa.note})`);
    } else {
      tier = "NONE";
      direction = "NEUTRAL";
    }
  } else if (aligned === 1) {
    if (pa.dir === direction && pa.aligned >= 5) {
      tier = "LOW";
      confidence = Math.min(59, 50 + pa.aligned);
      reasonParts.push(`Only ${alignedNames[0]} aligned, but PA strongly supports (${pa.note})`);
    } else {
      tier = "NONE";
      direction = "NEUTRAL";
    }
  }

  if (tier === "NONE") {
    direction = "NEUTRAL";
    confidence = 0;
  }

  // Next 1m candle (clicks at 12:00:25 → 12:01:00)
  const now = Date.now();
  const nextCandleTime = Math.floor(now / 60000) * 60000 + 60000;

  const tierLabel =
    tier === "HIGH" ? "HIGH CONFIDENCE"
    : tier === "MODERATE" ? "MODERATE CONFIDENCE"
    : tier === "LOW" ? "LOW CONFIDENCE"
    : "NO SIGNAL";

  const reasoning = tier === "NONE"
    ? `NO SIGNAL — waiting for stronger confirmation. ${upVotes} up / ${downVotes} down vote(s)${tooVolatile ? ", volatility too high" : ""}${tooFlat ? ", market too flat" : ""}.`
    : `${tierLabel} · ${reasonParts.join(" · ")} · RSI ${rsiV.toFixed(1)}, MACD hist ${macdHist >= 0 ? "+" : ""}${macdHist.toFixed(4)}, ATR ${atrPct.toFixed(3)}%. Composite leans ${direction}.`;

  return {
    direction,
    confidence,
    tier,
    reasoning,
    nextCandleTime,
    pair,
    source,
    indicators: {
      rsi: rsiV,
      macd: mv.macd,
      macd_hist: macdHist,
      ema_trend: ev.vote === "UP" ? "bullish" : ev.vote === "DOWN" ? "bearish" : "neutral",
      ema9: ev.e5, ema21: ev.e13, ema50: ev.e50,
      sma20: s20,
      bb_position: bbPos,
      stoch_rsi: sv.k,
      momentum: mom,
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
  const { candles, source, error } = await fetchCandles({ data: { pair, limit: 120 } });
  if (error || candles.length < 60) {
    // Serve stale cache if present so user always sees an analyzed signal
    if (cached) return cached.result;
    return { error: error || "Not enough live candle data to analyze." };
  }
  const result = analyze(candles, pair, source);
  signalCache.set(pair, { result, ts: Date.now() });
  return result;
}

export async function prefetchSignal(pair: string): Promise<void> {
  try {
    const { candles, source, error } = await fetchCandles({ data: { pair, limit: 120 } });
    if (error || candles.length < 60) return;
    const result = analyze(candles, pair, source);
    signalCache.set(pair, { result, ts: Date.now() });
  } catch { /* ignore */ }
}

export async function getTrendStrength(pair: string): Promise<number> {
  const { candles } = await fetchCandles({ data: { pair, limit: 60 } });
  if (candles.length < 30) return 50;
  const closes = candles.map((c) => c.close);
  const s = sma(closes, 20);
  const price = closes[closes.length - 1];
  const smaV = s[s.length - 1];
  const pct = ((price - smaV) / smaV) * 100;
  return Math.max(0, Math.min(100, Math.round(50 + pct * 50)));
}
