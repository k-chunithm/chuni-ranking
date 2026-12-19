import { describe, expect, it } from 'vitest';
import { Window } from 'happy-dom';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  parseHomeDoc,
  parseLevelListDoc,
  parseRankingDetailDoc,
} from '../src/bookmarklet/parser';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const sampleDir = path.resolve(__dirname, '../../sample');

function loadSampleDoc(filename: string): Document {
  const html = fs.readFileSync(path.join(sampleDir, filename), 'utf-8');
  const win = new Window({
    settings: {
      disableJavaScriptEvaluation: true,
      disableJavaScriptFileLoading: true,
      disableCSSFileLoading: true,
      disableIframePageLoading: true,
    },
  });
  win.document.write(html);
  return win.document as unknown as Document;
}

describe.skipIf(!fs.existsSync(sampleDir))(
  'CHUNITHM-NET HTML Parser (実サンプルHTML検証)',
  () => {
  it('ログイン直後.html からプレイヤー名・レート・称号・OPを正確に抽出できる', () => {
    const doc = loadSampleDoc('ログイン直後.html');
    const res = parseHomeDoc(doc);

    expect(res.isLoggedIn).toBe(true);
    expect(res.playerName).toBe('けー');
    expect(res.rating).toBe(17.32);
    expect(res.honorText).toBe('光炎万丈');
    expect(res.overpower).toBe('142866.86 (99.97%)');
    expect(res.lastPlayDate).toBe('2026/12/18 18:08');
  });

  it('レベル別一覧画面_Lv15.html から185譜面(MAS 160 / ULT 25)・トークン・スコア・ランプを抽出できる', () => {
    const doc = loadSampleDoc('レベル別一覧画面_Lv15.html');
    const res = parseLevelListDoc(doc, 22);

    expect(res.token).toBe('3677c325f967d6800f7946a37ccec14b');
    expect(res.charts.length).toBe(185);

    const masCharts = res.charts.filter((c) => c.difficulty === 'MASTER');
    const ultCharts = res.charts.filter((c) => c.difficulty === 'ULTIMA');
    expect(masCharts.length).toBe(160);
    expect(ultCharts.length).toBe(25);

    // 1曲目: I Wanna (idx=2718, 1,010,000, CATASTROPHY, AJC)
    expect(res.charts[0]).toEqual({
      idx: 2718,
      difficulty: 'MASTER',
      diffNum: 3,
      diffEndpointSuffix: 'Master',
      levelCode: 22,
      levelLabel: '15',
      title: 'I Wanna',
      highScore: 1010000,
      clearLamp: 'CATASTROPHY',
      comboLamp: 'AJC',
    });

    // 2曲目: SAN値直葬 (idx=3055, 1,009,943, ABSOLUTE, AJ)
    expect(res.charts[1]).toEqual({
      idx: 3055,
      difficulty: 'MASTER',
      diffNum: 3,
      diffEndpointSuffix: 'Master',
      levelCode: 22,
      levelLabel: '15',
      title: 'SAN値直葬',
      highScore: 1009943,
      clearLamp: 'ABSOLUTE',
      comboLamp: 'AJ',
    });

    // HTMLエンティティのデコード確認: What&#039;s up? Pop!
    const whatsUp = res.charts.find((c) => c.idx === 2660);
    expect(whatsUp?.title).toBe("What's up? Pop!");

    // ULTIMA 譜面のエンドポイントサフィックス確認
    const vampireUlt = ultCharts.find((c) => c.title === 'Vampire');
    expect(vampireUlt?.diffNum).toBe(4);
    expect(vampireUlt?.diffEndpointSuffix).toBe('Ultima');
  });

  it('100位以内.html から .rank_block_inner_mine を検出して自己順位(25位)・達成日時・画像ID・100枠目ボーダーを抽出できる', () => {
    const doc = loadSampleDoc('100位以内.html');
    const res = parseRankingDetailDoc(doc);

    expect(res.token).toBe('3677c325f967d6800f7946a37ccec14b');
    expect(res.idx).toBe(2967);
    expect(res.difficulty).toBe('MASTER');
    expect(res.levelCode).toBe(23);
    expect(res.levelLabel).toBe('15+');
    expect(res.title).toBe('YOUNITHM');
    expect(res.artist).toBe('大国奏音');
    expect(res.imageId).toBe('a83a089481cb3703');
    expect(res.highScore).toBe(1009967);
    expect(res.rankingUpdatedAt).toBe('2026/12/19 00:37');
    expect(res.rank).toBe(25);
    expect(res.isOutOfRank).toBe(false);
    expect(res.achievedAt).toBe('2026/06/03 16:00');
    expect(res.top1Score).toBe(1010000);
    expect(res.border100Rank).toBe(93);
    expect(res.border100Score).toBe(1009921);
    expect(res.top100AjcCount).toBe(5);
  });

  it('100位圏外.html で .rank_block_inner_mine が無い場合に rank=null かつ100枠目ボーダー・理論値人数を抽出できる', () => {
    const doc = loadSampleDoc('100位圏外.html');
    const res = parseRankingDetailDoc(doc);

    expect(res.idx).toBe(3195);
    expect(res.title).toBe('RiZiNG ENERZY -Overclock-');
    expect(res.artist).toBe('Reku Mochizuki');
    expect(res.imageId).toBe('7dcf490661de1c53');
    expect(res.rank).toBeNull();
    // サンプルHTML上は HIGH SCORE: 0 のため未プレイ扱い(isOutOfRank = false)
    expect(res.highScore).toBe(0);
    expect(res.isOutOfRank).toBe(false);
    expect(res.border100Rank).toBe(70);
    expect(res.border100Score).toBe(1009994);
    expect(res.top100AjcCount).toBe(69);
  });
});
