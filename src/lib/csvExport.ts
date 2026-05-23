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
  const headers = ['Date', 'Time', 'Symbol', 'Side', 'Price (₹)', 'Quantity', 'Total (₹)', 'P&L (₹)'];
  const rows = trades.map(t => {
    const d = new Date(t.timestamp);
    return [
      d.toLocaleDateString('en-IN'),
      d.toLocaleTimeString('en-IN'),
      escapeCSV(t.symbol),
      t.side.toUpperCase(),
      t.price.toFixed(2),
      t.quantity.toString(),
      t.total.toFixed(2),
      t.pnl !== undefined ? t.pnl.toFixed(2) : '',
    ].join(',');
  });
  return '\uFEFF' + [headers.join(','), ...rows].join('\n');
}

/**
 * Save on native Android/iOS using Cache directory (no permissions needed)
 * then share via the system share sheet so the user can save/send anywhere.
 */
async function saveNative(csv: string, filename: string): Promise<string> {
  // Write to Cache directory first (always writable, no permissions)
  const result = await Filesystem.writeFile({
    path: filename,
    data: csv,
    directory: Directory.Cache,
    encoding: Encoding.UTF8,
  });

  // Try to share the file so user can save to Downloads/Drive/etc.
  try {
    const { Share } = await import('@capacitor/share');
    await Share.share({
      title: filename,
      text: 'Trade history export',
      url: result.uri,
      dialogTitle: 'Save trade history',
    });
  } catch {
    // Share not available or dismissed — try ExternalStorage as fallback
    try {
      const extResult = await Filesystem.writeFile({
        path: `Download/${filename}`,
        data: csv,
        directory: Directory.ExternalStorage,
        encoding: Encoding.UTF8,
        recursive: true,
      });
      return extResult.uri;
    } catch {
      // If ExternalStorage also fails, the Cache write already succeeded
    }
  }

  return result.uri;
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

export async function exportTradesToCSV(trades: Trade[], filename = 'trade_history.csv'): Promise<string | void> {
  if (trades.length === 0) return;

  const csv = buildCSV(trades);

  if (Capacitor.isNativePlatform()) {
    const uri = await saveNative(csv, filename);
    return uri;
  } else {
    saveBrowser(csv, filename);
  }
}

/**
 * Generic CSV saver — accepts a pre-built CSV string. Uses the same
 * Cache + Share path on native (reliable on Android 11+ scoped storage)
 * and a Blob download on the web.
 */
export async function saveCSV(csv: string, filename: string): Promise<string | void> {
  const withBom = csv.startsWith('\uFEFF') ? csv : '\uFEFF' + csv;
  if (Capacitor.isNativePlatform()) {
    return await saveNative(withBom, filename);
  }
  saveBrowser(withBom, filename);
}
