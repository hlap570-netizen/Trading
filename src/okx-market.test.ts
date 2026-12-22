import { describe, expect, it } from "vitest";
import { getOkxInstrument, mergeOkxCandle, parseOkxCandle, parseOkxMarketSnapshot } from "./okx-market";

describe("OKX live market data", () => {
  it("maps supported dashboard symbols to real OKX spot instruments", () => {
    expect(getOkxInstrument("BTCUSD")?.instId).toBe("BTC-USDT");
    expect(getOkxInstrument("ETHUSD")?.instId).toBe("ETH-USDT");
    expect(getOkxInstrument("XAUUSD")?.instId).toBe("XAUT-USDT");
    expect(getOkxInstrument("EURUSD")).toBeNull();
  });

  it("parses an OKX websocket candle and rejects malformed values", () => {
    expect(parseOkxCandle(["1797950000000", "100", "110", "95", "105", "12.5", "0", "0", "0"])).toEqual({
      timestamp: 1797950000000,
      open: 100,
      high: 110,
      low: 95,
      close: 105,
      volume: 12.5,
    });
    expect(parseOkxCandle(["bad", "1", "2", "0.5", "1.5", "3"])).toBeNull();
  });

  it("replaces an in-progress candle and appends the next candle in order", () => {
    const initial = parseOkxCandle(["1000", "10", "12", "9", "11", "5"]);
    const update = parseOkxCandle(["1000", "10", "13", "9", "12", "6"]);
    const next = parseOkxCandle(["2000", "12", "14", "11", "13", "7"]);
    if (!initial || !update || !next) throw new Error("Expected valid test candles.");

    expect(mergeOkxCandle([initial], update)).toEqual([update]);
    expect(mergeOkxCandle([initial], next)).toEqual([initial, next]);
  });

  it("validates the REST market snapshot shape", () => {
    expect(parseOkxMarketSnapshot({
      symbol: "BTCUSD",
      instId: "BTC-USDT",
      description: "Bitcoin / USDT",
      updatedAt: 1797950000000,
      candles: [{ timestamp: 1000, open: 1, high: 2, low: 0.5, close: 1.5, volume: 3 }],
    })?.candles).toHaveLength(1);
    expect(parseOkxMarketSnapshot({ symbol: "BTCUSD", candles: [] })).toBeNull();
  });
});
