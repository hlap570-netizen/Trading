export type OkxBar = "1m" | "5m" | "15m" | "1H" | "4H" | "1D";

export const okxBars: readonly OkxBar[] = ["1m", "5m", "15m", "1H", "4H", "1D"];

export interface OkxInstrument {
  instId: string;
  description: string;
}

export interface OkxCandle {
  timestamp: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface OkxMarketSnapshot {
  symbol: string;
  instId: string;
  description: string;
  candles: OkxCandle[];
  updatedAt: number;
}

const instruments: Record<string, OkxInstrument> = {
  BTCUSD: { instId: "BTC-USDT", description: "Bitcoin / USDT" },
  ETHUSD: { instId: "ETH-USDT", description: "Ethereum / USDT" },
  XAUUSD: { instId: "XAUT-USDT", description: "Tether Gold / USDT (gold-backed token)" },
};

export function getOkxInstrument(symbol: string): OkxInstrument | null {
  return instruments[symbol] ?? null;
}

export function isOkxBar(value: string | null): value is OkxBar {
  return value !== null && okxBars.some((bar) => bar === value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function numericValue(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value !== "string" || value.trim() === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export function parseOkxCandle(value: unknown): OkxCandle | null {
  const fields = Array.isArray(value)
    ? {
        timestamp: value[0],
        open: value[1],
        high: value[2],
        low: value[3],
        close: value[4],
        volume: value[5],
      }
    : isRecord(value)
      ? value
      : null;
  if (!fields) return null;

  const timestamp = numericValue(fields.timestamp);
  const open = numericValue(fields.open);
  const high = numericValue(fields.high);
  const low = numericValue(fields.low);
  const close = numericValue(fields.close);
  const volume = numericValue(fields.volume);

  if (
    timestamp === null ||
    open === null ||
    high === null ||
    low === null ||
    close === null ||
    volume === null ||
    timestamp <= 0 ||
    open <= 0 ||
    high <= 0 ||
    low <= 0 ||
    close <= 0 ||
    volume < 0 ||
    high < low
  ) {
    return null;
  }

  return { timestamp, open, high, low, close, volume };
}

export function parseOkxMarketSnapshot(value: unknown): OkxMarketSnapshot | null {
  if (
    !isRecord(value) ||
    typeof value.symbol !== "string" ||
    typeof value.instId !== "string" ||
    typeof value.description !== "string" ||
    typeof value.updatedAt !== "number" ||
    !Number.isFinite(value.updatedAt) ||
    !Array.isArray(value.candles)
  ) {
    return null;
  }

  const candles = value.candles.map(parseOkxCandle);
  if (candles.some((candle) => candle === null)) return null;

  return {
    symbol: value.symbol,
    instId: value.instId,
    description: value.description,
    candles: candles.filter((candle): candle is OkxCandle => candle !== null),
    updatedAt: value.updatedAt,
  };
}

export function mergeOkxCandle(candles: OkxCandle[], update: OkxCandle, limit = 120): OkxCandle[] {
  const updated = [...candles];
  const existingIndex = updated.findIndex((candle) => candle.timestamp === update.timestamp);
  if (existingIndex >= 0) updated[existingIndex] = update;
  else updated.push(update);

  return updated
    .sort((left, right) => left.timestamp - right.timestamp)
    .slice(-limit);
}
