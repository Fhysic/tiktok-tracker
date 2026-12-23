import { dayKey, esc, fmt, fmtDate } from './util';
import type { Meta, Video } from './types';

export type VideoWithGain = Video & { gainToday: number };

export function withGain(videos: Video[], tz: string, now: Date): VideoWithGain[] {
  const today = dayKey(now, tz);
  return videos.map((v) => ({ ...v, gainToday: v.dayKey === today ? v.views - v.dayStartViews : 0 }));
}

export function todaySummary(videos: Video[], tz: string, now: Date) {
  const mine = withGain(videos.filter((v) => v.type === 'mine'), tz, now);
  return {
    gained: mine.reduce((s, v) => s + v.gainToday, 0),
    total: mine.reduce((s, v) => s + v.views, 0),
    count: mine.length
  };
}

/** Text for the Telegram /views command. `filter` is a phone name or a username. */
export function buildReport(videos: Video[], tz: string, meta: Meta, filter: string, now: Date): string {
  const f = filter.trim().replace(/^@/, '').toLowerCase();
  const mine = withGain(
    videos.filter((v) => v.type === 'mine' && (!f || v.phone.toLowerCase() === f || v.account.toLowerCase() === f)),
    tz, now
  );
  if (!mine.length) {
    return f
      ? `No tracked videos found for "${esc(filter)}". Use a phone name or username exactly as it appears in the dashboard.`
      : 'No videos tracked yet. Add accounts in the dashboard and run a check first.';
  }
  const gained = mine.reduce((s, v) => s + v.gainToday, 0);
  const total = mine.reduce((s, v) => s + v.views, 0);
  const top = [...mine].filter((v) => v.gainToday > 0).sort((a, b) => b.gainToday - a.gainToday).slice(0, 10);

  let out =
    `📊 <b>Views today</b>${f ? ` (${esc(filter)})` : ''}\n` +
    `Gained today: <b>${gained >= 0 ? '+' : ''}${fmt(gained)}</b>\n` +
    `Total live views: <b>${fmt(total)}</b> across ${mine.length} videos\n` +
    `Last check: ${esc(meta.lastRunAt ? fmtDate(meta.lastRunAt, tz) : 'n/a')}`;
  if (!top.length) return out + '\n\nNo videos have gained views yet today.';
  out += `\n\n🏆 <b>Top ${top.length} by views gained today</b>`;
  top.forEach((v, i) => {
    out += `\n${i + 1}. <b>+${fmt(v.gainToday)}</b> → ${fmt(v.views)} total · @${esc(v.account)}` +
      (v.phone ? ` · ${esc(v.phone)}` : '') + `\n${esc(v.link)}`;
  });
  return out;
}
