# Deploy: Vercel (Hobby) + Neon

Static frontend (`public/`) on Vercel's CDN, the Express API as one Vercel Function (`api/index.js`), and data in Neon Postgres. Netlify packaging (`netlify.toml`, `netlify/`) is included as a fallback host, and `Dockerfile`, `fly.toml`, and `render.yaml` are provided for container/VPS deployments.

## 1. Neon
1. Neon dashboard > your project > **Connect** > choose the **pooled** connection string (host contains `-pooler`).
2. Keep it private. Store it only in your hosting provider's environment variables.

## 2. GitHub
Connect your repository so `package.json` and `vercel.json` sit at the repository root. Never commit `.env*` files, private rosters, or `server/data/*.key` (`.gitignore` already excludes them).

## 3. Vercel
1. vercel.com > Add New > Project > import the repository. Framework preset: **Other**. Leave Build Command empty. Output directory comes from `vercel.json` (`public`).
2. Before deploying, add **Environment Variables** (Production):

| Name | Value |
|---|---|
| `DATABASE_URL` | Your pooled Neon connection string |
| `SESSION_SECRET` | A long random string (for example 64 hex characters) |
| `ADMIN_EMAIL` | Initial Super Admin sign-in email |
| `ADMIN_PASSWORD` | Initial Super Admin password (10+ characters) |

Do **not** set `SEED_DEMO`, `DEMO_UNLOCK_ALL`, `APP_FAKE_NOW`, `TIMER_SCALE`, or `DB_MEMORY` in production.

3. Deploy. The function region is set to `sin1` (Singapore) in `vercel.json` to stay close to Neon `ap-southeast-1`. Change `regions` to match your Neon region if needed.

## 4. First run
1. Open `https://<your-project>.vercel.app/healthz` — it should return `{"ok":true}`. The first request runs the advisory-locked migrations and creates the Super Admin account.
2. Sign in with `ADMIN_EMAIL` / `ADMIN_PASSWORD`.
3. Open **Settings**: configure the program start date, lab coordinates, and allowed check-in radius.
4. Open **People**: use **+ Add person** or **Import CSV** to onboard your cohort and council. Leave starter passwords blank to have accounts start in unclaimed mode so each member can set their own password via **First time here? Set up your account** on the login screen (or generate random one-time starter passwords).
5. Remove `ADMIN_PASSWORD` from Vercel's environment variables after the first admin account is created (it is only read on first database initialization).

## 5. Troubleshooting
- `/api/...` returns 404: verify `vercel.json` is at the repo root with the `/api/:path*` rewrite.
- 500 on every call: check Function logs; usually `DATABASE_URL` or `SESSION_SECRET` is missing or invalid.
- Slow responses: keep your Vercel function region and Neon database region in the same geography.
- Verify sign-in rate limiting sees real client IPs via `x-forwarded-for` (Vercel) or `x-nf-client-connection-ip` (Netlify).

## Limits to watch
Vercel Hobby is for non-commercial use. Neon free tier offers scale-to-zero compute and 1 GB storage — avoid polling `/healthz` with external uptime monitors, as it queries Postgres and keeps Neon compute awake.

## Fallback: Netlify
`netlify.toml` and `netlify/functions/api.mjs` are ready for Netlify: connect the repo with base directory set to the repo root, configure the same four environment variables, and deploy.
