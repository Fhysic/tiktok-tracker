import { createRedisStore } from '@/lib/redis-store';
import type { Account, AccountType } from '@/lib/types';
import { userOf } from '@/lib/util';

export const dynamic = 'force-dynamic';

function bad(message: string, status = 400) {
  return Response.json({ error: message }, { status });
}

export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const type: AccountType = body.type === 'competitor' ? 'competitor' : 'mine';
  const username = userOf(body.username);
  if (!username) return bad('Enter a TikTok username.');
  const store = createRedisStore();
  const accounts = await store.getAccounts();
  if (accounts.some((a) => userOf(a.username).toLowerCase() === username.toLowerCase())) {
    return bad(`@${username} is already tracked.`);
  }
  const account: Account = {
    id: crypto.randomUUID(),
    type,
    username,
    tiktokId: '',
    phone: String(body.phone ?? '').trim(),
    format: String(body.format ?? '').trim(),
    active: body.active !== false,
    lastChecked: '',
    status: 'New'
  };
  await store.setAccounts([...accounts, account]);
  return Response.json({ account });
}

export async function PATCH(req: Request) {
  const body = await req.json().catch(() => ({}));
  const store = createRedisStore();
  const accounts = await store.getAccounts();
  const acc = accounts.find((a) => a.id === body.id);
  if (!acc) return bad('Account not found.', 404);
  if (typeof body.phone === 'string') acc.phone = body.phone.trim();
  if (typeof body.format === 'string') acc.format = body.format.trim();
  if (typeof body.active === 'boolean') acc.active = body.active;
  if (typeof body.username === 'string') {
    const u = userOf(body.username);
    if (!u) return bad('Enter a TikTok username.');
    if (u.toLowerCase() !== userOf(acc.username).toLowerCase()) { acc.username = u; acc.tiktokId = ''; acc.status = 'New'; }
  }
  await store.setAccounts(accounts);
  return Response.json({ account: acc });
}

export async function DELETE(req: Request) {
  const id = new URL(req.url).searchParams.get('id');
  const store = createRedisStore();
  const accounts = await store.getAccounts();
  await store.setAccounts(accounts.filter((a) => a.id !== id));
  return Response.json({ ok: true });
}
