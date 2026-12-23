import { apifyFetchItems } from './apify';
import { createRedisStore } from './redis-store';
import { sendToOwner } from './telegram';
import type { Deps } from './tracker';

export function makeDeps(): Deps {
  return {
    store: createRedisStore(),
    fetchItems: apifyFetchItems,
    send: sendToOwner,
    now: () => new Date()
  };
}
