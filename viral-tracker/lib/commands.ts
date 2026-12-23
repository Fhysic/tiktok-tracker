import { buildReport } from './report';
import { runTracker, type Deps } from './tracker';

export const HELP_TEXT =
  '<b>Viral Tracker commands</b>\n' +
  '/views runs a fresh scrape, then shows views gained today, total live views and the top 10 videos by views gained today.\n' +
  '/views [phone name] only shows videos on that phone.\n' +
  '/views [username] only shows that account.\n' +
  '/help shows this message.';

export async function handleCommand(d: Deps, text: string): Promise<void> {
  const parts = text.trim().split(/\s+/);
  const cmd = parts[0].toLowerCase().replace(/@.*$/, '');
  const arg = parts.slice(1).join(' ').trim();
  if (cmd === '/help' || cmd === '/start') return d.send(HELP_TEXT);
  if (cmd === '/views') return handleViews(d, arg);
}

async function handleViews(d: Deps, arg: string): Promise<void> {
  await d.send('⏳ Running a fresh scrape… this can take a minute or two.');
  const r = await runTracker(d);
  if (r.locked) return d.send('A run is already in progress. Try /views again in a minute or two.');
  const [videos, settings, meta] = await Promise.all([d.store.getVideos(), d.store.getSettings(), d.store.getMeta()]);
  const prefix = r.error ? '⚠️ The fresh scrape failed, so these are the last saved numbers.\n\n' : '';
  await d.send(prefix + buildReport(Object.values(videos), settings.timezone, meta, arg, d.now()));
}
