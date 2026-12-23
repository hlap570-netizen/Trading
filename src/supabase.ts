import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Account } from "./trading";
import type { Database, Json } from "./database.types";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const supabasePublishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

export const isSupabaseConfigured = Boolean(supabaseUrl && supabasePublishableKey);

let client: SupabaseClient<Database> | undefined;

export function getSupabaseClient(): SupabaseClient<Database> {
  if (!supabaseUrl || !supabasePublishableKey) {
    throw new Error("Supabase URL and publishable key are required.");
  }

  client ??= createClient<Database>(supabaseUrl, supabasePublishableKey);
  return client;
}

export function serializeAccount(account: Account): Json {
  return {
    cash: account.cash,
    positions: account.positions.map((position) => ({
      symbol: position.symbol,
      quantity: position.quantity,
      averagePrice: position.averagePrice,
    })),
    orders: account.orders.map((order) => ({
      id: order.id,
      symbol: order.symbol,
      side: order.side,
      quantity: order.quantity,
      price: order.price,
      total: order.total,
      status: order.status,
      createdAt: order.createdAt,
    })),
    cashTransactions: (account.cashTransactions ?? []).map((transaction) => ({
      id: transaction.id,
      type: transaction.type,
      amount: transaction.amount,
      createdAt: transaction.createdAt,
    })),
  };
}
