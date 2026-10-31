// Offline official-file importer. No production network or option-chain scraping.
export function csvRows(text: string): Record<string, string>[] {
  const lines = text.replace(/^\uFEFF/, '').trim().split(/\r?\n/);
  if (/^\d{8}$/.test(lines[0])) lines.shift();
  const parse = (line: string) => (line.match(/(?:"(?:[^"]|"")*"|[^,]*)(?:,|$)/g) ?? []).slice(0, -1).map(v => v.replace(/,$/, '').replace(/^"|"$/g, '').replace(/""/g, '"').trim());
  const headers = parse(lines.shift() ?? '');
  return lines.map(line => Object.fromEntries(parse(line).map((v, i) => [headers[i], v])));
}

export function importStockCatalogue(lotsCsv: string, strikesCsv: string, retrievedAt: string) {
  const lots = csvRows(lotsCsv), strikes = csvRows(strikesCsv);
  const months = Object.keys(lots[0] ?? {}).filter(k => /^[A-Z]{3}-\d{2}$/.test(k));
  const names = ['JAN','FEB','MAR','APR','MAY','JUN','JUL','AUG','SEP','OCT','NOV','DEC'];
  return lots.flatMap((r, index) => {
    const rows = strikes.filter(s => s.Symbol === r.SYMBOL && s['Symbol Type'] === 'EQUITY');
    if (!rows.length || !/^[A-Z0-9&-]{1,20}$/.test(r.SYMBOL)) return [];
    const contract_months: Record<string, { lot_size: number; strike_step: number; strike_steps: number[] }> = {};
    months.slice(0, 3).forEach((month, i) => {
      const lot = Number(r[month]);
      const steps = [...new Set(rows.filter(s => s['Month type'] === `M${i + 1}`).map(s => Number(s['Step Value'])).filter(n => Number.isFinite(n) && n > 0))].sort((a,b) => a-b);
      const m = names.indexOf(month.slice(0, 3)) + 1;
      if (Number.isInteger(lot) && lot > 0 && steps.length && m > 0) contract_months[`20${month.slice(-2)}-${String(m).padStart(2,'0')}`] = { lot_size: lot, strike_step: steps[0], strike_steps: steps };
    });
    const near = Object.values(contract_months)[0];
    if (!near) return [];
    return [{ symbol: r.SYMBOL, name: r.UNDERLYING, kind: 'stock', exchange: 'NSE', underlying_yahoo: `${r.SYMBOL}.NS`, lot_size: near.lot_size, strike_step: near.strike_step, tick_size: 0.05, expiry_weekday: 2, weekly_expiry: false, iv_factor: 1, fallback_iv: 0.15, is_active: true, sort_order: 100 + index, contract_months, effective_from: retrievedAt.slice(0,10), review_due: retrievedAt.slice(0,10), source_url: 'https://nsearchives.nseindia.com/content/fo/fo_mktlots.csv', source_retrieved_at: retrievedAt, notes: 'Due for review. Lot months: official fo_mktlots.csv; strike schedules: NSE_FO_SosScheme.csv (30 Oct 2026). Model ladder uses smallest published step per month, not a claim of listed strikes. Monthly ticks derived from historical month-end underlying close. Stock model IV uses completed historical realized volatility.' }];
  });
}