import type { Metadata } from "next";
import "../src/style.css";

export const metadata: Metadata = {
  title: "GOLD FX — Paper Trading",
  description: "GOLD FX trading dashboard with live OKX market data and demo trading.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" data-scroll-behavior="smooth">
      <body>{children}</body>
    </html>
  );
}
