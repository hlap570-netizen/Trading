import { describe, expect, it } from "vitest";
import { assets, createAccount, placePaperOrder } from "./trading";

const gold = assets[0];

describe("paper order execution", () => {
  it("debits cash and tracks the average entry price after buys", () => {
    const first = placePaperOrder(createAccount(), gold, "buy", 2, "order-1");
    expect(first.ok).toBe(true);
    if (!first.ok) return;

    const second = placePaperOrder(first.account, gold, "buy", 1, "order-2");
    expect(second.ok).toBe(true);
    if (!second.ok) return;

    expect(second.account.cash).toBeCloseTo(25000 - gold.price * 3);
    expect(second.account.positions[0]).toMatchObject({
      symbol: gold.symbol,
      quantity: 3,
      averagePrice: gold.price,
    });
    expect(second.account.orders).toHaveLength(2);
  });

  it("rejects orders that exceed buying power or held units", () => {
    expect(placePaperOrder(createAccount(), gold, "buy", 100).ok).toBe(false);
    expect(placePaperOrder(createAccount(), gold, "sell", 1).ok).toBe(false);
  });

  it("removes a position after selling all held units", () => {
    const bought = placePaperOrder(createAccount(), gold, "buy", 1, "buy");
    if (!bought.ok) throw new Error("Expected the paper buy to succeed.");

    const sold = placePaperOrder(bought.account, gold, "sell", 1, "sell");
    expect(sold.ok).toBe(true);
    if (!sold.ok) return;

    expect(sold.account.cash).toBeCloseTo(25000);
    expect(sold.account.positions).toEqual([]);
  });
});
