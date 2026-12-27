import { Context, Hono } from 'hono';
import { z } from 'zod';
import { Env, Variables } from '../types';
import { checkCanViewUser, requireAuthUser } from '../middleware';
import { computeOverallAndRankedInAvg, recalculateUserCachedStats } from './imports';
import { ensureChartConstantsSynced } from './songs';

export const userRoutes = new Hono<{ Bindings: Env; Variables: Variables }>();

/**
 * GET /api/v1/users
 * 登録プレイヤー一覧・検索（非公開ユーザーも含め、非公開の場合は統計・CHUNITHM情報をすべてマスクして返却）
 * 平均順位は「全体平均（圏外=101位換算）」をメインとし、「ランクイン内平均」も併せて返却する（案2）
 */
userRoutes.get('/', async (c) => {
  const q = (c.req.query('q') || '').trim().toLowerCase();
  const sort = c.req.query('sort') || 'total';

  const [totalChartsRow, aggRes] = await Promise.all([
    c.env.DB.prepare(
      `SELECT COUNT(*) AS total_charts
       FROM charts c
       JOIN songs s ON s.idx = c.song_idx
       WHERE c.is_target = 1 AND s.is_deleted = 0`
    ).first<{ total_charts: number }>(),
    c.env.DB.prepare(
      `SELECT
         r.username,
         COUNT(r.chart_id) AS recorded_cnt,
         COUNT(CASE WHEN r.current_rank IS NOT NULL THEN 1 END) AS ranked_cnt,
         COALESCE(SUM(CASE WHEN r.current_rank IS NOT NULL THEN r.current_rank ELSE 0 END), 0) AS rank_sum
       FROM user_latest_records r
       JOIN charts c ON c.id = r.chart_id
       JOIN songs s ON s.idx = c.song_idx
       WHERE c.is_target = 1 AND s.is_deleted = 0
       GROUP BY r.username`
    ).all<{
      username: string;
      recorded_cnt: number;
      ranked_cnt: number;
      rank_sum: number;
    }>(),
  ]);

  const totalTargetCharts = totalChartsRow?.total_charts ?? 0;
  const userAggMap = new Map<
    string,
    { recordedCnt: number; rankedCnt: number; rankSum: number }
  >();
  for (const a of aggRes.results || []) {
    userAggMap.set(a.username, {
      recordedCnt: a.recorded_cnt,
      rankedCnt: a.ranked_cnt,
      rankSum: a.rank_sum,
    });
  }

  let sql = `
    SELECT username, display_name, is_public,
           chuni_player_name, chuni_rating, chuni_honor_text,
           ranked_in_total, ranked_in_lv16, ranked_in_lv15p, ranked_in_lv15,
           top10_total, top1_total, avg_rank, last_imported_at, created_at
    FROM users
  `;
  const binds: string[] = [];

  if (q) {
    const like = `%${q}%`;
    sql += ` WHERE (LOWER(username) LIKE ? OR LOWER(display_name) LIKE ? OR (is_public = 1 AND LOWER(COALESCE(chuni_player_name, '')) LIKE ?))`;
    binds.push(like, like, like);
  }

  const stmt = c.env.DB.prepare(sql);
  const res = binds.length > 0 ? await stmt.bind(...binds).all() : await stmt.all();

  const mapped = (res.results || []).map((r: Record<string, unknown>) => {
    const username = String(r.username);
    const isPublic = r.is_public === 1;
    const createdAt = String(r.created_at || '');
    if (!isPublic) {
      return {
        _createdAt: createdAt,
        item: {
          username,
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
          rankedInAvgRank: null,
          lastImportedAt: null,
        },
      };
    }

    const agg = userAggMap.get(username);
    const rankedInTotal = agg ? agg.rankedCnt : Number(r.ranked_in_total || 0);
    const hasAnyData = Boolean(r.last_imported_at) || (agg?.recordedCnt ?? 0) > 0;
    const computed = computeOverallAndRankedInAvg({
      totalCharts: totalTargetCharts,
      rankedInCount: rankedInTotal,
      rankSum: agg?.rankSum ?? 0,
      hasAnyData,
    });

    return {
      _createdAt: createdAt,
      item: {
        username,
        displayName: r.display_name,
        isPublic: true,
        chuniPlayerName: r.chuni_player_name,
        chuniRating: r.chuni_rating,
        chuniHonorText: r.chuni_honor_text,
        rankedInTotal,
        rankedInLv16: Number(r.ranked_in_lv16 || 0),
        rankedInLv15p: Number(r.ranked_in_lv15p || 0),
        rankedInLv15: Number(r.ranked_in_lv15 || 0),
        top10Total: Number(r.top10_total || 0),
        top1Total: Number(r.top1_total || 0),
        avgRank: computed.avgRank,
        rankedInAvgRank: computed.rankedInAvgRank,
        lastImportedAt: (r.last_imported_at as string | null) ?? null,
      },
    };
  });

  // 非公開ユーザーの内部統計は一切ソート評価に使わず、公開ユーザーの後ろに登録順で配置
  mapped.sort((a, b) => {
    if (a.item.isPublic !== b.item.isPublic) {
      return a.item.isPublic ? -1 : 1;
    }
    if (!a.item.isPublic) {
      if (b._createdAt !== a._createdAt) return b._createdAt.localeCompare(a._createdAt);
      return a.item.username.localeCompare(b.item.username);
    }

    const ua = a.item;
    const ub = b.item;
    const updA = ua.lastImportedAt || '';
    const updB = ub.lastImportedAt || '';

    if (sort === 'lv16') {
      if ((ub.rankedInLv16 ?? 0) !== (ua.rankedInLv16 ?? 0)) {
        return (ub.rankedInLv16 ?? 0) - (ua.rankedInLv16 ?? 0);
      }
      if ((ub.rankedInTotal ?? 0) !== (ua.rankedInTotal ?? 0)) {
        return (ub.rankedInTotal ?? 0) - (ua.rankedInTotal ?? 0);
      }
    } else if (sort === 'lv15p') {
      if ((ub.rankedInLv15p ?? 0) !== (ua.rankedInLv15p ?? 0)) {
        return (ub.rankedInLv15p ?? 0) - (ua.rankedInLv15p ?? 0);
      }
      if ((ub.rankedInTotal ?? 0) !== (ua.rankedInTotal ?? 0)) {
        return (ub.rankedInTotal ?? 0) - (ua.rankedInTotal ?? 0);
      }
    } else if (sort === 'updated') {
      if (updB !== updA) return updB.localeCompare(updA);
      if ((ub.rankedInTotal ?? 0) !== (ua.rankedInTotal ?? 0)) {
        return (ub.rankedInTotal ?? 0) - (ua.rankedInTotal ?? 0);
      }
    } else if (sort === 'avg_rank') {
      const ra = ua.avgRank ?? 999;
      const rb = ub.avgRank ?? 999;
      if (ra !== rb) return ra - rb;
      if ((ub.rankedInTotal ?? 0) !== (ua.rankedInTotal ?? 0)) {
        return (ub.rankedInTotal ?? 0) - (ua.rankedInTotal ?? 0);
      }
    } else {
      if ((ub.rankedInTotal ?? 0) !== (ua.rankedInTotal ?? 0)) {
        return (ub.rankedInTotal ?? 0) - (ua.rankedInTotal ?? 0);
      }
      if ((ub.rankedInLv16 ?? 0) !== (ua.rankedInLv16 ?? 0)) {
        return (ub.rankedInLv16 ?? 0) - (ua.rankedInLv16 ?? 0);
      }
      if ((ub.rankedInLv15p ?? 0) !== (ua.rankedInLv15p ?? 0)) {
        return (ub.rankedInLv15p ?? 0) - (ua.rankedInLv15p ?? 0);
      }
    }

    if (updB !== updA) return updB.localeCompare(updA);
    if (b._createdAt !== a._createdAt) return b._createdAt.localeCompare(a._createdAt);
    return ua.username.localeCompare(ub.username);
  });

  return c.json({
    users: mapped.slice(0, 100).map((m) => m.item),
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
       COUNT(r.chart_id) AS recorded_charts,
       COUNT(CASE WHEN r.high_score > 0 THEN 1 END) AS played_charts,
       COUNT(CASE WHEN r.current_rank IS NOT NULL THEN 1 END) AS ranked_in_count,
       COUNT(CASE WHEN r.current_rank = 1 THEN 1 END) AS top1_count,
       COUNT(CASE WHEN r.current_rank IS NOT NULL AND r.current_rank <= 10 THEN 1 END) AS top10_count,
       COUNT(CASE WHEN r.current_rank IS NOT NULL AND r.current_rank <= 30 THEN 1 END) AS top30_count,
       COUNT(CASE WHEN r.current_rank IS NOT NULL AND r.current_rank <= 50 THEN 1 END) AS top50_count,
       MIN(r.current_rank) AS best_rank,
       COALESCE(SUM(CASE WHEN r.current_rank IS NOT NULL THEN r.current_rank ELSE 0 END), 0) AS rank_sum
     FROM charts c
     JOIN songs s ON s.idx = c.song_idx
     LEFT JOIN user_latest_records r ON r.chart_id = c.id AND r.username = ?
     WHERE c.is_target = 1 AND s.is_deleted = 0
     GROUP BY c.level_label, c.level_code
     ORDER BY c.level_code DESC`
  )
    .bind(user.username)
    .all<{
      level_label: string;
      level_code: number;
      total_charts: number;
      recorded_charts: number;
      played_charts: number;
      ranked_in_count: number;
      top1_count: number;
      top10_count: number;
      top30_count: number;
      top50_count: number;
      best_rank: number | null;
      rank_sum: number;
    }>();

  const userHasImportedData =
    Boolean(user.last_imported_at) ||
    (breakdownRes.results || []).some((b) => b.recorded_charts > 0);

  const levelTotalMap = new Map<string, number>();
  const levels = (breakdownRes.results || []).map((b) => {
    levelTotalMap.set(b.level_label, b.total_charts);
    const lvAvg = computeOverallAndRankedInAvg({
      totalCharts: b.total_charts,
      rankedInCount: b.ranked_in_count,
      rankSum: b.rank_sum,
      hasAnyData: userHasImportedData && (b.recorded_charts > 0 || Boolean(user.last_imported_at)),
    });
    return {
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
      avgRank: lvAvg.avgRank,
      rankedInAvgRank: lvAvg.rankedInAvgRank,
      _rankSum: b.rank_sum,
    };
  });

  const totals = levels.reduce(
    (acc, lv) => {
      acc.totalCharts += lv.totalCharts;
      acc.playedCharts += lv.playedCharts;
      acc.rankedInCount += lv.rankedInCount;
      acc.top1Count += lv.top1Count;
      acc.top10Count += lv.top10Count;
      acc.top30Count += lv.top30Count;
      acc.top50Count += lv.top50Count;
      acc.rankSum += lv._rankSum;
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
      rankSum: 0,
      bestRank: null as number | null,
    }
  );

  const overallAvg = computeOverallAndRankedInAvg({
    totalCharts: totals.totalCharts,
    rankedInCount: totals.rankedInCount,
    rankSum: totals.rankSum,
    hasAnyData: userHasImportedData,
  });

  // 全体およびレベル別推移グラフ用のセッション履歴（時系列リプレイで部分更新引き継ぎ＋圏外101位換算を正確に算出）
  const [allSessionsRes, allRecordsRes] = await Promise.all([
    c.env.DB.prepare(
      `SELECT id, executed_at, ranked_in_count, ranked_in_diff, rank_up_count, rank_down_count, avg_rank, target_scope
       FROM import_sessions
       WHERE username = ?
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
      }>(),
    c.env.DB.prepare(
      `SELECT rr.session_id, rr.chart_id, rr.rank, c.level_label
       FROM ranking_records rr
       JOIN charts c ON c.id = rr.chart_id
       JOIN songs s ON s.idx = c.song_idx
       WHERE rr.username = ? AND c.is_target = 1 AND s.is_deleted = 0`
    )
      .bind(user.username)
      .all<{
        session_id: string;
        chart_id: number;
        rank: number | null;
        level_label: string;
      }>(),
  ]);

  const allSessionList = allSessionsRes.results || [];
  const recordsBySession = new Map<
    string,
    Array<{ chartId: number; rank: number | null; levelLabel: string }>
  >();
  for (const r of allRecordsRes.results || []) {
    let arr = recordsBySession.get(r.session_id);
    if (!arr) {
      arr = [];
      recordsBySession.set(r.session_id, arr);
    }
    arr.push({ chartId: r.chart_id, rank: r.rank, levelLabel: r.level_label });
  }

  const latestByChart = new Map<number, { rank: number | null; levelLabel: string }>();
  const seenLevels = new Set<string>();

  const fullTrend = allSessionList.map((t) => {
    const scopes = t.target_scope
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    for (const sc of scopes) seenLevels.add(sc);

    const updates = recordsBySession.get(t.id) || [];
    for (const u of updates) {
      latestByChart.set(u.chartId, { rank: u.rank, levelLabel: u.levelLabel });
      seenLevels.add(u.levelLabel);
    }

    let allRankedCnt = 0;
    let allRankSum = 0;
    const lvCounts: Record<string, { recorded: number; ranked: number; sum: number }> = {
      '16': { recorded: 0, ranked: 0, sum: 0 },
      '15+': { recorded: 0, ranked: 0, sum: 0 },
      '15': { recorded: 0, ranked: 0, sum: 0 },
    };

    for (const st of latestByChart.values()) {
      const bucket = lvCounts[st.levelLabel];
      if (bucket) bucket.recorded++;
      if (st.rank !== null && st.rank !== undefined) {
        allRankedCnt++;
        allRankSum += st.rank;
        if (bucket) {
          bucket.ranked++;
          bucket.sum += st.rank;
        }
      }
    }

    const sessionAllAvg = computeOverallAndRankedInAvg({
      totalCharts: Math.max(totals.totalCharts, latestByChart.size),
      rankedInCount: allRankedCnt,
      rankSum: allRankSum,
      hasAnyData: latestByChart.size > 0 || scopes.length > 0,
    });

    const byLevel: Record<
      string,
      {
        rankedInCount: number;
        avgRank: number | null;
        rankedInAvgRank: number | null;
      } | null
    > = {};

    for (const lv of ['16', '15+', '15']) {
      const b = lvCounts[lv];
      if (b.recorded > 0 || seenLevels.has(lv)) {
        const lvTotal = Math.max(levelTotalMap.get(lv) ?? 0, b.recorded);
        const lvComputed = computeOverallAndRankedInAvg({
          totalCharts: lvTotal > 0 ? lvTotal : 1,
          rankedInCount: b.ranked,
          rankSum: b.sum,
          hasAnyData: true,
        });
        byLevel[lv] = {
          rankedInCount: b.ranked,
          avgRank: lvComputed.avgRank,
          rankedInAvgRank: lvComputed.rankedInAvgRank,
        };
      } else {
        byLevel[lv] = null;
      }
    }

    return {
      sessionId: t.id,
      executedAt: t.executed_at,
      rankedInCount: latestByChart.size > 0 ? allRankedCnt : t.ranked_in_count,
      rankedInDiff: t.ranked_in_diff,
      rankUpCount: t.rank_up_count,
      rankDownCount: t.rank_down_count,
      avgRank: sessionAllAvg.avgRank,
      rankedInAvgRank: sessionAllAvg.rankedInAvgRank,
      targetScope: t.target_scope,
      byLevel,
    };
  });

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
      avgRank: overallAvg.avgRank,
      rankedInAvgRank: overallAvg.rankedInAvgRank,
      lastImportedAt: user.last_imported_at,
      createdAt: user.created_at,
    },
    summary: {
      totalCharts: totals.totalCharts,
      playedCharts: totals.playedCharts,
      rankedInCount: totals.rankedInCount,
      top1Count: totals.top1Count,
      top10Count: totals.top10Count,
      top30Count: totals.top30Count,
      top50Count: totals.top50Count,
      bestRank: totals.bestRank,
      avgRank: overallAvg.avgRank,
      rankedInAvgRank: overallAvg.rankedInAvgRank,
      levels: levels.map(({ _rankSum, ...rest }) => rest),
    },
    trend: fullTrend.slice(-50),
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

  const [totalRow, sessionsRes, recRes] = await Promise.all([
    c.env.DB.prepare(
      `SELECT COUNT(*) AS total_charts
       FROM charts c
       JOIN songs s ON s.idx = c.song_idx
       WHERE c.is_target = 1 AND s.is_deleted = 0`
    ).first<{ total_charts: number }>(),
    c.env.DB.prepare(
      `SELECT id, target_scope, fetched_chart_count, ranked_in_count, ranked_in_diff,
              rank_up_count, rank_down_count, avg_rank, is_partial, executed_at
       FROM import_sessions
       WHERE username = ?
       ORDER BY executed_at ASC`
    )
      .bind(access.user.username)
      .all<Record<string, unknown>>(),
    c.env.DB.prepare(
      `SELECT rr.session_id, rr.chart_id, rr.rank
       FROM ranking_records rr
       JOIN charts c ON c.id = rr.chart_id
       JOIN songs s ON s.idx = c.song_idx
       WHERE rr.username = ? AND c.is_target = 1 AND s.is_deleted = 0`
    )
      .bind(access.user.username)
      .all<{ session_id: string; chart_id: number; rank: number | null }>(),
  ]);

  const totalCharts = totalRow?.total_charts ?? 0;
  const bySess = new Map<string, Array<{ chartId: number; rank: number | null }>>();
  for (const r of recRes.results || []) {
    let arr = bySess.get(r.session_id);
    if (!arr) {
      arr = [];
      bySess.set(r.session_id, arr);
    }
    arr.push({ chartId: r.chart_id, rank: r.rank });
  }

  const latestMap = new Map<number, number | null>();
  const computedSessions = (sessionsRes.results || []).map((s) => {
    const sid = String(s.id);
    for (const u of bySess.get(sid) || []) {
      latestMap.set(u.chartId, u.rank);
    }
    let rankedCnt = 0;
    let rankSum = 0;
    for (const rk of latestMap.values()) {
      if (rk !== null && rk !== undefined) {
        rankedCnt++;
        rankSum += rk;
      }
    }
    const avgs = computeOverallAndRankedInAvg({
      totalCharts: Math.max(totalCharts, latestMap.size),
      rankedInCount: rankedCnt,
      rankSum,
      hasAnyData: true,
    });
    return {
      id: s.id,
      targetScope: s.target_scope,
      fetchedChartCount: s.fetched_chart_count,
      rankedInCount: latestMap.size > 0 ? rankedCnt : s.ranked_in_count,
      rankedInDiff: s.ranked_in_diff,
      rankUpCount: s.rank_up_count,
      rankDownCount: s.rank_down_count,
      avgRank: avgs.avgRank,
      rankedInAvgRank: avgs.rankedInAvgRank,
      isPartial: s.is_partial === 1,
      executedAt: s.executed_at,
    };
  });

  return c.json({
    sessions: computedSessions.reverse().slice(0, 100),
  });
});

/**
 * GET /api/v1/users/:username/latest-diff?sessionId=<optional>
 * 直近（最新）または指定した実行セッションの「前回からの更新差分」データを再構築して返却する。
 * X共有画像生成 (CommitImportResponse 互換) にもそのまま利用可能。
 */
userRoutes.get('/:username/latest-diff', async (c) => {
  const targetUsername = c.req.param('username');
  const requestedSessionId = (c.req.query('sessionId') || '').trim();
  const authUser = requireAuthUser(c);

  const access = await checkCanViewUser(c.env.DB, targetUsername, authUser, c.env);
  if (!access.ok) {
    return c.json({ error: access.error }, access.status);
  }

  await ensureChartConstantsSynced(c.env);

  const [totalRow, sessionsRes] = await Promise.all([
    c.env.DB.prepare(
      `SELECT COUNT(*) AS total_charts
       FROM charts c
       JOIN songs s ON s.idx = c.song_idx
       WHERE c.is_target = 1 AND s.is_deleted = 0`
    ).first<{ total_charts: number }>(),
    c.env.DB.prepare(
      `SELECT id, target_scope, fetched_chart_count, ranked_in_count, ranked_in_diff,
              rank_up_count, rank_down_count, avg_rank, is_partial, executed_at
       FROM import_sessions
       WHERE username = ?
       ORDER BY executed_at ASC`
    )
      .bind(access.user.username)
      .all<{
        id: string;
        target_scope: string;
        fetched_chart_count: number;
        ranked_in_count: number;
        ranked_in_diff: number;
        rank_up_count: number;
        rank_down_count: number;
        avg_rank: number | null;
        is_partial: number;
        executed_at: string;
      }>(),
  ]);

  const allSessions = sessionsRes.results || [];
  if (allSessions.length === 0) {
    return c.json({
      hasSession: false,
      isLatestSession: true,
      prevExecutedAt: null,
      isPartial: false,
      prevAvgRank: null,
      rankedInAvgRank: null,
      prevRankedInAvgRank: null,
      avgRankDiff: null,
      diff: null,
      sessions: [],
    });
  }

  const targetIdx = requestedSessionId
    ? allSessions.findIndex((s) => s.id === requestedSessionId)
    : allSessions.length - 1;

  if (targetIdx === -1) {
    return c.json({ error: '指定された更新履歴が見つかりません' }, 404);
  }

  const targetSession = allSessions[targetIdx];
  const prevSession = targetIdx > 0 ? allSessions[targetIdx - 1] : null;
  const totalCharts = totalRow?.total_charts ?? 0;

  const recRes = await c.env.DB.prepare(
    `SELECT
       rr.session_id,
       rr.chart_id,
       rr.rank,
       rr.is_out_of_rank,
       rr.high_score,
       rr.status_change,
       c.song_idx,
       c.difficulty,
       c.diff_num,
       c.level_code,
       c.level_label,
       c.const_value,
       s.title,
       s.artist,
       s.image_id
     FROM ranking_records rr
     JOIN charts c ON c.id = rr.chart_id
     JOIN songs s ON s.idx = c.song_idx
     WHERE rr.username = ? AND c.is_target = 1 AND s.is_deleted = 0`
  )
    .bind(access.user.username)
    .all<{
      session_id: string;
      chart_id: number;
      rank: number | null;
      is_out_of_rank: number;
      high_score: number;
      status_change: string | null;
      song_idx: number;
      difficulty: string;
      diff_num: number;
      level_code: number;
      level_label: string;
      const_value: number | null;
      title: string;
      artist: string;
      image_id: string | null;
    }>();

  type RawRecRow = (typeof recRes.results)[number];
  const recordsBySession = new Map<string, RawRecRow[]>();
  for (const r of recRes.results || []) {
    let arr = recordsBySession.get(r.session_id);
    if (!arr) {
      arr = [];
      recordsBySession.set(r.session_id, arr);
    }
    arr.push(r);
  }

  // 全セッションの累積サマリー（ドロップダウン表示用）と、対象セッション直前のスナップショット状態を同時に構築
  const runningState = new Map<number, { rank: number | null; highScore: number }>();
  const prevStateByChart = new Map<number, { rank: number | null; highScore: number }>();

  const sessionSummaries = allSessions.map((sess, idx) => {
    if (idx === targetIdx) {
      for (const [cid, st] of runningState.entries()) {
        prevStateByChart.set(cid, { rank: st.rank, highScore: st.highScore });
      }
    }

    const sRecs = recordsBySession.get(sess.id) || [];
    for (const r of sRecs) {
      runningState.set(r.chart_id, { rank: r.rank, highScore: r.high_score });
    }

    let rCnt = 0;
    for (const st of runningState.values()) {
      if (st.rank !== null && st.rank !== undefined) rCnt++;
    }

    return {
      id: sess.id,
      executedAt: sess.executed_at,
      targetScope: sess.target_scope,
      rankedInCount: runningState.size > 0 ? rCnt : sess.ranked_in_count,
      rankedInDiff: sess.ranked_in_diff,
      rankUpCount: sess.rank_up_count,
      rankDownCount: sess.rank_down_count,
      isPartial: sess.is_partial === 1,
    };
  });

  // 直前までの累積統計を算出
  const isFirstImport = targetIdx === 0 || prevStateByChart.size === 0;
  let prevRankedInTotal = 0;
  let prevRankSum = 0;
  for (const st of prevStateByChart.values()) {
    if (st.rank !== null && st.rank !== undefined) {
      prevRankedInTotal++;
      prevRankSum += st.rank;
    }
  }
  const prevAvgs = isFirstImport
    ? { avgRank: null, rankedInAvgRank: null }
    : computeOverallAndRankedInAvg({
        totalCharts: Math.max(totalCharts, prevStateByChart.size),
        rankedInCount: prevRankedInTotal,
        rankSum: prevRankSum,
        hasAnyData: prevStateByChart.size > 0,
      });

  // 対象セッション適用後の状態と差分リストを構築
  const afterStateByChart = new Map<number, { rank: number | null; highScore: number }>(
    prevStateByChart
  );
  const targetRecs = recordsBySession.get(targetSession.id) || [];

  interface ReconstructedDiffItem {
    chartId: number;
    idx: number;
    title: string;
    artist: string;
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
    newIn: ReconstructedDiffItem[];
    rankUp: ReconstructedDiffItem[];
    rankDown: ReconstructedDiffItem[];
    droppedOut: ReconstructedDiffItem[];
    pbUpdated: ReconstructedDiffItem[];
  } = {
    newIn: [],
    rankUp: [],
    rankDown: [],
    droppedOut: [],
    pbUpdated: [],
  };

  let playedInSessionCount = 0;

  for (const rec of targetRecs) {
    if (rec.high_score > 0) {
      playedInSessionCount++;
    }
    afterStateByChart.set(rec.chart_id, {
      rank: rec.rank,
      highScore: rec.high_score,
    });

    const prev = prevStateByChart.get(rec.chart_id);
    const prevRank = prev ? prev.rank : null;
    const currentRank = rec.rank;
    const prevScore = prev ? prev.highScore : null;
    const currentScore = rec.high_score;

    let rankDiff: number | null = null;
    let statusChange = 'OUT';

    if (currentRank !== null) {
      if (!prev || prevRank === null) {
        statusChange = 'NEW_IN';
      } else if (currentRank < prevRank) {
        statusChange = 'UP';
        rankDiff = prevRank - currentRank;
      } else if (currentRank > prevRank) {
        statusChange = 'DOWN';
        rankDiff = prevRank - currentRank;
      } else {
        statusChange = 'KEEP';
        rankDiff = 0;
      }
    } else if (prev && prevRank !== null) {
      statusChange = 'DROPPED_OUT';
    } else {
      statusChange = currentScore > 0 ? 'OUT' : 'UNPLAYED';
    }

    const item: ReconstructedDiffItem = {
      chartId: rec.chart_id,
      idx: rec.song_idx,
      title: rec.title,
      artist: rec.artist,
      difficulty: rec.difficulty,
      levelLabel: rec.level_label,
      constValue: rec.const_value,
      imageId: rec.image_id,
      prevRank,
      currentRank,
      rankDiff,
      prevScore,
      currentScore,
      scoreDiff: prevScore !== null ? currentScore - prevScore : null,
      statusChange,
    };

    if (!isFirstImport) {
      if (statusChange === 'NEW_IN') diffs.newIn.push(item);
      else if (statusChange === 'UP') diffs.rankUp.push(item);
      else if (statusChange === 'DOWN') diffs.rankDown.push(item);
      else if (statusChange === 'DROPPED_OUT') diffs.droppedOut.push(item);

      if (prevScore !== null && currentScore > prevScore) {
        diffs.pbUpdated.push(item);
      }
    } else if (statusChange === 'NEW_IN') {
      diffs.newIn.push(item);
    }
  }

  // 見やすい順序に整列（高順位・変動幅が大きい順）
  diffs.newIn.sort(
    (a, b) =>
      (a.currentRank ?? 999) - (b.currentRank ?? 999) ||
      (b.constValue ?? 0) - (a.constValue ?? 0) ||
      b.currentScore - a.currentScore
  );
  diffs.rankUp.sort(
    (a, b) =>
      (b.rankDiff ?? 0) - (a.rankDiff ?? 0) ||
      (a.currentRank ?? 999) - (b.currentRank ?? 999)
  );
  diffs.rankDown.sort(
    (a, b) =>
      (a.rankDiff ?? 0) - (b.rankDiff ?? 0) ||
      (a.currentRank ?? 999) - (b.currentRank ?? 999)
  );
  diffs.droppedOut.sort((a, b) => (a.prevRank ?? 999) - (b.prevRank ?? 999));
  diffs.pbUpdated.sort(
    (a, b) =>
      (b.scoreDiff ?? 0) - (a.scoreDiff ?? 0) ||
      (a.currentRank ?? 999) - (b.currentRank ?? 999)
  );

  let afterRankedInTotal = 0;
  let afterTop1Total = 0;
  let afterTop10Total = 0;
  let afterRankSum = 0;
  for (const st of afterStateByChart.values()) {
    if (st.rank !== null && st.rank !== undefined) {
      afterRankedInTotal++;
      afterRankSum += st.rank;
      if (st.rank === 1) afterTop1Total++;
      if (st.rank <= 10) afterTop10Total++;
    }
  }

  const afterAvgs = computeOverallAndRankedInAvg({
    totalCharts: Math.max(totalCharts, afterStateByChart.size),
    rankedInCount: afterRankedInTotal,
    rankSum: afterRankSum,
    hasAnyData: afterStateByChart.size > 0,
  });

  const rankedInDiff = isFirstImport ? 0 : afterRankedInTotal - prevRankedInTotal;
  const skippedTop1Count = Math.max(
    0,
    playedInSessionCount - targetSession.fetched_chart_count
  );
  const avgRankDiff =
    !isFirstImport && prevAvgs.avgRank !== null && afterAvgs.avgRank !== null
      ? Math.round((prevAvgs.avgRank - afterAvgs.avgRank) * 100) / 100
      : null;

  const targetLevels = targetSession.target_scope
    .split(',')
    .map((s) => s.trim())
    .filter((s): s is '15' | '15+' | '16' => s === '15' || s === '15+' || s === '16');

  return c.json({
    hasSession: true,
    isLatestSession: targetIdx === allSessions.length - 1,
    prevExecutedAt: prevSession?.executed_at ?? null,
    isPartial: targetSession.is_partial === 1,
    prevAvgRank: prevAvgs.avgRank,
    rankedInAvgRank: afterAvgs.rankedInAvgRank,
    prevRankedInAvgRank: prevAvgs.rankedInAvgRank,
    avgRankDiff,
    diff: {
      success: true,
      sessionId: targetSession.id,
      executedAt: targetSession.executed_at,
      isFirstImport,
      targetLevels,
      player: {
        username: access.user.username,
        displayName: access.user.display_name,
        chuniPlayerName: access.user.chuni_player_name,
        chuniRating: access.user.chuni_rating,
        chuniHonorText: access.user.chuni_honor_text,
      },
      summary: {
        fetchedChartCount: targetSession.fetched_chart_count,
        skippedTop1Count,
        rankedInTotal: afterRankedInTotal,
        rankedInDiff,
        top1Total: afterTop1Total,
        top10Total: afterTop10Total,
        avgRank: afterAvgs.avgRank,
        newInCount: diffs.newIn.length,
        rankUpCount: diffs.rankUp.length,
        rankDownCount: diffs.rankDown.length,
        droppedOutCount: diffs.droppedOut.length,
        pbUpdatedCount: diffs.pbUpdated.length,
      },
      diffs,
    },
    sessions: [...sessionSummaries].reverse().slice(0, 50),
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
    .min(1, 'リストに入れる曲を1曲以上選択してください')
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

interface RawChartListMeta {
  id: string;
  name: string;
  chartIds: number[];
  createdAt: string;
  updatedAt: string;
}

interface ChartListTrendPoint {
  sessionId: string;
  executedAt: string;
  rankedInCount: number;
  avgRank: number | null;
  rankedInAvgRank: number | null;
  recordedCharts: number;
}

/**
 * 各カスタムリストに含まれる譜面の過去セッション推移（ランクイン数・平均順位）を算出する。
 * 一部レベルのみ更新したセッションでも未取得レベルの前回順位を引き継いで正確に集計する。
 */
async function attachTrendsToChartLists(
  db: D1Database,
  username: string,
  lists: RawChartListMeta[]
): Promise<Array<RawChartListMeta & { trend: ChartListTrendPoint[] }>> {
  if (lists.length === 0) return [];

  const unionChartIds = new Set<number>();
  for (const list of lists) {
    for (const cid of list.chartIds) {
      unionChartIds.add(cid);
    }
  }

  if (unionChartIds.size === 0) {
    return lists.map((l) => ({ ...l, trend: [] }));
  }

  const [sessionsRes, recordsRes] = await Promise.all([
    db
      .prepare(
        `SELECT id, executed_at
         FROM import_sessions
         WHERE username = ?
         ORDER BY executed_at ASC`
      )
      .bind(username)
      .all<{ id: string; executed_at: string }>(),
    db
      .prepare(
        `SELECT session_id, chart_id, rank
         FROM ranking_records
         WHERE username = ?`
      )
      .bind(username)
      .all<{ session_id: string; chart_id: number; rank: number | null }>(),
  ]);

  const allSessions = sessionsRes.results || [];
  if (allSessions.length === 0) {
    return lists.map((l) => ({ ...l, trend: [] }));
  }

  // セッションごとの更新レコードを索引化（対象リストに含まれる譜面のみ保持）
  const recordsBySession = new Map<string, Array<{ chartId: number; rank: number | null }>>();
  for (const r of recordsRes.results || []) {
    if (!unionChartIds.has(r.chart_id)) continue;
    let arr = recordsBySession.get(r.session_id);
    if (!arr) {
      arr = [];
      recordsBySession.set(r.session_id, arr);
    }
    arr.push({ chartId: r.chart_id, rank: r.rank });
  }

  return lists.map((list) => {
    const targetSet = new Set(list.chartIds);
    const latestRankByChart = new Map<number, number | null>();
    const fullTrend: ChartListTrendPoint[] = [];

    for (const sess of allSessions) {
      const sessionUpdates = recordsBySession.get(sess.id);
      if (sessionUpdates) {
        for (const upd of sessionUpdates) {
          if (targetSet.has(upd.chartId)) {
            latestRankByChart.set(upd.chartId, upd.rank);
          }
        }
      }

      // リスト内の譜面がまだ1曲も一度も取り込まれていない初期セッションは除外
      if (latestRankByChart.size === 0) {
        continue;
      }

      let rankedInCount = 0;
      let rankSum = 0;
      for (const rank of latestRankByChart.values()) {
        if (rank !== null && rank !== undefined) {
          rankedInCount++;
          rankSum += rank;
        }
      }

      const computedListAvg = computeOverallAndRankedInAvg({
        totalCharts: list.chartIds.length,
        rankedInCount,
        rankSum,
        hasAnyData: true,
      });

      fullTrend.push({
        sessionId: sess.id,
        executedAt: sess.executed_at,
        rankedInCount,
        avgRank: computedListAvg.avgRank,
        rankedInAvgRank: computedListAvg.rankedInAvgRank,
        recordedCharts: latestRankByChart.size,
      });
    }

    return {
      ...list,
      trend: fullTrend.slice(-50),
    };
  });
}

/**
 * GET /api/v1/users/:username/lists
 * ユーザーが作成したカスタム譜面リスト一覧（および各リストの過去推移データ）を取得する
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

  const rawLists: RawChartListMeta[] = (res.results || []).map((row) => ({
    id: row.id,
    name: row.name,
    chartIds: parseStoredChartIds(row.chart_ids_json),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }));

  const listsWithTrend = await attachTrendsToChartLists(
    c.env.DB,
    access.user.username,
    rawLists
  );

  return c.json({ lists: listsWithTrend });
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

  const [withTrend] = await attachTrendsToChartLists(c.env.DB, authUser, [
    {
      id,
      name: parsed.data.name,
      chartIds: uniqueChartIds,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ]);

  return c.json({ list: withTrend }, 201);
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

  const [withTrend] = await attachTrendsToChartLists(c.env.DB, authUser, [
    {
      id: existing.id,
      name: parsed.data.name,
      chartIds: uniqueChartIds,
      createdAt: existing.created_at,
      updatedAt: nowIso,
    },
  ]);

  return c.json({ list: withTrend });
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
