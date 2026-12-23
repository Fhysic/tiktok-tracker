import type { ApifyItem } from './types';

export function apifyConfigured(): boolean {
  return Boolean(process.env.APIFY_TOKEN);
}

export function buildInput(profiles: string[], perAccount: number): Record<string, unknown> {
  return {
    profiles,
    profileSorting: 'latest',
    excludePinnedPosts: true,
    resultsPerPage: perAccount,
    maxItems: perAccount * profiles.length,
    // Blank out every other source: the actor's defaults include a search term that would waste the item budget.
    startUrls: [],
    keywords: [],
    searchQueries: [],
    hashtags: [],
    postURLs: []
  };
}

function short(s: string): string {
  return s.replace(/\s+/g, ' ').slice(0, 300);
}

export async function apifyFetchItems(
  input: Record<string, unknown>,
  maxCostUsd: number,
  deadlineMs: number
): Promise<ApifyItem[]> {
  const token = process.env.APIFY_TOKEN;
  if (!token) throw new Error('APIFY_TOKEN is not set (Vercel > Settings > Environment Variables).');
  const actor = (process.env.APIFY_ACTOR_ID || 'apidojo/tiktok-scraper-api').trim().replace('/', '~');
  const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };

  const start = await fetch(
    `https://api.apify.com/v2/acts/${actor}/runs?maxTotalChargeUsd=${encodeURIComponent(String(maxCostUsd))}`,
    { method: 'POST', headers, body: JSON.stringify(input) }
  );
  if (!start.ok) throw new Error(`Apify could not start the run (HTTP ${start.status}): ${short(await start.text())}`);
  let run = (await start.json()).data as { id: string; status: string; defaultDatasetId: string };

  while (['READY', 'RUNNING', 'TIMING-OUT', 'ABORTING'].includes(run.status)) {
    if (Date.now() > deadlineMs) {
      await fetch(`https://api.apify.com/v2/actor-runs/${run.id}/abort`, { method: 'POST', headers }).catch(() => undefined);
      throw new Error('The Apify run took too long and was aborted.');
    }
    const r = await fetch(`https://api.apify.com/v2/actor-runs/${run.id}?waitForFinish=25`, { headers });
    if (!r.ok) throw new Error(`Could not read Apify run status (HTTP ${r.status}).`);
    run = (await r.json()).data;
  }
  if (run.status !== 'SUCCEEDED') throw new Error(`Apify run finished with status ${run.status}.`);

  const fields = 'id,title,views,likes,comments,shares,bookmarks,uploadedAt,uploadedAtFormatted,postPage,inputSource,channel';
  const ds = await fetch(
    `https://api.apify.com/v2/datasets/${run.defaultDatasetId}/items?format=json&clean=true&fields=${fields}`,
    { headers }
  );
  if (!ds.ok) throw new Error(`Could not read Apify results (HTTP ${ds.status}).`);
  const items = await ds.json();
  return Array.isArray(items) ? (items as ApifyItem[]) : [];
}
