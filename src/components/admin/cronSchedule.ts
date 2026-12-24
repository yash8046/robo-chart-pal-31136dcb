// Scheduled jobs run on UTC cron times; admins plan in Indian time (UTC+5:30).
// A cron day starts at 05:30 in India, so its hours before 05:30 fall on the next
// calendar day. `days` therefore means "the day it starts" and never shifts.
const OFFSET = 330;
const DAY = 1440;

export type Schedule = { minute: number; hours: number[]; days: number[] };

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const pad = (n: number) => String(n).padStart(2, '0');
export const clock = (minutes: number) => { const m = ((minutes % DAY) + DAY) % DAY; return `${pad(Math.floor(m / 60))}:${pad(m % 60)}`; };
/** True when this Indian time belongs to the cron day that started the day before. */
export const isNextDay = (hour: number, minute: number) => hour * 60 + minute < OFFSET;

/** Values of one cron field, or null when it holds something else than numbers, lists, ranges and steps. */
function expand(field: string, max: number): number[] | null {
  const out = new Set<number>();
  for (const part of field.split(',')) {
    const m = part.match(/^(?:\*|(\d+)(?:-(\d+))?)(?:\/(\d+))?$/);
    if (!m) return null;
    const from = m[1] === undefined ? 0 : Number(m[1]);
    const to = m[1] === undefined ? max : m[2] !== undefined ? Number(m[2]) : m[3] ? max : from;
    const step = m[3] === undefined ? 1 : Number(m[3]);
    if (from > to || to > max || step < 1) return null;
    for (let i = from; i <= to; i += step) out.add(i);
  }
  return [...out].sort((a, b) => a - b);
}

function fields(expression: string) {
  const parts = expression.trim().split(/\s+/);
  if (parts.length !== 5 || parts[2] !== '*' || parts[3] !== '*') return null;
  const hours = expand(parts[1], 23);
  const days = expand(parts[4], 7);
  if (!hours || !days) return null;
  return { minute: parts[0], hours, days: [...new Set(days.map((d) => d % 7))].sort() };
}

/** Schedule in Indian time, or null for jobs that do not run at one fixed minute of an hour. */
export function parseSchedule(expression: string): Schedule | null {
  const f = fields(expression);
  if (!f || !/^\d{1,2}$/.test(f.minute) || Number(f.minute) > 59) return null;
  const times = f.hours.map((h) => (h * 60 + Number(f.minute) + OFFSET) % DAY);
  return { minute: times[0] % 60, hours: times.map((t) => Math.floor(t / 60)).sort((a, b) => a - b), days: f.days };
}

export function toCron({ minute, hours, days }: Schedule): string {
  const times = hours.map((h) => (h * 60 + minute - OFFSET + DAY) % DAY);
  const utcHours = times.map((t) => Math.floor(t / 60)).sort((a, b) => a - b);
  return `${times[0] % 60} ${utcHours.length === 24 ? '*' : utcHours.join(',')} * * ${days.length === 7 ? '*' : [...days].sort().join(',')}`;
}

function describeDays(days: number[]) {
  if (days.length === 7) return 'every day';
  if (days.join() === '1,2,3,4,5') return 'Monday to Friday';
  if (days.join() === '0,6') return 'at weekends';
  return `on ${days.map((d) => DAY_NAMES[d]).join(', ')}`;
}

/** One line in Indian time, for example "09:45 to 01:45, 13 times, Monday to Friday". */
export function describeSchedule(expression: string): string {
  const f = fields(expression);
  const step = f?.minute === '*' ? ['', '1'] : f?.minute.match(/^\*\/(\d+)$/);
  const minute = f && /^\d{1,2}$/.test(f.minute) ? Number(f.minute) : null;
  if (!f || (!step && minute === null)) return `Special schedule (UTC): ${expression}`;
  const gapless = f.hours[f.hours.length - 1] - f.hours[0] === f.hours.length - 1;
  const first = f.hours[0] * 60 + OFFSET;
  const last = f.hours[f.hours.length - 1] * 60 + OFFSET;
  if (step) {
    if (!gapless) return `Special schedule (UTC): ${expression}`;
    const when = f.hours.length === 24 ? 'all day' : `${clock(first)} to ${clock(last + 60)}`;
    return `${step[1] === '1' ? 'Every minute' : `Every ${step[1]} minutes`}, ${when}, ${describeDays(f.days)}`;
  }
  const times = f.hours.map((h) => clock(h * 60 + minute! + OFFSET));
  const when = times.length <= 4 ? times.join(', ') : `${times[0]} to ${times[times.length - 1]}, ${times.length} times`;
  return `${when}, ${describeDays(f.days)}`;
}
