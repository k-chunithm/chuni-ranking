import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Lock, Sparkles } from 'lucide-react';
import { api, ApiError } from '../lib/api';
import type { ChartRankingRecord, UserDashboardResponse } from '../lib/types';
import { SummaryCards } from '../components/SummaryCards';
import { OverallTrendChart } from '../components/OverallTrendChart';
import { RankingTable } from '../components/RankingTable';
import { ChartHistoryDialog } from '../components/ChartHistoryDialog';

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

export function UserProfilePage() {
  const { username = '' } = useParams<{ username: string }>();
  const [dashboard, setDashboard] = useState<UserDashboardResponse | null>(null);
  const [records, setRecords] = useState<ChartRankingRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorStatus, setErrorStatus] = useState<number | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [selectedChart, setSelectedChart] = useState<ChartRankingRecord | null>(null);

  useEffect(() => {
    if (!username) return;
    let cancelled = false;
    setLoading(true);
    setErrorStatus(null);
    setErrorMessage(null);

    Promise.all([api.getUserDashboard(username), api.getUserRecords(username)])
      .then(([dashRes, recRes]) => {
        if (!cancelled) {
          setDashboard(dashRes);
          setRecords(recRes.records);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          if (err instanceof ApiError) {
            setErrorStatus(err.status);
            setErrorMessage(err.message);
          } else {
            setErrorMessage('読み込みエラーが発生しました');
          }
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [username]);

  if (loading) {
    return (
      <div className="py-16 text-center text-sm text-slate-400">
        プレイヤーのランキング状況を読み込み中...
      </div>
    );
  }

  if (errorStatus === 403) {
    return (
      <div className="mx-auto max-w-lg py-12 text-center">
        <div className="rounded-2xl border border-slate-800 bg-slate-900/90 p-8 space-y-4">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-amber-500/15 text-amber-400">
            <Lock className="h-6 w-6" aria-hidden="true" />
          </div>
          <h1 className="text-xl font-black text-white">非公開プロフィール</h1>
          <p className="text-sm text-slate-400">
            @{username} のランキング状況は非公開に設定されているため閲覧できません。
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

  if (errorMessage || !dashboard) {
    return (
      <div className="mx-auto max-w-lg py-12 text-center">
        <div className="rounded-2xl border border-slate-800 bg-slate-900/90 p-8 space-y-4">
          <h1 className="text-xl font-black text-white">プレイヤーが見つかりません</h1>
          <p className="text-sm text-slate-400">{errorMessage}</p>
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

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4 rounded-2xl border border-slate-800 bg-slate-900/90 p-5 sm:p-6">
        <div className="space-y-1.5">
          <Link
            to="/users"
            className="inline-flex items-center gap-1 text-xs font-bold text-sky-400 hover:text-sky-300"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>プレイヤー一覧</span>
          </Link>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <h1 className="text-2xl font-black text-white">{dashboard.profile.displayName}</h1>
            <span className="text-sm font-semibold text-slate-400">
              @{dashboard.profile.username}
            </span>
            {!dashboard.profile.isPublic && (
              <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/40 bg-amber-500/15 px-2.5 py-0.5 text-xs font-bold text-amber-300">
                <Lock className="h-3 w-3" aria-hidden="true" />
                <span>{dashboard.profile.isOwner ? '非公開' : '非公開（管理者閲覧）'}</span>
              </span>
            )}
          </div>

          {dashboard.profile.chuniPlayerName && (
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
            最終更新: {formatDateTime(dashboard.profile.lastImportedAt)}
          </div>
        </div>

        {dashboard.profile.lastImportedAt && (
          <div className="flex flex-wrap items-center gap-2">
            <Link
              to={`/users/${encodeURIComponent(dashboard.profile.username)}/diff`}
              className="inline-flex items-center gap-1.5 rounded-xl border border-sky-500/40 bg-sky-500/10 px-3.5 py-2 text-xs font-bold text-sky-300 transition hover:bg-sky-500/20 hover:text-sky-200"
            >
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              <span>前回の更新差分を見る</span>
            </Link>
          </div>
        )}
      </div>

      <SummaryCards summary={dashboard.summary} />
      <OverallTrendChart trend={dashboard.trend} summary={dashboard.summary} />
      <RankingTable records={records} onSelectChart={setSelectedChart} />

      <ChartHistoryDialog
        username={dashboard.profile.username}
        selectedChart={selectedChart}
        onClose={() => setSelectedChart(null)}
      />
    </div>
  );
}
