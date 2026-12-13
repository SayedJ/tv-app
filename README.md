# IPTV Player

A web app for watching live TV from M3U playlists. The admin adds playlists once, and everyone who opens the site sees the channels. Every channel is tested every hour, and offline ones are hidden.

## How it works

- **Viewers** browse by category or country, search, keep favorites, and switch between profiles. Profiles, favorites and history stay in each browser.
- **The admin** signs in at `/admin` to add playlists, tag VIP channels, hide channels and run checks.
- **VIP channels** are only sent to people who enter the VIP code in Settings. The server never sends them to anyone else.
- **Channel checks** run every hour (GitHub Action) and once a day (Vercel cron, as a backup). Each channel gets one of:
  - Working — plays in the browser
  - VLC only — the stream is alive, but browsers block it (http-only or no CORS)
  - Offline — no answer

## Stack

React 18 + Vite, hls.js, Zustand on the front end. Vercel Functions (`/api`) and private Vercel Blob storage on the back end. No database server.

```
api/        Vercel Functions: catalog, vip, playlists, admin, check, health
lib/        Shared server code: M3U parser, classifier, health checks, storage
src/        React app
scripts/    Hourly checker (GitHub Action) and a local dev server
tests/      node --test
```

## Environment variables (Vercel)

| Name | What it's for |
|---|---|
| `BLOB_READ_WRITE_TOKEN` | Added automatically when the Blob store is connected |
| `ADMIN_PASSWORD` | Password for `/admin` |
| `CHECK_SECRET` | Lets the hourly GitHub Action save results |
| `CRON_SECRET` | Lets Vercel's daily cron run a check |
| `VIP_CODE` | Starting VIP code (can be changed in the admin) |
| `RELAY_SECRET` | Signs relay links so the relay only serves your own channels |
| `RELAY_LIMIT_GB` | Optional. Monthly relay cap, default 8 (Vercel Hobby allows ~10 GB out of functions) |

## GitHub Action settings

In the repo: **Settings → Secrets and variables → Actions**

- Variable `APP_URL` — the live site, `https://tv-app-lucky-box.vercel.app`
- Secret `CHECK_SECRET` — same value as on Vercel

Auto-deploys from GitHub on every push to main. Run the check by hand from **Actions → Check channels → Run workflow**.

## Run locally

```bash
npm install
npm test
npm run build
ADMIN_PASSWORD=test node scripts/dev-server.mjs   # http://localhost:4000, data saved in .data/
```

## Relay (for "VLC only" channels)

Some streams are HTTP-only or block other websites, so browsers can't load them directly. The relay (`/api/relay`) fetches those on the server and serves them from your own HTTPS address. The player always tries the direct stream first and only uses the relay when it has to.

- Only signed links from your own channel list are relayed, so it can't be used as an open proxy
- VIP channels still need the VIP code
- Video chunks are cached for 5 minutes, so people watching the same channel share one download
- It counts its data and stops at `RELAY_LIMIT_GB` per month. The meter and an on/off switch are in Admin → Health
- To go beyond the free limit, run the same code on your own server or upgrade the Vercel plan

## Private playlists

Admin → Playlists → *Private playlist* is for a personal subscription (M3U or Xtream Codes link). The channels are stored separately and only sent to a browser signed in as admin. They never appear in the public list, the hourly check never opens them, and they always play through the relay, one at a time. You can add it as an M3U link or with the Xtream Codes server, username and password. For Xtream logins you also get **Movies** and **Series** (loaded from the panel as you browse) and a **TV guide** (now and next) in the player. Movie files go through the relay in 8 MB pieces, so they count toward the monthly relay data. The login is hidden in the dashboard and never shown in links.

## Note on playback

Browsers only play streams that use HTTPS and allow cross-site playback (CORS). Many IPTV streams don't; those play through the relay, and the player also offers a "Copy link for VLC" button. Channels limited to one country may show as offline from the checker's servers but still play inside that country.

This app only plays links from playlists the admin adds and doesn't host any streams.
