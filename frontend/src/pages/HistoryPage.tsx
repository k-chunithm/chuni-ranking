import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { ArrowLeft, GitCompare, Sparkles, Trash2 } from 'lucide-react';
import { api, getJacketUrl } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import type { ImportSessionItem, SessionComparisonItem } from '../lib/types';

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

export function HistoryPage() {
  const { user, loading: authLoading } = useAuth();
  const [sessions, setSessions] = useState<ImportSessionItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // 2時点比較ステート
  const [fromId, setFromId] = useState('');
  const [toId, setToId] = useState('');
  const [comparisons, setComparisons] = useState<SessionComparisonItem[] | null>(null);
  const [comparing, setComparing] = useState(false);

  // 削除確認ネイティブ <dialog>
  const deleteDialogRef = useRef<HTMLDialogElement>(null);
  const deleteTitleId = useId();
  const [pendingDeleteSession, setPendingDeleteSession] = useState<ImportSessionItem | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadSessions = useCallback(async (username: string) => {
    setLoading(true);
    try {
      const res = await api.getUserSessions(username);
      setSessions(res.sessions);
      if (res.sessions.length >= 2) {
        setToId(res.sessions[0].id);
        setFromId(res.sessions[1].id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '履歴の取得に失敗しました');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (user) {
      void loadSessions(user.username);
    }
  }, [user, loadSessions]);

  if (authLoading) {
    return <div className="py-16 text-center text-sm text-slate-400">読み込み中...</div>;
  }
  if (!user) {
    return <Navigate to="/login?redirect=/mypage/history" replace />;
  }

  const handleCompare = async () => {
    if (!fromId || !toId || fromId === toId) return;
    setComparing(true);
    setError(null);
    try {
      const res = await api.compareSessions(user.username, fromId, toId);
      setComparisons(res.comparisons);
    } catch (err) {
      setError(err instanceof Error ? err.message : '比較データの取得に失敗しました');
    } finally {
      setComparing(false);
    }
  };

  const openDeleteConfirm = (s: ImportSessionItem) => {
    setPendingDeleteSession(s);
    deleteDialogRef.current?.showModal();
  };

  const confirmDelete = async () => {
    if (!pendingDeleteSession) return;
    setDeleting(true);
    try {
      await api.deleteSession(user.username, pendingDeleteSession.id);
      deleteDialogRef.current?.close();
      setPendingDeleteSession(null);
      setComparisons(null);
      await loadSessions(user.username);
    } catch (err) {
      setError(err instanceof Error ? err.message : '削除に失敗しました');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-8">
      <div>
        <Link
          to="/mypage"
          className="inline-flex items-center gap-1 text-xs font-bold text-sky-400 hover:text-sky-300"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          <span>マイページへ戻る</span>
        </Link>
        <h1 className="mt-1 text-2xl font-black text-white sm:text-3xl">
          ブックマークレット実行履歴 ＆ 2時点間比較
        </h1>
        <p className="mt-1 text-sm text-slate-400">
          過去の実行スナップショットの確認・誤取得データの削除・任意の2時点間の順位変動比較が行えます。
        </p>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-950/50 p-4 text-sm text-rose-200">
          {error}
        </div>
      )}

      {/* 2時点比較ツール */}
      {sessions.length >= 2 && (
        <section className="rounded-2xl border border-slate-800 bg-slate-900/90 p-5 sm:p-6 space-y-4">
          <h2 className="flex items-center gap-2 text-base font-black text-white">
            <GitCompare className="h-5 w-5 text-sky-400" aria-hidden="true" />
            <span>任意の2時点間比較（カスタムDiff）</span>
          </h2>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-12 sm:items-end">
            <div className="sm:col-span-5">
              <label htmlFor="cmp-from" className="mb-1 block text-xs font-bold text-slate-400">
                比較元（過去のスナップショット）
              </label>
              <select
                id="cmp-from"
                value={fromId}
                onChange={(e) => setFromId(e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-xs text-white"
              >
                {sessions.map((s) => (
                  <option key={s.id} value={s.id}>
                    {formatDateTime(s.executedAt)} (TOP100: {s.rankedInCount}曲)
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-5">
              <label htmlFor="cmp-to" className="mb-1 block text-xs font-bold text-slate-400">
                比較先（新しいスナップショット）
              </label>
              <select
                id="cmp-to"
                value={toId}
                onChange={(e) => setToId(e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-xs text-white"
              >
                {sessions.map((s) => (
                  <option key={s.id} value={s.id}>
                    {formatDateTime(s.executedAt)} (TOP100: {s.rankedInCount}曲)
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-2">
              <button
                type="button"
                disabled={comparing || fromId === toId}
                onClick={handleCompare}
                className="w-full rounded-xl bg-sky-500 px-4 py-2.5 text-xs font-black text-slate-950 transition hover:bg-sky-400 disabled:opacity-40"
              >
                {comparing ? '比較中...' : '比較する'}
              </button>
            </div>
          </div>

          {comparisons !== null && (
            <div className="mt-4 border-t border-slate-800 pt-4">
              {comparisons.length === 0 ? (
                <p className="py-4 text-center text-sm text-slate-400">
                  選択した2時点間で順位またはスコアが変動した譜面はありません。
                </p>
              ) : (
                <div className="divide-y divide-slate-800/80">
                  {comparisons.map((item) => (
                    <div
                      key={item.chartId}
                      className="flex items-center justify-between gap-3 py-2.5 text-sm"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <img
                          src={getJacketUrl(item.imageId)}
                          alt=""
                          width={36}
                          height={36}
                          className="h-9 w-9 shrink-0 rounded-lg border border-slate-700 object-cover"
                        />
                        <div className="min-w-0">
                          <div className="truncate font-bold text-white">{item.title}</div>
                          <div className="text-xs text-slate-400">
                            {item.difficulty} / Lv.{item.levelLabel}
                          </div>
                        </div>
                      </div>

                      <div className="shrink-0 text-right">
                        <div className="font-bold text-white">
                          {item.fromRank !== null ? `${item.fromRank}位` : '圏外'} &rarr;{' '}
                          <span className="text-sky-300">
                            {item.toRank !== null ? `${item.toRank}位` : '圏外'}
                          </span>
                          {item.rankDiff !== null && item.rankDiff !== 0 && (
                            <span
                              className={`ml-1.5 text-xs ${
                                item.rankDiff > 0 ? 'text-emerald-400' : 'text-rose-400'
                              }`}
                            >
                              ({item.rankDiff > 0 ? `+${item.rankDiff}` : item.rankDiff})
                            </span>
                          )}
                        </div>
                        <div className="font-mono text-xs text-slate-400">
                          {item.toScore.toLocaleString('ja-JP')}
                          {item.scoreDiff !== null && item.scoreDiff !== 0 && (
                            <span
                              className={`ml-1 ${
                                item.scoreDiff > 0 ? 'text-emerald-400' : 'text-slate-500'
                              }`}
                            >
                              ({item.scoreDiff > 0 ? '+' : ''}
                              {item.scoreDiff.toLocaleString('ja-JP')})
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {/* 実行履歴一覧 */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900/90 p-5 sm:p-6">
        <h2 className="mb-4 text-base font-black text-white">
          過去のブックマークレット実行履歴 ({sessions.length}件)
        </h2>

        {loading ? (
          <div className="py-10 text-center text-sm text-slate-400">履歴を読み込み中...</div>
        ) : sessions.length === 0 ? (
          <div className="py-10 text-center text-sm text-slate-400">
            実行履歴がまだありません。
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-800 text-xs text-slate-400">
                <tr>
                  <th scope="col" className="px-3 py-2.5">実行日時</th>
                  <th scope="col" className="px-3 py-2.5">取得範囲</th>
                  <th scope="col" className="px-3 py-2.5 text-right">取得譜面数</th>
                  <th scope="col" className="px-3 py-2.5 text-right">TOP100総数</th>
                  <th scope="col" className="px-3 py-2.5 text-right">順位変動 (↑/↓)</th>
                  <th scope="col" className="px-3 py-2.5 text-right">全体平均 (内平均)</th>
                  <th scope="col" className="px-3 py-2.5 text-center">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {sessions.map((s) => (
                  <tr key={s.id} className="hover:bg-slate-800/40">
                    <td className="whitespace-nowrap px-3 py-3 font-semibold text-white">
                      {formatDateTime(s.executedAt)}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-xs text-slate-300">
                      Lv.{s.targetScope.split(',').join(' / ')}
                      {s.isPartial && (
                        <span className="ml-1.5 rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] text-amber-300">
                          途中保存
                        </span>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-right font-mono text-slate-300">
                      {s.fetchedChartCount}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-right font-bold text-sky-300">
                      {s.rankedInCount}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-right text-xs">
                      <span className="font-bold text-emerald-400">↑{s.rankUpCount}</span>
                      <span className="mx-1 text-slate-600">/</span>
                      <span className="font-bold text-rose-400">↓{s.rankDownCount}</span>
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-right font-mono text-slate-300">
                      {s.avgRank !== null ? `${s.avgRank.toFixed(2)}位` : '--'}
                      {s.rankedInAvgRank !== null && s.rankedInAvgRank !== undefined && (
                        <span className="ml-1 text-xs text-slate-500">
                          ({s.rankedInAvgRank.toFixed(2)}位)
                        </span>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-center">
                      <div className="inline-flex items-center justify-center gap-1.5">
                        <Link
                          to={`/mypage/diff?sessionId=${encodeURIComponent(s.id)}`}
                          aria-label={`差分・共有（${formatDateTime(s.executedAt)}）`}
                          className="inline-flex items-center gap-1 rounded-lg border border-sky-500/35 bg-sky-500/10 px-2.5 py-1.5 text-xs font-bold text-sky-300 transition hover:bg-sky-500/20 hover:text-sky-200"
                        >
                          <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>差分・共有</span>
                        </Link>
                        <button
                          type="button"
                          onClick={() => openDeleteConfirm(s)}
                          aria-label={`${formatDateTime(s.executedAt)} の履歴を削除`}
                          className="rounded-lg border border-slate-700 bg-slate-800 p-1.5 text-slate-400 transition hover:border-rose-500/50 hover:text-rose-400"
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* 履歴削除確認ダイアログ (Modern Web Guidance: 安全側ボタンに autoFocus) */}
      <dialog
        ref={deleteDialogRef}
        aria-labelledby={deleteTitleId}
        className="m-auto w-full max-w-md rounded-2xl border border-slate-700 bg-slate-900 p-6 text-slate-100 shadow-2xl"
      >
        <h1 id={deleteTitleId} className="text-lg font-black text-white">
          この実行履歴を削除しますか？
        </h1>
        <p className="mt-2 text-sm text-slate-300">
          {pendingDeleteSession && (
            <>
              <b>{formatDateTime(pendingDeleteSession.executedAt)}</b> のスナップショットを削除し、残りの履歴からマイページの最新状態を自動的に再計算します。
            </>
          )}
        </p>
        <div className="mt-6 flex justify-end gap-2.5">
          <form method="dialog">
            <button
              type="submit"
              value="cancel"
              autoFocus
              className="rounded-xl border border-slate-700 bg-slate-800 px-4 py-2.5 text-xs font-bold text-slate-200 hover:bg-slate-700"
            >
              キャンセル
            </button>
          </form>
          <button
            type="button"
            disabled={deleting}
            onClick={confirmDelete}
            className="rounded-xl bg-rose-600 px-4 py-2.5 text-xs font-black text-white hover:bg-rose-500 disabled:opacity-50"
          >
            {deleting ? '削除中...' : '履歴を削除する'}
          </button>
        </div>
      </dialog>
    </div>
  );
}
