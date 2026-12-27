import { beforeEach, describe, expect, it, vi } from 'vitest';
import Database from 'better-sqlite3';
import { app } from '../src/index';
import { Env } from '../src/types';

/**
 * Cloudflare D1 互換のインメモリ SQLite テストアダプタ
 */
function createMockD1(): D1Database {
  const sqlite = new Database(':memory:');

  class MockPreparedStatement {
    constructor(
      private sql: string,
      private params: unknown[] = []
    ) {}

    bind(...values: unknown[]) {
      return new MockPreparedStatement(this.sql, values);
    }

    async first<T = Record<string, unknown>>(colName?: string): Promise<T | null> {
      const stmt = sqlite.prepare(this.sql);
      const row = stmt.get(...this.params) as Record<string, unknown> | undefined;
      if (!row) return null;
      if (colName) return (row[colName] as T) ?? null;
      return row as T;
    }

    async all<T = Record<string, unknown>>(): Promise<{ results: T[]; success: boolean }> {
      const stmt = sqlite.prepare(this.sql);
      const rows = stmt.all(...this.params) as T[];
      return { results: rows, success: true };
    }

    async run(): Promise<{ success: boolean; meta: Record<string, unknown> }> {
      const stmt = sqlite.prepare(this.sql);
      const info = stmt.run(...this.params);
      return {
        success: true,
        meta: { changes: info.changes, last_row_id: Number(info.lastInsertRowid) },
      };
    }
  }

  return {
    prepare(sql: string) {
      return new MockPreparedStatement(sql) as unknown as D1PreparedStatement;
    },
    async batch(statements: D1PreparedStatement[]) {
      const results = [];
      const tx = sqlite.transaction((stmts: MockPreparedStatement[]) => {
        const out = [];
        for (const s of stmts) {
          const prepared = sqlite.prepare((s as unknown as { sql: string }).sql);
          const params = (s as unknown as { params: unknown[] }).params;
          if (/^\s*SELECT/i.test((s as unknown as { sql: string }).sql)) {
            out.push({ results: prepared.all(...params), success: true });
          } else {
            const info = prepared.run(...params);
            out.push({
              success: true,
              meta: { changes: info.changes, last_row_id: Number(info.lastInsertRowid) },
            });
          }
        }
        return out;
      });
      results.push(...tx(statements as unknown as MockPreparedStatement[]));
      return results as unknown as D1Result[];
    },
    async exec(sql: string) {
      sqlite.exec(sql);
      return { count: 1, duration: 0 };
    },
    async dump() {
      return new ArrayBuffer(0);
    },
  } as unknown as D1Database;
}

describe('Worker API 結合テスト (認証・取り込み・推移・公開/非公開制御)', () => {
  let env: Env;

  beforeEach(() => {
    env = {
      DB: createMockD1(),
      JWT_SECRET: 'unit-test-secret-key-at-least-32-chars',
      FRONTEND_URL: 'http://localhost:5173',
      ALLOWED_ORIGINS: 'http://localhost:5173',
    };
  });

  async function req(path: string, init?: RequestInit) {
    return app.request(`http://localhost:8787${path}`, init, env);
  }

  it('ユーザー登録 → ブックマークレット2回取り込み → 順位変動(UP/DOWN/NEW/DROPPED)と推移取得・2時点比較・履歴削除が正しく動作する', async () => {
    // 1. アカウント登録
    const regRes = await req('/api/v1/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'Kei_Chuni',
        password: 'securePassword123',
        displayName: 'けー',
        isPublic: true,
      }),
    });
    expect(regRes.status).toBe(201);
    const { token } = (await regRes.json()) as { token: string };

    // 2. 1回目のステージング送信 (YOUNITHM: 25位, Malkuth: 80位, I Wanna: 圏外)
    const stage1 = await req('/api/v1/imports/staging', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        version: 1,
        targetLevels: ['15', '15+', '16'],
        isPartial: false,
        player: {
          playerName: 'けー',
          rating: 17.32,
          honorText: '光炎万丈',
        },
        records: [
          {
            idx: 2967,
            difficulty: 'MASTER',
            diffNum: 3,
            levelCode: 23,
            levelLabel: '15+',
            title: 'YOUNITHM',
            artist: '大国奏音',
            imageId: 'a83a089481cb3703',
            highScore: 1009967,
            clearLamp: 'CATASTROPHY',
            comboLamp: 'AJ',
            rank: 25,
            isOutOfRank: false,
            achievedAt: '2026/06/03 16:00',
            border100Rank: 93,
            border100Score: 1009921,
            top100AjcCount: 5,
            rankingFetched: true,
          },
          {
            idx: 3100,
            difficulty: 'ULTIMA',
            diffNum: 4,
            levelCode: 24,
            levelLabel: '16',
            title: 'Test Lv16 Song',
            artist: 'SEGA',
            imageId: 'testimg16',
            highScore: 1009500,
            clearLamp: 'ABSOLUTE',
            comboLamp: 'AJ',
            rank: 80,
            isOutOfRank: false,
            border100Rank: 99,
            border100Score: 1009400,
            top100AjcCount: 1,
            rankingFetched: true,
          },
          {
            idx: 2718,
            difficulty: 'MASTER',
            diffNum: 3,
            levelCode: 22,
            levelLabel: '15',
            title: 'I Wanna',
            artist: 'Artist',
            highScore: 1009800,
            clearLamp: 'ABSOLUTE',
            comboLamp: 'AJ',
            rank: null,
            isOutOfRank: true,
            border100Rank: 95,
            border100Score: 1009950,
            top100AjcCount: 40,
            rankingFetched: true,
          },
        ],
      }),
    });
    expect(stage1.status).toBe(200);
    const { importToken: token1 } = (await stage1.json()) as { importToken: string };

    const commit1 = await req('/api/v1/imports/commit', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ importToken: token1 }),
    });
    expect(commit1.status).toBe(200);
    const commit1Data = (await commit1.json()) as {
      sessionId: string;
      summary: { rankedInTotal: number; newInCount: number };
    };
    expect(commit1Data.summary.rankedInTotal).toBe(2);
    expect(commit1Data.summary.newInCount).toBe(2);

    // 同じトークンの再利用は 410 Gone で拒否されること
    const replayRes = await req('/api/v1/imports/commit', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ importToken: token1 }),
    });
    expect(replayRes.status).toBe(410);

    // 3. 2回目のステージング送信 (YOUNITHM: 25位->18位 UP, Test Lv16: 80位->圏外 DROPPED_OUT, I Wanna: 圏外->60位 NEW_IN)
    const stage2 = await req('/api/v1/imports/staging', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        version: 1,
        targetLevels: ['15', '15+', '16'],
        isPartial: false,
        player: { playerName: 'けー', rating: 17.35 },
        records: [
          {
            idx: 2967,
            difficulty: 'MASTER',
            diffNum: 3,
            levelCode: 23,
            levelLabel: '15+',
            title: 'YOUNITHM',
            highScore: 1009980,
            clearLamp: 'CATASTROPHY',
            comboLamp: 'AJ',
            rank: 18,
            isOutOfRank: false,
            border100Score: 1009930,
            rankingFetched: true,
          },
          {
            idx: 3100,
            difficulty: 'ULTIMA',
            diffNum: 4,
            levelCode: 24,
            levelLabel: '16',
            title: 'Test Lv16 Song',
            highScore: 1009500,
            clearLamp: 'ABSOLUTE',
            comboLamp: 'AJ',
            rank: null,
            isOutOfRank: true,
            border100Score: 1009550,
            rankingFetched: true,
          },
          {
            idx: 2718,
            difficulty: 'MASTER',
            diffNum: 3,
            levelCode: 22,
            levelLabel: '15',
            title: 'I Wanna',
            highScore: 1009990,
            clearLamp: 'CATASTROPHY',
            comboLamp: 'AJ',
            rank: 60,
            isOutOfRank: false,
            border100Score: 1009955,
            rankingFetched: true,
          },
        ],
      }),
    });
    const { importToken: token2 } = (await stage2.json()) as { importToken: string };

    const commit2 = await req('/api/v1/imports/commit', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ importToken: token2 }),
    });
    expect(commit2.status).toBe(200);
    const commit2Data = (await commit2.json()) as {
      sessionId: string;
      player: { chuniPlayerName: string | null; chuniRating: number | null };
      summary: {
        rankedInTotal: number;
        newInCount: number;
        rankUpCount: number;
        droppedOutCount: number;
        pbUpdatedCount: number;
      };
      diffs: {
        rankUp: Array<{ title: string; imageId: string | null }>;
      };
    };
    expect(commit2Data.summary.rankedInTotal).toBe(2);
    expect(commit2Data.summary.newInCount).toBe(1);
    expect(commit2Data.summary.rankUpCount).toBe(1);
    expect(commit2Data.summary.droppedOutCount).toBe(1);
    expect(commit2Data.summary.pbUpdatedCount).toBe(2);
    expect(commit2Data.player.chuniPlayerName).toBe('けー');
    // 2回目ペイロードに imageId が無くても DB の songs.image_id が更新差分レスポンスに補完されること
    expect(commit2Data.diffs.rankUp[0].imageId).toBe('a83a089481cb3703');

    // 4. 最新レコード一覧と全体・レベル別推移グラフデータ検証
    const dashRes = await req('/api/v1/users/kei_chuni');
    expect(dashRes.status).toBe(200);
    const dashData = (await dashRes.json()) as {
      trend: Array<{
        rankedInCount: number;
        byLevel: Record<string, { rankedInCount: number; avgRank: number | null } | null>;
      }>;
    };
    expect(dashData.trend).toHaveLength(2);
    expect(dashData.trend[0].byLevel['16']).toEqual({
      rankedInCount: 1,
      avgRank: 80,
      rankedInAvgRank: 80,
    });
    expect(dashData.trend[0].byLevel['15+']).toEqual({
      rankedInCount: 1,
      avgRank: 25,
      rankedInAvgRank: 25,
    });
    expect(dashData.trend[0].byLevel['15']).toEqual({
      rankedInCount: 0,
      avgRank: 101,
      rankedInAvgRank: null,
    });
    expect(dashData.trend[1].byLevel['16']).toEqual({
      rankedInCount: 0,
      avgRank: 101,
      rankedInAvgRank: null,
    });
    expect(dashData.trend[1].byLevel['15+']).toEqual({
      rankedInCount: 1,
      avgRank: 18,
      rankedInAvgRank: 18,
    });
    expect(dashData.trend[1].byLevel['15']).toEqual({
      rankedInCount: 1,
      avgRank: 60,
      rankedInAvgRank: 60,
    });

    const recRes = await req('/api/v1/users/kei_chuni/records');
    expect(recRes.status).toBe(200);
    const { records } = (await recRes.json()) as {
      records: Array<{
        chartId: number;
        title: string;
        imageId: string | null;
        currentRank: number | null;
        prevRank: number | null;
        bestEverRank: number | null;
        rankDiff: number | null;
        pointsToBorder: number | null;
      }>;
    };
    const younithm = records.find((r) => r.title === 'YOUNITHM')!;
    expect(younithm.currentRank).toBe(18);
    expect(younithm.prevRank).toBe(25);
    expect(younithm.bestEverRank).toBe(18);
    expect(younithm.rankDiff).toBe(7); // +7位上昇
    // 2回目で imageId 無しでも1回目の imageId が保持されていること
    expect(younithm.imageId).toBe('a83a089481cb3703');

    const lv16Rec = records.find((r) => r.title === 'Test Lv16 Song')!;
    expect(lv16Rec.currentRank).toBeNull();
    expect(lv16Rec.bestEverRank).toBe(80); // 過去最高順位は80位として残る
    expect(lv16Rec.pointsToBorder).toBe(50); // 1,009,550 - 1,009,500 = あと50点

    // 5. 単曲の順位推移履歴取得
    const histRes = await req(`/api/v1/users/kei_chuni/charts/${younithm.chartId}/history`);
    expect(histRes.status).toBe(200);
    const histData = (await histRes.json()) as {
      history: Array<{ rank: number | null; highScore: number }>;
    };
    expect(histData.history.map((h) => h.rank)).toEqual([25, 18]);

    // 6. 2時点比較 (session1 vs session2)
    const cmpRes = await req(
      `/api/v1/users/kei_chuni/compare?from=${commit1Data.sessionId}&to=${commit2Data.sessionId}`
    );
    expect(cmpRes.status).toBe(200);
    const cmpData = (await cmpRes.json()) as { comparisons: unknown[] };
    expect(cmpData.comparisons.length).toBe(3);

    // 7. 別プレイヤーデータの誤上書き防止チェック (409 Conflict)
    const stageOther = await req('/api/v1/imports/staging', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        version: 1,
        targetLevels: ['16'],
        player: { playerName: '別人のAime' },
        records: [
          {
            idx: 3100,
            difficulty: 'ULTIMA',
            diffNum: 4,
            levelCode: 24,
            levelLabel: '16',
            title: 'Test Lv16 Song',
            highScore: 1010000,
            rank: 1,
            isOutOfRank: false,
            rankingFetched: true,
          },
        ],
      }),
    });
    const { importToken: otherToken } = (await stageOther.json()) as { importToken: string };
    const mismatchCommit = await req('/api/v1/imports/commit', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ importToken: otherToken }),
    });
    expect(mismatchCommit.status).toBe(409);

    // 8. 2回目の履歴を削除すると1回目の状態 (YOUNITHM 25位) に再構築されること
    const delSessionRes = await req(
      `/api/v1/users/kei_chuni/sessions/${commit2Data.sessionId}`,
      {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      }
    );
    expect(delSessionRes.status).toBe(200);

    const recAfterDel = await req('/api/v1/users/kei_chuni/records');
    const { records: recordsAfter } = (await recAfterDel.json()) as {
      records: Array<{ title: string; currentRank: number | null }>;
    };
    expect(recordsAfter.find((r) => r.title === 'YOUNITHM')?.currentRank).toBe(25);
  });

  it('非公開設定 (is_public = false) のユーザーは一覧に統計マスク済(isPublic=false)で表示され、他人・未ログインからの詳細閲覧が 403 で完全遮断される', async () => {
    const regSecret = await req('/api/v1/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'secret_player',
        password: 'password1234',
        displayName: '非公開ランカー',
        isPublic: false,
      }),
    });
    const { token: secretToken } = (await regSecret.json()) as { token: string };

    // 非公開ユーザーにデータを1件入れておき、一覧APIでスコアやランクイン数が漏洩しないことも検証する
    const stageSecret = await req('/api/v1/imports/staging', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        version: 1,
        targetLevels: ['16'],
        player: { playerName: '秘密のCHUNI名', rating: 17.45 },
        records: [
          {
            idx: 3100,
            difficulty: 'ULTIMA',
            diffNum: 4,
            levelCode: 24,
            levelLabel: '16',
            title: 'Secret Lv16',
            highScore: 1010000,
            rank: 1,
            isOutOfRank: false,
            rankingFetched: true,
          },
        ],
      }),
    });
    const { importToken: secretImpTok } = (await stageSecret.json()) as { importToken: string };
    await req('/api/v1/imports/commit', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${secretToken}`,
      },
      body: JSON.stringify({ importToken: secretImpTok }),
    });

    const regOther = await req('/api/v1/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'public_player',
        password: 'password1234',
        displayName: '公開ランカー',
        isPublic: true,
      }),
    });
    const { token: otherToken } = (await regOther.json()) as { token: string };

    // 1. プレイヤー一覧には公開ユーザーが先、非公開ユーザーが後に含まれ、非公開ユーザーの統計はすべて null でマスクされる
    const listRes = await req('/api/v1/users');
    const { users } = (await listRes.json()) as {
      users: Array<{
        username: string;
        displayName: string;
        isPublic: boolean;
        chuniPlayerName: string | null;
        chuniRating: number | null;
        rankedInTotal: number | null;
        avgRank: number | null;
        lastImportedAt: string | null;
      }>;
    };
    expect(users.map((u) => u.username)).toEqual(['public_player', 'secret_player']);
    const secretEntry = users.find((u) => u.username === 'secret_player')!;
    expect(secretEntry).toMatchObject({
      username: 'secret_player',
      displayName: '非公開ランカー',
      isPublic: false,
      chuniPlayerName: null,
      chuniRating: null,
      rankedInTotal: null,
      avgRank: null,
      lastImportedAt: null,
    });

    // CHUNITHMプレイヤー名での検索で非公開ユーザーがヒットして身バレしないことも検証
    const chuniNameSearch = await req(`/api/v1/users?q=${encodeURIComponent('秘密のCHUNI名')}`);
    const chuniNameSearchData = (await chuniNameSearch.json()) as {
      users: Array<{ username: string }>;
    };
    expect(chuniNameSearchData.users).toHaveLength(0);

    // 2. 未ログインおよび他ユーザーからのアクセスは 403 で遮断される
    const guestView = await req('/api/v1/users/secret_player');
    expect(guestView.status).toBe(403);

    const otherView = await req('/api/v1/users/secret_player', {
      headers: { Authorization: `Bearer ${otherToken}` },
    });
    expect(otherView.status).toBe(403);

    const otherRecordsView = await req('/api/v1/users/secret_player/records', {
      headers: { Authorization: `Bearer ${otherToken}` },
    });
    expect(otherRecordsView.status).toBe(403);

    // 3. 本人および管理者 (k_chunithm) からは正常に閲覧できる
    const ownerView = await req('/api/v1/users/secret_player', {
      headers: { Authorization: `Bearer ${secretToken}` },
    });
    expect(ownerView.status).toBe(200);

    const regAdmin = await req('/api/v1/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'k_chunithm',
        password: 'password1234',
        displayName: 'けー',
        isPublic: true,
      }),
    });
    const { token: adminToken } = (await regAdmin.json()) as { token: string };

    const adminView = await req('/api/v1/users/secret_player', {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(adminView.status).toBe(200);
    const adminDash = (await adminView.json()) as {
      profile: { username: string; isPublic: boolean; isOwner: boolean };
    };
    expect(adminDash.profile).toMatchObject({
      username: 'secret_player',
      isPublic: false,
      isOwner: false,
    });

    const adminRecordsView = await req('/api/v1/users/secret_player/records', {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(adminRecordsView.status).toBe(200);
  });

  it('/bm/loader.js がランタイムURL注入済みのJavaScriptを返す', async () => {
    const res = await req('/bm/loader.js');
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toContain('application/javascript');
    const js = await res.text();
    expect(js).toContain('http://localhost:8787');
    expect(js).toContain('http://localhost:5173');
    expect(js).toContain('new.chunithm-net.com');
  });

  it('理論値(1,010,000)・1位記録済の譜面を /skip-hints で検出し、次回スキップ送信しても1位状態とメタデータが維持される', async () => {
    const regRes = await req('/api/v1/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'ajc_ranker',
        password: 'password1234',
        displayName: '理論値ランカー',
        isPublic: true,
      }),
    });
    const { token } = (await regRes.json()) as { token: string };

    // 1回目: 理論値1位譜面 (idx=2718) と 25位譜面 (idx=2967) を通常保存
    const stage1 = await req('/api/v1/imports/staging', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        version: 1,
        targetLevels: ['15', '15+'],
        player: { playerName: 'けーテスト', rating: 17.32 },
        records: [
          {
            idx: 2718,
            difficulty: 'MASTER',
            diffNum: 3,
            levelCode: 22,
            levelLabel: '15',
            title: 'I Wanna',
            artist: 'Artist A',
            genre: 'ORIGINAL',
            imageId: 'img_iwanna',
            highScore: 1010000,
            clearLamp: 'CATASTROPHY',
            comboLamp: 'AJC',
            rank: 1,
            isOutOfRank: false,
            myAjcCount: 3,
            achievedAt: '2026/05/01 12:00',
            top1Score: 1010000,
            border100Rank: 90,
            border100Score: 1009950,
            top100AjcCount: 15,
            rankingFetched: true,
          },
          {
            idx: 2967,
            difficulty: 'MASTER',
            diffNum: 3,
            levelCode: 23,
            levelLabel: '15+',
            title: 'YOUNITHM',
            artist: '大国奏音',
            genre: 'ORIGINAL',
            highScore: 1009967,
            rank: 25,
            isOutOfRank: false,
            rankingFetched: true,
          },
        ],
      }),
    });
    const { importToken: tok1 } = (await stage1.json()) as { importToken: string };
    const commit1 = await req('/api/v1/imports/commit', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ importToken: tok1 }),
    });
    expect(commit1.status).toBe(200);

    // 2. /skip-hints が 1,010,000 かつ 1位 の 2718:MASTER のみを返すこと
    const hintsRes = await req('/api/v1/imports/skip-hints', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ player: { playerName: 'けーテスト' } }),
    });
    expect(hintsRes.status).toBe(200);
    const hintsData = (await hintsRes.json()) as { lockedTop1Charts: string[] };
    expect(hintsData.lockedTop1Charts).toEqual(['2718:MASTER']);

    // 3. 2回目: 2718:MASTER を skippedLockedTop1=true でスキップ送信し、2967:MASTER は 20位に上昇
    const stage2 = await req('/api/v1/imports/staging', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        version: 1,
        targetLevels: ['15', '15+'],
        player: { playerName: 'けーテスト', rating: 17.32 },
        records: [
          {
            idx: 2718,
            difficulty: 'MASTER',
            diffNum: 3,
            levelCode: 22,
            levelLabel: '15',
            title: 'I Wanna',
            highScore: 1010000,
            clearLamp: 'CATASTROPHY',
            comboLamp: 'AJC',
            rank: 1,
            isOutOfRank: false,
            rankingFetched: false,
            skippedLockedTop1: true,
          },
          {
            idx: 2967,
            difficulty: 'MASTER',
            diffNum: 3,
            levelCode: 23,
            levelLabel: '15+',
            title: 'YOUNITHM',
            highScore: 1009980,
            rank: 20,
            isOutOfRank: false,
            rankingFetched: true,
            skippedLockedTop1: false,
          },
        ],
      }),
    });
    const { importToken: tok2 } = (await stage2.json()) as { importToken: string };
    const commit2 = await req('/api/v1/imports/commit', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ importToken: tok2 }),
    });
    expect(commit2.status).toBe(200);
    const commit2Data = (await commit2.json()) as {
      summary: {
        fetchedChartCount: number;
        skippedTop1Count: number;
        rankedInTotal: number;
        rankedInDiff: number;
        rankUpCount: number;
        droppedOutCount: number;
      };
    };
    expect(commit2Data.summary).toMatchObject({
      fetchedChartCount: 1,
      skippedTop1Count: 1,
      rankedInTotal: 2,
      rankedInDiff: 0,
      rankUpCount: 1,
      droppedOutCount: 0,
    });

    // スキップされた 2718:MASTER の 1位・達成日時・理論値回数・画像IDがそのまま維持されていること
    const recRes = await req('/api/v1/users/ajc_ranker/records');
    const { records } = (await recRes.json()) as {
      records: Array<{
        songIdx: number;
        currentRank: number | null;
        myAjcCount: number | null;
        achievedAt: string | null;
        imageId: string | null;
      }>;
    };
    const iwanna = records.find((r) => r.songIdx === 2718)!;
    expect(iwanna.currentRank).toBe(1);
    expect(iwanna.myAjcCount).toBe(3);
    expect(iwanna.achievedAt).toBe('2026/05/01 12:00');
    expect(iwanna.imageId).toBe('img_iwanna');
  });

  it('サイトアクセスパスワード制限を有効化・更新すると未認証アクセスや旧トークンを遮断し、管理者のみ変更できる', async () => {
    // 1. 管理者 (k_chunithm) と一般ユーザー (friend_user) を作成
    const adminReg = await req('/api/v1/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'k_chunithm',
        password: 'password1234',
        displayName: 'けー',
        isPublic: true,
      }),
    });
    const adminData = (await adminReg.json()) as {
      token: string;
      user: { isAdmin: boolean };
    };
    expect(adminData.user.isAdmin).toBe(true);

    const friendReg = await req('/api/v1/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'friend_user',
        password: 'password1234',
        displayName: 'フレンド',
        isPublic: true,
      }),
    });
    const friendData = (await friendReg.json()) as {
      token: string;
      user: { isAdmin: boolean };
    };
    expect(friendData.user.isAdmin).toBe(false);

    // 一般ユーザーからは管理エンドポイントが 403 で拒否されること
    const forbiddenAdmin = await req('/api/v1/site-gate/admin', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${friendData.token}`,
      },
      body: JSON.stringify({ enabled: true, password: 'hacked' }),
    });
    expect(forbiddenAdmin.status).toBe(403);

    // 2. 管理者がサイトパスワードを設定・有効化
    const enableRes = await req('/api/v1/site-gate/admin', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminData.token}`,
      },
      body: JSON.stringify({ enabled: true, password: 'friends_pass_1' }),
    });
    expect(enableRes.status).toBe(200);

    // 3. パスワード未入力のアクセスは 401 (SITE_ACCESS_REQUIRED) で遮断されること
    const blockedUsers = await req('/api/v1/users');
    expect(blockedUsers.status).toBe(401);
    const blockedBody = (await blockedUsers.json()) as { code: string };
    expect(blockedBody.code).toBe('SITE_ACCESS_REQUIRED');

    // ブックマークレット配信 (/bm/loader.js) は CHUNITHM-NET 上から動作できるよう継続許可されること
    const bmRes = await req('/bm/loader.js');
    expect(bmRes.status).toBe(200);

    // 4. 誤ったパスワードでは解除できず、正しいパスワードでトークンが発行されること
    const wrongUnlock = await req('/api/v1/site-gate/unlock', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: 'wrong_pw' }),
    });
    expect(wrongUnlock.status).toBe(401);

    const okUnlock = await req('/api/v1/site-gate/unlock', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: 'friends_pass_1' }),
    });
    expect(okUnlock.status).toBe(200);
    const { siteAccessToken: tokenV1 } = (await okUnlock.json()) as {
      siteAccessToken: string;
    };

    const allowedUsers = await req('/api/v1/users', {
      headers: { 'X-Site-Access-Token': tokenV1 },
    });
    expect(allowedUsers.status).toBe(200);

    // 5. 管理者がサイトパスワードを変更すると、旧トークン (tokenV1) は即座に無効化されること
    const rotateRes = await req('/api/v1/site-gate/admin', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminData.token}`,
      },
      body: JSON.stringify({ enabled: true, password: 'friends_pass_2' }),
    });
    expect(rotateRes.status).toBe(200);

    const oldTokenTry = await req('/api/v1/users', {
      headers: { 'X-Site-Access-Token': tokenV1 },
    });
    expect(oldTokenTry.status).toBe(401);

    const okUnlockV2 = await req('/api/v1/site-gate/unlock', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: 'friends_pass_2' }),
    });
    expect(okUnlockV2.status).toBe(200);
    const { siteAccessToken: tokenV2 } = (await okUnlockV2.json()) as {
      siteAccessToken: string;
    };
    const allowedUsersV2 = await req('/api/v1/users', {
      headers: { 'X-Site-Access-Token': tokenV2 },
    });
    expect(allowedUsersV2.status).toBe(200);
  });

  it('ChuniSupport API (v1/songs) 形式のレスポンスから各譜面の譜面定数 (const_value) が同期され、records API で返却される', async () => {
    const regRes = await req('/api/v1/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'const_tester',
        password: 'password1234',
        displayName: '定数テスト',
        isPublic: true,
      }),
    });
    const { token } = (await regRes.json()) as { token: string };

    // ブックマークレット経由で定数未設定 (NULL) のまま譜面を取り込む
    const stage = await req('/api/v1/imports/staging', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        version: 1,
        targetLevels: ['15', '15+'],
        player: { playerName: 'けー定数' },
        records: [
          {
            idx: 2967,
            difficulty: 'MASTER',
            diffNum: 3,
            levelCode: 23,
            levelLabel: '15+',
            title: 'YOUNITHM',
            highScore: 1009967,
            rank: 25,
            isOutOfRank: false,
            rankingFetched: true,
          },
          {
            idx: 2718,
            difficulty: 'MASTER',
            diffNum: 3,
            levelCode: 22,
            levelLabel: '15',
            title: 'I Wanna',
            highScore: 1010000,
            rank: 1,
            isOutOfRank: false,
            rankingFetched: true,
          },
        ],
      }),
    });
    const { importToken } = (await stage.json()) as { importToken: string };
    await req('/api/v1/imports/commit', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ importToken }),
    });

    // ChuniSupport API (static.chunisupport.net/v1/songs.json) のモックレスポンス
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          songs: [
            {
              id: 'f873a75e63fb2ff4',
              title: 'YOUNITHM',
              artist: '大国奏音',
              genre: 'ORIGINAL',
              jacket: 'a83a089481cb3703',
              official_idx: '2967',
              charts: {
                EXPERT: { const: 14.9, is_const_unknown: false },
                MASTER: { const: 15.5, is_const_unknown: false },
                ULTIMA: { const: 15.8, is_const_unknown: false },
              },
            },
            {
              id: '1111222233334444',
              title: 'I Wanna',
              artist: 'ユアミトス',
              genre: 'ORIGINAL',
              jacket: 'b1234567890abcde',
              official_idx: '2718',
              charts: {
                MASTER: { const: 15.2, is_const_unknown: false },
                ULTIMA: null,
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );

    try {
      const syncRes = await req('/api/v1/songs/sync', { method: 'POST' });
      expect(syncRes.status).toBe(200);
      const syncBody = (await syncRes.json()) as {
        syncedSongs: number;
        syncedCharts: number;
        source: string;
      };
      expect(syncBody).toMatchObject({
        syncedSongs: 2,
        syncedCharts: 3, // YOUNITHM MAS(15.5) + ULT(15.8) + I Wanna MAS(15.2)
        source: 'static',
      });

      const recRes = await req('/api/v1/users/const_tester/records');
      const { records } = (await recRes.json()) as {
        records: Array<{
          songIdx: number;
          difficulty: string;
          constValue: number | null;
          artist: string;
          imageId: string | null;
        }>;
      };

      const younithmMas = records.find(
        (r) => r.songIdx === 2967 && r.difficulty === 'MASTER'
      )!;
      expect(younithmMas.constValue).toBe(15.5);
      expect(younithmMas.artist).toBe('大国奏音');
      expect(younithmMas.imageId).toBe('a83a089481cb3703');

      const iwannaMas = records.find(
        (r) => r.songIdx === 2718 && r.difficulty === 'MASTER'
      )!;
      expect(iwannaMas.constValue).toBe(15.2);
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it('マイページのカスタム譜面リストの作成・取得・曲更新・削除および権限制御が正しく動作する', async () => {
    const regOwner = await req('/api/v1/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'list_owner',
        password: 'password1234',
        displayName: 'リスト作成者',
        isPublic: true,
      }),
    });
    const { token: ownerToken } = (await regOwner.json()) as { token: string };

    const regOther = await req('/api/v1/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'list_other',
        password: 'password1234',
        displayName: '別ユーザー',
        isPublic: true,
      }),
    });
    const { token: otherToken } = (await regOther.json()) as { token: string };

    // 0. 2回分のランキング履歴を作成（部分更新セッションでも前回順位を引き継いでリスト推移が算出されることを検証）
    const st1 = await req('/api/v1/imports/staging', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        version: 1,
        targetLevels: ['15', '15+'],
        player: { playerName: 'リストテスト' },
        records: [
          {
            idx: 2967,
            difficulty: 'MASTER',
            diffNum: 3,
            levelCode: 23,
            levelLabel: '15+',
            title: 'YOUNITHM',
            highScore: 1009900,
            rank: 30,
            isOutOfRank: false,
            rankingFetched: true,
          },
          {
            idx: 2718,
            difficulty: 'MASTER',
            diffNum: 3,
            levelCode: 22,
            levelLabel: '15',
            title: 'I Wanna',
            highScore: 1009950,
            rank: 10,
            isOutOfRank: false,
            rankingFetched: true,
          },
        ],
      }),
    });
    const { importToken: it1 } = (await st1.json()) as { importToken: string };
    await req('/api/v1/imports/commit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerToken}` },
      body: JSON.stringify({ importToken: it1 }),
    });

    // 2回目は Lv.15+ (YOUNITHM: 30位 -> 20位) のみ部分更新
    const st2 = await req('/api/v1/imports/staging', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        version: 1,
        targetLevels: ['15+'],
        player: { playerName: 'リストテスト' },
        records: [
          {
            idx: 2967,
            difficulty: 'MASTER',
            diffNum: 3,
            levelCode: 23,
            levelLabel: '15+',
            title: 'YOUNITHM',
            highScore: 1009970,
            rank: 20,
            isOutOfRank: false,
            rankingFetched: true,
          },
        ],
      }),
    });
    const { importToken: it2 } = (await st2.json()) as { importToken: string };
    await req('/api/v1/imports/commit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerToken}` },
      body: JSON.stringify({ importToken: it2 }),
    });

    const recListRes = await req('/api/v1/users/list_owner/records', {
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    const { records: ownerRecs } = (await recListRes.json()) as {
      records: Array<{ chartId: number; songIdx: number }>;
    };
    const cid1 = ownerRecs.find((r) => r.songIdx === 2967)!.chartId;
    const cid2 = ownerRecs.find((r) => r.songIdx === 2718)!.chartId;

    // 1. リスト作成（重複 chartId は自動で一意化され、過去セッションからの推移データも即返却される）
    const createRes = await req('/api/v1/users/list_owner/lists', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`,
      },
      body: JSON.stringify({
        name: '全国1位狙い',
        chartIds: [cid1, cid2, cid1],
      }),
    });
    expect(createRes.status).toBe(201);
    const { list: createdList } = (await createRes.json()) as {
      list: {
        id: string;
        name: string;
        chartIds: number[];
        trend: Array<{ rankedInCount: number; avgRank: number | null }>;
      };
    };
    expect(createdList.name).toBe('全国1位狙い');
    expect(createdList.chartIds).toEqual([cid1, cid2]);
    // 1回目: (30位 + 10位)/2 = 20位、2回目: (20位 + 引き継ぎ10位)/2 = 15位
    expect(createdList.trend).toHaveLength(2);
    expect(createdList.trend[0]).toMatchObject({ rankedInCount: 2, avgRank: 20 });
    expect(createdList.trend[1]).toMatchObject({ rankedInCount: 2, avgRank: 15 });

    // 2. 他ユーザーからの作成・編集・削除は 403 で拒否されること
    const forbiddenUpdate = await req(
      `/api/v1/users/list_owner/lists/${createdList.id}`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${otherToken}`,
        },
        body: JSON.stringify({ name: '勝手に改名', chartIds: [1] }),
      }
    );
    expect(forbiddenUpdate.status).toBe(403);

    const forbiddenDelete = await req(
      `/api/v1/users/list_owner/lists/${createdList.id}`,
      {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${otherToken}` },
      }
    );
    expect(forbiddenDelete.status).toBe(403);

    // 3. 本人によるリスト名・登録曲の更新
    const updateRes = await req(
      `/api/v1/users/list_owner/lists/${createdList.id}`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${ownerToken}`,
        },
        body: JSON.stringify({
          name: 'TOP10目標リスト',
          chartIds: [34, 78],
        }),
      }
    );
    expect(updateRes.status).toBe(200);

    const getRes = await req('/api/v1/users/list_owner/lists', {
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    expect(getRes.status).toBe(200);
    const { lists } = (await getRes.json()) as {
      lists: Array<{ id: string; name: string; chartIds: number[] }>;
    };
    expect(lists).toHaveLength(1);
    expect(lists[0]).toMatchObject({
      id: createdList.id,
      name: 'TOP10目標リスト',
      chartIds: [34, 78],
    });

    // 4. リスト削除
    const delRes = await req(
      `/api/v1/users/list_owner/lists/${createdList.id}`,
      {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${ownerToken}` },
      }
    );
    expect(delRes.status).toBe(200);

    const afterDelRes = await req('/api/v1/users/list_owner/lists', {
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    const afterDel = (await afterDelRes.json()) as { lists: unknown[] };
    expect(afterDel.lists).toHaveLength(0);
  });

  it('案2: 平均40位のユーザーが圏外曲を90位に新規ランクインさせた際、全体平均順位(圏外=101位換算)が確実に上昇しランクイン内平均も併記取得できる', async () => {
    const regRes = await req('/api/v1/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'avg_paradox_tester',
        password: 'password1234',
        displayName: '平均検証',
        isPublic: true,
      }),
    });
    const { token } = (await regRes.json()) as { token: string };

    // 1回目: 曲A=40位、曲B=圏外 -> 全体平均=(40+101)/2=70.5位、ランクイン内平均=40位
    const s1 = await req('/api/v1/imports/staging', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        version: 1,
        targetLevels: ['15'],
        player: { playerName: '平均検証マン' },
        records: [
          {
            idx: 1001,
            difficulty: 'MASTER',
            diffNum: 3,
            levelCode: 22,
            levelLabel: '15',
            title: 'Song A',
            highScore: 1009900,
            rank: 40,
            isOutOfRank: false,
            rankingFetched: true,
          },
          {
            idx: 1002,
            difficulty: 'MASTER',
            diffNum: 3,
            levelCode: 22,
            levelLabel: '15',
            title: 'Song B',
            highScore: 1009500,
            rank: null,
            isOutOfRank: true,
            rankingFetched: true,
          },
        ],
      }),
    });
    const { importToken: t1 } = (await s1.json()) as { importToken: string };
    await req('/api/v1/imports/commit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ importToken: t1 }),
    });

    // 2回目: 圏外だった曲Bを 90位 に新規ランクイン -> 全体平均=(40+90)/2=65位(70.5位から+5.5位上昇!)、ランクイン内平均=65位
    const s2 = await req('/api/v1/imports/staging', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        version: 1,
        targetLevels: ['15'],
        player: { playerName: '平均検証マン' },
        records: [
          {
            idx: 1001,
            difficulty: 'MASTER',
            diffNum: 3,
            levelCode: 22,
            levelLabel: '15',
            title: 'Song A',
            highScore: 1009900,
            rank: 40,
            isOutOfRank: false,
            rankingFetched: true,
          },
          {
            idx: 1002,
            difficulty: 'MASTER',
            diffNum: 3,
            levelCode: 22,
            levelLabel: '15',
            title: 'Song B',
            highScore: 1009820,
            rank: 90,
            isOutOfRank: false,
            rankingFetched: true,
          },
        ],
      }),
    });
    const { importToken: t2 } = (await s2.json()) as { importToken: string };
    await req('/api/v1/imports/commit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ importToken: t2 }),
    });

    const dashRes = await req('/api/v1/users/avg_paradox_tester');
    const dash = (await dashRes.json()) as {
      summary: { avgRank: number | null; rankedInAvgRank: number | null };
      trend: Array<{ avgRank: number | null; rankedInAvgRank: number | null }>;
    };

    expect(dash.trend[0]).toMatchObject({ avgRank: 70.5, rankedInAvgRank: 40 });
    expect(dash.trend[1]).toMatchObject({ avgRank: 65, rankedInAvgRank: 65 });
    expect(dash.trend[1].avgRank!).toBeLessThan(dash.trend[0].avgRank!);
    expect(dash.summary).toMatchObject({ avgRank: 65, rankedInAvgRank: 65 });
  });

  it('前回の更新差分API (/api/v1/users/:username/latest-diff) で最新および過去セッションの差分とX共有用データを再取得できる', async () => {
    const regRes = await req('/api/v1/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'diff_viewer',
        password: 'password1234',
        displayName: '差分確認マン',
        isPublic: true,
      }),
    });
    const { token } = (await regRes.json()) as { token: string };

    // 未取得時は hasSession: false
    const emptyRes = await req('/api/v1/users/diff_viewer/latest-diff');
    expect(emptyRes.status).toBe(200);
    const emptyData = (await emptyRes.json()) as { hasSession: boolean; diff: unknown };
    expect(emptyData).toMatchObject({ hasSession: false, diff: null });

    // 1回目インポート
    const s1 = await req('/api/v1/imports/staging', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        version: 1,
        targetLevels: ['15+', '15'],
        player: { playerName: '差分確認マン', rating: 17.25 },
        records: [
          {
            idx: 2001,
            difficulty: 'MASTER',
            diffNum: 3,
            levelCode: 23,
            levelLabel: '15+',
            title: 'Up Song',
            highScore: 1009800,
            rank: 35,
            isOutOfRank: false,
            rankingFetched: true,
          },
          {
            idx: 2002,
            difficulty: 'MASTER',
            diffNum: 3,
            levelCode: 22,
            levelLabel: '15',
            title: 'Drop Song',
            highScore: 1009700,
            rank: 95,
            isOutOfRank: false,
            rankingFetched: true,
          },
          {
            idx: 2003,
            difficulty: 'MASTER',
            diffNum: 3,
            levelCode: 22,
            levelLabel: '15',
            title: 'Future NewIn Song',
            highScore: 1009400,
            rank: null,
            isOutOfRank: true,
            rankingFetched: true,
          },
        ],
      }),
    });
    const { importToken: t1 } = (await s1.json()) as { importToken: string };
    const c1Res = await req('/api/v1/imports/commit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ importToken: t1 }),
    });
    const c1 = (await c1Res.json()) as { sessionId: string };

    // 2回目インポート: Up Song 35位->12位(+PB), Drop Song 95位->圏外, Future NewIn Song 圏外->80位(+PB)
    const s2 = await req('/api/v1/imports/staging', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        version: 1,
        targetLevels: ['15+', '15'],
        player: { playerName: '差分確認マン', rating: 17.28 },
        records: [
          {
            idx: 2001,
            difficulty: 'MASTER',
            diffNum: 3,
            levelCode: 23,
            levelLabel: '15+',
            title: 'Up Song',
            highScore: 1009950,
            rank: 12,
            isOutOfRank: false,
            rankingFetched: true,
          },
          {
            idx: 2002,
            difficulty: 'MASTER',
            diffNum: 3,
            levelCode: 22,
            levelLabel: '15',
            title: 'Drop Song',
            highScore: 1009700,
            rank: null,
            isOutOfRank: true,
            rankingFetched: true,
          },
          {
            idx: 2003,
            difficulty: 'MASTER',
            diffNum: 3,
            levelCode: 22,
            levelLabel: '15',
            title: 'Future NewIn Song',
            highScore: 1009850,
            rank: 80,
            isOutOfRank: false,
            rankingFetched: true,
          },
        ],
      }),
    });
    const { importToken: t2 } = (await s2.json()) as { importToken: string };
    await req('/api/v1/imports/commit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ importToken: t2 }),
    });

    const latestDiffRes = await req('/api/v1/users/diff_viewer/latest-diff');
    expect(latestDiffRes.status).toBe(200);
    const latestDiffData = (await latestDiffRes.json()) as {
      hasSession: boolean;
      isLatestSession: boolean;
      avgRankDiff: number | null;
      sessions: Array<{ id: string }>;
      diff: {
        isFirstImport: boolean;
        summary: {
          rankedInTotal: number;
          newInCount: number;
          rankUpCount: number;
          droppedOutCount: number;
          pbUpdatedCount: number;
        };
        diffs: {
          newIn: Array<{ title: string; currentRank: number }>;
          rankUp: Array<{ title: string; prevRank: number; currentRank: number; rankDiff: number }>;
          droppedOut: Array<{ title: string; prevRank: number; currentRank: number | null }>;
          pbUpdated: Array<{ title: string; scoreDiff: number }>;
        };
      };
    };

    expect(latestDiffData.hasSession).toBe(true);
    expect(latestDiffData.isLatestSession).toBe(true);
    expect(latestDiffData.sessions).toHaveLength(2);
    expect(latestDiffData.diff.isFirstImport).toBe(false);
    expect(latestDiffData.diff.summary).toMatchObject({
      rankedInTotal: 2,
      newInCount: 1,
      rankUpCount: 1,
      droppedOutCount: 1,
      pbUpdatedCount: 2,
    });
    expect(latestDiffData.diff.diffs.newIn[0]).toMatchObject({
      title: 'Future NewIn Song',
      currentRank: 80,
    });
    expect(latestDiffData.diff.diffs.rankUp[0]).toMatchObject({
      title: 'Up Song',
      prevRank: 35,
      currentRank: 12,
      rankDiff: 23,
    });
    expect(latestDiffData.diff.diffs.droppedOut[0]).toMatchObject({
      title: 'Drop Song',
      prevRank: 95,
      currentRank: null,
    });
    expect(latestDiffData.diff.diffs.pbUpdated).toHaveLength(2);
    expect(latestDiffData.avgRankDiff).toBeGreaterThan(0);

    // sessionId 指定で1回目(初回)の差分も取得可能
    const firstDiffRes = await req(
      `/api/v1/users/diff_viewer/latest-diff?sessionId=${encodeURIComponent(c1.sessionId)}`
    );
    expect(firstDiffRes.status).toBe(200);
    const firstDiffData = (await firstDiffRes.json()) as {
      isLatestSession: boolean;
      diff: { isFirstImport: boolean; summary: { newInCount: number } };
    };
    expect(firstDiffData.isLatestSession).toBe(false);
    expect(firstDiffData.diff.isFirstImport).toBe(true);
    expect(firstDiffData.diff.summary.newInCount).toBe(2);
  });
});
