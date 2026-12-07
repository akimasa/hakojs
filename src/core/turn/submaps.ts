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

  // 無人島(OceanIsland=71)が不足していれば固定配置パターンで補完
  let uninhabitedCount = 0;
  for (let x = 0; x < size; x++) {
    for (let y = 0; y < size; y++) {
      if (ocean.grid[x][y].kind === Island.lands.OceanIsland) {
        uninhabitedCount++;
      }
    }
  }
  const uninhabitedSpots: ReadonlyArray<[number, number]> = [
    [size - 1, 0],
    [0, size - 1],
    [size - 1, size - 1],
    [Math.floor(size / 2), 0],
  ];
  for (const [ux, uy] of uninhabitedSpots) {
    if (uninhabitedCount >= 4) break;
    if (ocean.grid[ux]?.[uy]?.kind === Island.lands.Sea) {
      ocean.grid[ux][uy] = { kind: Island.lands.OceanIsland, value: 0 };
      uninhabitedCount++;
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
            // 海域怪獣がプレイヤー島へ到達したら、シーいのら(9)またはシーゴースト(21)として上陸
            const seaMonKind = random(2) === 0 ? 9 : 21;
            const seaMonHp = Math.max(3, Math.min(12, cell.value));
            let landed = false;
            for (let lx = 0; lx < settings.islandSize && !landed; lx++) {
              for (let ly = 0; ly < settings.islandSize && !landed; ly++) {
                if (targetIsl.lands[lx][ly].kind === Island.lands.Sea) {
                  targetIsl.lands[lx][ly] = {
                    kind: Island.lands.Monster,
                    value: encodeMonsterValue(seaMonKind, seaMonHp),
                  };
                  landed = true;
                }
              }
            }
            if (landed) {
              ocean.grid[x][y] = { kind: Island.lands.Sea, value: 0 };
            }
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
  if ((kind < 120 || kind > 139) && kind !== Commands.spacePioneer.id) {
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
  } else if (kind === Commands.spacePioneer.id) {
    // 宇宙入植 ($HcomSPioneer): 宇宙ユニットまたは空きマスへ宇宙都市を入植し不満度を軽減
    const foodUse = Math.min(island.food, 200);
    island.food = Math.max(0, island.food - foodUse);
    space.grid[x][y] = {
      kind: Island.lands.SpaceCity,
      value: 30 + Math.floor(foodUse / 10),
      value2: 0,
      nation: island.id,
    };
    island.spaceDissatisfaction = Math.max(0, island.spaceDissatisfaction - 10);
  } else if (kind === Commands.spaceMissile.id) {
    // 宇宙ミサイル: 周囲1hexの宇宙防衛施設で迎撃判定
    let intercepted = false;
    for (let d = 1; d < 7; d++) {
      const pt = stepHex(x, y, d);
      if (
        inBounds(pt.sx, pt.sy) &&
        space.grid[pt.sx][pt.sy].kind === Island.lands.SpaceDefence
      ) {
        intercepted = true;
        break;
      }
    }
    const dest = space.grid[x][y];
    if (
      !intercepted &&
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
      // 周囲1hexに自島ユニットがあるか、対象セルの不満度(value2>=20)が高い場合のみ占領可
      let hasAdjacentOwn = false;
      let defendedByEnemy = false;
      for (let dx = -1; dx <= 1; dx++) {
        for (let dy = -1; dy <= 1; dy++) {
          const sx = x + dx;
          const sy = y + dy;
          if (sx < 0 || sy < 0 || sx >= space.size || sy >= space.size) {
            continue;
          }
          const c = space.grid[sx][sy];
          if (c.nation === island.id && c.kind !== Island.lands.Sea) {
            hasAdjacentOwn = true;
          }
          if (c.kind === Island.lands.SpaceDefence && c.nation !== island.id) {
            defendedByEnemy = true;
          }
        }
      }
      if ((hasAdjacentOwn || (dest.value2 ?? 0) >= 20) && !defendedByEnemy) {
        dest.nation = island.id;
        dest.value2 = 0;
      }
    }
  } else if (kind === Commands.spaceDestroy.id) {
    // Perl HcomSDestroy: 自島所有の宇宙施設のみ撤去可能
    const dest = space.grid[x][y];
    if (
      dest.kind !== Island.lands.Sea &&
      dest.kind !== Island.lands.SpaceEarth &&
      dest.nation === island.id
    ) {
      space.grid[x][y] = { kind: Island.lands.Sea, value: 0 };
    }
  } else if (
    kind === Commands.spaceMissileGM.id ||
    kind === Commands.spaceMissilePP.id
  ) {
    const dest = space.grid[x][y];
    let spaceIntercepted = false;
    for (let dx = -1; dx <= 1 && !spaceIntercepted; dx++) {
      for (let dy = -1; dy <= 1 && !spaceIntercepted; dy++) {
        const sx = x + dx;
        const sy = y + dy;
        if (sx < 0 || sy < 0 || sx >= space.size || sy >= space.size) continue;
        const c = space.grid[sx][sy];
        if (c.kind === Island.lands.SpaceDefence && c.nation !== island.id) {
          spaceIntercepted = true;
        }
      }
    }
    if (
      !spaceIntercepted &&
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
        // セル単位の不満度 (value2) 蓄積と個別独立蜂起
        cell.value2 = (cell.value2 ?? 0) + 1;
        if (cell.value2 >= 30 && random(10) === 0) {
          cell.nation = 0;
          cell.value2 = 0;
          ctx.logEvent(
            {
              v: 1,
              kind: "qhako.spaceEvent",
              island: owner.name,
              eventKey: "rebellion",
              point: [x, y],
            },
            owner.id,
          );
        }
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

  // 宇宙怪獣4種の宇宙マップ上出現・地球(8,8)方向への移動・到達時の地球特攻
  if (random(1000) < 12) {
    const sx = random(size);
    const sy = random(size);
    if (space.grid[sx][sy].kind === Island.lands.Sea) {
      space.grid[sx][sy] = {
        kind: Island.lands.Monster,
        value: encodeMonsterValue(32 + random(4), 10),
      };
    }
  }
  const earthX = Math.floor(size / 2);
  const earthY = Math.floor(size / 2);
  const movedSpaceMons = new Set<string>();
  for (let x = 0; x < size; x++) {
    for (let y = 0; y < size; y++) {
      if (movedSpaceMons.has(`${x},${y}`)) continue;
      const cell = space.grid[x][y];
      if (cell.kind !== Island.lands.Monster) continue;
      const dx = Math.sign(earthX - x);
      const dy = Math.sign(earthY - y);
      const nx = x + dx;
      const ny = y + dy;
      if (nx === earthX && ny === earthY) {
        // 地球到達 -> ランダムなプレイヤー島へ宇宙怪獣降下特攻
        space.grid[x][y] = { kind: Island.lands.Sea, value: 0 };
        if (hako.islands.length > 0) {
          const targetIsl = hako.islands[random(hako.islands.length)];
          const px = random(settings.islandSize);
          const py = random(settings.islandSize);
          if (targetIsl.lands[px]?.[py]?.kind === Island.lands.Town) {
            targetIsl.lands[px][py] = {
              kind: Island.lands.Monster,
              value: cell.value,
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
      } else if (
        inBounds(nx, ny) &&
        space.grid[nx][ny].kind !== Island.lands.SpaceEarth &&
        space.grid[nx][ny].kind !== Island.lands.Monster
      ) {
        space.grid[nx][ny] = cell;
        space.grid[x][y] = { kind: Island.lands.Sea, value: 0 };
        movedSpaceMons.add(`${nx},${ny}`);
      }
    }
  }
}
