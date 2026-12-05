import coms from "./coms";
import type Hakojima from "./Hakojima";
import { estimateIsland, makeNewLand } from "./hex";
import * as Island from "./Island";
import * as lib from "./lib";
import { authIsland, getIsland, pushHistory } from "./queries";
import settings from "./settings";

export interface NewIslandArg {
  name: string;
  password: string;
  password2: string;
}

export interface ChangeIslandArg {
  id: number;
  name: string;
  oldPassword: string;
  password: string;
  password2: string;
}

export interface PostBbsArg {
  mode: "tourist" | "owner";
  name: string;
  message: string;
  password?: string;
}

export interface DeleteBbsArg {
  index: number;
  password: string;
}

const FORBIDDEN_NAME_REGEX = /[,?()<>$]|^無人$/;

function defaultRandom(i: number): number {
  return Math.floor(Math.random() * i);
}

export async function createNewIsland(
  hako: Hakojima,
  arg: NewIslandArg,
  random: (i: number) => number = defaultRandom,
): Promise<number | string> {
  if (hako.islands.length >= settings.maxIsland) {
    return "申し訳ありません、島が一杯で登録できません！！";
  }
  if (arg.name === "" || arg.name === undefined) {
    return "島につける名前が必要です。";
  }
  if (FORBIDDEN_NAME_REGEX.test(arg.name)) {
    return "',?()<>$'とか入ってたり、「無人島」とかいった変な名前はやめましょうよ〜";
  }
  for (const i of hako.islands) {
    if (i.name === arg.name) {
      return "その島ならすでに発見されています。";
    }
  }
  if (arg.password === "" || arg.password === undefined) {
    return "パスワードが必要です。";
  }
  if (arg.password !== arg.password2) {
    return "パスワードが違います。";
  }

  const encodedPassword = await lib.encodepass(arg.password);
  if (hako.islands.length >= settings.maxIsland) {
    return "申し訳ありません、島が一杯で登録できません！！";
  }
  for (const i of hako.islands) {
    if (i.name === arg.name) {
      return "その島ならすでに発見されています。";
    }
  }

  const island = new Island.Island();
  island.lands = makeNewLand(random);
  island.name = arg.name;
  island.id = hako.nextId++;
  island.score = 0;
  island.prize = "0,0,";
  island.absent = settings.giveupTurn - 3;
  island.comment = "(未登録)";
  island.password = encodedPassword;
  island.money = settings.initialMoney;
  island.food = settings.initialFood;
  island.bbs = Array.from({ length: settings.lbbsMax }, () => "0>>");
  for (let i = 0; i < settings.commandMax; i++) {
    island.commands[i] = {
      kind: coms.coms.donothing.id,
      target: 0,
      x: 0,
      y: 0,
      arg: 0,
    };
  }

  hako.islands.push(island);
  estimateIsland(island);
  pushHistory(hako, `<span class="name">${arg.name}島</span>が発見される。`);
  return island.id;
}

export async function updateIslandComment(
  hako: Hakojima,
  id: number,
  password: string,
  comment: string,
): Promise<{ ok: true } | { err: string }> {
  const island = getIsland(hako, id);
  if (!island) {
    return { err: "島が見つかりません。" };
  }
  try {
    await authIsland(hako, id, password);
  } catch {
    return { err: "パスワードが違います。" };
  }
  island.comment = comment.slice(0, 80);
  return { ok: true };
}

export async function changeIslandInfo(
  hako: Hakojima,
  arg: ChangeIslandArg,
): Promise<{ ok: true } | { err: string }> {
  const island = getIsland(hako, arg.id);
  if (!island) {
    return { err: "島が見つかりません。" };
  }

  const isSpecial = arg.oldPassword === settings.specialPassword;
  if (isSpecial) {
    island.money = 9999;
    island.food = 9999;
  } else {
    try {
      await authIsland(hako, arg.id, arg.oldPassword);
    } catch {
      return { err: "パスワードが違います。" };
    }
  }

  if (arg.password !== arg.password2) {
    return { err: "パスワードが違います。" };
  }

  let changed = false;
  if (arg.name !== "") {
    if (FORBIDDEN_NAME_REGEX.test(arg.name)) {
      return {
        err: "',?()<>$'とか入ってたり、「無人島」とかいった変な名前はやめましょうよ〜",
      };
    }
    if (hako.islands.some((item) => item.name === arg.name)) {
      return { err: "その島ならすでに発見されています。" };
    }
    if (island.money < settings.costChangeName) {
      return { err: "資金不足のため変更できません" };
    }
    if (!isSpecial) {
      island.money -= settings.costChangeName;
    }
    pushHistory(
      hako,
      `<span class="name">${island.name}島</span>、名称を<span class="name">${arg.name}島</span>に変更する。`,
    );
    island.name = arg.name;
    changed = true;
  }

  if (arg.password !== "") {
    island.password = await lib.encodepass(arg.password);
    changed = true;
  }

  if (!changed && !isSpecial) {
    return { err: "名前、パスワードともに空欄です" };
  }

  return { ok: true };
}

export async function postIslandBbs(
  hako: Hakojima,
  id: number,
  arg: PostBbsArg,
): Promise<{ ok: true; bbs: string[] } | { err: string }> {
  const island = getIsland(hako, id);
  if (!island) {
    return { err: "島が見つかりません。" };
  }
  if (!arg.name.trim() || !arg.message.trim()) {
    return { err: "名前または内容の欄が空欄です。" };
  }
  if (arg.mode === "owner") {
    try {
      await authIsland(hako, id, arg.password ?? "");
    } catch {
      return { err: "パスワードが違います。" };
    }
  }

  const prefix = arg.mode === "owner" ? "1" : "0";
  const safeName = arg.name.replace(/>/g, "＞");
  island.bbs.unshift(
    `${prefix}>${hako.islandTurn}：${safeName}>${arg.message}`,
  );
  while (island.bbs.length < settings.lbbsMax) {
    island.bbs.push("0>>");
  }
  island.bbs = island.bbs.slice(0, settings.lbbsMax);
  return { ok: true, bbs: island.bbs };
}

export async function deleteIslandBbs(
  hako: Hakojima,
  id: number,
  arg: DeleteBbsArg,
): Promise<{ ok: true; bbs: string[] } | { err: string }> {
  const island = getIsland(hako, id);
  if (!island) {
    return { err: "島が見つかりません。" };
  }
  try {
    await authIsland(hako, id, arg.password);
  } catch {
    return { err: "パスワードが違います。" };
  }

  if (arg.index >= 0 && arg.index < island.bbs.length) {
    island.bbs.splice(arg.index, 1);
  }
  while (island.bbs.length < settings.lbbsMax) {
    island.bbs.push("0>>");
  }
  island.bbs = island.bbs.slice(0, settings.lbbsMax);
  return { ok: true, bbs: island.bbs };
}
