import { DEFAULT_META, DEFAULT_SETTINGS, type Account, type Meta, type Settings, type Store, type Video } from './types';

/** In-memory store used by the self-test. */
export function createMemoryStore(): Store {
  let accounts: Account[] = [];
  let videos: Record<string, Video> = {};
  let settings: Settings = { ...DEFAULT_SETTINGS };
  let meta: Meta = { ...DEFAULT_META };
  const snaps: Record<string, [number, number][]> = {};
  let locked = false;
  return {
    async getAccounts() { return structuredClone(accounts); },
    async setAccounts(a) { accounts = structuredClone(a); },
    async getVideos() { return structuredClone(videos); },
    async putVideos(v) { videos = { ...videos, ...structuredClone(v) }; },
    async getSettings() { return { ...settings }; },
    async setSettings(s) { settings = { ...s }; },
    async getMeta() { return { ...meta }; },
    async setMeta(m) { meta = { ...m }; },
    async addSnapshots(rows, nowMs, keepDays) {
      const cutoff = nowMs - keepDays * 86_400_000;
      for (const row of rows) {
        const arr = (snaps[row.id] ?? []).filter((p) => p[0] * 1000 >= cutoff);
        arr.push([Math.floor(nowMs / 1000), row.views]);
        snaps[row.id] = arr;
      }
    },
    async getSnapshots(id) { return snaps[id] ?? []; },
    async acquireLock() { if (locked) return false; locked = true; return true; },
    async releaseLock() { locked = false; }
  };
}
