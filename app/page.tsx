import Link from "next/link";

export default function Home() {
  return (
    <main className="landing-page">
      <header className="landing-nav">
        <Link className="brand" href="/" aria-label="Northstar home">
          <span className="brand-mark">N</span>
          <span>northstar<span className="brand-period">.</span></span>
        </Link>
        <Link className="landing-nav-link" href="/login">Sign in</Link>
      </header>

      <section className="landing-hero">
        <div className="landing-copy">
          <p className="eyebrow">A SAFE SPACE TO PRACTICE</p>
          <h1>Build your trading confidence, one paper trade at a time.</h1>
          <p className="landing-description">
            Explore market charts, test your strategy, and track a simulated portfolio without risking real money.
          </p>
          <div className="landing-actions">
            <Link className="landing-primary" href="/login">Get started</Link>
            <Link className="landing-secondary" href="/dashboard">Open dashboard</Link>
          </div>
          <p className="landing-disclaimer">Demo trading only. No broker connection or real orders.</p>
        </div>

        <div className="landing-preview" aria-label="Northstar paper trading features">
          <div className="landing-preview-heading">
            <span className="preview-mark">N</span>
            <span><strong>Northstar</strong><small>Paper trading workspace</small></span>
            <span className="preview-status"><i /> DEMO</span>
          </div>
          <div className="preview-balance">
            <span>SIMULATED STARTING BALANCE</span>
            <strong>$25,000.00</strong>
          </div>
          <div className="preview-features">
            <div><span className="feature-icon">⌁</span><span><strong>Market charts</strong><small>TradingView chart widgets</small></span></div>
            <div><span className="feature-icon">$</span><span><strong>Risk-free practice</strong><small>Simulated orders and positions</small></span></div>
            <div><span className="feature-icon">↗</span><span><strong>Personal portfolio</strong><small>Saved to your account</small></span></div>
          </div>
        </div>
      </section>

      <footer className="landing-footer">
        <span>northstar<span className="brand-period">.</span></span>
        <span>Practice with simulated funds. Market data may be delayed.</span>
      </footer>
    </main>
  );
}
