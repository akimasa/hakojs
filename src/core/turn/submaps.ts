import coms from "../coms";
import type Hakojima from "../Hakojima";
import { encodeMonsterValue, inBounds, stepHex } from "../hex";
import * as Island from "../Island";
import settings from "../settings";
import { encodeWeather, parseWeather } from "../weather";
import type { TurnContext } from "./context";

/**
 * 共通海域マップ (12x12) を現役島リストと同期する (OceanMente)。
 */
export function syncOceanMap(hako: Hakojima): void {
  const ocean = hako.oceanMap;
  const size = ocean.size;
  const activeIds = new Set(hako.islands.map((i) => i.id));
  const placedIds = new Set<number>();

  // 消滅した島のプレイヤーマスを海へ戻す
  for (let x = 0; x < size; x++) {
    for (let y = 0; y < size; y++) {
      const cell = ocean.grid[x][y];
      if (cell.kind === Island.lands.OceanPlayer) {
        if (activeIds.has(cell.value)) {
          placedIds.add(cell.value);
        } else {
          ocean.grid[x][y] = { kind: Island.lands.Sea, value: 0 };
        }
      }
    }
  }

  // 未配置の現役島を空きマスへ配置
  for (const island of hako.islands) {
    if (placedIds.has(island.id)) continue;
    let placed = false;
    for (let x = 1; x < size - 1 && !placed; x++) {
      for (let y = 1; y < size - 1 && !placed; y++) {
        if (ocean.grid[x][y].kind === Island.lands.Sea) {
          ocean.grid[x][y] = {
            kind: Island.lands.OceanPlayer,
            value: island.id,
          };
          placed = true;
        }
      }
    }
  }
}

export function executeOceanCommand(
  ctx: TurnContext,
  island: Island.Island,
  command: Island.Command,
  cost: number,
): number | null {
  const Commands = coms.coms;
  const { kind, x, y } = command;
  if (
    kind !== Commands.oceanMissileNM.id &&
    kind !== Commands.oceanMissilePP.id &&
    kind !== Commands.oceanMissileST.id
  ) {
    return null;
  }
  const ocean = ctx.oceanMap;
  if (!ocean || x < 0 || x >= ocean.size || y < 0 || y >= ocean.size) {
    return 0;
  }

  island.money -= cost;
  const cell = ocean.grid[x][y];
  if (cell.kind === Island.lands.OceanMonster) {
    const nextHp = cell.value - (kind === Commands.oceanMissilePP.id ? 3 : 2);
    if (nextHp <= 0) {
      ocean.grid[x][y] = { kind: Island.lands.Sea, value: 0 };
      island.money = Math.min(settings.maxMoney, island.money + 1000);
    } else {
      ocean.grid[x][y].value = nextHp;
    }
    ctx.logEvent(
      {
        v: 1,
        kind: "qhako.oceanEvent",
        island: island.name,
        eventKey: nextHp <= 0 ? "monsterKilled" : "monsterHit",
        point: [x, y],
      },
      island.id,
    );
  } else {
    ctx.logEvent(
      {
        v: 1,
        kind: "qhako.oceanEvent",
        island: island.name,
        eventKey: "missileSplash",
        point: [x, y],
      },
      island.id,
    );
  }
  return 1;
}

export function processOceanTurn(
  ctx: TurnContext,
  hako: Hakojima,
  random: (n: number) => number,
): void {
  const ocean = hako.oceanMap;
  const size = ocean.size;

  // 海域怪獣の出現（HP 3倍相当 = 15）
  if (random(100) < 8) {
    const rx = random(size);
    const ry = random(size);
    if (ocean.grid[rx][ry].kind === Island.lands.Sea) {
      ocean.grid[rx][ry] = {
        kind: Island.lands.OceanMonster,
        value: 15,
      };
    }
  }

  // 海域怪獣の移動＆隣接島攻撃
  for (let x = 0; x < size; x++) {
    for (let y = 0; y < size; y++) {
      const cell = ocean.grid[x][y];
      if (cell.kind !== Island.lands.OceanMonster) continue;
      const pt = stepHex(x, y, random(6) + 1);
      if (pt.sx >= 0 && pt.sx < size && pt.sy >= 0 && pt.sy < size) {
        const dest = ocean.grid[pt.sx][pt.sy];
        if (dest.kind === Island.lands.OceanPlayer) {
          const targetIsl = hako.islands.find((i) => i.id === dest.value);
          if (targetIsl) {
            targetIsl.money = Math.max(0, targetIsl.money - 100);
            ctx.logEvent(
              {
                v: 1,
                kind: "qhako.oceanEvent",
                island: targetIsl.name,
                eventKey: "monsterAttack",
                point: [pt.sx, pt.sy],
              },
              targetIsl.id,
            );
          }
        } else if (dest.kind === Island.lands.Sea) {
          ocean.grid[pt.sx][pt.sy] = cell;
          ocean.grid[x][y] = { kind: Island.lands.Sea, value: 0 };
        }
      }
    }
  }
}

export function executeSpaceCommand(
  ctx: TurnContext,
  island: Island.Island,
  command: Island.Command,
  cost: number,
): number | null {
  const Commands = coms.coms;
  const { kind, x, y, arg } = command;
  if (kind < 120 || kind > 139) {
    return null;
  }
  const space = ctx.spaceMap;
  if (!space || !inBounds(x, y)) return 0;

  island.money -= cost;

  if (kind === Commands.spaceLaunch.id) {
    space.grid[x][y] = {
      kind: Island.lands.SpaceUnit,
      value: 10,
      nation: island.id,
    };
  } else if (kind === Commands.spaceCity.id) {
    space.grid[x][y] = {
      kind: Island.lands.SpaceCity,
      value: 50,
      nation: island.id,
    };
  } else if (kind === Commands.spaceFarm.id) {
    space.grid[x][y] = {
      kind: Island.lands.SpaceFarm,
      value: 20,
      nation: island.id,
    };
  } else if (kind === Commands.spaceFactory.id) {
    space.grid[x][y] = {
      kind: Island.lands.SpaceFactory,
      value: 30,
      nation: island.id,
    };
  } else if (kind === Commands.spaceBase.id) {
    space.grid[x][y] = {
      kind: Island.lands.SpaceBase,
      value: 0,
      nation: island.id,
    };
  } else if (kind === Commands.spaceDefence.id) {
    space.grid[x][y] = {
      kind: Island.lands.SpaceDefence,
      value: 0,
      nation: island.id,
    };
  } else if (kind === Commands.spaceMissile.id) {
    const dest = space.grid[x][y];
    if (
      dest.kind !== Island.lands.Sea &&
      dest.kind !== Island.lands.SpaceEarth
    ) {
      space.grid[x][y] = { kind: Island.lands.Sea, value: 0 };
    }
  } else if (kind >= Commands.satWeather.id && kind <= Commands.satDefence.id) {
    const satIdx = kind - Commands.satWeather.id;
    island.satellites[satIdx] = (island.satellites[satIdx] ?? 0) + 1;
    space.grid[x][y] = {
      kind: Island.lands.SpaceSatellite,
      value: satIdx,
      value2: 100, // 衛星EN (初期100)
      nation: island.id,
    };
  } else if (kind === Commands.spaceTransport.id) {
    island.money = Math.min(settings.maxMoney, island.money + 300);
  } else if (kind === Commands.satControl.id) {
    const satType = arg % 5;
    // 対象衛星セルを探して EN 消費
    let satCell: Island.Land | null = null;
    for (let sx = 0; sx < space.size && !satCell; sx++) {
      for (let sy = 0; sy < space.size && !satCell; sy++) {
        const c = space.grid[sx][sy];
        if (
          c.kind === Island.lands.SpaceSatellite &&
          c.nation === island.id &&
          c.value === satType
        ) {
          satCell = c;
        }
      }
    }
    const curEn = satCell?.value2 ?? 100;
    if (satType === 0 && (island.satellites[0] ?? 0) > 0 && curEn >= 10) {
      // 気象衛星: 天候を晴れ方向へ制御
      const w = parseWeather(island.weather);
      island.weather = encodeWeather(
        Math.max(0, w.dayAfter - 1),
        Math.max(0, w.tomorrow - 1),
        Math.max(0, w.today - 1),
        Math.max(0, w.whp - 1),
      );
      if (satCell) satCell.value2 = curEn - 10;
    } else if (
      satType === 1 &&
      (island.satellites[1] ?? 0) > 0 &&
      curEn >= 10
    ) {
      // 観測衛星: 偵察・情報収集ボーナス
      island.money = Math.min(settings.maxMoney, island.money + 100);
      if (satCell) satCell.value2 = curEn - 10;
    } else if (
      satType === 3 &&
      (island.satellites[3] ?? 0) > 0 &&
      curEn >= 20
    ) {
      // 軍事衛星: 宇宙マップ上の指定座標へ軌道レーザー攻撃
      const targetCell = space.grid[x][y];
      if (
        targetCell.kind !== Island.lands.Sea &&
        targetCell.kind !== Island.lands.SpaceEarth &&
        targetCell.nation !== island.id
      ) {
        space.grid[x][y] = { kind: Island.lands.Sea, value: 0 };
      }
      if (satCell) satCell.value2 = curEn - 20;
    } else if (
      satType === 4 &&
      (island.satellites[4] ?? 0) > 0 &&
      curEn >= 10
    ) {
      // 防衛衛星: 宇宙不満度を大きく軽減
      island.spaceDissatisfaction = Math.max(
        0,
        island.spaceDissatisfaction - 25,
      );
      if (satCell) satCell.value2 = curEn - 10;
    } else {
      island.spaceDissatisfaction = Math.max(
        0,
        island.spaceDissatisfaction - (10 + (arg % 20)),
      );
    }
  } else if (kind === Commands.spaceFood.id) {
    const foodUse = Math.min(island.food, Math.max(100, (arg || 1) * 100));
    island.food = Math.max(0, island.food - foodUse);
    island.spaceDissatisfaction = Math.max(0, island.spaceDissatisfaction - 15);
    const dest = space.grid[x][y];
    if (dest.kind === Island.lands.SpaceCity && dest.nation === island.id) {
      dest.value += Math.floor(foodUse / 20);
    }
  } else if (kind === Commands.spaceOccupy.id) {
    const dest = space.grid[x][y];
    if (
      dest.kind !== Island.lands.Sea &&
      dest.kind !== Island.lands.SpaceEarth &&
      dest.kind !== Island.lands.Monster
    ) {
      dest.nation = island.id;
    }
  } else if (kind === Commands.spaceDestroy.id) {
    const dest = space.grid[x][y];
    if (
      dest.kind !== Island.lands.Sea &&
      dest.kind !== Island.lands.SpaceEarth
    ) {
      space.grid[x][y] = { kind: Island.lands.Sea, value: 0 };
    }
  } else if (
    kind === Commands.spaceMissileGM.id ||
    kind === Commands.spaceMissilePP.id
  ) {
    const dest = space.grid[x][y];
    if (
      dest.kind !== Island.lands.Sea &&
      dest.kind !== Island.lands.SpaceEarth
    ) {
      space.grid[x][y] = { kind: Island.lands.Sea, value: 0 };
    }
  } else if (kind === Commands.spaceMissileMGM.id) {
    const src = space.grid[x][y];
    const tx = command.tx ?? Math.min(space.size - 1, x + 1);
    const ty = command.ty ?? y;
    if (
      src.kind === Island.lands.Monster &&
      inBounds(tx, ty) &&
      space.grid[tx][ty].kind !== Island.lands.SpaceEarth
    ) {
      space.grid[tx][ty] = src;
      space.grid[x][y] = { kind: Island.lands.Sea, value: 0 };
    }
  }

  ctx.logEvent(
    {
      v: 1,
      kind: "qhako.spaceEvent",
      island: island.name,
      eventKey: `cmd_${kind}`,
      point: [x, y],
    },
    island.id,
  );
  return 1;
}

export function processSpaceTurn(
  ctx: TurnContext,
  hako: Hakojima,
  random: (n: number) => number,
): void {
  const space = hako.spaceMap;
  const size = space.size;

  // 宇宙施設からの資源・不満度集計
  for (let x = 0; x < size; x++) {
    for (let y = 0; y < size; y++) {
      const cell = space.grid[x][y];
      if (!cell.nation) continue;
      const owner = hako.islands.find((i) => i.id === cell.nation);
      if (!owner) {
        space.grid[x][y] = { kind: Island.lands.Sea, value: 0 };
        continue;
      }
      if (cell.kind === Island.lands.SpaceCity) {
        owner.money = Math.min(settings.maxMoney, owner.money + 40);
        owner.spaceDissatisfaction++;
      } else if (cell.kind === Island.lands.SpaceFarm) {
        owner.food = Math.min(settings.maxFood, owner.food + 30);
      } else if (cell.kind === Island.lands.SpaceFactory) {
        owner.ore = Math.min(settings.maxOre, owner.ore + 10);
      }
    }
  }

  // 太陽風イベント（ランダム周期で発生し、未防衛の宇宙施設・衛星へ被害）
  if (space.solarWindTurn === undefined) {
    space.solarWindTurn = ctx.turn + 15 + random(25);
  }
  if (ctx.turn >= space.solarWindTurn) {
    for (let x = 0; x < size; x++) {
      for (let y = 0; y < size; y++) {
        const cell = space.grid[x][y];
        if (
          cell.kind === Island.lands.Sea ||
          cell.kind === Island.lands.SpaceEarth ||
          cell.kind === Island.lands.SpaceDefence
        ) {
          continue;
        }
        // 周囲1ヘクスに宇宙防衛施設があれば軽減
        let defended = false;
        for (let d = 1; d < 7; d++) {
          const pt = stepHex(x, y, d);
          if (
            inBounds(pt.sx, pt.sy) &&
            space.grid[pt.sx][pt.sy].kind === Island.lands.SpaceDefence
          ) {
            defended = true;
            break;
          }
        }
        if (defended) continue;
        if (random(100) < 15) {
          if (cell.kind === Island.lands.SpaceCity && cell.value > 20) {
            cell.value = Math.max(10, cell.value - 20);
          } else if (cell.kind === Island.lands.SpaceSatellite) {
            const owner = hako.islands.find((i) => i.id === cell.nation);
            if (owner && owner.satellites[cell.value] > 0) {
              owner.satellites[cell.value]--;
            }
            space.grid[x][y] = { kind: Island.lands.Sea, value: 0 };
          }
        }
      }
    }
    ctx.logEvent(
      {
        v: 1,
        kind: "qhako.spaceEvent",
        island: hako.islands[0]?.name ?? "Space",
        eventKey: "solarWind",
      },
      0,
    );
    space.solarWindTurn = ctx.turn + 20 + random(25);
  }

  // 衛星EN自動回復 (+5/T、上限100)
  for (let x = 0; x < size; x++) {
    for (let y = 0; y < size; y++) {
      const c = space.grid[x][y];
      if (c.kind === Island.lands.SpaceSatellite) {
        c.value2 = Math.min(100, (c.value2 ?? 100) + 5);
      }
    }
  }

  // 人工衛星維持費 & 気象衛星緩和 & 宇宙不満度による独立蜂起 & 宇宙災害
  for (const island of hako.islands) {
    if ((island.satellites[0] ?? 0) > 0) {
      const w = parseWeather(island.weather);
      if (w.today >= 5) {
        island.weather = encodeWeather(w.dayAfter, w.tomorrow, 4, w.whp);
      }
    }
    const satCount = island.satellites.reduce((a, b) => a + b, 0);
    if (satCount > 0) {
      island.money = Math.max(0, island.money - satCount * 20);
    }
    if (island.spaceDissatisfaction >= 50 && random(10) === 0) {
      island.spaceDissatisfaction = 0;
      for (let x = 0; x < size; x++) {
        for (let y = 0; y < size; y++) {
          if (space.grid[x][y].nation === island.id) {
            space.grid[x][y].nation = 0;
          }
        }
      }
      ctx.logEvent(
        {
          v: 1,
          kind: "qhako.spaceEvent",
          island: island.name,
          eventKey: "rebellion",
        },
        island.id,
      );
    }
  }

  // 宇宙怪獣4種の地球特攻 / 太陽風 / 宇宙巨大隕石
  if (random(1000) < 5 && hako.islands.length > 0) {
    const targetIsl = hako.islands[random(hako.islands.length)];
    const px = random(settings.islandSize);
    const py = random(settings.islandSize);
    if (targetIsl.lands[px]?.[py]?.kind === Island.lands.Town) {
      targetIsl.lands[px][py] = {
        kind: Island.lands.Monster,
        value: encodeMonsterValue(32 + random(4), 10),
      };
      ctx.logEvent(
        {
          v: 1,
          kind: "qhako.spaceEvent",
          island: targetIsl.name,
          eventKey: "spaceMonsterAttack",
          point: [px, py],
        },
        targetIsl.id,
      );
    }
  }
}
