import {
  chkAround,
  chkAroundEX,
  countAround,
  encodeMonsterValue,
  estimateIsland,
  HEX_RANGE_2,
  HEX_RANGE_3,
  HEX_RANGE_4,
  inBounds,
  isRestoredCell,
  isSeaKind,
  isUnderseaCityOrFarm,
  monsterSpec,
  replaceLandPreservingNation,
  resolveShipOwnerName,
  resolveUnderseaLogLand,
  seaAround,
  stepHex,
  wideDamage,
} from "../hex";
import * as Island from "../Island";
import { formatPrize, parsePrize } from "../prize";
import settings, { isDisasterHalvingTurn, isQhakoRuleset } from "../settings";
import { getWeatherTurnFlags, isWinterMonth } from "../weather";
import type { ForcedPunish, TurnContext } from "./context";
import { getQhakoEconomyMeta } from "./economy";
import {
  getAegisPool,
  isSss1ActiveTurn,
  isSss2ActiveTurn,
  resolveWarpProjectileTarget,
  setAegisPool,
  superDamageQhako,
} from "./missile";
import {
  spawnKInoraMultiHex,
  spawnMissileOverloadMonster,
} from "./qhakoMonsters";
import {
  createGhostShipCell,
  processShipSpawns,
  restoreUnderTerrain,
} from "./qhakoShips";
import { getEarthAttackCount } from "./submaps";

// Perl init-game.cgi:305-337: 5段階怪獣出現ホワイトリスト
const QHAKO_MONSTER_BORDERS = [1000, 2500, 4000, 6000, 8000] as const;
const QHAKO_MONSTER_L1 = [1, 2] as const;
const QHAKO_MONSTER_L2 = [1, 2, 3, 4, 5] as const;
const QHAKO_MONSTER_L3 = [1, 2, 3, 4, 5, 6, 7] as const;
const QHAKO_MONSTER_L4 = [1, 3, 4, 5, 6, 7, 8, 9, 10, 24, 26] as const;
const QHAKO_MONSTER_L5 = [3, 4, 5, 6, 7, 8, 9, 10, 19, 24, 26, 27] as const;

export type { ForcedPunish };

function isKaiteiPopDominant(island: Island.Island): boolean {
  const lands = island.lands;
  let landPop = 0;
  let seaPop = 0;
  const size = settings.islandSize;
  for (let x = 0; x < size; x++) {
    for (let y = 0; y < size; y++) {
      const c = lands[x]?.[y];
      if (!c) continue;
      if (c.kind === Island.lands.Town) {
        landPop += Math.min(200, c.value);
      } else if (c.kind === Island.lands.Slum) {
        landPop += c.value;
      } else if (c.kind === Island.lands.Bigcity) {
        landPop += 1000;
      } else if (c.kind === Island.lands.Megacity) {
        landPop += 300;
      } else if (c.kind === Island.lands.Hugecity) {
        if (c.value < 60) {
          landPop += 400;
        }
      } else if (c.kind === Island.lands.Tcity) {
        landPop += 300;
      } else if (c.kind === Island.lands.Oil && c.value >= 35) {
        seaPop += c.value;
      } else if (c.kind === Island.lands.Sea && c.kind2 === Island.lands.Town) {
        seaPop += c.value2 ?? 0;
      }
    }
  }
  for (const slot of island.underground) {
    if (
      slot.x < 0 ||
      slot.x >= size ||
      slot.y < 0 ||
      slot.y >= size ||
      lands[slot.x]?.[slot.y]?.kind !== Island.lands.Dokan
    ) {
      continue;
    }
    for (const row of slot.grid) {
      for (const ugCell of row) {
        if (ugCell.kind === 4) {
          landPop += Math.min(100, ugCell.value);
        }
      }
    }
  }
  return seaPop > landPop;
}

function applyMeteoImpact(
  ctx: TurnContext,
  targetIsland: Island.Island,
  x: number,
  y: number,
  qhakoMode: boolean,
  rpx: number[],
  rpy: number[],
): void {
  const id = targetIsland.id;
  const name = targetIsland.name;
  const lands = targetIsland.lands;
  const landKind = lands[x][y].kind;
  const lv = lands[x][y].value;
  const point: [number, number] = [x, y];

  // Perl hako-turn.cgi:6382: 周囲2hex S/SS防衛施設迎撃（頭上以外）
  if (
    qhakoMode &&
    landKind !== Island.lands.Defence &&
    (chkAroundEX(lands, x, y, Island.lands.Defence, 2, HEX_RANGE_2) ||
      chkAroundEX(lands, x, y, Island.lands.Defence, 3, HEX_RANGE_2))
  ) {
    ctx.logEvent(
      {
        v: 1,
        kind: "qhako.event",
        eventKey: "meteoIntercepted",
        island: name,
        point,
      },
      id,
    );
    return;
  }

  // Perl hako-turn.cgi:6389: イージス艦迎撃 (ターン共有 aegis > 4, 1/3確率, 500億消費)
  const curAegis = qhakoMode ? getAegisPool(targetIsland, ctx.turn) : 0;
  if (qhakoMode && curAegis > 4) {
    setAegisPool(targetIsland, ctx.turn, curAegis - 5);
    if (ctx.random(3) === 0 && targetIsland.money > 500) {
      targetIsland.money -= 500;
      ctx.logEvent(
        {
          v: 1,
          kind: "qhako.event",
          eventKey: "meteoIntercepted",
          island: name,
          point,
        },
        id,
      );
      return;
    }
  }

  if (landKind === Island.lands.Sea && lv === 0) {
    ctx.logEvent(
      {
        v: 1,
        kind: "disaster.meteoSea",
        island: name,
        point,
        landKind,
        landValue: lv,
      },
      id,
    );
  } else if (landKind === Island.lands.Mountain) {
    ctx.logEvent(
      {
        v: 1,
        kind: "disaster.meteoMountain",
        island: name,
        point,
        landKind,
        landValue: lv,
      },
      id,
    );
    lands[x][y] = replaceLandPreservingNation(
      lands[x][y],
      Island.lands.Waste,
      0,
    );
    return;
  } else if (landKind === Island.lands.Sbase) {
    ctx.logEvent(
      {
        v: 1,
        kind: "disaster.meteoSbase",
        island: name,
        point,
        landKind,
        landValue: lv,
      },
      id,
    );
  } else if (qhakoMode && landKind === Island.lands.Warp) {
    // Perl hako-turn.cgi:6415-6421, 10885-10888 (sub warp $z==12):
    // 転移先解決後は迎撃（防衛施設・イージス艦）や山→荒地特例を行わず無条件で深海化
    // 吸い込まれログ (logWarpMeteo) は、国連保護などで転送先へ届かない場合も出力する
    ctx.logEvent(
      {
        v: 1,
        kind: "qhako.event",
        eventKey: "warpMeteorEnter",
        island: name,
        point,
      },
      id,
    );
    const warped = resolveWarpProjectileTarget(ctx, lv, rpx, rpy);
    if (warped) {
      ctx.logEvent(
        {
          v: 1,
          kind: "qhako.event",
          eventKey: "warpMeteor",
          island: name,
          point: [warped.wx, warped.wy],
        },
        id,
        warped.targetIsland.id,
      );
      warped.targetIsland.lands[warped.wx][warped.wy] =
        replaceLandPreservingNation(
          warped.targetIsland.lands[warped.wx][warped.wy],
          Island.lands.Sea,
          0,
        );
    }
    return;
  } else if (landKind === Island.lands.Monster) {
    ctx.logEvent(
      {
        v: 1,
        kind: "disaster.meteoMonster",
        island: name,
        point,
        monsterKind: monsterSpec(lv).kind,
      },
      id,
    );
  } else if (
    landKind === Island.lands.Sea ||
    (qhakoMode && landKind === Island.lands.Breakwater)
  ) {
    ctx.logEvent(
      {
        v: 1,
        kind: "disaster.meteoShallow",
        island: name,
        point,
      },
      id,
    );
  } else {
    ctx.logEvent(
      {
        v: 1,
        kind: "disaster.meteoLand",
        island: name,
        point,
        landKind,
        landValue: lv,
      },
      id,
    );
  }
  lands[x][y] = replaceLandPreservingNation(lands[x][y], Island.lands.Sea, 0);
}

/**
 * Perl hako-turn.cgi:5760-5813, 6234-6256 準拠:
 * 赤潮判定（SSS発動中・BF・冬季停止・衛星半減・複数マス判定）。
 * 台風直後・艦船出現/巨大隕石の前に実行する。
 */
export function processQhakoRedTide(
  ctx: TurnContext,
  island: Island.Island,
  rpx: number[],
  rpy: number[],
): void {
  const isBfIsland = Boolean(island.isBattleField) || island.id > 90;
  const sssActive =
    isSss1ActiveTurn(island, ctx.turn) || isSss2ActiveTurn(island, ctx.turn);
  if (sssActive || isBfIsland) {
    return;
  }

  const lands = island.lands;
  const size = settings.islandSize;
  const totalPoints = size * size;
  let yousyoku = 0;
  for (let x = 0; x < size; x++) {
    for (let y = 0; y < size; y++) {
      const c = lands[x][y];
      if (
        c.kind === Island.lands.Sea &&
        c.value >= 10 &&
        !isRestoredCell(island, x, y)
      ) {
        yousyoku += c.value;
      }
    }
  }

  const disHalf = isDisasterHalvingTurn(ctx.turn) ? 0.5 : 1;
  const baseAkasio = settings.disAkasio * disHalf;
  const winter = isWinterMonth(ctx.turn);
  const disAkasio = winter
    ? 0
    : (island.satellites[0] ?? 0) > 0
      ? Math.trunc(baseAkasio / 2)
      : baseAkasio;

  if (
    disAkasio > 0 &&
    yousyoku > 0 &&
    ctx.random(1000) < disAkasio + Math.trunc(yousyoku / 200)
  ) {
    island.disasterCount++;
    ctx.logEvent(
      {
        v: 1,
        kind: "qhako.event",
        eventKey: "redTideStart",
        island: island.name,
      },
      island.id,
    );
    for (let i = 0; i < totalPoints; i++) {
      const px = rpx[i];
      const py = rpy[i];
      if (
        lands[px][py].kind === Island.lands.Sea &&
        lands[px][py].value >= 10
      ) {
        const p =
          (countAround(lands, px, py, Island.lands.Factory, HEX_RANGE_2) +
            countAround(lands, px, py, Island.lands.Town, HEX_RANGE_2)) *
            10 +
          Math.trunc(yousyoku / 300);
        if (ctx.random(100) < p) {
          lands[px][py] = replaceLandPreservingNation(
            lands[px][py],
            Island.lands.Sea,
            1,
          );
          ctx.logEvent(
            {
              v: 1,
              kind: "qhako.event",
              eventKey: "redTide",
              island: island.name,
              point: [px, py],
            },
            island.id,
          );
        }
      }
    }
  }
}

export function processIslandDisastersAndPrizes(
  ctx: TurnContext,
  island: Island.Island,
  rpx: number[],
  rpy: number[],
  forcedPunish?: ForcedPunish,
  suppressNatural = false,
  skipEndPrizes = false,
): void {
  const id = island.id;
  const name = island.name;
  const lands = island.lands;
  const memo = ctx.islandMemo[id];
  const totalPoints = settings.islandSize * settings.islandSize;
  const qhakoMode = isQhakoRuleset();
  const winter = qhakoMode && isWinterMonth(ctx.turn);

  // Perl hako-turn.cgi:45-62: 災害半減期 ($Hdishangen > 0 かつ floor(turn/100)%2===0)
  const hangenFactor = isDisasterHalvingTurn(ctx.turn) ? 0.5 : 1;

  // Perl hako-turn.cgi:5812-5818: 人工衛星 (eis0/1/2) による災害確率半減 & 冬季台風停止
  const hasEis0 = qhakoMode && (island.satellites[0] ?? 0) > 0;
  const hasEis1 = qhakoMode && (island.satellites[1] ?? 0) > 0;
  const hasEis2 = qhakoMode && (island.satellites[2] ?? 0) > 0;

  const disTyphoon = winter
    ? 0
    : hasEis0
      ? Math.trunc((settings.disTyphoon * hangenFactor) / 2)
      : settings.disTyphoon * hangenFactor;
  const disEarthquake = hasEis1
    ? Math.trunc((settings.disEarthquake * hangenFactor) / 2)
    : settings.disEarthquake * hangenFactor;
  const disTsunami = hasEis1
    ? Math.trunc((settings.disTsunami * hangenFactor) / 2)
    : settings.disTsunami * hangenFactor;
  const disEruption = hasEis1
    ? Math.trunc((settings.disEruption * hangenFactor) / 2)
    : settings.disEruption * hangenFactor;
  const disMeteo = hasEis2
    ? Math.trunc((settings.disMeteo * hangenFactor) / 2)
    : settings.disMeteo * hangenFactor;
  const disHugeMeteo = hasEis2
    ? Math.trunc((settings.disHugeMeteo * hangenFactor) / 2)
    : settings.disHugeMeteo * hangenFactor;
  // Perl hako-turn.cgi:10249-10252: 宇宙怪獣の地球到達ごとにそのターンの怪獣発生率を2倍
  const earthAttack =
    qhakoMode && ctx.spaceMap ? getEarthAttackCount(ctx.spaceMap) : 0;
  const earthAttackMult = earthAttack > 0 ? 2 ** earthAttack : 1;
  const disMonster = settings.disMonster * hangenFactor * earthAttackMult;

  // Perl hako-turn.cgi:10765-10770: Phase 5 で予約された制裁（海底探査船の噴火=8等）を優先適用し消費
  const effectivePunish = memo?.pendingPunish ?? forcedPunish;
  if (memo?.pendingPunish) {
    memo.pendingPunish = undefined;
  }

  // Perl hako-turn.cgi:5760-6489: スーパーシールドシステム (SSS1 / SSS2) 発動中は全災害スキップ
  const sssActive =
    qhakoMode &&
    (isSss1ActiveTurn(island, ctx.turn) || isSss2ActiveTurn(island, ctx.turn));
  const isBfIsland = qhakoMode && (Boolean(island.isBattleField) || id > 90);

  if (!sssActive) {
    // 0. 究想いのら降臨（制裁10: Perl hako-turn.cgi:5765-5775）
    if (effectivePunish?.kind === 10) {
      const kx = inBounds(effectivePunish.x, effectivePunish.y)
        ? effectivePunish.x
        : ctx.random(settings.islandSize);
      const ky = inBounds(effectivePunish.x, effectivePunish.y)
        ? effectivePunish.y
        : ctx.random(settings.islandSize);
      const prevCell = lands[kx][ky];
      ctx.logEvent(
        {
          v: 1,
          kind: "disaster.monsterAppear",
          island: name,
          point: [kx, ky],
          landKind: prevCell.kind,
          landValue: prevCell.value,
          monsterKind: 36,
        },
        id,
      );
      spawnKInoraMultiHex(island, kx, ky, 5, 40 + ctx.random(60));
    }
  }

  // Perl hako-turn.cgi:5777-5810: Battle Field (id > 90) は制裁10以外の災害・制裁をスキップ
  if (!sssActive && !isBfIsland) {
    // 1. 地震判定（qhako時は4hex距離減衰・遊園地抑止・海震源大津波連動に統一）
    // Perl hako-turn.cgi:4606, 5837, 5922-5934: 遅延コロニー落しの tunami=2 を引き継ぎ、海震源地震時は 1 (大津波) で上書き
    let quakeTsunami = memo?.tunami ?? 0;
    if (memo?.tunami) {
      memo.tunami = 0;
    }
    if (
      effectivePunish?.kind === 1 ||
      (!suppressNatural &&
        ctx.random(1000) < (memo.prepare2 + 1) * disEarthquake)
    ) {
      if (qhakoMode) {
        const ex =
          effectivePunish?.kind === 1 &&
          inBounds(effectivePunish.x, effectivePunish.y)
            ? effectivePunish.x
            : ctx.random(settings.islandSize);
        const ey =
          effectivePunish?.kind === 1 &&
          inBounds(effectivePunish.x, effectivePunish.y)
            ? effectivePunish.y
            : ctx.random(settings.islandSize);
        // Perl hako-turn.cgi:5832: chkAround($land, $x, $y, $HlandAmusement, $x)
        if (
          !chkAround(
            lands,
            ex,
            ey,
            Island.lands.Amusement,
            Math.min(ex, HEX_RANGE_4),
          )
        ) {
          ctx.logEvent(
            {
              v: 1,
              kind: "disaster.earthquakeStart",
              island: name,
              point: [ex, ey],
            },
            id,
          );
          island.disasterCount++;
          // Perl hako-turn.cgi:5837: 震源が海なら大津波連動
          if (isSeaKind(lands[ex][ey].kind)) {
            quakeTsunami = 1;
          }
          // 周囲4ヘックスへ距離減衰段階ダメージ
          for (let i = 0; i < HEX_RANGE_4; i++) {
            const { sx, sy } = stepHex(ex, ey, i);
            if (!inBounds(sx, sy)) continue;
            const landKind = lands[sx][sy].kind;
            const lv = lands[sx][sy].value;
            if (
              (landKind === Island.lands.Town && lv >= 50) ||
              (landKind === Island.lands.Slum && lv >= 30) ||
              landKind === Island.lands.Haribote ||
              landKind === Island.lands.Factory
            ) {
              let d = 0;
              if (i === 0) {
                d = 200;
              } else if (i < 7) {
                d = (ctx.random(5) + 3) * 10;
              } else if (i < 19) {
                d = (ctx.random(4) + 1) * 10;
              } else if (i < 37) {
                d = ctx.random(3) * 10;
              } else {
                d = ctx.random(2) * 10;
              }
              if (
                landKind === Island.lands.Town ||
                landKind === Island.lands.Slum
              ) {
                d *= 3;
              }
              if (d >= 150) {
                ctx.logEvent(
                  {
                    v: 1,
                    kind: "disaster.earthquakeHit",
                    island: name,
                    point: [sx, sy],
                    landKind,
                    landValue: lv,
                  },
                  id,
                );
                lands[sx][sy] = replaceLandPreservingNation(
                  lands[sx][sy],
                  Island.lands.Waste,
                  0,
                );
              } else if (d > 0) {
                if (
                  lv <= d ||
                  landKind === Island.lands.Haribote ||
                  (landKind === Island.lands.Factory && lv < d + 30)
                ) {
                  ctx.logEvent(
                    {
                      v: 1,
                      kind: "disaster.earthquakeHit",
                      island: name,
                      point: [sx, sy],
                      landKind,
                      landValue: lv,
                    },
                    id,
                  );
                  lands[sx][sy] = replaceLandPreservingNation(
                    lands[sx][sy],
                    Island.lands.Waste,
                    0,
                  );
                } else {
                  lands[sx][sy].value = lv - d;
                  ctx.logEvent(
                    {
                      v: 1,
                      kind: "disaster.earthquakeHit",
                      island: name,
                      point: [sx, sy],
                      landKind,
                      landValue: lv,
                      damaged: true,
                    },
                    id,
                  );
                }
              }
            }
          }
        }
      } else {
        // classic モード: 全島1/4壊滅地震
        ctx.logEvent(
          { v: 1, kind: "disaster.earthquakeStart", island: name },
          id,
        );
        for (let i = 0; i < totalPoints; i++) {
          const x = rpx[i];
          const y = rpy[i];
          const landKind = lands[x][y].kind;
          const lv = lands[x][y].value;
          if (
            (landKind === Island.lands.Town && lv >= 100) ||
            landKind === Island.lands.Haribote ||
            landKind === Island.lands.Factory
          ) {
            if (ctx.random(4) === 0) {
              ctx.logEvent(
                {
                  v: 1,
                  kind: "disaster.earthquakeHit",
                  island: name,
                  point: [x, y],
                  landKind,
                  landValue: lv,
                },
                id,
              );
              lands[x][y] = replaceLandPreservingNation(
                lands[x][y],
                Island.lands.Waste,
                0,
              );
            }
          }
        }
      }
    }

    // 2. 食料不足（飢餓）
    if (!suppressNatural && island.food <= 0) {
      ctx.logEvent(
        { v: 1, kind: "disaster.starvationStart", island: name },
        id,
      );
      island.food = 0;
      for (let i = 0; i < totalPoints; i++) {
        const x = rpx[i];
        const y = rpy[i];
        const landKind = lands[x][y].kind;
        const lv = lands[x][y].value;
        if (
          landKind === Island.lands.Farm ||
          landKind === Island.lands.Factory ||
          landKind === Island.lands.Base ||
          landKind === Island.lands.Defence ||
          (qhakoMode &&
            (landKind === Island.lands.Bigcity ||
              landKind === Island.lands.Hugecity))
        ) {
          // 1/4で壊滅
          if (ctx.random(4) === 0) {
            if (qhakoMode && landKind === Island.lands.Hugecity) {
              ctx.logEvent(
                {
                  v: 1,
                  kind: "disaster.starvationHit",
                  island: name,
                  point: [x, y],
                  landKind,
                  landValue: lv,
                  revertedLandKind: Island.lands.Monument,
                  revertedLandValue: lv,
                },
                id,
              );
              lands[x][y] = replaceLandPreservingNation(
                lands[x][y],
                Island.lands.Monument,
                lv,
              );
            } else {
              ctx.logEvent(
                {
                  v: 1,
                  kind: "disaster.starvationHit",
                  island: name,
                  point: [x, y],
                  landKind,
                  landValue: lv,
                },
                id,
              );
              lands[x][y] = replaceLandPreservingNation(
                lands[x][y],
                Island.lands.Waste,
                0,
              );
            }
          }
        }
      }
    }

    // 3. 津波判定（qhako: 海震源大津波・Slum/Port/養殖場・段階ダメージ軽減）
    if (
      effectivePunish?.kind === 2 ||
      quakeTsunami >= 1 ||
      (!suppressNatural && ctx.random(1000) < disTsunami)
    ) {
      const p = quakeTsunami === 1 ? 10 : 12;
      const q = quakeTsunami === 1 ? 25 : 30;
      if (qhakoMode) {
        island.disasterCount++;
      }
      // Perl hako-turn.cgi:5926-5934: 海底地震連動大津波と通常津波の開始ログを排他出力
      if (quakeTsunami === 1) {
        ctx.logEvent(
          {
            v: 1,
            kind: "qhako.event",
            eventKey: "quakeTsunami",
            island: name,
          },
          id,
        );
      } else {
        ctx.logEvent({ v: 1, kind: "disaster.tsunamiStart", island: name }, id);
      }
      for (let i = 0; i < totalPoints; i++) {
        const x = rpx[i];
        const y = rpy[i];
        const landKind = lands[x][y].kind;
        const lv = lands[x][y].value;
        if (
          landKind === Island.lands.Town ||
          landKind === Island.lands.Farm ||
          landKind === Island.lands.Factory ||
          landKind === Island.lands.Base ||
          landKind === Island.lands.Defence ||
          landKind === Island.lands.Haribote ||
          (qhakoMode &&
            (landKind === Island.lands.Slum || landKind === Island.lands.Port))
        ) {
          const seaCount = qhakoMode
            ? seaAround(lands, x, y, 7, true)
            : countAround(lands, x, y, Island.lands.Oil, 7) +
              countAround(lands, x, y, Island.lands.Sbase, 7) +
              countAround(lands, x, y, Island.lands.Sea, 7);
          if (ctx.random(p) < seaCount - 1) {
            let damaged = false;
            if (qhakoMode) {
              // Perl hako-turn.cgi:5950-5969: 段階ダメージ軽減（一部損壊は「被害を受け」、壊滅は「崩壊し」）
              if (
                landKind === Island.lands.Town &&
                lv >= 60 &&
                ctx.random(2) === 0
              ) {
                lands[x][y].value = Math.max(1, lv - (ctx.random(40) + 20));
                damaged = true;
              } else if (
                landKind === Island.lands.Base &&
                lv > 0 &&
                ctx.random(3) < 2
              ) {
                lands[x][y].value = ctx.random(lv) + 1;
                damaged = true;
              } else if (
                landKind === Island.lands.Farm &&
                lv > 10 &&
                ctx.random(3) < 2
              ) {
                lands[x][y].value = 10;
                damaged = true;
              } else if (
                landKind === Island.lands.Factory &&
                lv > 30 &&
                ctx.random(3) < 2
              ) {
                lands[x][y].value = 30;
                damaged = true;
              } else if (
                landKind === Island.lands.Port &&
                lv > 40 &&
                ctx.random(3) < 2
              ) {
                lands[x][y].value = 40;
                damaged = true;
              } else {
                lands[x][y] = replaceLandPreservingNation(
                  lands[x][y],
                  Island.lands.Waste,
                  0,
                );
              }
            } else {
              lands[x][y] = replaceLandPreservingNation(
                lands[x][y],
                Island.lands.Waste,
                0,
              );
            }
            ctx.logEvent(
              {
                v: 1,
                kind: "disaster.tsunamiHit",
                island: name,
                point: [x, y],
                landKind,
                landValue: lv,
                ...(damaged ? { damaged: true } : {}),
              },
              id,
            );
          }
        } else if (qhakoMode && landKind === Island.lands.Sea && lv >= 10) {
          // Perl hako-turn.cgi:5971-5977: 養殖場への津波被害
          if (ctx.random(q) < seaAround(lands, x, y, 7, true) - 1) {
            ctx.logEvent(
              {
                v: 1,
                kind: "disaster.tsunamiHit",
                island: name,
                point: [x, y],
                landKind,
                landValue: lv,
              },
              id,
            );
            lands[x][y] = replaceLandPreservingNation(
              lands[x][y],
              Island.lands.Sea,
              1,
            );
          }
        }
      }
    }

    // 4. 怪獣出現判定（qhako時は5段階ホワイトリスト @HmonsterL1..L5 + towerD補正 + てるてる予約 + 動物園回避 + ミサイル過多乱数共有）
    const ecoMeta = qhakoMode ? getQhakoEconomyMeta(island) : undefined;
    let rMon = suppressNatural ? 10000 : ctx.random(10000);
    if (qhakoMode && !suppressNatural && (ecoMeta?.towerD ?? 0) > 0) {
      rMon -= 100;
    }
    if (effectivePunish?.kind === 3) {
      rMon = 0;
    }
    const pop = island.pop;
    const wFlags = qhakoMode ? getWeatherTurnFlags(island) : undefined;
    let teruteruReserve = !suppressNatural ? (wFlags?.teruteruReserve ?? 0) : 0;
    if (!suppressNatural && wFlags && teruteruReserve > 0) {
      wFlags.teruteruReserve = 0;
    }

    const hasPendingMonsterSend = () =>
      !suppressNatural &&
      ((memo.monsEnsei ?? 0) > 0 ||
        memo.monstersend > 0 ||
        (memo.monstersend1 ?? 0) > 0 ||
        (memo.monstersend2 ?? 0) > 0 ||
        (memo.monstersend3 ?? 0) > 0);

    do {
      if (
        ((effectivePunish?.kind === 3 || rMon < disMonster * island.area) &&
          pop >= settings.disMonsBorder1) ||
        hasPendingMonsterSend() ||
        teruteruReserve > 0
      ) {
        let kind: number;
        let isHuman = false;
        if ((memo.monsEnsei ?? 0) > 0) {
          // S怪獣派遣 (Perl hako-turn.cgi:5993-5997)
          kind = memo.monsEnsei ?? 0;
          isHuman = true;
          memo.monsEnsei = 0;
        } else if (memo.monstersend > 0) {
          // 人造: メカいのら (Perl hako-turn.cgi:5998-6002)
          kind = 0;
          isHuman = true;
          memo.monstersend--;
        } else if ((memo.monstersend1 ?? 0) > 0) {
          // 人造: メカジラ (Perl hako-turn.cgi:6003-6007)
          kind = 11;
          isHuman = true;
          memo.monstersend1 = (memo.monstersend1 ?? 0) - 1;
        } else if ((memo.monstersend2 ?? 0) > 0) {
          // 人造: グラテネスいのら (Perl hako-turn.cgi:6008-6012)
          kind = 22;
          isHuman = true;
          memo.monstersend2 = (memo.monstersend2 ?? 0) - 1;
        } else if ((memo.monstersend3 ?? 0) > 0) {
          // 人造: 海底メカいのら (Perl hako-turn.cgi:6013-6017)
          kind = 25;
          isHuman = true;
          memo.monstersend3 = (memo.monstersend3 ?? 0) - 1;
        } else if (teruteruReserve > 0) {
          // てるてるいのら(28) / 逆さてるてる(29) (Perl hako-turn.cgi:6018-6021)
          kind = teruteruReserve === 1 ? 28 : 29;
          teruteruReserve = 0;
        } else if (qhakoMode) {
          if (pop >= QHAKO_MONSTER_BORDERS[4]) {
            kind = QHAKO_MONSTER_L5[ctx.random(QHAKO_MONSTER_L5.length)];
          } else if (pop >= QHAKO_MONSTER_BORDERS[3]) {
            kind = QHAKO_MONSTER_L4[ctx.random(QHAKO_MONSTER_L4.length)];
          } else if (pop >= QHAKO_MONSTER_BORDERS[2]) {
            kind = QHAKO_MONSTER_L3[ctx.random(QHAKO_MONSTER_L3.length)];
          } else if (pop >= QHAKO_MONSTER_BORDERS[1]) {
            kind = QHAKO_MONSTER_L2[ctx.random(QHAKO_MONSTER_L2.length)];
          } else {
            kind = QHAKO_MONSTER_L1[ctx.random(QHAKO_MONSTER_L1.length)];
          }
        } else if (pop >= settings.disMonsBorder3) {
          kind = ctx.random(settings.monsterLevel[2]) + 1;
        } else if (pop >= settings.disMonsBorder2) {
          kind = ctx.random(settings.monsterLevel[1]) + 1;
        } else {
          kind = ctx.random(settings.monsterLevel[0]) + 1;
        }

        const bhp = settings.monsterBHP[kind] ?? 2;
        const dhp = settings.monsterDHP[kind] ?? 1;
        const monLv = encodeMonsterValue(
          kind,
          bhp + (dhp > 0 ? ctx.random(dhp) : 0),
        );

        let spawned = false;
        for (let i = 0; i < totalPoints; i++) {
          const bx = rpx[i];
          const by = rpy[i];
          const cell = lands[bx][by];
          const cellKind = cell.kind;
          if (kind === 25) {
            // 海底メカいのら: 海底都市に出現 (Perl hako-turn.cgi:6047-6055)
            // hakojs では Oil(lv>=35) または Sea(kind2===Town) を海底都市として扱う
            const isOilSeaCity =
              cellKind === Island.lands.Oil && cell.value >= 35;
            const isSubSeaCity =
              cellKind === Island.lands.Sea && cell.kind2 === Island.lands.Town;
            if (isOilSeaCity || isSubSeaCity) {
              const logLandKind = isOilSeaCity ? cellKind : Island.lands.Oil;
              const logLandVal = isOilSeaCity
                ? cell.value
                : Math.max(35, cell.value2 ?? 35);
              lands[bx][by] = replaceLandPreservingNation(
                lands[bx][by],
                Island.lands.Monster,
                monLv,
              );
              const mSpec = monsterSpec(monLv);
              ctx.logEvent(
                {
                  v: 1,
                  kind: "disaster.monsterAppear",
                  island: name,
                  point: [bx, by],
                  landKind: logLandKind,
                  landValue: logLandVal,
                  monsterKind: mSpec.kind,
                },
                id,
              );
              spawned = true;
              break;
            }
            continue;
          }
          const canSpawnHere = qhakoMode
            ? cellKind === Island.lands.Town ||
              cellKind === Island.lands.Slum ||
              (cellKind === Island.lands.Bigcity &&
                settings.bigCityMFlg !== 0) ||
              cellKind === Island.lands.Windmill
            : cellKind === Island.lands.Town;
          if (canSpawnHere) {
            if (
              qhakoMode &&
              !isHuman &&
              chkAround(lands, bx, by, Island.lands.Zoo, HEX_RANGE_2)
            ) {
              // Perl hako-turn.cgi:6060: 動物園周囲2hexは自然出現をスキップ
              i += settings.islandSize * 3;
              isHuman = true;
              continue;
            }
            const townVal = cell.value;
            lands[bx][by] = replaceLandPreservingNation(
              lands[bx][by],
              Island.lands.Monster,
              monLv,
            );
            const mSpec = monsterSpec(monLv);
            ctx.logEvent(
              {
                v: 1,
                kind: "disaster.monsterAppear",
                island: name,
                point: [bx, by],
                landKind: cellKind,
                landValue: townVal,
                monsterKind: mSpec.kind,
              },
              id,
            );
            spawned = true;
            break;
          }
        }

        // Perl hako-turn.cgi:6072-6087: 町系が見つからず海底人口優勢または地球攻撃時は森/ミサイル基地へフォールバック出現
        const earthAttackCount = ctx.spaceMap
          ? getEarthAttackCount(ctx.spaceMap)
          : 0;
        if (
          qhakoMode &&
          !spawned &&
          (isKaiteiPopDominant(island) || earthAttackCount > 0)
        ) {
          for (let i = 0; i < totalPoints; i++) {
            const bx = rpx[i];
            const by = rpy[i];
            const cell = lands[bx][by];
            if (
              cell.kind === Island.lands.Base ||
              cell.kind === Island.lands.Forest
            ) {
              const prevKind = cell.kind;
              const prevVal = cell.value;
              lands[bx][by] = replaceLandPreservingNation(
                lands[bx][by],
                Island.lands.Monster,
                monLv,
              );
              const mSpec = monsterSpec(monLv);
              ctx.logEvent(
                {
                  v: 1,
                  kind: "disaster.monsterAppear",
                  island: name,
                  point: [bx, by],
                  landKind: prevKind,
                  landValue: prevVal,
                  monsterKind: mSpec.kind,
                },
                id,
              );
              break;
            }
          }
        }
      }
    } while (hasPendingMonsterSend() || teruteruReserve > 0);

    // Perl hako-turn.cgi:6092-6132: ミサイル過多怪獣は通常怪獣と同じ乱数 rMon を共有して相互排他
    if (qhakoMode && !suppressNatural && rMon > 9969) {
      spawnMissileOverloadMonster(ctx, island, rMon, rpx, rpy);
    }

    // 5. 地盤沈下判定
    if (
      island.area > settings.disFallBorder &&
      (effectivePunish?.kind === 4 ||
        (!suppressNatural && ctx.random(1000) < settings.disFalldown))
    ) {
      if (qhakoMode) {
        island.disasterCount++;
      }
      ctx.logEvent({ v: 1, kind: "disaster.falldownStart", island: name }, id);
      const sinking: boolean[][] = Array.from(
        { length: settings.islandSize },
        () => Array.from({ length: settings.islandSize }, () => false),
      );
      for (let i = 0; i < totalPoints; i++) {
        const x = rpx[i];
        const y = rpy[i];
        const landKind = lands[x][y].kind;
        const lv = lands[x][y].value;
        if (
          landKind !== Island.lands.Sea &&
          landKind !== Island.lands.Sbase &&
          landKind !== Island.lands.Oil &&
          landKind !== Island.lands.Mountain &&
          (!qhakoMode || !isSeaKind(landKind))
        ) {
          const adjacentSea = qhakoMode
            ? seaAround(lands, x, y, 7, false) > 0
            : countAround(lands, x, y, Island.lands.Sea, 7) +
                countAround(lands, x, y, Island.lands.Sbase, 7) >
              0;
          if (adjacentSea) {
            ctx.logEvent(
              {
                v: 1,
                kind: "disaster.falldownHit",
                island: name,
                point: [x, y],
                landKind,
                landValue: lv,
              },
              id,
            );
            sinking[x][y] = true;
          }
        }
      }
      for (let i = 0; i < totalPoints; i++) {
        const x = rpx[i];
        const y = rpy[i];
        if (sinking[x][y]) {
          lands[x][y] = replaceLandPreservingNation(
            lands[x][y],
            Island.lands.Sea,
            1,
          );
        } else if (
          (lands[x][y].kind === Island.lands.Sea &&
            !(qhakoMode && isUnderseaCityOrFarm(lands[x][y]))) ||
          (qhakoMode && lands[x][y].kind === Island.lands.Breakwater)
        ) {
          lands[x][y] = replaceLandPreservingNation(
            lands[x][y],
            Island.lands.Sea,
            0,
          );
        }
      }
    }

    // 6. 台風判定（qhako: 冬季停止・weather=59・風車/防波堤/漁船難破→幽霊船・S消防署50%軽減・農場段階ダメージ）
    if (
      effectivePunish?.kind === 5 ||
      (!suppressNatural && disTyphoon > 0 && ctx.random(1000) < disTyphoon)
    ) {
      if (qhakoMode) {
        island.disasterCount++;
        island.weather = 59;
      }
      ctx.logEvent({ v: 1, kind: "disaster.typhoonStart", island: name }, id);
      for (let i = 0; i < totalPoints; i++) {
        const x = rpx[i];
        const y = rpy[i];
        const landKind = lands[x][y].kind;
        const lv = lands[x][y].value;
        if (
          landKind === Island.lands.Farm ||
          landKind === Island.lands.Haribote ||
          (qhakoMode &&
            (landKind === Island.lands.Windmill ||
              landKind === Island.lands.Breakwater))
        ) {
          let shield =
            countAround(lands, x, y, Island.lands.Forest, 7) +
            countAround(lands, x, y, Island.lands.Monument, 7);
          if (qhakoMode) {
            shield +=
              countAround(lands, x, y, Island.lands.SMonument, 7) +
              countAround(lands, x, y, Island.lands.Flower, 7) +
              countAround(lands, x, y, Island.lands.Windmill, 7) +
              countAround(lands, x, y, Island.lands.Park, 7);
          }
          if (ctx.random(12) < 6 - shield) {
            // Perl hako-turn.cgi:6196: S消防署(3hex)で50%軽減
            if (
              qhakoMode &&
              chkAroundEX(lands, x, y, Island.lands.Fire, 10, HEX_RANGE_3) &&
              ctx.random(2) === 0
            ) {
              continue;
            }
            if (qhakoMode && landKind === Island.lands.Breakwater) {
              if (ctx.random(10) !== 0) continue;
              ctx.logEvent(
                {
                  v: 1,
                  kind: "disaster.typhoonHit",
                  island: name,
                  point: [x, y],
                  landKind,
                  landValue: lv,
                  outcome: "destroyed",
                },
                id,
              );
              lands[x][y] = replaceLandPreservingNation(
                lands[x][y],
                Island.lands.Sea,
                1,
              );
            } else if (qhakoMode && landKind === Island.lands.Farm && lv > 21) {
              ctx.logEvent(
                {
                  v: 1,
                  kind: "disaster.typhoonHit",
                  island: name,
                  point: [x, y],
                  landKind,
                  landValue: lv,
                  outcome: "damaged",
                },
                id,
              );
              lands[x][y].value = lv - 10;
            } else if (qhakoMode && landKind === Island.lands.Farm && lv > 13) {
              ctx.logEvent(
                {
                  v: 1,
                  kind: "disaster.typhoonHit",
                  island: name,
                  point: [x, y],
                  landKind,
                  landValue: lv,
                  outcome: "damaged",
                },
                id,
              );
              lands[x][y].value = 10;
            } else {
              ctx.logEvent(
                {
                  v: 1,
                  kind: "disaster.typhoonHit",
                  island: name,
                  point: [x, y],
                  landKind,
                  landValue: lv,
                },
                id,
              );
              lands[x][y] = replaceLandPreservingNation(
                lands[x][y],
                Island.lands.Plains,
                0,
              );
            }
          }
        } else if (
          qhakoMode &&
          (landKind === Island.lands.FishSShip ||
            landKind === Island.lands.FishMShip)
        ) {
          // Perl hako-turn.cgi:6215-6230: 小型・中型漁船の難破→1/20で幽霊船化
          if (ctx.random(10) === 0) {
            const shipOwner = resolveShipOwnerName(
              landKind,
              lv,
              (oid) => ctx.getIsland(oid)?.name,
            );
            ctx.logEvent(
              {
                v: 1,
                kind: "disaster.typhoonHit",
                island: name,
                point: [x, y],
                landKind,
                landValue: lv,
                ...(shipOwner ? { landOwner: shipOwner } : {}),
                outcome: "shipwrecked",
              },
              id,
            );
            if (ctx.random(20) === 0) {
              const prevNation = lands[x][y].nation;
              lands[x][y] = {
                ...createGhostShipCell(
                  lands[x][y].kind2 ?? Island.lands.Sea,
                  lands[x][y].value2 ?? 0,
                ),
                ...(prevNation ? { nation: prevNation } : {}),
              };
            } else {
              restoreUnderTerrain(lands, x, y);
            }
          }
        }
      }
    }

    // 6.5. 赤潮判定（Perl hako-turn.cgi:6234-6256: 台風直後・艦船出現/巨大隕石の前）
    if (qhakoMode && !suppressNatural) {
      processQhakoRedTide(ctx, island, rpx, rpy);
    }

    // 6.6. 宝船・海賊船・幽霊船・翼竜・流氷・夫婦岩の出現判定（Perl hako-turn.cgi:6259-6326: 赤潮直後・巨大隕石の前）
    if (qhakoMode && !suppressNatural) {
      processShipSpawns(ctx, island);
    }

    // 7. 巨大隕石判定（qhako: 周囲2hex S/SS防衛施設で頭上以外迎撃）
    if (
      effectivePunish?.kind === 6 ||
      (!suppressNatural && ctx.random(1000) < disHugeMeteo)
    ) {
      const x =
        effectivePunish?.kind === 6 &&
        inBounds(effectivePunish.x, effectivePunish.y)
          ? effectivePunish.x
          : ctx.random(settings.islandSize);
      const y =
        effectivePunish?.kind === 6 &&
        inBounds(effectivePunish.x, effectivePunish.y)
          ? effectivePunish.y
          : ctx.random(settings.islandSize);
      if (
        qhakoMode &&
        lands[x][y].kind !== Island.lands.Defence &&
        (chkAroundEX(lands, x, y, Island.lands.Defence, 2, HEX_RANGE_2) ||
          chkAroundEX(lands, x, y, Island.lands.Defence, 3, HEX_RANGE_2))
      ) {
        ctx.logEvent(
          {
            v: 1,
            kind: "qhako.event",
            eventKey: "meteoIntercepted",
            island: name,
            point: [x, y],
          },
          id,
        );
      } else {
        if (qhakoMode) {
          island.disasterCount++;
        }
        ctx.logEvent(
          {
            v: 1,
            kind: "disaster.hugeMeteo",
            island: name,
            point: [x, y],
          },
          id,
        );
        wideDamage({
          id,
          name,
          lands,
          x,
          y,
          logEvent: (event, targetId) => ctx.logEvent(event, targetId),
          getIslandName: (oid) => ctx.getIsland(oid)?.name,
        });
      }
    }

    // 8. 巨大ミサイル（記念碑落下）判定
    while (!suppressNatural && memo.bigmissile > 0) {
      memo.bigmissile--;
      const x = ctx.random(settings.islandSize);
      const y = ctx.random(settings.islandSize);
      ctx.logEvent(
        {
          v: 1,
          kind: "disaster.bigMissile",
          island: name,
          point: [x, y],
        },
        id,
      );
      wideDamage({
        id,
        name,
        lands,
        x,
        y,
        logEvent: (event, targetId) => ctx.logEvent(event, targetId),
        getIslandName: (oid) => ctx.getIsland(oid)?.name,
      });
    }

    // 8-2. コロニー落し判定 (Perl hako-turn.cgi:6358-6365: ランダム座標へ logMonDamage + SuperDamage)
    while (!suppressNatural && (memo?.colony ?? 0) > 0) {
      memo.colony = (memo.colony ?? 1) - 1;
      const x = ctx.random(settings.islandSize);
      const y = ctx.random(settings.islandSize);
      ctx.logEvent(
        {
          v: 1,
          kind: "disaster.bigMissile",
          island: name,
          point: [x, y],
        },
        id,
      );
      superDamageQhako(ctx, island, x, y);
    }

    // 9. 隕石判定（qhako: スペースいのら乗算補正・2hex S/SS防衛迎撃・ターン共有イージス艦迎撃）
    const meteoBonus = qhakoMode
      ? ((island as Island.Island & { meteo?: number }).meteo ?? 0)
      : 0;
    const meteoThreshold = qhakoMode ? (meteoBonus + 1) * disMeteo : disMeteo;
    if (
      effectivePunish?.kind === 7 ||
      (!suppressNatural && ctx.random(1000) < meteoThreshold)
    ) {
      if (qhakoMode) {
        island.disasterCount++;
      }
      // Perl hako-turn.cgi:6368-6378: 制裁7(隕石)は指定座標を使わず1発目からランダム座標へ落下
      let first = true;
      while (first || ctx.random(2) === 0) {
        first = false;
        const x = ctx.random(settings.islandSize);
        const y = ctx.random(settings.islandSize);
        applyMeteoImpact(ctx, island, x, y, qhakoMode, rpx, rpy);
      }
    }

    // 10. 噴火判定（qhako: 再噴火時は確定噴火＆学校抑止スキップ、通常噴火は周囲1hex学校で溶岩被害を抑止）
    const extAEruption = island as Island.Island & {
      AEruption?: number;
      AEruptionX?: number;
      AEruptionY?: number;
    };
    const isAEruption =
      qhakoMode && !suppressNatural && (extAEruption.AEruption ?? 0) !== 0;
    if (
      effectivePunish?.kind === 8 ||
      isAEruption ||
      (!suppressNatural && ctx.random(1000) < disEruption)
    ) {
      const x = isAEruption
        ? (extAEruption.AEruptionX ?? 0)
        : effectivePunish?.kind === 8 &&
            inBounds(effectivePunish.x, effectivePunish.y)
          ? effectivePunish.x
          : ctx.random(settings.islandSize);
      const y = isAEruption
        ? (extAEruption.AEruptionY ?? 0)
        : effectivePunish?.kind === 8 &&
            inBounds(effectivePunish.x, effectivePunish.y)
          ? effectivePunish.y
          : ctx.random(settings.islandSize);
      const suppressedBySchool =
        !isAEruption &&
        qhakoMode &&
        chkAround(lands, x, y, Island.lands.School, 7);
      if (qhakoMode) {
        island.disasterCount++;
      }
      const prevEruptionCell = lands[x][y];
      const prevEruptionLogLand = qhakoMode
        ? resolveUnderseaLogLand(prevEruptionCell)
        : {
            landKind: prevEruptionCell.kind,
            landValue: prevEruptionCell.value,
          };
      const prevEruptionOwner = resolveShipOwnerName(
        prevEruptionLogLand.landKind,
        prevEruptionLogLand.landValue,
        (oid) => ctx.getIsland(oid)?.name,
      );
      ctx.logEvent(
        {
          v: 1,
          kind: "disaster.eruptionStart",
          island: name,
          point: [x, y],
          ...(isAEruption ? { reEruption: true } : {}),
          landKind: prevEruptionLogLand.landKind,
          landValue: prevEruptionLogLand.landValue,
          ...(prevEruptionOwner ? { landOwner: prevEruptionOwner } : {}),
        },
        id,
      );
      lands[x][y] = replaceLandPreservingNation(
        lands[x][y],
        Island.lands.Mountain,
        0,
      );

      for (let i = suppressedBySchool ? 10 : 1; i < 7; i++) {
        const { sx, sy } = stepHex(x, y, i);
        if (!inBounds(sx, sy)) {
          continue;
        }
        const nCell = lands[sx][sy];
        const nKind = nCell.kind;
        const nLv = nCell.value;
        const nLogLand = qhakoMode
          ? resolveUnderseaLogLand(nCell)
          : { landKind: nKind, landValue: nLv };
        const nOwner = resolveShipOwnerName(
          nLogLand.landKind,
          nLogLand.landValue,
          (oid) => ctx.getIsland(oid)?.name,
        );
        const point: [number, number] = [sx, sy];

        const isSeaTarget = qhakoMode
          ? isSeaKind(nKind)
          : nKind === Island.lands.Sea ||
            nKind === Island.lands.Oil ||
            nKind === Island.lands.Sbase;
        if (isSeaTarget) {
          const becomesLand = qhakoMode
            ? (nKind === Island.lands.Sea &&
                nLv >= 1 &&
                !isUnderseaCityOrFarm(nCell)) ||
              nKind === Island.lands.Breakwater
            : nLv === 1;
          if (becomesLand) {
            ctx.logEvent(
              {
                v: 1,
                kind: "disaster.eruptionLand",
                island: name,
                point,
                landKind: nLogLand.landKind,
                landValue: nLogLand.landValue,
                ...(nOwner ? { landOwner: nOwner } : {}),
              },
              id,
            );
          } else {
            ctx.logEvent(
              {
                v: 1,
                kind: "disaster.eruptionShallow",
                island: name,
                point,
                landKind: nLogLand.landKind,
                landValue: nLogLand.landValue,
                ...(nOwner ? { landOwner: nOwner } : {}),
              },
              id,
            );
            lands[sx][sy] = replaceLandPreservingNation(
              lands[sx][sy],
              Island.lands.Sea,
              1,
            );
            continue;
          }
        } else if (
          nKind === Island.lands.Mountain ||
          nKind === Island.lands.Monster ||
          (nKind === Island.lands.Waste && (!qhakoMode || nLv === 1))
        ) {
          continue;
        } else {
          ctx.logEvent(
            {
              v: 1,
              kind: "disaster.eruptionDamage",
              island: name,
              point,
              landKind: nLogLand.landKind,
              landValue: nLogLand.landValue,
              ...(nOwner ? { landOwner: nOwner } : {}),
            },
            id,
          );
        }
        lands[sx][sy] = replaceLandPreservingNation(
          lands[sx][sy],
          Island.lands.Waste,
          0,
        );
      }
    }
  } // !sssActive

  // ターン限りの再噴火フラグをクリア (Perl hako-turn.cgi:6431-6451)
  const clearAEruption = island as Island.Island & {
    AEruption?: number;
    AEruptionX?: number;
    AEruptionY?: number;
  };
  clearAEruption.AEruption = 0;
  clearAEruption.AEruptionX = 0;
  clearAEruption.AEruptionY = 0;

  if (suppressNatural) {
    estimateIsland(island, { restoreSeaBacking: false });
    return;
  }

  // 11. 食料・資金の上限処理（qhako時は収支機密ログ $mo/$fo 算出後に qhakoEvents.ts の capAndConvertResources で実施）
  if (!qhakoMode) {
    if (island.food > settings.maxFood) {
      island.money += Math.trunc((island.food - settings.maxFood) / 10);
      island.food = settings.maxFood;
    }
    if (island.money > settings.maxMoney) {
      island.money = settings.maxMoney;
    } else if (island.money < 0) {
      island.money = 0;
    }
  }

  // 12. ターン終了時の再集計（裏地形は engine.ts の最終集計で戻す）
  estimateIsland(island, { restoreSeaBacking: false });

  // 13. 繁栄賞・災難賞判定（qhako turnMain では doIslandProcess2 相当の finalizeQhakoIslandTurn 側で遅延実行）
  if (!skipEndPrizes) {
    evaluateIslandProsperityAndDisasterPrizes(ctx, island);
  }
}

/**
 * 繁栄賞 (30/50/100/150万＋博覧会プレゼント)・災難賞 (500/1000/2000)・反核運動自然鎮静化。
 * Perl hako-turn.cgi:6996-7043 (doIslandProcess2) 準拠。
 */
export function evaluateIslandProsperityAndDisasterPrizes(
  ctx: TurnContext,
  island: Island.Island,
): void {
  const id = island.id;
  const name = island.name;
  const memo = ctx.islandMemo[id];
  const qhakoMode = isQhakoRuleset();
  const pop = island.pop;
  const damage = (memo?.oldPop ?? pop) - pop;
  const parsed = parsePrize(island.prize);

  const grantExpoPresent = (milestoneMan: number) => {
    if (!qhakoMode) return;
    island.presents[9] = (island.presents[9] ?? 0) + 1;
    ctx.logEvent(
      {
        v: 1,
        kind: "qhako.event",
        eventKey: "expoAward",
        island: name,
        amount: milestoneMan,
      },
      id,
    );
  };

  if (!(parsed.flags & 1) && pop >= 3000) {
    parsed.flags |= 1;
    ctx.logPrize(id, name, 1);
    grantExpoPresent(30);
  } else if (!(parsed.flags & 2) && pop >= 5000) {
    parsed.flags |= 2;
    ctx.logPrize(id, name, 2);
    grantExpoPresent(50);
  } else if (!(parsed.flags & 4) && pop >= 10000) {
    parsed.flags |= 4;
    ctx.logPrize(id, name, 3);
    grantExpoPresent(100);
  } else if (qhakoMode && !(parsed.flags & (1 << 10)) && pop >= 15000) {
    parsed.flags |= 1 << 10;
    grantExpoPresent(150);
  }

  // 災難賞
  if (!(parsed.flags & 64) && damage >= 500) {
    parsed.flags |= 64;
    ctx.logPrize(id, name, 7);
  } else if (!(parsed.flags & 128) && damage >= 1000) {
    parsed.flags |= 128;
    ctx.logPrize(id, name, 8);
  } else if (!(parsed.flags & 256) && damage >= 2000) {
    parsed.flags |= 256;
    ctx.logPrize(id, name, 9);
  }

  // qhako: 反核運動カウントの自然鎮静化
  if (qhakoMode && island.antiNuke > 0 && ctx.random(10) === 0) {
    island.antiNuke--;
  }

  island.prize = formatPrize(parsed);
}
