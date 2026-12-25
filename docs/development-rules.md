# hakojs 開発規則

`hakojs` の設計・実装・Perl 版（究想の箱庭 `qhako554`）互換修正において遵守する開発規則をまとめます。

---

## 1. Cookie 不使用・Web Storage 利用規約

- **HTTP Cookie は使用しない**
  - サーバー・クライアント双方で `Set-Cookie` ヘッダの発行、`Cookie` リクエストヘッダの参照、`document.cookie` の読み書きを行わないこと。
- **クライアント状態は `localStorage` / `sessionStorage` に保存する**
  - タブを閉じても維持すべき状態（選択島ID・重複管理防止用オーナー島ID・パスワード入力補助・BBS 投稿者名・スキン・自島船透過設定・コマンド入力補助など）は **`localStorage`** を使用する。
  - タブ・セッション単位の一時状態は **`sessionStorage`** を使用する。
- **サーバーへの伝達は明示的な HTTP ヘッダ・リクエストボディで行う**
  - Perl 版が Cookie（`OWNISLANDID` 等）で送受信している機能を移植・修正する場合も Cookie は導入せず、`localStorage` / `sessionStorage` からの読み出し＋明示的な HTTP ヘッダ（または JSON ボディ／クエリ）で同等の挙動を実現すること。

### 主な Web Storage キーと送信ヘッダ

| ストレージ | キー | 送信ヘッダ（自動付与） | 用途 |
| :--- | :--- | :--- | :--- |
| `localStorage` | `islandid` | `x-default-island-id` | 選択中の島ID（アクセス解析の遷移元 `defaultID` 等） |
| `localStorage` | `owner_island_id` | `x-owner-island-id` | オーナーログイン成功時に記録する自島ID（`$checkID` 重複管理防止・`cmdId` 記録） |
| `localStorage` | `password` | （リクエストボディ） | ログイン・BBS 認証フォームのパスワード入力補助 |
| `localStorage` | `lbbs_name` | （リクエストボディ） | 観光者通信・海域/宇宙掲示板の発言者名入力補助 |
| `sessionStorage` | `maintenance_password` | `x-master-password` | メンテナンス中に管理人が観光・開発などの画面を使うための認証（管理画面で認証したタブだけ。解除すると消す） |

---

## 2. Node.js / Cloudflare Workers 共通コード規約

- `src/core/`、`src/server/api.ts`、`src/server/db/repository.ts` はローカル Node.js と Cloudflare Workers（`workerd`）の両方で共有されるため、`node:*` 固有 API を持ち込まないこと。
- Node.js 専用処理は `src/server/index.ts`、`src/server/app.ts`、`src/server/db/node-driver.ts` に閉じ込めること。
- 暗号・ハッシュ処理は Web Crypto API（`crypto.subtle` / `crypto.getRandomValues`）を使用すること。

---

## 3. 未実装・非対応とする Perl 版機能の方針

- **カスタム CSS・カスタム背景・マイホーム画像は実装しない**
  - オーナープロフィールおよび島画面における以下の機能・フィールドは、セキュリティおよび保守性の観点から **hakojs では非対応（実装しない方針）** とする。
    - 外部スタイルシート URL（`cssUrl`）およびインライン独自 CSS（`customCss`）
    - 島独自背景画像 URL（`customBg`）および背景画像表示切替（`useBgImage`）
    - マイホーム画像 URL（`myhomeImage`）
  - Perl 版 `profile.cgi` との差分監査でこれらに関する差異が検出された場合も、新規実装・拡張は行わない（既存の残存 UI・フィールドがある場合は削除・整理する方向で扱う）。

---

## 4. コミット前検証

変更をコミットする前に、`hakojs/` ディレクトリで以下がすべてパスすることを確認する。

```bash
pnpm test
pnpm typecheck
pnpm lint
```
