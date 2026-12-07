import coms from "../coms";
import type Hakojima from "../Hakojima";
import {
  addBaseExp,
  countGrow,
  encodeMonsterValue,
  expToLevel,
  HEX_RANGE_1,
  HEX_RANGE_2,
  monsterSpec,
  shipSpec,
  stepHex,
} from "../hex";
import * as Island from "../Island";
import { addMonsterPrize, formatPrize, parsePrize } from "../prize";
import settings from "../settings";
import { encodeWeather, parseWeather } from "../weather";
import type { TurnContext } from "./context";

export const OCEAN_LOG_ID = 888;
export const SPACE_LOG_ID = 999;

interface SolarWindState {
  active: boolean;
  startTurn: number;
}

const solarWindStateMap = new WeakMap<Island.SubmapState, SolarWindState>();

export function isSolarWindActive(space: Island.SubmapState): boolean {
  return solarWindStateMap.get(space)?.active ?? false;
}

function inSubmapBounds(size: number, x: number, y: number): boolean {
  return x >= 0 && x < size && y >= 0 && y < size;
}

function safeRand(random: (n: number) => number, n: number): number {
  if (n <= 1) return 0;
  const r = random(n);
  return ((r % n) + n) % n;
}

function ensureSpaceEarth(space: Island.SubmapState): {
  ex: number;
  ey: number;
} {
  const ex = Math.min(7, Math.max(0, Math.floor((space.size - 1) / 2)));
  const ey = Math.min(7, Math.max(0, Math.floor((space.size - 1) / 2)));
  // 既に地球があればその座標を返す
  for (let x = 0; x < space.size; x++) {
    for (let y = 0; y < space.size; y++) {
      if (space.grid[x]?.[y]?.kind === Island.lands.SpaceEarth) {
        return { ex: x, ey: y };
      }
    }
  }
  if (inSubmapBounds(space.size, ex, ey)) {
    space.grid[ex][ey] = { kind: Island.lands.SpaceEarth, value: 0, nation: 0 };
  }
  return { ex, ey };
}

/**
 * 共通海域マップ (12x12) を現役島リストと同期する (Perl OceanMente 準拠)。
 * - 消滅・削除島は無人島(71)へ戻し、所属海域船を削除する。
 * - 新規島は既存無人島(71)をランダム置換して配置する。
 */
export function syncOceanMap(
  hako: Hakojima,
  random: (n: number) => number = (n) => Math.floor(Math.random() * n),
): void {
  const ocean = hako.oceanMap;
  const size = ocean.size;
  const activeIds = new Set(hako.islands.map((i) => i.id));
  const placedIds = new Set<number>();

  // 1. 消滅・削除した島のプレイヤーマスを無人島(71)へ戻し、所属海域船を削除
  for (let x = 0; x < size; x++) {
    for (let y = 0; y < size; y++) {
      const cell = ocean.grid[x][y];
      if (cell.kind === Island.lands.OceanPlayer) {
        if (activeIds.has(cell.value)) {
          placedIds.add(cell.value);
        } else {
          ocean.grid[x][y] = { kind: Island.lands.OceanIsland, value: 0 };
        }
      } else if (cell.kind >= 101 && cell.kind <= 116) {
        const ownerId = shipSpec(cell.value).ownerId;
        if (ownerId > 0 && !activeIds.has(ownerId)) {
          ocean.grid[x][y] = { kind: Island.lands.Sea, value: 0 };
        }
      }
    }
  }

  // 2. 無人島(OceanIsland=71)が不足していればマップ全体へ分散配置
  const uninhabitedSpots: Array<[number, number]> = [];
  for (let x = 0; x < size; x++) {
    for (let y = 0; y < size; y++) {
      if (ocean.grid[x][y].kind === Island.lands.OceanIsland) {
        uninhabitedSpots.push([x, y]);
      }
    }
  }
  const desiredUninhabited = Math.max(8, hako.islands.length + 4);
  if (uninhabitedSpots.length < desiredUninhabited) {
    const seaCells: Array<[number, number]> = [];
    for (let x = 0; x < size; x++) {
      for (let y = 0; y < size; y++) {
        if (ocean.grid[x][y].kind === Island.lands.Sea) {
          seaCells.push([x, y]);
        }
      }
    }
    while (
      uninhabitedSpots.length < desiredUninhabited &&
      seaCells.length > 0
    ) {
      const idx = safeRand(random, seaCells.length);
      const [ux, uy] = seaCells.splice(idx, 1)[0];
      ocean.grid[ux][uy] = { kind: Island.lands.OceanIsland, value: 0 };
      uninhabitedSpots.push([ux, uy]);
    }
  }

  // 3. 未配置の現役島を既存無人島(71)のランダム置換で配置
  for (const island of hako.islands) {
    if (placedIds.has(island.id)) continue;
    if (uninhabitedSpots.length > 0) {
      const pick = safeRand(random, uninhabitedSpots.length);
      const [px, py] = uninhabitedSpots.splice(pick, 1)[0];
      ocean.grid[px][py] = {
        kind: Island.lands.OceanPlayer,
        value: island.id,
        value2: 5, // シールド耐久
      };
      placedIds.add(island.id);
    } else {
      // 無人島枯渇時フォールバック: 空き海マスへランダム配置
      const fallbackSea: Array<[number, number]> = [];
      for (let x = 0; x < size; x++) {
        for (let y = 0; y < size; y++) {
          if (ocean.grid[x][y].kind === Island.lands.Sea) {
            fallbackSea.push([x, y]);
          }
        }
      }
      if (fallbackSea.length > 0) {
        const [px, py] = fallbackSea[safeRand(random, fallbackSea.length)];
        ocean.grid[px][py] = {
          kind: Island.lands.OceanPlayer,
          value: island.id,
          value2: 5,
        };
        placedIds.add(island.id);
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
  if (!ocean || !inSubmapBounds(ocean.size, x, y)) {
    return 0;
  }

  // Perl hako-turn.cgi:4052-4064: 自島基地（Base/Sbase/Dokan/SS防衛）必須・Lv分ループ
  const bases: Array<{ bx: number; by: number; level: number }> = [];
  for (let bx = 0; bx < settings.islandSize; bx++) {
    for (let by = 0; by < settings.islandSize; by++) {
      const c = island.lands[bx]?.[by];
      if (!c) continue;
      if (
        c.kind === Island.lands.Base ||
        c.kind === Island.lands.Sbase ||
        c.kind === Island.lands.Dokan ||
        (c.kind === Island.lands.Defence && c.value === 3)
      ) {
        bases.push({ bx, by, level: Math.max(1, expToLevel(c)) });
      }
    }
  }
  if (bases.length === 0) {
    ctx.logEvent(
      {
        v: 1,
        kind: "missile.noBase",
        island: island.name,
        comId: kind,
      },
      island.id,
    );
    return 0;
  }

  let remaining = command.arg > 0 ? command.arg : 10000;
  const err =
    kind === Commands.oceanMissileNM.id
      ? 19
      : kind === Commands.oceanMissileST.id
        ? 8
        : 1;

  let fired = 0;
  for (const base of bases) {
    let shots = base.level;
    while (shots > 0 && remaining > 0 && island.money >= cost) {
      shots--;
      remaining--;
      fired++;
      island.money -= cost;

      let r = err > 1 ? ctx.random(err) : 0;
      if (kind === Commands.oceanMissileST.id && r === 7) {
        r = 0;
      }
      const pt = stepHex(x, y, r);
      if (!inSubmapBounds(ocean.size, pt.sx, pt.sy)) {
        continue;
      }
      const tx = pt.sx;
      const ty = pt.sy;
      const cell = ocean.grid[tx][ty];

      if (cell.kind === Island.lands.OceanPlayer) {
        // Perl hako-turn.cgi:4099-4113: 他島攻撃（国連保護チェック→シールド減算→巨大隕石/隕石）
        const targetIsl = ctx.getIsland(cell.value);
        if (!targetIsl) continue;
        const underUN =
          settings.unProtectionTurns > 0 &&
          (targetIsl.turnsu + targetIsl.evil < settings.unProtectionTurns ||
            targetIsl.evil === 0);
        if (underUN) {
          ctx.logEvent(
            {
              v: 1,
              kind: "qhako.oceanEvent",
              island: island.name,
              eventKey: "missileSplash",
              point: [tx, ty],
            },
            island.id,
            OCEAN_LOG_ID,
          );
        } else if ((cell.value2 ?? 0) > 0) {
          cell.value2 = (cell.value2 ?? 0) - 1;
          ctx.logEvent(
            {
              v: 1,
              kind: "qhako.oceanEvent",
              island: island.name,
              eventKey: "shieldHit",
              point: [tx, ty],
            },
            island.id,
            OCEAN_LOG_ID,
          );
        } else {
          // シールド0: 1%で巨大ミサイル、99%で相手島へ隕石被害
          if (ctx.random(100) === 0) {
            const tMemo = ctx.islandMemo[targetIsl.id];
            if (tMemo) tMemo.bigmissile++;
          } else {
            for (let m = 0; m < 5; m++) {
              const mx = ctx.random(settings.islandSize);
              const my = ctx.random(settings.islandSize);
              if (targetIsl.lands[mx]?.[my]) {
                const tk = targetIsl.lands[mx][my].kind;
                if (tk !== Island.lands.Sea && tk !== Island.lands.Mountain) {
                  targetIsl.lands[mx][my] = {
                    kind: Island.lands.Waste,
                    value: 0,
                  };
                }
              }
            }
          }
          ctx.logEvent(
            {
              v: 1,
              kind: "qhako.oceanEvent",
              island: targetIsl.name,
              eventKey: "playerHit",
              point: [tx, ty],
            },
            island.id,
            OCEAN_LOG_ID,
          );
        }
      } else if (cell.kind === Island.lands.OceanMonster) {
        // Perl hako-turn.cgi:4116-4155: 海域怪獣（賞金2倍・経験値・餌・怪獣賞）
        const encoded = cell.value >= 100;
        const mKind = encoded ? Math.floor(cell.value / 100) : 9;
        const curHp = encoded ? cell.value % 100 : cell.value;
        const dmg = kind === Commands.oceanMissilePP.id && !encoded ? 3 : 1;
        const nextHp = curHp - dmg;
        if (nextHp <= 0) {
          ocean.grid[tx][ty] = { kind: Island.lands.Sea, value: 0 };
          const expGain = settings.monsterExp[mKind] ?? 10;
          addBaseExp(island, base.bx, base.by, expGain);
          island.allex += expGain;
          island.esa = mKind;
          // 怪獣賞付与
          const updatedPrize = addMonsterPrize(parsePrize(island.prize), mKind);
          island.prize = formatPrize(updatedPrize);
          // 海域怪獣賞金2倍
          const baseValue = settings.monsterValue[mKind] ?? 500;
          const bounty = baseValue > 0 ? baseValue * 2 : 1000;
          island.money = Math.min(settings.maxMoney, island.money + bounty);
          ctx.addPrizeMoney?.(island.id, bounty);
          ctx.logEvent(
            {
              v: 1,
              kind: "qhako.oceanEvent",
              island: island.name,
              eventKey: "monsterKilled",
              point: [tx, ty],
            },
            island.id,
            OCEAN_LOG_ID,
          );
        } else {
          ocean.grid[tx][ty].value = encoded
            ? encodeMonsterValue(mKind, nextHp)
            : nextHp;
          ctx.logEvent(
            {
              v: 1,
              kind: "qhako.oceanEvent",
              island: island.name,
              eventKey: "monsterHit",
              point: [tx, ty],
            },
            island.id,
            OCEAN_LOG_ID,
          );
        }
      } else {
        ctx.logEvent(
          {
            v: 1,
            kind: "qhako.oceanEvent",
            island: island.name,
            eventKey: "missileSplash",
            point: [tx, ty],
          },
          island.id,
          OCEAN_LOG_ID,
        );
      }
    }
  }

  return fired > 0 ? 1 : 0;
}

export function processOceanTurn(
  ctx: TurnContext,
  hako: Hakojima,
  random: (n: number) => number,
): void {
  const ocean = hako.oceanMap;
  const size = ocean.size;

  // Perl oceanHex (hako-turn.cgi:9310-9355): ランダム順走査 & 移動済みフラグで二重移動バグ防止
  const coords: Array<[number, number]> = [];
  for (let x = 0; x < size; x++) {
    for (let y = 0; y < size; y++) {
      coords.push([x, y]);
    }
  }
  for (let i = coords.length - 1; i > 0; i--) {
    const j = safeRand(random, i + 1);
    const tmp = coords[i];
    coords[i] = coords[j];
    coords[j] = tmp;
  }

  // 海域怪獣の出現（HP 3倍: シーいのら(9) or シーゴースト(21)）
  if (settings.disMonster > 0 && random(100) < 8) {
    const rx = safeRand(random, size);
    const ry = safeRand(random, size);
    if (ocean.grid[rx][ry].kind === Island.lands.Sea) {
      const mKind = random(2) === 0 ? 9 : 21;
      const bhp = settings.monsterBHP[mKind] ?? 3;
      const dhp = settings.monsterDHP[mKind] ?? 2;
      const hp = (bhp + (dhp > 0 ? random(dhp) : 0)) * 3;
      ocean.grid[rx][ry] = {
        kind: Island.lands.OceanMonster,
        value: encodeMonsterValue(mKind, Math.min(99, hp)),
      };
    }
  }

  const moved: number[][] = Array.from({ length: size }, () =>
    Array.from({ length: size }, () => 0),
  );

  for (const [x, y] of coords) {
    const cell = ocean.grid[x][y];
    if (cell.kind !== Island.lands.OceanMonster) continue;
    if (moved[x][y] >= 2) continue;

    const encoded = cell.value >= 100;
    const mKind = encoded
      ? Math.floor(cell.value / 100)
      : random(2) === 0
        ? 9
        : 21;
    const mHp = encoded
      ? Math.max(1, cell.value % 100)
      : Math.max(1, cell.value);

    const pt = stepHex(x, y, safeRand(random, 6) + 1);
    if (!inSubmapBounds(size, pt.sx, pt.sy)) continue;
    const dest = ocean.grid[pt.sx][pt.sy];

    if (dest.kind === Island.lands.OceanPlayer) {
      const targetIsl = hako.islands.find((i) => i.id === dest.value);
      if (targetIsl) {
        // Perl準拠: 同種別・同HPのまま外周の海マスへ上陸（資金減なし・HPクランプなし）
        const iSize = settings.islandSize;
        const perimeterSea: Array<[number, number]> = [];
        for (let lx = 0; lx < iSize; lx++) {
          for (let ly = 0; ly < iSize; ly++) {
            const isEdge =
              lx === 0 || ly === 0 || lx === iSize - 1 || ly === iSize - 1;
            if (isEdge && targetIsl.lands[lx][ly].kind === Island.lands.Sea) {
              perimeterSea.push([lx, ly]);
            }
          }
        }
        let landingSpot: [number, number] | null = null;
        if (perimeterSea.length > 0) {
          landingSpot = perimeterSea[safeRand(random, perimeterSea.length)];
        } else {
          for (let lx = 0; lx < iSize && !landingSpot; lx++) {
            for (let ly = 0; ly < iSize && !landingSpot; ly++) {
              if (targetIsl.lands[lx][ly].kind === Island.lands.Sea) {
                landingSpot = [lx, ly];
              }
            }
          }
        }
        if (landingSpot) {
          const [lx, ly] = landingSpot;
          targetIsl.lands[lx][ly] = {
            kind: Island.lands.Monster,
            value: encodeMonsterValue(mKind, mHp),
          };
          ocean.grid[x][y] = { kind: Island.lands.Sea, value: 0 };
          ctx.logEvent(
            {
              v: 1,
              kind: "qhako.oceanEvent",
              island: targetIsl.name,
              eventKey: "monsterAttack",
              point: [pt.sx, pt.sy],
            },
            targetIsl.id,
            OCEAN_LOG_ID,
          );
        }
      }
    } else if (dest.kind === Island.lands.Sea) {
      ocean.grid[pt.sx][pt.sy] = cell;
      ocean.grid[x][y] = { kind: Island.lands.Sea, value: 0 };
      const special = settings.monsterSpecial[mKind] ?? 0;
      if (special === 1) {
        moved[pt.sx][pt.sy] = moved[x][y] + 1;
      } else if (special !== 2) {
        moved[pt.sx][pt.sy] = 2;
      }
    }
  }
}

/**
 * 宇宙広域被害ルーチン (Perl hako-turn.cgi:7520 wideDamageSpace)。
 * mode===0 または中心(i===0)は虚無(Sea)化、それ以外は破壊ユニット(SpaceUnit lv=20)化。
 */
export function wideDamageSpace(
  ctx: TurnContext,
  space: Island.SubmapState,
  x: number,
  y: number,
  range: number,
  mode: 0 | 1,
): void {
  const size = space.size;
  for (let i = 0; i < range; i++) {
    const { sx, sy } = stepHex(x, y, i);
    if (!inSubmapBounds(size, sx, sy)) continue;
    const cell = space.grid[sx][sy];
    if (
      cell.kind === Island.lands.SpaceEarth ||
      cell.kind === Island.lands.Sea
    ) {
      continue;
    }
    if (mode === 0 || i === 0) {
      space.grid[sx][sy] = {
        kind: Island.lands.Sea,
        value: 0,
        value2: 0,
        nation: 0,
      };
    } else {
      space.grid[sx][sy] = {
        kind: Island.lands.SpaceUnit,
        value: 20,
        value2: 0,
        nation: 0,
      };
    }
    ctx.logEvent(
      {
        v: 1,
        kind: "qhako.spaceEvent",
        island: "宇宙",
        eventKey: "wideDamageSpace",
        point: [sx, sy],
      },
      SPACE_LOG_ID,
    );
  }
}

function hasSpaceFactory(space: Island.SubmapState, islandId: number): boolean {
  for (let x = 0; x < space.size; x++) {
    for (let y = 0; y < space.size; y++) {
      const c = space.grid[x][y];
      if (c.kind === Island.lands.SpaceFactory && c.nation === islandId) {
        return true;
      }
    }
  }
  return false;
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
  if (!space || !inSubmapBounds(space.size, x, y)) return 0;

  // 地球初期配置保証
  ensureSpaceEarth(space);

  // Perl hako-turn.cgi:3553-3560: 宇宙賞必須 (bit 9 = 512) & 太陽風中は宇宙開発中止
  const isMissileOrBuild =
    kind !== Commands.satControl.id && kind !== Commands.spaceTransport.id;
  if (isMissileOrBuild) {
    const flags = parsePrize(island.prize).flags;
    if ((flags & 512) === 0) {
      ctx.logEvent(
        {
          v: 1,
          kind: "qhako.spaceEvent",
          island: island.name,
          eventKey: "noSpacePrize",
          point: [x, y],
        },
        island.id,
        SPACE_LOG_ID,
      );
      return 0;
    }
    if (isSolarWindActive(space)) {
      ctx.logEvent(
        {
          v: 1,
          kind: "qhako.spaceEvent",
          island: island.name,
          eventKey: "solarWindAbort",
          point: [x, y],
        },
        island.id,
        SPACE_LOG_ID,
      );
      return 0;
    }
  }

  // 宇宙ミサイル系 (126, 137, 138, 139)
  if (
    kind === Commands.spaceMissile.id ||
    kind === Commands.spaceMissileGM.id ||
    kind === Commands.spaceMissilePP.id ||
    kind === Commands.spaceMissileMGM.id
  ) {
    // Perl hako-turn.cgi:3605-3820: 自島 SpaceBase 必須・Lv分ループ
    const bases: Array<{ bx: number; by: number; level: number }> = [];
    for (let bx = 0; bx < space.size; bx++) {
      for (let by = 0; by < space.size; by++) {
        const c = space.grid[bx][by];
        if (c.kind === Island.lands.SpaceBase && c.nation === island.id) {
          bases.push({ bx, by, level: Math.max(1, expToLevel(c)) });
        }
      }
    }
    if (bases.length === 0) {
      ctx.logEvent(
        {
          v: 1,
          kind: "missile.noBase",
          island: island.name,
          comId: kind,
        },
        island.id,
        SPACE_LOG_ID,
      );
      return 0;
    }

    let remaining =
      kind === Commands.spaceMissileMGM.id ? 1 : arg > 0 ? arg : 10000;
    const err =
      kind === Commands.spaceMissile.id
        ? 19
        : kind === Commands.spaceMissilePP.id
          ? 7
          : 1;

    let fired = 0;
    for (const base of bases) {
      let shots = base.level;
      while (shots > 0 && remaining > 0 && island.money >= cost) {
        shots--;
        remaining--;
        fired++;

        let aimX = x;
        let aimY = y;
        if (kind === Commands.spaceMissileMGM.id) {
          // Perl hako-turn.cgi:3625-3645: 怪獣誘導弾は硬化していない宇宙怪獣を自動追尾攻撃
          let foundMonster = false;
          for (let mx = 0; mx < space.size && !foundMonster; mx++) {
            for (let my = 0; my < space.size && !foundMonster; my++) {
              const mc = space.grid[mx][my];
              if (mc.kind === Island.lands.Monster) {
                const mKind = monsterSpec(mc.value).kind;
                const sp = settings.monsterSpecial[mKind] ?? 0;
                const hardened =
                  (sp === 3 && ctx.turn % 2 === 1) ||
                  (sp === 4 && ctx.turn % 2 === 0);
                if (!hardened) {
                  aimX = mx;
                  aimY = my;
                  foundMonster = true;
                }
              }
            }
          }
          if (!foundMonster) {
            return 0;
          }
        } else if (ctx.random(2) === 0) {
          // Perl hako-turn.cgi:3646: 通常宇宙ミサイルは50%で外れる
          continue;
        }

        island.money -= cost;

        const r = err > 1 ? ctx.random(err) : 0;
        const pt = stepHex(aimX, aimY, r);
        if (!inSubmapBounds(space.size, pt.sx, pt.sy)) {
          continue;
        }
        const tx = pt.sx;
        const ty = pt.sy;
        const dest = space.grid[tx][ty];

        if (
          dest.kind === Island.lands.Sea ||
          dest.kind === Island.lands.SpaceEarth
        ) {
          continue;
        }

        // Perl hako-turn.cgi:3677-3704: 周囲2hex 宇宙防衛施設による迎撃（MGM・防衛直撃を除く）
        if (
          kind !== Commands.spaceMissileMGM.id &&
          dest.kind !== Island.lands.SpaceDefence
        ) {
          let intercepted = false;
          for (let d = 1; d < HEX_RANGE_2; d++) {
            const dp = stepHex(tx, ty, d);
            if (!inSubmapBounds(space.size, dp.sx, dp.sy)) continue;
            const dc = space.grid[dp.sx][dp.sy];
            if (
              dc.kind === Island.lands.SpaceDefence &&
              (dc.nation === dest.nation || !dest.nation || !dc.nation)
            ) {
              intercepted = true;
              break;
            }
          }
          if (intercepted) continue;
        }

        if (dest.kind === Island.lands.SpaceUnit) {
          if (dest.value < 10) {
            space.grid[tx][ty] = {
              kind: Island.lands.Sea,
              value: 0,
              value2: 0,
              nation: 0,
            };
          } else {
            space.grid[tx][ty] = {
              kind: Island.lands.SpaceUnit,
              value: 20,
              value2: 0,
              nation: 0,
            };
          }
        } else if (dest.kind === Island.lands.Monster) {
          const spec = monsterSpec(dest.value);
          if (spec.hp <= 1) {
            space.grid[tx][ty] = {
              kind: Island.lands.Sea,
              value: 0,
              value2: 0,
              nation: 0,
            };
            const expGain = settings.monsterExp[spec.kind] ?? 10;
            const baseCell = space.grid[base.bx][base.by];
            if (baseCell.kind === Island.lands.SpaceBase) {
              baseCell.value = Math.min(
                settings.maxExpPoint,
                baseCell.value + expGain,
              );
              baseCell.value2 = Math.max(0, (baseCell.value2 ?? 0) - 6);
            }
            island.allex += expGain;
            island.esa = spec.kind;
            const updatedPrize = addMonsterPrize(
              parsePrize(island.prize),
              spec.kind,
            );
            island.prize = formatPrize(updatedPrize);
            const bounty = settings.monsterValue[spec.kind] ?? 0;
            if (bounty > 0) {
              island.money = Math.min(settings.maxMoney, island.money + bounty);
              ctx.addPrizeMoney?.(island.id, bounty);
            }
          } else {
            dest.value = encodeMonsterValue(spec.kind, spec.hp - 1);
          }
        } else {
          // Perl hako-turn.cgi:3718-3759: 施設耐久ダメージ・破壊時ユニット化・20%中立化
          let dmg = 10;
          let minThreshold = 10;
          if (dest.kind === Island.lands.SpaceCity) {
            dmg = ctx.random(40) + 10;
          } else if (dest.kind === Island.lands.SpaceFarm) {
            dmg = 5;
          } else if (dest.kind === Island.lands.SpaceFactory) {
            dmg = 10;
            minThreshold = 30;
          } else if (dest.kind === Island.lands.SpaceSatellite) {
            dmg = 40;
          }

          if (dest.kind === Island.lands.SpaceSatellite) {
            const curFuel = (dest.value2 ?? 100) - dmg;
            if (curFuel < minThreshold) {
              const prevOwner = dest.nation
                ? ctx.getIsland(dest.nation)
                : undefined;
              if (prevOwner && (prevOwner.satellites[dest.value] ?? 0) > 0) {
                prevOwner.satellites[dest.value]--;
              }
              space.grid[tx][ty] = {
                kind: Island.lands.SpaceUnit,
                value: 10,
                value2: 0,
                nation: 0,
              };
            } else {
              dest.value2 = curFuel;
              if (ctx.random(5) === 0) dest.nation = 0;
            }
          } else {
            dest.value -= dmg;
            if (dest.value < minThreshold) {
              space.grid[tx][ty] = {
                kind: Island.lands.SpaceUnit,
                value: 10,
                value2: 0,
                nation: 0,
              };
            } else {
              dest.value2 = (dest.value2 ?? 0) + 8;
              if (ctx.random(5) === 0) {
                dest.nation = 0;
              }
            }
          }

          const baseCell = space.grid[base.bx][base.by];
          if (baseCell.kind === Island.lands.SpaceBase) {
            baseCell.value = Math.min(settings.maxExpPoint, baseCell.value + 2);
            baseCell.value2 = Math.max(0, (baseCell.value2 ?? 0) - 6);
            island.allex += 2;
          }
        }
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
      SPACE_LOG_ID,
    );
    return fired > 0 ? 1 : 0;
  }

  // 宇宙食料打上げ (123)
  if (kind === Commands.spaceFood.id) {
    const foodUse = Math.min(island.food, Math.max(100, (arg || 1) * 100));
    island.food = Math.max(0, island.food - foodUse);
    island.spaceDissatisfaction = Math.max(0, island.spaceDissatisfaction - 15);
    const dest = space.grid[x][y];
    if (dest.kind === Island.lands.SpaceCity && dest.nation === island.id) {
      dest.value = Math.min(200, dest.value + Math.floor(foodUse / 20));
      dest.value2 = Math.max(0, (dest.value2 ?? 0) - 6);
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
      SPACE_LOG_ID,
    );
    return 1;
  }

  // 宇宙占領 (135)
  if (kind === Commands.spaceOccupy.id) {
    const dest = space.grid[x][y];
    if (
      dest.nation !== island.id &&
      dest.kind !== Island.lands.Sea &&
      dest.kind !== Island.lands.SpaceEarth &&
      dest.kind !== Island.lands.Monster
    ) {
      let count = 1;
      if (dest.nation && dest.nation > 0) {
        for (let d = 1; d < HEX_RANGE_1; d++) {
          const pt = stepHex(x, y, d);
          if (!inSubmapBounds(space.size, pt.sx, pt.sy)) continue;
          const adj = space.grid[pt.sx][pt.sy];
          if (adj.nation === dest.nation) {
            if (adj.kind === Island.lands.SpaceCity) {
              return 0;
            }
            count++;
          }
        }
        count = Math.min(5, count);
      }
      island.money -= cost;
      if (ctx.random(count) === 0) {
        dest.nation = island.id;
        dest.value2 = Math.max(0, (dest.value2 ?? 0) - 20);
      } else {
        dest.value2 = (dest.value2 ?? 0) + 20;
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
        SPACE_LOG_ID,
      );
      return 1;
    }
    return 0;
  }

  // 輸送・衛星制御（非建設コマンド）
  if (kind === Commands.spaceTransport.id) {
    island.money = Math.min(settings.maxMoney, island.money - cost + 300);
    ctx.logEvent(
      {
        v: 1,
        kind: "qhako.spaceEvent",
        island: island.name,
        eventKey: `cmd_${kind}`,
        point: [x, y],
      },
      island.id,
      SPACE_LOG_ID,
    );
    return 1;
  }

  if (kind === Commands.satControl.id) {
    island.money -= cost;
    const satType = arg % 5;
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
      const w = parseWeather(island.weather);
      island.weather = encodeWeather(
        Math.max(0, w.dayAfter - 1),
        Math.max(0, w.tomorrow - 1),
        Math.max(0, w.today - 1),
        Math.max(0, w.whp - 1),
      );
      if (satCell) satCell.value2 = curEn - 4;
    } else if (
      satType === 1 &&
      (island.satellites[1] ?? 0) > 0 &&
      curEn >= 10
    ) {
      island.money = Math.min(settings.maxMoney, island.money + 100);
      if (satCell) satCell.value2 = curEn - 10;
    } else if (
      satType === 3 &&
      (island.satellites[3] ?? 0) > 0 &&
      curEn >= 20
    ) {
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
    ctx.logEvent(
      {
        v: 1,
        kind: "qhako.spaceEvent",
        island: island.name,
        eventKey: `cmd_${kind}`,
        point: [x, y],
      },
      island.id,
      SPACE_LOG_ID,
    );
    return 1;
  }

  // 以下、宇宙建設・撤去系: Perl hako-turn.cgi:3865: 他島所有セルは保護
  const dest = space.grid[x][y];
  if (dest.nation && dest.nation !== 0 && dest.nation !== island.id) {
    return 0;
  }

  const isCompletedUnit =
    dest.kind === Island.lands.SpaceUnit && dest.value === 10;
  const isBuildBase = isCompletedUnit || dest.kind === Island.lands.SpaceCity;

  if (kind === Commands.spaceDestroy.id) {
    if (
      dest.kind === Island.lands.SpaceEarth ||
      dest.kind === Island.lands.Monster
    ) {
      return 0;
    }
    const wasOwn = dest.nation === island.id;
    island.money -= cost;
    space.grid[x][y] = {
      kind: Island.lands.Sea,
      value: 0,
      value2: 0,
      nation: 0,
    };
    ctx.logEvent(
      {
        v: 1,
        kind: "qhako.spaceEvent",
        island: island.name,
        eventKey: `cmd_${kind}`,
        point: [x, y],
      },
      island.id,
      SPACE_LOG_ID,
    );
    return wasOwn ? 0 : 1;
  }

  if (kind === Commands.spaceLaunch.id) {
    if (
      dest.kind === Island.lands.SpaceEarth ||
      dest.kind === Island.lands.Monster
    ) {
      return 0;
    }
    if (dest.kind !== Island.lands.SpaceUnit) {
      space.grid[x][y] = {
        kind: Island.lands.SpaceUnit,
        value: 0,
        value2: Math.max(0, (dest.value2 ?? 0) - 30),
        nation: island.id,
      };
    } else if (dest.value === 0) {
      dest.value = 1;
      dest.nation = island.id;
    } else {
      dest.value = 10;
      dest.nation = island.id;
    }
  } else if (
    kind === Commands.spaceCity.id ||
    kind === Commands.spacePioneer.id
  ) {
    if (isCompletedUnit) {
      space.grid[x][y] = {
        kind: Island.lands.SpaceCity,
        value: 1,
        value2: Math.max(0, (dest.value2 ?? 0) - 30),
        nation: island.id,
      };
    } else if (dest.kind === Island.lands.SpaceCity) {
      dest.value = Math.min(200, dest.value + 30);
      dest.value2 = Math.max(0, (dest.value2 ?? 0) - 30);
      dest.nation = island.id;
    } else {
      return 0;
    }
  } else if (kind === Commands.spaceFarm.id) {
    if (dest.kind === Island.lands.SpaceFarm) {
      dest.value = Math.min(50, dest.value + 5);
      dest.value2 = Math.max(0, (dest.value2 ?? 0) - 30);
      dest.nation = island.id;
    } else if (isBuildBase) {
      space.grid[x][y] = {
        kind: Island.lands.SpaceFarm,
        value: 10,
        value2: Math.max(0, (dest.value2 ?? 0) - 30),
        nation: island.id,
      };
    } else {
      return 0;
    }
  } else if (kind === Commands.spaceFactory.id) {
    if (dest.kind === Island.lands.SpaceFactory) {
      dest.value = Math.min(100, dest.value + 10);
      dest.value2 = Math.max(0, (dest.value2 ?? 0) - 30);
      dest.nation = island.id;
    } else if (isBuildBase) {
      space.grid[x][y] = {
        kind: Island.lands.SpaceFactory,
        value: 30,
        value2: Math.max(0, (dest.value2 ?? 0) - 30),
        nation: island.id,
      };
    } else {
      return 0;
    }
  } else if (kind === Commands.spaceBase.id) {
    if (!hasSpaceFactory(space, island.id)) {
      return 0;
    }
    if (dest.kind === Island.lands.SpaceBase) {
      dest.value = Math.min(settings.maxExpPoint, dest.value + 4);
      dest.value2 = Math.max(0, (dest.value2 ?? 0) - 30);
      dest.nation = island.id;
    } else if (isBuildBase) {
      space.grid[x][y] = {
        kind: Island.lands.SpaceBase,
        value: 0,
        value2: Math.max(0, (dest.value2 ?? 0) - 30),
        nation: island.id,
      };
    } else {
      return 0;
    }
  } else if (kind === Commands.spaceDefence.id) {
    if (isBuildBase) {
      space.grid[x][y] = {
        kind: Island.lands.SpaceDefence,
        value: 0,
        value2: Math.max(0, (dest.value2 ?? 0) - 30),
        nation: island.id,
      };
    } else {
      return 0;
    }
  } else if (kind >= Commands.satWeather.id && kind <= Commands.satDefence.id) {
    if (!hasSpaceFactory(space, island.id)) {
      return 0;
    }
    const satIdx = kind - Commands.satWeather.id;
    if (dest.kind === Island.lands.SpaceSatellite) {
      // 追加建設: 燃料 +75 (上限200)
      dest.value2 = Math.min(200, (dest.value2 ?? 0) + 75);
      dest.nation = island.id;
    } else if (isBuildBase) {
      island.satellites[satIdx] = (island.satellites[satIdx] ?? 0) + 1;
      space.grid[x][y] = {
        kind: Island.lands.SpaceSatellite,
        value: satIdx,
        value2: 100, // 衛星EN (初期100)
        nation: island.id,
      };
    } else {
      return 0;
    }
  } else {
    return 0;
  }

  island.money -= cost;
  ctx.logEvent(
    {
      v: 1,
      kind: "qhako.spaceEvent",
      island: island.name,
      eventKey: `cmd_${kind}`,
      point: [x, y],
    },
    island.id,
    SPACE_LOG_ID,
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
  const { ex: earthX, ey: earthY } = ensureSpaceEarth(space);

  // 1. 太陽風状態更新 (Perl spaceEstimate:8916-8935: 最低8T継続・収束後30+random(30)Tで再発)
  let swState = solarWindStateMap.get(space);
  if (!swState) {
    swState = { active: false, startTurn: 0 };
    solarWindStateMap.set(space, swState);
  }
  if (space.solarWindTurn === undefined) {
    space.solarWindTurn = ctx.turn + 30 + random(30);
  }
  if (swState.active) {
    if (ctx.turn >= swState.startTurn + 8 && random(5) === 0) {
      swState.active = false;
      space.solarWindTurn = ctx.turn + 30 + random(30);
      ctx.logEvent(
        {
          v: 1,
          kind: "qhako.spaceEvent",
          island: "宇宙",
          eventKey: "solarWindEnd",
        },
        SPACE_LOG_ID,
      );
    }
  } else if (ctx.turn >= space.solarWindTurn) {
    swState.active = true;
    swState.startTurn = ctx.turn;
    space.solarWindTurn = ctx.turn + 30 + random(30);
    ctx.logEvent(
      {
        v: 1,
        kind: "qhako.spaceEvent",
        island: "宇宙",
        eventKey: "solarWind",
      },
      SPACE_LOG_ID,
    );
  }
  const solarWind = swState.active;

  // 2. 開始集計 (spaceEstimate(0) 相当): ユニット建設自動進行・宇宙労働力 spop2 算出
  const spop2Map = new Map<number, number>();
  let spaceArea = 0;
  for (let x = 0; x < size; x++) {
    for (let y = 0; y < size; y++) {
      const cell = space.grid[x][y];
      if (
        cell.kind === Island.lands.Sea ||
        cell.kind === Island.lands.SpaceEarth
      ) {
        cell.nation = 0;
        cell.value2 = 0;
        continue;
      }
      spaceArea++;
      if (cell.nation) {
        const owner = hako.islands.find((i) => i.id === cell.nation);
        if (!owner) {
          cell.nation = 0;
          cell.value2 = Math.max(0, (cell.value2 ?? 0) - 30);
        } else if (cell.kind === Island.lands.SpaceCity) {
          spop2Map.set(
            owner.id,
            (spop2Map.get(owner.id) ?? 0) + cell.value * 2,
          );
        }
      }
      // ユニット自動建設進行 (0 -> 1 -> 10; 20は破壊ユニットのまま)
      if (cell.kind === Island.lands.SpaceUnit) {
        if (cell.value === 0) {
          cell.value = 1;
        } else if (cell.value !== 20) {
          cell.value = 10;
        }
      }
    }
  }

  // 3. 宇宙セル成長・経済・衛星燃料消費＆落下・不満度波及・巨大隕石 (spaceHex 相当)
  const movedSpaceMons = new Set<string>();
  for (let x = 0; x < size; x++) {
    for (let y = 0; y < size; y++) {
      const cell = space.grid[x][y];
      if (
        cell.kind === Island.lands.Sea ||
        cell.kind === Island.lands.SpaceEarth
      ) {
        continue;
      }
      const owner = cell.nation
        ? hako.islands.find((i) => i.id === cell.nation)
        : undefined;

      // 収入: 宇宙農場・宇宙工場は spop2 消費で lv * 5 億
      if (
        owner &&
        (cell.kind === Island.lands.SpaceFarm ||
          cell.kind === Island.lands.SpaceFactory)
      ) {
        const avail = spop2Map.get(owner.id) ?? 0;
        const used = Math.min(avail, cell.value);
        if (used > 0) {
          owner.money = Math.min(settings.maxMoney, owner.money + used * 5);
          spop2Map.set(owner.id, avail - used);
        }
      }

      if (cell.kind === Island.lands.SpaceCity) {
        // 宇宙都市自動成長
        const growMax = cell.value < 100 ? 18 : cell.value < 150 ? 9 : 3;
        cell.value = Math.min(200, cell.value + random(growMax));
        if (owner) {
          owner.spaceDissatisfaction++;
          cell.value2 = (cell.value2 ?? 0) + 1;
        }
      } else if (cell.kind === Island.lands.SpaceUnit && cell.value === 10) {
        // 完成ユニットの自動都市化 (1/10 & countGrow)
        if (random(10) === 0 && countGrow(space.grid, x, y) > 0) {
          space.grid[x][y] = {
            kind: Island.lands.SpaceCity,
            value: 1,
            value2: 10,
            nation: cell.nation ?? 0,
          };
        }
      } else if (cell.kind === Island.lands.SpaceSatellite) {
        // Perl spaceHex:9198-9225: 衛星燃料毎ターン-1、維持費 (e+1)*50億、燃料0で落下
        const fuel = cell.value2 ?? 0;
        const satType = cell.value;
        if (fuel > 0) {
          cell.value2 = fuel - 1;
          if (owner) {
            const upkeep = (satType + 1) * 50;
            owner.money -= upkeep;
            if (owner.money < 0) {
              owner.money = 0;
              cell.value2 = 0;
            }
          }
        } else {
          if (owner && (owner.satellites[satType] ?? 0) > 0) {
            owner.satellites[satType]--;
          }
          space.grid[x][y] = {
            kind: Island.lands.Sea,
            value: 0,
            value2: 0,
            nation: 0,
          };
          ctx.logEvent(
            {
              v: 1,
              kind: "qhako.spaceEvent",
              island: owner?.name ?? "宇宙",
              eventKey: "satelliteFall",
              point: [x, y],
            },
            owner?.id ?? SPACE_LOG_ID,
            SPACE_LOG_ID,
          );
          continue;
        }
      } else if (
        cell.kind === Island.lands.SpaceFactory &&
        (cell.value2 ?? 0) > 30 &&
        !solarWind &&
        random(1000000) < spaceArea * 10
      ) {
        // 宇宙巨大隕石
        wideDamageSpace(ctx, space, x, y, HEX_RANGE_1, 1);
        continue;
      } else if (
        cell.kind === Island.lands.Monster &&
        !solarWind &&
        !movedSpaceMons.has(`${x},${y}`)
      ) {
        // 宇宙怪獣移動（地球 (7,7) 方向）
        const dx = Math.sign(earthX - x);
        const dy = Math.sign(earthY - y);
        const nx = x + dx;
        const ny = y + dy;
        if (nx === earthX && ny === earthY) {
          space.grid[x][y] = { kind: Island.lands.Sea, value: 0 };
          if (hako.islands.length > 0) {
            const targetIsl =
              hako.islands[safeRand(random, hako.islands.length)];
            const px = safeRand(random, settings.islandSize);
            const py = safeRand(random, settings.islandSize);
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
                SPACE_LOG_ID,
              );
            }
          }
          continue;
        }
        if (
          inSubmapBounds(size, nx, ny) &&
          space.grid[nx][ny].kind !== Island.lands.SpaceEarth &&
          space.grid[nx][ny].kind !== Island.lands.Monster
        ) {
          space.grid[nx][ny] = cell;
          space.grid[x][y] = { kind: Island.lands.Sea, value: 0 };
          movedSpaceMons.add(`${nx},${ny}`);
        }
        continue;
      }

      // 不満度変動 & 独立蜂起＆周囲1hex波及 (Perl spaceHex:9264-9305)
      if (cell.kind === Island.lands.SpaceUnit) {
        cell.value2 = 20;
      } else if (!cell.nation) {
        cell.value2 = Math.max(0, (cell.value2 ?? 0) - 4);
      }

      const dis = cell.value2 ?? 0;
      if (dis > 30 && cell.nation && owner) {
        const prob = dis < 45 ? 1 : dis < 60 ? 3 : dis < 100 ? 8 : 20;
        if (random(100) < prob) {
          const prevNation = cell.nation;
          cell.value2 = Math.max(0, dis - 25);
          cell.nation = 0;
          ctx.logEvent(
            {
              v: 1,
              kind: "qhako.spaceEvent",
              island: owner.name,
              eventKey: "rebellion",
              point: [x, y],
            },
            owner.id,
            SPACE_LOG_ID,
          );
          // 周囲1hexへ不満度波及 (同所属+10 / 他所属-5)
          for (let d = 1; d < HEX_RANGE_1; d++) {
            const pt = stepHex(x, y, d);
            if (!inSubmapBounds(size, pt.sx, pt.sy)) continue;
            const adj = space.grid[pt.sx][pt.sy];
            if (adj.nation === prevNation) {
              adj.value2 = Math.min(200, (adj.value2 ?? 0) + 10);
            } else if (adj.nation && adj.nation > 0) {
              adj.value2 = Math.max(0, (adj.value2 ?? 0) - 5);
            }
          }
        }
      }
    }
  }

  // 4. 気象衛星緩和 (太陽風中は停止)
  if (!solarWind) {
    for (const island of hako.islands) {
      if ((island.satellites[0] ?? 0) > 0) {
        const w = parseWeather(island.weather);
        if (w.today >= 5) {
          island.weather = encodeWeather(w.dayAfter, w.tomorrow, 4, w.whp);
        }
      }
    }
  }

  // 5. 宇宙怪獣出現 (太陽風中は停止)
  if (!solarWind && settings.disMonster > 0 && random(1000) < 12) {
    const sx = safeRand(random, size);
    const sy = safeRand(random, size);
    if (space.grid[sx][sy].kind === Island.lands.Sea) {
      space.grid[sx][sy] = {
        kind: Island.lands.Monster,
        value: encodeMonsterValue(32 + safeRand(random, 4), 10),
      };
    }
  }
}
