# Northstar Paper Trading

A responsive TypeScript trading dashboard for practicing with simulated orders. It runs in a browser on desktop and mobile.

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

In Windows PowerShell, use `npm.cmd` instead of `npm` if the execution policy blocks `npm.ps1`.

## Demo account

The app starts with a simulated $25,000 balance. Buys and sells update the paper portfolio and sync to the signed-in user's Supabase account. The selected market uses TradingView's embedded chart; chart data may be delayed. Watchlist quotes and paper-order execution still use fixed demo prices. There is no broker connection or real order execution.
