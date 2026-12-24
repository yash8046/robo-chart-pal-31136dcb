import { Sparkles, Crown, Zap } from 'lucide-react';
import { Link } from 'react-router-dom';

export type AiTier = 'free' | 'standard' | 'advanced';

interface Props {
  tier?: AiTier | null;
  /** Compact size for tight headers. */
  size?: 'sm' | 'md';
  /** When true and tier is free, render an "Upgrade" hint chip instead of nothing. */
  showFreeHint?: boolean;
  className?: string;
}

const TIER_META = {
  free: {
    label: 'Standard',
    icon: Sparkles,
    color: 'hsl(var(--muted-foreground))',
    bg: 'hsl(var(--muted-foreground) / 0.12)',
    border: 'hsl(var(--muted-foreground) / 0.2)',
    glow: 'transparent',
  },
  standard: {
    // "Pro" tier
    label: 'Pro',
    icon: Zap,
    color: 'hsl(199 89% 60%)',
    bg: 'linear-gradient(135deg, hsl(199 89% 50% / 0.18), hsl(199 89% 60% / 0.08))',
    border: 'hsl(199 89% 60% / 0.35)',
    glow: '0 0 12px -2px hsl(199 89% 60% / 0.45)',
  },
  advanced: {
    // "Elite" tier
    label: 'Elite',
    icon: Crown,
    color: 'hsl(45 95% 60%)',
    bg: 'linear-gradient(135deg, hsl(45 95% 50% / 0.22), hsl(28 95% 55% / 0.12))',
    border: 'hsl(45 95% 60% / 0.4)',
    glow: '0 0 14px -2px hsl(45 95% 60% / 0.5)',
  },
} as const;

/**
 * Visible indicator that the current AI response was produced by a
 * higher-quality model + deeper prompt. Free tier renders nothing by
 * default (set `showFreeHint` for an "Upgrade for deeper analysis" chip).
 * Elite tier renders a single golden crown badge — no text label.
 */
export default function AiTierBadge({ tier, size = 'sm', showFreeHint = false, className = '' }: Props) {
  if (!tier) return null;

  if (tier === 'free') {
    if (!showFreeHint) return null;
    return (
      <Link
        to="/credits"
        className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full font-bold uppercase tracking-wider transition-all active:scale-95 ${
          size === 'sm' ? 'text-[10px]' : 'text-[10px]'
        } ${className}`}
        style={{
          color: 'hsl(199 89% 65%)',
          background: 'hsl(199 89% 50% / 0.1)',
          border: '1px solid hsl(199 89% 60% / 0.25)',
        }}
      >
        <Sparkles className={size === 'sm' ? 'w-2.5 h-2.5' : 'w-3 h-3'} />
        Upgrade
      </Link>
    );
  }

  // Elite tier → just a golden crown, no text.
  if (tier === 'advanced') {
    const iconSize = size === 'sm' ? 'w-3.5 h-3.5' : 'w-4 h-4';
    return (
      <span
        className={`inline-flex items-center justify-center rounded-full ${
          size === 'sm' ? 'w-5 h-5' : 'w-6 h-6'
        } ${className}`}
        style={{
          color: 'hsl(45 95% 60%)',
          background: 'linear-gradient(135deg, hsl(45 95% 50% / 0.22), hsl(28 95% 55% / 0.12))',
          border: '1px solid hsl(45 95% 60% / 0.4)',
          boxShadow: '0 0 14px -2px hsl(45 95% 60% / 0.5)',
        }}
        title="Elite tier AI — deepest analysis"
        aria-label="Elite tier"
      >
        <Crown className={iconSize} fill="currentColor" />
      </span>
    );
  }

  const meta = TIER_META[tier];
  const Icon = meta.icon;
  return (
    <span
      className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full font-bold uppercase tracking-wider ${
        size === 'sm' ? 'text-[10px]' : 'text-[10px]'
      } ${className}`}
      style={{
        color: meta.color,
        background: meta.bg,
        border: `1px solid ${meta.border}`,
        boxShadow: meta.glow,
      }}
      title={`${meta.label} tier AI — deeper model, richer analysis`}
    >
      <Icon className={size === 'sm' ? 'w-2.5 h-2.5' : 'w-3 h-3'} />
      {meta.label}
    </span>
  );
}
