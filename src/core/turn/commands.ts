import coms from "../coms";
import { countAround, inBounds, landName, stepHex } from "../hex";
import * as Island from "../Island";
import settings from "../settings";
import type { TurnContext } from "./context";
import { executeMissileCommand } from "./missile";

export function executeCommand(
  ctx: TurnContext,
  island: Island.Island,
  rpx: number[],
  rpy: number[],
): number {
  const Commands = coms.coms;
  const command = island.commands.shift();
  if (!command) {
    return 1;
  }
  island.commands.push({
    kind: Commands.donothing.id,
    x: 0,
    y: 0,
    arg: 0,
    target: 0,
  });

  const [kind, target, x, y] = [
    command.kind,
    command.target,
    command.x,
    command.y,
  ];
  let arg = command.arg;
  const [name, id, landKind, lv] = [
    island.name,
    island.id,
    island.lands[x][y].kind,
    island.lands[x][y].value,
  ];
  const comDef = coms.comFromId(kind);
  if (!comDef) {
    return 1;
  }
  const [cost, comName] = [comDef.cost, comDef.name];
  const [point, lName] = [`(${x}, ${y})`, landName(landKind, lv)];
  const turn = ctx.turn;
  const memo = ctx.islandMemo[island.id];

  if (command.kind === Commands.donothing.id) {
    island.money += 10;
    island.absent++;

    if (island.absent >= settings.giveupTurn) {
      island.commands[0] = {
        kind: Commands.giveup.id,
        target: 0,
        x: 0,
        y: 0,
        arg: 0,
      };
    }
    return 1;
  }

  island.absent = 0;

  if (cost > 0) {
    if (island.money < cost) {
      ctx.publicLog(
        `<span class="name">${name}島</span>で予定されていた` +
          `<span class="command">${comName}</span>は、資金不足のため中止されました。`,
        id,
      );
      return 0;
    }
  } else if (cost < 0) {
    if (island.food < -cost) {
      ctx.publicLog(
        `<span class="name">${name}島</span>で予定されていた` +
          `<span class="command">${comName}</span>は、備蓄食料不足のため中止されました。`,
        id,
      );
      return 0;
    }
  }

  if (kind === Commands.prepare.id || kind === Commands.prepare2.id) {
    if (
      landKind === Island.lands.Sea ||
      landKind === Island.lands.Sbase ||
      landKind === Island.lands.Oil ||
      landKind === Island.lands.Mountain ||
      landKind === Island.lands.Monster
    ) {
      ctx.logData.logLandFail({
        id,
        name,
        comName,
        landName: lName,
        point,
        turn,
      });
      return 0;
    }
    island.lands[x][y] = { kind: Island.lands.Plains, value: 0 };
    ctx.logData.logLandSuc({
      id,
      name,
      comName: Commands.prepare.name,
      point,
      turn,
    });
    island.money -= cost;

    if (kind === Commands.prepare2.id) {
      memo.prepare2++;
      return 0;
    }
    if (ctx.random(1000) < settings.disMaizo) {
      const v = 100 + ctx.random(901);
      island.money += v;
      ctx.publicLog(
        `<span class="name">${name}島</span>での` +
          `<span class="command">${comName}</span>中に、<b>${v + settings.unitMoney}もの埋蔵金</b>が発見されました。`,
        id,
      );
    }
    return 1;
  }

  if (kind === Commands.reclaim.id) {
    if (
      landKind !== Island.lands.Sea &&
      landKind !== Island.lands.Oil &&
      landKind !== Island.lands.Sbase
    ) {
      ctx.logData.logLandFail({
        id,
        name,
        comName,
        landName: lName,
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
      ctx.publicLog(
        `<span class="name">${name}島</span>で予定されていた` +
          `<span class="command">${comName}</span>は、` +
          `予定地の<span class="point">${point}</span>の周辺に陸地がなかったため中止されました。`,
        id,
      );
      return 0;
    }
    if (landKind === Island.lands.Sea && lv === 1) {
      island.lands[x][y] = { kind: Island.lands.Waste, value: 0 };
      ctx.logData.logLandSuc({ id, name, comName, point, turn });
      island.area++;

      if (seaCount <= 4) {
        for (let i = 1; i < 7; i++) {
          const { sx, sy } = stepHex(x, y, i);
          if (
            inBounds(sx, sy) &&
            island.lands[sx][sy].kind === Island.lands.Sea
          ) {
            island.lands[sx][sy].value = 1;
          }
        }
      }
    } else {
      island.lands[x][y] = { kind: Island.lands.Sea, value: 1 };
      ctx.logData.logLandSuc({ id, name, comName, point, turn });
    }

    island.money -= cost;
    return 1;
  }

  if (kind === Commands.destroy.id) {
    if (
      landKind === Island.lands.Sbase ||
      landKind === Island.lands.Oil ||
      landKind === Island.lands.Monster
    ) {
      ctx.logData.logLandFail({
        id,
        name,
        comName,
        landName: lName,
        point,
        turn,
      });
      return 0;
    }
    if (landKind === Island.lands.Sea && lv === 0) {
      if (arg === 0) {
        arg = 1;
      }
      const value = Math.min(arg * cost, island.money);
      const str = value + settings.unitMoney;
      const p = Math.floor(value / cost);
      island.money -= value;

      if (p > ctx.random(100)) {
        ctx.publicLog(
          `<span class="name">${name}島${point}</span>で<b>${str}</b>の予算をつぎ込んだ` +
            `<span class="command">${comName}</span>が行われ、<b>油田が掘り当てられました</b>`,
          id,
        );
        island.lands[x][y] = { kind: Island.lands.Oil, value: 0 };
      } else {
        ctx.publicLog(
          `<span class="name">${name}島${point}</span>で<b>${str}</b>の予算をつぎ込んだ` +
            `<span class="command">${comName}</span>が行われましたが、油田は見つかりませんでした。`,
          id,
        );
      }
      return 1;
    }
    if (landKind === Island.lands.Mountain) {
      island.lands[x][y] = { kind: Island.lands.Waste, value: 0 };
    } else if (landKind === Island.lands.Sea) {
      island.lands[x][y].value = 0;
    } else {
      island.lands[x][y] = { kind: Island.lands.Sea, value: 1 };
      island.area--;
    }
    ctx.logData.logLandSuc({ id, name, comName, point, turn });
    island.money -= cost;
    return 1;
  }

  if (kind === Commands.selltree.id) {
    if (landKind !== Island.lands.Forest) {
      ctx.logData.logLandFail({
        id,
        name,
        comName,
        landName: lName,
        point,
        turn,
      });
      return 0;
    }
    island.lands[x][y] = { kind: Island.lands.Plains, value: 0 };
    ctx.logData.logLandSuc({ id, name, comName, point, turn });
    island.money += settings.treeValue * lv;
    return 1;
  }

  if (
    kind === Commands.plant.id ||
    kind === Commands.farm.id ||
    kind === Commands.factory.id ||
    kind === Commands.base.id ||
    kind === Commands.monument.id ||
    kind === Commands.haribote.id ||
    kind === Commands.dbase.id
  ) {
    if (
      !(
        landKind === Island.lands.Plains ||
        landKind === Island.lands.Town ||
        (landKind === Island.lands.Monument && kind === Commands.monument.id) ||
        (landKind === Island.lands.Farm && kind === Commands.farm.id) ||
        (landKind === Island.lands.Factory && kind === Commands.factory.id) ||
        (landKind === Island.lands.Defence && kind === Commands.dbase.id)
      )
    ) {
      ctx.logData.logLandFail({
        id,
        name,
        comName,
        landName: lName,
        point,
        turn,
      });
      return 0;
    }
    if (kind === Commands.plant.id) {
      island.lands[x][y] = { kind: Island.lands.Forest, value: 1 };
      ctx.publicLog(
        `こころなしか、<span class="name">${name}島</span>の` +
          `<b>森</b>が増えたようです。`,
        id,
      );
      ctx.privateLog(
        `<span class="name">${name}島${point}</span>で` +
          `<span class="command">${comName}</span>が行われました。`,
        id,
      );
    } else if (kind === Commands.base.id) {
      island.lands[x][y] = { kind: Island.lands.Base, value: 0 };
      ctx.publicLog(
        `こころなしか、<span class="name">${name}島</span>の` +
          `<b>森</b>が増えたようです。`,
        id,
      );
      ctx.privateLog(
        `<span class="name">${name}島${point}</span>で` +
          `<span class="command">${comName}</span>が行われました。`,
        id,
      );
    } else if (kind === Commands.haribote.id) {
      island.lands[x][y] = { kind: Island.lands.Haribote, value: 0 };
      ctx.privateLog(
        `<span class="name">${name}島${point}</span>で` +
          `<span class="command">${comName}</span>が行われました。`,
        id,
      );
      ctx.logData.logLandSuc({
        id,
        name,
        comName: Commands.dbase.name,
        point,
        turn,
      });
    } else if (kind === Commands.farm.id) {
      if (landKind === Island.lands.Farm) {
        island.lands[x][y].value += 2;
        if (island.lands[x][y].value > 50) {
          island.lands[x][y].value = 50;
        }
      } else {
        island.lands[x][y] = { kind: Island.lands.Farm, value: 10 };
      }
      ctx.logData.logLandSuc({ id, name, comName, point, turn });
    } else if (kind === Commands.factory.id) {
      if (landKind === Island.lands.Factory) {
        island.lands[x][y].value += 10;
        if (island.lands[x][y].value > 100) {
          island.lands[x][y].value = 100;
        }
      } else {
        island.lands[x][y] = { kind: Island.lands.Factory, value: 30 };
      }
      ctx.logData.logLandSuc({ id, name, comName, point, turn });
    } else if (kind === Commands.dbase.id) {
      if (landKind === Island.lands.Defence) {
        island.lands[x][y].value = 1;
        ctx.publicLog(
          `<span class="name">${name}島${point}</span>の` +
            `<b>${lName}</b>の<b>自爆装置がセット</b>されました。`,
          id,
        );
      } else {
        island.lands[x][y] = { kind: Island.lands.Defence, value: 0 };
        ctx.logData.logLandSuc({ id, name, comName, point, turn });
      }
    } else if (kind === Commands.monument.id) {
      if (landKind === Island.lands.Monument) {
        const tIsland = ctx.getIsland(target);
        if (tIsland === undefined) {
          return 0;
        }
        ctx.islandMemo[tIsland.id].bigmissile++;
        island.lands[x][y] = { kind: Island.lands.Waste, value: 0 };
        ctx.publicLog(
          `<span class="name">${name}島${point}</span>の` +
            `<b>${lName}</b>が<b>轟音とともに飛び立ちました</b>。`,
          id,
        );
      } else {
        island.lands[x][y].kind = Island.lands.Monument;
        if (arg >= settings.monumentName.length) {
          arg = 0;
        }
        island.lands[x][y].value = arg;
        ctx.logData.logLandSuc({ id, name, comName, point, turn });
      }
    }

    island.money -= cost;

    if (kind === Commands.farm.id || kind === Commands.factory.id) {
      if (arg > 1) {
        arg--;
        island.commands.pop();
        island.commands.unshift({
          kind,
          target,
          x,
          y,
          arg,
        });
      }
    }
    return 1;
  }

  if (kind === Commands.mountain.id) {
    if (landKind !== Island.lands.Mountain) {
      ctx.logData.logLandFail({
        id,
        name,
        comName,
        landName: lName,
        point,
        turn,
      });
      return 0;
    }
    island.lands[x][y].value += 5;
    if (island.lands[x][y].value > 200) {
      island.lands[x][y].value = 200;
    }
    ctx.logData.logLandSuc({ id, name, comName, point, turn });

    island.money -= cost;
    if (arg > 1) {
      arg--;
      island.commands.pop();
      island.commands.unshift({
        kind,
        target,
        x,
        y,
        arg,
      });
    }
    return 1;
  }

  if (kind === Commands.sbase.id) {
    if (landKind !== Island.lands.Sea || lv !== 0) {
      ctx.logData.logLandFail({
        id,
        name,
        comName,
        landName: lName,
        point,
        turn,
      });
      return 0;
    }
    island.lands[x][y] = { kind: Island.lands.Sbase, value: 0 };
    ctx.logData.logLandSuc({ id, name, comName, point: "(?, ?)", turn });
    island.money -= cost;
    return 1;
  }

  if (
    kind === Commands.missileNM.id ||
    kind === Commands.missilePP.id ||
    kind === Commands.missileST.id ||
    kind === Commands.missileLD.id
  ) {
    return executeMissileCommand(
      ctx,
      island,
      kind,
      target,
      x,
      y,
      arg,
      cost,
      comName,
      point,
      rpx,
      rpy,
    );
  }

  if (kind === Commands.sendmonster.id) {
    const tIsland = ctx.getIsland(target);
    if (tIsland === undefined) {
      ctx.publicLog(
        `<span class="name">${name}島</span>で予定されていた` +
          `<span class="command">${comName}</span>は、目標の島に人が見当たらないため中止されました。`,
        id,
      );
      return 0;
    }

    ctx.publicLog(
      `<span class="name">${name}島</span>が<b>人造怪獣</b>を建造。` +
        `<span class="name">${tIsland.name}島</span>へ送りこみました。`,
      id,
      target,
    );
    ctx.islandMemo[tIsland.id].monstersend++;
    island.money -= cost;
    return 1;
  }

  if (kind === Commands.sell.id) {
    if (arg === 0) {
      arg = 1;
    }
    const value = Math.min(arg * -cost, island.food);
    ctx.publicLog(
      `<span class="name">${name}島</span>が` +
        `<b>${value + settings.unitFood}</b>の<span class="command">${comName}</span>を行いました。`,
      id,
    );
    island.food -= value;
    island.money += Math.trunc(value / 10);
    return 0;
  }

  if (kind === Commands.food.id || kind === Commands.money.id) {
    const tIsland = ctx.getIsland(target);
    if (tIsland === undefined) {
      ctx.publicLog(
        `<span class="name">${name}島</span>で予定されていた` +
          `<span class="command">${comName}</span>は、対象の島が見つからないため中止されました。`,
        id,
      );
      return 0;
    }

    if (arg === 0) {
      arg = 1;
    }
    let value = 0;
    let str = "";
    if (cost < 0) {
      value = Math.min(arg * -cost, island.food);
      str = `${value}${settings.unitFood}`;
    } else {
      value = Math.min(arg * cost, island.money);
      str = `${value}${settings.unitMoney}`;
    }

    ctx.publicLog(
      `<span class="name">${name}島</span>が<span class="name">${tIsland.name}島</span>へ` +
        `<b>${str}</b>の<span class="command">${comName}</span>を行いました。`,
      id,
      target,
    );

    if (cost < 0) {
      island.food -= value;
      tIsland.food += value;
    } else {
      island.money -= value;
      tIsland.money += value;
    }
    return 0;
  }

  if (kind === Commands.propaganda.id) {
    ctx.publicLog(
      `<span class="name">${name}島</span>で<span class="command">${comName}</span>が行われました。`,
      id,
    );
    memo.propaganda = 1;
    island.money -= cost;
    return 1;
  }

  if (kind === Commands.giveup.id) {
    ctx.publicLog(
      `<span class="name">${name}島</span>は放棄され、<b>無人島</b>となりました。`,
      id,
    );
    ctx.pushHistory(
      `<span class="name">${name}島</span>、放棄され<b>無人島</b>となる。`,
    );
    memo.dead = 1;
    return 1;
  }

  return 1;
}
