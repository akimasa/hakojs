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
import { encodeWeather, parseWeather } from "../weather";
import type { TurnContext } from "./context";

function canMonsterStep(kind: Island.lands, allowSea: boolean): boolean {
  if (kind === Island.lands.Monster || kind === Island.lands.KInora) {
    return false;
  }
  if (kind === Island.lands.Mountain || kind === Island.lands.Hugecity) {
    return false;
  }
  if (isSeaKind(kind)) {
    return allowSea;
  }
  return true;
}

function moveMonsterStep(
  ctx: TurnContext,
  island: Island.Island,
  x: number,
  y: number,
  mKind: number,
  mHp: number,
  allowSea: boolean,
): { nx: number; ny: number } | null {
  const lands = island.lands;
  for (let tries = 0; tries < 6; tries++) {
    const pt = stepHex(x, y, ctx.random(6) + 1);
    if (!inBounds(pt.sx, pt.sy)) continue;
    const dest = lands[pt.sx][pt.sy];
    if (dest.kind === Island.lands.Warp) {
      // 転移装置を踏んだ怪獣を相手島の転移先装置へ転送（Perl logWarpMons 準拠）
      const targetIsland = ctx.getIsland(dest.value);
      let warped = false;
      if (targetIsland) {
        const size = settings.islandSize;
        outer: for (let rx = 0; rx < size; rx++) {
          for (let ry = 0; ry < size; ry++) {
            if (targetIsland.lands[rx][ry].kind === Island.lands.WarpR) {
              for (let d = 1; d <= 6; d++) {
                const wp = stepHex(rx, ry, d);
                if (!inBounds(wp.sx, wp.sy)) continue;
                const wCell = targetIsland.lands[wp.sx][wp.sy];
                if (canMonsterStep(wCell.kind, allowSea)) {
                  targetIsland.lands[wp.sx][wp.sy] = {
                    kind: Island.lands.Monster,
                    value: encodeMonsterValue(mKind, mHp),
                  };
                  lands[x][y] = { kind: Island.lands.Waste, value: 0 };
                  ctx.logEvent(
                    {
                      v: 1,
                      kind: "qhako.event",
                      eventKey: "warpMonster",
                      island: island.name,
                      point: [pt.sx, pt.sy],
                    },
                    island.id,
                    targetIsland.id,
                  );
                  warped = true;
                  break outer;
                }
              }
            }
          }
        }
      }
      if (warped) {
        return null;
      }
      ctx.logEvent(
        {
          v: 1,
          kind: "qhako.event",
          eventKey: "warpMonsterMiss",
          island: island.name,
          point: [x, y],
        },
        island.id,
      );
      return { nx: x, ny: y };
    }
    if (dest.kind === Island.lands.Deathtrap) {
      lands[x][y] = { kind: Island.lands.Waste, value: 0 };
      lands[pt.sx][pt.sy] = { kind: Island.lands.Waste, value: 0 };
      let parsed = parsePrize(island.prize);
      parsed = addMonsterPrize(parsed, mKind);
      island.prize = formatPrize(parsed);
      ctx.logEvent(
        {
          v: 1,
          kind: "qhako.event",
          eventKey: "deathtrapKill",
          island: island.name,
          point: [pt.sx, pt.sy],
        },
        island.id,
      );
      return null;
    }
    if (!canMonsterStep(dest.kind, allowSea)) continue;
    lands[pt.sx][pt.sy] = {
      kind: Island.lands.Monster,
      value: encodeMonsterValue(mKind, mHp),
    };
    lands[x][y] = {
      kind:
        allowSea && isSeaKind(dest.kind)
          ? Island.lands.Sea
          : Island.lands.Waste,
      value: 0,
    };
    return { nx: pt.sx, ny: pt.sy };
  }
  return { nx: x, ny: y };
}

function selfDestructMonster(
  island: Island.Island,
  x: number,
  y: number,
): void {
  const lands = island.lands;
  lands[x][y] = { kind: Island.lands.Waste, value: 0 };
  for (let d = 1; d <= 6; d++) {
    const pt = stepHex(x, y, d);
    if (!inBounds(pt.sx, pt.sy)) continue;
    const target = lands[pt.sx][pt.sy];
    if (
      !isSeaKind(target.kind) &&
      target.kind !== Island.lands.Mountain &&
      target.kind !== Island.lands.Hugecity
    ) {
      lands[pt.sx][pt.sy] = { kind: Island.lands.Waste, value: 0 };
    }
  }
}

/**
 * 36種怪獣の5段階出現制御、Perl原本準拠の特殊能力(1..9)・個体固有行動、
 * 国連保護成敗、デストラップ、究想いのら(BF自然出現・周囲踏み荒らし・ジャンプ)処理。
 */
export function spawnKInoraMultiHex(
  island: Island.Island,
  cx: number,
  cy: number,
  limit: number,
  hp: number,
): void {
  const lands = island.lands;
  if (!inBounds(cx, cy)) return;
  const centerOrig = lands[cx][cy].kind;
  lands[cx][cy] = {
    kind: Island.lands.KInora,
    value: encodeBigMonsterValue(limit, hp, centerOrig, 0),
  };
  // 周囲最大3マスを究想いのらの体パーツ(part=1..3)として占有
  let part = 1;
  for (let d = 1; d <= 6 && part <= 3; d++) {
    const pt = stepHex(cx, cy, d);
    if (!inBounds(pt.sx, pt.sy)) continue;
    const cell = lands[pt.sx][pt.sy];
    if (
      !isSeaKind(cell.kind) &&
      cell.kind !== Island.lands.Mountain &&
      cell.kind !== Island.lands.Hugecity
    ) {
      lands[pt.sx][pt.sy] = {
        kind: Island.lands.KInora,
        value: encodeBigMonsterValue(limit, hp, cell.kind, part),
      };
      part++;
    }
  }
}

export function clearKInoraMultiHex(island: Island.Island): void {
  const size = settings.islandSize;
  for (let x = 0; x < size; x++) {
    for (let y = 0; y < size; y++) {
      if (island.lands[x][y].kind === Island.lands.KInora) {
        island.lands[x][y] = { kind: Island.lands.Waste, value: 0 };
      }
    }
  }
}

export function processQhakoMonsters(
  ctx: TurnContext,
  hako: Hakojima,
  island: Island.Island,
  rpx: number[],
  rpy: number[],
): void {
  const lands = island.lands;
  const totalPoints = settings.islandSize * settings.islandSize;
  // アシュラ(kind=19)の特殊能力を毎ターン 2..8 でランダム化（Perl hako-turn.cgi L44 準拠）
  if (settings.monsterSpecial.length > 19) {
    settings.monsterSpecial[19] = ctx.random(7) + 2;
  }
  const underUnProtection =
    settings.unProtectionTurns > 0 &&
    island.turnsu + island.evil < settings.unProtectionTurns;

  // 動物園による怪獣出現抑制
  let zooCount = 0;
  let hasKInora = false;
  for (let x = 0; x < settings.islandSize; x++) {
    for (let y = 0; y < settings.islandSize; y++) {
      const k = lands[x][y].kind;
      if (k === Island.lands.Zoo) zooCount++;
      if (k === Island.lands.KInora) hasKInora = true;
    }
  }

  // 1. 5段階怪獣出現（動物園1つにつき確率軽減）
  const spawnThreshold = Math.max(1, 5 - zooCount);
  if (
    island.pop >= 4000 &&
    ctx.random(1000) <
      (Math.floor(ctx.turn / 100) % 2 === 0
        ? Math.floor(spawnThreshold / 2)
        : spawnThreshold) &&
    !underUnProtection
  ) {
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

  // 1b. 250T以降の究想いのら自然出現（BF優先）
  if (
    !hasKInora &&
    !underUnProtection &&
    ctx.turn >= 250 &&
    (island.isBattleField || island.pop >= 8000) &&
    ctx.random(200) === 0
  ) {
    for (let i = 0; i < totalPoints; i++) {
      const px = rpx[i];
      const py = rpy[i];
      const cell = lands[px][py];
      if (!isSeaKind(cell.kind) && cell.kind !== Island.lands.Mountain) {
        spawnKInoraMultiHex(island, px, py, 5, 20);
        break;
      }
    }
  }

  // 2. 既存怪獣 & 究想いのらの処理（先移動 special 6/7 を優先処理）
  const processed = new Set<string>();
  const runMonsterCell = (
    x: number,
    y: number,
    priorityOnly: boolean,
  ): void => {
    if (processed.has(`${x},${y}`)) return;
    const cell = lands[x][y];
    if (cell.kind !== Island.lands.Monster) return;

    const mSpec = monsterSpec(cell.value);
    const special = settings.monsterSpecial[mSpec.kind] ?? 0;
    const isPriority = special === 6 || special === 7;
    if (priorityOnly !== isPriority) return;

    processed.add(`${x},${y}`);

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
      return;
    }

    let curX = x;
    let curY = y;
    let curHp = mSpec.hp;

    // 特殊能力 9: 回復いのら（毎ターン HP +1、最大 BHP+DHP）
    if (special === 9) {
      const maxHp =
        (settings.monsterBHP[mSpec.kind] ?? 2) +
        (settings.monsterDHP[mSpec.kind] ?? 2);
      if (curHp < maxHp) {
        curHp++;
        lands[curX][curY].value = encodeMonsterValue(mSpec.kind, curHp);
      }
    }

    // 個体固有能力（Perl qhako 5.54 怪獣ID準拠）
    if (mSpec.kind === 15 || mSpec.kind === 17) {
      // ジバクレイ(15) / タイムボカン(17): 一定確率または瀕死で周囲を巻き込み自爆
      if (curHp <= 1 || ctx.random(12) === 0) {
        selfDestructMonster(island, curX, curY);
        return;
      }
    } else if (mSpec.kind === 16 && ctx.random(3) === 0) {
      // 埋め立ていのら(16): 隣接する海を埋め立てて荒地化
      const pt = stepHex(curX, curY, ctx.random(6) + 1);
      if (inBounds(pt.sx, pt.sy) && isSeaKind(lands[pt.sx][pt.sy].kind, true)) {
        lands[pt.sx][pt.sy] = { kind: Island.lands.Waste, value: 0 };
      }
    } else if (mSpec.kind === 23) {
      // カネゴン(23): 資金略奪
      island.money = Math.max(0, island.money - Math.min(island.money, 200));
    } else if (mSpec.kind === 24) {
      // リッチいのら(24): 食料略奪
      island.food = Math.max(0, island.food - Math.min(island.food, 200));
    } else if (mSpec.kind === 27 && ctx.random(8) === 0) {
      // 分裂いのら(27): 隣接する平地・荒地へ分裂
      const pt = stepHex(curX, curY, ctx.random(6) + 1);
      if (
        inBounds(pt.sx, pt.sy) &&
        (lands[pt.sx][pt.sy].kind === Island.lands.Plains ||
          lands[pt.sx][pt.sy].kind === Island.lands.Waste)
      ) {
        lands[pt.sx][pt.sy] = {
          kind: Island.lands.Monster,
          value: encodeMonsterValue(mSpec.kind, Math.max(1, curHp)),
        };
        processed.add(`${pt.sx},${pt.sy}`);
      }
    } else if (mSpec.kind === 28) {
      // てるてるいのら(28): 天候を晴れ方向へ
      const w = parseWeather(island.weather);
      island.weather = encodeWeather(
        Math.max(0, w.dayAfter - 1),
        Math.max(0, w.tomorrow - 1),
        Math.max(0, w.today - 1),
        Math.max(0, w.whp - 1),
      );
    } else if (mSpec.kind === 29) {
      // 逆さてるてる(29): 天候を悪天候方向へ
      const w = parseWeather(island.weather);
      island.weather = encodeWeather(
        Math.min(5, w.dayAfter + 1),
        Math.min(5, w.tomorrow + 1),
        Math.min(5, w.today + 1),
        Math.min(9, w.whp + 1),
      );
    }

    // 移動処理: special 5=海底移動可、special 1=速い(1回追加)、special 2=超速い(2回追加)
    const allowSea = special === 5;
    const extraSteps =
      special === 2 ? 2 : special === 1 || allowSea || isPriority ? 1 : 0;
    for (let step = 0; step < extraSteps; step++) {
      const moved = moveMonsterStep(
        ctx,
        island,
        curX,
        curY,
        mSpec.kind,
        curHp,
        allowSea,
      );
      if (!moved) return; // デストラップ等で消滅
      curX = moved.nx;
      curY = moved.ny;
      processed.add(`${curX},${curY}`);
    }

    // 隣接デストラップへの踏み込み判定（追加移動しなかった通常怪獣向け）
    if (extraSteps === 0) {
      const stepPt = stepHex(curX, curY, ctx.random(6) + 1);
      if (
        inBounds(stepPt.sx, stepPt.sy) &&
        lands[stepPt.sx][stepPt.sy].kind === Island.lands.Deathtrap
      ) {
        lands[curX][curY] = { kind: Island.lands.Waste, value: 0 };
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
    }
  };

  // パス1: 先移動怪獣 (special 6/7)
  for (let i = 0; i < totalPoints; i++) {
    runMonsterCell(rpx[i], rpy[i], true);
  }
  // パス2: 通常怪獣および究想いのら
  let kinoraTicked = false;
  for (let i = 0; i < totalPoints; i++) {
    const x = rpx[i];
    const y = rpy[i];
    const cell = lands[x][y];
    if (cell.kind === Island.lands.Monster) {
      runMonsterCell(x, y, false);
    } else if (cell.kind === Island.lands.KInora) {
      if (kinoraTicked) continue;
      const bSpec = bigMonsterSpec(cell.value);
      if (bSpec.hp <= 0) {
        clearKInoraMultiHex(island);
        kinoraTicked = true;
        continue;
      }
      kinoraTicked = true;
      // 周囲1〜2マスを踏み荒らす
      for (let t = 0; t < 2; t++) {
        const pt = stepHex(x, y, ctx.random(6) + 1);
        if (!inBounds(pt.sx, pt.sy)) continue;
        const adj = lands[pt.sx][pt.sy];
        if (
          !isSeaKind(adj.kind) &&
          adj.kind !== Island.lands.Mountain &&
          adj.kind !== Island.lands.Hugecity &&
          adj.kind !== Island.lands.KInora
        ) {
          lands[pt.sx][pt.sy] = { kind: Island.lands.Waste, value: 0 };
        }
      }

      if (bSpec.limit <= 1 && hako.islands.length > 1) {
        const others = hako.islands.filter((isl) => isl.id !== island.id);
        const nextIsland =
          others[ctx.random(others.length)] ?? hako.islands[0] ?? island;
        clearKInoraMultiHex(island);
        spawnKInoraMultiHex(nextIsland, x, y, 5, bSpec.hp);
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
