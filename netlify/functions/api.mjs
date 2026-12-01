// Netlify Function: mounts the Express app. Static files (public/) are served by Netlify's CDN.
import serverless from 'serverless-http';
import { app } from '../../server/app.js';

// netlify.toml rewrites /api/* and /healthz to /.netlify/functions/api/<original path>; strip that prefix so Express sees /api/...
export const handler = serverless(app, { basePath: '/.netlify/functions/api' });
