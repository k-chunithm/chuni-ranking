export type Difficulty = 'EXPERT' | 'MASTER' | 'ULTIMA';
export type LevelLabel = '15' | '15+' | '16';

export interface AuthUser {
  username: string;
  displayName: string;
  isPublic: boolean;
  chuniPlayerName: string | null;
  hasBoundPlayer: boolean;
  isAdmin?: boolean;
  chuniRating?: number | null;
  rankedInTotal?: number;
  lastImportedAt?: string | null;
}

export interface PublicUserListItem {
  username: string;
  displayName: string;
  isPublic?: boolean;
  chuniPlayerName: string | null;
  chuniRating: number | null;
  chuniHonorText: string | null;
  rankedInTotal: number | null;
  rankedInLv16: number | null;
  rankedInLv15p: number | null;
  rankedInLv15: number | null;
  top10Total: number | null;
  top1Total: number | null;
  avgRank: number | null;
  rankedInAvgRank?: number | null;
  lastImportedAt: string | null;
}

export interface LevelSummaryItem {
  levelLabel: LevelLabel;
  levelCode: number;
  totalCharts: number;
  playedCharts: number;
  rankedInCount: number;
  top1Count: number;
  top10Count: number;
  top30Count: number;
  top50Count: number;
  bestRank: number | null;
  avgRank: number | null;
  rankedInAvgRank?: number | null;
}

export interface UserDashboardResponse {
  profile: {
    username: string;
    displayName: string;
    chuniPlayerName: string | null;
    chuniRating: number | null;
    chuniOverpower: string | null;
    chuniHonorText: string | null;
    isPublic: boolean;
    isOwner: boolean;
    avgRank: number | null;
    rankedInAvgRank?: number | null;
    lastImportedAt: string | null;
    createdAt: string;
  };
  summary: {
    totalCharts: number;
    playedCharts: number;
    rankedInCount: number;
    top1Count: number;
    top10Count: number;
    top30Count: number;
    top50Count: number;
    bestRank: number | null;
    avgRank: number | null;
    rankedInAvgRank?: number | null;
    levels: LevelSummaryItem[];
  };
  trend: Array<{
    sessionId: string;
    executedAt: string;
    rankedInCount: number;
    rankedInDiff: number;
    rankUpCount: number;
    rankDownCount: number;
    avgRank: number | null;
    rankedInAvgRank?: number | null;
    targetScope: string;
    byLevel?: Partial<
      Record<
        LevelLabel,
        {
          rankedInCount: number;
          avgRank: number | null;
          rankedInAvgRank?: number | null;
        } | null
      >
    >;
  }>;
}

export interface ChartRankingRecord {
  chartId: number;
  songIdx: number;
  title: string;
  artist: string;
  genre: string;
  imageId: string | null;
  difficulty: Difficulty;
  diffNum: number;
  levelCode: number;
  levelLabel: LevelLabel;
  constValue: number | null;
  currentRank: number | null;
  prevRank: number | null;
  bestEverRank: number | null;
  rankDiff: number | null;
  statusChange: string;
  isOutOfRank: boolean;
  highScore: number;
  prevHighScore: number | null;
  clearLamp: string;
  comboLamp: string;
  myAjcCount: number | null;
  achievedAt: string | null;
  top1Score: number | null;
  border100Rank: number | null;
  border100Score: number | null;
  pointsToBorder: number | null;
  top100AjcCount: number | null;
  rankingUpdatedAt: string | null;
  updatedAt: string | null;
}

export interface ChartHistoryResponse {
  chart: {
    chartId: number;
    songIdx: number;
    title: string;
    artist: string;
    genre: string;
    imageId: string | null;
    difficulty: Difficulty;
    levelLabel: LevelLabel;
    constValue: number | null;
  };
  history: Array<{
    sessionId: string;
    rank: number | null;
    isOutOfRank: boolean;
    highScore: number;
    clearLamp: string;
    comboLamp: string;
    myAjcCount: number | null;
    achievedAt: string | null;
    border100Rank: number | null;
    border100Score: number | null;
    top100AjcCount: number | null;
    rankDiffFromPrev: number | null;
    statusChange: string | null;
    rankingUpdatedAt: string | null;
    recordedAt: string;
  }>;
}

export interface StagingPreviewResponse {
  token: string;
  expiresAt: string;
  createdAt: string;
  targetLevels: LevelLabel[];
  isPartial: boolean;
  player: {
    playerName: string;
    rating: number | null;
    overpower: string | null;
    honorText: string | null;
  };
  summary: {
    totalTargetCharts: number;
    fetchedCharts: number;
    unplayedSkippedCharts: number;
    rankedInCount: number;
  };
  playerMismatchWarning: {
    expectedPlayerName: string | null;
    incomingPlayerName: string;
  } | null;
}

export interface DiffItem {
  chartId: number;
  idx: number;
  title: string;
  artist?: string;
  difficulty: Difficulty;
  levelLabel: LevelLabel;
  constValue?: number | null;
  imageId: string | null;
  prevRank: number | null;
  currentRank: number | null;
  rankDiff: number | null;
  prevScore: number | null;
  currentScore: number;
  scoreDiff: number | null;
  statusChange: string;
}

export interface CommitImportResponse {
  success: boolean;
  sessionId: string;
  executedAt: string;
  isFirstImport: boolean;
  targetLevels?: LevelLabel[];
  player?: {
    username: string;
    displayName: string;
    chuniPlayerName: string | null;
    chuniRating: number | null;
    chuniHonorText: string | null;
  };
  summary: {
    fetchedChartCount: number;
    skippedTop1Count?: number;
    rankedInTotal: number;
    rankedInDiff: number;
    top1Total?: number;
    top10Total?: number;
    avgRank?: number | null;
    newInCount: number;
    rankUpCount: number;
    rankDownCount: number;
    droppedOutCount: number;
    pbUpdatedCount: number;
  };
  diffs: {
    newIn: DiffItem[];
    rankUp: DiffItem[];
    rankDown: DiffItem[];
    droppedOut: DiffItem[];
    pbUpdated: DiffItem[];
  };
}

export interface ImportSessionItem {
  id: string;
  targetScope: string;
  fetchedChartCount: number;
  rankedInCount: number;
  rankedInDiff: number;
  rankUpCount: number;
  rankDownCount: number;
  avgRank: number | null;
  rankedInAvgRank?: number | null;
  isPartial: boolean;
  executedAt: string;
}

export interface SessionComparisonItem {
  chartId: number;
  title: string;
  imageId: string | null;
  difficulty: Difficulty;
  levelLabel: LevelLabel;
  levelCode: number;
  fromRank: number | null;
  toRank: number | null;
  rankDiff: number | null;
  fromScore: number | null;
  toScore: number;
  scoreDiff: number | null;
  changeType: 'NEW_IN' | 'DROPPED_OUT' | 'UP' | 'DOWN' | 'KEEP';
}

export interface ChartListTrendPoint {
  sessionId: string;
  executedAt: string;
  rankedInCount: number;
  avgRank: number | null;
  rankedInAvgRank?: number | null;
  recordedCharts: number;
}

export interface UserChartList {
  id: string;
  name: string;
  chartIds: number[];
  createdAt: string;
  updatedAt: string;
  trend?: ChartListTrendPoint[];
}

export interface LatestDiffSessionSummary {
  id: string;
  executedAt: string;
  targetScope: string;
  rankedInCount: number;
  rankedInDiff: number;
  rankUpCount: number;
  rankDownCount: number;
  isPartial: boolean;
}

export interface LatestDiffResponse {
  hasSession: boolean;
  isLatestSession: boolean;
  prevExecutedAt: string | null;
  isPartial: boolean;
  prevAvgRank: number | null;
  rankedInAvgRank: number | null;
  prevRankedInAvgRank: number | null;
  avgRankDiff: number | null;
  diff: CommitImportResponse | null;
  sessions: LatestDiffSessionSummary[];
}
