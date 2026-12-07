import coms from "../coms";
import {
  countAround,
  countGrow,
  inBounds,
  monsterSpec,
  stepHex,
  wideDamage,
} from "../hex";
import * as Island from "../Island";
import settings, { isQhakoRuleset } from "../settings";
import type { TurnContext } from "./context";
import { ORDER_FLAG_FIRE_AUTO_RECOVER, ORDER_FLAG_OIL_MONEY } from "./economy";

// 成長および単ヘックス災害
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

  // 増える人口のタネ値
  let addpop = 10; // 村、町
  let addpop2 = 0; // 都市
  if (island.food < 0) {
    // 食料不足
    addpop = -30;
  } else if (ctx.islandMemo[island.id]?.propaganda === 1) {
    // 誘致活動中
    addpop = 30;
    addpop2 = 3;
  }

  // ループ
  const totalPoints = settings.islandSize * settings.islandSize;
  for (let i = 0; i < totalPoints; i++) {
    const x = rpx[i];
    const y = rpy[i];
    const landKind = island.lands[x][y].kind;
    let lv = island.lands[x][y].value;

    if (landKind === Island.lands.Town) {
      // 町系
      if (addpop < 0) {
        // 不足
        lv -= ctx.random(-addpop) + 1;
        if (lv <= 0) {
          // 平地に戻す
          island.lands[x][y].kind = Island.lands.Plains;
          island.lands[x][y].value = 0;
          continue;
        }
      } else if (lv < 100) {
        // 成長（qhako: 周囲2hexに学校があれば成長ボーナス）
        const schoolBonus =
          isQhakoRuleset() &&
          countAround(island.lands, x, y, Island.lands.School, 19) > 0
            ? 3
            : 0;
        lv += ctx.random(addpop) + 1 + schoolBonus;
        if (lv > 100) {
          lv = 100;
        }
      } else if (addpop2 > 0) {
        // 都市になると成長遅い
        lv += ctx.random(addpop2) + 1;
      }
      if (lv > 200) {
        lv = 200;
      }
      island.lands[x][y].value = lv;
    } else if (landKind === Island.lands.Plains) {
      // 平地
      if (ctx.random(5) === 0 && countGrow(island.lands, x, y)) {
        // 周りに農場、町があれば、ここも町になる
        island.lands[x][y] = { kind: Island.lands.Town, value: 1 };
      }
    } else if (landKind === Island.lands.Forest) {
      // 森
      if (lv < 200) {
        // 木を増やす
        island.lands[x][y].value++;
      }
    } else if (landKind === Island.lands.Defence) {
      if (lv === 1) {
        // 防衛施設自爆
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
        // 広域被害ルーチン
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
      // 海底油田（qhako: order & 2048 で資金2倍、OFF で原油産出）
      const oilProducesMoney =
        !isQhakoRuleset() || (island.orderFlags & ORDER_FLAG_OIL_MONEY) !== 0;
      const oilMoneyAmount =
        isQhakoRuleset() && oilProducesMoney
          ? settings.oilMoney * 2
          : settings.oilMoney;
      if (oilProducesMoney) {
        island.money = Math.min(
          settings.maxMoney,
          island.money + oilMoneyAmount,
        );
      } else {
        island.oil = Math.min(settings.maxOil, island.oil + 15);
      }
      // 収入ログ
      ctx.logEvent(
        {
          v: 1,
          kind: "growth.oilIncome",
          island: name,
          point: [x, y],
          landKind,
          landValue: lv,
          amount: oilProducesMoney ? oilMoneyAmount : 15,
        },
        id,
      );
      // 枯渇判定
      if (ctx.random(1000) < settings.oilRatio) {
        // 枯渇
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
    } else if (landKind === Island.lands.Monster && !isQhakoRuleset()) {
      // 怪獣
      if (monsterMove[x][y] === 2) {
        // すでに動いた後
        continue;
      }

      // 各要素の取り出し
      const mSpec = monsterSpec(lv);
      const special = settings.monsterSpecial[mSpec.kind];
      // 硬化中?
      if (
        (special === 3 && ctx.turn % 2 === 1) ||
        (special === 4 && ctx.turn % 2 === 0)
      ) {
        // 硬化中
        continue;
      }

      // 動く方向を決定
      let sx = x;
      let sy = y;
      let moved = false;
      for (let j = 0; j < 3; j++) {
        const d = ctx.random(6) + 1;
        const next = stepHex(x, y, d);
        sx = next.sx;
        sy = next.sy;

        // 範囲外判定
        if (!inBounds(sx, sy)) {
          continue;
        }
        // 海、海基、油田、怪獣、山、記念碑以外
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
        // 動かなかった
        continue;
      }

      // 動いた先の地形によりメッセージ
      const destKind = island.lands[sx][sy].kind;
      const destLv = island.lands[sx][sy].value;

      // 移動
      island.lands[sx][sy].kind = island.lands[x][y].kind;
      island.lands[sx][sy].value = island.lands[x][y].value;
      // もと居た位置を荒地に
      island.lands[x][y].kind = Island.lands.Waste;
      island.lands[x][y].value = 0;

      // 移動済みフラグ
      if (special === 2) {
        // 移動済みフラグを立てない
      } else if (special === 1) {
        // 速い怪獣
        monsterMove[sx][sy] = monsterMove[x][y] + 1;
      } else {
        // 普通の怪獣
        monsterMove[sx][sy] = 2;
      }

      if (destKind === Island.lands.Defence && settings.dBaseAuto === 1) {
        // 防衛施設を踏んだ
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
        // 広域被害ルーチン
        wideDamage({
          id,
          name,
          lands: island.lands,
          x: sx,
          y: sy,
          logEvent: (event, targetId) => ctx.logEvent(event, targetId),
        });
      } else {
        // 行き先が荒地になる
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
    } else if (isQhakoRuleset()) {
      // qhako固有地形の毎ターン成長・変化
      const hasSchool =
        countAround(island.lands, x, y, Island.lands.School, 19) > 0;
      if (landKind === Island.lands.Tower) {
        if (addpop < 0) {
          lv -= ctx.random(10) + 1;
          if (lv <= 0) {
            island.lands[x][y] = { kind: Island.lands.Slum, value: 10 };
          } else {
            island.lands[x][y].value = lv;
          }
        } else if (lv < 200) {
          const grow = ctx.random(5) + (hasSchool ? 2 : 1);
          island.lands[x][y].value = Math.min(200, lv + grow);
        }
      } else if (
        landKind === Island.lands.Sea &&
        island.lands[x][y].kind2 === Island.lands.Town
      ) {
        const subLv = island.lands[x][y].value2 ?? 10;
        if (addpop < 0) {
          const nextLv = subLv - (ctx.random(10) + 1);
          if (nextLv <= 0) {
            island.lands[x][y].kind2 = 0;
            island.lands[x][y].value2 = 0;
          } else {
            island.lands[x][y].value2 = nextLv;
          }
        } else if (subLv < 100) {
          island.lands[x][y].value2 = Math.min(100, subLv + ctx.random(5) + 1);
        }
      } else if (
        landKind === Island.lands.Bigcity ||
        landKind === Island.lands.Megacity ||
        landKind === Island.lands.Hugecity
      ) {
        const maxCap =
          landKind === Island.lands.Hugecity
            ? 1500
            : landKind === Island.lands.Megacity
              ? 400
              : 300;
        if (addpop < 0) {
          island.lands[x][y].value = Math.max(10, lv - (ctx.random(15) + 1));
        } else if (lv < maxCap) {
          island.lands[x][y].value = Math.min(
            maxCap,
            lv + ctx.random(addpop) + 1 + (hasSchool ? 2 : 0),
          );
        }
      } else if (
        (landKind === Island.lands.Seisei || landKind === Island.lands.Port) &&
        addpop > 0 &&
        lv < 200
      ) {
        island.lands[x][y].value = Math.min(200, lv + ctx.random(3) + 1);
      } else if (landKind === Island.lands.Slum) {
        const hasGuard =
          hasSchool ||
          countAround(island.lands, x, y, Island.lands.Police, 19) > 0;
        if (hasGuard && ctx.random(4) === 0) {
          island.lands[x][y] = {
            kind: Island.lands.Town,
            value: Math.max(10, lv),
          };
        } else {
          const nextLv = lv - (ctx.random(5) + 1);
          if (nextLv <= 0) {
            island.lands[x][y] = { kind: Island.lands.Waste, value: 0 };
          } else {
            island.lands[x][y].value = nextLv;
          }
        }
      } else if (landKind === Island.lands.Osen) {
        const hasPurify =
          countAround(island.lands, x, y, Island.lands.Forest, 7) > 0 ||
          countAround(island.lands, x, y, Island.lands.Hospital, 7) > 0;
        if (hasPurify && ctx.random(4) === 0) {
          island.lands[x][y] = { kind: Island.lands.Plains, value: 0 };
        }
      }
    }

    // 火災判定（qhako: 消防署自体も焼失対象で bit10 ON 時は先頭へ再建命令を自動挿入）
    if (
      (landKind === Island.lands.Town && lv > 30) ||
      landKind === Island.lands.Haribote ||
      landKind === Island.lands.Factory ||
      (isQhakoRuleset() && landKind === Island.lands.Fire)
    ) {
      const effDisFire =
        isQhakoRuleset() && Math.floor(ctx.turn / 100) % 2 === 0
          ? Math.floor(settings.disFire / 2)
          : settings.disFire;
      if (ctx.random(1000) < effDisFire) {
        const qhakoFireGuard =
          isQhakoRuleset() &&
          landKind !== Island.lands.Fire &&
          (countAround(island.lands, x, y, Island.lands.Fire, 19) > 0 ||
            countAround(island.lands, x, y, Island.lands.Windmill, 7) > 0);
        // 周囲の森と記念碑を数える（qhako: 消防署2hex・風車1hexでも防災）
        if (
          !qhakoFireGuard &&
          countAround(island.lands, x, y, Island.lands.Forest, 7) +
            countAround(island.lands, x, y, Island.lands.Monument, 7) ===
            0
        ) {
          // 無かった場合、火災で壊滅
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
          if (
            isQhakoRuleset() &&
            landKind === Island.lands.Fire &&
            (island.orderFlags & ORDER_FLAG_FIRE_AUTO_RECOVER) !== 0
          ) {
            island.commands.unshift({
              kind: coms.coms.fireStation.id,
              target: id,
              x,
              y,
              arg: 0,
            });
            if (island.commands.length > settings.commandMax) {
              island.commands.length = settings.commandMax;
            }
            ctx.logEvent(
              {
                v: 1,
                kind: "qhako.event",
                eventKey: "fireAutoRecover",
                island: name,
                point: [x, y],
              },
              id,
            );
          }
        }
      }
    }
  }
}
