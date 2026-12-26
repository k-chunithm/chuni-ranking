import { useId, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  FolderHeart,
  LineChart as LineChartIcon,
  Pencil,
  Plus,
  Search,
} from 'lucide-react';
import { getJacketUrl } from '../lib/api';
import type {
  ChartRankingRecord,
  Difficulty,
  LevelLabel,
  UserChartList,
} from '../lib/types';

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
  | 'OUT_TOP10'
  | 'OUT_TOP30'
  | 'OUT_TOP50'
  | 'OUT_TOP100';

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

function formatShortClearLamp(lamp: string): string {
  switch (lamp) {
    case 'CATASTROPHY':
      return 'CTS';
    case 'ABSOLUTE':
      return 'ABS';
    case 'BRAVE':
      return 'BRV';
    case 'HARD':
      return 'HRD';
    case 'CLEAR':
      return 'CLR';
    case 'FAILED':
      return 'FLD';
    default:
      return lamp;
  }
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
        <span className="inline-flex items-center whitespace-nowrap rounded-md bg-gradient-to-r from-amber-400 to-yellow-300 px-2 py-0.5 text-xs font-black text-slate-950 shadow-sm shadow-amber-400/30 sm:rounded-lg sm:px-2.5 sm:py-1 sm:text-sm">
          1位
        </span>
      );
    }
    if (rec.currentRank <= 10) {
      return (
        <span className="inline-flex items-center whitespace-nowrap rounded-md border border-amber-400/50 bg-amber-500/15 px-2 py-0.5 text-xs font-black text-amber-200 sm:rounded-lg sm:px-2.5 sm:py-1 sm:text-sm">
          {rec.currentRank}位
        </span>
      );
    }
    return (
      <span className="inline-flex items-center whitespace-nowrap rounded-md border border-sky-400/40 bg-sky-500/15 px-2 py-0.5 text-xs font-extrabold text-sky-200 sm:rounded-lg sm:px-2.5 sm:py-1 sm:text-sm">
        {rec.currentRank}位
      </span>
    );
  }

  if (isOutOfRankPlayed(rec)) {
    return (
      <span className="inline-flex items-center whitespace-nowrap rounded-md border border-rose-500/35 bg-rose-500/10 px-2 py-0.5 text-[11px] font-bold text-rose-200 sm:rounded-lg sm:px-2.5 sm:py-1 sm:text-xs">
        圏外
      </span>
    );
  }

  return (
    <span className="inline-flex items-center whitespace-nowrap rounded-md border border-slate-800 bg-slate-900 px-1.5 py-0.5 text-[11px] text-slate-500 sm:rounded-lg sm:px-2 sm:py-1 sm:text-xs">
      未プレイ
    </span>
  );
}

function renderCompactStatusSub(rec: ChartRankingRecord) {
  if (rec.statusChange === 'NEW_IN') {
    return (
      <span className="inline-block whitespace-nowrap rounded bg-emerald-500/20 px-1.5 py-0.5 text-[9px] font-bold leading-none text-emerald-300 sm:text-[10px]">
        NEW IN
      </span>
    );
  }
  if (rec.statusChange === 'DROPPED_OUT') {
    return (
      <span className="inline-block whitespace-nowrap rounded bg-rose-500/20 px-1.5 py-0.5 text-[9px] font-bold leading-none text-rose-300 sm:text-[10px]">
        圏外落ち
      </span>
    );
  }
  if (rec.rankDiff !== null && rec.rankDiff > 0) {
    return (
      <span className="inline-flex items-center gap-0.5 whitespace-nowrap text-[10px] font-bold leading-none text-emerald-400 sm:text-xs">
        <ArrowUp className="h-3 w-3" aria-hidden="true" />+{rec.rankDiff}
      </span>
    );
  }
  if (rec.rankDiff !== null && rec.rankDiff < 0) {
    return (
      <span className="inline-flex items-center gap-0.5 whitespace-nowrap text-[10px] font-bold leading-none text-rose-400 sm:text-xs">
        <ArrowDown className="h-3 w-3" aria-hidden="true" />
        {rec.rankDiff}
      </span>
    );
  }
  if (rec.bestEverRank !== null && (rec.currentRank === null || rec.bestEverRank < rec.currentRank)) {
    return (
      <span className="whitespace-nowrap text-[9px] leading-none text-slate-400 sm:text-[10px]">
        最高{rec.bestEverRank}位
      </span>
    );
  }
  if (rec.currentRank !== null) {
    return <span className="text-[10px] font-semibold leading-none text-slate-500">±0</span>;
  }
  if (rec.prevHighScore !== null && rec.highScore > rec.prevHighScore) {
    return (
      <span className="whitespace-nowrap text-[10px] font-bold leading-none text-emerald-400">
        +{formatScore(rec.highScore - rec.prevHighScore)}
      </span>
    );
  }
  return null;
}

export function RankingTable({
  records,
  onSelectChart,
  customLists,
  selectedListId = null,
  onSelectList,
  onCreateList,
  onEditList,
}: {
  records: ChartRankingRecord[];
  onSelectChart: (chart: ChartRankingRecord) => void;
  customLists?: UserChartList[];
  selectedListId?: string | null;
  onSelectList?: (listId: string | null) => void;
  onCreateList?: () => void;
  onEditList?: (list: UserChartList) => void;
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

  const matchesRankFilter = (r: ChartRankingRecord, filter: RankFilter): boolean => {
    if (filter === 'OUT_TOP10') return r.currentRank === null || r.currentRank > 10;
    if (filter === 'OUT_TOP30') return r.currentRank === null || r.currentRank > 30;
    if (filter === 'OUT_TOP50') return r.currentRank === null || r.currentRank > 50;
    if (filter === 'OUT_TOP100') return r.currentRank === null;
    return true;
  };

  const activeCustomList = useMemo(
    () =>
      selectedListId && customLists
        ? customLists.find((l) => l.id === selectedListId) ?? null
        : null,
    [customLists, selectedListId]
  );

  const listScopedRecords = useMemo(() => {
    if (!activeCustomList) return records;
    const idSet = new Set(activeCustomList.chartIds);
    return records.filter((r) => idSet.has(r.chartId));
  }, [records, activeCustomList]);

  const totalForCurrentRankFilterAllLevels = useMemo(
    () => listScopedRecords.filter((r) => matchesRankFilter(r, rankFilter)).length,
    [listScopedRecords, rankFilter]
  );

  const baseMatched = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return listScopedRecords.filter((r) => {
      if (levelFilter !== 'ALL' && r.levelLabel !== levelFilter) return false;
      if (diffFilter !== 'ALL' && r.difficulty !== diffFilter) return false;
      if (q) {
        const hitTitle = r.title.toLowerCase().includes(q);
        const hitArtist = (r.artist || '').toLowerCase().includes(q);
        if (!hitTitle && !hitArtist) return false;
      }
      return true;
    });
  }, [listScopedRecords, searchQuery, levelFilter, diffFilter]);

  const scopeCounts = useMemo(() => {
    let outTop10 = 0;
    let outTop30 = 0;
    let outTop50 = 0;
    let outTop100 = 0;

    for (const r of baseMatched) {
      if (r.currentRank === null || r.currentRank > 10) outTop10++;
      if (r.currentRank === null || r.currentRank > 30) outTop30++;
      if (r.currentRank === null || r.currentRank > 50) outTop50++;
      if (r.currentRank === null) outTop100++;
    }

    return {
      all: baseMatched.length,
      outTop10,
      outTop30,
      outTop50,
      outTop100,
    };
  }, [baseMatched]);

  const filteredAndSorted = useMemo(() => {
    const filtered = baseMatched.filter((r) => matchesRankFilter(r, rankFilter));

    const factor = sortDir === 'ascending' ? 1 : -1;

    return [...filtered].sort((a, b) => {
      if (sortCol === 'rank') {
        const aUnplayed = isUnplayedChart(a);
        const bUnplayed = isUnplayedChart(b);
        if (aUnplayed !== bUnplayed) return aUnplayed ? 1 : -1;

        const ra = a.currentRank ?? 999;
        const rb = b.currentRank ?? 999;
        if (ra !== rb) return factor * (ra - rb);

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
        const fallbackConst = (code: number) =>
          code === 24 ? 16.0 : code === 23 ? 15.5 : 15.0;
        const la = a.constValue ?? fallbackConst(a.levelCode);
        const lb = b.constValue ?? fallbackConst(b.levelCode);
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
      return <ArrowUpDown className="h-3 w-3 shrink-0 opacity-40 sm:h-3.5 sm:w-3.5" aria-hidden="true" />;
    }
    return sortDir === 'ascending' ? (
      <ArrowUp className="h-3 w-3 shrink-0 text-sky-400 sm:h-3.5 sm:w-3.5" aria-hidden="true" />
    ) : (
      <ArrowDown className="h-3 w-3 shrink-0 text-sky-400 sm:h-3.5 sm:w-3.5" aria-hidden="true" />
    );
  };

  const rankFilterTabs: Array<{
    value: RankFilter;
    label: string;
    count: number;
    activeClass: string;
  }> = [
    {
      value: 'ALL',
      label: 'すべて（圏外含む）',
      count: scopeCounts.all,
      activeClass: 'bg-sky-500 text-slate-950',
    },
    {
      value: 'OUT_TOP10',
      label: 'TOP10圏外',
      count: scopeCounts.outTop10,
      activeClass: 'bg-amber-400 text-slate-950',
    },
    {
      value: 'OUT_TOP30',
      label: 'TOP30圏外',
      count: scopeCounts.outTop30,
      activeClass: 'bg-indigo-500 text-white',
    },
    {
      value: 'OUT_TOP50',
      label: 'TOP50圏外',
      count: scopeCounts.outTop50,
      activeClass: 'bg-violet-500 text-white',
    },
    {
      value: 'OUT_TOP100',
      label: '100位圏外',
      count: scopeCounts.outTop100,
      activeClass: 'bg-rose-500 text-white',
    },
  ];

  const cellDivider = 'border-r border-slate-800/90 last:border-r-0';

  return (
    <section className="space-y-3 sm:space-y-4">
      {/* フィルタバー */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/90 p-3.5 sm:p-4 space-y-3">
        {/* マイリスト選択・作成バー (マイページ利用時) */}
        {customLists !== undefined && onSelectList && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 pb-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="mr-1 inline-flex items-center gap-1 text-xs font-bold text-slate-400">
                <FolderHeart className="h-3.5 w-3.5 text-sky-400" aria-hidden="true" />
                <span>リスト:</span>
              </span>

              <button
                type="button"
                onClick={() => onSelectList(null)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-bold transition ${
                  activeCustomList === null
                    ? 'bg-sky-500 text-slate-950'
                    : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                }`}
              >
                <span>全譜面</span>
                <span
                  className={`rounded px-1.5 font-mono text-[11px] ${
                    activeCustomList === null ? 'bg-black/20' : 'bg-slate-950/60 text-slate-400'
                  }`}
                >
                  {records.length}
                </span>
              </button>

              {customLists.map((list) => {
                const isSelected = activeCustomList?.id === list.id;
                return (
                  <button
                    key={list.id}
                    type="button"
                    onClick={() => onSelectList(isSelected ? null : list.id)}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-bold transition ${
                      isSelected
                        ? 'bg-emerald-400 text-slate-950 shadow-sm shadow-emerald-400/20'
                        : 'border border-slate-700/80 bg-slate-800/90 text-slate-200 hover:border-emerald-500/40 hover:bg-slate-800'
                    }`}
                  >
                    <span className="max-w-[150px] truncate">{list.name}</span>
                    <span
                      className={`rounded px-1.5 font-mono text-[11px] ${
                        isSelected ? 'bg-black/20' : 'bg-slate-950/60 text-slate-400'
                      }`}
                    >
                      {list.chartIds.length}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {activeCustomList && onEditList && (
                <button
                  type="button"
                  onClick={() => onEditList(activeCustomList)}
                  className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1.5 text-xs font-bold text-emerald-200 transition hover:bg-emerald-500/25"
                >
                  <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>リストの曲を編集</span>
                </button>
              )}

              {onCreateList && (
                <button
                  type="button"
                  onClick={onCreateList}
                  className="inline-flex items-center gap-1 rounded-lg border border-sky-500/40 bg-sky-500/10 px-2.5 py-1.5 text-xs font-bold text-sky-300 transition hover:bg-sky-500/20"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>リスト作成</span>
                </button>
              )}
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2.5 sm:gap-3">
          <div className="relative min-w-[200px] flex-1">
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
            <div className="flex flex-wrap items-center gap-1">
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

            <div className="flex flex-wrap items-center gap-1">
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
          {rankFilterTabs.map((tab) => {
            const isActive = rankFilter === tab.value;
            const isOut100Tab = tab.value === 'OUT_TOP100';
            return (
              <button
                key={tab.value}
                type="button"
                onClick={() => setRankFilter(tab.value)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-bold transition sm:px-3 ${
                  isActive
                    ? tab.activeClass
                    : isOut100Tab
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
          <div className="flex flex-wrap items-center gap-2">
            <span>
              表示中: <b className="text-slate-200">{filteredAndSorted.length}</b> 譜面（TOP100:{' '}
              <b className="text-sky-300">{visibleSummary.ranked}</b> / 圏外:{' '}
              <b className="text-rose-300">{visibleSummary.out}</b>
              {visibleSummary.unplayed > 0 ? ` / 未プレイ: ${visibleSummary.unplayed}` : ''}）
            </span>
            <button
              type="button"
              onClick={() => handleSort('diff', '前回比')}
              className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-bold transition ${
                sortCol === 'diff'
                  ? 'border-sky-500/50 bg-sky-500/15 text-sky-300'
                  : 'border-slate-700 bg-slate-800/80 text-slate-300 hover:bg-slate-800'
              }`}
            >
              <span>前回比順</span>
              {renderSortIcon('diff')}
            </button>
          </div>
          <span className="text-[11px] sm:text-xs">行タップで推移グラフを表示</span>
        </div>
      </div>

      {/* スクリーンリーダー向けソート通知領域 */}
      <div role="status" className="sr-status-region">
        {sortAnnouncement}
      </div>

      {/* レスポンシブ＆コンパクト対応データテーブル */}
      <div
        tabIndex={0}
        role="region"
        aria-labelledby={captionId}
        className="table-container-region max-h-[75vh] overflow-auto rounded-2xl border border-slate-800 bg-slate-900/90 shadow-xl"
      >
        <table className="w-full min-w-[490px] border-separate border-spacing-0 text-left text-xs sm:min-w-[680px] sm:text-sm">
          <caption id={captionId} className="sr-status-region">
            対象譜面（Lv.15 / 15+ / 16）の全国ランキング順位一覧（圏外譜面を含む）
          </caption>
          <thead className="sticky top-0 z-10 bg-slate-950/95 backdrop-blur">
            <tr className="text-[11px] font-bold tracking-wide text-slate-400 sm:text-xs">
              <th
                scope="col"
                aria-sort={sortCol === 'rank' ? sortDir : undefined}
                className={`whitespace-nowrap border-b border-slate-800 p-0 ${cellDivider}`}
              >
                <button
                  type="button"
                  aria-description="Sortable"
                  onClick={() => handleSort('rank', '全国順位')}
                  className="flex min-h-[38px] w-full items-center justify-center gap-1 px-2 py-2.5 text-center hover:text-white focus-visible:outline-2 focus-visible:outline-sky-400 sm:min-h-[42px] sm:px-3 sm:py-3"
                >
                  <span className="sm:hidden">順位</span>
                  <span className="hidden sm:inline">全国順位</span>
                  {renderSortIcon('rank')}
                </button>
              </th>

              <th
                scope="col"
                aria-sort={sortCol === 'title' ? sortDir : undefined}
                className={`whitespace-nowrap border-b border-slate-800 p-0 ${cellDivider}`}
              >
                <button
                  type="button"
                  aria-description="Sortable"
                  onClick={() => handleSort('title', '楽曲名')}
                  className="flex min-h-[38px] w-full items-center gap-1 px-2 py-2.5 text-left hover:text-white focus-visible:outline-2 focus-visible:outline-sky-400 sm:min-h-[42px] sm:px-3 sm:py-3"
                >
                  <span>楽曲</span>
                  {renderSortIcon('title')}
                </button>
              </th>

              <th
                scope="col"
                aria-sort={sortCol === 'level' ? sortDir : undefined}
                className={`whitespace-nowrap border-b border-slate-800 p-0 ${cellDivider}`}
              >
                <button
                  type="button"
                  aria-description="Sortable"
                  onClick={() => handleSort('level', 'レベル・定数')}
                  className="flex min-h-[38px] w-full items-center justify-center gap-1 px-1.5 py-2.5 text-center hover:text-white focus-visible:outline-2 focus-visible:outline-sky-400 sm:min-h-[42px] sm:px-3 sm:py-3"
                >
                  <span>Lv / 定数</span>
                  {renderSortIcon('level')}
                </button>
              </th>

              <th
                scope="col"
                aria-sort={sortCol === 'score' ? sortDir : undefined}
                className={`whitespace-nowrap border-b border-slate-800 p-0 ${cellDivider}`}
              >
                <button
                  type="button"
                  aria-description="Sortable"
                  onClick={() => handleSort('score', 'ハイスコア')}
                  className="flex min-h-[38px] w-full items-center justify-end gap-1 px-2 py-2.5 text-right hover:text-white focus-visible:outline-2 focus-visible:outline-sky-400 sm:min-h-[42px] sm:px-3 sm:py-3"
                >
                  <span className="sm:hidden">SCORE</span>
                  <span className="hidden sm:inline">HIGH SCORE</span>
                  {renderSortIcon('score')}
                </button>
              </th>

              <th
                scope="col"
                aria-sort={sortCol === 'borderDiff' ? sortDir : undefined}
                className={`whitespace-nowrap border-b border-slate-800 p-0 ${cellDivider}`}
              >
                <button
                  type="button"
                  aria-description="Sortable"
                  onClick={() => handleSort('borderDiff', '100位ボーダー')}
                  className="flex min-h-[38px] w-full items-center justify-end gap-1 px-2 py-2.5 text-right hover:text-white focus-visible:outline-2 focus-visible:outline-sky-400 sm:min-h-[42px] sm:px-3 sm:py-3"
                >
                  <span className="sm:hidden">100枠目</span>
                  <span className="hidden sm:inline">100枠目ボーダー</span>
                  {renderSortIcon('borderDiff')}
                </button>
              </th>

              <th
                scope="col"
                aria-sort={sortCol === 'ajcCount' ? sortDir : undefined}
                className={`whitespace-nowrap border-b border-slate-800 p-0 ${cellDivider}`}
              >
                <button
                  type="button"
                  aria-description="Sortable"
                  onClick={() => handleSort('ajcCount', 'TOP100理論値数')}
                  className="flex min-h-[38px] w-full items-center justify-end gap-1 px-1.5 py-2.5 text-right hover:text-white focus-visible:outline-2 focus-visible:outline-sky-400 sm:min-h-[42px] sm:px-3 sm:py-3"
                >
                  <span className="sm:hidden">理論値</span>
                  <span className="hidden sm:inline">理論値人数</span>
                  {renderSortIcon('ajcCount')}
                </button>
              </th>

              <th
                scope="col"
                className={`whitespace-nowrap border-b border-slate-800 px-1.5 py-2.5 text-center sm:px-2.5 sm:py-3 ${cellDivider}`}
              >
                推移
              </th>
            </tr>
          </thead>

          <tbody>
            {filteredAndSorted.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-4 py-12 text-center text-slate-400">
                  {activeCustomList && activeCustomList.chartIds.length === 0 ? (
                    <div className="space-y-3">
                      <p>
                        リスト「<b className="text-white">{activeCustomList.name}</b>」にはまだ曲が追加されていません。
                      </p>
                      {onEditList && (
                        <button
                          type="button"
                          onClick={() => onEditList(activeCustomList)}
                          className="rounded-xl bg-emerald-500/20 px-4 py-2 text-xs font-bold text-emerald-200 transition hover:bg-emerald-500/30"
                        >
                          このリストに曲を追加する
                        </button>
                      )}
                    </div>
                  ) : activeCustomList &&
                    listScopedRecords.length > 0 &&
                    (searchQuery || levelFilter !== 'ALL' || diffFilter !== 'ALL' || rankFilter !== 'ALL') ? (
                    <div className="space-y-3">
                      <p>
                        リスト「<b className="text-white">{activeCustomList.name}</b>」内に現在の絞り込み条件に一致する譜面がありません。
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setSearchQuery('');
                          setLevelFilter('ALL');
                          setDiffFilter('ALL');
                          setRankFilter('ALL');
                        }}
                        className="rounded-xl bg-sky-500/20 px-4 py-2 text-xs font-bold text-sky-200 transition hover:bg-sky-500/30"
                      >
                        絞り込みを解除してリスト内の全 {listScopedRecords.length} 譜面を表示する
                      </button>
                    </div>
                  ) : rankFilter !== 'ALL' && levelFilter !== 'ALL' ? (
                    <div className="space-y-3">
                      <p>
                        選択中の <b className="text-white">Lv.{levelFilter}</b> には{' '}
                        <b className="text-white">
                          {rankFilterTabs.find((t) => t.value === rankFilter)?.label}
                        </b>{' '}
                        に該当する譜面はありません。
                      </p>
                      {totalForCurrentRankFilterAllLevels > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setLevelFilter('ALL');
                            setDiffFilter('ALL');
                          }}
                          className="rounded-xl bg-sky-500/20 px-4 py-2 text-xs font-bold text-sky-200 transition hover:bg-sky-500/30"
                        >
                          全Lvの該当譜面（{totalForCurrentRankFilterAllLevels}譜面）を表示する
                        </button>
                      )}
                    </div>
                  ) : (
                    '条件に一致する譜面がありません。フィルタ条件を変更してください。'
                  )}
                </td>
              </tr>
            ) : (
              filteredAndSorted.map((rec) => {
                const subStatus = renderCompactStatusSub(rec);
                return (
                  <tr
                    key={rec.chartId}
                    onClick={() => onSelectChart(rec)}
                    className="cursor-pointer transition-colors hover:bg-slate-800/60"
                  >
                    {/* 全国順位 + 前回比 (統合コンパクトセル) */}
                    <td
                      className={`whitespace-nowrap border-b border-slate-800/70 px-1.5 py-2 text-center align-middle sm:px-3 sm:py-2.5 ${cellDivider}`}
                    >
                      <div className="flex flex-col items-center justify-center gap-1">
                        {getRankBadge(rec)}
                        {subStatus}
                      </div>
                    </td>

                    {/* 楽曲（スマホでは曲名・アーティスト名を ... 省略） */}
                    <th
                      scope="row"
                      className={`max-w-[148px] border-b border-slate-800/70 px-2 py-2 font-normal align-middle sm:max-w-[270px] sm:px-3 sm:py-2.5 lg:max-w-[360px] ${cellDivider}`}
                    >
                      <div className="flex min-w-0 items-center gap-1.5 sm:gap-3">
                        <img
                          src={getJacketUrl(rec.imageId)}
                          alt=""
                          loading="lazy"
                          width={40}
                          height={40}
                          className="h-7 w-7 shrink-0 rounded-md border border-slate-700/80 bg-slate-800 object-cover sm:h-10 sm:w-10 sm:rounded-lg"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex min-w-0 items-center gap-1 sm:gap-1.5">
                            <span
                              className={`inline-block shrink-0 rounded px-1 py-0.5 text-[9px] font-black leading-none sm:px-1.5 sm:text-[10px] ${getDiffBadgeClass(
                                rec.difficulty
                              )}`}
                            >
                              {rec.difficulty === 'ULTIMA'
                                ? 'ULT'
                                : rec.difficulty === 'MASTER'
                                  ? 'MAS'
                                  : 'EXP'}
                            </span>
                            <span
                              title={rec.title}
                              className="block min-w-0 truncate font-bold text-white"
                            >
                              {rec.title}
                            </span>
                          </div>
                          <div
                            title={rec.artist}
                            className="mt-0.5 truncate text-[10px] text-slate-400 sm:text-xs"
                          >
                            {rec.artist}
                          </div>
                        </div>
                      </div>
                    </th>

                    {/* Lv / 定数 */}
                    <td
                      className={`whitespace-nowrap border-b border-slate-800/70 px-1.5 py-2 text-center align-middle sm:px-3 sm:py-2.5 ${cellDivider}`}
                    >
                      <div className="font-bold text-white">Lv.{rec.levelLabel}</div>
                      {rec.constValue !== null ? (
                        <div className="text-[11px] font-semibold text-white sm:text-xs">
                          ({rec.constValue.toFixed(1)})
                        </div>
                      ) : (
                        <div className="text-[11px] text-white sm:text-xs">(--)</div>
                      )}
                    </td>

                    {/* HIGH SCORE + 短縮ランプ表記 (CTS / ABS / BRV / HRD / CLR) */}
                    <td
                      className={`whitespace-nowrap border-b border-slate-800/70 px-2 py-2 text-right align-middle sm:px-3 sm:py-2.5 ${cellDivider}`}
                    >
                      <div className="font-mono font-bold text-white">
                        {rec.highScore > 0 ? formatScore(rec.highScore) : '--'}
                      </div>
                      <div className="mt-0.5 flex items-center justify-end gap-1 text-[10px] font-bold leading-none">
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
                          <span title={rec.clearLamp} className="text-slate-400">
                            {formatShortClearLamp(rec.clearLamp)}
                          </span>
                        )}
                      </div>
                    </td>

                    {/* 100枠目ボーダー */}
                    <td
                      className={`whitespace-nowrap border-b border-slate-800/70 px-2 py-2 text-right align-middle sm:px-3 sm:py-2.5 ${cellDivider}`}
                    >
                      {rec.border100Score !== null ? (
                        <div>
                          <div className="font-mono text-[11px] text-slate-300 sm:text-xs">
                            {formatScore(rec.border100Score)}
                          </div>
                          {isOutOfRankPlayed(rec) && rec.pointsToBorder !== null ? (
                            rec.pointsToBorder > 0 ? (
                              <div className="mt-0.5 text-[10px] font-bold leading-none text-amber-300 sm:text-[11px]">
                                +{formatScore(rec.pointsToBorder)}
                              </div>
                            ) : (
                              <div className="mt-0.5 text-[10px] font-bold leading-none text-amber-300 sm:text-[11px]">
                                同点(+1)
                              </div>
                            )
                          ) : rec.currentRank !== null ? (
                            <div className="mt-0.5 text-[10px] leading-none text-slate-500">
                              ({rec.border100Rank ?? 100}位枠)
                            </div>
                          ) : null}
                        </div>
                      ) : (
                        <span className="text-xs text-slate-600">--</span>
                      )}
                    </td>

                    {/* TOP100内理論値人数 */}
                    <td
                      className={`whitespace-nowrap border-b border-slate-800/70 px-1.5 py-2 text-right align-middle sm:px-3 sm:py-2.5 ${cellDivider}`}
                    >
                      {rec.top100AjcCount !== null ? (
                        <span className="font-mono text-[11px] font-semibold text-slate-300 sm:text-xs">
                          {rec.top100AjcCount >= 100 ? '100+' : `${rec.top100AjcCount}人`}
                        </span>
                      ) : (
                        <span className="text-xs text-slate-600">--</span>
                      )}
                    </td>

                    {/* 推移グラフボタン */}
                    <td
                      className={`whitespace-nowrap border-b border-slate-800/70 px-1.5 py-2 text-center align-middle sm:px-2.5 sm:py-2.5 ${cellDivider}`}
                    >
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onSelectChart(rec);
                        }}
                        aria-label={`${rec.title} のランキング推移グラフを表示`}
                        className="inline-flex items-center justify-center rounded-md border border-slate-700 bg-slate-800 p-1.5 text-sky-300 transition hover:border-sky-400 hover:bg-sky-500/15 sm:rounded-lg sm:p-2"
                      >
                        <LineChartIcon className="h-3.5 w-3.5 sm:h-4 sm:w-4" aria-hidden="true" />
                      </button>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
