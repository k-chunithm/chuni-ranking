import { Context, Hono } from 'hono';
import { z } from 'zod';
import { Env, Variables } from '../types';
import { checkCanViewUser, requireAuthUser } from '../middleware';
import { recalculateUserCachedStats } from './imports';
import { ensureChartConstantsSynced } from './songs';

export const userRoutes = new Hono<{ Bindings: Env; Variables: Variables }>();

/**
 * GET /api/v1/users
 * 登録プレイヤー一覧・検索（非公開ユーザーも含め、非公開の場合は統計・CHUNITHM情報をすべてマスクして返却）
 */
userRoutes.get('/', async (c) => {
  const q = (c.req.query('q') || '').trim().toLowerCase();
  const sort = c.req.query('sort') || 'total';

  // 非公開ユーザーの内部スコアや順位が並び順から推測されないよう、公開ユーザーのみ統計ソートを適用し非公開ユーザーは後ろに並べる
  const pubTotal = 'CASE WHEN is_public = 1 THEN ranked_in_total ELSE 0 END';
  const pubLv16 = 'CASE WHEN is_public = 1 THEN ranked_in_lv16 ELSE 0 END';
  const pubLv15p = 'CASE WHEN is_public = 1 THEN ranked_in_lv15p ELSE 0 END';
  const pubUpdated = "CASE WHEN is_public = 1 THEN COALESCE(last_imported_at, '') ELSE '' END";
  const pubAvgRank =
    'CASE WHEN is_public = 1 THEN (CASE WHEN avg_rank IS NULL THEN 999 ELSE avg_rank END) ELSE 999 END';

  let orderBy = `is_public DESC, ${pubTotal} DESC, ${pubLv16} DESC, ${pubLv15p} DESC, ${pubUpdated} DESC, created_at DESC, username ASC`;
  if (sort === 'lv16') {
    orderBy = `is_public DESC, ${pubLv16} DESC, ${pubTotal} DESC, ${pubUpdated} DESC, created_at DESC, username ASC`;
  } else if (sort === 'lv15p') {
    orderBy = `is_public DESC, ${pubLv15p} DESC, ${pubTotal} DESC, ${pubUpdated} DESC, created_at DESC, username ASC`;
  } else if (sort === 'updated') {
    orderBy = `is_public DESC, ${pubUpdated} DESC, ${pubTotal} DESC, created_at DESC, username ASC`;
  } else if (sort === 'avg_rank') {
    orderBy = `is_public DESC, ${pubAvgRank} ASC, ${pubTotal} DESC, created_at DESC, username ASC`;
  }

  let sql = `
    SELECT username, display_name, is_public,
           chuni_player_name, chuni_rating, chuni_honor_text,
           ranked_in_total, ranked_in_lv16, ranked_in_lv15p, ranked_in_lv15,
           top10_total, top1_total, avg_rank, last_imported_at
    FROM users
  `;
  const binds: string[] = [];

  if (q) {
    const like = `%${q}%`;
    sql += ` WHERE (LOWER(username) LIKE ? OR LOWER(display_name) LIKE ? OR (is_public = 1 AND LOWER(COALESCE(chuni_player_name, '')) LIKE ?))`;
    binds.push(like, like, like);
  }

  sql += ` ORDER BY ${orderBy} LIMIT 100`;

  const stmt = c.env.DB.prepare(sql);
  const res = binds.length > 0 ? await stmt.bind(...binds).all() : await stmt.all();

  return c.json({
    users: (res.results || []).map((r: Record<string, unknown>) => {
      const isPublic = r.is_public === 1;
      if (!isPublic) {
        return {
          username: r.username,
          displayName: r.display_name,
          isPublic: false,
          chuniPlayerName: null,
          chuniRating: null,
          chuniHonorText: null,
          rankedInTotal: null,
          rankedInLv16: null,
          rankedInLv15p: null,
          rankedInLv15: null,
          top10Total: null,
          top1Total: null,
          avgRank: null,
          lastImportedAt: null,
        };
      }

      return {
        username: r.username,
        displayName: r.display_name,
        isPublic: true,
        chuniPlayerName: r.chuni_player_name,
        chuniRating: r.chuni_rating,
        chuniHonorText: r.chuni_honor_text,
        rankedInTotal: r.ranked_in_total,
        rankedInLv16: r.ranked_in_lv16,
        rankedInLv15p: r.ranked_in_lv15p,
        rankedInLv15: r.ranked_in_lv15,
        top10Total: r.top10_total,
        top1Total: r.top1_total,
        avgRank: r.avg_rank,
        lastImportedAt: r.last_imported_at,
      };
    }),
  });
});

/**
 * GET /api/v1/users/:username
 * プレイヤーのプロフィール・サマリー統計・全体推移データを返却（非公開ユーザーは本人以外遮断）
 */
userRoutes.get('/:username', async (c) => {
  const targetUsername = c.req.param('username');
  const authUser = requireAuthUser(c);

  const access = await checkCanViewUser(c.env.DB, targetUsername, authUser, c.env);
  if (!access.ok) {
    return c.json({ error: access.error }, access.status);
  }

  const { user, isOwner } = access;

  // レベル別・順位帯別の集計 (charts と user_latest_records の結合集計)
  const breakdownRes = await c.env.DB.prepare(
    `SELECT
       c.level_label,
       c.level_code,
       COUNT(c.id) AS total_charts,
       COUNT(CASE WHEN r.high_score > 0 THEN 1 END) AS played_charts,
       COUNT(CASE WHEN r.current_rank IS NOT NULL THEN 1 END) AS ranked_in_count,
       COUNT(CASE WHEN r.current_rank = 1 THEN 1 END) AS top1_count,
       COUNT(CASE WHEN r.current_rank IS NOT NULL AND r.current_rank <= 10 THEN 1 END) AS top10_count,
       COUNT(CASE WHEN r.current_rank IS NOT NULL AND r.current_rank <= 30 THEN 1 END) AS top30_count,
       COUNT(CASE WHEN r.current_rank IS NOT NULL AND r.current_rank <= 50 THEN 1 END) AS top50_count,
       MIN(r.current_rank) AS best_rank,
       AVG(CASE WHEN r.current_rank IS NOT NULL THEN r.current_rank END) AS avg_rank
     FROM charts c
     LEFT JOIN user_latest_records r ON r.chart_id = c.id AND r.username = ?
     WHERE c.is_target = 1
     GROUP BY c.level_label, c.level_code
     ORDER BY c.level_code DESC`
  )
    .bind(user.username)
    .all<{
      level_label: string;
      level_code: number;
      total_charts: number;
      played_charts: number;
      ranked_in_count: number;
      top1_count: number;
      top10_count: number;
      top30_count: number;
      top50_count: number;
      best_rank: number | null;
      avg_rank: number | null;
    }>();

  // 全体およびレベル別推移グラフ用のセッション履歴 (直近50回を時系列昇順で取得)
  const trendRes = await c.env.DB.prepare(
    `SELECT id, executed_at, ranked_in_count, ranked_in_diff, rank_up_count, rank_down_count, avg_rank, target_scope
     FROM (
       SELECT id, executed_at, ranked_in_count, ranked_in_diff, rank_up_count, rank_down_count, avg_rank, target_scope
       FROM import_sessions
       WHERE username = ?
       ORDER BY executed_at DESC
       LIMIT 50
     )
     ORDER BY executed_at ASC`
  )
    .bind(user.username)
    .all<{
      id: string;
      executed_at: string;
      ranked_in_count: number;
      ranked_in_diff: number;
      rank_up_count: number;
      rank_down_count: number;
      avg_rank: number | null;
      target_scope: string;
    }>();

  const sessionList = trendRes.results || [];
  const levelStatsBySession = new Map<
    string,
    Record<string, { rankedInCount: number; avgRank: number | null }>
  >();

  if (sessionList.length > 0) {
    const placeholders = sessionList.map(() => '?').join(', ');
    const sessionIds = sessionList.map((s) => s.id);
    const lvTrendRes = await c.env.DB.prepare(
      `SELECT
         rr.session_id,
         c.level_label,
         COUNT(rr.id) AS recorded_charts,
         COUNT(CASE WHEN rr.rank IS NOT NULL THEN 1 END) AS ranked_in_count,
         AVG(CASE WHEN rr.rank IS NOT NULL THEN rr.rank END) AS avg_rank
       FROM ranking_records rr
       JOIN charts c ON c.id = rr.chart_id
       WHERE rr.username = ?
         AND c.is_target = 1
         AND rr.session_id IN (${placeholders})
       GROUP BY rr.session_id, c.level_label`
    )
      .bind(user.username, ...sessionIds)
      .all<{
        session_id: string;
        level_label: string;
        recorded_charts: number;
        ranked_in_count: number;
        avg_rank: number | null;
      }>();

    for (const row of lvTrendRes.results || []) {
      if (row.recorded_charts <= 0) continue;
      const mapForSession = levelStatsBySession.get(row.session_id) || {};
      mapForSession[row.level_label] = {
        rankedInCount: row.ranked_in_count,
        avgRank:
          row.avg_rank !== null && row.avg_rank !== undefined
            ? Math.round(row.avg_rank * 100) / 100
            : null,
      };
      levelStatsBySession.set(row.session_id, mapForSession);
    }
  }

  const levels = (breakdownRes.results || []).map((b) => ({
    levelLabel: b.level_label,
    levelCode: b.level_code,
    totalCharts: b.total_charts,
    playedCharts: b.played_charts,
    rankedInCount: b.ranked_in_count,
    top1Count: b.top1_count,
    top10Count: b.top10_count,
    top30Count: b.top30_count,
    top50Count: b.top50_count,
    bestRank: b.best_rank,
    avgRank: b.avg_rank !== null ? Math.round(b.avg_rank * 100) / 100 : null,
  }));

  const totals = levels.reduce(
    (acc, lv) => {
      acc.totalCharts += lv.totalCharts;
      acc.playedCharts += lv.playedCharts;
      acc.rankedInCount += lv.rankedInCount;
      acc.top1Count += lv.top1Count;
      acc.top10Count += lv.top10Count;
      acc.top30Count += lv.top30Count;
      acc.top50Count += lv.top50Count;
      if (lv.bestRank !== null) {
        acc.bestRank = acc.bestRank === null ? lv.bestRank : Math.min(acc.bestRank, lv.bestRank);
      }
      return acc;
    },
    {
      totalCharts: 0,
      playedCharts: 0,
      rankedInCount: 0,
      top1Count: 0,
      top10Count: 0,
      top30Count: 0,
      top50Count: 0,
      bestRank: null as number | null,
    }
  );

  return c.json({
    profile: {
      username: user.username,
      displayName: user.display_name,
      chuniPlayerName: user.chuni_player_name,
      chuniRating: user.chuni_rating,
      chuniOverpower: user.chuni_overpower,
      chuniHonorText: user.chuni_honor_text,
      isPublic: user.is_public === 1,
      isOwner,
      avgRank: user.avg_rank,
      lastImportedAt: user.last_imported_at,
      createdAt: user.created_at,
    },
    summary: {
      ...totals,
      avgRank: user.avg_rank,
      levels,
    },
    trend: sessionList.map((t) => {
      const scopes = t.target_scope
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const recordedByLv = levelStatsBySession.get(t.id) || {};
      const byLevel: Record<
        string,
        { rankedInCount: number; avgRank: number | null } | null
      > = {};
      for (const lv of ['16', '15+', '15']) {
        if (recordedByLv[lv]) {
          byLevel[lv] = recordedByLv[lv];
        } else if (scopes.includes(lv)) {
          byLevel[lv] = { rankedInCount: 0, avgRank: null };
        } else {
          byLevel[lv] = null;
        }
      }

      return {
        sessionId: t.id,
        executedAt: t.executed_at,
        rankedInCount: t.ranked_in_count,
        rankedInDiff: t.ranked_in_diff,
        rankUpCount: t.rank_up_count,
        rankDownCount: t.rank_down_count,
        avgRank: t.avg_rank,
        targetScope: t.target_scope,
        byLevel,
      };
    }),
  });
});

/**
 * GET /api/v1/users/:username/records
 * 全対象譜面の最新ランキング一覧（非公開ユーザーは本人以外遮断）
 */
userRoutes.get('/:username/records', async (c) => {
  const targetUsername = c.req.param('username');
  const authUser = requireAuthUser(c);

  const access = await checkCanViewUser(c.env.DB, targetUsername, authUser, c.env);
  if (!access.ok) {
    return c.json({ error: access.error }, access.status);
  }

  // 定数未設定の譜面がある場合（または定期更新タイミング）は ChuniSupport API から自動同期する
  await ensureChartConstantsSynced(c.env);

  const rows = await c.env.DB.prepare(
    `SELECT
       c.id AS chart_id,
       c.song_idx,
       s.title,
       s.artist,
       s.genre,
       s.image_id,
       c.difficulty,
       c.diff_num,
       c.level_code,
       c.level_label,
       c.const_value,
       r.current_rank,
       r.prev_rank,
       r.best_ever_rank,
       r.rank_diff,
       r.status_change,
       COALESCE(r.is_out_of_rank, 0) AS is_out_of_rank,
       COALESCE(r.high_score, 0) AS high_score,
       r.prev_high_score,
       COALESCE(r.clear_lamp, 'NONE') AS clear_lamp,
       COALESCE(r.combo_lamp, 'NONE') AS combo_lamp,
       r.my_ajc_count,
       r.achieved_at,
       r.top1_score,
       r.border_100_rank,
       r.border_100_score,
       r.top100_ajc_count,
       r.ranking_updated_at,
       r.updated_at
     FROM charts c
     JOIN songs s ON s.idx = c.song_idx
     LEFT JOIN user_latest_records r ON r.chart_id = c.id AND r.username = ?
     WHERE c.is_target = 1 AND s.is_deleted = 0
     ORDER BY
       CASE WHEN r.current_rank IS NULL THEN 999 ELSE r.current_rank END ASC,
       c.level_code DESC,
       COALESCE(c.const_value, 0) DESC,
       COALESCE(r.high_score, 0) DESC,
       s.title ASC`
  )
    .bind(access.user.username)
    .all();

  return c.json({
    records: (rows.results || []).map((r: Record<string, unknown>) => {
      const highScore = Number(r.high_score || 0);
      const border100Score =
        r.border_100_score !== null && r.border_100_score !== undefined
          ? Number(r.border_100_score)
          : null;
      const pointsToBorder =
        r.current_rank === null && highScore > 0 && border100Score !== null
          ? Math.max(0, border100Score - highScore)
          : null;

      return {
        chartId: r.chart_id,
        songIdx: r.song_idx,
        title: r.title,
        artist: r.artist,
        genre: r.genre,
        imageId: r.image_id,
        difficulty: r.difficulty,
        diffNum: r.diff_num,
        levelCode: r.level_code,
        levelLabel: r.level_label,
        constValue: r.const_value,
        currentRank: r.current_rank,
        prevRank: r.prev_rank,
        bestEverRank: r.best_ever_rank,
        rankDiff: r.rank_diff,
        statusChange: r.status_change || (highScore > 0 ? 'OUT' : 'UNPLAYED'),
        isOutOfRank: r.is_out_of_rank === 1,
        highScore,
        prevHighScore: r.prev_high_score,
        clearLamp: r.clear_lamp,
        comboLamp: r.combo_lamp,
        myAjcCount: r.my_ajc_count,
        achievedAt: r.achieved_at,
        top1Score: r.top1_score,
        border100Rank: r.border_100_rank,
        border100Score,
        pointsToBorder,
        top100AjcCount: r.top100_ajc_count,
        rankingUpdatedAt: r.ranking_updated_at,
        updatedAt: r.updated_at,
      };
    }),
  });
});

/**
 * GET /api/v1/users/:username/charts/:chartId/history
 * 特定1譜面の順位・スコア・100枠目ボーダーの時系列推移
 */
userRoutes.get('/:username/charts/:chartId/history', async (c) => {
  const targetUsername = c.req.param('username');
  const chartId = Number(c.req.param('chartId'));
  const authUser = requireAuthUser(c);

  if (!Number.isInteger(chartId) || chartId <= 0) {
    return c.json({ error: '譜面IDが不正です' }, 400);
  }

  const access = await checkCanViewUser(c.env.DB, targetUsername, authUser, c.env);
  if (!access.ok) {
    return c.json({ error: access.error }, access.status);
  }

  const chartInfo = await c.env.DB.prepare(
    `SELECT c.id AS chart_id, c.song_idx, c.difficulty, c.level_label, c.const_value,
            s.title, s.artist, s.genre, s.image_id
     FROM charts c
     JOIN songs s ON s.idx = c.song_idx
     WHERE c.id = ?`
  )
    .bind(chartId)
    .first<Record<string, unknown>>();

  if (!chartInfo) {
    return c.json({ error: '指定された譜面が見つかりません' }, 404);
  }

  const historyRes = await c.env.DB.prepare(
    `SELECT
       rr.session_id,
       rr.rank,
       rr.is_out_of_rank,
       rr.high_score,
       rr.clear_lamp,
       rr.combo_lamp,
       rr.my_ajc_count,
       rr.achieved_at,
       rr.border_100_rank,
       rr.border_100_score,
       rr.top100_ajc_count,
       rr.rank_diff_from_prev,
       rr.status_change,
       rr.ranking_updated_at,
       rr.recorded_at
     FROM ranking_records rr
     WHERE rr.username = ? AND rr.chart_id = ?
     ORDER BY rr.recorded_at ASC`
  )
    .bind(access.user.username, chartId)
    .all();

  return c.json({
    chart: {
      chartId: chartInfo.chart_id,
      songIdx: chartInfo.song_idx,
      title: chartInfo.title,
      artist: chartInfo.artist,
      genre: chartInfo.genre,
      imageId: chartInfo.image_id,
      difficulty: chartInfo.difficulty,
      levelLabel: chartInfo.level_label,
      constValue: chartInfo.const_value,
    },
    history: (historyRes.results || []).map((h: Record<string, unknown>) => ({
      sessionId: h.session_id,
      rank: h.rank,
      isOutOfRank: h.is_out_of_rank === 1,
      highScore: h.high_score,
      clearLamp: h.clear_lamp,
      comboLamp: h.combo_lamp,
      myAjcCount: h.my_ajc_count,
      achievedAt: h.achieved_at,
      border100Rank: h.border_100_rank,
      border100Score: h.border_100_score,
      top100AjcCount: h.top100_ajc_count,
      rankDiffFromPrev: h.rank_diff_from_prev,
      statusChange: h.status_change,
      rankingUpdatedAt: h.ranking_updated_at,
      recordedAt: h.recorded_at,
    })),
  });
});

/**
 * GET /api/v1/users/:username/sessions
 * ブックマークレット実行履歴一覧
 */
userRoutes.get('/:username/sessions', async (c) => {
  const targetUsername = c.req.param('username');
  const authUser = requireAuthUser(c);

  const access = await checkCanViewUser(c.env.DB, targetUsername, authUser, c.env);
  if (!access.ok) {
    return c.json({ error: access.error }, access.status);
  }

  const res = await c.env.DB.prepare(
    `SELECT id, target_scope, fetched_chart_count, ranked_in_count, ranked_in_diff,
            rank_up_count, rank_down_count, avg_rank, is_partial, executed_at
     FROM import_sessions
     WHERE username = ?
     ORDER BY executed_at DESC
     LIMIT 100`
  )
    .bind(access.user.username)
    .all();

  return c.json({
    sessions: (res.results || []).map((s: Record<string, unknown>) => ({
      id: s.id,
      targetScope: s.target_scope,
      fetchedChartCount: s.fetched_chart_count,
      rankedInCount: s.ranked_in_count,
      rankedInDiff: s.ranked_in_diff,
      rankUpCount: s.rank_up_count,
      rankDownCount: s.rank_down_count,
      avgRank: s.avg_rank,
      isPartial: s.is_partial === 1,
      executedAt: s.executed_at,
    })),
  });
});

/**
 * GET /api/v1/users/:username/compare?from=<sessionId>&to=<sessionId>
 * 任意の2つの実行履歴スナップショット間の順位・スコア比較 (HIST-04)
 */
userRoutes.get('/:username/compare', async (c) => {
  const targetUsername = c.req.param('username');
  const fromSessionId = c.req.query('from') || '';
  const toSessionId = c.req.query('to') || '';
  const authUser = requireAuthUser(c);

  if (!fromSessionId || !toSessionId) {
    return c.json({ error: '比較元のセッションID(from)と比較先のセッションID(to)を指定してください' }, 400);
  }

  const access = await checkCanViewUser(c.env.DB, targetUsername, authUser, c.env);
  if (!access.ok) {
    return c.json({ error: access.error }, access.status);
  }

  const [fromRows, toRows] = await Promise.all([
    c.env.DB.prepare(
      'SELECT chart_id, rank, is_out_of_rank, high_score FROM ranking_records WHERE username = ? AND session_id = ?'
    )
      .bind(access.user.username, fromSessionId)
      .all<{ chart_id: number; rank: number | null; is_out_of_rank: number; high_score: number }>(),
    c.env.DB.prepare(
      `SELECT rr.chart_id, rr.rank, rr.is_out_of_rank, rr.high_score,
              c.difficulty, c.level_label, c.level_code, s.title, s.image_id
       FROM ranking_records rr
       JOIN charts c ON c.id = rr.chart_id
       JOIN songs s ON s.idx = c.song_idx
       WHERE rr.username = ? AND rr.session_id = ?`
    )
      .bind(access.user.username, toSessionId)
      .all<{
        chart_id: number;
        rank: number | null;
        is_out_of_rank: number;
        high_score: number;
        difficulty: string;
        level_label: string;
        level_code: number;
        title: string;
        image_id: string | null;
      }>(),
  ]);

  const fromMap = new Map<number, { rank: number | null; high_score: number }>();
  for (const fr of fromRows.results || []) {
    fromMap.set(fr.chart_id, fr);
  }

  const comparisons = [];
  for (const tr of toRows.results || []) {
    const fr = fromMap.get(tr.chart_id);
    const fromRank = fr ? fr.rank : null;
    const toRank = tr.rank;
    const fromScore = fr ? fr.high_score : null;
    const toScore = tr.high_score;

    const rankChanged = fromRank !== toRank;
    const scoreChanged = fromScore !== null && fromScore !== toScore;
    if (!rankChanged && !scoreChanged) continue;

    let changeType = 'KEEP';
    let rankDiff: number | null = null;
    if (fromRank === null && toRank !== null) {
      changeType = 'NEW_IN';
    } else if (fromRank !== null && toRank === null) {
      changeType = 'DROPPED_OUT';
    } else if (fromRank !== null && toRank !== null) {
      rankDiff = fromRank - toRank;
      changeType = rankDiff > 0 ? 'UP' : rankDiff < 0 ? 'DOWN' : 'KEEP';
    }

    comparisons.push({
      chartId: tr.chart_id,
      title: tr.title,
      imageId: tr.image_id,
      difficulty: tr.difficulty,
      levelLabel: tr.level_label,
      levelCode: tr.level_code,
      fromRank,
      toRank,
      rankDiff,
      fromScore,
      toScore,
      scoreDiff: fromScore !== null ? toScore - fromScore : null,
      changeType,
    });
  }

  comparisons.sort((a, b) => Math.abs(b.rankDiff ?? 50) - Math.abs(a.rankDiff ?? 50));

  return c.json({ comparisons });
});

/**
 * DELETE /api/v1/users/:username/sessions/:sessionId
 * 本人のみ不要な実行履歴スナップショットを削除し、最新状態キャッシュを再計算する
 */
userRoutes.delete('/:username/sessions/:sessionId', async (c) => {
  const targetUsername = c.req.param('username').trim().toLowerCase();
  const sessionId = c.req.param('sessionId');
  const authUser = requireAuthUser(c);

  if (!authUser || authUser !== targetUsername) {
    return c.json({ error: '自身の履歴のみ削除できます' }, 403);
  }

  const session = await c.env.DB.prepare(
    'SELECT id FROM import_sessions WHERE id = ? AND username = ?'
  )
    .bind(sessionId, authUser)
    .first();
  if (!session) {
    return c.json({ error: '指定された履歴が見つかりません' }, 404);
  }

  await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM ranking_records WHERE session_id = ? AND username = ?').bind(
      sessionId,
      authUser
    ),
    c.env.DB.prepare('DELETE FROM import_sessions WHERE id = ? AND username = ?').bind(
      sessionId,
      authUser
    ),
    c.env.DB.prepare('DELETE FROM user_latest_records WHERE username = ?').bind(authUser),
  ]);

  // 残存する過去履歴から user_latest_records を正確に再構築する
  const remainingRecords = await c.env.DB.prepare(
    `SELECT session_id, chart_id, rank, is_out_of_rank, high_score, clear_lamp, combo_lamp,
            my_ajc_count, achieved_at, top1_score, border_100_rank, border_100_score,
            top100_ajc_count, rank_diff_from_prev, status_change, ranking_updated_at, recorded_at
     FROM ranking_records
     WHERE username = ?
     ORDER BY recorded_at ASC`
  )
    .bind(authUser)
    .all<{
      session_id: string;
      chart_id: number;
      rank: number | null;
      is_out_of_rank: number;
      high_score: number;
      clear_lamp: string;
      combo_lamp: string;
      my_ajc_count: number | null;
      achieved_at: string | null;
      top1_score: number | null;
      border_100_rank: number | null;
      border_100_score: number | null;
      top100_ajc_count: number | null;
      rank_diff_from_prev: number | null;
      status_change: string | null;
      ranking_updated_at: string | null;
      recorded_at: string;
    }>();

  const rebuildMap = new Map<
    number,
    {
      latest: (typeof remainingRecords.results)[number];
      prevRank: number | null;
      prevHighScore: number | null;
      bestEverRank: number | null;
    }
  >();

  for (const r of remainingRecords.results || []) {
    const cur = rebuildMap.get(r.chart_id);
    const prevRank = cur ? cur.latest.rank : null;
    const prevHighScore = cur ? cur.latest.high_score : null;
    const bestEverRank =
      r.rank !== null
        ? cur?.bestEverRank !== null && cur?.bestEverRank !== undefined
          ? Math.min(cur.bestEverRank, r.rank)
          : r.rank
        : (cur?.bestEverRank ?? null);

    rebuildMap.set(r.chart_id, {
      latest: r,
      prevRank,
      prevHighScore,
      bestEverRank,
    });
  }

  const stmts: D1PreparedStatement[] = [];
  for (const [chartId, state] of rebuildMap.entries()) {
    const r = state.latest;
    const rankDiff =
      r.rank !== null && state.prevRank !== null ? state.prevRank - r.rank : null;
    stmts.push(
      c.env.DB.prepare(
        `INSERT INTO user_latest_records (
           username, chart_id, last_session_id, current_rank, prev_rank, best_ever_rank,
           rank_diff, status_change, is_out_of_rank, high_score, prev_high_score,
           clear_lamp, combo_lamp, my_ajc_count, achieved_at,
           top1_score, border_100_rank, border_100_score, top100_ajc_count,
           ranking_updated_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(
        authUser,
        chartId,
        r.session_id,
        r.rank,
        state.prevRank,
        state.bestEverRank,
        rankDiff,
        r.status_change,
        r.is_out_of_rank,
        r.high_score,
        state.prevHighScore,
        r.clear_lamp,
        r.combo_lamp,
        r.my_ajc_count,
        r.achieved_at,
        r.top1_score,
        r.border_100_rank,
        r.border_100_score,
        r.top100_ajc_count,
        r.ranking_updated_at,
        r.recorded_at
      )
    );
  }

  for (let i = 0; i < stmts.length; i += 60) {
    await c.env.DB.batch(stmts.slice(i, i + 60));
  }

  await recalculateUserCachedStats(c.env.DB, authUser);

  return c.json({ success: true });
});

const ChartListInputSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, 'リスト名を入力してください')
    .max(40, 'リスト名は40文字以内で入力してください'),
  chartIds: z
    .array(z.number().int().positive())
    .max(500, '1つのリストに登録できる譜面数は最大500譜面です'),
});

const MAX_LISTS_PER_USER = 30;

function parseStoredChartIds(rawJson: string): number[] {
  try {
    const parsed = JSON.parse(rawJson);
    if (!Array.isArray(parsed)) return [];
    return Array.from(
      new Set(
        parsed.filter(
          (v): v is number => typeof v === 'number' && Number.isInteger(v) && v > 0
        )
      )
    );
  } catch {
    return [];
  }
}

/**
 * GET /api/v1/users/:username/lists
 * ユーザーが作成したカスタム譜面リスト一覧を取得する
 */
userRoutes.get('/:username/lists', async (c) => {
  const targetUsername = c.req.param('username');
  const authUser = requireAuthUser(c);

  const access = await checkCanViewUser(c.env.DB, targetUsername, authUser, c.env);
  if (!access.ok) {
    return c.json({ error: access.error }, access.status);
  }

  const res = await c.env.DB.prepare(
    `SELECT id, name, chart_ids_json, created_at, updated_at
     FROM user_chart_lists
     WHERE username = ?
     ORDER BY created_at ASC`
  )
    .bind(access.user.username)
    .all<{
      id: string;
      name: string;
      chart_ids_json: string;
      created_at: string;
      updated_at: string;
    }>();

  return c.json({
    lists: (res.results || []).map((row) => ({
      id: row.id,
      name: row.name,
      chartIds: parseStoredChartIds(row.chart_ids_json),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    })),
  });
});

/**
 * POST /api/v1/users/:username/lists
 * 本人のみ新規カスタム譜面リストを作成する
 */
userRoutes.post('/:username/lists', async (c) => {
  const targetUsername = c.req.param('username').trim().toLowerCase();
  const authUser = requireAuthUser(c);

  if (!authUser || authUser !== targetUsername) {
    return c.json({ error: '自身のリストのみ作成できます' }, 403);
  }

  const body = await c.req.json().catch(() => null);
  const parsed = ChartListInputSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message || '入力内容が不正です' }, 400);
  }

  const countRow = await c.env.DB.prepare(
    'SELECT COUNT(*) AS cnt FROM user_chart_lists WHERE username = ?'
  )
    .bind(authUser)
    .first<{ cnt: number }>();

  if ((countRow?.cnt ?? 0) >= MAX_LISTS_PER_USER) {
    return c.json(
      { error: `作成できるリストは最大 ${MAX_LISTS_PER_USER} 件までです` },
      400
    );
  }

  const id = crypto.randomUUID();
  const nowIso = new Date().toISOString();
  const uniqueChartIds = Array.from(new Set(parsed.data.chartIds));

  await c.env.DB.prepare(
    `INSERT INTO user_chart_lists (id, username, name, chart_ids_json, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)`
  )
    .bind(id, authUser, parsed.data.name, JSON.stringify(uniqueChartIds), nowIso, nowIso)
    .run();

  return c.json(
    {
      list: {
        id,
        name: parsed.data.name,
        chartIds: uniqueChartIds,
        createdAt: nowIso,
        updatedAt: nowIso,
      },
    },
    201
  );
});

/**
 * POST / PUT /api/v1/users/:username/lists/:listId
 * 本人のみ既存のカスタム譜面リスト（名前・登録曲）を更新する
 */
const updateChartListHandler = async (
  c: Context<{ Bindings: Env; Variables: Variables }>
) => {
  const targetUsername = (c.req.param('username') || '').trim().toLowerCase();
  const listId = c.req.param('listId') || '';
  const authUser = requireAuthUser(c);

  if (!authUser || authUser !== targetUsername) {
    return c.json({ error: '自身のリストのみ編集できます' }, 403);
  }

  const body = await c.req.json().catch(() => null);
  const parsed = ChartListInputSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message || '入力内容が不正です' }, 400);
  }

  const existing = await c.env.DB.prepare(
    'SELECT id, created_at FROM user_chart_lists WHERE id = ? AND username = ?'
  )
    .bind(listId, authUser)
    .first<{ id: string; created_at: string }>();

  if (!existing) {
    return c.json({ error: '指定されたリストが見つかりません' }, 404);
  }

  const nowIso = new Date().toISOString();
  const uniqueChartIds = Array.from(new Set(parsed.data.chartIds));

  await c.env.DB.prepare(
    `UPDATE user_chart_lists
     SET name = ?, chart_ids_json = ?, updated_at = ?
     WHERE id = ? AND username = ?`
  )
    .bind(parsed.data.name, JSON.stringify(uniqueChartIds), nowIso, listId, authUser)
    .run();

  return c.json({
    list: {
      id: existing.id,
      name: parsed.data.name,
      chartIds: uniqueChartIds,
      createdAt: existing.created_at,
      updatedAt: nowIso,
    },
  });
};

userRoutes.post('/:username/lists/:listId', updateChartListHandler);
userRoutes.put('/:username/lists/:listId', updateChartListHandler);

/**
 * DELETE /api/v1/users/:username/lists/:listId
 * 本人のみカスタム譜面リストを削除する
 */
userRoutes.delete('/:username/lists/:listId', async (c) => {
  const targetUsername = c.req.param('username').trim().toLowerCase();
  const listId = c.req.param('listId');
  const authUser = requireAuthUser(c);

  if (!authUser || authUser !== targetUsername) {
    return c.json({ error: '自身のリストのみ削除できます' }, 403);
  }

  const existing = await c.env.DB.prepare(
    'SELECT id FROM user_chart_lists WHERE id = ? AND username = ?'
  )
    .bind(listId, authUser)
    .first<{ id: string }>();

  if (!existing) {
    return c.json({ error: '指定されたリストが見つかりません' }, 404);
  }

  await c.env.DB.prepare('DELETE FROM user_chart_lists WHERE id = ? AND username = ?')
    .bind(listId, authUser)
    .run();

  return c.json({ success: true });
});
