import type { Metadata } from "next";
import "../src/style.css";

export const metadata: Metadata = {
  title: "Northstar — Paper Trading",
  description: "A responsive paper-trading dashboard with simulated market prices and orders.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" data-scroll-behavior="smooth">
      <body>{children}</body>
    </html>
  );
}
