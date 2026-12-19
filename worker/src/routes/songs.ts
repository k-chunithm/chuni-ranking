import { Hono } from 'hono';
import { Env, Variables } from '../types';

export const songRoutes = new Hono<{ Bindings: Env; Variables: Variables }>();
export const jacketRoutes = new Hono<{ Bindings: Env; Variables: Variables }>();

const SEGA_MUSIC_JSON_URL = 'https://chunithm.sega.jp/storage/json/music.json';
const REIWA_CONST_JSON_URL = 'https://reiwa.f5.si/chunirec_all.json';

const TARGET_LEVEL_MAP: Record<string, number> = {
  '15': 22,
  '15+': 23,
  '16': 24,
};

interface SegaMusicItem {
  id: string;
  catname: string;
  title: string;
  artist: string;
  image: string;
  lev_exp?: string;
  lev_mas?: string;
  lev_ult?: string;
}

interface ReiwaSongItem {
  meta?: { title?: string; artist?: string; img?: string };
  data?: {
    EXP?: { const?: number; is_const_unknown?: boolean };
    MAS?: { const?: number; is_const_unknown?: boolean };
    ULT?: { const?: number; is_const_unknown?: boolean };
  };
}

export async function syncOfficialSongsToD1(db: D1Database): Promise<{
  syncedSongs: number;
  syncedCharts: number;
}> {
  const res = await fetch(SEGA_MUSIC_JSON_URL);
  if (!res.ok) {
    throw new Error(`公式楽曲データの取得に失敗しました (${res.status})`);
  }
  const musicList = (await res.json()) as SegaMusicItem[];

  // 任意: reiwa.f5.si から譜面定数マップを取得 (失敗しても同期自体は継続)
  const constByImageAndDiff = new Map<string, number>();
  try {
    const constRes = await fetch(REIWA_CONST_JSON_URL);
    if (constRes.ok) {
      const reiwaList = (await constRes.json()) as ReiwaSongItem[];
      for (const item of reiwaList) {
        const img = item.meta?.img;
        if (!img || !item.data) continue;
        if (item.data.EXP?.const && !item.data.EXP.is_const_unknown) {
          constByImageAndDiff.set(`${img}:EXPERT`, item.data.EXP.const);
        }
        if (item.data.MAS?.const && !item.data.MAS.is_const_unknown) {
          constByImageAndDiff.set(`${img}:MASTER`, item.data.MAS.const);
        }
        if (item.data.ULT?.const && !item.data.ULT.is_const_unknown) {
          constByImageAndDiff.set(`${img}:ULTIMA`, item.data.ULT.const);
        }
      }
    }
  } catch {
    // 定数取得失敗時は const_value = NULL のまま継続
  }

  const nowIso = new Date().toISOString();
  const songStmts: D1PreparedStatement[] = [];
  const chartStmts: D1PreparedStatement[] = [];

  for (const m of musicList) {
    const idx = Number(m.id);
    if (!Number.isInteger(idx) || idx <= 0) continue;

    const candidateDiffs: Array<{
      diff: 'EXPERT' | 'MASTER' | 'ULTIMA';
      diffNum: number;
      lev: string;
    }> = [];

    if (m.lev_exp && TARGET_LEVEL_MAP[m.lev_exp]) {
      candidateDiffs.push({ diff: 'EXPERT', diffNum: 2, lev: m.lev_exp });
    }
    if (m.lev_mas && TARGET_LEVEL_MAP[m.lev_mas]) {
      candidateDiffs.push({ diff: 'MASTER', diffNum: 3, lev: m.lev_mas });
    }
    if (m.lev_ult && TARGET_LEVEL_MAP[m.lev_ult]) {
      candidateDiffs.push({ diff: 'ULTIMA', diffNum: 4, lev: m.lev_ult });
    }

    if (candidateDiffs.length === 0) continue;

    const imageId = m.image ? m.image.split('.')[0] : null;

    songStmts.push(
      db
        .prepare(
          `INSERT INTO songs (idx, title, artist, genre, image_id, is_deleted, updated_at)
           VALUES (?, ?, ?, ?, ?, 0, ?)
           ON CONFLICT(idx) DO UPDATE SET
             title = excluded.title,
             artist = excluded.artist,
             genre = excluded.genre,
             image_id = COALESCE(excluded.image_id, songs.image_id),
             is_deleted = 0,
             updated_at = excluded.updated_at`
        )
        .bind(idx, m.title, m.artist || '', m.catname || '', imageId, nowIso)
    );

    for (const cd of candidateDiffs) {
      const levelCode = TARGET_LEVEL_MAP[cd.lev];
      const constVal =
        imageId && constByImageAndDiff.has(`${imageId}:${cd.diff}`)
          ? constByImageAndDiff.get(`${imageId}:${cd.diff}`)!
          : null;

      chartStmts.push(
        db
          .prepare(
            `INSERT INTO charts (song_idx, difficulty, diff_num, level_code, level_label, const_value, is_target)
             VALUES (?, ?, ?, ?, ?, ?, 1)
             ON CONFLICT(song_idx, difficulty) DO UPDATE SET
               diff_num = excluded.diff_num,
               level_code = excluded.level_code,
               level_label = excluded.level_label,
               const_value = COALESCE(excluded.const_value, charts.const_value),
               is_target = 1`
          )
          .bind(idx, cd.diff, cd.diffNum, levelCode, cd.lev, constVal)
      );
    }
  }

  for (let i = 0; i < songStmts.length; i += 60) {
    await db.batch(songStmts.slice(i, i + 60));
  }
  for (let i = 0; i < chartStmts.length; i += 60) {
    await db.batch(chartStmts.slice(i, i + 60));
  }

  return {
    syncedSongs: songStmts.length,
    syncedCharts: chartStmts.length,
  };
}

songRoutes.get('/', async (c) => {
  const rows = await c.env.DB.prepare(
    `SELECT c.id AS chart_id, c.song_idx, c.difficulty, c.level_label, c.level_code, c.const_value,
            s.title, s.artist, s.genre, s.image_id
     FROM charts c
     JOIN songs s ON s.idx = c.song_idx
     WHERE c.is_target = 1 AND s.is_deleted = 0
     ORDER BY c.level_code DESC, COALESCE(c.const_value, 0) DESC, s.title ASC`
  ).all();

  return c.json({ charts: rows.results || [] });
});

songRoutes.post('/sync', async (c) => {
  try {
    const result = await syncOfficialSongsToD1(c.env.DB);
    return c.json({ success: true, ...result });
  } catch (err) {
    const msg = err instanceof Error ? err.message : '同期エラー';
    return c.json({ error: msg }, 502);
  }
});

const FALLBACK_JACKET_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120" width="120" height="120">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#0f172a"/>
      <stop offset="100%" stop-color="#1e293b"/>
    </linearGradient>
  </defs>
  <rect width="120" height="120" rx="12" fill="url(#g)" stroke="#334155" stroke-width="2"/>
  <text x="60" y="56" text-anchor="middle" fill="#38bdf8" font-family="sans-serif" font-size="14" font-weight="bold">CHUNITHM</text>
  <text x="60" y="76" text-anchor="middle" fill="#64748b" font-family="sans-serif" font-size="11">NO JACKET</text>
</svg>`;

/**
 * GET /api/v1/jacket/:filename
 * 既存 Cloudflare R2 バケット (chuniforce-images -> chunithm-jackets/{image_id}.webp) からジャケット画像を配信する。
 * ローカル開発等で R2 にオブジェクトが無い場合は既存 Worker 配信URL または SVG プレースホルダーにフォールバック。
 */
jacketRoutes.get('/:filename', async (c) => {
  const filename = c.req.param('filename');
  if (!filename || !/^[a-zA-Z0-9_-]+\.webp$/.test(filename)) {
    return c.text('Invalid jacket filename', 400);
  }

  if (c.env.IMAGE_BUCKET) {
    const r2Key = `chunithm-jackets/${filename}`;
    const obj = await c.env.IMAGE_BUCKET.get(r2Key);
    if (obj) {
      const headers = new Headers();
      obj.writeHttpMetadata(headers);
      headers.set('etag', obj.httpEtag);
      headers.set('Content-Type', 'image/webp');
      headers.set('Cache-Control', 'public, max-age=31536000, immutable');
      headers.set('Access-Control-Allow-Origin', '*');
      return new Response(obj.body, { headers });
    }
  }

  // ローカル開発時などのフォールバック: 既存の chuniforce R2 Worker URL からの取得を試行
  if (c.env.FALLBACK_JACKET_BASE_URL) {
    try {
      const remoteUrl = `${c.env.FALLBACK_JACKET_BASE_URL.replace(/\/$/, '')}/${filename}`;
      const remoteRes = await fetch(remoteUrl);
      if (remoteRes.ok) {
        return new Response(remoteRes.body, {
          status: 200,
          headers: {
            'Content-Type': remoteRes.headers.get('Content-Type') || 'image/webp',
            'Cache-Control': 'public, max-age=86400',
            'Access-Control-Allow-Origin': '*',
          },
        });
      }
    } catch {
      // フォールバックSVGを返却
    }
  }

  return new Response(FALLBACK_JACKET_SVG, {
    status: 200,
    headers: {
      'Content-Type': 'image/svg+xml',
      'Cache-Control': 'public, max-age=300',
      'Access-Control-Allow-Origin': '*',
    },
  });
});
