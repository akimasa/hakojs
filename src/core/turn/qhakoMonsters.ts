import type Hakojima from "../Hakojima";
import {
  bigMonsterSpec,
  encodeBigMonsterValue,
  encodeMonsterValue,
  inBounds,
  isSeaKind,
  monsterSpec,
  stepHex,
} from "../hex";
import * as Island from "../Island";
import { addMonsterPrize, formatPrize, parsePrize } from "../prize";
import settings from "../settings";
import type { TurnContext } from "./context";

/**
 * 36種怪獣の5段階出現制御、特殊能力、国連保護成敗、デストラップ、究想いのら処理。
 */
export function processQhakoMonsters(
  ctx: TurnContext,
  hako: Hakojima,
  island: Island.Island,
  rpx: number[],
  rpy: number[],
): void {
  const lands = island.lands;
  const totalPoints = settings.islandSize * settings.islandSize;
  const underUnProtection =
    settings.unProtectionTurns > 0 &&
    island.turnsu + island.evil < settings.unProtectionTurns;

  // 1. 5段階怪獣出現（既存の disasters.ts とは別に高ランク帯や究想いのらを補完）
  if (island.pop >= 4000 && ctx.random(1000) < 5 && !underUnProtection) {
    const tier = Math.min(4, Math.floor(island.pop / 2000));
    const maxIdx = settings.monsterLevel[tier] ?? 35;
    const kind = Math.min(
      settings.monsterName.length - 1,
      ctx.random(maxIdx + 1),
    );
    const hp =
      (settings.monsterBHP[kind] ?? 2) +
      ctx.random(settings.monsterDHP[kind] ?? 2);
    for (let i = 0; i < totalPoints; i++) {
      const px = rpx[i];
      const py = rpy[i];
      if (lands[px][py].kind === Island.lands.Town) {
        lands[px][py] = {
          kind: Island.lands.Monster,
          value: encodeMonsterValue(kind, hp),
        };
        break;
      }
    }
  }

  // 2. 既存怪獣 & 究想いのらの特殊行動・国連保護・デストラップ
  for (let i = 0; i < totalPoints; i++) {
    const x = rpx[i];
    const y = rpy[i];
    const cell = lands[x][y];

    if (cell.kind === Island.lands.Monster) {
      const mSpec = monsterSpec(cell.value);
      const special = settings.monsterSpecial[mSpec.kind] ?? 0;

      // 国連保護中の自動成敗
      if (underUnProtection) {
        lands[x][y] = { kind: Island.lands.Waste, value: 0 };
        ctx.logEvent(
          {
            v: 1,
            kind: "qhako.event",
            eventKey: "unMonsterKill",
            island: island.name,
            point: [x, y],
          },
          island.id,
        );
        continue;
      }

      // 特殊能力による追加行動（分裂・汚染・埋立・資金/食料略奪）
      if (special === 5 && ctx.random(10) === 0) {
        const pt = stepHex(x, y, ctx.random(6) + 1);
        if (inBounds(pt.sx, pt.sy) && !isSeaKind(lands[pt.sx][pt.sy].kind)) {
          lands[pt.sx][pt.sy] = { kind: Island.lands.Osen, value: 0 };
        }
      } else if (special === 6 && ctx.random(10) === 0) {
        const pt = stepHex(x, y, ctx.random(6) + 1);
        if (
          inBounds(pt.sx, pt.sy) &&
          isSeaKind(lands[pt.sx][pt.sy].kind, true)
        ) {
          lands[pt.sx][pt.sy] = { kind: Island.lands.Waste, value: 0 };
        }
      } else if (special === 8 && ctx.random(10) === 0) {
        const pt = stepHex(x, y, ctx.random(6) + 1);
        if (
          inBounds(pt.sx, pt.sy) &&
          lands[pt.sx][pt.sy].kind === Island.lands.Plains
        ) {
          lands[pt.sx][pt.sy] = {
            kind: Island.lands.Monster,
            value: encodeMonsterValue(mSpec.kind, Math.max(1, mSpec.hp)),
          };
        }
      }

      // 隣接デストラップへの踏み込み判定
      const stepPt = stepHex(x, y, ctx.random(6) + 1);
      if (
        inBounds(stepPt.sx, stepPt.sy) &&
        lands[stepPt.sx][stepPt.sy].kind === Island.lands.Deathtrap
      ) {
        lands[x][y] = { kind: Island.lands.Waste, value: 0 };
        lands[stepPt.sx][stepPt.sy] = { kind: Island.lands.Waste, value: 0 };
        let parsed = parsePrize(island.prize);
        parsed = addMonsterPrize(parsed, mSpec.kind);
        island.prize = formatPrize(parsed);
        ctx.logEvent(
          {
            v: 1,
            kind: "qhako.event",
            eventKey: "deathtrapKill",
            island: island.name,
            point: [stepPt.sx, stepPt.sy],
          },
          island.id,
        );
      }
    } else if (cell.kind === Island.lands.KInora) {
      // 究想いのら: 制限時間減少、周囲踏み荒らし、0 到達で他島ジャンプ
      const bSpec = bigMonsterSpec(cell.value);
      if (bSpec.hp <= 0) {
        lands[x][y] = { kind: Island.lands.Waste, value: 0 };
        continue;
      }
      if (bSpec.limit <= 1 && hako.islands.length > 1) {
        const nextIsland =
          hako.islands[ctx.random(hako.islands.length)] ?? island;
        lands[x][y] = { kind: Island.lands.Waste, value: 0 };
        nextIsland.lands[x][y] = {
          kind: Island.lands.KInora,
          value: encodeBigMonsterValue(5, bSpec.hp, 0, 0),
        };
      } else {
        lands[x][y].value = encodeBigMonsterValue(
          Math.max(1, bSpec.limit - 1),
          bSpec.hp,
          bSpec.landKind,
          bSpec.pos,
        );
      }
    }
  }
}
