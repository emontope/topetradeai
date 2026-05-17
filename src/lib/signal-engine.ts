import { fetchCandles, type Candle } from "./candles.functions";
import { rsi, macd, ema, sma, bollinger, stochRsi, momentum, atr } from "./indicators";

export type SignalDirection = "UP" | "DOWN" | "NEUTRAL";

export interface SignalResult {
  direction: SignalDirection;
  confidence: number; // 0-100
  reasoning: string;
  nextCandleTime: number; // ms timestamp of the next 1-minute candle
  pair: string;
  source: string;
  indicators: {
    rsi: number;
    macd: number;
    macd_hist: number;
    ema_trend: "bullish" | "bearish" | "neutral";
    ema9: number;
    ema21: number;
    ema50: number;
    sma20: number;
    bb_position: number; // 0 lower band, 1 upper band
    stoch_rsi: number;
    momentum: number;
    atr_pct: number;
    price: number;
  };
}

function last<T>(a: T[]): T { return a[a.length - 1]; }

function analyze(candles: Candle[], pair: string, source: string): SignalResult {
  const closes = candles.map((c) => c.close);
  const highs = candles.map((c) => c.high);
  const lows = candles.map((c) => c.low);

  const rsiArr = rsi(closes, 14);
  const { macdLine, histogram } = macd(closes);
  const ema9 = ema(closes, 9);
  const ema21 = ema(closes, 21);
  const ema50 = ema(closes, 50);
  const sma20 = sma(closes, 20);
  const bb = bollinger(closes, 20, 2);
  const stoch = stochRsi(closes, 14);
  const mom = momentum(closes, 10);
  const atrArr = atr(highs, lows, closes, 14);

  const price = last(closes);
  const rsiV = last(rsiArr);
  const macdV = last(macdLine);
  const histV = last(histogram);
  const e9 = last(ema9);
  const e21 = last(ema21);
  const e50 = last(ema50);
  const s20 = last(sma20);
  const bbU = last(bb.upper);
  const bbL = last(bb.lower);
  const stochV = last(stoch);
  const momV = last(mom);
  const atrV = last(atrArr);
  const atrPct = (atrV / price) * 100;
  const bbPos = (price - bbL) / (bbU - bbL || 1);

  // ----- Composite scoring (-1 .. +1) -----
  let score = 0;
  const reasons: string[] = [];

  // 1. EMA trend (weight 0.25)
  let emaTrendScore = 0;
  if (e9 > e21 && e21 > e50) { emaTrendScore = 1; reasons.push("EMA 9>21>50 bullish stack"); }
  else if (e9 < e21 && e21 < e50) { emaTrendScore = -1; reasons.push("EMA 9<21<50 bearish stack"); }
  else if (e9 > e21) { emaTrendScore = 0.4; reasons.push("EMA 9>21 short-term up"); }
  else if (e9 < e21) { emaTrendScore = -0.4; reasons.push("EMA 9<21 short-term down"); }
  score += emaTrendScore * 0.25;

  // 2. RSI (weight 0.18) — oversold = up, overbought = down, mid = direction of slope
  let rsiScore = 0;
  if (rsiV < 30) { rsiScore = 0.9; reasons.push(`RSI ${rsiV.toFixed(1)} oversold`); }
  else if (rsiV > 70) { rsiScore = -0.9; reasons.push(`RSI ${rsiV.toFixed(1)} overbought`); }
  else {
    const prevRsi = rsiArr[rsiArr.length - 2];
    rsiScore = ((rsiV - 50) / 50) * 0.5 + (rsiV - prevRsi) * 0.05;
    reasons.push(`RSI ${rsiV.toFixed(1)}`);
  }
  score += rsiScore * 0.18;

  // 3. MACD histogram (weight 0.17)
  const prevHist = histogram[histogram.length - 2];
  const macdScore = Math.tanh(histV * 50) * 0.7 + (histV > prevHist ? 0.3 : -0.3);
  score += macdScore * 0.17;
  reasons.push(`MACD hist ${histV >= 0 ? "+" : ""}${histV.toFixed(4)} ${histV > prevHist ? "rising" : "falling"}`);

  // 4. Bollinger position (weight 0.12) — touching lower = up, upper = down
  let bbScore = 0;
  if (bbPos < 0.15) { bbScore = 0.8; reasons.push("Price at lower Bollinger band"); }
  else if (bbPos > 0.85) { bbScore = -0.8; reasons.push("Price at upper Bollinger band"); }
  else bbScore = (0.5 - bbPos) * 0.5;
  score += bbScore * 0.12;

  // 5. Stochastic RSI (weight 0.10)
  let stochScore = 0;
  if (!isNaN(stochV)) {
    if (stochV < 20) stochScore = 0.7;
    else if (stochV > 80) stochScore = -0.7;
    else stochScore = (50 - stochV) / 100;
    reasons.push(`StochRSI ${stochV.toFixed(0)}`);
  }
  score += stochScore * 0.10;

  // 6. Momentum (weight 0.10)
  const momScore = Math.tanh(momV / 0.5);
  score += momScore * 0.10;
  reasons.push(`Momentum ${momV >= 0 ? "+" : ""}${momV.toFixed(2)}%`);

  // 7. Price vs SMA20 (weight 0.08)
  const smaScore = Math.tanh(((price - s20) / s20) * 200);
  score += smaScore * 0.08;

  // ----- Filters -----
  // Volatility filter: extreme volatility = unreliable
  const tooVolatile = atrPct > 1.2; // 1m candle ATR > 1.2% of price
  const tooFlat = atrPct < 0.02;

  const absScore = Math.abs(score);
  let direction: SignalDirection;
  let confidence: number;

  // Strong signal threshold + filters
  if (tooVolatile || tooFlat || absScore < 0.18) {
    direction = "NEUTRAL";
    confidence = Math.round(absScore * 100);
  } else {
    direction = score > 0 ? "UP" : "DOWN";
    // Map |score| 0.18..1 -> 60..95
    confidence = Math.min(95, Math.max(60, Math.round(60 + (absScore - 0.18) * 45)));
  }

  // Accuracy safety: require >= 70% confidence, otherwise skip
  if (direction !== "NEUTRAL" && confidence < 70) {
    direction = "NEUTRAL";
  }

  // Next candle time = floor(now/60s) + 60s
  const now = Date.now();
  const nextCandleTime = Math.floor(now / 60000) * 60000 + 60000;

  const reasoning = direction === "NEUTRAL"
    ? `Market conditions unclear — skip this trade. ${reasons.slice(0, 3).join(" • ")}.${tooVolatile ? " Volatility too high." : ""}${tooFlat ? " Market too flat." : ""}`
    : `${reasons.slice(0, 4).join(" • ")}. Composite leans ${direction} with ${confidence}% confidence.`;

  return {
    direction,
    confidence,
    reasoning,
    nextCandleTime,
    pair,
    source,
    indicators: {
      rsi: rsiV,
      macd: macdV,
      macd_hist: histV,
      ema_trend: emaTrendScore > 0.3 ? "bullish" : emaTrendScore < -0.3 ? "bearish" : "neutral",
      ema9: e9, ema21: e21, ema50: e50,
      sma20: s20,
      bb_position: bbPos,
      stoch_rsi: stochV,
      momentum: momV,
      atr_pct: atrPct,
      price,
    },
  };
}

export async function generateSignal(pair: string): Promise<SignalResult | { error: string }> {
  // Use precomputed signal if fresh (< 8s old) for instant response
  const cached = signalCache.get(pair);
  if (cached && Date.now() - cached.ts < 8000 && cached.result.nextCandleTime > Date.now()) {
    return cached.result;
  }
  const { candles, source, error } = await fetchCandles({ data: { pair, limit: 120 } });
  if (error || candles.length < 60) {
    return { error: error || "Not enough live candle data to analyze." };
  }
  const result = analyze(candles, pair, source);
  signalCache.set(pair, { result, ts: Date.now() });
  return result;
}

// Browser-side precomputed signal cache for instant UX
const signalCache = new Map<string, { result: SignalResult; ts: number }>();

export async function prefetchSignal(pair: string): Promise<void> {
  try {
    const { candles, source, error } = await fetchCandles({ data: { pair, limit: 120 } });
  if (error || candles.length < 60) {
      return;
  }
    const result = analyze(candles, pair, source);
    signalCache.set(pair, { result, ts: Date.now() });
  } catch { /* ignore */ }
}

// Lightweight trend strength for sidebar gauge (uses last close vs SMA20)
export async function getTrendStrength(pair: string): Promise<number> {
  const { candles } = await fetchCandles({ data: { pair, limit: 60 } });
  if (candles.length < 30) return 50;
  const closes = candles.map((c) => c.close);
  const s = sma(closes, 20);
  const price = closes[closes.length - 1];
  const smaV = s[s.length - 1];
  const pct = ((price - smaV) / smaV) * 100;
  // Map -1%..+1% -> 0..100
  return Math.max(0, Math.min(100, Math.round(50 + pct * 50)));
}