-- ============================================================================
-- CHUNITHM 高難易度全国ランキング管理ツール - Cloudflare D1 初期スキーマ
-- ============================================================================

-- 1. ユーザーアカウントテーブル
CREATE TABLE IF NOT EXISTS users (
  username TEXT PRIMARY KEY,                    -- ログインID兼URLスラッグ (小文字正規化: 3〜20文字)
  password_hash TEXT NOT NULL,                  -- PBKDF2-SHA256 ハッシュ
  password_salt TEXT NOT NULL,                  -- ランダムソルト (hex)
  display_name TEXT NOT NULL,                   -- 表示名
  chuni_player_name TEXT,                       -- CHUNITHM上のプレイヤー名
  chuni_player_hash TEXT,                       -- 誤上書き防止用識別子
  chuni_rating REAL,                            -- 取得時のレーティング (例: 17.32)
  chuni_overpower TEXT,                         -- 取得時のOVER POWER表記
  chuni_honor_text TEXT,                        -- 取得時の称号名
  is_public INTEGER NOT NULL DEFAULT 1,         -- 1: 公開 / 0: 非公開
  ranked_in_total INTEGER NOT NULL DEFAULT 0,   -- TOP100ランクイン総数キャッシュ
  ranked_in_lv16 INTEGER NOT NULL DEFAULT 0,    -- Lv.16 ランクイン数キャッシュ
  ranked_in_lv15p INTEGER NOT NULL DEFAULT 0,   -- Lv.15+ ランクイン数キャッシュ
  ranked_in_lv15 INTEGER NOT NULL DEFAULT 0,    -- Lv.15 ランクイン数キャッシュ
  top10_total INTEGER NOT NULL DEFAULT 0,       -- TOP10 ランクイン数キャッシュ
  top1_total INTEGER NOT NULL DEFAULT 0,        -- 1位(理論値タイ含む)数キャッシュ
  avg_rank REAL,                                -- ランクイン曲の平均順位キャッシュ
  last_imported_at TEXT,                        -- 最終更新日時 (ISO8601)
  created_at TEXT NOT NULL
);

-- 公開プレイヤー一覧・検索用の部分カバリングインデックス (D1 Rows Read 最適化)
CREATE INDEX IF NOT EXISTS idx_users_public_ranked
  ON users(
    ranked_in_total DESC,
    ranked_in_lv16 DESC,
    ranked_in_lv15p DESC,
    last_imported_at DESC,
    username,
    display_name,
    chuni_player_name,
    chuni_rating,
    ranked_in_lv15,
    top10_total,
    top1_total,
    avg_rank
  )
  WHERE is_public = 1;

-- 2. 楽曲マスタテーブル
CREATE TABLE IF NOT EXISTS songs (
  idx INTEGER PRIMARY KEY,                      -- CHUNITHM楽曲idx (例: 2967)
  title TEXT NOT NULL,                          -- 曲名
  artist TEXT NOT NULL DEFAULT '',              -- アーティスト名
  genre TEXT NOT NULL DEFAULT '',               -- ジャンル
  image_id TEXT,                                -- R2画像ID (例: a83a089481cb3703 -> chunithm-jackets/{image_id}.webp)
  is_deleted INTEGER NOT NULL DEFAULT 0,        -- 0: 稼働中 / 1: 削除曲
  updated_at TEXT NOT NULL
);

-- 3. 譜面マスタテーブル
CREATE TABLE IF NOT EXISTS charts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  song_idx INTEGER NOT NULL,                    -- songs.idx
  difficulty TEXT NOT NULL,                     -- EXPERT / MASTER / ULTIMA
  diff_num INTEGER NOT NULL,                    -- 2: EXPERT, 3: MASTER, 4: ULTIMA
  level_code INTEGER NOT NULL,                  -- 22: Lv.15, 23: Lv.15+, 24: Lv.16
  level_label TEXT NOT NULL,                    -- '15' / '15+' / '16'
  const_value REAL,                             -- 譜面定数 (判明時のみ、例: 15.6)
  is_target INTEGER NOT NULL DEFAULT 1,         -- 1: 取得・表示対象 / 0: 対象外(降格曲等)
  UNIQUE(song_idx, difficulty),
  FOREIGN KEY (song_idx) REFERENCES songs(idx) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_charts_target_level
  ON charts(is_target, level_code DESC, const_value DESC, song_idx);

-- 4. ブックマークレット一時ステージングテーブル
CREATE TABLE IF NOT EXISTS staging_imports (
  import_token TEXT PRIMARY KEY,                -- UUIDv4 ワンタイムトークン
  payload_json TEXT NOT NULL,                   -- ブックマークレット収集JSON文字列
  expires_at TEXT NOT NULL,                     -- 有効期限 (ISO8601, 作成から10分)
  is_used INTEGER NOT NULL DEFAULT 0,           -- 0: 未使用 / 1: 使用済
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_staging_expires
  ON staging_imports(expires_at);

-- 5. ブックマークレット実行セッション（スナップショット親）テーブル
CREATE TABLE IF NOT EXISTS import_sessions (
  id TEXT PRIMARY KEY,                          -- UUIDv4
  username TEXT NOT NULL,                       -- users.username
  target_scope TEXT NOT NULL,                   -- 例: '15,15+,16' / '16' / '15+,16'
  fetched_chart_count INTEGER NOT NULL DEFAULT 0,
  ranked_in_count INTEGER NOT NULL DEFAULT 0,
  ranked_in_diff INTEGER NOT NULL DEFAULT 0,    -- 前回実行比のランクイン数増減
  rank_up_count INTEGER NOT NULL DEFAULT 0,     -- 順位上昇曲数 (新規ランクイン含む)
  rank_down_count INTEGER NOT NULL DEFAULT 0,   -- 順位下降曲数 (圏外落ち含む)
  avg_rank REAL,                                -- 当時のランクイン平均順位
  is_partial INTEGER NOT NULL DEFAULT 0,        -- 1: 途中中断送信 / 0: 完了
  executed_at TEXT NOT NULL,                    -- 実行日時 (ISO8601)
  FOREIGN KEY (username) REFERENCES users(username) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_sessions_user_time
  ON import_sessions(username, executed_at DESC);

-- 6. スナップショット別の各譜面ランキング記録テーブル
CREATE TABLE IF NOT EXISTS ranking_records (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id TEXT NOT NULL,                     -- import_sessions.id
  username TEXT NOT NULL,                       -- users.username
  chart_id INTEGER NOT NULL,                    -- charts.id
  rank INTEGER,                                 -- 全国順位 (1〜100、圏外・未プレイ時はNULL)
  is_out_of_rank INTEGER NOT NULL DEFAULT 0,    -- 1: プレイ済・100位圏外 / 0: ランクインまたは未プレイ
  high_score INTEGER NOT NULL DEFAULT 0,        -- 自己ハイスコア
  clear_lamp TEXT NOT NULL DEFAULT 'NONE',      -- NONE / FAILED / CLEAR / HARD / BRAVE / ABSOLUTE / CATASTROPHY
  combo_lamp TEXT NOT NULL DEFAULT 'NONE',      -- NONE / FC / AJ / AJC
  my_ajc_count INTEGER,                         -- 自己理論値回数 (ランクインかつ理論値時)
  achieved_at TEXT,                             -- ランキング達成日時 (ランクイン時)
  top1_score INTEGER,                           -- 当時の全国1位スコア
  border_100_rank INTEGER,                      -- 当時の100枠目表記順位
  border_100_score INTEGER,                     -- 当時の100枠目ボーダースコア
  top100_ajc_count INTEGER,                     -- 当時のTOP100内理論値人数
  rank_diff_from_prev INTEGER,                  -- 前回順位からの変動 (正=順位上昇、負=順位下降、NULL=比較不可)
  status_change TEXT,                           -- 'NEW_IN' / 'UP' / 'DOWN' / 'KEEP' / 'DROPPED_OUT' / 'OUT'
  ranking_updated_at TEXT,                      -- CHUNITHM-NET側の集計更新日時
  recorded_at TEXT NOT NULL,                    -- 記録日時 (ISO8601)
  UNIQUE(session_id, chart_id),
  FOREIGN KEY (session_id) REFERENCES import_sessions(id) ON DELETE CASCADE,
  FOREIGN KEY (username) REFERENCES users(username) ON DELETE CASCADE,
  FOREIGN KEY (chart_id) REFERENCES charts(id) ON DELETE CASCADE
);

-- 譜面別の順位推移グラフ用カバリングインデックス
CREATE INDEX IF NOT EXISTS idx_records_user_chart_time
  ON ranking_records(username, chart_id, recorded_at ASC, rank, high_score, border_100_score, is_out_of_rank);

CREATE INDEX IF NOT EXISTS idx_records_session
  ON ranking_records(session_id, chart_id);

-- 7. ユーザー×譜面の最新状態キャッシュテーブル（マイページ高速描画用）
CREATE TABLE IF NOT EXISTS user_latest_records (
  username TEXT NOT NULL,
  chart_id INTEGER NOT NULL,
  last_session_id TEXT NOT NULL,
  current_rank INTEGER,                         -- 現在順位 (1〜100、圏外NULL)
  prev_rank INTEGER,                            -- 前回順位
  best_ever_rank INTEGER,                       -- 過去最高順位 (最小値)
  rank_diff INTEGER,                            -- 前回比 (prev_rank - current_rank: +なら順位UP)
  status_change TEXT,                           -- 'NEW_IN' / 'UP' / 'DOWN' / 'KEEP' / 'DROPPED_OUT' / 'OUT'
  is_out_of_rank INTEGER NOT NULL DEFAULT 0,
  high_score INTEGER NOT NULL DEFAULT 0,
  prev_high_score INTEGER,
  clear_lamp TEXT NOT NULL DEFAULT 'NONE',
  combo_lamp TEXT NOT NULL DEFAULT 'NONE',
  my_ajc_count INTEGER,
  achieved_at TEXT,
  top1_score INTEGER,
  border_100_rank INTEGER,
  border_100_score INTEGER,
  top100_ajc_count INTEGER,
  ranking_updated_at TEXT,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (username, chart_id),
  FOREIGN KEY (username) REFERENCES users(username) ON DELETE CASCADE,
  FOREIGN KEY (chart_id) REFERENCES charts(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_latest_user_rank
  ON user_latest_records(username, current_rank ASC, high_score DESC);

-- 8. サイト全体設定テーブル（友達限定アクセスパスワード等）
CREATE TABLE IF NOT EXISTS site_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
