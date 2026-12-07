import coms from "../coms";
import { getWeaponCostMultiplier, isAntiNukeDisabled } from "../gameMode";
import type Hakojima from "../Hakojima";
import {
  addBaseExp,
  bigMonsterSpec,
  countAround,
  encodeBigMonsterValue,
  encodeMonsterValue,
  encodeShipValue,
  expToLevel,
  HEX_RANGE_2,
  HEX_RANGE_3,
  inBounds,
  isSeaKind,
  monsterSpec,
  shipSpec,
  stepHex,
} from "../hex";
import * as Island from "../Island";
import { addMonsterPrize, formatPrize, parsePrize } from "../prize";
import settings from "../settings";
import { parseWeather, WEATHER_FOG, WEATHER_HEAVY_RAIN } from "../weather";
import type { TurnContext } from "./context";
import {
  ORDER_FLAG_AUTO_MONSTER_MISSILE,
  ORDER_FLAG_KEEP_WEATHER_ABORT,
} from "./economy";
import { clearKInoraMultiHex } from "./qhakoMonsters";

function isQhakoMissileId(kind: number): boolean {
  return kind >= 50 && kind <= 59;
}

function findWarpReceiver(
  lands: Island.Land[][],
): { wx: number; wy: number } | null {
  for (let x = 0; x < settings.islandSize; x++) {
    for (let y = 0; y < settings.islandSize; y++) {
      if (lands[x][y].kind === Island.lands.WarpR) {
        return { wx: x, wy: y };
      }
    }
  }
  return null;
}

function findMonsterOnIsland(
  lands: Island.Land[][],
): { mx: number; my: number } | null {
  for (let x = 0; x < settings.islandSize; x++) {
    for (let y = 0; y < settings.islandSize; y++) {
      if (
        lands[x][y].kind === Island.lands.Monster ||
        lands[x][y].kind === Island.lands.KInora
      ) {
        return { mx: x, my: y };
      }
    }
  }
  return null;
}

function hasAegisNearby(
  lands: Island.Land[][],
  tx: number,
  ty: number,
): boolean {
  for (let i = 0; i < HEX_RANGE_2; i++) {
    const { sx, sy } = stepHex(tx, ty, i);
    if (!inBounds(sx, sy)) continue;
    if (lands[sx][sy].kind === Island.lands.AegisShip) {
      return true;
    }
  }
  return false;
}

function applyMissileImpact(
  ctx: TurnContext,
  attacker: Island.Island,
  defender: Island.Island,
  kind: number,
  tx: number,
  ty: number,
  stealth: boolean,
  basePos?: { bx: number; by: number },
): "hit" | "intercepted" | "miss" {
  const Commands = coms.coms;
  const tLands = defender.lands;
  if (!inBounds(tx, ty)) return "miss";

  // 転移装置ワープ
  if (tLands[tx][ty].kind === Island.lands.Warp) {
    const dest = findWarpReceiver(tLands);
    if (dest) {
      tx = dest.wx;
      ty = dest.wy;
    }
  }

  // 防衛施設／海底防施／イージス艦迎撃（アルミ箔有効中は無効）
  const foilLocal =
    ctx.islandMemo[defender.id]?.foilHexes?.has(`${tx},${ty}`) ?? false;
  const allowIntercept =
    defender.foilTurns <= 0 &&
    !foilLocal &&
    kind !== Commands.missileSPP.id &&
    kind !== Commands.missileNCM.id;
  if (allowIntercept) {
    let intercepted = false;
    if (
      hasAegisNearby(tLands, tx, ty) ||
      ((defender.satellites[2] ?? 0) > 0 && ctx.random(3) === 0)
    ) {
      intercepted = true;
    } else {
      for (let i = 0; i < HEX_RANGE_2; i++) {
        const { sx, sy } = stepHex(tx, ty, i);
        if (!inBounds(sx, sy)) continue;
        const cell = tLands[sx][sy];
        if (cell.kind === Island.lands.Defence) {
          // 防衛施設レベル降格 (SS=3 -> S=2 -> 通常=0、1はclassic自爆フラグのためスキップ)
          if (cell.value > 2) {
            cell.value--;
          } else if (cell.value === 2) {
            cell.value = 0;
          }
          intercepted = true;
          break;
        }
        if (
          cell.kind === Island.lands.Sea &&
          cell.kind2 === Island.lands.Defence
        ) {
          intercepted = true;
          break;
        }
      }
    }
    if (intercepted) {
      return "intercepted";
    }
  }

  const cell = tLands[tx][ty];

  // 超巨大都市はミサイル無効
  if (cell.kind === Island.lands.Hugecity) {
    return "intercepted";
  }

  // トランプめくり
  if (cell.kind === Island.lands.Trump) {
    tLands[tx][ty] = { kind: Island.lands.Plains, value: 0 };
    attacker.money = Math.min(settings.maxMoney, attacker.money + 200);
    return "hit";
  }

  // 銀行強奪
  if (cell.kind === Island.lands.Bank) {
    const stolen = Math.min(defender.money, 500);
    defender.money -= stolen;
    attacker.money = Math.min(settings.maxMoney, attacker.money + stolen);
    tLands[tx][ty] = { kind: Island.lands.Waste, value: 0 };
    return "hit";
  }

  // 埋立弾・S埋立弾
  if (kind === Commands.missileRM.id || kind === Commands.missileSRM.id) {
    if (isSeaKind(cell.kind, true)) {
      tLands[tx][ty] = {
        kind: Island.lands.Waste,
        value: 0,
        nation: attacker.id,
      };
      return "hit";
    }
    return "miss";
  }

  // バイオミサイル
  if (kind === Commands.bioMissile.id) {
    if (!isSeaKind(cell.kind)) {
      tLands[tx][ty] = {
        kind: Island.lands.Osen,
        value: 0,
        nation: attacker.id,
      };
      return "hit";
    }
    return "miss";
  }

  // 核ミサイル（広域破壊＋汚染＋反核運動）
  if (kind === Commands.missileNCM.id) {
    for (let i = 0; i < HEX_RANGE_2; i++) {
      const { sx, sy } = stepHex(tx, ty, i);
      if (!inBounds(sx, sy)) continue;
      if (
        !isSeaKind(tLands[sx][sy].kind) &&
        tLands[sx][sy].kind !== Island.lands.Hugecity
      ) {
        tLands[sx][sy] = {
          kind: i < 7 ? Island.lands.Osen : Island.lands.Waste,
          value: 0,
          nation: attacker.id,
        };
      }
    }
    attacker.evil += 50;
    if (!isAntiNukeDisabled()) {
      defender.antiNuke++;
    }
    return "hit";
  }

  // 破壊PP弾・SPP・その他弾頭
  if (cell.kind === Island.lands.KInora) {
    const bSpec = bigMonsterSpec(cell.value);
    const dmg = kind === Commands.missileSPP.id ? 3 : 1;
    const nextHp = bSpec.hp - dmg;
    if (nextHp <= 0) {
      clearKInoraMultiHex(defender);
      const parsed = addMonsterPrize(parsePrize(attacker.prize), 36);
      parsed.flags |= 1 << 11; // bit 11: 究想いのら賞
      attacker.prize = formatPrize(parsed);
      if (!stealth) {
        const isBfTarget = Boolean(defender.isBattleField) || defender.id > 90;
        const kReceiver = isBfTarget ? attacker : defender;
        kReceiver.money = Math.min(settings.maxMoney, kReceiver.money + 10000);
        ctx.addPrizeMoney?.(kReceiver.id, 10000);
      }
    } else {
      tLands[tx][ty].value = encodeBigMonsterValue(
        bSpec.limit,
        nextHp,
        bSpec.landKind,
        bSpec.pos,
      );
    }
    return "hit";
  }

  if (cell.kind === Island.lands.Monster) {
    const spec = monsterSpec(cell.value);
    const special = settings.monsterSpecial[spec.kind] ?? 0;
    const dmg = kind === Commands.missileSPP.id ? 3 : 1;
    const nextHp = spec.hp - dmg;
    if (nextHp <= 0) {
      // いのらゴースト(5)は討伐時に1/5でジバクレイ(15)へ変異して生存
      if (spec.kind === 5 && ctx.random(5) === 0) {
        const jHp =
          (settings.monsterBHP[15] ?? 2) +
          ctx.random((settings.monsterDHP[15] ?? 2) + 1);
        tLands[tx][ty].value = encodeMonsterValue(15, jHp);
        return "hit";
      }
      // ゴールドゴースト(31)討伐時は純金の碑(Monument value=9)を残す
      tLands[tx][ty] =
        spec.kind === 31
          ? { kind: Island.lands.Monument, value: 9 }
          : { kind: Island.lands.Waste, value: 0 };
      const parsed = addMonsterPrize(parsePrize(attacker.prize), spec.kind);
      const gainedExp = settings.monsterExp[spec.kind] ?? 0;
      attacker.allex += gainedExp;
      attacker.esa = spec.kind;
      defender.esa = spec.kind;
      attacker.monsterFeed += 1;
      attacker.prize = formatPrize(parsed);
      const bounty = settings.monsterValue[spec.kind] ?? 500;
      if (!stealth && bounty > 0) {
        const isBfTarget = Boolean(defender.isBattleField) || defender.id > 90;
        const receiver = isBfTarget ? attacker : defender;
        receiver.money = Math.min(settings.maxMoney, receiver.money + bounty);
        ctx.addPrizeMoney?.(receiver.id, bounty);
      }
      // ジバクレイ(15) / タイムボカン(17) 討伐時の周囲6マス道連れ自爆
      if (spec.kind === 15 || spec.kind === 17) {
        for (let d = 1; d <= 6; d++) {
          const adj = stepHex(tx, ty, d);
          if (!inBounds(adj.sx, adj.sy)) continue;
          const adjCell = tLands[adj.sx][adj.sy];
          if (
            !isSeaKind(adjCell.kind) &&
            adjCell.kind !== Island.lands.Mountain &&
            adjCell.kind !== Island.lands.Hugecity
          ) {
            tLands[adj.sx][adj.sy] = { kind: Island.lands.Waste, value: 0 };
          }
        }
      }
    } else {
      tLands[tx][ty].value = encodeMonsterValue(spec.kind, nextHp);
      // バイオミサイル被弾時のクジラ(6)/キング(7)/メタル(8) 汚染変異 -> イダテン(13) or ラピット(14)
      if (
        kind === Commands.bioMissile.id &&
        (spec.kind === 6 || spec.kind === 7 || spec.kind === 8) &&
        ctx.random(4) === 0
      ) {
        const mutKind = ctx.random(2) === 0 ? 13 : 14;
        const mutHp =
          (settings.monsterBHP[mutKind] ?? 2) +
          ctx.random((settings.monsterDHP[mutKind] ?? 2) + 1);
        tLands[tx][ty].value = encodeMonsterValue(mutKind, mutHp);
      }
      // 反撃能力 (special === 8): 50%で発射基地を反撃破壊
      if (special === 8 && basePos && ctx.random(2) === 0) {
        attacker.lands[basePos.bx][basePos.by] = {
          kind: Island.lands.Waste,
          value: 0,
        };
      }
    }
    return "hit";
  }

  if (
    kind === Commands.missilePLD.id &&
    !isSeaKind(cell.kind, true) &&
    cell.kind !== Island.lands.Mountain
  ) {
    tLands[tx][ty] = {
      kind: Island.lands.Sea,
      value: 1,
      nation: attacker.id,
    };
    return "hit";
  }

  // 艦船命中（!isSeaKind より先に判定し、HP減算・撃沈時は下層地形復元＆撃沈数加算）
  if (cell.kind >= 101 && cell.kind <= 116) {
    const sSpec = shipSpec(cell.value);
    const dmg = kind === Commands.missileSPP.id ? 3 : 1;
    const nextHp = sSpec.hp - dmg;
    if (nextHp <= 0) {
      tLands[tx][ty] = {
        kind: cell.kind2 ?? Island.lands.Sea,
        value: cell.value2 ?? 0,
      };
      ctx.addShipSink?.(attacker.id, 1);
    } else {
      tLands[tx][ty].value = encodeShipValue(
        sSpec.order,
        nextHp,
        sSpec.ownerId,
      );
    }
    return "hit";
  }

  if (!isSeaKind(cell.kind)) {
    // 病院が周囲2hexにあれば町の被害を軽減（全壊させず人口半減）
    if (
      cell.kind === Island.lands.Town &&
      cell.value > 10 &&
      countAround(tLands, tx, ty, Island.lands.Hospital, 19) > 0
    ) {
      tLands[tx][ty].value = Math.max(1, Math.floor(cell.value / 2));
      return "hit";
    }
    tLands[tx][ty] = {
      kind: Island.lands.Waste,
      value: 0,
      nation: attacker.id,
    };
    return "hit";
  }

  void ctx;
  return "miss";
}

export function executeQhakoCombatCommand(
  ctx: TurnContext,
  island: Island.Island,
  command: Island.Command,
  cost: number,
  rpx: number[],
  rpy: number[],
  isDelayed = false,
): number | null {
  const Commands = coms.coms;
  const { kind, target, x, y } = command;
  const arg = command.arg;
  const id = island.id;
  const name = island.name;
  const turn = ctx.turn;

  // ダミー命令 (68): 偽公開ログ＋機密ログ出力、コスト消費・ターン非消費 (Perl $HcomDummy)
  if (kind === Commands.dummyOrder.id) {
    const fakeComId =
      arg === 1
        ? Commands.mountain.id
        : arg === 2
          ? Commands.reclaim.id
          : Commands.farm.id;
    island.money = Math.max(0, island.money - cost);
    ctx.logData.logLandSuc({
      id,
      name,
      comId: fakeComId,
      point: [x, y],
      turn,
    });
    ctx.logEvent(
      {
        v: 1,
        kind: "qhako.event",
        eventKey: "dummyOrder",
        island: name,
        point: [x, y],
      },
      id,
      undefined,
      "secret",
    );
    return 0;
  }

  // 工作員派遣 (66): arg=0地震, arg=1アルミ箔, arg=2焼討ち
  if (kind === Commands.spyAgent.id) {
    const tIsland = ctx.getIsland(target);
    if (!tIsland) return 0;
    if (!isDelayed) {
      if (
        tIsland.turnsu + tIsland.evil < settings.unProtectionTurns ||
        tIsland.evil === 0
      ) {
        return 0;
      }
      island.evil += 30;
      island.money -= cost;
      if (ctx.random(5) === 0) {
        return 1;
      }
      if (countAround(tIsland.lands, x, y, Island.lands.Police, 37) > 0) {
        return 1;
      }
      if (
        inBounds(x, y) &&
        isSeaKind(tIsland.lands[x][y].kind) &&
        countAround(tIsland.lands, x, y, Island.lands.AegisShip, 37) > 0
      ) {
        return 1;
      }
      const delayTurns = arg === 0 ? 3 : 1;
      ctx.enqueueDelayedCommand({
        executeTurn: turn + delayTurns,
        islandId: id,
        kind,
        target,
        x,
        y,
        arg,
      });
      return 1;
    }
    // 警察署が周囲3hex(37マス)にあれば工作員を阻止
    if (countAround(tIsland.lands, x, y, Island.lands.Police, 37) > 0) {
      return 1;
    }
    if (arg === 1) {
      const tMemo = ctx.islandMemo[tIsland.id];
      if (tMemo) {
        for (let i = 0; i < HEX_RANGE_2; i++) {
          const pt = stepHex(x, y, i);
          if (inBounds(pt.sx, pt.sy)) {
            tMemo.foilHexes.add(`${pt.sx},${pt.sy}`);
          }
        }
      }
      tIsland.foilTurns = Math.max(tIsland.foilTurns, 2);
    } else if (arg === 2) {
      for (let i = 0; i < 3; i++) {
        const px = rpx[i];
        const py = rpy[i];
        if (
          tIsland.lands[px][py].kind === Island.lands.Town ||
          tIsland.lands[px][py].kind === Island.lands.Forest
        ) {
          tIsland.lands[px][py] = { kind: Island.lands.Waste, value: 0 };
        }
      }
    } else {
      if (inBounds(x, y) && !isSeaKind(tIsland.lands[x][y].kind)) {
        tIsland.lands[x][y] = { kind: Island.lands.Waste, value: 0 };
      }
    }
    ctx.logEvent(
      {
        v: 1,
        kind: "qhako.event",
        eventKey: "spyAgent",
        island: name,
        amount: arg,
      },
      id,
      target,
    );
    return 1;
  }

  // 偵察 (67): 37hex看破（機密ログ）
  if (kind === Commands.recon.id) {
    const tIsland = ctx.getIsland(target);
    if (!tIsland) return 0;
    if (
      tIsland.turnsu + tIsland.evil < settings.unProtectionTurns ||
      tIsland.evil === 0
    ) {
      return 0;
    }
    island.evil += 30;
    island.money -= cost;
    let baseCount = 0;
    let trapCount = 0;
    for (let i = 0; i < HEX_RANGE_3; i++) {
      const { sx, sy } = stepHex(x, y, i);
      if (!inBounds(sx, sy)) continue;
      const cell = tIsland.lands[sx][sy];
      if (cell.kind === Island.lands.Base || cell.kind === Island.lands.Sbase) {
        baseCount++;
      } else if (cell.kind === Island.lands.Deathtrap) {
        trapCount++;
      }
    }
    ctx.logEvent(
      {
        v: 1,
        kind: "qhako.recon",
        island: name,
        target: tIsland.name,
        point: [x, y],
        bases: baseCount,
        traps: trapCount,
      },
      id,
      target,
      "secret",
    );
    return 0;
  }

  // コロニー落し (65)
  if (kind === Commands.colonyDrop.id) {
    const tIsland = ctx.getIsland(target);
    if (!tIsland) return 0;
    if (!isDelayed) {
      // Perl hako-turn.cgi L2140: コロニー落しには兵器 200 が必要
      if (island.weapon < 200) {
        ctx.logEvent(
          {
            v: 1,
            kind: "command.cancel.noMoney",
            island: name,
            comId: kind,
          },
          id,
        );
        return 0;
      }
      // Perl L2142: 標的島が天候不順 ($wkind > 1) かつ軍事衛星なしなら中止 (bit 9 で保持可)
      const targetWeather = parseWeather(tIsland.weather);
      const hasMilSat = (island.satellites[3] ?? 0) > 0;
      if (targetWeather.today > 1 && !hasMilSat) {
        ctx.logEvent(
          {
            v: 1,
            kind: "qhako.event",
            eventKey: "weatherAbort",
            island: name,
            point: [x, y],
          },
          id,
        );
        const memo = ctx.islandMemo[id];
        if (
          (island.orderFlags & ORDER_FLAG_KEEP_WEATHER_ABORT) !== 0 &&
          memo &&
          memo.weatherAbortRemaining > 0
        ) {
          memo.weatherAbortRemaining--;
          island.commands.unshift({
            kind,
            target,
            x,
            y,
            arg,
            tx: command.tx,
            ty: command.ty,
          });
          if (island.commands.length > settings.commandMax) {
            island.commands.length = settings.commandMax;
          }
          return 1;
        }
        return 0;
      }
      island.money -= cost;
      island.weapon -= 200;
      ctx.enqueueDelayedCommand({
        executeTurn: turn + 3,
        islandId: id,
        kind,
        target,
        x,
        y,
        arg,
      });
      return 1;
    }
    // SSS防衛判定: 数量1,2かつ標的周囲2hexにSS防衛(value>=3)または迎撃衛星があれば着弾を大幅軽減
    let sssDefended = false;
    if (arg === 1 || arg === 2) {
      let hasSsDefence = (tIsland.satellites[2] ?? 0) > 0;
      for (let i = 0; i < HEX_RANGE_2 && !hasSsDefence; i++) {
        const pt = stepHex(x, y, i);
        if (!inBounds(pt.sx, pt.sy)) continue;
        const c = tIsland.lands[pt.sx][pt.sy];
        if (c.kind === Island.lands.Defence && c.value >= 3) {
          hasSsDefence = true;
        }
      }
      if (hasSsDefence) {
        sssDefended = true;
        // 中心のみ荒地化し、深海化と広域破壊を防ぐ
        if (
          inBounds(x, y) &&
          !isSeaKind(tIsland.lands[x][y].kind) &&
          tIsland.lands[x][y].kind !== Island.lands.Hugecity
        ) {
          tIsland.lands[x][y] = { kind: Island.lands.Waste, value: 0 };
        }
        ctx.logEvent(
          {
            v: 1,
            kind: "qhako.event",
            eventKey: "colonySssDefend",
            island: tIsland.name,
            point: [x, y],
          },
          tIsland.id,
          id,
        );
      }
    }
    if (!sssDefended) {
      for (let i = 0; i < HEX_RANGE_3; i++) {
        const { sx, sy } = stepHex(x, y, i);
        if (!inBounds(sx, sy)) continue;
        if (i < 7) {
          tIsland.lands[sx][sy] = {
            kind: Island.lands.Sea,
            value: i === 0 ? 0 : 1,
          };
        } else if (!isSeaKind(tIsland.lands[sx][sy].kind)) {
          tIsland.lands[sx][sy] = { kind: Island.lands.Waste, value: 0 };
        }
      }
    }
    ctx.logEvent(
      {
        v: 1,
        kind: "qhako.event",
        eventKey: "colonyDrop",
        island: name,
        point: [x, y],
      },
      id,
      target,
    );
    return 1;
  }

  // S怪獣派遣 (69) / 怪獣操作 (70, 71)
  if (
    kind === Commands.sendSMonster.id ||
    kind === Commands.manipulateMonster.id ||
    kind === Commands.manipulateMonsterST.id
  ) {
    const tIsland = ctx.getIsland(target);
    if (!tIsland) return 0;
    if (kind === Commands.sendSMonster.id && !isDelayed) {
      island.money -= cost;
      ctx.enqueueDelayedCommand({
        executeTurn: turn + 2,
        islandId: id,
        kind,
        target,
        x,
        y,
        arg,
      });
      return 1;
    }
    if (!isDelayed) {
      island.money -= cost;
    }
    if (kind === Commands.sendSMonster.id) {
      ctx.islandMemo[tIsland.id].monstersend += 2;
    } else {
      // 怪獣操作 / ST怪獣操作: 対象島の既存怪獣を指定座標(tx,ty)または方角(arg)へ操縦
      let srcX = x;
      let srcY = y;
      if (
        !inBounds(srcX, srcY) ||
        tIsland.lands[srcX][srcY].kind !== Island.lands.Monster
      ) {
        const found = findMonsterOnIsland(tIsland.lands);
        if (
          !found ||
          tIsland.lands[found.mx][found.my].kind !== Island.lands.Monster
        ) {
          return 0;
        }
        srcX = found.mx;
        srcY = found.my;
      }
      const mCell = tIsland.lands[srcX][srcY];
      let destX = command.tx ?? -1;
      let destY = command.ty ?? -1;
      if (!inBounds(destX, destY) || (destX === srcX && destY === srcY)) {
        const dir = arg >= 1 && arg <= 6 ? arg : ctx.random(6) + 1;
        const nextPt = stepHex(srcX, srcY, dir);
        destX = nextPt.sx;
        destY = nextPt.sy;
      }
      if (!inBounds(destX, destY)) {
        return 0;
      }
      const destCell = tIsland.lands[destX][destY];
      if (
        isSeaKind(destCell.kind) ||
        destCell.kind === Island.lands.Mountain ||
        destCell.kind === Island.lands.Hugecity ||
        destCell.kind === Island.lands.Monster ||
        destCell.kind === Island.lands.KInora
      ) {
        return 0;
      }
      tIsland.lands[destX][destY] = {
        kind: Island.lands.Monster,
        value: mCell.value,
      };
      tIsland.lands[srcX][srcY] = { kind: Island.lands.Waste, value: 0 };
    }
    ctx.logEvent(
      {
        v: 1,
        kind: "command.sendMonster",
        island: name,
        target: tIsland.name,
      },
      id,
      target,
      kind === Commands.manipulateMonsterST.id ? "secret" : "public",
    );
    return 1;
  }

  if (!isQhakoMissileId(kind)) {
    return null;
  }

  // 追加ミサイル10種
  const tIsland = ctx.getIsland(target);
  // 反核運動 (antiNuke >= 3) が高まっている場合、核ミサイル発射を阻止（戦争モード時は無効）
  if (kind === Commands.missileNCM.id && !isAntiNukeDisabled()) {
    const worldAntiNuke = (ctx.getAllIslands?.() ?? []).reduce(
      (sum, isl) => sum + isl.antiNuke,
      0,
    );
    if (island.antiNuke >= 3 || worldAntiNuke >= 5) {
      ctx.logEvent(
        {
          v: 1,
          kind: "qhako.event",
          eventKey: "antiNukeBlock",
          island: name,
        },
        id,
      );
      return 0;
    }
  }
  if (!tIsland) {
    ctx.logEvent(
      {
        v: 1,
        kind: "command.cancel.noTargetPeople",
        island: name,
        comId: kind,
      },
      id,
    );
    return 0;
  }

  let remaining = arg === 0 ? 10000 : arg;
  let fired = 0;
  let hits = 0;
  let intercepted = 0;
  let misses = 0;
  const stealth =
    kind === Commands.missileSRM.id || kind === Commands.missileGM.id;
  const totalPoints = settings.islandSize * settings.islandSize;
  const weather = parseWeather(island.weather);
  const weatherMissChance =
    kind === Commands.missileGM.id || kind === Commands.missileMGM.id
      ? 0
      : weather.today === WEATHER_HEAVY_RAIN
        ? 25
        : weather.today === WEATHER_FOG
          ? 15
          : 0;

  let count = 0;
  while (remaining > 0 && island.money >= cost && count < totalPoints) {
    const bx = rpx[count];
    const by = rpy[count];
    const baseCell = island.lands[bx][by];
    if (
      baseCell.kind !== Island.lands.Base &&
      baseCell.kind !== Island.lands.Sbase
    ) {
      count++;
      continue;
    }

    let shots = expToLevel(baseCell);
    while (shots > 0 && remaining > 0 && island.money >= cost) {
      shots--;
      remaining--;
      fired++;
      island.money -= cost;

      if (weatherMissChance > 0 && ctx.random(100) < weatherMissChance) {
        misses++;
        continue;
      }

      let tx = x;
      let ty = y;
      if (kind === Commands.missileMGM.id) {
        const mPos = findMonsterOnIsland(tIsland.lands);
        if (mPos) {
          tx = mPos.mx;
          ty = mPos.my;
        }
      } else if (
        kind !== Commands.missileSPP.id &&
        kind !== Commands.missilePLD.id &&
        kind !== Commands.missileGM.id &&
        kind !== Commands.missileSRM.id
      ) {
        const dir = ctx.random(7);
        const pt = stepHex(x, y, dir);
        tx = pt.sx;
        ty = pt.sy;
      }

      const targets: Array<{ sx: number; sy: number }> = [{ sx: tx, sy: ty }];
      if (kind === Commands.missileDM.id) {
        // 拡散弾: 追加2方向
        targets.push(stepHex(tx, ty, 1), stepHex(tx, ty, 4));
      } else if (kind === Commands.missileRNG.id) {
        // リングミサイル: 周囲6ヘクス
        for (let d = 1; d < 7; d++) {
          targets.push(stepHex(tx, ty, d));
        }
      }

      // 兵器保有時は1発あたり兵器を消費（戦争モード時は倍率適用）
      const weaponUse = Math.max(1, Math.round(getWeaponCostMultiplier()));
      if (island.weapon >= weaponUse) {
        island.weapon -= weaponUse;
      }
      for (const pt of targets) {
        const res = applyMissileImpact(
          ctx,
          island,
          tIsland,
          kind,
          pt.sx,
          pt.sy,
          stealth,
          { bx, by },
        );
        if (res === "hit") {
          hits++;
          addBaseExp(island, bx, by, 1);
        } else if (res === "intercepted") {
          intercepted++;
        } else {
          misses++;
        }
      }
    }
    count++;
  }

  // 地下ミサイル基地(kind=7)からの追加発射（各1発）
  if (remaining > 0 && island.underground.length > 0) {
    for (const slot of island.underground) {
      for (let ux = 0; ux < slot.grid.length && remaining > 0; ux++) {
        for (
          let uy = 0;
          uy < (slot.grid[ux]?.length ?? 0) && remaining > 0;
          uy++
        ) {
          if (slot.grid[ux][uy].kind === 7 && island.money >= cost) {
            remaining--;
            fired++;
            island.money -= cost;
            const res = applyMissileImpact(
              ctx,
              island,
              tIsland,
              kind,
              x,
              y,
              stealth,
            );
            if (res === "hit") hits++;
            else if (res === "intercepted") intercepted++;
            else misses++;
          }
        }
      }
    }
  }

  if (fired === 0) {
    ctx.logEvent(
      {
        v: 1,
        kind: "missile.noBase",
        island: name,
        comId: kind,
      },
      id,
    );
    return 0;
  }

  ctx.logEvent(
    {
      v: 1,
      kind: "qhako.missileSummary",
      island: stealth ? undefined : name,
      target: tIsland.name,
      comId: kind,
      fired,
      hits,
      intercepted,
      misses,
    },
    id,
    target,
    stealth ? "late" : "public",
  );
  void turn;
  ctx.islandMemo[id].afMissile = 2;
  return 0;
}

export function runAutoMonsterMissile(
  ctx: TurnContext,
  island: Island.Island,
  rpx: number[],
  rpy: number[],
): void {
  if ((island.orderFlags & ORDER_FLAG_AUTO_MONSTER_MISSILE) === 0) return;
  const monsterPos = findMonsterOnIsland(island.lands);
  if (!monsterPos) return;
  const def = coms.coms.missileMGM;
  const mgmCost = coms.getEffectiveCommandCost(def);
  if (island.money < mgmCost) return;

  executeQhakoCombatCommand(
    ctx,
    island,
    {
      kind: def.id,
      target: island.id,
      x: monsterPos.mx,
      y: monsterPos.my,
      arg: 1,
    },
    mgmCost,
    rpx,
    rpy,
  );
}

export function checkPossessVictory(ctx: TurnContext, hako: Hakojima): void {
  if (settings.possessThreshold <= 0) return;
  for (const defender of hako.islands) {
    let totalLand = 0;
    const ownerCounts = new Map<number, number>();
    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        const cell = defender.lands[x][y];
        if (!isSeaKind(cell.kind, true)) {
          totalLand++;
          if (cell.nation && cell.nation !== defender.id) {
            ownerCounts.set(
              cell.nation,
              (ownerCounts.get(cell.nation) ?? 0) + 1,
            );
          }
        }
      }
    }
    if (totalLand <= 0) continue;
    for (const [attackerId, count] of ownerCounts) {
      const ratio = (count * 100) / totalLand;
      if (ratio >= settings.possessThreshold) {
        const attacker = hako.islands.find((i) => i.id === attackerId);
        if (!attacker) continue;
        const reward = Math.min(defender.money, 5000);
        defender.money -= reward;
        attacker.money = Math.min(settings.maxMoney, attacker.money + reward);
        attacker.rankPoint += 50;
        // 占有を解除
        for (let x = 0; x < settings.islandSize; x++) {
          for (let y = 0; y < settings.islandSize; y++) {
            if (defender.lands[x][y].nation === attackerId) {
              defender.lands[x][y].nation = 0;
            }
          }
        }
        ctx.logEvent(
          {
            v: 1,
            kind: "qhako.possessVictory",
            island: attacker.name,
            target: defender.name,
            ratio: Math.floor(ratio),
            reward,
          },
          attacker.id,
          defender.id,
        );
        break;
      }
    }
  }
}
