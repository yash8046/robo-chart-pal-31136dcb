// Shared notification copy library.
//
// Design rules (enforced by every helper below):
//   1. One main message per push — no laundry lists.
//   2. Two-line structure: short attention-grabbing title + one concise body line.
//   3. Create curiosity ("see what's driving the move"), avoid robotic phrasing.
//   4. Personalise with the user's first name where possible ({name} token —
//      send-push expands it).
//   5. Never mention more than 3 symbols. Prefer 1 standout + count summary.
//   6. Strictly non-advisory tone — no buy/sell/long/short/target/stop verbs as
//      recommendations. Use observational language only.
//
// Helpers return { title, body } so callers can plug them into send-push.

export type Region = "IN" | "US" | "CRYPTO";
export interface Mover { sym: string; name?: string; ch: number; price?: number }

const sign = (n: number) => (n >= 0 ? "+" : "");
const pct = (n: number) => `${sign(n)}${n.toFixed(2)}%`;
const cleanSym = (s: string) => s.replace(/\.NS$|\.BO$/i, "").replace(/USDT$|USDC$|BUSD$/i, "");
const displayName = (m: Mover) => (m.name && m.name.length <= 18 ? m.name : cleanSym(m.sym));

// ---------------------------------------------------------------------------
// Market sessions (opening bell, midday, closing bell, hourly buckets, crypto
// daily slots). Used by notify-market-sessions.
// ---------------------------------------------------------------------------

export interface MarketLabel { emoji: string; label: string }

export function marketSlotCopy(
  slotId: string,
  m: MarketLabel,
  top?: Mover | null,
): { title: string; body: string } {
  const star = top && Math.abs(top.ch) >= 0.01 ? top : null;
  const isUp = star ? star.ch >= 0 : false;
  const absPct = star ? `${Math.abs(star.ch).toFixed(2)}%` : "";
  const sym = star ? cleanSym(star.sym) : "";

  switch (slotId) {
    case "pre_open_15":
      return {
        title: `🔔 Opening bell in 15 minutes`,
        body: star
          ? (isUp
              ? `${sym} is showing early strength, up ${absPct} pre-market.`
              : `${sym} is under early pressure, down ${absPct} pre-market.`)
          : `${m.label} is about to open — today's movers are starting to emerge.`,
      };
    case "open":
      return {
        title: `${m.emoji} ${m.label} is live`,
        body: star
          ? (isUp
              ? `${sym} leads the early move, up ${absPct}.`
              : `${sym} is the early laggard, down ${absPct}.`)
          : `Trading just started — see what's catching attention.`,
      };
    case "post_open_30":
      return {
        title: star
          ? (isUp ? `⚡ ${sym} stealing the spotlight` : `📉 ${sym} under early pressure`)
          : `⚡ 30 minutes in`,
        body: star
          ? (isUp
              ? `Already up ${absPct} — see what traders are watching.`
              : `Already down ${absPct} — see what's weighing on the tape.`)
          : `Early trends are forming. Tap to see today's standouts.`,
      };
    case "midday":
      return {
        title: `☀️ Midday check-in`,
        body: star
          ? (isUp
              ? `${sym} is leading the tape, up ${absPct}.`
              : `${sym} is the biggest drag, down ${absPct}.`)
          : `Halfway through the session — see what's shifting.`,
      };
    case "pre_close_60":
      return {
        title: `⏳ Closing bell in 1 hour`,
        body: star
          ? (isUp
              ? `${sym} is leading today's tape, up ${absPct}.`
              : `${sym} is today's steepest fall, down ${absPct}.`)
          : `Final hour — moves often accelerate before the close.`,
      };
    case "close":
      return {
        title: `🔕 ${m.label} just closed`,
        body: star
          ? (isUp
              ? `${sym} topped today's tape, up ${absPct}.`
              : `${sym} took the biggest hit, down ${absPct}.`)
          : `Session wrapped. Tap to see how the day finished.`,
      };
    case "eod_summary":
    default:
      return {
        title: `📊 Today's ${m.label} recap is ready`,
        body: star
          ? (isUp
              ? `${sym} led the action, up ${absPct}. See the full story.`
              : `${sym} led the decliners, down ${absPct}. See the full story.`)
          : `See the day's biggest moves and what shaped the close.`,
      };
  }
}

export function hourlyMoversCopy(m: MarketLabel, top?: Mover | null) {
  if (!top) {
    return {
      title: `⚡ Something's moving in ${m.label}`,
      body: `Fresh action this hour — tap to see the standouts.`,
    };
  }
  const isUp = top.ch >= 0;
  const sym = cleanSym(top.sym);
  const abs = Math.abs(top.ch).toFixed(2);
  return {
    title: isUp ? `⚡ ${sym} stealing the spotlight` : `📉 ${sym} sliding fast`,
    body: `${isUp ? "Up" : "Down"} ${abs}% — the biggest move in ${m.label} this hour.`,
  };
}

function istHourNow(): number {
  const s = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata", hour: "2-digit", hour12: false,
  }).format(new Date());
  const h = parseInt(s, 10);
  return Number.isFinite(h) ? h : 12;
}

export function cryptoSlotCopy(slotId: string, top?: Mover | null) {
  const star = top && Math.abs(top.ch) >= 0.01 ? top : null;
  // Synthetic substitute slots emitted by notify-market-sessions when a stock
  // market is closed (weekend / exchange holiday). We deliberately reuse the
  // normal crypto copy and pick which variant by the *actual IST hour* — not
  // by the stock slot's name — so a 10:00 AM NY substitute fired at 7:30 PM
  // IST never lands as "Crypto morning brief".
  let resolvedSlot = slotId;
  if (slotId.startsWith("sub_")) {
    const h = istHourNow();
    if (h < 11) resolvedSlot = "morning_brief";
    else if (h < 16) resolvedSlot = "midday";
    else if (h < 20) resolvedSlot = "afternoon_check";
    else resolvedSlot = "eod_summary";
  }

  switch (resolvedSlot) {

    case "morning_brief":
      return {
        title: `🌅 Crypto morning brief`,
        body: star
          ? `${cleanSym(star.sym)} ${pct(star.ch)} set the overnight tone.`
          : `Overnight crypto action is in — see what shifted.`,
      };
    case "midday":
      return {
        title: `⚡ Crypto midday check`,
        body: star
          ? `${cleanSym(star.sym)} ${pct(star.ch)} is leading the session right now.`
          : `Crypto's moving — see who's leading the tape.`,
      };
    case "afternoon_check":
      return {
        title: `📈 Crypto afternoon check`,
        body: star
          ? `${cleanSym(star.sym)} ${pct(star.ch)} is leading the tape right now.`
          : `Crypto's still moving — see what's catching the bid.`,
      };
    case "eod_summary":
    default:
      return {
        title: `🌙 Crypto wrap-up`,
        body: star
          ? `${cleanSym(star.sym)} ${pct(star.ch)} was today's standout move.`
          : `Tap to see how the crypto day finished.`,
      };
  }
}


// ---------------------------------------------------------------------------
// Top movers blasts (notify-top-gainers, notify-crypto-movers).
// One headline star, body teases the reason to tap.
// ---------------------------------------------------------------------------

export function topMoversCopy(
  region: "IN" | "US",
  type: "gainers" | "losers",
  movers: { name: string; symbol: string; change: number }[],
  closingHint?: string,
): { title: string; body: string } {
  const market = region === "IN" ? "Indian" : "US";
  const star = movers[0];
  if (!star) {
    return {
      title: type === "gainers" ? `🚀 ${market} stocks heating up` : `📉 ${market} stocks under pressure`,
      body: `Tap to see today's biggest movers.`,
    };
  }
  const others = movers.length - 1;
  const tail = others > 0 ? ` ${others === 1 ? "Another name is" : `${others} more are`} moving with it.` : "";
  if (type === "gainers") {
    return {
      title: `🚀 ${star.name} stealing the spotlight`,
      body: `Up ${star.change.toFixed(2)}% — leading today's ${market} rally.${tail}${closingHint ? ` ${closingHint}` : ""}`,
    };
  }
  return {
    title: `📉 Pressure building on ${star.name}`,
    body: `Down ${Math.abs(star.change).toFixed(2)}% — steepest fall in today's ${market} tape.${tail}${closingHint ? ` ${closingHint}` : ""}`,
  };
}

export function topMoversClosingHint(region: "IN" | "US", istHour: number): string | undefined {
  if (region === "IN") {
    if (istHour === 14) return "Closing bell in about 1.5 hours.";
    if (istHour === 15) return "Closing bell within 30 minutes.";
  }
  if (region === "US") {
    if (istHour === 22) return "US close in about 3 hours.";
    if (istHour === 23) return "US close approaching — about 2 hours left.";
  }
  return undefined;
}

export function cryptoMoversCopy(
  type: "gainers" | "losers",
  movers: { base: string; change: number }[],
): { title: string; body: string } {
  const star = movers[0];
  if (!star) {
    return {
      title: type === "gainers" ? `🚀 Crypto picking up steam` : `📉 Crypto under pressure`,
      body: `Tap to see what's driving the 24h moves.`,
    };
  }
  if (type === "gainers") {
    return {
      title: `🚀 ${star.base} breaking higher`,
      body: `Up ${star.change.toFixed(2)}% in 24h — momentum is accelerating across crypto.`,
    };
  }
  return {
    title: `📉 ${star.base} under heavy pressure`,
    body: `Down ${Math.abs(star.change).toFixed(2)}% in 24h — selling is widening across crypto.`,
  };
}

// ---------------------------------------------------------------------------
// Watchlist & portfolio (per-user) movers
// ---------------------------------------------------------------------------

export interface SimpleMover { display: string; changePct: number }

export function watchlistCopy(movers: SimpleMover[]): { title: string; body: string } {
  if (!movers.length) {
    return { title: `👀 Something changed in your watchlist`, body: `Tap to see today's action.` };
  }
  const star = movers[0];
  const sym = cleanSym(star.display);
  if (movers.length === 1) {
    return {
      title: `👀 ${sym} is moving in your watchlist`,
      body: `${pct(star.changePct)} today — see what's driving the move.`,
    };
  }
  if (movers.length === 2) {
    return {
      title: `👀 2 watchlist names heating up`,
      body: `${sym} ${pct(star.changePct)} is leading the move. Tap to see the rest.`,
    };
  }
  return {
    title: `👀 ${movers.length} watchlist names are moving`,
    body: `${sym} ${pct(star.changePct)} leads — see what else changed today.`,
  };
}

export function portfolioCopy(movers: SimpleMover[]): { title: string; body: string } {
  if (!movers.length) {
    return { title: `📊 Your portfolio is on the move`, body: `Tap to review what changed today.` };
  }
  const gainers = movers.filter((m) => m.changePct > 0);
  const losers = movers.filter((m) => m.changePct < 0);
  const star = movers[0];
  const sym = cleanSym(star.display);

  // Loss-dominated → P0-style risk framing
  if (losers.length > gainers.length && star.changePct < 0) {
    return {
      title: `⚠️ Risk increasing in your portfolio`,
      body: `${sym} is down ${Math.abs(star.changePct).toFixed(2)}%. Review before the trend worsens.`,
    };
  }
  // Gain-dominated → celebrate
  if (gainers.length >= losers.length && star.changePct > 0) {
    return {
      title: `📈 Nice move, {name}`,
      body: `${sym} is up ${star.changePct.toFixed(2)}% — your standout position today.`,
    };
  }
  // Mixed
  const topG = gainers[0];
  const topL = losers[0];
  return {
    title: `📊 Your portfolio is on the move`,
    body: topG && topL
      ? `${cleanSym(topG.display)} ${pct(topG.changePct)} leads, ${cleanSym(topL.display)} ${pct(topL.changePct)} lags.`
      : `${sym} ${pct(star.changePct)} is today's standout. Tap to review.`,
  };
}

// ---------------------------------------------------------------------------
// Order fills (target hit, stop loss, plain limit/queued)
// ---------------------------------------------------------------------------

export function orderFillCopy(opts: {
  category: "stop_loss" | "target" | "limit" | "queued";
  symbol: string;
  side: "buy" | "sell";
  quantity: number;
  fillPriceText: string;
  pnlText?: string | null;
}): { title: string; body: string } {
  const sym = cleanSym(opts.symbol);
  if (opts.category === "stop_loss") {
    return {
      title: `🛡️ Risk protection activated on ${sym}`,
      body: `Stop loss triggered at ${opts.fillPriceText}${opts.pnlText ? ` — P&L ${opts.pnlText}` : ""}. Further downside capped.`,
    };
  }
  if (opts.category === "target") {
    return {
      title: `🎯 Target achieved on ${sym}`,
      body: `Your predicted move played out at ${opts.fillPriceText}${opts.pnlText ? ` — P&L ${opts.pnlText}` : ""}.`,
    };
  }
  return {
    title: `✅ ${sym} order filled`,
    body: `Your ${opts.side === "sell" ? "sell" : "buy"} of ${opts.quantity} unit${opts.quantity === 1 ? "" : "s"} went through at ${opts.fillPriceText}.`,
  };
}

// ---------------------------------------------------------------------------
// Price alerts (in-app + push)
// ---------------------------------------------------------------------------

export function priceAlertCopy(
  symbol: string,
  condition: "above" | "below",
  target: number,
  current: number,
): { title: string; body: string } {
  const sym = cleanSym(symbol);
  if (condition === "above") {
    return {
      title: `🔔 ${sym} crossed your alert`,
      body: `Now at ${current.toFixed(2)}, above your ${target.toFixed(2)} level. Tap to see the move.`,
    };
  }
  return {
    title: `🔔 ${sym} dipped below your alert`,
    body: `Now at ${current.toFixed(2)}, under your ${target.toFixed(2)} level. Tap to see what's happening.`,
  };
}

// ---------------------------------------------------------------------------
// Plan / billing
// ---------------------------------------------------------------------------

export function planExpiringCopy(plan: string, hoursLeft: number, daysLeft: number) {
  const planName = plan.charAt(0).toUpperCase() + plan.slice(1);
  const urgent = hoursLeft <= 24;
  if (urgent) {
    return {
      title: `🚨 ${planName} plan ends in ${hoursLeft}h`,
      body: `Renew now to keep your premium features active without interruption.`,
    };
  }
  return {
    title: `⏰ ${planName} plan winds down in ${daysLeft} days`,
    body: `A quick renewal keeps everything running. Tap to extend.`,
  };
}

export function planExpiredCopy(plan: string) {
  const planName = plan.charAt(0).toUpperCase() + plan.slice(1);
  return {
    title: `❌ Your ${planName} plan just ended`,
    body: `Renew to bring premium features back online.`,
  };
}
