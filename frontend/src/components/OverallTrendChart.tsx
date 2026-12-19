import { useMemo, useState } from 'react';
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { LevelLabel, UserDashboardResponse } from '../lib/types';

type TrendScope = 'ALL' | LevelLabel;

function formatShortDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(
    d.getMinutes()
  ).padStart(2, '0')}`;
}

export function OverallTrendChart({
  trend,
  summary,
}: {
  trend: UserDashboardResponse['trend'];
  summary?: UserDashboardResponse['summary'];
}) {
  const [selectedScope, setSelectedScope] = useState<TrendScope>('ALL');

  const data = useMemo(() => {
    if (selectedScope === 'ALL') {
      return trend.map((t) => ({
        label: formatShortDate(t.executedAt),
        rankedInCount: t.rankedInCount,
        avgRank: t.avgRank,
      }));
    }

    return trend
      .filter((t) => {
        if (t.byLevel && selectedScope in t.byLevel) {
          return t.byLevel[selectedScope] !== null && t.byLevel[selectedScope] !== undefined;
        }
        // 旧APIレスポンス互換フォールバック
        return t.targetScope
          .split(',')
          .map((s) => s.trim())
          .includes(selectedScope);
      })
      .map((t) => {
        const lvStat = t.byLevel?.[selectedScope];
        return {
          label: formatShortDate(t.executedAt),
          rankedInCount: lvStat ? lvStat.rankedInCount : 0,
          avgRank: lvStat ? lvStat.avgRank : null,
        };
      });
  }, [trend, selectedScope]);

  const scopeMeta = useMemo(() => {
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
  }, [selectedScope, summary]);

  if (trend.length === 0) {
    return null;
  }

  const tabOptions: Array<{ value: TrendScope; label: string; activeClass: string }> = [
    { value: 'ALL', label: '全体', activeClass: 'bg-sky-500 text-slate-950' },
    { value: '16', label: 'Lv.16', activeClass: 'bg-fuchsia-500 text-slate-950' },
    { value: '15+', label: 'Lv.15+', activeClass: 'bg-violet-500 text-white' },
    { value: '15', label: 'Lv.15', activeClass: 'bg-indigo-500 text-white' },
  ];

  return (
    <section
      aria-label="ランクイン数・平均順位推移"
      className="rounded-2xl border border-slate-800 bg-slate-900/90 p-5"
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-white">{scopeMeta.title}</h2>
          <p className="mt-0.5 text-xs text-slate-400">
            全 {data.length} 回の記録
            {scopeMeta.totalCharts !== null ? `（対象 ${scopeMeta.totalCharts} 譜面）` : ''}
            {data.length === 1 ? ' ・ 次回更新時から推移ラインが描画されます' : ''}
          </p>
        </div>

        <div
          role="tablist"
          aria-label="推移グラフの対象レベル切替"
          className="flex flex-wrap items-center gap-1.5 rounded-xl border border-slate-800 bg-slate-950/80 p-1"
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
                className={`rounded-lg px-3 py-1.5 text-xs font-black transition ${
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

      {data.length === 0 ? (
        <div className="flex h-60 items-center justify-center rounded-xl border border-slate-800/80 bg-slate-950/40 text-xs text-slate-400">
          このレベルのブックマークレット取得履歴はまだありません。
        </div>
      ) : (
        <div className="h-60 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={data} margin={{ top: 8, right: 16, left: 0, bottom: 4 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
              <XAxis dataKey="label" stroke="#94a3b8" fontSize={11} />
              <YAxis
                yAxisId="count"
                stroke={scopeMeta.lineColor}
                fontSize={11}
                allowDecimals={false}
                domain={
                  scopeMeta.totalCharts !== null && scopeMeta.totalCharts > 0
                    ? [0, scopeMeta.totalCharts]
                    : [0, 'auto']
                }
                width={40}
              />
              <YAxis
                yAxisId="rank"
                orientation="right"
                reversed
                domain={[1, 100]}
                stroke="#fbbf24"
                fontSize={11}
                width={40}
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
                name="平均順位 (右軸・上が高順位)"
                stroke="#fbbf24"
                strokeWidth={2}
                strokeDasharray="4 2"
                connectNulls
                dot={{ r: 3.5 }}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}
    </section>
  );
}
