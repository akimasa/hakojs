import coms from "./coms";
import * as Island from "./Island";
import Log, { type HistoryData, type LogData } from "./Log";
import { expToLevel as computeExpToLevel } from "./lands";
import * as lib from "./lib";
import { formatPrize, parsePrize } from "./prize";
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

interface IslandMemo {
  bigmissile: number;
  propaganda: number;
  dead: number;
  oldPop: number;
  prepare2: number;
  monstersend: number;
}

const FORBIDDEN_NAME_REGEX = /[,?()<>$]|^無人$/;

function alignedTimestamp(now = Date.now()): number {
  const unitMs = settings.unitTime * 1000;
  return now - (now % unitMs);
}

export default class Hakojima {
  public nextId: number;
  public islandLastTime: number;
  public islandTurn: number;
  public islands: Island.Island[];
  public logData: Log;
  public history: HistoryData[];
  private islandMemo: Record<number, IslandMemo>;
  private ax = [0, 1, 1, 1, 0, -1, 0, 1, 2, 2, 2, 1, 0, -1, -1, -2, -1, -1, 0];
  private ay = [0, -1, 0, 1, 1, 0, -1, -2, -1, 0, 1, 2, 2, 2, 1, 0, -1, -2, -2];

  constructor() {
    this.nextId = 1;
    this.islandLastTime = alignedTimestamp();
    this.islandTurn = 1;
    this.islands = [];
    this.islandMemo = {};
    this.logData = new Log();
    this.history = [];
  }

  public reset(): void {
    this.nextId = 1;
    this.islandLastTime = alignedTimestamp();
    this.islandTurn = 1;
    this.islands = [];
    this.islandMemo = {};
    this.logData = new Log();
    this.history = [];
  }

  public load(jsonstr: string): void {
    const json = JSON.parse(jsonstr) as {
      nextId?: number;
      islandLastTime?: number;
      islandTurn?: number;
      islands?: Island.Island[];
      logData?: Array<Omit<LogData, "targetId"> & { targetId?: number }>;
      history?: HistoryData[];
    };

    this.islandLastTime =
      typeof json.islandLastTime === "number"
        ? json.islandLastTime
        : alignedTimestamp();
    this.islandTurn = typeof json.islandTurn === "number" ? json.islandTurn : 1;

    const loadedIslands = Array.isArray(json.islands) ? json.islands : [];
    let maxId = 0;
    this.islands = loadedIslands.map((raw) => {
      if (raw.id > maxId) {
        maxId = raw.id;
      }
      return {
        ...raw,
        prize: raw.prize && raw.prize.length > 0 ? raw.prize : "0,0,",
        score: raw.score ?? 0,
        comment: raw.comment ?? "",
        bbs: Array.isArray(raw.bbs) ? raw.bbs : [],
        commands: Array.isArray(raw.commands) ? raw.commands : [],
      };
    });

    this.nextId = Math.max(json.nextId ?? 1, maxId + 1);
    this.islandMemo = {};
    this.logData = new Log();
    if (Array.isArray(json.logData)) {
      this.logData.logData = json.logData.map((entry) => ({
        log: entry.log,
        turn: entry.turn,
        id: entry.id,
        targetId: entry.targetId ?? 0,
        secret: Boolean(entry.secret),
      }));
    }
    this.history = Array.isArray(json.history) ? json.history : [];
  }

  public serializeSnapshot(): string {
    return JSON.stringify(this.getData());
  }

  public getJSON(): string | undefined {
    if (!settings.debug) {
      return undefined;
    }
    return this.serializeSnapshot();
  }

  public checkAndAdvanceTurn(now = Date.now()): boolean {
    if (now - this.islandLastTime >= settings.unitTime * 1000) {
      this.turnMain();
      return true;
    }
    return false;
  }

  public formatPublicMoney(money: number): string | null {
    if (settings.hideMoneyMode === 0) {
      return null;
    }
    if (settings.hideMoneyMode === 1) {
      return `${money}${settings.unitMoney}`;
    }
    if (money < 500) {
      return `推定500${settings.unitMoney}未満`;
    }
    const rounded = Math.trunc((money + 500) / 1000);
    return `推定${rounded}000${settings.unitMoney}`;
  }

  public getIslandRank(id: number): number {
    const idx = this.islands.findIndex((ele) => ele.id === id);
    return idx >= 0 ? idx + 1 : 0;
  }

  public getSummary() {
    return {
      nextId: this.nextId,
      islandLastTime: this.islandLastTime,
      islandTurn: this.islandTurn,
      islands: this.getIslandsCamouflagedSummary(),
      settings: {
        unitArea: settings.unitArea,
        unitFood: settings.unitFood,
        unitMoney: settings.unitMoney,
        unitPop: settings.unitPop,
        unitTime: settings.unitTime,
        unitTree: settings.unitTree,
        costChangeName: settings.costChangeName,
        baseLevelUp: settings.baseLevelUp,
        sBaseLevelUp: settings.sBaseLevelUp,
        maxIsland: settings.maxIsland,
        hideMoneyMode: settings.hideMoneyMode,
        useLbbs: settings.useLbbs,
        lbbsMax: settings.lbbsMax,
        monsterImage: settings.monsterImage,
        monsterImage2: settings.monsterImage2,
        monsterName: settings.monsterName,
        monsterSpecial: settings.monsterSpecial,
        monumentImage: settings.monumentImage,
        monumentName: settings.monumentName,
        prize: settings.prize,
        islandSize: settings.islandSize,
        commandMax: settings.commandMax,
        debug: settings.debug,
      },
    };
  }

  public debugButton(): boolean {
    if (settings.debug) {
      this.turnMain();
      return true;
    }
    return false;
  }

  public getIsland(id: number): Island.Island | undefined {
    return this.islands.find((ele) => ele.id === id);
  }

  public getCamouflagedIsland(
    id: number,
  ): Island.CamouflagedIsland | undefined {
    const idx = this.islands.findIndex((ele) => ele.id === id);
    if (idx < 0) {
      return undefined;
    }
    const island = this.islands[idx];
    return {
      rank: idx + 1,
      name: island.name,
      id: island.id,
      prize: island.prize,
      absent: island.absent,
      comment: island.comment,
      money: this.formatPublicMoney(island.money),
      pop: island.pop,
      food: island.food,
      area: island.area,
      farm: island.farm,
      factory: island.factory,
      mountain: island.mountain,
      score: island.score,
      lands: this.camouflageLands(island.lands),
      bbs: island.bbs,
    };
  }

  public getIslandNames(): Array<{ id: number; name: string }> {
    return this.islands.map((island) => ({ id: island.id, name: island.name }));
  }

  public authIsland(id: number, input: string): Promise<void> {
    const island = this.getIsland(id);
    if (island === undefined) {
      return Promise.reject(new Error("Island not found"));
    }
    return lib.checkPassword(island.password, input);
  }

  public async newIslandMain(arg: NewIslandArg): Promise<number | string> {
    if (this.islands.length >= settings.maxIsland) {
      return "申し訳ありません、島が一杯で登録できません！！";
    }
    if (arg.name === "" || arg.name === undefined) {
      return "島につける名前が必要です。";
    }
    if (FORBIDDEN_NAME_REGEX.test(arg.name)) {
      return "',?()<>$'とか入ってたり、「無人島」とかいった変な名前はやめましょうよ〜";
    }
    for (const i of this.islands) {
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
    if (this.islands.length >= settings.maxIsland) {
      return "申し訳ありません、島が一杯で登録できません！！";
    }
    for (const i of this.islands) {
      if (i.name === arg.name) {
        return "その島ならすでに発見されています。";
      }
    }

    const island = new Island.Island();
    island.lands = this.makeNewLand();
    island.name = arg.name;
    island.id = this.nextId;
    this.nextId++;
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

    this.islands.push(island);
    this.estimateIsland(island);
    this.pushHistory(`<span class="name">${arg.name}島</span>が発見される。`);
    return island.id;
  }

  public async updateComment(
    id: number,
    password: string,
    comment: string,
  ): Promise<{ ok: true } | { err: string }> {
    const island = this.getIsland(id);
    if (!island) {
      return { err: "島が見つかりません。" };
    }
    try {
      await this.authIsland(id, password);
    } catch {
      return { err: "パスワードが違います。" };
    }
    island.comment = comment.slice(0, 80);
    return { ok: true };
  }

  public async changeIslandInfo(
    arg: ChangeIslandArg,
  ): Promise<{ ok: true } | { err: string }> {
    const island = this.getIsland(arg.id);
    if (!island) {
      return { err: "島が見つかりません。" };
    }

    const isSpecial = arg.oldPassword === settings.specialPassword;
    if (isSpecial) {
      island.money = 9999;
      island.food = 9999;
    } else {
      try {
        await this.authIsland(arg.id, arg.oldPassword);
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
      if (this.islands.some((item) => item.name === arg.name)) {
        return { err: "その島ならすでに発見されています。" };
      }
      if (island.money < settings.costChangeName) {
        return { err: "資金不足のため変更できません" };
      }
      if (!isSpecial) {
        island.money -= settings.costChangeName;
      }
      this.pushHistory(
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

  public async postBbs(
    id: number,
    arg: PostBbsArg,
  ): Promise<{ ok: true; bbs: string[] } | { err: string }> {
    const island = this.getIsland(id);
    if (!island) {
      return { err: "島が見つかりません。" };
    }
    if (!arg.name.trim() || !arg.message.trim()) {
      return { err: "名前または内容の欄が空欄です。" };
    }
    if (arg.mode === "owner") {
      try {
        await this.authIsland(id, arg.password ?? "");
      } catch {
        return { err: "パスワードが違います。" };
      }
    }

    const prefix = arg.mode === "owner" ? "1" : "0";
    const safeName = arg.name.replace(/>/g, "＞");
    island.bbs.unshift(
      `${prefix}>${this.islandTurn}：${safeName}>${arg.message}`,
    );
    while (island.bbs.length < settings.lbbsMax) {
      island.bbs.push("0>>");
    }
    island.bbs = island.bbs.slice(0, settings.lbbsMax);
    return { ok: true, bbs: island.bbs };
  }

  public async deleteBbs(
    id: number,
    arg: DeleteBbsArg,
  ): Promise<{ ok: true; bbs: string[] } | { err: string }> {
    const island = this.getIsland(id);
    if (!island) {
      return { err: "島が見つかりません。" };
    }
    try {
      await this.authIsland(id, arg.password);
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

  public pushHistory(log: string): void {
    this.history.push({ turn: this.islandTurn, log });
    if (this.history.length > settings.historyMax) {
      this.history = this.history.slice(
        this.history.length - settings.historyMax,
      );
    }
  }

  public turnMain(): void {
    // 最終更新時間を更新
    this.islandLastTime += settings.unitTime * 1000;

    // ターン番号
    this.islandTurn++;

    this.logData.beginTurn();

    // 順番決め
    const order = this.randomArray(this.islands.length);
    const { rpx, rpy } = this.randomPointArray();

    // islandMemoをリセットして初期化
    this.islandMemo = {};
    for (const island of this.islands) {
      this.islandMemo[island.id] = {
        bigmissile: 0,
        propaganda: 0,
        oldPop: 0,
        dead: 0,
        prepare2: 0,
        monstersend: 0,
      };
    }

    // 収入、消費フェイズ
    for (let i = 0; i < this.islands.length; i++) {
      const island = this.islands[order[i]];
      this.estimateIsland(island);
      this.income(island);
      this.islandMemo[island.id].oldPop = island.pop;
    }

    // コマンド処理
    for (let i = 0; i < this.islands.length; i++) {
      const island = this.islands[order[i]];
      while (this.doCommand(island, rpx, rpy) === 0) {
        // コマンドがターンを消費しない間は続けて実行する
      }
    }

    // 成長および単ヘックス災害
    for (let i = 0; i < this.islands.length; i++) {
      this.doEachHex(this.islands[order[i]], rpx, rpy);
    }

    // 島全体処理および死滅判定
    for (let i = 0; i < this.islands.length; i++) {
      const island = this.islands[order[i]];
      this.doIslandProcess(island, rpx, rpy);

      const memo = this.islandMemo[island.id];
      if (memo.dead === 1) {
        island.pop = 0;
      } else if (island.pop === 0) {
        memo.dead = 1;
        this.publicLog(
          `<span class="name">${island.name}島</span>から人がいなくなり、<b>無人島</b>になりました。`,
          island.id,
        );
        this.pushHistory(
          `<span class="name">${island.name}島</span>、人がいなくなり<b>無人島</b>となる。`,
        );
      }
    }

    // 人口順に安定ソートし、消滅した島を除外
    this.islandSort();
    this.islands = this.islands.filter(
      (island) => this.islandMemo[island.id]?.dead !== 1,
    );

    // ターン杯処理
    if (
      this.islands.length > 0 &&
      this.islandTurn % settings.turnPrizeUnit === 0
    ) {
      const topIsland = this.islands[0];
      this.logPrize(
        topIsland.id,
        topIsland.name,
        `${this.islandTurn}${settings.prize[0]}`,
      );
      const parsed = parsePrize(topIsland.prize);
      parsed.turns.push(this.islandTurn);
      topIsland.prize = formatPrize(parsed);
    }

    this.logData.flushTurn();
    this.logData.pruneOlderThan(this.islandTurn - settings.logMax + 1);
  }

  private camouflageLands(rawLands: Island.Land[][]): Island.Land[][] {
    const camouflagedLands: Island.Land[][] = [[]];
    for (let x = 0; x < settings.islandSize; x++) {
      camouflagedLands[x] = [];
      for (let y = 0; y < settings.islandSize; y++) {
        camouflagedLands[x][y] = {
          kind: rawLands[x][y].kind,
          value: rawLands[x][y].value,
        };
        if (
          camouflagedLands[x][y].kind === Island.lands.Base ||
          camouflagedLands[x][y].kind === Island.lands.Sbase
        ) {
          camouflagedLands[x][y].value = 0;
        }
        if (camouflagedLands[x][y].kind === Island.lands.Base) {
          camouflagedLands[x][y].kind = Island.lands.Forest;
        }
        if (camouflagedLands[x][y].kind === Island.lands.Forest) {
          camouflagedLands[x][y].value = 0;
        }
        if (camouflagedLands[x][y].kind === Island.lands.Sbase) {
          camouflagedLands[x][y].kind = Island.lands.Sea;
        }
        if (camouflagedLands[x][y].kind === Island.lands.Haribote) {
          camouflagedLands[x][y].kind = Island.lands.Defence;
          camouflagedLands[x][y].value = 0;
        }
      }
    }
    return camouflagedLands;
  }

  private getIslandsCamouflagedSummary(): Island.IslandSummary[] {
    return this.islands.map((island, idx) => ({
      rank: idx + 1,
      name: island.name,
      id: island.id,
      prize: island.prize,
      absent: island.absent,
      comment: island.comment,
      money: this.formatPublicMoney(island.money),
      food: island.food,
      pop: island.pop,
      area: island.area,
      farm: island.farm,
      factory: island.factory,
      mountain: island.mountain,
    }));
  }

  private getData() {
    return {
      nextId: this.nextId,
      islandLastTime: this.islandLastTime,
      islandTurn: this.islandTurn,
      islands: this.islands,
      logData: this.logData.getLog(),
      history: this.history,
    };
  }

  private makeNewLand(): Island.Land[][] {
    const land: Island.Land[][] = [];

    for (let x = 0; x < settings.islandSize; x++) {
      land[x] = [];
      for (let y = 0; y < settings.islandSize; y++) {
        land[x][y] = { kind: Island.lands.Sea, value: 0 };
      }
    }
    const center = settings.islandSize / 2 - 1;
    for (let y = center - 1; y < center + 3; y++) {
      for (let x = center - 1; x < center + 3; x++) {
        land[x][y].kind = Island.lands.Waste;
      }
    }

    // 8*8範囲内に陸地を増殖
    for (let i = 0; i < 120; i++) {
      const x = this.random(8) + center - 3;
      const y = this.random(8) + center - 3;

      if (this.countAround(land, x, y, Island.lands.Sea, 7) !== 7) {
        if (land[x][y].kind === Island.lands.Waste) {
          land[x][y].kind = Island.lands.Plains;
          land[x][y].value = 0;
        } else if (land[x][y].value === 1) {
          land[x][y].kind = Island.lands.Waste;
          land[x][y].value = 0;
        } else {
          land[x][y].value = 1;
        }
      }
    }

    // 森を作る
    let count = 0;
    while (count < 4) {
      const x = this.random(4) + center - 1;
      const y = this.random(4) + center - 1;
      if (land[x][y].kind !== Island.lands.Forest) {
        land[x][y].kind = Island.lands.Forest;
        land[x][y].value = 5;
        count++;
      }
    }

    // 町を作る
    count = 0;
    while (count < 2) {
      const x = this.random(4) + center - 1;
      const y = this.random(4) + center - 1;
      if (
        land[x][y].kind !== Island.lands.Town &&
        land[x][y].kind !== Island.lands.Forest
      ) {
        land[x][y].kind = Island.lands.Town;
        land[x][y].value = 5;
        count++;
      }
    }

    // 山を作る
    count = 0;
    while (count < 1) {
      const x = this.random(4) + center - 1;
      const y = this.random(4) + center - 1;
      if (
        land[x][y].kind !== Island.lands.Town &&
        land[x][y].kind !== Island.lands.Forest
      ) {
        land[x][y].kind = Island.lands.Mountain;
        land[x][y].value = 0;
        count++;
      }
    }

    // 基地を作る（1個）
    count = 0;
    while (count < 1) {
      const x = this.random(4) + center - 1;
      const y = this.random(4) + center - 1;
      if (
        land[x][y].kind !== Island.lands.Town &&
        land[x][y].kind !== Island.lands.Forest &&
        land[x][y].kind !== Island.lands.Mountain
      ) {
        land[x][y].kind = Island.lands.Base;
        land[x][y].value = 0;
        count++;
      }
    }
    return land;
  }

  private stepHex(
    x: number,
    y: number,
    dirIndex: number,
  ): { sx: number; sy: number } {
    let sx = x + this.ax[dirIndex];
    const sy = y + this.ay[dirIndex];
    if (sy % 2 === 0 && y % 2 === 1) {
      sx--;
    }
    return { sx, sy };
  }

  private inBounds(x: number, y: number): boolean {
    return (
      x >= 0 && x < settings.islandSize && y >= 0 && y < settings.islandSize
    );
  }

  private countAround(
    land: Island.Land[][],
    x: number,
    y: number,
    kind: number,
    range: number,
  ): number {
    let count = 0;
    for (let i = 0; i < range; i++) {
      const { sx, sy } = this.stepHex(x, y, i);
      if (!this.inBounds(sx, sy)) {
        if (kind === Island.lands.Sea) {
          count++;
        }
      } else if (land[sx][sy].kind === kind) {
        count++;
      }
    }
    return count;
  }

  private random(i: number): number {
    return Math.floor(Math.random() * i);
  }

  private publicLog(log: string, id: number, targetId = 0): void {
    this.logData.pushPublic(log, this.islandTurn, id, targetId);
  }

  private lateLog(log: string, id: number, targetId = 0): void {
    this.logData.pushLate(log, this.islandTurn, id, targetId);
  }

  private privateLog(log: string, id: number, targetId = 0): void {
    this.logData.pushSecret(log, this.islandTurn, id, targetId);
  }

  private logPrize(id: number, name: string, prizeName: string): void {
    this.publicLog(
      `<span class="name">${name}島</span>が<b>${prizeName}</b>を受賞しました。`,
      id,
    );
    this.pushHistory(
      `<span class="name">${name}島</span>、<b>${prizeName}</b>を受賞`,
    );
  }

  private estimateIsland(island: Island.Island): void {
    let pop = 0;
    let area = 0;
    let farm = 0;
    let factory = 0;
    let mountain = 0;

    for (let y = 0; y < settings.islandSize; y++) {
      for (let x = 0; x < settings.islandSize; x++) {
        const kind = island.lands[x][y].kind;
        const value = island.lands[x][y].value;
        if (
          kind !== Island.lands.Sea &&
          kind !== Island.lands.Sbase &&
          kind !== Island.lands.Oil
        ) {
          area++;
          if (kind === Island.lands.Town) {
            pop += value;
          } else if (kind === Island.lands.Farm) {
            farm += value;
          } else if (kind === Island.lands.Factory) {
            factory += value;
          } else if (kind === Island.lands.Mountain) {
            mountain += value;
          }
        }
      }
    }
    island.pop = pop;
    island.area = area;
    island.farm = farm;
    island.factory = factory;
    island.mountain = mountain;
  }

  private islandSort(): void {
    this.islands = this.islands
      .map((island, idx) => ({ island, idx }))
      .sort((a, b) => b.island.pop - a.island.pop || a.idx - b.idx)
      .map((item) => item.island);
  }

  private randomArray(num: number): number[] {
    const arr: number[] = [];
    for (let i = 0; i < num; i++) {
      arr[i] = i;
    }
    let m = arr.length;
    while (m) {
      const i = Math.floor(Math.random() * m--);
      const t = arr[m];
      arr[m] = arr[i];
      arr[i] = t;
    }
    return arr;
  }

  private randomPointArray(): { rpx: number[]; rpy: number[] } {
    const rpx: number[] = [];
    const rpy: number[] = [];
    for (let j = 0; j < settings.islandSize; j++) {
      for (let i = 0; i < settings.islandSize; i++) {
        rpx[i + j * settings.islandSize] = i;
        rpy[i + j * settings.islandSize] = j;
      }
    }
    let m = rpx.length;
    while (m) {
      const i = Math.floor(Math.random() * m--);
      let t = rpx[m];
      rpx[m] = rpx[i];
      rpx[i] = t;

      t = rpy[m];
      rpy[m] = rpy[i];
      rpy[i] = t;
    }
    return { rpx, rpy };
  }

  private landName(land: number, lv: number): string {
    if (land === Island.lands.Sea) {
      return lv === 1 ? "浅瀬" : "海";
    }
    if (land === Island.lands.Waste) return "荒地";
    if (land === Island.lands.Plains) return "平地";
    if (land === Island.lands.Town) {
      if (lv < 30) return "村";
      if (lv < 100) return "町";
      return "都市";
    }
    if (land === Island.lands.Forest) return "森";
    if (land === Island.lands.Farm) return "農場";
    if (land === Island.lands.Factory) return "工場";
    if (land === Island.lands.Base) return "ミサイル基地";
    if (land === Island.lands.Defence) return "防衛施設";
    if (land === Island.lands.Mountain) return "山";
    if (land === Island.lands.Monster) return this.monsterSpec(lv).name;
    if (land === Island.lands.Sbase) return "海底基地";
    if (land === Island.lands.Oil) return "海底油田";
    if (land === Island.lands.Monument) {
      return settings.monumentName[lv] ?? "記念碑";
    }
    if (land === Island.lands.Haribote) return "ハリボテ";
    return "不明";
  }

  private monsterSpec(lv: number) {
    const kind = Math.floor(lv / 10);
    const name = settings.monsterName[kind];
    const hp = lv - kind * 10;
    return { kind, name, hp };
  }

  private expToLevel(land: Island.Land): number {
    return computeExpToLevel(
      land.kind,
      land.value,
      settings.baseLevelUp,
      settings.sBaseLevelUp,
    );
  }

  private income(island: Island.Island): void {
    const [pop, farm, factory, mountain] = [
      island.pop,
      island.farm * 10,
      island.factory,
      island.mountain,
    ];

    if (pop > farm) {
      island.food += farm;
      island.money += Math.min(
        Math.floor((pop - farm) / 10),
        factory + mountain,
      );
    } else {
      island.food += pop;
    }

    island.food = Math.trunc(island.food - pop * settings.eatenFood);
  }

  private doCommand(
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
    const [point, landName] = [`(${x}, ${y})`, this.landName(landKind, lv)];
    const turn = this.islandTurn;
    const memo = this.islandMemo[island.id];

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
        this.publicLog(
          `<span class="name">${name}島</span>で予定されていた` +
            `<span class="command">${comName}</span>は、資金不足のため中止されました。`,
          id,
        );
        return 0;
      }
    } else if (cost < 0) {
      if (island.food < -cost) {
        this.publicLog(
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
        this.logData.logLandFail({ id, name, comName, landName, point, turn });
        return 0;
      }
      island.lands[x][y] = { kind: Island.lands.Plains, value: 0 };
      this.logData.logLandSuc({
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
      if (this.random(1000) < settings.disMaizo) {
        const v = 100 + this.random(901);
        island.money += v;
        this.publicLog(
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
        this.logData.logLandFail({ id, name, comName, landName, point, turn });
        return 0;
      }
      const seaCount =
        this.countAround(island.lands, x, y, Island.lands.Sea, 7) +
        this.countAround(island.lands, x, y, Island.lands.Oil, 7) +
        this.countAround(island.lands, x, y, Island.lands.Sbase, 7);
      if (seaCount === 7) {
        this.publicLog(
          `<span class="name">${name}島</span>で予定されていた` +
            `<span class="command">${comName}</span>は、` +
            `予定地の<span class="point">${point}</span>の周辺に陸地がなかったため中止されました。`,
          id,
        );
        return 0;
      }
      if (landKind === Island.lands.Sea && lv === 1) {
        island.lands[x][y] = { kind: Island.lands.Waste, value: 0 };
        this.logData.logLandSuc({ id, name, comName, point, turn });
        island.area++;

        if (seaCount <= 4) {
          for (let i = 1; i < 7; i++) {
            const { sx, sy } = this.stepHex(x, y, i);
            if (
              this.inBounds(sx, sy) &&
              island.lands[sx][sy].kind === Island.lands.Sea
            ) {
              island.lands[sx][sy].value = 1;
            }
          }
        }
      } else {
        island.lands[x][y] = { kind: Island.lands.Sea, value: 1 };
        this.logData.logLandSuc({ id, name, comName, point, turn });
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
        this.logData.logLandFail({ id, name, comName, landName, point, turn });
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

        if (p > this.random(100)) {
          this.publicLog(
            `<span class="name">${name}島${point}</span>で<b>${str}</b>の予算をつぎ込んだ` +
              `<span class="command">${comName}</span>が行われ、<b>油田が掘り当てられました</b>`,
            id,
          );
          island.lands[x][y] = { kind: Island.lands.Oil, value: 0 };
        } else {
          this.publicLog(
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
      this.logData.logLandSuc({ id, name, comName, point, turn });
      island.money -= cost;
      return 1;
    }

    if (kind === Commands.selltree.id) {
      if (landKind !== Island.lands.Forest) {
        this.logData.logLandFail({ id, name, comName, landName, point, turn });
        return 0;
      }
      island.lands[x][y] = { kind: Island.lands.Plains, value: 0 };
      this.logData.logLandSuc({ id, name, comName, point, turn });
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
          (landKind === Island.lands.Monument &&
            kind === Commands.monument.id) ||
          (landKind === Island.lands.Farm && kind === Commands.farm.id) ||
          (landKind === Island.lands.Factory && kind === Commands.factory.id) ||
          (landKind === Island.lands.Defence && kind === Commands.dbase.id)
        )
      ) {
        this.logData.logLandFail({ id, name, comName, landName, point, turn });
        return 0;
      }
      if (kind === Commands.plant.id) {
        island.lands[x][y] = { kind: Island.lands.Forest, value: 1 };
        this.publicLog(
          `こころなしか、<span class="name">${name}島</span>の` +
            `<b>森</b>が増えたようです。`,
          id,
        );
        this.privateLog(
          `<span class="name">${name}島${point}</span>で` +
            `<span class="command">${comName}</span>が行われました。`,
          id,
        );
      } else if (kind === Commands.base.id) {
        island.lands[x][y] = { kind: Island.lands.Base, value: 0 };
        this.publicLog(
          `こころなしか、<span class="name">${name}島</span>の` +
            `<b>森</b>が増えたようです。`,
          id,
        );
        this.privateLog(
          `<span class="name">${name}島${point}</span>で` +
            `<span class="command">${comName}</span>が行われました。`,
          id,
        );
      } else if (kind === Commands.haribote.id) {
        island.lands[x][y] = { kind: Island.lands.Haribote, value: 0 };
        this.privateLog(
          `<span class="name">${name}島${point}</span>で` +
            `<span class="command">${comName}</span>が行われました。`,
          id,
        );
        this.logData.logLandSuc({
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
        this.logData.logLandSuc({ id, name, comName, point, turn });
      } else if (kind === Commands.factory.id) {
        if (landKind === Island.lands.Factory) {
          island.lands[x][y].value += 10;
          if (island.lands[x][y].value > 100) {
            island.lands[x][y].value = 100;
          }
        } else {
          island.lands[x][y] = { kind: Island.lands.Factory, value: 30 };
        }
        this.logData.logLandSuc({ id, name, comName, point, turn });
      } else if (kind === Commands.dbase.id) {
        if (landKind === Island.lands.Defence) {
          island.lands[x][y].value = 1;
          this.publicLog(
            `<span class="name">${name}島${point}</span>の` +
              `<b>${landName}</b>の<b>自爆装置がセット</b>されました。`,
            id,
          );
        } else {
          island.lands[x][y] = { kind: Island.lands.Defence, value: 0 };
          this.logData.logLandSuc({ id, name, comName, point, turn });
        }
      } else if (kind === Commands.monument.id) {
        if (landKind === Island.lands.Monument) {
          const tIsland = this.getIsland(target);
          if (tIsland === undefined) {
            return 0;
          }
          this.islandMemo[tIsland.id].bigmissile++;
          island.lands[x][y] = { kind: Island.lands.Waste, value: 0 };
          this.publicLog(
            `<span class="name">${name}島${point}</span>の` +
              `<b>${landName}</b>が<b>轟音とともに飛び立ちました</b>。`,
            id,
          );
        } else {
          island.lands[x][y].kind = Island.lands.Monument;
          if (arg >= settings.monumentName.length) {
            arg = 0;
          }
          island.lands[x][y].value = arg;
          this.logData.logLandSuc({ id, name, comName, point, turn });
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
        this.logData.logLandFail({ id, name, comName, landName, point, turn });
        return 0;
      }
      island.lands[x][y].value += 5;
      if (island.lands[x][y].value > 200) {
        island.lands[x][y].value = 200;
      }
      this.logData.logLandSuc({ id, name, comName, point, turn });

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
        this.logData.logLandFail({ id, name, comName, landName, point, turn });
        return 0;
      }
      island.lands[x][y] = { kind: Island.lands.Sbase, value: 0 };
      this.logData.logLandSuc({ id, name, comName, point: "(?, ?)", turn });
      island.money -= cost;
      return 1;
    }

    if (
      kind === Commands.missileNM.id ||
      kind === Commands.missilePP.id ||
      kind === Commands.missileST.id ||
      kind === Commands.missileLD.id
    ) {
      return this.executeMissileCommand(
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
      const tIsland = this.getIsland(target);
      if (tIsland === undefined) {
        this.publicLog(
          `<span class="name">${name}島</span>で予定されていた` +
            `<span class="command">${comName}</span>は、目標の島に人が見当たらないため中止されました。`,
          id,
        );
        return 0;
      }

      this.publicLog(
        `<span class="name">${name}島</span>が<b>人造怪獣</b>を建造。` +
          `<span class="name">${tIsland.name}島</span>へ送りこみました。`,
        id,
        target,
      );
      this.islandMemo[tIsland.id].monstersend++;
      island.money -= cost;
      return 1;
    }

    if (kind === Commands.sell.id) {
      if (arg === 0) {
        arg = 1;
      }
      const value = Math.min(arg * -cost, island.food);
      this.publicLog(
        `<span class="name">${name}島</span>が` +
          `<b>${value + settings.unitFood}</b>の<span class="command">${comName}</span>を行いました。`,
        id,
      );
      island.food -= value;
      island.money += Math.trunc(value / 10);
      return 0;
    }

    if (kind === Commands.food.id || kind === Commands.money.id) {
      const tIsland = this.getIsland(target);
      if (tIsland === undefined) {
        this.publicLog(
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

      this.publicLog(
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
      this.publicLog(
        `<span class="name">${name}島</span>で<span class="command">${comName}</span>が行われました。`,
        id,
      );
      memo.propaganda = 1;
      island.money -= cost;
      return 1;
    }

    if (kind === Commands.giveup.id) {
      this.publicLog(
        `<span class="name">${name}島</span>は放棄され、<b>無人島</b>となりました。`,
        id,
      );
      this.pushHistory(
        `<span class="name">${name}島</span>、放棄され<b>無人島</b>となる。`,
      );
      memo.dead = 1;
      return 1;
    }

    return 1;
  }

  private executeMissileCommand(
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
    const tIsland = this.getIsland(target);
    if (tIsland === undefined) {
      this.publicLog(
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
      let level = this.expToLevel(island.lands[bx][by]);

      while (level > 0 && arg > 0 && island.money > cost) {
        level--;
        arg--;
        island.money -= cost;

        const r = this.random(err);
        const { sx: tx, sy: ty } = this.stepHex(x, y, r);

        if (!this.inBounds(tx, ty)) {
          this.logMissilePair(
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
        let tLname = this.landName(tL, tLv);
        const tPoint = `(${tx}, ${ty})`;

        let defence = 0;
        if (
          tL !== Island.lands.Defence &&
          this.countAround(tLand, tx, ty, Island.lands.Defence, 19)
        ) {
          defence = 1;
        }

        if (defence === 1) {
          this.logMissilePair(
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
          tLname = this.landName(tL, tLv);
          this.logMissilePair(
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
            this.publicLog(
              `<span class="name">${name}島</span>が<span class="name">${tName}島${point}</span>地点に向けて<span class="command">${comName}</span>を行い<span class="name">${tPoint}</span>の<b>${tLname}</b>に命中。<b>${tLname}</b>は消し飛び、荒地と化しました。`,
              id,
              target,
            );
            tLand[tx][ty] = { kind: Island.lands.Waste, value: 0 };
            continue;
          }
          if (tL === Island.lands.Sbase) {
            this.publicLog(
              `<span class="name">${name}島</span>が<span class="name">${tName}島${point}</span>地点に向けて<span class="command">${comName}</span>を行い<span class="name">${tPoint}</span>の<b>${tLname}</b>に着水後爆発、同地点にあった<b>${tLname}</b>は跡形もなく吹き飛びました。`,
              id,
              target,
            );
          } else if (tL === Island.lands.Monster) {
            this.publicLog(
              `<span class="name">${name}島</span>が<span class="name">${tName}島${point}</span>地点に向けて<span class="command">${comName}</span>を行い<span class="name">${tPoint}</span>の<b>${tLname}</b>に着弾し爆発。陸地は<b>怪獣${tLname}</b>もろとも水没しました。`,
              id,
              target,
            );
          } else if (tL === Island.lands.Sea) {
            this.publicLog(
              `<span class="name">${name}島</span>が<span class="name">${tName}島${point}</span>地点に向けて<span class="command">${comName}</span>を行い<span class="name">${tPoint}</span>の<b>${tLname}</b>に着弾。海底がえぐられました。`,
              id,
              target,
            );
          } else {
            this.publicLog(
              `<span class="name">${name}島</span>が<span class="name">${tName}島${point}</span>地点に向けて<span class="command">${comName}</span>を行い<span class="name">${tPoint}</span>の<b>${tLname}</b>に着弾。陸地は水没しました。`,
              id,
              target,
            );
          }

          if (tL === Island.lands.Town) {
            this.addBaseExp(island, bx, by, Math.floor(tLv / 20));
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
            this.logMissilePair(
              kind === Commands.missileST.id,
              id,
              target,
              `<span class="name">${name}島</span>が<span class="name">${tName}島${point}</span>地点に向けて<span class="command">${comName}</span>を行いましたが、<span class="name">${tPoint}</span>の<B>${tLname}</B>に落ちました。`,
              `<b>何者か</b>が<span class="name">${tName}島${point}</span>地点に向けて<span class="command">${comName}</span>を行いましたが、<span class="name">${tPoint}</span>の<B>${tLname}</B>に落ちました。`,
            );
          } else if (tL === Island.lands.Monster) {
            const mSpec = this.monsterSpec(tLv);
            const special = settings.monsterSpecial[mSpec.kind];

            if (
              (special === 3 && this.islandTurn % 2 === 1) ||
              (special === 4 && this.islandTurn % 2 === 0)
            ) {
              this.logMissilePair(
                kind === Commands.missileST.id,
                id,
                target,
                `<span class="name">${name}島</span>が<span class="name">${tName}島${point}</span>地点に向けて<span class="command">${comName}</span>を行い、<span class="name">${tPoint}</span>の<B>怪獣${tLname}</B>に命中、しかし硬化状態だったため効果がありませんでした。`,
                `<b>何者か</b>が<span class="name">${tName}島${point}</span>地点に向けて<span class="command">${comName}</span>を行い、<span class="name">${tPoint}</span>の<B>怪獣${tLname}</B>に命中、しかし硬化状態だったため効果がありませんでした。`,
              );
              continue;
            }
            if (mSpec.hp <= 1) {
              this.addBaseExp(
                island,
                bx,
                by,
                settings.monsterExp[mSpec.kind] ?? 0,
              );
              this.logMissilePair(
                kind === Commands.missileST.id,
                id,
                target,
                `<span class="name">${name}島</span>が<span class="name">${tName}島${point}</span>地点に向けて<span class="command">${comName}</span>を行い、<span class="name">${tPoint}</span>の<B>怪獣${tLname}</B>に命中。<B>怪獣${tLname}</B>は力尽き、倒れました。`,
                `<b>何者か</b>が<span class="name">${tName}島${point}</span>地点に向けて<span class="command">${comName}</span>を行い、<span class="name">${tPoint}</span>の<B>怪獣${tLname}</B>に命中。<B>怪獣${tLname}</B>は力尽き、倒れました。`,
              );

              const value = settings.monsterValue[mSpec.kind] ?? 0;
              if (value > 0) {
                tIsland.money += value;
                this.publicLog(
                  `<b>怪獣${mSpec.name}</b>の残骸には、<b>${value}${settings.unitMoney}</b>の値が付きました。`,
                  target,
                );
              }

              const parsed = parsePrize(island.prize);
              parsed.monsters |= 1 << mSpec.kind;
              island.prize = formatPrize(parsed);
            } else {
              this.logMissilePair(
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
            this.logMissilePair(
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
              this.addBaseExp(island, bx, by, Math.floor(tLv / 20));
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
      this.publicLog(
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
        this.publicLog(
          `<span class="name">${name}島</span>にどこからともなく` +
            `<B>${achive}${settings.unitPop}もの難民</B>が漂着しました。` +
            `<span class="name">${name}島</span>は快く受け入れたようです。`,
          id,
        );

        if (achive >= 200) {
          const parsed = parsePrize(island.prize);
          if (!(parsed.flags & 8) && achive >= 200) {
            parsed.flags |= 8;
            this.logPrize(id, name, settings.prize[4]);
          } else if (!(parsed.flags & 16) && achive > 500) {
            parsed.flags |= 16;
            this.logPrize(id, name, settings.prize[5]);
          } else if (!(parsed.flags & 32) && achive > 800) {
            parsed.flags |= 32;
            this.logPrize(id, name, settings.prize[6]);
          }
          island.prize = formatPrize(parsed);
        }
      }
    }

    return 1;
  }

  private logMissilePair(
    isStealth: boolean,
    attackerId: number,
    targetId: number,
    normalMsg: string,
    stealthPublicMsg: string,
  ): void {
    if (isStealth) {
      this.lateLog(stealthPublicMsg, targetId, 0);
      this.privateLog(normalMsg, attackerId, targetId);
    } else {
      this.publicLog(normalMsg, attackerId, targetId);
    }
  }

  private addBaseExp(
    island: Island.Island,
    bx: number,
    by: number,
    delta: number,
  ): void {
    const cell = island.lands[bx][by];
    if (cell.kind === Island.lands.Base || cell.kind === Island.lands.Sbase) {
      cell.value = Math.min(settings.maxExpPoint, cell.value + delta);
    }
  }

  private countGrow(land: Island.Land[][], x: number, y: number): number {
    for (let i = 1; i < 7; i++) {
      const { sx, sy } = this.stepHex(x, y, i);
      if (this.inBounds(sx, sy)) {
        if (
          (land[sx][sy].kind === Island.lands.Town ||
            land[sx][sy].kind === Island.lands.Farm) &&
          land[sx][sy].value !== 1
        ) {
          return 1;
        }
      }
    }
    return 0;
  }

  private doEachHex(island: Island.Island, rpx: number[], rpy: number[]): void {
    const [name, id] = [island.name, island.id];
    const monsterMove: number[][] = Array.from(
      { length: settings.islandSize },
      () => Array.from({ length: settings.islandSize }, () => 0),
    );

    let addpop = 10;
    let addpop2 = 0;
    if (island.food < 0) {
      addpop = -30;
    } else if (this.islandMemo[island.id]?.propaganda === 1) {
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
          lv -= this.random(-addpop) + 1;
          if (lv <= 0) {
            island.lands[x][y].kind = Island.lands.Plains;
            island.lands[x][y].value = 0;
            continue;
          }
        } else if (lv < 100) {
          lv += this.random(addpop) + 1;
          if (lv > 100) {
            lv = 100;
          }
        } else if (addpop2 > 0) {
          lv += this.random(addpop2) + 1;
        }
        if (lv > 200) {
          lv = 200;
        }
        island.lands[x][y].value = lv;
      } else if (landKind === Island.lands.Plains) {
        if (this.random(5) === 0 && this.countGrow(island.lands, x, y)) {
          island.lands[x][y] = { kind: Island.lands.Town, value: 1 };
        }
      } else if (landKind === Island.lands.Forest) {
        if (lv < 200) {
          island.lands[x][y].value++;
        }
      } else if (landKind === Island.lands.Defence) {
        if (lv === 1) {
          const lName = this.landName(landKind, lv);
          this.publicLog(
            `<span class="name">${name}島(${x}, ${y})</span>の` +
              `<b>${lName}</b>の<span class="disaster">自爆装置作動！！</span>`,
            id,
          );
          this.wideDamage({ id, name, lands: island.lands, x, y });
        }
      } else if (landKind === Island.lands.Oil) {
        island.money += settings.oilMoney;
        const lName = this.landName(landKind, lv);
        const str = `${settings.oilMoney}${settings.unitMoney}`;
        this.publicLog(
          `<span class="name">${name}島(${x}, ${y})</span>の<B>${lName}</B>から、<B>${str}</B>の収益が上がりました。`,
          id,
        );
        if (this.random(1000) < settings.oilRatio) {
          island.lands[x][y] = { kind: Island.lands.Sea, value: 0 };
          this.publicLog(
            `<span class="name">${name}島(${x}, ${y})</span>の<B>${lName}</B>は` +
              `枯渇したようです`,
            id,
          );
        }
      } else if (landKind === Island.lands.Monster) {
        if (monsterMove[x][y] === 2) {
          continue;
        }

        const mSpec = this.monsterSpec(lv);
        const special = settings.monsterSpecial[mSpec.kind];
        if (
          (special === 3 && this.islandTurn % 2 === 1) ||
          (special === 4 && this.islandTurn % 2 === 0)
        ) {
          continue;
        }

        let sx = x;
        let sy = y;
        let moved = false;
        for (let j = 0; j < 3; j++) {
          const d = this.random(6) + 1;
          const next = this.stepHex(x, y, d);
          sx = next.sx;
          sy = next.sy;

          if (!this.inBounds(sx, sy)) {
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
        const lName = this.landName(destKind, destLv);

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
          this.publicLog(
            `<B>怪獣${mSpec.name}</B>が<span class="name">${name}島(${sx}, ${sy})</span>` +
              `の<B>${lName}</B>へ到達、<B>${lName}の自爆装置が作動！！</B>`,
            id,
          );
          this.wideDamage({ id, name, lands: island.lands, x: sx, y: sy });
        } else {
          this.publicLog(
            `<span class="name">${name}島(${sx}, ${sy})</span>の<B>${lName}</B>` +
              `が<B>怪獣${mSpec.name}</B>に踏み荒らされました。`,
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
        if (this.random(1000) < settings.disFire) {
          if (
            this.countAround(island.lands, x, y, Island.lands.Forest, 7) +
              this.countAround(island.lands, x, y, Island.lands.Monument, 7) ===
            0
          ) {
            const lName = this.landName(landKind, lv);
            this.publicLog(
              `<span class="name">${name}島(${x}, ${y})</span>の<B>${lName}</B>が` +
                `<span class="disaster">火災</span>により壊滅しました。`,
              id,
            );
            island.lands[x][y] = { kind: Island.lands.Waste, value: 0 };
          }
        }
      }
    }
  }

  private doIslandProcess(
    island: Island.Island,
    rpx: number[],
    rpy: number[],
  ): void {
    const id = island.id;
    const name = island.name;
    const lands = island.lands;
    const memo = this.islandMemo[id];
    const totalPoints = settings.islandSize * settings.islandSize;

    // 1. 地震判定
    if (this.random(1000) < (memo.prepare2 + 1) * settings.disEarthquake) {
      this.publicLog(
        `<span class="name">${name}島</span>で大規模な<span class="disaster">地震</span>が発生！！`,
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
          if (this.random(4) === 0) {
            this.publicLog(
              `<span class="name">${name}島(${x}, ${y})</span>の<b>${this.landName(landKind, lv)}</b>は<span class="disaster">地震</span>により壊滅しました。`,
              id,
            );
            lands[x][y] = { kind: Island.lands.Waste, value: 0 };
          }
        }
      }
    }

    // 2. 食料不足（飢餓）
    if (island.food <= 0) {
      this.publicLog(
        `<span class="name">${name}島</span>の<span class="disaster">食料が不足</span>しています！！`,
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
          landKind === Island.lands.Defence
        ) {
          if (this.random(4) === 0) {
            const lName = this.landName(landKind, lv);
            this.publicLog(
              `<span class="name">${name}島(${x}, ${y})</span>の<b>${lName}</b>に<b>食料を求めて住民が殺到</b>。<b>${lName}</b>は壊滅しました。`,
              id,
            );
            lands[x][y] = { kind: Island.lands.Waste, value: 0 };
          }
        }
      }
    }

    // 3. 津波判定
    if (this.random(1000) < settings.disTsunami) {
      this.publicLog(
        `<span class="name">${name}島</span>付近で<span class="disaster">津波</span>発生！！`,
        id,
      );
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
          landKind === Island.lands.Haribote
        ) {
          const seaAround =
            this.countAround(lands, x, y, Island.lands.Oil, 7) +
            this.countAround(lands, x, y, Island.lands.Sbase, 7) +
            this.countAround(lands, x, y, Island.lands.Sea, 7);
          if (this.random(12) < seaAround - 1) {
            this.publicLog(
              `<span class="name">${name}島(${x}, ${y})</span>の<b>${this.landName(landKind, lv)}</b>は<span class="disaster">津波</span>により崩壊しました。`,
              id,
            );
            lands[x][y] = { kind: Island.lands.Waste, value: 0 };
          }
        }
      }
    }

    // 4. 怪獣出現判定
    const rMon = this.random(10000);
    let pop = island.pop;
    do {
      if (
        (rMon < settings.disMonster * island.area &&
          pop >= settings.disMonsBorder1) ||
        memo.monstersend > 0
      ) {
        let kind: number;
        if (memo.monstersend > 0) {
          kind = 0;
          memo.monstersend--;
        } else if (pop >= settings.disMonsBorder3) {
          kind = this.random(settings.monsterLevel[2]) + 1;
        } else if (pop >= settings.disMonsBorder2) {
          kind = this.random(settings.monsterLevel[1]) + 1;
        } else {
          kind = this.random(settings.monsterLevel[0]) + 1;
        }

        const monLv =
          kind * 10 +
          settings.monsterBHP[kind] +
          this.random(settings.monsterDHP[kind]);

        for (let i = 0; i < totalPoints; i++) {
          const bx = rpx[i];
          const by = rpy[i];
          if (lands[bx][by].kind === Island.lands.Town) {
            const lName = this.landName(Island.lands.Town, lands[bx][by].value);
            lands[bx][by] = { kind: Island.lands.Monster, value: monLv };
            const mSpec = this.monsterSpec(monLv);
            this.publicLog(
              `<span class="name">${name}島</span>に<b>怪獣${mSpec.name}</b>出現！！<span class="name">(${bx}, ${by})</span>の<b>${lName}</b>が踏み荒らされました。`,
              id,
            );
            break;
          }
        }
      }
    } while (memo.monstersend > 0);

    // 5. 地盤沈下判定
    if (
      island.area > settings.disFallBorder &&
      this.random(1000) < settings.disFalldown
    ) {
      this.publicLog(
        `<span class="name">${name}島</span>で<span class="disaster">地盤沈下</span>が発生しました！！`,
        id,
      );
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
          landKind !== Island.lands.Mountain
        ) {
          if (
            this.countAround(lands, x, y, Island.lands.Sea, 7) +
              this.countAround(lands, x, y, Island.lands.Sbase, 7) >
            0
          ) {
            this.publicLog(
              `<span class="name">${name}島(${x}, ${y})</span>の<b>${this.landName(landKind, lv)}</b>は海の中へ沈みました。`,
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
          lands[x][y] = { kind: Island.lands.Sea, value: 1 };
        } else if (lands[x][y].kind === Island.lands.Sea) {
          lands[x][y].value = 0;
        }
      }
    }

    // 6. 台風判定
    if (this.random(1000) < settings.disTyphoon) {
      this.publicLog(
        `<span class="name">${name}島</span>に<span class="disaster">台風</span>上陸！！`,
        id,
      );
      for (let i = 0; i < totalPoints; i++) {
        const x = rpx[i];
        const y = rpy[i];
        const landKind = lands[x][y].kind;
        const lv = lands[x][y].value;
        if (
          landKind === Island.lands.Farm ||
          landKind === Island.lands.Haribote
        ) {
          const shield =
            this.countAround(lands, x, y, Island.lands.Forest, 7) +
            this.countAround(lands, x, y, Island.lands.Monument, 7);
          if (this.random(12) < 6 - shield) {
            this.publicLog(
              `<span class="name">${name}島(${x}, ${y})</span>の<b>${this.landName(landKind, lv)}</b>は<span class="disaster">台風</span>で飛ばされました。`,
              id,
            );
            lands[x][y] = { kind: Island.lands.Plains, value: 0 };
          }
        }
      }
    }

    // 7. 巨大隕石判定
    if (this.random(1000) < settings.disHugeMeteo) {
      const x = this.random(settings.islandSize);
      const y = this.random(settings.islandSize);
      this.publicLog(
        `<span class="name">${name}島(${x}, ${y})</span>地点に<span class="disaster">巨大隕石</span>が落下！！`,
        id,
      );
      this.wideDamage({ id, name, lands, x, y });
    }

    // 8. 巨大ミサイル（記念碑落下）判定
    while (memo.bigmissile > 0) {
      memo.bigmissile--;
      const x = this.random(settings.islandSize);
      const y = this.random(settings.islandSize);
      this.publicLog(
        `<b>何かとてつもないもの</b>が<span class="name">${name}島(${x}, ${y})</span>地点に落下しました！！`,
        id,
      );
      this.wideDamage({ id, name, lands, x, y });
    }

    // 9. 隕石判定
    if (this.random(1000) < settings.disMeteo) {
      let first = true;
      while (first || this.random(2) === 0) {
        first = false;
        const x = this.random(settings.islandSize);
        const y = this.random(settings.islandSize);
        const landKind = lands[x][y].kind;
        const lv = lands[x][y].value;
        const lName = this.landName(landKind, lv);
        const point = `(${x}, ${y})`;

        if (landKind === Island.lands.Sea && lv === 0) {
          this.publicLog(
            `<span class="name">${name}島${point}</span>の<b>${lName}</b>に<span class="disaster">隕石</span>が落下しました。`,
            id,
          );
        } else if (landKind === Island.lands.Mountain) {
          this.publicLog(
            `<span class="name">${name}島${point}</span>の<b>${lName}</b>に<span class="disaster">隕石</span>が落下、<b>${lName}</b>は消し飛びました。`,
            id,
          );
          lands[x][y] = { kind: Island.lands.Waste, value: 0 };
          continue;
        } else if (landKind === Island.lands.Sbase) {
          this.publicLog(
            `<span class="name">${name}島${point}</span>の<b>${lName}</b>に<span class="disaster">隕石</span>が落下、<b>${lName}</b>は崩壊しました。`,
            id,
          );
        } else if (landKind === Island.lands.Monster) {
          this.publicLog(
            `<b>怪獣${lName}</b>がいた<span class="name">${name}島${point}</span>地点に<span class="disaster">隕石</span>が落下、陸地は<b>怪獣${lName}</b>もろとも水没しました。`,
            id,
          );
        } else if (landKind === Island.lands.Sea) {
          this.publicLog(
            `<span class="name">${name}島${point}</span>地点に<span class="disaster">隕石</span>が落下、海底がえぐられました。`,
            id,
          );
        } else {
          this.publicLog(
            `<span class="name">${name}島${point}</span>地点の<b>${lName}</b>に<span class="disaster">隕石</span>が落下、一帯が水没しました。`,
            id,
          );
        }
        lands[x][y] = { kind: Island.lands.Sea, value: 0 };
      }
    }

    // 10. 噴火判定
    if (this.random(1000) < settings.disEruption) {
      const x = this.random(settings.islandSize);
      const y = this.random(settings.islandSize);
      this.publicLog(
        `<span class="name">${name}島(${x}, ${y})</span>地点で<span class="disaster">火山が噴火</span>、<b>山</b>が出来ました。`,
        id,
      );
      lands[x][y] = { kind: Island.lands.Mountain, value: 0 };

      for (let i = 1; i < 7; i++) {
        const { sx, sy } = this.stepHex(x, y, i);
        if (!this.inBounds(sx, sy)) {
          continue;
        }
        const nKind = lands[sx][sy].kind;
        const nLv = lands[sx][sy].value;
        const nName = this.landName(nKind, nLv);
        const point = `(${sx}, ${sy})`;

        if (
          nKind === Island.lands.Sea ||
          nKind === Island.lands.Oil ||
          nKind === Island.lands.Sbase
        ) {
          if (nLv === 1) {
            this.publicLog(
              `<span class="name">${name}島${point}</span>地点の<b>${nName}</b>は、<span class="disaster">噴火</span>の影響で陸地になりました。`,
              id,
            );
          } else {
            this.publicLog(
              `<span class="name">${name}島${point}</span>地点の<b>${nName}</b>は、<span class="disaster">噴火</span>の影響で海底が隆起、浅瀬になりました。`,
              id,
            );
            lands[sx][sy] = { kind: Island.lands.Sea, value: 1 };
            continue;
          }
        } else if (
          nKind === Island.lands.Mountain ||
          nKind === Island.lands.Monster ||
          nKind === Island.lands.Waste
        ) {
          continue;
        } else {
          this.publicLog(
            `<span class="name">${name}島${point}</span>地点の<b>${nName}</b>は、<span class="disaster">噴火</span>の影響で壊滅しました。`,
            id,
          );
        }
        lands[sx][sy] = { kind: Island.lands.Waste, value: 0 };
      }
    }

    // 11. 食料・資金の上限処理
    if (island.food > 9999) {
      island.money += Math.trunc((island.food - 9999) / 10);
      island.food = 9999;
    }
    if (island.money > 9999) {
      island.money = 9999;
    }

    // 12. ターン終了時の再集計
    this.estimateIsland(island);

    // 13. 繁栄賞・災難賞判定
    pop = island.pop;
    const damage = memo.oldPop - pop;
    const parsed = parsePrize(island.prize);

    if (!(parsed.flags & 1) && pop >= 3000) {
      parsed.flags |= 1;
      this.logPrize(id, name, settings.prize[1]);
    } else if (!(parsed.flags & 2) && pop >= 5000) {
      parsed.flags |= 2;
      this.logPrize(id, name, settings.prize[2]);
    } else if (!(parsed.flags & 4) && pop >= 10000) {
      parsed.flags |= 4;
      this.logPrize(id, name, settings.prize[3]);
    }

    if (!(parsed.flags & 64) && damage >= 500) {
      parsed.flags |= 64;
      this.logPrize(id, name, settings.prize[7]);
    } else if (!(parsed.flags & 128) && damage >= 1000) {
      parsed.flags |= 128;
      this.logPrize(id, name, settings.prize[8]);
    } else if (!(parsed.flags & 256) && damage >= 2000) {
      parsed.flags |= 256;
      this.logPrize(id, name, settings.prize[9]);
    }

    island.prize = formatPrize(parsed);
  }

  private wideDamage(obj: {
    id: number;
    name: string;
    lands: Island.Land[][];
    x: number;
    y: number;
  }): void {
    const { id, name, lands, x, y } = obj;

    for (let i = 0; i < 19; i++) {
      const { sx, sy } = this.stepHex(x, y, i);
      if (!this.inBounds(sx, sy)) {
        continue;
      }

      const landKind = lands[sx][sy].kind;
      const lv = lands[sx][sy].value;
      const landName = this.landName(landKind, lv);
      const point = `(${sx}, ${sy})`;

      if (i < 7) {
        if (landKind === Island.lands.Sea) {
          lands[sx][sy].value = 0;
        } else if (
          landKind === Island.lands.Sbase ||
          landKind === Island.lands.Oil
        ) {
          this.publicLog(
            `<span class="name">${name}島${point}</span>の` +
              `<b>${landName}</b>は跡形もなくなりました。`,
            id,
          );
          lands[sx][sy] = { kind: Island.lands.Sea, value: 0 };
        } else {
          if (landKind === Island.lands.Monster) {
            this.publicLog(
              `<span class="name">${name}島${point}</span>の陸地は` +
                `<b>怪獣${landName}</b>もろとも水没しました。`,
              id,
            );
          } else {
            this.publicLog(
              `<span class="name">${name}島${point}</span>の` +
                `<b>${landName}</b>は<b>水没</b>しました。`,
              id,
            );
          }
          lands[sx][sy].kind = Island.lands.Sea;
          lands[sx][sy].value = i === 0 ? 0 : 1;
        }
      } else {
        if (
          landKind === Island.lands.Sea ||
          landKind === Island.lands.Oil ||
          landKind === Island.lands.Waste ||
          landKind === Island.lands.Mountain ||
          landKind === Island.lands.Sbase
        ) {
          continue;
        }
        if (landKind === Island.lands.Monster) {
          this.publicLog(
            `<span class="name">${name}島${point}</span>の` +
              `<b>怪獣${landName}</b>は消し飛びました。`,
            id,
          );
        } else {
          this.publicLog(
            `<span class="name">${name}島${point}</span>の` +
              `<b>${landName}</b>は一瞬にして<b>荒地</b>と化しました。`,
            id,
          );
        }
        lands[sx][sy] = { kind: Island.lands.Waste, value: 0 };
      }
    }
  }
}
