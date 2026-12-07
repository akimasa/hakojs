import coms from "../coms";
import { countAround, inBounds, isSeaKind, seaAround } from "../hex";
import * as Island from "../Island";
import { formatPrize, parsePrize } from "../prize";
import settings from "../settings";
import { parseWeather } from "../weather";
import type { TurnContext } from "./context";
import { ORDER_FLAG_KEEP_WEATHER_ABORT } from "./economy";

const PRESENT_LAND_MAP: readonly Island.lands[] = [
  Island.lands.Stadium, // 0
  Island.lands.Amusement, // 1
  Island.lands.Casino, // 2
  Island.lands.Park, // 3
  Island.lands.School, // 4
  Island.lands.Dome, // 5
  Island.lands.Airport, // 6
  Island.lands.Zoo, // 7
  Island.lands.Bigcity, // 8
  Island.lands.Expo, // 9
];

function deductCommandCost(island: Island.Island, cost: number): void {
  if (cost > 0) {
    island.money -= cost;
  } else if (cost < 0) {
    island.food -= -cost;
  }
}

function isBuildableGround(kind: Island.lands): boolean {
  return kind === Island.lands.Plains || kind === Island.lands.Town;
}

export function executeQhakoCommand(
  ctx: TurnContext,
  island: Island.Island,
  command: Island.Command,
  cost: number,
): number | null {
  const Commands = coms.coms;
  const { kind, target, x, y } = command;
  const arg = command.arg;
  const tx = command.tx ?? 0;
  const ty = command.ty ?? 0;
  const id = island.id;
  const name = island.name;
  const turn = ctx.turn;
  const point: [number, number] = [x, y];
  const cell = island.lands[x]?.[y];
  if (!cell) return 0;
  const landKind = cell.kind;
  const lv = cell.value;

  if (kind === Commands.reclaim2.id) {
    if (
      landKind !== Island.lands.Sea &&
      landKind !== Island.lands.Oil &&
      landKind !== Island.lands.Sbase
    ) {
      ctx.logData.logLandFail({
        id,
        name,
        comId: kind,
        landKind,
        landValue: lv,
        point,
        turn,
      });
      return 0;
    }
    const seaCount =
      countAround(island.lands, x, y, Island.lands.Sea, 7) +
      countAround(island.lands, x, y, Island.lands.Oil, 7) +
      countAround(island.lands, x, y, Island.lands.Sbase, 7);
    if (seaCount === 7) {
      ctx.logEvent(
        {
          v: 1,
          kind: "command.cancel.noLandAround",
          island: name,
          comId: kind,
          point,
        },
        id,
      );
      return 0;
    }
    island.lands[x][y] = { kind: Island.lands.Waste, value: 0 };
    island.area++;
    deductCommandCost(island, cost);
    ctx.islandMemo[id].prepare2 += 4;
    ctx.logData.logLandSuc({ id, name, comId: kind, point, turn });
    return 0;
  }

  if (kind === Commands.destroy2.id) {
    if (
      landKind === Island.lands.Sbase ||
      landKind === Island.lands.Oil ||
      landKind === Island.lands.Monster
    ) {
      ctx.logData.logLandFail({
        id,
        name,
        comId: kind,
        landKind,
        landValue: lv,
        point,
        turn,
      });
      return 0;
    }
    if (!isSeaKind(landKind, true)) {
      island.area = Math.max(0, island.area - 1);
    }
    island.lands[x][y] = { kind: Island.lands.Sea, value: 0 };
    deductCommandCost(island, cost);
    ctx.islandMemo[id].prepare2 += 4;
    ctx.logData.logLandSuc({ id, name, comId: kind, point, turn });
    return 0;
  }

  if (kind === Commands.search.id) {
    const units = Math.max(1, Math.min(10, arg || 1));
    const maxAffordable = cost > 0 ? Math.floor(island.money / cost) : units;
    const p = Math.max(1, Math.min(units, maxAffordable));
    const budget = p * cost;
    island.money = Math.max(0, island.money - budget);
    ctx.islandMemo[id].prepare2 += p;
    if (
      landKind === Island.lands.Plains ||
      landKind === Island.lands.Town ||
      (landKind === Island.lands.Waste && lv <= 1)
    ) {
      const q = ctx.random(1000);
      if (q < 3 * p) {
        island.lands[x][y] = { kind: Island.lands.Seisei, value: 30 };
        ctx.logData.logLandSuc({ id, name, comId: kind, point, turn });
      } else if (q < 17 * p) {
        island.lands[x][y] = { kind: Island.lands.Seisei, value: 10 };
        ctx.logData.logLandSuc({ id, name, comId: kind, point, turn });
      } else if (q < 50 * p) {
        island.lands[x][y] = { kind: Island.lands.Seisei, value: 5 };
        ctx.logData.logLandSuc({ id, name, comId: kind, point, turn });
      } else if (q < 70 * p) {
        island.lands[x][y] = { kind: Island.lands.Mountain, value: 201 };
        ctx.logData.logLandSuc({ id, name, comId: kind, point, turn });
      } else if (q < 120 * p) {
        const found = 300 + ctx.random(701) * p;
        island.money = Math.min(settings.maxMoney, island.money + found);
        ctx.logEvent(
          {
            v: 1,
            kind: "command.maizo",
            island: name,
            comId: kind,
            amount: found,
          },
          id,
        );
      } else {
        ctx.logEvent(
          {
            v: 1,
            kind: "command.oilNotFound",
            island: name,
            comId: kind,
            point,
            budget,
          },
          id,
        );
      }
    } else if (
      landKind === Island.lands.Sea &&
      lv === 0 &&
      ctx.random(100) < 25
    ) {
      island.lands[x][y] = { kind: Island.lands.Oil, value: 0 };
      ctx.logEvent(
        {
          v: 1,
          kind: "command.oilFound",
          island: name,
          comId: kind,
          point,
          budget,
        },
        id,
      );
    } else {
      ctx.logEvent(
        {
          v: 1,
          kind: "command.oilNotFound",
          island: name,
          comId: kind,
          point,
          budget,
        },
        id,
      );
    }
    return 1;
  }

  if (kind === Commands.pioneer.id) {
    if (landKind !== Island.lands.Plains) {
      ctx.logData.logLandFail({
        id,
        name,
        comId: kind,
        landKind,
        landValue: lv,
        point,
        turn,
      });
      return 0;
    }
    island.lands[x][y] = { kind: Island.lands.Town, value: 1 };
    deductCommandCost(island, cost);
    ctx.logData.logLandSuc({ id, name, comId: kind, point, turn });
    return 1;
  }

  if (kind === Commands.emigration.id) {
    const tIsland = ctx.getIsland(target);
    if (!tIsland || island.pop < 200) {
      ctx.logEvent(
        {
          v: 1,
          kind: "command.cancel.noTarget",
          island: name,
          comId: kind,
        },
        id,
      );
      return 0;
    }
    deductCommandCost(island, cost);
    const moved = Math.min(50, island.pop - 100);
    if (moved > 0) {
      for (let px = 0; px < settings.islandSize; px++) {
        for (let py = 0; py < settings.islandSize; py++) {
          if (tIsland.lands[px][py].kind === Island.lands.Plains) {
            tIsland.lands[px][py] = { kind: Island.lands.Town, value: moved };
            ctx.logEvent(
              {
                v: 1,
                kind: "qhako.event",
                eventKey: "emigration",
                island: name,
                amount: moved,
              },
              id,
            );
            return 1;
          }
        }
      }
    }
    return 1;
  }

  if (kind === Commands.buildPresent.id) {
    if (!isBuildableGround(landKind)) {
      ctx.logData.logLandFail({
        id,
        name,
        comId: kind,
        landKind,
        landValue: lv,
        point,
        turn,
      });
      return 0;
    }
    const slot = arg % PRESENT_LAND_MAP.length;
    if ((island.presents[slot] ?? 0) <= 0) {
      return 0;
    }
    island.presents[slot]--;
    island.lands[x][y] = { kind: PRESENT_LAND_MAP[slot], value: 100 };
    deductCommandCost(island, cost);
    ctx.logData.logLandSuc({ id, name, comId: kind, point, turn });
    return 1;
  }

  if (kind === Commands.aidPresent.id) {
    const tIsland = ctx.getIsland(target);
    const slot = arg % PRESENT_LAND_MAP.length;
    if (!tIsland || (island.presents[slot] ?? 0) <= 0) {
      return 0;
    }
    island.presents[slot]--;
    tIsland.presents[slot] = (tIsland.presents[slot] ?? 0) + 1;
    ctx.logEvent(
      {
        v: 1,
        kind: "qhako.event",
        eventKey: "aidPresent",
        island: name,
        amount: slot,
      },
      id,
      target,
    );
    return 0;
  }

  if (kind === Commands.rocket.id) {
    if (!isBuildableGround(landKind) && landKind !== Island.lands.Monument) {
      ctx.logData.logLandFail({
        id,
        name,
        comId: kind,
        landKind,
        landValue: lv,
        point,
        turn,
      });
      return 0;
    }
    deductCommandCost(island, cost);
    if (landKind === Island.lands.Monument && lv >= 12 && lv < 18) {
      const nextLv = lv + 1;
      island.lands[x][y].value = nextLv;
      ctx.logEvent(
        {
          v: 1,
          kind: "qhako.rocket",
          island: name,
          level: nextLv - 11,
          launched: false,
          reward: 0,
        },
        id,
      );
    } else if (landKind === Island.lands.Monument && lv >= 18) {
      // 天候不順 ($wkind > 1: 曇り/濃霧/雨/豪雨) はロケット打上げ中止（Perl L1462 準拠）
      const weather = parseWeather(island.weather);
      if (weather.today > 1) {
        island.money = Math.min(settings.maxMoney, island.money + cost);
        ctx.logEvent(
          {
            v: 1,
            kind: "qhako.event",
            eventKey: "weatherAbort",
            island: name,
            point,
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
      // Lv7 からロケット打ち上げ成功 + 宇宙賞 (bit 9) 付与
      island.lands[x][y] = { kind: Island.lands.Monument, value: 11 };
      island.rocketLevel++;
      const reward = 10000;
      island.money = Math.min(settings.maxMoney, island.money + reward);
      ctx.addPrizeMoney?.(id, reward);
      const parsedPrize = parsePrize(island.prize);
      parsedPrize.flags |= 1 << 9;
      island.prize = formatPrize(parsedPrize);
      ctx.logEvent(
        {
          v: 1,
          kind: "qhako.rocket",
          island: name,
          level: 7,
          launched: true,
          reward,
        },
        id,
      );
    } else {
      island.lands[x][y] = { kind: Island.lands.Monument, value: 12 };
      ctx.logEvent(
        {
          v: 1,
          kind: "qhako.rocket",
          island: name,
          level: 1,
          launched: false,
          reward: 0,
        },
        id,
      );
    }
    return 1;
  }

  if (kind === Commands.warp.id) {
    if (!isBuildableGround(landKind)) {
      ctx.logData.logLandFail({
        id,
        name,
        comId: kind,
        landKind,
        landValue: lv,
        point,
        turn,
      });
      return 0;
    }
    if (arg === 0) {
      // Perl原本準拠: arg=0 は転送先島IDを value に持つ転移装置
      const destIslandId = target > 0 ? target : id;
      if (!ctx.getIsland(destIslandId)) {
        return 0;
      }
      island.lands[x][y] = { kind: Island.lands.Warp, value: destIslandId };
      // 自島かつ有効な第2座標が別マスに指定されていれば転移先装置も配置（互換補助）
      if (
        destIslandId === id &&
        inBounds(tx, ty) &&
        (tx !== x || ty !== y) &&
        isBuildableGround(island.lands[tx][ty].kind)
      ) {
        island.lands[tx][ty] = { kind: Island.lands.WarpR, value: 1 };
      }
    } else {
      // Perl原本準拠: arg!=0 は転移先装置（value=方角）
      island.lands[x][y] = { kind: Island.lands.WarpR, value: arg };
    }
    deductCommandCost(island, cost);
    ctx.logData.logLandSuc({ id, name, comId: kind, point, turn });
    return 1;
  }

  if (
    kind === Commands.breakwater.id ||
    kind === Commands.scity.id ||
    kind === Commands.sfarm.id ||
    kind === Commands.smonument.id
  ) {
    // Perl hako-turn.cgi L1655: 海底施設建設は濃霧/雨/豪雨 ($wkind > 2) で中止
    if (parseWeather(island.weather).today > 2) {
      ctx.logEvent(
        {
          v: 1,
          kind: "qhako.event",
          eventKey: "weatherAbort",
          island: name,
          point,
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
  }

  if (kind === Commands.breakwater.id) {
    if (landKind !== Island.lands.Sea) {
      ctx.logData.logLandFail({
        id,
        name,
        comId: kind,
        landKind,
        landValue: lv,
        point,
        turn,
      });
      return 0;
    }
    island.lands[x][y] = { kind: Island.lands.Breakwater, value: 0 };
    deductCommandCost(island, cost);
    ctx.logData.logLandSuc({ id, name, comId: kind, point, turn });
    return 1;
  }

  if (kind === Commands.scity.id || kind === Commands.sfarm.id) {
    if (landKind !== Island.lands.Sea) {
      ctx.logData.logLandFail({
        id,
        name,
        comId: kind,
        landKind,
        landValue: lv,
        point,
        turn,
      });
      return 0;
    }
    island.lands[x][y] = {
      kind: Island.lands.Sea,
      value: lv,
      kind2: kind === Commands.scity.id ? Island.lands.Town : Island.lands.Farm,
      value2: 10,
    };
    deductCommandCost(island, cost);
    ctx.logData.logLandSuc({ id, name, comId: kind, point: "hidden", turn });
    return 1;
  }

  if (kind === Commands.smonument.id) {
    if (landKind !== Island.lands.Sea) {
      return 0;
    }
    island.lands[x][y] = { kind: Island.lands.SMonument, value: arg % 2 };
    deductCommandCost(island, cost);
    ctx.logData.logLandSuc({ id, name, comId: kind, point, turn });
    return 1;
  }

  if (kind === Commands.deathtrap.id) {
    if (landKind === Island.lands.Sea) {
      island.lands[x][y] = { kind: Island.lands.Oil, value: 6 };
    } else if (landKind === Island.lands.Deathtrap) {
      island.lands[x][y].value = Math.min(3, Math.max(1, lv) + 1);
    } else if (isBuildableGround(landKind)) {
      island.lands[x][y] = { kind: Island.lands.Deathtrap, value: 1 };
    } else {
      return 0;
    }
    deductCommandCost(island, cost);
    ctx.logData.logLandSuc({ id, name, comId: kind, point: "hidden", turn });
    return 1;
  }

  if (kind === Commands.bank.id) {
    if (landKind !== Island.lands.Bank && !isBuildableGround(landKind)) {
      ctx.logData.logLandFail({
        id,
        name,
        comId: kind,
        landKind,
        landValue: lv,
        point,
        turn,
      });
      return 0;
    }
    const units = Math.max(1, arg || 1);
    const maxUnits = cost > 0 ? Math.floor(island.money / cost) : units;
    const p = Math.max(1, Math.min(units, maxUnits));
    const totalCost = p * cost;
    island.money = Math.max(0, island.money - totalCost);
    if (landKind === Island.lands.Bank) {
      island.lands[x][y].value = Math.min(200, lv + p);
    } else {
      island.lands[x][y] = { kind: Island.lands.Bank, value: Math.min(200, p) };
    }
    ctx.logData.logLandSuc({ id, name, comId: kind, point: "hidden", turn });
    return 1;
  }

  if (kind === Commands.port.id) {
    if (landKind !== Island.lands.Port && !isBuildableGround(landKind)) {
      ctx.logData.logLandFail({
        id,
        name,
        comId: kind,
        landKind,
        landValue: lv,
        point,
        turn,
      });
      return 0;
    }
    if (seaAround(island.lands, x, y, 7) === 0) {
      ctx.logData.logLandFail({
        id,
        name,
        comId: kind,
        landKind,
        landValue: lv,
        point,
        turn,
      });
      return 0;
    }
    if (landKind === Island.lands.Port) {
      island.lands[x][y].value = Math.min(200, lv + 20);
    } else {
      island.lands[x][y] = { kind: Island.lands.Port, value: 40 };
    }
    deductCommandCost(island, cost);
    ctx.logData.logLandSuc({ id, name, comId: kind, point, turn });
    if (arg > 1) {
      island.commands.unshift({
        kind,
        target,
        x,
        y,
        arg: arg - 1,
        tx: command.tx,
        ty: command.ty,
      });
      if (island.commands.length > settings.commandMax) {
        island.commands.length = settings.commandMax;
      }
    }
    return 1;
  }

  if (kind === Commands.myhome.id) {
    if (landKind === Island.lands.Myhome) {
      island.lands[x][y].value = Math.min(12, lv + 3);
    } else {
      let hasMyhome = false;
      for (let mx = 0; mx < settings.islandSize && !hasMyhome; mx++) {
        for (let my = 0; my < settings.islandSize; my++) {
          if (island.lands[mx][my].kind === Island.lands.Myhome) {
            hasMyhome = true;
            break;
          }
        }
      }
      if (hasMyhome || !isBuildableGround(landKind)) {
        return 0;
      }
      island.lands[x][y] = { kind: Island.lands.Myhome, value: 0 };
    }
    deductCommandCost(island, cost);
    ctx.logData.logLandSuc({ id, name, comId: kind, point, turn });
    return 1;
  }

  // 単一地形建設コマンド群
  const simpleBuilds: Readonly<
    Record<
      number,
      { land: Island.lands; initVal: number; stepVal?: number; maxVal?: number }
    >
  > = {
    [Commands.tower.id]: {
      land: Island.lands.Tower,
      initVal: 20,
      stepVal: 20,
      maxVal: 200,
    },
    [Commands.seisei.id]: {
      land: Island.lands.Seisei,
      initVal: 20,
      stepVal: 20,
      maxVal: 200,
    },
    [Commands.fireStation.id]: {
      land: Island.lands.Fire,
      initVal: 0,
      stepVal: 5,
      maxVal: 20,
    },
    [Commands.windmill.id]: { land: Island.lands.Windmill, initVal: 0 },
    [Commands.police.id]: { land: Island.lands.Police, initVal: 0 },
    [Commands.hospital.id]: { land: Island.lands.Hospital, initVal: 0 },
    [Commands.flower.id]: {
      land: Island.lands.Flower,
      initVal: ctx.random(13) + 1,
    },
    [Commands.trump.id]: { land: Island.lands.Trump, initVal: 0 },
  };
  const buildSpec = simpleBuilds[kind];
  if (buildSpec) {
    if (landKind === buildSpec.land && buildSpec.stepVal && buildSpec.maxVal) {
      island.lands[x][y].value = Math.min(
        buildSpec.maxVal,
        lv + buildSpec.stepVal,
      );
    } else if (isBuildableGround(landKind)) {
      island.lands[x][y] = {
        kind: buildSpec.land,
        value: buildSpec.initVal,
      };
    } else {
      ctx.logData.logLandFail({
        id,
        name,
        comId: kind,
        landKind,
        landValue: lv,
        point,
        turn,
      });
      return 0;
    }
    deductCommandCost(island, cost);
    ctx.logData.logLandSuc({ id, name, comId: kind, point, turn });
    if (kind === Commands.tower.id && arg > 1) {
      island.commands.unshift({
        kind,
        target,
        x,
        y,
        arg: arg - 1,
        tx: command.tx,
        ty: command.ty,
      });
      if (island.commands.length > settings.commandMax) {
        island.commands.length = settings.commandMax;
      }
    }
    return 1;
  }

  // 資源売却・援助コマンド (101..106)
  const resourceOps: Readonly<
    Record<
      number,
      {
        resource: "ore" | "oil" | "weapon";
        action: "sell" | "aid";
        rate: number;
      }
    >
  > = {
    [Commands.sellOre.id]: { resource: "ore", action: "sell", rate: 5 },
    [Commands.aidOre.id]: { resource: "ore", action: "aid", rate: 1 },
    [Commands.sellOil.id]: { resource: "oil", action: "sell", rate: 5 },
    [Commands.aidOil.id]: { resource: "oil", action: "aid", rate: 1 },
    [Commands.sellWeapon.id]: { resource: "weapon", action: "sell", rate: 10 },
    [Commands.aidWeapon.id]: { resource: "weapon", action: "aid", rate: 1 },
  };
  const resOp = resourceOps[kind];
  if (resOp) {
    const units = arg === 0 ? 10 : arg * 10;
    const available = island[resOp.resource];
    const amount = Math.min(units, available);
    if (amount <= 0) return 0;

    if (resOp.action === "sell") {
      island[resOp.resource] -= amount;
      island.money = Math.min(
        settings.maxMoney,
        island.money + amount * resOp.rate,
      );
      ctx.logEvent(
        {
          v: 1,
          kind: "qhako.resourceTrade",
          island: name,
          resource: resOp.resource,
          action: "sell",
          amount,
        },
        id,
      );
      return 0;
    }

    if (settings.aidMinPop > 0 && island.pop < settings.aidMinPop) {
      ctx.logEvent(
        {
          v: 1,
          kind: "command.cancel.noTarget",
          island: name,
          comId: kind,
        },
        id,
      );
      return 0;
    }
    const tIsland = ctx.getIsland(target);
    if (!tIsland || tIsland.isBattleField || tIsland.id > 90) {
      return 0;
    }
    island[resOp.resource] -= amount;
    tIsland[resOp.resource] += amount;
    ctx.logEvent(
      {
        v: 1,
        kind: "qhako.resourceTrade",
        island: name,
        target: tIsland.name,
        resource: resOp.resource,
        action: "aid",
        amount,
      },
      id,
      target,
    );
    return 0;
  }

  // 資源購入コマンド (107..109)
  const buyOps: Readonly<
    Record<
      number,
      {
        resource: "ore" | "oil" | "weapon";
        unitCost: number;
        maxCap: number;
      }
    >
  > = {
    [Commands.buyOre.id]: {
      resource: "ore",
      unitCost: 2,
      maxCap: settings.maxOre,
    },
    [Commands.buyOil.id]: {
      resource: "oil",
      unitCost: 5,
      maxCap: settings.maxOil,
    },
    [Commands.buyWeapon.id]: {
      resource: "weapon",
      unitCost: 24,
      maxCap: settings.maxWeapon,
    },
  };
  const buyOp = buyOps[kind];
  if (buyOp) {
    if (settings.disableBuyCommand) {
      return 0;
    }
    const units = arg === 0 ? 1 : arg;
    const totalCost = units * buyOp.unitCost;
    if (island.money < totalCost) {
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
    island.money -= totalCost;
    island[buyOp.resource] = Math.min(
      buyOp.maxCap,
      island[buyOp.resource] + units,
    );
    ctx.logEvent(
      {
        v: 1,
        kind: "qhako.resourceTrade",
        island: name,
        resource: buyOp.resource,
        action: "buy",
        amount: units,
      },
      id,
    );
    return 1;
  }

  // 降伏コマンド (144): 対象島へ降伏・賠償金支払・占有解除
  if (kind === Commands.surrender.id) {
    const tIsland = ctx.getIsland(target);
    if (!tIsland || tIsland.id === id) {
      return 0;
    }
    const payment = Math.min(5000, Math.floor(island.money / 2));
    island.money = Math.max(0, island.money - payment);
    tIsland.money = Math.min(settings.maxMoney, tIsland.money + payment);
    tIsland.rankPoint += 30;
    for (let sx = 0; sx < settings.islandSize; sx++) {
      for (let sy = 0; sy < settings.islandSize; sy++) {
        if (island.lands[sx][sy].nation === tIsland.id) {
          island.lands[sx][sy].nation = 0;
        }
      }
    }
    ctx.logEvent(
      {
        v: 1,
        kind: "qhako.event",
        eventKey: "surrender",
        island: name,
        amount: payment,
      },
      id,
      tIsland.id,
    );
    return 1;
  }

  return null;
}
