import { Link } from "react-router-dom";
import { SeoSection } from "./seoPrimitives";
import { Button } from "@/components/ui/button";
import { WEB_APP_URL } from "@/lib/storeLinks";

export default function LearnLessons() {
  return (
    <>
      <nav aria-label="On this page" className="mt-6 border-y border-border py-4">
        <ul className="flex flex-wrap gap-x-6 gap-y-3 text-sm text-primary">
          <li><a href="#paper-trading">Paper trading and costs</a></li>
          <li><a href="#indicators">Moving averages, RSI and MACD</a></li>
          <li><a href="#backtests">Backtests and drawdown</a></li>
        </ul>
      </nav>

      <SeoSection id="paper-trading" heading="Paper trading: measure the practice, not a promise">
        <p>Paper trading records hypothetical positions using virtual money. It can help you practise reading an order, tracking a position and reviewing a written rule. It cannot establish that you will receive the same price, fill or result with real capital. A displayed market quote is not a promise that an exchange would execute your order at that price.</p>
        <h3 className="mt-5 font-semibold text-foreground">A worked profit-and-loss example</h3>
        <p>Suppose a hypothetical position contains 10 shares with an average cost of ₹100, later valued at ₹104 per share. The gross change is (₹104 − ₹100) × 10 = ₹40. If opening charges were ₹2 and closing charges were ₹3, net realised profit is ₹40 − ₹2 − ₹3 = ₹35. These prices and fees are illustrative, not observed trades or a broker tariff.</p>
        <p className="my-3 rounded-md border border-border p-3 font-mono text-sm text-foreground">Net P&amp;L = (closing price − average cost) × quantity − allocated opening charges − closing charges</p>
        <p>This formula describes an owned position; it is not a rule for every position direction. Before a position closes, its value changes with the quote. An estimated closing charge is not a fee already paid. Percentage price change also differs from return on the entire account: ₹40 earned on a ₹1,000 position is not a 4% gain on an account holding ₹100,000.</p>
        <h3 className="mt-5 font-semibold text-foreground">What AlgoInsight models—and what it does not</h3>
        <p>AlgoInsight records practice charges using market-specific rules; they are not an invoice from a real broker. Stock and crypto rules differ, and some crypto practice costs include a spread/slippage allowance. The server obtains prices for practice transactions rather than accepting a price typed by the user. This does not reproduce order-book queues, partial fills, exchange latency or the pressure of risking real money. See the <Link to="/editorial-policy" className="underline">data and calculation methodology</Link>.</p>
        <p>A useful review records the symbol, timeframe, observation, assumed price, quantity, costs and result before changing the rule. Record losses as carefully as gains; changing the rule after seeing the outcome makes the original exercise impossible to evaluate.</p>
        <p className="mt-3">Source context: <a className="underline" href="https://www.investor.gov/introduction-investing/investing-basics/investment-products/investment-fees-and-costs" target="_blank" rel="noopener noreferrer">Investor.gov on investment fees and costs</a>. Real investment costs reduce returns; this example does not reproduce every applicable charge or tax.</p>
      </SeoSection>

      <SeoSection id="indicators" heading="Moving averages, RSI and MACD: different measurements">
        <p>A moving average summarises price over a chosen number of bars. RSI measures the balance of recent gains and losses. MACD compares exponential averages to describe momentum around a trend. They are transformations of past prices, not independent confirmation of future performance. Adding more indicators derived from the same price series does not create more independent evidence.</p>
        <h3 className="mt-5 font-semibold text-foreground">A simple moving-average calculation</h3>
        <p>For five hypothetical closing prices of ₹100, ₹102, ₹101, ₹103 and ₹104, the five-bar simple moving average is ₹102: their sum, ₹510, divided by five. If the next close is ₹110, the oldest ₹100 observation drops out and the new average is ₹104. The average moves more slowly than the latest price by construction. Five daily bars and five one-minute bars describe very different horizons.</p>
        <h3 className="mt-5 font-semibold text-foreground">RSI is not an instruction</h3>
        <p>RSI is commonly displayed on a 0–100 scale using 14 bars. Its calculation is 100 − 100 / (1 + RS), where RS is smoothed average gain divided by smoothed average loss. If those averages are 2 and 1, RS = 2 and RSI ≈ 66.67. This is a simplified illustration using already-smoothed inputs; a full calculation also specifies initialisation, smoothing and zero-loss handling.</p>
        <p>The conventional 70 and 30 levels describe relatively strong upward and downward momentum. RSI can stay above 70 or below 30 in a persistent trend. A divergence between price and RSI is an observation to investigate, not evidence that a reversal must occur.</p>
        <h3 className="mt-5 font-semibold text-foreground">MACD and lag</h3>
        <p>A common MACD configuration subtracts the 26-bar exponential average from the 12-bar exponential average, then uses a nine-bar exponential average of that difference as a signal line. If the two price averages are 105 and 103, MACD is 2 in the price unit—not 2%. Its histogram is MACD minus the signal line. Crossovers can repeat during a sideways range, and different inputs or settings change the reading.</p>
        <p>For a chart exercise, compare the same symbol across two timeframes and record whether the observed trend and momentum agree. Keep the settings fixed while comparing. Neither agreement nor disagreement is a recommendation to open or close a position.</p>
        <p className="mt-3">Sources: Fidelity’s indicator guides for <a className="underline" href="https://www.fidelity.com/learning-center/trading-investing/technical-analysis/technical-indicator-guide/sma" target="_blank" rel="noopener noreferrer">simple moving averages</a>, <a className="underline" href="https://www.fidelity.com/learning-center/trading-investing/technical-analysis/technical-indicator-guide/RSI" target="_blank" rel="noopener noreferrer">RSI</a> and <a className="underline" href="https://www.fidelity.com/learning-center/trading-investing/technical-analysis/technical-indicator-guide/macd" target="_blank" rel="noopener noreferrer">MACD</a>. The arithmetic examples here are hypothetical.</p>
      </SeoSection>

      <SeoSection id="backtests" heading="Backtests: read the assumptions before the return">
        <p>A backtest applies a fixed set of rules to historical observations. Its result depends on the dataset, time window, execution assumptions and costs. It does not show what an exchange would have filled, and it cannot predict how a person would react to losses. AlgoInsight’s backtester has commission and slippage assumptions; inspect them rather than assuming a headline return is cost-free or fully realistic.</p>
        <h3 className="mt-5 font-semibold text-foreground">Maximum drawdown, step by step</h3>
        <p>Consider hypothetical account values of ₹100,000, ₹110,000, ₹88,000 and ₹105,000. The running peak at the third observation is ₹110,000. The decline to ₹88,000 is ₹22,000 / ₹110,000 = 20%, the maximum peak-to-trough drawdown in this sequence. Ending 5% above the starting value does not erase that 20% drawdown. Returning from ₹88,000 to ₹110,000 requires a 25% gain, because the recovery has a smaller starting denominator.</p>
        <p className="my-3 rounded-md border border-border p-3 font-mono text-sm text-foreground">Drawdown = (running peak − current equity) / running peak</p>
        <h3 className="mt-5 font-semibold text-foreground">Costs and repeated trading</h3>
        <p>In a separate hypothetical test, ₹2,000 of gross profit across 20 completed trades becomes ₹1,600 if each completed trade costs ₹20 in total. That is ₹400 of costs, or 20% of gross profit. Here “trade” means a completed opening-and-closing pair; charging ₹20 on each side would instead total ₹800. Define the unit before comparing results.</p>
        <ul className="mt-3 list-disc space-y-2 pl-5">
          <li><strong>Data:</strong> record the instrument, source, dates, interval and whether prices include corporate-action adjustments. Missing bars and different adjustment conventions can change results.</li>
          <li><strong>Execution:</strong> state when a signal becomes known and when a fill is assumed. Using a bar’s closing price before that bar has closed introduces information unavailable at the time.</li>
          <li><strong>Robustness:</strong> test a separate period without tuning to it. Choosing settings after inspecting every outcome can fit historical noise.</li>
          <li><strong>Comparison:</strong> compare the same dates, capital and cost conventions. A cash-heavy account and a fully invested index have different exposures.</li>
        </ul>
        <p>Keep the rule, inputs and trade log together so someone else can reproduce the arithmetic. No experiment or strategy performance is claimed by these examples. See <a className="underline" href="https://www.finra.org/rules-guidance/rulebooks/finra-rules/2214" target="_blank" rel="noopener noreferrer">FINRA Rule 2214</a> for an example of methodology, assumptions and limitation disclosures required of applicable member-firm investment tools; it does not certify AlgoInsight or imply FINRA membership.</p>
      </SeoSection>

      <section className="mt-10 border-t border-border pt-6">
        <p className="text-sm text-muted-foreground">Educational explanations only. Prices, account values and costs above are invented worked examples, not market data, user records or forecasts. <Link to="/contact" className="text-primary underline">Report a correction</Link>.</p>
        <Button asChild className="website-button mt-4 h-12"><a href={WEB_APP_URL}>Open the practice app</a></Button>
      </section>
    </>
  );
}