import coms from "../coms";
import type Hakojima from "../Hakojima";
import {
  countAround,
  encodeMonsterValue,
  HEX_RANGE_2,
  HEX_RANGE_3,
  HEX_RANGE_4,
  inBounds,
  isSeaKind,
  seaAround,
  shipSpec,
  stepHex,
} from "../hex";
import * as Island from "../Island";
import { parsePrize } from "../prize";
import settings from "../settings";
import { parseWeather } from "../weather";
import type { TurnContext } from "./context";
import {
  ORDER_FLAG_AUTO_MONSTER_MISSILE,
  ORDER_FLAG_KEEP_WEATHER_ABORT,
} from "./economy";
import {
  executeQhakoMissileUnified,
  isSss1Active,
  isSss2ActiveTurn,
  setSss1Active,
  setSss2ActiveTurn,
  superDamageQhako,
} from "./missile";

export { isSss1Active, isSss2ActiveTurn };

function isQhakoMissileId(kind: number): boolean {
  return kind >= 50 && kind <= 59;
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

function hasTargetOwnedAegisAround(
  lands: Island.Land[][],
  targetId: number,
  x: number,
  y: number,
  range: number,
): boolean {
  for (let i = 0; i < range; i++) {
    const { sx, sy } = stepHex(x, y, i);
    if (!inBounds(sx, sy)) continue;
    const cell = lands[sx][sy];
    if (cell.kind === Island.lands.AegisShip) {
      const spec = shipSpec(cell.value);
      if (spec.ownerId === targetId) {
        return true;
      }
    }
  }
  return false;
}

function applyTsunamiOnIsland(
  ctx: TurnContext,
  island: Island.Island,
  isBig = false,
): void {
  const lands = island.lands;
  ctx.logEvent(
    {
      v: 1,
      kind: "disaster.tsunamiStart",
      island: island.name,
    },
    island.id,
  );
  for (let x = 0; x < settings.islandSize; x++) {
    for (let y = 0; y < settings.islandSize; y++) {
      const cell = lands[x][y];
      const k = cell.kind;
      if (
        k === Island.lands.Sea ||
        k === Island.lands.Waste ||
        k === Island.lands.Plains ||
        k === Island.lands.Forest ||
        k === Island.lands.Mountain ||
        k === Island.lands.Monster ||
        k === Island.lands.KInora ||
        k === Island.lands.Hugecity ||
        k === Island.lands.Sbase ||
        k === Island.lands.Oil ||
        k === Island.lands.Breakwater ||
        k === Island.lands.SMonument ||
        (k >= 101 && k <= 116)
      ) {
        continue;
      }
      const seaCount = seaAround(lands, x, y, 7, false);
      if (seaCount <= 0) continue;
      const threshold = isBig ? seaCount * 2 : seaCount;
      if (ctx.random(12) < threshold) {
        ctx.logEvent(
          {
            v: 1,
            kind: "disaster.tsunamiHit",
            island: island.name,
            point: [x, y],
            landKind: k,
            landValue: cell.value,
          },
          island.id,
        );
        lands[x][y] = { kind: Island.lands.Waste, value: 0 };
      }
    }
  }
}

function applySpyEarthquake(
  ctx: TurnContext,
  tIsland: Island.Island,
  x: number,
  y: number,
): void {
  const lands = tIsland.lands;
  ctx.logEvent(
    {
      v: 1,
      kind: "disaster.earthquakeStart",
      island: tIsland.name,
    },
    tIsland.id,
  );

  // 海震源なら大津波連動 (Perl L5820-5885)
  if (inBounds(x, y) && isSeaKind(lands[x][y].kind)) {
    applyTsunamiOnIsland(ctx, tIsland, true);
  }

  for (let i = 0; i < HEX_RANGE_4; i++) {
    const { sx, sy } = stepHex(x, y, i);
    if (!inBounds(sx, sy)) continue;
    const cell = lands[sx][sy];
    const k = cell.kind;
    if (
      k !== Island.lands.Town &&
      k !== Island.lands.Slum &&
      k !== Island.lands.Haribote &&
      k !== Island.lands.Factory
    ) {
      continue;
    }
    const dist = i === 0 ? 0 : i < 7 ? 1 : i < 19 ? 2 : i < 37 ? 3 : 4;
    const damage = Math.max(10, (5 - dist) * 20);
    if (k === Island.lands.Haribote || cell.value <= damage) {
      ctx.logEvent(
        {
          v: 1,
          kind: "disaster.earthquakeHit",
          island: tIsland.name,
          point: [sx, sy],
          landKind: k,
          landValue: cell.value,
        },
        tIsland.id,
      );
      lands[sx][sy] = { kind: Island.lands.Waste, value: 0 };
    } else {
      cell.value -= damage;
      ctx.logEvent(
        {
          v: 1,
          kind: "disaster.earthquakeHit",
          island: tIsland.name,
          point: [sx, sy],
          landKind: k,
          landValue: cell.value,
        },
        tIsland.id,
      );
    }
  }
}

function isUnProtected(tIsland: Island.Island): boolean {
  return (
    tIsland.turnsu + tIsland.evil < settings.unProtectionTurns ||
    tIsland.evil === 0
  );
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
  let arg = command.arg;
  const id = island.id;
  const name = island.name;
  const turn = ctx.turn;

  // Perl hako-turn.cgi:886-919: 対象島あり攻撃系コマンド共通チェック（攻撃制限・SSS2・BF）
  const isTargetCombatCmd =
    kind === Commands.spyAgent.id ||
    kind === Commands.recon.id ||
    (kind === Commands.colonyDrop.id &&
      !((arg === 1 || arg === 2) && target === id)) ||
    kind === Commands.sendSMonster.id ||
    kind === Commands.manipulateMonster.id ||
    kind === Commands.manipulateMonsterST.id;

  if (!isDelayed && isTargetCombatCmd) {
    if (
      target !== id &&
      settings.attackRestrictTurn > 0 &&
      turn - island.startTurn <= settings.attackRestrictTurn
    ) {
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
    const targetIsl = ctx.getIsland(target);
    if (targetIsl) {
      if (target !== id && isSss2ActiveTurn(targetIsl, turn)) {
        ctx.logEvent(
          {
            v: 1,
            kind: "qhako.event",
            eventKey: "sss2Blocked",
            island: targetIsl.name,
            point: [x, y],
          },
          targetIsl.id,
          id,
        );
        return 1;
      }
      if (targetIsl.isBattleField || target > 90) {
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
    }
  }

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

  // 工作員派遣 (66): arg=0地震(3T後/海50%失敗), arg=1アルミ箔(1T後周囲2hexのみ1T無効), arg>=2即時食料20%減
  if (kind === Commands.spyAgent.id) {
    const tIsland = ctx.getIsland(target);
    if (!tIsland) return 0;
    if (!isDelayed) {
      if (isUnProtected(tIsland)) {
        ctx.logEvent(
          {
            v: 1,
            kind: "qhako.event",
            eventKey: "unProtected",
            island: name,
          },
          id,
          target,
        );
        return 0;
      }
      island.evil += 30;
      island.money -= cost;

      const emitSpyFail = (): number => {
        // Perl logSpyF: 失敗・阻止時は遅延ログを出力
        ctx.logEvent(
          {
            v: 1,
            kind: "qhako.event",
            eventKey: "spyFail",
            island: name,
            amount: arg,
          },
          id,
          target,
          "late",
        );
        return 1;
      };

      if (ctx.random(5) === 0) {
        return emitSpyFail();
      }
      if (
        countAround(tIsland.lands, x, y, Island.lands.Police, HEX_RANGE_3) > 0
      ) {
        return emitSpyFail();
      }
      if (
        inBounds(x, y) &&
        isSeaKind(tIsland.lands[x][y].kind) &&
        hasTargetOwnedAegisAround(tIsland.lands, target, x, y, HEX_RANGE_3)
      ) {
        return emitSpyFail();
      }

      if (arg === 0) {
        // 海上は50%で失敗
        if (
          inBounds(x, y) &&
          isSeaKind(tIsland.lands[x][y].kind) &&
          ctx.random(2) === 0
        ) {
          return emitSpyFail();
        }
        ctx.enqueueDelayedCommand({
          executeTurn: turn + 3,
          turn2: turn,
          islandId: id,
          kind,
          target,
          x,
          y,
          arg: 0,
          ...(command.tx !== undefined ? { tx: command.tx } : {}),
          ...(command.ty !== undefined ? { ty: command.ty } : {}),
        });
      } else if (arg === 1) {
        ctx.enqueueDelayedCommand({
          executeTurn: turn + 1,
          turn2: turn,
          islandId: id,
          kind,
          target,
          x,
          y,
          arg: 1,
          ...(command.tx !== undefined ? { tx: command.tx } : {}),
          ...(command.ty !== undefined ? { ty: command.ty } : {}),
        });
      } else {
        // arg >= 2: 即時相手食料20%減少
        const burned = Math.floor(tIsland.food * 0.2);
        tIsland.food = Math.max(0, tIsland.food - burned);
        ctx.logEvent(
          {
            v: 1,
            kind: "qhako.event",
            eventKey: "spyArson",
            island: tIsland.name,
            amount: burned,
          },
          target,
          undefined,
          "late",
        );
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
        "secret",
      );
      return 1;
    }

    // 遅延実行 (arg=0: 3T後地震 / arg=1: 1T後周囲2hexのみ1T防衛無効)
    if (arg === 0) {
      applySpyEarthquake(ctx, tIsland, x, y);
    } else if (arg === 1) {
      const tMemo = ctx.islandMemo[tIsland.id];
      if (tMemo) {
        for (let i = 0; i < HEX_RANGE_2; i++) {
          const pt = stepHex(x, y, i);
          if (inBounds(pt.sx, pt.sy)) {
            tMemo.foilHexes.add(`${pt.sx},${pt.sy}`);
          }
        }
      }
      ctx.logEvent(
        {
          v: 1,
          kind: "qhako.event",
          eventKey: "spyFoil",
          island: tIsland.name,
          point: [x, y],
        },
        target,
        undefined,
        "public",
      );
    }
    return 1;
  }

  // 偵察 (67): ターン消費(return 1)、37hex内の基地/森/防衛/ハリボテ/銀行/幽霊船/海賊船を看破
  if (kind === Commands.recon.id) {
    const tIsland = ctx.getIsland(target);
    if (!tIsland) return 0;
    if (isUnProtected(tIsland)) {
      ctx.logEvent(
        {
          v: 1,
          kind: "qhako.event",
          eventKey: "unProtected",
          island: name,
        },
        id,
        target,
      );
      return 0;
    }
    island.evil += 30;
    island.money -= cost;

    let baseCount = 0;
    // Perl hako-turn.cgi:1970-1984: 看破対象は Base/Sbase/Forest/Defence/Haribote/Bank/GhostShip/Pirate のみ (Deathtrap は対象外)
    for (let i = 0; i < HEX_RANGE_3; i++) {
      const { sx, sy } = stepHex(x, y, i);
      if (!inBounds(sx, sy)) continue;
      const cell = tIsland.lands[sx][sy];
      const tL = cell.kind;
      if (tL === Island.lands.Base || tL === Island.lands.Sbase) {
        baseCount++;
        ctx.logEvent(
          {
            v: 1,
            kind: "qhako.event",
            eventKey: "reconBase",
            island: tIsland.name,
            point: [sx, sy],
            amount: cell.value,
          },
          id,
          target,
          "secret",
        );
      } else if (tL === Island.lands.Haribote) {
        // Perl hako-turn.cgi:1974-1977: value === 0 はハリボテ防衛施設、value > 0 はハリボテいのらとして区別報告
        ctx.logEvent(
          {
            v: 1,
            kind: "qhako.event",
            eventKey: cell.value > 0 ? "reconHariboteInora" : "reconHaribote",
            island: tIsland.name,
            point: [sx, sy],
            amount: cell.value > 0 ? cell.value : tL,
          },
          id,
          target,
          "secret",
        );
      } else if (
        tL === Island.lands.Forest ||
        tL === Island.lands.Defence ||
        tL === Island.lands.Bank ||
        tL === Island.lands.GhostShip ||
        tL === Island.lands.Pirate
      ) {
        ctx.logEvent(
          {
            v: 1,
            kind: "qhako.event",
            eventKey: "reconSpot",
            island: tIsland.name,
            point: [sx, sy],
            amount: tL,
          },
          id,
          target,
          "secret",
        );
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
        traps: 0,
      },
      id,
      target,
      "secret",
    );
    return 1;
  }

  // コロニー落し (65)
  if (kind === Commands.colonyDrop.id) {
    // arg === 1: 自島 SSS1 即時発動 (Perl L2073-2078)
    if (arg === 1 && target === id && !isDelayed) {
      setSss1Active(island, true, turn);
      // Perl hako-turn.cgi:2076: SSS1 発動時は副作用として犯罪多発 (Crime = 1) を設定
      (island as Island.Island & { Crime?: number }).Crime = 1;
      island.money -= cost;
      ctx.logEvent(
        {
          v: 1,
          kind: "qhako.event",
          eventKey: "sss1",
          island: name,
        },
        id,
      );
      return 1;
    }
    // arg === 2: 自島 SSS2 1ターン後発動 (Perl L2079-2083, L4598-4603)
    if (arg === 2 && target === id) {
      if (!isDelayed) {
        island.money -= cost;
        ctx.enqueueDelayedCommand({
          executeTurn: turn + 1,
          turn2: turn,
          islandId: id,
          kind,
          target: id,
          x,
          y,
          arg: 2,
          ...(command.tx !== undefined ? { tx: command.tx } : {}),
          ...(command.ty !== undefined ? { ty: command.ty } : {}),
        });
        return 1;
      }
      setSss1Active(island, true, turn);
      setSss2ActiveTurn(island, turn);
      // Perl hako-turn.cgi:4602: SSS2 遅延発動時は副作用として犯罪多発 (Crime = 1) を設定
      (island as Island.Island & { Crime?: number }).Crime = 1;
      ctx.logEvent(
        {
          v: 1,
          kind: "qhako.event",
          eventKey: "sss2",
          island: name,
        },
        id,
      );
      return 1;
    }

    const tIsland = ctx.getIsland(target);
    if (!tIsland) return 0;

    if (!isDelayed) {
      // 宇宙賞 (bit 9 = 512) チェック (Perl L2086-2093)
      const parsedPrize = parsePrize(island.prize);
      if (!(parsedPrize.flags & 512)) {
        ctx.logEvent(
          {
            v: 1,
            kind: "qhako.event",
            eventKey: "noSpacePrize",
            island: name,
          },
          id,
        );
        return 0;
      }
      // 国連保護チェック (Perl L2096-2100: 自島撃ちも除外しない)
      if (isUnProtected(tIsland)) {
        ctx.logEvent(
          {
            v: 1,
            kind: "qhako.event",
            eventKey: "unProtected",
            island: name,
          },
          id,
          target,
        );
        return 0;
      }
      // 兵器200必須 (Perl L2140)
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
      // 標的島天候不順チェック (Perl L2142)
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
      island.evil += 200;
      // Perl hako-turn.cgi:2150, 2157: $arg = 0 にリセットし $HcomcolonyTurn 遅延で登録
      ctx.enqueueDelayedCommand({
        executeTurn: turn + settings.colonyDelayTurns,
        turn2: turn,
        islandId: id,
        kind,
        target,
        x,
        y,
        arg: 0,
        ...(command.tx !== undefined ? { tx: command.tx } : {}),
        ...(command.ty !== undefined ? { ty: command.ty } : {}),
      });
      return 1;
    }

    // SSS2発動中ならコロニー落しも無効化
    if (target !== id && isSss2ActiveTurn(tIsland, turn)) {
      ctx.logEvent(
        {
          v: 1,
          kind: "qhako.event",
          eventKey: "sss2Blocked",
          island: tIsland.name,
          point: [x, y],
        },
        tIsland.id,
        id,
      );
      return 1;
    }

    // 互換: 他島向け arg=1/2 かつ標的周囲2hexにSS防衛/防衛衛星がある場合の軽減
    let sssDefended = false;
    if ((arg === 1 || arg === 2) && target !== id) {
      let hasSsDefence =
        (tIsland.satellites[4] ?? 0) > 0 || (tIsland.satellites[2] ?? 0) > 0;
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
      // Perl SuperDamage + 津波併発 (tunami = 2)
      superDamageQhako(ctx, tIsland, x, y);
      applyTsunamiOnIsland(ctx, tIsland, false);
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

  // S怪獣派遣 (69)
  if (kind === Commands.sendSMonster.id) {
    const tIsland = ctx.getIsland(target);
    if (!tIsland) return 0;

    if (!isDelayed) {
      if (isUnProtected(tIsland)) {
        ctx.logEvent(
          {
            v: 1,
            kind: "qhako.event",
            eventKey: "unProtected",
            island: name,
          },
          id,
          target,
        );
        return 0;
      }
      // 建造禁止怪獣チェック (Perl L3232-3237)
      const isSurvivalUnrestricted =
        settings.gameMode === "survival" && turn > 100;
      if (
        !isSurvivalUnrestricted &&
        (arg > 30 || (arg >= 12 && arg <= 17) || arg === 23 || arg === 24)
      ) {
        ctx.logEvent(
          {
            v: 1,
            kind: "qhako.event",
            eventKey: "invalidSMonster",
            island: name,
            amount: arg,
          },
          id,
        );
        return 0;
      }
      // 兵器200必須 (Perl L3238-3243)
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
      island.weapon -= 200;
      if (id !== target) {
        island.evil += 40;
      }
      island.money -= cost;
      ctx.logEvent(
        {
          v: 1,
          kind: "command.sendMonster",
          island: name,
          target: tIsland.name,
        },
        id,
        target,
      );
      ctx.enqueueDelayedCommand({
        executeTurn: turn + 2,
        turn2: turn,
        islandId: id,
        kind,
        target,
        x,
        y,
        arg,
        ...(command.tx !== undefined ? { tx: command.tx } : {}),
        ...(command.ty !== undefined ? { ty: command.ty } : {}),
      });
      return 1;
    }

    // 遅延到着: 指定怪獣ID (arg) を保持して対象島へ1体配置
    const maxKind = Math.max(0, settings.monsterBHP.length - 1);
    const monsterKind = Math.max(0, Math.min(maxKind, arg));
    const bhp = settings.monsterBHP[monsterKind] ?? 2;
    const dhp = settings.monsterDHP[monsterKind] ?? 1;
    const hp = bhp + (dhp > 0 ? ctx.random(dhp) : 0);
    const totalPoints = settings.islandSize * settings.islandSize;
    let placed = false;
    for (let i = 0; i < totalPoints; i++) {
      const px = rpx[i];
      const py = rpy[i];
      const c = tIsland.lands[px][py];
      if (
        !isSeaKind(c.kind) &&
        c.kind !== Island.lands.Mountain &&
        c.kind !== Island.lands.Hugecity &&
        c.kind !== Island.lands.Monster &&
        c.kind !== Island.lands.KInora
      ) {
        tIsland.lands[px][py] = {
          kind: Island.lands.Monster,
          value: encodeMonsterValue(monsterKind, hp),
        };
        placed = true;
        break;
      }
    }
    if (!placed) {
      ctx.islandMemo[tIsland.id].monstersend += 1;
    }
    ctx.logEvent(
      {
        v: 1,
        kind: "qhako.event",
        eventKey: "sendSMonsterArrive",
        island: name,
        amount: monsterKind,
      },
      id,
      target,
    );
    return 1;
  }

  // 怪獣操作 (70) / ST怪獣操作 (71)
  if (
    kind === Commands.manipulateMonster.id ||
    kind === Commands.manipulateMonsterST.id
  ) {
    const tIsland = ctx.getIsland(target);
    if (!tIsland) return 0;

    if (arg < 1) {
      arg = 1;
    } else if (arg >= 7) {
      arg = 6;
    }

    // 対象島の既存怪獣を指定座標(tx,ty)または方角(arg)へ操縦（失敗時は資金先引きしない）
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
      const nextPt = stepHex(srcX, srcY, arg);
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
    if (!isDelayed) {
      island.money -= cost;
    }
    (tIsland as Island.Island & { manipulate?: number }).manipulate = arg;
    tIsland.lands[destX][destY] = {
      kind: Island.lands.Monster,
      value: mCell.value,
    };
    tIsland.lands[srcX][srcY] = { kind: Island.lands.Waste, value: 0 };

    // command.sendMonster の誤用を解消し、ST怪獣操作は機密＋遅延の2本立て（遅延ログに攻撃側 id を残さない）
    if (kind === Commands.manipulateMonsterST.id) {
      ctx.logEvent(
        {
          v: 1,
          kind: "qhako.event",
          eventKey: "manipulateMonsterST",
          island: name,
          amount: arg,
        },
        id,
        target,
        "secret",
      );
      ctx.logEvent(
        {
          v: 1,
          kind: "qhako.event",
          eventKey: "manipulateMonsterST",
          island: tIsland.name,
          amount: arg,
        },
        target,
        undefined,
        "late",
      );
    } else {
      ctx.logEvent(
        {
          v: 1,
          kind: "qhako.event",
          eventKey: "manipulateMonster",
          island: name,
          amount: arg,
        },
        id,
        target,
        "public",
      );
    }
    return 1;
  }

  if (!isQhakoMissileId(kind)) {
    return null;
  }

  // 追加ミサイル10種は統一ミサイルエンジンへ委譲
  return executeQhakoMissileUnified(
    ctx,
    island,
    kind,
    target,
    x,
    y,
    arg,
    cost,
    rpx,
    rpy,
  );
}

export function runAutoMonsterMissile(
  ctx: TurnContext,
  island: Island.Island,
  rpx: number[],
  rpy: number[],
): boolean {
  if ((island.orderFlags & ORDER_FLAG_AUTO_MONSTER_MISSILE) === 0) {
    return false;
  }
  // Perl hako-turn.cgi:844: 海獣掃討艇による特殊SPP(200)が先頭のときは割り込まない
  if (island.commands[0]?.kind === 200) {
    return false;
  }
  const monsterPos = findMonsterOnIsland(island.lands);
  if (!monsterPos) return false;
  const def = coms.coms.missileMGM;
  const mgmCost = coms.getEffectiveCommandCost(def, ctx.warMode);
  if (island.money < mgmCost) return false;

  const prevAfMissile = ctx.islandMemo[island.id]?.afMissile ?? 0;
  const prevMissileA = island.missileA;
  const result = executeQhakoCombatCommand(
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
  // executeQhakoMissileUnified は MGM 発射成功時に afMissile=2 / missileA++ かつ return 0 を返すため、
  // 発射成立時は強制怪獣誘導弾によるターン消費 (true) とみなす
  return (
    (result !== null && result !== 0) ||
    (ctx.islandMemo[island.id]?.afMissile ?? 0) > prevAfMissile ||
    island.missileA > prevMissileA
  );
}

// 占有勝敗 (Perl hako-turn.cgi L9875-9925)
export function checkPossessVictory(ctx: TurnContext, hako: Hakojima): void {
  if (settings.possessThreshold <= 0) return;
  const totalPoints = settings.islandSize * settings.islandSize;

  for (const defender of hako.islands) {
    let totalLand = 0;
    let unoccupied = 0;
    const ownerCounts = new Map<number, number>();

    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        const cell = defender.lands[x][y];
        const nation = cell.nation ?? 0;
        if (nation > 0 && nation !== defender.id) {
          ownerCounts.set(nation, (ownerCounts.get(nation) ?? 0) + 1);
        } else {
          unoccupied++;
        }
        if (!isSeaKind(cell.kind, true)) {
          totalLand++;
        }
      }
    }
    if (ownerCounts.size === 0) continue;

    const sortedOwners = [...ownerCounts.entries()].sort((a, b) => b[1] - a[1]);
    const [topAttackerId, topCount] = sortedOwners[0];
    const landRatio = totalLand > 0 ? (topCount * 100) / totalLand : 0;
    const boardRatio = Math.floor((topCount * 10000) / totalPoints + 0.5) / 100;

    // Perl 基準: 自島未占有マス数 < possessThreshold (互換: 陸地占有率 >= possessThreshold も許容)
    const triggered =
      unoccupied < settings.possessThreshold ||
      (totalLand > 0 && landRatio >= settings.possessThreshold);
    if (!triggered) continue;

    const winner = hako.islands.find((i) => i.id === topAttackerId);
    if (!winner) continue;

    // 勝利報酬: 資金99999 / 食料99999 / 兵器9999 / evil=20000(保護国外) / 順位点+50
    const rewardMoney = 99999;
    winner.money = Math.min(settings.maxMoney, winner.money + rewardMoney);
    winner.food = Math.min(settings.maxFood, winner.food + 99999);
    winner.weapon = Math.min(settings.maxWeapon, winner.weapon + 9999);
    if (winner.evil > 0) {
      winner.evil = 20000;
    }
    winner.rankPoint += 50;

    // 敗北島の武装放棄 (防衛施設・ミサイル基地・土管→花、海底基地→海) + 全マス nation=0 + 国連保護化 (evil=0)
    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        const cell = defender.lands[x][y];
        cell.nation = 0;
        if (
          cell.kind === Island.lands.Defence ||
          cell.kind === Island.lands.Base ||
          cell.kind === Island.lands.Dokan
        ) {
          defender.lands[x][y] = {
            kind: Island.lands.Flower,
            value: ctx.random(13) + 1,
            nation: 0,
          };
        } else if (cell.kind === Island.lands.Sbase) {
          defender.lands[x][y] = {
            kind: Island.lands.Sea,
            value: 0,
            kind2: Island.lands.Sea,
            value2: 0,
            nation: 0,
          };
        }
      }
    }
    defender.evil = 0;

    ctx.logEvent(
      {
        v: 1,
        kind: "qhako.possessVictory",
        island: winner.name,
        target: defender.name,
        ratio: Math.floor(Math.max(landRatio, boardRatio)),
        reward: rewardMoney,
      },
      winner.id,
      defender.id,
    );
    ctx.logEvent(
      {
        v: 1,
        kind: "qhako.event",
        eventKey: "possessDisarm",
        island: defender.name,
      },
      defender.id,
    );
  }
}
