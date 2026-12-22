export interface OkxBalance {
  total: number;
  available: number;
}

export interface OkxFill {
  tradeId: string;
  orderId: string;
  side: "buy" | "sell";
  size: number;
  price: number;
  fee: number;
  feeCurrency: string;
  timestamp: string;
}

export interface OkxSpotPosition {
  quantity: number;
  marketValue: number;
  averageEntryPrice: number | null;
  unrealizedPnl: number | null;
  costBasisAvailable: boolean;
}

export interface OkxPortfolioSnapshot {
  balances: {
    BTC: OkxBalance;
    USDT: OkxBalance;
  };
  marketPrice: number;
  position: OkxSpotPosition;
  fills: OkxFill[];
  updatedAt: number;
}

const fillHistoryLimit = 100;

export function calculateSpotPosition(
  balanceQuantity: number,
  fills: OkxFill[],
  marketPrice: number,
): OkxSpotPosition {
  const unavailable = {
    quantity: balanceQuantity,
    marketValue: balanceQuantity * marketPrice,
    averageEntryPrice: null,
    unrealizedPnl: null,
    costBasisAvailable: false,
  };

  if (
    !Number.isFinite(balanceQuantity) ||
    balanceQuantity < 0 ||
    !Number.isFinite(marketPrice) ||
    marketPrice <= 0 ||
    fills.length >= fillHistoryLimit
  ) {
    return unavailable;
  }

  let quantity = 0;
  let costBasis = 0;

  for (const fill of [...fills].sort((left, right) => Number(left.timestamp) - Number(right.timestamp))) {
    if (
      !Number.isFinite(fill.size) ||
      !Number.isFinite(fill.price) ||
      !Number.isFinite(fill.fee) ||
      !Number.isFinite(Number(fill.timestamp)) ||
      fill.size <= 0 ||
      fill.price <= 0
    ) {
      return unavailable;
    }
    if (fill.fee !== 0 && fill.feeCurrency !== "BTC" && fill.feeCurrency !== "USDT") return unavailable;

    const baseFee = fill.feeCurrency === "BTC" ? fill.fee : 0;
    const quoteFee = fill.feeCurrency === "USDT" ? fill.fee : 0;

    if (fill.side === "buy") {
      const receivedQuantity = fill.size + baseFee;
      if (receivedQuantity <= 0) return unavailable;
      quantity += receivedQuantity;
      costBasis += fill.size * fill.price - quoteFee;
    } else {
      const soldQuantity = fill.size - baseFee;
      if (soldQuantity <= 0 || soldQuantity > quantity + 1e-10) return unavailable;
      if (quantity === 0) return unavailable;

      const averageEntryPrice = costBasis / quantity;
      const proceeds = fill.size * fill.price + quoteFee;
      if (proceeds < 0) return unavailable;
      costBasis -= averageEntryPrice * soldQuantity;
      quantity -= soldQuantity;

      if (quantity < 1e-10) {
        quantity = 0;
        costBasis = 0;
      }
    }
  }

  const tolerance = Math.max(1e-8, balanceQuantity * 1e-6);
  if (Math.abs(quantity - balanceQuantity) > tolerance) return unavailable;
  if (balanceQuantity === 0) {
    return {
      quantity: 0,
      marketValue: 0,
      averageEntryPrice: null,
      unrealizedPnl: 0,
      costBasisAvailable: true,
    };
  }

  const averageEntryPrice = costBasis / quantity;
  if (!Number.isFinite(averageEntryPrice) || averageEntryPrice < 0) return unavailable;

  return {
    quantity: balanceQuantity,
    marketValue: balanceQuantity * marketPrice,
    averageEntryPrice,
    unrealizedPnl: (marketPrice - averageEntryPrice) * balanceQuantity,
    costBasisAvailable: true,
  };
}
