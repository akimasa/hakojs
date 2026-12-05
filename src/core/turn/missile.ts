import coms from "../coms";
import {
  addBaseExp,
  countAround,
  expToLevel,
  inBounds,
  landName,
  monsterSpec,
  stepHex,
} from "../hex";
import * as Island from "../Island";
import { formatPrize, parsePrize } from "../prize";
import settings from "../settings";
import type { TurnContext } from "./context";

function logMissilePair(
  ctx: TurnContext,
  isStealth: boolean,
  attackerId: number,
  targetId: number,
  normalMsg: string,
  stealthPublicMsg: string,
): void {
  if (isStealth) {
    ctx.lateLog(stealthPublicMsg, targetId, 0);
    ctx.privateLog(normalMsg, attackerId, targetId);
  } else {
    ctx.publicLog(normalMsg, attackerId, targetId);
  }
}

export function executeMissileCommand(
  ctx: TurnContext,
  island: Island.Island,
  kind: number,
  target: number,
  x: number,
  y: number,
  initialArg: number,
  cost: number,
  comName: string,
  point: string,
  rpx: number[],
  rpy: number[],
): number {
  const Commands = coms.coms;
  const id = island.id;
  const name = island.name;
  const tIsland = ctx.getIsland(target);
  if (tIsland === undefined) {
    ctx.publicLog(
      `<span class="name">${name}島</span>で予定されていた` +
        `<span class="command">${comName}</span>は、目標の島に人が見当たらないため中止されました。`,
      id,
    );
    return 0;
  }

  let arg = initialArg === 0 ? 10000 : initialArg;
  let flag = 0;
  const [tName, tLand] = [tIsland.name, tIsland.lands];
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
        logMissilePair(
          ctx,
          kind === Commands.missileST.id,
          id,
          target,
          `<span class="name">${name}島</span>が<span class="name">${tName}島${point}</span>地点に向けて<span class="command">${comName}</span>を行いましたが、<b>領域外の海</b>に落ちた模様です。`,
          `<b>何者か</b>が<span class="name">${tName}島${point}</span>へ向けて<span class="command">${comName}</span>を行いましたが、<b>領域外の海</b>に落ちた模様です。`,
        );
        continue;
      }

      let tL = tLand[tx][ty].kind;
      const tLv = tLand[tx][ty].value;
      let tLname = landName(tL, tLv);
      const tPoint = `(${tx}, ${ty})`;

      let defence = 0;
      if (
        tL !== Island.lands.Defence &&
        countAround(tLand, tx, ty, Island.lands.Defence, 19)
      ) {
        defence = 1;
      }

      if (defence === 1) {
        logMissilePair(
          ctx,
          kind === Commands.missileST.id,
          id,
          target,
          `<span class="name">${name}島</span>が<span class="name">${tName}島${point}</span>地点に向けて<span class="command">${comName}</span>を行いましたが、<span class="name">${tPoint}</span>地点上空にて力場に捉えられ、<b>空中爆発</b>しました。`,
          `<b>何者か</b>が<span class="name">${tName}島${point}</span>へ向けて<span class="command">${comName}</span>を行いましたが、<span class="name">${tPoint}</span>地点上空にて力場に捉えられ、<b>空中爆発</b>しました。`,
        );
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
        tLname = landName(tL, tLv);
        logMissilePair(
          ctx,
          kind === Commands.missileST.id,
          id,
          target,
          `<span class="name">${name}島</span>が<span class="name">${tName}島${point}</span>地点に向けて<span class="command">${comName}</span>を行いましたが、<span class="name">${tPoint}</span>の<B>${tLname}</B>に落ちたので被害がありませんでした。`,
          `<b>何者か</b>が<span class="name">${tName}島${point}</span>地点に向けて<span class="command">${comName}</span>を行いましたが、<span class="name">${tPoint}</span>の<B>${tLname}</B>に落ちたので被害がありませんでした。`,
        );
        continue;
      }

      if (kind === Commands.missileLD.id) {
        if (tL === Island.lands.Mountain) {
          ctx.publicLog(
            `<span class="name">${name}島</span>が<span class="name">${tName}島${point}</span>地点に向けて<span class="command">${comName}</span>を行い<span class="name">${tPoint}</span>の<b>${tLname}</b>に命中。<b>${tLname}</b>は消し飛び、荒地と化しました。`,
            id,
            target,
          );
          tLand[tx][ty] = { kind: Island.lands.Waste, value: 0 };
          continue;
        }
        if (tL === Island.lands.Sbase) {
          ctx.publicLog(
            `<span class="name">${name}島</span>が<span class="name">${tName}島${point}</span>地点に向けて<span class="command">${comName}</span>を行い<span class="name">${tPoint}</span>の<b>${tLname}</b>に着水後爆発、同地点にあった<b>${tLname}</b>は跡形もなく吹き飛びました。`,
            id,
            target,
          );
        } else if (tL === Island.lands.Monster) {
          ctx.publicLog(
            `<span class="name">${name}島</span>が<span class="name">${tName}島${point}</span>地点に向けて<span class="command">${comName}</span>を行い<span class="name">${tPoint}</span>の<b>${tLname}</b>に着弾し爆発。陸地は<b>怪獣${tLname}</b>もろとも水没しました。`,
            id,
            target,
          );
        } else if (tL === Island.lands.Sea) {
          ctx.publicLog(
            `<span class="name">${name}島</span>が<span class="name">${tName}島${point}</span>地点に向けて<span class="command">${comName}</span>を行い<span class="name">${tPoint}</span>の<b>${tLname}</b>に着弾。海底がえぐられました。`,
            id,
            target,
          );
        } else {
          ctx.publicLog(
            `<span class="name">${name}島</span>が<span class="name">${tName}島${point}</span>地点に向けて<span class="command">${comName}</span>を行い<span class="name">${tPoint}</span>の<b>${tLname}</b>に着弾。陸地は水没しました。`,
            id,
            target,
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
          logMissilePair(
            ctx,
            kind === Commands.missileST.id,
            id,
            target,
            `<span class="name">${name}島</span>が<span class="name">${tName}島${point}</span>地点に向けて<span class="command">${comName}</span>を行いましたが、<span class="name">${tPoint}</span>の<B>${tLname}</B>に落ちました。`,
            `<b>何者か</b>が<span class="name">${tName}島${point}</span>地点に向けて<span class="command">${comName}</span>を行いましたが、<span class="name">${tPoint}</span>の<B>${tLname}</B>に落ちました。`,
          );
        } else if (tL === Island.lands.Monster) {
          const mSpec = monsterSpec(tLv);
          const special = settings.monsterSpecial[mSpec.kind];

          if (
            (special === 3 && ctx.turn % 2 === 1) ||
            (special === 4 && ctx.turn % 2 === 0)
          ) {
            logMissilePair(
              ctx,
              kind === Commands.missileST.id,
              id,
              target,
              `<span class="name">${name}島</span>が<span class="name">${tName}島${point}</span>地点に向けて<span class="command">${comName}</span>を行い、<span class="name">${tPoint}</span>の<B>怪獣${tLname}</B>に命中、しかし硬化状態だったため効果がありませんでした。`,
              `<b>何者か</b>が<span class="name">${tName}島${point}</span>地点に向けて<span class="command">${comName}</span>を行い、<span class="name">${tPoint}</span>の<B>怪獣${tLname}</B>に命中、しかし硬化状態だったため効果がありませんでした。`,
            );
            continue;
          }
          if (mSpec.hp <= 1) {
            addBaseExp(island, bx, by, settings.monsterExp[mSpec.kind] ?? 0);
            logMissilePair(
              ctx,
              kind === Commands.missileST.id,
              id,
              target,
              `<span class="name">${name}島</span>が<span class="name">${tName}島${point}</span>地点に向けて<span class="command">${comName}</span>を行い、<span class="name">${tPoint}</span>の<B>怪獣${tLname}</B>に命中。<B>怪獣${tLname}</B>は力尽き、倒れました。`,
              `<b>何者か</b>が<span class="name">${tName}島${point}</span>地点に向けて<span class="command">${comName}</span>を行い、<span class="name">${tPoint}</span>の<B>怪獣${tLname}</B>に命中。<B>怪獣${tLname}</B>は力尽き、倒れました。`,
            );

            const value = settings.monsterValue[mSpec.kind] ?? 0;
            if (value > 0) {
              tIsland.money += value;
              ctx.publicLog(
                `<b>怪獣${mSpec.name}</b>の残骸には、<b>${value}${settings.unitMoney}</b>の値が付きました。`,
                target,
              );
            }

            const parsed = parsePrize(island.prize);
            parsed.monsters |= 1 << mSpec.kind;
            island.prize = formatPrize(parsed);
          } else {
            logMissilePair(
              ctx,
              kind === Commands.missileST.id,
              id,
              target,
              `<span class="name">${name}島</span>が<span class="name">${tName}島${point}</span>地点に向けて<span class="command">${comName}</span>を行い、<span class="name">${tPoint}</span>の<B>怪獣${tLname}</B>に命中。<B>怪獣${tLname}</B>は苦しそうに咆哮しました。`,
              `<b>何者か</b>が<span class="name">${tName}島${point}</span>地点に向けて<span class="command">${comName}</span>を行い、<span class="name">${tPoint}</span>の<B>怪獣${tLname}</B>に命中。<B>怪獣${tLname}</B>は苦しそうに咆哮しました。`,
            );
            tLand[tx][ty].value--;
            continue;
          }
        } else {
          logMissilePair(
            ctx,
            kind === Commands.missileST.id,
            id,
            target,
            `<span class="name">${name}島</span>が<span class="name">${tName}島${point}</span>地点に向けて<span class="command">${comName}</span>を行い、<span class="name">${tPoint}</span>の<B>${tLname}</B>に命中、一帯が壊滅しました。`,
            `<b>何者か</b>が<span class="name">${tName}島${point}</span>地点に向けて<span class="command">${comName}</span>を行い、<span class="name">${tPoint}</span>の<B>${tLname}</B>に命中、一帯が壊滅しました。`,
          );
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
    ctx.publicLog(
      `<span class="name">${name}島</span>で予定されていた` +
        `<span class="command">${comName}</span>は、<b>ミサイル設備を保有していない</b>ために実行できませんでした。`,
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
      ctx.publicLog(
        `<span class="name">${name}島</span>にどこからともなく` +
          `<B>${achive}${settings.unitPop}もの難民</B>が漂着しました。` +
          `<span class="name">${name}島</span>は快く受け入れたようです。`,
        id,
      );

      if (achive >= 200) {
        const parsed = parsePrize(island.prize);
        if (!(parsed.flags & 8) && achive >= 200) {
          parsed.flags |= 8;
          ctx.logPrize(id, name, settings.prize[4]);
        } else if (!(parsed.flags & 16) && achive > 500) {
          parsed.flags |= 16;
          ctx.logPrize(id, name, settings.prize[5]);
        } else if (!(parsed.flags & 32) && achive > 800) {
          parsed.flags |= 32;
          ctx.logPrize(id, name, settings.prize[6]);
        }
        island.prize = formatPrize(parsed);
      }
    }
  }

  return 1;
}
