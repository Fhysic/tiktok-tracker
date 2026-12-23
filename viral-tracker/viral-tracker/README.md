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

## Auth (Added)

- `middleware.ts` protects the dashboard and redirects unauthenticated users to `/login`.
- `app/login/page.tsx` renders the password login page.
- `app/api/auth/login/route.ts` and `app/api/auth/logout/route.ts` manage the `vt_auth` session cookie using `APP_PASSWORD`.

## Setup

1. **Put the code on GitHub.** Create a private repo and push this folder to it.
2. **Import the repo in Vercel** (Add New > Project).
3. **Add a database.** In the Vercel project open Storage > Create > Upstash Redis and connect it to the project.
4. **Add environment variables** (Settings > Environment Variables). See `.env.example`.
   - `APP_PASSWORD`: the dashboard password.
   - `APIFY_TOKEN`: Apify Console > Settings > API & Integrations.
   - `TELEGRAM_BOT_TOKEN`: from @BotFather.
   - `CRON_SECRET`: a long random string you make up.
   - `TELEGRAM_CHAT_ID`: add this after step 5.
5. **Deploy, then connect Telegram.**
