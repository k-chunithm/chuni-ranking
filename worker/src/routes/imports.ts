import { Hono } from 'hono';
import { z } from 'zod';
import { Env, StagingPayload, StagingPayloadSchema, Variables } from '../types';
import { sha256Hex } from '../crypto';
import { requireAuthUser } from '../middleware';
import { ensureChartConstantsSynced } from './songs';

export const importRoutes = new Hono<{ Bindings: Env; Variables: Variables }>();

const STAGING_TTL_MS = 10 * 60 * 1000; // 10分
const BATCH_CHUNK_SIZE = 60;
export const OUT_OF_RANK_EQUIVALENT = 101;

export function computeOverallAndRankedInAvg(params: {
  totalCharts: number;
  rankedInCount: number;
  rankSum: number;
  hasAnyData: boolean;
}): {
  avgRank: number | null;
  rankedInAvgRank: number | null;
} {
  const { totalCharts, rankedInCount, rankSum, hasAnyData } = params;
  const rankedInAvgRank =
    rankedInCount > 0 ? Math.round((rankSum / rankedInCount) * 100) / 100 : null;

  if (!hasAnyData || totalCharts <= 0) {
    return { avgRank: null, rankedInAvgRank };
  }

  const effectiveTotal = Math.max(totalCharts, rankedInCount);
  const outCount = Math.max(0, effectiveTotal - rankedInCount);
  const overall = (rankSum + outCount * OUT_OF_RANK_EQUIVALENT) / effectiveTotal;
  return {
    avgRank: Math.round(overall * 100) / 100,
    rankedInAvgRank,
  };
}

async function computePlayerHash(player: {
  playerName: string;
  friendCode?: string | null;
}): Promise<string> {
  const raw = player.friendCode
    ? `fc:${player.friendCode.trim()}`
    : `name:${player.playerName.trim()}`;
  return sha256Hex(raw);
}

async function runChunkedBatch(db: D1Database, statements: D1PreparedStatement[]): Promise<void> {
  for (let i = 0; i < statements.length; i += BATCH_CHUNK_SIZE) {
    const chunk = statements.slice(i, i + BATCH_CHUNK_SIZE);
    if (chunk.length > 0) {
      await db.batch(chunk);
    }
  }
}

export async function recalculateUserCachedStats(db: D1Database, username: string): Promise<void> {
  const [totalChartsRow, stats, latestSession] = await Promise.all([
    db
      .prepare(
        `SELECT COUNT(*) AS total_charts
         FROM charts c
         JOIN songs s ON s.idx = c.song_idx
         WHERE c.is_target = 1 AND s.is_deleted = 0`
      )
      .first<{ total_charts: number }>(),
    db
      .prepare(
        `SELECT
           COUNT(r.chart_id) AS recorded_total,
           COUNT(CASE WHEN r.current_rank IS NOT NULL THEN 1 END) AS ranked_in_total,
           COUNT(CASE WHEN r.current_rank IS NOT NULL AND c.level_code = 24 THEN 1 END) AS ranked_in_lv16,
           COUNT(CASE WHEN r.current_rank IS NOT NULL AND c.level_code = 23 THEN 1 END) AS ranked_in_lv15p,
           COUNT(CASE WHEN r.current_rank IS NOT NULL AND c.level_code = 22 THEN 1 END) AS ranked_in_lv15,
           COUNT(CASE WHEN r.current_rank IS NOT NULL AND r.current_rank <= 10 THEN 1 END) AS top10_total,
           COUNT(CASE WHEN r.current_rank = 1 THEN 1 END) AS top1_total,
           COALESCE(SUM(CASE WHEN r.current_rank IS NOT NULL THEN r.current_rank ELSE 0 END), 0) AS rank_sum
         FROM user_latest_records r
         JOIN charts c ON c.id = r.chart_id
         JOIN songs s ON s.idx = c.song_idx
         WHERE r.username = ? AND c.is_target = 1 AND s.is_deleted = 0`
      )
      .bind(username)
      .first<{
        recorded_total: number;
        ranked_in_total: number;
        ranked_in_lv16: number;
        ranked_in_lv15p: number;
        ranked_in_lv15: number;
        top10_total: number;
        top1_total: number;
        rank_sum: number;
      }>(),
    db
      .prepare(
        'SELECT executed_at FROM import_sessions WHERE username = ? ORDER BY executed_at DESC LIMIT 1'
      )
      .bind(username)
      .first<{ executed_at: string }>(),
  ]);

  const totalCharts = totalChartsRow?.total_charts ?? 0;
  const rankedInTotal = stats?.ranked_in_total ?? 0;
  const rankSum = stats?.rank_sum ?? 0;
  const hasAnyData = Boolean(latestSession?.executed_at) || (stats?.recorded_total ?? 0) > 0;

  const { avgRank } = computeOverallAndRankedInAvg({
    totalCharts,
    rankedInCount: rankedInTotal,
    rankSum,
    hasAnyData,
  });

  await db
    .prepare(
      `UPDATE users
       SET ranked_in_total = ?,
           ranked_in_lv16 = ?,
           ranked_in_lv15p = ?,
           ranked_in_lv15 = ?,
           top10_total = ?,
           top1_total = ?,
           avg_rank = ?,
           last_imported_at = ?
       WHERE username = ?`
    )
    .bind(
      rankedInTotal,
      stats?.ranked_in_lv16 ?? 0,
      stats?.ranked_in_lv15p ?? 0,
      stats?.ranked_in_lv15 ?? 0,
      stats?.top10_total ?? 0,
      stats?.top1_total ?? 0,
      avgRank,
      latestSession?.executed_at ?? null,
      username
    )
    .run();
}

const SkipHintsRequestSchema = z.object({
  player: z
    .object({
      playerName: z.string().min(1).max(64),
      friendCode: z.string().max(32).nullable().optional(),
    })
    .optional(),
});

interface LevelCountHint {
  total: number;
  played: number | null;
  lockedTop1: number;
}

/**
 * POST /api/v1/imports/skip-hints
 * ブックマークレット開始・設定画面表示時に、既に「理論値(1,010,000)かつ1位」として記録済みの譜面キー一覧と
 * レベル別の譜面数（推定所要時間の算出用）を返す
 */
importRoutes.post('/skip-hints', async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = SkipHintsRequestSchema.safeParse(body || {});

  // レベル別の対象譜面総数を取得（DB未同期時は現行譜面数の概算値にフォールバック）
  const fallbackTotals: Record<'16' | '15+' | '15', number> = {
    '16': 1,
    '15+': 37,
    '15': 186,
  };
  const levelCounts: Record<'16' | '15+' | '15', LevelCountHint> = {
    '16': { total: fallbackTotals['16'], played: null, lockedTop1: 0 },
    '15+': { total: fallbackTotals['15+'], played: null, lockedTop1: 0 },
    '15': { total: fallbackTotals['15'], played: null, lockedTop1: 0 },
  };

  const chartTotalsRes = await c.env.DB.prepare(
    `SELECT c.level_label, COUNT(*) AS cnt
     FROM charts c
     JOIN songs s ON s.idx = c.song_idx
     WHERE c.is_target = 1 AND s.is_deleted = 0
     GROUP BY c.level_label`
  ).all<{ level_label: string; cnt: number }>();

  // 案4: 新曲追加時等でも /ranking/ 全ジャンルスキャンを省略できるよう曲別のジャンル名ヒントも返却
  const songGenreRows = await c.env.DB.prepare(
    `SELECT DISTINCT s.idx, s.genre
     FROM songs s
     JOIN charts c ON c.song_idx = s.idx
     WHERE c.is_target = 1 AND s.is_deleted = 0 AND s.genre != ''`
  ).all<{ idx: number; genre: string }>();

  const songGenres: Record<string, string> = {};
  for (const sg of songGenreRows.results || []) {
    songGenres[String(sg.idx)] = sg.genre;
  }

  const dbTotals = chartTotalsRes.results || [];
  if (dbTotals.length > 0) {
    levelCounts['16'].total = 0;
    levelCounts['15+'].total = 0;
    levelCounts['15'].total = 0;
    for (const row of dbTotals) {
      if (row.level_label === '16' || row.level_label === '15+' || row.level_label === '15') {
        levelCounts[row.level_label].total = row.cnt;
      }
    }
    // 一部レベルのみ過去インポートされてマスタ未同期だった場合は最低限フォールバック値を維持
    for (const lv of ['16', '15+', '15'] as const) {
      if (levelCounts[lv].total === 0) {
        levelCounts[lv].total = fallbackTotals[lv];
      }
    }
  }

  if (!parsed.success || !parsed.data.player) {
    return c.json({ lockedTop1Charts: [], levelCounts, songGenres });
  }

  const playerHash = await computePlayerHash(parsed.data.player);
  const matchedUsers = await c.env.DB.prepare(
    'SELECT username FROM users WHERE chuni_player_hash = ?'
  )
    .bind(playerHash)
    .all<{ username: string }>();

  const usernames = (matchedUsers.results || []).map((u) => u.username);
  if (usernames.length === 0) {
    return c.json({ lockedTop1Charts: [], levelCounts, songGenres });
  }

  // プレイ済み譜面数の目安（先頭一致ユーザー）
  const playedRows = await c.env.DB.prepare(
    `SELECT c.level_label, COUNT(*) AS cnt
     FROM user_latest_records r
     JOIN charts c ON c.id = r.chart_id
     WHERE r.username = ? AND r.high_score > 0 AND c.is_target = 1
     GROUP BY c.level_label`
  )
    .bind(usernames[0])
    .all<{ level_label: string; cnt: number }>();

  for (const row of playedRows.results || []) {
    if (row.level_label === '16' || row.level_label === '15+' || row.level_label === '15') {
      levelCounts[row.level_label].played = row.cnt;
      if (row.cnt > levelCounts[row.level_label].total) {
        levelCounts[row.level_label].total = row.cnt;
      }
    }
  }

  // 同名プレイヤーが複数アカウント存在する稀なケースでも誤スキップしないよう積集合(全員が1位記録済の譜面のみ)をとる
  const placeholders = usernames.map(() => '?').join(', ');
  const rows = await c.env.DB.prepare(
    `SELECT r.username, c.song_idx, c.difficulty, c.level_label
     FROM user_latest_records r
     JOIN charts c ON c.id = r.chart_id
     WHERE r.username IN (${placeholders})
       AND r.current_rank = 1
       AND r.high_score = 1010000
       AND c.is_target = 1`
  )
    .bind(...usernames)
    .all<{ username: string; song_idx: number; difficulty: string; level_label: string }>();

  const countByKey = new Map<string, { cnt: number; levelLabel: string }>();
  for (const row of rows.results || []) {
    const key = `${row.song_idx}:${row.difficulty}`;
    const prev = countByKey.get(key);
    countByKey.set(key, {
      cnt: (prev?.cnt || 0) + 1,
      levelLabel: row.level_label,
    });
  }

  const lockedTop1Charts: string[] = [];
  for (const [key, meta] of countByKey.entries()) {
    if (meta.cnt === usernames.length) {
      lockedTop1Charts.push(key);
      if (
        meta.levelLabel === '16' ||
        meta.levelLabel === '15+' ||
        meta.levelLabel === '15'
      ) {
        levelCounts[meta.levelLabel].lockedTop1++;
      }
    }
  }

  return c.json({ lockedTop1Charts, levelCounts, songGenres });
});

/**
 * POST /api/v1/imports/staging
 * CHUNITHM-NET 上のブックマークレットから収集データを一時保存し、ワンタイムトークンを発行する
 */
importRoutes.post('/staging', async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = StagingPayloadSchema.safeParse(body);
  if (!parsed.success) {
    return c.json(
      {
        error: '送信データの形式が不正です',
        details: parsed.error.issues[0]?.message,
      },
      400
    );
  }

  const importToken = crypto.randomUUID();
  const now = Date.now();
  const createdAt = new Date(now).toISOString();
  const expiresAt = new Date(now + STAGING_TTL_MS).toISOString();

  await c.env.DB.prepare(
    `INSERT INTO staging_imports (import_token, payload_json, expires_at, is_used, created_at)
     VALUES (?, ?, ?, 0, ?)`
  )
    .bind(importToken, JSON.stringify(parsed.data), expiresAt, createdAt)
    .run();

  const frontendBase = (c.env.FRONTEND_URL || new URL(c.req.url).origin).replace(/\/$/, '');
  const redirectUrl = `${frontendBase}/import?token=${encodeURIComponent(importToken)}`;

  return c.json({
    importToken,
    expiresAt,
    redirectUrl,
  });
});

/**
 * GET /api/v1/imports/staging/:token
 * 取り込み確認画面用のプレビュー情報（未ログインでも概要表示可、ログイン済なら紐付け警告チェックも実施）
 */
importRoutes.get('/staging/:token', async (c) => {
  const token = c.req.param('token');
  const row = await c.env.DB.prepare(
    'SELECT import_token, payload_json, expires_at, is_used, created_at FROM staging_imports WHERE import_token = ?'
  )
    .bind(token)
    .first<{
      import_token: string;
      payload_json: string;
      expires_at: string;
      is_used: number;
      created_at: string;
    }>();

  if (!row) {
    return c.json({ error: '取り込みトークンが見つかりません。再度ブックマークレットを実行してください。' }, 404);
  }
  if (row.is_used === 1) {
    return c.json({ error: 'この取り込みトークンは既に使用済みです。' }, 410);
  }
  if (new Date(row.expires_at).getTime() < Date.now()) {
    return c.json({ error: '取り込みトークンの有効期限（10分）が切れました。再度実行してください。' }, 410);
  }

  const payload = JSON.parse(row.payload_json) as StagingPayload;
  const fetchedRecords = payload.records.filter((r) => r.rankingFetched);
  const skippedTop1Records = payload.records.filter(
    (r) => !r.rankingFetched && r.skippedLockedTop1
  );
  const rankedInRecords = [
    ...fetchedRecords.filter((r) => r.rank !== null),
    ...skippedTop1Records,
  ];

  let playerMismatchWarning: {
    expectedPlayerName: string | null;
    incomingPlayerName: string;
  } | null = null;

  const authUser = requireAuthUser(c);
  if (authUser) {
    const userRow = await c.env.DB.prepare(
      'SELECT chuni_player_name, chuni_player_hash FROM users WHERE username = ?'
    )
      .bind(authUser)
      .first<{ chuni_player_name: string | null; chuni_player_hash: string | null }>();

    if (userRow?.chuni_player_hash) {
      const incomingHash = await computePlayerHash(payload.player);
      if (incomingHash !== userRow.chuni_player_hash) {
        playerMismatchWarning = {
          expectedPlayerName: userRow.chuni_player_name,
          incomingPlayerName: payload.player.playerName,
        };
      }
    }
  }

  return c.json({
    token: row.import_token,
    expiresAt: row.expires_at,
    createdAt: row.created_at,
    targetLevels: payload.targetLevels,
    isPartial: payload.isPartial,
    player: {
      playerName: payload.player.playerName,
      rating: payload.player.rating,
      overpower: payload.player.overpower,
      honorText: payload.player.honorText,
    },
    summary: {
      totalTargetCharts: payload.records.length,
      fetchedCharts: fetchedRecords.length,
      unplayedSkippedCharts: payload.records.length - fetchedRecords.length,
      rankedInCount: rankedInRecords.length,
    },
    playerMismatchWarning,
  });
});

const CommitSchema = z.object({
  importToken: z.string().uuid(),
  forceOverride: z.boolean().optional().default(false),
});

/**
 * POST /api/v1/imports/commit
 * 一時トークンのデータをログイン中のユーザーアカウントに本保存し、前回との順位差分を返す
 */
importRoutes.post('/commit', async (c) => {
  const authUser = requireAuthUser(c);
  if (!authUser) {
    return c.json({ error: 'データを保存するにはログインが必要です' }, 401);
  }

  const body = await c.req.json().catch(() => null);
  const parsed = CommitSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: 'トークン指定が不正です' }, 400);
  }

  const staging = await c.env.DB.prepare(
    'SELECT import_token, payload_json, expires_at, is_used FROM staging_imports WHERE import_token = ?'
  )
    .bind(parsed.data.importToken)
    .first<{
      import_token: string;
      payload_json: string;
      expires_at: string;
      is_used: number;
    }>();

  if (!staging) {
    return c.json({ error: '取り込みトークンが見つかりません' }, 404);
  }
  if (staging.is_used === 1) {
    return c.json({ error: 'このデータは既に取り込み済みです' }, 410);
  }
  if (new Date(staging.expires_at).getTime() < Date.now()) {
    return c.json({ error: '取り込みトークンの有効期限が切れました' }, 410);
  }

  const payload = JSON.parse(staging.payload_json) as StagingPayload;
  const incomingPlayerHash = await computePlayerHash(payload.player);

  const userRow = await c.env.DB.prepare(
    'SELECT username, chuni_player_name, chuni_player_hash, ranked_in_total FROM users WHERE username = ?'
  )
    .bind(authUser)
    .first<{
      username: string;
      chuni_player_name: string | null;
      chuni_player_hash: string | null;
      ranked_in_total: number;
    }>();

  if (!userRow) {
    return c.json({ error: 'ユーザーアカウントが見つかりません' }, 404);
  }

  if (
    userRow.chuni_player_hash &&
    userRow.chuni_player_hash !== incomingPlayerHash &&
    !parsed.data.forceOverride
  ) {
    return c.json(
      {
        error: `連携済みのプレイヤーデータ（${userRow.chuni_player_name || '登録済Aime'}）と異なるプレイヤー（${payload.player.playerName}）のデータです。上書きする場合は確認の上で強制取り込みを選択してください。`,
        code: 'PLAYER_MISMATCH',
        expectedPlayerName: userRow.chuni_player_name,
        incomingPlayerName: payload.player.playerName,
      },
      409
    );
  }

  const nowIso = new Date().toISOString();

  // 1. 楽曲・譜面マスタの自動UPSERT (未知の新曲やR2画像IDの補完)
  const songUpserts: D1PreparedStatement[] = [];
  const seenSongs = new Set<number>();
  for (const rec of payload.records) {
    if (!seenSongs.has(rec.idx)) {
      seenSongs.add(rec.idx);
      songUpserts.push(
        c.env.DB.prepare(
          `INSERT INTO songs (idx, title, artist, genre, image_id, is_deleted, updated_at)
           VALUES (?, ?, ?, ?, ?, 0, ?)
           ON CONFLICT(idx) DO UPDATE SET
             title = excluded.title,
             artist = CASE WHEN excluded.artist != '' THEN excluded.artist ELSE songs.artist END,
             genre = CASE WHEN excluded.genre != '' THEN excluded.genre ELSE songs.genre END,
             image_id = COALESCE(NULLIF(excluded.image_id, ''), songs.image_id),
             updated_at = excluded.updated_at`
        ).bind(rec.idx, rec.title, rec.artist || '', rec.genre || '', rec.imageId || null, nowIso)
      );
    }
  }
  await runChunkedBatch(c.env.DB, songUpserts);

  const chartUpserts: D1PreparedStatement[] = payload.records.map((rec) =>
    c.env.DB.prepare(
      `INSERT INTO charts (song_idx, difficulty, diff_num, level_code, level_label, is_target)
       VALUES (?, ?, ?, ?, ?, 1)
       ON CONFLICT(song_idx, difficulty) DO UPDATE SET
         diff_num = excluded.diff_num,
         level_code = excluded.level_code,
         level_label = excluded.level_label,
         is_target = 1`
    ).bind(rec.idx, rec.difficulty, rec.diffNum, rec.levelCode, rec.levelLabel)
  );
  await runChunkedBatch(c.env.DB, chartUpserts);
  await ensureChartConstantsSynced(c.env);

  // 2. charts と songs のメタ情報マップ取得（ジャケット画像ID・定数の補完用）
  const chartRows = await c.env.DB.prepare(
    `SELECT c.id, c.song_idx, c.difficulty, c.level_label, c.const_value, s.image_id
     FROM charts c
     JOIN songs s ON s.idx = c.song_idx
     WHERE c.is_target = 1`
  ).all<{
    id: number;
    song_idx: number;
    difficulty: string;
    level_label: string;
    const_value: number | null;
    image_id: string | null;
  }>();

  const chartIdMap = new Map<string, number>();
  const chartMetaMap = new Map<
    string,
    { id: number; constValue: number | null; imageId: string | null }
  >();
  for (const cr of chartRows.results || []) {
    const key = `${cr.song_idx}:${cr.difficulty}`;
    chartIdMap.set(key, cr.id);
    chartMetaMap.set(key, {
      id: cr.id,
      constValue: cr.const_value ?? null,
      imageId: cr.image_id ?? null,
    });
  }

  // 3. 既存の最新レコード取得 (差分算出および理論値1位スキップ分の引き継ぎ用)
  interface PrevRecordRow {
    chart_id: number;
    current_rank: number | null;
    best_ever_rank: number | null;
    is_out_of_rank: number;
    high_score: number;
    my_ajc_count: number | null;
    achieved_at: string | null;
    top1_score: number | null;
    border_100_rank: number | null;
    border_100_score: number | null;
    top100_ajc_count: number | null;
    ranking_updated_at: string | null;
  }

  const prevRows = await c.env.DB.prepare(
    `SELECT chart_id, current_rank, best_ever_rank, is_out_of_rank, high_score,
            my_ajc_count, achieved_at, top1_score, border_100_rank, border_100_score,
            top100_ajc_count, ranking_updated_at
     FROM user_latest_records WHERE username = ?`
  )
    .bind(authUser)
    .all<PrevRecordRow>();

  const prevMap = new Map<number, PrevRecordRow>();
  for (const pr of prevRows.results || []) {
    prevMap.set(pr.chart_id, pr);
  }

  // 4. 差分計算とレコード構築
  const sessionId = crypto.randomUUID();
  const recordInserts: D1PreparedStatement[] = [];
  const latestUpserts: D1PreparedStatement[] = [];

  interface DiffItem {
    chartId: number;
    idx: number;
    title: string;
    difficulty: string;
    levelLabel: string;
    constValue: number | null;
    imageId: string | null;
    prevRank: number | null;
    currentRank: number | null;
    rankDiff: number | null;
    prevScore: number | null;
    currentScore: number;
    scoreDiff: number | null;
    statusChange: string;
  }

  const diffs: {
    newIn: DiffItem[];
    rankUp: DiffItem[];
    rankDown: DiffItem[];
    droppedOut: DiffItem[];
    pbUpdated: DiffItem[];
  } = {
    newIn: [],
    rankUp: [],
    rankDown: [],
    droppedOut: [],
    pbUpdated: [],
  };

  let fetchedChartCount = 0;
  let skippedTop1Count = 0;
  let sessionRankedInCount = 0;
  let rankSum = 0;

  // ランキング詳細を実際に取得したレコード、理論値1位確定スキップ分、または未プレイ記録（highScore === 0）を反映する
  // ※途中中断(isPartial)時に未取得だったプレイ済曲の既存順位を誤って消さないよう配慮
  for (const rec of payload.records) {
    const chartId = chartIdMap.get(`${rec.idx}:${rec.difficulty}`);
    if (!chartId) continue;

    const prev = prevMap.get(chartId);
    const isCarriedOverTop1 = Boolean(
      !rec.rankingFetched &&
        rec.skippedLockedTop1 &&
        rec.highScore === 1010000 &&
        prev &&
        prev.current_rank === 1 &&
        prev.high_score === 1010000
    );

    if (!rec.rankingFetched && rec.highScore > 0 && !isCarriedOverTop1) {
      // 途中中断等でランキングページを未取得のプレイ済曲はスキップして既存キャッシュを保護
      continue;
    }

    if (rec.rankingFetched) {
      fetchedChartCount++;
    } else if (isCarriedOverTop1) {
      skippedTop1Count++;
    }

    const effectiveRank = isCarriedOverTop1 ? 1 : rec.rank;
    const effectiveIsOutOfRank = isCarriedOverTop1 ? false : rec.isOutOfRank;
    const effectiveMyAjcCount = isCarriedOverTop1
      ? (prev?.my_ajc_count ?? null)
      : (rec.myAjcCount ?? null);
    const effectiveAchievedAt = isCarriedOverTop1
      ? (prev?.achieved_at ?? null)
      : (rec.achievedAt ?? null);
    const effectiveTop1Score = isCarriedOverTop1
      ? (prev?.top1_score ?? 1010000)
      : (rec.top1Score ?? null);
    const effectiveBorder100Rank = isCarriedOverTop1
      ? (prev?.border_100_rank ?? null)
      : (rec.border100Rank ?? null);
    const effectiveBorder100Score = isCarriedOverTop1
      ? (prev?.border_100_score ?? null)
      : (rec.border100Score ?? null);
    const effectiveTop100AjcCount = isCarriedOverTop1
      ? (prev?.top100_ajc_count ?? null)
      : (rec.top100AjcCount ?? null);
    const effectiveRankingUpdatedAt = isCarriedOverTop1
      ? (prev?.ranking_updated_at ?? null)
      : (rec.rankingUpdatedAt ?? null);

    const prevRank = prev ? prev.current_rank : null;
    const prevScore = prev ? prev.high_score : null;

    let rankDiff: number | null = null;
    let statusChange = 'OUT';

    if (effectiveRank !== null) {
      sessionRankedInCount++;
      rankSum += effectiveRank;
      if (!prev || prevRank === null) {
        statusChange = 'NEW_IN';
      } else if (effectiveRank < prevRank) {
        statusChange = 'UP';
        rankDiff = prevRank - effectiveRank; // +値 = 順位上昇
      } else if (effectiveRank > prevRank) {
        statusChange = 'DOWN';
        rankDiff = prevRank - effectiveRank; // -値 = 順位下降
      } else {
        statusChange = 'KEEP';
        rankDiff = 0;
      }
    } else if (prev && prevRank !== null) {
      statusChange = 'DROPPED_OUT';
    } else {
      statusChange = rec.highScore > 0 ? 'OUT' : 'UNPLAYED';
    }

    const bestEverRank =
      effectiveRank !== null
        ? prev?.best_ever_rank !== null && prev?.best_ever_rank !== undefined
          ? Math.min(prev.best_ever_rank, effectiveRank)
          : effectiveRank
        : (prev?.best_ever_rank ?? null);

    const chartMeta = chartMetaMap.get(`${rec.idx}:${rec.difficulty}`);
    const diffItem: DiffItem = {
      chartId,
      idx: rec.idx,
      title: rec.title,
      difficulty: rec.difficulty,
      levelLabel: rec.levelLabel,
      constValue: chartMeta?.constValue ?? null,
      imageId: rec.imageId ?? chartMeta?.imageId ?? null,
      prevRank,
      currentRank: effectiveRank,
      rankDiff,
      prevScore,
      currentScore: rec.highScore,
      scoreDiff: prevScore !== null ? rec.highScore - prevScore : null,
      statusChange,
    };

    if (prevMap.size > 0) {
      if (statusChange === 'NEW_IN') diffs.newIn.push(diffItem);
      else if (statusChange === 'UP') diffs.rankUp.push(diffItem);
      else if (statusChange === 'DOWN') diffs.rankDown.push(diffItem);
      else if (statusChange === 'DROPPED_OUT') diffs.droppedOut.push(diffItem);

      if (prevScore !== null && rec.highScore > prevScore) {
        diffs.pbUpdated.push(diffItem);
      }
    } else if (statusChange === 'NEW_IN') {
      diffs.newIn.push(diffItem);
    }

    const isOutInt = effectiveIsOutOfRank ? 1 : 0;

    recordInserts.push(
      c.env.DB.prepare(
        `INSERT INTO ranking_records (
           session_id, username, chart_id, rank, is_out_of_rank, high_score,
           clear_lamp, combo_lamp, my_ajc_count, achieved_at,
           top1_score, border_100_rank, border_100_score, top100_ajc_count,
           rank_diff_from_prev, status_change, ranking_updated_at, recorded_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(
        sessionId,
        authUser,
        chartId,
        effectiveRank,
        isOutInt,
        rec.highScore,
        rec.clearLamp || 'NONE',
        rec.comboLamp || 'NONE',
        effectiveMyAjcCount,
        effectiveAchievedAt,
        effectiveTop1Score,
        effectiveBorder100Rank,
        effectiveBorder100Score,
        effectiveTop100AjcCount,
        rankDiff,
        statusChange,
        effectiveRankingUpdatedAt,
        nowIso
      )
    );

    latestUpserts.push(
      c.env.DB.prepare(
        `INSERT INTO user_latest_records (
           username, chart_id, last_session_id, current_rank, prev_rank, best_ever_rank,
           rank_diff, status_change, is_out_of_rank, high_score, prev_high_score,
           clear_lamp, combo_lamp, my_ajc_count, achieved_at,
           top1_score, border_100_rank, border_100_score, top100_ajc_count,
           ranking_updated_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(username, chart_id) DO UPDATE SET
           last_session_id = excluded.last_session_id,
           current_rank = excluded.current_rank,
           prev_rank = excluded.prev_rank,
           best_ever_rank = excluded.best_ever_rank,
           rank_diff = excluded.rank_diff,
           status_change = excluded.status_change,
           is_out_of_rank = excluded.is_out_of_rank,
           high_score = excluded.high_score,
           prev_high_score = excluded.prev_high_score,
           clear_lamp = excluded.clear_lamp,
           combo_lamp = excluded.combo_lamp,
           my_ajc_count = excluded.my_ajc_count,
           achieved_at = excluded.achieved_at,
           top1_score = excluded.top1_score,
           border_100_rank = excluded.border_100_rank,
           border_100_score = excluded.border_100_score,
           top100_ajc_count = excluded.top100_ajc_count,
           ranking_updated_at = excluded.ranking_updated_at,
           updated_at = excluded.updated_at`
      ).bind(
        authUser,
        chartId,
        sessionId,
        effectiveRank,
        prevRank,
        bestEverRank,
        rankDiff,
        statusChange,
        isOutInt,
        rec.highScore,
        prevScore,
        rec.clearLamp || 'NONE',
        rec.comboLamp || 'NONE',
        effectiveMyAjcCount,
        effectiveAchievedAt,
        effectiveTop1Score,
        effectiveBorder100Rank,
        effectiveBorder100Score,
        effectiveTop100AjcCount,
        effectiveRankingUpdatedAt,
        nowIso
      )
    );
  }

  const sessionAvgRank =
    sessionRankedInCount > 0 ? Math.round((rankSum / sessionRankedInCount) * 100) / 100 : null;
  const rankUpCount = diffs.newIn.length + diffs.rankUp.length;
  const rankDownCount = diffs.rankDown.length + diffs.droppedOut.length;

  // トークンを使用済みにマーク + セッション親レコード作成 + プレイヤープロフィール更新
  await c.env.DB.batch([
    c.env.DB.prepare('UPDATE staging_imports SET is_used = 1 WHERE import_token = ?').bind(
      staging.import_token
    ),
    c.env.DB.prepare(
      `INSERT INTO import_sessions (
         id, username, target_scope, fetched_chart_count, ranked_in_count,
         ranked_in_diff, rank_up_count, rank_down_count, avg_rank, is_partial, executed_at
       ) VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?)`
    ).bind(
      sessionId,
      authUser,
      payload.targetLevels.join(','),
      fetchedChartCount,
      sessionRankedInCount,
      rankUpCount,
      rankDownCount,
      sessionAvgRank,
      payload.isPartial ? 1 : 0,
      nowIso
    ),
    c.env.DB.prepare(
      `UPDATE users
       SET chuni_player_name = ?,
           chuni_player_hash = ?,
           chuni_rating = COALESCE(?, chuni_rating),
           chuni_overpower = COALESCE(?, chuni_overpower),
           chuni_honor_text = COALESCE(?, chuni_honor_text)
       WHERE username = ?`
    ).bind(
      payload.player.playerName,
      incomingPlayerHash,
      payload.player.rating ?? null,
      payload.player.overpower ?? null,
      payload.player.honorText ?? null,
      authUser
    ),
  ]);

  await runChunkedBatch(c.env.DB, recordInserts);
  await runChunkedBatch(c.env.DB, latestUpserts);

  // 全体キャッシュ集計を更新し、今回の前回比ランクイン総数差分もセッションに記録
  await recalculateUserCachedStats(c.env.DB, authUser);

  const updatedUser = await c.env.DB.prepare(
    `SELECT display_name, chuni_player_name, chuni_rating, chuni_honor_text,
            ranked_in_total, top1_total, top10_total, avg_rank
     FROM users WHERE username = ?`
  )
    .bind(authUser)
    .first<{
      display_name: string;
      chuni_player_name: string | null;
      chuni_rating: number | null;
      chuni_honor_text: string | null;
      ranked_in_total: number;
      top1_total: number;
      top10_total: number;
      avg_rank: number | null;
    }>();

  const totalRankedDiff = (updatedUser?.ranked_in_total ?? 0) - (userRow.ranked_in_total ?? 0);
  await c.env.DB.prepare(
    'UPDATE import_sessions SET ranked_in_count = ?, ranked_in_diff = ?, avg_rank = ? WHERE id = ?'
  )
    .bind(
      updatedUser?.ranked_in_total ?? sessionRankedInCount,
      prevMap.size > 0 ? totalRankedDiff : updatedUser?.ranked_in_total ?? sessionRankedInCount,
      updatedUser?.avg_rank ?? sessionAvgRank,
      sessionId
    )
    .run();

  return c.json({
    success: true,
    sessionId,
    executedAt: nowIso,
    isFirstImport: prevMap.size === 0,
    targetLevels: payload.targetLevels,
    player: {
      username: authUser,
      displayName: updatedUser?.display_name ?? authUser,
      chuniPlayerName: updatedUser?.chuni_player_name ?? payload.player.playerName,
      chuniRating: updatedUser?.chuni_rating ?? payload.player.rating ?? null,
      chuniHonorText: updatedUser?.chuni_honor_text ?? payload.player.honorText ?? null,
    },
    summary: {
      fetchedChartCount,
      skippedTop1Count,
      rankedInTotal: updatedUser?.ranked_in_total ?? sessionRankedInCount,
      rankedInDiff: prevMap.size > 0 ? totalRankedDiff : 0,
      top1Total: updatedUser?.top1_total ?? 0,
      top10Total: updatedUser?.top10_total ?? 0,
      avgRank: updatedUser?.avg_rank ?? sessionAvgRank,
      newInCount: diffs.newIn.length,
      rankUpCount: diffs.rankUp.length,
      rankDownCount: diffs.rankDown.length,
      droppedOutCount: diffs.droppedOut.length,
      pbUpdatedCount: diffs.pbUpdated.length,
    },
    diffs,
  });
});
