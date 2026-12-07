import type { LogEvent } from "../../i18n";
import coms from "../coms";
import { getWeaponCostMultiplier } from "../gameMode";
import {
  addBaseExp,
  bigMonsterSpec,
  countAround,
  encodeBigMonsterValue,
  encodeMonsterValue,
  encodeShipValue,
  expToLevel,
  inBounds,
  isSeaKind,
  monsterSpec,
  shipSpec,
  stepHex,
} from "../hex";
import * as Island from "../Island";
import { addMonsterPrize, formatPrize, parsePrize } from "../prize";
import settings, { isQhakoRuleset } from "../settings";
import type { TurnContext } from "./context";
import { clearKInoraMultiHex } from "./qhakoMonsters";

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

// ミサイル系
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
  // ターゲット取得
  const tIsland = ctx.getIsland(target);
  if (tIsland === undefined) {
    // ターゲットがすでにない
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

  // 0の場合は撃てるだけ
  let arg = initialArg === 0 ? 10000 : initialArg;
  // 事前準備
  let flag = 0;
  const tLand = tIsland.lands;
  // 誤差
  const err = kind === Commands.missilePP.id ? 7 : 19;
  // 難民の数
  let boat = 0;
  let [bx, by, count] = [0, 0, 0];
  const totalPoints = settings.islandSize * settings.islandSize;

  // 金が尽きるか指定数に足りるか基地全部が撃つまでループ
  while (arg > 0 && island.money >= cost) {
    // 基地を見つけるまでループ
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
      // 見つからなかったらそこまで
      break;
    }

    // 最低一つ基地があったので、flagを立てる
    flag = 1;
    // 基地のレベルを算出
    let level = expToLevel(island.lands[bx][by]);
    const effectiveCost = Math.max(
      1,
      Math.floor(cost * getWeaponCostMultiplier()),
    );

    // 基地内でループ
    while (level > 0 && arg > 0 && island.money > effectiveCost) {
      // 撃ったのが確定なので、各値を消耗させる
      level--;
      arg--;
      island.money -= effectiveCost;

      // 着弾点算出
      const r = ctx.random(err);
      const { sx: tx, sy: ty } = stepHex(x, y, r);

      // 着弾点範囲内外チェック
      if (!inBounds(tx, ty)) {
        // 範囲外
        logMissileResult({
          v: 1,
          kind: "missile.outOfBounds",
          target: tIsland.name,
          point,
          comId: kind,
        });
        continue;
      }

      // 着弾点の地形等算出
      let tL = tLand[tx][ty].kind;
      const tLv = tLand[tx][ty].value;
      const targetPoint: [number, number] = [tx, ty];

      // 防衛施設・イージス艦・迎撃衛星判定（施設自身への命中時は無効化しない）
      let defence = 0;
      if (
        tL !== Island.lands.Defence &&
        countAround(tLand, tx, ty, Island.lands.Defence, 19)
      ) {
        defence = 1;
      } else if (
        isQhakoRuleset() &&
        ((tL !== Island.lands.AegisShip &&
          countAround(tLand, tx, ty, Island.lands.AegisShip, 19) > 0) ||
          ((tIsland.satellites[2] ?? 0) > 0 && ctx.random(3) === 0))
      ) {
        defence = 1;
      }

      if (defence === 1) {
        // 空中爆破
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

      // qhako: 超巨大都市はミサイル無効、転移装置は他島へ転送
      if (isQhakoRuleset() && tL === Island.lands.Hugecity) {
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
      if (isQhakoRuleset() && tL === Island.lands.Warp && tLv > 0) {
        const warpTarget = ctx.getIsland(tLv);
        if (warpTarget && inBounds(tx, ty)) {
          const wCell = warpTarget.lands[tx][ty];
          if (
            !isSeaKind(wCell.kind) &&
            wCell.kind !== Island.lands.Mountain &&
            wCell.kind !== Island.lands.Hugecity
          ) {
            warpTarget.lands[tx][ty] = { kind: Island.lands.Waste, value: 1 };
          }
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

      // 「効果なし」hexを最初に判定
      if (
        (tL === Island.lands.Sea && tLv === 0) || // 深い海
        ((tL === Island.lands.Sea || // 海または・・・
          tL === Island.lands.Sbase || // 海底基地または・・・
          tL === Island.lands.Mountain) && // 山で・・・
          kind !== Commands.missileLD.id) // 陸地破壊弾以外
      ) {
        // 海底基地の場合、海のフリ
        if (tL === Island.lands.Sbase) {
          tL = Island.lands.Sea;
        }
        // 無効化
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

      // 弾の種類で分岐
      if (kind === Commands.missileLD.id) {
        // 陸地破壊弾
        if (tL === Island.lands.Mountain) {
          // 山(荒地になる)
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
          // 海底基地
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
          // 怪獣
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
          // 浅瀬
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
          // その他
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

        // 経験値（まだ基地の場合のみ）
        if (tL === Island.lands.Town) {
          addBaseExp(island, bx, by, Math.floor(tLv / 20));
        }

        // 浅瀬になる
        tLand[tx][ty] = { kind: Island.lands.Sea, value: 1 };
        tIsland.area--;

        // でも油田、浅瀬、海底基地だったら海
        if (
          tL === Island.lands.Oil ||
          tL === Island.lands.Sea ||
          tL === Island.lands.Sbase
        ) {
          tLand[tx][ty].value = 0;
        }
      } else {
        // その他ミサイル
        if (tL === Island.lands.Waste) {
          // 荒地(被害なし)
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
          // 怪獣
          const mSpec = monsterSpec(tLv);
          const special = settings.monsterSpecial[mSpec.kind];

          // 硬化中?
          if (
            (special === 3 && ctx.turn % 2 === 1) ||
            (special === 4 && ctx.turn % 2 === 0)
          ) {
            // 硬化中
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
          // 硬化中じゃない
          if (mSpec.hp <= 1) {
            // qhako: いのらゴースト(5)は討伐時に1/5でジバクレイ(15)へ変異して生存
            if (isQhakoRuleset() && mSpec.kind === 5 && ctx.random(5) === 0) {
              const jHp =
                (settings.monsterBHP[15] ?? 2) +
                ctx.random((settings.monsterDHP[15] ?? 2) + 1);
              tLand[tx][ty].value = encodeMonsterValue(15, jHp);
              continue;
            }
            // 怪獣しとめた（経験値）
            const gainedExp = settings.monsterExp[mSpec.kind] ?? 0;
            addBaseExp(island, bx, by, gainedExp);
            if (isQhakoRuleset()) {
              island.allex += gainedExp;
              island.esa = mSpec.kind;
              tIsland.esa = mSpec.kind;
              island.monsterFeed += 1;
            }
            logMissileResult({
              v: 1,
              kind: "missile.monsterKill",
              target: tIsland.name,
              point,
              targetPoint,
              comId: kind,
              monsterKind: mSpec.kind,
            });

            // 収入（qhako: Battle Field上の怪獣は攻撃側へ帰属）
            const value = settings.monsterValue[mSpec.kind] ?? 0;
            if (value > 0) {
              const isBfTarget =
                isQhakoRuleset() && (tIsland.isBattleField || tIsland.id > 90);
              const receiver = isBfTarget ? island : tIsland;
              receiver.money = Math.min(
                settings.maxMoney,
                receiver.money + value,
              );
              ctx.addPrizeMoney?.(receiver.id, value);
              ctx.logEvent(
                {
                  v: 1,
                  kind: "missile.monsterMoney",
                  monsterKind: mSpec.kind,
                  amount: value,
                },
                receiver.id,
              );
            }

            // 賞関係
            const parsed = addMonsterPrize(
              parsePrize(island.prize),
              mSpec.kind,
            );
            island.prize = formatPrize(parsed);

            // qhako: ゴールドゴースト(31)討伐時は純金の碑(Monument value=9)を残す
            if (isQhakoRuleset() && mSpec.kind === 31) {
              tLand[tx][ty] = { kind: Island.lands.Monument, value: 9 };
              continue;
            }
            // ジバクレイ(15) / タイムボカン(17) 討伐時の道連れ自爆
            if (isQhakoRuleset() && (mSpec.kind === 15 || mSpec.kind === 17)) {
              for (let d = 1; d <= 6; d++) {
                const adj = stepHex(tx, ty, d);
                if (!inBounds(adj.sx, adj.sy)) continue;
                const adjCell = tLand[adj.sx][adj.sy];
                if (
                  !isSeaKind(adjCell.kind) &&
                  adjCell.kind !== Island.lands.Mountain &&
                  adjCell.kind !== Island.lands.Hugecity
                ) {
                  tLand[adj.sx][adj.sy] = {
                    kind: Island.lands.Waste,
                    value: 0,
                  };
                }
              }
            }
          } else {
            // 怪獣生きてる
            logMissileResult({
              v: 1,
              kind: "missile.monsterDamage",
              target: tIsland.name,
              point,
              targetPoint,
              comId: kind,
              monsterKind: mSpec.kind,
            });
            // HPが1減る
            tLand[tx][ty].value--;
            // 反撃能力 (special === 8): 50%で発射基地を反撃破壊
            if (isQhakoRuleset() && special === 8 && ctx.random(2) === 0) {
              island.lands[bx][by] = { kind: Island.lands.Waste, value: 0 };
            }
            continue;
          }
        } else if (isQhakoRuleset() && tL === Island.lands.KInora) {
          // 究想いのら
          const bSpec = bigMonsterSpec(tLv);
          if (bSpec.hp <= 1) {
            addBaseExp(island, bx, by, 100);
            const isBfTarget =
              Boolean(tIsland.isBattleField) || tIsland.id > 90;
            const kReceiver = isBfTarget ? island : tIsland;
            kReceiver.money = Math.min(
              settings.maxMoney,
              kReceiver.money + 10000,
            );
            ctx.addPrizeMoney?.(kReceiver.id, 10000);
            const parsed = parsePrize(island.prize);
            parsed.flags |= 2048;
            clearKInoraMultiHex(tIsland); // bit11: 究想いのら賞
            island.prize = formatPrize(parsed);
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
          } else {
            tLand[tx][ty].value = encodeBigMonsterValue(
              bSpec.limit,
              bSpec.hp - 1,
              bSpec.landKind,
              bSpec.pos,
            );
            continue;
          }
        } else if (isQhakoRuleset() && tL >= 101 && tL <= 116) {
          // qhako: 艦船への命中・HP減算・撃沈処理
          const sSpec = shipSpec(tLv);
          const nextHp = sSpec.hp - 1;
          if (nextHp <= 0) {
            const cell = tLand[tx][ty];
            tLand[tx][ty] = {
              kind: cell.kind2 ?? Island.lands.Sea,
              value: cell.value2 ?? 0,
            };
            ctx.addShipSink?.(id, 1);
          } else {
            tLand[tx][ty].value = encodeShipValue(
              sSpec.order,
              nextHp,
              sSpec.ownerId,
            );
          }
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
          continue;
        } else {
          // 通常地形
          if (
            isQhakoRuleset() &&
            tL === Island.lands.Town &&
            tLv > 20 &&
            countAround(tLand, tx, ty, Island.lands.Hospital, 19) > 0
          ) {
            // 病院が周囲2hexにあれば町の壊滅を人口半減に軽減
            tLand[tx][ty].value = Math.max(10, Math.floor(tLv / 2));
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
            continue;
          }
          if (
            isQhakoRuleset() &&
            tL === Island.lands.Bank &&
            id !== target &&
            tIsland.money > 0
          ) {
            // 銀行破壊時: 預金半額略奪（上限5000）
            const plunder = Math.min(
              tIsland.money,
              Math.floor(tIsland.money / 2),
              5000,
            );
            tIsland.money -= plunder;
            island.money = Math.min(settings.maxMoney, island.money + plunder);
          }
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

        // 経験値
        if (tL === Island.lands.Town) {
          if (
            island.lands[bx][by].kind === Island.lands.Base ||
            island.lands[bx][by].kind === Island.lands.Sbase
          ) {
            addBaseExp(island, bx, by, Math.floor(tLv / 20));
            boat += tLv; // 通常ミサイルなので難民にプラス
          }
        }

        // 荒地になる
        tLand[tx][ty] = { kind: Island.lands.Waste, value: 1 }; // 着弾点
        // でも油田だったら海
        if (tL === Island.lands.Oil) {
          tLand[tx][ty] = { kind: Island.lands.Sea, value: 0 };
        }
      }
    }
    // カウント増やしとく
    count++;
  }

  // qhako: 地下ミサイル基地(kind=7)からの追加発射（1基につき1発）
  if (isQhakoRuleset() && arg > 0 && island.underground.length > 0) {
    const effectiveCost = Math.max(
      1,
      Math.floor(cost * getWeaponCostMultiplier()),
    );
    for (const slot of island.underground) {
      for (const row of slot.grid) {
        for (const ugCell of row) {
          if (ugCell.kind !== 7 || arg <= 0 || island.money < effectiveCost) {
            continue;
          }
          flag = 1;
          arg--;
          island.money -= effectiveCost;
          const r = ctx.random(err);
          const { sx: tx, sy: ty } = stepHex(x, y, r);
          if (!inBounds(tx, ty)) continue;
          const tCell = tLand[tx][ty];
          if (
            tCell.kind !== Island.lands.Hugecity &&
            !isSeaKind(tCell.kind) &&
            tCell.kind !== Island.lands.Mountain &&
            countAround(tLand, tx, ty, Island.lands.Defence, 19) === 0 &&
            countAround(tLand, tx, ty, Island.lands.AegisShip, 19) === 0
          ) {
            tLand[tx][ty] = { kind: Island.lands.Waste, value: 1 };
            logMissileResult({
              v: 1,
              kind: "missile.hit",
              target: tIsland.name,
              point,
              targetPoint: [tx, ty],
              comId: kind,
              landKind: tCell.kind,
              landValue: tCell.value,
            });
          }
        }
      }
    }
  }

  if (flag === 0) {
    // 基地が一つも無かった場合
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

  // 難民判定
  boat = Math.floor(boat / 2);
  if (boat > 0 && id !== target && kind !== Commands.missileST.id) {
    // 難民漂着
    let achive = 0; // 到達難民
    for (let i = 0; i < totalPoints && boat > 0; i++) {
      bx = rpx[i];
      by = rpy[i];
      if (island.lands[bx][by].kind === Island.lands.Town) {
        // 町の場合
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
        // 平地の場合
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
      // 少しでも到着した場合、ログを吐く
      ctx.logEvent(
        {
          v: 1,
          kind: "missile.refugees",
          island: name,
          amount: achive,
        },
        id,
      );

      // 難民の数が一定数以上なら、平和賞の可能性あり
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

  if (isQhakoRuleset()) {
    ctx.islandMemo[id].afMissile = 2;
    return 0;
  }
  return 1;
}
