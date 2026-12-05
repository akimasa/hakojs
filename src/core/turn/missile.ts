import type { LogEvent } from "../../i18n";
import coms from "../coms";
import {
  addBaseExp,
  countAround,
  expToLevel,
  inBounds,
  monsterSpec,
  stepHex,
} from "../hex";
import * as Island from "../Island";
import { formatPrize, parsePrize } from "../prize";
import settings from "../settings";
import type { TurnContext } from "./context";

type MissileEventPayload = Extract<
  LogEvent,
  {
    kind:
      | "missile.outOfBounds"
      | "missile.caught"
      | "missile.noDamage"
      | "missile.ldMountain"
      | "missile.ldSbase"
      | "missile.ldMonster"
      | "missile.ldSea"
      | "missile.ldLand"
      | "missile.waste"
      | "missile.monsterHard"
      | "missile.monsterKill"
      | "missile.monsterDamage"
      | "missile.hit";
  }
>;

export function executeMissileCommand(
  ctx: TurnContext,
  island: Island.Island,
  kind: number,
  target: number,
  x: number,
  y: number,
  initialArg: number,
  cost: number,
  rpx: number[],
  rpy: number[],
): number {
  const Commands = coms.coms;
  const id = island.id;
  const name = island.name;
  const turn = ctx.turn;
  const point: [number, number] = [x, y];
  const tIsland = ctx.getIsland(target);
  if (tIsland === undefined) {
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

  const isStealth = kind === Commands.missileST.id;
  const logMissileResult = (
    event: MissileEventPayload,
    stealth = isStealth,
  ): void => {
    ctx.logData.logMissileEvent({
      id,
      name,
      targetId: target,
      turn,
      stealth,
      event,
    });
  };

  let arg = initialArg === 0 ? 10000 : initialArg;
  let flag = 0;
  const tLand = tIsland.lands;
  const err = kind === Commands.missilePP.id ? 7 : 19;
  let boat = 0;
  let [bx, by, count] = [0, 0, 0];
  const totalPoints = settings.islandSize * settings.islandSize;

  while (arg > 0 && island.money >= cost) {
    while (count < totalPoints) {
      bx = rpx[count];
      by = rpy[count];
      if (
        island.lands[bx][by].kind === Island.lands.Base ||
        island.lands[bx][by].kind === Island.lands.Sbase
      ) {
        break;
      }
      count++;
    }
    if (count >= totalPoints) {
      break;
    }

    flag = 1;
    let level = expToLevel(island.lands[bx][by]);

    while (level > 0 && arg > 0 && island.money > cost) {
      level--;
      arg--;
      island.money -= cost;

      const r = ctx.random(err);
      const { sx: tx, sy: ty } = stepHex(x, y, r);

      if (!inBounds(tx, ty)) {
        logMissileResult({
          v: 1,
          kind: "missile.outOfBounds",
          target: tIsland.name,
          point,
          comId: kind,
        });
        continue;
      }

      let tL = tLand[tx][ty].kind;
      const tLv = tLand[tx][ty].value;
      const targetPoint: [number, number] = [tx, ty];

      let defence = 0;
      if (
        tL !== Island.lands.Defence &&
        countAround(tLand, tx, ty, Island.lands.Defence, 19)
      ) {
        defence = 1;
      }

      if (defence === 1) {
        logMissileResult({
          v: 1,
          kind: "missile.caught",
          target: tIsland.name,
          point,
          targetPoint,
          comId: kind,
        });
        continue;
      }

      if (
        (tL === Island.lands.Sea && tLv === 0) ||
        ((tL === Island.lands.Sea ||
          tL === Island.lands.Sbase ||
          tL === Island.lands.Mountain) &&
          kind !== Commands.missileLD.id)
      ) {
        if (tL === Island.lands.Sbase) {
          tL = Island.lands.Sea;
        }
        logMissileResult({
          v: 1,
          kind: "missile.noDamage",
          target: tIsland.name,
          point,
          targetPoint,
          comId: kind,
          landKind: tL,
          landValue: tLv,
        });
        continue;
      }

      if (kind === Commands.missileLD.id) {
        if (tL === Island.lands.Mountain) {
          logMissileResult(
            {
              v: 1,
              kind: "missile.ldMountain",
              island: name,
              target: tIsland.name,
              point,
              targetPoint,
              comId: kind,
              landKind: tL,
              landValue: tLv,
            },
            false,
          );
          tLand[tx][ty] = { kind: Island.lands.Waste, value: 0 };
          continue;
        }
        if (tL === Island.lands.Sbase) {
          logMissileResult(
            {
              v: 1,
              kind: "missile.ldSbase",
              island: name,
              target: tIsland.name,
              point,
              targetPoint,
              comId: kind,
              landKind: tL,
              landValue: tLv,
            },
            false,
          );
        } else if (tL === Island.lands.Monster) {
          logMissileResult(
            {
              v: 1,
              kind: "missile.ldMonster",
              island: name,
              target: tIsland.name,
              point,
              targetPoint,
              comId: kind,
              monsterKind: monsterSpec(tLv).kind,
            },
            false,
          );
        } else if (tL === Island.lands.Sea) {
          logMissileResult(
            {
              v: 1,
              kind: "missile.ldSea",
              island: name,
              target: tIsland.name,
              point,
              targetPoint,
              comId: kind,
              landKind: tL,
              landValue: tLv,
            },
            false,
          );
        } else {
          logMissileResult(
            {
              v: 1,
              kind: "missile.ldLand",
              island: name,
              target: tIsland.name,
              point,
              targetPoint,
              comId: kind,
              landKind: tL,
              landValue: tLv,
            },
            false,
          );
        }

        if (tL === Island.lands.Town) {
          addBaseExp(island, bx, by, Math.floor(tLv / 20));
        }

        tLand[tx][ty] = { kind: Island.lands.Sea, value: 1 };
        tIsland.area--;

        if (
          tL === Island.lands.Oil ||
          tL === Island.lands.Sea ||
          tL === Island.lands.Sbase
        ) {
          tLand[tx][ty].value = 0;
        }
      } else {
        if (tL === Island.lands.Waste) {
          logMissileResult({
            v: 1,
            kind: "missile.waste",
            target: tIsland.name,
            point,
            targetPoint,
            comId: kind,
            landKind: tL,
            landValue: tLv,
          });
        } else if (tL === Island.lands.Monster) {
          const mSpec = monsterSpec(tLv);
          const special = settings.monsterSpecial[mSpec.kind];

          if (
            (special === 3 && ctx.turn % 2 === 1) ||
            (special === 4 && ctx.turn % 2 === 0)
          ) {
            logMissileResult({
              v: 1,
              kind: "missile.monsterHard",
              target: tIsland.name,
              point,
              targetPoint,
              comId: kind,
              monsterKind: mSpec.kind,
            });
            continue;
          }
          if (mSpec.hp <= 1) {
            addBaseExp(island, bx, by, settings.monsterExp[mSpec.kind] ?? 0);
            logMissileResult({
              v: 1,
              kind: "missile.monsterKill",
              target: tIsland.name,
              point,
              targetPoint,
              comId: kind,
              monsterKind: mSpec.kind,
            });

            const value = settings.monsterValue[mSpec.kind] ?? 0;
            if (value > 0) {
              tIsland.money += value;
              ctx.logEvent(
                {
                  v: 1,
                  kind: "missile.monsterMoney",
                  monsterKind: mSpec.kind,
                  amount: value,
                },
                target,
              );
            }

            const parsed = parsePrize(island.prize);
            parsed.monsters |= 1 << mSpec.kind;
            island.prize = formatPrize(parsed);
          } else {
            logMissileResult({
              v: 1,
              kind: "missile.monsterDamage",
              target: tIsland.name,
              point,
              targetPoint,
              comId: kind,
              monsterKind: mSpec.kind,
            });
            tLand[tx][ty].value--;
            continue;
          }
        } else {
          logMissileResult({
            v: 1,
            kind: "missile.hit",
            target: tIsland.name,
            point,
            targetPoint,
            comId: kind,
            landKind: tL,
            landValue: tLv,
          });
        }

        if (tL === Island.lands.Town) {
          if (
            island.lands[bx][by].kind === Island.lands.Base ||
            island.lands[bx][by].kind === Island.lands.Sbase
          ) {
            addBaseExp(island, bx, by, Math.floor(tLv / 20));
            boat += tLv;
          }
        }

        tLand[tx][ty] = { kind: Island.lands.Waste, value: 1 };
        if (tL === Island.lands.Oil) {
          tLand[tx][ty] = { kind: Island.lands.Sea, value: 0 };
        }
      }
    }
    count++;
  }

  if (flag === 0) {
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

  boat = Math.floor(boat / 2);
  if (boat > 0 && id !== target && kind !== Commands.missileST.id) {
    let achive = 0;
    for (let i = 0; i < totalPoints && boat > 0; i++) {
      bx = rpx[i];
      by = rpy[i];
      if (island.lands[bx][by].kind === Island.lands.Town) {
        let bLv = island.lands[bx][by].value;
        if (boat > 50) {
          bLv += 50;
          boat -= 50;
          achive += 50;
        } else {
          bLv += boat;
          achive += boat;
          boat = 0;
        }
        if (bLv > 200) {
          boat += bLv - 200;
          achive -= bLv - 200;
          bLv = 200;
        }
        island.lands[bx][by].value = bLv;
      } else if (island.lands[bx][by].kind === Island.lands.Plains) {
        island.lands[bx][by].kind = Island.lands.Town;
        if (boat > 10) {
          island.lands[bx][by].value = 5;
          boat -= 10;
          achive += 10;
        } else if (boat > 5) {
          island.lands[bx][by].value = boat - 5;
          achive += boat;
          boat = 0;
        }
      }
      if (boat <= 0) {
        break;
      }
    }
    if (achive > 0) {
      ctx.logEvent(
        {
          v: 1,
          kind: "missile.refugees",
          island: name,
          amount: achive,
        },
        id,
      );

      if (achive >= 200) {
        const parsed = parsePrize(island.prize);
        if (!(parsed.flags & 8) && achive >= 200) {
          parsed.flags |= 8;
          ctx.logPrize(id, name, 4);
        } else if (!(parsed.flags & 16) && achive > 500) {
          parsed.flags |= 16;
          ctx.logPrize(id, name, 5);
        } else if (!(parsed.flags & 32) && achive > 800) {
          parsed.flags |= 32;
          ctx.logPrize(id, name, 6);
        }
        island.prize = formatPrize(parsed);
      }
    }
  }

  return 1;
}
