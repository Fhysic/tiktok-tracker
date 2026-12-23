import { chatIdConfigured, sendToOwner, telegramConfigured } from '@/lib/telegram';

export const dynamic = 'force-dynamic';

export async function POST() {
  if (!telegramConfigured() || !chatIdConfigured()) {
    return Response.json({ error: 'Add TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID in Vercel, then redeploy.' }, { status: 400 });
  }
  try {
    await sendToOwner('✅ <b>Viral Tracker test alert</b>\nIf you can read this, alerts are working.');
    return Response.json({ ok: true });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : String(e) }, { status: 502 });
  }
}
