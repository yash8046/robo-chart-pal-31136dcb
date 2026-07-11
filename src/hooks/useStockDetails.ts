/**
 * Fetches the extended Yahoo quoteSummary payload for the stock detail
 * Fundamentals + Financials tabs. Wraps a per-symbol in-memory cache so
 * switching tabs is instant after the first load.
 */
import { useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';

export interface StatementRow {
  endDate: number | null;
  totalRevenue?: number | null;
  costOfRevenue?: number | null;
  grossProfit?: number | null;
  operatingIncome?: number | null;
  netIncome?: number | null;
  ebit?: number | null;
  ebitda?: number | null;
  eps?: number | null;
  totalAssets?: number | null;
  totalLiab?: number | null;
  totalStockholderEquity?: number | null;
  cash?: number | null;
  totalCurrentAssets?: number | null;
  totalCurrentLiabilities?: number | null;
  longTermDebt?: number | null;
  operatingCashflow?: number | null;
  investingCashflow?: number | null;
  financingCashflow?: number | null;
  capitalExpenditures?: number | null;
  freeCashflow?: number | null;
}

export interface StockDetailsPayload {
  symbol: string;
  currency: string | null;
  profile: {
    longName: string | null;
    sector: string | null;
    industry: string | null;
    website: string | null;
    employees: number | null;
    description: string | null;
    country: string | null;
    city: string | null;
  };
  valuation: {
    marketCap: number | null;
    enterpriseValue: number | null;
    trailingPE: number | null;
    forwardPE: number | null;
    pegRatio: number | null;
    priceToBook: number | null;
    priceToSales: number | null;
    evToRevenue: number | null;
    evToEbitda: number | null;
  };
  trading: {
    beta: number | null;
    fiftyTwoWeekHigh: number | null;
    fiftyTwoWeekLow: number | null;
    avgVolume: number | null;
    avgVolume10Day: number | null;
    dividendYield: number | null;
    dividendRate: number | null;
    payoutRatio: number | null;
    exDividendDate: number | null;
    sharesOutstanding: number | null;
    floatShares: number | null;
    heldPercentInsiders: number | null;
    heldPercentInstitutions: number | null;
  };
  growth: {
    trailingEps: number | null;
    forwardEps: number | null;
    earningsQuarterlyGrowth: number | null;
    revenueGrowth: number | null;
    earningsGrowth: number | null;
    profitMargins: number | null;
    operatingMargins: number | null;
    grossMargins: number | null;
    returnOnEquity: number | null;
    returnOnAssets: number | null;
    totalRevenue: number | null;
    totalCash: number | null;
    totalDebt: number | null;
    debtToEquity: number | null;
    currentRatio: number | null;
    quickRatio: number | null;
  };
  statements: {
    income: { annual: StatementRow[]; quarterly: StatementRow[] };
    balance: { annual: StatementRow[]; quarterly: StatementRow[] };
    cashflow: { annual: StatementRow[]; quarterly: StatementRow[] };
  };
}

const cache = new Map<string, { data: StockDetailsPayload; ts: number }>();
const TTL_MS = 10 * 60_000;

export function useStockDetails(symbol: string | undefined | null) {
  const [data, setData] = useState<StockDetailsPayload | null>(() => {
    if (!symbol) return null;
    const c = cache.get(symbol.toUpperCase());
    return c && Date.now() - c.ts < TTL_MS ? c.data : null;
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!symbol) return;
    const key = symbol.toUpperCase();
    const cached = cache.get(key);
    if (cached && Date.now() - cached.ts < TTL_MS) {
      setData(cached.data);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);

    supabase.functions
      .invoke('yahoo-stock-details', { body: { symbol } })
      .then(({ data: res, error: err }) => {
        if (cancelled) return;
        if (err) {
          setError(err.message || 'Failed to load details');
          return;
        }
        if (res?.error) {
          setError(res.error);
          return;
        }
        cache.set(key, { data: res as StockDetailsPayload, ts: Date.now() });
        setData(res as StockDetailsPayload);
      })
      .catch((e) => {
        if (cancelled) return;
        setError(e instanceof Error ? e.message : 'Failed to load details');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => { cancelled = true; };
  }, [symbol]);

  return { data, loading, error };
}
