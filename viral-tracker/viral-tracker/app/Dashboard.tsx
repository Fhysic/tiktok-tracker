'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Account, Meta, Settings } from '@/lib/types';
import type { VideoWithGain } from '@/lib/report';
import { fmt, fmtShort } from '@/lib/util';

interface State {
  config: { redis: boolean; apify: boolean; telegram: boolean; chatId: boolean; cronSecret: boolean };
  accounts: Account[];
  videos: VideoWithGain[];
  settings: Settings;
  meta: Meta;
  summary: { gained: number; total: number; count: number };
  levels: { mine: number[]; competitor: number[] };
  lastRunText: string;
  error?: string;
}

type Tab = 'today' | 'videos' | 'mine' | 'competitors' | 'settings';

async function api<T = Record<string, unknown>>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const res = await fetch(path, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((json as { error?: string }).error || `Request failed (${res.status})`);
  return json as T;
}

function ago(iso: string): string {
  if (!iso) return '';
  const ms = Date.now() - new Date(iso).getTime();
  if (isNaN(ms)) return '';
  const h = ms / 3_600_000;
  if (h < 1) return 'under 1h ago';
  if (h < 48) return `${Math.round(h)}h ago`;
  return `${Math.round(h / 24)}d ago`;
}

/** Progress from the last milestone passed to the next one. */
function Ruler({ views, levels }: { views: number; levels: number[] }) {
  if (!levels.length) return null;
  let prev = 0;
  let next: number | null = null;
  for (const l of levels) {
    if (views >= l) prev = l;
    else { next = l; break; }
  }
  if (next === null) {
    return (
      <div className="ruler">
        <div className="ruler-track"><div className="ruler-fill" style={{ width: '100%' }} /></div>
        <span className="ruler-text">Past <b>{fmtShort(prev)}</b></span>
      </div>
    );
  }
  const pct = Math.max(2, Math.min(100, Math.round(((views - prev) / (next - prev)) * 100)));
  return (
    <div className="ruler">
      <div className="ruler-track"><div className="ruler-fill" style={{ width: `${pct}%` }} /></div>
      <span className="ruler-text">{pct}% to <b>{fmtShort(next)}</b></span>
    </div>
  );
}

export default function Dashboard() {
  const [state, setState] = useState<State | null>(null);
  const [tab, setTab] = useState<Tab>('today');
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState('');
  const [loadError, setLoadError] = useState('');

  const say = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((t) => (t === msg ? '' : t)), 6000);
  }, []);

  const load = useCallback(async () => {
    try {
      const s = await api<State>('/api/state');
      setState(s);
      setLoadError('');
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  async function runNow() {
    setBusy(true);
    say('Checking your accounts. This can take a minute or two.');
    try {
      const r = await api<{ locked?: boolean; empty?: boolean; error?: string; firstRun?: boolean; accounts?: number; videos?: number; alerts?: number }>('/api/run', 'POST');
      if (r.locked) say('A check is already running. Try again in a minute.');
      else if (r.empty) say('Add at least one active account first.');
      else if (r.error) say(`The check failed: ${r.error}`);
      else if (r.firstRun) say(`First check done. Starting numbers saved for ${r.videos} videos; alerts begin with the next check.`);
      else say(`Checked ${r.accounts} accounts and ${r.videos} videos. ${r.alerts} alerts sent.`);
    } catch (e) {
      say(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
      void load();
    }
  }

  const phones = useMemo(() => {
    if (!state) return [] as string[];
    return Array.from(new Set(state.accounts.filter((a) => a.type === 'mine' && a.phone).map((a) => a.phone))).sort();
  }, [state]);

  if (!state) {
    return (
      <div className="wrap">
        <div className="top"><span className="brand">Viral Tracker</span></div>
        {loadError ? <div className="notice error"><strong>Could not load your data</strong>{loadError}</div> : <p className="empty">Loading…</p>}
      </div>
    );
  }

  const { config, summary } = state;
  const gained = summary.gained;
  const missing: string[] = [];
  if (!config.redis) missing.push('Connect an Upstash Redis database: Vercel project > Storage > Create > Upstash Redis, then redeploy.');
  if (!config.apify) missing.push('Add APIFY_TOKEN under Settings > Environment Variables in Vercel, then redeploy.');
  if (!config.telegram) missing.push('Add TELEGRAM_BOT_TOKEN in Vercel to get alerts.');
  else if (!config.chatId) missing.push('Add TELEGRAM_CHAT_ID in Vercel. Message your bot after connecting it here and it will reply with your chat ID.');
  if (!config.cronSecret) missing.push('Add CRON_SECRET in Vercel so your scheduler can trigger checks.');

  return (
    <div className="wrap">
      <header className="top">
        <span className="brand">Viral Tracker</span>
        <div className="top-right">
          <span className="when">{state.lastRunText ? `Last check ${state.lastRunText}` : 'No check yet'}</span>
          <button className="btn" onClick={runNow} disabled={busy || !config.redis}>{busy ? 'Checking…' : 'Run check now'}</button>
        </div>
      </header>

      <section className="hero" aria-live="polite">
        <div>
          <span className={`hero-num ${gained > 0 ? 'up' : ''}`}>{gained >= 0 ? '+' : '-'}{fmt(Math.abs(gained))}</span>
          <span className="hero-label">views today</span>
        </div>
        <p className="hero-sub">
          {summary.count} videos{phones.length ? ` on ${phones.length} ${phones.length === 1 ? 'phone' : 'phones'}` : ''} · {fmtShort(summary.total)} views in total
        </p>
      </section>

      {missing.length > 0 && (
        <div className="notice">
          <strong>Finish setting up</strong>
          <ul>{missing.map((m) => <li key={m}>{m}</li>)}</ul>
        </div>
      )}
      {state.meta.lastError && (
        <div className="notice error"><strong>The last check failed</strong>{state.meta.lastError}</div>
      )}
      {state.accounts.length === 0 && config.redis && (
        <div className="notice"><strong>Add your first account</strong>Open the My accounts tab, enter a TikTok username and press Add account.</div>
      )}
      {state.accounts.length > 0 && !state.meta.lastRunAt && (
        <div className="notice"><strong>Run your first check</strong>The first check only saves starting numbers, so you won’t get alerts for videos that already exist.</div>
      )}

      <nav className="tabs" role="tablist" aria-label="Sections">
        {([
          ['today', 'Today'],
          ['videos', 'All videos'],
          ['mine', 'My accounts'],
          ['competitors', 'Competitors'],
          ['settings', 'Settings']
        ] as [Tab, string][]).map(([id, label]) => (
          <button key={id} className="tab" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}>{label}</button>
        ))}
      </nav>

      <main className="panel" role="tabpanel">
        {tab === 'today' && <Today state={state} />}
        {tab === 'videos' && <Videos state={state} phones={phones} />}
        {tab === 'mine' && <Accounts state={state} type="mine" reload={load} say={say} />}
        {tab === 'competitors' && <Accounts state={state} type="competitor" reload={load} say={say} />}
        {tab === 'settings' && <SettingsPanel state={state} reload={load} say={say} />}
      </main>

      {toast && <div className="toast" role="status">{toast}</div>}
    </div>
  );
}

/* ---------------------------------------------------------------- Today */

function Today({ state }: { state: State }) {
  const top = state.videos
    .filter((v) => v.type === 'mine' && v.gainToday > 0)
    .sort((a, b) => b.gainToday - a.gainToday)
    .slice(0, 15);
  if (!top.length) {
    return <p className="empty">No views gained yet today. Run a check, or wait for the next scheduled one.</p>;
  }
  const max = top[0].gainToday;
  return (
    <>
      <h2>Gaining the most today</h2>
      <p className="hint">The green bar compares views gained today. The orange ruler shows how far each video is toward its next milestone.</p>
      <ol className="board">
        {top.map((v) => (
          <li key={v.id} className="row">
            <div className="row-main">
              <a className="row-title" href={v.link} target="_blank" rel="noopener noreferrer">{v.caption || '(no caption)'}</a>
              <div className="row-meta">@{v.account}{v.phone ? ` · ${v.phone}` : ''}{v.posted ? ` · posted ${ago(v.posted)}` : ''}</div>
              <Ruler views={v.views} levels={state.levels.mine} />
            </div>
            <div className="row-gain">+{fmt(v.gainToday)}<small>{fmt(v.views)} total</small></div>
            <div className="gainbar" aria-hidden="true"><i style={{ width: `${Math.max(3, Math.round((v.gainToday / max) * 100))}%` }} /></div>
          </li>
        ))}
      </ol>
    </>
  );
}

/* ---------------------------------------------------------------- Videos */

function Videos({ state, phones }: { state: State; phones: string[] }) {
  const [q, setQ] = useState('');
  const [phone, setPhone] = useState('');
  const [kind, setKind] = useState<'all' | 'mine' | 'competitor'>('mine');
  const [sort, setSort] = useState<'gain' | 'views' | 'new'>('gain');

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    let list = state.videos.filter((v) =>
      (kind === 'all' || v.type === kind) &&
      (!phone || v.phone === phone) &&
      (!needle || v.caption.toLowerCase().includes(needle) || v.account.toLowerCase().includes(needle))
    );
    list = [...list].sort((a, b) =>
      sort === 'gain' ? b.gainToday - a.gainToday || b.views - a.views
      : sort === 'views' ? b.views - a.views
      : new Date(b.posted || 0).getTime() - new Date(a.posted || 0).getTime());
    return list;
  }, [state.videos, q, phone, kind, sort]);

  return (
    <>
      <div className="filters">
        <input className="input" placeholder="Search caption or account" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search videos" />
        <select className="select" value={kind} onChange={(e) => setKind(e.target.value as typeof kind)} aria-label="Whose videos">
          <option value="mine">My videos</option>
          <option value="competitor">Competitor videos</option>
          <option value="all">Everyone</option>
        </select>
        <select className="select" value={phone} onChange={(e) => setPhone(e.target.value)} aria-label="Phone">
          <option value="">All phones</option>
          {phones.map((p) => <option key={p} value={p}>{p}</option>)}
        </select>
        <select className="select" value={sort} onChange={(e) => setSort(e.target.value as typeof sort)} aria-label="Sort by">
          <option value="gain">Most gained today</option>
          <option value="views">Most views</option>
          <option value="new">Newest</option>
        </select>
      </div>
      {!rows.length ? <p className="empty">No videos match. Videos appear here after the first check.</p> : (
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Video</th>
                <th className="hide-sm">Posted</th>
                <th className="num">Views</th>
                <th className="num">Today</th>
                <th className="num hide-sm">Since last check</th>
                <th className="hide-sm">Next milestone</th>
              </tr>
            </thead>
            <tbody>
              {rows.slice(0, 300).map((v) => (
                <tr key={v.id}>
                  <td className="cap">
                    <a className="clip" href={v.link} target="_blank" rel="noopener noreferrer">{v.caption || '(no caption)'}</a>
                    <span className="row-meta">@{v.account}{v.phone ? ` · ${v.phone}` : ''}{v.type === 'competitor' ? ' · competitor' : ''}</span>
                  </td>
                  <td className="hide-sm">{ago(v.posted)}</td>
                  <td className="num">{fmt(v.views)}</td>
                  <td className="num">{v.gainToday ? `+${fmt(v.gainToday)}` : '–'}</td>
                  <td className="num hide-sm">{v.gained ? `${v.gained > 0 ? '+' : ''}${fmt(v.gained)}` : '–'}</td>
                  <td className="hide-sm"><Ruler views={v.views} levels={v.type === 'mine' ? state.levels.mine : state.levels.competitor} /></td>
                </tr>
              ))}
            </tbody>
          </table>
          {rows.length > 300 && <p className="hint">Showing the first 300 of {rows.length} videos. Use the filters to narrow down.</p>}
        </div>
      )}
    </>
  );
}

/* ---------------------------------------------------------------- Accounts */

function InlineText({ value, onSave, label }: { value: string; onSave: (v: string) => void; label: string }) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  return (
    <input
      className="input"
      value={v}
      aria-label={label}
      onChange={(e) => setV(e.target.value)}
      onBlur={() => { if (v.trim() !== value) onSave(v.trim()); }}
      style={{ width: '100%', minWidth: 90 }}
    />
  );
}

function Accounts({ state, type, reload, say }: { state: State; type: 'mine' | 'competitor'; reload: () => Promise<void>; say: (m: string) => void }) {
  const [username, setUsername] = useState('');
  const [phone, setPhone] = useState('');
  const [format, setFormat] = useState('');
  const [saving, setSaving] = useState(false);
  const mine = type === 'mine';
  const list = state.accounts.filter((a) => a.type === type);
  const counts = useMemo(() => {
    const m: Record<string, number> = {};
    state.videos.forEach((v) => { const k = v.account.toLowerCase(); m[k] = (m[k] || 0) + 1; });
    return m;
  }, [state.videos]);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      await api('/api/accounts', 'POST', { type, username, phone, format });
      setUsername(''); setPhone(''); setFormat('');
      say('Account added. It will be included in the next check.');
      await reload();
    } catch (err) {
      say(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }

  async function patch(id: string, body: Record<string, unknown>) {
    try { await api('/api/accounts', 'PATCH', { id, ...body }); await reload(); }
    catch (err) { say(err instanceof Error ? err.message : String(err)); }
  }

  async function remove(a: Account) {
    if (!window.confirm(`Stop tracking @${a.username}? Its saved videos stay in All videos.`)) return;
    try { await api(`/api/accounts?id=${encodeURIComponent(a.id)}`, 'DELETE'); await reload(); }
    catch (err) { say(err instanceof Error ? err.message : String(err)); }
  }

  return (
    <>
      <h2>{mine ? 'My accounts' : 'Competitors'}</h2>
      <p className="hint">
        {mine
          ? 'Accounts you own. Each gets milestone and gaining-fast alerts. Group them by phone to filter results.'
          : 'Public accounts you want to watch. You get an alert when one of their videos passes a competitor milestone.'}
      </p>
      <form className="add-form" onSubmit={add}>
        <input className="input" placeholder="TikTok username" value={username} onChange={(e) => setUsername(e.target.value)} aria-label="TikTok username" required />
        <input className="input" placeholder={mine ? 'Phone name (e.g. Phone 1)' : 'Note (optional)'} value={phone} onChange={(e) => setPhone(e.target.value)} aria-label="Phone or note" />
        <input className="input" placeholder="Content format (optional)" value={format} onChange={(e) => setFormat(e.target.value)} aria-label="Content format" />
        <button className="btn" disabled={saving}>Add account</button>
      </form>
      {!list.length ? <p className="empty">Nothing here yet.</p> : (
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Username</th>
                <th>{mine ? 'Phone' : 'Note'}</th>
                <th className="hide-sm">Format</th>
                <th className="num">Videos</th>
                <th>Status</th>
                <th className="hide-sm">Last checked</th>
                <th>Active</th>
                <th><span className="sr-only" style={{ position: 'absolute', left: -9999 }}>Remove</span></th>
              </tr>
            </thead>
            <tbody>
              {list.map((a) => (
                <tr key={a.id}>
                  <td><a href={`https://www.tiktok.com/@${a.username}`} target="_blank" rel="noopener noreferrer">@{a.username}</a></td>
                  <td><InlineText value={a.phone} label={`Phone for ${a.username}`} onSave={(v) => patch(a.id, { phone: v })} /></td>
                  <td className="hide-sm"><InlineText value={a.format} label={`Format for ${a.username}`} onSave={(v) => patch(a.id, { format: v })} /></td>
                  <td className="num">{counts[a.username.toLowerCase()] || 0}</td>
                  <td><span className={`pill ${/^(OK|New)$/.test(a.status) ? '' : 'bad'}`}>{a.status || 'New'}</span></td>
                  <td className="hide-sm">{a.lastChecked ? ago(a.lastChecked) : '–'}</td>
                  <td><input type="checkbox" checked={a.active} onChange={(e) => patch(a.id, { active: e.target.checked })} aria-label={`Track @${a.username}`} /></td>
                  <td><button className="link-btn" onClick={() => remove(a)}>Remove</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

/* ---------------------------------------------------------------- Settings */

function SettingsPanel({ state, reload, say }: { state: State; reload: () => Promise<void>; say: (m: string) => void }) {
  const s = state.settings;
  const [form, setForm] = useState({
    timezone: s.timezone,
    videosPerAccount: String(s.videosPerAccount),
    maxCostPerRunUsd: String(s.maxCostPerRunUsd),
    gainingFastViews: String(s.gainingFastViews),
    maxAlertAgeDays: String(s.maxAlertAgeDays),
    milestonesMine: s.milestonesMine,
    milestonesCompetitors: s.milestonesCompetitors
  });
  const [saving, setSaving] = useState(false);
  const [tgBusy, setTgBusy] = useState(false);
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      await api('/api/settings', 'PUT', form);
      say('Settings saved.');
      await reload();
    } catch (err) {
      say(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }

  async function tg(path: string, ok: string) {
    setTgBusy(true);
    try { await api(path, 'POST'); say(ok); }
    catch (err) { say(err instanceof Error ? err.message : String(err)); }
    finally { setTgBusy(false); }
  }

  const c = state.config;
  return (
    <>
      <h2>Alert rules</h2>
      <p className="hint">Milestones are view counts that trigger an alert, separated by commas. Videos older than the age limit never trigger alerts.</p>
      <form onSubmit={save}>
        <div className="form-grid">
          <div className="field wide">
            <label htmlFor="mm">Milestones for my videos</label>
            <input id="mm" className="input" value={form.milestonesMine} onChange={set('milestonesMine')} />
          </div>
          <div className="field wide">
            <label htmlFor="mc">Milestones for competitor videos</label>
            <input id="mc" className="input" value={form.milestonesCompetitors} onChange={set('milestonesCompetitors')} />
          </div>
          <div className="field">
            <label htmlFor="gf">Gaining fast</label>
            <input id="gf" className="input" inputMode="numeric" value={form.gainingFastViews} onChange={set('gainingFastViews')} />
            <small>Views gained between two checks.</small>
          </div>
          <div className="field">
            <label htmlFor="ma">Alert age limit (days)</label>
            <input id="ma" className="input" inputMode="numeric" value={form.maxAlertAgeDays} onChange={set('maxAlertAgeDays')} />
          </div>
          <div className="field">
            <label htmlFor="vp">Videos per account</label>
            <input id="vp" className="input" inputMode="numeric" value={form.videosPerAccount} onChange={set('videosPerAccount')} />
            <small>Newest videos fetched each check. Pinned posts are skipped.</small>
          </div>
          <div className="field">
            <label htmlFor="mx">Max cost per check (USD)</label>
            <input id="mx" className="input" inputMode="decimal" value={form.maxCostPerRunUsd} onChange={set('maxCostPerRunUsd')} />
            <small>A hard cap sent to Apify with every check.</small>
          </div>
          <div className="field wide">
            <label htmlFor="tz">Time zone</label>
            <input id="tz" className="input" value={form.timezone} onChange={set('timezone')} placeholder="America/New_York" />
            <small>Decides when “today” starts and how times are shown.</small>
          </div>
        </div>
        <div className="btn-row"><button className="btn" disabled={saving}>Save changes</button></div>
      </form>

      <div className="section">
        <h2>Connections</h2>
        <p className="hint">Keys live in your Vercel environment variables, never in this page.</p>
        <ul className="check-list">
          <li className={c.redis ? '' : 'no'}>Database (Upstash Redis)</li>
          <li className={c.apify ? '' : 'no'}>Apify token</li>
          <li className={c.telegram ? '' : 'no'}>Telegram bot token</li>
          <li className={c.chatId ? '' : 'no'}>Telegram chat ID</li>
          <li className={c.cronSecret ? '' : 'no'}>Scheduler secret</li>
        </ul>
        <div className="btn-row">
          <button className="btn ghost" disabled={tgBusy || !c.telegram} onClick={() => tg('/api/telegram/setup', 'Telegram commands are connected. Send /help to your bot.')}>Connect Telegram commands</button>
          <button className="btn ghost" disabled={tgBusy || !c.telegram || !c.chatId} onClick={() => tg('/api/telegram/test', 'Test alert sent. Check Telegram.')}>Send test alert</button>
        </div>
      </div>
    </>
  );
}
