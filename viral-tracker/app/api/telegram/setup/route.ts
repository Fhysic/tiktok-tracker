import { tgCall, webhookSecret } from '@/lib/telegram';

export const dynamic = 'force-dynamic';

// Connects the bot to this site so /views and /help work. Run from the dashboard (Settings > Connect Telegram).
export async function POST(req: Request) {
  if (!process.env.TELEGRAM_BOT_TOKEN) {
    return Response.json({ error: 'Add TELEGRAM_BOT_TOKEN in Vercel, then redeploy.' }, { status: 400 });
  }
  const host = req.headers.get('x-forwarded-host') || req.headers.get('host') || new URL(req.url).host;
  const proto = req.headers.get('x-forwarded-proto') || 'https';
  const url = `${proto}://${host}/api/telegram`;
  try {
    await tgCall('setWebhook', { url, secret_token: webhookSecret(), allowed_updates: ['message'], drop_pending_updates: true });
    await tgCall('setMyCommands', {
      commands: [
        { command: 'views', description: 'Fresh scrape + views gained today' },
        { command: 'help', description: 'Show commands' }
      ]
    });
    return Response.json({ ok: true, url });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : String(e) }, { status: 502 });
  }
}
