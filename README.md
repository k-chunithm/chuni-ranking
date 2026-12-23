# CHUNI RANK TRACKER

『CHUNITHM（チュウニズム）』の公式Webサービス **CHUNITHM-NET**（`https://new.chunithm-net.com`）上でブックマークレットを実行することで、**Lv.15 / Lv.15+ / Lv.16 の全対象譜面の全国ランキング順位・100枠目ボーダースコア・理論値達成人数**を取得し、マイページでの順位推移可視化・公開プレイヤー共有を行えるWebアプリケーションです。

詳細な仕様は [requirements.md](./requirements.md) を参照してください。

---

## 技術スタック（Cloudflare 統一構成）

- **フロントエンド**: React 19 + Vite + TypeScript + Tailwind CSS + Recharts（Cloudflare Pages 配信）
- **バックエンド / API**: Cloudflare Workers (TypeScript + Hono + Zod)
- **データベース**: Cloudflare D1 (SQLite互換)
- **ジャケット画像**: Cloudflare R2（既存 `chuniforce-images` バケットの `chunithm-jackets/{image_id}.webp` を共用）

---

## ディレクトリ構成

```text
chuni-ranking/
├── requirements.md          # 要件定義書
├── sample/                  # CHUNITHM-NET 実画面サンプルHTML（テスト検証にも使用）
├── worker/                  # Cloudflare Workers バックエンド & ブックマークレット本体
│   ├── migrations/          # D1 SQLite マイグレーションSQL
│   ├── scripts/             # ブックマークレットの esbuild バンドルスクリプト
│   ├── src/
│   │   ├── bookmarklet/     # CHUNITHM-NET HTMLパーサー & オーバーレイ進捗UI
│   │   └── routes/          # 認証 / 一時取り込み / ユーザー・推移 / 楽曲・R2画像配信
│   └── test/                # Vitest ユニットテスト・API結合テスト
└── frontend/                # React (Vite) + TypeScript + Tailwind CSS フロントエンド
```

---

## ローカル開発手順

### 1. 依存パッケージのインストール
```bash
npm install
```

### 2. ローカル D1 データベースの初期化
```bash
npm run db:migrate:local
```

### 3. バックエンド（Cloudflare Workers: `http://127.0.0.1:8787`）の起動
```bash
npm run dev:worker
```
※ 初回アクセス時にもテーブルが未作成であれば自動初期化されます。

### 4. フロントエンド（Vite: `http://localhost:5173`）の起動
別ターミナルで以下を実行します（`/api/*` と `/bm/*` は自動的に `127.0.0.1:8787` へプロキシされます）。
```bash
npm run dev:frontend
```

---

## テストとビルド

```bash
# ブックマークレットのビルド + 実サンプルHTMLパーサーテスト + API結合テスト
npm test

# フロントエンド & ブックマークレットの本番ビルド検証
npm run build
```

---

## Cloudflare 本番デプロイ手順

1. **D1 データベース作成**
   ```bash
   npx wrangler d1 create chuni-ranking-db
   ```
   出力された `database_id` を `worker/wrangler.jsonc` の `d1_databases[0].database_id` に設定します。

2. **リモート D1 マイグレーション適用**
   ```bash
   npm run db:migrate:remote
   ```

3. **Worker シークレット（JWT署名鍵）とオリジン設定**
   `worker/wrangler.jsonc` の `FRONTEND_URL` / `ALLOWED_ORIGINS` を Cloudflare Pages のURL（例: `https://chuni-rank-tracker.pages.dev`）に更新し、シークレットを登録してデプロイします。
   ```bash
   cd worker
   npx wrangler secret put JWT_SECRET
   npm run deploy
   ```

4. **Cloudflare Pages へフロントエンドをデプロイ**
   - ビルドコマンド: `npm run build`
   - ビルド出力ディレクトリ: `frontend/dist`
   - 環境変数: `VITE_API_BASE_URL` にデプロイした Worker のURL（例: `https://chuni-ranking-worker.<account>.workers.dev`）を設定します。
