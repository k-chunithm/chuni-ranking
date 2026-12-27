import { useCallback, useEffect, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { Bookmark, Globe, History, Lock, RefreshCw, Share2, Sparkles } from 'lucide-react';
import { api } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import type {
  ChartRankingRecord,
  UserChartList,
  UserDashboardResponse,
} from '../lib/types';
import { SummaryCards } from '../components/SummaryCards';
import { OverallTrendChart } from '../components/OverallTrendChart';
import { RankingTable } from '../components/RankingTable';
import { ChartHistoryDialog } from '../components/ChartHistoryDialog';
import { ChartListEditorDialog } from '../components/ChartListEditorDialog';

function formatDateTime(iso: string | null): string {
  if (!iso) return '未取得';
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

export function MyPage() {
  const { user, loading: authLoading } = useAuth();
  const [dashboard, setDashboard] = useState<UserDashboardResponse | null>(null);
  const [records, setRecords] = useState<ChartRankingRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [syncingMaster, setSyncingMaster] = useState(false);
  const [copiedShare, setCopiedShare] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedChart, setSelectedChart] = useState<ChartRankingRecord | null>(null);

  const [chartLists, setChartLists] = useState<UserChartList[]>([]);
  const [selectedListId, setSelectedListId] = useState<string | null>(null);
  const [listEditorOpen, setListEditorOpen] = useState(false);
  const [editingList, setEditingList] = useState<UserChartList | null>(null);

  const loadData = useCallback(async (username: string) => {
    setLoading(true);
    setError(null);
    try {
      const [dashRes, recRes, listsRes] = await Promise.all([
        api.getUserDashboard(username),
        api.getUserRecords(username),
        api.getUserChartLists(username).catch(() => ({ lists: [] as UserChartList[] })),
      ]);
      setDashboard(dashRes);
      setRecords(recRes.records);
      setChartLists(listsRes.lists);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'データの読み込みに失敗しました');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (user) {
      void loadData(user.username);
    }
  }, [user, loadData]);

  if (authLoading) {
    return <div className="py-16 text-center text-sm text-slate-400">読み込み中...</div>;
  }
  if (!user) {
    return <Navigate to="/login?redirect=/mypage" replace />;
  }

  const handleSyncMaster = async () => {
    setSyncingMaster(true);
    try {
      await api.syncOfficialSongs();
      await loadData(user.username);
    } catch (err) {
      setError(err instanceof Error ? err.message : '楽曲マスタの同期に失敗しました');
    } finally {
      setSyncingMaster(false);
    }
  };

  const handleCopyProfileLink = async () => {
    const shareUrl = `${window.location.origin}/users/${encodeURIComponent(user.username)}`;
    await navigator.clipboard.writeText(shareUrl);
    setCopiedShare(true);
    setTimeout(() => setCopiedShare(false), 2000);
  };

  const handleSaveChartList = async (
    input: { name: string; chartIds: number[] },
    listId: string | null
  ) => {
    if (listId) {
      const res = await api.updateUserChartList(user.username, listId, input);
      setChartLists((prev) => prev.map((l) => (l.id === listId ? res.list : l)));
      setSelectedListId(res.list.id);
    } else {
      const res = await api.createUserChartList(user.username, input);
      setChartLists((prev) => [...prev, res.list]);
      setSelectedListId(res.list.id);
    }
  };

  const handleDeleteChartList = async (listId: string) => {
    await api.deleteUserChartList(user.username, listId);
    setChartLists((prev) => prev.filter((l) => l.id !== listId));
    setSelectedListId((prev) => (prev === listId ? null : prev));
  };

  return (
    <div className="space-y-6">
      {/* プロフィールヘッダー */}
      <div className="flex flex-wrap items-start justify-between gap-4 rounded-2xl border border-slate-800 bg-slate-900/90 p-5 sm:p-6">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-black text-white">{user.displayName}</h1>
            <span className="text-sm font-semibold text-slate-400">@{user.username}</span>
            {dashboard?.profile.isPublic ? (
              <span className="inline-flex items-center gap-1 rounded-full border border-sky-500/40 bg-sky-500/15 px-2.5 py-0.5 text-xs font-bold text-sky-300">
                <Globe className="h-3 w-3" aria-hidden="true" /> 公開中
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/40 bg-amber-500/15 px-2.5 py-0.5 text-xs font-bold text-amber-300">
                <Lock className="h-3 w-3" aria-hidden="true" /> 非公開
              </span>
            )}
          </div>

          {dashboard?.profile.chuniPlayerName && (
            <div className="flex flex-wrap items-center gap-3 text-xs text-slate-300">
              <span>
                CHUNITHM名: <b className="text-white">{dashboard.profile.chuniPlayerName}</b>
              </span>
              {dashboard.profile.chuniRating !== null && (
                <span className="font-mono font-bold text-amber-300">
                  RATING {dashboard.profile.chuniRating.toFixed(2)}
                </span>
              )}
              {dashboard.profile.chuniHonorText && (
                <span className="rounded bg-slate-800 px-2 py-0.5 text-slate-300">
                  {dashboard.profile.chuniHonorText}
                </span>
              )}
            </div>
          )}

          <div className="text-xs text-slate-400">
            最終更新: {formatDateTime(dashboard?.profile.lastImportedAt ?? null)}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {dashboard?.profile.isPublic && (
            <button
              type="button"
              onClick={handleCopyProfileLink}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3.5 py-2 text-xs font-bold text-slate-200 transition hover:border-sky-400 hover:text-white"
            >
              <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{copiedShare ? '公開URLをコピー済' : '公開URLをコピー'}</span>
            </button>
          )}
          <Link
            to="/mypage/diff"
            className="inline-flex items-center gap-1.5 rounded-xl border border-sky-500/40 bg-sky-500/10 px-3.5 py-2 text-xs font-bold text-sky-300 transition hover:bg-sky-500/20 hover:text-sky-200"
          >
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            <span>前回の更新差分</span>
          </Link>
          <Link
            to="/mypage/history"
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3.5 py-2 text-xs font-bold text-slate-200 transition hover:bg-slate-700"
          >
            <History className="h-3.5 w-3.5" aria-hidden="true" />
            <span>実行履歴・時点比較</span>
          </Link>
          <Link
            to="/guide"
            className="inline-flex items-center gap-1.5 rounded-xl bg-sky-500 px-4 py-2 text-xs font-black text-slate-950 transition hover:bg-sky-400"
          >
            <Bookmark className="h-3.5 w-3.5" aria-hidden="true" />
            <span>データを更新</span>
          </Link>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-950/50 p-4 text-sm text-rose-200">
          {error}
        </div>
      )}

      {loading ? (
        <div className="py-16 text-center text-sm text-slate-400">
          ランキングデータを読み込み中...
        </div>
      ) : dashboard ? (
        <>
          {dashboard.summary.totalCharts === 0 && (
            <div className="rounded-2xl border border-sky-500/30 bg-sky-950/20 p-6 text-center space-y-3">
              <p className="text-sm font-bold text-sky-200">
                楽曲マスタがまだ登録されていません。公式楽曲データ（Lv.15〜16）を同期するか、ブックマークレットを実行してください。
              </p>
              <div className="flex flex-wrap justify-center gap-3">
                <button
                  type="button"
                  disabled={syncingMaster}
                  onClick={handleSyncMaster}
                  className="inline-flex items-center gap-2 rounded-xl bg-sky-500 px-4 py-2.5 text-xs font-black text-slate-950 hover:bg-sky-400 disabled:opacity-50"
                >
                  <RefreshCw
                    className={`h-4 w-4 ${syncingMaster ? 'animate-spin' : ''}`}
                    aria-hidden="true"
                  />
                  <span>{syncingMaster ? '公式楽曲マスタ同期中...' : '公式楽曲マスタ（Lv.15〜16）を同期'}</span>
                </button>
                <Link
                  to="/guide"
                  className="inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-900 px-4 py-2.5 text-xs font-bold text-white hover:bg-slate-800"
                >
                  <span>ブックマークレット導入手順を見る</span>
                </Link>
              </div>
            </div>
          )}

          {!dashboard.profile.lastImportedAt && dashboard.summary.totalCharts > 0 && (
            <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-5 text-sm text-amber-100">
              まだブックマークレットによるランキングデータ取得が行われていません。
              <Link to="/guide" className="ml-2 font-black text-sky-300 underline">
                使い方ページ
              </Link>
              からブックマークレットを登録し、CHUNITHM-NET 上で実行してください。
            </div>
          )}

          <SummaryCards summary={dashboard.summary} />
          <OverallTrendChart
            trend={dashboard.trend}
            summary={dashboard.summary}
            customLists={chartLists}
            activeListId={selectedListId}
          />
          <RankingTable
            records={records}
            onSelectChart={setSelectedChart}
            customLists={chartLists}
            selectedListId={selectedListId}
            onSelectList={setSelectedListId}
            onCreateList={() => {
              setEditingList(null);
              setListEditorOpen(true);
            }}
            onEditList={(list) => {
              setEditingList(list);
              setListEditorOpen(true);
            }}
          />
        </>
      ) : null}

      <ChartHistoryDialog
        username={user.username}
        selectedChart={selectedChart}
        onClose={() => setSelectedChart(null)}
      />

      <ChartListEditorDialog
        open={listEditorOpen}
        editingList={editingList}
        records={records}
        onSave={handleSaveChartList}
        onDelete={handleDeleteChartList}
        onClose={() => setListEditorOpen(false)}
      />
    </div>
  );
}
