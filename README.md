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

In Windows PowerShell, use `npm.cmd` instead of `npm` if the execution policy blocks `npm.ps1`.

## Demo account

The app starts with a simulated $25,000 balance. Buys and sells update the paper portfolio and are saved in the current browser's local storage. Prices and chart movement are illustrative fixed demo data; there is no live market feed, broker connection, or real order execution.
