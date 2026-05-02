import { Info } from 'lucide-react';

export function DisclaimerPage() {
  return (
    <div className="max-w-2xl mx-auto p-6 space-y-6">
      <div className="flex items-center gap-3">
        <Info className="w-6 h-6 text-primary" />
        <h1 className="text-xl font-bold text-foreground">Disclaimer & Terms</h1>
      </div>
      <div className="bg-card rounded-lg border border-border p-6 space-y-4 text-sm text-muted-foreground leading-relaxed">
        <section>
          <h3 className="text-foreground font-semibold mb-2">Market Analysis Tool</h3>
          <p>This application is an AI-powered market research and analysis dashboard. It provides probabilistic insights based on technical indicators, sentiment analysis, and machine learning models.</p>
        </section>
        <section>
          <h3 className="text-foreground font-semibold mb-2">Not Financial Advice</h3>
          <p>Nothing in this application constitutes financial advice, investment recommendation, or solicitation to buy or sell any financial instrument. All outputs are for informational and educational purposes only.</p>
        </section>
        <section>
          <h3 className="text-foreground font-semibold mb-2">Simulation Mode</h3>
          <p>All trading features operate in simulation mode using virtual currency. No real money is involved. Paper trading results do not reflect real market conditions including slippage, liquidity, and execution delays.</p>
        </section>
        <section>
          <h3 className="text-foreground font-semibold mb-2">AI Model Limitations</h3>
          <p>AI-generated insights are experimental model outputs. They are probabilistic in nature and may be inaccurate. The models may not account for all market factors, breaking news, or black swan events.</p>
        </section>
        <section>
          <h3 className="text-foreground font-semibold mb-2">Risk Warning</h3>
          <p>Financial markets carry inherent risk. Past performance does not guarantee future results. Always conduct your own research and consult a qualified financial advisor before making investment decisions.</p>
        </section>
      </div>
    </div>
  );
}
