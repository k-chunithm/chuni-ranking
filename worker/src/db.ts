let isolateSchemaChecked = false;
const checkedDbs = new WeakSet<object>();

const SCHEMA_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS users (
    username TEXT PRIMARY KEY,
    password_hash TEXT NOT NULL,
    password_salt TEXT NOT NULL,
    display_name TEXT NOT NULL,
    chuni_player_name TEXT,
    chuni_player_hash TEXT,
    chuni_rating REAL,
    chuni_overpower TEXT,
    chuni_honor_text TEXT,
    is_public INTEGER NOT NULL DEFAULT 1,
    ranked_in_total INTEGER NOT NULL DEFAULT 0,
    ranked_in_lv16 INTEGER NOT NULL DEFAULT 0,
    ranked_in_lv15p INTEGER NOT NULL DEFAULT 0,
    ranked_in_lv15 INTEGER NOT NULL DEFAULT 0,
    top10_total INTEGER NOT NULL DEFAULT 0,
    top1_total INTEGER NOT NULL DEFAULT 0,
    avg_rank REAL,
    last_imported_at TEXT,
    created_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_users_public_ranked
    ON users(ranked_in_total DESC, ranked_in_lv16 DESC, ranked_in_lv15p DESC, last_imported_at DESC,
             username, display_name, chuni_player_name, chuni_rating, ranked_in_lv15, top10_total, top1_total, avg_rank)
    WHERE is_public = 1`,
  `CREATE TABLE IF NOT EXISTS songs (
    idx INTEGER PRIMARY KEY,
    title TEXT NOT NULL,
    artist TEXT NOT NULL DEFAULT '',
    genre TEXT NOT NULL DEFAULT '',
    image_id TEXT,
    is_deleted INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS charts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    song_idx INTEGER NOT NULL,
    difficulty TEXT NOT NULL,
    diff_num INTEGER NOT NULL,
    level_code INTEGER NOT NULL,
    level_label TEXT NOT NULL,
    const_value REAL,
    is_target INTEGER NOT NULL DEFAULT 1,
    UNIQUE(song_idx, difficulty)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_charts_target_level
    ON charts(is_target, level_code DESC, const_value DESC, song_idx)`,
  `CREATE TABLE IF NOT EXISTS staging_imports (
    import_token TEXT PRIMARY KEY,
    payload_json TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    is_used INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_staging_expires ON staging_imports(expires_at)`,
  `CREATE TABLE IF NOT EXISTS import_sessions (
    id TEXT PRIMARY KEY,
    username TEXT NOT NULL,
    target_scope TEXT NOT NULL,
    fetched_chart_count INTEGER NOT NULL DEFAULT 0,
    ranked_in_count INTEGER NOT NULL DEFAULT 0,
    ranked_in_diff INTEGER NOT NULL DEFAULT 0,
    rank_up_count INTEGER NOT NULL DEFAULT 0,
    rank_down_count INTEGER NOT NULL DEFAULT 0,
    avg_rank REAL,
    is_partial INTEGER NOT NULL DEFAULT 0,
    executed_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_sessions_user_time ON import_sessions(username, executed_at DESC)`,
  `CREATE TABLE IF NOT EXISTS ranking_records (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id TEXT NOT NULL,
    username TEXT NOT NULL,
    chart_id INTEGER NOT NULL,
    rank INTEGER,
    is_out_of_rank INTEGER NOT NULL DEFAULT 0,
    high_score INTEGER NOT NULL DEFAULT 0,
    clear_lamp TEXT NOT NULL DEFAULT 'NONE',
    combo_lamp TEXT NOT NULL DEFAULT 'NONE',
    my_ajc_count INTEGER,
    achieved_at TEXT,
    top1_score INTEGER,
    border_100_rank INTEGER,
    border_100_score INTEGER,
    top100_ajc_count INTEGER,
    rank_diff_from_prev INTEGER,
    status_change TEXT,
    ranking_updated_at TEXT,
    recorded_at TEXT NOT NULL,
    UNIQUE(session_id, chart_id)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_records_user_chart_time
    ON ranking_records(username, chart_id, recorded_at ASC, rank, high_score, border_100_score, is_out_of_rank)`,
  `CREATE INDEX IF NOT EXISTS idx_records_session ON ranking_records(session_id, chart_id)`,
  `CREATE TABLE IF NOT EXISTS user_latest_records (
    username TEXT NOT NULL,
    chart_id INTEGER NOT NULL,
    last_session_id TEXT NOT NULL,
    current_rank INTEGER,
    prev_rank INTEGER,
    best_ever_rank INTEGER,
    rank_diff INTEGER,
    status_change TEXT,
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
    PRIMARY KEY (username, chart_id)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_latest_user_rank
    ON user_latest_records(username, current_rank ASC, high_score DESC)`,
  `CREATE TABLE IF NOT EXISTS site_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS user_chart_lists (
    id TEXT PRIMARY KEY,
    username TEXT NOT NULL,
    name TEXT NOT NULL,
    chart_ids_json TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_chart_lists_user
    ON user_chart_lists(username, created_at ASC)`,
];

export async function ensureDbInitialized(db: D1Database): Promise<void> {
  if (checkedDbs.has(db as unknown as object)) return;
  const isNodeTest = typeof process !== 'undefined' && Boolean(process.versions?.node);
  if (!isNodeTest && isolateSchemaChecked) return;

  const marker = await db
    .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'user_chart_lists'")
    .first();

  if (!marker) {
    await db.batch(SCHEMA_STATEMENTS.map((sql) => db.prepare(sql)));
  }

  checkedDbs.add(db as unknown as object);
  if (!isNodeTest) isolateSchemaChecked = true;
}
