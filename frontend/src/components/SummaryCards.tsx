import type { UserDashboardResponse } from '../lib/types';

export function SummaryCards({ summary }: { summary: UserDashboardResponse['summary'] }) {
  const rankRate =
    summary.totalCharts > 0
      ? ((summary.rankedInCount / summary.totalCharts) * 100).toFixed(1)
      : '0.0';

  return (
    <section aria-label="ランキング集計サマリー" className="space-y-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-2xl border border-sky-500/30 bg-gradient-to-br from-sky-500/15 to-slate-900 p-4">
          <div className="text-xs font-bold uppercase tracking-wider text-sky-300">
            TOP 100 ランクイン総数
          </div>
          <div className="mt-1 flex items-baseline gap-1.5">
            <span className="text-3xl font-black text-white">{summary.rankedInCount}</span>
            <span className="text-sm font-semibold text-slate-400">/ {summary.totalCharts} 譜面</span>
          </div>
          <div className="mt-1 text-xs text-sky-200/80">対象全体の {rankRate}%</div>
        </div>

        <div className="rounded-2xl border border-amber-500/30 bg-gradient-to-br from-amber-500/10 to-slate-900 p-4">
          <div className="text-xs font-bold uppercase tracking-wider text-amber-300">
            1位 / TOP 10
          </div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="text-3xl font-black text-amber-300">{summary.top1Count}</span>
            <span className="text-xs text-slate-400">1位</span>
            <span className="text-slate-600">/</span>
            <span className="text-2xl font-bold text-white">{summary.top10Count}</span>
            <span className="text-xs text-slate-400">TOP10</span>
          </div>
          <div className="mt-1 text-xs text-slate-400">
            TOP30: {summary.top30Count} ・ TOP50: {summary.top50Count}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-900/90 p-4">
          <div className="text-xs font-bold uppercase tracking-wider text-slate-400">
            ランクイン平均順位
          </div>
          <div className="mt-1 text-3xl font-black text-white">
            {summary.avgRank !== null ? `${summary.avgRank.toFixed(1)}位` : '--'}
          </div>
          <div className="mt-1 text-xs text-slate-400">
            最高順位: {summary.bestRank !== null ? `${summary.bestRank}位` : '--'}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-900/90 p-4">
          <div className="text-xs font-bold uppercase tracking-wider text-slate-400">
            プレイ済み対象譜面
          </div>
          <div className="mt-1 flex items-baseline gap-1.5">
            <span className="text-3xl font-black text-white">{summary.playedCharts}</span>
            <span className="text-sm text-slate-400">/ {summary.totalCharts}</span>
          </div>
          <div className="mt-1 text-xs text-slate-400">
            圏外プレイ済: {Math.max(0, summary.playedCharts - summary.rankedInCount)} 譜面
          </div>
        </div>
      </div>

      {/* レベル別内訳 */}
      {summary.levels.length > 0 && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {summary.levels.map((lv) => {
            const pct =
              lv.totalCharts > 0 ? Math.round((lv.rankedInCount / lv.totalCharts) * 100) : 0;
            const accent =
              lv.levelLabel === '16'
                ? 'border-fuchsia-500/35 from-fuchsia-500/15'
                : lv.levelLabel === '15+'
                  ? 'border-violet-500/35 from-violet-500/15'
                  : 'border-indigo-500/35 from-indigo-500/15';
            const barColor =
              lv.levelLabel === '16'
                ? 'bg-fuchsia-400'
                : lv.levelLabel === '15+'
                  ? 'bg-violet-400'
                  : 'bg-sky-400';

            return (
              <div
                key={lv.levelLabel}
                className={`rounded-2xl border bg-gradient-to-br to-slate-900/95 p-4 ${accent}`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-sm font-black text-white">LEVEL {lv.levelLabel}</span>
                  <span className="text-xs font-semibold text-slate-300">
                    平均 {lv.avgRank !== null ? `${lv.avgRank.toFixed(1)}位` : '--'}
                  </span>
                </div>
                <div className="mt-2 flex items-baseline justify-between">
                  <div>
                    <span className="text-2xl font-black text-white">{lv.rankedInCount}</span>
                    <span className="ml-1 text-xs text-slate-400">/ {lv.totalCharts} 譜面</span>
                  </div>
                  <span className="text-xs font-bold text-slate-300">
                    1位:{lv.top1Count} / TOP10:{lv.top10Count}
                  </span>
                </div>
                <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-slate-800">
                  <div
                    className={`h-full rounded-full transition-all ${barColor}`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
