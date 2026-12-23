# Viral Tracker (Vercel version)

A private dashboard that tracks your TikTok videos through Apify and sends Telegram alerts.
It does the same job as the Google Sheets version: milestone alerts, "gaining fast" alerts,
competitor alerts, username-change recovery, and the `/views` and `/help` Telegram commands.

## How it fits together

- **Dashboard** (this site): see views gained today, add accounts and competitors, change alert rules.
- **Upstash Redis**: stores accounts, videos and 30 days of view history.
- **Apify**: scrapes TikTok (`apidojo/tiktok-scraper-api`) in one batched run per check.
- **Telegram**: alerts go to your chat, and your bot answers `/views` and `/help`.
- **A scheduler** calls `/api/cron/run` every 2 hours (see step 6).

## Setup

1. **Put the code on GitHub.** Create a private repo and push this folder to it.
2. **Import the repo in Vercel** (Add New > Project). Don't deploy yet if it asks for env vars; you can add them next.
3. **Add a database.** In the Vercel project open Storage > Create > Upstash Redis (free tier is plenty) and connect it to the project. This adds the `UPSTASH_REDIS_REST_*` or `KV_REST_API_*` variables for you.
4. **Add environment variables** (Settings > Environment Variables). See `.env.example`.
   - `APP_PASSWORD`: the dashboard password (any username works).
   - `APIFY_TOKEN`: Apify Console > Settings > API & Integrations.
   - `TELEGRAM_BOT_TOKEN`: from @BotFather.
   - `CRON_SECRET`: a long random string you make up.
   - `TELEGRAM_CHAT_ID`: add this after step 5.
5. **Deploy, then connect Telegram.**
   - Open your site, enter the password, go to Settings and press **Connect Telegram commands**.
   - Message your bot anything. It replies with your chat ID. Add it as `TELEGRAM_CHAT_ID` in Vercel and redeploy.
   - Press **Send test alert** in Settings to confirm.
6. **Schedule the checks.** Pick one:
   - **GitHub Actions (free, any Vercel plan):** the included `.github/workflows/tick.yml` runs every 2 hours. In your GitHub repo add two secrets: `APP_URL` (like `https://your-app.vercel.app`) and `CRON_SECRET` (same value as in Vercel). GitHub can delay scheduled runs by several minutes and pauses them in repos with no activity for 60 days.
   - **Vercel Cron (Pro plan):** add this to `vercel.json` and redeploy. Hobby plans only allow one cron run per day, and a more frequent schedule fails the deploy.
     ```json
     { "crons": [{ "path": "/api/cron/run", "schedule": "0 */2 * * *" }] }
     ```
     Vercel sends `Authorization: Bearer $CRON_SECRET` automatically.
   - Any other pinger (cron-job.org, etc.) works if it sends a `POST` to `/api/cron/run` with the header `Authorization: Bearer <CRON_SECRET>`.
7. **Use it.** Add your accounts under My accounts, set your time zone in Settings, and press **Run check now**.
   The first check only saves starting numbers (no alerts). Later checks send alerts.

## Apify cost and limits

- Set a monthly spending cap in Apify (Console > Billing > Limits). The "max cost per check" setting also caps every single run.
- Pricing is per account per check, so more accounts or more frequent checks cost more.
- A check waits for Apify to finish, so the routes use `maxDuration = 300`. If your Vercel plan rejects that value at deploy time, lower it to `60` in `app/api/run/route.ts`, `app/api/cron/run/route.ts` and `app/api/telegram/route.ts` (large account lists may then need a longer plan).

## Telegram commands

- `/views` runs a fresh scrape, then replies with views gained today, total live views and the top 10 videos by views gained today.
- `/views Phone 1` or `/views username` filters the list.
- `/help` lists the commands.
- Only your own chat is answered. Until `TELEGRAM_CHAT_ID` is set, the bot replies to anyone with their chat ID, which is how you find yours.

## Develop locally

```bash
npm install
npm test          # offline self-test of the tracker logic
npm run typecheck
npm run dev       # needs the env vars from .env.example in .env.local
```

## Notes

- "Views gained today" is measured from each video's last check before your local midnight, so it is as precise as your check interval.
- If a username stops returning videos, the app looks the account up by its saved permanent TikTok ID. If that works, it updates the username and alerts you. If not, it tells you once.
- Alerts are never sent for videos older than the age limit, for the very first check, or for accounts you just added.
