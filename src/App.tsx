"use client";

import { useEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent } from "react";
import type { User } from "@supabase/supabase-js";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { getSupabaseClient, isSupabaseConfigured, serializeAccount } from "./supabase";
import {
  assets,
  changePaperCash,
  createAccount,
  placePaperOrder,
  type Account,
  type Asset,
  type CashTransaction,
  type CashTransactionType,
  type OrderSide,
  type PaperOrder,
  type Position,
} from "./trading";
import type { OkxPortfolioSnapshot } from "./okx-portfolio";

const storageKey = "northstar-paper-account";
const accountLoadMessage =
  "Your paper account could not be loaded from Supabase. Confirm the paper_accounts migration has been applied, then try again.";

function isAccount(value: unknown): value is Account {
  if (!value || typeof value !== "object") return false;
  const account = value as Partial<Account>;
  return (
    typeof account.cash === "number" &&
    Number.isFinite(account.cash) &&
    account.cash >= 0 &&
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
    }) &&
    (account.cashTransactions === undefined ||
      (Array.isArray(account.cashTransactions) &&
        account.cashTransactions.every((transaction: unknown) => {
          if (!transaction || typeof transaction !== "object") return false;
          const item = transaction as Partial<CashTransaction>;
          return typeof item.id === "string" &&
            (item.type === "deposit" || item.type === "withdrawal") &&
            typeof item.amount === "number" && Number.isFinite(item.amount) && item.amount > 0 &&
            typeof item.createdAt === "string";
        })))
  );
}

function readSavedAccount(key = storageKey): { account: Account; warning: string; found: boolean } {
  try {
    const stored = window.localStorage.getItem(key);
    if (!stored) return { account: createAccount(), warning: "", found: false };

    const account: unknown = JSON.parse(stored);
    if (!isAccount(account)) throw new Error("Saved account data has an unexpected format.");
    return {
      account: { ...account, cashTransactions: account.cashTransactions ?? [] },
      warning: "",
      found: true,
    };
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

function formatUsdt(value: number): string {
  return `${value.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 6,
  })} USDT`;
}

function formatQuantity(value: number): string {
  return value.toLocaleString("en-US", { maximumFractionDigits: 6 });
}

function formatBtc(value: number): string {
  return value.toLocaleString("en-US", { maximumFractionDigits: 8 });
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
  const [cashAction, setCashAction] = useState<CashTransactionType | null>(null);
  const [cashAmount, setCashAmount] = useState("");
  const [cashError, setCashError] = useState("");
  const [user, setUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(isSupabaseConfigured);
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
      setAuthLoading(false);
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
      setAuthLoading(false);
    }).catch((error: unknown) => {
      if (!active) return;
      console.error("Could not restore the Supabase session.", error);
      setAuthError("Your sign-in session could not be restored. Please try again.");
      setAuthLoading(false);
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
          const savedAccount: unknown = data.account;
          if (!isAccount(savedAccount)) {
            throw new Error("The saved cloud account has an unexpected format.");
          }
          nextAccount = {
            ...savedAccount,
            cashTransactions: savedAccount.cashTransactions ?? [],
          };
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

  function openCashAction(action: CashTransactionType) {
    if (!user) {
      router.push("/login");
      return;
    }

    setCashError("");
    setCashAmount("");
    setCashAction(action);
  }

  function openMobileCashAction(action: CashTransactionType) {
    if (!user) {
      router.push("/login");
      return;
    }

    openCashAction(action);
    document.getElementById("cash-management")?.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  function submitCashTransaction(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!user) {
      router.push("/login");
      return;
    }
    if (!cashAction) {
      setCashError("Choose deposit or withdrawal.");
      return;
    }

    const amount = Number(cashAmount);
    const result = changePaperCash(account, cashAction, amount);
    if (!result.ok) {
      setCashError(result.error);
      return;
    }

    setAccount(result.account);
    setCashAction(null);
    setCashAmount("");
    setCashError("");
    setNotice(
      `${cashAction === "deposit" ? "Added" : "Withdrew"} ${formatUsdt(amount)} in your simulated account.`,
    );
  }

  async function placeOrder(orderSide: OrderSide) {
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
            side: orderSide,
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
        setNotice(`OKX demo ${orderSide} submitted${typeof payload.ordId === "string" ? ` · Order ${payload.ordId}` : ""}.`);
        setOkxPortfolioRefresh((refresh) => refresh + 1);
        return;
      } catch (error) {
        console.error("Could not submit OKX demo order.", error);
        setNotice(error instanceof Error ? error.message : "OKX demo order failed.");
        return;
      }
    }

    const result = placePaperOrder(account, selectedAsset, orderSide, Number(quantity));
    if (!result.ok) {
      setNotice(result.error);
      return;
    }

    setAccount(result.account);
    setTradeTicketOpen(false);
    setNotice(
      `${orderSide === "buy" ? "Bought" : "Sold"} ${formatQuantity(result.order.quantity)} ${selectedAsset.symbol} at ${formatPrice(result.order.price, selectedAsset.symbol)}.`,
    );
  }

  function submitOrder(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void placeOrder(side);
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
          <a className="nav-item" href="#cash-management"><span className="nav-icon">$</span>USDT funds</a>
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

          <div className="mobile-funds-bar" aria-label="Simulated USDT balance">
            <div className="mobile-funds-balance">
              <span>PAPER BALANCE</span>
              <strong>{formatUsdt(visibleAccount.cash)}</strong>
            </div>
            <div className="mobile-funds-actions">
              <button type="button" onClick={() => openMobileCashAction("deposit")} disabled={authLoading}>
                Deposit
              </button>
              <button type="button" onClick={() => openMobileCashAction("withdrawal")} disabled={authLoading}>
                Withdraw
              </button>
            </div>
          </div>

          <section className="trade-layout" id="markets">
            <article className="panel market-panel">
              <div className="panel-header market-chart-header">
                <div><h2>Market chart</h2><p>TradingView data · BTCUSD trades use OKX Demo when connected</p></div>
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
                  <span className="live-label"><span className="status-dot" />TRADINGVIEW</span>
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
                    disabled={authLoading}
                    onClick={() => {
                      if (!user) {
                        router.push("/login");
                        return;
                      }
                      setTradeTicketOpen(true);
                    }}
                  >
                    {authLoading ? "Checking sign-in…" : user ? "Place trade" : "Sign in to trade"}
                  </button>
                </div>
              </div>
              <div className="market-content">
                <MarketChart asset={selectedAsset} />
              </div>
              <p className="market-disclaimer">TradingView chart data may be delayed. BTCUSD OKX demo trades are separate from your paper account.</p>
            </article>

          </section>

          <section className="mobile-order-panel" aria-label="Quick paper order">
            <div className="mobile-order-summary">
              <div>
                <span>SIMULATED MARKET ORDER</span>
                <strong>{tradeAsset.symbol} · {tradeAsset.name}</strong>
              </div>
              <strong>{formatPrice(tradeAsset.price, tradeAsset.symbol)}</strong>
            </div>
            <label htmlFor="mobile-order-quantity">Quantity <span>{tradeAsset.symbol.slice(0, 3)}</span></label>
            <div className="mobile-quantity-field">
              <input
                id="mobile-order-quantity"
                type="number"
                inputMode="decimal"
                min="0.000001"
                step="any"
                value={quantity}
                onChange={(event) => setQuantity(event.target.value)}
              />
              <span>{tradeAsset.symbol.slice(0, 3)}</span>
            </div>
            <div className="mobile-buying-power">
              <span>Paper buying power</span>
              <strong>{formatUsdt(visibleAccount.cash)}</strong>
            </div>
            <div className="mobile-order-actions">
              <button type="button" className="mobile-buy-button" onClick={() => void placeOrder("buy")} disabled={authLoading}>
                Buy <span aria-hidden="true">↑</span>
              </button>
              <button type="button" className="mobile-sell-button" onClick={() => void placeOrder("sell")} disabled={authLoading}>
                Sell <span aria-hidden="true">↓</span>
              </button>
            </div>
            <p>{user ? "Paper trading only. No live orders or funds." : "Sign in to place paper trades."}</p>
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
              <div className="metric-foot"><span className="neutral-change">Paper account</span><span>Starting balance {formatUsdt(25000)}</span></div>
              <div className="mini-chart" aria-hidden="true"><svg viewBox="0 0 220 44" preserveAspectRatio="none"><path d="M0 33 C17 28 24 31 39 25 S62 20 73 25 S95 17 111 19 S131 26 146 16 S166 18 179 10 S205 13 220 4" /><path className="chart-fill" d="M0 33 C17 28 24 31 39 25 S62 20 73 25 S95 17 111 19 S131 26 146 16 S166 18 179 10 S205 13 220 4 V44 H0Z" /></svg></div>
            </article>
            <article className="metric-card">
              <div className="metric-heading"><span>Available cash (USDT)</span><span className="metric-icon mint-icon">$</span></div>
              <strong className="metric-value">
                {visibleAccount.cash.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 6 })}
                <small className="value-unit"> USDT</small>
              </strong>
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

          <section className="panel cash-management-panel" id="cash-management" aria-labelledby="cash-management-title">
            <div className="cash-management-header">
              <div>
                <h2 id="cash-management-title">Paper USDT account</h2>
                <p>Simulated balance only. No real funds are received or sent.</p>
              </div>
              <strong className="cash-management-balance">{formatUsdt(visibleAccount.cash)}</strong>
            </div>
            <div className="cash-management-actions">
              <button type="button" onClick={() => openCashAction("deposit")} disabled={authLoading}>
                Deposit USDT
              </button>
              <button type="button" onClick={() => openCashAction("withdrawal")} disabled={authLoading}>
                Withdraw USDT
              </button>
            </div>
            {!user && <p className="cash-management-hint">Sign in to manage your personal simulated balance.</p>}
            {cashAction && user && (
              <form className="cash-transaction-form" onSubmit={submitCashTransaction}>
                <label htmlFor="cash-amount">
                  {cashAction === "deposit" ? "Deposit amount" : "Withdrawal amount"}
                </label>
                <div className="cash-amount-field">
                  <input
                    id="cash-amount"
                    type="number"
                    inputMode="decimal"
                    min="0.01"
                    step="0.01"
                    required
                    value={cashAmount}
                    onChange={(event) => setCashAmount(event.target.value)}
                  />
                  <span>USDT</span>
                </div>
                {cashAction === "withdrawal" && (
                  <p className="cash-management-hint">Available to withdraw: {formatUsdt(visibleAccount.cash)}</p>
                )}
                {cashError && <p className="cash-transaction-error" role="alert">{cashError}</p>}
                <div className="cash-transaction-actions">
                  <button type="button" className="cash-cancel-button" onClick={() => setCashAction(null)}>
                    Cancel
                  </button>
                  <button type="submit" className="cash-confirm-button">
                    Confirm {cashAction === "deposit" ? "deposit" : "withdrawal"}
                  </button>
                </div>
              </form>
            )}
            <div className="cash-activity">
              <h3>Recent cash activity</h3>
              {(visibleAccount.cashTransactions ?? []).length === 0 ? (
                <p className="cash-management-hint">No deposits or withdrawals yet.</p>
              ) : (
                <ul>
                  {(visibleAccount.cashTransactions ?? []).slice(0, 5).map((transaction) => (
                    <li key={transaction.id}>
                      <span>
                        <strong>{transaction.type === "deposit" ? "Deposit" : "Withdrawal"}</strong>
                        <small>{new Date(transaction.createdAt).toLocaleString()}</small>
                      </span>
                      <strong className={transaction.type === "deposit" ? "positive" : "negative"}>
                        {transaction.type === "deposit" ? "+" : "-"}{formatUsdt(transaction.amount)}
                      </strong>
                    </li>
                  ))}
                </ul>
              )}
            </div>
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
  const chartContainer = useRef<HTMLDivElement>(null);
  const [chartLoadError, setChartLoadError] = useState(false);
  const [isCompact, setIsCompact] = useState(
    () => typeof window !== "undefined" && window.matchMedia("(max-width: 640px)").matches,
  );

  useEffect(() => {
    const mediaQuery = window.matchMedia("(max-width: 640px)");
    const updateLayout = () => setIsCompact(mediaQuery.matches);
    updateLayout();
    mediaQuery.addEventListener("change", updateLayout);
    return () => mediaQuery.removeEventListener("change", updateLayout);
  }, []);

  useEffect(() => {
    const container = chartContainer.current;
    if (!container) return;

    setChartLoadError(false);

    let script: HTMLScriptElement | null = null;
    let handleScriptError: (() => void) | null = null;
    const insertionFrame = window.requestAnimationFrame(() => {
      container.replaceChildren();

      const widget = document.createElement("div");
      widget.className = "tradingview-widget-container__widget";

      const attribution = document.createElement("div");
      attribution.className = "tradingview-widget-copyright";
      const attributionLink = document.createElement("a");
      attributionLink.href = `https://www.tradingview.com/chart/?symbol=${encodeURIComponent(asset.tradingViewSymbol)}`;
      attributionLink.target = "_blank";
      attributionLink.rel = "noopener nofollow";
      attributionLink.textContent = "View chart on TradingView";
      attribution.append(attributionLink);

      script = document.createElement("script");
      script.src = "https://s3.tradingview.com/external-embedding/embed-widget-advanced-chart.js";
      script.async = true;
      script.type = "text/javascript";
      script.textContent = JSON.stringify({
        allow_symbol_change: false,
        calendar: false,
        details: false,
        hide_side_toolbar: true,
        hide_top_toolbar: isCompact,
        hide_legend: true,
        save_image: false,
        symbol: asset.tradingViewSymbol,
        interval: isCompact ? "1" : "60",
        timezone: "Etc/UTC",
        theme: isCompact ? "dark" : "light",
        style: "1",
        locale: "en",
        enable_publishing: false,
        withdateranges: !isCompact,
        range: "1D",
        autosize: true,
      });

      handleScriptError = () => setChartLoadError(true);
      script.addEventListener("error", handleScriptError);
      container.append(widget, attribution, script);
    });
    return () => {
      window.cancelAnimationFrame(insertionFrame);
      if (script && handleScriptError) script.removeEventListener("error", handleScriptError);
      container.replaceChildren();
    };
  }, [asset.tradingViewSymbol, isCompact]);

  return (
    <div className="chart-area">
      <div className="chart-topline">
        <div><span className="chart-symbol">{asset.symbol}</span><span className="chart-market-name">{asset.name}</span></div>
        <span className="chart-provider">TradingView</span>
      </div>
      <div className="tradingview-chart-frame">
        <div className="tradingview-embed-boundary">
          <div
            className="tradingview-widget-container"
            ref={chartContainer}
            role="region"
            aria-label={`TradingView chart for ${asset.symbol}`}
          />
        </div>
      </div>
      {chartLoadError && <p className="chart-load-error" role="alert">TradingView could not load. Check your connection or open the chart directly.</p>}
    </div>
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
          <strong>{side === "buy" ? formatUsdt(account.cash) : `${formatQuantity(heldQuantity)} units`}</strong>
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
