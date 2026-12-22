import { NextResponse } from "next/server";

export const runtime = "nodejs";

export async function GET() {
  const configured = Boolean(
    process.env.OKX_API_KEY &&
    process.env.OKX_SECRET_KEY &&
    process.env.OKX_PASSPHRASE &&
    process.env.OKX_DEMO_TRADING === "true",
  );

  const baseUrl = process.env.OKX_API_BASE_URL || "https://www.okx.com";
  let ticker: Record<string, unknown> | null = null;

  try {
    const response = await fetch(`${baseUrl}/api/v5/market/ticker?instId=${encodeURIComponent("BTC-USDT")}`, {
      cache: "no-store",
    });
    const payload = await response.json() as { data?: Record<string, unknown>[]; msg?: string };
    if (response.ok) ticker = payload.data?.[0] ?? null;
  } catch (error) {
    console.error("Could not retrieve OKX public market status.", error);
  }

  return NextResponse.json({
    configured,
    demoTrading: process.env.OKX_DEMO_TRADING === "true",
    instId: "BTC-USDT",
    ticker,
  });
}
