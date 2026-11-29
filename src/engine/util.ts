// Exact money and date helpers. All money is integer cents; rates are integer micro-dollars.
// Rounding is half up (away from zero for negatives), applied once per component per START_HERE.

export function roundHalfUpDiv(n: number, d: number): number {
  if (!Number.isSafeInteger(n) || !Number.isSafeInteger(d)) throw new Error(`unsafe integer ${n}/${d}`);
  if (d <= 0) throw new Error('divisor must be positive');
  if (n < 0) return -roundHalfUpDiv(-n, d);
  return Math.floor((2 * n + d) / (2 * d));
}

/** "1,234.56" | "$1,234.56" | "-12.3" → cents (exact, no floating point). */
export function dollarsToCents(s: string | undefined | null): number {
  if (s == null) return 0;
  const t = String(s).replace(/[$,\s]/g, '');
  if (t === '') return 0;
  const m = /^(-)?(\d*)(?:\.(\d+))?$/.exec(t);
  if (!m) throw new Error(`bad money "${s}"`);
  const sign = m[1] ? -1 : 1;
  const whole = Number(m[2] || '0');
  const frac = (m[3] || '').padEnd(3, '0');
  let c = whole * 100 + Number(frac.slice(0, 2));
  if (Number(frac[2]) >= 5) c += 1; // half up on the third decimal (inputs are 2dp in practice)
  return sign * c;
}

/** "$0.08" → 80_000 micro-dollars; "8.00" (Stripe decimal cents) handled by centsDecimalToMicros. */
export function dollarsToMicros(s: string): number {
  const t = s.replace(/[$,\s]/g, '');
  const m = /^(\d*)(?:\.(\d{0,6}))?$/.exec(t);
  if (!m) throw new Error(`bad rate "${s}"`);
  return Number(m[1] || '0') * 1_000_000 + Number((m[2] || '').padEnd(6, '0'));
}

/** Stripe unit_amount_decimal is decimal cents per unit: "8.00" → 80_000 micro-dollars. */
export function centsDecimalToMicros(s: string): number {
  const m = /^(\d*)(?:\.(\d{0,4}))?$/.exec(s.trim());
  if (!m) throw new Error(`bad unit_amount_decimal "${s}"`);
  return Number(m[1] || '0') * 10_000 + Number((m[2] || '').padEnd(4, '0'));
}

export function chargeCents(units: number, rateMicros: number): number {
  return roundHalfUpDiv(units * rateMicros, 10_000);
}

export function fmtUSD(cents: number, opts: { sign?: boolean } = {}): string {
  const neg = cents < 0;
  const a = Math.abs(cents);
  const s = `$${Math.floor(a / 100).toLocaleString('en-US')}.${String(a % 100).padStart(2, '0')}`;
  if (neg) return `−${s}`;
  return opts.sign && cents > 0 ? `+${s}` : s;
}

export function fmtRate(micros: number): string {
  const s = (micros / 1_000_000).toFixed(6).replace(/0+$/, '');
  return `$${s.endsWith('.') ? s + '00' : s.split('.')[1].length < 2 ? s + '0' : s}`;
}

export const fmtInt = (n: number) => n.toLocaleString('en-US');

// ---------------------------------------------------------------- dates (ISO yyyy-mm-dd, timezone-free day arithmetic)
const DAY = 86_400_000;
export function dayNum(iso: string): number {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return Date.UTC(y, m - 1, d) / DAY;
}
export function isoFromDayNum(n: number): string {
  return new Date(n * DAY).toISOString().slice(0, 10);
}
export function addDays(iso: string, n: number): string {
  return isoFromDayNum(dayNum(iso) + n);
}
export function addMonths(iso: string, n: number, day?: number): string {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1 + n, 1));
  const dim = new Date(Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth() + 1, 0)).getUTCDate();
  dt.setUTCDate(Math.min(day ?? d, dim));
  return dt.toISOString().slice(0, 10);
}
export function daysBetween(startIso: string, endExclIso: string): number {
  return dayNum(endExclIso) - dayNum(startIso);
}
/** Overlap in days of [a0,a1) and [b0,b1). */
export function overlapDays(a0: string, a1: string, b0: string, b1: string): number {
  return Math.max(0, Math.min(dayNum(a1), dayNum(b1)) - Math.max(dayNum(a0), dayNum(b0)));
}
export function ts(s: string): number {
  const t = Date.parse(s);
  if (Number.isNaN(t)) throw new Error(`bad timestamp "${s}"`);
  return t;
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export function monthIndex(name: string): number {
  const i = MONTHS.findIndex((m) => m.toLowerCase().startsWith(name.toLowerCase().slice(0, 3)));
  if (i < 0) throw new Error(`bad month "${name}"`);
  return i;
}
/** "October 16, 2026" → "2026-10-16" */
export function parseLongDate(s: string): string {
  const m = /([A-Za-z]+)\s+(\d{1,2}),\s*(\d{4})/.exec(s);
  if (!m) throw new Error(`bad date "${s}"`);
  return `${m[3]}-${String(monthIndex(m[1]) + 1).padStart(2, '0')}-${m[2].padStart(2, '0')}`;
}
export function monthLabel(ym: string, long = false): string {
  const [y, m] = ym.split('-').map(Number);
  return long ? `${MONTHS[m - 1]} ${y}` : `${MONTHS[m - 1].slice(0, 3)} ${y}`;
}
export function fmtDate(iso: string): string {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return `${MONTHS[m - 1].slice(0, 3)} ${d}, ${y}`;
}
/** Date and wall-clock time exactly as written in the source, no time-zone conversion: "Nov 3, 2026, 8:30 AM". */
export function fmtDateTime(iso: string): string {
  const m = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}):(\d{2})/.exec(iso ?? '');
  if (!m) return /^\d{4}-\d{2}-\d{2}/.test(iso ?? '') ? fmtDate(iso) : iso;
  return `${fmtDate(m[1])}, ${((+m[2] + 11) % 12) + 1}:${m[3]} ${+m[2] < 12 ? 'AM' : 'PM'}`;
}
