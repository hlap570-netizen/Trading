import { describe, expect, it } from "vitest";
import { calculateSpotPosition, type OkxFill } from "./okx-portfolio";

const buy: OkxFill = {
  tradeId: "buy-1",
  orderId: "order-1",
  side: "buy",
  size: 0.01,
  price: 100000,
  fee: -1,
  feeCurrency: "USDT",
  timestamp: "1",
};

describe("OKX spot portfolio calculations", () => {
  it("computes remaining average cost and unrealized P&L after a partial sell", () => {
    const sell: OkxFill = {
      tradeId: "sell-1",
      orderId: "order-2",
      side: "sell",
      size: 0.002,
      price: 110000,
      fee: -0.2,
      feeCurrency: "USDT",
      timestamp: "2",
    };

    const position = calculateSpotPosition(0.008, [sell, buy], 110000);
    expect(position.quantity).toBeCloseTo(0.008);
    expect(position.averageEntryPrice).toBeCloseTo(100100);
    expect(position.unrealizedPnl).toBeCloseTo(79.2);
    expect(position.costBasisAvailable).toBe(true);
  });

  it("does not claim P&L when the available fills do not reconcile with the balance", () => {
    expect(calculateSpotPosition(0.02, [buy], 110000)).toMatchObject({
      averageEntryPrice: null,
      unrealizedPnl: null,
      costBasisAvailable: false,
    });
  });

  it("marks P&L unavailable when the fill history reaches its request limit", () => {
    const fills = Array.from({ length: 100 }, (_, index) => ({
      ...buy,
      tradeId: `buy-${index}`,
      timestamp: String(index),
    }));

    expect(calculateSpotPosition(1, fills, 110000).costBasisAvailable).toBe(false);
  });

  it("reports zero unrealized P&L for a reconciled empty balance", () => {
    expect(calculateSpotPosition(0, [], 110000)).toMatchObject({
      quantity: 0,
      unrealizedPnl: 0,
      costBasisAvailable: true,
    });
  });
});
