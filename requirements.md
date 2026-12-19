# CHUNITHM 高難易度全国ランキング管理ツール 要件定義書

## 1. プロジェクト概要

### 1.1 背景と目的
『CHUNITHM（チュウニズム）』の公式Webサービスである **CHUNITHM-NET**（`https://new.chunithm-net.com`）では、各楽曲・難易度ごとの全国ランキングを確認できるものの、以下の課題がある。

- 楽曲ごとに個別ページへ遷移して確認する必要があり、複数楽曲の順位を一覧で俯瞰できない。
- 過去の順位履歴が保存されないため、「以前と比べて順位が上がったか／他プレイヤーの更新で押し出されたか」といった**時系列の推移**を追跡できない。
- 既存の主要なスコア管理ツール（`chunirec`、`ChuniSupport` 等）は自己ベストスコアやレーティング（ベスト枠・新曲枠）の管理を主目的としており、**全国ランキングの順位およびその推移の記録・公開共有**には特化していない。

本プロジェクトでは、CHUNITHM-NET上でブックマークレットを実行するだけで **高難易度帯（Lv.15 / Lv.15+ / Lv.16）の全対象譜面の全国ランキング順位を取得・保存** し、マイページでのランキング状況・推移の確認および公開プレイヤー同士でのランキング状況閲覧ができるWebサービスを構築する。

### 1.2 ターゲットユーザー
- Lv.15〜16の高難易度譜面において全国ランキング入り（TOP 100）や上位入賞を目指すプレイヤー
- 自身の高難易度譜面の全国順位を定点観測し、モチベーション維持や詰め直し対象曲の選定に活用したいプレイヤー
- 他の上位プレイヤー・ライバルのランクイン状況や推移を閲覧・比較したいプレイヤー

### 1.3 採用技術スタック（Cloudflare統一構成）
既存プロジェクト（`chuni-force-calculator`）の運用基盤・ジャケット画像資産と統合しやすいよう、インフラを **Cloudflare** に一元化する。

| レイヤー | 採用技術 | 用途・選定理由 |
| :--- | :--- | :--- |
| **フロントエンド** | **React (Vite) + TypeScript + Tailwind CSS** | 150〜250譜面の高速フィルタ・ソート、マイページUI、順位推移グラフ（Recharts等）を型安全かつモダンに構築。 |
| **フロント配信** | **Cloudflare Pages** | Viteビルド成果物（SPA）の高速エッジ配信、HTTPS標準対応。 |
| **バックエンドAPI** | **Cloudflare Workers (TypeScript)** | 認証API、一時データ受信・取り込みAPI、ランキング履歴API、ブックマークレット用 `loader.js` 配信、R2ジャケット画像配信を担当。 |
| **データベース** | **Cloudflare D1 (SQLite互換)** | ユーザーアカウント、楽曲・譜面マスタ、スナップショット履歴、最新ランキングキャッシュを管理（非アクティブ時の自動停止なし）。 |
| **画像ストレージ** | **Cloudflare R2（既存 `chuniforce-images` 共用）** | `chuni-force-calculator` 側で日次自動同期されているWebPジャケット画像（`chunithm-jackets/{image_id}.webp`）をWorkerバインディングで直接共用し、画像の二重管理を排除。 |

---

## 2. システム全体像と参考ブックマークレットの分析

### 2.1 参考ブックマークレットの仕組みと設計への反映
既存ツールである `chunirec` および `ChuniSupport` のブックマークレットは、ともに以下の「外部スクリプト動的ロード方式（ローダー方式）」を採用している。

- **chunirec**:
  ```javascript
  javascript:(function(){var s=document.createElement("script");s.src="https://chunirec.net/js/updr.js";document.body.appendChild(s);})()
  ```
- **ChuniSupport**:
  ```javascript
  javascript:(function(){var e=document.createElement("script");e.src="https://dist.chunisupport.net/main.js";document.body.appendChild(e)})();
  ```

本サービスでもこのアーキテクチャを踏襲し、以下の設計を採用する。

1. **全ユーザー共通の短尺ローダーコード**
   - ブックマークレット本体にはユーザー固有のAPIキー等を埋め込まず、Cloudflare Workers（またはPages）から配信する外部スクリプト（例: `https://<本サービスドメイン>/bm/loader.js`）を読み込むだけの短いコードとする。
   - **メリット**: モバイルブラウザ（iOS Safari / Android Chrome）のアドレスバー検索からの実行時に文字数制限に引っかからず、CHUNITHM-NETの仕様変更時もサーバー側のJSを更新するだけで全ユーザーに即時反映できる（ブックマーク再登録が不要）。
2. **同一オリジンセッションの活用**
   - `new.chunithm-net.com` のDOM上に `<script>` を注入するため、ユーザーのCHUNITHM-NETログインセッション（Cookie）およびCSRFトークン（`token`）をそのまま用いて安全に内部ページを取得できる。
   - SEGA IDやパスワード等の認証情報は一切本サービス側へ送信しない。
3. **サードパーティCookie制限（ITP等）を回避する「一時トークン＋リダイレクト方式」（ChuniSupport型）**
   - 近年のブラウザ（特にiOS SafariのITPやChromeのCookie制限）では、`new.chunithm-net.com` 上で動作するスクリプトから外部サイトへ `fetch` を行う際、本サービスの認証情報が共有できない。
   - そのため、ブックマークレットから Cloudflare Workers API へ取得データを一時POSTして**使い捨ての短命トークン（`import_token`、有効期限10分）**を受け取り、`https://<Pagesドメイン>/import?token=<import_token>` へ画面遷移させた上で、本サービス側のログイン状態（JWT）と紐付けて確定保存する方式を採用する。

### 2.2 処理シーケンス図

```mermaid
sequenceDiagram
    actor User as ユーザー
    participant CNet as CHUNITHM-NET<br/>(new.chunithm-net.com)
    participant BM as ブックマークレット<br/>(注入されたJS)
    participant Pages as フロントエンド<br/>(Cloudflare Pages / React)
    participant Worker as バックエンドAPI<br/>(Cloudflare Workers)
    participant D1R2 as Cloudflare D1 / R2<br/>(DB & ジャケット画像)

    User->>CNet: SEGA IDでログイン
    User->>CNet: ブックマークレットを実行
    CNet->>Worker: loader.js を取得・実行
    BM->>CNet: オーバーレイUI（取得モード選択・進捗画面）を表示
    BM->>CNet: プレイヤー情報・CSRF token 取得
    BM->>CNet: Lv.15 / 15+ / 16 の譜面一覧・自己スコア取得 (3リクエスト)
    loop プレイ済みの対象譜面ごと（ウェイト付き直列実行）
        BM->>CNet: POST /ranking/musicRankingDetail/sendRanking(Master|Ultima)
        CNet-->>BM: ランキングHTML返却（.rank_block_inner_mine 等を解析）
        BM->>CNet: 進捗バー更新 (例: 45 / 180 譜面)
    end
    BM->>Worker: 収集データを一時送信 (POST /api/v1/imports/staging)
    Worker->>D1R2: staging_imports に一時保存 (有効期限10分)
    Worker-->>BM: import_token を返却
    BM->>Pages: リダイレクト (https://.../import?token=xxx)
    alt 未ログインの場合
        Pages->>User: ログイン画面表示（ユーザーID＋パスワード、token保持）
        User->>Worker: ログイン実行 (JWT取得)
    end
    Pages->>Worker: トークン確定リクエスト (POST /api/v1/imports/commit)
    Worker->>D1R2: D1にスナップショット本保存 & 最新キャッシュ更新
    Pages->>User: 取り込み完了・前回との順位差分＆マイページ表示 (画像はR2配信)
```

---

## 3. CHUNITHM-NET実HTML仕様・R2画像連携と技術的考慮事項

サンプルHTML（`sample/100位以内.html` および `sample/100位圏外.html`）および既存 `chuni-force-calculator` のR2仕様に基づき、データ取得・画像連携仕様を以下の通り定義する。

### 3.1 対象楽曲・譜面と内部レベルコード
- **対象レベル**: **Lv.15、Lv.15+、Lv.16** のすべての楽曲・譜面
  - CHUNITHM-NET内部のレベル画像番号との対応：
    - `images/level/level_22.png` → **Lv.15**
    - `images/level/level_23.png` → **Lv.15+**（例: `YOUNITHM` [MASTER]）
    - `images/level/level_24.png` → **Lv.16**
- **対象難易度**: 上記レベルに該当する全難易度（主に `MASTER` [`diff=3`] および `ULTIMA` [`diff=4`]、将来的に `EXPERT` [`diff=2`] にLv.15以上が登場した場合も対象に含められる設計とする）。
- 同一楽曲で `MASTER` と `ULTIMA` の双方が Lv.15 以上に該当する場合は、それぞれ別譜面として両方とも取得・管理対象とする。

### 3.2 楽曲別全国ランキングページのエンドポイント・DOM解析仕様
- **リクエスト仕様**:
  - エンドポイント: `POST https://new.chunithm-net.com/chuni-mobile/html/mobile/ranking/musicRankingDetail/sendRanking{Diff}`
    - `{Diff}` は `Master` / `Ultima`（または `Expert`）
  - POSTパラメータ（`application/x-www-form-urlencoded`）:
    - `category=1`（`1`: 全国ランキング）
    - `idx=<楽曲ID>`（例: `2967`）
    - `token=<CSRFトークン>`
- **HTMLからの抽出項目とセレクタ**:

| 抽出項目 | DOMセレクタ / 判定方法 | 備考・具体例 |
| :--- | :--- | :--- |
| **楽曲ID (`idx`)** | `input[name="idx"]` の `value` | 例: `2967` |
| **難易度 (`difficulty`)** | `form[action*="sendMusicDetail"] input[name="diff"]` または `.play_track_result img` | `2`: EXPERT, `3`: MASTER, `4`: ULTIMA |
| **レベル (`level`)** | `.ranking_musicdata_level img` の `src` (`level_XX.png`) | `22`: `15`, `23`: `15+`, `24`: `16` |
| **曲名 (`title`)** | `.course_musicdata_title_text`（子要素 `.course_musiclist_we_star` を除外し `trim`） | 例: `YOUNITHM` |
| **アーティスト (`artist`)** | `.course_musicdata_artist` | 例: `大国奏音` |
| **画像ID (`image_id`)** | `.play_jacket_img img` の `src` ファイル名から拡張子を除去（または公式 `music.json` の `image` から取得） | 例: `.../img/a83a089481cb3703.jpg` → **`a83a089481cb3703`**（R2のキーと完全一致） |
| **自己ハイスコア (`high_score`)** | `.rank_playdata_highscore .text_b`（カンマ除去） | 例: `1009967`（未プレイ時は `0`） |
| **公式集計日時 (`ranking_updated_at`)** | `.ranking_update`（「更新日時：」を除去） | 例: `2026/12/19 00:37` |
| **100位ランクイン判定** | **`.rank_block_inner_mine` 要素の有無** | 他人は `.rank_block_inner`、**自分のみ `.rank_block_inner_mine`** が付与されるため、同名・同点プレイヤーがいても100%正確に自己順位を特定可能。 |
| **自分の全国順位 (`rank`)** | `.rank_block_inner_mine .rank_block_rank` | ランクイン時のみ数値取得（例: `25`）。要素がない場合は **100位圏外 (`null`)**。 |
| **自分の達成日時 (`achieved_at`)** | `.rank_block_inner_mine .rank_block_date` | ランクイン時のみ取得可能（例: `2026/06/03 16:00`）。 |
| **自分の理論値回数 (`my_ajc_count`)** | `.rank_block_inner_mine .rank_block_theory_text` | 1,010,000達成でのランクイン時のみ表示（例: `1`、`2`）。 |
| **全国1位スコア (`top1_score`)** | 先頭 `.rank_block` の `.rank_block_num` | 例: `1010000` |
| **100枠目ボーダースコア・順位** | 末尾（100番目）`.rank_block` の `.rank_block_num` / `.rank_block_rank` | 同率順位により100枠目の表記順位は変動する（例: 93位タイが8人なら `93位 / 1,009,921`）。圏外時の目標指標として記録。 |
| **TOP100内 理論値人数 (`top100_ajc_count`)** | `.rank_block .rank_block_theory` の要素数 | その譜面のTOP100内に理論値（1,010,000）達成者が何人いるか（最大100）。 |

### 3.3 ジャケット画像の既存 Cloudflare R2 共用仕様
- `chuni-force-calculator` にて運用中の Cloudflare R2 バケット **`chuniforce-images`**（プレフィックス: `chunithm-jackets/{image_id}.webp`）を本プロジェクトの Cloudflare Worker にもバインディング（`IMAGE_BUCKET`）する。
- 画像ID（`image_id`、例: `a83a089481cb3703`）は公式 `music.json` の `image` フィールド（`a83a089481cb3703.jpg`）およびCHUNITHM-NET上の画像ファイル名と共通であるため、D1の楽曲マスタには `image_id` のみを保存する。
- フロントエンドからは Worker の画像配信エンドポイント（`/api/jacket/{image_id}.webp`、`Cache-Control: public, max-age=31536000, immutable`）を参照して描画し、新曲追加当日などR2への日次バッチ同期前に画像が未存在（404）だった場合はフォールバック用のデフォルトジャケット画像を表示する。

### 3.4 CHUNITHM-NETサーバーへの負荷対策（必須要件）
楽曲別の全国ランキング取得は **「1譜面あたり1リクエスト」** が必要となるため（Lv.15〜16合計で約150〜250譜面規模）、以下の負荷抑制制御を必須とする。

1. **未プレイ譜面の自動スキップ**: 先にレベル別一覧（Lv.15 / 15+ / 16 の計3リクエスト）を取得し、`HIGH SCORE = 0`（未プレイ）の譜面はランキング詳細リクエストを送信しない。
2. **直列実行とリクエスト間隔（スロットリング）**: 並列リクエストは行わず、必ず1リクエストずつ直列で処理し、リクエスト間に **400ms〜600ms程度のウェイト** を設ける。
3. **取得対象の絞り込みモード**: ブックマークレット起動時のオーバーレイUIで「全対象レベル一括（15 / 15+ / 16）」のほか、レベル単位の選択（例：「Lv.16のみ」「Lv.15+と16のみ」）や「前回から自己スコアが更新された譜面のみ」を選択可能にする。
4. **途中中断・部分保存機能**: 通信エラーやユーザーの都合で途中停止した場合でも、そこまでに取得完了した譜面データだけを送信・保存できるボタンを用意する。

---

## 4. 機能要件

### 4.1 アカウント・認証機能（ユーザーID＋パスワード方式）
| 機能ID | 機能名 | 詳細 |
| :--- | :--- | :--- |
| AUTH-01 | アカウント登録 | **ユーザーID（半角英数字・アンダースコア、3〜20文字、一意・小文字正規化）＋パスワード（8文字以上）**、表示名、初期公開設定を入力してアカウントを作成する。メールアドレス登録は不要とし、パスワードは Cloudflare Workers の Web Crypto API（`PBKDF2` + ランダムソルト）で安全にハッシュ化してD1に保存する。 |
| AUTH-02 | ログイン / ログアウト | ユーザーID＋パスワードによるログイン、署名付きJWT（HS256）の発行によるセッション維持、およびログアウト機能。 |
| AUTH-03 | パスワード変更 | ログイン状態での現在のパスワード確認＋新パスワードへの変更機能（※メールアドレス非保持のため、登録時にパスワード管理に関する注意書きを表示する）。 |
| AUTH-04 | プレイヤー紐付け保護 | 初回データ取り込み時にCHUNITHM側のプレイヤー識別子（フレンドコードのハッシュ値等）をアカウントに紐付け、誤って別人のAimeデータを取り込もうとした際に警告・ブロックする機能。 |
| AUTH-05 | 公開 / 非公開設定 | アカウント設定にてランキング状況の **「公開（他プレイヤーから閲覧可能）」／「非公開（本人のみ閲覧可能）」** をいつでも切り替えできる機能。 |
| AUTH-06 | アカウント削除 | 退会および保存済みの全ランキング履歴データをD1から完全削除する機能。 |

### 4.2 ブックマークレット機能（CHUNITHM-NET上での動作）
| 機能ID | 機能名 | 詳細 |
| :--- | :--- | :--- |
| BM-01 | 実行環境バリデーション | `https://new.chunithm-net.com` 以外のドメインで実行された場合や、未ログイン画面・エラー画面で実行された場合に案内メッセージを表示して終了する。 |
| BM-02 | オーバーレイUI表示 | CHUNITHM-NETの画面上にモーダルUIを表示。取得対象レベル（15 / 15+ / 16 のチェックボックス）を選択して「取得開始」を押せるUIとする。 |
| BM-03 | 進捗リアルタイム表示 | 取得中の曲名・難易度、プログレスバー（`取得済 / 対象総数`）、推定残り時間をリアルタイム表示する。 |
| BM-04 | ランキングデータ収集 | 対象レベルの譜面一覧を取得後、プレイ済み譜面の全国ランキングページを順次取得し、3.2節で定義した自己順位・スコア・達成日時・100枠目ボーダースコア・理論値人数・画像ID等を抽出する。 |
| BM-05 | エラーハンドリング・中断 | セッション切れや通信エラー検知時は即座にループを停止し、エラー内容を表示する。ユーザーによる「キャンセル」「ここまでの結果を送信」操作に対応する。 |
| BM-06 | 一時データ送信と遷移 | 収集したJSONペイロードを Workers のステージングAPI（`POST /api/v1/imports/staging`）へ送信し、返却された `import_token` を付与してフロントエンドの取り込み画面（`/import?token=...`）へ遷移する。 |

### 4.3 データ取り込み・スナップショット保存機能
| 機能ID | 機能名 | 詳細 |
| :--- | :--- | :--- |
| IMP-01 | 一時トークン検証 | URLクエリの `import_token` を検証（有効期限内か、未使用か）。未ログイン時はログイン画面へ誘導し、ログイン完了後に同トークンの取り込み画面へ自動復帰させる。 |
| IMP-02 | 更新差分プレビュー | 前回保存時のデータと比較し、「新規ランクイン」「順位上昇（↑）」「順位下降（↓）」「圏外落ち」「自己ベスト更新」の件数と該当楽曲一覧をハイライト表示する。 |
| IMP-03 | スナップショット保存 | `D1.batch()` を用いて、実行履歴（`import_sessions`）、各譜面の記録（`ranking_records`）、および最新状態キャッシュ（`user_latest_records`・`users` の集計カラム）を一括トランザクション更新する。 |

### 4.4 マイページ・ランキング確認機能
| 機能ID | 機能名 | 詳細 |
| :--- | :--- | :--- |
| MYP-01 | サマリーダッシュボード | 最終更新日時、対象譜面数、TOP100ランクイン総数、順位帯別内訳（1位 / TOP 10 / TOP 30 / TOP 50 / TOP 100）、レベル別（15 / 15+ / 16）のランクイン数・ランクイン率・最高順位・平均順位を表示。 |
| MYP-02 | 譜面別ランキング一覧 | 対象全譜面の「R2配信ジャケット画像・曲名・難易度・レベル（譜面定数）・現在の全国順位（過去最高順位）・前回比（`+2` / `-3` / `NEW` 等）・自己ベストスコア・クリア/AJランプ・100枠目ボーダーとの点差・TOP100理論値人数」を一覧表示。 |
| MYP-03 | 検索・フィルタリング | レベル（15 / 15+ / 16）、難易度（MASTER / ULTIMA）、順位帯（1位 / TOP10 / TOP50 / ランクインのみ / 圏外のみ / 未プレイ除く）、曲名テキスト検索によるクライアントサイド高速絞り込み。 |
| MYP-04 | ソート機能 | 全国順位順（昇順/降順）、前回比変動幅順、自己スコア順、100位ボーダーとの点差順（あと少しでランクインする曲順）、TOP100理論値人数順、譜面定数順、曲名順での並び替え。 |

### 4.5 ランキング推移・履歴分析機能
| 機能ID | 機能名 | 詳細 |
| :--- | :--- | :--- |
| HIST-01 | ブックマークレット実行履歴一覧 | 過去のブックマークレット実行日時の一覧を表示。各回での「取得譜面数」「ランクイン総数（前回比）」「順位変動サマリー」を確認でき、当時のスナップショット詳細を閲覧可能。本人による不要履歴の削除にも対応。 |
| HIST-02 | 譜面別の順位推移グラフ | 任意の譜面を選択すると、過去の全実行履歴にわたる **「全国順位の推移（1位を上にした反転Y軸折れ線グラフ）」** と **「自己スコア / 100枠目ボーダースコアの推移」** をグラフおよび履歴表で表示。 |
| HIST-03 | 全体スタッツ推移グラフ | プレイヤー全体の「TOP100ランクイン曲数の推移（レベル別内訳）」や「レベル別平均順位の推移」を時系列グラフで可視化。 |
| HIST-04 | 2時点間比較（Diff機能） | 「前回との比較」だけでなく、任意の過去スナップショットと現在を比較し、どの曲の順位がどれだけ変動したかを一覧比較できる機能。 |

### 4.6 他プレイヤーのランキング閲覧・検索機能
| 機能ID | 機能名 | 詳細 |
| :--- | :--- | :--- |
| PUB-01 | 公開プレイヤー一覧・検索 | **公開設定（`is_public = 1`）にしているユーザー**の一覧を表示。表示名・ユーザーID（`@username`）・CHUNITHMプレイヤー名での検索、および「TOP100ランクイン総数順」「Lv.16ランクイン数順」「最終更新日時順」での並び替えに対応。 |
| PUB-02 | 他プレイヤーのプロフィール・ランキング閲覧 | `/users/:username` にて、公開プレイヤーのダッシュボード統計、譜面別ランキング一覧（フィルタ・ソート可能）、および各譜面のランキング推移グラフを閲覧できる機能。 |
| PUB-03 | 非公開ユーザーのアクセス遮断 | **非公開設定（`is_public = 0`）のユーザー**は、公開プレイヤー一覧SQL（`WHERE is_public = 1`）から完全に除外する。また、個人データ・履歴取得API（`/api/v1/users/:username/*`）の全エンドポイントにおいて、Workersの共通認可ガードで `!isOwner && user.is_public === 0` を判定し、本人以外は `403 / 404` を返却してデータを一切遮断する。 |

### 4.7 楽曲マスタ管理・導入ガイド機能
| 機能ID | 機能名 | 詳細 |
| :--- | :--- | :--- |
| SYS-01 | 楽曲・譜面マスタ同期 | 公式 `music.json` からの初期シードおよび定期同期に加え、ブックマークレット取得時に未知の楽曲ID（新曲）やレベル変更が検出された場合にも `songs` / `charts` マスタを自動UPSERTする仕組み、および譜面定数データの連携機能。 |
| SYS-02 | ブックマークレット導入ガイド | ワンクリックコピーボタン付きのブックマークレットコード配布ページ。PCおよびスマホ（iOS Safari / Android Chrome でのブックマーク登録＆アドレスバー呼び出し手順）の分かりやすい解説。 |

---

## 5. 画面構成と画面遷移（React Router SPA）

### 5.1 画面一覧
1. **トップページ (`/`)**: サービス概要説明、公開プレイヤーの最新更新・上位ランクイン数ピックアップ、新規登録 / ログイン / プレイヤー一覧への導線
2. **ログイン / 新規登録画面 (`/login`, `/signup`)**: ユーザーID＋パスワード入力フォーム（新規登録時は表示名・初期公開設定も選択）
3. **ブックマークレット設定・使い方画面 (`/guide`)**: コードのワンクリックコピーUI、OS/ブラウザ別手順、負荷配慮に関する注意事項
4. **データ取り込み確認・完了画面 (`/import?token=...`)**: ブックマークレット実行直後に遷移する画面。前回との順位変動・新規ランクイン等の差分サマリーを表示
5. **マイページ (`/mypage`)**: ログインユーザー自身のダッシュボード、全対象譜面ランキング一覧、全体推移グラフ
6. **公開プレイヤー一覧・検索画面 (`/users`)**: 公開設定ユーザーの検索・ランクイン曲数順一覧
7. **プレイヤー個別ページ (`/users/:username`)**: 指定プレイヤーのランキング状況・推移閲覧画面（非公開ユーザーの場合は本人以外アクセス不可）
8. **譜面別 ランキング推移詳細モーダル / 画面**: 特定譜面の順位推移グラフ・100枠目ボーダー推移・達成日時・過去ログ一覧
9. **実行履歴一覧・時点間比較画面 (`/mypage/history`)**: 過去のスナップショット一覧、2時点間Diff表示、履歴削除
10. **アカウント設定画面 (`/settings`)**: 表示名変更、**公開/非公開トグル**、パスワード変更、紐付けAimeリセット、アカウント削除

### 5.2 画面遷移図

```mermaid
flowchart TD
    LP["トップページ (/)"] --> Login["ログイン / 新規登録<br/>(/login, /signup)"]
    LP --> UsersList["公開プレイヤー一覧・検索<br/>(/users)"]
    LP --> Guide["使い方・ブックマークレット案内<br/>(/guide)"]

    UsersList -->|"公開ユーザーを選択"| UserProfile["プレイヤー個別ページ<br/>(/users/:username)"]
    UserProfile --> ChartDetail["譜面別 ランキング推移グラフ詳細"]

    Login --> MyPage["マイページ (/mypage)"]

    subgraph External["外部サイト (CHUNITHM-NET)"]
        CNet["new.chunithm-net.com<br/>ブックマークレット実行"]
    end

    CNet -->|"import_token 付きリダイレクト"| Import["データ取り込み・差分確認<br/>(/import?token=...)"]
    Import -->|"未ログイン時"| Login
    Login -->|"ログイン後復帰"| Import
    Import --> MyPage

    MyPage --> ChartDetail
    MyPage --> History["実行履歴一覧・時点間比較<br/>(/mypage/history)"]
    MyPage --> UsersList
    MyPage --> Guide
    MyPage --> Settings["アカウント設定 (/settings)<br/>公開/非公開切替・PW変更"]
    History --> ChartDetail
```

---

## 6. データモデル設計（Cloudflare D1 / SQLite スキーマ案）

Cloudflare D1 の特性（行読み取り数クォータ・高速エッジ読み取り）に合わせて、**スナップショット履歴テーブル**と**最新状態キャッシュテーブル**を分離し、適切なカバリングインデックスを設計する。

```mermaid
erDiagram
    USERS ||--o{ IMPORT_SESSIONS : "実行する"
    USERS ||--o{ USER_LATEST_RECORDS : "最新状態を保持"
    IMPORT_SESSIONS ||--|{ RANKING_RECORDS : "含む"
    SONGS ||--|{ CHARTS : "持つ"
    CHARTS ||--o{ RANKING_RECORDS : "記録される"
    CHARTS ||--o{ USER_LATEST_RECORDS : "最新記録"

    USERS {
        text username PK "ログイン用ユーザーID兼URLスラッグ (小文字正規化)"
        text password_hash "PBKDF2ハッシュ"
        text password_salt "ランダムソルト"
        text display_name "サイト上の表示名"
        text chuni_player_name "CHUNITHM上のプレイヤー名"
        text chuni_player_hash "別データ誤上書き防止用ハッシュ"
        integer is_public "1: 公開 / 0: 非公開"
        integer ranked_in_total "TOP100ランクイン総数キャッシュ"
        integer ranked_in_lv16 "Lv.16 ランクイン数キャッシュ"
        integer ranked_in_lv15p "Lv.15+ ランクイン数キャッシュ"
        integer ranked_in_lv15 "Lv.15 ランクイン数キャッシュ"
        text last_imported_at "最終更新日時 (ISO8601)"
        text created_at
    }

    SONGS {
        integer idx PK "CHUNITHM楽曲idx (例: 2967)"
        text title "曲名"
        text artist "アーティスト名"
        text genre "ジャンル"
        text image_id "R2画像ID (例: a83a089481cb3703)"
        integer is_deleted "0: 稼働中 / 1: 削除曲"
    }

    CHARTS {
        integer id PK "AUTOINCREMENT"
        integer song_idx FK "SONGS.idx"
        text difficulty "EXPERT / MASTER / ULTIMA"
        integer level_code "22(15) / 23(15+) / 24(16)"
        text level_label "15 / 15+ / 16"
        real const_value "譜面定数 (任意)"
        integer is_target "1: 取得対象 / 0: 対象外"
    }

    STAGING_IMPORTS {
        text import_token PK "UUIDv4 ワンタイムトークン"
        text payload_json "ブックマークレット収集JSON文字列"
        text expires_at "有効期限 (作成から10分)"
        integer is_used "0: 未使用 / 1: 使用済"
    }

    IMPORT_SESSIONS {
        text id PK "UUIDv4"
        text username FK "USERS.username"
        text target_scope "ALL / SELECTED_LEVELS / DIFF_ONLY"
        integer fetched_chart_count "取得譜面数"
        integer ranked_in_count "ランクイン譜面数"
        text executed_at "実行日時 (ISO8601)"
    }

    RANKING_RECORDS {
        integer id PK "AUTOINCREMENT"
        text session_id FK "IMPORT_SESSIONS.id"
        text username FK "USERS.username"
        integer chart_id FK "CHARTS.id"
        integer rank "全国順位 (1〜100, 圏外時はNULL)"
        integer is_out_of_rank "プレイ済・100位圏外なら1"
        integer high_score "自己ハイスコア"
        text clear_lamp "クリアランプ"
        text combo_lamp "NONE / FC / AJ / AJC"
        integer my_ajc_count "自己理論値回数 (取得時)"
        text achieved_at "ランキング達成日時 (ランクイン時)"
        integer top1_score "全国1位スコア"
        integer border_100_rank "100枠目の表記順位 (例: 93, 70)"
        integer border_100_score "100枠目のボーダースコア"
        integer top100_ajc_count "TOP100内の理論値達成人数"
        integer rank_diff_from_prev "前回からの順位変動"
        text ranking_updated_at "CHUNITHM-NET側の集計更新日時"
    }

    USER_LATEST_RECORDS {
        text username PK,FK "USERS.username"
        integer chart_id PK,FK "CHARTS.id"
        text last_session_id FK
        integer current_rank "現在順位 (圏外NULL)"
        integer prev_rank "前回順位"
        integer best_ever_rank "過去最高順位"
        integer is_out_of_rank "圏外フラグ"
        integer high_score
        text clear_lamp
        text combo_lamp
        text achieved_at
        integer border_100_rank
        integer border_100_score
        integer top100_ajc_count
        text updated_at
    }
```

### D1 アクセス制御とパフォーマンス設計方針
- **APIレイヤーでの公開/非公開ガード**:
  - D1はすべて Cloudflare Workers のみを経由してアクセスする。
  - ユーザー情報・最新一覧・履歴・譜面推移を取得するすべてのハンドラで共通の `assertCanViewUser(targetUsername, requestAuthUser)` を実行し、`targetUser.is_public === 0 && requestAuthUser !== targetUsername` の場合は即座に `403 / 404` を返す。
  - 公開プレイヤー一覧（`GET /api/v1/users`）では `WHERE is_public = 1` の部分インデックス（`CREATE INDEX idx_users_public_ranked ON users(ranked_in_total DESC, last_imported_at DESC) WHERE is_public = 1`）を利用して低コスト・高速に取得する。
- **D1 Rows Read 最適化**:
  - マイページ表示時は過去の全 `ranking_records` を走査せず、`user_latest_records` と `charts` / `songs` のJOIN（最大約200〜250行）のみで1クエリ取得する。
  - 譜面別の推移グラフ表示時は `(username, chart_id, session_id)` の複合インデックスにより、該当1譜面の過去履歴行（数十行程度）のみをピンポイントで読み取る。

---

## 7. 非機能要件

### 7.1 セキュリティ・プライバシー
- **CHUNITHM-NET認証情報の非保持**: SEGA ID・パスワード・CHUNITHM-NETのセッションCookieは一切サーバーへ送信・保存しない。
- **ユーザー認証の安全性**: パスワードは Web Crypto API の `PBKDF2`（SHA-256、十分なイテレーション回数＋ユーザー別ランダムソルト）でハッシュ化保管し、平文保存は一切行わない。
- **一時データの保護**: `staging_imports` のトークンは暗号論的乱数（`crypto.randomUUID()`）とし、有効期限（10分）経過後または取り込み完了後に無効化・定期クリーンアップ（Workers Cron Triggers）する。
- **ペイロード検証**: 外部からの不正データ送信を防ぐため、API受信時に Zod 等で厳格なスキーマバリデーション（スコア範囲 `0〜1,010,000`、順位 `1〜100` 等）を実施する。
- **HTTPS・CORS制御**: `https://new.chunithm-net.com` からのステージングPOSTのみ `new.chunithm-net.com` オリジンからのCORSを許可し、それ以外の認証付きAPIはフロントエンドのオリジンのみに制限する。

### 7.2 ユーザビリティ・対応環境
- **モバイルファーストUI**: スマートフォン（iOS Safari / Android Chrome）での片手操作・フィルタ切り替え・コンパクト表示と、PCの大画面テーブル表示の両方に最適化する。
- **対応ブラウザ**: iOS Safari / Chrome 最新版、Android Chrome 最新版、PC Chrome / Edge / Firefox / Safari 最新版。

### 7.3 可用性・保守性
- **公式仕様変更への追従性**: CHUNITHM-NETのHTMLパーサー部分をモジュール分離し、公式HTMLの小変更時にパーサーのみを修正して即時配信できる構成とする。
- **非公式ファンツールとしての免責明記**: 株式会社セガとは無関係の非公式ファンツールである旨をサイト内に明記し、過度な連続実行を控えるクールダウン案内を実装する。

---

## 8. 開発ロードマップ

### Phase 1: コア機能実装（MVP）
1. **プロジェクト基盤構築**:
   - フロントエンド（Vite + React + TypeScript + Tailwind CSS）およびバックエンド（Cloudflare Workers + TypeScript + D1スキーマ + R2 `chuniforce-images` バインディング）の構築
2. **認証・アカウント設定**:
   - ユーザーID＋パスワードでの新規登録・ログイン（JWT）・公開/非公開設定・パスワード変更
3. **楽曲マスタ初期化＆R2ジャケット配信連携**:
   - 公式 `music.json`（および `reiwa.f5.si` 定数情報等）からの Lv.15 / 15+ / 16 対象譜面シード処理と `/api/jacket/:id.webp` エンドポイント実装
4. **ブックマークレット＆取り込みAPI**:
   - CHUNITHM-NET上での対象譜面取得・オーバーレイ進捗UI・ウェイト制御
   - `staging_imports` 一時保存API と `/import?token=...` での取り込み・前回差分表示
5. **マイページ＆推移グラフ**:
   - サマリーダッシュボード、フィルタ/ソート付き譜面ランキング一覧
   - 譜面別の全国順位推移グラフ（反転Y軸）＆実行履歴一覧
6. **他プレイヤー閲覧機能**:
   - 公開プレイヤー一覧・検索（`/users`）およびプレイヤー個別ページ（`/users/:username`）

### Phase 2: 機能拡張
- SNS（X）向けランクイン状況サマリー画像ジェネレーター
- 任意の2時点間スナップショット比較（カスタムDiff）機能
- 公開ユーザーの集計による「100位ボーダースコア全体のインフレ推移」表示
- `chuni-force-calculator` プロフィールとの相互リンク連携

---

## 9. 確定済み方針まとめ

| 項目 | 決定内容 |
| :--- | :--- |
| **1. ログイン方式** | **ユーザーID ＋ パスワード方式**（メールアドレス不要、PBKDF2ハッシュ＋JWT認証、ユーザーIDは公開URL `/users/:username` にも利用） |
| **2. フロントエンド** | **React (Vite) + TypeScript + Tailwind CSS**（Cloudflare Pages ホスティング） |
| **3. バックエンド / DB / 画像** | **Cloudflare Workers (TypeScript) + Cloudflare D1 (SQLite) + Cloudflare R2（既存 `chuniforce-images` バケット共用）** |
| **4. CHUNITHM-NET HTML仕様** | `sample/100位以内.html` / `sample/100位圏外.html` に準拠（`.rank_block_inner_mine` による自己順位・達成日時の確定、未存在時の100位圏外判定、100枠目ボーダー・TOP100理論値人数・`image_id` の抽出） |
| **5. 公開機能** | **他プレイヤーのランキング状況・推移も閲覧可能**（公開プレイヤー一覧・検索あり、**非公開設定のユーザーは一覧非表示かつWorkers API層でアクセス完全遮断**） |
