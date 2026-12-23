import { createHash } from 'node:crypto';

export function telegramConfigured(): boolean {
  return Boolean(process.env.TELEGRAM_BOT_TOKEN);
}

export function chatIdConfigured(): boolean {
  return Boolean(process.env.TELEGRAM_CHAT_ID);
}

/** Derived from the bot token so you don't need a separate env var. */
export function webhookSecret(): string {
  return createHash('sha256').update(`${process.env.TELEGRAM_BOT_TOKEN ?? ''}:viral-tracker`).digest('hex').slice(0, 48);
}

export async function tgCall<T = unknown>(method: string, payload: Record<string, unknown> = {}): Promise<T> {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) throw new Error('TELEGRAM_BOT_TOKEN is not set.');
  const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  let body: { ok?: boolean; result?: T; description?: string } = {};
  try { body = await res.json(); } catch { /* ignore */ }
  if (!body.ok) throw new Error(`Telegram ${method} failed: ${body.description ?? `HTTP ${res.status}`}`);
  return body.result as T;
}

export function chunk(text: string, max = 3800): string[] {
  const out: string[] = [];
  let cur = '';
  for (const block of text.split('\n\n')) {
    if (cur && cur.length + 2 + block.length > max) { out.push(cur); cur = block; }
    else cur = cur ? `${cur}\n\n${block}` : block;
  }
  if (cur) out.push(cur);
  return out;
}

export async function sendMessage(chatId: string, html: string): Promise<void> {
  for (const part of chunk(html)) {
    await tgCall('sendMessage', {
      chat_id: chatId,
      text: part.slice(0, 4000),
      parse_mode: 'HTML',
      link_preview_options: { is_disabled: true }
    });
  }
}

export async function sendToOwner(html: string): Promise<void> {
  const chat = process.env.TELEGRAM_CHAT_ID;
  if (!process.env.TELEGRAM_BOT_TOKEN || !chat) {
    console.log('[telegram not configured] ' + html.slice(0, 200));
    return;
  }
  await sendMessage(chat, html);
}
