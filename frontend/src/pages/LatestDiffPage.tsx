import { useCallback, useEffect, useId, useMemo, useState } from 'react';
import { Link, Navigate, useParams, useSearchParams } from 'react-router-dom';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Bookmark,
  CalendarClock,
  History,
  LineChart,
  Loader2,
  Lock,
  Share2,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import { api, ApiError, getJacketUrl } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { ImportShareDialog } from '../components/ImportShareDialog';
import {
  ChartHistoryDialog,
  type ChartHistoryTarget,
} from '../components/ChartHistoryDialog';
import type { DiffItem, LatestDiffResponse, LevelLabel } from '../lib/types';

type CategoryFilter = 'ALL' | 'NEW_IN' | 'UP' | 'DOWN' | 'DROPPED_OUT' | 'PB';
type LevelFilter = 'ALL' | LevelLabel;

function formatDateTime(iso: string | null): string {
  if (!iso) return '--';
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

function difficultyBadgeClass(diff: string): string {
  if (diff === 'ULTIMA') {
    return 'border border-rose-500/50 bg-rose-950/80 text-rose-200';
  }
  if (diff === 'MASTER') {
    return 'border border-purple-500/40 bg-purple-950/75 text-purple-200';
  }
  return 'border border-red-500/40 bg-red-950/70 text-red-200';
}

function shortDiffLabel(diff: string): string {
  if (diff === 'ULTIMA') return 'ULT';
  if (diff === 'MASTER') return 'MAS';
  return 'EXP';
}

function DiffListSection({
  title,
  badgeClass,
  items,
  onSelectItem,
}: {
  title: string;
  badgeClass: string;
  items: DiffItem[];
  onSelectItem: (item: DiffItem) => void;
}) {
  if (items.length === 0) return null;

  return (
    <section className="rounded-2xl border border-slate-800 bg-slate-900/90 p-4 sm:p-5">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-sm font-black text-white sm:text-base">
          <span className={`rounded-md px-2 py-0.5 text-xs font-black ${badgeClass}`}>
            {items.length}
          </span>
          <span>{title}</span>
        </h2>
        <span className="text-[11px] text-slate-400">曲を選択すると推移グラフを表示</span>
      </div>

      <div className="divide-y divide-slate-800/80">
        {items.map((item) => (
          <button
            key={`${title}-${item.chartId}`}
            type="button"
            onClick={() => onSelectItem(item)}
            className="group flex w-full items-center justify-between gap-3 rounded-xl px-2 py-2.5 text-left text-sm transition hover:bg-slate-800/60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400"
          >
            <div className="flex min-w-0 items-center gap-3">
              <img
                src={getJacketUrl(item.imageId)}
                alt=""
                width={40}
                height={40}
                className="h-10 w-10 shrink-0 rounded-lg border border-slate-700 object-cover"
              />
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span
                    className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-black leading-none ${difficultyBadgeClass(
                      item.difficulty
                    )}`}
                  >
                    {shortDiffLabel(item.difficulty)}
                  </span>
                  <span className="truncate font-bold text-white group-hover:text-sky-200">
                    {item.title}
                  </span>
                </div>
                <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-400">
                  <span className="font-semibold text-slate-300">
                    Lv.{item.levelLabel}
                    {item.constValue !== null && item.constValue !== undefined
                      ? ` (${item.constValue.toFixed(1)})`
                      : ''}
                  </span>
                  {item.artist && (
                    <span className="hidden truncate text-slate-500 sm:inline">
                      {item.artist}
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-2.5">
              <div className="text-right">
                <div className="font-bold text-white">
                  <span className="text-xs text-slate-400 sm:text-sm">
                    {item.prevRank !== null ? `${item.prevRank}位` : '圏外'}
                  </span>{' '}
                  <span className="text-slate-500" aria-hidden="true">
                    &rarr;
                  </span>{' '}
                  <span
                    className={
                      item.currentRank === 1
                        ? 'font-black text-amber-300'
                        : item.currentRank !== null
                          ? 'font-black text-sky-300'
                          : 'font-bold text-rose-300'
                    }
                  >
                    {item.currentRank !== null ? `${item.currentRank}位` : '圏外'}
                  </span>
                  {item.statusChange === 'NEW_IN' ? (
                    <span className="ml-1.5 rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-black text-emerald-300">
                      NEW IN
                    </span>
                  ) : item.rankDiff !== null && item.rankDiff !== 0 ? (
                    <span
                      className={`ml-1.5 text-xs font-bold ${
                        item.rankDiff > 0 ? 'text-emerald-400' : 'text-rose-400'
                      }`}
                    >
                      ({item.rankDiff > 0 ? `+${item.rankDiff}` : item.rankDiff})
                    </span>
                  ) : null}
                </div>

                <div className="font-mono text-xs text-slate-400">
                  {item.currentScore.toLocaleString('ja-JP')}
                  {item.scoreDiff !== null && item.scoreDiff > 0 && (
                    <span className="ml-1 font-bold text-emerald-400">
                      (+{item.scoreDiff.toLocaleString('ja-JP')})
                    </span>
                  )}
                </div>
              </div>

              <LineChart
                className="hidden h-4 w-4 shrink-0 text-slate-600 transition group-hover:text-sky-400 sm:block"
                aria-hidden="true"
              />
            </div>
          </button>
        ))}
      </div>
    </section>
  );
}

export function LatestDiffPage() {
  const { username: routeUsername } = useParams<{ username?: string }>();
  const { user, loading: authLoading } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const sessionSelectId = useId();

  const requestedSessionId = searchParams.get('sessionId') || '';
  const isMyPageMode = !routeUsername;
  const targetUsername = routeUsername || user?.username || '';

  const [data, setData] = useState<LatestDiffResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorStatus, setErrorStatus] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('ALL');
  const [levelFilter, setLevelFilter] = useState<LevelFilter>('ALL');
  const [shareOpen, setShareOpen] = useState(false);
  const [selectedChart, setSelectedChart] = useState<ChartHistoryTarget | null>(null);

  useEffect(() => {
    const prevTitle = document.title;
    document.title = isMyPageMode
      ? '前回の更新差分 | CHUNI RANK TRACKER'
      : `@${routeUsername} の更新差分 | CHUNI RANK TRACKER`;
    return () => {
      document.title = prevTitle;
    };
  }, [isMyPageMode, routeUsername]);

  const loadDiff = useCallback(async (uname: string, sid: string) => {
    setLoading(true);
    setError(null);
    setErrorStatus(null);
    try {
      const res = await api.getUserLatestDiff(uname, sid || undefined);
      setData(res);
    } catch (err) {
      if (err instanceof ApiError) {
        setErrorStatus(err.status);
        setError(err.message);
      } else {
        setError(err instanceof Error ? err.message : '更新差分の読み込みに失敗しました');
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isMyPageMode && authLoading) return;
    if (!targetUsername) {
      setLoading(false);
      return;
    }
    void loadDiff(targetUsername, requestedSessionId);
  }, [isMyPageMode, authLoading, targetUsername, requestedSessionId, loadDiff]);

  // セッション切り替え時はフィルタをリセット
  useEffect(() => {
    setCategoryFilter('ALL');
    setLevelFilter('ALL');
  }, [requestedSessionId]);

  const filteredDiffs = useMemo(() => {
    const raw = data?.diff?.diffs;
    if (!raw) {
      return {
        newIn: [] as DiffItem[],
        rankUp: [] as DiffItem[],
        rankDown: [] as DiffItem[],
        droppedOut: [] as DiffItem[],
        pbUpdated: [] as DiffItem[],
      };
    }
    const matchLevel = (item: DiffItem) =>
      levelFilter === 'ALL' || item.levelLabel === levelFilter;

    return {
      newIn: raw.newIn.filter(matchLevel),
      rankUp: raw.rankUp.filter(matchLevel),
      rankDown: raw.rankDown.filter(matchLevel),
      droppedOut: raw.droppedOut.filter(matchLevel),
      pbUpdated: raw.pbUpdated.filter(matchLevel),
    };
  }, [data, levelFilter]);

  if (isMyPageMode && authLoading) {
    return <div className="py-16 text-center text-sm text-slate-400">読み込み中...</div>;
  }

  if (isMyPageMode && !user) {
    return <Navigate to="/login?redirect=/mypage/diff" replace />;
  }

  if (errorStatus === 403) {
    return (
      <div className="mx-auto max-w-lg py-12 text-center">
        <div className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900/90 p-8">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-amber-500/15 text-amber-400">
            <Lock className="h-6 w-6" aria-hidden="true" />
          </div>
          <h1 className="text-xl font-black text-white">非公開プロフィール</h1>
          <p className="text-sm text-slate-400">
            @{targetUsername} の更新差分は非公開に設定されているため閲覧できません。
          </p>
          <Link
            to="/users"
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-4 py-2.5 text-xs font-bold text-slate-200 hover:bg-slate-700"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>プレイヤー一覧へ戻る</span>
          </Link>
        </div>
      </div>
    );
  }

  const backHref = isMyPageMode
    ? '/mypage'
    : `/users/${encodeURIComponent(targetUsername)}`;
  const backLabel = isMyPageMode
    ? 'マイページへ戻る'
    : `${data?.diff?.player?.displayName || `@${targetUsername}`} のページへ戻る`;

  const handleSessionChange = (nextId: string) => {
    const latestId = data?.sessions[0]?.id || '';
    if (!nextId || nextId === latestId) {
      setSearchParams({}, { replace: true });
    } else {
      setSearchParams({ sessionId: nextId }, { replace: true });
    }
  };

  const handleOpenChartHistory = (item: DiffItem) => {
    setSelectedChart({
      chartId: item.chartId,
      imageId: item.imageId,
      difficulty: item.difficulty,
      levelLabel: item.levelLabel,
      constValue: item.constValue ?? null,
      title: item.title,
      artist: item.artist,
    });
  };

  const commitResult = data?.diff ?? null;
  const summary = commitResult?.summary ?? null;
  const isOwnerViewing = Boolean(user && user.username === targetUsername);

  const hasAnyFilteredDiff =
    (categoryFilter === 'ALL' || categoryFilter === 'NEW_IN'
      ? filteredDiffs.newIn.length > 0
      : false) ||
    (categoryFilter === 'ALL' || categoryFilter === 'UP'
      ? filteredDiffs.rankUp.length > 0
      : false) ||
    (categoryFilter === 'ALL' || categoryFilter === 'DOWN'
      ? filteredDiffs.rankDown.length > 0
      : false) ||
    (categoryFilter === 'ALL' || categoryFilter === 'DROPPED_OUT'
      ? filteredDiffs.droppedOut.length > 0
      : false) ||
    (categoryFilter === 'ALL' || categoryFilter === 'PB'
      ? filteredDiffs.pbUpdated.length > 0
      : false);

  const totalRawChanges = commitResult
    ? commitResult.diffs.newIn.length +
      commitResult.diffs.rankUp.length +
      commitResult.diffs.rankDown.length +
      commitResult.diffs.droppedOut.length +
      commitResult.diffs.pbUpdated.length
    : 0;

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      {/* 上部ナビ ＆ セッション切替バー */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <Link
            to={backHref}
            className="inline-flex items-center gap-1 text-xs font-bold text-sky-400 hover:text-sky-300"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{backLabel}</span>
          </Link>
          <h1 className="mt-1 text-2xl font-black text-white sm:text-3xl">
            {!isMyPageMode && commitResult?.player
              ? `${commitResult.player.displayName} のランキング更新差分`
              : data && !data.isLatestSession
                ? '過去実行時のランキング更新差分'
                : '前回のランキング更新差分'}
          </h1>
          <p className="mt-1 text-xs text-slate-400 sm:text-sm">
            ブックマークレット実行時の順位変動・新規ランクイン・自己ベスト更新を確認し、X共有画像を作成できます。
          </p>
        </div>

        {data && data.sessions.length > 1 && commitResult && (
          <div className="w-full sm:w-auto">
            <label
              htmlFor={sessionSelectId}
              className="mb-1 flex items-center gap-1 text-xs font-bold text-slate-400"
            >
              <CalendarClock className="h-3.5 w-3.5 text-sky-400" aria-hidden="true" />
              <span>表示する更新回を切り替え</span>
            </label>
            <select
              id={sessionSelectId}
              value={commitResult.sessionId}
              onChange={(e) => handleSessionChange(e.target.value)}
              className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-semibold text-white sm:min-w-64"
            >
              {data.sessions.map((s, idx) => (
                <option key={s.id} value={s.id}>
                  {idx === 0 ? '【最新】' : `${idx + 1}回前: `}
                  {formatDateTime(s.executedAt)}（TOP100: {s.rankedInCount} / ↑{s.rankUpCount} ↓
                  {s.rankDownCount}）
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-rose-500/40 bg-rose-950/50 p-4 text-sm text-rose-200"
        >
          {error}
        </div>
      )}

      {loading ? (
        <div className="rounded-2xl border border-slate-800 bg-slate-900/90 p-12 text-center">
          <Loader2 className="mx-auto h-7 w-7 animate-spin text-sky-400" aria-hidden="true" />
          <p className="mt-3 text-sm font-semibold text-slate-300">
            前回の更新差分を読み込んでいます...
          </p>
        </div>
      ) : !data?.hasSession || !commitResult || !summary ? (
        <div className="rounded-2xl border border-slate-800 bg-slate-900/90 p-8 text-center space-y-4">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-sky-500/15 text-sky-400">
            <Sparkles className="h-6 w-6" aria-hidden="true" />
          </div>
          <h2 className="text-lg font-black text-white">まだランキング更新履歴がありません</h2>
          <p className="mx-auto max-w-md text-sm text-slate-400">
            CHUNITHM-NET 上でブックマークレットを実行してデータを取得すると、前回からの順位上昇・新規ランクイン・自己ベスト更新がいつでもこのページで確認できるようになります。
          </p>
          {isOwnerViewing && (
            <div className="pt-1">
              <Link
                to="/guide"
                className="inline-flex items-center gap-2 rounded-xl bg-sky-500 px-5 py-3 text-sm font-black text-slate-950 transition hover:bg-sky-400"
              >
                <Bookmark className="h-4 w-4" aria-hidden="true" />
                <span>使い方・ブックマークレット導入へ</span>
              </Link>
            </div>
          )}
        </div>
      ) : (
        <>
          {/* サマリーカード ＆ アクションヘッダー */}
          <div className="rounded-2xl border border-sky-500/35 bg-gradient-to-br from-sky-500/12 via-slate-900 to-slate-900 p-5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-300">
                <span
                  className={`rounded-full px-2.5 py-0.5 font-bold ${
                    data.isLatestSession
                      ? 'border border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                      : 'border border-amber-500/40 bg-amber-500/15 text-amber-300'
                  }`}
                >
                  {commitResult.isFirstImport
                    ? '初回取得データ'
                    : data.isLatestSession
                      ? '最新の更新差分'
                      : '過去回の更新差分'}
                </span>
                <span>
                  {data.prevExecutedAt ? (
                    <>
                      前回 <b className="text-slate-200">{formatDateTime(data.prevExecutedAt)}</b>{' '}
                      &rarr; 更新 <b className="text-white">{formatDateTime(commitResult.executedAt)}</b>
                    </>
                  ) : (
                    <>
                      取得日時: <b className="text-white">{formatDateTime(commitResult.executedAt)}</b>
                    </>
                  )}
                </span>
              </div>

              <span className="rounded-full border border-slate-700 bg-slate-950/70 px-3 py-1 text-xs font-semibold text-slate-300">
                対象: Lv.{(commitResult.targetLevels || []).join(' / Lv.')}（取得{' '}
                {summary.fetchedChartCount} 譜面
                {summary.skippedTop1Count && summary.skippedTop1Count > 0
                  ? `・理論値スキップ ${summary.skippedTop1Count} 譜面`
                  : ''}
                {data.isPartial ? '・途中保存' : ''}）
              </span>
            </div>

            {/* 6指標サマリーグリッド */}
            <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
              <div className="rounded-xl border border-slate-800/80 bg-slate-950/75 p-3.5">
                <div className="text-xs text-slate-400">TOP100総数</div>
                <div className="mt-1 flex items-baseline gap-1.5">
                  <span className="text-2xl font-black text-white">{summary.rankedInTotal}</span>
                  {!commitResult.isFirstImport && summary.rankedInDiff !== 0 && (
                    <span
                      className={`text-xs font-bold ${
                        summary.rankedInDiff > 0 ? 'text-emerald-400' : 'text-rose-400'
                      }`}
                    >
                      ({summary.rankedInDiff > 0 ? `+${summary.rankedInDiff}` : summary.rankedInDiff}
                      )
                    </span>
                  )}
                </div>
              </div>

              <div className="rounded-xl border border-slate-800/80 bg-slate-950/75 p-3.5">
                <div className="text-xs text-slate-400">全体平均順位</div>
                <div className="mt-1 flex flex-wrap items-baseline gap-1">
                  <span className="text-xl font-black text-white">
                    {summary.avgRank !== null && summary.avgRank !== undefined
                      ? `${summary.avgRank.toFixed(2)}位`
                      : '--'}
                  </span>
                  {data.avgRankDiff !== null && data.avgRankDiff !== 0 && (
                    <span
                      className={`text-xs font-bold ${
                        data.avgRankDiff > 0 ? 'text-emerald-400' : 'text-rose-400'
                      }`}
                    >
                      ({data.avgRankDiff > 0 ? `▲${data.avgRankDiff.toFixed(2)}` : `▼${Math.abs(data.avgRankDiff).toFixed(2)}`})
                    </span>
                  )}
                </div>
                {data.rankedInAvgRank !== null && (
                  <div className="mt-0.5 text-[11px] text-slate-400">
                    内平均: {data.rankedInAvgRank.toFixed(2)}位
                  </div>
                )}
              </div>

              <div className="rounded-xl border border-slate-800/80 bg-slate-950/75 p-3.5">
                <div className="text-xs text-slate-400">新規ランクイン</div>
                <div className="mt-1 flex items-center gap-1 text-2xl font-black text-emerald-300">
                  <Sparkles className="h-4 w-4" aria-hidden="true" />
                  <span>{summary.newInCount}</span>
                </div>
              </div>

              <div className="rounded-xl border border-slate-800/80 bg-slate-950/75 p-3.5">
                <div className="text-xs text-slate-400">順位上昇 (UP)</div>
                <div className="mt-1 flex items-center gap-1 text-2xl font-black text-sky-300">
                  <ArrowUp className="h-4 w-4" aria-hidden="true" />
                  <span>{summary.rankUpCount}</span>
                </div>
              </div>

              <div className="rounded-xl border border-slate-800/80 bg-slate-950/75 p-3.5">
                <div className="text-xs text-slate-400">順位下降 / 圏外落ち</div>
                <div className="mt-1 flex items-center gap-1 text-2xl font-black text-rose-300">
                  <ArrowDown className="h-4 w-4" aria-hidden="true" />
                  <span>{summary.rankDownCount + summary.droppedOutCount}</span>
                </div>
              </div>

              <div className="rounded-xl border border-slate-800/80 bg-slate-950/75 p-3.5">
                <div className="text-xs text-slate-400">自己ベスト更新</div>
                <div className="mt-1 flex items-center gap-1 text-2xl font-black text-amber-300">
                  <TrendingUp className="h-4 w-4" aria-hidden="true" />
                  <span>{summary.pbUpdatedCount}</span>
                </div>
              </div>
            </div>

            {/* アクションボタン列 */}
            <div className="mt-5 flex flex-wrap gap-2.5">
              <button
                type="button"
                onClick={() => setShareOpen(true)}
                className="inline-flex items-center gap-2 rounded-xl bg-slate-950 px-4 py-2.5 text-xs font-black text-white ring-1 ring-sky-400/60 shadow-lg shadow-sky-500/15 transition hover:bg-slate-900 hover:ring-sky-300 sm:px-5 sm:py-3 sm:text-sm"
              >
                <Share2 className="h-4 w-4 text-sky-400" aria-hidden="true" />
                <span>画像化してXで共有</span>
              </button>

              <Link
                to={backHref}
                className="inline-flex items-center gap-2 rounded-xl bg-sky-500 px-4 py-2.5 text-xs font-black text-slate-950 transition hover:bg-sky-400 sm:px-5 sm:py-3 sm:text-sm"
              >
                <span>{isMyPageMode ? 'マイページで全譜面を見る' : '全譜面一覧を見る'}</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>

              {isOwnerViewing && (
                <>
                  <Link
                    to="/mypage/history"
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3.5 py-2.5 text-xs font-bold text-slate-200 transition hover:bg-slate-800 sm:py-3 sm:text-sm"
                  >
                    <History className="h-4 w-4" aria-hidden="true" />
                    <span>履歴・2時点間比較</span>
                  </Link>
                  <Link
                    to="/guide"
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3.5 py-2.5 text-xs font-bold text-slate-200 transition hover:bg-slate-800 sm:py-3 sm:text-sm"
                  >
                    <Bookmark className="h-4 w-4" aria-hidden="true" />
                    <span>データを更新</span>
                  </Link>
                </>
              )}
            </div>
          </div>

          <ImportShareDialog
            open={shareOpen}
            commitResult={commitResult}
            user={isOwnerViewing ? user : null}
            onClose={() => setShareOpen(false)}
          />

          {/* 絞り込みフィルタバー（変動があるときのみ表示） */}
          {totalRawChanges > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-900/90 p-3.5 sm:px-4">
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    { id: 'ALL', label: 'すべて' },
                    {
                      id: 'NEW_IN',
                      label: `${commitResult.isFirstImport ? 'ランクイン' : '新規IN'} (${filteredDiffs.newIn.length})`,
                    },
                    { id: 'UP', label: `順位上昇 (${filteredDiffs.rankUp.length})` },
                    { id: 'DOWN', label: `順位下降 (${filteredDiffs.rankDown.length})` },
                    { id: 'DROPPED_OUT', label: `圏外落ち (${filteredDiffs.droppedOut.length})` },
                    { id: 'PB', label: `自己べ更新 (${filteredDiffs.pbUpdated.length})` },
                  ] as Array<{ id: CategoryFilter; label: string }>
                ).map((tab) => {
                  const active = categoryFilter === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setCategoryFilter(tab.id)}
                      className={`rounded-lg px-2.5 py-1.5 text-xs font-bold transition ${
                        active
                          ? 'bg-sky-500 text-slate-950'
                          : 'bg-slate-800/80 text-slate-300 hover:bg-slate-800 hover:text-white'
                      }`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-1">
                {(['ALL', '16', '15+', '15'] as LevelFilter[]).map((lv) => {
                  const active = levelFilter === lv;
                  return (
                    <button
                      key={lv}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setLevelFilter(lv)}
                      className={`rounded-lg px-2.5 py-1.5 text-xs font-bold transition ${
                        active
                          ? 'bg-indigo-500 text-white'
                          : 'bg-slate-800/80 text-slate-300 hover:bg-slate-800 hover:text-white'
                      }`}
                    >
                      {lv === 'ALL' ? '全Lv' : `Lv.${lv}`}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* 差分リスト本体 */}
          {totalRawChanges === 0 ? (
            <div className="rounded-2xl border border-slate-800 bg-slate-900/90 p-8 text-center text-sm text-slate-300">
              この更新では前回保存時から順位・自己ベストスコアの変動はありませんでした。
            </div>
          ) : !hasAnyFilteredDiff ? (
            <div className="rounded-2xl border border-slate-800 bg-slate-900/90 p-8 text-center text-sm text-slate-400">
              選択中の絞り込み条件に該当する変動譜面はありません。
            </div>
          ) : (
            <div className="space-y-5">
              {(categoryFilter === 'ALL' || categoryFilter === 'NEW_IN') && (
                <DiffListSection
                  title={
                    commitResult.isFirstImport
                      ? '初回取得でランクイン検出した譜面'
                      : '新規ランクイン譜面'
                  }
                  badgeClass="bg-emerald-500/20 text-emerald-300"
                  items={filteredDiffs.newIn}
                  onSelectItem={handleOpenChartHistory}
                />
              )}

              {(categoryFilter === 'ALL' || categoryFilter === 'UP') && (
                <DiffListSection
                  title="順位が上昇した譜面"
                  badgeClass="bg-sky-500/20 text-sky-300"
                  items={filteredDiffs.rankUp}
                  onSelectItem={handleOpenChartHistory}
                />
              )}

              {(categoryFilter === 'ALL' || categoryFilter === 'DOWN') && (
                <DiffListSection
                  title="順位が下降した譜面"
                  badgeClass="bg-amber-500/20 text-amber-300"
                  items={filteredDiffs.rankDown}
                  onSelectItem={handleOpenChartHistory}
                />
              )}

              {(categoryFilter === 'ALL' || categoryFilter === 'DROPPED_OUT') && (
                <DiffListSection
                  title="100位圏外になった譜面"
                  badgeClass="bg-rose-500/20 text-rose-300"
                  items={filteredDiffs.droppedOut}
                  onSelectItem={handleOpenChartHistory}
                />
              )}

              {(categoryFilter === 'ALL' || categoryFilter === 'PB') && (
                <DiffListSection
                  title="自己ベストスコアを更新した譜面"
                  badgeClass="bg-purple-500/20 text-purple-300"
                  items={filteredDiffs.pbUpdated}
                  onSelectItem={handleOpenChartHistory}
                />
              )}
            </div>
          )}
        </>
      )}

      <ChartHistoryDialog
        username={targetUsername}
        selectedChart={selectedChart}
        onClose={() => setSelectedChart(null)}
      />
    </div>
  );
}
