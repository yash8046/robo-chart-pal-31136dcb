import type { Trade } from '@/stores/tradingStore';
import { Capacitor } from '@capacitor/core';
import { Filesystem, Directory, Encoding } from '@capacitor/filesystem';

function escapeCSV(val: string): string {
  if (val.includes(',') || val.includes('"') || val.includes('\n')) {
    return `"${val.replace(/"/g, '""')}"`;
  }
  return val;
}

function buildCSV(trades: Trade[]): string {
  const headers = ['Date', 'Time', 'Symbol', 'Side', 'Price', 'Quantity', 'Total', 'P&L'];
  const rows = trades.map(t => {
    const d = new Date(t.timestamp);
    // Use en-GB to force Latin numerals and ISO-ish date (avoids Android locale chars / commas in CSV)
    const date = d.toLocaleDateString('en-GB');
    const time = d.toLocaleTimeString('en-GB', { hour12: false });
    return [
      date,
      time,
      escapeCSV(t.symbol),
      t.side.toUpperCase(),
      t.price.toFixed(2),
      t.quantity.toString(),
      t.total.toFixed(2),
      t.pnl !== undefined && t.pnl !== null ? t.pnl.toFixed(2) : '',
    ].join(',');
  });
  return '\uFEFF' + [headers.join(','), ...rows].join('\n');
}

/**
 * Save on native Android/iOS. Tries the public Documents folder first, then
 * falls back to the app cache + Share sheet if scoped-storage write fails
 * (common on some Android 11+ OEM ROMs).
 */
async function saveNative(csv: string, filename: string): Promise<string> {
  const safeFilename = filename.endsWith('.csv') ? filename : `${filename}.csv`;

  // Best-effort permission ask (Android <=9). Harmless elsewhere.
  try {
    const permissions = await Filesystem.checkPermissions();
    if (permissions.publicStorage !== 'granted') {
      await Filesystem.requestPermissions();
    }
  } catch {
    /* no-op */
  }

  // 1) Try public Documents directory.
  try {
    const result = await Filesystem.writeFile({
      path: safeFilename,
      data: csv,
      directory: Directory.Documents,
      encoding: Encoding.UTF8,
      recursive: true,
    });
    return result.uri;
  } catch (docsErr) {
    console.warn('[csvExport] Documents write failed, falling back:', docsErr);
  }

  // 2) Fallback: write to ExternalStorage/Download (some OEMs only allow this).
  try {
    const result = await Filesystem.writeFile({
      path: `Download/${safeFilename}`,
      data: csv,
      directory: Directory.ExternalStorage,
      encoding: Encoding.UTF8,
      recursive: true,
    });
    return result.uri;
  } catch (extErr) {
    console.warn('[csvExport] ExternalStorage write failed, using Cache+Share:', extErr);
  }

  // 3) Final fallback: write into app Data dir. Not visible in Files app
  //    but guaranteed to succeed — better than opening a Share text sheet.
  const cached = await Filesystem.writeFile({
    path: `exports/${safeFilename}`,
    data: csv,
    directory: Directory.Data,
    encoding: Encoding.UTF8,
    recursive: true,
  });
  return cached.uri;
}

function saveBrowser(csv: string, filename: string): void {
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  setTimeout(() => {
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }, 100);
}

/** Append a timestamp before .csv so duplicate exports never silently overwrite. */
function uniquify(filename: string): string {
  const ts = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19); // 2026-05-23T10-48-46
  if (filename.toLowerCase().endsWith('.csv')) {
    return filename.replace(/\.csv$/i, `_${ts}.csv`);
  }
  return `${filename}_${ts}.csv`;
}

export async function exportTradesToCSV(trades: Trade[], filename = 'trade_history.csv'): Promise<string | void> {
  if (trades.length === 0) return;

  const csv = buildCSV(trades);
  const unique = uniquify(filename);

  if (Capacitor.isNativePlatform()) {
    const uri = await saveNative(csv, unique);
    return uri;
  } else {
    saveBrowser(csv, unique);
  }
}

/**
 * Generic CSV saver — accepts a pre-built CSV string. Saves directly to
 * Documents on native (with fallbacks) and uses a Blob download on the web.
 * Filename is auto-suffixed with a timestamp to avoid silent overwrites.
 */
export async function saveCSV(csv: string, filename: string): Promise<string | void> {
  const withBom = csv.startsWith('\uFEFF') ? csv : '\uFEFF' + csv;
  const unique = uniquify(filename);
  if (Capacitor.isNativePlatform()) {
    return await saveNative(withBom, unique);
  }
  saveBrowser(withBom, unique);
}

