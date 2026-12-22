import { createHmac } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { requireSignedInUser } from "../auth";
import {
  calculateSpotPosition,
  type OkxBalance,
  type OkxFill,
  type OkxPortfolioSnapshot,
} from "../../../../src/okx-portfolio";

export const runtime = "nodejs";

interface OkxResponse {
  code: string;
  msg: string;
  data: unknown[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseOkxResponse(value: unknown): OkxResponse | null {
  if (
    !isRecord(value) ||
    typeof value.code !== "string" ||
    !Array.isArray(value.data)
  ) {
    return null;
  }

  return {
    code: value.code,
    msg: typeof value.msg === "string" ? value.msg : "",
    data: value.data,
  };
}

function parseNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value !== "string" || value.trim() === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function balanceFromDetail(detail: Record<string, unknown>): OkxBalance {
  const reportedAvailable = parseNumber(detail.availBal);
  const reportedFrozen = parseNumber(detail.frozenBal);
  const reportedTotal = parseNumber(detail.eq) ?? parseNumber(detail.cashBal);
  if (reportedAvailable === null && reportedFrozen === null && reportedTotal === null) {
    throw new Error(`OKX returned incomplete ${String(detail.ccy)} balance data.`);
  }
  const available = reportedAvailable ?? 0;
  const total = reportedTotal ?? available + (reportedFrozen ?? 0);

  return { total, available };
}

function parseBalances(data: unknown[]): { BTC: OkxBalance; USDT: OkxBalance } {
  const balances = {
    BTC: { total: 0, available: 0 },
    USDT: { total: 0, available: 0 },
  };

  const account = data[0];
  if (!isRecord(account) || !Array.isArray(account.details)) {
    throw new Error("OKX returned incomplete account balance data.");
  }

  for (const item of account.details) {
    if (!isRecord(item)) throw new Error("OKX returned an invalid account balance row.");
    if (item.ccy !== "BTC" && item.ccy !== "USDT") continue;
    const balance = balanceFromDetail(item);
    if (!Number.isFinite(balance.total) || !Number.isFinite(balance.available)) {
      throw new Error(`OKX returned an invalid ${item.ccy} balance.`);
    }
    balances[item.ccy] = balance;
  }

  return balances;
}

function parseFills(data: unknown[]): OkxFill[] {
  return data.map((item, index) => {
    if (!isRecord(item)) throw new Error("OKX returned an invalid fill record.");

    const side = item.side;
    const size = parseNumber(item.fillSz);
    const price = parseNumber(item.fillPx);
    const fee = parseNumber(item.fee);
    const timestamp = typeof item.ts === "string" ? item.ts : "";

    if (
      (side !== "buy" && side !== "sell") ||
      size === null ||
      price === null ||
      fee === null ||
      !timestamp ||
      !Number.isFinite(Number(timestamp))
    ) {
      throw new Error("OKX returned incomplete BTC-USDT fill data.");
    }

    return {
      tradeId: typeof item.tradeId === "string" ? item.tradeId : `${item.ordId ?? "fill"}-${timestamp}-${index}`,
      orderId: typeof item.ordId === "string" ? item.ordId : "",
      side,
      size,
      price,
      fee,
      feeCurrency: typeof item.feeCcy === "string" ? item.feeCcy : "",
      timestamp,
    };
  });
}

async function readOkxData(
  baseUrl: string,
  requestPath: string,
  credentials: { apiKey: string; secretKey: string; passphrase: string },
): Promise<unknown[]> {
  const timestamp = new Date().toISOString();
  const signature = createHmac("sha256", credentials.secretKey)
    .update(timestamp + "GET" + requestPath)
    .digest("base64");
  const response = await fetch(`${baseUrl}${requestPath}`, {
    headers: {
      "OK-ACCESS-KEY": credentials.apiKey,
      "OK-ACCESS-SIGN": signature,
      "OK-ACCESS-TIMESTAMP": timestamp,
      "OK-ACCESS-PASSPHRASE": credentials.passphrase,
      "x-simulated-trading": "1",
    },
    cache: "no-store",
  });
  const payload = parseOkxResponse(await response.json());

  if (!response.ok || !payload || payload.code !== "0") {
    throw new Error(payload?.msg || "OKX rejected the account sync request.");
  }

  return payload.data;
}

async function readTicker(baseUrl: string): Promise<number> {
  const response = await fetch(`${baseUrl}/api/v5/market/ticker?instId=BTC-USDT`, {
    cache: "no-store",
  });
  const payload = parseOkxResponse(await response.json());
  const ticker = payload?.data[0];
  const price = isRecord(ticker) ? parseNumber(ticker.last) : null;

  if (!response.ok || !payload || payload.code !== "0" || price === null || price <= 0) {
    throw new Error(payload?.msg || "Could not retrieve the BTC-USDT market price.");
  }

  return price;
}

export async function GET(request: NextRequest) {
  const authError = await requireSignedInUser(request);
  if (authError) return authError;

  const { OKX_API_KEY: apiKey, OKX_SECRET_KEY: secretKey, OKX_PASSPHRASE: passphrase } = process.env;
  if (process.env.OKX_DEMO_TRADING !== "true" || !apiKey || !secretKey || !passphrase) {
    return NextResponse.json({ error: "OKX Demo Trading credentials are not configured." }, { status: 503 });
  }

  const credentials = { apiKey, secretKey, passphrase };
  const baseUrl = (process.env.OKX_API_BASE_URL || "https://www.okx.com").replace(/\/+$/, "");

  try {
    const [balanceData, fillData, marketPrice] = await Promise.all([
      readOkxData(baseUrl, "/api/v5/account/balance", credentials),
      readOkxData(baseUrl, "/api/v5/trade/fills-history?instType=SPOT&instId=BTC-USDT&limit=100", credentials),
      readTicker(baseUrl),
    ]);
    const balances = parseBalances(balanceData);
    const fills = parseFills(fillData);
    const position = calculateSpotPosition(balances.BTC.total, fills, marketPrice);
    const snapshot: OkxPortfolioSnapshot = {
      balances,
      marketPrice,
      position,
      fills: [...fills].sort((left, right) => Number(right.timestamp) - Number(left.timestamp)).slice(0, 5),
      updatedAt: Date.now(),
    };

    return NextResponse.json(snapshot, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Could not sync the OKX demo portfolio.", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Could not sync the OKX demo account." },
      { status: 502, headers: { "Cache-Control": "no-store" } },
    );
  }
}
