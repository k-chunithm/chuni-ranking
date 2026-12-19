import {
  extractTokenFromDoc,
  ParsedLevelChartItem,
  ParsedLevelLabel,
  parseHomeDoc,
  parseLevelListDoc,
  parseRankingDetailDoc,
} from './parser';

declare const __API_BASE_URL__: string;
declare const __APP_BASE_URL__: string;

const CHUNI_NET_HOST = 'new.chunithm-net.com';
const CHUNI_BASE = 'https://new.chunithm-net.com/chuni-mobile/html/mobile';
const OVERLAY_HOST_ID = 'chuni-rk-modal-host';
const LEGACY_OVERLAY_ID = 'chuni-rank-tracker-overlay';

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function parseHtml(htmlText: string): Document {
  return new DOMParser().parseFromString(htmlText, 'text/html');
}

async function fetchDoc(url: string, init?: RequestInit): Promise<Document> {
  const res = await fetch(url, {
    credentials: 'same-origin',
    ...init,
  });
  if (!res.ok) {
    throw new Error(`CHUNITHM-NET 通信エラー (HTTP ${res.status})`);
  }
  const html = await res.text();
  if (html.includes('エラーが発生しました') && !html.includes('main_menu')) {
    throw new Error(
      'CHUNITHM-NET セッションエラーまたはアクセス制限が発生しました。再ログイン後にお試しください。'
    );
  }
  return parseHtml(html);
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
            対象レベルのプレイ済み譜面の全国ランキング順位を取得し、マイページへ送信します。
          </p>

          <div style="background:#1e293b;border-radius:12px;padding:14px;margin-bottom:14px;">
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

          <div style="background:#1e293b;border-radius:12px;padding:12px 14px;margin-bottom:18px;display:flex;align-items:center;justify-content:space-between;gap:8px;">
            <span style="font-size:12px;font-weight:700;color:#94a3b8;">サーバー負荷軽減ウェイト</span>
            <select data-el="delay" style="background:#0f172a;color:#f8fafc;border:1px solid #475569;border-radius:8px;padding:6px 10px;font-size:13px;">
              <option value="450" selected>標準 (450ms / 推奨)</option>
              <option value="650">低速・安全 (650ms)</option>
            </select>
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
              取り込み確認ページを開く &rarr;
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

  q('start-btn')?.addEventListener('click', async () => {
    const lv16 = q<HTMLInputElement>('lv-16')?.checked;
    const lv15p = q<HTMLInputElement>('lv-15p')?.checked;
    const lv15 = q<HTMLInputElement>('lv-15')?.checked;
    const delayMs = Number(q<HTMLSelectElement>('delay')?.value || 450);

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

      // Step 2: CSRF トークンの取得 (/home/ には form token が無い場合があるため /record/musicLevel/ から取得)
      let token = extractTokenFromDoc(document) || homeProfile.token;
      if (!token) {
        statusText.textContent = '認証トークンを取得中...';
        const levelPageDoc = await fetchDoc(`${CHUNI_BASE}/record/musicLevel/`);
        token = extractTokenFromDoc(levelPageDoc);
      }
      if (!token) {
        throw new Error(
          'CHUNITHM-NET のトークン取得に失敗しました。ページを再読み込みしてお試しください。'
        );
      }

      // Step 3: 選択されたレベルの譜面リスト取得
      const allCharts: ParsedLevelChartItem[] = [];
      for (const lv of selectedLevels) {
        if (abortRequested) return;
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
        await sleep(300);
      }

      if (allCharts.length === 0) {
        throw new Error(
          '対象レベルの譜面一覧が取得できませんでした（スタンダードコース加入状況等をご確認ください）。'
        );
      }

      const playedCharts = allCharts.filter((c) => c.highScore > 0);
      const unplayedCharts = allCharts.filter((c) => c.highScore === 0);

      // Step 4: プレイ済み譜面の全国ランキング詳細を直列＋ウェイト付きで取得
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
      }

      const collectedRecords: OutRecord[] = unplayedCharts.map((u) => ({
        idx: u.idx,
        difficulty: u.difficulty,
        diffNum: u.diffNum,
        levelCode: u.levelCode,
        levelLabel: u.levelLabel,
        title: u.title,
        artist: '',
        genre: '',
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
      }));

      let rankedInFound = 0;
      const startTime = Date.now();

      for (let i = 0; i < playedCharts.length; i++) {
        if (abortRequested) return;
        if (partialCommitRequested) break;

        const chart = playedCharts[i];
        const doneCount = i;
        const pct = Math.round((doneCount / playedCharts.length) * 100);
        barEl.style.width = `${pct}%`;
        countLabel.textContent = `${doneCount} / ${playedCharts.length} (未プレイ${unplayedCharts.length}曲除外)`;
        statusText.textContent = `全国ランキング取得中 (Lv.${chart.levelLabel})`;
        subText.textContent = `[${chart.difficulty}] ${chart.title}`;

        if (doneCount > 0) {
          const avgMsPerItem = (Date.now() - startTime) / doneCount;
          const remainSec = Math.max(
            1,
            Math.ceil(((playedCharts.length - doneCount) * avgMsPerItem) / 1000)
          );
          etaLabel.textContent = `残り約 ${remainSec} 秒`;
        } else {
          const estSec = Math.ceil((playedCharts.length * (delayMs + 180)) / 1000);
          etaLabel.textContent = `残り約 ${estSec} 秒`;
        }

        const params = new URLSearchParams({
          category: '1',
          idx: String(chart.idx),
          token,
        });

        const detailDoc = await fetchDoc(
          `${CHUNI_BASE}/ranking/musicRankingDetail/sendRanking${chart.diffEndpointSuffix}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: params.toString(),
          }
        );

        const detail = parseRankingDetailDoc(detailDoc);
        if (detail.token) token = detail.token;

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
          genre: '',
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
        });

        if (i < playedCharts.length - 1 && !partialCommitRequested) {
          await sleep(delayMs);
        }
      }

      if (abortRequested) return;

      barEl.style.width = '100%';
      countLabel.textContent = `完了 (${collectedRecords.filter((r) => r.rankingFetched).length} / ${playedCharts.length})`;
      etaLabel.textContent = '送信中...';
      statusText.textContent = 'CHUNI RANK TRACKER へデータを送信中...';
      subText.textContent = 'まもなく取り込み確認画面へ移動します';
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
