import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { Env, Variables } from './types';
import { ensureDbInitialized } from './db';
import { authOptionalMiddleware } from './middleware';
import { authRoutes } from './routes/auth';
import { importRoutes } from './routes/imports';
import { userRoutes } from './routes/users';
import { ensureChartConstantsSynced, jacketRoutes, songRoutes } from './routes/songs';
import { bookmarkletRoutes } from './routes/bookmarklet';
import { siteGateMiddleware, siteGateRoutes } from './routes/siteGate';

export const app = new Hono<{ Bindings: Env; Variables: Variables }>();

// CORS 設定:
// - /api/v1/imports/staging および /bm/*, /api/v1/jacket/* は https://new.chunithm-net.com 等からのアクセスを許可
// - その他の API はフロントエンドオリジンからのアクセスを許可
app.use('*', async (c, next) => {
  const path = new URL(c.req.url).pathname;
  if (
    path === '/api/v1/imports/staging' ||
    path === '/api/v1/imports/skip-hints' ||
    path.startsWith('/bm/') ||
    path.startsWith('/api/v1/jacket/')
  ) {
    return cors({
      origin: '*',
      allowMethods: ['GET', 'POST', 'OPTIONS'],
      allowHeaders: ['Content-Type'],
    })(c, next);
  }

  const allowedList = (c.env.ALLOWED_ORIGINS || 'http://localhost:5173,http://127.0.0.1:5173')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  return cors({
    origin: (reqOrigin) => {
      if (!reqOrigin) return allowedList[0] || '*';
      if (allowedList.includes('*') || allowedList.includes(reqOrigin)) return reqOrigin;
      // Cloudflare Pages プレビューURL (*.pages.dev) 対応
      for (const pattern of allowedList) {
        if (pattern.startsWith('https://*.')) {
          const suffix = pattern.slice('https://*'.length);
          if (reqOrigin.startsWith('https://') && reqOrigin.endsWith(suffix)) {
            return reqOrigin;
          }
        }
      }
      return allowedList[0] || '';
    },
    allowMethods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowHeaders: ['Content-Type', 'Authorization', 'X-Site-Access-Token'],
  })(c, next);
});

// DB 初期化チェック & JWT 任意検証ミドルウェア
app.use('/api/*', async (c, next) => {
  await ensureDbInitialized(c.env.DB);
  await next();
});
app.use('/api/*', authOptionalMiddleware);
app.use('/api/*', siteGateMiddleware);

app.get('/api/health', (c) => c.json({ ok: true, service: 'chuni-ranking-worker' }));

app.route('/bm', bookmarkletRoutes);
app.route('/api/v1/site-gate', siteGateRoutes);
app.route('/api/v1/auth', authRoutes);
app.route('/api/v1/imports', importRoutes);
app.route('/api/v1/users', userRoutes);
app.route('/api/v1/songs', songRoutes);
app.route('/api/v1/jacket', jacketRoutes);

export default {
  fetch: app.fetch,
  async scheduled(_event: ScheduledEvent, env: Env, ctx: ExecutionContext) {
    // 期限切れ・使用済みの一時ステージングデータを定期クリーンアップ
    ctx.waitUntil(
      (async () => {
        await ensureDbInitialized(env.DB);
        const nowIso = new Date().toISOString();
        await env.DB.prepare(
          'DELETE FROM staging_imports WHERE expires_at < ? OR is_used = 1'
        )
          .bind(nowIso)
          .run();
        await ensureChartConstantsSynced(env);
      })()
    );
  },
};
