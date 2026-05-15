// Mock AI signal engine combining RSI, MACD, EMA, momentum heuristics.
// Probabilistic only — for educational purposes.

export type SignalDirection = "UP" | "DOWN";

export interface SignalResult {
  direction: SignalDirection;
  confidence: number; // 0-100
  reasoning: string;
  indicators: {
    rsi: number;
    macd: number;
    ema_trend: "bullish" | "bearish" | "neutral";
    momentum: number;
  };
}

function seedRand(seed: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return () => {
    h += 0x6D2B79F5;
    let t = h;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function generateSignal(pair: string): SignalResult {
  // Tie randomness to a 60s window so background "trend" feels stable for a minute
  const minuteBucket = Math.floor(Date.now() / 60000);
  const rand = seedRand(`${pair}:${minuteBucket}`);

  const rsi = 20 + rand() * 60; // 20-80
  const macd = (rand() - 0.5) * 2; // -1..1
  const momentum = (rand() - 0.5) * 100; // -50..50
  const emaScore = (rand() - 0.5) * 2;

  // Combine signals: positive => UP, negative => DOWN
  const rsiSignal = (50 - rsi) / 30; // oversold => UP
  const score = rsiSignal * 0.35 + macd * 0.3 + emaScore * 0.2 + (momentum / 50) * 0.15;

  const direction: SignalDirection = score >= 0 ? "UP" : "DOWN";
  const confidence = Math.min(98, Math.max(58, Math.round(60 + Math.abs(score) * 35)));

  const ema_trend: "bullish" | "bearish" | "neutral" =
    emaScore > 0.3 ? "bullish" : emaScore < -0.3 ? "bearish" : "neutral";

  const parts: string[] = [];
  if (rsi < 35) parts.push(`RSI ${rsi.toFixed(1)} oversold`);
  else if (rsi > 65) parts.push(`RSI ${rsi.toFixed(1)} overbought`);
  else parts.push(`RSI ${rsi.toFixed(1)} neutral`);
  parts.push(`MACD ${macd > 0 ? "bullish crossover" : "bearish crossover"}`);
  parts.push(`EMA trend ${ema_trend}`);
  parts.push(`momentum ${momentum > 0 ? "+" : ""}${momentum.toFixed(1)}`);

  const reasoning = `${parts.join(" • ")}. Composite leans ${direction} with ${confidence}% confidence.`;

  return {
    direction,
    confidence,
    reasoning,
    indicators: { rsi, macd, ema_trend, momentum },
  };
}

// Simulated background trend strength per pair (0-100), updates every tick
export function getTrendStrength(pair: string): number {
  const tick = Math.floor(Date.now() / 3000);
  const r = seedRand(`${pair}:trend:${tick}`);
  return Math.round(r() * 100);
}