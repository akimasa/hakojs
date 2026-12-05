import {
  countAround,
  countGrow,
  inBounds,
  monsterSpec,
  stepHex,
  wideDamage,
} from "../hex";
import * as Island from "../Island";
import settings from "../settings";
import type { TurnContext } from "./context";

export function processEachHex(
  ctx: TurnContext,
  island: Island.Island,
  rpx: number[],
  rpy: number[],
): void {
  const [name, id] = [island.name, island.id];
  const monsterMove: number[][] = Array.from(
    { length: settings.islandSize },
    () => Array.from({ length: settings.islandSize }, () => 0),
  );

  let addpop = 10;
  let addpop2 = 0;
  if (island.food < 0) {
    addpop = -30;
  } else if (ctx.islandMemo[island.id]?.propaganda === 1) {
    addpop = 30;
    addpop2 = 3;
  }

  const totalPoints = settings.islandSize * settings.islandSize;
  for (let i = 0; i < totalPoints; i++) {
    const x = rpx[i];
    const y = rpy[i];
    const landKind = island.lands[x][y].kind;
    let lv = island.lands[x][y].value;

    if (landKind === Island.lands.Town) {
      if (addpop < 0) {
        lv -= ctx.random(-addpop) + 1;
        if (lv <= 0) {
          island.lands[x][y].kind = Island.lands.Plains;
          island.lands[x][y].value = 0;
          continue;
        }
      } else if (lv < 100) {
        lv += ctx.random(addpop) + 1;
        if (lv > 100) {
          lv = 100;
        }
      } else if (addpop2 > 0) {
        lv += ctx.random(addpop2) + 1;
      }
      if (lv > 200) {
        lv = 200;
      }
      island.lands[x][y].value = lv;
    } else if (landKind === Island.lands.Plains) {
      if (ctx.random(5) === 0 && countGrow(island.lands, x, y)) {
        island.lands[x][y] = { kind: Island.lands.Town, value: 1 };
      }
    } else if (landKind === Island.lands.Forest) {
      if (lv < 200) {
        island.lands[x][y].value++;
      }
    } else if (landKind === Island.lands.Defence) {
      if (lv === 1) {
        ctx.logEvent(
          {
            v: 1,
            kind: "growth.dbaseSelfDestruct",
            island: name,
            point: [x, y],
            landKind,
            landValue: lv,
          },
          id,
        );
        wideDamage({
          id,
          name,
          lands: island.lands,
          x,
          y,
          logEvent: (event, targetId) => ctx.logEvent(event, targetId),
        });
      }
    } else if (landKind === Island.lands.Oil) {
      island.money += settings.oilMoney;
      ctx.logEvent(
        {
          v: 1,
          kind: "growth.oilIncome",
          island: name,
          point: [x, y],
          landKind,
          landValue: lv,
          amount: settings.oilMoney,
        },
        id,
      );
      if (ctx.random(1000) < settings.oilRatio) {
        island.lands[x][y] = { kind: Island.lands.Sea, value: 0 };
        ctx.logEvent(
          {
            v: 1,
            kind: "growth.oilDry",
            island: name,
            point: [x, y],
            landKind,
            landValue: lv,
          },
          id,
        );
      }
    } else if (landKind === Island.lands.Monster) {
      if (monsterMove[x][y] === 2) {
        continue;
      }

      const mSpec = monsterSpec(lv);
      const special = settings.monsterSpecial[mSpec.kind];
      if (
        (special === 3 && ctx.turn % 2 === 1) ||
        (special === 4 && ctx.turn % 2 === 0)
      ) {
        continue;
      }

      let sx = x;
      let sy = y;
      let moved = false;
      for (let j = 0; j < 3; j++) {
        const d = ctx.random(6) + 1;
        const next = stepHex(x, y, d);
        sx = next.sx;
        sy = next.sy;

        if (!inBounds(sx, sy)) {
          continue;
        }
        const candKind = island.lands[sx][sy].kind;
        if (
          candKind !== Island.lands.Sea &&
          candKind !== Island.lands.Sbase &&
          candKind !== Island.lands.Oil &&
          candKind !== Island.lands.Mountain &&
          candKind !== Island.lands.Monument &&
          candKind !== Island.lands.Monster
        ) {
          moved = true;
          break;
        }
      }
      if (!moved) {
        continue;
      }

      const destKind = island.lands[sx][sy].kind;
      const destLv = island.lands[sx][sy].value;

      island.lands[sx][sy].kind = island.lands[x][y].kind;
      island.lands[sx][sy].value = island.lands[x][y].value;
      island.lands[x][y].kind = Island.lands.Waste;
      island.lands[x][y].value = 0;

      if (special === 2) {
        // 移動済みフラグを立てない
      } else if (special === 1) {
        monsterMove[sx][sy] = monsterMove[x][y] + 1;
      } else {
        monsterMove[sx][sy] = 2;
      }

      if (destKind === Island.lands.Defence && settings.dBaseAuto === 1) {
        ctx.logEvent(
          {
            v: 1,
            kind: "growth.monsterDbaseTrigger",
            island: name,
            point: [sx, sy],
            landKind: destKind,
            landValue: destLv,
            monsterKind: mSpec.kind,
          },
          id,
        );
        wideDamage({
          id,
          name,
          lands: island.lands,
          x: sx,
          y: sy,
          logEvent: (event, targetId) => ctx.logEvent(event, targetId),
        });
      } else {
        ctx.logEvent(
          {
            v: 1,
            kind: "growth.monsterTrample",
            island: name,
            point: [sx, sy],
            landKind: destKind,
            landValue: destLv,
            monsterKind: mSpec.kind,
          },
          id,
        );
      }
    }

    // 火災判定
    if (
      (landKind === Island.lands.Town && lv > 30) ||
      landKind === Island.lands.Haribote ||
      landKind === Island.lands.Factory
    ) {
      if (ctx.random(1000) < settings.disFire) {
        if (
          countAround(island.lands, x, y, Island.lands.Forest, 7) +
            countAround(island.lands, x, y, Island.lands.Monument, 7) ===
          0
        ) {
          ctx.logEvent(
            {
              v: 1,
              kind: "disaster.fire",
              island: name,
              point: [x, y],
              landKind,
              landValue: lv,
            },
            id,
          );
          island.lands[x][y] = { kind: Island.lands.Waste, value: 0 };
        }
      }
    }
  }
}
