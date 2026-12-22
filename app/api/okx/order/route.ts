import { createHmac } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { requireSignedInUser } from "../auth";

export const runtime = "nodejs";

interface OkxOrderBody {
  instId?: string;
  side?: "buy" | "sell";
  ordType?: "market" | "limit";
  sz?: string;
  px?: string;
  tdMode?: "cash";
}

function okxTimestamp(): string {
  return new Date().toISOString();
}

function sign(timestamp: string, method: string, requestPath: string, body: string, secret: string): string {
  return createHmac("sha256", secret)
    .update(timestamp + method + requestPath + body)
    .digest("base64");
}

export async function POST(request: NextRequest) {
  const authError = await requireSignedInUser(request);
  if (authError) return authError;

  const apiKey = process.env.OKX_API_KEY;
  const secretKey = process.env.OKX_SECRET_KEY;
  const passphrase = process.env.OKX_PASSPHRASE;
  const demoTrading = process.env.OKX_DEMO_TRADING === "true";
  const tradePermission = process.env.OKX_TRADE_PERMISSION === "true";

  if (!demoTrading) {
    return NextResponse.json(
      { error: "OKX demo trading is disabled. Live mainnet orders are not enabled." },
      { status: 403 },
    );
  }

  if (!tradePermission) {
    return NextResponse.json(
      { error: "The OKX API key is not enabled for Trade permission. Trading was blocked." },
      { status: 403 },
    );
  }

  if (!apiKey || !secretKey || !passphrase) {
    return NextResponse.json(
      { error: "OKX demo credentials are not configured." },
      { status: 503 },
    );
  }

  let body: OkxOrderBody;
  try {
    body = await request.json() as OkxOrderBody;
  } catch {
    return NextResponse.json({ error: "Invalid OKX order request." }, { status: 400 });
  }

  if (
    body.instId !== "BTC-USDT" ||
    (body.side !== "buy" && body.side !== "sell") ||
    (body.ordType !== "market" && body.ordType !== "limit") ||
    !body.sz ||
    (body.ordType === "limit" && !body.px)
  ) {
    return NextResponse.json({ error: "Invalid demo order parameters." }, { status: 400 });
  }

  const numericSize = Number(body.sz);
  if (!Number.isFinite(numericSize) || numericSize <= 0) {
    return NextResponse.json({ error: "Enter an OKX demo quantity greater than zero." }, { status: 400 });
  }

  const requestBody = JSON.stringify({
    instId: body.instId,
    tdMode: "cash",
    side: body.side,
    ordType: body.ordType,
    sz: String(numericSize),
    ...(body.ordType === "market" ? { tgtCcy: "base_ccy" } : {}),
    ...(body.ordType === "limit" ? { px: body.px } : {}),
  });
  const requestPath = "/api/v5/trade/order";
  const timestamp = okxTimestamp();
  const baseUrl = process.env.OKX_API_BASE_URL || "https://www.okx.com";

  try {
    const response = await fetch(`${baseUrl}${requestPath}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "OK-ACCESS-KEY": apiKey,
        "OK-ACCESS-SIGN": sign(timestamp, "POST", requestPath, requestBody, secretKey),
        "OK-ACCESS-TIMESTAMP": timestamp,
        "OK-ACCESS-PASSPHRASE": passphrase,
        "x-simulated-trading": "1",
      },
      body: requestBody,
      cache: "no-store",
    });
    const payload = await response.json() as {
      code?: string;
      msg?: string;
      data?: Array<{ ordId?: string; sCode?: string; sMsg?: string }>;
    };

    if (!response.ok || payload.code !== "0") {
      return NextResponse.json(
        { error: payload.msg || payload.data?.[0]?.sMsg || "OKX demo order failed." },
        { status: 502 },
      );
    }

    return NextResponse.json({
      ok: true,
      instId: body.instId,
      ordId: payload.data?.[0]?.ordId ?? null,
      side: body.side,
      ordType: body.ordType,
      size: String(numericSize),
      demo: true,
    });
  } catch (error) {
    console.error("Could not place OKX demo order.", error);
    return NextResponse.json({ error: "OKX demo order could not be submitted." }, { status: 502 });
  }
}
