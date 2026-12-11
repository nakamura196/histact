/**
 * HistAct API worker (Hono on Cloudflare Workers).
 *
 * Only /api/* reaches this code (wrangler.jsonc `assets.run_worker_first`);
 * every other path is the SPA, served by Workers Assets without running the
 * worker. Design: docs/design/react-hono-migration.md.
 */
import { Hono } from 'hono';
import { runWithDatabase } from '@/lib/db';
import { authRoutes } from './auth/routes';
import { sessionMiddleware } from './auth/middleware';
import { scheduled } from './cron';
import { databaseUrl, type Env } from './env';
import { core } from './routes/core';
import { site } from './routes/site';
import { hierarchies } from './routes/hierarchies';
import { profilesApi } from './routes/profiles';
import { files } from './routes/files';
import { records } from './routes/records';
import { searchRoutes } from './routes/search';
import { importExport } from './routes/import-export';

const app = new Hono<{ Bindings: Env }>();

// One database scope per request: the Prisma client (and its TCP connection)
// is created on first use and closed after the response is produced.
app.use('/api/*', async (c, next) => {
  const started = Date.now();
  const { close } = await runWithDatabase(databaseUrl(c.env), () => next());
  c.executionCtx.waitUntil(close());
  c.header('Server-Timing', `app;dur=${Date.now() - started}`);
});
app.use('/api/*', sessionMiddleware);

app.route('/api/auth', authRoutes);
app.route('/api', core);
app.route('/api', site);
app.route('/api', hierarchies);
app.route('/api', profilesApi);
app.route('/api', files); // P6
app.route('/api', records);
app.route('/api', searchRoutes); // P5
// Work packages register here (one line each), see the migration plan §8.
app.route('/api', importExport); // P7

app.notFound((c) => c.json({ error: 'Not found', code: 'not_found' }, 404));
app.onError((err, c) => {
  console.error(err);
  return c.json({ error: 'サーバーで問題が起きました', code: 'internal_error' }, 500);
});

export default {
  fetch: app.fetch,
  scheduled,
} satisfies ExportedHandler<Env>;
