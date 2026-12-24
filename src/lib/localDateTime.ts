// <input type="datetime-local"> works in the device's own time and has no zone.
// Slicing an ISO string into it shifted every saved time by the zone offset.
const pad = (n: number) => String(n).padStart(2, '0');

/** ISO time to the value of a datetime-local input. */
export function toLocalInput(iso: string | null | undefined): string {
  const d = iso ? new Date(iso) : null;
  if (!d || Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Value of a datetime-local input to an ISO time; null when it is empty or unfinished. */
export function fromLocalInput(value: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(value)) return null; // Date would also accept half a date
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}
