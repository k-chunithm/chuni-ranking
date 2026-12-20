import { Hono } from 'hono';
import { Env, Variables } from '../types';

export const songRoutes = new Hono<{ Bindings: Env; Variables: Variables }>();
export const jacketRoutes = new Hono<{ Bindings: Env; Variables: Variables }>();

const CHUNISUPPORT_LIVE_SONGS_URL = 'https://api.chunisupport.net/v1/songs';
const CHUNISUPPORT_STATIC_SONGS_URL = 'https://static.chunisupport.net/v1/songs.json';
const SYNC_META_KEY = 'chunisupport_sync_meta';

const AUTO_SYNC_RETRY_WHEN_MISSING_MS = 30 * 60 * 1000; // 未確定定数がある場合は30分おきに再確認
const AUTO_SYNC_REFRESH_MS = 12 * 60 * 60 * 1000; // 全譜面設定済でも12時間おきに最新定数を同期

interface ChuniSupportChartInfo {
  const: number;
  is_const_unknown?: boolean;
  notes?: number | null;
  notes_designer?: string | null;
}

interface ChuniSupportSongItem {
  id: string;
  title: string;
  artist?: string;
  genre?: string | null;
  jacket?: string | null;
  official_idx?: string;
  charts?: {
    EXPERT?: ChuniSupportChartInfo | null;
    MASTER?: ChuniSupportChartInfo | null;
    ULTIMA?: ChuniSupportChartInfo | null;
  };
}

interface ChuniSupportSongsResponse {
  songs?: ChuniSupportSongItem[];
}

function constToLevelMeta(constVal: number): {
  levelCode: number;
  levelLabel: '15' | '15+' | '16';
} | null {
  if (!Number.isFinite(constVal) || constVal < 15.0) return null;
  if (constVal >= 16.0) return { levelCode: 24, levelLabel: '16' };
  if (constVal >= 15.5) return { levelCode: 23, levelLabel: '15+' };
  return { levelCode: 22, levelLabel: '15' };
}

async function fetchChuniSupportSongs(
  apiToken?: string
): Promise<{ songs: ChuniSupportSongItem[]; source: 'live' | 'static' }> {
  const trimmedToken = (apiToken || '').trim();

  // APIトークンが設定されている場合はリアルタイムAPI (api.chunisupport.net/v1/songs) を優先使用
  if (trimmedToken.length > 0) {
    try {
      const liveRes = await fetch(CHUNISUPPORT_LIVE_SONGS_URL, {
        headers: {
          Authorization: `Bearer ${trimmedToken}`,
          Accept: 'application/json',
        },
      });
      if (liveRes.ok) {
        const body = (await liveRes.json()) as ChuniSupportSongsResponse;
        if (Array.isArray(body?.songs)) {
          return { songs: body.songs, source: 'live' };
        }
      }
    } catch {
      // メンテナンス中(503)や一時通信失敗時は公式静的JSONへフォールバック
    }
  }

  // 認証不要・レート制限なしの公式キャッシュ済み静的JSON (static.chunisupport.net/v1/songs.json)
  const staticRes = await fetch(CHUNISUPPORT_STATIC_SONGS_URL, {
    headers: { Accept: 'application/json' },
  });
  if (!staticRes.ok) {
    throw new Error(`ChuniSupport API からの楽曲データ取得に失敗しました (HTTP ${staticRes.status})`);
  }
  const staticBody = (await staticRes.json()) as ChuniSupportSongsResponse;
  if (!Array.isArray(staticBody?.songs)) {
    throw new Error('ChuniSupport API レスポンスの形式が不正です');
  }
  return { songs: staticBody.songs, source: 'static' };
}

/**
 * ChuniSupport API (https://api.chunisupport.net/v1/songs または static.chunisupport.net/v1/songs.json)
 * から Lv.15 / 15+ / 16 の楽曲マスタおよび譜面定数 (const_value) を D1 へ同期する
 */
export async function syncOfficialSongsToD1(
  db: D1Database,
  apiToken?: string
): Promise<{
  syncedSongs: number;
  syncedCharts: number;
  source: 'live' | 'static';
}> {
  const { songs: csSongs, source } = await fetchChuniSupportSongs(apiToken);

  const nowIso = new Date().toISOString();
  const songStmts: D1PreparedStatement[] = [];
  const chartStmts: D1PreparedStatement[] = [];
  const jacketConstFallbacks: Array<{
    jacket: string;
    diff: 'EXPERT' | 'MASTER' | 'ULTIMA';
    constVal: number;
  }> = [];

  const diffsToCheck: Array<{
    key: 'EXPERT' | 'MASTER' | 'ULTIMA';
    diffNum: number;
  }> = [
    { key: 'EXPERT', diffNum: 2 },
    { key: 'MASTER', diffNum: 3 },
    { key: 'ULTIMA', diffNum: 4 },
  ];

  for (const song of csSongs) {
    if (!song.charts) continue;

    const targetDiffs: Array<{
      diff: 'EXPERT' | 'MASTER' | 'ULTIMA';
      diffNum: number;
      levelCode: number;
      levelLabel: '15' | '15+' | '16';
      constVal: number | null;
    }> = [];

    for (const d of diffsToCheck) {
      const chartInfo = song.charts[d.key];
      if (!chartInfo || typeof chartInfo.const !== 'number') continue;
      const lvMeta = constToLevelMeta(chartInfo.const);
      if (!lvMeta) continue;

      const confirmedConst = chartInfo.is_const_unknown ? null : chartInfo.const;
      targetDiffs.push({
        diff: d.key,
        diffNum: d.diffNum,
        levelCode: lvMeta.levelCode,
        levelLabel: lvMeta.levelLabel,
        constVal: confirmedConst,
      });

      if (confirmedConst !== null && song.jacket) {
        jacketConstFallbacks.push({
          jacket: song.jacket.trim(),
          diff: d.key,
          constVal: confirmedConst,
        });
      }
    }

    if (targetDiffs.length === 0) continue;

    const idx = Number(song.official_idx || 0);
    if (!Number.isInteger(idx) || idx <= 0) continue;

    const imageId = song.jacket?.trim() || null;

    songStmts.push(
      db
        .prepare(
          `INSERT INTO songs (idx, title, artist, genre, image_id, is_deleted, updated_at)
           VALUES (?, ?, ?, ?, ?, 0, ?)
           ON CONFLICT(idx) DO UPDATE SET
             title = excluded.title,
             artist = CASE WHEN excluded.artist != '' THEN excluded.artist ELSE songs.artist END,
             genre = CASE WHEN excluded.genre != '' THEN excluded.genre ELSE songs.genre END,
             image_id = COALESCE(excluded.image_id, songs.image_id),
             is_deleted = 0,
             updated_at = excluded.updated_at`
        )
        .bind(idx, song.title, song.artist || '', song.genre || '', imageId, nowIso)
    );

    for (const td of targetDiffs) {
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
          .bind(idx, td.diff, td.diffNum, td.levelCode, td.levelLabel, td.constVal)
      );
    }
  }

  for (let i = 0; i < songStmts.length; i += 60) {
    await db.batch(songStmts.slice(i, i + 60));
  }
  for (let i = 0; i < chartStmts.length; i += 60) {
    await db.batch(chartStmts.slice(i, i + 60));
  }

  // 万一 official_idx 未設定の新曲がジャケットID一致で登録されていた場合の補完
  const remainingNullRow = await db
    .prepare('SELECT COUNT(*) AS cnt FROM charts WHERE is_target = 1 AND const_value IS NULL')
    .first<{ cnt: number }>();

  if ((remainingNullRow?.cnt ?? 0) > 0 && jacketConstFallbacks.length > 0) {
    const fallbackStmts = jacketConstFallbacks.map((fb) =>
      db
        .prepare(
          `UPDATE charts
           SET const_value = ?
           WHERE const_value IS NULL
             AND difficulty = ?
             AND song_idx IN (SELECT idx FROM songs WHERE image_id = ?)`
        )
        .bind(fb.constVal, fb.diff, fb.jacket)
    );
    for (let i = 0; i < fallbackStmts.length; i += 60) {
      await db.batch(fallbackStmts.slice(i, i + 60));
    }
  }

  await db
    .prepare(
      `INSERT INTO site_settings (key, value, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET
         value = excluded.value,
         updated_at = excluded.updated_at`
    )
    .bind(
      SYNC_META_KEY,
      JSON.stringify({
        syncedAt: nowIso,
        source,
        syncedSongs: songStmts.length,
        syncedCharts: chartStmts.length,
      }),
      nowIso
    )
    .run();

  return {
    syncedSongs: songStmts.length,
    syncedCharts: chartStmts.length,
    source,
  };
}

/**
 * D1 内に定数未設定 (const_value IS NULL) の対象譜面がある場合、または前回同期から一定時間経過している場合に
 * 自動的に ChuniSupport API から譜面定数を補完・更新する（失敗しても呼び出し元APIは止めない）
 */
export async function ensureChartConstantsSynced(env: Env): Promise<void> {
  // Node上のユニットテスト実行時は外部通信を行わない
  const isNodeTest = typeof process !== 'undefined' && Boolean(process.versions?.node);
  if (isNodeTest) return;

  try {
    const [missingRow, metaRow] = await Promise.all([
      env.DB.prepare(
        'SELECT COUNT(*) AS cnt FROM charts WHERE is_target = 1 AND const_value IS NULL'
      ).first<{ cnt: number }>(),
      env.DB.prepare('SELECT updated_at FROM site_settings WHERE key = ?')
        .bind(SYNC_META_KEY)
        .first<{ updated_at: string }>(),
    ]);

    const missingCount = missingRow?.cnt ?? 0;
    const lastSyncedMs = metaRow?.updated_at ? new Date(metaRow.updated_at).getTime() : 0;
    const elapsedMs = Date.now() - (Number.isFinite(lastSyncedMs) ? lastSyncedMs : 0);

    const shouldSync =
      lastSyncedMs === 0 ||
      (missingCount > 0 && elapsedMs > AUTO_SYNC_RETRY_WHEN_MISSING_MS) ||
      elapsedMs > AUTO_SYNC_REFRESH_MS;

    if (!shouldSync) return;

    await syncOfficialSongsToD1(env.DB, env.CHUNISUPPORT_API_TOKEN);
  } catch {
    // 外部API障害時もマイページ表示自体は正常に継続させる
  }
}

songRoutes.get('/', async (c) => {
  await ensureChartConstantsSynced(c.env);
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
    const result = await syncOfficialSongsToD1(c.env.DB, c.env.CHUNISUPPORT_API_TOKEN);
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
