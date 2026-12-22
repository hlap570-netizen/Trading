import { createHmac } from "node:crypto";
import { NextResponse } from "next/server";

export const runtime = "nodejs";

export async function GET() {
  const credentialsConfigured = Boolean(
    process.env.OKX_API_KEY &&
    process.env.OKX_SECRET_KEY &&
    process.env.OKX_PASSPHRASE &&
    process.env.OKX_DEMO_TRADING === "true",
  );
  const tradePermission = process.env.OKX_TRADE_PERMISSION === "true";
  const baseUrl = process.env.OKX_API_BASE_URL || "https://www.okx.com";
  let ticker: Record<string, unknown> | null = null;
  let accountConnected = false;
  let accountError = "";

  try {
    const response = await fetch(`${baseUrl}/api/v5/market/ticker?instId=BTC-USDT`, {
      cache: "no-store",
    });
    const payload = await response.json() as { data?: Record<string, unknown>[]; msg?: string };
    if (response.ok) ticker = payload.data?.[0] ?? null;
  } catch (error) {
    console.error("Could not retrieve OKX public market status.", error);
  }

  if (credentialsConfigured) {
    const timestamp = new Date().toISOString();
    const requestPath = "/api/v5/account/balance";
    const signature = createHmac("sha256", process.env.OKX_SECRET_KEY!)
      .update(timestamp + "GET" + requestPath)
      .digest("base64");

    try {
      const response = await fetch(`${baseUrl}${requestPath}`, {
        headers: {
          "OK-ACCESS-KEY": process.env.OKX_API_KEY!,
          "OK-ACCESS-SIGN": signature,
          "OK-ACCESS-TIMESTAMP": timestamp,
          "OK-ACCESS-PASSPHRASE": process.env.OKX_PASSPHRASE!,
          "x-simulated-trading": "1",
        },
        cache: "no-store",
      });
      const payload = await response.json() as { code?: string; msg?: string };
      accountConnected = response.ok && payload.code === "0";
      if (!accountConnected) accountError = payload.msg || "OKX account validation failed.";
    } catch (error) {
      console.error("Could not validate OKX demo account.", error);
      accountError = "OKX account validation request failed.";
    }
  }

  const configured = credentialsConfigured && tradePermission && accountConnected;

  return NextResponse.json({
    configured,
    demoTrading: process.env.OKX_DEMO_TRADING === "true",
    credentialsConfigured,
    tradePermission,
    accountConnected,
    accountError,
    instId: "BTC-USDT",
    ticker,
  });
}
