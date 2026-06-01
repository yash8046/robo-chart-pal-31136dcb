// Asset-Class Packs — calibrate preset defaults (commission, slippage, risk)
// to the volatility / cost profile of a specific market segment.
// Used by BacktestPage Preset Mode. Pack overrides are merged on top of the
// selected preset's config at run time.

import type { ChargeMarket } from './tradingCharges';
import { isIndianYahooSymbol } from './tradePriceSafety';

export type AssetPackId =
  | 'auto'
  | 'nse_large'
  | 'nse_small'
  | 'us_stock'
  | 'crypto';

export interface AssetPack {
  id: AssetPackId;
  name: string;
  description: string;
  /** Flat-rate fallback when chargeMarket is not used. */
  commissionPct: number;
  /** Per-side slippage as a fraction. Small-caps and crypto get more. */
  slippagePct: number;
  /** Risk per trade. Calibrated to typical volatility of the pack. */
  maxRiskPerTrade: number;
  /** Realistic broker fee table to use. */
  chargeMarket: ChargeMarket;
  /** Multiplier for ATR-based stops. Higher = wider stops on noisier assets. */
  atrStopMultiplierBias: number;
  /** Hint for UI badges. */
  accent: 'primary' | 'gain' | 'loss' | 'warning';
}

export const ASSET_PACKS: AssetPack[] = [
  {
    id: 'auto',
    name: 'Auto',
    description: 'Auto-detect from symbol',
    commissionPct: 0.001,
    slippagePct: 0.001,
    maxRiskPerTrade: 0.02,
    chargeMarket: 'in_stock',
    atrStopMultiplierBias: 1,
    accent: 'primary',
  },
  {
    id: 'nse_large',
    name: 'NSE Large-cap',
    description: 'NIFTY 50 / liquid blue-chips. Tight spreads, low slippage.',
    commissionPct: 0.0003,
    slippagePct: 0.0003,
    maxRiskPerTrade: 0.02,
    chargeMarket: 'in_stock',
    atrStopMultiplierBias: 1,
    accent: 'primary',
  },
  {
    id: 'nse_small',
    name: 'NSE Small-cap',
    description: 'Higher impact cost, wider stops, smaller risk per trade.',
    commissionPct: 0.0006,
    slippagePct: 0.0015,
    maxRiskPerTrade: 0.012,
    chargeMarket: 'in_stock',
    atrStopMultiplierBias: 1.35,
    accent: 'warning',
  },
  {
    id: 'us_stock',
    name: 'US Stocks',
    description: 'Zero-commission brokers, low slippage on majors.',
    commissionPct: 0.0001,
    slippagePct: 0.0004,
    maxRiskPerTrade: 0.02,
    chargeMarket: 'us_stock',
    atrStopMultiplierBias: 1.1,
    accent: 'gain',
  },
  {
    id: 'crypto',
    name: 'Crypto',
    description: '24/7, high volatility, taker fees ~0.1%. Wider stops.',
    commissionPct: 0.001,
    slippagePct: 0.0012,
    maxRiskPerTrade: 0.015,
    chargeMarket: 'crypto',
    atrStopMultiplierBias: 1.5,
    accent: 'loss',
  },
];

export function getAssetPack(id: AssetPackId): AssetPack {
  return ASSET_PACKS.find(p => p.id === id) ?? ASSET_PACKS[0];
}

/** Resolve the auto pack based on the symbol / asset type. */
export function detectAssetPack(
  assetType: 'stock' | 'crypto',
  yahooSymbol?: string,
): AssetPack {
  if (assetType === 'crypto') return getAssetPack('crypto');
  if (yahooSymbol && isIndianYahooSymbol(yahooSymbol)) {
    // Heuristic: treat NIFTY/SENSEX/BANKNIFTY and well-known mega-caps as large.
    // Everything else NSE is treated as large by default too (safer slippage
    // for unknown tickers). Users can override via the pack selector.
    return getAssetPack('nse_large');
  }
  return getAssetPack('us_stock');
}

/** Effective pack — if user picked 'auto', resolve via detect. */
export function resolveActivePack(
  selected: AssetPackId,
  assetType: 'stock' | 'crypto',
  yahooSymbol?: string,
): AssetPack {
  if (selected === 'auto') return detectAssetPack(assetType, yahooSymbol);
  return getAssetPack(selected);
}
