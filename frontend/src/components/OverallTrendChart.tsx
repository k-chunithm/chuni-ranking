import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CartesianGrid,
  LabelList,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { FolderHeart } from 'lucide-react';
import type { LevelLabel, UserChartList, UserDashboardResponse } from '../lib/types';

type TrendScope = 'ALL' | LevelLabel | `list:${string}`;
type ViewMode = 'auto' | 'recent5' | 'all_zoom' | 'full_scale';
type AvgMetricMode = 'overall101' | 'rankedOnly';

interface TrendPoint {
  label: string;
  rankedInCount: number;
  avgRank: number | null;
  overallAvgRank: number | null;
  rankedInAvgRank: number | null;
  targetScope: string;
  recordedCharts?: number;
}

function formatShortDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(
    d.getMinutes()
  ).padStart(2, '0')}`;
}

function isFullThreeLevelScope(targetScope: string): boolean {
  const parts = new Set(
    targetScope
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
  );
  return parts.has('15') && parts.has('15+') && parts.has('16');
}

/**
 * 自動フォーカス範囲の決定:
 * 1. 「全体」表示時、全Lvを取り込む前に一部Lvのみで試運転した初回履歴（例: Lv.15+のみ37譜面→全Lv 209譜面）が
 *    先頭にある場合、それを含めると縦軸幅が数十位広がり直近の0.2位単位の上昇が潰れるため、全譜面揃った以降の区間へ自動フォーカスする。
 * 2. さらに履歴が蓄積し初期の順位と直近の順位が大きく離れている場合も、直近の推移（小数点単位の上昇）が見やすい区間へ自動調整する。
 */
function selectAutoFocusedPoints(points: TrendPoint[], scope: TrendScope): {
  sliced: TrendPoint[];
  trimmedCount: number;
} {
  if (points.length <= 2) {
    return { sliced: points, trimmedCount: 0 };
  }

  let startIdx = 0;

  // 1. 全体タブやカスタムリストで先頭に「一部Lvのみ取り込み（現在の収録数の60%未満）」の初期データがある場合は除外
  if (scope === 'ALL') {
    const latestCount = points[points.length - 1].rankedInCount;
    if (latestCount > 0) {
      let idx = 0;
      while (
        idx < points.length - 2 &&
        !isFullThreeLevelScope(points[idx].targetScope) &&
        points[idx].rankedInCount < latestCount * 0.6
      ) {
        idx++;
      }
      startIdx = idx;
    }
  } else if (scope.startsWith('list:')) {
    const latestRecorded = points[points.length - 1].recordedCharts ?? 0;
    if (latestRecorded > 0) {
      let idx = 0;
      while (
        idx < points.length - 2 &&
        (points[idx].recordedCharts ?? latestRecorded) < latestRecorded * 0.6
      ) {
        idx++;
      }
      startIdx = idx;
    }
  }

  // 2. 直近3回を基準に過去方向へ遡り、直近の変動幅に対して急激な段差（4倍超かつ2.5位超の乖離）がある古い履歴の手前でズーム区間を区切る
  const candidate = points.slice(startIdx);
  if (candidate.length >= 4) {
    const tail3Ranks = candidate
      .slice(-3)
      .map((p) => p.avgRank)
      .filter((v): v is number => v !== null && Number.isFinite(v));

    if (tail3Ranks.length >= 2) {
      let curMin = Math.min(...tail3Ranks);
      let curMax = Math.max(...tail3Ranks);
      const baseSpread = Math.max(0.2, curMax - curMin);
      let cutOffset = 0;

      for (let i = candidate.length - 4; i >= 0; i--) {
        const r = candidate[i].avgRank;
        if (r === null || !Number.isFinite(r)) continue;
        const nextMin = Math.min(curMin, r);
        const nextMax = Math.max(curMax, r);
        const nextSpread = nextMax - nextMin;
        const curSpread = curMax - curMin;

        if (nextSpread > baseSpread * 4 && nextSpread - curSpread > 2.5) {
          cutOffset = i + 1;
          break;
        }
        curMin = nextMin;
        curMax = nextMax;
      }

      startIdx += cutOffset;
    }
  }

  return {
    sliced: points.slice(startIdx),
    trimmedCount: startIdx,
  };
}

/**
 * 平均順位（右Y軸・上が高順位）の動的目盛り計算
 * 21.18位 → 20.93位 のような 0.1〜0.3位単位の上昇もはっきり視認できるようデータ幅に合わせて目盛りを生成する
 */
function computeRankAxis(values: number[], forceFullScale: boolean): {
  domain: [number, number];
  ticks: number[];
  decimals: number;
} {
  if (forceFullScale || values.length === 0) {
    return {
      domain: [1, 101],
      ticks: [1, 25, 50, 75, 101],
      decimals: 0,
    };
  }

  const rawMin = Math.min(...values);
  const rawMax = Math.max(...values);
  const rawSpan = Math.max(0, rawMax - rawMin);

  const niceSteps = [0.05, 0.1, 0.2, 0.25, 0.5, 1, 2, 5, 10, 20, 25];
  const minTargetSpan = Math.max(rawSpan * 1.4, 0.4);
  const step = niceSteps.find((s) => s * 6 >= minTargetSpan) ?? 25;

  const pad = Math.max(rawSpan * 0.2, step * 0.85);
  let axisMin = Math.max(
    1,
    Math.floor(Math.round(((rawMin - pad) / step) * 1e6) / 1e6) * step
  );
  let axisMax = Math.min(
    101,
    Math.ceil(Math.round(((rawMax + pad) / step) * 1e6) / 1e6) * step
  );

  if (axisMax - axisMin < step * 3) {
    axisMax = Math.min(101, axisMin + step * 4);
    if (axisMax - axisMin < step * 3) {
      axisMin = Math.max(1, axisMax - step * 4);
    }
  }

  axisMin = Number(axisMin.toFixed(2));
  axisMax = Number(axisMax.toFixed(2));

  const ticks: number[] = [];
  const count = Math.round((axisMax - axisMin) / step);
  for (let i = 0; i <= count; i++) {
    const val = Number((axisMin + i * step).toFixed(2));
    if (val >= axisMin - 1e-6 && val <= axisMax + 1e-6) {
      ticks.push(val);
    }
  }

  const decimals =
    Math.round(step * 100) % 10 !== 0 ? 2 : step < 1 ? 1 : 0;

  return {
    domain: [axisMin, axisMax],
    ticks,
    decimals,
  };
}

/**
 * TOP100ランクイン数（左Y軸・整数）の動的目盛り計算
 */
function computeCountAxis(
  values: number[],
  totalCharts: number | null,
  forceFullScale: boolean
): {
  domain: [number, number];
  ticks?: number[];
} {
  if (forceFullScale) {
    const top = totalCharts !== null && totalCharts > 0 ? totalCharts : Math.max(10, ...values);
    return { domain: [0, top] };
  }

  if (values.length === 0) {
    return { domain: [0, totalCharts ?? 10] };
  }

  const rawMin = Math.min(...values);
  const rawMax = Math.max(...values);
  const rawSpan = Math.max(0, rawMax - rawMin);

  const intSteps = [1, 2, 5, 10, 20, 25, 50, 100];
  const minTargetSpan = Math.max(rawSpan * 1.4, 4);
  const step = intSteps.find((s) => s * 6 >= minTargetSpan) ?? 50;

  const pad = Math.max(Math.ceil(rawSpan * 0.2), step);
  let axisMin = Math.max(0, Math.floor((rawMin - pad) / step) * step);
  let axisMax = Math.ceil((rawMax + pad) / step) * step;

  if (totalCharts !== null && totalCharts > 0) {
    axisMax = Math.min(totalCharts, axisMax);
  }

  if (axisMax - axisMin < step * 3) {
    const desiredMax = axisMin + step * 4;
    axisMax =
      totalCharts !== null && totalCharts > 0
        ? Math.min(totalCharts, desiredMax)
        : desiredMax;
    if (axisMax - axisMin < step * 3) {
      axisMin = Math.max(0, axisMax - step * 4);
    }
  }

  if (axisMax <= axisMin) {
    axisMax = axisMin + 4;
  }

  const ticks: number[] = [];
  for (let v = axisMin; v <= axisMax; v += step) {
    ticks.push(v);
  }
  if (ticks[ticks.length - 1] !== axisMax) {
    ticks.push(axisMax);
  }

  return {
    domain: [axisMin, axisMax],
    ticks,
  };
}

export function OverallTrendChart({
  trend,
  summary,
  customLists,
  activeListId,
}: {
  trend: UserDashboardResponse['trend'];
  summary?: UserDashboardResponse['summary'];
  customLists?: UserChartList[];
  activeListId?: string | null;
}) {
  const [selectedScope, setSelectedScope] = useState<TrendScope>('ALL');
  const [viewMode, setViewMode] = useState<ViewMode>('auto');
  const [avgMetricMode, setAvgMetricMode] = useState<AvgMetricMode>('overall101');
  const prevActiveListIdRef = useRef<string | null | undefined>(activeListId);

  // 下部テーブル側でマイリストが選択・作成・解除された際にグラフ対象も連動させる
  useEffect(() => {
    if (prevActiveListIdRef.current !== activeListId) {
      prevActiveListIdRef.current = activeListId;
      if (activeListId) {
        setSelectedScope(`list:${activeListId}`);
      } else if (selectedScope.startsWith('list:')) {
        setSelectedScope('ALL');
      }
    }
  }, [activeListId, selectedScope]);

  // 表示中だったマイリストが削除された場合は「全体」へ戻す
  useEffect(() => {
    if (selectedScope.startsWith('list:')) {
      const targetId = selectedScope.slice(5);
      const exists = customLists?.some((l) => l.id === targetId);
      if (!exists) {
        setSelectedScope('ALL');
      }
    }
  }, [customLists, selectedScope]);

  const selectedCustomList = useMemo(() => {
    if (!selectedScope.startsWith('list:') || !customLists) return null;
    const targetId = selectedScope.slice(5);
    return customLists.find((l) => l.id === targetId) ?? null;
  }, [selectedScope, customLists]);

  const allScopeData = useMemo<TrendPoint[]>(() => {
    const pickActiveAvg = (
      overallVal: number | null | undefined,
      rankedInVal: number | null | undefined
    ): number | null => {
      if (avgMetricMode === 'rankedOnly') {
        return rankedInVal ?? null;
      }
      return overallVal ?? rankedInVal ?? null;
    };

    if (selectedScope.startsWith('list:')) {
      if (!selectedCustomList?.trend) return [];
      return selectedCustomList.trend.map((pt) => ({
        label: formatShortDate(pt.executedAt),
        rankedInCount: pt.rankedInCount,
        avgRank: pickActiveAvg(pt.avgRank, pt.rankedInAvgRank),
        overallAvgRank: pt.avgRank,
        rankedInAvgRank: pt.rankedInAvgRank ?? null,
        targetScope: 'list',
        recordedCharts: pt.recordedCharts,
      }));
    }

    if (selectedScope === 'ALL') {
      return trend.map((t) => ({
        label: formatShortDate(t.executedAt),
        rankedInCount: t.rankedInCount,
        avgRank: pickActiveAvg(t.avgRank, t.rankedInAvgRank),
        overallAvgRank: t.avgRank,
        rankedInAvgRank: t.rankedInAvgRank ?? null,
        targetScope: t.targetScope,
      }));
    }

    const lvKey = selectedScope as LevelLabel;
    return trend
      .filter((t) => {
        if (t.byLevel && lvKey in t.byLevel) {
          return t.byLevel[lvKey] !== null && t.byLevel[lvKey] !== undefined;
        }
        return t.targetScope
          .split(',')
          .map((s) => s.trim())
          .includes(lvKey);
      })
      .map((t) => {
        const lvStat = t.byLevel?.[lvKey];
        const overallVal = lvStat ? lvStat.avgRank : null;
        const rankedVal = lvStat ? (lvStat.rankedInAvgRank ?? null) : null;
        return {
          label: formatShortDate(t.executedAt),
          rankedInCount: lvStat ? lvStat.rankedInCount : 0,
          avgRank: pickActiveAvg(overallVal, rankedVal),
          overallAvgRank: overallVal,
          rankedInAvgRank: rankedVal,
          targetScope: t.targetScope,
        };
      });
  }, [trend, selectedScope, selectedCustomList, avgMetricMode]);

  const { visibleData, trimmedCount } = useMemo(() => {
    if (viewMode === 'auto') {
      const { sliced, trimmedCount: trimmed } = selectAutoFocusedPoints(
        allScopeData,
        selectedScope
      );
      return { visibleData: sliced, trimmedCount: trimmed };
    }
    if (viewMode === 'recent5') {
      const sliced = allScopeData.slice(-5);
      return {
        visibleData: sliced,
        trimmedCount: Math.max(0, allScopeData.length - sliced.length),
      };
    }
    return { visibleData: allScopeData, trimmedCount: 0 };
  }, [allScopeData, selectedScope, viewMode]);

  const scopeMeta = useMemo(() => {
    if (selectedCustomList) {
      return {
        title: `マイリスト「${selectedCustomList.name}」ランクイン推移`,
        lineColor: '#34d399',
        totalCharts: selectedCustomList.chartIds.length,
      };
    }
    if (selectedScope === 'ALL') {
      return {
        title: '全体ランクイン推移（過去実行履歴）',
        lineColor: '#38bdf8',
        totalCharts: summary?.totalCharts ?? null,
      };
    }
    const lvInfo = summary?.levels.find((l) => l.levelLabel === selectedScope);
    const lineColor =
      selectedScope === '16' ? '#e879f9' : selectedScope === '15+' ? '#a78bfa' : '#38bdf8';
    return {
      title: `LEVEL ${selectedScope} ランクイン推移（過去実行履歴）`,
      lineColor,
      totalCharts: lvInfo?.totalCharts ?? null,
    };
  }, [selectedScope, summary, selectedCustomList]);

  const rankAxis = useMemo(() => {
    const validRanks = visibleData
      .map((d) => d.avgRank)
      .filter((v): v is number => v !== null && Number.isFinite(v));
    return computeRankAxis(validRanks, viewMode === 'full_scale');
  }, [visibleData, viewMode]);

  const countAxis = useMemo(() => {
    const counts = visibleData.map((d) => d.rankedInCount);
    return computeCountAxis(counts, scopeMeta.totalCharts, viewMode === 'full_scale');
  }, [visibleData, scopeMeta.totalCharts, viewMode]);

  const latestRankStats = useMemo(() => {
    const valid = visibleData
      .map((d) => d.avgRank)
      .filter((v): v is number => v !== null && Number.isFinite(v));
    if (valid.length === 0) return null;
    const latest = valid[valid.length - 1];
    const prev = valid.length >= 2 ? valid[valid.length - 2] : null;
    const first = valid[0];
    const latestPoint = visibleData[visibleData.length - 1];
    // 平均順位は数値が小さくなるほど上昇 (+表示)
    const diffFromPrev = prev !== null ? Number((prev - latest).toFixed(2)) : null;
    const diffFromFirst = valid.length >= 2 ? Number((first - latest).toFixed(2)) : null;
    const secondaryLabel =
      avgMetricMode === 'overall101' ? 'ランクイン内平均' : '全体平均(圏外101位)';
    const secondaryVal =
      avgMetricMode === 'overall101'
        ? latestPoint?.rankedInAvgRank ?? null
        : latestPoint?.overallAvgRank ?? null;

    return { latest, prev, diffFromPrev, diffFromFirst, secondaryLabel, secondaryVal };
  }, [visibleData, avgMetricMode]);

  if (trend.length === 0) {
    return null;
  }

  const tabOptions: Array<{ value: TrendScope; label: string; activeClass: string }> = [
    { value: 'ALL', label: '全体', activeClass: 'bg-sky-500 text-slate-950' },
    { value: '16', label: 'Lv.16', activeClass: 'bg-fuchsia-500 text-slate-950' },
    { value: '15+', label: 'Lv.15+', activeClass: 'bg-violet-500 text-white' },
    { value: '15', label: 'Lv.15', activeClass: 'bg-indigo-500 text-white' },
  ];

  const modeOptions: Array<{ value: ViewMode; label: string; show: boolean }> = [
    { value: 'auto', label: '変動ズーム', show: true },
    { value: 'recent5', label: '直近5回', show: allScopeData.length > 5 },
    {
      value: 'all_zoom',
      label: '全期間',
      show: trimmedCount > 0 || viewMode === 'all_zoom' || allScopeData.length > 5,
    },
    { value: 'full_scale', label: '1〜100全体', show: true },
  ];

  const showPointRankLabels = visibleData.length >= 2 && visibleData.length <= 8;

  return (
    <section
      aria-label="ランクイン数・平均順位推移"
      className="rounded-2xl border border-slate-800 bg-slate-900/90 p-4 sm:p-5"
    >
      <div className="mb-3.5 flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h2 className="text-base font-bold text-white">{scopeMeta.title}</h2>
          <p className="text-xs text-slate-400">
            全 {allScopeData.length} 回の記録
            {trimmedCount > 0 ? `（直近 ${visibleData.length} 回にズーム中）` : ''}
            {scopeMeta.totalCharts !== null ? ` ・ 対象 ${scopeMeta.totalCharts} 譜面` : ''}
            {allScopeData.length === 1 ? ' ・ 次回更新時から推移ラインが描画されます' : ''}
          </p>
          {latestRankStats && (
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 pt-0.5 text-xs">
              <span className="text-slate-300">
                {avgMetricMode === 'overall101'
                  ? '全体平均(圏外101位): '
                  : 'ランクイン内平均: '}
                <b className="font-mono text-amber-300">
                  {latestRankStats.latest.toFixed(2)}位
                </b>
              </span>
              {latestRankStats.diffFromPrev !== null && (
                <span
                  className={`rounded-md px-1.5 py-0.5 font-mono text-[11px] font-bold ${
                    latestRankStats.diffFromPrev > 0
                      ? 'bg-emerald-500/15 text-emerald-300'
                      : latestRankStats.diffFromPrev < 0
                        ? 'bg-rose-500/15 text-rose-300'
                        : 'bg-slate-800 text-slate-400'
                  }`}
                >
                  前回比{' '}
                  {latestRankStats.diffFromPrev > 0
                    ? `▲${latestRankStats.diffFromPrev.toFixed(2)}位 UP`
                    : latestRankStats.diffFromPrev < 0
                      ? `▼${Math.abs(latestRankStats.diffFromPrev).toFixed(2)}位`
                      : '±0.00'}
                </span>
              )}
              {latestRankStats.secondaryVal !== null && (
                <span className="text-[11px] text-slate-400">
                  {latestRankStats.secondaryLabel}:{' '}
                  <b className="font-mono text-slate-300">
                    {latestRankStats.secondaryVal.toFixed(2)}位
                  </b>
                </span>
              )}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* 平均順位の算出基準切替（案2: 圏外101位換算 / ランクイン内のみ） */}
          <div
            role="group"
            aria-label="平均順位の算出方式切替"
            className="flex items-center gap-1 rounded-xl border border-slate-800 bg-slate-950/80 p-1"
          >
            <button
              type="button"
              onClick={() => setAvgMetricMode('overall101')}
              className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition ${
                avgMetricMode === 'overall101'
                  ? 'bg-amber-400 text-slate-950'
                  : 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'
              }`}
            >
              圏外101位換算
            </button>
            <button
              type="button"
              onClick={() => setAvgMetricMode('rankedOnly')}
              className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition ${
                avgMetricMode === 'rankedOnly'
                  ? 'bg-amber-400 text-slate-950'
                  : 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'
              }`}
            >
              ランクイン内のみ
            </button>
          </div>
          {/* 目盛り・期間ズーム切替 */}
          <div
            role="group"
            aria-label="グラフ目盛り切替"
            className="flex flex-wrap items-center gap-1 rounded-xl border border-slate-800 bg-slate-950/80 p-1"
          >
            {modeOptions
              .filter((m) => m.show)
              .map((m) => {
                const active = viewMode === m.value;
                return (
                  <button
                    key={m.value}
                    type="button"
                    onClick={() => setViewMode(m.value)}
                    className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition ${
                      active
                        ? 'bg-amber-400/20 text-amber-300 ring-1 ring-amber-400/40'
                        : 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'
                    }`}
                  >
                    {m.label}
                  </button>
                );
              })}
          </div>

          {/* 対象レベル切替 */}
          <div
            role="tablist"
            aria-label="推移グラフの対象レベル・マイリスト切替"
            className="flex flex-wrap items-center gap-1 rounded-xl border border-slate-800 bg-slate-950/80 p-1"
          >
            {tabOptions.map((tab) => {
              const isActive = selectedScope === tab.value;
              return (
                <button
                  key={tab.value}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => setSelectedScope(tab.value)}
                  className={`rounded-lg px-2.5 py-1 text-xs font-black transition sm:px-3 sm:py-1.5 ${
                    isActive
                      ? tab.activeClass
                      : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* 作成済みマイリストの推移切替バー */}
      {customLists && customLists.length > 0 && (
        <div className="mb-3.5 flex flex-wrap items-center gap-1.5 rounded-xl border border-slate-800/80 bg-slate-950/50 px-3 py-2">
          <span className="mr-1 inline-flex items-center gap-1 text-[11px] font-bold text-slate-400">
            <FolderHeart className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
            <span>マイリスト推移:</span>
          </span>
          {customLists.map((list) => {
            const listScope: TrendScope = `list:${list.id}`;
            const isActive = selectedScope === listScope;
            return (
              <button
                key={list.id}
                type="button"
                onClick={() => setSelectedScope(isActive ? 'ALL' : listScope)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-bold transition ${
                  isActive
                    ? 'bg-emerald-400 text-slate-950 shadow-sm shadow-emerald-400/20'
                    : 'border border-slate-700/80 bg-slate-800/90 text-slate-200 hover:border-emerald-500/40 hover:bg-slate-800'
                }`}
              >
                <span className="max-w-[160px] truncate">{list.name}</span>
                <span
                  className={`rounded px-1.5 font-mono text-[10px] ${
                    isActive ? 'bg-black/20' : 'bg-slate-950/60 text-slate-400'
                  }`}
                >
                  {list.chartIds.length}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {visibleData.length === 0 ? (
        <div className="flex h-64 items-center justify-center rounded-xl border border-slate-800/80 bg-slate-950/40 text-xs text-slate-400">
          {selectedCustomList
            ? 'このリストに含まれる譜面の取得履歴がまだありません。'
            : 'このレベルのブックマークレット取得履歴はまだありません。'}
        </div>
      ) : (
        <div className="h-64 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={visibleData} margin={{ top: 20, right: 12, left: 0, bottom: 4 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
              <XAxis dataKey="label" stroke="#94a3b8" fontSize={11} />
              <YAxis
                yAxisId="count"
                stroke={scopeMeta.lineColor}
                fontSize={11}
                allowDecimals={false}
                domain={countAxis.domain}
                ticks={countAxis.ticks}
                width={40}
              />
              <YAxis
                yAxisId="rank"
                orientation="right"
                reversed
                domain={rankAxis.domain}
                ticks={rankAxis.ticks}
                tickFormatter={(v: number) => `${v.toFixed(rankAxis.decimals)}位`}
                stroke="#fbbf24"
                fontSize={11}
                width={52}
              />
              <Tooltip
                contentStyle={{
                  backgroundColor: '#0f172a',
                  borderColor: '#334155',
                  borderRadius: '10px',
                  fontSize: '12px',
                }}
                formatter={(value: unknown, name: string) => {
                  if (name.startsWith('平均順位')) {
                    return [
                      typeof value === 'number' ? `${value.toFixed(2)}位` : '--',
                      name,
                    ];
                  }
                  return [typeof value === 'number' ? `${value} 譜面` : '--', name];
                }}
              />
              <Legend wrapperStyle={{ fontSize: '12px' }} />
              <Line
                yAxisId="count"
                type="monotone"
                dataKey="rankedInCount"
                name="TOP100ランクイン数"
                stroke={scopeMeta.lineColor}
                strokeWidth={2.5}
                dot={{ r: 4 }}
                activeDot={{ r: 5.5 }}
              />
              <Line
                yAxisId="rank"
                type="monotone"
                dataKey="avgRank"
                name={
                  avgMetricMode === 'overall101'
                    ? '全体平均順位 (圏外101位換算・右軸)'
                    : 'ランクイン内平均順位 (右軸)'
                }
                stroke="#fbbf24"
                strokeWidth={2.5}
                strokeDasharray="4 2"
                connectNulls
                dot={{ r: 4, fill: '#fbbf24' }}
                activeDot={{ r: 6 }}
              >
                {showPointRankLabels && (
                  <LabelList
                    dataKey="avgRank"
                    position="top"
                    offset={8}
                    formatter={(val: unknown) =>
                      typeof val === 'number' ? `${val.toFixed(2)}` : ''
                    }
                    style={{
                      fill: '#fde68a',
                      fontSize: '10px',
                      fontWeight: 700,
                      fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                    }}
                  />
                )}
              </Line>
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}
    </section>
  );
}
