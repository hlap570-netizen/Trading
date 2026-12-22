"use client";

import { useEffect, useMemo, useState, type CSSProperties, type FormEvent } from "react";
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

const storageKey = "northstar-paper-account";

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

function readSavedAccount(): { account: Account; warning: string } {
  try {
    const stored = window.localStorage.getItem(storageKey);
    if (!stored) return { account: createAccount(), warning: "" };

    const account: unknown = JSON.parse(stored);
    if (!isAccount(account)) throw new Error("Saved account data has an unexpected format.");
    return { account, warning: "" };
  } catch (error) {
    console.error("Could not load the saved paper-trading account.", error);
    return {
      account: createAccount(),
      warning: "Saved account data could not be loaded. A fresh demo account is being used.",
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

function App() {
  const [savedAccount] = useState(readSavedAccount);
  const [account, setAccount] = useState(savedAccount.account);
  const [storageWarning, setStorageWarning] = useState(savedAccount.warning);
  const [selectedSymbol, setSelectedSymbol] = useState(assets[0].symbol);
  const [side, setSide] = useState<OrderSide>("buy");
  const [quantity, setQuantity] = useState("1");
  const [notice, setNotice] = useState("");

  const selectedAsset = assets.find((asset) => asset.symbol === selectedSymbol) ?? assets[0];
  const portfolio = useMemo(() => {
    const positions = account.positions.map((position) => {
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
      equity: account.cash + positionsValue,
    };
  }, [account]);

  useEffect(() => {
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(account));
      setStorageWarning("");
    } catch (error) {
      console.error("Could not save the paper-trading account.", error);
      setStorageWarning("Browser storage is unavailable. Changes may not survive a refresh.");
    }
  }, [account]);

  function submitOrder(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const result = placePaperOrder(account, selectedAsset, side, Number(quantity));
    if (!result.ok) {
      setNotice(result.error);
      return;
    }

    setAccount(result.account);
    setNotice(
      `${side === "buy" ? "Bought" : "Sold"} ${formatQuantity(result.order.quantity)} ${selectedAsset.symbol} at ${formatPrice(result.order.price, selectedAsset.symbol)}.`,
    );
  }

  return (
    <div className="app-shell min-h-screen">
      <aside className="sidebar">
        <a className="brand" href="#overview" aria-label="Northstar home">
          <span className="brand-mark">N</span>
          <span>northstar<span className="brand-period">.</span></span>
        </a>
        <div className="sidebar-label">WORKSPACE</div>
        <nav className="side-nav" aria-label="Main navigation">
          <a className="nav-item active" href="#overview"><span className="nav-icon">⌂</span>Overview</a>
          <a className="nav-item" href="#markets"><span className="nav-icon">◷</span>Markets</a>
          <a className="nav-item" href="#positions"><span className="nav-icon">▤</span>Portfolio</a>
          <a className="nav-item" href="#activity"><span className="nav-icon">↗</span>Activity</a>
        </nav>
        <div className="sidebar-bottom">
          <div className="account-card">
            <span className="account-icon">P</span>
            <div><strong>Paper account</strong><small>Simulated trading</small></div>
            <span className="status-dot" aria-label="Demo mode" />
          </div>
          <p className="sidebar-note">Practice with a $25,000 demo balance. No real orders are placed.</p>
        </div>
      </aside>

      <main className="main-content" id="overview">
        <header className="topbar">
          <a className="brand mobile-brand" href="#overview" aria-label="Northstar home">
            <span className="brand-mark">N</span>
            <span>northstar<span className="brand-period">.</span></span>
          </a>
          <div className="breadcrumb"><span>Workspace</span><span className="crumb-slash">/</span><strong>Overview</strong></div>
          <div className="topbar-right">
            <span className="demo-pill"><span className="status-dot" />PAPER TRADING</span>
            <button className="avatar" aria-label="Demo account">JD</button>
          </div>
        </header>

        <div className="page-content">
          <section className="welcome-row">
            <div>
              <p className="eyebrow">{new Date().toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" }).toUpperCase()}</p>
              <h1>Good morning, Jordan <span className="wave">✦</span></h1>
              <p className="subheading">Here’s what’s happening with your demo portfolio.</p>
            </div>
            <div className="session-state"><span className="pulse-dot" />Markets simulated</div>
          </section>

          {(storageWarning || notice) && (
            <div className={`notice ${storageWarning ? "notice-warning" : "notice-success"}`} role="status">
              <span>{storageWarning || notice}</span>
              <button onClick={() => setNotice("")} aria-label="Dismiss message">×</button>
            </div>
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
              <strong className="metric-value">{formatMoney(account.cash)}</strong>
              <div className="metric-foot"><span className="metric-caption">Ready to trade</span><span className="cash-track"><i style={{ width: `${Math.min(100, Math.max(0, account.cash / 250))}%` }} /></span></div>
            </article>
            <article className="metric-card">
              <div className="metric-heading"><span>Open positions</span><span className="metric-icon violet-icon">▤</span></div>
              <strong className="metric-value">{portfolio.positions.length}<small className="value-unit"> assets</small></strong>
              <div className="metric-foot"><span className="metric-caption">Market value</span><strong className="small-metric">{formatMoney(portfolio.positionsValue)}</strong></div>
            </article>
            <article className="metric-card">
              <div className="metric-heading"><span>Unrealized P&amp;L</span><span className="metric-icon green-icon">↗</span></div>
              <strong className={`metric-value ${portfolio.unrealized < 0 ? "negative" : ""}`}>{portfolio.unrealized >= 0 ? "+" : ""}{formatMoney(portfolio.unrealized)}</strong>
              <div className="metric-foot"><span className="metric-caption">Based on demo prices</span><span className="neutral-change">Not live data</span></div>
            </article>
          </section>

          <section className="trade-layout" id="markets">
            <article className="panel market-panel">
              <div className="panel-header">
                <div><h2>Market watch</h2><p>Explore simulated instruments</p></div>
                <span className="live-label"><span className="status-dot" />DEMO DATA</span>
              </div>
              <div className="market-content">
                <div className="watchlist" aria-label="Available demo markets">
                  {assets.map((asset) => (
                    <button
                      className={`watch-item ${selectedSymbol === asset.symbol ? "selected" : ""}`}
                      key={asset.symbol}
                      onClick={() => { setSelectedSymbol(asset.symbol); setNotice(""); }}
                    >
                      <span className="asset-badge" style={{ "--asset-color": asset.color } as CSSProperties}>{asset.symbol.slice(0, 1)}</span>
                      <span className="asset-copy"><strong>{asset.symbol}</strong><small>{asset.name}</small></span>
                      <span className="watch-quote"><strong>{formatPrice(asset.price, asset.symbol)}</strong><small className={asset.changePercent >= 0 ? "positive" : "negative"}>{asset.changePercent >= 0 ? "+" : ""}{asset.changePercent.toFixed(2)}%</small></span>
                    </button>
                  ))}
                </div>
                <MarketChart asset={selectedAsset} />
              </div>
              <p className="market-disclaimer">Illustrative price movement only. Quotes are fixed demo values, not live market data.</p>
            </article>

            <TradeTicket
              account={account}
              asset={selectedAsset}
              side={side}
              quantity={quantity}
              onSideChange={(nextSide) => { setSide(nextSide); setNotice(""); }}
              onQuantityChange={setQuantity}
              onSubmit={submitOrder}
            />
          </section>

          <section className="bottom-grid">
            <article className="panel table-panel" id="positions">
              <div className="panel-header">
                <div><h2>Open positions</h2><p>Your current demo holdings</p></div>
                <span className="count-badge">{portfolio.positions.length}</span>
              </div>
              {portfolio.positions.length === 0 ? (
                <EmptyState title="No open positions yet" detail="Choose a market above to place your first paper trade." />
              ) : (
                <div className="table-scroll">
                  <table>
                    <thead><tr><th>Instrument</th><th>Units</th><th>Avg. entry</th><th>Market value</th><th>Unrealized P&amp;L</th></tr></thead>
                    <tbody>{portfolio.positions.map((position) => (
                      <tr key={position.symbol}>
                        <td><span className="table-asset"><span className="asset-badge small-badge" style={{ "--asset-color": assets.find((asset) => asset.symbol === position.symbol)?.color ?? "#7188e7" } as CSSProperties}>{position.symbol.slice(0, 1)}</span><span><strong>{position.symbol}</strong><small>{position.name}</small></span></span></td>
                        <td>{formatQuantity(position.quantity)}</td>
                        <td>{formatPrice(position.averagePrice, position.symbol)}</td>
                        <td>{formatMoney(position.marketValue)}</td>
                        <td className={position.profitLoss >= 0 ? "positive" : "negative"}>{position.profitLoss >= 0 ? "+" : ""}{formatMoney(position.profitLoss)}</td>
                      </tr>
                    ))}</tbody>
                  </table>
                </div>
              )}
            </article>

            <article className="panel activity-panel" id="activity">
              <div className="panel-header">
                <div><h2>Recent activity</h2><p>Your latest paper orders</p></div>
                <span className="activity-icon">↗</span>
              </div>
              {account.orders.length === 0 ? (
                <EmptyState title="No activity yet" detail="Completed demo orders will show up here." />
              ) : (
                <div className="order-list">
                  {account.orders.slice(0, 5).map((order) => (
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
          <footer className="page-footer"><span>Northstar Paper Trading</span><span>For practice only · No real trades are placed</span></footer>
        </div>
      </main>
      <nav className="mobile-nav" aria-label="Mobile navigation">
        <a className="mobile-nav-active" href="#overview"><span>⌂</span>Home</a>
        <a href="#markets"><span>◷</span>Markets</a>
        <a href="#positions"><span>▤</span>Portfolio</a>
        <a href="#activity"><span>↗</span>Activity</a>
      </nav>
    </div>
  );
}

function MarketChart({ asset }: { asset: Asset }) {
  const chartPoints = asset.changePercent >= 0
    ? "0,66 18,61 35,68 51,53 68,56 85,42 101,48 118,31 135,37 151,23 168,28 185,12 202,19 220,5"
    : "0,12 18,19 35,11 51,27 68,23 85,34 101,29 118,44 135,38 151,52 168,46 185,64 202,55 220,71";
  const chartColor = asset.changePercent >= 0 ? "#37bf91" : "#e27c82";

  return (
    <div className="chart-area">
      <div className="chart-topline">
        <div><span className="chart-symbol">{asset.symbol}</span><span className="chart-market-name">{asset.name}</span></div>
        <span className={`chart-change ${asset.changePercent >= 0 ? "positive" : "negative"}`}>{asset.changePercent >= 0 ? "+" : ""}{asset.changePercent.toFixed(2)}%</span>
      </div>
      <div className="chart-price">{formatPrice(asset.price, asset.symbol)}<span> USD</span></div>
      <div className="chart-period">Demo price <span>·</span> Illustrative movement</div>
      <div className="chart-graph" role="img" aria-label={`Illustrative price movement for ${asset.symbol}`}>
        <div className="chart-gridline line-one" /><div className="chart-gridline line-two" /><div className="chart-gridline line-three" />
        <svg viewBox="0 0 220 80" preserveAspectRatio="none">
          <polyline points={chartPoints} fill="none" stroke={chartColor} strokeWidth="2" vectorEffect="non-scaling-stroke" />
        </svg>
      </div>
      <div className="chart-times"><span>09:00</span><span>12:00</span><span>15:00</span><span>18:00</span></div>
      <div className="chart-indicator"><span className="chart-indicator-dot" style={{ backgroundColor: chartColor }} />SIMULATED</div>
    </div>
  );
}

function TradeTicket({
  account,
  asset,
  side,
  quantity,
  onSideChange,
  onQuantityChange,
  onSubmit,
}: {
  account: Account;
  asset: Asset;
  side: OrderSide;
  quantity: string;
  onSideChange: (side: OrderSide) => void;
  onQuantityChange: (quantity: string) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}) {
  const numericQuantity = Number(quantity);
  const orderTotal = Number.isFinite(numericQuantity) ? asset.price * numericQuantity : 0;
  const heldQuantity = account.positions.find((position) => position.symbol === asset.symbol)?.quantity ?? 0;

  return (
    <article className="panel ticket-panel">
      <div className="panel-header ticket-heading">
        <div><h2>Place a trade</h2><p>Paper orders fill at demo price</p></div>
        <span className="ticket-icon">↕</span>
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
        <button className={`submit-trade ${side}`} type="submit">{side === "buy" ? "Buy" : "Sell"} {asset.symbol}<span>→</span></button>
        <p className="ticket-disclaimer">Demo execution only. This will not place a real order.</p>
      </form>
    </article>
  );
}

function EmptyState({ title, detail }: { title: string; detail: string }) {
  return <div className="empty-state"><span className="empty-icon">⌁</span><strong>{title}</strong><p>{detail}</p></div>;
}

export default App;
