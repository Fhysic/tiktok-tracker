// Offline self-test of the tracker logic (fake Apify, fake Telegram, in-memory store).
// Run with: npm test
import assert from 'node:assert/strict';
import { createMemoryStore } from '../lib/memory-store';
import { handleCommand } from '../lib/commands';
import { runTracker, type Deps } from '../lib/tracker';
import type { ApifyItem } from '../lib/types';

const store = createMemoryStore();
const sent: string[] = [];
let clock = new Date('2026-12-18T14:00:00Z');
let script: (profiles: string[]) => ApifyItem[] = () => [];
let boom: Error | null = null;

const deps: Deps = {
  store,
  now: () => clock,
  send: async (html) => { sent.push(html); },
  fetchItems: async (input) => {
    if (boom) throw boom;
    assert.deepEqual(input.startUrls, []);
    assert.deepEqual(input.keywords, []);
    assert.deepEqual(input.hashtags, []);
    assert.deepEqual(input.searchQueries, []);
    assert.deepEqual(input.postURLs, []);
    assert.equal(input.excludePinnedPosts, true);
    assert.equal(input.profileSorting, 'latest');
    return script(input.profiles as string[]);
  }
};

const item = (id: string, views: number, user: string, chId: string, hoursAgo: number): ApifyItem => ({
  id, title: 'caption ' + id, views, likes: 10, comments: 2, shares: 1, bookmarks: 3,
  uploadedAt: Math.floor((clock.getTime() - hoursAgo * 3_600_000) / 1000),
  postPage: `https://www.tiktok.com/@${user}/video/${id}`,
  channel: { id: chId, username: user }
});

async function main() {
  await store.setSettings({
    videosPerAccount: 15, maxCostPerRunUsd: 1,
    milestonesMine: '5000,10000,25000', milestonesCompetitors: '100000,250000',
    gainingFastViews: 3000, maxAlertAgeDays: 14, timezone: 'America/New_York'
  });
  await store.setAccounts([
    { id: 'a1', type: 'mine', username: 'alice', tiktokId: '', phone: 'Phone 1', format: 'POV', active: true, lastChecked: '', status: 'New' },
    { id: 'c1', type: 'competitor', username: 'rival', tiktokId: '', phone: '', format: '', active: true, lastChecked: '', status: 'New' }
  ]);

  // Run 1: the first run only records starting numbers
  script = () => [item('v1', 4000, 'alice', '111', 30), item('v2', 9000, 'alice', '111', 50), item('v9', 150000, 'rival', '222', 100)];
  let r = await runTracker(deps);
  assert.equal(r.firstRun, true);
  assert.equal(sent.length, 0, 'no alerts on the very first run');
  let accounts = await store.getAccounts();
  assert.equal(accounts[0].tiktokId, '111');
  assert.equal(accounts[1].tiktokId, '222');
  assert.equal(accounts[0].status, 'OK');
  let videos = await store.getVideos();
  assert.equal(videos.v2.topMilestone, 5000);
  assert.equal(videos.v9.topMilestone, 100000);
  console.log('ok  first run is silent, saves IDs and baselines milestones');

  // Run 2: milestones, gaining fast, a fresh new video; competitor stays under its next level
  clock = new Date('2026-12-18T16:00:00Z');
  script = () => [
    item('v1', 5200, 'alice', '111', 32), item('v2', 12500, 'alice', '111', 52),
    item('v3', 6000, 'alice', '111', 1), item('v9', 160000, 'rival', '222', 102)
  ];
  r = await runTracker(deps);
  assert.equal(r.alerts, 5); // v1 milestone, v2 milestone + fast, v3 milestone + fast
  assert.equal(sent.length, 1);
  assert.match(sent[0], /5,000 views!/);
  assert.match(sent[0], /10,000 views!/);
  assert.match(sent[0], /Gaining fast: \+3,500/);
  assert.doesNotMatch(sent[0], /Competitor/);
  videos = await store.getVideos();
  assert.equal(videos.v2.gained, 3500);
  assert.equal(videos.v2.topMilestone, 10000);
  console.log('ok  milestone, fast-gain and new-video alerts');

  // Run 3: nothing new -> no repeat alerts
  clock = new Date('2026-12-18T18:00:00Z');
  script = () => [
    item('v1', 5300, 'alice', '111', 34), item('v2', 12600, 'alice', '111', 54),
    item('v3', 6100, 'alice', '111', 3), item('v9', 161000, 'rival', '222', 104)
  ];
  r = await runTracker(deps);
  assert.equal(r.alerts, 0);
  assert.equal(sent.length, 1);
  console.log('ok  no repeat alerts for levels already alerted');

  // Run 4: alice's username changed; lookup by permanent ID finds the new name
  clock = new Date('2026-12-18T20:00:00Z');
  script = (profiles) =>
    profiles.includes('111')
      ? [item('v1', 5400, 'alice2', '111', 36), item('v2', 12700, 'alice2', '111', 56), item('v3', 6200, 'alice2', '111', 5)]
      : [item('v9', 162000, 'rival', '222', 106)];
  r = await runTracker(deps);
  assert.equal(r.alerts, 1);
  assert.match(sent[1], /Username changed/);
  assert.match(sent[1], /@alice is now @alice2/);
  accounts = await store.getAccounts();
  assert.equal(accounts[0].username, 'alice2');
  videos = await store.getVideos();
  assert.equal(videos.v1.account, 'alice2');
  console.log('ok  username change found by ID and sheet updated');

  // Run 5 and 6: the competitor returns nothing -> one alert, not two
  clock = new Date('2026-12-18T22:00:00Z');
  script = (profiles) => (profiles.includes('alice2') ? [item('v1', 5500, 'alice2', '111', 38), item('v2', 12800, 'alice2', '111', 58), item('v3', 6300, 'alice2', '111', 7)] : []);
  r = await runTracker(deps);
  assert.equal(r.alerts, 1);
  assert.match(sent[2], /No videos returned/);
  clock = new Date('2026-12-19T00:00:00Z');
  r = await runTracker(deps);
  assert.equal(r.alerts, 0);
  assert.equal(sent.length, 3);
  console.log('ok  "no videos" is announced once');

  // /views command with and without a filter
  clock = new Date('2026-12-19T01:00:00Z'); // still Dec 18 evening in New York
  await handleCommand(deps, '/views Phone 1');
  const report = sent[sent.length - 1];
  assert.match(report, /Views today/);
  assert.match(report, /@alice2/);
  await handleCommand(deps, '/views@MyBot nobody');
  assert.match(sent[sent.length - 1], /No tracked videos found for "nobody"/);
  await handleCommand(deps, '/help');
  assert.match(sent[sent.length - 1], /Viral Tracker commands/);
  console.log('ok  /views, /views [filter] and /help');

  // Runs can never overlap
  const [a, b] = await Promise.all([runTracker(deps), runTracker(deps)]);
  assert.equal([a, b].filter((x) => x.locked).length, 1);
  console.log('ok  overlapping runs are blocked');

  // A failure is announced once per distinct error
  const before = sent.length;
  boom = new Error('Apify run finished with status FAILED.');
  const f1 = await runTracker(deps);
  const f2 = await runTracker(deps);
  assert.ok(f1.error && f2.error);
  assert.equal(sent.length, before + 1);
  assert.match(sent[sent.length - 1], /run failed/);
  boom = null;
  console.log('ok  failure alert is sent once');

  // History is kept
  assert.ok((await store.getSnapshots('v1')).length >= 5);
  console.log('ok  snapshots recorded');
  console.log('\nAll checks passed.');
}

main().catch((e) => { console.error(e); process.exit(1); });
