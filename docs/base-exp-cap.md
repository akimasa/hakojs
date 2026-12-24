# ミサイル基地・海底基地・宇宙基地の経験値上限方針

ミサイル発射数（基地レベル）が上限に達した後に余剰経験値が増え続けないよう、基地経験値の上限クリップ方針を変更しました。

## 変更方針

- 基地の経験値加算上限を **`Math.min(settings.maxExpPoint, レベルテーブル最終値)`** とする。
- これにより、`settings.maxExpPoint` を将来 `65535` などに拡張しても、**その基地のミサイル発射数（レベル）がテーブル上限に達した時点で経験値はこれ以上増えない**。
- すでに上限を超えている既存データがある場合は、加算処理で値を切り詰めず（`cell.value < cap` の場合のみ更新）維持する。
- 島の累積獲得経験値（`island.allex`）は従来通り別カウントのまま変更しない。

## 実装内容

### 1. 経験値上限ヘルパーの追加
- [src/core/lands.ts](../src/core/lands.ts): `getBaseExpCap(kind, baseLevelUp?, sBaseLevelUp?, warModeOrHako?)` を追加。
  - `Base` / `SpaceBase` は有効な `baseLevelUp`（戦争モード時は `WAR_BASE_LEVEL_UP`）の最終要素を参照。
  - `Sbase` 等は有効な `sBaseLevelUp`（戦争モード時は `WAR_SBASE_LEVEL_UP`）の最終要素を参照。
  - `Dokan` やテーブルが空の場合は `settings.maxExpPoint` を返す。
- [src/core/hex.ts](../src/core/hex.ts): `getBaseExpCap(kind, warModeOrHako?)` を公開し、`addBaseExp(island, bx, by, delta, warModeOrHako?)` で `getBaseExpCap` を上限として加算するように変更（`delta <= 0` および `cell.value >= cap` の場合は何もしない）。

### 2. 各経験値加算箇所の統一
- [src/core/turn/missile.ts](../src/core/turn/missile.ts): `addExp` / `addBaseExp` 呼び出しに `ctx.warMode ?? ctx.hako` を渡すように変更。
- [src/core/turn/commands.ts](../src/core/turn/commands.ts): `qhako` での `Base` 重ね建て時の上限を `getBaseExpCap(Island.lands.Base, ctx.warMode ?? ctx.hako)` に変更。
- [src/core/turn/submaps.ts](../src/core/turn/submaps.ts):
  - 海域怪獣撃破時の `addBaseExp` に `ctx.warMode ?? ctx.hako` を渡すように変更。
  - 宇宙怪獣撃破・宇宙ミサイル命中・`SpaceBase` 重ね建て時の上限を `getBaseExpCap(Island.lands.SpaceBase, ctx.warMode ?? ctx.hako)` に変更。

## 現行テーブルと上限値（変更なし）

| ルール / モード | `maxExpPoint` | `Base` / `SpaceBase` 最終閾値（最大Lv） | `Sbase` 最終閾値（最大Lv） |
| --- | :---: | :---: | :---: |
| `classic` | 200 | 200（Lv5） | 200（Lv3） |
| `qhako`（通常） | 250 | 250（Lv6） | 250（Lv4） |
| `qhako`（戦争モード） | 250 | 250（Lv9） | 250（Lv6） |

## 備考（将来の 65535 拡張に向けた検討メモ）

- DB スキーマ（`lands_json TEXT`）および JSON スナップショット上は 8bit（255）制限やビットパッキングはなく、`settings.maxExpPoint` を `65535` へ引き上げること自体は技術的に可能。
- `baseLevelUp` / `sBaseLevelUp` を延長した場合、`getBaseExpCap` が自動的に新しい最終閾値へ追従する。
- ただし [src/core/hex.ts](../src/core/hex.ts) の `computeIslandMetrics()` では `militaryPower` に `cell.value` をそのまま加算しているため、テーブルを大幅拡張する場合は軍事力スコア計算の見直しも推奨。
