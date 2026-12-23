import { buildInput } from './apify';
import { clamp, dayKey, esc, fmt, fmtDate, parseLevels, reached, userOf } from './util';
import type { Account, ApifyItem, Store, Video } from './types';

export interface Deps {
  store: Store;
  fetchItems: (input: Record<string, unknown>, maxCostUsd: number, deadlineMs: number) => Promise<ApifyItem[]>;
  send: (html: string) => Promise<void>;
  now: () => Date;
}

export interface RunResult {
  locked?: boolean;
  empty?: boolean;
  error?: string;
  firstRun?: boolean;
  accounts?: number;
  videos?: number;
  alerts?: number;
}

const NEW_VIDEO_GAIN_WINDOW_HOURS = 6; // a brand-new video counts its views as "gained" if posted this recently
const SNAPSHOT_KEEP_DAYS = 30;
const RUN_BUDGET_MS = 240_000;

/** Runs one check. Never overlaps with another run (Redis lock). */
export async function runTracker(d: Deps): Promise<RunResult> {
  if (!(await d.store.acquireLock())) return { locked: true };
  try {
    return await doRun(d);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error('Run failed: ' + msg);
    await reportFailure(d, msg);
    return { error: msg };
  } finally {
    await d.store.releaseLock().catch(() => undefined);
  }
}

async function reportFailure(d: Deps, msg: string): Promise<void> {
  try {
    const meta = await d.store.getMeta();
    if (meta.lastError !== msg) { // tell me once per distinct error
      await d.store.setMeta({ ...meta, lastError: msg });
      await d.send('❌ <b>Viral Tracker run failed</b>\n' + esc(msg.slice(0, 600)));
    }
  } catch (e) {
    console.error('Could not report failure: ' + (e instanceof Error ? e.message : e));
  }
}

interface Work {
  acc: Account;
  user: string;
  lower: string;
  id: string;
  seenId?: string;
  newName?: string;
  lookupFailed?: boolean;
  items: Map<string, ApifyItem>;
}

function ago(hours: number | null): string {
  if (hours === null) return 'a while ago';
  if (hours < 48) return `${Math.max(1, Math.round(hours))}h ago`;
  return `${Math.round(hours / 24)}d ago`;
}

function who(w: Work): string {
  return '@' + esc(w.user) + (w.acc.phone ? ' · ' + esc(w.acc.phone) : '');
}

async function doRun(d: Deps): Promise<RunResult> {
  const { store } = d;
  const [allAccounts, settings, meta, videos] = await Promise.all([
    store.getAccounts(), store.getSettings(), store.getMeta(), store.getVideos()
  ]);
  const now = d.now();
  const nowMs = now.getTime();
  const tz = settings.timezone;
  const today = dayKey(now, tz);
  const stamp = fmtDate(now, tz);
  const firstRun = !meta.firstRunDone;
  const perAccount = clamp(settings.videosPerAccount, 1, 100);
  const maxAgeMs = settings.maxAlertAgeDays * 86_400_000;
  const mineLevels = parseLevels(settings.milestonesMine);
  const compLevels = parseLevels(settings.milestonesCompetitors);
  const deadline = Date.now() + RUN_BUDGET_MS;

  /* ---- 1. Active accounts (mine first), one entry per username ---- */
  const ordered = allAccounts
    .filter((a) => a.active && userOf(a.username))
    .sort((a, b) => (a.type === b.type ? 0 : a.type === 'mine' ? -1 : 1));
  if (!ordered.length) return { empty: true };

  const patches = new Map<string, Partial<Account>>();
  const byLower = new Map<string, Work>();
  const works: Work[] = [];
  for (const acc of ordered) {
    const user = userOf(acc.username);
    const lower = user.toLowerCase();
    if (byLower.has(lower)) { patches.set(acc.id, { status: 'Duplicate (tracked once)' }); continue; }
    const w: Work = { acc, user, lower, id: acc.tiktokId || '', items: new Map() };
    byLower.set(lower, w);
    works.push(w);
  }
  const byId = new Map<string, Work>();
  works.forEach((w) => { if (w.id) byId.set(w.id, w); });

  function assign(items: ApifyItem[], allowByUser: boolean) {
    for (const it of items) {
      if (!it || it.id === undefined || it.id === null) continue;
      const ch = it.channel ?? {};
      const chId = ch.id !== undefined && ch.id !== null ? String(ch.id) : '';
      let w = chId ? byId.get(chId) : undefined;
      if (!w && allowByUser) {
        w = byLower.get(userOf(ch.username).toLowerCase()) ?? byLower.get(userOf(it.inputSource).toLowerCase());
        if (w && w.id && chId && w.id !== chId) w = undefined; // someone else now owns that username
      }
      if (!w) continue;
      w.items.set(String(it.id), it);
      if (chId) w.seenId = chId;
      const uname = userOf(ch.username);
      if (uname && uname.toLowerCase() !== w.lower) w.newName = uname;
    }
  }

  /* ---- 2. One batched Apify run for every active account ---- */
  const items1 = await d.fetchItems(buildInput(works.map((w) => w.user), perAccount), settings.maxCostPerRunUsd, deadline);
  if (!items1.length) {
    throw new Error('Apify returned no videos at all. Check your Apify credit, spending cap and the max cost per run in Settings.');
  }
  assign(items1, true);

  /* ---- 3. Accounts that came back empty: look them up by permanent ID ---- */
  const missing = works.filter((w) => w.items.size === 0 && w.id);
  if (missing.length) {
    if (Date.now() > deadline - 60_000) {
      missing.forEach((w) => { w.lookupFailed = true; });
    } else {
      try {
        const items2 = await d.fetchItems(buildInput(missing.map((w) => w.id), perAccount), settings.maxCostPerRunUsd, deadline);
        assign(items2, false);
      } catch (e) {
        console.error('ID fallback failed: ' + (e instanceof Error ? e.message : e));
        missing.forEach((w) => { w.lookupFailed = true; });
      }
    }
  }

  /* ---- 4. Account status, IDs, renames ---- */
  const sysAlerts: string[] = [];
  const renames: { from: string; to: string }[] = [];
  for (const w of works) {
    const patch: Partial<Account> = { lastChecked: now.toISOString() };
    if (w.items.size) {
      if (w.newName) {
        const old = w.user;
        renames.push({ from: w.lower, to: w.newName });
        patch.username = w.newName;
        w.user = w.newName;
        w.lower = w.newName.toLowerCase();
        if (!firstRun) {
          sysAlerts.push(
            `🔁 <b>Username changed</b>\n@${esc(old)} is now @${esc(w.newName)}` +
            (w.acc.phone ? ` (${esc(w.acc.phone)})` : '') + '. The account was updated automatically.'
          );
        }
      }
      if (!w.id && w.seenId) { w.id = w.seenId; patch.tiktokId = w.seenId; }
      patch.status = 'OK';
    } else if (w.lookupFailed) {
      patch.status = 'Lookup failed (will retry)';
    } else {
      patch.status = firstRun ? 'No videos (first run)' : 'No videos';
      if (!firstRun && w.acc.status !== 'No videos') { // tell me once, not every run
        sysAlerts.push(
          `⚠️ <b>No videos returned</b> for @${esc(w.user)}` + (w.acc.phone ? ` (${esc(w.acc.phone)})` : '') +
          '. Check the username, or whether the account is private or banned.'
        );
      }
    }
    patches.set(w.acc.id, { ...patches.get(w.acc.id), ...patch });
  }

  /* ---- 5. Videos ---- */
  const changed: Record<string, Video> = {};
  for (const rn of renames) {
    for (const v of Object.values(videos)) {
      if (v.account.toLowerCase() === rn.from) { v.account = rn.to; changed[v.id] = v; }
    }
  }
  const knownAcc = new Set(Object.values(videos).map((v) => v.account.toLowerCase()));

  const msgs = { milestone: [] as string[], fast: [] as string[], comp: [] as string[] };
  const snapRows: { id: string; views: number }[] = [];
  let videoCount = 0;

  for (const w of works) {
    const levels = w.acc.type === 'mine' ? mineLevels : compLevels;
    const isNewAccount = !knownAcc.has(w.lower);
    for (const [vid, it] of w.items) {
      const views = Number(it.views) || 0;
      const postedDate = it.uploadedAt
        ? new Date(typeof it.uploadedAt === 'number' ? it.uploadedAt * 1000 : it.uploadedAt)
        : it.uploadedAtFormatted ? new Date(it.uploadedAtFormatted) : null;
      const postedOk = postedDate && !isNaN(postedDate.getTime());
      const ageMs = postedOk ? nowMs - postedDate!.getTime() : Infinity;
      const hours = ageMs === Infinity ? null : Math.round(ageMs / 360_000) / 10;
      const link = it.postPage || `https://www.tiktok.com/@${w.user}/video/${vid}`;
      const reachedLevel = reached(levels, views);
      const canAlert = !firstRun && ageMs <= maxAgeMs;
      const existing = videos[vid];

      let gain = 0;
      let top = 0;
      let lastAlert = '';
      let firstSeen = now.toISOString();
      let dKey = today;
      let dayStart = views;

      const milestoneMsg = () => {
        const head = w.acc.type === 'mine'
          ? `🔥 <b>${fmt(reachedLevel)} views!</b>`
          : `👀 <b>Competitor video passed ${fmt(reachedLevel)} views</b>`;
        const text = `${head}\n${who(w)}\n${fmt(views)} views · posted ${ago(hours)}\n${esc(link)}`;
        (w.acc.type === 'mine' ? msgs.milestone : msgs.comp).push(text);
        lastAlert = `Milestone ${fmt(reachedLevel)} @ ${stamp}`;
      };

      if (!existing) {
        const silent = firstRun || isNewAccount || ageMs > maxAgeMs;
        if (silent) {
          top = reachedLevel;
        } else {
          gain = ageMs <= NEW_VIDEO_GAIN_WINDOW_HOURS * 3_600_000 ? views : 0;
          if (reachedLevel > 0) { top = reachedLevel; milestoneMsg(); }
        }
        dayStart = postedOk && dayKey(postedDate!, tz) === today ? 0 : views;
      } else {
        gain = views - (existing.views || 0);
        top = existing.topMilestone || 0;
        lastAlert = existing.lastAlert || '';
        firstSeen = existing.firstSeen || firstSeen;
        if (existing.dayKey === today) { dKey = existing.dayKey; dayStart = existing.dayStartViews; }
        else { dKey = today; dayStart = existing.views; }
        if (reachedLevel > top) {
          if (canAlert) milestoneMsg();
          top = reachedLevel;
        }
      }

      if (w.acc.type === 'mine' && canAlert && gain >= settings.gainingFastViews) {
        lastAlert = `Gaining fast +${fmt(gain)} @ ${stamp}`;
        msgs.fast.push(
          `🚀 <b>Gaining fast: +${fmt(gain)} views</b> since the last check\n${who(w)}\n` +
          `${fmt(views)} total · posted ${ago(hours)}\n${esc(link)}`
        );
      }

      changed[vid] = {
        id: vid,
        type: w.acc.type,
        account: w.user,
        phone: w.acc.phone,
        format: w.acc.format,
        link,
        caption: String(it.title || '').slice(0, 500),
        posted: postedOk ? postedDate!.toISOString() : '',
        views,
        likes: Number(it.likes) || 0,
        comments: Number(it.comments) || 0,
        shares: Number(it.shares) || 0,
        saves: Number(it.bookmarks) || 0,
        gained: gain,
        hoursSince: hours,
        lastAlert,
        topMilestone: top,
        firstSeen,
        dayKey: dKey,
        dayStartViews: dayStart
      };
      snapRows.push({ id: vid, views });
      videoCount++;
    }
  }

  /* ---- 6. Save ---- */
  await store.putVideos(changed);
  await store.addSnapshots(snapRows, nowMs, SNAPSHOT_KEEP_DAYS);

  // Merge account updates into the latest copy so edits made in the dashboard during the run aren't lost.
  const fresh = await store.getAccounts();
  for (const a of fresh) {
    const p = patches.get(a.id);
    if (p) Object.assign(a, p);
  }
  await store.setAccounts(fresh);
  await store.setMeta({ firstRunDone: true, lastRunAt: now.toISOString(), lastError: '' });

  /* ---- 7. Alerts (none on the very first run) ---- */
  const all = [...sysAlerts, ...msgs.milestone, ...msgs.fast, ...msgs.comp];
  if (all.length) {
    try { await d.send(all.join('\n\n')); }
    catch (e) { console.error('Could not send alerts: ' + (e instanceof Error ? e.message : e)); }
  }
  return { firstRun, accounts: works.length, videos: videoCount, alerts: all.length };
}
