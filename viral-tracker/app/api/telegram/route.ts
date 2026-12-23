import { after } from 'next/server';
import { handleCommand } from '@/lib/commands';
import { makeDeps } from '@/lib/deps';
import { sendMessage, webhookSecret } from '@/lib/telegram';

export const maxDuration = 300;
export const dynamic = 'force-dynamic';

// Telegram webhook. Replies instantly to Telegram, then does the work after the response is sent.
export async function POST(req: Request) {
  if (!process.env.TELEGRAM_BOT_TOKEN || req.headers.get('x-telegram-bot-api-secret-token') !== webhookSecret()) {
    return new Response('forbidden', { status: 403 });
  }
  const update = await req.json().catch(() => null);
  const msg = update?.message;
  if (msg?.text && msg.chat) {
    const chatId = String(msg.chat.id);
    const owner = process.env.TELEGRAM_CHAT_ID;
    if (!owner) {
      // Setup helper: until TELEGRAM_CHAT_ID is set, tell whoever messages the bot what their chat ID is.
      after(async () => {
        await sendMessage(chatId, `Your chat ID is <code>${chatId}</code>. Add it in Vercel as TELEGRAM_CHAT_ID, then redeploy.`);
      });
    } else if (chatId === owner) {
      after(async () => {
        try {
          await handleCommand(makeDeps(), msg.text);
        } catch (e) {
          await sendMessage(chatId, '⚠️ Command failed: ' + (e instanceof Error ? e.message : String(e)));
        }
      });
    }
  }
  return Response.json({ ok: true });
}
