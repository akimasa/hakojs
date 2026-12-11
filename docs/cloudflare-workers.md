# Cloudflare Workers デプロイガイド

`hakojs` は従来のローカル Node.js 実行（`node:sqlite` + `@hono/node-server`）を維持したまま、**Cloudflare Workers + Durable Objects（SQLite バックエンド）+ Workers Static Assets** で動作するように構成されています。

---

## アーキテクチャ概要

- **フロントエンド配信（Workers Static Assets）**
  - Vite ビルド成果物（`dist/web/`、`publicDir: "static"` により `dist/web/img/*` も含む）を静的アセットとして配信します。
  - `wrangler.jsonc` の `not_found_handling: "single-page-application"` により、SPA のクライアントルーティングに対応しています。
  - `run_worker_first: ["/api/*"]` により、`/api/*` へのリクエストは静的アセットより先に Worker へ渡されます。
- **API ＆ ワールド状態管理（Durable Object: `HakojimaWorld`）**
  - `src/server/worker.ts` が `/api` および `/api/*` を単一の Durable Object（`idFromName("default")`）へルーティングします。
  - 既存の Hono API（`src/server/api.ts`）とゲームロジック（`src/core/`）を Node.js 版と共有しています。
  - Durable Object 内のリクエストは直列化キューで処理され、アクセス時の遅延ターン進行（`checkAndAdvanceTurn`）の競合を防ぎます。
- **永続化（SQLite ストレージ & Point-in-Time Recovery）**
  - Node.js 用 `NodeSqliteDriver`（`src/server/db/node-driver.ts`）と Workers 用 `DurableObjectSqlDriver`（`src/server/db/do-driver.ts`）が共通の `SyncSqlDriver`（`src/server/db/driver.ts`）を実装しており、`GameRepository`（`src/server/db/repository.ts`）をそのまま共有します。
  - 島マップ（`islands.lands_json`）およびコマンド計画（`islands.commands_json`）は 1 島 1 行で保存され、Durable Objects の書き込み行数と起動時ロードを抑えています（旧 `island_lands` / `island_commands` テーブルを持つ DB があれば `initSchema()` で自動移行します）。
  - **バックアップと PITR**: Cloudflare Workers 環境では、ターン進行時のバックアップスロットへの自動バックアップは無効化されています（管理画面からの手動バックアップの作成・復元は従来どおり利用可能です）。過去時点への復元には、SQLite ストレージ有効 Durable Objects の **Point-in-Time Recovery (PITR)** API（`getCurrentBookmark` / `getBookmarkForTime` / `onNextSessionRestoreBookmark` + `ctx.abort` によるセッション再起動）を管理画面（`/maintenance`）から利用でき、最大 30 日前までの任意の時点またはブックマークへ復元できます（ローカルの `wrangler dev` では Cloudflare PITR API が非対応のため、本番デプロイ後に有効になります）。
- **暗号・設定の Web 標準化**
  - パスワードハッシュ（`src/core/lib.ts`）は Web Crypto API（`crypto.subtle.deriveBits` / PBKDF2-SHA512）で実装されており、従来の `node:crypto` 形式（`salt:key`）とバイト互換です（`nodejs_compat` フラグ不要）。
  - 設定（`src/core/settings.ts`）はビルド・デプロイ時に `settings.json`（存在しない場合は `settings.sample.json`）を静的インポートで取り込み、実行時の環境変数・Secrets で上書きします。

---

## 本番環境で必須の環境変数・Secrets

`settings.sample.json` の初期値は開発用デフォルトパスワード（`masterpassword` / `specialpassword`）になっています。また、`debug: 1` のまま公開すると `/api/debug`（ターン強制進行）や `/api/debug/data`（全状態 JSON 出力）に誰でもアクセスできてしまうため、**本番環境では必ず以下を設定してください**。

| 変数名 | 種別 | 設定値・説明 |
| --- | --- | --- |
| `MASTER_PASSWORD` | Secret（必須） | メンテナンス画面および各種管理者操作用のパスワード |
| `SPECIAL_PASSWORD` | Secret（必須） | 特殊パスワード（`changeIslandInfo` での特権変更用） |
| `DEBUG` | Variable（必須） | 本番では必ず `"0"` を指定（`0` でデバッグ API 無効化） |

> [!TIP]
> ローカルの `wrangler dev` で動作検証する際は、`.dev.vars`（`.gitignore` 対象）を作成して同様に記述できます。
> ```ini
> MASTER_PASSWORD=your-master-password
> SPECIAL_PASSWORD=your-special-password
> DEBUG=0
> ```

---

## デプロイ方法 1: GitHub 連携（Cloudflare Workers Builds）

Durable Objects を使用するため、Cloudflare Dashboard では **Pages ではなく Workers** として作成します。

### 事前注意: `static/img/*.gif` の扱い
`.gitignore` に `*.gif` が含まれているため、通常の状態では `static/img/style.css` のみが Git 追跡され、**59 枚のマップ用 `.gif` 画像は GitHub リポジトリに含まれません**。

- GitHub 連携ビルドを使う場合、リポジトリに `.gif` が含まれていないとデプロイ後のマップ画像が 404 になります。
- Private リポジトリ等で画像をコミットして問題ない場合は、`.gitignore` から `*.gif` を外して `static/img/*.gif` をコミット・push してください。
- 画像を GitHub に置きたくない場合は、後述の **方法 2（ローカル CLI デプロイ）** を利用してください。

### Cloudflare Dashboard での設定手順
1. 変更を GitHub リポジトリへ push します。
2. Cloudflare Dashboard → **Compute (Workers)** → **Workers & Pages** → **Create** → **Import a repository** を選択します。
3. 対象リポジトリを選択し、以下を設定します：
   - **Root directory**: `/`（`hakojs` リポジトリ自体がルートのためそのまま）
   - **Build command**: `pnpm build:web`
   - **Deploy command**: `pnpm exec wrangler deploy`
   - **Build variables（必要時）**: `NODE_VERSION=22`
4. 初回デプロイ後、Worker の **Settings → Variables and Secrets** から `MASTER_PASSWORD`、`SPECIAL_PASSWORD`（Secret）および `DEBUG`（`"0"`）を設定し、再デプロイして反映します。

---

## デプロイ方法 2: ローカルから Wrangler CLI でデプロイ

ローカルの `static/img/*.gif` を GitHub に上げずにそのままアップロードしたい場合は、CLI から直接デプロイします。

1. Cloudflare アカウントにログインします（初回のみ）：
   ```sh
   pnpm exec wrangler login
   ```
2. フロントエンドをビルドしてデプロイします：
   ```sh
   pnpm deploy:cf
   ```
3. 本番の Secrets と変数を登録します：
   ```sh
   pnpm exec wrangler secret put MASTER_PASSWORD
   pnpm exec wrangler secret put SPECIAL_PASSWORD
   ```
   `DEBUG` については Cloudflare Dashboard の **Settings → Variables and Secrets** で `DEBUG = 0` を設定します（または `wrangler.jsonc` に `"vars": { "DEBUG": "0" }` を設定して再デプロイします）。

---

## `wrangler.jsonc` の構成

`wrangler.jsonc` の主な設定内容は以下のとおりです。

- `main`: `"src/server/worker.ts"`
- `assets.directory`: `"./dist/web"`（`vite build` 出力先）
- `assets.not_found_handling`: `"single-page-application"`
- `assets.run_worker_first`: `["/api/*"]`
- `durable_objects.bindings`: `HAKOJIMA_WORLD` → `HakojimaWorld`
- `migrations`: `tag: "v1"`, `new_sqlite_classes: ["HakojimaWorld"]`（SQLite バックエンド DO の有効化）

---

## 開発・検証コマンド一覧

Workers 対応後も、従来のローカル Node.js 開発・本番ビルドはすべてそのまま利用できます。

| コマンド | 用途 |
| --- | --- |
| `pnpm dev` | ローカル Node.js + Vite 開発サーバーを起動 |
| `pnpm build` / `pnpm start` | ローカル Node.js 本番ビルド＆起動 |
| `pnpm dev:cf` | `vite build` 後に `wrangler dev` を起動し、ローカルで Workers + DO を検証 |
| `pnpm build:cf` | `vite build` + `wrangler deploy --dry-run` でバンドル検証 |
| `pnpm deploy:cf` | `vite build` + `wrangler deploy` で Cloudflare へデプロイ |
| `pnpm test` | Vitest によるユニット・統合テストを実行 |
| `pnpm typecheck` | `tsconfig.json`（Node/Web）と `tsconfig.worker.json`（Workers）を両方型チェック |
| `pnpm lint` | Biome によるコード・フォーマットチェック |
