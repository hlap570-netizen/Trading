import { describe, expect, it } from "vitest";
import { assets, changePaperCash, createAccount, placePaperOrder } from "./trading";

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

describe("simulated USDT cash transactions", () => {
  it("adds a deposit to the balance and records it", () => {
    const result = changePaperCash(createAccount(), "deposit", 125, "deposit-1");

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.account.cash).toBe(25125);
    expect(result.account.cashTransactions).toEqual([
      { id: "deposit-1", type: "deposit", amount: 125, createdAt: expect.any(String) },
    ]);
  });

  it("rejects invalid amounts and withdrawals above available cash", () => {
    const account = createAccount();
    expect(changePaperCash(account, "deposit", 0).ok).toBe(false);
    expect(changePaperCash(account, "deposit", Number.POSITIVE_INFINITY).ok).toBe(false);
    expect(changePaperCash(account, "withdrawal", account.cash + 1).ok).toBe(false);
  });

  it("withdraws available cash without dropping the transaction history on later trades", () => {
    const withdrawal = changePaperCash(createAccount(), "withdrawal", 100, "withdrawal-1");
    expect(withdrawal.ok).toBe(true);
    if (!withdrawal.ok) return;

    const order = placePaperOrder(withdrawal.account, gold, "buy", 1, "order-1");
    expect(order.ok).toBe(true);
    if (!order.ok) return;

    expect(order.account.cashTransactions).toEqual(withdrawal.account.cashTransactions);
    expect(order.account.cash).toBeCloseTo(25000 - 100 - gold.price);
  });
});
