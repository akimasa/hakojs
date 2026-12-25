# hakojs

箱庭諸島を TypeScript / Hono / React / SQLite でモダン化した Web アプリケーションです。

## 主な機能

- **島の作成と管理**: 新しい島の作成、観光マップの閲覧、オーナーログイン、開発コマンド計画（最大20コマンドまで登録可能）、コメント・島名・パスワードの変更
- **自動ターン進行とイベント**: 一定時間ごとの自動ターン更新、災害・怪獣・賞の付与、発見ログや最近の出来事（公開ログおよびオーナー向け機密ログ）
- **ローカル掲示板 (BBS)**: 島ごとの観光客・オーナー向け掲示板の投稿と削除
- **メンテナンス画面 (`/maintenance`)**: ゲームデータの初期化、最終更新時刻の変更、世代バックアップの作成・復元・削除
- **デバッグモード**: `settings.json` の `debug` が `1` の場合、手動でのターン進行（`/api/debug`）およびゲーム状態の JSON 取得（`/api/debug/data`）が可能

## 技術スタック

- **Runtime**: Node.js（組み込み `node:sqlite` を使用するため Node.js 22.13 以上推奨）
- **Package Manager**: pnpm
- **Backend**: Hono (`@hono/node-server`, `@hono/zod-validator`, Zod), SQLite (`node:sqlite`)
- **Frontend**: React 19, React Router, Tailwind CSS v4, Vite
- **Build / Test / Lint**: TypeScript, tsup, Vitest, Biome

## セットアップと起動

### 前提条件

- Node.js 22.13 以上
- pnpm

### 画像アセットについて

箱庭諸島の各種 GIF 画像を `static/img/` ディレクトリに配置してください。詳細は `hakogif` で検索してください。

### インストール

```sh
pnpm install
```

### 開発サーバー起動

```sh
pnpm dev
```

- **フロントエンド (Vite)**: `http://localhost:5173`（`/api` と `/img` へのリクエストは `http://127.0.0.1:3000` へプロキシされます）
- **バックエンド (Hono)**: `http://localhost:3000`

### 本番ビルド & 起動

```sh
pnpm build
pnpm start
```

ビルド後は `http://localhost:3000` で API とビルド済みフロントエンド（`dist/web`）の両方が配信されます。

## スクリプト一覧

| コマンド | 内容 |
| --- | --- |
| `pnpm dev` | バックエンドとフロントエンドを同時起動（ファイル変更を監視） |
| `pnpm dev:server` | Hono API サーバーのみ開発起動（`node --watch --import tsx`） |
| `pnpm dev:web` | Vite 開発サーバーのみ起動 |
| `pnpm build` | フロントエンドとサーバーを両方ビルド |
| `pnpm build:web` | Vite でフロントエンドを `dist/web` にビルド |
| `pnpm build:server` | tsup でサーバーを `dist/server` にビルド |
| `pnpm start` | ビルド済みサーバーを起動（`node dist/server/index.js`） |
| `pnpm test` | Vitest でテストを一括実行 |
| `pnpm test:watch` | Vitest をウォッチモードで実行 |
| `pnpm typecheck` | TypeScript の型チェック（`tsc --noEmit`） |
| `pnpm lint` | Biome でリント・フォーマットチェック（`biome check .`） |
| `pnpm format` | Biome で自動フォーマット・修正（`biome check --write .`） |

## 環境変数と設定

### 環境変数

| 変数名 | デフォルト値 | 説明 |
| --- | --- | --- |
| `PORT` | `3000` | サーバーの待ち受けポート |
| `DB_PATH` | `data/hakojs.db` | SQLite データベースファイルのパス |

### `settings.json` / `settings.sample.json`

ゲームの動作設定はリポジトリ直下の `settings.json` で管理します。`settings.json` は `.gitignore` の対象となっており、設定をカスタマイズする場合は `settings.sample.json` をコピーして `settings.json` を作成してください。`settings.json` が存在しない場合は、実行時・デプロイ時ともに `settings.sample.json` がそのまま使用されます。

```sh
cp settings.sample.json settings.json
```

主な設定項目は以下のとおりです。

- `masterPassword` / `specialPassword`: メンテナンス画面や特殊操作用のパスワード
- `unitTime`: 1ターンの更新間隔（秒）
- `maxIsland` / `islandSize` / `commandMax`: 島の最大数、マップサイズ、登録可能なコマンド数
- `useLbbs` / `lbbsMax`: ローカル掲示板の有効化・最大件数
- `backupTurn` / `backupTimes`: 自動バックアップを行うターン間隔と保持世代数
- `debug`: デバッグモードの有効化（`1` で有効、`0` で無効）
- `adminName` / `adminEmail`: 全ページの下部に出す管理者名とメールアドレス（誰でも見られます。省略すると出しません）
- `performance`: ページ下部に CPU 時間を出すか（`1` で有効、`0` で無効。Cloudflare Workers では計測できないため出ません）
- `warFlg` / `survFlg` / `tournamentMode`: 戦争・簡易サバイバル・簡易トーナメント（`tournamentMode` は `2` で怪獣付き）。組み合わせて指定できます
- `exchangeDelTurns` / `exchangeRates` / `exchangeMerchantPercents` / `exchangeAutoMode` / `exchangePenaltySwitch` / `exchangePenaltyAttack`: 資源取引所の期限・倍率・商人の出現率・自動処理・制裁

> [!WARNING]
> 公開環境で運用する場合は、`settings.json` の `masterPassword` および `specialPassword` を初期値から変更し、`debug` を `0` に設定してください。

## ディレクトリ構成

```text
hakojs/
├── src/
│   ├── core/       # データモデル (Hakojima, Island) とゲームロジック (hex, snapshot, queries, islandActions, turn/, coms, lands, Log, prize, settings)
│   ├── server/     # Hono API サーバー (app.ts, index.ts) と SQLite 永続化 (db/)
│   └── web/        # React フロントエンド (pages/, components/, lib/)
├── static/img/     # 静的画像ファイル (GIF 等) と CSS
├── data/           # SQLite DB 保存先（初回起動時に自動作成）
└── settings.sample.json  # ゲーム設定ファイルのサンプル（カスタマイズ時は settings.json にコピー）
```

