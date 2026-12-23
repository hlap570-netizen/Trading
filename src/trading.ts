export interface Asset {
  symbol: string;
  tradingViewSymbol: string;
  name: string;
  price: number;
  changePercent: number;
  color: string;
}

export const assets: Asset[] = [
  { symbol: "XAUUSD", tradingViewSymbol: "OANDA:XAUUSD", name: "Gold / US Dollar", price: 2652.4, changePercent: 0.82, color: "#d9a441" },
  { symbol: "EURUSD", tradingViewSymbol: "FX:EURUSD", name: "Euro / US Dollar", price: 1.0842, changePercent: 0.24, color: "#5186e8" },
  { symbol: "GBPUSD", tradingViewSymbol: "FX:GBPUSD", name: "Pound / US Dollar", price: 1.271, changePercent: -0.18, color: "#8267df" },
  { symbol: "BTCUSD", tradingViewSymbol: "COINBASE:BTCUSD", name: "Bitcoin / US Dollar", price: 96430, changePercent: 1.46, color: "#ee9b40" },
  { symbol: "ETHUSD", tradingViewSymbol: "COINBASE:ETHUSD", name: "Ethereum / US Dollar", price: 3524.8, changePercent: -0.63, color: "#7188e7" },
];

export type OrderSide = "buy" | "sell";

export interface Position {
  symbol: string;
  quantity: number;
  averagePrice: number;
}

export interface PaperOrder {
  id: string;
  symbol: string;
  side: OrderSide;
  quantity: number;
  price: number;
  total: number;
  status: "filled";
  createdAt: string;
}

export type CashTransactionType = "deposit" | "withdrawal";

export interface CashTransaction {
  id: string;
  type: CashTransactionType;
  amount: number;
  createdAt: string;
}

export interface Account {
  cash: number;
  positions: Position[];
  orders: PaperOrder[];
  cashTransactions?: CashTransaction[];
}

export type PlaceOrderResult =
  | { ok: true; account: Account; order: PaperOrder }
  | { ok: false; error: string };

export type CashTransactionResult =
  | { ok: true; account: Account; transaction: CashTransaction }
  | { ok: false; error: string };

export const startingCash = 25000;

export function createAccount(): Account {
  return { cash: startingCash, positions: [], orders: [], cashTransactions: [] };
}

export function changePaperCash(
  account: Account,
  type: CashTransactionType,
  amount: number,
  id: string = crypto.randomUUID(),
  createdAt = new Date().toISOString(),
): CashTransactionResult {
  if (!Number.isFinite(amount) || amount <= 0) {
    return { ok: false, error: "Enter an amount greater than zero." };
  }

  if (type === "withdrawal" && amount > account.cash) {
    return { ok: false, error: "Withdrawal exceeds your available paper cash." };
  }

  const cash = account.cash + (type === "deposit" ? amount : -amount);
  if (!Number.isFinite(cash) || cash < 0) {
    return { ok: false, error: "This cash transaction would make your balance invalid." };
  }

  const transaction: CashTransaction = { id, type, amount, createdAt };
  return {
    ok: true,
    account: {
      ...account,
      cash,
      cashTransactions: [transaction, ...(account.cashTransactions ?? [])],
    },
    transaction,
  };
}

export function placePaperOrder(
  account: Account,
  asset: Asset,
  side: OrderSide,
  quantity: number,
  id: string = crypto.randomUUID(),
  createdAt = new Date().toISOString(),
): PlaceOrderResult {
  if (!Number.isFinite(quantity) || quantity <= 0) {
    return { ok: false, error: "Enter a quantity greater than zero." };
  }

  const total = asset.price * quantity;
  const position = account.positions.find((item) => item.symbol === asset.symbol);

  if (side === "buy" && total > account.cash) {
    return { ok: false, error: "Not enough buying power for this order." };
  }

  if (side === "sell" && (!position || quantity > position.quantity)) {
    return { ok: false, error: "You don't hold enough units to sell." };
  }

  const nextPositions = account.positions.map((item) => ({ ...item }));

  if (side === "buy") {
    const existing = nextPositions.find((item) => item.symbol === asset.symbol);
    if (existing) {
      existing.averagePrice =
        (existing.averagePrice * existing.quantity + total) / (existing.quantity + quantity);
      existing.quantity += quantity;
    } else {
      nextPositions.push({ symbol: asset.symbol, quantity, averagePrice: asset.price });
    }
  } else {
    const existingIndex = nextPositions.findIndex((item) => item.symbol === asset.symbol);
    const existing = nextPositions[existingIndex];
    existing.quantity -= quantity;
    if (existing.quantity <= 1e-10) {
      nextPositions.splice(existingIndex, 1);
    }
  }

  const order: PaperOrder = {
    id,
    symbol: asset.symbol,
    side,
    quantity,
    price: asset.price,
    total,
    status: "filled",
    createdAt,
  };

  return {
    ok: true,
    account: {
      cash: account.cash + (side === "sell" ? total : -total),
      positions: nextPositions,
      orders: [order, ...account.orders],
      cashTransactions: [...(account.cashTransactions ?? [])],
    },
    order,
  };
}
