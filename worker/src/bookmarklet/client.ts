import {
  extractFormFields,
  extractRankingDetailSwitchFields,
  extractTokenFromDoc,
  isMatchingRankingDetail,
  isRankingDetailDoc,
  ParsedLevelChartItem,
  ParsedLevelLabel,
  ParsedRankingDetailResult,
  parseHomeDoc,
  parseLevelListDoc,
  parseRankingDetailDoc,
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
const STRATEGY_HINT_STORAGE_KEY = 'chuni_rk_strategy_v1';
const HTTP_LATENCY_STORAGE_KEY = 'chuni_rk_http_ms_v1';

interface LevelEstimateCount {
  total: number;
  played: number | null;
  lockedTop1: number;
}

interface SkipHintsApiResponse {
  lockedTop1Charts?: string[];
  levelCounts?: Partial<Record<ParsedLevelLabel, LevelEstimateCount>>;
}

function loadMeasuredHttpMs(): number {
  try {
    const raw = Number(localStorage.getItem(HTTP_LATENCY_STORAGE_KEY));
    if (Number.isFinite(raw) && raw >= 120 && raw <= 800) {
      return Math.round(raw);
    }
  } catch {
    // 無視
  }
  return 250;
}

function saveMeasuredHttpMs(ms: number): void {
  if (!Number.isFinite(ms)) return;
  const clamped = Math.max(120, Math.min(800, Math.round(ms)));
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

interface FetchedDocMeta {
  doc: Document;
  url: string;
  html: string;
  isErrorPage: boolean;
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

type StrategyHint = 'direct' | 'entry_nosync' | 'entry_sync';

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

function loadStrategyHint(): StrategyHint | null {
  try {
    const v = localStorage.getItem(STRATEGY_HINT_STORAGE_KEY);
    if (v === 'direct' || v === 'entry_nosync' || v === 'entry_sync') return v;
    return null;
  } catch {
    return null;
  }
}

function saveStrategyHint(hint: StrategyHint): void {
  try {
    localStorage.setItem(STRATEGY_HINT_STORAGE_KEY, hint);
  } catch {
    // 無視
  }
}

function stripTokenField(fields: Record<string, string>): Record<string, string> {
  const copy = { ...fields };
  delete copy.token;
  return copy;
}

async function fetchDocWithMeta(url: string, init?: RequestInit): Promise<FetchedDocMeta> {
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
    doc: parseHtml(html),
    url: finalUrl,
    html,
    isErrorPage,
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

  // 既にオーバーレイが開いている場合は削除して再生成（旧IDも含めて除去）
  document.getElementById(LEGACY_OVERLAY_ID)?.remove();
  document.getElementById(OVERLAY_HOST_ID)?.remove();

  // 広告ブロッカー（EasyList / AdGuard 等の ##div[id^="crt-"] ルール）および
  // CHUNITHM-NET 側のグローバルCSS干渉を完全に防ぐため Shadow DOM 内に描画する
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
            <div data-el="bar" style="width:0%;height:100%;background:linear-gradient(90deg,#38bdf8,#818cf8);transition:width 0.2s ease;"></div>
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

  // 設定画面での所要時間見積もりロジック（対象レベル・理論値スキップ・リクエスト間隔と連動）
  const levelEstimateCounts: Record<ParsedLevelLabel, LevelEstimateCount> = {
    '16': { total: 1, played: null, lockedTop1: 0 },
    '15+': { total: 37, played: null, lockedTop1: 0 },
    '15': { total: 186, played: null, lockedTop1: 0 },
  };
  let prefetchedLockedTop1Set: Set<string> | null = null;
  let prefetchedForPlayerName: string | null = null;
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

    // 初期一覧取得 + (キャッシュ無しの初回のみジャンルスキャン) + 1譜面あたり通信時間 + ウェイト間隔
    const setupSec =
      1.2 +
      picked.length * (0.35 + Math.min(selectedDelay, 100) / 1000) +
      (hasCachedGenreInit ? 0 : 3.2);

    const lowPerChartMs = Math.max(150, Math.round(measuredHttpMs * 0.85)) + selectedDelay;
    const highPerChartMs = Math.round(measuredHttpMs * 1.25) + selectedDelay;

    const minSec = Math.max(2, Math.round(setupSec + (targetCharts * lowPerChartMs) / 1000));
    const maxSec = Math.max(
      minSec + 2,
      Math.round(setupSec + 1.5 + (targetCharts * highPerChartMs) / 1000)
    );

    if (targetCharts === 0) {
      estTimeEl.textContent = '約 2〜4秒';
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
    detailParts.push(`間隔: ${selectedDelay}ms`);
    estDetailEl.textContent = detailParts.join(' / ');
  };

  for (const ctrlName of ['lv-16', 'lv-15p', 'lv-15', 'skip-top1', 'delay']) {
    q(ctrlName)?.addEventListener('change', updateEstimateDisplay);
  }
  updateEstimateDisplay();

  // モーダル表示直後にバックグラウンドでプレイヤー別スキップ数・譜面数を取得し見積もり精度を更新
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

      // Step 2: CSRF トークンの取得 ＆ 理論値1位確定済みスキップ対象リストを並列取得（設定画面で取得済なら再利用）
      const skipHintsPromise: Promise<Set<string>> = !skipLockedTop1Enabled
        ? Promise.resolve(new Set<string>())
        : prefetchedLockedTop1Set && prefetchedForPlayerName === homeProfile.playerName
          ? Promise.resolve(prefetchedLockedTop1Set)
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
                  : { lockedTop1Charts: [] }
              )
              .then((d) => new Set(d.lockedTop1Charts || []))
              .catch(() => new Set<string>());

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

      // Step 3: 選択されたレベルの譜面リスト取得
      const allCharts: ParsedLevelChartItem[] = [];
      for (let li = 0; li < selectedLevels.length; li++) {
        if (abortRequested) return;
        const lv = selectedLevels[li];
        statusText.textContent = `Lv.${lv.label} の譜面一覧を取得中...`;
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
        allCharts.push(...parsedList.charts);
        if (li < selectedLevels.length - 1) {
          await sleep(Math.min(delayMs, 100));
        }
      }

      if (allCharts.length === 0) {
        throw new Error(
          '対象レベルの譜面一覧が取得できませんでした（スタンダードコース加入状況等をご確認ください）。'
        );
      }

      const lockedTop1Set = await skipHintsPromise;
      const rawPlayedCharts = allCharts.filter((c) => c.highScore > 0);
      const unplayedCharts = allCharts.filter((c) => c.highScore === 0);

      // 案1: すでに「理論値(1,010,000)かつ1位」として保存済みの譜面をスキップ対象に分離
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

      // Step 3.5 (案5): ジャンル・遷移フォーム情報のキャッシュ復元（未キャッシュ新曲がある場合のみ /ranking/ をスキャン）
      let region = '1';
      let filterFormFields: Record<string, string> = { category: '1' };
      let filterSendDiffPrefix = `${CHUNI_BASE}/ranking/send`;
      let filterStaticAction: string | null = null;
      const songFormByChartKey = new Map<string, SongRankingEntryMeta>();
      const songFormByIdx = new Map<number, SongRankingEntryMeta>();
      let defaultSongEntryTemplate: SongRankingEntryMeta | null = null;
      let activeRankingListKey = '';
      let usedCachedGenreMap = false;

      const existingCache = loadGenreCache();
      if (existingCache) {
        region = existingCache.region || '1';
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
        for (const sf of forms) {
          const gCode = sf.fields.genre || fallbackGenreCode || '99';
          const existing = songFormByIdx.get(sf.idx);
          const meta: SongRankingEntryMeta = {
            action: sf.action,
            rawFields: stripTokenField(sf.fields),
            genreCode: gCode !== '99' ? gCode : existing?.genreCode || gCode,
            genreLabel: genreLabel || existing?.genreLabel || '',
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
        if (Object.keys(songsObj).length > 0) {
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

      const ensureFreshToken = async (): Promise<void> => {
        if (token) return;
        const refreshRes = await fetchDocWithMeta(`${CHUNI_BASE}/ranking/`);
        const refreshMeta = parseRankingListOrTopDoc(refreshRes.doc, refreshRes.url);
        if (refreshMeta.token) token = refreshMeta.token;
        if (refreshMeta.region) region = refreshMeta.region;
        if (!token) {
          throw new Error(
            'CHUNITHM-NET のトークン再取得に失敗しました。再ログイン後にお試しください。'
          );
        }
      };

      const syncRankingGenreList = async (
        diffSuffix: 'Expert' | 'Master' | 'Ultima',
        diffNum: number,
        genreOpt: RankingGenreOption
      ): Promise<void> => {
        await ensureFreshToken();
        const reqFields: Record<string, string> = {
          ...filterFormFields,
          category: '1',
          genre: genreOpt.value,
          token,
        };
        if (region) reqFields.region = region;
        const targetUrl = filterStaticAction || `${filterSendDiffPrefix}${diffSuffix}`;
        const listRes = await fetchDocWithMeta(targetUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams(reqFields).toString(),
        });
        if (listRes.isErrorPage) {
          token = '';
          await ensureFreshToken();
          return;
        }
        const listMeta = parseRankingListOrTopDoc(listRes.doc, listRes.url);
        if (listMeta.token) token = listMeta.token;
        if (listMeta.region) region = listMeta.region;
        registerSongForms(
          listMeta.songForms,
          genreOpt.value,
          genreOpt.value === '99' ? '' : genreOpt.label,
          diffNum
        );
        activeRankingListKey = `${diffSuffix}:${genreOpt.value}`;
      };

      const runFullRankingGenreScan = async (): Promise<void> => {
        statusText.textContent = 'ランキング画面の構成を確認中...';
        subText.textContent = '初回または新曲検出のためジャンル情報を取得しています...';
        const rankingTopRes = await fetchDocWithMeta(`${CHUNI_BASE}/ranking/`);
        const topMeta = parseRankingListOrTopDoc(rankingTopRes.doc, rankingTopRes.url);
        if (topMeta.token) token = topMeta.token;
        if (topMeta.region) region = topMeta.region;
        filterFormFields = { ...topMeta.filterFormFields, category: '1' };
        filterSendDiffPrefix = topMeta.filterSendDiffPrefix || filterSendDiffPrefix;
        filterStaticAction = topMeta.filterStaticAction;

        registerSongForms(
          topMeta.songForms,
          topMeta.filterFormFields.genre || '99',
          '',
          null
        );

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
            await sleep(100);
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
              await sleep(100);
            }
          }
        }

        persistCurrentGenreCache();
        usedCachedGenreMap = false;
      };

      if (candidateChartsToFetch.length > 0) {
        const allCached =
          Boolean(existingCache?.region) &&
          candidateChartsToFetch.every((c) => {
            const cached = songFormByIdx.get(c.idx);
            return Boolean(cached?.action && cached.genreCode);
          });

        if (allCached) {
          usedCachedGenreMap = true;
        } else {
          await runFullRankingGenreScan();
        }
      }

      // 案5: 全対象レベルを横断して「難易度(ULTIMA→MASTER→EXPERT) × ジャンル順」にまとめ、セッション切替通信を最小化する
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

      // Step 4: プレイ済み譜面の全国ランキング詳細を直列＋ウェイト付きで検証取得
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
          genre: songFormByIdx.get(u.idx)?.genreLabel || '',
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
          genre: songFormByIdx.get(s.idx)?.genreLabel || '',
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

      // 前回成功した取得方式のヒントを復元し、無駄なプローブ通信を省く
      const savedHint = loadStrategyHint();
      let strategyMode: 'auto' | 'direct' | 'entry' =
        savedHint === 'direct'
          ? 'direct'
          : savedHint === 'entry_nosync' || savedHint === 'entry_sync'
            ? 'entry'
            : 'auto';
      let directVerifiedFirstIdx: number | null = null;
      let entryNeedsListSync = savedHint === 'entry_sync';

      const switchDifficultyOnDetailDoc = async (
        detailDoc: Document,
        chart: ParsedLevelChartItem,
        fallbackGenre: string
      ): Promise<{ doc: Document; parsed: ParsedRankingDetailResult; url: string }> => {
        await ensureFreshToken();
        const sw = extractRankingDetailSwitchFields(detailDoc);
        const params = new URLSearchParams({
          ...sw,
          category: '1',
          region: sw.region || region || '1',
          genre: sw.genre || fallbackGenre || '99',
          idx: String(chart.idx),
          token,
        });
        const swRes = await fetchDocWithMeta(
          `${CHUNI_BASE}/ranking/musicRankingDetail/sendRanking${chart.diffEndpointSuffix}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: params.toString(),
          }
        );
        if (swRes.isErrorPage) {
          token = '';
          await ensureFreshToken();
        }
        const parsed = parseRankingDetailDoc(swRes.doc);
        if (parsed.token) token = parsed.token;
        return { doc: swRes.doc, parsed, url: swRes.url };
      };

      const fetchVerifiedChartRanking = async (
        chart: ParsedLevelChartItem
      ): Promise<{ detail: ParsedRankingDetailResult; genreLabel: string }> => {
        let entry =
          songFormByChartKey.get(`${chart.idx}:${chart.diffNum}`) ||
          songFormByIdx.get(chart.idx) ||
          defaultSongEntryTemplate;
        let genreCode = entry?.genreCode || '99';
        let genreLabel = entry?.genreLabel || '';
        let lastUrl = '';

        // 1) Direct POST (musicRankingDetail/sendRanking{Diff} に category + region + genre + idx + token を送信)
        if (strategyMode === 'auto' || strategyMode === 'direct') {
          await ensureFreshToken();
          const directParams = new URLSearchParams({
            category: '1',
            region: region || '1',
            genre: genreCode,
            idx: String(chart.idx),
            token,
          });
          const r1 = await fetchDocWithMeta(
            `${CHUNI_BASE}/ranking/musicRankingDetail/sendRanking${chart.diffEndpointSuffix}`,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
              body: directParams.toString(),
            }
          );
          lastUrl = r1.url;
          if (r1.isErrorPage) {
            token = '';
            await ensureFreshToken();
          } else {
            const p1 = parseRankingDetailDoc(r1.doc);
            if (p1.token) token = p1.token;
            if (isMatchingRankingDetail(r1.doc, p1, chart.idx, chart.diffNum)) {
              if (strategyMode === 'auto') {
                if (directVerifiedFirstIdx === null) {
                  directVerifiedFirstIdx = chart.idx;
                } else if (directVerifiedFirstIdx !== chart.idx) {
                  strategyMode = 'direct';
                  saveStrategyHint('direct');
                }
              }
              return { detail: p1, genreLabel };
            }
          }
          strategyMode = 'entry';
        }

        // キャッシュから復元したフォームが無い、またはキャッシュ利用時に遷移失敗した場合は一度再スキャン
        if (!entry?.action && usedCachedGenreMap) {
          await runFullRankingGenreScan();
          entry =
            songFormByChartKey.get(`${chart.idx}:${chart.diffNum}`) ||
            songFormByIdx.get(chart.idx) ||
            defaultSongEntryTemplate;
          genreCode = entry?.genreCode || '99';
          genreLabel = entry?.genreLabel || '';
        }

        // 2) Entry Mode (/ranking/ 一覧の楽曲フォーム action を送信)
        if (entry?.action) {
          const submitSongEntry = async (
            targetEntry: SongRankingEntryMeta
          ): Promise<{
            doc: Document;
            parsed: ParsedRankingDetailResult;
            url: string;
            isError: boolean;
          }> => {
            await ensureFreshToken();
            const submitFields: Record<string, string> = {
              ...targetEntry.rawFields,
              idx: String(chart.idx),
              token,
            };
            if ('diff' in submitFields) submitFields.diff = String(chart.diffNum);
            if ('category' in submitFields) submitFields.category = '1';
            if ('region' in submitFields && region) submitFields.region = region;
            if ('genre' in submitFields && genreCode) submitFields.genre = genreCode;

            const r2 = await fetchDocWithMeta(targetEntry.action, {
              method: 'POST',
              headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
              body: new URLSearchParams(submitFields).toString(),
            });
            lastUrl = r2.url;
            if (r2.isErrorPage) {
              token = '';
              await ensureFreshToken();
            }
            const p2 = parseRankingDetailDoc(r2.doc);
            if (p2.token) token = p2.token;
            return { doc: r2.doc, parsed: p2, url: r2.url, isError: r2.isErrorPage };
          };

          const desiredListKey = `${chart.diffEndpointSuffix}:${genreCode}`;
          if (entryNeedsListSync && activeRankingListKey !== desiredListKey) {
            await syncRankingGenreList(chart.diffEndpointSuffix, chart.diffNum, {
              value: genreCode,
              label: genreLabel,
            });
            entry =
              songFormByChartKey.get(`${chart.idx}:${chart.diffNum}`) ||
              songFormByIdx.get(chart.idx) ||
              entry;
          }

          let attempt = await submitSongEntry(entry);
          if (isMatchingRankingDetail(attempt.doc, attempt.parsed, chart.idx, chart.diffNum)) {
            saveStrategyHint(entryNeedsListSync ? 'entry_sync' : 'entry_nosync');
            return { detail: attempt.parsed, genreLabel };
          }

          // セッション上の (難易度, ジャンル) 一覧と同期が必要だった場合、同期して再試行
          if (
            !isRankingDetailDoc(attempt.doc) ||
            (attempt.parsed.idx > 0 && attempt.parsed.idx !== chart.idx)
          ) {
            if (usedCachedGenreMap) {
              // キャッシュされたURLが古くなっていた可能性に備え /ranking/ トップのトークン・設定を更新
              const topRes = await fetchDocWithMeta(`${CHUNI_BASE}/ranking/`);
              const tm = parseRankingListOrTopDoc(topRes.doc, topRes.url);
              if (tm.token) token = tm.token;
              if (tm.region) region = tm.region;
              filterFormFields = { ...tm.filterFormFields, category: '1' };
              filterSendDiffPrefix = tm.filterSendDiffPrefix || filterSendDiffPrefix;
              filterStaticAction = tm.filterStaticAction;
              usedCachedGenreMap = false;
            }
            entryNeedsListSync = true;
            await syncRankingGenreList(chart.diffEndpointSuffix, chart.diffNum, {
              value: genreCode,
              label: genreLabel,
            });
            persistCurrentGenreCache();
            entry =
              songFormByChartKey.get(`${chart.idx}:${chart.diffNum}`) ||
              songFormByIdx.get(chart.idx) ||
              entry;
            attempt = await submitSongEntry(entry);
            if (isMatchingRankingDetail(attempt.doc, attempt.parsed, chart.idx, chart.diffNum)) {
              saveStrategyHint('entry_sync');
              return { detail: attempt.parsed, genreLabel };
            }
          }

          // 曲は一致したが難易度が異なる場合 (例: Master で開かれたため Ultima へ切替)
          if (
            isRankingDetailDoc(attempt.doc) &&
            (attempt.parsed.idx === 0 || attempt.parsed.idx === chart.idx) &&
            attempt.parsed.diffNum !== chart.diffNum
          ) {
            entryNeedsListSync = true;
            saveStrategyHint('entry_sync');
            const switched = await switchDifficultyOnDetailDoc(attempt.doc, chart, genreCode);
            lastUrl = switched.url;
            if (isMatchingRankingDetail(switched.doc, switched.parsed, chart.idx, chart.diffNum)) {
              return { detail: switched.parsed, genreLabel };
            }
          }
        }

        // 3) 最終フォールバック: レコード詳細 (/record/musicLevel/sendMusicDetail/) 経由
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
              const sw = await switchDifficultyOnDetailDoc(rfRes.doc, chart, genreCode);
              lastUrl = sw.url;
              if (isMatchingRankingDetail(sw.doc, sw.parsed, chart.idx, chart.diffNum)) {
                return { detail: sw.parsed, genreLabel };
              }
            }
          }
        }

        throw new Error(
          `ランキング詳細ページの取得に失敗しました (${chart.title} [${chart.difficulty}] / URL: ${lastUrl})。CHUNITHM-NETに再ログインしてお試しください。`
        );
      };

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

      for (let i = 0; i < chartsToFetch.length; i++) {
        if (abortRequested) return;
        if (partialCommitRequested) break;

        const chart = chartsToFetch[i];
        const doneCount = i;
        const pct = Math.round((doneCount / chartsToFetch.length) * 100);
        barEl.style.width = `${pct}%`;
        countLabel.textContent = `${doneCount} / ${chartsToFetch.length}${skipSuffix}`;
        statusText.textContent = `全国ランキング取得中 (Lv.${chart.levelLabel})`;
        subText.textContent = `[${chart.difficulty}] ${chart.title}`;

        if (doneCount > 0) {
          const avgMsPerItem = (Date.now() - startTime) / doneCount;
          const remainSec = Math.max(
            1,
            Math.ceil(((chartsToFetch.length - doneCount) * avgMsPerItem) / 1000)
          );
          etaLabel.textContent = `残り約 ${remainSec} 秒`;
        } else {
          const estSec = Math.max(
            1,
            Math.ceil((chartsToFetch.length * (delayMs + measuredHttpMs)) / 1000)
          );
          etaLabel.textContent = `残り約 ${estSec} 秒`;
        }

        const { detail, genreLabel } = await fetchVerifiedChartRanking(chart);

        if (detail.rank !== null) {
          rankedInFound++;
          rankedLabel.textContent = `TOP100: ${rankedInFound} 譜面`;
        }

        collectedRecords.push({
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
        });

        if (i < chartsToFetch.length - 1 && !partialCommitRequested) {
          await sleep(delayMs);
        }
      }

      if (abortRequested) return;

      const fetchedDoneCount = collectedRecords.filter((r) => r.rankingFetched).length;
      if (fetchedDoneCount >= 5) {
        const totalElapsedMs = Date.now() - startTime;
        const totalSleptMs = Math.max(0, fetchedDoneCount - 1) * delayMs;
        const observedHttpMs = (totalElapsedMs - totalSleptMs) / fetchedDoneCount;
        saveMeasuredHttpMs(observedHttpMs);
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
      const msg = err instanceof Error ? err.message : '予期しないエラーが発生しました';
      statusText.style.color = '#f87171';
      statusText.textContent = 'エラーが発生しました';
      subText.textContent = msg;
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
