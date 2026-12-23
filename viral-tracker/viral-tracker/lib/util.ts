export function fmt(n: number): string {
  return String(Math.round(Number(n) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

export function fmtShort(n: number): string {
  const v = Math.abs(n);
  const s = n < 0 ? '-' : '';
  if (v >= 1_000_000) return s + (v / 1_000_000).toFixed(v >= 10_000_000 ? 0 : 1).replace(/\.0$/, '') + 'M';
  if (v >= 1_000) return s + (v / 1_000).toFixed(v >= 100_000 ? 0 : 1).replace(/\.0$/, '') + 'K';
  return s + String(Math.round(v));
}

export function esc(s: unknown): string {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** "https://www.tiktok.com/@Name?x=1", "@Name" or "Name" -> "Name" */
export function userOf(s: unknown): string {
  return String(s ?? '')
    .trim()
    .replace(/^https?:\/\/(www\.)?tiktok\.com\/@?/i, '')
    .replace(/^@/, '')
    .split(/[/?#\s]/)[0];
}

export function parseLevels(s: string): number[] {
  return String(s || '')
    .split(/[\s,;]+/)
    .map(Number)
    .filter((n) => Number.isFinite(n) && n > 0)
    .sort((a, b) => a - b);
}

export function reached(levels: number[], views: number): number {
  let r = 0;
  for (const l of levels) if (views >= l) r = l;
  return r;
}

export function clamp(n: number, lo: number, hi: number): number {
  const v = Math.round(Number(n));
  return Math.max(lo, Math.min(hi, Number.isFinite(v) ? v : lo));
}

export function dayKey(d: Date, tz: string): string {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
  } catch {
    return d.toISOString().slice(0, 10);
  }
}

export function fmtDate(d: Date | string, tz: string): string {
  const date = typeof d === 'string' ? new Date(d) : d;
  if (isNaN(date.getTime())) return '';
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false
    }).formatToParts(date);
    const g = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
    const h = g('hour') === '24' ? '00' : g('hour');
    return `${g('year')}-${g('month')}-${g('day')} ${h}:${g('minute')}`;
  } catch {
    return date.toISOString().slice(0, 16).replace('T', ' ');
  }
}

export function validTimezone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}
