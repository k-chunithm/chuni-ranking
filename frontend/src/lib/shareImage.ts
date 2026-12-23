import { getJacketUrl } from './api';
import type { AuthUser, CommitImportResponse, DiffItem } from './types';

export interface ShareImageOptions {
  showPlayerInfo: boolean;
  includeNegativeDiffs: boolean;
}

type EntryBadgeKind = 'NEW_IN' | 'RANK_UP' | 'PB_ONLY' | 'RANK_DOWN' | 'DROPPED_OUT';

interface ShareCardEntry {
  item: DiffItem;
  kind: EntryBadgeKind;
  badgeLabel: string;
  badgeBg: string;
  badgeBorder: string;
  badgeText: string;
}

const SANS_FONT =
  '"Hiragino Sans", "Hiragino Kaku Gothic ProN", "Noto Sans JP", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
const MONO_FONT =
  'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", monospace';

const MAX_DISPLAY_ENTRIES = 16;

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function truncateText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (maxWidth <= 0) return '';
  if (ctx.measureText(text).width <= maxWidth) return text;
  const ellipsis = '...';
  let lo = 0;
  let hi = text.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    const candidate = text.slice(0, mid) + ellipsis;
    if (ctx.measureText(candidate).width <= maxWidth) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }
  return text.slice(0, Math.max(1, lo)) + ellipsis;
}

async function loadCorsImage(imageId: string | null): Promise<HTMLImageElement | null> {
  if (!imageId) return null;
  const url = getJacketUrl(imageId);
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    const timeout = window.setTimeout(() => {
      resolve(null);
    }, 4000);
    img.onload = () => {
      window.clearTimeout(timeout);
      resolve(img);
    };
    img.onerror = () => {
      window.clearTimeout(timeout);
      resolve(null);
    };
    img.src = url;
  });
}

function sortDiffItems(items: DiffItem[]): DiffItem[] {
  return [...items].sort((a, b) => {
    const ra = a.currentRank ?? 999;
    const rb = b.currentRank ?? 999;
    if (ra !== rb) return ra - rb;
    const da = Math.abs(a.rankDiff ?? 0);
    const db = Math.abs(b.rankDiff ?? 0);
    if (da !== db) return db - da;
    return b.currentScore - a.currentScore;
  });
}

function buildDisplayEntries(
  commit: CommitImportResponse,
  includeNegativeDiffs: boolean
): ShareCardEntry[] {
  const entries: ShareCardEntry[] = [];
  const seenChartIds = new Set<number>();

  for (const item of sortDiffItems(commit.diffs.newIn)) {
    seenChartIds.add(item.chartId);
    entries.push({
      item,
      kind: 'NEW_IN',
      badgeLabel: commit.isFirstImport ? 'RANK IN' : 'NEW IN',
      badgeBg: 'rgba(16, 185, 129, 0.22)',
      badgeBorder: 'rgba(52, 211, 153, 0.55)',
      badgeText: '#6ee7b7',
    });
  }

  for (const item of sortDiffItems(commit.diffs.rankUp)) {
    seenChartIds.add(item.chartId);
    entries.push({
      item,
      kind: 'RANK_UP',
      badgeLabel: 'RANK UP',
      badgeBg: 'rgba(14, 165, 233, 0.22)',
      badgeBorder: 'rgba(56, 189, 248, 0.55)',
      badgeText: '#7dd3fc',
    });
  }

  const negChartIds = new Set<number>();
  if (includeNegativeDiffs) {
    for (const item of commit.diffs.rankDown) negChartIds.add(item.chartId);
    for (const item of commit.diffs.droppedOut) negChartIds.add(item.chartId);
  }

  for (const item of sortDiffItems(commit.diffs.pbUpdated)) {
    if (seenChartIds.has(item.chartId) || negChartIds.has(item.chartId)) continue;
    seenChartIds.add(item.chartId);
    entries.push({
      item,
      kind: 'PB_ONLY',
      badgeLabel: 'PB 更新',
      badgeBg: 'rgba(168, 85, 247, 0.24)',
      badgeBorder: 'rgba(192, 132, 252, 0.55)',
      badgeText: '#e9d5ff',
    });
  }

  if (includeNegativeDiffs) {
    for (const item of sortDiffItems(commit.diffs.rankDown)) {
      if (seenChartIds.has(item.chartId)) continue;
      seenChartIds.add(item.chartId);
      entries.push({
        item,
        kind: 'RANK_DOWN',
        badgeLabel: 'DOWN',
        badgeBg: 'rgba(245, 158, 11, 0.20)',
        badgeBorder: 'rgba(251, 191, 36, 0.50)',
        badgeText: '#fde68a',
      });
    }

    for (const item of sortDiffItems(commit.diffs.droppedOut)) {
      if (seenChartIds.has(item.chartId)) continue;
      seenChartIds.add(item.chartId);
      entries.push({
        item,
        kind: 'DROPPED_OUT',
        badgeLabel: '圏外落ち',
        badgeBg: 'rgba(244, 63, 94, 0.22)',
        badgeBorder: 'rgba(251, 113, 133, 0.55)',
        badgeText: '#fda4af',
      });
    }
  }

  return entries;
}

function formatExecutedAt(iso: string): string {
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

export function formatShareFileName(executedAt: string): string {
  const d = new Date(executedAt);
  if (Number.isNaN(d.getTime())) return 'chuni-rank-update.png';
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `chuni-rank-diff-${y}${m}${day}-${hh}${mm}.png`;
}

export function buildImportDiffTweetText(
  commit: CommitImportResponse,
  includeNegativeDiffs: boolean
): string {
  const s = commit.summary;
  const lines: string[] = [];

  if (commit.isFirstImport) {
    lines.push('【CHUNITHM 全国ランキング集計】');
    lines.push(`Lv.15〜16 TOP100ランクイン: ${s.rankedInTotal}譜面`);
    if (s.top1Total !== undefined && s.top10Total !== undefined) {
      lines.push(`1位: ${s.top1Total}譜面 / TOP10: ${s.top10Total}譜面`);
    }
  } else {
    const diffSign =
      s.rankedInDiff > 0
        ? ` (+${s.rankedInDiff})`
        : s.rankedInDiff < 0 && includeNegativeDiffs
          ? ` (${s.rankedInDiff})`
          : '';
    lines.push('【CHUNITHM 全国ランキング更新】');
    lines.push(`TOP100ランクイン総数: ${s.rankedInTotal}譜面${diffSign}`);

    const parts: string[] = [];
    if (s.newInCount > 0) parts.push(`新規IN: ${s.newInCount}`);
    if (s.rankUpCount > 0) parts.push(`順位UP: ${s.rankUpCount}`);
    if (s.pbUpdatedCount > 0) parts.push(`自己べ更新: ${s.pbUpdatedCount}`);
    if (includeNegativeDiffs && s.rankDownCount + s.droppedOutCount > 0) {
      parts.push(`下降・圏外: ${s.rankDownCount + s.droppedOutCount}`);
    }
    if (parts.length > 0) {
      lines.push(parts.join(' / '));
    }
  }

  lines.push('#チュウニズム #CHUNITHM');
  lines.push(window.location.origin);
  return lines.join('\n');
}

function drawDiffBadge(
  ctx: CanvasRenderingContext2D,
  difficulty: string,
  x: number,
  y: number
): number {
  const label = difficulty === 'ULTIMA' ? 'ULT' : difficulty === 'MASTER' ? 'MAS' : 'EXP';
  const styles =
    difficulty === 'ULTIMA'
      ? { bg: '#4c0519', border: 'rgba(244, 63, 94, 0.65)', text: '#fda4af' }
      : difficulty === 'MASTER'
        ? { bg: '#3b0764', border: 'rgba(168, 85, 247, 0.65)', text: '#d8b4fe' }
        : { bg: '#450a0a', border: 'rgba(239, 68, 68, 0.55)', text: '#fca5a5' };

  ctx.save();
  ctx.font = `900 12px ${SANS_FONT}`;
  const padX = 7;
  const w = Math.ceil(ctx.measureText(label).width) + padX * 2;
  const h = 20;

  drawRoundedRect(ctx, x, y, w, h, 5);
  ctx.fillStyle = styles.bg;
  ctx.fill();
  ctx.lineWidth = 1;
  ctx.strokeStyle = styles.border;
  ctx.stroke();

  ctx.fillStyle = styles.text;
  ctx.textBaseline = 'middle';
  ctx.fillText(label, x + padX, y + h / 2 + 0.5);
  ctx.restore();
  return w;
}

function drawFallbackJacketTile(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number
): void {
  ctx.save();
  const g = ctx.createLinearGradient(x, y, x + size, y + size);
  g.addColorStop(0, '#0f172a');
  g.addColorStop(1, '#1e293b');
  drawRoundedRect(ctx, x, y, size, size, 10);
  ctx.fillStyle = g;
  ctx.fill();
  ctx.lineWidth = 1;
  ctx.strokeStyle = '#334155';
  ctx.stroke();

  ctx.fillStyle = '#38bdf8';
  ctx.font = `900 11px ${SANS_FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('CHUNI', x + size / 2, y + size / 2);
  ctx.restore();
}

export async function generateImportDiffSharePng(
  commit: CommitImportResponse,
  fallbackUser: AuthUser | null,
  options: ShareImageOptions
): Promise<Blob> {
  const allEntries = buildDisplayEntries(commit, options.includeNegativeDiffs);
  const visibleEntries = allEntries.slice(0, MAX_DISPLAY_ENTRIES);
  const hiddenCount = Math.max(0, allEntries.length - visibleEntries.length);

  // 表示するジャケット画像を並列プリロード（CORS対応済、失敗時はフォールバック描画）
  const uniqueImageIds = Array.from(
    new Set(visibleEntries.map((e) => e.item.imageId).filter((id): id is string => Boolean(id)))
  );
  const loadedPairs = await Promise.all(
    uniqueImageIds.map(async (id) => [id, await loadCorsImage(id)] as const)
  );
  const imageMap = new Map<string, HTMLImageElement>();
  for (const [id, img] of loadedPairs) {
    if (img) imageMap.set(id, img);
  }

  const width = 1200;
  const padX = 48;
  const padTop = 42;
  const padBottom = 38;
  const contentW = width - padX * 2; // 1104

  const headerH = 74;
  const kpiH = 98;
  const isTwoCol = visibleEntries.length >= 6;
  const rowH = isTwoCol ? 84 : 88;
  const rowGap = 12;
  const numRows =
    visibleEntries.length === 0
      ? 0
      : isTwoCol
        ? Math.ceil(visibleEntries.length / 2)
        : visibleEntries.length;

  const listSectionHeaderH = 34;
  const listBodyH =
    visibleEntries.length === 0
      ? 106
      : numRows * rowH + Math.max(0, numRows - 1) * rowGap;
  const overflowBarH = hiddenCount > 0 ? 44 : 0;
  const footerH = 34;

  const height =
    padTop +
    headerH +
    20 +
    kpiH +
    24 +
    listSectionHeaderH +
    10 +
    listBodyH +
    (overflowBarH > 0 ? 14 + overflowBarH : 0) +
    24 +
    footerH +
    padBottom;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D コンテキストの初期化に失敗しました');
  }

  // 1. 背景グラデーション & サイバーグロー装飾
  const bgGrad = ctx.createLinearGradient(0, 0, width, height);
  bgGrad.addColorStop(0, '#020617');
  bgGrad.addColorStop(0.5, '#0b1224');
  bgGrad.addColorStop(1, '#020617');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, width, height);

  const glowLeft = ctx.createRadialGradient(140, 80, 10, 140, 80, 420);
  glowLeft.addColorStop(0, 'rgba(56, 189, 248, 0.16)');
  glowLeft.addColorStop(1, 'rgba(56, 189, 248, 0)');
  ctx.fillStyle = glowLeft;
  ctx.fillRect(0, 0, width, height);

  const glowRight = ctx.createRadialGradient(width - 140, height - 100, 10, width - 140, height - 100, 460);
  glowRight.addColorStop(0, 'rgba(99, 102, 241, 0.14)');
  glowRight.addColorStop(1, 'rgba(99, 102, 241, 0)');
  ctx.fillStyle = glowRight;
  ctx.fillRect(0, 0, width, height);

  // 外枠アクセントボーダー
  drawRoundedRect(ctx, 16, 16, width - 32, height - 32, 26);
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.22)';
  ctx.stroke();

  // 2. ヘッダー描画
  let curY = padTop;

  // ブランドアプリアイコン
  const iconGrad = ctx.createLinearGradient(padX, curY + 4, padX + 52, curY + 56);
  iconGrad.addColorStop(0, '#38bdf8');
  iconGrad.addColorStop(1, '#6366f1');
  drawRoundedRect(ctx, padX, curY + 4, 52, 52, 14);
  ctx.fillStyle = iconGrad;
  ctx.fill();

  // アイコン内の簡易トロフィーマーク
  ctx.save();
  ctx.strokeStyle = '#020617';
  ctx.lineWidth = 3.2;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const tx = padX + 26;
  const ty = curY + 30;
  ctx.beginPath();
  ctx.moveTo(tx - 9, ty - 11);
  ctx.lineTo(tx + 9, ty - 11);
  ctx.lineTo(tx + 7, ty - 1);
  ctx.arc(tx, ty - 1, 7, 0, Math.PI);
  ctx.closePath();
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(tx, ty + 6);
  ctx.lineTo(tx, ty + 12);
  ctx.moveTo(tx - 7, ty + 12);
  ctx.lineTo(tx + 7, ty + 12);
  ctx.stroke();
  ctx.restore();

  // ブランドタイトル + サブタイトル
  const titleX = padX + 68;
  ctx.textBaseline = 'top';
  ctx.font = `900 15px ${SANS_FONT}`;
  ctx.fillStyle = '#38bdf8';
  ctx.fillText('CHUNI RANK TRACKER', titleX, curY + 4);

  ctx.font = `900 28px ${SANS_FONT}`;
  ctx.fillStyle = '#ffffff';
  ctx.fillText(
    commit.isFirstImport ? '全国ランキング 初回集計レポート' : '全国ランキング 更新差分レポート',
    titleX,
    curY + 25
  );

  // 右上: プレイヤー情報 & 取得日時チップ
  const playerName =
    commit.player?.chuniPlayerName ||
    commit.player?.displayName ||
    fallbackUser?.chuniPlayerName ||
    fallbackUser?.displayName ||
    null;
  const playerUsername = commit.player?.username || fallbackUser?.username || null;
  const playerRating =
    commit.player?.chuniRating ?? fallbackUser?.chuniRating ?? null;

  ctx.save();
  ctx.textAlign = 'right';
  if (options.showPlayerInfo && playerName) {
    const ratingStr = playerRating !== null ? `  RATING ${playerRating.toFixed(2)}` : '';
    const userTag = playerUsername ? ` (@${playerUsername})` : '';
    ctx.font = `800 20px ${SANS_FONT}`;
    ctx.fillStyle = '#f8fafc';
    ctx.fillText(`${playerName}${userTag}`, width - padX, curY + 6);

    ctx.font = `700 14px ${MONO_FONT}`;
    ctx.fillStyle = playerRating !== null ? '#fcd34d' : '#94a3b8';
    const metaRight = [
      ratingStr.trim(),
      `更新: ${formatExecutedAt(commit.executedAt)}`,
    ]
      .filter(Boolean)
      .join('  |  ');
    ctx.fillText(metaRight, width - padX, curY + 36);
  } else {
    ctx.font = `700 15px ${MONO_FONT}`;
    ctx.fillStyle = '#94a3b8';
    ctx.fillText(`更新: ${formatExecutedAt(commit.executedAt)}`, width - padX, curY + 24);
  }
  ctx.restore();

  curY += headerH + 20;

  // 3. サマリーKPIカード群
  const s = commit.summary;
  interface KpiCardSpec {
    label: string;
    value: string;
    subText?: string;
    subColor?: string;
    valueColor: string;
    borderColor: string;
    bgColor: string;
  }

  const rankedDiffSign =
    !commit.isFirstImport && s.rankedInDiff !== 0 && (s.rankedInDiff > 0 || options.includeNegativeDiffs)
      ? s.rankedInDiff > 0
        ? `+${s.rankedInDiff}`
        : `${s.rankedInDiff}`
      : undefined;

  const kpiSpecs: KpiCardSpec[] = [
    {
      label: '現在の TOP 100 総数',
      value: `${s.rankedInTotal}`,
      subText: rankedDiffSign ? `(${rankedDiffSign})` : '譜面',
      subColor:
        s.rankedInDiff > 0 ? '#34d399' : s.rankedInDiff < 0 ? '#fb7185' : '#94a3b8',
      valueColor: '#ffffff',
      borderColor: 'rgba(56, 189, 248, 0.38)',
      bgColor: 'rgba(14, 165, 233, 0.10)',
    },
    {
      label: commit.isFirstImport ? 'ランクイン検出' : '新規ランクイン (NEW IN)',
      value: `${s.newInCount}`,
      subText: '譜面',
      subColor: '#6ee7b7',
      valueColor: '#6ee7b7',
      borderColor: 'rgba(16, 185, 129, 0.35)',
      bgColor: 'rgba(16, 185, 129, 0.09)',
    },
    {
      label: '順位上昇 (RANK UP)',
      value: `${s.rankUpCount}`,
      subText: '譜面',
      subColor: '#7dd3fc',
      valueColor: '#7dd3fc',
      borderColor: 'rgba(56, 189, 248, 0.30)',
      bgColor: 'rgba(15, 23, 42, 0.88)',
    },
    {
      label: '自己ベスト更新 (PB)',
      value: `${s.pbUpdatedCount}`,
      subText: '譜面',
      subColor: '#fcd34d',
      valueColor: '#fcd34d',
      borderColor: 'rgba(245, 158, 11, 0.32)',
      bgColor: 'rgba(15, 23, 42, 0.88)',
    },
  ];

  if (options.includeNegativeDiffs) {
    kpiSpecs.push({
      label: '順位下降 / 圏外落ち',
      value: `${s.rankDownCount + s.droppedOutCount}`,
      subText: '譜面',
      subColor: '#fda4af',
      valueColor: '#fda4af',
      borderColor: 'rgba(244, 63, 94, 0.30)',
      bgColor: 'rgba(15, 23, 42, 0.88)',
    });
  }

  const kpiGap = 14;
  const kpiW = (contentW - kpiGap * (kpiSpecs.length - 1)) / kpiSpecs.length;

  kpiSpecs.forEach((kpi, idx) => {
    const kx = padX + idx * (kpiW + kpiGap);
    drawRoundedRect(ctx, kx, curY, kpiW, kpiH, 16);
    ctx.fillStyle = kpi.bgColor;
    ctx.fill();
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = kpi.borderColor;
    ctx.stroke();

    ctx.textBaseline = 'top';
    ctx.font = `700 13px ${SANS_FONT}`;
    ctx.fillStyle = '#94a3b8';
    ctx.fillText(kpi.label, kx + 18, curY + 15);

    ctx.textBaseline = 'alphabetic';
    ctx.font = `900 36px ${MONO_FONT}`;
    ctx.fillStyle = kpi.valueColor;
    ctx.fillText(kpi.value, kx + 18, curY + 76);

    if (kpi.subText) {
      const valW = ctx.measureText(kpi.value).width;
      ctx.font = `800 15px ${SANS_FONT}`;
      ctx.fillStyle = kpi.subColor || '#94a3b8';
      ctx.fillText(kpi.subText, kx + 18 + valW + 8, curY + 74);
    }
  });

  curY += kpiH + 24;

  // 4. 更新譜面一覧セクション見出し
  ctx.textBaseline = 'top';
  ctx.font = `900 17px ${SANS_FONT}`;
  ctx.fillStyle = '#e2e8f0';
  const sectionHeading = commit.isFirstImport
    ? `検出された TOP 100 ランクイン譜面（全 ${allEntries.length} 譜面）`
    : `更新のあった譜面（全 ${allEntries.length} 譜面）`;
  ctx.fillText(sectionHeading, padX, curY + 4);

  if (commit.targetLevels && commit.targetLevels.length > 0) {
    ctx.save();
    ctx.textAlign = 'right';
    ctx.font = `700 13px ${SANS_FONT}`;
    ctx.fillStyle = '#94a3b8';
    ctx.fillText(
      `取得対象: Lv.${commit.targetLevels.join(' / Lv.')}`,
      width - padX,
      curY + 7
    );
    ctx.restore();
  }

  curY += listSectionHeaderH + 10;

  // 5. 譜面カード描画
  if (visibleEntries.length === 0) {
    drawRoundedRect(ctx, padX, curY, contentW, listBodyH, 18);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = '#1e293b';
    ctx.stroke();

    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `700 18px ${SANS_FONT}`;
    ctx.fillStyle = '#cbd5e1';
    ctx.fillText(
      '表示対象の順位・自己ベストスコア変動はありませんでした',
      width / 2,
      curY + listBodyH / 2
    );
    ctx.restore();
    curY += listBodyH;
  } else {
    const colGap = 16;
    const cardW = isTwoCol ? (contentW - colGap) / 2 : contentW;
    const jacketSize = isTwoCol ? 56 : 62;

    visibleEntries.forEach((entry, idx) => {
      const col = isTwoCol ? idx % 2 : 0;
      const row = isTwoCol ? Math.floor(idx / 2) : idx;
      const cx = padX + col * (cardW + colGap);
      const cy = curY + row * (rowH + rowGap);
      const { item } = entry;

      // カード背景
      drawRoundedRect(ctx, cx, cy, cardW, rowH, 15);
      ctx.fillStyle = 'rgba(15, 23, 42, 0.90)';
      ctx.fill();
      ctx.lineWidth = 1;
      ctx.strokeStyle =
        item.currentRank === 1
          ? 'rgba(251, 191, 36, 0.50)'
          : entry.kind === 'NEW_IN'
            ? 'rgba(52, 211, 153, 0.32)'
            : 'rgba(51, 65, 85, 0.80)';
      ctx.stroke();

      // ジャケット画像
      const jx = cx + 14;
      const jy = cy + (rowH - jacketSize) / 2;
      const loadedImg = item.imageId ? imageMap.get(item.imageId) : undefined;
      if (loadedImg) {
        ctx.save();
        drawRoundedRect(ctx, jx, jy, jacketSize, jacketSize, 10);
        ctx.clip();
        ctx.drawImage(loadedImg, jx, jy, jacketSize, jacketSize);
        ctx.restore();

        drawRoundedRect(ctx, jx, jy, jacketSize, jacketSize, 10);
        ctx.lineWidth = 1;
        ctx.strokeStyle = 'rgba(71, 85, 105, 0.85)';
        ctx.stroke();
      } else {
        drawFallbackJacketTile(ctx, jx, jy, jacketSize);
      }

      // 右側: 順位変動 & スコア変動を先に計測して曲名の最大幅を決定
      const rightEdge = cx + cardW - 16;

      const prevRankText = item.prevRank !== null ? `${item.prevRank}位` : '圏外';
      const curRankText = item.currentRank !== null ? `${item.currentRank}位` : '圏外';
      const rankDiffStr =
        item.rankDiff !== null && item.rankDiff !== 0
          ? ` (${item.rankDiff > 0 ? `+${item.rankDiff}` : item.rankDiff})`
          : '';
      const fullRankTransition = commit.isFirstImport
        ? curRankText
        : `${prevRankText} → ${curRankText}${rankDiffStr}`;

      const scoreText = item.currentScore.toLocaleString('ja-JP');
      const scoreDiffText =
        item.scoreDiff !== null && item.scoreDiff > 0
          ? ` (+${item.scoreDiff.toLocaleString('ja-JP')})`
          : '';

      ctx.font = `900 ${isTwoCol ? 16 : 18}px ${SANS_FONT}`;
      const rankBlockW = ctx.measureText(fullRankTransition).width;
      ctx.font = `700 ${isTwoCol ? 13 : 14}px ${MONO_FONT}`;
      const scoreBlockW = ctx.measureText(scoreText + scoreDiffText).width;
      const reservedRightW = Math.max(rankBlockW, scoreBlockW) + 22;

      // 左側テキスト（難易度バッジ + レベル/定数 + ステータスバッジ + 曲名）
      const textStartX = jx + jacketSize + 13;
      const topLineY = cy + 15;

      const diffW = drawDiffBadge(ctx, item.difficulty, textStartX, topLineY);

      const constSuffix =
        item.constValue !== null && item.constValue !== undefined
          ? ` (${item.constValue.toFixed(1)})`
          : '';
      const lvStr = `Lv.${item.levelLabel}${constSuffix}`;
      ctx.textBaseline = 'middle';
      ctx.font = `800 13px ${SANS_FONT}`;
      ctx.fillStyle = '#cbd5e1';
      ctx.fillText(lvStr, textStartX + diffW + 8, topLineY + 10.5);
      const lvW = ctx.measureText(lvStr).width;

      // カテゴリバッジ (NEW IN / RANK UP / PB 更新 / DOWN / 圏外落ち)
      ctx.font = `900 11px ${SANS_FONT}`;
      const statusPadX = 7;
      const statusW = Math.ceil(ctx.measureText(entry.badgeLabel).width) + statusPadX * 2;
      const statusX = textStartX + diffW + 8 + lvW + 8;
      drawRoundedRect(ctx, statusX, topLineY, statusW, 20, 5);
      ctx.fillStyle = entry.badgeBg;
      ctx.fill();
      ctx.lineWidth = 1;
      ctx.strokeStyle = entry.badgeBorder;
      ctx.stroke();
      ctx.fillStyle = entry.badgeText;
      ctx.fillText(entry.badgeLabel, statusX + statusPadX, topLineY + 10.5);

      // 曲名（長い場合は ... で省略）
      const maxTitleW = Math.max(90, rightEdge - reservedRightW - textStartX);
      ctx.textBaseline = 'top';
      ctx.font = `900 ${isTwoCol ? 17 : 19}px ${SANS_FONT}`;
      ctx.fillStyle = '#ffffff';
      const truncatedTitle = truncateText(ctx, item.title, maxTitleW);
      ctx.fillText(truncatedTitle, textStartX, cy + 44);

      // 右側上段: 順位変動を色分けして描画
      ctx.save();
      ctx.textBaseline = 'top';
      const rankY = cy + 16;
      const rankFontSize = isTwoCol ? 16 : 18;

      let cursorRight = rightEdge;
      if (rankDiffStr) {
        ctx.font = `800 ${isTwoCol ? 13 : 14}px ${MONO_FONT}`;
        ctx.fillStyle = (item.rankDiff ?? 0) > 0 ? '#34d399' : '#fb7185';
        ctx.textAlign = 'right';
        ctx.fillText(rankDiffStr, cursorRight, rankY + 2);
        cursorRight -= ctx.measureText(rankDiffStr).width;
      }

      // 現在順位
      ctx.font = `900 ${rankFontSize}px ${SANS_FONT}`;
      ctx.fillStyle =
        item.currentRank === 1
          ? '#fde047'
          : item.currentRank !== null && item.currentRank <= 10
            ? '#fcd34d'
            : item.currentRank !== null
              ? '#38bdf8'
              : '#fda4af';
      ctx.textAlign = 'right';
      ctx.fillText(curRankText, cursorRight, rankY);
      cursorRight -= ctx.measureText(curRankText).width;

      if (!commit.isFirstImport) {
        const arrowStr = `${prevRankText} → `;
        ctx.font = `700 ${isTwoCol ? 14 : 15}px ${SANS_FONT}`;
        ctx.fillStyle = '#94a3b8';
        ctx.fillText(arrowStr, cursorRight, rankY + 2);
      }

      // 右側下段: スコア & (+スコア差分)
      const scoreY = cy + 47;
      let scoreCursorRight = rightEdge;
      if (scoreDiffText) {
        ctx.font = `800 ${isTwoCol ? 12 : 13}px ${MONO_FONT}`;
        ctx.fillStyle = '#34d399';
        ctx.fillText(scoreDiffText, scoreCursorRight, scoreY + 1);
        scoreCursorRight -= ctx.measureText(scoreDiffText).width;
      }
      ctx.font = `700 ${isTwoCol ? 13 : 14}px ${MONO_FONT}`;
      ctx.fillStyle = '#e2e8f0';
      ctx.fillText(scoreText, scoreCursorRight, scoreY);
      ctx.restore();
    });

    curY += listBodyH;
  }

  // 6. 16件超の省略バー
  if (overflowBarH > 0) {
    curY += 14;
    drawRoundedRect(ctx, padX, curY, contentW, overflowBarH, 12);
    ctx.fillStyle = 'rgba(30, 41, 59, 0.70)';
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(71, 85, 105, 0.6)';
    ctx.stroke();

    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `800 14px ${SANS_FONT}`;
    ctx.fillStyle = '#cbd5e1';
    ctx.fillText(
      `...ほか +${hiddenCount} 譜面の更新あり（全 ${allEntries.length} 譜面）`,
      width / 2,
      curY + overflowBarH / 2
    );
    ctx.restore();
    curY += overflowBarH;
  }

  // 7. フッター
  curY += 24;
  ctx.beginPath();
  ctx.moveTo(padX, curY);
  ctx.lineTo(width - padX, curY);
  ctx.lineWidth = 1;
  ctx.strokeStyle = 'rgba(51, 65, 85, 0.7)';
  ctx.stroke();

  ctx.textBaseline = 'middle';
  ctx.font = `700 13px ${SANS_FONT}`;
  ctx.fillStyle = '#64748b';
  ctx.fillText('Lv.15 / Lv.15+ / Lv.16 全国ランキング順位トラッカー', padX, curY + 20);

  ctx.save();
  ctx.textAlign = 'right';
  ctx.font = `800 14px ${MONO_FONT}`;
  ctx.fillStyle = '#38bdf8';
  ctx.fillText(window.location.host || 'chuni-rank-tracker.pages.dev', width - padX, curY + 20);
  ctx.restore();

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('PNG画像の書き出しに失敗しました'));
    }, 'image/png');
  });
}
