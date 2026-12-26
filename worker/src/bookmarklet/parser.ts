export type ParsedDifficulty = 'EXPERT' | 'MASTER' | 'ULTIMA';
export type ParsedLevelLabel = '15' | '15+' | '16';
export type ParsedClearLamp =
  | 'NONE'
  | 'FAILED'
  | 'CLEAR'
  | 'HARD'
  | 'BRAVE'
  | 'ABSOLUTE'
  | 'CATASTROPHY';
export type ParsedComboLamp = 'NONE' | 'FC' | 'AJ' | 'AJC';

export interface ParsedHomeProfile {
  isLoggedIn: boolean;
  playerName: string | null;
  rating: number | null;
  overpower: string | null;
  honorText: string | null;
  lastPlayDate: string | null;
  token: string | null;
}

export interface ParsedLevelChartItem {
  idx: number;
  difficulty: ParsedDifficulty;
  diffNum: number;
  diffEndpointSuffix: 'Expert' | 'Master' | 'Ultima';
  levelCode: number;
  levelLabel: ParsedLevelLabel;
  title: string;
  highScore: number;
  clearLamp: ParsedClearLamp;
  comboLamp: ParsedComboLamp;
}

export interface ParsedLevelListResult {
  token: string | null;
  charts: ParsedLevelChartItem[];
}

export interface ParsedRankingDetailResult {
  token: string | null;
  idx: number;
  difficulty: ParsedDifficulty | null;
  diffNum: number | null;
  levelCode: number | null;
  levelLabel: ParsedLevelLabel | null;
  title: string;
  artist: string;
  imageId: string | null;
  highScore: number;
  rankingUpdatedAt: string | null;
  rank: number | null;
  isOutOfRank: boolean;
  achievedAt: string | null;
  myAjcCount: number | null;
  top1Score: number | null;
  border100Rank: number | null;
  border100Score: number | null;
  top100AjcCount: number;
}

export interface RankingGenreOption {
  value: string;
  label: string;
}

export interface RankingSongFormItem {
  idx: number;
  diffNum: number | null;
  action: string;
  fields: Record<string, string>;
}

export interface ParsedRankingListOrTopResult {
  token: string | null;
  region: string | null;
  genreOptions: RankingGenreOption[];
  levelTabUrl: string | null;
  filterFormFields: Record<string, string>;
  filterSendDiffPrefix: string;
  filterStaticAction: string | null;
  songForms: RankingSongFormItem[];
}

export function levelCodeToLabel(code: number): ParsedLevelLabel | null {
  if (code === 22) return '15';
  if (code === 23) return '15+';
  if (code === 24) return '16';
  return null;
}

export function diffNumToMeta(diffNum: number): {
  difficulty: ParsedDifficulty;
  endpointSuffix: 'Expert' | 'Master' | 'Ultima';
} | null {
  if (diffNum === 2) return { difficulty: 'EXPERT', endpointSuffix: 'Expert' };
  if (diffNum === 3) return { difficulty: 'MASTER', endpointSuffix: 'Master' };
  if (diffNum === 4) return { difficulty: 'ULTIMA', endpointSuffix: 'Ultima' };
  return null;
}

function parseScoreInt(raw: string | null | undefined): number {
  if (!raw) return 0;
  const cleaned = raw.replace(/,/g, '').trim();
  const num = Number(cleaned);
  return Number.isFinite(num) && num >= 0 ? Math.floor(num) : 0;
}

function extractLevelCodeFromImgSrc(src: string | null | undefined): number | null {
  if (!src) return null;
  const m = src.match(/level_(\d+)\.png/);
  return m ? Number(m[1]) : null;
}

function resolveUrl(rawUrl: string, baseUrl: string): string {
  try {
    return new URL(rawUrl, baseUrl).href;
  } catch {
    return rawUrl;
  }
}

function stripJsComments(code: string): string {
  return code
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n')
    .map((line) => line.replace(/^\s*\/\/.*$/, ''))
    .join('\n');
}

function decodeHtmlEntities(raw: string): string {
  if (!raw || !raw.includes('&')) return raw;
  return raw.replace(
    /&(?:#(\d+)|#x([0-9a-fA-F]+)|(amp|lt|gt|quot|apos|nbsp));/gi,
    (full, dec?: string, hex?: string, named?: string) => {
      if (dec) {
        const cp = Number(dec);
        return Number.isFinite(cp) && cp > 0 ? String.fromCodePoint(cp) : full;
      }
      if (hex) {
        const cp = parseInt(hex, 16);
        return Number.isFinite(cp) && cp > 0 ? String.fromCodePoint(cp) : full;
      }
      switch ((named || '').toLowerCase()) {
        case 'amp':
          return '&';
        case 'lt':
          return '<';
        case 'gt':
          return '>';
        case 'quot':
          return '"';
        case 'apos':
          return "'";
        case 'nbsp':
          return ' ';
        default:
          return full;
      }
    }
  );
}

export function extractTokenFromHtmlFast(html: string): string | null {
  const m =
    html.match(/<input[^>]*\bname=["']token["'][^>]*\bvalue=["']([^"']+)["']/i) ||
    html.match(/<input[^>]*\bvalue=["']([^"']+)["'][^>]*\bname=["']token["']/i);
  return m?.[1]?.trim() || null;
}

export function extractTokenFromDoc(doc: Document): string | null {
  const input = doc.querySelector<HTMLInputElement>('input[name="token"]');
  return input?.getAttribute('value')?.trim() || input?.value?.trim() || null;
}

export function extractFormFields(form: Element): Record<string, string> {
  const fields: Record<string, string> = {};

  form.querySelectorAll('input[name]').forEach((el) => {
    const name = el.getAttribute('name')?.trim();
    if (!name) return;
    const type = (el.getAttribute('type') || 'text').toLowerCase();
    if (type === 'submit' || type === 'button' || type === 'reset' || type === 'image') {
      return;
    }
    if ((type === 'checkbox' || type === 'radio') && !el.hasAttribute('checked')) {
      return;
    }
    fields[name] = el.getAttribute('value') ?? '';
  });

  form.querySelectorAll('select[name]').forEach((sel) => {
    const name = sel.getAttribute('name')?.trim();
    if (!name) return;
    const selectedOpt =
      sel.querySelector('option[selected]') || sel.querySelector('option');
    if (selectedOpt) {
      fields[name] = selectedOpt.getAttribute('value') ?? '';
    }
  });

  return fields;
}

/**
 * レスポンスの Document が本当に楽曲別ランキング詳細画面 (musicRankingDetail) かどうか判定する
 */
export function isRankingDetailDoc(doc: Document): boolean {
  return Boolean(
    doc.querySelector('.rank_playdata_highscore') ||
      doc.querySelector('.ranking_update') ||
      doc.querySelector('.box01 .rank_block') ||
      doc.querySelector('form[action*="ranking/musicRankingDetail/sendMusicDetail"]')
  );
}

/**
 * 取得したランキング詳細画面が要求した楽曲 (idx) および難易度 (diffNum) と一致しているか検証する
 */
export function isMatchingRankingDetail(
  doc: Document,
  parsed: ParsedRankingDetailResult,
  expectedIdx: number,
  expectedDiffNum: number
): boolean {
  if (!isRankingDetailDoc(doc)) return false;
  if (parsed.idx > 0 && parsed.idx !== expectedIdx) return false;
  if (parsed.diffNum !== null && parsed.diffNum !== expectedDiffNum) return false;
  return true;
}

/**
 * musicRankingDetail 画面内の難易度切替フォーム (category / region / genre / idx / token) を抽出する
 */
export function extractRankingDetailSwitchFields(doc: Document): Record<string, string> {
  const forms = Array.from(doc.querySelectorAll('form'));
  for (const form of forms) {
    if (
      form.querySelector('select[name="category"]') ||
      form.querySelector('.difficulty_btn_block')
    ) {
      return extractFormFields(form);
    }
  }
  return {};
}

/**
 * ランキングトップ (/ranking/) またはジャンル・レベル別ランキング一覧画面から
 * 検索フォーム設定 (region, genre選択肢, send{Diff} URL) および各楽曲の遷移フォームを抽出する
 */
export function parseRankingListOrTopDoc(
  doc: Document,
  baseUrl = 'https://new.chunithm-net.com/chuni-mobile/html/mobile/ranking/'
): ParsedRankingListOrTopResult {
  const token = extractTokenFromDoc(doc);

  const levelAnchor = doc.querySelector('a[href*="/ranking/musicLevel"]');
  const levelTabHref = levelAnchor?.getAttribute('href')?.trim() || '';
  const levelTabUrl = levelTabHref ? resolveUrl(levelTabHref, baseUrl) : null;

  const genreOptions: RankingGenreOption[] = [];
  doc.querySelectorAll('select[name="genre"] option').forEach((opt) => {
    const value = opt.getAttribute('value')?.trim() ?? '';
    const label = opt.textContent?.trim() ?? '';
    if (value !== '') {
      genreOptions.push({ value, label });
    }
  });

  // スクリプト内の form.attr('action', '...'+diff) 等を解析 (コメント行は除外)
  let scriptDiffPrefix: string | null = null;
  let scriptStaticAction: string | null = null;
  doc.querySelectorAll('script').forEach((scr) => {
    const raw = scr.textContent || '';
    if (!raw.includes('action')) return;
    const cleaned = stripJsComments(raw);

    const diffMatch = cleaned.match(
      /attr\(\s*['"]action['"]\s*,\s*['"]([^'"]+)['"]\s*\+\s*diff\b/
    );
    if (diffMatch && !diffMatch[1].includes('musicRankingDetail/sendRanking')) {
      scriptDiffPrefix = resolveUrl(diffMatch[1], baseUrl);
    }

    const staticMatch = cleaned.match(
      /attr\(\s*['"]action['"]\s*,\s*['"]([^'"]+)['"]\s*\)/
    );
    if (staticMatch) {
      scriptStaticAction = resolveUrl(staticMatch[1], baseUrl);
    }
  });

  const allForms = Array.from(doc.querySelectorAll('form'));
  let filterForm: Element | null = null;
  for (const form of allForms) {
    if (
      form.querySelector('select[name="genre"]') ||
      form.querySelector('select[name="level"]') ||
      form.querySelector('select[name="category"]') ||
      form.querySelector('.difficulty_btn_block')
    ) {
      filterForm = form;
      break;
    }
  }

  const filterFormFields = filterForm ? extractFormFields(filterForm) : {};
  const rawFilterAction = filterForm?.getAttribute('action')?.trim() || '';
  const filterStaticAction = rawFilterAction ? resolveUrl(rawFilterAction, baseUrl) : null;

  let region: string | null = filterFormFields.region || null;
  if (!region) {
    const regionInput = doc.querySelector('input[name="region"]');
    if (regionInput) {
      region = regionInput.getAttribute('value')?.trim() || null;
    } else {
      const regionOpt =
        doc.querySelector('select[name="region"] option[selected]') ||
        doc.querySelector('select[name="region"] option[value]:not([value=""])');
      region = regionOpt?.getAttribute('value')?.trim() || null;
    }
  }

  const defaultPrefixBase = baseUrl.replace(/\/ranking\/.*$/, '/ranking/');
  const filterSendDiffPrefix =
    scriptDiffPrefix || resolveUrl('send', defaultPrefixBase);

  const songForms: RankingSongFormItem[] = [];
  for (const form of allForms) {
    if (form === filterForm) continue;
    const rawAction = form.getAttribute('action')?.trim() || '';
    if (rawAction.includes('sendMusicDetail')) continue;

    const fields = extractFormFields(form);
    const idxNum = Number(fields.idx || 0);
    if (!Number.isInteger(idxNum) || idxNum <= 0) {
      // button[name="idx"] パターンへのフォールバック
      const idxBtn = form.querySelector('button[name="idx"]');
      const btnIdx = Number(idxBtn?.getAttribute('value') || 0);
      if (!Number.isInteger(btnIdx) || btnIdx <= 0) continue;
      fields.idx = String(btnIdx);
    }

    const finalIdx = Number(fields.idx);
    const diffRaw = fields.diff !== undefined ? Number(fields.diff) : NaN;
    const diffNum = Number.isInteger(diffRaw) ? diffRaw : null;
    const action = rawAction
      ? resolveUrl(rawAction, baseUrl)
      : scriptStaticAction || '';

    if (!action) continue;

    songForms.push({
      idx: finalIdx,
      diffNum,
      action,
      fields,
    });
  }

  return {
    token,
    region,
    genreOptions,
    levelTabUrl,
    filterFormFields,
    filterSendDiffPrefix,
    filterStaticAction,
    songForms,
  };
}

/**
 * ホーム画面 (/chuni-mobile/html/mobile/home/) のHTMLからプレイヤープロフィールを抽出する
 */
export function parseHomeDoc(doc: Document): ParsedHomeProfile {
  const playerName = doc.querySelector('.player_name_in')?.textContent?.trim() || null;
  const honorText =
    doc.querySelector('.player_honor_text span')?.textContent?.trim() ||
    doc.querySelector('.player_honor_text')?.textContent?.trim() ||
    null;
  const overpower = doc.querySelector('.player_overpower_text')?.textContent?.trim() || null;
  const lastPlayDate = doc.querySelector('.player_lastplaydate_text')?.textContent?.trim() || null;

  // レーティング画像列 (例: rating_kiwami_01.png, _07.png, _comma.png, _03.png, _02.png -> 17.32)
  let ratingStr = '';
  const ratingImgs = doc.querySelectorAll('.player_rating_num_block img');
  ratingImgs.forEach((img) => {
    const src = img.getAttribute('src') || '';
    if (src.includes('comma')) {
      ratingStr += '.';
    } else {
      const m = src.match(/_(\d{2})\.png/);
      if (m) {
        ratingStr += String(Number(m[1]));
      }
    }
  });
  const parsedRating = ratingStr ? Number(ratingStr) : NaN;
  const rating = Number.isFinite(parsedRating) ? parsedRating : null;

  return {
    isLoggedIn: Boolean(playerName),
    playerName,
    rating,
    overpower,
    honorText,
    lastPlayDate,
    token: extractTokenFromDoc(doc),
  };
}

/**
 * レベル別レコード一覧画面 (/record/musicLevel/sendSearch/) のHTMLから対象譜面一覧を抽出する
 */
export function parseLevelListDoc(
  doc: Document,
  fallbackLevelCode?: number
): ParsedLevelListResult {
  const token = extractTokenFromDoc(doc);
  const forms = doc.querySelectorAll('form[action*="sendMusicDetail"]');
  const charts: ParsedLevelChartItem[] = [];

  forms.forEach((form) => {
    const idxVal = Number(form.querySelector('input[name="idx"]')?.getAttribute('value') || 0);
    const diffNum = Number(form.querySelector('input[name="diff"]')?.getAttribute('value') || 0);
    const diffMeta = diffNumToMeta(diffNum);
    if (!idxVal || !diffMeta) return;

    const levelImgSrc = form.querySelector('.music_level_name img')?.getAttribute('src');
    const levelCode = extractLevelCodeFromImgSrc(levelImgSrc) ?? fallbackLevelCode ?? 0;
    const levelLabel = levelCodeToLabel(levelCode);
    if (!levelLabel) return;

    const title = form.querySelector('.music_title')?.textContent?.trim() || '';
    if (!title) return;

    const highScoreText = form.querySelector('.play_musicdata_highscore span')?.textContent;
    const highScore = parseScoreInt(highScoreText);

    let clearLamp: ParsedClearLamp = 'NONE';
    let comboLamp: ParsedComboLamp = 'NONE';

    const iconImgs = form.querySelectorAll('.play_musicdata_icon img');
    iconImgs.forEach((img) => {
      const src = img.getAttribute('src') || '';
      if (src.includes('icon_catastrophy')) clearLamp = 'CATASTROPHY';
      else if (src.includes('icon_absolute')) clearLamp = 'ABSOLUTE';
      else if (src.includes('icon_brave')) clearLamp = 'BRAVE';
      else if (src.includes('icon_hard')) clearLamp = 'HARD';
      else if (src.includes('icon_clear')) clearLamp = 'CLEAR';
      else if (src.includes('icon_failed')) clearLamp = 'FAILED';

      if (src.includes('icon_alljusticecritical')) comboLamp = 'AJC';
      else if (src.includes('icon_alljustice')) comboLamp = 'AJ';
      else if (src.includes('icon_fullcombo')) comboLamp = 'FC';
    });

    charts.push({
      idx: idxVal,
      difficulty: diffMeta.difficulty,
      diffNum,
      diffEndpointSuffix: diffMeta.endpointSuffix,
      levelCode,
      levelLabel,
      title,
      highScore,
      clearLamp,
      comboLamp,
    });
  });

  return { token, charts };
}

/**
 * DOMParser を使わず生のHTML文字列から高速にランキング詳細画面かどうかを判定する (案5)
 */
export function isRankingDetailHtmlFast(html: string): boolean {
  return (
    html.includes('rank_playdata_highscore') ||
    html.includes('ranking_update') ||
    html.includes('ranking/musicRankingDetail/sendMusicDetail')
  );
}

/**
 * 生HTML高速パーサー結果が要求した (idx, diffNum) と一致しているか検証する (案5)
 */
export function isMatchingRankingDetailFast(
  html: string,
  parsed: ParsedRankingDetailResult,
  expectedIdx: number,
  expectedDiffNum: number
): boolean {
  if (!isRankingDetailHtmlFast(html)) return false;
  if (parsed.idx > 0 && parsed.idx !== expectedIdx) return false;
  if (parsed.diffNum !== null && parsed.diffNum !== expectedDiffNum) return false;
  return true;
}

/**
 * musicRankingDetail 画面内の難易度切替フォーム hidden 値を DOMParser なしで高速抽出する (案5)
 */
export function extractRankingDetailSwitchFieldsFast(html: string): Record<string, string> {
  const fields: Record<string, string> = {};
  const formIdx = html.indexOf('difficulty_btn_block');
  if (formIdx === -1) return fields;

  const start = Math.max(0, html.lastIndexOf('<form', formIdx));
  const endPos = html.indexOf('</form>', formIdx);
  const formHtml = html.slice(start, endPos !== -1 ? endPos : formIdx + 1200);

  const catOpt =
    formHtml.match(
      /<select[^>]*\bname=["']category["'][\s\S]*?<option[^>]*\bvalue=["']([^"']*)["'][^>]*\bselected\b/i
    ) ||
    formHtml.match(
      /<select[^>]*\bname=["']category["'][\s\S]*?<option[^>]*\bvalue=["']([^"']*)["']/i
    );
  if (catOpt) {
    fields.category = catOpt[1];
  }

  const inputRegex = /<input\b([^>]*)>/gi;
  let match: RegExpExecArray | null;
  while ((match = inputRegex.exec(formHtml)) !== null) {
    const attrs = match[1];
    const nameMatch = attrs.match(/\bname=["']([^"']+)["']/i);
    if (!nameMatch) continue;
    const typeMatch = attrs.match(/\btype=["']([^"']+)["']/i);
    const type = (typeMatch?.[1] || 'text').toLowerCase();
    if (type === 'submit' || type === 'button' || type === 'reset' || type === 'image') {
      continue;
    }
    const valMatch = attrs.match(/\bvalue=["']([^"']*)["']/i);
    fields[nameMatch[1].trim()] = valMatch ? decodeHtmlEntities(valMatch[1]) : '';
  }

  return fields;
}

/**
 * 約90KBの楽曲別全国ランキングHTMLから DOMParser を使わず直接順位・ボーダー・理論値人数を高速抽出する (案5)
 */
export function parseRankingDetailHtmlFast(html: string): ParsedRankingDetailResult {
  // ヘッダー・曲データ部は先頭約12KB以内にすべて収まっているため探索範囲を限定してさらに高速化
  const updPos = html.indexOf('ranking_update');
  const headHtml = updPos !== -1 ? html.slice(0, updPos + 200) : html.slice(0, 16000);

  const token = extractTokenFromHtmlFast(headHtml);

  const idxMatch =
    headHtml.match(/<input[^>]*\bname=["']idx["'][^>]*\bvalue=["'](\d+)["']/i) ||
    headHtml.match(/<input[^>]*\bvalue=["'](\d+)["'][^>]*\bname=["']idx["']/i);
  const idx = idxMatch ? Number(idxMatch[1]) : 0;

  let diffNum: number | null = null;
  const sendDetailPos = headHtml.indexOf('sendMusicDetail');
  if (sendDetailPos !== -1) {
    const detailFormChunk = headHtml.slice(sendDetailPos, sendDetailPos + 700);
    const diffMatch =
      detailFormChunk.match(/<input[^>]*\bname=["']diff["'][^>]*\bvalue=["'](\d+)["']/i) ||
      detailFormChunk.match(/<input[^>]*\bvalue=["'](\d+)["'][^>]*\bname=["']diff["']/i);
    if (diffMatch) {
      const parsedDiff = Number(diffMatch[1]);
      if (Number.isInteger(parsedDiff)) diffNum = parsedDiff;
    }
  }
  if (diffNum === null) {
    const trackMatch = headHtml.match(
      /class=["'][^"']*play_track_result[^"']*["'][\s\S]{0,300}?<img[^>]*\bsrc=["']([^"']+)["']/i
    );
    const diffImgSrc = (trackMatch?.[1] || '').toLowerCase();
    if (diffImgSrc.includes('ultimate') || diffImgSrc.includes('ultima')) diffNum = 4;
    else if (diffImgSrc.includes('master')) diffNum = 3;
    else if (diffImgSrc.includes('expert')) diffNum = 2;
  }
  const diffMeta = diffNum !== null ? diffNumToMeta(diffNum) : null;

  const lvMatch = headHtml.match(
    /class=["'][^"']*ranking_musicdata_level[^"']*["'][\s\S]{0,300}?level_(\d+)\.png/i
  );
  const levelCode = lvMatch ? Number(lvMatch[1]) : null;
  const levelLabel = levelCode !== null ? levelCodeToLabel(levelCode) : null;

  let title = '';
  const titlePos = headHtml.indexOf('course_musicdata_title_text');
  if (titlePos !== -1) {
    const titleSlice = headHtml
      .slice(titlePos, titlePos + 800)
      .replace(/<div[^>]*\bcourse_musiclist_we_star\b[^>]*>[\s\S]*?<\/div>/gi, '');
    const tMatch = titleSlice.match(/^[^>]*>([\s\S]*?)<\/div>/i);
    if (tMatch) {
      title = decodeHtmlEntities(tMatch[1].replace(/<[^>]+>/g, '')).trim();
    }
  }

  let artist = '';
  const artistMatch = headHtml.match(
    /class=["'][^"']*course_musicdata_artist[^"']*["'][^>]*>([\s\S]*?)<\/div>/i
  );
  if (artistMatch) {
    artist = decodeHtmlEntities(artistMatch[1].replace(/<[^>]+>/g, '')).trim();
  }

  let imageId: string | null = null;
  const jacketMatch = headHtml.match(
    /class=["'][^"']*play_jacket_img[^"']*["'][\s\S]{0,300}?<img[^>]*\bsrc=["']([^"']+)["']/i
  );
  if (jacketMatch) {
    const imgIdMatch = jacketMatch[1].match(
      /\/([a-zA-Z0-9_-]+)\.(?:jpg|jpeg|png|webp)(?:\?.*)?$/i
    );
    if (imgIdMatch) imageId = imgIdMatch[1];
  }

  const hsMatch = headHtml.match(
    /class=["'][^"']*rank_playdata_highscore[^"']*["'][\s\S]{0,300}?class=["'][^"']*text_b[^"']*["'][^>]*>([\d,\s]+)</i
  );
  const highScore = hsMatch ? parseScoreInt(hsMatch[1]) : 0;

  let rankingUpdatedAt: string | null = null;
  const updMatch = headHtml.match(
    /class=["'][^"']*ranking_update[^"']*["'][^>]*>([\s\S]*?)<\/div>/i
  );
  if (updMatch) {
    const rawUpd = decodeHtmlEntities(updMatch[1].replace(/<[^>]+>/g, '')).trim();
    rankingUpdatedAt = rawUpd ? rawUpd.replace(/^.*更新日時[：:]\s*/, '').trim() : null;
  }

  // ランキング一覧ブロック (.box01: ranking_update 以降 〜 btn_back 手前)
  let rank: number | null = null;
  let achievedAt: string | null = null;
  let myAjcCount: number | null = null;
  let top1Score: number | null = null;
  let border100Rank: number | null = null;
  let border100Score: number | null = null;
  let top100AjcCount = 0;

  if (updPos !== -1) {
    const backPos = html.indexOf('btn_back', updPos);
    const boxHtml = html.slice(updPos, backPos !== -1 ? backPos : html.length);

    // 1. 自己順位 (.rank_block_inner_mine)
    const minePos = boxHtml.indexOf('rank_block_inner_mine');
    if (minePos !== -1) {
      const nextInnerPos = boxHtml.indexOf('rank_block_inner', minePos + 22);
      const mineChunk = boxHtml.slice(
        minePos,
        nextInnerPos !== -1 ? nextInnerPos : minePos + 1400
      );

      const rMatch = mineChunk.match(
        /class=["'][^"']*rank_block_rank[^"']*["'][^>]*>\s*(\d+)\s*</i
      );
      if (rMatch) {
        const rNum = Number(rMatch[1]);
        if (Number.isInteger(rNum) && rNum >= 1 && rNum <= 100) {
          rank = rNum;
        }
      }

      const dMatch = mineChunk.match(
        /class=["'][^"']*rank_block_date[^"']*["'][^>]*>\s*([^<]+?)\s*</i
      );
      if (dMatch) {
        achievedAt = dMatch[1].trim() || null;
      }

      const thMatch = mineChunk.match(
        /class=["'][^"']*rank_block_theory_text[^"']*["'][^>]*>\s*(\d+)\s*</i
      );
      if (thMatch) {
        myAjcCount = Number(thMatch[1]);
      }
    }

    // 2. 1位スコア (最初の rank_block_num)
    const firstRankPos = boxHtml.indexOf('rank_block_rank');
    if (firstRankPos !== -1) {
      const firstChunk = boxHtml.slice(firstRankPos, firstRankPos + 900);
      const firstScoreMatch = firstChunk.match(
        /class=["'][^"']*rank_block_num[^"']*["'][^>]*>\s*([\d,]+)\s*</i
      );
      if (firstScoreMatch) {
        top1Score = parseScoreInt(firstScoreMatch[1]);
      }

      // 3. 100枠目ボーダースコア・順位 (最後の rank_block_rank)
      const lastRankPos = boxHtml.lastIndexOf('rank_block_rank');
      const lastChunk = boxHtml.slice(lastRankPos, lastRankPos + 900);
      const lastRankMatch = lastChunk.match(/^rank_block_rank["'][^>]*>\s*(\d+)\s*</i);
      if (lastRankMatch) {
        const lr = Number(lastRankMatch[1]);
        if (Number.isInteger(lr) && lr > 0) border100Rank = lr;
      }
      const lastScoreMatch = lastChunk.match(
        /class=["'][^"']*rank_block_num[^"']*["'][^>]*>\s*([\d,]+)\s*</i
      );
      if (lastScoreMatch) {
        border100Score = parseScoreInt(lastScoreMatch[1]);
      }
    }

    // 4. TOP100内の理論値人数 (.rank_block_theory の出現数、_text は除外)
    const theoryMatches = boxHtml.match(/\brank_block_theory\b(?!_)/g);
    top100AjcCount = theoryMatches ? theoryMatches.length : 0;
  }

  const isOutOfRank = rank === null && highScore > 0;

  return {
    token,
    idx,
    difficulty: diffMeta?.difficulty ?? null,
    diffNum,
    levelCode,
    levelLabel,
    title,
    artist,
    imageId,
    highScore,
    rankingUpdatedAt,
    rank,
    isOutOfRank,
    achievedAt,
    myAjcCount,
    top1Score,
    border100Rank,
    border100Score,
    top100AjcCount,
  };
}
export function parseRankingDetailDoc(doc: Document): ParsedRankingDetailResult {
  const token = extractTokenFromDoc(doc);
  const idx = Number(doc.querySelector('input[name="idx"]')?.getAttribute('value') || 0);

  let diffNum: number | null = null;
  const diffInput = doc.querySelector('form[action*="sendMusicDetail"] input[name="diff"]');
  if (diffInput) {
    const parsedDiff = Number(diffInput.getAttribute('value'));
    if (Number.isInteger(parsedDiff)) diffNum = parsedDiff;
  }
  if (diffNum === null) {
    const diffImgSrc = doc.querySelector('.play_track_result img')?.getAttribute('src') || '';
    if (diffImgSrc.includes('ultimate') || diffImgSrc.includes('ultima')) diffNum = 4;
    else if (diffImgSrc.includes('master')) diffNum = 3;
    else if (diffImgSrc.includes('expert')) diffNum = 2;
  }
  const diffMeta = diffNum !== null ? diffNumToMeta(diffNum) : null;

  const levelImgSrc = doc.querySelector('.ranking_musicdata_level img')?.getAttribute('src');
  const levelCode = extractLevelCodeFromImgSrc(levelImgSrc);
  const levelLabel = levelCode !== null ? levelCodeToLabel(levelCode) : null;

  let title = '';
  const titleEl = doc.querySelector('.course_musicdata_title_text');
  if (titleEl) {
    const clone = titleEl.cloneNode(true) as HTMLElement;
    clone.querySelectorAll('.course_musiclist_we_star').forEach((el) => el.remove());
    title = clone.textContent?.trim() || '';
  }

  const artist = doc.querySelector('.course_musicdata_artist')?.textContent?.trim() || '';

  let imageId: string | null = null;
  const jacketSrc = doc.querySelector('.play_jacket_img img')?.getAttribute('src') || '';
  const imgMatch = jacketSrc.match(/\/([a-zA-Z0-9_-]+)\.(?:jpg|jpeg|png|webp)(?:\?.*)?$/i);
  if (imgMatch) {
    imageId = imgMatch[1];
  }

  const highScoreText = doc.querySelector('.rank_playdata_highscore .text_b')?.textContent;
  const highScore = parseScoreInt(highScoreText);

  const rawUpdateText = doc.querySelector('.ranking_update')?.textContent?.trim() || '';
  const rankingUpdatedAt = rawUpdateText
    ? rawUpdateText.replace(/^.*更新日時[：:]\s*/, '').trim()
    : null;

  // 自己順位の特定 (.rank_block_inner_mine が存在すれば100位以内ランクイン！)
  const mineEl =
    doc.querySelector('.rank_block_inner_mine') ||
    doc.querySelector('[class*="rank_block_inner_mine"]');
  let rank: number | null = null;
  let achievedAt: string | null = null;
  let myAjcCount: number | null = null;

  if (mineEl) {
    const rankNum = Number(mineEl.querySelector('.rank_block_rank')?.textContent?.trim() || '');
    if (Number.isInteger(rankNum) && rankNum >= 1 && rankNum <= 100) {
      rank = rankNum;
    }
    achievedAt = mineEl.querySelector('.rank_block_date')?.textContent?.trim() || null;
    const theoryText = mineEl.querySelector('.rank_block_theory_text')?.textContent?.trim();
    if (theoryText && /^\d+$/.test(theoryText)) {
      myAjcCount = Number(theoryText);
    }
  }

  const isOutOfRank = rank === null && highScore > 0;

  // TOP 1 スコア、100枠目ボーダースコア・順位、TOP100内の理論値人数
  const rankBlocks = Array.from(doc.querySelectorAll('.box01 .rank_block'));
  let top1Score: number | null = null;
  let border100Rank: number | null = null;
  let border100Score: number | null = null;

  if (rankBlocks.length > 0) {
    const firstScoreText = rankBlocks[0].querySelector('.rank_block_num')?.textContent;
    top1Score = firstScoreText ? parseScoreInt(firstScoreText) : null;

    const lastBlock = rankBlocks[rankBlocks.length - 1];
    const lastRankNum = Number(
      lastBlock.querySelector('.rank_block_rank')?.textContent?.trim() || ''
    );
    border100Rank = Number.isInteger(lastRankNum) && lastRankNum > 0 ? lastRankNum : null;
    const lastScoreText = lastBlock.querySelector('.rank_block_num')?.textContent;
    border100Score = lastScoreText ? parseScoreInt(lastScoreText) : null;
  }

  const top100AjcCount = doc.querySelectorAll('.box01 .rank_block .rank_block_theory').length;

  return {
    token,
    idx,
    difficulty: diffMeta?.difficulty ?? null,
    diffNum,
    levelCode,
    levelLabel,
    title,
    artist,
    imageId,
    highScore,
    rankingUpdatedAt,
    rank,
    isOutOfRank,
    achievedAt,
    myAjcCount,
    top1Score,
    border100Rank,
    border100Score,
    top100AjcCount,
  };
}
