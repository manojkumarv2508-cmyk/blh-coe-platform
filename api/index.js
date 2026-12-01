// Vercel Function: mounts the Express app. vercel.json rewrites /api/* and /healthz here and Express sees the original path.
// Static files (public/) are served by Vercel's CDN, not by this function.
import { app } from '../server/app.js';

export default app;
