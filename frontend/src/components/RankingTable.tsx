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

type RankFilter =
  | 'ALL'
  | 'RANKED_IN'
  | 'TOP1'
  | 'TOP10'
  | 'TOP50'
  | 'OUT_ONLY'
  | 'UNPLAYED_ONLY';

const jaCollator = new Intl.Collator('ja', { numeric: true, sensitivity: 'base' });

function isOutOfRankPlayed(rec: ChartRankingRecord): boolean {
  return rec.currentRank === null && (rec.isOutOfRank || rec.highScore > 0);
}

function isUnplayedChart(rec: ChartRankingRecord): boolean {
  return rec.currentRank === null && !rec.isOutOfRank && rec.highScore === 0;
}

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

function getRankBadge(rec: ChartRankingRecord) {
  if (rec.currentRank !== null) {
    if (rec.currentRank === 1) {
      return (
        <span className="inline-flex items-center rounded-lg bg-gradient-to-r from-amber-400 to-yellow-300 px-2.5 py-1 text-sm font-black text-slate-950 shadow-sm shadow-amber-400/30">
          1位
        </span>
      );
    }
    if (rec.currentRank <= 10) {
      return (
        <span className="inline-flex items-center rounded-lg border border-amber-400/50 bg-amber-500/15 px-2.5 py-1 text-sm font-black text-amber-200">
          {rec.currentRank}位
        </span>
      );
    }
    return (
      <span className="inline-flex items-center rounded-lg border border-sky-400/40 bg-sky-500/15 px-2.5 py-1 text-sm font-extrabold text-sky-200">
        {rec.currentRank}位
      </span>
    );
  }

  if (isOutOfRankPlayed(rec)) {
    return (
      <span className="inline-flex items-center rounded-lg border border-rose-500/35 bg-rose-500/10 px-2.5 py-1 text-xs font-bold text-rose-200">
        圏外
      </span>
    );
  }

  return (
    <span className="inline-flex items-center rounded-lg border border-slate-800 bg-slate-900 px-2 py-1 text-xs text-slate-500">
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
  if (rec.prevHighScore !== null && rec.highScore > rec.prevHighScore) {
    return (
      <span className="text-xs font-bold text-emerald-400">
        +{formatScore(rec.highScore - rec.prevHighScore)}
      </span>
    );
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
      nextDir = col === 'score' || col === 'level' || col === 'diff' ? 'descending' : 'ascending';
    }
    setSortCol(col);
    setSortDir(nextDir);
    setSortAnnouncement(
      `${label}で${nextDir === 'ascending' ? '昇順' : '降順'}に並び替えました`
    );
  };

  // 全レベル合計での圏外譜面数（選択中のレベルに圏外が0件のときの案内用）
  const totalOutAcrossAllLevels = useMemo(
    () => records.filter((r) => isOutOfRankPlayed(r)).length,
    [records]
  );

  // 現在の検索語・レベル・難易度フィルタに合致するベースリストと各順位帯のリアルタイム件数
  const baseMatched = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return records.filter((r) => {
      if (levelFilter !== 'ALL' && r.levelLabel !== levelFilter) return false;
      if (diffFilter !== 'ALL' && r.difficulty !== diffFilter) return false;
      if (q) {
        const hitTitle = r.title.toLowerCase().includes(q);
        const hitArtist = (r.artist || '').toLowerCase().includes(q);
        if (!hitTitle && !hitArtist) return false;
      }
      return true;
    });
  }, [records, searchQuery, levelFilter, diffFilter]);

  const scopeCounts = useMemo(() => {
    let rankedIn = 0;
    let top1 = 0;
    let top10 = 0;
    let top50 = 0;
    let outOfRank = 0;
    let unplayed = 0;

    for (const r of baseMatched) {
      if (r.currentRank !== null) {
        rankedIn++;
        if (r.currentRank === 1) top1++;
        if (r.currentRank <= 10) top10++;
        if (r.currentRank <= 50) top50++;
      } else if (isOutOfRankPlayed(r)) {
        outOfRank++;
      } else {
        unplayed++;
      }
    }

    return {
      all: baseMatched.length,
      rankedIn,
      top1,
      top10,
      top50,
      outOfRank,
      unplayed,
    };
  }, [baseMatched]);

  const filteredAndSorted = useMemo(() => {
    const filtered = baseMatched.filter((r) => {
      if (rankFilter === 'RANKED_IN') return r.currentRank !== null;
      if (rankFilter === 'TOP1') return r.currentRank === 1;
      if (rankFilter === 'TOP10') return r.currentRank !== null && r.currentRank <= 10;
      if (rankFilter === 'TOP50') return r.currentRank !== null && r.currentRank <= 50;
      if (rankFilter === 'OUT_ONLY') return isOutOfRankPlayed(r);
      if (rankFilter === 'UNPLAYED_ONLY') return isUnplayedChart(r);
      return true;
    });

    const factor = sortDir === 'ascending' ? 1 : -1;

    return [...filtered].sort((a, b) => {
      if (sortCol === 'rank') {
        // 未プレイ譜面は昇順・降順どちらでも常に末尾に配置し、降順(↓)クリック時は「圏外(プレイ済) → 100位 → 1位」の順で見やすく表示する
        const aUnplayed = isUnplayedChart(a);
        const bUnplayed = isUnplayedChart(b);
        if (aUnplayed !== bUnplayed) return aUnplayed ? 1 : -1;

        const ra = a.currentRank ?? 999;
        const rb = b.currentRank ?? 999;
        if (ra !== rb) return factor * (ra - rb);

        // 同じ順位（特に圏外同士）は 100枠目ボーダーまでの点差が小さい順 → ハイスコアが高い順で並べる
        const ba = a.pointsToBorder ?? 9999999;
        const bb = b.pointsToBorder ?? 9999999;
        if (ba !== bb) return ba - bb;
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
        if (ba !== bb) return factor * (ba - bb);
        return b.highScore - a.highScore;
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
  }, [baseMatched, rankFilter, sortCol, sortDir]);

  const visibleSummary = useMemo(() => {
    let ranked = 0;
    let out = 0;
    let unplayed = 0;
    for (const r of filteredAndSorted) {
      if (r.currentRank !== null) ranked++;
      else if (isOutOfRankPlayed(r)) out++;
      else unplayed++;
    }
    return { ranked, out, unplayed };
  }, [filteredAndSorted]);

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

  const rankFilterTabs: Array<{
    value: RankFilter;
    label: string;
    count: number;
    activeClass: string;
    hidden?: boolean;
  }> = [
    {
      value: 'ALL',
      label: 'すべて（圏外含む）',
      count: scopeCounts.all,
      activeClass: 'bg-sky-500 text-slate-950',
    },
    {
      value: 'RANKED_IN',
      label: 'TOP100',
      count: scopeCounts.rankedIn,
      activeClass: 'bg-sky-500 text-slate-950',
    },
    {
      value: 'TOP1',
      label: '1位',
      count: scopeCounts.top1,
      activeClass: 'bg-amber-400 text-slate-950',
    },
    {
      value: 'TOP10',
      label: 'TOP10',
      count: scopeCounts.top10,
      activeClass: 'bg-amber-500/80 text-slate-950',
    },
    {
      value: 'TOP50',
      label: 'TOP50',
      count: scopeCounts.top50,
      activeClass: 'bg-indigo-500 text-white',
    },
    {
      value: 'OUT_ONLY',
      label: '100位圏外',
      count: scopeCounts.outOfRank,
      activeClass: 'bg-rose-500 text-white',
    },
    {
      value: 'UNPLAYED_ONLY',
      label: '未プレイ',
      count: scopeCounts.unplayed,
      activeClass: 'bg-slate-600 text-white',
      hidden: scopeCounts.unplayed === 0 && rankFilter !== 'UNPLAYED_ONLY',
    },
  ];

  return (
    <section className="space-y-4">
      {/* フィルタバー */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/90 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative min-w-[240px] flex-1">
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

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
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

            <div className="flex flex-wrap items-center gap-1.5">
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
          </div>
        </div>

        {/* 順位帯・圏外ワンクリック切替フィルタ */}
        <div className="flex flex-wrap items-center gap-1.5 border-t border-slate-800/80 pt-3">
          {rankFilterTabs
            .filter((t) => !t.hidden)
            .map((tab) => {
              const isActive = rankFilter === tab.value;
              const isOutTab = tab.value === 'OUT_ONLY';
              return (
                <button
                  key={tab.value}
                  type="button"
                  onClick={() => setRankFilter(tab.value)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                    isActive
                      ? tab.activeClass
                      : isOutTab
                        ? 'border border-rose-500/30 bg-rose-950/30 text-rose-200 hover:bg-rose-900/40'
                        : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                  }`}
                >
                  <span>{tab.label}</span>
                  <span
                    className={`rounded px-1.5 py-0.2 font-mono text-[11px] ${
                      isActive ? 'bg-black/20' : 'bg-slate-950/60 text-slate-400'
                    }`}
                  >
                    {tab.count}
                  </span>
                </button>
              );
            })}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
          <span>
            表示中: <b className="text-slate-200">{filteredAndSorted.length}</b> 譜面（TOP100:{' '}
            <b className="text-sky-300">{visibleSummary.ranked}</b> / 100位圏外:{' '}
            <b className="text-rose-300">{visibleSummary.out}</b>
            {visibleSummary.unplayed > 0 ? ` / 未プレイ: ${visibleSummary.unplayed}` : ''}）
          </span>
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
            対象譜面（Lv.15 / 15+ / 16）の全国ランキング順位一覧（圏外譜面を含む）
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
                  {rankFilter === 'OUT_ONLY' &&
                  levelFilter !== 'ALL' &&
                  scopeCounts.outOfRank === 0 ? (
                    <div className="space-y-3">
                      <p>
                        選択中の <b className="text-white">Lv.{levelFilter}</b> には圏外の譜面はありません（全{' '}
                        {scopeCounts.rankedIn} 譜面が TOP100 にランクイン中です）。
                      </p>
                      {totalOutAcrossAllLevels > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setLevelFilter('ALL');
                            setDiffFilter('ALL');
                          }}
                          className="rounded-xl bg-rose-500/20 px-4 py-2 text-xs font-bold text-rose-200 transition hover:bg-rose-500/30"
                        >
                          全Lvの100位圏外譜面（{totalOutAcrossAllLevels}譜面）を表示する
                        </button>
                      )}
                    </div>
                  ) : (
                    '条件に一致する譜面がありません。フィルタ条件を変更してください。'
                  )}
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
                      {getRankBadge(rec)}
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
                        {isOutOfRankPlayed(rec) && rec.pointsToBorder !== null ? (
                          rec.pointsToBorder > 0 ? (
                            <div className="text-[11px] font-bold text-amber-300">
                              あと +{formatScore(rec.pointsToBorder)}
                            </div>
                          ) : (
                            <div className="text-[11px] font-bold text-amber-300">
                              同点圏外 (あと +1)
                            </div>
                          )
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
