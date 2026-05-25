import { Link } from 'react-router-dom';
import { Zap, Activity, Bitcoin, BarChart3, FlaskConical, ShieldCheck, ArrowRight } from 'lucide-react';

export default function LandingPage() {
  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col">
      {/* Header */}
      <header className="flex items-center justify-between px-5 py-4 border-b border-border/30">
        <div className="flex items-center gap-2">
          <div className="p-1.5 rounded-lg bg-primary/10 shadow-[0_0_12px_hsl(172_66%_50%/0.15)]">
            <Zap className="w-5 h-5 text-primary" />
          </div>
          <span className="text-lg font-bold tracking-tight">AlgoInsight</span>
        </div>
        <Link
          to="/login"
          className="px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-semibold hover:opacity-90 transition-opacity"
        >
          Sign In
        </Link>
      </header>

      {/* Hero */}
      <main className="flex-1">
        <section className="max-w-3xl mx-auto px-5 pt-12 pb-10 text-center">
          <h1 className="text-3xl sm:text-4xl font-bold tracking-tight">
            AI‑Powered Market Analysis & Paper Trading
          </h1>
          <p className="mt-4 text-muted-foreground text-base leading-relaxed max-w-2xl mx-auto">
            AlgoInsight is an educational research dashboard for Indian and US stocks plus crypto.
            Practice strategies with virtual money, study live charts, and explore AI‑generated
            market observations — all without risking real capital.
          </p>
          <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
            <Link
              to="/login"
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-primary text-primary-foreground text-sm font-semibold hover:opacity-90 transition-opacity"
            >
              Get Started Free <ArrowRight className="w-4 h-4" />
            </Link>
            <a
              href="https://play.google.com/store/apps/details?id=com.algo.insight"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-foreground text-background text-sm font-semibold hover:opacity-90 transition-opacity"
              aria-label="Get Algo Insight on Google Play"
            >
              <svg viewBox="0 0 24 24" className="w-4 h-4" fill="currentColor" aria-hidden="true">
                <path d="M3.6 1.7a1.5 1.5 0 0 0-.6 1.2v18.2c0 .5.2.9.6 1.2l10.5-10.3L3.6 1.7zm11.7 11.5 2.7 2.7-12.2 6.9 9.5-9.6zm5.1-3.3-3.2-1.8-2.9 2.9 2.9 2.9 3.2-1.8c1.1-.6 1.1-2.6 0-3.2zM5.1 1.1l12.2 6.9-2.7 2.7L5.1 1.1z"/>
              </svg>
              Get it on Play Store
            </a>
            <Link
              to="/disclaimer"
              className="px-5 py-2.5 rounded-lg border border-border text-sm font-medium hover:bg-accent transition-colors"
            >
              Learn More
            </Link>
          </div>
          <p className="mt-4 text-[11px] text-muted-foreground">
            Paper trading only · Not financial advice · No real money involved
          </p>
        </section>

        {/* Features */}
        <section className="max-w-4xl mx-auto px-5 py-8 grid grid-cols-1 sm:grid-cols-2 gap-4">
          {[
            { icon: Activity, title: 'Live Stock Charts', desc: 'Real‑time NSE & US market data with 60+ drawing tools and indicators.' },
            { icon: Bitcoin, title: 'Crypto Tracking', desc: 'Live Binance pricing for top pairs, with INR conversion built in.' },
            { icon: BarChart3, title: 'Paper Portfolio', desc: 'Simulate trades, track P&L, and learn risk management safely.' },
            { icon: FlaskConical, title: 'Strategy Backtesting', desc: 'Test strategies on historical data before applying them.' },
            { icon: Zap, title: 'AI Insights', desc: 'Observational, non‑advisory AI commentary on patterns and trends.' },
            { icon: ShieldCheck, title: 'Privacy First', desc: 'No real financial accounts. No brokerage credentials. Ever.' },
          ].map(({ icon: Icon, title, desc }) => (
            <div key={title} className="p-4 rounded-xl border border-border bg-card">
              <div className="flex items-center gap-2 mb-2">
                <Icon className="w-4 h-4 text-primary" />
                <h3 className="font-semibold text-sm">{title}</h3>
              </div>
              <p className="text-xs text-muted-foreground leading-relaxed">{desc}</p>
            </div>
          ))}
        </section>

        {/* About */}
        <section className="max-w-3xl mx-auto px-5 py-8">
          <h2 className="text-xl font-bold mb-3">About AlgoInsight</h2>
          <p className="text-sm text-muted-foreground leading-relaxed">
            AlgoInsight is a market research and education tool. All trading features are
            simulated using virtual currency. We do not provide investment advice, buy/sell
            recommendations, or guarantees of returns. Insights generated by AI models are
            probabilistic and for informational purposes only. Always consult a SEBI‑registered
            financial advisor before making real investment decisions.
          </p>
        </section>
      </main>

      {/* Footer with legal links — visible on home page */}
      <footer className="border-t border-border/30 px-5 py-6 mt-4">
        <div className="max-w-4xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-muted-foreground">
          <p>© {new Date().getFullYear()} AlgoInsight. Paper trading platform.</p>
          <nav className="flex items-center gap-4">
            <a href="/privacy" className="hover:text-primary underline-offset-2 hover:underline">Privacy Policy</a>
            <a href="/terms" className="hover:text-primary underline-offset-2 hover:underline">Terms of Service</a>
            <a href="/disclaimer" className="hover:text-primary underline-offset-2 hover:underline">Disclaimer</a>
          </nav>
        </div>
      </footer>
    </div>
  );
}
