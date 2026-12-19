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
import type { UserDashboardResponse } from '../lib/types';

function formatShortDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(
    d.getMinutes()
  ).padStart(2, '0')}`;
}

export function OverallTrendChart({ trend }: { trend: UserDashboardResponse['trend'] }) {
  if (trend.length < 2) {
    return null;
  }

  const data = trend.map((t) => ({
    label: formatShortDate(t.executedAt),
    rankedInCount: t.rankedInCount,
    avgRank: t.avgRank,
  }));

  return (
    <section
      aria-label="全体のランクイン数・平均順位推移"
      className="rounded-2xl border border-slate-800 bg-slate-900/90 p-5"
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-bold text-white">全体ランクイン推移（過去実行履歴）</h2>
        <span className="text-xs text-slate-400">全 {trend.length} 回の記録</span>
      </div>

      <div className="h-60 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 8, right: 16, left: 0, bottom: 4 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
            <XAxis dataKey="label" stroke="#94a3b8" fontSize={11} />
            <YAxis
              yAxisId="count"
              stroke="#38bdf8"
              fontSize={11}
              allowDecimals={false}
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
            />
            <Legend wrapperStyle={{ fontSize: '12px' }} />
            <Line
              yAxisId="count"
              type="monotone"
              dataKey="rankedInCount"
              name="TOP100ランクイン数"
              stroke="#38bdf8"
              strokeWidth={2.5}
              dot={{ r: 3.5 }}
            />
            <Line
              yAxisId="rank"
              type="monotone"
              dataKey="avgRank"
              name="平均順位 (右軸・上が高順位)"
              stroke="#fbbf24"
              strokeWidth={2}
              strokeDasharray="4 2"
              dot={{ r: 3 }}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </section>
  );
}
