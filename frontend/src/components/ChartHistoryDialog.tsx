import { useEffect, useId, useRef, useState } from 'react';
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
import { X } from 'lucide-react';
import { api, getJacketUrl } from '../lib/api';
import type { ChartHistoryResponse, ChartRankingRecord } from '../lib/types';

function formatDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('ja-JP', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatShortDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(
    d.getMinutes()
  ).padStart(2, '0')}`;
}

function computeSingleChartRankAxis(ranks: Array<number | null>): {
  domain: [number, number];
  ticks: number[];
} {
  const valid = ranks.filter((r): r is number => r !== null && Number.isFinite(r));
  if (valid.length === 0) {
    return { domain: [1, 100], ticks: [1, 25, 50, 75, 100] };
  }
  const rawMin = Math.min(...valid);
  const rawMax = Math.max(...valid);
  const rawSpan = Math.max(0, rawMax - rawMin);

  const steps = [1, 2, 5, 10, 20, 25];
  const minTargetSpan = Math.max(rawSpan * 1.4, 4);
  const step = steps.find((s) => s * 6 >= minTargetSpan) ?? 25;

  const pad = Math.max(Math.ceil(rawSpan * 0.2), step);
  let axisMin = Math.max(1, Math.floor((rawMin - pad) / step) * step);
  if (axisMin < 1) axisMin = 1;
  let axisMax = Math.min(100, Math.ceil((rawMax + pad) / step) * step);

  if (axisMax - axisMin < step * 3) {
    axisMax = Math.min(100, axisMin + step * 4);
    if (axisMax - axisMin < step * 3) {
      axisMin = Math.max(1, axisMax - step * 4);
    }
  }

  const ticks: number[] = [];
  for (let v = axisMin; v <= axisMax; v += step) {
    ticks.push(v);
  }
  if (ticks[ticks.length - 1] !== axisMax) {
    ticks.push(axisMax);
  }

  return { domain: [axisMin, axisMax], ticks };
}

export type ChartHistoryTarget = Pick<
  ChartRankingRecord,
  'chartId' | 'imageId' | 'difficulty' | 'levelLabel' | 'constValue' | 'title'
> & {
  artist?: string;
};

export function ChartHistoryDialog({
  username,
  selectedChart,
  onClose,
}: {
  username: string;
  selectedChart: ChartHistoryTarget | null;
  onClose: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  const [data, setData] = useState<ChartHistoryResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Modern Web Guidance: ネイティブ <dialog> の showModal() 制御と closedby 未対応ブラウザ(Safari等)用フォールバック
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (selectedChart) {
      if (!dialog.open) {
        dialog.showModal();
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [selectedChart]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const handleClose = () => {
      dialog.returnValue = '';
      onClose();
    };
    dialog.addEventListener('close', handleClose);

    // Fallback for browsers without native <dialog closedby="any"> support
    let removeClickFallback: (() => void) | undefined;
    if (
      typeof HTMLDialogElement !== 'undefined' &&
      !('closedBy' in HTMLDialogElement.prototype)
    ) {
      const handleBackdropClick = (event: MouseEvent) => {
        if (event.target !== dialog) return;
        const rect = dialog.getBoundingClientRect();
        const isInside =
          rect.top <= event.clientY &&
          event.clientY <= rect.top + rect.height &&
          rect.left <= event.clientX &&
          event.clientX <= rect.left + rect.width;
        if (!isInside) {
          dialog.close();
        }
      };
      dialog.addEventListener('click', handleBackdropClick);
      removeClickFallback = () => dialog.removeEventListener('click', handleBackdropClick);
    }

    return () => {
      dialog.removeEventListener('close', handleClose);
      removeClickFallback?.();
    };
  }, [onClose]);

  useEffect(() => {
    if (!selectedChart) {
      setData(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);

    api
      .getChartHistory(username, selectedChart.chartId)
      .then((res) => {
        if (!cancelled) setData(res);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : '履歴の取得に失敗しました');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [username, selectedChart]);

  const chartPoints =
    data?.history.map((h) => ({
      dateLabel: formatShortDate(h.recordedAt),
      rank: h.rank,
      highScore: h.highScore > 0 ? h.highScore : null,
      border100Score: h.border100Score,
    })) || [];

  const singleRankAxis = computeSingleChartRankAxis(chartPoints.map((p) => p.rank));

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      {...({ closedby: 'any' } as Record<string, unknown>)}
      className="m-auto w-full max-w-3xl rounded-2xl border border-slate-700 bg-slate-900 p-0 text-slate-100 shadow-2xl"
    >
      {selectedChart && (
        <div className="max-h-[88vh] overflow-y-auto p-5 sm:p-6">
          <div className="flex items-start justify-between gap-4 border-b border-slate-800 pb-4">
            <div className="flex items-center gap-3.5">
              <img
                src={getJacketUrl(selectedChart.imageId)}
                alt=""
                width={56}
                height={56}
                className="h-14 w-14 rounded-xl border border-slate-700 object-cover"
              />
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded bg-sky-500/20 px-2 py-0.5 text-xs font-black text-sky-300">
                    {selectedChart.difficulty} / Lv.{selectedChart.levelLabel}
                  </span>
                  {selectedChart.constValue !== null && (
                    <span className="text-xs text-slate-400">
                      譜面定数 {selectedChart.constValue.toFixed(1)}
                    </span>
                  )}
                </div>
                <h1 id={titleId} className="mt-1 text-lg font-black text-white sm:text-xl">
                  {selectedChart.title}
                </h1>
                <p className="text-xs text-slate-400">{selectedChart.artist}</p>
              </div>
            </div>

            <form method="dialog">
              <button
                type="submit"
                value="close"
                aria-label="閉じる"
                className="rounded-lg border border-slate-700 bg-slate-800 p-2 text-slate-300 transition hover:bg-slate-700 hover:text-white"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </form>
          </div>

          {loading ? (
            <div className="py-14 text-center text-sm text-slate-400">推移データを読み込み中...</div>
          ) : error ? (
            <div className="my-6 rounded-xl border border-rose-500/40 bg-rose-950/40 p-4 text-sm text-rose-200">
              {error}
            </div>
          ) : !data || data.history.length === 0 ? (
            <div className="py-12 text-center text-sm text-slate-400">
              この譜面のブックマークレット取得履歴はまだありません。
            </div>
          ) : (
            <div className="mt-5 space-y-6">
              {/* 全国順位推移グラフ (反転Y軸: 1位が最上部・順位幅に合わせて自動ズーム) */}
              <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-4">
                <h2 className="mb-3 text-sm font-bold text-sky-300">
                  全国ランキング順位の推移（上が高順位・変動幅に自動ズーム）
                </h2>
                <div className="h-56 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={chartPoints} margin={{ top: 10, right: 16, left: 0, bottom: 4 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                      <XAxis dataKey="dateLabel" stroke="#94a3b8" fontSize={11} />
                      <YAxis
                        reversed
                        domain={singleRankAxis.domain}
                        ticks={singleRankAxis.ticks}
                        tickFormatter={(v: number) => `${v}位`}
                        stroke="#38bdf8"
                        fontSize={11}
                        allowDecimals={false}
                        width={44}
                      />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#0f172a',
                          borderColor: '#334155',
                          borderRadius: '10px',
                          fontSize: '12px',
                        }}
                        formatter={(val: unknown) => [
                          val !== null && val !== undefined ? `${val}位` : '圏外',
                          '全国順位',
                        ]}
                      />
                      <Line
                        type="monotone"
                        dataKey="rank"
                        name="全国順位"
                        stroke="#38bdf8"
                        strokeWidth={3}
                        connectNulls
                        dot={{ r: 4, fill: '#38bdf8' }}
                      />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {/* スコア & 100位ボーダー推移グラフ */}
              <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-4">
                <h2 className="mb-3 text-sm font-bold text-amber-300">
                  自己ハイスコア ＆ 100枠目ボーダースコアの推移
                </h2>
                <div className="h-52 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={chartPoints} margin={{ top: 8, right: 16, left: 8, bottom: 4 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                      <XAxis dataKey="dateLabel" stroke="#94a3b8" fontSize={11} />
                      <YAxis
                        domain={['auto', 'auto']}
                        stroke="#cbd5e1"
                        fontSize={11}
                        width={68}
                        tickFormatter={(v: number) => v.toLocaleString()}
                      />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#0f172a',
                          borderColor: '#334155',
                          borderRadius: '10px',
                          fontSize: '12px',
                        }}
                        formatter={(val: unknown) => [
                          typeof val === 'number' ? val.toLocaleString('ja-JP') : '--',
                        ]}
                      />
                      <Legend wrapperStyle={{ fontSize: '12px' }} />
                      <Line
                        type="monotone"
                        dataKey="highScore"
                        name="自己ハイスコア"
                        stroke="#34d399"
                        strokeWidth={2.5}
                        connectNulls
                        dot={{ r: 3.5 }}
                      />
                      <Line
                        type="monotone"
                        dataKey="border100Score"
                        name="100枠目ボーダースコア"
                        stroke="#fbbf24"
                        strokeWidth={2}
                        strokeDasharray="4 2"
                        connectNulls
                        dot={{ r: 3 }}
                      />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {/* 履歴ログテーブル */}
              <div className="overflow-x-auto rounded-xl border border-slate-800">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-950 text-slate-400">
                    <tr>
                      <th scope="col" className="px-3 py-2.5">取得日時</th>
                      <th scope="col" className="px-3 py-2.5">全国順位</th>
                      <th scope="col" className="px-3 py-2.5">前回比</th>
                      <th scope="col" className="px-3 py-2.5 text-right">自己スコア</th>
                      <th scope="col" className="px-3 py-2.5 text-right">100枠目ボーダー</th>
                      <th scope="col" className="px-3 py-2.5 text-right">理論値人数</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800 bg-slate-900/60">
                    {[...data.history].reverse().map((h) => (
                      <tr key={h.sessionId}>
                        <td className="whitespace-nowrap px-3 py-2.5 text-slate-300">
                          {formatDateTime(h.recordedAt)}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 font-bold text-white">
                          {h.rank !== null ? `${h.rank}位` : h.isOutOfRank ? '圏外' : '未プレイ'}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5">
                          {h.statusChange === 'NEW_IN' ? (
                            <span className="font-bold text-emerald-300">NEW IN</span>
                          ) : h.statusChange === 'DROPPED_OUT' ? (
                            <span className="font-bold text-rose-300">圏外落ち</span>
                          ) : h.rankDiffFromPrev !== null && h.rankDiffFromPrev > 0 ? (
                            <span className="font-bold text-emerald-400">+{h.rankDiffFromPrev}</span>
                          ) : h.rankDiffFromPrev !== null && h.rankDiffFromPrev < 0 ? (
                            <span className="font-bold text-rose-400">{h.rankDiffFromPrev}</span>
                          ) : (
                            <span className="text-slate-500">--</span>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-right font-mono text-slate-200">
                          {h.highScore > 0 ? h.highScore.toLocaleString('ja-JP') : '--'}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-right font-mono text-slate-400">
                          {h.border100Score !== null
                            ? h.border100Score.toLocaleString('ja-JP')
                            : '--'}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-right font-mono text-slate-400">
                          {h.top100AjcCount !== null ? `${h.top100AjcCount}人` : '--'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}
    </dialog>
  );
}
