// Environment-derived settings, shared by every server module.
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const env = process.env;

// Vercel / Netlify Functions / AWS Lambda: stateless, no writable disk, UTC clock.
// NETLIFY_DEV is set by `netlify dev`, which we treat as a normal local run.
export const IS_SERVERLESS = !env.NETLIFY_DEV && !!(env.VERCEL || env.NETLIFY || env.AWS_LAMBDA_FUNCTION_NAME || env.LAMBDA_TASK_ROOT || env.SERVERLESS === '1');
// Production mode: explicit, or implied on functions (NODE_ENV is not reliably set at function run time).
export const IS_PROD = env.NODE_ENV === 'production' || IS_SERVERLESS;
export const SEED_DEMO = env.SEED_DEMO ? env.SEED_DEMO === '1' : !IS_PROD;
export const REQUIRE_PW_CHANGE = env.REQUIRE_PW_CHANGE ? env.REQUIRE_PW_CHANGE === '1' : IS_PROD; // starter passwords must be changed at first sign-in (default on in production)
// Demo only: unlock every day for presentations. Needs DEMO_UNLOCK_ALL=1 and is always ignored in production.
export const DEMO_UNLOCK_ALL = env.DEMO_UNLOCK_ALL === '1' && !IS_PROD;
export const APP_TZ = env.APP_TZ || 'Asia/Kolkata';
export const DATABASE_URL = (env.DATABASE_URL || '').trim();
export const DB_MEMORY = env.DB_MEMORY === '1';
// Only used for the local (PGlite) database and the local dev secret file. Never needed on functions.
export const DATA_DIR = path.resolve(env.DATA_DIR || path.join(here, 'data'));
export const PGDATA_DIR = path.join(DATA_DIR, 'pgdata');
// Behind Netlify's edge the platform sets this header itself, so it cannot be spoofed by clients.
// Only trusted when we really are on Lambda (self-hosted servers would let clients forge it).
// Never on Vercel: its functions also run on Lambda, but Vercel does not set this header (a client could forge it). Vercel overwrites x-forwarded-for, which Express reads through 'trust proxy'.
export const TRUST_NF_IP = !env.VERCEL && !!(env.LAMBDA_TASK_ROOT || env.AWS_LAMBDA_FUNCTION_NAME) && !env.NETLIFY_DEV;
