export type AccountType = 'mine' | 'competitor';

export interface Account {
  id: string;
  type: AccountType;
  username: string;
  tiktokId: string;
  phone: string;
  format: string;
  active: boolean;
  lastChecked: string;
  status: string;
}

export interface Video {
  id: string;
  type: AccountType;
  account: string;
  phone: string;
  format: string;
  link: string;
  caption: string;
  posted: string;
  views: number;
  likes: number;
  comments: number;
  shares: number;
  saves: number;
  gained: number; // views gained since the previous check
  hoursSince: number | null;
  lastAlert: string;
  topMilestone: number;
  firstSeen: string;
  dayKey: string; // local day the baseline below belongs to
  dayStartViews: number; // views at the start of that local day
}

export interface Settings {
  videosPerAccount: number;
  maxCostPerRunUsd: number;
  milestonesMine: string;
  milestonesCompetitors: string;
  gainingFastViews: number;
  maxAlertAgeDays: number;
  timezone: string;
}

export const DEFAULT_SETTINGS: Settings = {
  videosPerAccount: 15,
  maxCostPerRunUsd: 1,
  milestonesMine: '5000,10000,25000,50000,100000,250000,500000,1000000',
  milestonesCompetitors: '100000,250000,500000,1000000,5000000',
  gainingFastViews: 3000,
  maxAlertAgeDays: 14,
  timezone: 'UTC'
};

export interface Meta {
  firstRunDone: boolean;
  lastRunAt: string;
  lastError: string;
}

export const DEFAULT_META: Meta = { firstRunDone: false, lastRunAt: '', lastError: '' };

export interface ApifyItem {
  id?: string | number;
  title?: string;
  views?: number;
  likes?: number;
  comments?: number;
  shares?: number;
  bookmarks?: number;
  uploadedAt?: number | string;
  uploadedAtFormatted?: string;
  postPage?: string;
  inputSource?: string;
  channel?: { id?: string | number; username?: string };
}

export interface Store {
  getAccounts(): Promise<Account[]>;
  setAccounts(a: Account[]): Promise<void>;
  getVideos(): Promise<Record<string, Video>>;
  putVideos(v: Record<string, Video>): Promise<void>;
  getSettings(): Promise<Settings>;
  setSettings(s: Settings): Promise<void>;
  getMeta(): Promise<Meta>;
  setMeta(m: Meta): Promise<void>;
  addSnapshots(rows: { id: string; views: number }[], nowMs: number, keepDays: number): Promise<void>;
  getSnapshots(id: string): Promise<[number, number][]>;
  acquireLock(): Promise<boolean>;
  releaseLock(): Promise<void>;
}
