import {
  extractFormFields,
  extractRankingDetailSwitchFieldsFast,
  extractTokenFromDoc,
  extractTokenFromHtmlFast,
  isMatchingRankingDetail,
  isMatchingRankingDetailFast,
  isRankingDetailDoc,
  isRankingDetailHtmlFast,
  ParsedLevelChartItem,
  ParsedLevelLabel,
  ParsedRankingDetailResult,
  parseHomeDoc,
  parseLevelListDoc,
  parseRankingDetailDoc,
  parseRankingDetailHtmlFast,
  parseRankingListOrTopDoc,
  RankingGenreOption,
} from './parser';

declare const __API_BASE_URL__: string;
declare const __APP_BASE_URL__: string;

const CHUNI_NET_HOST = 'new.chunithm-net.com';
const CHUNI_BASE = 'https://new.chunithm-net.com/chuni-mobile/html/mobile';
const OVERLAY_HOST_ID = 'chuni-rk-modal-host';
const LEGACY_OVERLAY_ID = 'chuni-rank-tracker-overlay';

const GENRE_CACHE_STORAGE_KEY = 'chuni_rk_genre_cache_v1';
const LEGACY_STRATEGY_STORAGE_KEY = 'chuni_rk_strategy_v1';
const HTTP_LATENCY_STORAGE_KEY = 'chuni_rk_http_ms_v2';

interface FetchedHtmlMeta {
  url: string;
  html: string;
  isErrorPage: boolean;
}

interface FetchedDocMeta extends FetchedHtmlMeta {
  doc: Document;
}

interface SongRankingEntryMeta {
  action: string;
  rawFields: Record<string, string>;
  genreCode: string;
  genreLabel: string;
}

interface CachedGenreMappingData {
  version: 1;
  updatedAt: number;
  region: string;
  filterFormFields: Record<string, string>;
  filterSendDiffPrefix: string;
  filterStaticAction: string | null;
  songs: Record<string, SongRankingEntryMeta>;
}

interface LevelEstimateCount {
  total: number;
  played: number | null;
  lockedTop1: number;
}

interface SkipHintsApiResponse {
  lockedTop1Charts?: string[];
  levelCounts?: Partial<Record<ParsedLevelLabel, LevelEstimateCount>>;
  songGenres?: Record<string, string>;
}

function getConcurrencyForDelay(delayMs: number): number {
  if (delayMs <= 100) return 2;
  return 1;
}

function getMinPostGapMs(delayMs: number): number {
  // CHUNITHM-NET の POST -> 302 -> GET 間で別ワーカーの POST が $_SESSION['idx'] を上書きしない最小送信間隔
  return Math.max(delayMs, 115);
}

function loadMeasuredHttpMs(): number {
  try {
    const raw = Number(localStorage.getItem(HTTP_LATENCY_STORAGE_KEY));
    if (Number.isFinite(raw) && raw >= 140 && raw <= 550) {
      return Math.round(raw);
    }
  } catch {
    // 無視
  }
  return 260;
}

function saveMeasuredHttpMs(ms: number): void {
  if (!Number.isFinite(ms)) return;
  const clamped = Math.max(140, Math.min(550, Math.round(ms)));
  try {
    localStorage.setItem(HTTP_LATENCY_STORAGE_KEY, String(clamped));
  } catch {
    // 無視
  }
}

function formatDurationSec(sec: number): string {
  const s = Math.max(1, Math.round(sec));
  if (s < 60) return `${s}秒`;
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return rem === 0 ? `${m}分` : `${m}分${rem}秒`;
}

function normalizeGenreName(name: string): string {
  return name.replace(/\s+/g, '').toLowerCase();
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function parseHtml(htmlText: string): Document {
  return new DOMParser().parseFromString(htmlText, 'text/html');
}

function loadGenreCache(): CachedGenreMappingData | null {
  try {
    const raw = localStorage.getItem(GENRE_CACHE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedGenreMappingData;
    if (parsed?.version !== 1 || !parsed.songs || typeof parsed.songs !== 'object') {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function saveGenreCache(data: CachedGenreMappingData): void {
  try {
    localStorage.setItem(GENRE_CACHE_STORAGE_KEY, JSON.stringify(data));
  } catch {
    // localStorage 無効・容量超過時は無視
  }
}

function stripTokenField(fields: Record<string, string>): Record<string, string> {
  const copy = { ...fields };
  delete copy.token;
  return copy;
}

/**
 * 案5: DOMParser を実行せずに生のHTML文字列として高速取得する
 */
async function fetchHtmlWithMeta(url: string, init?: RequestInit): Promise<FetchedHtmlMeta> {
  const res = await fetch(url, {
    credentials: 'same-origin',
    ...init,
  });
  if (!res.ok) {
    throw new Error(`CHUNITHM-NET 通信エラー (HTTP ${res.status})`);
  }
  const html = await res.text();
  const finalUrl = res.url || url;
  if (
    finalUrl.includes('/login') ||
    (!html.includes('main_menu') && html.includes('エラーが発生しました'))
  ) {
    throw new Error(
      'CHUNITHM-NET セッションエラーまたはログイン切れが発生しました。再ログイン後にお試しください。'
    );
  }
  const isErrorPage =
    finalUrl.includes('/error') ||
    (html.includes('エラーが発生しました') && html.includes('エラーコード'));
  return {
    url: finalUrl,
    html,
    isErrorPage,
  };
}

async function fetchDocWithMeta(url: string, init?: RequestInit): Promise<FetchedDocMeta> {
  const res = await fetchHtmlWithMeta(url, init);
  return {
    ...res,
    doc: parseHtml(res.html),
  };
}

async function fetchDoc(url: string, init?: RequestInit): Promise<Document> {
  const res = await fetchDocWithMeta(url, init);
  if (res.isErrorPage) {
    throw new Error(
      'CHUNITHM-NET でエラー画面が返されました。ページを再読み込みしてお試しください。'
    );
  }
  return res.doc;
}

/**
 * 案5: 高速文字列パーサーでランキング詳細を解析し、万一未知の構造だった場合のみ DOMParser にフォールバックする
 */
function parseRankingDetailSmart(html: string): ParsedRankingDetailResult {
  const fast = parseRankingDetailHtmlFast(html);
  if (fast.idx > 0 || !isRankingDetailHtmlFast(html)) {
    return fast;
  }
  return parseRankingDetailDoc(parseHtml(html));
}

async function runBookmarklet(): Promise<void> {
  const apiBase =
    typeof __API_BASE_URL__ !== 'undefined' ? __API_BASE_URL__ : 'http://localhost:8787';
  const appBase =
    typeof __APP_BASE_URL__ !== 'undefined' ? __APP_BASE_URL__ : 'http://localhost:5173';

  if (location.hostname !== CHUNI_NET_HOST) {
    alert(
      `【CHUNI RANK TRACKER】\nこのブックマークレットは CHUNITHM-NET (https://${CHUNI_NET_HOST}) にログインした状態で実行してください。`
    );
    return;
  }

  // 案4: 旧バージョンで保存された遅い entry_sync 固定ヒントをクリア
  try {
    localStorage.removeItem(LEGACY_STRATEGY_STORAGE_KEY);
  } catch {
    // 無視
  }

  // 既にオーバーレイが開いている場合は削除して再生成（旧IDも含めて除去）
  document.getElementById(LEGACY_OVERLAY_ID)?.remove();
  document.getElementById(OVERLAY_HOST_ID)?.remove();

  // 広告ブロッカーおよび CHUNITHM-NET 側のグローバルCSS干渉を防ぐため Shadow DOM 内に描画する
  const host = document.createElement('div');
  host.id = OVERLAY_HOST_ID;
  host.style.cssText = [
    'position:fixed',
    'inset:0',
    'top:0',
    'left:0',
    'right:0',
    'bottom:0',
    'z-index:2147483647',
    'display:block',
  ].join(';');

  const root: ShadowRoot | HTMLElement = host.attachShadow
    ? host.attachShadow({ mode: 'open' })
    : host;

  root.innerHTML = `
    <style>
      *, *::before, *::after {
        box-sizing: border-box;
      }
      .backdrop {
        position: fixed;
        inset: 0;
        top: 0;
        left: 0;
        right: 0;
        bottom: 0;
        background: rgba(2, 6, 23, 0.85);
        -webkit-backdrop-filter: blur(4px);
        backdrop-filter: blur(4px);
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 16px;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        color: #f8fafc;
        text-align: left;
      }
      .card {
        width: 100%;
        max-width: 460px;
        background: #0f172a;
        border: 1px solid #334155;
        border-radius: 16px;
        padding: 22px;
        box-shadow: 0 20px 50px rgba(0, 0, 0, 0.6);
      }
    </style>
    <div class="backdrop">
      <div class="card">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:12px;">
          <div style="font-size:18px;font-weight:800;color:#38bdf8;letter-spacing:0.03em;">CHUNI RANK TRACKER</div>
          <button data-el="close-top" type="button" style="background:transparent;border:none;color:#94a3b8;font-size:24px;cursor:pointer;line-height:1;padding:4px 8px;">&times;</button>
        </div>

        <div data-el="config-view" style="display:block;">
          <p style="font-size:13px;color:#cbd5e1;margin:0 0 14px;line-height:1.6;">
            対象レベルのプレイ済み譜面の全国ランキング順位を取得し、マイページへ自動保存します。
          </p>

          <div style="background:#1e293b;border-radius:12px;padding:14px;margin-bottom:12px;">
            <div style="font-size:12px;font-weight:700;color:#94a3b8;margin-bottom:10px;">取得対象レベル（複数選択可）</div>
            <div style="display:flex;gap:14px;flex-wrap:wrap;">
              <label style="display:flex;align-items:center;gap:6px;font-size:15px;font-weight:700;color:#f8fafc;cursor:pointer;">
                <input type="checkbox" data-el="lv-16" checked style="width:18px;height:18px;accent-color:#0ea5e9;margin:0;" /> Lv.16
              </label>
              <label style="display:flex;align-items:center;gap:6px;font-size:15px;font-weight:700;color:#f8fafc;cursor:pointer;">
                <input type="checkbox" data-el="lv-15p" checked style="width:18px;height:18px;accent-color:#0ea5e9;margin:0;" /> Lv.15+
              </label>
              <label style="display:flex;align-items:center;gap:6px;font-size:15px;font-weight:700;color:#f8fafc;cursor:pointer;">
                <input type="checkbox" data-el="lv-15" checked style="width:18px;height:18px;accent-color:#0ea5e9;margin:0;" /> Lv.15
              </label>
            </div>
          </div>

          <div style="background:#1e293b;border-radius:12px;padding:12px 14px;margin-bottom:12px;">
            <label style="display:flex;align-items:flex-start;gap:8px;cursor:pointer;">
              <input type="checkbox" data-el="skip-top1" checked style="width:17px;height:17px;accent-color:#0ea5e9;margin:2px 0 0;flex-shrink:0;" />
              <span>
                <span style="display:block;font-size:13px;font-weight:700;color:#f8fafc;">理論値(1,010,000)・1位記録済の譜面をスキップ</span>
                <span style="display:block;font-size:11px;color:#94a3b8;margin-top:2px;line-height:1.4;">順位不変の譜面の通信を省略して高速化します（理論値人数等も更新したい場合はOFF）</span>
              </span>
            </label>
          </div>

          <div style="background:#1e293b;border-radius:12px;padding:12px 14px;margin-bottom:12px;display:flex;align-items:center;justify-content:space-between;gap:8px;">
            <span style="font-size:12px;font-weight:700;color:#94a3b8;">リクエスト間隔</span>
            <select data-el="delay" style="background:#0f172a;color:#f8fafc;border:1px solid #475569;border-radius:8px;padding:6px 10px;font-size:13px;">
              <option value="50" selected>高速・標準（50ms / 推奨）</option>
              <option value="100">中速（100ms）</option>
              <option value="200">低速・安全（200ms）</option>
            </select>
          </div>

          <div data-el="estimate-box" style="background:rgba(14,165,233,0.10);border:1px solid rgba(56,189,248,0.28);border-radius:12px;padding:11px 14px;margin-bottom:16px;">
            <div style="display:flex;align-items:baseline;justify-content:space-between;gap:8px;flex-wrap:wrap;">
              <span style="font-size:12px;font-weight:700;color:#bae6fd;">おおよその所要時間</span>
              <span data-el="estimate-time" style="font-size:15px;font-weight:800;color:#38bdf8;">計算中...</span>
            </div>
            <div data-el="estimate-detail" style="font-size:11px;color:#94a3b8;margin-top:4px;line-height:1.45;"></div>
          </div>

          <div style="display:flex;gap:10px;">
            <button data-el="start-btn" type="button" style="flex:1;background:linear-gradient(135deg,#0284c7,#2563eb);color:#fff;border:none;border-radius:10px;padding:13px;font-size:15px;font-weight:700;cursor:pointer;">
              ランキング取得開始
            </button>
          </div>
        </div>

        <div data-el="progress-view" style="display:none;">
          <div data-el="status-text" style="font-size:14px;font-weight:700;color:#e2e8f0;margin-bottom:8px;">初期化中...</div>
          <div data-el="sub-text" style="font-size:12px;color:#94a3b8;margin-bottom:12px;min-height:18px;word-break:break-word;"></div>

          <div style="width:100%;height:12px;background:#1e293b;border-radius:999px;overflow:hidden;margin-bottom:10px;">
            <div data-el="bar" style="width:0%;height:100%;background:linear-gradient(90deg,#38bdf8,#818cf8);transition:width 0.15s ease;"></div>
          </div>

          <div style="display:flex;justify-content:space-between;font-size:12px;color:#94a3b8;margin-bottom:16px;gap:8px;flex-wrap:wrap;">
            <span data-el="count-label">0 / 0</span>
            <span data-el="ranked-label" style="color:#38bdf8;font-weight:700;">TOP100: 0 譜面</span>
            <span data-el="eta-label">残り -- 秒</span>
          </div>

          <div data-el="action-row" style="display:flex;gap:10px;">
            <button data-el="partial-btn" type="button" style="flex:1;background:#334155;color:#f8fafc;border:1px solid #475569;border-radius:10px;padding:11px;font-size:13px;font-weight:700;cursor:pointer;">
              中断してここまでの結果を送信
            </button>
            <button data-el="cancel-btn" type="button" style="background:transparent;color:#f87171;border:1px solid #7f1d1d;border-radius:10px;padding:11px 14px;font-size:13px;font-weight:700;cursor:pointer;">
              中止
            </button>
          </div>

          <div data-el="redirect-fallback" style="display:none;margin-top:14px;text-align:center;">
            <a data-el="redirect-link" href="${appBase}" style="display:inline-block;width:100%;box-sizing:border-box;background:#0ea5e9;color:#fff;text-decoration:none;padding:13px;border-radius:10px;font-weight:700;font-size:15px;">
              更新結果・差分ページを開く &rarr;
            </a>
          </div>
        </div>
      </div>
    </div>
  `;

  document.body.appendChild(host);

  const q = <T = HTMLElement>(name: string): T | null =>
    root.querySelector(`[data-el="${name}"]`) as unknown as T | null;

  let abortRequested = false;
  let partialCommitRequested = false;
  let fatalErrorOccurred = false;

  const closeOverlay = () => {
    abortRequested = true;
    host.remove();
  };

  q('close-top')?.addEventListener('click', closeOverlay);
  q('cancel-btn')?.addEventListener('click', closeOverlay);
  q<HTMLButtonElement>('partial-btn')?.addEventListener('click', () => {
    partialCommitRequested = true;
    const btn = q<HTMLButtonElement>('partial-btn');
    if (btn) {
      btn.disabled = true;
      btn.textContent = '中断処理中...';
    }
  });

  // 設定画面での所要時間見積もりロジック（並列数・対象レベル・理論値スキップ・間隔と連動）
  const levelEstimateCounts: Record<ParsedLevelLabel, LevelEstimateCount> = {
    '16': { total: 1, played: null, lockedTop1: 0 },
    '15+': { total: 37, played: null, lockedTop1: 0 },
    '15': { total: 186, played: null, lockedTop1: 0 },
  };
  let prefetchedLockedTop1Set: Set<string> | null = null;
  let prefetchedForPlayerName: string | null = null;
  let prefetchedSongGenres: Record<string, string> = {};
  const hasCachedGenreInit = Boolean(loadGenreCache()?.region);
  const measuredHttpMs = loadMeasuredHttpMs();

  const updateEstimateDisplay = () => {
    const estTimeEl = q('estimate-time');
    const estDetailEl = q('estimate-detail');
    const startBtnEl = q<HTMLButtonElement>('start-btn');
    if (!estTimeEl || !estDetailEl) return;

    const picked: ParsedLevelLabel[] = [];
    if (q<HTMLInputElement>('lv-16')?.checked) picked.push('16');
    if (q<HTMLInputElement>('lv-15p')?.checked) picked.push('15+');
    if (q<HTMLInputElement>('lv-15')?.checked) picked.push('15');

    if (picked.length === 0) {
      estTimeEl.textContent = '--';
      estDetailEl.textContent = '取得対象レベルを1つ以上選択してください。';
      if (startBtnEl) startBtnEl.style.opacity = '0.5';
      return;
    }
    if (startBtnEl) startBtnEl.style.opacity = '1';

    const skipTop1 = Boolean(q<HTMLInputElement>('skip-top1')?.checked);
    const selectedDelay = Number(q<HTMLSelectElement>('delay')?.value || 50);
    const concurrency = getConcurrencyForDelay(selectedDelay);

    let targetCharts = 0;
    let skippedCharts = 0;
    let hasPlayedData = false;

    for (const lv of picked) {
      const info = levelEstimateCounts[lv];
      const baseCount = info.played !== null ? info.played : info.total;
      if (info.played !== null) hasPlayedData = true;
      const skipCnt = skipTop1 ? Math.min(baseCount, info.lockedTop1) : 0;
      targetCharts += Math.max(0, baseCount - skipCnt);
      skippedCharts += skipCnt;
    }

    // 初期一覧取得 + (初回キャッシュ無し時のみジャンルスキャン) + 位相制御付き並列パイプライン実効速度
    const setupSec = 1.5 + (hasCachedGenreInit ? 0.8 : 3.0);
    const minGapMs = getMinPostGapMs(selectedDelay);
    const lowSingleMs = Math.max(160, Math.round(measuredHttpMs * 0.85)) + selectedDelay;
    const highSingleMs = Math.round(measuredHttpMs * 1.25) + selectedDelay;

    const lowEffectiveChartMs =
      concurrency > 1
        ? Math.max(minGapMs, Math.round(lowSingleMs / concurrency))
        : lowSingleMs;
    const highEffectiveChartMs =
      concurrency > 1
        ? Math.max(minGapMs + 25, Math.round(highSingleMs / concurrency))
        : highSingleMs;

    const minSec = Math.max(
      2,
      Math.round(setupSec + (targetCharts * lowEffectiveChartMs) / 1000)
    );
    const maxSec = Math.max(
      minSec + 2,
      Math.round(setupSec + 1.5 + (targetCharts * highEffectiveChartMs) / 1000)
    );

    if (targetCharts === 0) {
      estTimeEl.textContent = '約 2〜3秒';
    } else {
      estTimeEl.textContent = `約 ${formatDurationSec(minSec)}〜${formatDurationSec(maxSec)}`;
    }

    const detailParts: string[] = [
      hasPlayedData
        ? `通信予定: 約 ${targetCharts} 譜面`
        : `通信予定: 最大 ${targetCharts} 譜面（未プレイ曲は自動除外）`,
    ];
    if (skippedCharts > 0) {
      detailParts.push(`理論値1位スキップ: ${skippedCharts} 譜面`);
    }
    detailParts.push(
      concurrency > 1
        ? `間隔: ${selectedDelay}ms（${concurrency}並列）`
        : `間隔: ${selectedDelay}ms（直列）`
    );
    estDetailEl.textContent = detailParts.join(' / ');
  };

  for (const ctrlName of ['lv-16', 'lv-15p', 'lv-15', 'skip-top1', 'delay']) {
    q(ctrlName)?.addEventListener('change', updateEstimateDisplay);
  }
  updateEstimateDisplay();

  // モーダル表示直後にバックグラウンドでプレイヤー別スキップ数・譜面数・ジャンルヒントを取得
  const initialHomeCheck = parseHomeDoc(document);
  const initialHintPlayer =
    initialHomeCheck.isLoggedIn && initialHomeCheck.playerName
      ? initialHomeCheck.playerName
      : null;

  void fetch(`${apiBase.replace(/\/$/, '')}/api/v1/imports/skip-hints`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(
      initialHintPlayer ? { player: { playerName: initialHintPlayer } } : {}
    ),
  })
    .then((r) => (r.ok ? (r.json() as Promise<SkipHintsApiResponse>) : null))
    .then((data) => {
      if (!data) return;
      if (data.levelCounts) {
        for (const lv of ['16', '15+', '15'] as const) {
          const incoming = data.levelCounts[lv];
          if (incoming) {
            levelEstimateCounts[lv] = incoming;
          }
        }
      }
      if (data.songGenres) {
        prefetchedSongGenres = data.songGenres;
      }
      if (initialHintPlayer && Array.isArray(data.lockedTop1Charts)) {
        prefetchedLockedTop1Set = new Set(data.lockedTop1Charts);
        prefetchedForPlayerName = initialHintPlayer;
      }
      updateEstimateDisplay();
    })
    .catch(() => {
      // 通信失敗時はデフォルト概算値のまま継続
    });

  q('start-btn')?.addEventListener('click', async () => {
    const lv16 = q<HTMLInputElement>('lv-16')?.checked;
    const lv15p = q<HTMLInputElement>('lv-15p')?.checked;
    const lv15 = q<HTMLInputElement>('lv-15')?.checked;
    const skipLockedTop1Enabled = Boolean(q<HTMLInputElement>('skip-top1')?.checked);
    const delayMs = Number(q<HTMLSelectElement>('delay')?.value || 50);
    const targetConcurrency = getConcurrencyForDelay(delayMs);

    const selectedLevels: Array<{ code: number; label: ParsedLevelLabel }> = [];
    if (lv16) selectedLevels.push({ code: 24, label: '16' });
    if (lv15p) selectedLevels.push({ code: 23, label: '15+' });
    if (lv15) selectedLevels.push({ code: 22, label: '15' });

    if (selectedLevels.length === 0) {
      alert('取得対象のレベルを1つ以上選択してください。');
      return;
    }

    const configView = q('config-view')!;
    const progressView = q('progress-view')!;
    const statusText = q('status-text')!;
    const subText = q('sub-text')!;
    const barEl = q('bar')!;
    const countLabel = q('count-label')!;
    const rankedLabel = q('ranked-label')!;
    const etaLabel = q('eta-label')!;
    const actionRow = q('action-row')!;
    const redirectFallback = q('redirect-fallback')!;
    const redirectLink = q<HTMLAnchorElement>('redirect-link');

    configView.style.display = 'none';
    progressView.style.display = 'block';

    try {
      // Step 1: プレイヤープロフィール取得
      statusText.textContent = 'プレイヤー情報を確認中...';
      let homeProfile = parseHomeDoc(document);
      if (!homeProfile.isLoggedIn) {
        const homeDoc = await fetchDoc(`${CHUNI_BASE}/home/`);
        homeProfile = parseHomeDoc(homeDoc);
      }
      if (!homeProfile.isLoggedIn || !homeProfile.playerName) {
        throw new Error(
          'ログイン中のプレイヤー情報を取得できませんでした。CHUNITHM-NETのホーム画面が表示される状態で再度実行してください。'
        );
      }

      // Step 2: CSRF トークンの取得 ＆ 理論値1位確定済みスキップ対象・ジャンルヒントを並列取得
      const skipHintsPromise: Promise<{
        lockedSet: Set<string>;
        songGenres: Record<string, string>;
      }> =
        prefetchedLockedTop1Set && prefetchedForPlayerName === homeProfile.playerName
          ? Promise.resolve({
              lockedSet: skipLockedTop1Enabled ? prefetchedLockedTop1Set : new Set<string>(),
              songGenres: prefetchedSongGenres,
            })
          : fetch(`${apiBase.replace(/\/$/, '')}/api/v1/imports/skip-hints`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                player: { playerName: homeProfile.playerName },
              }),
            })
              .then((r) =>
                r.ok
                  ? (r.json() as Promise<SkipHintsApiResponse>)
                  : { lockedTop1Charts: [], songGenres: {} }
              )
              .then((d) => ({
                lockedSet: skipLockedTop1Enabled
                  ? new Set(d.lockedTop1Charts || [])
                  : new Set<string>(),
                songGenres: d.songGenres || prefetchedSongGenres,
              }))
              .catch(() => ({
                lockedSet: new Set<string>(),
                songGenres: prefetchedSongGenres,
              }));

      let token = extractTokenFromDoc(document) || homeProfile.token || '';
      if (!token) {
        statusText.textContent = '認証トークンを取得中...';
        const levelPageDoc = await fetchDoc(`${CHUNI_BASE}/record/musicLevel/`);
        token = extractTokenFromDoc(levelPageDoc) || '';
      }
      if (!token) {
        throw new Error(
          'CHUNITHM-NET のトークン取得に失敗しました。ページを再読み込みしてお試しください。'
        );
      }

      // Step 3: 選択されたレベルの譜面一覧を順番に取得（PRGセッション競合を防ぎ無駄な300KB再送をゼロにする）
      const allCharts: ParsedLevelChartItem[] = [];
      for (let li = 0; li < selectedLevels.length; li++) {
        if (abortRequested) return;
        const lv = selectedLevels[li];
        statusText.textContent = `Lv.${lv.label} の譜面一覧を取得中 (${li + 1} / ${selectedLevels.length})...`;
        const body = new URLSearchParams({
          level: String(lv.code),
          token,
        });
        const listDoc = await fetchDoc(`${CHUNI_BASE}/record/musicLevel/sendSearch/`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: body.toString(),
        });
        const parsedList = parseLevelListDoc(listDoc, lv.code);
        if (parsedList.token) token = parsedList.token;
        allCharts.push(...parsedList.charts.filter((c) => c.levelCode === lv.code));
      }

      if (allCharts.length === 0) {
        throw new Error(
          '対象レベルの譜面一覧が取得できませんでした（スタンダードコース加入状況等をご確認ください）。'
        );
      }

      const { lockedSet: lockedTop1Set, songGenres: serverSongGenres } = await skipHintsPromise;
      const rawPlayedCharts = allCharts.filter((c) => c.highScore > 0);
      const unplayedCharts = allCharts.filter((c) => c.highScore === 0);

      const skippedTop1Charts: ParsedLevelChartItem[] = [];
      const candidateChartsToFetch: ParsedLevelChartItem[] = [];
      for (const c of rawPlayedCharts) {
        if (
          skipLockedTop1Enabled &&
          c.highScore === 1010000 &&
          lockedTop1Set.has(`${c.idx}:${c.difficulty}`)
        ) {
          skippedTop1Charts.push(c);
        } else {
          candidateChartsToFetch.push(c);
        }
      }

      // Step 3.5 (案4): ジャンル・遷移フォーム情報のキャッシュ復元 ＋ サーバー配信ジャンルヒント補完
      let region = '';
      let filterFormFields: Record<string, string> = { category: '1' };
      let filterSendDiffPrefix = `${CHUNI_BASE}/ranking/send`;
      let filterStaticAction: string | null = null;
      const songFormByChartKey = new Map<string, SongRankingEntryMeta>();
      const songFormByIdx = new Map<number, SongRankingEntryMeta>();
      const genreCodeByNormLabel = new Map<string, { code: string; label: string }>();
      let defaultSongEntryTemplate: SongRankingEntryMeta | null = null;
      let activeRankingListKey = '';
      let activeSyncedDiff: 'Expert' | 'Master' | 'Ultima' | '' = '';
      let activeSyncedGenre = '';
      let rankingSessionWarmed = false;

      const existingCache = loadGenreCache();
      if (existingCache) {
        region = existingCache.region || '';
        filterFormFields = { ...existingCache.filterFormFields, category: '1' };
        filterSendDiffPrefix = existingCache.filterSendDiffPrefix || filterSendDiffPrefix;
        filterStaticAction = existingCache.filterStaticAction;
        for (const [idxStr, meta] of Object.entries(existingCache.songs)) {
          const idxNum = Number(idxStr);
          if (Number.isInteger(idxNum) && idxNum > 0 && meta?.action) {
            songFormByIdx.set(idxNum, meta);
            if (!defaultSongEntryTemplate) {
              defaultSongEntryTemplate = meta;
            }
            if (meta.genreCode && meta.genreCode !== '99' && meta.genreLabel) {
              genreCodeByNormLabel.set(normalizeGenreName(meta.genreLabel), {
                code: meta.genreCode,
                label: meta.genreLabel,
              });
            }
          }
        }

        // 案4: キャッシュ未登録の新曲でも、サーバーからのジャンル名ヒントと既知のジャンルコードが一致すればスキャン不要で補完
        if (defaultSongEntryTemplate && genreCodeByNormLabel.size > 0) {
          for (const c of candidateChartsToFetch) {
            if (songFormByIdx.has(c.idx)) continue;
            const hintedGenreName = serverSongGenres[String(c.idx)];
            if (!hintedGenreName) continue;
            const matchedGenre = genreCodeByNormLabel.get(normalizeGenreName(hintedGenreName));
            if (matchedGenre) {
              songFormByIdx.set(c.idx, {
                action: defaultSongEntryTemplate.action,
                rawFields: {
                  ...defaultSongEntryTemplate.rawFields,
                  genre: matchedGenre.code,
                  idx: String(c.idx),
                },
                genreCode: matchedGenre.code,
                genreLabel: matchedGenre.label,
              });
            }
          }
        }
      }

      const registerSongForms = (
        forms: Array<{
          idx: number;
          diffNum: number | null;
          action: string;
          fields: Record<string, string>;
        }>,
        fallbackGenreCode: string,
        genreLabel: string,
        diffHint: number | null
      ) => {
        if (fallbackGenreCode && fallbackGenreCode !== '99' && genreLabel) {
          genreCodeByNormLabel.set(normalizeGenreName(genreLabel), {
            code: fallbackGenreCode,
            label: genreLabel,
          });
        }
        for (const sf of forms) {
          const gCode = sf.fields.genre || fallbackGenreCode || '99';
          const existing = songFormByIdx.get(sf.idx);
          const meta: SongRankingEntryMeta = {
            action: sf.action,
            rawFields: stripTokenField(sf.fields),
            genreCode: gCode !== '99' ? gCode : existing?.genreCode || gCode,
            genreLabel:
              genreLabel ||
              existing?.genreLabel ||
              serverSongGenres[String(sf.idx)] ||
              '',
          };
          const dNum = sf.diffNum ?? diffHint;
          if (dNum !== null) {
            songFormByChartKey.set(`${sf.idx}:${dNum}`, meta);
          }
          if (!existing || gCode !== '99') {
            songFormByIdx.set(sf.idx, meta);
          }
          if (!defaultSongEntryTemplate) {
            defaultSongEntryTemplate = meta;
          }
        }
      };

      const persistCurrentGenreCache = () => {
        const songsObj: Record<string, SongRankingEntryMeta> = {};
        for (const [idxNum, meta] of songFormByIdx.entries()) {
          songsObj[String(idxNum)] = {
            action: meta.action,
            rawFields: stripTokenField(meta.rawFields),
            genreCode: meta.genreCode,
            genreLabel: meta.genreLabel,
          };
        }
        if (Object.keys(songsObj).length > 0 && region) {
          saveGenreCache({
            version: 1,
            updatedAt: Date.now(),
            region,
            filterFormFields: stripTokenField(filterFormFields),
            filterSendDiffPrefix,
            filterStaticAction,
            songs: songsObj,
          });
        }
      };

      let tokenRefreshInFlight: Promise<void> | null = null;
      const ensureFreshToken = async (): Promise<void> => {
        if (token) return;
        if (tokenRefreshInFlight) {
          await tokenRefreshInFlight;
          return;
        }
        tokenRefreshInFlight = (async () => {
          const refreshRes = await fetchDocWithMeta(`${CHUNI_BASE}/ranking/`);
          const refreshMeta = parseRankingListOrTopDoc(refreshRes.doc, refreshRes.url);
          if (refreshMeta.token) token = refreshMeta.token;
          if (refreshMeta.region) region = refreshMeta.region;
          rankingSessionWarmed = true;
          if (!token) {
            throw new Error(
              'CHUNITHM-NET のトークン再取得に失敗しました。再ログイン後にお試しください。'
            );
          }
        })().finally(() => {
          tokenRefreshInFlight = null;
        });
        await tokenRefreshInFlight;
      };

      const warmRankingTopOnce = async (): Promise<ReturnType<typeof parseRankingListOrTopDoc>> => {
        const rankingTopRes = await fetchDocWithMeta(`${CHUNI_BASE}/ranking/`);
        const topMeta = parseRankingListOrTopDoc(rankingTopRes.doc, rankingTopRes.url);
        if (topMeta.token) token = topMeta.token;
        if (topMeta.region) region = topMeta.region;
        filterFormFields = { ...topMeta.filterFormFields, category: '1' };
        filterSendDiffPrefix = topMeta.filterSendDiffPrefix || filterSendDiffPrefix;
        filterStaticAction = topMeta.filterStaticAction;
        rankingSessionWarmed = true;
        activeRankingListKey = '';
        activeSyncedDiff = '';
        activeSyncedGenre = '';
        registerSongForms(
          topMeta.songForms,
          topMeta.filterFormFields.genre || '99',
          '',
          null
        );
        return topMeta;
      };

      // 同時実行ワーカー間で同じ (diff, genre) の一覧同期を重複実行しないための排他ロック
      let syncMutexPromise: Promise<void> = Promise.resolve();
      const syncRankingGenreList = async (
        diffSuffix: 'Expert' | 'Master' | 'Ultima',
        diffNum: number,
        genreOpt: RankingGenreOption
      ): Promise<void> => {
        const desiredKey = `${diffSuffix}:${genreOpt.value}`;
        const run = async () => {
          if (activeRankingListKey === desiredKey) return;
          await ensureFreshToken();

          const postGenreListOnce = async (): Promise<FetchedDocMeta> => {
            const reqFields: Record<string, string> = {
              ...filterFormFields,
              category: '1',
              genre: genreOpt.value,
              token,
            };
            if (region) reqFields.region = region;
            const targetUrl = filterStaticAction || `${filterSendDiffPrefix}${diffSuffix}`;
            return fetchDocWithMeta(targetUrl, {
              method: 'POST',
              headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
              body: new URLSearchParams(reqFields).toString(),
            });
          };

          let listRes = await postGenreListOnce();
          if (listRes.isErrorPage || !listRes.url.includes('/ranking')) {
            // /ranking/ セッション未初期化だった場合はトップを1回開いてトークン・フォーム情報を更新し即リトライ
            await warmRankingTopOnce();
            listRes = await postGenreListOnce();
            if (listRes.isErrorPage) {
              token = '';
              await ensureFreshToken();
              return;
            }
          }

          const listMeta = parseRankingListOrTopDoc(listRes.doc, listRes.url);
          if (listMeta.token) token = listMeta.token;
          if (listMeta.region) region = listMeta.region;
          rankingSessionWarmed = true;
          registerSongForms(
            listMeta.songForms,
            genreOpt.value,
            genreOpt.value === '99' ? '' : genreOpt.label,
            diffNum
          );
          activeRankingListKey = desiredKey;
          activeSyncedDiff = diffSuffix;
          activeSyncedGenre = genreOpt.value;
        };
        const next = syncMutexPromise.then(run, run);
        syncMutexPromise = next;
        await next;
      };

      const runFullRankingGenreScan = async (): Promise<void> => {
        statusText.textContent = 'ランキング画面の構成を確認中...';
        subText.textContent = '初回または新曲検出のためジャンル情報を取得しています...';
        const topMeta = await warmRankingTopOnce();

        if (topMeta.levelTabUrl) {
          const rLvTop = await fetchDocWithMeta(topMeta.levelTabUrl);
          const rLvMeta = parseRankingListOrTopDoc(rLvTop.doc, rLvTop.url);
          if (rLvMeta.token) token = rLvMeta.token;
          if (rLvMeta.region) region = rLvMeta.region;
          const lvSearchUrl =
            rLvMeta.filterStaticAction || `${CHUNI_BASE}/ranking/musicLevel/sendSearch/`;
          for (const lv of selectedLevels) {
            if (abortRequested) return;
            statusText.textContent = `Lv.${lv.label} のランキング遷移情報を取得中...`;
            const params = new URLSearchParams({
              ...rLvMeta.filterFormFields,
              category: '1',
              level: String(lv.code),
              token,
            });
            if (region) params.set('region', region);
            const lvRes = await fetchDocWithMeta(lvSearchUrl, {
              method: 'POST',
              headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
              body: params.toString(),
            });
            if (!lvRes.isErrorPage) {
              const parsedLv = parseRankingListOrTopDoc(lvRes.doc, lvRes.url);
              if (parsedLv.token) token = parsedLv.token;
              registerSongForms(parsedLv.songForms, '99', '', null);
            }
            await sleep(Math.min(delayMs, 50));
          }
        } else {
          const specificGenres = topMeta.genreOptions.filter((g) => g.value !== '99');
          const allGenreOpt = topMeta.genreOptions.find((g) => g.value === '99');
          const genresToScan: RankingGenreOption[] =
            specificGenres.length > 0 && specificGenres.length <= 15
              ? specificGenres
              : allGenreOpt
                ? [allGenreOpt]
                : [{ value: topMeta.filterFormFields.genre || '99', label: '' }];

          for (let gi = 0; gi < genresToScan.length; gi++) {
            if (abortRequested) return;
            const g = genresToScan[gi];
            statusText.textContent = `ランキング楽曲リストを準備中 (${gi + 1} / ${genresToScan.length})...`;
            subText.textContent = g.label || `ジャンル ${g.value}`;
            await syncRankingGenreList('Master', 3, g);
            if (gi < genresToScan.length - 1) {
              await sleep(Math.min(delayMs, 50));
            }
          }
        }

        persistCurrentGenreCache();
      };

      if (candidateChartsToFetch.length > 0) {
        const allKnown =
          Boolean(region) &&
          candidateChartsToFetch.every((c) => {
            const cached = songFormByIdx.get(c.idx);
            return Boolean(cached?.genreCode && cached.genreCode !== '99');
          });

        if (!allKnown) {
          await runFullRankingGenreScan();
        }
      }

      // 全対象レベルを横断して「難易度(ULTIMA→MASTER→EXPERT) × ジャンル順」に整列
      const levelOrderMap = new Map<number, number>(
        selectedLevels.map((l, idx) => [l.code, idx])
      );
      const chartsToFetch = [...candidateChartsToFetch].sort((a, b) => {
        if (b.diffNum !== a.diffNum) return b.diffNum - a.diffNum;
        const ga = songFormByIdx.get(a.idx)?.genreCode || '';
        const gb = songFormByIdx.get(b.idx)?.genreCode || '';
        const gCmp = ga.localeCompare(gb);
        if (gCmp !== 0) return gCmp;
        return (levelOrderMap.get(a.levelCode) ?? 0) - (levelOrderMap.get(b.levelCode) ?? 0);
      });

      interface OutRecord {
        idx: number;
        difficulty: 'EXPERT' | 'MASTER' | 'ULTIMA';
        diffNum: number;
        levelCode: number;
        levelLabel: ParsedLevelLabel;
        title: string;
        artist: string;
        genre: string;
        imageId: string | null;
        highScore: number;
        clearLamp: string;
        comboLamp: string;
        rank: number | null;
        isOutOfRank: boolean;
        myAjcCount: number | null;
        achievedAt: string | null;
        top1Score: number | null;
        border100Rank: number | null;
        border100Score: number | null;
        top100AjcCount: number | null;
        rankingUpdatedAt: string | null;
        rankingFetched: boolean;
        skippedLockedTop1: boolean;
      }

      const collectedRecords: OutRecord[] = [
        ...unplayedCharts.map((u) => ({
          idx: u.idx,
          difficulty: u.difficulty,
          diffNum: u.diffNum,
          levelCode: u.levelCode,
          levelLabel: u.levelLabel,
          title: u.title,
          artist: '',
          genre: songFormByIdx.get(u.idx)?.genreLabel || serverSongGenres[String(u.idx)] || '',
          imageId: null,
          highScore: 0,
          clearLamp: u.clearLamp,
          comboLamp: u.comboLamp,
          rank: null,
          isOutOfRank: false,
          myAjcCount: null,
          achievedAt: null,
          top1Score: null,
          border100Rank: null,
          border100Score: null,
          top100AjcCount: null,
          rankingUpdatedAt: null,
          rankingFetched: false,
          skippedLockedTop1: false,
        })),
        ...skippedTop1Charts.map((s) => ({
          idx: s.idx,
          difficulty: s.difficulty,
          diffNum: s.diffNum,
          levelCode: s.levelCode,
          levelLabel: s.levelLabel,
          title: s.title,
          artist: '',
          genre: songFormByIdx.get(s.idx)?.genreLabel || serverSongGenres[String(s.idx)] || '',
          imageId: null,
          highScore: 1010000,
          clearLamp: s.clearLamp,
          comboLamp: s.comboLamp,
          rank: 1,
          isOutOfRank: false,
          myAjcCount: null,
          achievedAt: null,
          top1Score: 1010000,
          border100Rank: null,
          border100Score: null,
          top100AjcCount: null,
          rankingUpdatedAt: null,
          rankingFetched: false,
          skippedLockedTop1: true,
        })),
      ];

      // CHUNITHM-NET の musicRankingDetail/sendRanking{Diff} は「既に開いている曲の難易度切替」専用であり、
      // 曲の遷移は必ず /ranking/sendRankingDetail/ (Entry POST) で 1曲1通信で行う（無駄な Direct 試行を完全廃止）
      let allowParallelWorkers = targetConcurrency > 1;
      const minPostGapMs = getMinPostGapMs(delayMs);
      let nextPostAllowedAt = 0;

      const acquirePostDispatchSlot = async (): Promise<void> => {
        const now = Date.now();
        const scheduledAt = Math.max(now, nextPostAllowedAt);
        nextPostAllowedAt = scheduledAt + minPostGapMs;
        if (scheduledAt > now) {
          await sleep(scheduledAt - now);
        }
      };

      const chartIndexByKey = new Map<string, number>();
      for (let ci = 0; ci < chartsToFetch.length; ci++) {
        const ch = chartsToFetch[ci];
        chartIndexByKey.set(`${ch.idx}:${ch.diffNum}`, ci);
      }

      const resolveChartEntryMeta = (chart: ParsedLevelChartItem) => {
        const entry =
          songFormByChartKey.get(`${chart.idx}:${chart.diffNum}`) ||
          songFormByIdx.get(chart.idx) ||
          defaultSongEntryTemplate;
        const genreCode = entry?.genreCode || '99';
        const genreLabel =
          entry?.genreLabel || serverSongGenres[String(chart.idx)] || '';
        return { entry, genreCode, genreLabel };
      };

      const switchDifficultyOnDetailHtml = async (
        detailHtml: string,
        chart: ParsedLevelChartItem,
        fallbackGenre: string
      ): Promise<{ html: string; parsed: ParsedRankingDetailResult; url: string }> => {
        await ensureFreshToken();
        const sw = extractRankingDetailSwitchFieldsFast(detailHtml);
        if (sw.region && !region) region = sw.region;
        const params = new URLSearchParams({
          ...sw,
          category: '1',
          region: sw.region || region || '1',
          genre: sw.genre || fallbackGenre || '99',
          idx: String(chart.idx),
          token,
        });
        const swRes = await fetchHtmlWithMeta(
          `${CHUNI_BASE}/ranking/musicRankingDetail/sendRanking${chart.diffEndpointSuffix}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: params.toString(),
          }
        );
        if (swRes.isErrorPage) {
          activeRankingListKey = '';
          activeSyncedDiff = '';
          activeSyncedGenre = '';
          token = '';
          await ensureFreshToken();
        }
        const parsed = parseRankingDetailSmart(swRes.html);
        if (parsed.token) token = parsed.token;
        return { html: swRes.html, parsed, url: swRes.url };
      };

      const submitSongEntryFast = async (
        chart: ParsedLevelChartItem,
        targetEntry: SongRankingEntryMeta,
        genreCode: string,
        options?: { pacePost?: boolean; refreshOnErrorPage?: boolean }
      ): Promise<{
        html: string;
        parsed: ParsedRankingDetailResult;
        url: string;
        isError: boolean;
      }> => {
        await ensureFreshToken();
        if (options?.pacePost) {
          await acquirePostDispatchSlot();
        }
        const submitFields: Record<string, string> = {
          ...targetEntry.rawFields,
          idx: String(chart.idx),
          token,
        };
        if ('diff' in submitFields) submitFields.diff = String(chart.diffNum);
        if ('category' in submitFields) submitFields.category = '1';
        if ('region' in submitFields && region) submitFields.region = region;
        if ('genre' in submitFields && genreCode) submitFields.genre = genreCode;

        const r2 = await fetchHtmlWithMeta(targetEntry.action, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams(submitFields).toString(),
        });
        if (r2.isErrorPage && options?.refreshOnErrorPage) {
          activeRankingListKey = '';
          activeSyncedDiff = '';
          activeSyncedGenre = '';
          token = '';
          await ensureFreshToken();
        }
        const p2 = parseRankingDetailSmart(r2.html);
        if (p2.token) token = p2.token;
        return { html: r2.html, parsed: p2, url: r2.url, isError: r2.isErrorPage };
      };

      /**
       * 並列ワーカーパス (Pass 1) 専用の高速1ショット取得:
       * - POST 送信タイミングを minPostGapMs 間隔で位相制御し PRG 競合を最小化
       * - 万一 POST -> 302 -> GET で他ワーカーが要求した対象譜面の HTML を受け取った場合も、(idx, diffNum) 照合により即座にその譜面の正規データとして採用して通信ロスをゼロ化
       * - 並列中に GET /ranking/ 等のセッション書き換えは一切行わず、未回収分のみ Pass 2（直列）へ回す
       */
      const tryFastParallelChartFetch = async (
        chart: ParsedLevelChartItem
      ): Promise<
        | { kind: 'exact'; detail: ParsedRankingDetailResult; genreLabel: string }
        | {
            kind: 'swapped';
            matchedIndex: number;
            detail: ParsedRankingDetailResult;
            genreLabel: string;
          }
        | { kind: 'miss' }
      > => {
        const { entry, genreCode, genreLabel } = resolveChartEntryMeta(chart);
        if (!entry?.action) {
          return { kind: 'miss' };
        }

        const attempt = await submitSongEntryFast(chart, entry, genreCode, {
          pacePost: true,
          refreshOnErrorPage: false,
        });
        if (attempt.isError) {
          return { kind: 'miss' };
        }

        if (isMatchingRankingDetailFast(attempt.html, attempt.parsed, chart.idx, chart.diffNum)) {
          return { kind: 'exact', detail: attempt.parsed, genreLabel };
        }

        if (
          isRankingDetailHtmlFast(attempt.html) &&
          attempt.parsed.idx > 0 &&
          attempt.parsed.diffNum !== null
        ) {
          const swappedIdx = chartIndexByKey.get(
            `${attempt.parsed.idx}:${attempt.parsed.diffNum}`
          );
          if (swappedIdx !== undefined) {
            const swappedChart = chartsToFetch[swappedIdx];
            if (
              isMatchingRankingDetailFast(
                attempt.html,
                attempt.parsed,
                swappedChart.idx,
                swappedChart.diffNum
              )
            ) {
              const swappedMeta = resolveChartEntryMeta(swappedChart);
              return {
                kind: 'swapped',
                matchedIndex: swappedIdx,
                detail: attempt.parsed,
                genreLabel: swappedMeta.genreLabel,
              };
            }
          }
        }

        return { kind: 'miss' };
      };

      let genreSyncPolicy: 'unknown' | 'diff_only' | 'per_genre' = 'unknown';

      /**
       * 単独直列実行用（他ワーカーが一切動いていない安全な状態で 1曲1通信 Entry -> 一覧再同期 -> レコード詳細経由まで確実に解決する）
       */
      const fetchVerifiedChartRankingSerial = async (
        chart: ParsedLevelChartItem
      ): Promise<{ detail: ParsedRankingDetailResult; genreLabel: string }> => {
        let { entry, genreCode, genreLabel } = resolveChartEntryMeta(chart);
        let lastUrl = '';

        if (!entry?.action) {
          await runFullRankingGenreScan();
          ({ entry, genreCode, genreLabel } = resolveChartEntryMeta(chart));
        }

        // 1) Entry Mode (/ranking/sendRankingDetail/ に直接 POST — 1曲1リクエスト)
        if (entry?.action) {
          if (
            activeSyncedDiff !== chart.diffEndpointSuffix ||
            (genreSyncPolicy === 'per_genre' && activeSyncedGenre !== genreCode)
          ) {
            await syncRankingGenreList(chart.diffEndpointSuffix, chart.diffNum, {
              value: genreCode,
              label: genreLabel,
            });
            ({ entry, genreCode, genreLabel } = resolveChartEntryMeta(chart));
          }

          let attempt = await submitSongEntryFast(chart, entry!, genreCode, {
            pacePost: false,
            refreshOnErrorPage: true,
          });
          lastUrl = attempt.url;
          if (
            !attempt.isError &&
            isMatchingRankingDetailFast(attempt.html, attempt.parsed, chart.idx, chart.diffNum)
          ) {
            return { detail: attempt.parsed, genreLabel };
          }

          // セッション上の (難易度, ジャンル) 一覧を強制再同期して再試行
          activeRankingListKey = '';
          await syncRankingGenreList(chart.diffEndpointSuffix, chart.diffNum, {
            value: genreCode,
            label: genreLabel,
          });
          persistCurrentGenreCache();
          ({ entry, genreCode, genreLabel } = resolveChartEntryMeta(chart));

          attempt = await submitSongEntryFast(chart, entry!, genreCode, {
            pacePost: false,
            refreshOnErrorPage: true,
          });
          lastUrl = attempt.url;
          if (
            !attempt.isError &&
            isMatchingRankingDetailFast(attempt.html, attempt.parsed, chart.idx, chart.diffNum)
          ) {
            return { detail: attempt.parsed, genreLabel };
          }

          if (
            !attempt.isError &&
            isRankingDetailHtmlFast(attempt.html) &&
            (attempt.parsed.idx === 0 || attempt.parsed.idx === chart.idx) &&
            attempt.parsed.diffNum !== chart.diffNum
          ) {
            const switched = await switchDifficultyOnDetailHtml(attempt.html, chart, genreCode);
            lastUrl = switched.url;
            if (
              isMatchingRankingDetailFast(switched.html, switched.parsed, chart.idx, chart.diffNum)
            ) {
              return { detail: switched.parsed, genreLabel };
            }
          }
        }

        // 2) 最終フォールバック: レコード詳細 (/record/musicLevel/sendMusicDetail/) 経由
        for (let fbTry = 0; fbTry < 2; fbTry++) {
          if (fbTry > 0) await sleep(180);
          await ensureFreshToken();
          const recRes = await fetchDocWithMeta(`${CHUNI_BASE}/record/musicLevel/sendMusicDetail/`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({
              idx: String(chart.idx),
              genre: String(chart.levelCode),
              diff: String(chart.diffNum),
              token,
            }).toString(),
          });
          // レコード画面を経由すると /ranking/ セッション状態が変わる可能性があるのでリセットマーク
          activeRankingListKey = '';
          activeSyncedDiff = '';
          activeSyncedGenre = '';
          if (!recRes.isErrorPage) {
            const recToken = extractTokenFromDoc(recRes.doc);
            if (recToken) token = recToken;
            const rankForm = recRes.doc.querySelector('form[action*="ranking" i]');
            if (rankForm) {
              const rawAct = rankForm.getAttribute('action')?.trim() || '';
              const actUrl = new URL(rawAct, recRes.url).href;
              const rfFields = extractFormFields(rankForm);
              rfFields.token = token;
              const rfRes = await fetchDocWithMeta(actUrl, {
                method: 'POST',
                headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                body: new URLSearchParams(rfFields).toString(),
              });
              lastUrl = rfRes.url;
              const rfParsed = parseRankingDetailDoc(rfRes.doc);
              if (rfParsed.token) token = rfParsed.token;
              if (isMatchingRankingDetail(rfRes.doc, rfParsed, chart.idx, chart.diffNum)) {
                return { detail: rfParsed, genreLabel };
              }
              if (isRankingDetailDoc(rfRes.doc) && rfParsed.diffNum !== chart.diffNum) {
                const sw = await switchDifficultyOnDetailHtml(rfRes.html, chart, genreCode);
                lastUrl = sw.url;
                if (isMatchingRankingDetailFast(sw.html, sw.parsed, chart.idx, chart.diffNum)) {
                  return { detail: sw.parsed, genreLabel };
                }
              }
            }
          }
        }

        throw new Error(
          `ランキング詳細ページの取得に失敗しました (${chart.title} [${chart.difficulty}] / URL: ${lastUrl})。CHUNITHM-NETに再ログインしてお試しください。`
        );
      };

      // Step 4: Pass 1（高速並列パイプライン）＋ Pass 2（競合曲の単独直列リカバリ）の2段構成で高速かつ100%確実に取得
      let rankedInFound = skippedTop1Charts.length;
      rankedLabel.textContent = `TOP100: ${rankedInFound} 譜面`;
      const startTime = Date.now();
      const skipNoteParts: string[] = [];
      if (skippedTop1Charts.length > 0) {
        skipNoteParts.push(`理論値スキップ${skippedTop1Charts.length}曲`);
      }
      if (unplayedCharts.length > 0) {
        skipNoteParts.push(`未プレイ${unplayedCharts.length}曲`);
      }
      const skipSuffix = skipNoteParts.length > 0 ? ` (${skipNoteParts.join('・')})` : '';

      const fetchedResults: Array<OutRecord | null> = new Array(chartsToFetch.length).fill(null);
      let completedCount = 0;

      const updateProgressUi = (currentChart: ParsedLevelChartItem, modeLabel?: string) => {
        // エラー発生後や中止後は絶対にUIを上書きしない
        if (abortRequested || fatalErrorOccurred) return;

        const pct = Math.round((completedCount / Math.max(1, chartsToFetch.length)) * 100);
        barEl.style.width = `${pct}%`;
        countLabel.textContent = `${completedCount} / ${chartsToFetch.length}${skipSuffix}`;
        const activeWorkersNow = allowParallelWorkers ? targetConcurrency : 1;
        statusText.textContent =
          modeLabel ||
          (activeWorkersNow > 1
            ? `全国ランキング高速取得中 (Lv.${currentChart.levelLabel} ・ ${activeWorkersNow}並列)`
            : `全国ランキング取得中 (Lv.${currentChart.levelLabel})`);
        subText.textContent = `[${currentChart.difficulty}] ${currentChart.title}`;

        if (completedCount > 0) {
          const elapsedMs = Date.now() - startTime;
          const avgWallMsPerChart = elapsedMs / completedCount;
          const remainSec = Math.max(
            1,
            Math.ceil(((chartsToFetch.length - completedCount) * avgWallMsPerChart) / 1000)
          );
          etaLabel.textContent = `残り約 ${remainSec} 秒`;
        } else {
          const effConc = allowParallelWorkers ? targetConcurrency : 1;
          const estSec = Math.max(
            1,
            Math.ceil(
              (chartsToFetch.length * (delayMs + measuredHttpMs)) / (effConc * 1000)
            )
          );
          etaLabel.textContent = `残り約 ${estSec} 秒`;
        }
      };

      const recordVerifiedChartResult = (
        index: number,
        chart: ParsedLevelChartItem,
        detail: ParsedRankingDetailResult,
        genreLabel: string,
        modeLabel?: string
      ) => {
        if (abortRequested || fatalErrorOccurred) return;
        if (fetchedResults[index] !== null) return;

        if (detail.rank !== null) {
          rankedInFound++;
          rankedLabel.textContent = `TOP100: ${rankedInFound} 譜面`;
        }

        fetchedResults[index] = {
          idx: chart.idx,
          difficulty: chart.difficulty,
          diffNum: chart.diffNum,
          levelCode: chart.levelCode,
          levelLabel: chart.levelLabel,
          title: detail.title || chart.title,
          artist: detail.artist || '',
          genre: genreLabel,
          imageId: detail.imageId,
          highScore: detail.highScore > 0 ? detail.highScore : chart.highScore,
          clearLamp: chart.clearLamp,
          comboLamp: chart.comboLamp,
          rank: detail.rank,
          isOutOfRank: detail.rank === null,
          myAjcCount: detail.myAjcCount,
          achievedAt: detail.achievedAt,
          top1Score: detail.top1Score,
          border100Rank: detail.border100Rank,
          border100Score: detail.border100Score,
          top100AjcCount: detail.top100AjcCount,
          rankingUpdatedAt: detail.rankingUpdatedAt,
          rankingFetched: true,
          skippedLockedTop1: false,
        };

        completedCount++;
        updateProgressUi(chart, modeLabel);
      };

      const processSingleChartSerialAt = async (
        index: number,
        modeLabel?: string
      ): Promise<void> => {
        const chart = chartsToFetch[index];
        if (completedCount === 0 || modeLabel) {
          updateProgressUi(chart, modeLabel);
        }
        const { detail, genreLabel } = await fetchVerifiedChartRankingSerial(chart);
        recordVerifiedChartResult(index, chart, detail, genreLabel, modeLabel);
      };

      if (chartsToFetch.length > 0) {
        let parallelFatalError: unknown = null;
        let parallelAttempts = 0;
        let parallelProductive = 0;

        const runIndexRangePool = async (indices: number[]): Promise<void> => {
          const pendingIndices = indices.filter((idx) => fetchedResults[idx] === null);
          if (pendingIndices.length === 0) return;

          const workerCount = Math.min(
            allowParallelWorkers ? targetConcurrency : 1,
            pendingIndices.length
          );

          // 1並列（直列モード）のときは最初から完全直列関数で実行
          if (workerCount <= 1) {
            for (let pos = 0; pos < pendingIndices.length; pos++) {
              if (abortRequested || partialCommitRequested || fatalErrorOccurred) break;
              const targetIdx = pendingIndices[pos];
              if (fetchedResults[targetIdx] !== null) continue;
              await processSingleChartSerialAt(targetIdx);
              if (pos < pendingIndices.length - 1 && !abortRequested && !partialCommitRequested) {
                await sleep(delayMs);
              }
            }
            return;
          }

          let cursor = 0;

          const runWorker = async (workerId: number): Promise<void> => {
            while (!abortRequested && !partialCommitRequested && !fatalErrorOccurred) {
              if (workerId > 0 && !allowParallelWorkers) {
                return;
              }
              const pos = cursor++;
              if (pos >= pendingIndices.length) {
                return;
              }
              const chartIdx = pendingIndices[pos];
              if (fetchedResults[chartIdx] !== null) {
                // 別ワーカーがクロス照合で既に取得完了していた場合はスキップ
                continue;
              }
              const chart = chartsToFetch[chartIdx];

              try {
                if (!allowParallelWorkers) {
                  const { detail, genreLabel } = await fetchVerifiedChartRankingSerial(chart);
                  recordVerifiedChartResult(chartIdx, chart, detail, genreLabel);
                } else {
                  if (completedCount === 0 && pos === 0) {
                    updateProgressUi(chart);
                  }
                  const fastRes = await tryFastParallelChartFetch(chart);
                  parallelAttempts++;

                  if (fastRes.kind === 'exact') {
                    parallelProductive++;
                    recordVerifiedChartResult(chartIdx, chart, fastRes.detail, fastRes.genreLabel);
                  } else if (fastRes.kind === 'swapped') {
                    if (fetchedResults[fastRes.matchedIndex] === null) {
                      parallelProductive++;
                      recordVerifiedChartResult(
                        fastRes.matchedIndex,
                        chartsToFetch[fastRes.matchedIndex],
                        fastRes.detail,
                        fastRes.genreLabel
                      );
                    }
                  }

                  // 万一、並列リクエストの大半(>55%)が新規譜面を1件も回収できない異常環境のみ1並列へ縮退
                  if (
                    parallelAttempts >= 16 &&
                    parallelProductive / parallelAttempts < 0.45
                  ) {
                    allowParallelWorkers = false;
                  }
                }
              } catch (workerErr) {
                // ログイン切れ・HTTP通信断などの致命的エラー時は全ワーカーに即停止シグナルを出す
                parallelFatalError = workerErr;
                fatalErrorOccurred = true;
                abortRequested = true;
                return;
              }

              if (
                cursor < pendingIndices.length &&
                !partialCommitRequested &&
                !abortRequested &&
                !fatalErrorOccurred
              ) {
                await sleep(delayMs);
              }
            }
          };

          // Promise.allSettled で全ワーカーが完全に停止しきるまで待機する（裏で動き続ける現象を完全に防止）
          await Promise.allSettled(
            Array.from({ length: workerCount }, (_, wid) => runWorker(wid))
          );
        };

        // 難易度グループ (ULTIMA -> MASTER -> EXPERT) × ジャンルサブバケットに編成
        interface GenreBucket {
          genreCode: string;
          genreLabel: string;
          indices: number[];
        }
        interface DiffGroup {
          diffSuffix: 'Expert' | 'Master' | 'Ultima';
          diffNum: number;
          genreBuckets: GenreBucket[];
          allIndices: number[];
        }

        const diffGroups: DiffGroup[] = [];
        for (let idx = 0; idx < chartsToFetch.length; idx++) {
          const ch = chartsToFetch[idx];
          const { genreCode, genreLabel } = resolveChartEntryMeta(ch);

          let dg = diffGroups[diffGroups.length - 1];
          if (!dg || dg.diffSuffix !== ch.diffEndpointSuffix) {
            dg = {
              diffSuffix: ch.diffEndpointSuffix,
              diffNum: ch.diffNum,
              genreBuckets: [],
              allIndices: [],
            };
            diffGroups.push(dg);
          }
          dg.allIndices.push(idx);

          const lastGb = dg.genreBuckets[dg.genreBuckets.length - 1];
          if (lastGb && lastGb.genreCode === genreCode) {
            lastGb.indices.push(idx);
          } else {
            dg.genreBuckets.push({
              genreCode,
              genreLabel,
              indices: [idx],
            });
          }
        }

        // Pass 1: 難易度ごとに最小限の一覧同期を行い、2並列パイプラインで一括高速取得
        for (let di = 0; di < diffGroups.length; di++) {
          if (abortRequested || partialCommitRequested || fatalErrorOccurred) break;
          const dg = diffGroups[di];
          const firstGb = dg.genreBuckets[0];

          // 難易度の先頭ジャンルで1回セッション同期
          await syncRankingGenreList(dg.diffSuffix, dg.diffNum, {
            value: firstGb.genreCode,
            label: firstGb.genreLabel,
          });

          if (dg.genreBuckets.length === 1 || genreSyncPolicy === 'diff_only') {
            // 同一難易度内を途切れなく一気通貫で並列取得（ジャンル切替の通信・待機バブルをゼロ化）
            await runIndexRangePool(dg.allIndices);
          } else if (genreSyncPolicy === 'per_genre') {
            await runIndexRangePool(firstGb.indices);
            for (let gbi = 1; gbi < dg.genreBuckets.length; gbi++) {
              if (abortRequested || partialCommitRequested || fatalErrorOccurred) break;
              const gb = dg.genreBuckets[gbi];
              await syncRankingGenreList(dg.diffSuffix, dg.diffNum, {
                value: gb.genreCode,
                label: gb.genreLabel,
              });
              await runIndexRangePool(gb.indices);
            }
          } else {
            // genreSyncPolicy === 'unknown': 先頭ジャンル取得後、2つ目のジャンルの1曲目で「ジャンル同期省略可否」を1回だけ実測判定
            await runIndexRangePool(firstGb.indices);
            if (!abortRequested && !partialCommitRequested && !fatalErrorOccurred) {
              const secondGb = dg.genreBuckets[1];
              const probeIdx = secondGb.indices.find((i) => fetchedResults[i] === null);
              let canSkipGenreSync = false;

              if (probeIdx !== undefined) {
                const probeChart = chartsToFetch[probeIdx];
                const probeMeta = resolveChartEntryMeta(probeChart);
                if (probeMeta.entry?.action) {
                  try {
                    const probeRes = await submitSongEntryFast(
                      probeChart,
                      probeMeta.entry,
                      probeMeta.genreCode,
                      { pacePost: false, refreshOnErrorPage: false }
                    );
                    if (
                      !probeRes.isError &&
                      probeRes.parsed.idx === probeChart.idx &&
                      isMatchingRankingDetailFast(
                        probeRes.html,
                        probeRes.parsed,
                        probeChart.idx,
                        probeChart.diffNum
                      )
                    ) {
                      canSkipGenreSync = true;
                      recordVerifiedChartResult(
                        probeIdx,
                        probeChart,
                        probeRes.parsed,
                        probeMeta.genreLabel
                      );
                    }
                  } catch (probeErr) {
                    parallelFatalError = probeErr;
                    fatalErrorOccurred = true;
                    abortRequested = true;
                  }
                }
              }

              if (!abortRequested && !partialCommitRequested && !fatalErrorOccurred) {
                if (canSkipGenreSync) {
                  genreSyncPolicy = 'diff_only';
                  const restInDiff: number[] = [];
                  for (let gbi = 1; gbi < dg.genreBuckets.length; gbi++) {
                    restInDiff.push(...dg.genreBuckets[gbi].indices);
                  }
                  await runIndexRangePool(restInDiff);
                } else {
                  genreSyncPolicy = 'per_genre';
                  for (let gbi = 1; gbi < dg.genreBuckets.length; gbi++) {
                    if (abortRequested || partialCommitRequested || fatalErrorOccurred) break;
                    const gb = dg.genreBuckets[gbi];
                    await syncRankingGenreList(dg.diffSuffix, dg.diffNum, {
                      value: gb.genreCode,
                      label: gb.genreLabel,
                    });
                    await runIndexRangePool(gb.indices);
                  }
                }
              }
            }
          }
        }

        if (parallelFatalError) {
          throw parallelFatalError;
        }

        // Pass 2: 並列実行中に未取得となった残り譜面を、全ワーカー停止後に1曲ずつ直列で100%確実に回収する
        const missingIndices: number[] = [];
        for (let i = 0; i < chartsToFetch.length; i++) {
          if (fetchedResults[i] === null) {
            missingIndices.push(i);
          }
        }

        if (
          missingIndices.length > 0 &&
          !abortRequested &&
          !partialCommitRequested &&
          !fatalErrorOccurred
        ) {
          for (let ri = 0; ri < missingIndices.length; ri++) {
            if (abortRequested || partialCommitRequested || fatalErrorOccurred) break;
            const retryIdx = missingIndices[ri];
            if (fetchedResults[retryIdx] !== null) continue;
            const retryChart = chartsToFetch[retryIdx];
            await sleep(Math.max(delayMs, 50));
            await processSingleChartSerialAt(
              retryIdx,
              `未取得分を再確認中 (${ri + 1} / ${missingIndices.length} ・ Lv.${retryChart.levelLabel})`
            );
          }
        }
      }

      if (abortRequested) return;

      for (const item of fetchedResults) {
        if (item) collectedRecords.push(item);
      }

      persistCurrentGenreCache();

      const fetchedDoneCount = collectedRecords.filter((r) => r.rankingFetched).length;
      if (fetchedDoneCount >= 5) {
        const totalElapsedMs = Date.now() - startTime;
        const effectiveConc = allowParallelWorkers ? targetConcurrency : 1;
        const observedPerWorkerCycleMs = (totalElapsedMs * effectiveConc) / fetchedDoneCount;
        saveMeasuredHttpMs(observedPerWorkerCycleMs - delayMs);
      }

      barEl.style.width = '100%';
      countLabel.textContent = `完了 (${fetchedDoneCount} / ${chartsToFetch.length}${skipSuffix})`;
      etaLabel.textContent = '送信中...';
      statusText.textContent = 'CHUNI RANK TRACKER へデータを送信中...';
      subText.textContent = 'まもなく自動保存・更新差分画面へ移動します';
      actionRow.style.display = 'none';

      const stagingRes = await fetch(`${apiBase.replace(/\/$/, '')}/api/v1/imports/staging`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          version: 1,
          targetLevels: selectedLevels.map((l) => l.label),
          isPartial: partialCommitRequested,
          player: {
            playerName: homeProfile.playerName,
            rating: homeProfile.rating,
            overpower: homeProfile.overpower,
            honorText: homeProfile.honorText,
          },
          records: collectedRecords,
        }),
      });

      if (!stagingRes.ok) {
        const errBody = (await stagingRes.json().catch(() => ({}))) as { error?: string };
        throw new Error(errBody.error || `データ送信に失敗しました (HTTP ${stagingRes.status})`);
      }

      const { redirectUrl } = (await stagingRes.json()) as {
        importToken: string;
        redirectUrl: string;
      };

      statusText.textContent = 'データ取得・送信が完了しました！';
      subText.textContent = '自動で画面が切り替わらない場合は下のボタンを押してください。';
      etaLabel.textContent = '完了';
      if (redirectLink) redirectLink.href = redirectUrl;
      redirectFallback.style.display = 'block';

      location.href = redirectUrl;
    } catch (err) {
      // エラー発生時は必ず全ワーカーの停止フラグを立て、裏で取得が継続してエラー表示を上書きするのを完全に防ぐ
      fatalErrorOccurred = true;
      abortRequested = true;
      const msg = err instanceof Error ? err.message : '予期しないエラーが発生しました';
      statusText.style.color = '#f87171';
      statusText.textContent = 'エラーが発生しました';
      subText.textContent = msg;
      etaLabel.textContent = '停止';
      actionRow.style.display = 'flex';
      actionRow.innerHTML = `
        <button data-el="err-close" type="button" style="flex:1;background:#334155;color:#fff;border:none;border-radius:10px;padding:12px;font-weight:700;cursor:pointer;">
          閉じる
        </button>
      `;
      q('err-close')?.addEventListener('click', closeOverlay);
    }
  });
}

void runBookmarklet();
