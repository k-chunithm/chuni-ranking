import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowDown,
  ArrowRight,
  ArrowUp,
  CheckCircle2,
  Loader2,
  LogIn,
  Share2,
  Sparkles,
  TrendingUp,
  UserPlus,
} from 'lucide-react';
import { api, ApiError, getJacketUrl } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { ImportShareDialog } from '../components/ImportShareDialog';
import type { CommitImportResponse, DiffItem, StagingPreviewResponse } from '../lib/types';

const COMMIT_CACHE_PREFIX = 'chuni_import_commit_';

function readCachedCommit(token: string): CommitImportResponse | null {
  if (!token) return null;
  try {
    const raw = sessionStorage.getItem(`${COMMIT_CACHE_PREFIX}${token}`);
    return raw ? (JSON.parse(raw) as CommitImportResponse) : null;
  } catch {
    return null;
  }
}

function writeCachedCommit(token: string, data: CommitImportResponse): void {
  if (!token) return;
  try {
    sessionStorage.setItem(`${COMMIT_CACHE_PREFIX}${token}`, JSON.stringify(data));
  } catch {
    // sessionStorage 容量超過等は無視
  }
}

function DiffSection({
  title,
  badgeClass,
  items,
}: {
  title: string;
  badgeClass: string;
  items: DiffItem[];
}) {
  if (items.length === 0) return null;
  return (
    <section className="rounded-2xl border border-slate-800 bg-slate-900/90 p-5">
      <h2 className="mb-3 flex items-center gap-2 text-sm font-black text-white">
        <span className={`rounded-md px-2 py-0.5 text-xs ${badgeClass}`}>{items.length}</span>
        <span>{title}</span>
      </h2>
      <div className="divide-y divide-slate-800/80">
        {items.map((item) => (
          <div key={item.chartId} className="flex items-center justify-between gap-3 py-2.5 text-sm">
            <div className="flex min-w-0 items-center gap-3">
              <img
                src={getJacketUrl(item.imageId)}
                alt=""
                width={38}
                height={38}
                className="h-9 w-9 shrink-0 rounded-lg border border-slate-700 object-cover"
              />
              <div className="min-w-0">
                <div className="truncate font-bold text-white">{item.title}</div>
                <div className="text-xs text-slate-400">
                  {item.difficulty} / Lv.{item.levelLabel}
                  {item.constValue !== null && item.constValue !== undefined
                    ? ` (${item.constValue.toFixed(1)})`
                    : ''}
                </div>
              </div>
            </div>

            <div className="shrink-0 text-right">
              <div className="font-bold text-white">
                {item.prevRank !== null ? `${item.prevRank}位` : '圏外'} &rarr;{' '}
                <span className="text-sky-300">
                  {item.currentRank !== null ? `${item.currentRank}位` : '圏外'}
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
                {item.currentScore.toLocaleString('ja-JP')}
                {item.scoreDiff !== null && item.scoreDiff > 0 && (
                  <span className="ml-1 text-emerald-400">
                    (+{item.scoreDiff.toLocaleString('ja-JP')})
                  </span>
                )}
              </div>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

export function ImportPage() {
  const { user, loading: authLoading, refreshUser } = useAuth();
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token') || '';

  const [preview, setPreview] = useState<StagingPreviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [committing, setCommitting] = useState(false);
  const [commitResult, setCommitResult] = useState<CommitImportResponse | null>(() =>
    readCachedCommit(token)
  );
  const [needsForceConfirm, setNeedsForceConfirm] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const autoCommittedKeyRef = useRef<string | null>(null);

  const handleCommit = async (forceOverride = false) => {
    if (!token) return;
    setCommitting(true);
    setError(null);
    try {
      const res = await api.commitStaging(token, forceOverride);
      writeCachedCommit(token, res);
      setCommitResult(res);
      setNeedsForceConfirm(false);
      await refreshUser();
    } catch (err) {
      if (err instanceof ApiError && err.code === 'PLAYER_MISMATCH') {
        setNeedsForceConfirm(true);
        const previewRes = await api.getStagingPreview(token).catch(() => null);
        if (previewRes) setPreview(previewRes);
      } else {
        const cached = readCachedCommit(token);
        if (cached) {
          setCommitResult(cached);
        } else {
          setError(err instanceof Error ? err.message : 'データの保存に失敗しました');
        }
      }
    } finally {
      setCommitting(false);
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!token) {
      setError(
        '取り込みトークンが指定されていません。CHUNITHM-NET 上でブックマークレットを実行してください。'
      );
      setLoading(false);
      return;
    }

    const cached = readCachedCommit(token);
    if (cached) {
      setCommitResult(cached);
      setLoading(false);
      return;
    }

    if (authLoading) return;

    // ログイン済みの場合はユーザー確認なしで即座に自動保存し、差分画面を表示する
    if (user) {
      const commitKey = `${user.username}:${token}`;
      if (autoCommittedKeyRef.current === commitKey) return;
      autoCommittedKeyRef.current = commitKey;
      setLoading(true);
      void handleCommit(false);
      return;
    }

    // 未ログインの場合のみプレビューを読み込み、ログイン・新規登録へ誘導する
    setLoading(true);
    setError(null);
    api
      .getStagingPreview(token)
      .then((res) => {
        setPreview(res);
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : '一時データの読み込みに失敗しました');
      })
      .finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, authLoading, user]);

  const currentRedirect = `/import?token=${encodeURIComponent(token)}`;

  // 自動保存実行中・読み込み中画面
  if ((loading || authLoading || (committing && !needsForceConfirm)) && !commitResult) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="mx-auto max-w-lg rounded-2xl border border-slate-800 bg-slate-900/90 p-8 text-center shadow-xl"
      >
        <Loader2 className="mx-auto h-8 w-8 animate-spin text-sky-400" aria-hidden="true" />
        <p className="mt-4 text-base font-black text-white">
          ランキングデータを自動保存しています...
        </p>
        <p className="mt-1.5 text-xs text-slate-400">
          前回取得データとの順位・スコア更新差分を計算中です
        </p>
      </div>
    );
  }

  // 保存完了後の前回からの更新差分表示画面
  if (commitResult) {
    const s = commitResult.summary;
    const hasAnyDiff =
      commitResult.diffs.newIn.length > 0 ||
      commitResult.diffs.rankUp.length > 0 ||
      commitResult.diffs.rankDown.length > 0 ||
      commitResult.diffs.droppedOut.length > 0 ||
      commitResult.diffs.pbUpdated.length > 0;

    return (
      <div className="mx-auto max-w-3xl space-y-6">
        <div className="rounded-2xl border border-emerald-500/40 bg-gradient-to-br from-emerald-500/15 to-slate-900 p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 text-emerald-300">
              <CheckCircle2 className="h-6 w-6 shrink-0" aria-hidden="true" />
              <h1 className="text-xl font-black text-white sm:text-2xl">
                {commitResult.isFirstImport
                  ? '初回ランキングデータを保存しました'
                  : '前回からのランキング更新差分'}
              </h1>
            </div>
            <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-bold text-emerald-300">
              自動保存完了（今回取得: {s.fetchedChartCount} 譜面
              {s.skippedTop1Count && s.skippedTop1Count > 0
                ? ` / 理論値1位スキップ: ${s.skippedTop1Count} 譜面`
                : ''}
              ）
            </span>
          </div>

          <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-5">
            <div className="rounded-xl bg-slate-950/70 p-3.5">
              <div className="text-xs text-slate-400">現在のTOP100総数</div>
              <div className="mt-1 flex items-baseline gap-1.5">
                <span className="text-2xl font-black text-white">{s.rankedInTotal}</span>
                {!commitResult.isFirstImport && s.rankedInDiff !== 0 && (
                  <span
                    className={`text-xs font-bold ${
                      s.rankedInDiff > 0 ? 'text-emerald-400' : 'text-rose-400'
                    }`}
                  >
                    ({s.rankedInDiff > 0 ? `+${s.rankedInDiff}` : s.rankedInDiff})
                  </span>
                )}
              </div>
            </div>

            <div className="rounded-xl bg-slate-950/70 p-3.5">
              <div className="text-xs text-slate-400">新規ランクイン</div>
              <div className="mt-1 flex items-center gap-1 text-2xl font-black text-emerald-300">
                <Sparkles className="h-4 w-4" aria-hidden="true" />
                <span>{s.newInCount}</span>
              </div>
            </div>

            <div className="rounded-xl bg-slate-950/70 p-3.5">
              <div className="text-xs text-slate-400">順位上昇 (UP)</div>
              <div className="mt-1 flex items-center gap-1 text-2xl font-black text-sky-300">
                <ArrowUp className="h-4 w-4" aria-hidden="true" />
                <span>{s.rankUpCount}</span>
              </div>
            </div>

            <div className="rounded-xl bg-slate-950/70 p-3.5">
              <div className="text-xs text-slate-400">順位下降 / 圏外落ち</div>
              <div className="mt-1 flex items-center gap-1 text-2xl font-black text-rose-300">
                <ArrowDown className="h-4 w-4" aria-hidden="true" />
                <span>{s.rankDownCount + s.droppedOutCount}</span>
              </div>
            </div>

            <div className="col-span-2 rounded-xl bg-slate-950/70 p-3.5 sm:col-span-1">
              <div className="text-xs text-slate-400">自己ベスト更新</div>
              <div className="mt-1 flex items-center gap-1 text-2xl font-black text-amber-300">
                <TrendingUp className="h-4 w-4" aria-hidden="true" />
                <span>{s.pbUpdatedCount}</span>
              </div>
            </div>
          </div>

          <div className="mt-6 flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() => setShareOpen(true)}
              className="inline-flex items-center gap-2 rounded-xl bg-slate-950 px-5 py-3 text-sm font-black text-white ring-1 ring-sky-400/60 shadow-lg shadow-sky-500/15 transition hover:bg-slate-900 hover:ring-sky-300"
            >
              <Share2 className="h-4 w-4 text-sky-400" aria-hidden="true" />
              <span>画像化してXで共有</span>
            </button>
            <Link
              to="/mypage"
              className="inline-flex items-center gap-2 rounded-xl bg-sky-500 px-5 py-3 text-sm font-black text-slate-950 transition hover:bg-sky-400"
            >
              <span>マイページで全譜面を確認する</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
            <Link
              to="/mypage/history"
              className="inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-900 px-4 py-3 text-sm font-bold text-slate-200 transition hover:bg-slate-800"
            >
              <span>実行履歴・過去比較へ</span>
            </Link>
          </div>
        </div>

        <ImportShareDialog
          open={shareOpen}
          commitResult={commitResult}
          user={user}
          onClose={() => setShareOpen(false)}
        />

        {!hasAnyDiff ? (
          <div className="rounded-2xl border border-slate-800 bg-slate-900/90 p-8 text-center text-sm text-slate-300">
            前回保存時から順位・自己ベストスコアの変動はありませんでした。
          </div>
        ) : (
          <>
            <DiffSection
              title={commitResult.isFirstImport ? '今回ランクイン検出した譜面' : '新規ランクイン譜面'}
              badgeClass="bg-emerald-500/20 text-emerald-300"
              items={commitResult.diffs.newIn}
            />
            <DiffSection
              title="順位が上昇した譜面"
              badgeClass="bg-sky-500/20 text-sky-300"
              items={commitResult.diffs.rankUp}
            />
            <DiffSection
              title="順位が下降した譜面"
              badgeClass="bg-amber-500/20 text-amber-300"
              items={commitResult.diffs.rankDown}
            />
            <DiffSection
              title="100位圏外になった譜面"
              badgeClass="bg-rose-500/20 text-rose-300"
              items={commitResult.diffs.droppedOut}
            />
            <DiffSection
              title="自己ベストスコアを更新した譜面"
              badgeClass="bg-purple-500/20 text-purple-300"
              items={commitResult.diffs.pbUpdated}
            />
          </>
        )}
      </div>
    );
  }

  // 未ログイン時、別プレイヤーデータ不一致警告時、またはエラー発生時のみ表示
  return (
    <div className="mx-auto max-w-xl space-y-6 py-4">
      <div className="rounded-2xl border border-slate-800 bg-slate-900/95 p-6 shadow-xl">
        <h1 className="text-xl font-black text-white sm:text-2xl">
          ブックマークレット取得データの取り込み
        </h1>

        {error && (
          <div
            role="alert"
            className="mt-4 rounded-xl border border-rose-500/40 bg-rose-950/50 p-4 text-sm text-rose-200"
          >
            {error}
          </div>
        )}

        {preview && (
          <div className="mt-5 space-y-5">
            <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-4 space-y-2 text-sm">
              <div className="flex justify-between">
                <span className="text-slate-400">プレイヤー名</span>
                <span className="font-bold text-white">{preview.player.playerName}</span>
              </div>
              {preview.player.rating !== null && (
                <div className="flex justify-between">
                  <span className="text-slate-400">RATING</span>
                  <span className="font-mono font-bold text-amber-300">
                    {preview.player.rating.toFixed(2)}
                  </span>
                </div>
              )}
              <div className="flex justify-between">
                <span className="text-slate-400">取得対象レベル</span>
                <span className="font-bold text-slate-200">
                  Lv.{preview.targetLevels.join(' / Lv.')}
                  {preview.isPartial ? '（途中中断分）' : ''}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">ランキング取得済譜面数</span>
                <span className="font-bold text-white">
                  {preview.summary.fetchedCharts} 譜面
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">今回検出したTOP100ランクイン数</span>
                <span className="font-black text-sky-300">
                  {preview.summary.rankedInCount} 譜面
                </span>
              </div>
            </div>

            {!user ? (
              <div className="space-y-3 rounded-xl border border-sky-500/30 bg-sky-500/10 p-4">
                <p className="text-sm font-semibold text-sky-100">
                  ログインすると自動的にデータが保存され、前回からの更新差分が表示されます。
                </p>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <Link
                    to={`/login?redirect=${encodeURIComponent(currentRedirect)}`}
                    className="inline-flex items-center justify-center gap-2 rounded-xl bg-sky-500 px-4 py-3 text-sm font-black text-slate-950 hover:bg-sky-400"
                  >
                    <LogIn className="h-4 w-4" aria-hidden="true" />
                    <span>ログインして保存</span>
                  </Link>
                  <Link
                    to={`/signup?redirect=${encodeURIComponent(currentRedirect)}`}
                    className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-700 bg-slate-900 px-4 py-3 text-sm font-bold text-white hover:bg-slate-800"
                  >
                    <UserPlus className="h-4 w-4" aria-hidden="true" />
                    <span>新規登録して保存</span>
                  </Link>
                </div>
              </div>
            ) : needsForceConfirm ? (
              <div className="space-y-3 rounded-xl border border-amber-500/40 bg-amber-950/40 p-4">
                <div className="flex items-start gap-2.5 text-amber-200">
                  <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-400" />
                  <div className="text-xs leading-relaxed">
                    <div className="font-bold text-sm">プレイヤー名不一致の確認</div>
                    このアカウントには以前「<b>{preview.playerMismatchWarning?.expectedPlayerName}</b>
                    」のデータが登録されていますが、今回のデータは「
                    <b>{preview.player.playerName}</b>
                    」です。ご自身の改名等であればそのまま保存できます。
                  </div>
                </div>
                <button
                  type="button"
                  disabled={committing}
                  onClick={() => handleCommit(true)}
                  className="w-full rounded-xl bg-amber-500 px-4 py-3 text-sm font-black text-slate-950 transition hover:bg-amber-400 disabled:opacity-50"
                >
                  {committing ? '保存中...' : '自分のデータとして上書き保存する'}
                </button>
              </div>
            ) : null}
          </div>
        )}
      </div>
    </div>
  );
}
