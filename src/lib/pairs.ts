export const TRADING_PAIRS = [
  // Forex
  "EUR/USD", "GBP/USD", "USD/JPY", "AUD/USD", "USD/CAD", "USD/CHF", "NZD/USD",
  "EUR/GBP", "EUR/JPY", "GBP/JPY", "AUD/JPY", "EUR/AUD",
  // Crypto
  "BTC/USDT", "ETH/USDT", "BNB/USDT", "SOL/USDT", "XRP/USDT", "ADA/USDT",
  "DOGE/USDT", "AVAX/USDT", "MATIC/USDT",
  // OTC-style synthetic
  "EUR/USD-OTC", "GBP/USD-OTC", "USD/JPY-OTC", "AUD/CAD-OTC", "NZD/JPY-OTC",
  "BTC/USD-OTC", "ETH/USD-OTC", "GOLD-OTC", "SILVER-OTC",
] as const;

export type TradingPair = (typeof TRADING_PAIRS)[number];