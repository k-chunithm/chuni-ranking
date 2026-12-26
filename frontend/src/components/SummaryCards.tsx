import type { UserDashboardResponse } from '../lib/types';

const RAINBOW_BAR_STYLE = {
  background:
    'linear-gradient(90deg, #f472b6 0%, #fb923c 20%, #facc15 42%, #4ade80 64%, #38bdf8 84%, #c084fc 100%)',
};

const PLATINUM_BAR_STYLE = {
  background:
    'linear-gradient(90deg, #cbd5e1 0%, #ffffff 45%, #fef3c7 75%, #94a3b8 100%)',
};

export function SummaryCards({ summary }: { summary: UserDashboardResponse['summary'] }) {
  const rankRate =
    summary.totalCharts > 0
      ? ((summary.rankedInCount / summary.totalCharts) * 100).toFixed(1)
      : '0.0';

  return (
    <section aria-label="ランキング集計サマリー" className="space-y-3 sm:space-y-4">
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 sm:gap-3">
        <div className="min-w-0 rounded-2xl border border-sky-500/30 bg-gradient-to-br from-sky-500/15 to-slate-900 p-3.5 sm:p-4">
          <div className="truncate text-[11px] font-bold uppercase tracking-wider text-sky-300 sm:text-xs">
            TOP 100 ランクイン総数
          </div>
          <div className="mt-1 flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
            <span className="text-2xl font-black text-white sm:text-3xl">
              {summary.rankedInCount}
            </span>
            <span className="whitespace-nowrap text-xs font-semibold text-slate-400 sm:text-sm">
              / {summary.totalCharts} 譜面
            </span>
          </div>
          <div className="mt-1 text-[11px] text-sky-200/80 sm:text-xs">
            対象全体の {rankRate}%
          </div>
        </div>

        <div className="min-w-0 rounded-2xl border border-amber-500/30 bg-gradient-to-br from-amber-500/10 to-slate-900 p-3.5 sm:p-4">
          <div className="truncate text-[11px] font-bold uppercase tracking-wider text-amber-300 sm:text-xs">
            1位 / TOP 10
          </div>
          <div className="mt-1 flex flex-wrap items-baseline gap-x-1 gap-y-0.5 sm:gap-x-1.5">
            <span className="whitespace-nowrap">
              <span className="text-2xl font-black text-amber-300 sm:text-3xl">
                {summary.top1Count}
              </span>
              <span className="ml-0.5 text-[11px] text-slate-400 sm:text-xs">1位</span>
            </span>
            <span className="text-slate-600">/</span>
            <span className="whitespace-nowrap">
              <span className="text-xl font-bold text-white sm:text-2xl">
                {summary.top10Count}
              </span>
              <span className="ml-0.5 text-[11px] text-slate-400 sm:text-xs">TOP10</span>
            </span>
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-slate-400 sm:text-xs">
            <span className="whitespace-nowrap">TOP30: {summary.top30Count}</span>
            <span className="hidden sm:inline">・</span>
            <span className="whitespace-nowrap">TOP50: {summary.top50Count}</span>
          </div>
        </div>

        <div className="min-w-0 rounded-2xl border border-slate-800 bg-slate-900/90 p-3.5 sm:p-4">
          <div
            title="圏外・未プレイ譜面を101位として全対象譜面で算出した平均順位"
            className="truncate text-[11px] font-bold uppercase tracking-wider text-slate-400 sm:text-xs"
          >
            全体平均順位 <span className="text-[10px] font-normal text-slate-500">(圏外101位)</span>
          </div>
          <div className="mt-1 text-2xl font-black text-white sm:text-3xl">
            {summary.avgRank !== null ? `${summary.avgRank.toFixed(2)}位` : '--'}
          </div>
          <div className="mt-1 truncate text-[11px] text-slate-400 sm:text-xs">
            ランクイン内平均:{' '}
            {summary.rankedInAvgRank !== null && summary.rankedInAvgRank !== undefined
              ? `${summary.rankedInAvgRank.toFixed(2)}位`
              : '--'}
          </div>
        </div>

        <div className="min-w-0 rounded-2xl border border-slate-800 bg-slate-900/90 p-3.5 sm:p-4">
          <div className="truncate text-[11px] font-bold uppercase tracking-wider text-slate-400 sm:text-xs">
            プレイ済み対象譜面
          </div>
          <div className="mt-1 flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
            <span className="text-2xl font-black text-white sm:text-3xl">
              {summary.playedCharts}
            </span>
            <span className="whitespace-nowrap text-xs text-slate-400 sm:text-sm">
              / {summary.totalCharts}
            </span>
          </div>
          <div className="mt-1 text-[11px] text-slate-400 sm:text-xs">
            圏外プレイ済: {Math.max(0, summary.playedCharts - summary.rankedInCount)} 譜面
          </div>
        </div>
      </div>

      {/* レベル別内訳（ゲージバー: 1位=虹色 / TOP10=プラチナ色 / 11〜100位=各Lvデフォルト色） */}
      {summary.levels.length > 0 && (
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3 sm:gap-3">
          {summary.levels.map((lv) => {
            const total = lv.totalCharts;
            const top1Count = Math.min(lv.top1Count, total);
            const top2To10Count = Math.max(0, Math.min(lv.top10Count, total) - top1Count);
            const top11To100Count = Math.max(
              0,
              Math.min(lv.rankedInCount, total) - top1Count - top2To10Count
            );

            const top1Pct = total > 0 ? (top1Count / total) * 100 : 0;
            const platinumPct = total > 0 ? (top2To10Count / total) * 100 : 0;
            const defaultPct = total > 0 ? (top11To100Count / total) * 100 : 0;

            const accent =
              lv.levelLabel === '16'
                ? 'border-fuchsia-500/35 from-fuchsia-500/15'
                : lv.levelLabel === '15+'
                  ? 'border-violet-500/35 from-violet-500/15'
                  : 'border-indigo-500/35 from-indigo-500/15';
            const defaultBarColor =
              lv.levelLabel === '16'
                ? 'bg-fuchsia-400'
                : lv.levelLabel === '15+'
                  ? 'bg-violet-400'
                  : 'bg-sky-400';

            return (
              <div
                key={lv.levelLabel}
                className={`rounded-2xl border bg-gradient-to-br to-slate-900/95 p-3.5 sm:p-4 ${accent}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-black text-white">LEVEL {lv.levelLabel}</span>
                  <span
                    title="全体平均（圏外101位換算） / カッコ内はランクイン曲のみの平均"
                    className="truncate text-xs font-semibold text-slate-300"
                  >
                    平均 {lv.avgRank !== null ? `${lv.avgRank.toFixed(1)}位` : '--'}
                    {lv.rankedInAvgRank !== null &&
                    lv.rankedInAvgRank !== undefined &&
                    lv.rankedInCount < lv.totalCharts ? (
                      <span className="ml-1 text-[11px] font-normal text-slate-400">
                        (内{lv.rankedInAvgRank.toFixed(1)}位)
                      </span>
                    ) : null}
                  </span>
                </div>
                <div className="mt-2 flex items-baseline justify-between gap-2">
                  <div className="whitespace-nowrap">
                    <span className="text-2xl font-black text-white">{lv.rankedInCount}</span>
                    <span className="ml-1 text-xs text-slate-400">/ {lv.totalCharts} 譜面</span>
                  </div>
                  <span className="whitespace-nowrap text-xs font-bold text-slate-300">
                    1位:{lv.top1Count} / TOP10:{lv.top10Count}
                  </span>
                </div>
                <div
                  title={`1位: ${top1Count}譜面 / 2〜10位: ${top2To10Count}譜面 / 11〜100位: ${top11To100Count}譜面`}
                  className="mt-2.5 flex h-2.5 w-full overflow-hidden rounded-full bg-slate-800"
                >
                  {top1Count > 0 && (
                    <div
                      className="h-full min-w-[3px] transition-all"
                      style={{ width: `${top1Pct}%`, ...RAINBOW_BAR_STYLE }}
                    />
                  )}
                  {top2To10Count > 0 && (
                    <div
                      className="h-full min-w-[3px] transition-all"
                      style={{ width: `${platinumPct}%`, ...PLATINUM_BAR_STYLE }}
                    />
                  )}
                  {top11To100Count > 0 && (
                    <div
                      className={`h-full min-w-[3px] transition-all ${defaultBarColor}`}
                      style={{ width: `${defaultPct}%` }}
                    />
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
