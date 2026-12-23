import { createRedisStore } from '@/lib/redis-store';
import { DEFAULT_SETTINGS, type Settings } from '@/lib/types';
import { clamp, parseLevels, validTimezone } from '@/lib/util';

export const dynamic = 'force-dynamic';

export async function PUT(req: Request) {
  const b = await req.json().catch(() => ({}));
  const store = createRedisStore();
  const cur = await store.getSettings();
  const next: Settings = { ...cur };

  if (b.videosPerAccount !== undefined) next.videosPerAccount = clamp(b.videosPerAccount, 1, 100);
  if (b.maxCostPerRunUsd !== undefined) {
    const n = Number(b.maxCostPerRunUsd);
    if (!(n > 0 && n <= 100)) return Response.json({ error: 'Max cost per run must be between 0 and 100 USD.' }, { status: 400 });
    next.maxCostPerRunUsd = n;
  }
  if (b.gainingFastViews !== undefined) next.gainingFastViews = clamp(b.gainingFastViews, 1, 100_000_000);
  if (b.maxAlertAgeDays !== undefined) next.maxAlertAgeDays = clamp(b.maxAlertAgeDays, 1, 365);
  for (const key of ['milestonesMine', 'milestonesCompetitors'] as const) {
    if (b[key] !== undefined) {
      const levels = parseLevels(String(b[key]));
      if (!levels.length) return Response.json({ error: 'Enter at least one milestone, e.g. 5000, 10000.' }, { status: 400 });
      next[key] = levels.join(',');
    }
  }
  if (b.timezone !== undefined) {
    const tz = String(b.timezone).trim() || DEFAULT_SETTINGS.timezone;
    if (!validTimezone(tz)) return Response.json({ error: `"${tz}" is not a valid time zone. Try something like America/New_York.` }, { status: 400 });
    next.timezone = tz;
  }
  await store.setSettings(next);
  return Response.json({ settings: next });
}
