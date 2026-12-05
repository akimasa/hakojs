import * as fs from "node:fs";
import * as path from "node:path";

export interface Settings {
  masterPassword: string;
  specialPassword: string;
  passwordIterations: number;
  unitTime: number;
  maxIsland: number;
  topLogTurn: number;
  logMax: number;
  historyMax: number;
  useLbbs: number;
  lbbsMax: number;
  backupTurn: number;
  backupTimes: number;
  giveupTurn: number;
  commandMax: number;
  islandSize: number;
  hideMoneyMode: number;
  debug: number;
  initialMoney: number;
  initialFood: number;
  unitMoney: string;
  unitFood: string;
  unitPop: string;
  unitArea: string;
  unitTree: string;
  treeValue: number;
  costChangeName: number;
  eatenFood: number;
  maxExpPoint: number;
  baseLevelUp: number[];
  sBaseLevelUp: number[];
  dBaseAuto: number;
  disEarthquake: number;
  disTsunami: number;
  disTyphoon: number;
  disMeteo: number;
  disHugeMeteo: number;
  disEruption: number;
  disFire: number;
  disMaizo: number;
  disFallBorder: number;
  disFalldown: number;
  disMonsBorder1: number;
  disMonsBorder2: number;
  disMonsBorder3: number;
  disMonster: number;
  monsterLevel: number[];
  monsterName: string[];
  monsterBHP: number[];
  monsterDHP: number[];
  monsterSpecial: number[];
  monsterExp: number[];
  monsterValue: number[];
  monsterImage: string[];
  monsterImage2: string[];
  oilMoney: number;
  oilRatio: number;
  monumentName: string[];
  monumentImage: string[];
  turnPrizeUnit: number;
  prize: string[];
  landSea: number;
  landWaste: number;
  landPlains: number;
  landTown: number;
  landForest: number;
  landFarm: number;
  landFactory: number;
  landBase: number;
  landDefence: number;
  landMountain: number;
  landMonster: number;
  landSbase: number;
  landOil: number;
  landMonument: number;
  landHaribote: number;
}

function loadSettings(): Settings {
  const candidates = [
    new URL("../../settings.json", import.meta.url),
    path.resolve(process.cwd(), "settings.json"),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return JSON.parse(fs.readFileSync(candidate, "utf-8")) as Settings;
    }
  }
  throw new Error("settings.json could not be found");
}

const settings: Settings = loadSettings();

export default settings;
