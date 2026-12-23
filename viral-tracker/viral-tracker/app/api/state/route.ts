import { apifyConfigured } from '@/lib/apify';
import { createRedisStore, redisConfigured } from '@/lib/redis-store';
import { todaySummary, withGain } from '@/lib/report';
import { chatIdConfigured, telegramConfigured } from '@/lib/telegram';
import { DEFAULT_META, DEFAULT_SETTINGS } from '@/lib/types';
import { fmtDate, parseLevels } from '@/lib/util';

export const dynamic = 'force-dynamic';

export async function GET() {
  const config = {
    redis: redisConfigured(),
    apify: apifyConfigured(),
    telegram: telegramConfigured(),
    chatId: chatIdConfigured(),
    cronSecret: Boolean(process.env.CRON_SECRET)
  };
  if (!config.redis) {
    return Response.json({
      config, accounts: [], videos: [], settings: DEFAULT_SETTINGS, meta: DEFAULT_META,
      summary: { gained: 0, total: 0, count: 0 }, levels: { mine: [], competitor: [] }, lastRunText: ''
    });
  }
  try {
    const store = createRedisStore();
    const [accounts, videos, settings, meta] = await Promise.all([
      store.getAccounts(), store.getVideos(), store.getSettings(), store.getMeta()
    ]);
    const now = new Date();
    const list = Object.values(videos);
    return Response.json({
      config,
      accounts,
      videos: withGain(list, settings.timezone, now),
      settings,
      meta,
      summary: todaySummary(list, settings.timezone, now),
      levels: { mine: parseLevels(settings.milestonesMine), competitor: parseLevels(settings.milestonesCompetitors) },
      lastRunText: meta.lastRunAt ? fmtDate(meta.lastRunAt, settings.timezone) : ''
    });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : String(e), config }, { status: 500 });
  }
}
