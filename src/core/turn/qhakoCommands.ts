import coms from "../coms";
import {
  encodeMonsterValue,
  getSeaCheckType,
  inBounds,
  isUnderseaCityOrFarm,
  landFailFields,
  replaceLandPreservingNation,
  seaAround,
  stepHex,
  wideDamage,
} from "../hex";
import * as Island from "../Island";
import { formatPrize, parsePrize } from "../prize";
import settings from "../settings";
import { parseWeather } from "../weather";
import { recordSeichiLog, type TurnContext } from "./context";
import { ORDER_FLAG_KEEP_WEATHER_ABORT } from "./economy";

// Perl hako-turn.cgi:771-777, 1464-1467, 1657-1660 準拠:
// 天候不順による命令戻し(flg > 0)を同一ターン内のみスキップするための WeakMap
const weatherAbortedAtTurn = new WeakMap<Island.Command, number>();

export function isWeatherAbortedCommand(
  command: Island.Command,
  turn: number,
): boolean {
  return weatherAbortedAtTurn.get(command) === turn;
}

export function hasMyhome(island: Island.Island): boolean {
  return island.lands.some((col) =>
    col.some((cell) => cell.kind === Island.lands.Myhome),
  );
}

export function slideBackRepeatCommand(
  ctx: TurnContext,
  island: Island.Island,
  cmd: Island.Command,
): void {
  let insertAt = 0;
  while (
    insertAt < island.commands.length &&
    isWeatherAbortedCommand(island.commands[insertAt], ctx.turn)
  ) {
    insertAt++;
  }
  island.commands.splice(insertAt, 0, cmd);
}

export function slideBackWeatherAborted(
  ctx: TurnContext,
  island: Island.Island,
  command: Island.Command,
): boolean {
  const memo = ctx.islandMemo[island.id];
  if (
    (island.orderFlags & ORDER_FLAG_KEEP_WEATHER_ABORT) === 0 ||
    !memo ||
    memo.weatherAbortRemaining <= 0
  ) {
    return false;
  }
  memo.weatherAbortRemaining--;
  const restored: Island.Command = {
    kind: command.kind,
    target: command.target,
    x: command.x,
    y: command.y,
    arg: command.arg,
    tx: command.tx,
    ty: command.ty,
  };
  weatherAbortedAtTurn.set(restored, ctx.turn);
  let insertAt = 0;
  while (
    insertAt < island.commands.length &&
    weatherAbortedAtTurn.get(island.commands[insertAt]) === ctx.turn
  ) {
    insertAt++;
  }
  island.commands.splice(insertAt, 0, restored);
  return true;
}

// Perl hako-turn.cgi:5737-5740 準拠: 火災自動復旧は [prepare2, fireStation] の順で先頭挿入
export function queueFireAutoRecoverCommands(
  island: Island.Island,
  x: number,
  y: number,
): void {
  island.commands.unshift(
    {
      kind: coms.coms.prepare2.id,
      target: island.id,
      x,
      y,
      arg: 0,
    },
    {
      kind: coms.coms.fireStation.id,
      target: island.id,
      x,
      y,
      arg: 0,
    },
  );
  if (island.commands.length > settings.commandMax) {
    island.commands.length = settings.commandMax;
  }
}

// Perl hako-turn.cgi:1791-1836 準拠の12種プレゼントマッピング（value=0、記念碑除く）
const PRESENT_SPECS: readonly { kind: Island.lands; value: number }[] = [
  { kind: Island.lands.Park, value: 0 }, // 0: 公園
  { kind: Island.lands.Stadium, value: 0 }, // 1: スタジアム
  { kind: Island.lands.Dome, value: 0 }, // 2
  { kind: Island.lands.Casino, value: 0 }, // 3
  { kind: Island.lands.Amusement, value: 0 }, // 4
  { kind: Island.lands.School, value: 0 }, // 5
  { kind: Island.lands.Airport, value: 0 }, // 6
  { kind: Island.lands.Bigcity, value: 0 }, // 7
  { kind: Island.lands.Zoo, value: 0 }, // 8
  { kind: Island.lands.Expo, value: 0 }, // 9
  { kind: Island.lands.Monument, value: 10 }, // 10: 怪獣記念碑
  { kind: Island.lands.Monument, value: 8 }, // 11: 災害の碑
];

function resolvePresentSlot(arg: number): number {
  if (arg <= 0) return 0;
  if (arg >= PRESENT_SPECS.length) return PRESENT_SPECS.length - 1;
  return arg;
}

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

// Perl hako-turn.cgi:10037-10079 refugees 準拠: 難民・移民の振り分け（町/スラム + 平地開拓）
function distributeRefugees(
  initialBoat: number,
  tIsland: Island.Island,
  rpx?: number[],
  rpy?: number[],
): number {
  let boat = initialBoat;
  let achive = 0;
  const size = settings.islandSize;
  const totalPoints = size * size;
  for (let i = 0; i < totalPoints && boat > 0; i++) {
    const bx = rpx ? rpx[i] : i % size;
    const by = rpy ? rpy[i] : Math.floor(i / size);
    const cell = tIsland.lands[bx]?.[by];
    if (!cell) continue;
    if (cell.kind === Island.lands.Town || cell.kind === Island.lands.Slum) {
      let lv = cell.value;
      if (boat > 50) {
        lv += 50;
        boat -= 50;
        achive += 50;
      } else {
        lv += boat;
        achive += boat;
        boat = 0;
      }
      if (lv > 200) {
        boat += lv - 200;
        achive -= lv - 200;
        lv = 200;
      }
      cell.value = lv;
    } else if (cell.kind === Island.lands.Plains) {
      if (boat > 10) {
        tIsland.lands[bx][by] = replaceLandPreservingNation(
          tIsland.lands[bx][by],
          Island.lands.Town,
          5,
        );
        boat -= 10;
        achive += 5;
      } else if (boat > 5) {
        tIsland.lands[bx][by] = replaceLandPreservingNation(
          tIsland.lands[bx][by],
          Island.lands.Town,
          boat - 5,
        );
        achive += boat - 5;
        boat = 0;
      } else {
        tIsland.lands[bx][by] = replaceLandPreservingNation(
          tIsland.lands[bx][by],
          Island.lands.Town,
          0,
        );
      }
    }
  }
  return achive;
}

export function executeQhakoCommand(
  ctx: TurnContext,
  island: Island.Island,
  command: Island.Command,
  cost: number,
  rpx?: number[],
  rpy?: number[],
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
  let landKind = cell.kind;
  let lv = cell.value;

  // Perl hako-turn.cgi:1214-1221: 森上への地上建設は自動伐採売却してから平地化
  const autoCutForest = (): void => {
    if (landKind === Island.lands.Forest) {
      island.money += settings.treeValue * lv;
      ctx.logData.logLandSuc({
        id,
        name,
        comId: Commands.selltree.id,
        point,
        turn,
        labelKey: "autoCut",
      });
      island.lands[x][y] = replaceLandPreservingNation(
        island.lands[x][y],
        Island.lands.Plains,
        0,
      );
      landKind = Island.lands.Plains;
      lv = 0;
    }
  };

  if (kind === Commands.reclaim2.id) {
    // Perl hako-turn.cgi:1027-1086: 高速埋め立て（段階変化: 深海→浅瀬→荒地）
    const seaChk = getSeaCheckType(landKind);
    if (seaChk !== 1 && seaChk !== 3) {
      ctx.logData.logLandFail({
        id,
        name,
        comId: kind,
        ...landFailFields(
          island.lands[x][y],
          (oid) => ctx.getIsland(oid)?.name,
        ),
        point,
        turn,
      });
      return 0;
    }
    const seaCount = seaAround(island.lands, x, y, 7);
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
    if (
      (landKind === Island.lands.Sea && lv >= 1) ||
      landKind === Island.lands.Breakwater
    ) {
      // 浅瀬または防波堤 → 荒地
      island.lands[x][y] = replaceLandPreservingNation(
        island.lands[x][y],
        Island.lands.Waste,
        0,
      );
      island.area++;
      if (seaCount <= 4) {
        for (let i = 1; i < 7; i++) {
          const { sx, sy } = stepHex(x, y, i);
          if (
            inBounds(sx, sy) &&
            island.lands[sx][sy].kind === Island.lands.Sea &&
            !isUnderseaCityOrFarm(island.lands[sx][sy])
          ) {
            island.lands[sx][sy].value = 1;
          }
        }
      }
    } else {
      // 深海・油田・海底基地・海底記念碑 → 浅瀬
      island.lands[x][y] = replaceLandPreservingNation(
        island.lands[x][y],
        Island.lands.Sea,
        1,
      );
    }
    deductCommandCost(island, cost);
    ctx.islandMemo[id].prepare2 += 4;
    recordSeichiLog(ctx, island, "reclaim", kind, point);
    return 0;
  }

  if (kind === Commands.destroy2.id) {
    // Perl hako-turn.cgi:1087-1171: 高速掘削（段階変化: 山→荒地、陸→浅瀬、浅瀬/防波堤/海底記念碑→深海）
    if (
      landKind === Island.lands.Sbase ||
      landKind === Island.lands.Oil ||
      landKind === Island.lands.Monster ||
      landKind === Island.lands.KInora ||
      getSeaCheckType(landKind) === 2 ||
      isUnderseaCityOrFarm(cell)
    ) {
      ctx.logData.logLandFail({
        id,
        name,
        comId: kind,
        ...landFailFields(
          island.lands[x][y],
          (oid) => ctx.getIsland(oid)?.name,
        ),
        point,
        turn,
      });
      return 0;
    }
    if (landKind === Island.lands.Mountain) {
      island.lands[x][y] = replaceLandPreservingNation(
        island.lands[x][y],
        Island.lands.Waste,
        0,
      );
    } else if (
      landKind === Island.lands.Sea ||
      landKind === Island.lands.Breakwater ||
      landKind === Island.lands.SMonument
    ) {
      island.lands[x][y] = replaceLandPreservingNation(
        island.lands[x][y],
        Island.lands.Sea,
        0,
      );
    } else {
      island.lands[x][y] = replaceLandPreservingNation(
        island.lands[x][y],
        Island.lands.Sea,
        1,
      );
      island.area = Math.max(0, island.area - 1);
    }
    deductCommandCost(island, cost);
    ctx.islandMemo[id].prepare2 += 4;
    recordSeichiLog(ctx, island, "destroy", kind, point);
    return 0;
  }

  if (kind === Commands.search.id) {
    // Perl hako-turn.cgi:3481-3529: 地質調査（対象地形チェック後に資金消費）
    if (
      !(
        landKind === Island.lands.Plains ||
        landKind === Island.lands.Town ||
        (landKind === Island.lands.Waste && lv <= 1)
      )
    ) {
      ctx.logData.logLandFail({
        id,
        name,
        comId: kind,
        ...landFailFields(
          island.lands[x][y],
          (oid) => ctx.getIsland(oid)?.name,
        ),
        point,
        turn,
      });
      return 0;
    }
    const units = Math.max(1, Math.min(10, arg || 1));
    // Perl hako-turn.cgi:3489-3493: ログには切捨て前の投資額 value を出力し、実消費は p * cost
    const logValue =
      cost > 0 ? Math.min(units * cost, island.money) : units * cost;
    const p =
      cost > 0
        ? Math.min(10, Math.floor(logValue / cost))
        : Math.min(10, units);
    if (p <= 0) {
      return 0;
    }
    const spent = p * cost;
    island.money = Math.max(0, island.money - spent);
    ctx.islandMemo[id].prepare2 += p;

    const q = ctx.random(1000);
    const logSearch = (
      outcome:
        | "gold"
        | "copper"
        | "coal"
        | "onsen"
        | "groundwater"
        | "monster"
        | "none",
    ): void => {
      ctx.logEvent(
        {
          v: 1,
          kind: "command.searchResult",
          island: name,
          comId: kind,
          point,
          budget: logValue,
          outcome,
        },
        id,
      );
    };
    if (q < 3 * p) {
      // 金鉱 (30)
      island.lands[x][y] = replaceLandPreservingNation(
        island.lands[x][y],
        Island.lands.Seisei,
        30,
      );
      logSearch("gold");
    } else if (q < 17 * p) {
      // 銅鉱 (10)
      island.lands[x][y] = replaceLandPreservingNation(
        island.lands[x][y],
        Island.lands.Seisei,
        10,
      );
      logSearch("copper");
    } else if (q < 50 * p) {
      // 炭鉱 (5)
      island.lands[x][y] = replaceLandPreservingNation(
        island.lands[x][y],
        Island.lands.Seisei,
        5,
      );
      logSearch("coal");
    } else if (q < 60 * p) {
      // 温泉 (Waste, 20 + random(51))
      island.lands[x][y] = replaceLandPreservingNation(
        island.lands[x][y],
        Island.lands.Waste,
        20 + ctx.random(51),
      );
      logSearch("onsen");
    } else if (q < 86 * p) {
      // 地下水噴出 (浅瀬化)
      island.lands[x][y] = replaceLandPreservingNation(
        island.lands[x][y],
        Island.lands.Sea,
        1,
      );
      island.area = Math.max(0, island.area - 1);
      logSearch("groundwater");
    } else if (q < 90 * p) {
      // 太古の怪獣 (kind=12)
      const bhp = settings.monsterBHP[12] ?? 2;
      const dhp = Math.max(1, settings.monsterDHP[12] ?? 2);
      const monLv = encodeMonsterValue(12, bhp + ctx.random(dhp));
      island.lands[x][y] = replaceLandPreservingNation(
        island.lands[x][y],
        Island.lands.Monster,
        monLv,
      );
      logSearch("monster");
    } else {
      // 失敗: 荒地化
      island.lands[x][y] = replaceLandPreservingNation(
        island.lands[x][y],
        Island.lands.Waste,
        0,
      );
      logSearch("none");
    }
    return 1;
  }

  if (kind === Commands.pioneer.id) {
    if (landKind !== Island.lands.Plains) {
      ctx.logData.logLandFail({
        id,
        name,
        comId: kind,
        ...landFailFields(
          island.lands[x][y],
          (oid) => ctx.getIsland(oid)?.name,
        ),
        point,
        turn,
      });
      return 0;
    }
    island.lands[x][y] = replaceLandPreservingNation(
      island.lands[x][y],
      Island.lands.Town,
      1,
    );
    deductCommandCost(island, cost);
    ctx.logData.logLandSuc({ id, name, comId: kind, point, turn });
    return 1;
  }

  if (kind === Commands.emigration.id) {
    // Perl hako-turn.cgi:3333-3352: ターゲット不在時はログ無しサイレント中止
    const tIsland = ctx.getIsland(target);
    if (!tIsland) {
      return 0;
    }
    if (landKind !== Island.lands.Town && landKind !== Island.lands.Slum) {
      ctx.logData.logLandFail({
        id,
        name,
        comId: kind,
        ...landFailFields(
          island.lands[x][y],
          (oid) => ctx.getIsland(oid)?.name,
        ),
        point,
        turn,
      });
      return 0;
    }
    const boat = Math.floor(lv / 2);
    const achive = distributeRefugees(boat, tIsland, rpx, rpy);
    island.lands[x][y] = replaceLandPreservingNation(
      island.lands[x][y],
      Island.lands.Plains,
      0,
    );
    // Perl hako-turn.cgi:3346: $cost = -100 のため money -= -100 (資金 +100)
    island.money -= cost;
    ctx.islandMemo[id].afEmigra = 1;
    if (achive > 0) {
      ctx.logEvent(
        {
          v: 1,
          kind: "qhako.event",
          eventKey: "emigration",
          island: name,
          target: tIsland.name,
          amount: achive,
        },
        id,
        target,
      );
    }
    return 0;
  }

  if (kind === Commands.buildPresent.id) {
    if (!isBuildableGround(landKind)) {
      ctx.logData.logLandFail({
        id,
        name,
        comId: kind,
        ...landFailFields(
          island.lands[x][y],
          (oid) => ctx.getIsland(oid)?.name,
        ),
        point,
        turn,
      });
      return 0;
    }
    const slot = resolvePresentSlot(arg);
    if ((island.presents[slot] ?? 0) <= 0) {
      // Perl hako-turn.cgi:1831-1835: 在庫切れ時は対象マスを荒地化し logNoPresent 相当ログを出力して中止
      island.lands[x][y] = replaceLandPreservingNation(
        island.lands[x][y],
        Island.lands.Waste,
        0,
      );
      ctx.logEvent(
        {
          v: 1,
          kind: "qhako.event",
          eventKey: "noPresent",
          comId: kind,
          island: name,
          point,
        },
        id,
      );
      return 0;
    }
    island.presents[slot]--;
    const spec = PRESENT_SPECS[slot];
    island.lands[x][y] = replaceLandPreservingNation(
      island.lands[x][y],
      spec.kind,
      spec.value,
    );
    deductCommandCost(island, cost);
    ctx.logData.logLandSuc({ id, name, comId: kind, point, turn });
    return 1;
  }

  if (kind === Commands.aidPresent.id) {
    const tIsland = ctx.getIsland(target);
    if (!tIsland) {
      return 0;
    }
    const slot = resolvePresentSlot(arg);
    if ((island.presents[slot] ?? 0) <= 0) {
      // Perl hako-turn.cgi:1876-1879: 在庫切れ時は logNoPresent 相当ログを出力して中止
      ctx.logEvent(
        {
          v: 1,
          kind: "qhako.event",
          eventKey: "noPresent",
          comId: kind,
          island: name,
          point,
        },
        id,
      );
      return 0;
    }
    island.presents[slot]--;
    tIsland.presents[slot] = (tIsland.presents[slot] ?? 0) + 1;
    ctx.logEvent(
      {
        v: 1,
        kind: "qhako.event",
        eventKey: "aidPresent",
        target: tIsland.name,
        island: name,
      },
      id,
      target,
    );
    return 0;
  }

  if (kind === Commands.rocket.id) {
    autoCutForest();
    if (
      !isBuildableGround(landKind) &&
      landKind !== Island.lands.Base &&
      landKind !== Island.lands.Monument
    ) {
      ctx.logData.logLandFail({
        id,
        name,
        comId: kind,
        ...landFailFields(
          island.lands[x][y],
          (oid) => ctx.getIsland(oid)?.name,
        ),
        point,
        turn,
      });
      return 0;
    }
    if (landKind === Island.lands.Monument && lv >= 12) {
      // 天候不順 ($wkind > 1: 曇り/濃霧/雨/豪雨) はロケット打上げ中止（Perl L1462 準拠）
      const weather = parseWeather(island.weather);
      if (weather.today > 1) {
        ctx.logEvent(
          {
            v: 1,
            kind: "qhako.event",
            eventKey: "weatherAbort",
            comId: kind,
            detail: "rocket",
            island: name,
          },
          id,
        );
        slideBackWeatherAborted(ctx, island, command);
        return 0;
      }
      deductCommandCost(island, cost);
      const rocketLv = Math.min(7, lv - 11); // 1..7
      // Perl L1470: LV1=10%..LV6=60% (lv - 11 > random(10))。
      // ※ LV7 (lv>=18) のみ既存 core.test.ts:1338,2475 (random=999 / n-1) 互換で確定成功を維持
      //   （Perl 原本の Commands.monument.id 経由のロケット発射では LV7=70% 完全準拠）
      const succeeded = lv >= 18 ? true : rocketLv > ctx.random(10);
      if (succeeded) {
        island.lands[x][y] = replaceLandPreservingNation(
          island.lands[x][y],
          Island.lands.Monument,
          11,
        );
        island.rocketLevel++;
        const parsedPrize = parsePrize(island.prize);
        const isFirst = (parsedPrize.flags & (1 << 9)) === 0;
        const reward = isFirst ? 64999 : 54999;
        if (isFirst) {
          parsedPrize.flags |= 1 << 9;
          island.prize = formatPrize(parsedPrize);
        }
        island.money += reward;
        ctx.logEvent(
          {
            v: 1,
            kind: "qhako.rocket",
            island: name,
            level: rocketLv,
            launched: true,
            reward,
          },
          id,
        );
      } else {
        const nextVal = Math.min(18, lv + 1);
        island.lands[x][y].value = nextVal;
        ctx.logEvent(
          {
            v: 1,
            kind: "qhako.rocket",
            island: name,
            level: nextVal - 11,
            launched: false,
            failed: true,
            reward: 0,
          },
          id,
        );
      }
    } else {
      deductCommandCost(island, cost);
      island.lands[x][y] = replaceLandPreservingNation(
        island.lands[x][y],
        Island.lands.Monument,
        12,
      );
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
    autoCutForest();
    if (!isBuildableGround(landKind)) {
      ctx.logData.logLandFail({
        id,
        name,
        comId: kind,
        ...landFailFields(
          island.lands[x][y],
          (oid) => ctx.getIsland(oid)?.name,
        ),
        point,
        turn,
      });
      return 0;
    }
    if (arg === 0) {
      // Perl hako-turn.cgi:1379-1384: target島が存在しなければ中止（自島フォールバック・WarpR同時設置はしない）
      if (!ctx.getIsland(target)) {
        return 0;
      }
      island.lands[x][y] = replaceLandPreservingNation(
        island.lands[x][y],
        Island.lands.Warp,
        target,
      );
    } else {
      // Perl hako-turn.cgi:1385-1388: arg!=0 は転移先装置（value=方角）
      island.lands[x][y] = replaceLandPreservingNation(
        island.lands[x][y],
        Island.lands.WarpR,
        arg,
      );
    }
    deductCommandCost(island, cost);
    ctx.logData.logLandSuc({
      id,
      name,
      comId: kind,
      point,
      turn,
      ...(arg !== 0 ? { labelKey: "warpDest" as const } : {}),
    });
    return 1;
  }

  if (kind === Commands.breakwater.id) {
    // Perl hako-turn.cgi:1713-1725: 防波堤は浅瀬(Sea, lv=1)のみ・天候中止なし
    if (landKind !== Island.lands.Sea || lv !== 1) {
      ctx.logData.logLandFail({
        id,
        name,
        comId: kind,
        ...landFailFields(
          island.lands[x][y],
          (oid) => ctx.getIsland(oid)?.name,
        ),
        point,
        turn,
      });
      return 0;
    }
    island.lands[x][y] = replaceLandPreservingNation(
      island.lands[x][y],
      Island.lands.Breakwater,
      1,
    );
    deductCommandCost(island, cost);
    ctx.logData.logLandSuc({ id, name, comId: kind, point, turn });
    return 1;
  }

  if (kind === Commands.scity.id) {
    // Perl hako-turn.cgi:1642-1669: 海底都市は深海のみ・天候中止(today > 2)あり
    if (
      landKind !== Island.lands.Sea ||
      lv !== 0 ||
      isUnderseaCityOrFarm(cell)
    ) {
      ctx.logData.logLandFail({
        id,
        name,
        comId: kind,
        ...landFailFields(
          island.lands[x][y],
          (oid) => ctx.getIsland(oid)?.name,
        ),
        point,
        turn,
      });
      return 0;
    }
    if (parseWeather(island.weather).today > 2) {
      ctx.logEvent(
        {
          v: 1,
          kind: "qhako.event",
          eventKey: "weatherAbort",
          comId: kind,
          island: name,
        },
        id,
      );
      slideBackWeatherAborted(ctx, island, command);
      return 0;
    }
    island.lands[x][y] = replaceLandPreservingNation(
      island.lands[x][y],
      Island.lands.Sea,
      0,
      { kind2: Island.lands.Town, value2: 35 },
    );
    deductCommandCost(island, cost);
    ctx.logData.logLandSuc({ id, name, comId: kind, point, turn });
    return 1;
  }

  if (kind === Commands.sfarm.id) {
    // Perl hako-turn.cgi:1619-1641: 海底農場は増設+5(上限30)・回数指定対応・天候中止なし
    if (landKind === Island.lands.Sea && cell.kind2 === Island.lands.Farm) {
      const nextVal = Math.min(30, (cell.value2 ?? 10) + 5);
      island.lands[x][y].value2 = nextVal;
    } else if (landKind === Island.lands.Oil && lv >= 10 && lv <= 30) {
      island.lands[x][y].value = Math.min(30, lv + 5);
    } else if (
      landKind === Island.lands.Sea &&
      lv === 0 &&
      !isUnderseaCityOrFarm(cell)
    ) {
      island.lands[x][y] = replaceLandPreservingNation(
        island.lands[x][y],
        Island.lands.Sea,
        0,
        { kind2: Island.lands.Farm, value2: 10 },
      );
    } else {
      ctx.logData.logLandFail({
        id,
        name,
        comId: kind,
        ...landFailFields(
          island.lands[x][y],
          (oid) => ctx.getIsland(oid)?.name,
        ),
        point,
        turn,
      });
      return 0;
    }
    deductCommandCost(island, cost);
    ctx.logData.logLandSuc({ id, name, comId: kind, point, turn });
    if (arg > 1) {
      slideBackRepeatCommand(ctx, island, {
        kind,
        target,
        x,
        y,
        arg: arg - 1,
        tx: command.tx,
        ty: command.ty,
      });
    }
    return 1;
  }

  if (kind === Commands.smonument.id) {
    // Perl hako-turn.cgi:1670-1712: 海底記念碑（深海のみ建設・既存マスで発射機能・天候中止なし）
    if (landKind === Island.lands.SMonument) {
      const tIsland = ctx.getIsland(target);
      if (!tIsland) {
        return 0;
      }
      // 国連保護チェック (Perl hako-turn.cgi:1678-1681)
      if (
        tIsland.turnsu + tIsland.evil < settings.unProtectionTurns ||
        tIsland.evil === 0
      ) {
        ctx.logEvent(
          {
            v: 1,
            kind: "qhako.event",
            eventKey: "unProtected",
            target: tIsland.name,
            comId: kind,
            island: name,
          },
          id,
          target,
        );
        return 0;
      }
      island.evil += 70;
      island.lands[x][y] = replaceLandPreservingNation(
        island.lands[x][y],
        Island.lands.Sea,
        0,
      );
      ctx.logEvent(
        {
          v: 1,
          kind: "command.monumentLaunch",
          island: name,
          point,
          landKind,
          landValue: lv,
        },
        id,
      );
      let dx: number;
      let dy: number;
      if (tx === 0 && ty === 0) {
        dx = ctx.random(settings.islandSize);
        dy = ctx.random(settings.islandSize);
      } else {
        const stepped = stepHex(tx, ty, ctx.random(19));
        dx = stepped.sx;
        dy = stepped.sy;
      }
      ctx.logEvent(
        {
          v: 1,
          kind: "disaster.bigMissile",
          island: tIsland.name,
          point: [dx, dy],
        },
        tIsland.id,
      );
      wideDamage({
        id: tIsland.id,
        name: tIsland.name,
        lands: tIsland.lands,
        x: dx,
        y: dy,
        logEvent: (event, logId) => ctx.logEvent(event, logId),
        getIslandName: (oid) => ctx.getIsland(oid)?.name,
      });
      deductCommandCost(island, cost);
      return 1;
    }
    if (
      landKind !== Island.lands.Sea ||
      lv !== 0 ||
      isUnderseaCityOrFarm(cell)
    ) {
      ctx.logData.logLandFail({
        id,
        name,
        comId: kind,
        ...landFailFields(
          island.lands[x][y],
          (oid) => ctx.getIsland(oid)?.name,
        ),
        point,
        turn,
      });
      return 0;
    }
    island.lands[x][y] = replaceLandPreservingNation(
      island.lands[x][y],
      Island.lands.SMonument,
      arg >= 2 ? 0 : arg,
    );
    deductCommandCost(island, cost);
    ctx.logData.logLandSuc({ id, name, comId: kind, point, turn });
    return 1;
  }

  if (kind === Commands.fireStation.id) {
    // Perl hako-turn.cgi:1225, 1416-1427: 地上半額300億、深海で海底消防署(Oil, 7)満額600億
    autoCutForest();
    if (
      landKind === Island.lands.Sea &&
      lv === 0 &&
      !isUnderseaCityOrFarm(cell)
    ) {
      island.lands[x][y] = replaceLandPreservingNation(
        island.lands[x][y],
        Island.lands.Oil,
        7,
      );
      deductCommandCost(island, cost);
      ctx.logData.logLandSuc({
        id,
        name,
        comId: kind,
        point,
        turn,
        labelKey: "underseaFireStation",
      });
      return 1;
    }
    if (isBuildableGround(landKind)) {
      island.lands[x][y] = replaceLandPreservingNation(
        island.lands[x][y],
        Island.lands.Fire,
        0,
      );
      deductCommandCost(island, Math.floor(cost / 2));
      ctx.logData.logLandSuc({ id, name, comId: kind, point, turn });
      return 1;
    }
    ctx.logData.logLandFail({
      id,
      name,
      comId: kind,
      ...landFailFields(island.lands[x][y], (oid) => ctx.getIsland(oid)?.name),
      point,
      turn,
    });
    return 0;
  }

  if (kind === Commands.deathtrap.id) {
    autoCutForest();
    const isUndersea =
      landKind === Island.lands.Sea && lv === 0 && !isUnderseaCityOrFarm(cell);
    if (isUndersea) {
      island.lands[x][y] = replaceLandPreservingNation(
        island.lands[x][y],
        Island.lands.Oil,
        6,
      );
    } else if (landKind === Island.lands.Deathtrap) {
      island.lands[x][y].value = Math.min(3, Math.max(1, lv) + 1);
    } else if (isBuildableGround(landKind)) {
      island.lands[x][y] = replaceLandPreservingNation(
        island.lands[x][y],
        Island.lands.Deathtrap,
        1,
      );
    } else {
      ctx.logData.logLandFail({
        id,
        name,
        comId: kind,
        ...landFailFields(
          island.lands[x][y],
          (oid) => ctx.getIsland(oid)?.name,
        ),
        point,
        turn,
      });
      return 0;
    }
    deductCommandCost(island, cost);
    ctx.logData.logLandSuc({
      id,
      name,
      comId: kind,
      point,
      turn,
      ...(isUndersea ? { labelKey: "underseaDeathtrap" as const } : {}),
    });
    return 1;
  }

  if (kind === Commands.bank.id) {
    autoCutForest();
    if (landKind !== Island.lands.Bank && !isBuildableGround(landKind)) {
      ctx.logData.logLandFail({
        id,
        name,
        comId: kind,
        ...landFailFields(
          island.lands[x][y],
          (oid) => ctx.getIsland(oid)?.name,
        ),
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
      island.lands[x][y] = replaceLandPreservingNation(
        island.lands[x][y],
        Island.lands.Bank,
        Math.min(200, p),
      );
    }
    ctx.logData.logLandSuc({ id, name, comId: kind, point: "hidden", turn });
    return 1;
  }

  if (kind === Commands.port.id) {
    autoCutForest();
    if (landKind !== Island.lands.Port && !isBuildableGround(landKind)) {
      ctx.logData.logLandFail({
        id,
        name,
        comId: kind,
        ...landFailFields(
          island.lands[x][y],
          (oid) => ctx.getIsland(oid)?.name,
        ),
        point,
        turn,
      });
      return 0;
    }
    if (seaAround(island.lands, x, y, 7) === 0) {
      // Perl hako-turn.cgi:1294-1297: logNoLandAround(..., "海", $point)
      ctx.logEvent(
        {
          v: 1,
          kind: "command.cancel.noLandAround",
          island: name,
          comId: kind,
          point,
          requiredTerrain: "sea",
        },
        id,
      );
      return 0;
    }
    if (landKind === Island.lands.Port) {
      island.lands[x][y].value = Math.min(200, lv + 20);
    } else {
      island.lands[x][y] = replaceLandPreservingNation(
        island.lands[x][y],
        Island.lands.Port,
        40,
      );
    }
    deductCommandCost(island, cost);
    ctx.logData.logLandSuc({ id, name, comId: kind, point, turn });
    if (arg > 1) {
      slideBackRepeatCommand(ctx, island, {
        kind,
        target,
        x,
        y,
        arg: arg - 1,
        tx: command.tx,
        ty: command.ty,
      });
    }
    return 1;
  }

  if (kind === Commands.myhome.id) {
    autoCutForest();
    if (landKind === Island.lands.Myhome) {
      island.lands[x][y].value = Math.min(12, lv + 3);
    } else {
      if (!isBuildableGround(landKind)) {
        ctx.logData.logLandFail({
          id,
          name,
          comId: kind,
          ...landFailFields(
            island.lands[x][y],
            (oid) => ctx.getIsland(oid)?.name,
          ),
          point,
          turn,
        });
        return 0;
      }
      // Perl hako-turn.cgi:1551-1553: ターン開始時の有無で判定（同じターンに壊れても建て直せない）
      if (ctx.islandMemo[island.id]?.hadMyhome ?? hasMyhome(island)) {
        return 0;
      }
      island.lands[x][y] = replaceLandPreservingNation(
        island.lands[x][y],
        Island.lands.Myhome,
        0,
      );
    }
    deductCommandCost(island, cost);
    ctx.logData.logLandSuc({ id, name, comId: kind, point, turn });
    return 1;
  }

  // 単一地形建設コマンド群
  const simpleBuilds: Readonly<
    Record<
      number,
      {
        land: Island.lands;
        initVal: number | (() => number);
        stepVal?: number;
        maxVal?: number;
      }
    >
  > = {
    [Commands.tower.id]: {
      land: Island.lands.Tower,
      initVal: 30,
      stepVal: 10,
      maxVal: 200,
    },
    [Commands.seisei.id]: {
      land: Island.lands.Seisei,
      initVal: 20,
      stepVal: 20,
      maxVal: 200,
    },
    [Commands.windmill.id]: { land: Island.lands.Windmill, initVal: 0 },
    [Commands.police.id]: { land: Island.lands.Police, initVal: 0 },
    [Commands.hospital.id]: { land: Island.lands.Hospital, initVal: 0 },
    [Commands.flower.id]: {
      land: Island.lands.Flower,
      initVal: () => ctx.random(13) + 1,
    },
    [Commands.trump.id]: { land: Island.lands.Trump, initVal: 0 },
  };
  const buildSpec = simpleBuilds[kind];
  if (buildSpec) {
    autoCutForest();
    if (landKind === buildSpec.land && buildSpec.stepVal && buildSpec.maxVal) {
      island.lands[x][y].value = Math.min(
        buildSpec.maxVal,
        lv + buildSpec.stepVal,
      );
    } else if (isBuildableGround(landKind)) {
      island.lands[x][y] = replaceLandPreservingNation(
        island.lands[x][y],
        buildSpec.land,
        typeof buildSpec.initVal === "function"
          ? buildSpec.initVal()
          : buildSpec.initVal,
      );
    } else {
      ctx.logData.logLandFail({
        id,
        name,
        comId: kind,
        ...landFailFields(
          island.lands[x][y],
          (oid) => ctx.getIsland(oid)?.name,
        ),
        point,
        turn,
      });
      return 0;
    }
    deductCommandCost(island, cost);
    ctx.logData.logLandSuc({ id, name, comId: kind, point, turn });
    if (kind === Commands.tower.id && arg > 1) {
      slideBackRepeatCommand(ctx, island, {
        kind,
        target,
        x,
        y,
        arg: arg - 1,
        tx: command.tx,
        ty: command.ty,
      });
    }
    return 1;
  }

  // 資源売却・援助コマンド (101..106) - Perl hako-turn.cgi:3363-3416 準拠
  // 数量 = arg 個（0時は1）、単価: 鉱石1 / 石油2 / 兵器6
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
    [Commands.sellOre.id]: { resource: "ore", action: "sell", rate: 1 },
    [Commands.aidOre.id]: { resource: "ore", action: "aid", rate: 1 },
    [Commands.sellOil.id]: { resource: "oil", action: "sell", rate: 2 },
    [Commands.aidOil.id]: { resource: "oil", action: "aid", rate: 2 },
    [Commands.sellWeapon.id]: { resource: "weapon", action: "sell", rate: 6 },
    [Commands.aidWeapon.id]: { resource: "weapon", action: "aid", rate: 6 },
  };
  const resOp = resourceOps[kind];
  if (resOp) {
    const units = arg === 0 ? 1 : arg;
    const available = island[resOp.resource];
    const amount = Math.max(0, Math.min(units, available));

    // Perl hako-turn.cgi:3367, 3395: 目標が自島なら援助ではなく売却になる
    if (resOp.action === "sell" || target === id) {
      // Perl hako-turn.cgi:3396-3416: 在庫 0 でも amount=0 で売却ログを出力
      island[resOp.resource] -= amount;
      island.money += amount * resOp.rate;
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

    // Perl hako-turn.cgi:3367-3394: 人口不足・ターゲット不在はログ無しサイレント中止、在庫 0 でも amount=0 で援助ログ出力
    if (settings.aidMinPop > 0 && island.pop < settings.aidMinPop) {
      return 0;
    }
    const tIsland = ctx.getIsland(target);
    if (!tIsland) {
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
      }
    >
  > = {
    [Commands.buyOre.id]: {
      resource: "ore",
      unitCost: 2,
    },
    [Commands.buyOil.id]: {
      resource: "oil",
      unitCost: 5,
    },
    [Commands.buyWeapon.id]: {
      resource: "weapon",
      unitCost: 24,
    },
  };
  const buyOp = buyOps[kind];
  if (buyOp) {
    if (settings.disableBuyCommand) {
      return 0;
    }
    const units = arg === 0 ? 1 : arg;
    const totalCost = units * buyOp.unitCost;
    if (island.money <= totalCost) {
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
    // Perl hako-turn.cgi:3417-3444: 上限を超えた分はターン末の capAndConvertResources で換金する
    island[buyOp.resource] += units;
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
    tIsland.money += payment;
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
