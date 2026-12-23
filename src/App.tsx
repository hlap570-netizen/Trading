"use client";

import { useEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent } from "react";
import type { User } from "@supabase/supabase-js";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { getSupabaseClient, isSupabaseConfigured, serializeAccount } from "./supabase";
import {
  assets,
  createAccount,
  placePaperOrder,
  type Account,
  type Asset,
  type OrderSide,
  type PaperOrder,
  type Position,
} from "./trading";
import type { OkxPortfolioSnapshot } from "./okx-portfolio";
import {
  getOkxInstrument,
  mergeOkxCandle,
  okxBars,
  parseOkxCandle,
  parseOkxMarketSnapshot,
  type OkxBar,
  type OkxCandle,
} from "./okx-market";

const storageKey = "northstar-paper-account";
const accountLoadMessage =
  "Your paper account could not be loaded from Supabase. Confirm the paper_accounts migration has been applied, then try again.";

function isAccount(value: unknown): value is Account {
  if (!value || typeof value !== "object") return false;
  const account = value as Partial<Account>;
  return (
    typeof account.cash === "number" &&
    Number.isFinite(account.cash) &&
    Array.isArray(account.positions) &&
    account.positions.every((position: unknown) => {
      if (!position || typeof position !== "object") return false;
      const item = position as Partial<Position>;
      return typeof item.symbol === "string" &&
        typeof item.quantity === "number" && Number.isFinite(item.quantity) &&
        typeof item.averagePrice === "number" && Number.isFinite(item.averagePrice);
    }) &&
    Array.isArray(account.orders) &&
    account.orders.every((order: unknown) => {
      if (!order || typeof order !== "object") return false;
      const item = order as Partial<PaperOrder>;
      return typeof item.id === "string" &&
        typeof item.symbol === "string" &&
        (item.side === "buy" || item.side === "sell") &&
        typeof item.quantity === "number" && Number.isFinite(item.quantity) &&
        typeof item.price === "number" && Number.isFinite(item.price) &&
        typeof item.total === "number" && Number.isFinite(item.total) &&
        item.status === "filled" &&
        typeof item.createdAt === "string";
    })
  );
}

function readSavedAccount(key = storageKey): { account: Account; warning: string; found: boolean } {
  try {
    const stored = window.localStorage.getItem(key);
    if (!stored) return { account: createAccount(), warning: "", found: false };

    const account: unknown = JSON.parse(stored);
    if (!isAccount(account)) throw new Error("Saved account data has an unexpected format.");
    return { account, warning: "", found: true };
  } catch (error) {
    console.error("Could not load the saved paper-trading account.", error);
    return {
      account: createAccount(),
      warning: "Saved account data could not be loaded. A fresh demo account is being used.",
      found: false,
    };
  }
}

function formatPrice(price: number, symbol: string): string {
  const decimals = symbol.endsWith("USD") && (symbol.startsWith("EUR") || symbol.startsWith("GBP")) ? 4 : 2;
  return price.toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

function formatMoney(value: number): string {
  return value.toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function formatQuantity(value: number): string {
  return value.toLocaleString("en-US", { maximumFractionDigits: 6 });
}

function formatBtc(value: number): string {
  return value.toLocaleString("en-US", { maximumFractionDigits: 8 });
}

function formatChartPrice(value: number): string {
  const decimals = value >= 100 ? 2 : value >= 1 ? 4 : 6;
  return value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: decimals });
}

function formatChartTime(timestamp: number, bar: OkxBar): string {
  const date = new Date(timestamp);
  if (bar === "1D") {
    return `${String(date.getUTCMonth() + 1).padStart(2, "0")}/${String(date.getUTCDate()).padStart(2, "0")}`;
  }
  return `${String(date.getUTCHours()).padStart(2, "0")}:${String(date.getUTCMinutes()).padStart(2, "0")}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isOkxPortfolioSnapshot(value: unknown): value is OkxPortfolioSnapshot {
  if (!isRecord(value) || !isRecord(value.balances) || !isRecord(value.position)) return false;
  const balances = value.balances;
  const position = value.position;
  const isFiniteNumber = (item: unknown) => typeof item === "number" && Number.isFinite(item);
  const isBalance = (item: unknown) =>
    isRecord(item) && isFiniteNumber(item.total) && isFiniteNumber(item.available);

  return (
    isBalance(balances.BTC) &&
    isBalance(balances.USDT) &&
    isFiniteNumber(value.marketPrice) &&
    isFiniteNumber(value.updatedAt) &&
    isFiniteNumber(position.quantity) &&
    isFiniteNumber(position.marketValue) &&
    (position.averageEntryPrice === null || isFiniteNumber(position.averageEntryPrice)) &&
    (position.unrealizedPnl === null || isFiniteNumber(position.unrealizedPnl)) &&
    typeof position.costBasisAvailable === "boolean" &&
    Array.isArray(value.fills) &&
    value.fills.every((fill: unknown) =>
      isRecord(fill) &&
      typeof fill.tradeId === "string" &&
      typeof fill.orderId === "string" &&
      (fill.side === "buy" || fill.side === "sell") &&
      isFiniteNumber(fill.size) &&
      isFiniteNumber(fill.price) &&
      isFiniteNumber(fill.fee) &&
      typeof fill.feeCurrency === "string" &&
      typeof fill.timestamp === "string",
    )
  );
}

function responseError(value: unknown, fallback: string): string {
  return isRecord(value) && typeof value.error === "string" ? value.error : fallback;
}

async function getSupabaseAccessToken(): Promise<string> {
  const { data, error } = await getSupabaseClient().auth.getSession();
  if (error) throw error;
  if (!data.session?.access_token) {
    throw new Error("Your sign-in session has expired. Please sign in again.");
  }
  return data.session.access_token;
}

function App() {
  const router = useRouter();
  const [account, setAccount] = useState<Account>(createAccount);
  const [storageWarning, setStorageWarning] = useState("");
  const [selectedSymbol, setSelectedSymbol] = useState(assets[0].symbol);
  const [side, setSide] = useState<OrderSide>("buy");
  const [quantity, setQuantity] = useState("1");
  const [notice, setNotice] = useState("");
  const [tradeTicketOpen, setTradeTicketOpen] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [authError, setAuthError] = useState("");
  const [accountOwnerId, setAccountOwnerId] = useState<string | null>(null);
  const [accountLoadError, setAccountLoadError] = useState("");
  const [accountReload, setAccountReload] = useState(0);
  const [legacyAccountOwnerId, setLegacyAccountOwnerId] = useState<string | null>(null);
  const [okxConfigured, setOkxConfigured] = useState(false);
  const [okxStatus, setOkxStatus] = useState("NOT CONFIGURED");
  const [okxAccountConnected, setOkxAccountConnected] = useState(false);
  const [okxPortfolio, setOkxPortfolio] = useState<OkxPortfolioSnapshot | null>(null);
  const [okxPortfolioLoading, setOkxPortfolioLoading] = useState(false);
  const [okxPortfolioError, setOkxPortfolioError] = useState("");
  const [okxPortfolioRefresh, setOkxPortfolioRefresh] = useState(0);
  const saveQueue = useRef<Promise<void>>(Promise.resolve());

  useEffect(() => {
    let active = true;
    void fetch("/api/okx/status", { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error("OKX status request failed.");
        return response.json() as Promise<{
          configured: boolean;
          tradePermission: boolean;
          accountConnected: boolean;
        }>;
      })
      .then((status) => {
        if (!active) return;
        setOkxConfigured(status.configured);
        setOkxAccountConnected(status.accountConnected);
        if (status.configured) setOkxStatus("DEMO CONNECTED");
        else if (status.tradePermission === false) setOkxStatus("READ ONLY");
        else if (status.accountConnected === false) setOkxStatus("ACCOUNT CHECK FAILED");
        else setOkxStatus("NOT CONFIGURED");
      })
      .catch((error: unknown) => {
        if (active) {
          console.error("Could not load OKX status.", error);
          setOkxConfigured(false);
          setOkxAccountConnected(false);
        }
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!user || !okxAccountConnected) {
      setOkxPortfolio(null);
      setOkxPortfolioError("");
      setOkxPortfolioLoading(false);
      return;
    }

    let active = true;
    let inFlight = false;
    let hasLoaded = false;

    async function loadPortfolio() {
      if (inFlight) return;
      inFlight = true;
      if (!hasLoaded) setOkxPortfolioLoading(true);

      try {
        const accessToken = await getSupabaseAccessToken();
        const response = await fetch("/api/okx/account", {
          headers: { Authorization: `Bearer ${accessToken}` },
          cache: "no-store",
        });
        const payload: unknown = await response.json();
        if (!response.ok) throw new Error(responseError(payload, "OKX demo account sync failed."));
        if (!isOkxPortfolioSnapshot(payload)) throw new Error("OKX returned an invalid portfolio snapshot.");

        if (active) {
          setOkxPortfolio(payload);
          setOkxPortfolioError("");
        }
      } catch (error) {
        if (active) {
          console.error("Could not sync the OKX demo account.", error);
          setOkxPortfolioError(error instanceof Error ? error.message : "OKX demo account sync failed.");
        }
      } finally {
        inFlight = false;
        hasLoaded = true;
        if (active) setOkxPortfolioLoading(false);
      }
    }

    void loadPortfolio();
    const interval = window.setInterval(() => void loadPortfolio(), 15_000);
    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, [user, okxAccountConnected, okxPortfolioRefresh]);

  useEffect(() => {
    if (!tradeTicketOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setTradeTicketOpen(false);
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [tradeTicketOpen]);

  useEffect(() => {
    if (!isSupabaseConfigured) return;

    let active = true;
    const supabase = getSupabaseClient();
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!active) return;
      setUser(session?.user ?? null);
      setAuthError("");
    });

    void supabase.auth.getSession().then(({ data, error }) => {
      if (!active) return;
      if (error) {
        console.error("Could not restore the Supabase session.", error);
        setAuthError("Your sign-in session could not be restored. Please try again.");
      } else {
        setUser(data.session?.user ?? null);
      }
    }).catch((error: unknown) => {
      if (!active) return;
      console.error("Could not restore the Supabase session.", error);
      setAuthError("Your sign-in session could not be restored. Please try again.");
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!user) {
      setAccount(createAccount());
      setStorageWarning("");
      setAccountOwnerId(null);
      setAccountLoadError("");
      setLegacyAccountOwnerId(null);
      return;
    }

    const authenticatedUser = user;
    let active = true;
    setAccountOwnerId(null);
    setAccountLoadError("");
    setLegacyAccountOwnerId(null);

    async function loadAccount() {
      try {
        const { data, error } = await getSupabaseClient()
          .from("paper_accounts")
          .select("account")
          .eq("user_id", authenticatedUser.id)
          .maybeSingle();

        if (error) throw error;

        let nextAccount: Account;
        let nextWarning = "";
        let migrateLegacyAccount = false;

        if (data) {
          if (!isAccount(data.account)) {
            throw new Error("The saved cloud account has an unexpected format.");
          }
          nextAccount = data.account;
        } else {
          const userAccount = readSavedAccount(`${storageKey}:${authenticatedUser.id}`);
          const savedAccount = userAccount.found ? userAccount : readSavedAccount();
          nextAccount = savedAccount.account;
          nextWarning = savedAccount.warning;
          migrateLegacyAccount = !userAccount.found && savedAccount.found;
        }

        if (!active) return;
        setAccount(nextAccount);
        setStorageWarning(nextWarning);
        setLegacyAccountOwnerId(migrateLegacyAccount ? authenticatedUser.id : null);
        setAccountOwnerId(authenticatedUser.id);
      } catch (error) {
        if (!active) return;
        console.error("Could not load the Supabase paper account.", error);
        setAccountLoadError(accountLoadMessage);
      }
    }

    void loadAccount();
    return () => {
      active = false;
    };
  }, [user, accountReload]);

  useEffect(() => {
    if (!user || accountOwnerId !== user.id) return;

    try {
      window.localStorage.setItem(`${storageKey}:${user.id}`, JSON.stringify(account));
    } catch (error) {
      console.error("Could not save the local paper-account cache.", error);
      setStorageWarning("Browser storage is unavailable. Supabase will still sync your account.");
    }

    const accountSnapshot = account;
    const userId = user.id;
    saveQueue.current = saveQueue.current.catch(() => undefined).then(async () => {
      const { error } = await getSupabaseClient()
        .from("paper_accounts")
        .upsert({
          user_id: userId,
          account: serializeAccount(accountSnapshot),
          updated_at: new Date().toISOString(),
        }, { onConflict: "user_id" });
      if (error) throw error;

      if (legacyAccountOwnerId === userId) {
        try {
          window.localStorage.removeItem(storageKey);
          setLegacyAccountOwnerId(null);
        } catch (cacheError) {
          console.error("Could not remove the migrated local account.", cacheError);
        }
      }

      setStorageWarning("");
    }).catch((error: unknown) => {
      console.error("Could not sync the paper account to Supabase.", error);
      setStorageWarning("Changes could not be synced to Supabase. Check your connection and try again.");
    });
  }, [account, accountOwnerId, user, legacyAccountOwnerId]);

  const demoAccount = useMemo(createAccount, []);
  const visibleAccount = user ? account : demoAccount;
  const selectedAsset = assets.find((asset) => asset.symbol === selectedSymbol) ?? assets[0];
  const selectedOkxInstrument = getOkxInstrument(selectedSymbol);
  const tradeAsset = selectedSymbol === "BTCUSD" && okxPortfolio
    ? { ...selectedAsset, price: okxPortfolio.marketPrice }
    : selectedAsset;
  const portfolio = useMemo(() => {
    const positions = visibleAccount.positions.map((position) => {
      const asset = assets.find((item) => item.symbol === position.symbol);
      const currentPrice = asset?.price ?? position.averagePrice;
      return {
        ...position,
        name: asset?.name ?? position.symbol,
        currentPrice,
        marketValue: currentPrice * position.quantity,
        profitLoss: (currentPrice - position.averagePrice) * position.quantity,
      };
    });
    const positionsValue = positions.reduce((total, position) => total + position.marketValue, 0);
    const unrealized = positions.reduce((total, position) => total + position.profitLoss, 0);
    return {
      positions,
      positionsValue,
      unrealized,
      equity: visibleAccount.cash + positionsValue,
    };
  }, [visibleAccount]);

  if (user && accountLoadError) {
    return (
      <main className="auth-screen">
        <section className="auth-card" aria-labelledby="account-error-title">
          <h1 id="account-error-title">Could not load your account</h1>
          <p className="auth-error" role="alert">{accountLoadError}</p>
          <button className="auth-submit" onClick={() => setAccountReload((attempt) => attempt + 1)}>
            Try again
          </button>
        </section>
      </main>
    );
  }

  if (user && accountOwnerId !== user.id) {
    return <div className="auth-screen"><p className="auth-loading">Loading your paper account…</p></div>;
  }

  async function submitOrder(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!user) {
      router.push("/login");
      return;
    }

    if (selectedSymbol === "BTCUSD" && okxConfigured) {
      try {
        const accessToken = await getSupabaseAccessToken();
        const response = await fetch("/api/okx/order", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${accessToken}`,
          },
          body: JSON.stringify({
            instId: "BTC-USDT",
            side,
            ordType: "market",
            sz: quantity,
            tdMode: "cash",
          }),
        });
        const payload: unknown = await response.json();
        if (!response.ok || !isRecord(payload) || payload.ok !== true) {
          throw new Error(responseError(payload, "OKX demo order failed."));
        }
        setTradeTicketOpen(false);
        setNotice(`OKX demo ${side} submitted${typeof payload.ordId === "string" ? ` · Order ${payload.ordId}` : ""}.`);
        setOkxPortfolioRefresh((refresh) => refresh + 1);
        return;
      } catch (error) {
        console.error("Could not submit OKX demo order.", error);
        setNotice(error instanceof Error ? error.message : "OKX demo order failed.");
        return;
      }
    }

    const result = placePaperOrder(account, selectedAsset, side, Number(quantity));
    if (!result.ok) {
      setNotice(result.error);
      return;
    }

    setAccount(result.account);
    setTradeTicketOpen(false);
    setNotice(
      `${side === "buy" ? "Bought" : "Sold"} ${formatQuantity(result.order.quantity)} ${selectedAsset.symbol} at ${formatPrice(result.order.price, selectedAsset.symbol)}.`,
    );
  }

  async function signOut() {
    try {
      const { error } = await getSupabaseClient().auth.signOut();
      if (error) throw error;
    } catch (error) {
      console.error("Could not sign out of Supabase.", error);
      setNotice("Could not sign out. Please try again.");
    }
  }

  return (
    <div className="app-shell min-h-screen">
      <aside className="sidebar">
        <a className="brand" href="#overview" aria-label="GOLD FX home">
          <span className="brand-mark">G</span>
          <span>GOLD FX</span>
        </a>
        <div className="sidebar-label">WORKSPACE</div>
        <nav className="side-nav" aria-label="Main navigation">
          <a className="nav-item active" href="#overview"><span className="nav-icon">⌂</span>Overview</a>
          <a className="nav-item" href="#markets"><span className="nav-icon">◷</span>Markets</a>
          <a className="nav-item" href="#positions"><span className="nav-icon">▤</span>Portfolio</a>
          <a className="nav-item" href="#okx-portfolio"><span className="nav-icon">◎</span>OKX Demo</a>
          <a className="nav-item" href="#activity"><span className="nav-icon">↗</span>Activity</a>
        </nav>
        <div className="sidebar-bottom">
          <div className="account-card">
            <span className="account-icon">P</span>
            <div><strong>Paper account</strong><small>Simulated trading</small></div>
            <span className="status-dot" aria-label="Demo mode" />
          </div>
          <p className="sidebar-note">Paper trading stays separate from your connected OKX demo account.</p>
        </div>
      </aside>

      <main className="main-content" id="overview">
        <header className="topbar">
          <a className="brand mobile-brand" href="#overview" aria-label="GOLD FX home">
            <span className="brand-mark">G</span>
            <span>GOLD FX</span>
          </a>
          <div className="breadcrumb"><span>Workspace</span><span className="crumb-slash">/</span><strong>Overview</strong></div>
          <div className="topbar-right">
            {user ? (
              <>
                <span className="account-email">{user.email}</span>
                <button className="avatar" aria-label="Sign out" title="Sign out" onClick={signOut}>↗</button>
              </>
            ) : (
              <Link className="sign-in-link" href="/login">Sign in / Register</Link>
            )}
          </div>
        </header>

        <div className="page-content">
          {(storageWarning || notice || authError) && (
            <div className={`notice ${storageWarning || authError ? "notice-warning" : "notice-success"}`} role="status">
              <span>{storageWarning || authError || notice}</span>
              <button onClick={() => setNotice("")} aria-label="Dismiss message">×</button>
            </div>
          )}

          <section className="trade-layout" id="markets">
            <article className="panel market-panel">
              <div className="panel-header market-chart-header">
                <div><h2>OKX live market chart</h2><p>Live OKX spot candles · BTCUSD orders use Demo mode</p></div>
                <div className="market-chart-controls">
                  <label className="market-symbol-select">
                    <span>Instrument</span>
                    <select
                      value={selectedSymbol}
                      onChange={(event) => { setSelectedSymbol(event.target.value); setNotice(""); }}
                    >
                      {assets.map((asset) => (
                        <option key={asset.symbol} value={asset.symbol}>{asset.symbol} · {asset.name}</option>
                      ))}
                    </select>
                  </label>
                  <span className={`live-label ${selectedOkxInstrument ? "" : "live-label-unavailable"}`}>
                    <span className="status-dot" />{selectedOkxInstrument ? "OKX LIVE" : "NO OKX PAIR"}
                  </span>
                  {selectedSymbol === "BTCUSD" && (
                    <span className={`okx-status ${okxConfigured ? "connected" : ""}`}>
                      OKX {okxStatus}
                    </span>
                  )}
                  <button
                    className="place-trade-button"
                    type="button"
                    aria-expanded={tradeTicketOpen}
                    aria-controls="trade-ticket"
                    onClick={() => setTradeTicketOpen(true)}
                  >
                    Place trade
                  </button>
                </div>
              </div>
              <div className="market-content">
                <MarketChart asset={selectedAsset} />
              </div>
              <p className="market-disclaimer">Live candles come from OKX. BTCUSD orders use the OKX Demo account; other instruments remain paper-only.</p>
            </article>

          </section>

          {tradeTicketOpen && (
            <>
              <button
                className="trade-drawer-backdrop"
                type="button"
                aria-label="Close place trade panel"
                onClick={() => setTradeTicketOpen(false)}
              />
              <TradeTicket
                account={visibleAccount}
                isAuthenticated={Boolean(user)}
                okxConfigured={okxConfigured}
                asset={tradeAsset}
                side={side}
                quantity={quantity}
                onSideChange={(nextSide) => { setSide(nextSide); setNotice(""); }}
                onQuantityChange={setQuantity}
                onSubmit={submitOrder}
                onClose={() => setTradeTicketOpen(false)}
              />
            </>
          )}

          <section className="metrics-grid" aria-label="Portfolio summary">
            <article className="metric-card balance-card">
              <div className="metric-heading"><span>Total account value</span><span className="metric-icon">◈</span></div>
              <strong className="metric-value">{formatMoney(portfolio.equity)}</strong>
              <div className="metric-foot"><span className="neutral-change">Paper account</span><span>Starting balance {formatMoney(25000)}</span></div>
              <div className="mini-chart" aria-hidden="true"><svg viewBox="0 0 220 44" preserveAspectRatio="none"><path d="M0 33 C17 28 24 31 39 25 S62 20 73 25 S95 17 111 19 S131 26 146 16 S166 18 179 10 S205 13 220 4" /><path className="chart-fill" d="M0 33 C17 28 24 31 39 25 S62 20 73 25 S95 17 111 19 S131 26 146 16 S166 18 179 10 S205 13 220 4 V44 H0Z" /></svg></div>
            </article>
            <article className="metric-card">
              <div className="metric-heading"><span>Available cash</span><span className="metric-icon mint-icon">$</span></div>
              <strong className="metric-value">{formatMoney(visibleAccount.cash)}</strong>
              <div className="metric-foot"><span className="metric-caption">Ready to trade</span><span className="cash-track"><i style={{ width: `${Math.min(100, Math.max(0, visibleAccount.cash / 250))}%` }} /></span></div>
            </article>
            <article className="metric-card">
              <div className="metric-heading"><span>Paper positions</span><span className="metric-icon violet-icon">▤</span></div>
              <strong className="metric-value">{portfolio.positions.length}<small className="value-unit"> assets</small></strong>
              <div className="metric-foot"><span className="metric-caption">Market value</span><strong className="small-metric">{formatMoney(portfolio.positionsValue)}</strong></div>
            </article>
            <article className="metric-card">
              <div className="metric-heading"><span>Unrealized P&amp;L</span><span className="metric-icon green-icon">↗</span></div>
              <strong className={`metric-value ${portfolio.unrealized < 0 ? "negative" : ""}`}>{portfolio.unrealized >= 0 ? "+" : ""}{formatMoney(portfolio.unrealized)}</strong>
              <div className="metric-foot"><span className="metric-caption">Based on demo prices</span><span className="neutral-change">Not live data</span></div>
            </article>
          </section>

          <section className="panel okx-portfolio-panel" id="okx-portfolio" aria-labelledby="okx-portfolio-title">
            <div className="panel-header okx-portfolio-header">
              <div>
                <h2 id="okx-portfolio-title">OKX Demo Portfolio</h2>
                <p>BTC-USDT spot balances and fills · refreshes every 15 seconds</p>
              </div>
              <div className="okx-portfolio-actions">
                {okxPortfolio && <span className="okx-updated">Updated {new Date(okxPortfolio.updatedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })}</span>}
                <button
                  className="okx-refresh-button"
                  type="button"
                  onClick={() => setOkxPortfolioRefresh((refresh) => refresh + 1)}
                  disabled={!user || !okxAccountConnected || okxPortfolioLoading}
                >
                  {okxPortfolioLoading ? "Syncing…" : "Refresh"}
                </button>
              </div>
            </div>

            {!user ? (
              <p className="okx-empty-message">Sign in to view the connected OKX demo account.</p>
            ) : !okxAccountConnected ? (
              <p className="okx-empty-message" role="status">OKX account sync is unavailable ({okxStatus.toLowerCase()}). Check the OKX connection status above.</p>
            ) : okxPortfolio ? (
              <>
                {okxPortfolioError && <p className="okx-sync-warning" role="status">Refresh failed: {okxPortfolioError}. Showing the last successful sync.</p>}
                <div className="okx-balance-grid">
                  <article className="okx-balance-card">
                    <span>BTC balance</span>
                    <strong>{formatBtc(okxPortfolio.balances.BTC.total)} BTC</strong>
                    <small>{formatBtc(okxPortfolio.balances.BTC.available)} available</small>
                  </article>
                  <article className="okx-balance-card">
                    <span>USDT balance</span>
                    <strong>{formatBtc(okxPortfolio.balances.USDT.total)} USDT</strong>
                    <small>{formatBtc(okxPortfolio.balances.USDT.available)} available</small>
                  </article>
                  <article className="okx-balance-card">
                    <span>BTC market value</span>
                    <strong>{formatMoney(okxPortfolio.position.marketValue)}</strong>
                    <small>BTC-USDT · mark {formatMoney(okxPortfolio.marketPrice)}</small>
                  </article>
                  <article className="okx-balance-card">
                    <span>Unrealized P&amp;L</span>
                    <strong className={
                      okxPortfolio.position.unrealizedPnl === null
                        ? ""
                        : okxPortfolio.position.unrealizedPnl < 0 ? "negative" : "positive"
                    }>
                      {okxPortfolio.position.unrealizedPnl === null
                        ? "Unavailable"
                        : `${okxPortfolio.position.unrealizedPnl >= 0 ? "+" : ""}${formatMoney(okxPortfolio.position.unrealizedPnl)}`}
                    </strong>
                    <small>
                      {okxPortfolio.position.costBasisAvailable
                        ? "Calculated from reconciled OKX fills"
                        : "Available fill history does not reconcile to balance"}
                    </small>
                  </article>
                </div>

                <div className="okx-portfolio-grid">
                  <article className="okx-subpanel">
                    <div className="okx-subpanel-heading">
                      <h3>BTC-USDT spot holding</h3>
                      <span>{okxPortfolio.position.quantity > 0 ? "Demo balance" : "No BTC held"}</span>
                    </div>
                    {okxPortfolio.position.quantity > 0 ? (
                      <div className="table-scroll">
                        <table className="okx-holdings-table">
                          <thead><tr><th>Quantity</th><th>Avg. entry</th><th>Market price</th><th>Market value</th><th>Unrealized P&amp;L</th></tr></thead>
                          <tbody><tr>
                            <td>{formatBtc(okxPortfolio.position.quantity)} BTC</td>
                            <td>{okxPortfolio.position.averageEntryPrice === null ? "Unavailable" : formatMoney(okxPortfolio.position.averageEntryPrice)}</td>
                            <td>{formatMoney(okxPortfolio.marketPrice)}</td>
                            <td>{formatMoney(okxPortfolio.position.marketValue)}</td>
                            <td className={
                              okxPortfolio.position.unrealizedPnl === null
                                ? ""
                                : okxPortfolio.position.unrealizedPnl < 0 ? "negative" : "positive"
                            }>
                              {okxPortfolio.position.unrealizedPnl === null
                                ? "Unavailable"
                                : `${okxPortfolio.position.unrealizedPnl >= 0 ? "+" : ""}${formatMoney(okxPortfolio.position.unrealizedPnl)}`}
                            </td>
                          </tr></tbody>
                        </table>
                      </div>
                    ) : (
                      <p className="okx-empty-message">A filled OKX demo buy will appear here as a BTC spot balance.</p>
                    )}
                    <p className="okx-pnl-note">P&amp;L is shown only when the available BTC-USDT fill history reconciles with the live BTC balance.</p>
                  </article>

                  <article className="okx-subpanel">
                    <div className="okx-subpanel-heading">
                      <h3>Recent OKX fills</h3>
                      <span>BTC-USDT</span>
                    </div>
                    {okxPortfolio.fills.length === 0 ? (
                      <p className="okx-empty-message">No BTC-USDT fills found in the available OKX history.</p>
                    ) : (
                      <div className="okx-fill-list">
                        {okxPortfolio.fills.map((fill) => (
                          <div className="okx-fill-row" key={fill.tradeId}>
                            <span className={`order-side-icon ${fill.side}`}>{fill.side === "buy" ? "↙" : "↗"}</span>
                            <div className="order-description">
                              <strong>{fill.side === "buy" ? "Bought" : "Sold"} {formatBtc(fill.size)} BTC</strong>
                              <small>{formatMoney(fill.price)} · {new Date(Number(fill.timestamp)).toLocaleString()}</small>
                            </div>
                            <div className="order-total">
                              <strong>{formatMoney(fill.size * fill.price)}</strong>
                              <small>Fee {formatBtc(Math.abs(fill.fee))} {fill.feeCurrency || "—"}</small>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </article>
                </div>
              </>
            ) : okxPortfolioLoading ? (
              <p className="okx-empty-message" role="status">Syncing your OKX demo account…</p>
            ) : (
              <p className="okx-sync-warning" role="alert">{okxPortfolioError || "OKX demo portfolio has not synced yet."}</p>
            )}
          </section>

          <section className="bottom-grid">
            <article className="panel table-panel" id="positions">
              <div className="panel-header">
                <div><h2>Open positions</h2><p>Paper holdings and OKX Demo spot positions · accounts shown separately</p></div>
                <span className="count-badge">{portfolio.positions.length + (okxPortfolio && okxPortfolio.position.quantity > 0 ? 1 : 0)}</span>
              </div>
              {portfolio.positions.length === 0 && (!okxPortfolio || okxPortfolio.position.quantity <= 0) ? (
                <EmptyState title="No open positions yet" detail="A filled OKX Demo BTC buy or paper buy will appear here with its unrealized P&L." />
              ) : (
                <div className="table-scroll">
                  <table>
                    <thead><tr><th>Instrument</th><th>Units</th><th>Avg. entry</th><th>Market value</th><th>Unrealized P&amp;L</th></tr></thead>
                    <tbody>
                      {okxPortfolio && okxPortfolio.position.quantity > 0 && (
                        <tr key="okx-demo-btc">
                          <td><span className="table-asset"><span className="asset-badge small-badge" style={{ "--asset-color": assets.find((asset) => asset.symbol === "BTCUSD")?.color ?? "#7188e7" } as CSSProperties}>B</span><span><strong>BTC-USDT</strong><small>OKX Demo · Spot</small></span></span></td>
                          <td>{formatBtc(okxPortfolio.position.quantity)} BTC</td>
                          <td>{okxPortfolio.position.averageEntryPrice === null ? "Unavailable" : formatMoney(okxPortfolio.position.averageEntryPrice)}</td>
                          <td>{formatMoney(okxPortfolio.position.marketValue)}</td>
                          <td className={
                            okxPortfolio.position.unrealizedPnl === null
                              ? ""
                              : okxPortfolio.position.unrealizedPnl < 0 ? "negative" : "positive"
                          }>
                            {okxPortfolio.position.unrealizedPnl === null
                              ? "Unavailable"
                              : `${okxPortfolio.position.unrealizedPnl >= 0 ? "+" : ""}${formatMoney(okxPortfolio.position.unrealizedPnl)}`}
                          </td>
                        </tr>
                      )}
                      {portfolio.positions.map((position) => (
                        <tr key={position.symbol}>
                          <td><span className="table-asset"><span className="asset-badge small-badge" style={{ "--asset-color": assets.find((asset) => asset.symbol === position.symbol)?.color ?? "#7188e7" } as CSSProperties}>{position.symbol.slice(0, 1)}</span><span><strong>{position.symbol}</strong><small>Paper · {position.name}</small></span></span></td>
                          <td>{formatQuantity(position.quantity)}</td>
                          <td>{formatPrice(position.averagePrice, position.symbol)}</td>
                          <td>{formatMoney(position.marketValue)}</td>
                          <td className={position.profitLoss >= 0 ? "positive" : "negative"}>{position.profitLoss >= 0 ? "+" : ""}{formatMoney(position.profitLoss)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </article>

            <article className="panel activity-panel" id="activity">
              <div className="panel-header">
                <div><h2>Recent activity</h2><p>Your latest paper orders</p></div>
                <span className="activity-icon">↗</span>
              </div>
              {visibleAccount.orders.length === 0 ? (
                <EmptyState title="No activity yet" detail="Completed demo orders will show up here." />
              ) : (
                <div className="order-list">
                  {visibleAccount.orders.slice(0, 5).map((order) => (
                    <div className="order-row" key={order.id}>
                      <span className={`order-side-icon ${order.side}`}>{order.side === "buy" ? "↙" : "↗"}</span>
                      <div className="order-description"><strong>{order.side === "buy" ? "Bought" : "Sold"} {order.symbol}</strong><small>{formatQuantity(order.quantity)} units · {new Date(order.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</small></div>
                      <div className="order-total"><strong>{formatMoney(order.total)}</strong><small>Filled</small></div>
                    </div>
                  ))}
                </div>
              )}
            </article>
          </section>
          <footer className="page-footer"><span>GOLD FX</span><span>Paper portfolio and OKX demo account are separate.</span></footer>
        </div>
      </main>
      <nav className="mobile-nav" aria-label="Mobile navigation">
        <a className="mobile-nav-active" href="#overview"><span>⌂</span>Home</a>
        <a href="#markets"><span>◷</span>Markets</a>
        <a href="#positions"><span>▤</span>Portfolio</a>
        <a href="#okx-portfolio"><span>◎</span>OKX Demo</a>
        <a href="#activity"><span>↗</span>Activity</a>
      </nav>
    </div>
  );
}

function MarketChart({ asset }: { asset: Asset }) {
  const marketInstrument = getOkxInstrument(asset.symbol);
  const [bar, setBar] = useState<OkxBar>("1m");
  const [candles, setCandles] = useState<OkxCandle[]>([]);
  const [chartStatus, setChartStatus] = useState("CONNECTING");
  const [chartError, setChartError] = useState("");

  useEffect(() => {
    let active = true;
    let socket: WebSocket | null = null;
    let reconnectTimer: number | null = null;
    const channel = `candle${bar}`;

    if (!marketInstrument) {
      setCandles([]);
      setChartStatus("UNAVAILABLE");
      setChartError("");
      return () => {
        active = false;
      };
    }
    const activeInstrument = marketInstrument;

    setCandles([]);
    setChartStatus("CONNECTING");
    setChartError("");

    function scheduleReconnect() {
      if (!active || reconnectTimer !== null) return;
      reconnectTimer = window.setTimeout(() => {
        reconnectTimer = null;
        connect();
      }, 5000);
    }

    function connect() {
      if (!active) return;
      setChartStatus("CONNECTING");

      let nextSocket: WebSocket;
      try {
        nextSocket = new WebSocket("wss://wspap.okx.com/ws/v5/business");
      } catch (error) {
        console.error("Could not open the OKX market-data socket.", error);
        setChartError("OKX live feed could not connect; retrying.");
        setChartStatus("RECONNECTING");
        scheduleReconnect();
        return;
      }

      socket = nextSocket;
      nextSocket.onopen = () => {
        nextSocket.send(JSON.stringify({
          op: "subscribe",
          args: [{ channel, instId: activeInstrument.instId }],
        }));
      };
      nextSocket.onmessage = (event: MessageEvent<unknown>) => {
        if (typeof event.data !== "string" || event.data === "pong") return;

        let message: unknown;
        try {
          message = JSON.parse(event.data);
        } catch (error) {
          console.error("Could not parse an OKX market-data message.", error);
          setChartError("OKX sent an unreadable market update.");
          return;
        }
        if (!isRecord(message)) return;

        if (message.event === "error") {
          const messageText = typeof message.msg === "string" ? message.msg : "OKX rejected the live chart subscription.";
          setChartError(messageText);
          setChartStatus("ERROR");
          return;
        }
        if (message.event === "subscribe") {
          setChartError("");
          setChartStatus("LIVE");
          return;
        }
        if (
          !isRecord(message.arg) ||
          message.arg.channel !== channel ||
          message.arg.instId !== activeInstrument.instId ||
          !Array.isArray(message.data)
        ) {
          return;
        }

        const updates = message.data.map(parseOkxCandle);
        if (updates.some((candle) => candle === null)) {
          setChartError("OKX sent invalid live candle data.");
          return;
        }
        const validUpdates = updates.filter((candle): candle is OkxCandle => candle !== null);
        setCandles((current) => validUpdates.reduce(
          (result, candle) => mergeOkxCandle(result, candle),
          current,
        ));
        setChartError("");
        setChartStatus("LIVE");
      };
      nextSocket.onerror = () => {
        if (!active) return;
        setChartError("OKX live feed disconnected; retrying.");
        setChartStatus("RECONNECTING");
      };
      nextSocket.onclose = () => {
        if (!active) return;
        setChartStatus("RECONNECTING");
        scheduleReconnect();
      };
    }

    async function loadHistory() {
      try {
        const query = new URLSearchParams({ symbol: asset.symbol, bar });
        const response = await fetch(`/api/okx/market?${query}`, { cache: "no-store" });
        const payload: unknown = await response.json();
        if (!response.ok) throw new Error(responseError(payload, "Could not load OKX candle history."));
        const snapshot = parseOkxMarketSnapshot(payload);
        if (!snapshot || snapshot.instId !== activeInstrument.instId) {
          throw new Error("OKX returned an invalid market chart snapshot.");
        }
        if (active) setCandles(snapshot.candles);
      } catch (error) {
        if (!active) return;
        console.error("Could not load OKX candle history.", error);
        setChartError(error instanceof Error ? error.message : "Could not load OKX candle history.");
      }
      if (active) connect();
    }

    void loadHistory();
    return () => {
      active = false;
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      socket?.close();
    };
  }, [asset.symbol, bar, marketInstrument]);

  const lastCandle = candles[candles.length - 1];
  return (
    <div className="chart-area">
      <div className="chart-topline">
        <div>
          <span className="chart-symbol">{asset.symbol}</span>
          <span className="chart-market-name">{marketInstrument?.description ?? "No matching OKX spot pair"}</span>
        </div>
        <div className="chart-price-status">
          {lastCandle && <strong>{formatChartPrice(lastCandle.close)} USDT</strong>}
          <span className={`chart-stream-status ${chartStatus.toLowerCase()}`}><i />{chartStatus}</span>
        </div>
      </div>

      {marketInstrument ? (
        <>
          <div className="chart-toolbar">
            <div className="chart-timeframes" role="group" aria-label="Candle interval">
              {okxBars.map((interval) => (
                <button
                  key={interval}
                  type="button"
                  className={bar === interval ? "selected" : ""}
                  aria-pressed={bar === interval}
                  onClick={() => setBar(interval)}
                >
                  {interval}
                </button>
              ))}
            </div>
            <span className="chart-provider">{marketInstrument.instId} · OKX SPOT</span>
          </div>
          <div className="okx-chart-frame">
            <CandlestickSvg candles={candles} bar={bar} />
          </div>
          {chartError && <p className="chart-load-error" role="alert">{chartError}</p>}
        </>
      ) : (
        <div className="okx-chart-empty" role="status">
          <strong>Live OKX chart unavailable for {asset.symbol}</strong>
          <p>OKX spot charts are currently mapped for BTCUSD, ETHUSD, and XAUUSD (XAUT-USDT). EURUSD and GBPUSD remain paper-only.</p>
        </div>
      )}
    </div>
  );
}

function CandlestickSvg({ candles, bar }: { candles: OkxCandle[]; bar: OkxBar }) {
  if (candles.length === 0) {
    return <div className="okx-chart-empty" role="status">Waiting for OKX candle data…</div>;
  }

  const left = 12;
  const right = 900;
  const top = 16;
  const priceBottom = 336;
  const volumeTop = 368;
  const volumeBottom = 430;
  const highest = Math.max(...candles.map((candle) => candle.high));
  const lowest = Math.min(...candles.map((candle) => candle.low));
  const range = Math.max(highest - lowest, highest * 0.0001);
  const paddedHigh = highest + range * 0.04;
  const paddedLow = lowest - range * 0.04;
  const priceRange = paddedHigh - paddedLow;
  const maxVolume = Math.max(...candles.map((candle) => candle.volume), 1);
  const chartWidth = right - left;
  const step = chartWidth / candles.length;
  const bodyWidth = Math.max(2, Math.min(9, step * 0.62));
  const priceY = (value: number) => top + ((paddedHigh - value) / priceRange) * (priceBottom - top);
  const lastCandle = candles[candles.length - 1];

  return (
    <svg className="okx-candlestick-chart" viewBox="0 0 1000 450" role="img" aria-label={`Live OKX ${bar} candlestick chart`}>
      {Array.from({ length: 5 }, (_, index) => {
        const value = paddedHigh - (priceRange * index) / 4;
        const y = priceY(value);
        return (
          <g className="chart-grid-line" key={`grid-${index}`}>
            <line x1={left} x2={right} y1={y} y2={y} />
            <text x={right + 12} y={y + 3}>{formatChartPrice(value)}</text>
          </g>
        );
      })}
      {candles.map((candle, index) => {
        const x = left + step * (index + 0.5);
        const openY = priceY(candle.open);
        const closeY = priceY(candle.close);
        const isUp = candle.close >= candle.open;
        const volumeHeight = (candle.volume / maxVolume) * (volumeBottom - volumeTop);
        return (
          <g className={isUp ? "chart-candle-up" : "chart-candle-down"} key={candle.timestamp}>
            <line className="chart-wick" x1={x} x2={x} y1={priceY(candle.high)} y2={priceY(candle.low)} />
            <rect
              className="chart-candle-body"
              x={x - bodyWidth / 2}
              y={Math.min(openY, closeY)}
              width={bodyWidth}
              height={Math.max(1, Math.abs(openY - closeY))}
              rx="0.5"
            />
            <rect
              className="chart-volume-bar"
              x={x - bodyWidth / 2}
              y={volumeBottom - volumeHeight}
              width={bodyWidth}
              height={Math.max(1, volumeHeight)}
            />
          </g>
        );
      })}
      {lastCandle && (
        <>
          <line className="chart-current-price" x1={left} x2={right} y1={priceY(lastCandle.close)} y2={priceY(lastCandle.close)} />
          <rect className="chart-current-price-label" x={right + 5} y={priceY(lastCandle.close) - 9} width="86" height="18" rx="3" />
          <text className="chart-current-price-text" x={right + 10} y={priceY(lastCandle.close) + 3}>{formatChartPrice(lastCandle.close)}</text>
        </>
      )}
      {Array.from({ length: Math.min(4, candles.length) }, (_, tickIndex) => {
        const index = Math.round((candles.length - 1) * (tickIndex / Math.max(1, Math.min(4, candles.length) - 1)));
        const candle = candles[index];
        return (
          <text className="chart-time-label" key={`time-${candle.timestamp}`} x={left + step * (index + 0.5)} y="448" textAnchor="middle">
            {formatChartTime(candle.timestamp, bar)}
          </text>
        );
      })}
      <text className="chart-volume-label" x={left} y={volumeTop - 7}>VOLUME</text>
    </svg>
  );
}

function TradeTicket({
  account,
  isAuthenticated,
  okxConfigured,
  asset,
  side,
  quantity,
  onSideChange,
  onQuantityChange,
  onSubmit,
  onClose,
}: {
  account: Account;
  isAuthenticated: boolean;
  okxConfigured: boolean;
  asset: Asset;
  side: OrderSide;
  quantity: string;
  onSideChange: (side: OrderSide) => void;
  onQuantityChange: (quantity: string) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onClose: () => void;
}) {
  const numericQuantity = Number(quantity);
  const orderTotal = Number.isFinite(numericQuantity) ? asset.price * numericQuantity : 0;
  const heldQuantity = account.positions.find((position) => position.symbol === asset.symbol)?.quantity ?? 0;

  return (
    <aside className="panel ticket-panel trade-ticket-drawer" id="trade-ticket" aria-label="Place a trade">
      <div className="panel-header ticket-heading">
        <div><h2>Place a trade</h2><p>{asset.symbol === "BTCUSD" && okxConfigured ? "OKX demo order" : "Paper orders fill at demo price"}</p></div>
        <button className="ticket-close" type="button" aria-label="Close place trade panel" onClick={onClose}>×</button>
      </div>
      <form onSubmit={onSubmit}>
        <div className="side-toggle" role="group" aria-label="Order side">
          <button type="button" className={side === "buy" ? "buy-selected" : ""} onClick={() => onSideChange("buy")}>Buy</button>
          <button type="button" className={side === "sell" ? "sell-selected" : ""} onClick={() => onSideChange("sell")}>Sell</button>
        </div>
        <div className="selected-instrument">
          <span className="selected-symbol">{asset.symbol}</span>
          <span className="selected-price">{formatPrice(asset.price, asset.symbol)}</span>
        </div>
        <label className="field-label" htmlFor="order-quantity">Quantity <span>Units</span></label>
        <div className="quantity-input-wrap">
          <input
            id="order-quantity"
            type="number"
            inputMode="decimal"
            min="0.000001"
            step="any"
            value={quantity}
            onChange={(event) => onQuantityChange(event.target.value)}
            aria-label="Order quantity"
          />
          <span>{asset.symbol.slice(0, 3)}</span>
        </div>
        <div className="trade-summary">
          <span>Estimated total</span><strong>{formatMoney(orderTotal)}</strong>
        </div>
        <div className="trade-summary secondary-summary">
          <span>{side === "buy" ? "Buying power" : "Available to sell"}</span>
          <strong>{side === "buy" ? formatMoney(account.cash) : `${formatQuantity(heldQuantity)} units`}</strong>
        </div>
        <button className={`submit-trade ${side}`} type="submit">{isAuthenticated ? `${side === "buy" ? "Buy" : "Sell"} ${asset.symbol}` : "Sign in to trade"}<span>→</span></button>
        <p className="ticket-disclaimer">Demo execution only. This will not place a real order.</p>
      </form>
    </aside>
  );
}

function EmptyState({ title, detail }: { title: string; detail: string }) {
  return <div className="empty-state"><span className="empty-icon">⌁</span><strong>{title}</strong><p>{detail}</p></div>;
}

export default App;
