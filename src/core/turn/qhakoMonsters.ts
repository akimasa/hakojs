import { recordMonsterKill } from "../community";
import { isUnderUnProtection } from "../gameMode";
import type Hakojima from "../Hakojima";
import {
  bigMonsterSpec,
  countAround,
  encodeBigMonsterValue,
  encodeMonsterValue,
  inBounds,
  isRestoredCell,
  isSeaKind,
  landFailFields,
  monsterSpec,
  replaceLandPreservingNation,
  SEA_CHECK_TABLE,
  stepHex,
  wideDamage,
} from "../hex";
import * as Island from "../Island";
import { expToLevel } from "../lands";
import { addMonsterPrize, formatPrize, parsePrize } from "../prize";
import settings from "../settings";
import type { TurnContext } from "./context";
import { getTurnStart } from "./turnStart";

// Perl init-game.cgi:333-337 @HmonsterL1..L5（人口 1000/2500/4000/6000/8000）
export const MONSTER_L1: readonly number[] = [1, 2];
export const MONSTER_L2: readonly number[] = [1, 2, 3, 4, 5];
export const MONSTER_L3: readonly number[] = [1, 2, 3, 4, 5, 6, 7];
export const MONSTER_L4: readonly number[] = [
  1, 3, 4, 5, 6, 7, 8, 9, 10, 24, 26,
];
export const MONSTER_L5: readonly number[] = [
  3, 4, 5, 6, 7, 8, 9, 10, 19, 24, 26, 27,
];

// Perl init-game.cgi:346 @HmonsterDestroy (0=Sea, 1=Waste, 15=Osen)
export const MONSTER_DESTROY: readonly Island.lands[] = [
  Island.lands.Waste, // 0
  Island.lands.Waste, // 1
  Island.lands.Waste, // 2
  Island.lands.Waste, // 3
  Island.lands.Waste, // 4
  Island.lands.Waste, // 5
  Island.lands.Waste, // 6
  Island.lands.Waste, // 7
  Island.lands.Waste, // 8
  Island.lands.Sea, // 9 シーいのら
  Island.lands.Osen, // 10 デビルいのら
  Island.lands.Waste, // 11
  Island.lands.Waste, // 12
  Island.lands.Waste, // 13
  Island.lands.Waste, // 14
  Island.lands.Waste, // 15
  Island.lands.Waste, // 16 埋め立ていのら
  Island.lands.Waste, // 17
  Island.lands.Waste, // 18
  Island.lands.Waste, // 19
  Island.lands.Waste, // 20
  Island.lands.Sea, // 21 シーゴースト
  Island.lands.Waste, // 22
  Island.lands.Waste, // 23
  Island.lands.Waste, // 24
  Island.lands.Sea, // 25 海底メカいのら
  Island.lands.Waste, // 26
  Island.lands.Waste, // 27
  Island.lands.Waste, // 28
  Island.lands.Waste, // 29
  Island.lands.Waste, // 30
  Island.lands.Waste, // 31
  Island.lands.Sea, // 32
  Island.lands.Sea, // 33
  Island.lands.Sea, // 34
  Island.lands.Sea, // 35
];

type QhakoIslandExt = Island.Island & {
  manipulate?: number;
  meteo?: number;
  lastKInoraDamageId?: number;
  priorityMonstersMovedTurn?: number;
};

function rollMonsterHp(kind: number, random: (n: number) => number): number {
  const bhp = settings.monsterBHP[kind] ?? 2;
  const dhp = settings.monsterDHP[kind] ?? 0;
  return bhp + (dhp > 0 ? random(dhp) : 0);
}

/**
 * スペースいのら(20)による隕石確率加算値 (Meteo += 40) を取得
 */
export function getSpaceInoraMeteoBonus(island: Island.Island): number {
  return (island as QhakoIslandExt).meteo ?? 0;
}

/**
 * Perl init-game.cgi:305-337 / hako-turn.cgi:6022-6037 準拠の5段階怪獣ホワイトリスト抽選
 */
export function selectWildMonsterKind(
  pop: number,
  random: (n: number) => number,
): number {
  let pool: readonly number[];
  if (pop >= 8000) {
    pool = MONSTER_L5;
  } else if (pop >= 6000) {
    pool = MONSTER_L4;
  } else if (pop >= 4000) {
    pool = MONSTER_L3;
  } else if (pop >= 2500) {
    pool = MONSTER_L2;
  } else {
    pool = MONSTER_L1;
  }
  return pool[random(pool.length)] ?? pool[0];
}

/**
 * Perl hako-turn.cgi:6092-6106 準拠のミサイル過多 (MissileK >= 30) 特殊怪獣6種抽選
 */
export function selectMissileOverloadMonsterKind(r: number): number | null {
  if (r <= 9969) return null;
  if (r > 9994) return 17; // タイムボカン
  if (r > 9989) return 18; // 反撃いのら
  if (r > 9984) return 20; // スペースいのら
  if (r > 9979) return 21; // シーゴースト
  if (r > 9974) return 30; // 回復いのら
  return 23; // カネゴン
}

/**
 * 島の総ミサイル発射能力 (MissileK) を算出（Perl hako-turn.cgi:9693 準拠）
 */
export function computeMissileK(
  island: Island.Island,
  warModeOrHako?: boolean | Hakojima,
): number {
  let total = 0;
  const size = settings.islandSize;
  for (let x = 0; x < size; x++) {
    for (let y = 0; y < size; y++) {
      const cell = island.lands[x][y];
      if (
        !isRestoredCell(island, x, y) &&
        (cell.kind === Island.lands.Base ||
          cell.kind === Island.lands.Sbase ||
          (cell.kind === Island.lands.Defence && cell.value === 3))
      ) {
        total += expToLevel(
          cell.kind,
          cell.value,
          settings.baseLevelUp,
          settings.sBaseLevelUp,
          warModeOrHako,
        );
      }
    }
  }
  for (const slot of island.underground) {
    // 地上出口に土管 (Dokan) がある地下スロットのみ発射能力を合算 (Perl hako-turn.cgi:9690-9693)
    if (
      slot.x < 0 ||
      slot.x >= size ||
      slot.y < 0 ||
      slot.y >= size ||
      island.lands[slot.x]?.[slot.y]?.kind !== Island.lands.Dokan
    ) {
      continue;
    }
    for (const row of slot.grid) {
      for (const uCell of row) {
        if (uCell.kind === 7) {
          total += expToLevel(
            Island.lands.Base,
            uCell.value,
            settings.baseLevelUp,
            settings.sBaseLevelUp,
            warModeOrHako,
          );
        }
      }
    }
  }
  return total;
}

function encodeKInoraLandCode(cell: Island.Land): 0 | 1 | 2 {
  const seaFlag = SEA_CHECK_TABLE[cell.kind] ?? 0;
  if (seaFlag > 0) {
    if (cell.kind === Island.lands.Sea && cell.value > 0) {
      return 1; // 浅瀬
    }
    return 0; // 海
  }
  return 2; // 陸
}

function restoreKInoraCell(prev: Island.Land, ld: number): Island.Land {
  if (ld === 0) {
    return replaceLandPreservingNation(prev, Island.lands.Sea, 0);
  }
  if (ld === 1) {
    return replaceLandPreservingNation(prev, Island.lands.Sea, 1);
  }
  return replaceLandPreservingNation(prev, Island.lands.Waste, 0);
}

function canMonsterStep(
  kind: Island.lands,
  lv: number,
  mKind: number,
): boolean {
  // Perl hako-turn.cgi:10223-10228: SS防衛施設、山、究想いのら、マイホーム、無人島(Ocean)、富士山、記念碑、海底記念碑、怪獣は不可（超巨大都市は移動可能）
  if (
    (kind === Island.lands.Defence && lv === 3) ||
    kind === Island.lands.Mountain ||
    kind === Island.lands.KInora ||
    kind === Island.lands.Myhome ||
    kind === Island.lands.OceanIsland ||
    kind === Island.lands.Fuji ||
    kind === Island.lands.Monument ||
    kind === Island.lands.SMonument ||
    kind === Island.lands.Monster
  ) {
    return false;
  }
  // シーいのら(9), シーゴースト(21) は海陸両用
  if (mKind === 9 || mKind === 21) {
    return true;
  }
  const seaChk = SEA_CHECK_TABLE[kind] ?? 0;
  // 埋め立ていのら(16) は海系または転移装置のみ
  if (mKind === 16) {
    return seaChk === 1 || kind === Island.lands.Warp;
  }
  // 通常怪獣は陸地のみ (seaChk === 0)
  return seaChk === 0;
}

function canMonsterWarpLand(kind: Island.lands): boolean {
  // Perl hako-turn.cgi:10856-10862: 海系、山、記念碑、富士山、マイホーム、究想いのら、怪獣以外
  return (
    (SEA_CHECK_TABLE[kind] ?? 0) === 0 &&
    kind !== Island.lands.Mountain &&
    kind !== Island.lands.Monument &&
    kind !== Island.lands.Fuji &&
    kind !== Island.lands.Myhome &&
    kind !== Island.lands.KInora &&
    kind !== Island.lands.Monster
  );
}

function warpMonsterToTarget(
  ctx: TurnContext,
  island: Island.Island,
  destVal: number,
  mKind: number,
  mHp: number,
  rpx: number[],
  rpy: number[],
): "warped" | "aborted" | "no_space" {
  const targetIsland = ctx.getIsland(destVal);
  if (!targetIsland) return "aborted";
  // Perl hako-turn.cgi:10819: 相手島が途上国・国連保護（evil == 0 含む）のため中止
  if (isUnderUnProtection(targetIsland)) return "aborted";

  const size = settings.islandSize;
  const totalPoints = size * size;
  let wx = -1;
  let wy = -1;
  let foundDevice = false;

  // Perl hako-turn.cgi:10825-10871: ランダム順 (rpx/rpy) で Warp / WarpR を探索
  for (let count = 0; count < totalPoints; count++) {
    const rx = rpx[count];
    const ry = rpy[count];
    const dev = targetIsland.lands[rx][ry];
    if (dev.kind === Island.lands.Warp || dev.kind === Island.lands.WarpR) {
      foundDevice = true;
      // 転移先装置 (WarpR) は value から開始、通常 Warp は 1 から開始 (i = j..6)
      const startDir =
        dev.kind === Island.lands.WarpR ? Math.max(1, dev.value) : 1;
      for (let i = startDir; i <= 6; i++) {
        const wp = stepHex(rx, ry, i);
        if (!inBounds(wp.sx, wp.sy)) continue;
        const wCell = targetIsland.lands[wp.sx][wp.sy];
        if (canMonsterWarpLand(wCell.kind)) {
          wx = wp.sx;
          wy = wp.sy;
          break;
        }
      }
      // Perl hako-turn.cgi:10844-10845, 10869: 最初の装置周囲に適合マスが無ければ即転送失敗
      if (wx < 0) {
        return "no_space";
      }
      break;
    }
  }

  // Perl hako-turn.cgi:10872-10876: 相手島に転移装置が1つも無い場合はランダム座標へ強制ワープ
  if (!foundDevice) {
    wx = ctx.random(size);
    wy = ctx.random(size);
  }

  targetIsland.lands[wx][wy] = replaceLandPreservingNation(
    targetIsland.lands[wx][wy],
    Island.lands.Monster,
    encodeMonsterValue(mKind, mHp),
  );
  ctx.logEvent(
    {
      v: 1,
      kind: "qhako.event",
      eventKey: "warpMonster",
      island: island.name,
      target: targetIsland.name,
      point: [wx, wy],
      amount: mKind,
    },
    island.id,
    targetIsland.id,
  );
  return "warped";
}

function moveMonsterStep(
  ctx: TurnContext,
  island: Island.Island,
  x: number,
  y: number,
  mKind: number,
  mHp: number,
  manipulateDir: number,
  monsterMove: number[][],
  rpx: number[],
  rpy: number[],
): { nx: number; ny: number; hp: number; kind: number } | null {
  const lands = island.lands;
  let sx = x;
  let sy = y;
  let found = false;

  // Perl hako-turn.cgi:10211-10240: 3回試行（manipulate 時は方向固定）
  for (let tries = 0; tries < 3; tries++) {
    const dir =
      manipulateDir >= 1 && manipulateDir <= 6
        ? manipulateDir
        : ctx.random(6) + 1;
    const pt = stepHex(x, y, dir);
    if (!inBounds(pt.sx, pt.sy)) continue;
    const dest = lands[pt.sx][pt.sy];
    if (canMonsterStep(dest.kind, dest.value, mKind)) {
      sx = pt.sx;
      sy = pt.sy;
      found = true;
      break;
    }
  }
  if (!found) {
    return { nx: x, ny: y, hp: mHp, kind: mKind };
  }

  const destKind = lands[sx][sy].kind;
  const destLv = lands[sx][sy].value;
  const destLand = landFailFields(
    lands[sx][sy],
    (oid) => ctx.getIsland(oid)?.name,
  );
  let curKind = mKind;
  let curHp = mHp;

  // 移動先へ配置
  lands[sx][sy] = replaceLandPreservingNation(
    lands[sx][sy],
    Island.lands.Monster,
    encodeMonsterValue(curKind, curHp),
  );

  // もと居た位置の変更（Perl hako-turn.cgi:10268-10301）
  const destroyKind = MONSTER_DESTROY[curKind] ?? Island.lands.Waste;
  let vanishedBySplit = false;
  if (curKind === 10) {
    // デビルいのら: 汚染土壌を残す
    lands[x][y] = replaceLandPreservingNation(
      lands[x][y],
      Island.lands.Osen,
      curHp,
      {},
    );
  } else if (curKind === 27) {
    // 分裂いのら: 50%でHP半減分裂、HP1なら両方消滅（Perl hako-turn.cgi:10272-10294: 消滅時も後続の踏破判定へ進む）
    if (ctx.random(2) === 0) {
      const nhp = Math.floor(curHp / 2);
      if (nhp > 0) {
        ctx.logEvent(
          {
            v: 1,
            kind: "qhako.event",
            eventKey: "monsterSplit",
            monsterKind: curKind,
            island: island.name,
            point: [x, y],
          },
          island.id,
        );
        lands[x][y] = replaceLandPreservingNation(
          lands[x][y],
          Island.lands.Monster,
          encodeMonsterValue(27, nhp),
          {},
        );
        curHp = curHp - nhp;
        lands[sx][sy].value = encodeMonsterValue(27, curHp);
        monsterMove[x][y] = 2;
      } else {
        lands[sx][sy] = replaceLandPreservingNation(
          lands[sx][sy],
          destroyKind,
          0,
        );
        lands[x][y] = replaceLandPreservingNation(
          lands[x][y],
          destroyKind,
          0,
          {},
        );
        vanishedBySplit = true;
      }
    } else {
      lands[x][y] = replaceLandPreservingNation(
        lands[x][y],
        destroyKind,
        0,
        {},
      );
    }
  } else {
    lands[x][y] = replaceLandPreservingNation(lands[x][y], destroyKind, 0, {});
  }

  // スペースいのら(20): 隕石発生率増加（Perl hako-turn.cgi:10337-10341 で Meteo += 20 が2回実行されるため計 +40）
  if (curKind === 20) {
    const ext = island as QhakoIslandExt;
    ext.meteo = (ext.meteo ?? 0) + 40;
  }

  // 防衛施設踏破広域自爆（Perl hako-turn.cgi:10343-10347）
  if (
    (destKind === Island.lands.Defence ||
      (destKind === Island.lands.Oil && destLv === 5)) &&
    settings.dBaseAuto === 1
  ) {
    ctx.logEvent(
      {
        v: 1,
        kind: "growth.monsterDbaseTrigger",
        island: island.name,
        point: [sx, sy],
        ...destLand,
        monsterKind: curKind,
      },
      island.id,
    );
    wideDamage({
      id: island.id,
      name: island.name,
      lands,
      x: sx,
      y: sy,
      logEvent: (event, targetId) => ctx.logEvent(event, targetId),
      getIslandName: (oid) => ctx.getIsland(oid)?.name,
    });
    return null;
  }

  // デストラップ Lv別耐性（Perl hako-turn.cgi:10348-10388: 討伐賞なし）
  if (
    destKind === Island.lands.Deathtrap ||
    (destKind === Island.lands.Oil && destLv === 6)
  ) {
    if (destKind === Island.lands.Oil) {
      lands[sx][sy] = replaceLandPreservingNation(
        lands[sx][sy],
        Island.lands.Sea,
        0,
      );
      ctx.logEvent(
        {
          v: 1,
          kind: "qhako.event",
          eventKey: "deathtrapKill",
          monsterKind: curKind,
          ...destLand,
          island: island.name,
          point: [sx, sy],
        },
        island.id,
      );
      return null;
    }
    if (destLv >= 3) {
      lands[sx][sy] = replaceLandPreservingNation(
        lands[sx][sy],
        Island.lands.Waste,
        1,
      );
      ctx.logEvent(
        {
          v: 1,
          kind: "qhako.event",
          eventKey: "deathtrapKill",
          monsterKind: curKind,
          ...destLand,
          island: island.name,
          point: [sx, sy],
        },
        island.id,
      );
      return null;
    }
    if (destLv === 2) {
      if (curKind === 18) {
        // 反撃いのらはLv2デストラップ無効 (Perl L10361-10363)
        ctx.logEvent(
          {
            v: 1,
            kind: "qhako.event",
            eventKey: "deathtrapResist",
            monsterKind: curKind,
            ...destLand,
            island: island.name,
            point: [sx, sy],
          },
          island.id,
        );
      } else if (curHp > 3) {
        ctx.logEvent(
          {
            v: 1,
            kind: "qhako.event",
            eventKey: "deathtrapDamage",
            monsterKind: curKind,
            ...destLand,
            island: island.name,
            point: [sx, sy],
          },
          island.id,
        );
        curHp -= 3;
        lands[sx][sy].value = encodeMonsterValue(curKind, curHp);
      } else {
        lands[sx][sy] = replaceLandPreservingNation(
          lands[sx][sy],
          Island.lands.Waste,
          1,
        );
        ctx.logEvent(
          {
            v: 1,
            kind: "qhako.event",
            eventKey: "deathtrapKill",
            monsterKind: curKind,
            ...destLand,
            island: island.name,
            point: [sx, sy],
          },
          island.id,
        );
        return null;
      }
    } else {
      // Lv1 (destLv <= 1)
      if (
        curKind === 17 ||
        curKind === 18 ||
        curKind === 19 ||
        curKind === 20
      ) {
        // ミサイル過多怪獣はLv1デストラップ無効 (Perl L10373-10375)
        ctx.logEvent(
          {
            v: 1,
            kind: "qhako.event",
            eventKey: "deathtrapResist",
            monsterKind: curKind,
            ...destLand,
            island: island.name,
            point: [sx, sy],
          },
          island.id,
        );
      } else if (curHp > 3) {
        ctx.logEvent(
          {
            v: 1,
            kind: "qhako.event",
            eventKey: "deathtrapDamage",
            monsterKind: curKind,
            ...destLand,
            island: island.name,
            point: [sx, sy],
          },
          island.id,
        );
        curHp -= 2;
        lands[sx][sy].value = encodeMonsterValue(curKind, curHp);
      } else if (curHp > 1) {
        ctx.logEvent(
          {
            v: 1,
            kind: "qhako.event",
            eventKey: "deathtrapDamage",
            monsterKind: curKind,
            ...destLand,
            island: island.name,
            point: [sx, sy],
          },
          island.id,
        );
        curHp -= 1;
        lands[sx][sy].value = encodeMonsterValue(curKind, curHp);
      } else {
        lands[sx][sy] = replaceLandPreservingNation(
          lands[sx][sy],
          Island.lands.Waste,
          1,
        );
        ctx.logEvent(
          {
            v: 1,
            kind: "qhako.event",
            eventKey: "deathtrapKill",
            monsterKind: curKind,
            ...destLand,
            island: island.name,
            point: [sx, sy],
          },
          island.id,
        );
        return null;
      }
    }
  } else if (destKind === Island.lands.Warp) {
    // 転移装置（Perl hako-turn.cgi:10389-10396: 成否に関わらず先に logWarpMons を出力）
    ctx.logEvent(
      {
        v: 1,
        kind: "qhako.event",
        eventKey: "warpMonsterEnter",
        island: island.name,
        point: [sx, sy],
        amount: curKind,
      },
      island.id,
    );
    if (vanishedBySplit) {
      lands[sx][sy] = replaceLandPreservingNation(
        lands[sx][sy],
        Island.lands.Warp,
        destLv,
      );
      return null;
    }
    const warpResult = warpMonsterToTarget(
      ctx,
      island,
      destLv,
      curKind,
      curHp,
      rpx,
      rpy,
    );
    if (warpResult !== "no_space") {
      lands[sx][sy] = replaceLandPreservingNation(
        lands[sx][sy],
        Island.lands.Warp,
        destLv,
      );
      return null;
    }
    ctx.logEvent(
      {
        v: 1,
        kind: "qhako.event",
        eventKey: "warpMonsterMiss",
        monsterKind: curKind,
        island: island.name,
        point: [sx, sy],
      },
      island.id,
    );
    return { nx: sx, ny: sy, hp: curHp, kind: curKind };
  } else if (curKind === 17 && ctx.random(5) === 0) {
    // タイムボカン(17): 1/5 で広域自爆 (Perl L10397-10399)
    ctx.logEvent(
      {
        v: 1,
        kind: "qhako.event",
        eventKey: "monsterSelfDestruct",
        monsterKind: curKind,
        ...destLand,
        island: island.name,
        point: [sx, sy],
      },
      island.id,
    );
    wideDamage({
      id: island.id,
      name: island.name,
      lands,
      x: sx,
      y: sy,
      logEvent: (event, targetId) => ctx.logEvent(event, targetId),
      getIslandName: (oid) => ctx.getIsland(oid)?.name,
    });
    return null;
  } else if (curKind === 23) {
    // カネゴン(23): 1/25 で広域自爆、通常は資金+1000の益獣 (Perl L10400-10408)
    if (ctx.random(25) === 0) {
      ctx.logEvent(
        {
          v: 1,
          kind: "qhako.event",
          eventKey: "monsterSelfDestruct",
          monsterKind: curKind,
          ...destLand,
          island: island.name,
          point: [sx, sy],
        },
        island.id,
      );
      wideDamage({
        id: island.id,
        name: island.name,
        lands,
        x: sx,
        y: sy,
        logEvent: (event, targetId) => ctx.logEvent(event, targetId),
        getIslandName: (oid) => ctx.getIsland(oid)?.name,
      });
      return null;
    }
    island.money += 1000;
    ctx.logEvent(
      {
        v: 1,
        kind: "qhako.event",
        eventKey: "monsterMoneyDrop",
        monsterKind: curKind,
        ...destLand,
        island: island.name,
        point: [sx, sy],
        amount: 1000,
      },
      island.id,
    );
  } else if (curKind === 24) {
    // リッチいのら(24): HP<=1で1/4自然消滅・3/4資金+2000、HP>1で資金+500＆1/4でHP-1 (Perl L10409-10430)
    if (curHp <= 1) {
      if (ctx.random(4) === 0) {
        ctx.logEvent(
          {
            v: 1,
            kind: "growth.monsterTrample",
            island: island.name,
            point: [sx, sy],
            ...destLand,
            monsterKind: curKind,
          },
          island.id,
        );
        ctx.logEvent(
          {
            v: 1,
            kind: "qhako.event",
            eventKey: "monsterVanish",
            monsterKind: curKind,
            island: island.name,
            point: [sx, sy],
          },
          island.id,
        );
        lands[sx][sy] = replaceLandPreservingNation(
          lands[sx][sy],
          Island.lands.Waste,
          0,
        );
        return null;
      }
      island.money += 2000;
      ctx.logEvent(
        {
          v: 1,
          kind: "qhako.event",
          eventKey: "monsterMoneyDrop",
          monsterKind: curKind,
          ...destLand,
          island: island.name,
          point: [sx, sy],
          amount: 2000,
        },
        island.id,
      );
    } else {
      island.money += 500;
      ctx.logEvent(
        {
          v: 1,
          kind: "qhako.event",
          eventKey: "monsterMoneyDrop",
          monsterKind: curKind,
          ...destLand,
          island: island.name,
          point: [sx, sy],
          amount: 500,
        },
        island.id,
      );
      if (ctx.random(4) === 0) {
        curHp -= 1;
        lands[sx][sy].value = encodeMonsterValue(curKind, curHp);
        ctx.logEvent(
          {
            v: 1,
            kind: "qhako.event",
            eventKey: "monsterWeaken",
            monsterKind: curKind,
            island: island.name,
            point: [sx, sy],
          },
          island.id,
        );
      }
    }
  } else if (curKind === 22) {
    // グラテネスいのら(22): 移動ログ＋食料5%消費（最低1000） (Perl L10431-10437)
    const eatFood = Math.max(1000, Math.floor(island.food * 0.05));
    ctx.logEvent(
      {
        v: 1,
        kind: "growth.monsterTrample",
        island: island.name,
        point: [sx, sy],
        ...destLand,
        monsterKind: curKind,
      },
      island.id,
    );
    ctx.logEvent(
      {
        v: 1,
        kind: "qhako.event",
        eventKey: "monsterEatFood",
        monsterKind: curKind,
        ...destLand,
        island: island.name,
        point: [sx, sy],
        amount: eatFood,
      },
      island.id,
    );
    // Perl hako-turn.cgi:10435-10437 準拠で0クランプなし
    island.food -= eatFood;
  } else if (curKind === 26) {
    // 迷彩いのら(26): 座標秘匿移動ログ (?, ?) (Perl L10438-10441)
    ctx.logEvent(
      {
        v: 1,
        kind: "qhako.event",
        eventKey: "monsterMoveHidden",
        monsterKind: curKind,
        ...destLand,
        island: island.name,
        point: "hidden",
      },
      island.id,
    );
  } else {
    // 通常怪獣の踏破移動ログ (Perl L10442-10445)
    ctx.logEvent(
      {
        v: 1,
        kind: "growth.monsterTrample",
        island: island.name,
        point: [sx, sy],
        ...destLand,
        monsterKind: curKind,
      },
      island.id,
    );
  }

  if (vanishedBySplit) {
    return null;
  }

  // 汚染変異（Perl hako-turn.cgi:10447-10456: クジラ6/キング7/メタル8 → 13イダテン/14ラピット）
  if (
    destKind === Island.lands.Osen &&
    (curKind === 6 || curKind === 7 || curKind === 8) &&
    ctx.random(4) === 0
  ) {
    const prevKind = curKind;
    curKind = ctx.random(2) === 0 ? 13 : 14;
    curHp = rollMonsterHp(curKind, (n) => ctx.random(n));
    lands[sx][sy].value = encodeMonsterValue(curKind, curHp);
    ctx.logEvent(
      {
        v: 1,
        kind: "qhako.event",
        eventKey: "osenMonsterMutate",
        prevMonsterKind: prevKind,
        monsterKind: curKind,
        island: island.name,
        point: [sx, sy],
      },
      island.id,
    );
  }

  return { nx: sx, ny: sy, hp: curHp, kind: curKind };
}

/**
 * Perl hako-turn.cgi:727-742 準拠: コマンド実行前の先移動怪獣 (special == 6, 7) 処理
 * special == 6 は1体移動した時点で終了（Perl `last if ($special == 6)`）。
 * 動けなかった場合は monmove 内の `next` (L10241) が呼び出し元のループへ抜けるため、次の先移動怪獣へ進む。
 */
export function processPriorityMonsters(
  ctx: TurnContext,
  island: Island.Island,
  rpx: number[],
  rpy: number[],
): number {
  const extIsland = island as QhakoIslandExt;
  extIsland.priorityMonstersMovedTurn = ctx.turn;

  const lands = island.lands;
  const size = settings.islandSize;
  // Perl hako-turn.cgi:9479-9482 / 728: smons > 0 判定（先移動怪獣がいなければ即終了）
  let hasPriorityMonster = false;
  for (let x = 0; x < size && !hasPriorityMonster; x++) {
    for (let y = 0; y < size; y++) {
      const cell = lands[x][y];
      if (cell.kind === Island.lands.Monster) {
        const special =
          settings.monsterSpecial[monsterSpec(cell.value).kind] ?? 0;
        if (special === 6 || special === 7) {
          hasPriorityMonster = true;
          break;
        }
      }
    }
  }
  if (!hasPriorityMonster) {
    return 0;
  }

  const totalPoints = size * size;
  const monsterMove: number[][] = Array.from({ length: size }, () =>
    Array<number>(size).fill(0),
  );
  let movedCount = 0;

  for (let i = 0; i < totalPoints; i++) {
    const x = rpx[i];
    const y = rpy[i];
    const cell = lands[x][y];
    if (cell.kind !== Island.lands.Monster) continue;

    const mSpec = monsterSpec(cell.value);
    const special = settings.monsterSpecial[mSpec.kind] ?? 0;
    if (special !== 6 && special !== 7) continue;

    const moved = moveMonsterStep(
      ctx,
      island,
      x,
      y,
      mSpec.kind,
      mSpec.hp,
      0,
      monsterMove,
      rpx,
      rpy,
    );
    if (moved && moved.nx === x && moved.ny === y) continue;
    movedCount++;
    if (special === 6) {
      break;
    }
  }

  return movedCount;
}

/**
 * Perl hako-turn.cgi:10019-10034 準拠: 究想いのら外周(pos=1..6)への攻撃を中心HPへ反映
 */
export function kinoraDamage(
  lands: Island.Land[][],
  x: number,
  y: number,
  pos: number,
  damage = 1,
): boolean {
  if (pos < 1 || pos > 6) return false;
  const opp = pos < 4 ? pos + 3 : pos - 3;
  const pt = stepHex(x, y, opp);
  if (!inBounds(pt.sx, pt.sy)) return false;
  const center = lands[pt.sx][pt.sy];
  if (center.kind !== Island.lands.KInora) return false;
  const spec = bigMonsterSpec(center.value);
  const nextHp = Math.max(0, spec.hp - damage);
  center.value = encodeBigMonsterValue(
    spec.limit,
    nextHp,
    spec.landKind,
    spec.pos,
  );
  return true;
}

/**
 * 究想いのら 7マス（中心 pos=0 ＋ 周囲6ヘクス pos=1..6）占有配置
 * 外周の ld は 0(海)/1(浅瀬)/2(陸) の1桁でエンコード（桁あふれ破損を防止）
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
  const centerCode = encodeKInoraLandCode(lands[cx][cy]);
  lands[cx][cy] = replaceLandPreservingNation(
    lands[cx][cy],
    Island.lands.KInora,
    encodeBigMonsterValue(limit, hp, centerCode, 0),
  );
  for (let d = 1; d <= 6; d++) {
    const pt = stepHex(cx, cy, d);
    if (!inBounds(pt.sx, pt.sy)) continue;
    const cell = lands[pt.sx][pt.sy];
    const ld =
      cell.kind === Island.lands.KInora
        ? bigMonsterSpec(cell.value).landKind
        : encodeKInoraLandCode(cell);
    lands[pt.sx][pt.sy] = replaceLandPreservingNation(
      lands[pt.sx][pt.sy],
      Island.lands.KInora,
      encodeBigMonsterValue(0, 0, ld, d),
    );
  }
}

/**
 * 究想いのら消去（Perl hako-turn.cgi:7130-7152 `kinoraDel` 準拠）。
 * 中心座標 (cx, cy) 指定時は周囲7ヘクスのみを元地形 (0=海 / 1=浅瀬 / 2=荒地) へ復元し、
 * 別個体の究想いのらを巻き込まない。座標省略時は後方互換で島全体を走査する。
 */
export function clearKInoraMultiHex(
  island: Island.Island,
  cx?: number,
  cy?: number,
): void {
  if (cx !== undefined && cy !== undefined) {
    let hasOuterParts = false;
    for (let d = 1; d <= 6; d++) {
      const pt = stepHex(cx, cy, d);
      if (!inBounds(pt.sx, pt.sy)) continue;
      const cell = island.lands[pt.sx][pt.sy];
      if (
        cell.kind === Island.lands.KInora &&
        bigMonsterSpec(cell.value).pos > 0
      ) {
        hasOuterParts = true;
        break;
      }
    }
    for (let d = 0; d <= 6; d++) {
      const pt = stepHex(cx, cy, d);
      if (!inBounds(pt.sx, pt.sy)) continue;
      const cell = island.lands[pt.sx][pt.sy];
      if (cell.kind === Island.lands.KInora) {
        const spec = bigMonsterSpec(cell.value);
        if (!hasOuterParts && spec.pos === 0 && spec.landKind === 0) {
          island.lands[pt.sx][pt.sy] = replaceLandPreservingNation(
            island.lands[pt.sx][pt.sy],
            Island.lands.Waste,
            0,
          );
        } else {
          island.lands[pt.sx][pt.sy] = restoreKInoraCell(cell, spec.landKind);
        }
      }
    }
    return;
  }

  const size = settings.islandSize;
  let hasOuterParts = false;
  for (let x = 0; x < size; x++) {
    for (let y = 0; y < size; y++) {
      const cell = island.lands[x][y];
      if (
        cell.kind === Island.lands.KInora &&
        bigMonsterSpec(cell.value).pos > 0
      ) {
        hasOuterParts = true;
        break;
      }
    }
    if (hasOuterParts) break;
  }

  for (let x = 0; x < size; x++) {
    for (let y = 0; y < size; y++) {
      const cell = island.lands[x][y];
      if (cell.kind === Island.lands.KInora) {
        const spec = bigMonsterSpec(cell.value);
        if (!hasOuterParts && spec.pos === 0 && spec.landKind === 0) {
          // 単体テスト等で外周なし中心のみ配置された既存ケース互換
          island.lands[x][y] = replaceLandPreservingNation(
            island.lands[x][y],
            Island.lands.Waste,
            0,
          );
        } else {
          island.lands[x][y] = restoreKInoraCell(cell, spec.landKind);
        }
      }
    }
  }
}

function awardKInoraDefeat(
  ctx: TurnContext,
  hako: Hakojima,
  island: Island.Island,
  killer: Island.Island,
  cx: number,
  cy: number,
): void {
  // Perl hako-turn.cgi:10116-10134: 撃破ログ・ランキング加算 (index 36)・報酬・黄金期・7ヘクス消去
  ctx.logEvent(
    {
      v: 1,
      kind: "qhako.event",
      eventKey: "kinoraDefeated",
      island: island.name,
      point: [cx, cy],
    },
    killer.id,
    island.id,
  );
  recordMonsterKill(hako, killer.id, island.id, 36);
  killer.money += 20000;
  let parsed = parsePrize(killer.prize);
  parsed = addMonsterPrize(parsed, 36);
  const hadBit11 = (parsed.flags & (1 << 11)) !== 0;
  if (!hadBit11) {
    parsed.flags |= 1 << 11;
    ctx.logPrize(killer.id, killer.name, 11);
  }
  killer.prize = formatPrize(parsed);
  killer.evil = 20000; // 黄金期（Perl hako-turn.cgi:10132）
  clearKInoraMultiHex(island, cx, cy);
}

/**
 * ミサイル過多 (MissileK >= 30) 特殊怪獣6種の出現判定 (Perl hako-turn.cgi:6092-6132)。
 * disasters.ts の通常怪獣判定と同一乱数 r を共有して相互排他とする。
 */
export function spawnMissileOverloadMonster(
  ctx: TurnContext,
  island: Island.Island,
  r: number,
  rpx: number[],
  rpy: number[],
): boolean {
  if (settings.disMonster <= 0 || r <= 9969) {
    return false;
  }
  const { missileK } = getTurnStart(ctx, island);
  const overloadKind =
    missileK >= 30 ? selectMissileOverloadMonsterKind(r) : null;
  if (overloadKind === null) {
    return false;
  }
  const lands = island.lands;
  const totalPoints = settings.islandSize * settings.islandSize;
  const hp = rollMonsterHp(overloadKind, (n) => ctx.random(n));
  const monLv = encodeMonsterValue(overloadKind, hp);
  const mSpec = monsterSpec(monLv);
  for (let i = 0; i < totalPoints; i++) {
    const px = rpx[i];
    const py = rpy[i];
    const cell = lands[px][py];
    if (overloadKind === 21) {
      // シーゴースト: 海底都市に出現 (Perl: Oil lv>=35 / hakojs: Sea + kind2=Town)
      const isOilSeaCity = cell.kind === Island.lands.Oil && cell.value >= 35;
      const isSubSeaCity =
        cell.kind === Island.lands.Sea && cell.kind2 === Island.lands.Town;
      if (isOilSeaCity || isSubSeaCity) {
        const logLandKind = isOilSeaCity ? cell.kind : Island.lands.Oil;
        const logLandVal = isOilSeaCity
          ? cell.value
          : Math.max(35, cell.value2 ?? 35);
        lands[px][py] = replaceLandPreservingNation(
          lands[px][py],
          Island.lands.Monster,
          monLv,
        );
        ctx.logEvent(
          {
            v: 1,
            kind: "disaster.monsterAppear",
            island: island.name,
            point: [px, py],
            landKind: logLandKind,
            landValue: logLandVal,
            monsterKind: mSpec.kind,
          },
          island.id,
        );
        return true;
      }
    } else if (
      cell.kind === Island.lands.Town ||
      cell.kind === Island.lands.Slum ||
      cell.kind === Island.lands.Windmill
    ) {
      const prevKind = cell.kind;
      const prevVal = cell.value;
      lands[px][py] = replaceLandPreservingNation(
        lands[px][py],
        Island.lands.Monster,
        monLv,
      );
      ctx.logEvent(
        {
          v: 1,
          kind: "disaster.monsterAppear",
          island: island.name,
          point: [px, py],
          landKind: prevKind,
          landValue: prevVal,
          monsterKind: mSpec.kind,
        },
        island.id,
      );
      return true;
    }
  }
  return false;
}

export function processQhakoMonsters(
  ctx: TurnContext,
  hako: Hakojima,
  island: Island.Island,
  rpx: number[],
  rpy: number[],
  options?: { skipOverloadSpawn?: boolean },
): void {
  const totalPoints = settings.islandSize * settings.islandSize;
  const isBf = Boolean(island.isBattleField) || island.id > 90;

  // 1. ミサイル過多 (MissileK >= 30) 特殊怪獣6種の出現判定
  // turnMain 経路では disasters.ts が通常怪獣と同一乱数 r を共有して実行する (skipOverloadSpawn: true)
  if (!isBf && !options?.skipOverloadSpawn && settings.disMonster > 0) {
    const r = ctx.random(10000);
    spawnMissileOverloadMonster(ctx, island, r, rpx, rpy);
  }

  const visitor = createMonsterVisitor(ctx, hako, island, rpx, rpy);
  // 1b. BF究想いのら出現
  if (isBf) {
    for (let i = 0; i < totalPoints; i++) {
      if (visitor.spawnBattleFieldKInora(rpx[i], rpy[i])) break;
    }
  }
  // 2. 先移動怪獣 (special 6/7)、通常怪獣と究想いのらの順
  for (let i = 0; i < totalPoints; i++) {
    visitor.visit(rpx[i], rpy[i], true);
  }
  for (let i = 0; i < totalPoints; i++) {
    visitor.visit(rpx[i], rpy[i], false);
  }
  visitor.finish();
}

export interface MonsterVisitor {
  /**
   * 怪獣か究想いのらのマスを処理する。Perl が next でこのマスの残りの判定を飛ばすときに true を返す。
   * priorityOnly を渡すと、先移動の怪獣だけ (true) かそれ以外だけ (false) を処理する。
   */
  visit: (x: number, y: number, priorityOnly?: boolean) => boolean;
  /** Battle Field の海のマスに究想いのらを出す。出したら true を返す (Perl hako-turn.cgi:4689-4697) */
  spawnBattleFieldKInora: (x: number, y: number) => boolean;
  finish: () => void;
}

/** 1島分の怪獣の処理を、マスごとに呼べる形で返す (Perl hako-turn.cgi:5384-5435)。 */
export function createMonsterVisitor(
  ctx: TurnContext,
  hako: Hakojima,
  island: Island.Island,
  rpx: number[],
  rpy: number[],
): MonsterVisitor {
  const lands = island.lands;
  const size = settings.islandSize;
  const isBf = Boolean(island.isBattleField) || island.id > 90;

  // Perl hako-turn.cgi:7084-7086: 究想いのらの移動済みフラグは全島共通のため、飛来先でも再移動しない
  // (Perl は座標だけで判定し他島の別個体も止めるが、不具合とみられるため島IDを含めて個体を区別する)
  if (!ctx.kinoraMoved) {
    ctx.kinoraMoved = new Set<string>();
  }
  const kinoraMoved = ctx.kinoraMoved;
  const kinoraKey = (id: number, x: number, y: number): string =>
    `${id}:${x},${y}`;

  // BF究想いのら出現条件（Perl hako-turn.cgi:98-101, 4689-4696: 250T以降 100T周期・全BF共有フラグ消費＋出現ログ出力）
  const cupUnit = settings.turnPrizeUnit || 100;
  const spawnBattleFieldKInora = (px: number, py: number): boolean => {
    const kinoraAllowed =
      ctx.kinoraFlg !== undefined
        ? ctx.kinoraFlg
        : ctx.turn > 250 && ctx.turn % cupUnit === 0;
    const cell = lands[px][py];
    if (
      !isBf ||
      !kinoraAllowed ||
      cell.kind !== Island.lands.Sea ||
      countAround(lands, px, py, Island.lands.KInora, 7) !== 0
    ) {
      return false;
    }
    const prevKind = cell.kind;
    const prevValue = cell.value;
    ctx.kinoraFlg = false;
    spawnKInoraMultiHex(island, px, py, 5, 40 + ctx.random(60));
    // Perl hako-turn.cgi:4689-4700: 走査中のマスに出現するため、移動は次のターンから
    kinoraMoved.add(kinoraKey(island.id, px, py));
    ctx.logEvent(
      {
        v: 1,
        kind: "disaster.monsterAppear",
        island: island.name,
        point: [px, py],
        landKind: prevKind,
        landValue: prevValue,
        monsterKind: 36,
      },
      island.id,
    );
    return true;
  };

  const extIsland = island as QhakoIslandExt;
  const manipulateDir = extIsland.manipulate ?? 0;
  const priorityAlreadyMoved = extIsland.priorityMonstersMovedTurn === ctx.turn;

  const monsterMove: number[][] = Array.from({ length: size }, () =>
    Array<number>(size).fill(0),
  );
  // Perl hako-turn.cgi:5202, 5384, 5636-5657: doEachHex 内で同ターン新規出現した怪獣は当ターン移動・国連成敗しない
  const spawnedMonsters = ctx.islandMemo[island.id]?.spawnedMonstersInGrowth;
  if (spawnedMonsters && spawnedMonsters.size > 0) {
    for (const key of spawnedMonsters) {
      const [mxStr, myStr] = key.split(",");
      const mx = Number(mxStr);
      const my = Number(myStr);
      if (inBounds(mx, my) && lands[mx][my].kind === Island.lands.Monster) {
        monsterMove[mx][my] = 2;
      }
    }
    spawnedMonsters.clear();
  }
  const runMonsterCell = (
    x: number,
    y: number,
    priorityOnly: boolean | undefined,
  ): boolean => {
    const moveState = monsterMove[x][y];
    if (moveState === 2) return true;
    const cell = lands[x][y];

    const mSpec = monsterSpec(cell.value);
    const special = settings.monsterSpecial[mSpec.kind] ?? 0;
    const isPriority = special === 6 || special === 7;
    if (priorityOnly !== undefined && priorityOnly !== isPriority) return true;

    // 国連保護中の自動成敗（evil == 0 含む）
    if (isUnderUnProtection(island)) {
      lands[x][y] = replaceLandPreservingNation(
        lands[x][y],
        Island.lands.Waste,
        0,
      );
      ctx.logEvent(
        {
          v: 1,
          kind: "qhako.event",
          eventKey: "unMonsterKill",
          island: island.name,
          point: [x, y],
          amount: mSpec.kind,
        },
        island.id,
      );
      return true;
    }

    // 先移動フェイズで既に移動済みかつ manipulate == 0 の場合はスキップ（Perl hako-turn.cgi:5404）
    if (isPriority && priorityAlreadyMoved && manipulateDir === 0) {
      return true;
    }

    const curX = x;
    const curY = y;
    const curKind = mSpec.kind;
    let curHp = mSpec.hp;

    // 硬化チェック（Perl hako-turn.cgi:5401-5406）
    if (
      (special === 3 && ctx.turn % 2 === 1) ||
      (special === 4 && ctx.turn % 2 === 0) ||
      special === 5
    ) {
      return true;
    }

    // 特殊能力 9: 回復いのら（Perl hako-turn.cgi:5408-5412: 毎ターン BHP まで全回復＋回復ログ）
    // ※特殊能力 8 (霧) は camouflageLands が動的に描画時計算するため生マップセルへ書き込まない
    if (special === 9) {
      const fullHp = settings.monsterBHP[curKind] ?? 5;
      curHp = fullHp;
      lands[curX][curY].value = encodeMonsterValue(curKind, curHp);
      ctx.logEvent(
        {
          v: 1,
          kind: "qhako.event",
          eventKey: "monsterHeal",
          monsterKind: curKind,
          island: island.name,
          point: [curX, curY],
        },
        island.id,
      );
    }

    // Perl hako-turn.cgi:5414-5426: $monsterMove 配列方式による移動制御
    const moved = moveMonsterStep(
      ctx,
      island,
      curX,
      curY,
      curKind,
      curHp,
      manipulateDir,
      monsterMove,
      rpx,
      rpy,
    );
    if (!moved) return false;
    if (special === 2) {
      // 超高速: 移動済みフラグを立てない（ランダム走査で再踏破される限り連続移動可能）
    } else if (special === 1) {
      // 速い怪獣: 再踏破時のみ最大2歩
      monsterMove[moved.nx][moved.ny] = moveState + 1;
    } else {
      // 普通の怪獣（special == 6, 7 含む）: 1歩で終了
      monsterMove[moved.nx][moved.ny] = 2;
    }
    // Perl hako-turn.cgi:10241: 動けなかったときは monmove の中の next で次のマスへ進む
    return moved.nx === x && moved.ny === y;
  };

  // 究想いのら (Perl hako-turn.cgi:5427-5435, 7067-7101)
  const runKInoraCell = (x: number, y: number): boolean => {
    const cell = lands[x][y];
    if (!isBf && isUnderUnProtection(island)) {
      const bSpecUn = bigMonsterSpec(cell.value);
      if (bSpecUn.pos === 0) {
        ctx.logEvent(
          {
            v: 1,
            kind: "qhako.event",
            eventKey: "unMonsterKill",
            island: island.name,
            point: [x, y],
            landKind: Island.lands.KInora,
          },
          island.id,
        );
        clearKInoraMultiHex(island, x, y);
      } else {
        lands[x][y] = restoreKInoraCell(cell, bSpecUn.landKind);
      }
      return true;
    }
    const bSpec = bigMonsterSpec(cell.value);

    // Perl hako-turn.cgi:7080-7101: value == 0 セルや孤立外周パーツは元地形復元して消去（報酬なし）
    if (cell.value === 0) {
      lands[x][y] = restoreKInoraCell(cell, bSpec.landKind);
      return false;
    }

    if (bSpec.pos !== 0) {
      let hasCenter = false;
      for (let d = 1; d <= 6; d++) {
        const pt = stepHex(x, y, d);
        if (!inBounds(pt.sx, pt.sy)) continue;
        const adj = lands[pt.sx][pt.sy];
        if (
          adj.kind === Island.lands.KInora &&
          bigMonsterSpec(adj.value).pos === 0 &&
          adj.value > 0
        ) {
          hasCenter = true;
          break;
        }
      }
      if (!hasCenter) {
        lands[x][y] = restoreKInoraCell(cell, bSpec.landKind);
      }
      return false;
    }

    if (kinoraMoved.has(kinoraKey(island.id, x, y))) return false;
    kinoraMoved.add(kinoraKey(island.id, x, y));

    // 周囲6ヘクスの外周ダメージ合算（Perl hako-turn.cgi:10095-10105）
    let outerDamage = 0;
    let hasOuterParts = false;
    for (let d = 1; d <= 6; d++) {
      const pt = stepHex(x, y, d);
      if (!inBounds(pt.sx, pt.sy)) continue;
      const adj = lands[pt.sx][pt.sy];
      if (adj.kind === Island.lands.KInora) {
        hasOuterParts = true;
        if (adj.value > 100) {
          outerDamage += Math.floor(adj.value / 100);
        }
      }
    }

    let remainHp = bSpec.hp - outerDamage;
    if (remainHp <= 0) {
      // Perl hako-turn.cgi:10108-10112: 倒した島が存在しない場合は死なず HP=1 で生存
      const killer = extIsland.lastKInoraDamageId
        ? ctx.getIsland(extIsland.lastKInoraDamageId)
        : undefined;
      if (!killer) {
        remainHp = 1;
      } else {
        extIsland.lastKInoraDamageId = undefined;
        awardKInoraDefeat(ctx, hako, island, killer, x, y);
        return false;
      }
    }

    if (hasOuterParts) {
      // Perl hako-turn.cgi:10140-10175: 7マス消去→周囲7マス重複なしならジャンプ/他島飛来
      const jx = ctx.random(size);
      const jy = ctx.random(size);
      clearKInoraMultiHex(island, x, y);

      if (countAround(lands, jx, jy, Island.lands.KInora, 7) === 0) {
        // Perl hako-turn.cgi:10146-10160: $lv < 10000 (limit === 0) のとき全島（自島含む）からランダム1抽出し、
        // 途上国/国連保護国でなければ飛来（logEventP + logMonsCome）する
        if (bSpec.limit === 0 && hako.islands.length > 0) {
          const picked = hako.islands[ctx.random(hako.islands.length)];
          if (picked && !isUnderUnProtection(picked)) {
            const prevCell = picked.lands[jx][jy];
            const prevKind = prevCell.kind;
            const prevValue = prevCell.value;
            ctx.logEvent(
              {
                v: 1,
                kind: "qhako.event",
                eventKey: "kinoraFly",
                island: island.name,
                target: picked.name,
                point: [x, y],
              },
              island.id,
            );
            ctx.logEvent(
              {
                v: 1,
                kind: "qhako.event",
                eventKey: "kinoraArrive",
                island: picked.name,
                point: [jx, jy],
                landKind: prevKind,
                landValue: prevValue,
              },
              picked.id,
            );
            spawnKInoraMultiHex(picked, jx, jy, 5, remainHp);
            kinoraMoved.add(kinoraKey(picked.id, jx, jy));
            return false;
          }
        }
        // Perl L10161-10164: limit > 0 の間は 1/2 で limit-- (0 に到達可能)
        const nextLimit =
          bSpec.limit > 0 && ctx.random(2) === 0
            ? bSpec.limit - 1
            : bSpec.limit;
        ctx.logEvent(
          {
            v: 1,
            kind: "qhako.event",
            eventKey: "kinoraJump",
            island: island.name,
            point: [jx, jy],
          },
          island.id,
        );
        spawnKInoraMultiHex(island, jx, jy, nextLimit, remainHp);
        kinoraMoved.add(kinoraKey(island.id, jx, jy));
      } else {
        // 周囲7ヘクスに別の究想いのらがいる場合は元の位置に留まる (Perl L10168-10174)
        spawnKInoraMultiHex(island, x, y, bSpec.limit, remainHp);
      }
    } else {
      // 1マス単体配置時の後方互換処理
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
          lands[pt.sx][pt.sy] = replaceLandPreservingNation(
            lands[pt.sx][pt.sy],
            Island.lands.Waste,
            0,
          );
        }
      }
      if (bSpec.limit <= 1 && hako.islands.length > 1) {
        const eligible = hako.islands.filter(
          (isl) => isl.id !== island.id && !isUnderUnProtection(isl),
        );
        if (eligible.length > 0) {
          const nextIsland = eligible[ctx.random(eligible.length)];
          clearKInoraMultiHex(island);
          spawnKInoraMultiHex(nextIsland, x, y, 5, remainHp);
          kinoraMoved.add(kinoraKey(nextIsland.id, x, y));
          return false;
        }
      }
      lands[x][y].value = encodeBigMonsterValue(
        Math.max(1, bSpec.limit - 1),
        remainHp,
        bSpec.landKind,
        bSpec.pos,
      );
    }
    return false;
  };

  const visit = (x: number, y: number, priorityOnly?: boolean): boolean => {
    const { kind } = lands[x][y];
    // Perl hako-turn.cgi:4643-4703: BF 島では doEachHex 内の通常怪獣処理を行わない
    if (kind === Island.lands.Monster && !isBf) {
      return runMonsterCell(x, y, priorityOnly);
    }
    if (kind === Island.lands.KInora && priorityOnly !== true) {
      return runKInoraCell(x, y);
    }
    return false;
  };

  // manipulate はターン終了時にリセット
  const finish = (): void => {
    if (extIsland.manipulate) {
      extIsland.manipulate = 0;
    }
  };
  return { visit, spawnBattleFieldKInora, finish };
}
