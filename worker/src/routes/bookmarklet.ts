import { Hono } from 'hono';
import { Env, Variables } from '../types';
import { BOOKMARKLET_BUNDLE_TEMPLATE } from '../bookmarklet/loader.generated';

export const bookmarkletRoutes = new Hono<{ Bindings: Env; Variables: Variables }>();

/**
 * GET /bm/loader.js
 * CHUNITHM-NET 上の <script src="..."> から動的に読み込まれるブックマークレット本体を配信する
 */
bookmarkletRoutes.get('/loader.js', (c) => {
  const reqOrigin = new URL(c.req.url).origin;
  const appBase = (c.env.FRONTEND_URL || reqOrigin).replace(/\/$/, '');

  const js = BOOKMARKLET_BUNDLE_TEMPLATE.replace(
    /__RUNTIME_API_BASE_URL__/g,
    JSON.stringify(reqOrigin)
  ).replace(/__RUNTIME_APP_BASE_URL__/g, JSON.stringify(appBase));

  return new Response(js, {
    status: 200,
    headers: {
      'Content-Type': 'application/javascript; charset=utf-8',
      'Cache-Control': 'no-cache, max-age=0, must-revalidate',
      'Access-Control-Allow-Origin': '*',
    },
  });
});
