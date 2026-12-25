/**
 * Last known server settings, kept on the device so that a start shows them at once.
 * Never put anything here that the server must decide (prices, rights, cash).
 */
export function readDevice<T>(key: string): T | null {
  try { return JSON.parse(localStorage.getItem(key) ?? 'null') as T | null; } catch { return null; }
}

export function writeDevice(key: string, value: unknown): void {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage full or blocked: the server still has it */ }
}
