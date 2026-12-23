# GOLD FX

A responsive TypeScript trading dashboard for practicing with simulated orders. Its phone layout puts the chart, paper balance, and quick Buy/Sell controls first; it runs in a browser on desktop and mobile.

## Run locally

```sh
npm install
npm run dev
```

Open the local URL printed by Next.js. The dashboard is built with Next.js App Router and Tailwind CSS, with its existing dashboard styles retained. To verify the production build and order logic:

```sh
npm run build
npm test
```

The paper-trading dashboard is the home page at `/`. Guests can browse the demo dashboard; selecting a trade sends them to `/login` for sign-in or registration. After signing in, they return to the dashboard. `/dashboard` redirects to `/`.

## Supabase setup

The app uses Supabase email/password authentication and stores each signed-in user's simulated paper account in `public.paper_accounts`. Copy `.env.example` to `.env.local` and set the Supabase project URL and publishable key. Before signing in, run the SQL in `supabase/migrations/20261222113000_create_paper_accounts.sql` in the Supabase SQL Editor. The table uses row-level security so authenticated users can only access their own account.

## OKX demo trading

Create an OKX Demo Trading API key through **Trade → Demo Trading → Personal Center → Demo Trading API**. Enable `Read` for account synchronization and `Trade` to place demo orders; never enable `Withdraw`. Add the key, secret, and creation-time passphrase only to server environment variables. Set `OKX_DEMO_TRADING=true`; set `OKX_TRADE_PERMISSION=true` only when the key has Trade permission. Keep the API credentials out of browser code and Git.

The app sends market orders only for `BTC-USDT` spot using OKX's `x-simulated-trading: 1` header; live mainnet trading is disabled. Signed-in users can view the connected demo account's BTC/USDT balances, recent BTC-USDT fills, and BTC unrealized P&L in the OKX Demo Portfolio panel. Portfolio data is refreshed every 15 seconds. P&L is shown only when the available fill history reconciles with the live BTC balance; otherwise the cost basis is marked unavailable. OKX demo data is separate from the app's paper portfolio.

In Windows PowerShell, use `npm.cmd` instead of `npm` if the execution policy blocks `npm.ps1`.

## Demo account

The app starts with a simulated 25,000 USDT paper balance. Paper buys and sells update the paper portfolio and sync to the signed-in user's Supabase account. The market chart uses TradingView's embedded advanced chart for gold, forex, and crypto symbols; chart data may be delayed. The app routes BTCUSD market orders to OKX Demo; other orders remain paper trades. OKX credentials and account data stay server-side; private OKX demo order and account endpoints require a valid signed-in Supabase session.

## Paper USDT deposits and withdrawals

Signed-in users can add or withdraw simulated USDT from their paper account. Withdrawals are limited to available paper cash, and recent cash transactions are stored with that user's paper account. These controls do not connect to OKX funding, a wallet, bank, or payment provider and do not move real money. OKX Demo balances remain separate from the paper balance.
