// Long-running server entry (local dev, Docker, VPS). On Vercel the same app is mounted by api/index.js (Netlify: netlify/functions/api.mjs) instead.
import { app, db, ready } from './app.js';
import { IS_PROD, SEED_DEMO, DEFAULT_PASSWORDS } from './db.js';

await ready; // fail fast (exit) if migrations / first-run admin setup cannot complete
const PORT = process.env.PORT || 3000;
const server = app.listen(PORT, () => {
  console.log(`\n  BLH CoE app running on port ${PORT} (${IS_PROD ? 'production' : 'development'})  ->  http://localhost:${PORT}\n`);
  if (SEED_DEMO) {
    console.log('  Demo logins (demo mode only):');
    console.log(`    Super Admin : admin@blh.local     / ${DEFAULT_PASSWORDS.admin}`);
    console.log(`    Council     : manoj@blh.local ...  / ${DEFAULT_PASSWORDS.council}   (president; VP: vp; others: research, comms ...)`);
    console.log(`    Student     : diya@blh.local ...   / ${DEFAULT_PASSWORDS.student}\n`);
  }
});
const shutdown = (sig) => { console.log(`${sig} received, shutting down`); server.close(async () => { try { await db.close(); } catch {} process.exit(0); }); setTimeout(() => process.exit(1), 8000).unref(); };
process.on('SIGTERM', () => shutdown('SIGTERM')); process.on('SIGINT', () => shutdown('SIGINT'));
process.on('unhandledRejection', (e) => console.error('unhandledRejection', e));
