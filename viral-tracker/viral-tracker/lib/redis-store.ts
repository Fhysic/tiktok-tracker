import { Redis } from '@upstash/redis';
import { DEFAULT_META, DEFAULT_SETTINGS, type Account, type Meta, type Settings, type Store, type Video } from './types';

const K_ACCOUNTS = 'vt:accounts';
const K_VIDEOS = 'vt:videos';
const K_SNAPS = 'vt:snaps';
const K_SETTINGS = 'vt:settings';
const K_META = 'vt:meta';
const K_LOCK = 'vt:lock';

type SnapPoints = [number, number][];

export function redisConfigured(): boolean {
  return Boolean(
    (process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL) &&
      (process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN)
  );
}

function client(): Redis {
  const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;
  if (!url || !token) {
    throw new Error('Redis is not connected. In Vercel open the Storage tab, add an Upstash Redis database, then redeploy.');
  }
  return new Redis({ url, token });
}

function chunks<T>(arr: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

export function createRedisStore(): Store {
  const r = client();
  return {
    async getAccounts() {
      return (await r.get<Account[]>(K_ACCOUNTS)) ?? [];
    },
    async setAccounts(a) {
      await r.set(K_ACCOUNTS, a);
    },
    async getVideos() {
      return (await r.hgetall<Record<string, Video>>(K_VIDEOS)) ?? {};
    },
    async putVideos(v) {
      for (const part of chunks(Object.entries(v), 100)) {
        await r.hset(K_VIDEOS, Object.fromEntries(part));
      }
    },
    async getSettings() {
      return { ...DEFAULT_SETTINGS, ...((await r.get<Partial<Settings>>(K_SETTINGS)) ?? {}) };
    },
    async setSettings(s) {
      await r.set(K_SETTINGS, s);
    },
    async getMeta() {
      return { ...DEFAULT_META, ...((await r.get<Partial<Meta>>(K_META)) ?? {}) };
    },
    async setMeta(m) {
      await r.set(K_META, m);
    },
    async addSnapshots(rows, nowMs, keepDays) {
      const cutoff = nowMs - keepDays * 86_400_000;
      const nowSec = Math.floor(nowMs / 1000);
      for (const part of chunks(rows, 100)) {
        const ids = part.map((x) => x.id);
        const cur = (await r.hmget<Record<string, SnapPoints>>(K_SNAPS, ...ids)) ?? {};
        const upd: Record<string, SnapPoints> = {};
        for (const row of part) {
          const arr = (cur[row.id] ?? []).filter((p) => p[0] * 1000 >= cutoff);
          arr.push([nowSec, row.views]);
          upd[row.id] = arr;
        }
        await r.hset(K_SNAPS, upd);
      }
    },
    async getSnapshots(id) {
      return (await r.hget<SnapPoints>(K_SNAPS, id)) ?? [];
    },
    async acquireLock() {
      const ok = await r.set(K_LOCK, '1', { nx: true, ex: 330 });
      return ok === 'OK';
    },
    async releaseLock() {
      await r.del(K_LOCK);
    }
  };
}
