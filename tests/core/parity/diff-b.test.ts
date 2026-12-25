import { afterEach, describe, expect, it } from "vitest";
import coms from "../../../src/core/coms";
import Hakojima from "../../../src/core/Hakojima";
import type * as Island from "../../../src/core/Island";
import settings, {
  applyRuleset,
  resetSettingsToDefaults,
} from "../../../src/core/settings";
import { turnMain } from "../../../src/core/turn/engine";
import { mustCreateIsland, mustGetIsland } from "../../helpers/core";

const Commands = coms.coms;

afterEach(() => {
  resetSettingsToDefaults();
});

// 災害・天候などの確率イベントが起きにくい乱数
const highRandom = (n: number) => Math.max(0, n - 1);

function makeCommand(kind: number, arg: number, target = 0): Island.Command {
  return { kind, target, x: 0, y: 0, arg };
}

async function setup(): Promise<{ hako: Hakojima; isl: Island.Island }> {
  applyRuleset("qhako");
  const hako = new Hakojima();
  hako.islandTurn = 10;
  const isl = mustGetIsland(hako, await mustCreateIsland(hako, "CapIsle"));
  return { hako, isl };
}

async function runTurn(
  prepare: (isl: Island.Island) => void,
  commands: Island.Command[],
): Promise<{ hako: Hakojima; isl: Island.Island }> {
  const { hako, isl } = await setup();
  prepare(isl);
  isl.commands = commands;
  turnMain(hako, { random: highRandom });
  return { hako, isl };
}

describe("[C3] 上限の切り詰めはターン末に1回だけ (Perl hako-turn.cgi:6914-6941)", () => {
  it("売却で上限を超えた資金を同じターンの支出に使える", async () => {
    const { isl } = await runTurn(
      (i) => {
        i.money = 90000;
        i.weapon = 9000;
        i.oil = 0;
      },
      [
        makeCommand(Commands.sellWeapon.id, 5000), // 90000 + 30000 = 120000
        makeCommand(Commands.buyOil.id, 8000), // -40000
      ],
    );
    // 途中で切ると 99999 - 40000 = 59999 前後になる
    expect(isl.money).toBeGreaterThan(79000);
    expect(isl.money).toBeLessThan(81000);
  });

  it("ターン末に資金は上限で切られる", async () => {
    const { isl } = await runTurn(
      (i) => {
        i.money = 90000;
        i.weapon = 9000;
      },
      [makeCommand(Commands.sellWeapon.id, 5000)],
    );
    expect(isl.money).toBe(settings.maxMoney);
  });

  it("購入で上限を超えた資源はターン末に1回だけ換金される", async () => {
    const prepare = (i: Island.Island) => {
      i.money = 50000;
      i.weapon = 9999;
    };
    const { isl } = await runTurn(prepare, [
      makeCommand(Commands.buyWeapon.id, 1000), // -24000
    ]);
    expect(isl.weapon).toBe(settings.maxWeapon);
    // 超過 1000 × 6 = 6000 が戻る: 50000 - 24000 + 6000 = 32000
    expect(isl.money).toBeGreaterThan(31000);
    expect(isl.money).toBeLessThan(33000);
  });

  it("サバイバルの部門賞の賞金は上限を超えたまま次のターンへ持ち越す", async () => {
    const { hako, isl } = await setup();
    settings.gameMode = "survival";
    hako.islandTurn = settings.turnPrizeVarious - 1;
    isl.money = settings.maxMoney;
    isl.weapon = settings.maxWeapon + 1000; // 維持費を差し引いてもターン末に上限へ達する
    turnMain(hako, { random: highRandom });
    const over = isl.money - settings.maxMoney;
    expect(over).toBeGreaterThan(0);
    expect(over % 2000).toBe(0);

    // 賞のない次のターンの終わりには上限へ戻る
    isl.weapon = settings.maxWeapon + 1000;
    turnMain(hako, { random: highRandom });
    expect(isl.money).toBe(settings.maxMoney);
  });
});
