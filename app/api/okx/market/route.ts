import { NextRequest, NextResponse } from "next/server";
import { getOkxInstrument, isOkxBar, parseOkxCandle, type OkxMarketSnapshot } from "../../../../src/okx-market";

export const runtime = "nodejs";

interface OkxResponse {
  code: string;
  msg: string;
  data: unknown[];
}

function parseOkxResponse(value: unknown): OkxResponse | null {
  if (
    typeof value !== "object" ||
    value === null ||
    Array.isArray(value) ||
    !("code" in value) ||
    typeof value.code !== "string" ||
    !("data" in value) ||
    !Array.isArray(value.data)
  ) {
    return null;
  }

  return {
    code: value.code,
    msg: "msg" in value && typeof value.msg === "string" ? value.msg : "",
    data: value.data,
  };
}

export async function GET(request: NextRequest) {
  const symbol = request.nextUrl.searchParams.get("symbol") || "BTCUSD";
  const bar = request.nextUrl.searchParams.get("bar") || "1m";
  const instrument = getOkxInstrument(symbol);

  if (!instrument) {
    return NextResponse.json(
      { error: "OKX live candles are available for BTCUSD, ETHUSD, and XAUUSD only." },
      { status: 400 },
    );
  }
  if (!isOkxBar(bar)) {
    return NextResponse.json({ error: "Unsupported OKX candle interval." }, { status: 400 });
  }

  const baseUrl = (process.env.OKX_API_BASE_URL || "https://www.okx.com").replace(/\/+$/, "");
  const query = new URLSearchParams({ instId: instrument.instId, bar, limit: "120" });

  try {
    const response = await fetch(`${baseUrl}/api/v5/market/candles?${query}`, { cache: "no-store" });
    const payload = parseOkxResponse(await response.json());
    if (!response.ok || !payload || payload.code !== "0") {
      throw new Error(payload?.msg || "OKX rejected the candle history request.");
    }

    const candles = payload.data.map(parseOkxCandle);
    if (candles.some((candle) => candle === null)) {
      throw new Error("OKX returned invalid candle data.");
    }
    const orderedCandles = candles
      .filter((candle): candle is NonNullable<typeof candle> => candle !== null)
      .sort((left, right) => left.timestamp - right.timestamp);
    if (orderedCandles.length === 0) throw new Error("OKX returned no candle history for this market.");

    const snapshot: OkxMarketSnapshot = {
      symbol,
      instId: instrument.instId,
      description: instrument.description,
      candles: orderedCandles,
      updatedAt: Date.now(),
    };

    return NextResponse.json(snapshot, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error(`Could not load OKX candles for ${instrument.instId}.`, error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Could not load the OKX live chart." },
      { status: 502, headers: { "Cache-Control": "no-store" } },
    );
  }
}
