export interface JournalTrade {
  journal_key: string; market: string; symbol: string; realized_pnl: number; closed_at: string;
  opened_at: string | null; entry_price: number | null; exit_price: number | null; quantity: number | null;
  initial_risk: number | null; currency: string; details: unknown;
}
export function journalStats(trades: JournalTrade[]) {
  const wins = trades.filter(t => Number(t.realized_pnl) > 0);
  const gain = wins.reduce((s, t) => s + Number(t.realized_pnl), 0);
  const loss = trades.filter(t => Number(t.realized_pnl) < 0).reduce((s, t) => s - Number(t.realized_pnl), 0);
  const riskTrades = trades.filter(t => t.initial_risk !== null && Number(t.initial_risk) > 0);
  return { count: trades.length, winRate: trades.length ? wins.length / trades.length * 100 : null,
    expectancy: trades.length ? (gain - loss) / trades.length : null, profitFactor: loss > 0 ? gain / loss : null,
    avgR: riskTrades.length ? riskTrades.reduce((s, t) => s + Number(t.realized_pnl) / Number(t.initial_risk), 0) / riskTrades.length : null,
    pnl: gain - loss };
}
export function validJournalNotes(note: string, reflection: string) { return [...note].length <= 200 && [...reflection].length <= 1000; }