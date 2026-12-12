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

## GitHub Action settings

In the repo: **Settings → Secrets and variables → Actions**

- Variable `APP_URL` — the live site, `https://tv-app-lucky-box.vercel.app`
- Secret `CHECK_SECRET` — same value as on Vercel

Run it by hand from **Actions → Check channels → Run workflow**.

## Run locally

```bash
npm install
npm test
npm run build
ADMIN_PASSWORD=test node scripts/dev-server.mjs   # http://localhost:4000, data saved in .data/
```

## Note on playback

Browsers only play streams that use HTTPS and allow cross-site playback (CORS). Many IPTV streams don't, so those are marked "VLC only" and the player offers a "Copy link for VLC" button. Channels limited to one country may show as offline from the checker's servers but still play inside that country.

This app only plays links from playlists the admin adds and doesn't host any streams.
