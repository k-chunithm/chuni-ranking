import { useId, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown, LineChart as LineChartIcon, Search } from 'lucide-react';
import { getJacketUrl } from '../lib/api';
import type { ChartRankingRecord, Difficulty, LevelLabel } from '../lib/types';

type SortColumn =
  | 'rank'
  | 'diff'
  | 'score'
  | 'borderDiff'
  | 'level'
  | 'ajcCount'
  | 'title';

type RankFilter = 'ALL' | 'RANKED_IN' | 'TOP1' | 'TOP10' | 'TOP50' | 'OUT_ONLY' | 'PLAYED_ONLY';

const jaCollator = new Intl.Collator('ja', { numeric: true, sensitivity: 'base' });

function formatScore(score: number | null | undefined): string {
  if (score === null || score === undefined) return '--';
  return score.toLocaleString('ja-JP');
}

function getDiffBadgeClass(diff: Difficulty): string {
  if (diff === 'ULTIMA') {
    return 'bg-rose-950/90 text-rose-300 border border-rose-500/50';
  }
  if (diff === 'MASTER') {
    return 'bg-purple-950/90 text-purple-300 border border-purple-500/50';
  }
  return 'bg-red-950/80 text-red-300 border border-red-500/40';
}

function getRankBadge(rank: number | null, isOutOfRank: boolean, highScore: number) {
  if (rank !== null) {
    if (rank === 1) {
      return (
        <span className="inline-flex items-center rounded-lg bg-gradient-to-r from-amber-400 to-yellow-300 px-2.5 py-1 text-sm font-black text-slate-950 shadow-sm shadow-amber-400/30">
          1位
        </span>
      );
    }
    if (rank <= 10) {
      return (
        <span className="inline-flex items-center rounded-lg border border-amber-400/50 bg-amber-500/15 px-2.5 py-1 text-sm font-black text-amber-200">
          {rank}位
        </span>
      );
    }
    return (
      <span className="inline-flex items-center rounded-lg border border-sky-400/40 bg-sky-500/15 px-2.5 py-1 text-sm font-extrabold text-sky-200">
        {rank}位
      </span>
    );
  }

  if (isOutOfRank || highScore > 0) {
    return (
      <span className="inline-flex items-center rounded-lg border border-slate-700 bg-slate-800/80 px-2 py-0.5 text-xs font-semibold text-slate-400">
        圏外
      </span>
    );
  }

  return (
    <span className="inline-flex items-center rounded-lg px-2 py-0.5 text-xs text-slate-600">
      未プレイ
    </span>
  );
}

function renderStatusDiff(rec: ChartRankingRecord) {
  if (rec.statusChange === 'NEW_IN') {
    return (
      <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-xs font-bold text-emerald-300">
        NEW IN
      </span>
    );
  }
  if (rec.statusChange === 'DROPPED_OUT') {
    return (
      <span className="rounded bg-rose-500/20 px-1.5 py-0.5 text-xs font-bold text-rose-300">
        圏外落ち
      </span>
    );
  }
  if (rec.rankDiff !== null && rec.rankDiff > 0) {
    return (
      <span className="inline-flex items-center gap-0.5 text-xs font-bold text-emerald-400">
        <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />+{rec.rankDiff}
      </span>
    );
  }
  if (rec.rankDiff !== null && rec.rankDiff < 0) {
    return (
      <span className="inline-flex items-center gap-0.5 text-xs font-bold text-rose-400">
        <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
        {rec.rankDiff}
      </span>
    );
  }
  if (rec.currentRank !== null) {
    return <span className="text-xs font-semibold text-slate-500">±0</span>;
  }
  return <span className="text-xs text-slate-600">--</span>;
}

export function RankingTable({
  records,
  onSelectChart,
}: {
  records: ChartRankingRecord[];
  onSelectChart: (chart: ChartRankingRecord) => void;
}) {
  const captionId = useId();
  const [searchQuery, setSearchQuery] = useState('');
  const [levelFilter, setLevelFilter] = useState<'ALL' | LevelLabel>('ALL');
  const [diffFilter, setDiffFilter] = useState<'ALL' | Difficulty>('ALL');
  const [rankFilter, setRankFilter] = useState<RankFilter>('ALL');

  const [sortCol, setSortCol] = useState<SortColumn>('rank');
  const [sortDir, setSortDir] = useState<'ascending' | 'descending'>('ascending');
  const [sortAnnouncement, setSortAnnouncement] = useState('');

  const handleSort = (col: SortColumn, label: string) => {
    let nextDir: 'ascending' | 'descending' = 'ascending';
    if (sortCol === col) {
      nextDir = sortDir === 'ascending' ? 'descending' : 'ascending';
    } else {
      // スコアや定数・前回変動は初回クリック時に大きい順が見やすいが、Modern Web Guidanceに準拠し昇順開始または列特性で統一
      nextDir = col === 'score' || col === 'level' || col === 'diff' ? 'descending' : 'ascending';
    }
    setSortCol(col);
    setSortDir(nextDir);
    setSortAnnouncement(
      `${label}で${nextDir === 'ascending' ? '昇順' : '降順'}に並び替えました`
    );
  };

  const filteredAndSorted = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();

    const filtered = records.filter((r) => {
      if (levelFilter !== 'ALL' && r.levelLabel !== levelFilter) return false;
      if (diffFilter !== 'ALL' && r.difficulty !== diffFilter) return false;

      if (rankFilter === 'RANKED_IN' && r.currentRank === null) return false;
      if (rankFilter === 'TOP1' && r.currentRank !== 1) return false;
      if (rankFilter === 'TOP10' && (r.currentRank === null || r.currentRank > 10)) return false;
      if (rankFilter === 'TOP50' && (r.currentRank === null || r.currentRank > 50)) return false;
      if (rankFilter === 'OUT_ONLY' && !(r.currentRank === null && r.highScore > 0)) return false;
      if (rankFilter === 'PLAYED_ONLY' && r.highScore === 0) return false;

      if (q) {
        const hitTitle = r.title.toLowerCase().includes(q);
        const hitArtist = (r.artist || '').toLowerCase().includes(q);
        if (!hitTitle && !hitArtist) return false;
      }
      return true;
    });

    const factor = sortDir === 'ascending' ? 1 : -1;

    return [...filtered].sort((a, b) => {
      if (sortCol === 'rank') {
        const ra = a.currentRank ?? (a.highScore > 0 ? 999 : 9999);
        const rb = b.currentRank ?? (b.highScore > 0 ? 999 : 9999);
        if (ra !== rb) return factor * (ra - rb);
        return b.highScore - a.highScore;
      }
      if (sortCol === 'diff') {
        const da =
          a.statusChange === 'NEW_IN'
            ? 1000
            : a.statusChange === 'DROPPED_OUT'
              ? -1000
              : (a.rankDiff ?? -9999);
        const db =
          b.statusChange === 'NEW_IN'
            ? 1000
            : b.statusChange === 'DROPPED_OUT'
              ? -1000
              : (b.rankDiff ?? -9999);
        return factor * (da - db);
      }
      if (sortCol === 'score') {
        return factor * (a.highScore - b.highScore);
      }
      if (sortCol === 'borderDiff') {
        const ba = a.pointsToBorder ?? 9999999;
        const bb = b.pointsToBorder ?? 9999999;
        return factor * (ba - bb);
      }
      if (sortCol === 'level') {
        const la = a.constValue ?? a.levelCode;
        const lb = b.constValue ?? b.levelCode;
        if (la !== lb) return factor * (la - lb);
        return factor * (a.levelCode - b.levelCode);
      }
      if (sortCol === 'ajcCount') {
        const aa = a.top100AjcCount ?? -1;
        const ab = b.top100AjcCount ?? -1;
        return factor * (aa - ab);
      }
      return factor * jaCollator.compare(a.title, b.title);
    });
  }, [records, searchQuery, levelFilter, diffFilter, rankFilter, sortCol, sortDir]);

  const renderSortIcon = (col: SortColumn) => {
    if (sortCol !== col) {
      return <ArrowUpDown className="h-3.5 w-3.5 opacity-40" aria-hidden="true" />;
    }
    return sortDir === 'ascending' ? (
      <ArrowUp className="h-3.5 w-3.5 text-sky-400" aria-hidden="true" />
    ) : (
      <ArrowDown className="h-3.5 w-3.5 text-sky-400" aria-hidden="true" />
    );
  };

  return (
    <section className="space-y-4">
      {/* フィルタバー */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/90 p-4">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
          <div className="relative md:col-span-4">
            <label htmlFor="song-search-input" className="sr-only">
              曲名・アーティスト検索
            </label>
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <input
              id="song-search-input"
              type="search"
              enterKeyHint="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="曲名・アーティスト名で検索..."
              className="w-full rounded-xl border border-slate-700 bg-slate-950 py-2 pl-9 pr-3 text-sm text-white placeholder-slate-500 focus:border-sky-500 focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1.5 md:col-span-3">
            {(['ALL', '16', '15+', '15'] as const).map((lv) => (
              <button
                key={lv}
                type="button"
                onClick={() => setLevelFilter(lv)}
                className={`rounded-lg px-2.5 py-1.5 text-xs font-bold transition ${
                  levelFilter === lv
                    ? 'bg-sky-500 text-slate-950'
                    : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                }`}
              >
                {lv === 'ALL' ? '全Lv' : `Lv.${lv}`}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-1.5 md:col-span-2">
            {(['ALL', 'MASTER', 'ULTIMA'] as const).map((df) => (
              <button
                key={df}
                type="button"
                onClick={() => setDiffFilter(df)}
                className={`rounded-lg px-2.5 py-1.5 text-xs font-bold transition ${
                  diffFilter === df
                    ? 'bg-indigo-500 text-white'
                    : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                }`}
              >
                {df === 'ALL' ? '全難易度' : df === 'MASTER' ? 'MAS' : 'ULT'}
              </button>
            ))}
          </div>

          <div className="md:col-span-3">
            <label htmlFor="rank-range-select" className="sr-only">
              順位帯フィルタ
            </label>
            <select
              id="rank-range-select"
              value={rankFilter}
              onChange={(e) => setRankFilter(e.target.value as RankFilter)}
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs font-semibold text-slate-200 focus:border-sky-500 focus:outline-none"
            >
              <option value="ALL">すべて表示 ({records.length})</option>
              <option value="RANKED_IN">TOP 100 ランクインのみ</option>
              <option value="TOP1">全国1位のみ</option>
              <option value="TOP10">TOP 10 以内</option>
              <option value="TOP50">TOP 50 以内</option>
              <option value="OUT_ONLY">100位圏外のみ（ボーダー狙い）</option>
              <option value="PLAYED_ONLY">未プレイを除外</option>
            </select>
          </div>
        </div>

        <div className="mt-3 flex items-center justify-between text-xs text-slate-400">
          <span>該当: {filteredAndSorted.length} 譜面</span>
          <span>行をクリックすると順位・スコアの推移グラフを表示します</span>
        </div>
      </div>

      {/* スクリーンリーダー向けソート通知領域 (Modern Web Guidance 準拠) */}
      <div role="status" className="sr-status-region">
        {sortAnnouncement}
      </div>

      {/* レスポンシブ＆ソート対応データテーブル */}
      <div
        tabIndex={0}
        role="region"
        aria-labelledby={captionId}
        className="table-container-region max-h-[75vh] overflow-auto rounded-2xl border border-slate-800 bg-slate-900/90 shadow-xl"
      >
        <table className="w-full min-w-[780px] border-separate border-spacing-0 text-left text-sm">
          <caption id={captionId} className="sr-status-region">
            対象譜面（Lv.15 / 15+ / 16）の全国ランキング順位一覧
          </caption>
          <thead className="sticky top-0 z-10 bg-slate-950/95 backdrop-blur">
            <tr className="border-b border-slate-800 text-xs font-bold uppercase tracking-wider text-slate-400">
              <th
                scope="col"
                aria-sort={sortCol === 'rank' ? sortDir : undefined}
                className="border-b border-slate-800 p-0"
              >
                <button
                  type="button"
                  aria-description="Sortable"
                  onClick={() => handleSort('rank', '全国順位')}
                  className="flex min-h-[42px] w-full items-center gap-1.5 px-4 py-3 text-left hover:text-white focus-visible:outline-2 focus-visible:outline-sky-400"
                >
                  <span>全国順位</span>
                  {renderSortIcon('rank')}
                </button>
              </th>

              <th
                scope="col"
                aria-sort={sortCol === 'diff' ? sortDir : undefined}
                className="border-b border-slate-800 p-0"
              >
                <button
                  type="button"
                  aria-description="Sortable"
                  onClick={() => handleSort('diff', '前回比')}
                  className="flex min-h-[42px] w-full items-center gap-1.5 px-3 py-3 text-left hover:text-white focus-visible:outline-2 focus-visible:outline-sky-400"
                >
                  <span>前回比</span>
                  {renderSortIcon('diff')}
                </button>
              </th>

              <th
                scope="col"
                aria-sort={sortCol === 'title' ? sortDir : undefined}
                className="border-b border-slate-800 p-0"
              >
                <button
                  type="button"
                  aria-description="Sortable"
                  onClick={() => handleSort('title', '楽曲名')}
                  className="flex min-h-[42px] w-full items-center gap-1.5 px-3 py-3 text-left hover:text-white focus-visible:outline-2 focus-visible:outline-sky-400"
                >
                  <span>楽曲</span>
                  {renderSortIcon('title')}
                </button>
              </th>

              <th
                scope="col"
                aria-sort={sortCol === 'level' ? sortDir : undefined}
                className="border-b border-slate-800 p-0"
              >
                <button
                  type="button"
                  aria-description="Sortable"
                  onClick={() => handleSort('level', 'レベル・定数')}
                  className="flex min-h-[42px] w-full items-center gap-1.5 px-3 py-3 text-left hover:text-white focus-visible:outline-2 focus-visible:outline-sky-400"
                >
                  <span>Lv / 定数</span>
                  {renderSortIcon('level')}
                </button>
              </th>

              <th
                scope="col"
                aria-sort={sortCol === 'score' ? sortDir : undefined}
                className="border-b border-slate-800 p-0"
              >
                <button
                  type="button"
                  aria-description="Sortable"
                  onClick={() => handleSort('score', 'ハイスコア')}
                  className="flex min-h-[42px] w-full items-center justify-end gap-1.5 px-3 py-3 text-right hover:text-white focus-visible:outline-2 focus-visible:outline-sky-400"
                >
                  <span>HIGH SCORE</span>
                  {renderSortIcon('score')}
                </button>
              </th>

              <th
                scope="col"
                aria-sort={sortCol === 'borderDiff' ? sortDir : undefined}
                className="border-b border-slate-800 p-0"
              >
                <button
                  type="button"
                  aria-description="Sortable"
                  onClick={() => handleSort('borderDiff', '100位ボーダー')}
                  className="flex min-h-[42px] w-full items-center justify-end gap-1.5 px-3 py-3 text-right hover:text-white focus-visible:outline-2 focus-visible:outline-sky-400"
                >
                  <span>100枠目ボーダー</span>
                  {renderSortIcon('borderDiff')}
                </button>
              </th>

              <th
                scope="col"
                aria-sort={sortCol === 'ajcCount' ? sortDir : undefined}
                className="border-b border-slate-800 p-0"
              >
                <button
                  type="button"
                  aria-description="Sortable"
                  onClick={() => handleSort('ajcCount', 'TOP100理論値数')}
                  className="flex min-h-[42px] w-full items-center justify-end gap-1.5 px-3 py-3 text-right hover:text-white focus-visible:outline-2 focus-visible:outline-sky-400"
                >
                  <span>理論値人数</span>
                  {renderSortIcon('ajcCount')}
                </button>
              </th>

              <th scope="col" className="border-b border-slate-800 px-3 py-3 text-center">
                推移
              </th>
            </tr>
          </thead>

          <tbody className="divide-y divide-slate-800/70">
            {filteredAndSorted.length === 0 ? (
              <tr>
                <td colSpan={8} className="px-4 py-12 text-center text-slate-400">
                  条件に一致する譜面がありません。フィルタ条件を変更してください。
                </td>
              </tr>
            ) : (
              filteredAndSorted.map((rec) => (
                <tr
                  key={rec.chartId}
                  onClick={() => onSelectChart(rec)}
                  className="cursor-pointer transition-colors hover:bg-slate-800/60"
                >
                  <td className="whitespace-nowrap px-4 py-3">
                    <div className="flex flex-col items-start gap-0.5">
                      {getRankBadge(rec.currentRank, rec.isOutOfRank, rec.highScore)}
                      {rec.bestEverRank !== null &&
                        (rec.currentRank === null || rec.bestEverRank < rec.currentRank) && (
                          <span className="text-[10px] text-slate-400">
                            最高 {rec.bestEverRank}位
                          </span>
                        )}
                    </div>
                  </td>

                  <td className="whitespace-nowrap px-3 py-3">{renderStatusDiff(rec)}</td>

                  <th scope="row" className="px-3 py-3 font-normal">
                    <div className="flex items-center gap-3">
                      <img
                        src={getJacketUrl(rec.imageId)}
                        alt=""
                        loading="lazy"
                        width={42}
                        height={42}
                        className="h-10 w-10 shrink-0 rounded-lg border border-slate-700/80 bg-slate-800 object-cover"
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`inline-block rounded px-1.5 py-0.5 text-[10px] font-black ${getDiffBadgeClass(
                              rec.difficulty
                            )}`}
                          >
                            {rec.difficulty === 'ULTIMA'
                              ? 'ULT'
                              : rec.difficulty === 'MASTER'
                                ? 'MAS'
                                : 'EXP'}
                          </span>
                          <span className="truncate font-bold text-white">{rec.title}</span>
                        </div>
                        <div className="truncate text-xs text-slate-400">{rec.artist}</div>
                      </div>
                    </div>
                  </th>

                  <td className="whitespace-nowrap px-3 py-3">
                    <div className="font-bold text-slate-200">Lv.{rec.levelLabel}</div>
                    {rec.constValue !== null && (
                      <div className="text-xs text-slate-400">定数 {rec.constValue.toFixed(1)}</div>
                    )}
                  </td>

                  <td className="whitespace-nowrap px-3 py-3 text-right">
                    <div className="font-mono font-bold text-white">
                      {rec.highScore > 0 ? formatScore(rec.highScore) : '--'}
                    </div>
                    <div className="flex items-center justify-end gap-1 text-[10px] font-bold">
                      {rec.comboLamp !== 'NONE' && (
                        <span
                          className={
                            rec.comboLamp === 'AJC'
                              ? 'text-amber-300'
                              : rec.comboLamp === 'AJ'
                                ? 'text-sky-300'
                                : 'text-emerald-300'
                          }
                        >
                          {rec.comboLamp}
                        </span>
                      )}
                      {rec.clearLamp !== 'NONE' && (
                        <span className="text-slate-400">{rec.clearLamp}</span>
                      )}
                    </div>
                  </td>

                  <td className="whitespace-nowrap px-3 py-3 text-right">
                    {rec.border100Score !== null ? (
                      <div>
                        <div className="font-mono text-xs text-slate-300">
                          {formatScore(rec.border100Score)}
                        </div>
                        {rec.pointsToBorder !== null && rec.pointsToBorder > 0 ? (
                          <div className="text-[11px] font-bold text-amber-300">
                            あと +{formatScore(rec.pointsToBorder)}
                          </div>
                        ) : rec.currentRank !== null ? (
                          <div className="text-[10px] text-slate-500">
                            ({rec.border100Rank ?? 100}位枠)
                          </div>
                        ) : null}
                      </div>
                    ) : (
                      <span className="text-xs text-slate-600">--</span>
                    )}
                  </td>

                  <td className="whitespace-nowrap px-3 py-3 text-right">
                    {rec.top100AjcCount !== null ? (
                      <span className="font-mono text-xs font-semibold text-slate-300">
                        {rec.top100AjcCount >= 100 ? '100+' : `${rec.top100AjcCount}人`}
                      </span>
                    ) : (
                      <span className="text-xs text-slate-600">--</span>
                    )}
                  </td>

                  <td className="whitespace-nowrap px-3 py-3 text-center">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectChart(rec);
                      }}
                      aria-label={`${rec.title} のランキング推移グラフを表示`}
                      className="inline-flex items-center justify-center rounded-lg border border-slate-700 bg-slate-800 p-2 text-sky-300 transition hover:border-sky-400 hover:bg-sky-500/15"
                    >
                      <LineChartIcon className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
