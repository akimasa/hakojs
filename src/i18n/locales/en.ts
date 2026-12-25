import { lands } from "../../core/lands";
import { isQhakoRuleset } from "../../core/settings";
import type {
  ErrorCode,
  LocaleBundle,
  LogEvent,
  LogPart,
  LogTrade,
  Point,
  PublicMoney,
} from "../types";

const pName = (text: string): LogPart => ({ style: "name", text });
const pCmd = (text: string): LogPart => ({ style: "command", text });
const pDis = (text: string): LogPart => ({ style: "disaster", text });
const pBold = (text: string): LogPart => ({ style: "bold", text });

const fmtPoint = ([x, y]: Point): string => `(${x}, ${y})`;
const fmtIsland = (name: string): string => `${name} Island`;
const fmtNum = (v: number): string => v.toLocaleString("en-US");
const fmtMoney = (v: number): string => `$${fmtNum(v)}M`;
const fmtFood = (v: number): string => `${fmtNum(v * 100)} t`;
const fmtPop = (v: number): string => fmtNum(v * 100);
const fmtPopWithUnit = (v: number): string => `${fmtNum(v * 100)} people`;
const fmtArea = (v: number): string => `${fmtNum(v)} km²`;
const fmtTree = (v: number): string => `${fmtNum(v * 100)} trees`;

const commands: Record<number, string> = {
  1: "Clear Land",
  2: "Fast Clear Land",
  3: "Reclaim Sea",
  4: "Excavate",
  5: "Log Forest",
  6: "Fast Reclaim",
  7: "Fast Excavate",
  8: "Geological Survey",
  9: "Pioneer",
  10: "Emigration",
  11: "Plant Forest",
  12: "Build Farm",
  13: "Build Factory",
  14: "Build Mine",
  15: "Build Missile Base",
  16: "Build Defense Base",
  17: "Build Seabed Base",
  18: "Build Monument",
  19: "Build Decoy",
  20: "Build Present",
  21: "Build Bank",
  22: "Build Commercial Tower",
  23: "Build Fire Station",
  24: "Build Windmill",
  25: "Build Port",
  26: "Build Police Station",
  27: "Build Hospital",
  28: "Build Breakwater",
  29: "Build Seabed City",
  30: "Build Seabed Farm",
  31: "Fire Missile",
  32: "Fire PP Missile",
  33: "Fire Stealth Missile",
  34: "Fire Land-Destroyer",
  35: "Send Monster",
  36: "Build Warp Gate",
  37: "Build Deathtrap",
  38: "Build Seabed Monument",
  39: "Build My Home",
  40: "Plant Flowers",
  41: "Manage Funds",
  42: "Export Food",
  43: "Send Funds",
  44: "Send Food",
  45: "Promote Immigration",
  46: "Abandon Island",
  47: "Place Trump",
  48: "Build Rocket Pad",
  49: "Build Refinery",
  50: "Fire SPP Missile",
  51: "Fire Scatter Missile",
  52: "Fire PP Land-Destroyer",
  53: "Fire Reclaim Missile",
  54: "Fire Stealth Reclaim",
  55: "Fire Bio Missile",
  56: "Fire Nuclear Missile",
  57: "Fire Monster Homing",
  58: "Fire Guided Missile",
  59: "Fire Ring Missile",
  61: "Auto Clear Land",
  62: "Auto Fast Clear",
  63: "Clear All Plans",
  64: "Auto Lumbering",
  65: "Colony Drop",
  66: "Dispatch Spy",
  67: "Reconnaissance",
  68: "Dummy Order",
  69: "Send Super Monster",
  70: "Manipulate Monster",
  71: "Stealth Manipulate Monster",
  80: "Build Ship",
  81: "Set Ship Order",
  82: "Set All Ships Order",
  83: "Sell Ship",
  85: "Build Pipe (Underground)",
  86: "Build Underground Facility",
  110: "Buy Monster Egg",
  111: "Train Monster",
  112: "Feed Monster",
  113: "Send Monster Expedition",
  114: "Retreat Monster",
  115: "Send Monster Feed",
  116: "Transfer Pet Monster",
  117: "Sell Pet Monster",
  120: "Launch to Space",
  121: "Build Space City",
  122: "Build Space Farm",
  123: "Space Food Launch",
  124: "Build Space Factory",
  125: "Build Space Base",
  126: "Build Space Defense",
  127: "Fire Space Missile",
  128: "Launch Weather Sat",
  129: "Launch Recon Sat",
  130: "Launch Intercept Sat",
  131: "Launch Military Sat",
  132: "Launch Defense Sat",
  133: "Space Transport",
  134: "Control Satellites",
  135: "Space Occupy",
  136: "Destroy Space Unit",
  137: "Space Guided Missile",
  138: "Space PP Missile",
  139: "Space Monster Missile",
  140: "Ocean Missile",
  141: "Ocean PP Missile",
  142: "Ocean SPP Missile",
  143: "Space Pioneer",
  144: "Surrender",
  98: "Transfer Present",
  101: "Sell Ore",
  102: "Send Ore",
  103: "Sell Oil",
  104: "Send Oil",
  105: "Sell Weapons",
  106: "Send Weapons",
  107: "Buy Ore",
  108: "Buy Oil",
  109: "Buy Weapons",
};

const monsters: Record<number, string> = {
  0: "Mecha-Inora",
  1: "Inora",
  2: "Sanjira",
  3: "Red Inora",
  4: "Dark Inora",
  5: "Inora Ghost",
  6: "Whale",
  7: "King Inora",
  8: "Metal Inora",
  9: "Sea Inora",
  10: "Devil Inora",
  11: "Mecha-Jira",
  12: "Ancient Inora",
  13: "Idaten",
  14: "Rapid Inora",
  15: "Jibakurei",
  16: "Reclaim Inora",
  17: "Time Bokan",
  18: "Counter Inora",
  19: "Asura",
  20: "Space Inora",
  21: "Sea Ghost",
  22: "Gluttony Inora",
  23: "Kanegon",
  24: "Rich Inora",
  25: "Seabed Mecha-Inora",
  26: "Camo Inora",
  27: "Split Inora",
  28: "Sunny Inora",
  29: "Rainy Inora",
  30: "Healer Inora",
  31: "Gold Ghost",
  32: "Space Monster (Green)",
  33: "Space Monster (Yellow)",
  34: "Space Monster (Red)",
  35: "Space Monster (Blue)",
  36: "Ultimate Inora",
};

const monuments: Record<number, string> = {
  0: "Monolith",
  1: "Peace Monument",
  2: "War Monument",
  3: "Budget Monument",
  4: "Reserve Monument",
  5: "Reserve Monument",
  6: "Reserve Monument",
  7: "Reserve Monument",
  8: "Disaster Monument",
  9: "Pure Gold Monument",
  10: "Monster Monument",
  11: "Rocket Monument",
  12: "Rocket Pad (LV1)",
  13: "Rocket Pad (LV2)",
  14: "Rocket Pad (LV3)",
  15: "Rocket Pad (LV4)",
  16: "Rocket Pad (LV5)",
  17: "Rocket Pad (LV6)",
  18: "Rocket Pad (LV7)",
};

const monumentFallback = "Monument";

const prizes: Record<number, string> = {
  0: "Turn Cup",
  1: "Prosperity Prize",
  2: "Super Prosperity Prize",
  3: "Ultimate Prosperity Prize",
  4: "Peace Prize",
  5: "Super Peace Prize",
  6: "Ultimate Peace Prize",
  7: "Disaster Prize",
  8: "Super Disaster Prize",
  9: "Ultimate Disaster Prize",
  10: "Space Prize",
  11: "K-Inora Slayer Prize",
  12: "Monster Cup",
};

// Perl hako-make.cgi:1022-1034 (index = queued sanction ID)
const punishNames: string[] = [
  "None (cancel the queued sanction)",
  "Earthquake (at coords)",
  "Tsunami",
  "Monster (only if population condition is met)",
  "Land Subsidence (only if area condition is met)",
  "Typhoon",
  "Huge Meteor (at coords)",
  "Meteor",
  "Eruption (at coords)",
  "Force Ships to Leave",
  "K-Inora Descent (at coords)",
  "Fire (at coords)",
];

// For legacy punish_N logs, which are no longer emitted (IDs differ from today's)
const legacyPunishNames: string[] = [
  "Halve Money",
  "Halve Food",
  "Earthquake",
  "Tsunami",
  "Typhoon",
  "Meteor",
  "Huge Meteor",
  "Eruption",
  "Fire",
  "Monster Appearance",
  "Pollution",
];

const shipNames: readonly string[] = [
  "Pirate Ship",
  "Monster Sweeper",
  "Aegis Ship",
  "Probe Ship",
  "Reserve Ship",
  "Reserve Ship",
  "Ghost Ship",
  "Treasure Ship",
  "Small Fishing Boat",
  "Medium Fishing Boat",
  "Large Fishing Boat",
  "Wing Dragon",
  "Ice Floe",
  "Couple Rock",
  "Luxury Liner",
  "Sea Balloon",
];

const satelliteNames: readonly string[] = [
  "Weather Satellite",
  "Observation Satellite",
  "Interceptor Satellite",
  "Military Satellite",
  "Defense Satellite",
];

const megaDirSuffix: Record<number, string> = {
  1: " - SW",
  2: " - W",
  3: " - NW",
  4: " - NE",
  5: " - E",
  6: " - SE",
};

function getCmdName(id: number): string {
  return commands[id] ?? `Command #${id}`;
}

function getMonsterName(kind: number): string {
  return monsters[kind] ?? "";
}

function decodeMonsterKind(value: number): number {
  const stride = isQhakoRuleset() || value >= 100 ? 100 : 10;
  return Math.floor(value / stride);
}

function getLandName(
  kind: number,
  value: number,
  ownerIslandName?: string,
): string {
  if (kind === lands.Sea) {
    if (value >= 10) return "Aquaculture Farm";
    if (value === 1) return "Shallows";
    return "Sea";
  }
  if (kind === lands.Waste) return value >= 10 ? "Hot Spring" : "Wasteland";
  if (kind === lands.Plains) return "Plains";
  if (kind === lands.Town) {
    if (value < 30) return "Village";
    if (value < 100) return "Town";
    return "City";
  }
  if (kind === lands.Forest) return "Forest";
  if (kind === lands.Farm) return "Farm";
  if (kind === lands.Factory) return "Factory";
  if (kind === lands.Base) return "Missile Base";
  if (kind === lands.Defence) {
    if (value === 2) return "S Defense Base";
    if (value === 3) return "SS Defense Base";
    if (value === 10) return "ST Defense Base";
    if (value === 11) return "SST Defense Base";
    if (value === 20) return "Fog Defense Base";
    if (value === 21) return "S Fog Defense Base";
    return "Defense Base";
  }
  if (kind === lands.Mountain) return "Mountain";
  if (kind === lands.Monster) return getMonsterName(decodeMonsterKind(value));
  if (kind === lands.Sbase) return "Seabed Base";
  if (kind === lands.Oil) {
    if (value === 5) return "Seabed Defense Base";
    if (value === 6) return "Seabed Deathtrap";
    if (value === 7) return "Seabed Fire Station";
    if (value >= 35) return "Seabed City";
    if (value >= 10) return "Seabed Farm";
    return "Oil Field";
  }
  if (kind === lands.Monument) return monuments[value] ?? monumentFallback;
  if (kind === lands.Haribote) {
    return value > 0
      ? getMonsterName(decodeMonsterKind(value)) || "Decoy"
      : "Decoy";
  }
  if (kind === lands.Osen) return "Polluted Soil";
  if (kind === lands.Slum) return "Slum";
  if (kind === lands.Tower) return "Commercial Tower";
  if (kind === lands.Seisei) {
    if (value === 10) return "Copper Refinery";
    if (value === 30) return "Gold Refinery";
    return "Coal Refinery";
  }
  if (kind === lands.Bank) return "Bank";
  if (kind === lands.Stadium) return "Stadium";
  if (kind === lands.Amusement) return "Amusement Park";
  if (kind === lands.Casino) return "Casino";
  if (kind === lands.Park) return "Park";
  if (kind === lands.School) return "School";
  if (kind === lands.Dome) return "Dome";
  if (kind === lands.Airport) return "Airport";
  if (kind === lands.Fire)
    return value >= 10 ? "S Fire Station" : "Fire Station";
  if (kind === lands.Warp) return "Warp Gate";
  if (kind === lands.Zoo) return "Zoo";
  if (kind === lands.Bigcity) return "Big City";
  if (kind === lands.Expo) return "Expo";
  if (kind === lands.Megacity) return `Mega City${megaDirSuffix[value] ?? ""}`;
  if (kind === lands.Megatower)
    return `Mega Tower${megaDirSuffix[value] ?? ""}`;
  if (kind === lands.MegaFact)
    return `Mega Factory${megaDirSuffix[value] ?? ""}`;
  if (kind === lands.Deathtrap) return "Deathtrap";
  if (kind === lands.Windmill) return "Windmill";
  if (kind === lands.Myhome) return "My Home";
  if (kind === lands.WarpR) return "Warp Receiver";
  if (kind === lands.Port) return "Port";
  if (kind === lands.Police) return "Police Station";
  if (kind === lands.KInora) return "Ultimate Inora";
  if (kind === lands.Trump) {
    if (value < 1 || value > 14) return "Trump Card (Back)";
    if (value === 14) return "Trump Joker";
    return `Trump ${value}`;
  }
  if (kind === lands.Flower) return value === 13 ? "Cactus" : "Flowers";
  if (kind === lands.Dokan) return "Pipe";
  if (kind === lands.Fuji) return "Mt. Fuji";
  if (kind === lands.Tcity) return "Commercial City";
  if (kind === lands.MegaFarm) return `Mega Farm${megaDirSuffix[value] ?? ""}`;
  if (kind === lands.Hugecity) {
    if (value < 50) return "Huge City (Center)";
    if (value < 60) return "Huge City (Urban)";
    if (value < 70) return "Huge City (Industrial)";
    if (value < 80) return "Huge City (Commercial)";
    return "Huge City (Agricultural)";
  }
  if (kind === lands.Breakwater) return "Breakwater";
  if (kind === lands.SMonument) return "Seabed Monument";
  if (kind === lands.Hospital) return "Hospital";
  if (kind >= lands.Pirate && kind <= lands.BalloonS) {
    const baseName = shipNames[kind - lands.Pirate] ?? "Unknown";
    return ownerIslandName
      ? `${baseName} (${fmtIsland(ownerIslandName)})`
      : baseName;
  }
  if (kind === lands.OceanIsland) return "Uninhabited Island";
  if (kind === lands.OceanPlayer) return "Player Island";
  if (kind === lands.OceanMonster) return "Ocean Monster";
  if (kind === lands.SpaceEarth) return "Earth";
  if (kind === lands.SpaceUnit) {
    if (value === 20) return "Space Demolition Unit";
    if (value === 1) return "Space Unit (Under Construction)";
    if (value === 10) return "Space Unit";
    return "Space Foundation Unit";
  }
  if (kind === lands.SpaceCity) {
    if (value < 30) return "Space Village";
    if (value < 100) return "Space Town";
    return "Space City";
  }
  if (kind === lands.SpaceFarm) return "Space Farm";
  if (kind === lands.SpaceFactory) return "Space Factory";
  if (kind === lands.SpaceBase) return "Space Base";
  if (kind === lands.SpaceDefence) return "Space Defense";
  if (kind === lands.SpaceSatellite) {
    const satIdx = value >= 0 && value <= 4 ? value : Math.floor(value / 1000);
    return satelliteNames[satIdx] ?? "Satellite";
  }
  return "Unknown";
}

function getLandSymbol(kind: number, value: number): string {
  if (kind === lands.Sea) {
    if (value >= 10) return "Aq";
    return value === 1 ? "Sh" : "~";
  }
  if (kind === lands.Waste) return "W";
  if (kind === lands.Plains) return "P";
  if (kind === lands.Town) {
    if (value >= 100) return "C";
    if (value >= 30) return "T";
    return "V";
  }
  if (kind === lands.Forest) return "F";
  if (kind === lands.Farm) return "Fm";
  if (kind === lands.Factory) return "Fc";
  if (kind === lands.Base) return "B";
  if (kind === lands.Defence) return "D";
  if (kind === lands.Mountain) return value > 0 ? "Mn" : "M";
  if (kind === lands.Monster) return "K";
  if (kind === lands.Sbase) return "SB";
  if (kind === lands.Oil) return "O";
  if (kind === lands.Monument) return "Mo";
  if (kind === lands.Haribote) return "Dc";
  if (kind === lands.Osen) return "Po";
  if (kind === lands.Slum) return "Sl";
  if (kind === lands.Tower) return "Tw";
  if (kind === lands.Seisei) return "Rf";
  if (kind === lands.Bank) return "Bk";
  if (kind === lands.Stadium) return "St";
  if (kind === lands.Amusement) return "Am";
  if (kind === lands.Casino) return "Cs";
  if (kind === lands.Park) return "Pk";
  if (kind === lands.School) return "Sc";
  if (kind === lands.Dome) return "Dm";
  if (kind === lands.Airport) return "Ap";
  if (kind === lands.Fire) return "Fr";
  if (kind === lands.Warp) return "Wp";
  if (kind === lands.Zoo) return "Zo";
  if (kind === lands.Bigcity) return "BC";
  if (kind === lands.Expo) return "Ex";
  if (kind === lands.Megacity) return "MC";
  if (kind === lands.Megatower) return "MT";
  if (kind === lands.MegaFact) return "MF";
  if (kind === lands.Deathtrap) return "Dt";
  if (kind === lands.Windmill) return "Wm";
  if (kind === lands.Myhome) return "Hm";
  if (kind === lands.WarpR) return "WR";
  if (kind === lands.Port) return "Pt";
  if (kind === lands.Police) return "Pl";
  if (kind === lands.KInora) return "KI";
  if (kind === lands.Trump) return "Tr";
  if (kind === lands.Flower) return "Fl";
  if (kind === lands.Dokan) return "Dk";
  if (kind === lands.Fuji) return "Fj";
  if (kind === lands.Tcity) return "TC";
  if (kind === lands.MegaFarm) return "MG";
  if (kind === lands.Hugecity) return "HC";
  if (kind === lands.Breakwater) return "Bw";
  if (kind === lands.SMonument) return "SM";
  if (kind === lands.Hospital) return "Hp";
  if (kind >= 101 && kind <= 116) return "Shp";
  return "?";
}

const errors: Record<ErrorCode, string> = {
  ISLAND_FULL: "Sorry, the maximum number of islands has been reached.",
  ISLAND_NAME_REQUIRED: "An island name is required.",
  ISLAND_NAME_INVALID:
    "Island names cannot contain ',?()<>$' or be reserved names.",
  ISLAND_NAME_TAKEN: "That island name has already been discovered.",
  PASSWORD_REQUIRED: "A password is required.",
  PASSWORD_MISMATCH: "Passwords do not match.",
  PASSWORD_INVALID: "Incorrect password.",
  ISLAND_NOT_FOUND: "Island not found.",
  INSUFFICIENT_MONEY: "Insufficient funds to rename the island.",
  CHANGE_EMPTY: "Both name and password are empty.",
  BBS_EMPTY: "Name and message cannot be empty.",
  BBS_DISABLED: "Guestbook is disabled.",
  INVALID_COMMAND: "Invalid command.",
  FORBIDDEN: "Access forbidden.",
  MAINTENANCE: "The server is under maintenance. Please wait a moment.",
  DEBUG_DISABLED: "Debug mode is disabled.",
  MASTER_PASSWORD_INVALID: "Invalid master password.",
  BACKUP_NOT_FOUND: "Backup not found.",
  PITR_NOT_SUPPORTED:
    "Point-in-Time Recovery (PITR) is not supported in this environment.",
  PITR_UNAVAILABLE:
    "PITR API is unavailable in the current runtime (not supported in local development).",
  PITR_INVALID_TIMESTAMP:
    "Invalid restore timestamp (future timestamps are not allowed).",
  PITR_TIMESTAMP_OUT_OF_RANGE:
    "Restore timestamp must be within the last 30 days.",
  PITR_FAILED: "Point-in-Time Recovery (PITR) operation failed.",
};

function missileActor(island: string | undefined): LogPart {
  return island ? pName(fmtIsland(island)) : pBold("Someone");
}

function missilePrefix(
  island: string | undefined,
  target: string,
  point: Point,
  comId: number,
): LogPart[] {
  return [
    missileActor(island),
    " executed ",
    pCmd(getCmdName(comId)),
    " toward ",
    pName(`${fmtIsland(target)} ${fmtPoint(point)}`),
  ];
}

type QhakoEvent = Extract<LogEvent, { kind: "qhako.event" }>;

const qhakoLand = (e: QhakoEvent): LogPart =>
  pBold(getLandName(e.landKind ?? lands.Sea, e.landValue ?? 0, e.landOwner));
const qhakoLandAfter = (e: QhakoEvent): LogPart =>
  pBold(getLandName(e.revertedLandKind ?? lands.Sea, e.revertedLandValue ?? 0));

const qhakoPlace = (e: QhakoEvent): LogPart =>
  pName(
    `${fmtIsland(e.island)}${e.point === undefined ? "" : e.point === "hidden" ? " (?, ?)" : ` ${fmtPoint(e.point)}`}`,
  );

const qhakoPoint = (e: QhakoEvent): LogPart =>
  pName(
    e.point === undefined || e.point === "hidden"
      ? "(?, ?)"
      : fmtPoint(e.point),
  );
const qhakoMonster = (e: QhakoEvent): LogPart =>
  pBold(
    e.monsterKind === undefined
      ? "Monster"
      : `Monster ${getMonsterName(e.monsterKind)}`,
  );

const qhakoMonsterIs = (e: QhakoEvent, text: string): LogPart[] | null =>
  e.monsterKind === undefined
    ? null
    : [qhakoMonster(e), " at ", qhakoPlace(e), text];

const qhakoMonsterTrap = (e: QhakoEvent, text: string): LogPart[] | null =>
  e.monsterKind === undefined || e.landKind === undefined
    ? null
    : [
        qhakoMonster(e),
        " reached the ",
        qhakoLand(e),
        " at ",
        qhakoPlace(e),
        ". The ",
        qhakoLand(e),
        text,
      ];

function qhakoMissileAbort(e: QhakoEvent, reason: string): LogPart[] | null {
  if (
    !e.target ||
    e.comId === undefined ||
    e.point === undefined ||
    e.point === "hidden"
  ) {
    return null;
  }
  return [
    pName(fmtIsland(e.island)),
    " tried to fire ",
    pCmd(getCmdName(e.comId)),
    " toward ",
    pName(`${fmtIsland(e.target)} ${fmtPoint(e.point)}`),
    reason,
  ];
}

function qhakoCancel(e: QhakoEvent, reason: LogPart[]): LogPart[] | null {
  if (e.comId === undefined) return null;
  return [
    "Planned ",
    pCmd(e.detail === "rocket" ? "Rocket Launch" : getCmdName(e.comId)),
    " on ",
    pName(fmtIsland(e.island)),
    " was cancelled because ",
    ...reason,
    ".",
  ];
}

function fmtTrade({ resource, amount }: LogTrade): string {
  const names = {
    money: `${fmtMoney(amount)} of funds`,
    food: `${fmtFood(amount)} of food`,
    ore: `${fmtNum(amount)} t of ore`,
    oil: `${fmtNum(amount * 10000)} bbl of oil`,
    weapon: `${fmtNum(amount * 10000)} t of weapons`,
  };
  return names[resource];
}

const spaceAbortReasons: Record<string, string> = {
  occupyTerrain: "that terrain cannot be occupied",
  occupyCondition: "the conditions for occupation were not met",
  notOwned: "it is owned by another island",
  terrain: "nothing can be built on that terrain",
  material: "of insufficient materials",
};

/** Per-event sentences. Returns null for old logs that lack the required values. */
const qhakoEventTexts: Record<string, (e: QhakoEvent) => LogPart[] | null> = {
  weatherAbort: (e) =>
    qhakoCancel(e, [
      e.detail === "target" ? "of bad weather at the target" : "of bad weather",
    ]),
  noSpacePrize: (e) => qhakoCancel(e, ["of insufficient technology"]),
  invalidSMonster: (e) => qhakoCancel(e, ["that monster cannot be built"]),
  unProtected: (e) =>
    e.target
      ? qhakoCancel(e, [pName(fmtIsland(e.target)), " is under UN protection"])
      : null,
  spaceAbort: (e) =>
    e.comId === undefined
      ? null
      : [
          "Planned ",
          pCmd(getCmdName(e.comId)),
          " at ",
          pName(
            `Space${e.point && e.point !== "hidden" ? ` ${fmtPoint(e.point)}` : ""}`,
          ),
          ` was cancelled because ${spaceAbortReasons[e.detail ?? ""] ?? "it is not possible"}.`,
        ],
  noPresent: (e) =>
    e.comId === undefined
      ? null
      : [
          pCmd(getCmdName(e.comId)),
          " at ",
          qhakoPlace(e),
          " was cancelled because there is no such present.",
        ],
  meteoIntercepted: (e) =>
    e.landKind === undefined
      ? null
      : [
          "A ",
          pDis(e.detail === "huge" ? "huge meteor" : "meteor"),
          " fell toward the ",
          qhakoLand(e),
          " at ",
          qhakoPlace(e),
          ", but an invisible force made it explode in mid-air.",
        ],
  warpMeteor: (e) =>
    e.target && e.point !== undefined && e.point !== "hidden"
      ? [
          "Space warped at ",
          pName(`${fmtIsland(e.target)} ${fmtPoint(e.point)}`),
          " and a ",
          pBold("meteor"),
          " suddenly appeared. It seems to have come from ",
          pName(fmtIsland(e.island)),
          ".",
        ]
      : null,
  quakeTsunami: (e) => [
    "The earthquake on ",
    pName(fmtIsland(e.island)),
    " was centered offshore, causing a ",
    pDis("great tsunami"),
    "!",
  ],
  fireExtinguish: (e) =>
    e.landKind === undefined
      ? null
      : [
          "A fire broke out in the ",
          qhakoLand(e),
          " at ",
          qhakoPlace(e),
          ", but firefighters put it out in time.",
        ],
  pollution: (e) => {
    if (e.point === undefined) {
      return [
        pDis("Pollution"),
        " is spreading on ",
        pName(fmtIsland(e.island)),
        ".",
      ];
    }
    if (e.landKind === undefined) return null;
    return [
      "The ",
      qhakoLand(e),
      " at ",
      qhakoPlace(e),
      " was ",
      pDis("contaminated"),
      " and ruined.",
    ];
  },
  crime: (e) => [
    pDis("Crime"),
    " is rampant on ",
    pName(fmtIsland(e.island)),
    ".",
  ],
  bankruptcy: (e) => [
    "The bank at ",
    qhakoPlace(e),
    " went bankrupt and became wasteland.",
  ],
  bankBailout: (e) =>
    e.point === undefined || e.point === "hidden"
      ? [
          "A bank at ",
          pName(`${fmtIsland(e.island)} (?, ?)`),
          " nearly went bankrupt, but public funds saved it at half its size.",
        ]
      : [
          "The bank that nearly went bankrupt is at ",
          pName(fmtPoint(e.point)),
          ".",
        ],
  portClosed: (e) => [
    "The ",
    pBold(getLandName(lands.Port, 0)),
    " at ",
    qhakoPlace(e),
    " seems to have closed.",
  ],
  megaDegenerate: (e) =>
    e.landKind === undefined
      ? null
      : [
          "The ",
          qhakoLand(e),
          " at ",
          qhakoPlace(e),
          " reverted to a ",
          qhakoLandAfter(e),
          ".",
        ],
  hugeCityCollapse: (e) => qhakoEventTexts.megaDegenerate(e),
  hugeCityMerge: (e) =>
    e.landKind === undefined
      ? null
      : [
          "The area around the ",
          qhakoLand(e),
          " at ",
          qhakoPlace(e),
          " grew into a Huge City.",
        ],
  tcityUpgrade: (e) => [
    "The ",
    pBold(getLandName(lands.Tower, 200)),
    " at ",
    qhakoPlace(e),
    " grew into a ",
    pBold(getLandName(lands.Tcity, 200)),
    ".",
  ],
  tcityDowngrade: (e) => [
    "The ",
    pBold(getLandName(lands.Tcity, 200)),
    " at ",
    qhakoPlace(e),
    " was downgraded to a ",
    pBold(getLandName(lands.Tower, 200)),
    ".",
  ],
  tournament_lose: (e) => [
    pName(fmtIsland(e.island)),
    " was ",
    pBold("eliminated"),
    ".",
  ],
  tournament_lose_out: (e) => [
    pName(fmtIsland(e.island)),
    " ",
    pBold("failed to qualify"),
    ".",
  ],
  tournament_warp_to_flower: (e) => [
    "The warp device at ",
    qhakoPlace(e),
    " was removed outside the battle period, and flowers were planted.",
  ],
  flood: (e) => [
    "A ",
    pDis("flood"),
    " struck ",
    pName(fmtIsland(e.island)),
    " and its population fell.",
  ],
  drought: (e) => [
    "A ",
    pDis("drought"),
    " struck ",
    pName(fmtIsland(e.island)),
    " and caused various damage.",
  ],
  disasterMonument: (e) => [
    pName(fmtIsland(e.island)),
    " became Disaster King and received a disaster monument in memory of the many victims.",
  ],
  giftFound: (e) => {
    const gifts: Record<number, string> = {
      0: "A park was invited to",
      1: "A stadium fund was donated to",
      2: "A dome budget was approved on",
      3: "A casino will be built on",
      4: "An amusement park will be built on",
      5: "A school will be built on",
      6: "An airport will be built on",
      7: "A big city is rumored to be built on",
      8: "A zoo will be built on",
      10: "A pterosaur appeared at",
      11: "Drift ice appeared at",
      12: "The Couple Rocks appeared at",
      13: "Migrants from the continent arrived at",
    };
    const gift = gifts[e.amount ?? -1];
    return gift ? [`${gift} `, pName(fmtIsland(e.island)), "."] : null;
  },
  antiNukeBlock: (e) =>
    qhakoMissileAbort(e, ", but an intense anti-nuclear movement stopped it."),
  nukeNoBase: (e) =>
    qhakoMissileAbort(e, ", but there were not enough missile bases."),
  defenceDowngrade: (e) =>
    e.landKind === undefined
      ? null
      : [
          "--- The ",
          pBold(`S ${getLandName(e.landKind, e.landValue ?? 0)}`),
          " at ",
          qhakoPoint(e),
          ` was downgraded to a ${getLandName(e.landKind, e.landValue ?? 0)}.`,
        ],
  defenceUpgrade: (e) =>
    e.landKind === undefined
      ? null
      : [
          "--- The ",
          qhakoLand(e),
          " at ",
          qhakoPoint(e),
          ` was upgraded to an S ${getLandName(e.landKind, e.landValue ?? 0)}.`,
        ],
  missileReclaim: (e) =>
    e.landKind === undefined
      ? null
      : [
          "--- hit the ",
          qhakoLand(e),
          " at ",
          qhakoPoint(e),
          ". The area was raised.",
        ],
  missileNuke: (e) =>
    e.landKind === undefined
      ? null
      : [
          "The nuke hit the ",
          qhakoLand(e),
          " at ",
          qhakoPlace(e),
          " and damaged the surrounding area.",
        ],
  monsterMutateJibakurei: (e) =>
    e.monsterKind === undefined
      ? null
      : [
          "--- hit ",
          qhakoMonster(e),
          " at ",
          qhakoPoint(e),
          ". It collapsed, but could not rest in peace and became ",
          pBold(getMonsterName(15)),
          ".",
        ],
  bioMonsterMutate: (e) => {
    if (e.monsterKind === undefined || e.prevMonsterKind === undefined) {
      return null;
    }
    return [
      pBold(`Monster ${getMonsterName(e.prevMonsterKind)}`),
      " at ",
      qhakoPlace(e),
      " mutated into ",
      qhakoMonster(e),
      " due to contamination.",
    ];
  },
  refugeesRejected: (e) => [
    "Refugees drifted ashore on ",
    pName(fmtIsland(e.island)),
    ", but the island seems to have refused them.",
  ],
  dummyOrder: (e) =>
    e.comId === undefined
      ? null
      : [
          pCmd(getCmdName(e.comId)),
          " at ",
          qhakoPlace(e),
          " is a dummy order.",
        ],
  aidPresent: (e) =>
    e.target
      ? [
          pName(fmtIsland(e.island)),
          " gave a present to ",
          pName(fmtIsland(e.target)),
          ".",
        ]
      : null,
  spyFail: (e) =>
    e.target && e.comId !== undefined
      ? [
          pName(fmtIsland(e.island)),
          " attempted ",
          pCmd(getCmdName(e.comId)),
          " on ",
          pName(fmtIsland(e.target)),
          ", but failed and the agent was caught.",
        ]
      : null,
  spyAgent: (e) => {
    if (!e.target) return null;
    const work =
      e.amount === undefined || e.amount <= 0
        ? "earthquake"
        : e.amount === 1
          ? `chaff dispersal${e.point && e.point !== "hidden" ? ` at ${fmtPoint(e.point)}` : ""}`
          : "food arson";
    return [
      pName(fmtIsland(e.island)),
      " successfully carried out ",
      pCmd(`spy operation: ${work}`),
      " on ",
      pName(fmtIsland(e.target)),
      ".",
    ];
  },
  spyFoil: (e) => [
    "A large amount of chaff is drifting at ",
    qhakoPlace(e),
    "! Missiles cannot be intercepted within 2 hexes.",
  ],
  sss1: (e) => [
    pName(fmtIsland(e.island)),
    " activated the ",
    pBold("Super Shield System"),
    "!",
  ],
  sss2: (e) => [
    pName(fmtIsland(e.island)),
    " activated the ",
    pBold("Super Shield System 2"),
    "!",
  ],
  colonyDrop: (e) =>
    e.target
      ? [
          "The ",
          pBold("space colony"),
          " dropped by ",
          pName(fmtIsland(e.island)),
          " finally crashed into ",
          pName(fmtIsland(e.target)),
          ".",
        ]
      : null,
  sendSMonsterArrive: (e) =>
    e.target
      ? [
          "The monster sent by ",
          pName(fmtIsland(e.island)),
          " seems to have arrived at ",
          pName(fmtIsland(e.target)),
          "!",
        ]
      : null,
  possessDisarm: (e) => [
    pName(fmtIsland(e.island)),
    " disarmed and came under ",
    pBold("UN protection"),
    ".",
  ],
  monsterSplit: (e) => qhakoMonsterIs(e, " split in two."),
  deathtrapKill: (e) =>
    qhakoMonsterTrap(e, " went off, wiping it out without a trace!"),
  deathtrapDamage: (e) => qhakoMonsterTrap(e, " went off and damaged it!"),
  deathtrapResist: (e) =>
    qhakoMonsterTrap(
      e,
      " went off, but it trampled on as if nothing had happened!",
    ),
  warpMonsterMiss: (e) =>
    e.monsterKind === undefined && e.landKind === undefined
      ? null
      : [
          e.monsterKind === undefined ? qhakoLand(e) : qhakoMonster(e),
          ", which should have been warped away, ",
          pBold("came back again"),
          " to ",
          qhakoPlace(e),
          "!",
        ],
  monsterSelfDestruct: (e) =>
    e.monsterKind === undefined || e.landKind === undefined
      ? null
      : [
          qhakoMonster(e),
          " moved to the ",
          qhakoLand(e),
          " at ",
          qhakoPlace(e),
          ", suddenly swelled up and ",
          pBold("exploded!"),
        ],
  monsterMoneyDrop: (e) =>
    e.monsterKind === undefined ||
    e.landKind === undefined ||
    e.amount === undefined
      ? null
      : [
          "The ",
          qhakoLand(e),
          " at ",
          qhakoPlace(e),
          " was trampled by ",
          qhakoMonster(e),
          ", which dropped ",
          pBold(fmtMoney(e.amount)),
          ".",
        ],
  monsterVanish: (e) => qhakoMonsterIs(e, " seems to have vanished."),
  monsterWeaken: (e) => qhakoMonsterIs(e, " seems to have weakened."),
  monsterEatFood: (e) =>
    e.monsterKind === undefined || e.landKind === undefined
      ? null
      : [
          qhakoMonster(e),
          " moved to the ",
          qhakoLand(e),
          " at ",
          qhakoPlace(e),
          " and sucked up 5% of the island's food reserves",
          ...(e.amount === undefined ? [] : [` (${fmtFood(e.amount)})`]),
          ".",
        ],
  monsterMoveHidden: (e) =>
    e.monsterKind === undefined || e.landKind === undefined
      ? null
      : [
          "The ",
          qhakoLand(e),
          " at ",
          qhakoPlace(e),
          " was trampled by ",
          qhakoMonster(e),
          ".",
        ],
  osenMonsterMutate: (e) => qhakoEventTexts.bioMonsterMutate(e),
  monsterHeal: (e) =>
    qhakoMonsterIs(
      e,
      " seemed to concentrate, and its wounds healed before everyone's eyes.",
    ),
  kinoraDefeated: (e) => [
    pBold(`Monster ${getLandName(lands.KInora, 0)}`),
    " at ",
    qhakoPlace(e),
    " collapsed.",
  ],
  kinoraJump: (e) => [
    pBold(`Monster ${getLandName(lands.KInora, 0)}`),
    " jumped to ",
    qhakoPlace(e),
    " and crushed the surrounding hexes.",
  ],
  exchangeSellerAbandoned: (e) =>
    e.amount === undefined
      ? null
      : [
          `Trade #${e.amount} became void because `,
          pName(fmtIsland(e.island)),
          " was abandoned.",
        ],
  exchangeBidderAbandoned: (e) =>
    e.amount === undefined
      ? null
      : [
          `Trade #${e.amount} is open again because `,
          pName(fmtIsland(e.island)),
          " was abandoned.",
        ],
  exchangeExpired: (e) =>
    e.amount === undefined
      ? null
      : [`Trade #${e.amount} became void because there were no bids.`],
  exchangeSettled: (e) =>
    e.amount === undefined || !e.target || !e.trade || !e.tradeFor
      ? null
      : [
          `Trade #${e.amount} was settled: `,
          pName(e.detail === "merchant" ? e.island : fmtIsland(e.island)),
          " gives ",
          pBold(fmtTrade(e.trade)),
          " and ",
          pName(fmtIsland(e.target)),
          " gives ",
          pBold(fmtTrade(e.tradeFor)),
          ". ",
          pBold(e.detail === "manual" ? "(manual trade)" : "(automatic trade)"),
        ],
  exchangeDefault: (e) =>
    e.amount === undefined || !e.trade
      ? null
      : [
          `Trade #${e.amount}: `,
          pName(fmtIsland(e.island)),
          " turned out not to have ",
          pBold(fmtTrade(e.trade)),
          "! ",
          ...(e.penalty === undefined
            ? ["The trade did not take place."]
            : [
                "The Exchange Committee decided on ",
                pBold(`sanctions (${e.penalty})`),
                ".",
              ]),
        ],
  exchangePenaltyMonster: (e) =>
    e.amount === undefined
      ? null
      : [
          "As a sanction, the Exchange Committee sent ",
          pBold(`${e.amount} artificial monster(s)`),
          " to ",
          pName(fmtIsland(e.island)),
          ".",
        ],
  exchangePenaltyMonument: (e) =>
    e.amount === undefined
      ? null
      : [
          "As a sanction, the Exchange Committee dropped ",
          pBold(`${e.amount} monument(s)`),
          " on ",
          pName(fmtIsland(e.island)),
          ".",
        ],
};

type SubmapEvent = Extract<
  LogEvent,
  { kind: "qhako.oceanEvent" | "qhako.spaceEvent" }
>;

const submapArea = (e: SubmapEvent): string =>
  e.kind === "qhako.spaceEvent" ? "Space" : "Ocean";

const submapPlace = (e: SubmapEvent): LogPart =>
  pName(`${submapArea(e)}${e.point ? ` ${fmtPoint(e.point)}` : ""}`);

const submapMonster = (kind: number): LogPart =>
  pBold(`Monster ${getMonsterName(kind)}`);

const submapCancel = (e: SubmapEvent, reason: string): LogPart[] | null =>
  e.comId === undefined
    ? null
    : [
        "Planned ",
        pCmd(getCmdName(e.comId)),
        " on ",
        pName(fmtIsland(e.island)),
        ` was cancelled because ${reason}.`,
      ];

const submapLandIs = (e: SubmapEvent, ...text: LogPart[]): LogPart[] | null =>
  e.landKind === undefined
    ? null
    : [
        "The ",
        pBold(getLandName(e.landKind, e.landValue ?? 0, e.landOwner)),
        " at ",
        submapPlace(e),
        ...text,
      ];

const submapTrample = (e: SubmapEvent): LogPart[] | null =>
  e.monsterKind === undefined
    ? null
    : submapLandIs(
        e,
        " was destroyed without a trace by ",
        submapMonster(e.monsterKind),
        ".",
      );

/** Space and ocean sentences. Returns null for old logs that lack the required values. */
const submapEventTexts: Record<string, (e: SubmapEvent) => LogPart[] | null> = {
  noSpacePrize: (e) => submapCancel(e, "of insufficient technology"),
  solarWindAbort: (e) => submapCancel(e, "the solar wind is raging"),
  occupyFailed: (e) =>
    e.comId === undefined
      ? null
      : [
          "Planned ",
          pCmd(getCmdName(e.comId)),
          " at ",
          submapPlace(e),
          " failed because of resistance.",
        ],
  solarWindEnd: (e) => ["The solar wind in ", submapPlace(e), " subsided."],
  wideDamageSpaceVoid: (e) =>
    submapLandIs(e, " turned into ", pBold("void"), " in an instant."),
  wideDamageSpaceShatter: (e) =>
    submapLandIs(e, " was ", pBold("shattered"), " in an instant."),
  satelliteFall: (e) =>
    submapLandIs(e, " ran out of fuel and fell toward Earth."),
  spaceHugeMeteo: (e) =>
    submapLandIs(
      e,
      " saw space warp nearby, and a huge meteor suddenly appeared!",
    ),
  rebellion: (e) =>
    submapLandIs(e, " rose up all at once and became independent."),
  spaceMonsterTrample: submapTrample,
  monsterTrample: submapTrample,
  monsterCome: (e) =>
    e.monsterKind === undefined
      ? null
      : [submapMonster(e.monsterKind), " appeared at ", submapPlace(e), "!"],
  spaceMonsterCome: (e) =>
    e.monsterKind === undefined
      ? null
      : [
          submapMonster(e.monsterKind),
          " appeared at ",
          submapPlace(e),
          "! The ",
          pBold(
            getLandName(
              e.landKind ?? lands.SpaceCity,
              e.landValue ?? (e.landKind === undefined ? 100 : 0),
            ),
          ),
          " was destroyed without a trace.",
        ],
  monsterMove: (e) =>
    e.monsterKind === undefined
      ? null
      : [submapMonster(e.monsterKind), " moved to ", submapPlace(e), "."],
  spaceMonsterMove: (e) => submapEventTexts.monsterMove(e),
  monsterAttack: (e) =>
    e.monsterKind === undefined
      ? null
      : [
          submapMonster(e.monsterKind),
          " attacked ",
          pBold(fmtIsland(e.island)),
          " at ",
          submapPlace(e),
          ".",
        ],
  playerHit: (e) =>
    e.point
      ? [
          "--- fell near ",
          pBold(
            `${getLandName(lands.OceanPlayer, 0)} (${fmtIsland(e.island)})`,
          ),
          " at ",
          pName(fmtPoint(e.point)),
          ". Debris seems to have rained down.",
        ]
      : null,
};

function submapEventText(e: SubmapEvent): LogPart[] | null {
  const text = submapEventTexts[e.eventKey]?.(e);
  if (text) return text;
  if (
    (e.eventKey === "monsterHit" || e.eventKey === "monsterKilled") &&
    e.monsterKind !== undefined &&
    e.point
  ) {
    return [
      "--- hit ",
      pBold(getMonsterName(e.monsterKind)),
      " at ",
      pName(fmtPoint(e.point)),
      e.eventKey === "monsterHit" ? ". It roared in pain." : ". It collapsed.",
    ];
  }
  if (e.eventKey.startsWith("cmd_")) {
    const command = pCmd(getCmdName(Number(e.eventKey.slice(4))));
    return e.amount === undefined
      ? [
          pName(fmtIsland(e.island)),
          " carried out ",
          command,
          " at ",
          submapPlace(e),
          ".",
        ]
      : [
          pName(fmtIsland(e.island)),
          " sent ",
          pBold(fmtFood(e.amount)),
          " of food to space (",
          command,
          ").",
        ];
  }
  return null;
}

export const en = {
  code: "en",
  label: "English",
  dateLocale: "en-US",
  format: {
    islandName: fmtIsland,
    money: fmtMoney,
    publicMoney: (pm: PublicMoney | null): string | null => {
      if (!pm) return null;
      if (pm.kind === "exact") return fmtMoney(pm.value);
      if (pm.kind === "below") return `Est. < ${fmtMoney(pm.value)}`;
      return `Est. ${fmtMoney(pm.value)}`;
    },
    pop: fmtPop,
    popWithUnit: fmtPopWithUnit,
    food: fmtFood,
    ore: (v: number): string => `${fmtNum(v)} t`,
    oil: (v: number): string => `${fmtNum(v * 10000)} bbl`,
    arms: (v: number): string => `${fmtNum(v * 10000)} t`,
    area: fmtArea,
    tree: fmtTree,
    seasonMonth: (month: number): string => {
      const names = [
        "",
        "January",
        "February",
        "March",
        "April",
        "May",
        "June",
        "July",
        "August",
        "September",
        "October",
        "November",
        "December",
      ];
      return names[month] ?? `Month ${month}`;
    },
    scale: (v: number): string => (v > 0 ? `${fmtNum(v * 1000)} jobs` : "None"),
    remainingTime: (days, hours, minutes, seconds) =>
      `(${days}d ${hours}h ${minutes}m ${seconds}s left)`,
    turn: (n) => `Turn ${n}`,
    turnPrize: (turnNum) => `Turn ${turnNum} ${prizes[0]}`,
    commandWithCost: (name, cost) => {
      if (cost === 0) return `${name} (Free)`;
      if (cost < 0) return `${name} (${fmtFood(-cost)})`;
      return `${name} (${fmtMoney(cost)})`;
    },
    missileArg: (arg) => (arg > 0 ? `${arg} shots` : "Unlimited"),
    budget: (amount) => `Budget ${fmtMoney(amount)}`,
    repeatCount: (n) => `${n}x`,
    baseAlt: (level, exp) => `Missile Base (Lv ${level} / EXP ${exp})`,
    sbaseAlt: (level, exp) => `Seabed Base (Lv ${level} / EXP ${exp})`,
    forestAlt: (value) => (value > 0 ? `Forest (${fmtTree(value)})` : "Forest"),
    townAlt: (label, value) => `${label} (${fmtPopWithUnit(value)})`,
    mountainMineAlt: (value) => `Mountain (Mine: ${fmtNum(value * 1000)} jobs)`,
    facilityAlt: (label, value) => `${label} (${fmtNum(value * 1000)} jobs)`,
    monsterAlt: (name, hp) => `Monster ${name} (HP ${hp})`,
  },
  commands,
  lands: {
    name: getLandName,
    symbol: getLandSymbol,
    seaShallowAlt: "Sea (Shallows)",
  },
  monsters,
  monuments,
  monumentFallback,
  prizes,
  errors,
  logs: {
    "command.cancel.noMoney": (e) => [
      pCmd(getCmdName(e.comId)),
      " scheduled on ",
      pName(fmtIsland(e.island)),
      " was cancelled due to insufficient funds.",
    ],
    "command.cancel.noWeapon": (e) => {
      const purposes = {
        missile: "to launch the missile",
        colony: "to drop the colony",
        monster: "to build the monster",
      };
      return [
        pCmd(getCmdName(e.comId)),
        " scheduled on ",
        pName(fmtIsland(e.island)),
        ` was cancelled due to insufficient weapons ${purposes[e.purpose]}.`,
      ];
    },
    "command.cancel.noFood": (e) => [
      pCmd(getCmdName(e.comId)),
      " scheduled on ",
      pName(fmtIsland(e.island)),
      " was cancelled due to insufficient food.",
    ],
    "command.cancel.landFail": (e) => [
      pCmd(getCmdName(e.comId)),
      " scheduled on ",
      pName(fmtIsland(e.island)),
      " was cancelled because ",
      pName(fmtPoint(e.point)),
      " was ",
      pBold(getLandName(e.landKind, e.landValue, e.landOwner)),
      ".",
    ],
    "command.cancel.noLandAround": (e) => [
      pCmd(getCmdName(e.comId)),
      " scheduled on ",
      pName(fmtIsland(e.island)),
      ` was cancelled because there was no ${e.requiredTerrain === "sea" ? "sea" : "land"} around `,
      pName(fmtPoint(e.point)),
      ".",
    ],
    "command.cancel.noTargetPeople": (e) => [
      pCmd(getCmdName(e.comId)),
      " scheduled on ",
      pName(fmtIsland(e.island)),
      " was cancelled because no inhabitants were found on the target island.",
    ],
    "command.cancel.noTarget": (e) => [
      pCmd(getCmdName(e.comId)),
      " scheduled on ",
      pName(fmtIsland(e.island)),
      " was cancelled because the target island was not found.",
    ],
    "command.cancel.noMonster": (e) => [
      pCmd(getCmdName(e.comId)),
      " scheduled on ",
      pName(fmtIsland(e.island)),
      " was cancelled because there was no suitable monster.",
    ],
    "command.cancel.maxLevel": (e) => [
      pCmd(getCmdName(e.comId)),
      " scheduled on ",
      pName(fmtIsland(e.island)),
      " was cancelled because it is already at maximum level.",
    ],
    "command.landSuccess": (e) => {
      const ptStr =
        e.point === "hidden"
          ? " (?, ?)"
          : e.point !== undefined
            ? ` ${fmtPoint(e.point)}${e.undergroundPoint ? ` underground ${fmtPoint(e.undergroundPoint)}` : ""}`
            : "";
      const labelMap: Record<string, string> = {
        autoCut: "Auto-Logging",
        fujiBuild: "Mt. Fuji Construction",
        sellFish: "Fish Sale",
        aquaculture: "Aquaculture Setup",
        warpDest: "Warp Receiver Construction",
        underseaFireStation: "Undersea Fire Station Construction",
        rocketPad: "Rocket Pad Construction",
        underseaDeathtrap: "Undersea Deathtrap Construction",
        ugCity: "Underground City Construction",
        ugFarm: "Underground Farm Construction",
        ugFactory: "Underground Factory Construction",
        ugBase: "Underground Missile Base Construction",
        ugOilFactory: "Underground Synthetic Oil Factory Construction",
      };
      const cmdLabel =
        (e.labelKey ? labelMap[e.labelKey] : undefined) ?? getCmdName(e.comId);
      return [
        pCmd(cmdLabel),
        " was carried out on ",
        pName(`${fmtIsland(e.island)}${ptStr}`),
        e.labelKey === "fujiBuild"
          ? ". The surrounding ground suddenly rose and formed Mt. Fuji."
          : ".",
      ];
    },
    "command.plantPublic": (e) => [
      "It seems ",
      pBold("forests"),
      " on ",
      pName(fmtIsland(e.island)),
      " have grown a little.",
    ],
    "command.maizo": (e) => [
      "During ",
      pCmd(getCmdName(e.comId)),
      " on ",
      pName(fmtIsland(e.island)),
      ", ",
      pBold(`${fmtMoney(e.amount)} of buried treasure`),
      " was discovered!",
    ],
    "command.gold": (e) => [
      "A gold vein was discovered during ",
      pCmd(getCmdName(e.comId)),
      " on ",
      pName(fmtIsland(e.island)),
      ", yielding ",
      pBold(`${fmtMoney(e.amount)} worth of gold`),
      "!",
    ],
    "command.oilFound": (e) => [
      pCmd(getCmdName(e.comId)),
      " with a budget of ",
      pBold(fmtMoney(e.budget)),
      " on ",
      pName(`${fmtIsland(e.island)} ${fmtPoint(e.point)}`),
      " ",
      pBold("struck an oil field!"),
    ],
    "command.oilNotFound": (e) => [
      pCmd(getCmdName(e.comId)),
      " with a budget of ",
      pBold(fmtMoney(e.budget)),
      " on ",
      pName(`${fmtIsland(e.island)} ${fmtPoint(e.point)}`),
      " found no oil.",
    ],
    "command.onsenFound": (e) => [
      pCmd(getCmdName(e.comId)),
      " with a budget of ",
      pBold(fmtMoney(e.budget)),
      " on ",
      pName(`${fmtIsland(e.island)} ${fmtPoint(e.point)}`),
      " ",
      pBold("struck a hot spring!"),
    ],
    "command.onsenNotFound": (e) => [
      pCmd(getCmdName(e.comId)),
      " with a budget of ",
      pBold(fmtMoney(e.budget)),
      " on ",
      pName(`${fmtIsland(e.island)} ${fmtPoint(e.point)}`),
      " found no hot spring and turned the area into wasteland.",
    ],
    "command.searchResult": (e) => {
      const suffixMap: Record<string, string> = {
        gold: " discovered a gold vein.",
        copper: " discovered a copper vein.",
        coal: " discovered a coal seam.",
        onsen: " discovered a hot spring.",
        groundwater: " hit groundwater and turned the area into shallows.",
        monster: " unearthed an ancient monster!",
        none: " found nothing and turned the area into wasteland.",
      };
      return [
        pCmd(getCmdName(e.comId)),
        " with a budget of ",
        pBold(fmtMoney(e.budget)),
        " on ",
        pName(`${fmtIsland(e.island)} ${fmtPoint(e.point)}`),
        suffixMap[e.outcome] ??
          " found nothing and turned the area into wasteland.",
      ];
    },
    "command.dbaseSelfDestructSet": (e) => [
      "The ",
      pBold("self-destruct device was armed"),
      " on ",
      pBold(getLandName(e.landKind, e.landValue)),
      " at ",
      pName(`${fmtIsland(e.island)} ${fmtPoint(e.point)}`),
      ".",
    ],
    "command.monumentLaunch": (e) => [
      "The ",
      pBold(getLandName(e.landKind, e.landValue)),
      " at ",
      pName(`${fmtIsland(e.island)} ${fmtPoint(e.point)}`),
      " ",
      pBold("launched with a thunderous roar"),
      "!",
    ],
    "command.sendMonster": (e) => [
      pName(fmtIsland(e.island)),
      " built an ",
      pBold("artificial monster"),
      " and sent it to ",
      pName(fmtIsland(e.target)),
      ".",
    ],
    "command.sendMonsterArrive": (e) => [
      "The monster sent by ",
      pName(fmtIsland(e.island)),
      " appears to have arrived at ",
      pName(fmtIsland(e.target)),
      "!!",
    ],
    "command.sellFood": (e) => [
      pName(fmtIsland(e.island)),
      " carried out ",
      pCmd(getCmdName(e.comId)),
      " for ",
      pBold(fmtFood(e.amount)),
      ".",
    ],
    "command.aid": (e) => [
      pName(fmtIsland(e.island)),
      " carried out ",
      pCmd(getCmdName(e.comId)),
      " of ",
      pBold(e.resource === "food" ? fmtFood(e.amount) : fmtMoney(e.amount)),
      " to ",
      pName(fmtIsland(e.target)),
      ".",
    ],
    "command.giveup": (e) => [
      pName(fmtIsland(e.island)),
      " was abandoned and became ",
      pBold("uninhabited"),
      ".",
    ],
    "missile.noBase": (e) => [
      pCmd(getCmdName(e.comId)),
      " scheduled on ",
      pName(fmtIsland(e.island)),
      " could not run because it ",
      pBold("has no missile base"),
      ".",
    ],
    "missile.outOfBounds": (e) => [
      ...missilePrefix(e.island, e.target, e.point, e.comId),
      ", and it appears to have fallen into the ",
      pBold("outer sea"),
      ".",
    ],
    "missile.caught": (e) => [
      ...missilePrefix(e.island, e.target, e.point, e.comId),
      ", but it was intercepted by a force field above ",
      pName(fmtPoint(e.targetPoint)),
      " and ",
      pBold("exploded mid-air"),
      ".",
    ],
    "missile.noDamage": (e) => [
      ...missilePrefix(e.island, e.target, e.point, e.comId),
      ", and landed in ",
      pBold(getLandName(e.landKind, e.landValue, e.landOwner)),
      " at ",
      pName(fmtPoint(e.targetPoint)),
      " causing no damage.",
    ],
    "missile.ldMountain": (e) => {
      const lName = getLandName(e.landKind, e.landValue);
      return [
        ...missilePrefix(e.island, e.target, e.point, e.comId),
        " and hit ",
        pBold(lName),
        " at ",
        pName(fmtPoint(e.targetPoint)),
        ". The ",
        pBold(lName),
        " was blown away and turned into wasteland.",
      ];
    },
    "missile.ldSbase": (e) => {
      const lName = getLandName(e.landKind, e.landValue);
      return [
        ...missilePrefix(e.island, e.target, e.point, e.comId),
        " and detonated underwater at ",
        pName(fmtPoint(e.targetPoint)),
        ", obliterating the ",
        pBold(lName),
        " there.",
      ];
    },
    "missile.ldMonster": (e) => {
      const mName = getMonsterName(e.monsterKind);
      return [
        ...missilePrefix(e.island, e.target, e.point, e.comId),
        " and struck ",
        pBold(mName),
        " at ",
        pName(fmtPoint(e.targetPoint)),
        ". The land sank beneath the sea along with ",
        pBold(`Monster ${mName}`),
        ".",
      ];
    },
    "missile.ldSea": (e) => [
      ...missilePrefix(e.island, e.target, e.point, e.comId),
      " and struck ",
      pBold(getLandName(e.landKind, e.landValue, e.landOwner)),
      " at ",
      pName(fmtPoint(e.targetPoint)),
      ", gouging out the seabed.",
    ],
    "missile.ldLand": (e) => [
      ...missilePrefix(e.island, e.target, e.point, e.comId),
      " and struck ",
      pBold(getLandName(e.landKind, e.landValue, e.landOwner)),
      " at ",
      pName(fmtPoint(e.targetPoint)),
      ". The land sank beneath the sea.",
    ],
    "missile.waste": (e) => [
      ...missilePrefix(e.island, e.target, e.point, e.comId),
      ", and fell on ",
      pBold(getLandName(e.landKind, e.landValue, e.landOwner)),
      " at ",
      pName(fmtPoint(e.targetPoint)),
      ".",
    ],
    "missile.monsterHard": (e) => [
      ...missilePrefix(e.island, e.target, e.point, e.comId),
      " and hit ",
      pBold(`Monster ${getMonsterName(e.monsterKind)}`),
      " at ",
      pName(fmtPoint(e.targetPoint)),
      ", but it had no effect due to hardened armor.",
    ],
    "missile.monsterKill": (e) => {
      const label = `Monster ${getMonsterName(e.monsterKind)}`;
      return [
        ...missilePrefix(e.island, e.target, e.point, e.comId),
        " and hit ",
        pBold(label),
        " at ",
        pName(fmtPoint(e.targetPoint)),
        ". ",
        pBold(label),
        " collapsed and was defeated!",
      ];
    },
    "missile.monsterDamage": (e) => {
      const label = `Monster ${getMonsterName(e.monsterKind)}`;
      return [
        ...missilePrefix(e.island, e.target, e.point, e.comId),
        " and hit ",
        pBold(label),
        " at ",
        pName(fmtPoint(e.targetPoint)),
        ". ",
        pBold(label),
        " roared in pain.",
      ];
    },
    "missile.hit": (e) => [
      ...missilePrefix(e.island, e.target, e.point, e.comId),
      " and struck ",
      pBold(getLandName(e.landKind, e.landValue, e.landOwner)),
      " at ",
      pName(fmtPoint(e.targetPoint)),
      e.revertedLandKind !== undefined
        ? `, damaging the area and reverting it to a ${getLandName(e.revertedLandKind, e.revertedLandValue ?? 0)}.`
        : e.survived
          ? ", damaging the area."
          : ", devastating the area.",
    ],
    "missile.trumpFlip": (e) => [
      ...missilePrefix(e.island, e.target, e.point, e.comId),
      " and struck ",
      pBold(getLandName(lands.Trump, 0)),
      " at ",
      pName(fmtPoint(e.targetPoint)),
      ", flipping it over to reveal ",
      pBold(getLandName(lands.Trump, e.cardNumber)),
      ".",
    ],
    "missile.monsterMoney": (e) => [
      "The remains of ",
      pBold(`Monster ${getMonsterName(e.monsterKind)}`),
      " fetched ",
      pBold(fmtMoney(e.amount)),
      ".",
    ],
    "missile.refugees": (e) => [
      pBold(`${fmtPopWithUnit(e.amount)} refugees`),
      " drifted ashore onto ",
      pName(fmtIsland(e.island)),
      " and were warmly welcomed.",
    ],
    "growth.dbaseSelfDestruct": (e) => [
      "The ",
      pBold(getLandName(e.landKind, e.landValue)),
      " at ",
      pName(`${fmtIsland(e.island)} ${fmtPoint(e.point)}`),
      " ",
      pDis("self-destructed!!"),
    ],
    "growth.oilIncome": (e) =>
      e.unit === "oil"
        ? [
            "The ",
            pBold(getLandName(e.landKind, e.landValue)),
            " on ",
            pName(fmtIsland(e.island)),
            " yielded ",
            pBold(`${fmtNum(e.amount * 10000)} bbl`),
            " in revenue.",
          ]
        : [
            "The ",
            pBold(getLandName(e.landKind, e.landValue)),
            " at ",
            pName(`${fmtIsland(e.island)} ${fmtPoint(e.point)}`),
            " yielded ",
            pBold(fmtMoney(e.amount)),
            " in revenue.",
          ],
    "growth.oilDry": (e) => [
      "The ",
      pBold(getLandName(e.landKind, e.landValue)),
      " at ",
      pName(`${fmtIsland(e.island)} ${fmtPoint(e.point)}`),
      " appears to have run dry.",
    ],
    "growth.slum": (e) => [
      "The ",
      pBold(getLandName(e.landKind, e.landValue)),
      " at ",
      pName(`${fmtIsland(e.island)} ${fmtPoint(e.point)}`),
      " turned into a ",
      pDis("slum"),
      " due to poverty.",
    ],
    "growth.monsterDbaseTrigger": (e) => {
      const lName = getLandName(e.landKind, e.landValue);
      return [
        pBold(`Monster ${getMonsterName(e.monsterKind)}`),
        " reached the ",
        pBold(lName),
        " at ",
        pName(`${fmtIsland(e.island)} ${fmtPoint(e.point)}`),
        ", ",
        pBold(`triggering the ${lName}'s self-destruct!!`),
      ];
    },
    "growth.monsterTrample": (e) => [
      "The ",
      pBold(getLandName(e.landKind, e.landValue, e.landOwner)),
      " at ",
      pName(`${fmtIsland(e.island)} ${fmtPoint(e.point)}`),
      " was trampled by ",
      pBold(`Monster ${getMonsterName(e.monsterKind)}`),
      ".",
    ],
    "disaster.fire": (e) => [
      "The ",
      pBold(getLandName(e.landKind, e.landValue)),
      " at ",
      pName(`${fmtIsland(e.island)} ${fmtPoint(e.point)}`),
      " was destroyed by ",
      pDis("fire"),
      ".",
    ],
    "wideDamage.vanish": (e) => [
      "The ",
      pBold(getLandName(e.landKind, e.landValue, e.landOwner)),
      " at ",
      pName(`${fmtIsland(e.island)} ${fmtPoint(e.point)}`),
      " vanished without a trace.",
    ],
    "wideDamage.monsterSink": (e) => [
      "The land at ",
      pName(`${fmtIsland(e.island)} ${fmtPoint(e.point)}`),
      " sank along with ",
      pBold(`Monster ${getMonsterName(e.monsterKind)}`),
      ".",
    ],
    "wideDamage.sink": (e) => [
      "The ",
      pBold(getLandName(e.landKind, e.landValue, e.landOwner)),
      " at ",
      pName(`${fmtIsland(e.island)} ${fmtPoint(e.point)}`),
      " ",
      pBold("sank"),
      " into the sea.",
    ],
    "wideDamage.monsterBlown": (e) => [
      pBold(`Monster ${getMonsterName(e.monsterKind)}`),
      " at ",
      pName(`${fmtIsland(e.island)} ${fmtPoint(e.point)}`),
      " was blown away.",
    ],
    "wideDamage.waste": (e) => [
      "The ",
      pBold(getLandName(e.landKind, e.landValue, e.landOwner)),
      " at ",
      pName(`${fmtIsland(e.island)} ${fmtPoint(e.point)}`),
      " turned into ",
      pBold("wasteland"),
      " in an instant.",
    ],
    "disaster.earthquakeStart": (e) => [
      "A massive ",
      pDis("earthquake"),
      " struck ",
      pName(fmtIsland(e.island)),
      "!!",
      ...(e.point
        ? [" The epicenter appears to be near ", pName(fmtPoint(e.point)), "."]
        : []),
    ],
    "disaster.earthquakeHit": (e) => [
      "The ",
      pBold(getLandName(e.landKind, e.landValue)),
      " at ",
      pName(`${fmtIsland(e.island)} ${fmtPoint(e.point)}`),
      e.damaged ? " was damaged by the " : " was destroyed by the ",
      pDis("earthquake"),
      ".",
    ],
    "disaster.starvationStart": (e) => [
      pName(fmtIsland(e.island)),
      " is suffering from a ",
      pDis("food shortage"),
      "!!",
    ],
    "disaster.starvationHit": (e) => {
      const lName = getLandName(e.landKind, e.landValue);
      if (e.revertedLandKind !== undefined) {
        const revertedName = getLandName(
          e.revertedLandKind,
          e.revertedLandValue ?? 0,
        );
        return [
          pBold("Starving citizens raided"),
          " the ",
          pBold(lName),
          " at ",
          pName(`${fmtIsland(e.island)} ${fmtPoint(e.point)}`),
          ", reverting it to ",
          pBold(revertedName),
          ".",
        ];
      }
      return [
        pBold("Starving citizens raided"),
        " the ",
        pBold(lName),
        " at ",
        pName(`${fmtIsland(e.island)} ${fmtPoint(e.point)}`),
        ", destroying it.",
      ];
    },
    "disaster.tsunamiStart": (e) => [
      "A ",
      pDis("tsunami"),
      " struck near ",
      pName(fmtIsland(e.island)),
      "!!",
    ],
    "disaster.tsunamiHit": (e) => [
      "The ",
      pBold(getLandName(e.landKind, e.landValue)),
      " at ",
      pName(`${fmtIsland(e.island)} ${fmtPoint(e.point)}`),
      e.damaged ? " was damaged by the " : " collapsed under the ",
      pDis("tsunami"),
      ".",
    ],
    "disaster.monsterAppear": (e) => [
      pBold(`Monster ${getMonsterName(e.monsterKind)}`),
      " appeared on ",
      pName(fmtIsland(e.island)),
      "!! The ",
      pBold(getLandName(e.landKind, e.landValue)),
      " at ",
      pName(fmtPoint(e.point)),
      " was trampled.",
    ],
    "disaster.falldownStart": (e) => [
      pDis("Land subsidence"),
      " occurred on ",
      pName(fmtIsland(e.island)),
      "!!",
    ],
    "disaster.falldownHit": (e) => [
      "The ",
      pBold(getLandName(e.landKind, e.landValue)),
      " at ",
      pName(`${fmtIsland(e.island)} ${fmtPoint(e.point)}`),
      " sank into the sea.",
    ],
    "disaster.typhoonStart": (e) => [
      "A ",
      pDis("typhoon"),
      " made landfall on ",
      pName(fmtIsland(e.island)),
      "!!",
    ],
    "disaster.typhoonHit": (e) => {
      const verb =
        e.outcome === "destroyed"
          ? " was destroyed by the "
          : e.outcome === "damaged"
            ? " was damaged by the "
            : e.outcome === "shipwrecked"
              ? " was shipwrecked by the "
              : " was blown away by the ";
      return [
        "The ",
        pBold(getLandName(e.landKind, e.landValue, e.landOwner)),
        " at ",
        pName(`${fmtIsland(e.island)} ${fmtPoint(e.point)}`),
        verb,
        pDis("typhoon"),
        ".",
      ];
    },
    "disaster.hugeMeteo": (e) => [
      "A ",
      pDis("giant meteor"),
      " fell on ",
      pName(`${fmtIsland(e.island)} ${fmtPoint(e.point)}`),
      "!!",
    ],
    "disaster.bigMissile": (e) => [
      pBold("Something colossal"),
      " fell on ",
      pName(`${fmtIsland(e.island)} ${fmtPoint(e.point)}`),
      "!!",
    ],
    "disaster.meteoSea": (e) => [
      "A ",
      pDis("meteor"),
      " fell into the ",
      pBold(getLandName(e.landKind, e.landValue)),
      " at ",
      pName(`${fmtIsland(e.island)} ${fmtPoint(e.point)}`),
      ".",
    ],
    "disaster.meteoMountain": (e) => {
      const lName = getLandName(e.landKind, e.landValue);
      return [
        "A ",
        pDis("meteor"),
        " fell on the ",
        pBold(lName),
        " at ",
        pName(`${fmtIsland(e.island)} ${fmtPoint(e.point)}`),
        ", blowing the ",
        pBold(lName),
        " away.",
      ];
    },
    "disaster.meteoSbase": (e) => {
      const lName = getLandName(e.landKind, e.landValue);
      return [
        "A ",
        pDis("meteor"),
        " fell on the ",
        pBold(lName),
        " at ",
        pName(`${fmtIsland(e.island)} ${fmtPoint(e.point)}`),
        ", destroying it.",
      ];
    },
    "disaster.meteoMonster": (e) => {
      const label = `Monster ${getMonsterName(e.monsterKind)}`;
      return [
        "A ",
        pDis("meteor"),
        " fell at ",
        pName(`${fmtIsland(e.island)} ${fmtPoint(e.point)}`),
        " where ",
        pBold(label),
        " stood, sinking the land along with ",
        pBold(label),
        ".",
      ];
    },
    "disaster.meteoShallow": (e) => [
      "A ",
      pDis("meteor"),
      " fell at ",
      pName(`${fmtIsland(e.island)} ${fmtPoint(e.point)}`),
      ", gouging out the seabed.",
    ],
    "disaster.meteoLand": (e) => [
      "A ",
      pDis("meteor"),
      " fell on the ",
      pBold(getLandName(e.landKind, e.landValue, e.landOwner)),
      " at ",
      pName(`${fmtIsland(e.island)} ${fmtPoint(e.point)}`),
      ", submerging the area.",
    ],
    "disaster.eruptionStart": (e) =>
      e.landKind !== undefined
        ? [
            "A ",
            pDis(e.reEruption ? "volcano re-erupted" : "volcano erupted"),
            " at ",
            pName(`${fmtIsland(e.island)} ${fmtPoint(e.point)}`),
            ", turning the ",
            pBold(getLandName(e.landKind, e.landValue ?? 0, e.landOwner)),
            " into a ",
            pBold("Mountain"),
            ".",
          ]
        : [
            "A ",
            pDis(e.reEruption ? "volcano re-erupted" : "volcano erupted"),
            " at ",
            pName(`${fmtIsland(e.island)} ${fmtPoint(e.point)}`),
            ", forming a ",
            pBold("Mountain"),
            ".",
          ],
    "disaster.eruptionLand": (e) => [
      "The ",
      pBold(getLandName(e.landKind, e.landValue, e.landOwner)),
      " at ",
      pName(`${fmtIsland(e.island)} ${fmtPoint(e.point)}`),
      " became land due to the ",
      pDis("eruption"),
      ".",
    ],
    "disaster.eruptionShallow": (e) => [
      "The ",
      pBold(getLandName(e.landKind, e.landValue, e.landOwner)),
      " at ",
      pName(`${fmtIsland(e.island)} ${fmtPoint(e.point)}`),
      " rose into shallows due to the ",
      pDis("eruption"),
      ".",
    ],
    "disaster.eruptionDamage": (e) => [
      "The ",
      pBold(getLandName(e.landKind, e.landValue, e.landOwner)),
      " at ",
      pName(`${fmtIsland(e.island)} ${fmtPoint(e.point)}`),
      " was destroyed by the ",
      pDis("eruption"),
      ".",
    ],
    "island.prize": (e) => {
      const label =
        e.turnPrize !== undefined
          ? `Turn ${e.turnPrize} ${prizes[0]}`
          : (prizes[e.prizeKind] ?? "");
      return [pName(fmtIsland(e.island)), " won the ", pBold(label), "."];
    },
    "island.dead": (e) => [
      pName(fmtIsland(e.island)),
      " lost all its people and became ",
      pBold("uninhabited"),
      ".",
    ],
    "qhako.event": (e) => {
      const labels: Record<string, string> = {
        game_end: "Game Ended (Champion Decided)",
        survival_sink: "Survival Sinking",
        survival_win: "Survival Victory",
        tournament_win: "Tournament Victory",
        tournament_advance: "Tournament Round Advanced",
        tournament_consolation: "Tournament Consolation Revival",
        tournament_lose_out: "Eliminated from Tournament",
        greatHarvest: "Bumper Harvest",
        goodHarvest: "Good Harvest",
        badHarvest: "Poor Harvest",
        flood: "Flood",
        drought: "Drought",
        rainForestGrowth: "Rain-Nourished Forests",
        pollution: "Industrial Pollution",
        crime: "Crime Wave",
        redTideStart: "Red Tide Outbreak",
        redTide: "Red Tide",
        quake4hex: "Wide-Area Earthquake",
        giftFound: "Gift Discovered",
        pollutionChain: "Pollution Spread",
        bankruptcy: "Bank Bankruptcy",
        bankBailout: "Bank Bailout",
        portClosed: "Port Closure",
        onsenEvent: "Hot Spring Shift",
        emigration: "Emigration",
        refugeesRejected: "Refused Refugees",
        aidPresent: "Present Gifted",
        noPresent: "Cancelled (Present Not in Inventory)",
        fireExtinguish: "Fire Extinguished",
        megaMerge: "Merged into Giant Facility",
        megaDegenerate: "Giant Facility Degenerated",
        hugeCityMerge: "Developed into Huge City",
        hugeCityCollapse: "Huge City Collapsed",
        goldMonumentIncome: "Pure Gold Monument Income",
        tcityUpgrade: "Commercial City Developed",
        tcityDowngrade: "Commercial City Downgraded",
        colonyDrop: "Colony Drop",
        colonyLaunch: "Space Colony Descent Started",
        colonySssDefend: "SSS Colony Defense",
        spyAgent: "Spy Operation",
        deathtrapKill: "Deathtrap Monster Kill",
        unMonsterKill: "UN Monster Extermination",
        monsterHeal: "Monster Full Recovery",
        warpMonster: "Monster Warped",
        warpMonsterEnter: "Monster Sucked into Warp",
        warpMonsterMiss: "Monster Warp Failed",
        warpMeteor: "Meteor Warped",
        warpMeteorEnter: "Meteor Fell into Warp Device",
        monsEvo: "Pet Monster Evolved",
        monsEvoFail: "Pet Monster Evolution Failed",
        specialSpp: "Monster-Hunter Auto SPP Strike",
        exchangePenaltyMissile: "Exchange Committee Penalty Strike",
        exchangeSellerAbandoned: "Exchange Listing Abandoned by Seller",
        exchangeBidderAbandoned: "Exchange Bid Abandoned by Bidder",
        exchangeDefault: "Exchange Default Penalty",
        exchangeSettled: "Exchange Trade Settled",
        exchangeExpired: "Exchange Listing Expired",
        surrender: "Surrender (Reparations Paid)",
        antiNukeBlock: "Nuclear Launch Blocked by Anti-Nuke Movement",
        allyAttackBlocked: "Friendly-Fire Attack Cancelled",
        expoAward: "Prosperity Milestone Expo Gift",
        expoAward30: "300K Pop Milestone Expo Gift",
        expoAward50: "500K Pop Milestone Expo Gift",
        expoAward100: "1M Pop Milestone Expo Gift",
        expoAward150: "1.5M Pop Milestone Expo Gift",
        quakeTsunami: "Quake-Triggered Megatsunami",
        dummyOrder: "Dummy Order Executed",
        weatherAbort: "Cancelled due to bad weather",
        colonySss1: "Colony Drop (SSS1 Defense)",
        colonySss2: "Colony Drop (SSS2 Defense)",
        fireAutoRecover: "Auto-Rebuild Fire Station Scheduled",
        meteoIntercepted: "Meteor Intercepted",
        sss1: "Super Shield System 1 Activated",
        sss2: "Super Shield System 2 Activated",
        sss2Blocked: "Attack Blocked by SSS2",
        attackRestricted: "Cancelled (Attack Restriction Period)",
        bfTargetBlocked: "Cancelled (Battle Field Target Restricted)",
        unProtected: "Protected by UN Forces",
        stCaughtReveal: "Stealth Missile Origin Revealed",
        monsterCounterHugeMeteo: "Monster Counterattack (Huge Meteor)",
        monsterCounterMeteo: "Monster Counterattack (Meteor)",
        balloonMeteo: "Sea Balloon Popped (Meteor Summoned)",
        spyFail: "Spy Mission Failed",
        spyArson: "Spy Arson Attack",
        spyFoil: "Spy Aluminum Foil Jamming",
        reconBase: "Recon Discovered Missile Base",
        reconSpot: "Recon Scouted Area",
        reconHaribote: "Recon Discovered Fake Defence",
        reconHariboteInora: "Recon Discovered Haribote Inora",
        noSpacePrize: "Aborted (No Space Prize)",
        invalidSMonster: "Aborted (Invalid S-Monster)",
        sendSMonsterArrive: "S-Monster Arrived",
        manipulateMonster: "Monster Manipulated",
        manipulateMonsterST: "Stealth Monster Manipulation",
        possessDisarm: "Occupation Disarmed",
        unShipKill: "Hostile Ship Destroyed by UN Forces",
        shipWreck: "Ship Wrecked by Storm",
        kinoraDefeated: "K-Inora Defeated",
        kinoraJump: "K-Inora Jumped",
        kinoraFly: "K-Inora Flew to Another Island",
        kinoraArrive: "K-Inora Arrived",
        defenceDowngrade: "Defense Facility Downgraded",
        defenceUpgrade: "Defense Facility Upgraded",
        warpMissile: "Missile Hit Warp Device",
        warpMissileArrive: "Warped Missile Appeared",
        missileReclaim: "Reclamation Missile Landed",
        missileNuke: "Nuclear Missile Detonated",
        bioMissileHit: "Bio Missile Contaminated Soil",
        monsterMutateJibakurei: "Inora Ghost Mutated into Jibakurei",
        goldMonumentSpawn: "Gold Ghost Defeated (Pure Gold Monument)",
        bioMonsterMutate: "Monster Mutated by Bio Missile",
        pirateSurrender: "Pirate Ship Surrendered",
        missileShipSink: "Ship Sunk by Missile",
        missileShipDamage: "Ship Damaged by Missile",
        missileBankReward: "Drifted Funds from Destroyed Bank",
        monsterSplit: "Monster Split",
        deathtrapResist: "Deathtrap Resisted by Monster",
        deathtrapDamage: "Deathtrap Damaged Monster",
        monsterSelfDestruct: "Monster Self-Destruct",
        monsterMoneyDrop: "Monster Dropped Funds",
        monsterVanish: "Monster Vanished Naturally",
        monsterWeaken: "Monster Weakened",
        monsterEatFood: "Gluttoness Inora Consumed Food",
        monsterMoveHidden: "Camouflage Inora Trampled",
        osenMonsterMutate: "Monster Mutated by Polluted Soil",
        kinoraMissileHeal: "Missile Hit K-Inora (Healed)",
        kinoraMissileDamage: "Missile Hit K-Inora (Damaged)",
        trumpPairMoney: "Trump Pair Prize Money",
        trumpPairPresent: "Trump Pair Prize & Present Set",
        trumpPairMegaCity: "Trump Pair Metropolis Scheduled",
        trumpJoker: "Trump Joker Activated",
        autoTree: "Auto-Logging & Reforestation",
        shipMove: "Fleet Movement",
        wideDamageOsen: "Radiation Contamination",
        balloonPop: "Sea Balloon Popped",
        balloonMoney: "Sea Balloon (Funds)",
        balloonFood: "Sea Balloon (Food)",
        balloonFlower: "Sea Balloon (Flowers)",
        balloonBigMissile: "Sea Balloon (Huge Meteor)",
        balloonQuake: "Sea Balloon (Earthquake)",
        balloonMonster: "Sea Balloon (Monster)",
        admin_present: "Admin Present",
        exchangePenaltyMonster: "Exchange Committee Penalty (Monster)",
        exchangePenaltyMonument: "Exchange Committee Penalty (Monument)",
        tournament_monster_auto_expedition:
          "Tournament Monster Auto-Expedition",
        tournament_warp_to_flower: "Tournament Warp Gate Converted to Flowers",
      };
      if (
        e.eventKey === "tournament_advance" &&
        (e.winReason !== undefined || e.tournamentStage !== undefined)
      ) {
        const reason = e.winReason === "bye" ? "won by bye" : "won";
        const stage =
          e.tournamentStage === "final"
            ? "the Final"
            : e.tournamentStage === "semifinal"
              ? "the Semifinals"
              : `Round ${e.nextRound ?? 2}`;
        if (e.amount && e.amount > 0) {
          return [
            pName(fmtIsland(e.island)),
            ` ${reason} and `,
            pBold(`advanced to ${stage}!`),
            " Received ",
            pBold(fmtMoney(e.amount)),
            " in prize money.",
          ];
        }
        return [
          pName(fmtIsland(e.island)),
          ` ${reason} and `,
          pBold(`advanced to ${stage}!`),
        ];
      }
      if (e.eventKey === "tournament_win" && e.winReason !== undefined) {
        const reason = e.winReason === "bye" ? "won by bye" : "won";
        return [
          pName(fmtIsland(e.island)),
          ` ${reason} and became the `,
          pBold("Champion!!"),
        ];
      }
      if (e.eventKey === "tournament_consolation") {
        return [
          pName(fmtIsland(e.island)),
          " was revived via ",
          pBold("Consolation Match!"),
        ];
      }
      if (e.eventKey === "colonyLaunch" && e.target) {
        return [
          pName(fmtIsland(e.island)),
          " initiated a ",
          pBold("Space Colony"),
          " descent toward ",
          pName(fmtIsland(e.target)),
          ".",
        ];
      }
      if (e.eventKey === "goldMonumentIncome" && e.amount !== undefined) {
        return [
          pBold(fmtMoney(e.amount)),
          " worth of gold was shaved from the ",
          pBold("Pure Gold Monument"),
          " on ",
          pName(fmtIsland(e.island)),
          ".",
        ];
      }
      if (e.eventKey === "expoAward" && e.amount !== undefined) {
        const man = e.amount >= 1000 ? Math.floor(e.amount / 100) : e.amount;
        const popLabel = man >= 100 ? `${man / 100}M` : `${man * 10}K`;
        return [
          pBold(`${popLabel} Pop Milestone Expo Gift`),
          " awarded to ",
          pName(fmtIsland(e.island)),
          ".",
        ];
      }
      if (e.eventKey === "rainForestGrowth") {
        return [
          "The forests of ",
          pName(fmtIsland(e.island)),
          " thrived ",
          pBold("thanks to the rain"),
          ".",
        ];
      }
      if (e.eventKey === "kinoraMissileHeal") {
        const pt =
          e.point !== undefined
            ? [
                " at ",
                pName(e.point === "hidden" ? "(?, ?)" : fmtPoint(e.point)),
              ]
            : [];
        return [
          "Missile struck ",
          pBold("Monster Ultimate Inora"),
          ...pt,
          ", but it had no effect and appears to be healing.",
        ];
      }
      if (e.eventKey === "kinoraMissileDamage") {
        const pt =
          e.point !== undefined
            ? [
                " at ",
                pName(e.point === "hidden" ? "(?, ?)" : fmtPoint(e.point)),
              ]
            : [];
        return [
          "Missile struck ",
          pBold("Monster Ultimate Inora"),
          ...pt,
          ", dealing damage.",
        ];
      }
      if (e.eventKey === "trumpPairMoney" && e.amount !== undefined) {
        return [
          pName(fmtIsland(e.island)),
          " matched a card pair and won ",
          pBold(fmtMoney(e.amount)),
          " in prize money.",
        ];
      }
      if (e.eventKey === "trumpPairPresent" && e.amount !== undefined) {
        return [
          pName(fmtIsland(e.island)),
          " matched a card pair and won ",
          pBold(fmtMoney(e.amount)),
          " and a present set.",
        ];
      }
      if (e.eventKey === "trumpPairMegaCity") {
        return [
          pName(fmtIsland(e.island)),
          " matched a card pair and somehow scheduled a Metropolis for construction.",
        ];
      }
      if (e.eventKey === "trumpJoker") {
        return [
          "The Joker is about to spawn a ",
          pBold("monster"),
          " on ",
          pName(fmtIsland(e.island)),
          ".",
        ];
      }
      if (e.eventKey === "warpMeteorEnter" && e.point !== undefined) {
        const ptText = e.point === "hidden" ? "(?, ?)" : fmtPoint(e.point);
        return [
          "A ",
          pBold("meteor"),
          " fell on the ",
          pBold(getLandName(lands.Warp, 0)),
          " at ",
          pName(`${fmtIsland(e.island)} ${ptText}`),
          " and was ",
          pBold("sucked into the rift in spacetime!!"),
        ];
      }
      if (e.eventKey === "warpMissile" && e.point !== undefined) {
        const ptText = e.point === "hidden" ? "(?, ?)" : fmtPoint(e.point);
        return [
          "--- Hit the ",
          pBold(getLandName(lands.Warp, 0)),
          " at ",
          pName(ptText),
          " and was ",
          pBold("sucked into the rift in spacetime!!"),
        ];
      }
      if (e.eventKey === "warpMissileArrive" && e.point !== undefined) {
        const ptText = e.point === "hidden" ? "(?, ?)" : fmtPoint(e.point);
        if (e.target) {
          return [
            "Space warped at ",
            pName(`${fmtIsland(e.target)} ${ptText}`),
            " and a ",
            pBold("missile"),
            " suddenly appeared (origin: ",
            pName(fmtIsland(e.island)),
            ").",
          ];
        }
        return [
          "Space warped at ",
          pName(`${fmtIsland(e.island)} ${ptText}`),
          " and a ",
          pBold("missile"),
          " suddenly appeared.",
        ];
      }
      if (e.eventKey === "warpMonsterEnter" && e.point !== undefined) {
        const ptText = e.point === "hidden" ? "(?, ?)" : fmtPoint(e.point);
        const monLabel =
          e.amount !== undefined
            ? `Monster ${getMonsterName(e.amount)}`
            : "Monster";
        return [
          pBold(monLabel),
          " reached the ",
          pBold(getLandName(lands.Warp, 0)),
          " at ",
          pName(`${fmtIsland(e.island)} ${ptText}`),
          " and was ",
          pBold("sucked into the rift in spacetime!!"),
        ];
      }
      if (
        e.eventKey === "warpMonster" &&
        e.target !== undefined &&
        e.point !== undefined
      ) {
        const ptText = e.point === "hidden" ? "(?, ?)" : fmtPoint(e.point);
        const monLabel =
          e.amount !== undefined
            ? `Monster ${getMonsterName(e.amount)}`
            : "Monster";
        return [
          "Space warped at ",
          pName(`${fmtIsland(e.target)} ${ptText}`),
          " and ",
          pBold(monLabel),
          " suddenly appeared (origin: ",
          pName(fmtIsland(e.island)),
          ").",
        ];
      }
      if (
        e.eventKey === "kinoraFly" &&
        e.target !== undefined &&
        e.point !== undefined
      ) {
        const ptText = e.point === "hidden" ? "(?, ?)" : fmtPoint(e.point);
        return [
          pBold("Monster Ultimate Inora"),
          " at ",
          pName(`${fmtIsland(e.island)} ${ptText}`),
          " flew off toward ",
          pName(fmtIsland(e.target)),
          ".",
        ];
      }
      if (
        e.eventKey === "kinoraArrive" &&
        e.point !== undefined &&
        e.landKind !== undefined
      ) {
        const ptText = e.point === "hidden" ? "(?, ?)" : fmtPoint(e.point);
        return [
          pDis("Monster Ultimate Inora"),
          " appeared on ",
          pName(fmtIsland(e.island)),
          " and trampled ",
          pBold(getLandName(e.landKind, e.landValue ?? 0)),
          " at ",
          pName(ptText),
          ".",
        ];
      }
      if (e.eventKey === "attackRestricted") {
        const comName =
          e.landKind !== undefined ? getCmdName(e.landKind) : "attack command";
        const turns = e.amount ?? 0;
        return [
          pName(fmtIsland(e.island)),
          "'s ",
          pCmd(comName),
          ` was cancelled because attacks on other islands are restricted for ${turns} turns.`,
        ];
      }
      if (e.eventKey === "bfTargetBlocked") {
        const comName =
          e.landKind !== undefined ? getCmdName(e.landKind) : "command";
        return [
          pName(fmtIsland(e.island)),
          "'s ",
          pCmd(comName),
          " was cancelled because the target is a Battle Field.",
        ];
      }
      if (e.eventKey === "sss2Blocked" && e.landKind !== undefined) {
        return [
          pName(fmtIsland(e.island)),
          "'s ",
          pCmd(getCmdName(e.landKind)),
          " failed because the target has Super Shield System 2 active.",
        ];
      }
      if (
        e.eventKey === "reconBase" &&
        e.point !== undefined &&
        e.landKind !== undefined
      ) {
        const ptText = e.point === "hidden" ? "(?, ?)" : fmtPoint(e.point);
        return [
          "Recon discovered ",
          pBold(getLandName(e.landKind, e.amount ?? 0)),
          ` (EXP ${e.amount ?? 0}) at `,
          pName(`${fmtIsland(e.island)} ${ptText}`),
          ".",
        ];
      }
      if (
        (e.eventKey === "reconSpot" ||
          e.eventKey === "reconHaribote" ||
          e.eventKey === "reconHariboteInora") &&
        e.point !== undefined
      ) {
        const ptText = e.point === "hidden" ? "(?, ?)" : fmtPoint(e.point);
        const kind = e.landKind ?? e.amount ?? lands.Sea;
        const landText = getLandName(kind, e.landValue ?? 0, e.landOwner);
        const [seen, truth] =
          e.eventKey === "reconHaribote"
            ? [getLandName(lands.Defence, 0), getLandName(lands.Haribote, 0)]
            : e.eventKey === "reconHariboteInora"
              ? [getLandName(lands.Defence, 0), "Decoy Inora"]
              : kind === lands.Bank
                ? [getLandName(lands.Forest, 0), landText]
                : kind === lands.GhostShip
                  ? [getLandName(lands.Sea, 0), landText]
                  : kind === lands.Pirate
                    ? [getLandName(lands.Pirate, 0), landText]
                    : [landText, "genuine"];
        return [
          "The ",
          pBold(seen),
          " at ",
          pName(`${fmtIsland(e.island)} ${ptText}`),
          " appears to be ",
          pBold(truth),
          ".",
        ];
      }
      if (e.eventKey === "redTideStart") {
        return [
          "A ",
          pDis("red tide"),
          " broke out on ",
          pName(fmtIsland(e.island)),
          "!!",
        ];
      }
      if (e.eventKey === "redTide" && e.point !== undefined) {
        return [
          "The ",
          pBold(getLandName(lands.Sea, 10)),
          " at ",
          pName(
            `${fmtIsland(e.island)} ${e.point === "hidden" ? "(?, ?)" : fmtPoint(e.point)}`,
          ),
          " was wiped out by the ",
          pDis("red tide"),
          ".",
        ];
      }
      if (e.eventKey === "autoTree") {
        return [
          pName(fmtIsland(e.island)),
          " automatically ",
          pCmd("logged"),
          " a mature ",
          pBold("Forest"),
          " and ",
          pCmd("replanted"),
          " it.",
        ];
      }
      if (
        (e.eventKey === "manipulateMonster" ||
          e.eventKey === "manipulateMonsterST" ||
          e.eventKey === "shipMove") &&
        e.target !== undefined
      ) {
        const comName =
          e.eventKey === "manipulateMonster"
            ? "Monster Manipulation"
            : e.eventKey === "manipulateMonsterST"
              ? "Stealth Monster Manipulation"
              : "Fleet Movement";
        if (!e.island) {
          return [
            pBold("Someone"),
            " appears to be executing ",
            pCmd(comName),
            " on ",
            pName(fmtIsland(e.target)),
            ".",
          ];
        }
        return [
          pName(fmtIsland(e.island)),
          " executed ",
          pCmd(comName),
          " on ",
          pName(fmtIsland(e.target)),
          ".",
        ];
      }
      if (
        e.eventKey === "missileShipSink" ||
        e.eventKey === "missileShipDamage" ||
        e.eventKey === "balloonPop" ||
        e.eventKey === "pirateSurrender"
      ) {
        const shipName =
          e.landKind !== undefined
            ? getLandName(e.landKind, e.landValue ?? 0, e.landOwner)
            : e.eventKey === "balloonPop"
              ? getLandName(lands.BalloonS, 0)
              : e.eventKey === "pirateSurrender"
                ? getLandName(lands.Pirate, 0)
                : "Ship";
        const ptText =
          e.point !== undefined
            ? e.point === "hidden"
              ? "(?, ?)"
              : fmtPoint(e.point)
            : "";
        const resultText =
          e.eventKey === "missileShipSink"
            ? "sank."
            : e.eventKey === "missileShipDamage"
              ? "took damage."
              : e.eventKey === "balloonPop"
                ? "popped."
                : "surrendered.";
        if (e.target !== undefined) {
          const actor = e.island
            ? pName(fmtIsland(e.island))
            : pBold("Someone");
          const comName =
            e.amount !== undefined ? getCmdName(e.amount) : getCmdName(33);
          return [
            actor,
            " fired ",
            pCmd(comName),
            " at ",
            pName(fmtIsland(e.target)),
            " and hit ",
            pBold(shipName),
            ...(ptText ? [" at ", pName(ptText)] : []),
            ". ",
            pBold(shipName),
            ` ${resultText}`,
          ];
        }
        return [
          "--- Hit ",
          pBold(shipName),
          ...(ptText ? [" at ", pName(ptText)] : []),
          ". ",
          pBold(shipName),
          ` ${resultText}`,
        ];
      }
      if (e.eventKey === "balloonMoney" && e.point !== undefined) {
        const ptText = e.point === "hidden" ? "(?, ?)" : fmtPoint(e.point);
        return [
          "--- The Sea Balloon at ",
          pName(ptText),
          ` popped and rained down ${fmtMoney(e.amount ?? 0)}.`,
        ];
      }
      if (e.eventKey === "balloonFood" && e.point !== undefined) {
        const ptText = e.point === "hidden" ? "(?, ?)" : fmtPoint(e.point);
        return [
          "--- The Sea Balloon at ",
          pName(ptText),
          " popped and rained down food.",
        ];
      }
      if (e.eventKey === "balloonFlower" && e.point !== undefined) {
        const ptText = e.point === "hidden" ? "(?, ?)" : fmtPoint(e.point);
        const fName = getLandName(e.landKind ?? lands.Flower, e.landValue ?? 1);
        return [
          "--- The Sea Balloon at ",
          pName(ptText),
          " popped and rained down ",
          pBold(fName),
          "!!",
        ];
      }
      if (
        (e.eventKey === "balloonMeteo" || e.eventKey === "balloonQuake") &&
        e.point !== undefined
      ) {
        const ptText = e.point === "hidden" ? "(?, ?)" : fmtPoint(e.point);
        return ["--- The Sea Balloon at ", pName(ptText), " popped."];
      }
      if (e.eventKey === "balloonBigMissile" && e.point !== undefined) {
        const ptText = e.point === "hidden" ? "(?, ?)" : fmtPoint(e.point);
        return [
          "--- The Sea Balloon at ",
          pName(ptText),
          " popped and a ",
          pBold("giant meteor"),
          " emerged from a dimensional rift.",
        ];
      }
      if (e.eventKey === "balloonMonster" && e.point !== undefined) {
        const ptText = e.point === "hidden" ? "(?, ?)" : fmtPoint(e.point);
        const mName = getMonsterName(e.amount ?? 21);
        return [
          "--- The Sea Balloon at ",
          pName(ptText),
          " popped and ",
          pBold(`Monster ${mName}`),
          " emerged from a dimensional rift!!",
        ];
      }
      if (
        e.eventKey === "goldMonumentSpawn" &&
        e.target !== undefined &&
        e.point !== undefined
      ) {
        const ptText = e.point === "hidden" ? "(?, ?)" : fmtPoint(e.point);
        const mLabel = `Monster ${getMonsterName(31)}`;
        const comName =
          e.amount !== undefined ? getCmdName(e.amount) : getCmdName(31);
        return [
          pName(fmtIsland(e.island)),
          " fired ",
          pCmd(comName),
          " at ",
          pName(fmtIsland(e.target)),
          " and defeated ",
          pBold(mLabel),
          " at ",
          pName(ptText),
          ". Its remains formed a ",
          pBold("Pure Gold Monument"),
          ".",
        ];
      }
      if (e.eventKey === "unMonsterKill" && e.point !== undefined) {
        const ptText = e.point === "hidden" ? "(?, ?)" : fmtPoint(e.point);
        const mLabel =
          e.landKind === lands.KInora
            ? getLandName(lands.KInora, 0)
            : e.amount !== undefined
              ? `Monster ${getMonsterName(e.amount)}`
              : "A monster";
        return [
          pBold(mLabel),
          " at ",
          pName(`${fmtIsland(e.island)} ${ptText}`),
          " was eliminated by UN forces, turning the area into wasteland.",
        ];
      }
      if (e.eventKey === "bioMissileHit" && e.point !== undefined) {
        const ptText = e.point === "hidden" ? "(?, ?)" : fmtPoint(e.point);
        return [
          "--- Struck ",
          pBold(
            getLandName(
              e.landKind ?? lands.Waste,
              e.landValue ?? 0,
              e.landOwner,
            ),
          ),
          " at ",
          pName(ptText),
          ", ",
          pBold("contaminating"),
          " the area.",
        ];
      }
      if (e.eventKey === "stCaughtReveal") {
        const comName =
          e.amount !== undefined ? getCmdName(e.amount) : getCmdName(33);
        return [
          "The intercepted ",
          pCmd(comName),
          " appears to have been fired by ",
          pName(fmtIsland(e.island)),
          ".",
        ];
      }
      if (
        (e.eventKey === "monsterCounterHugeMeteo" ||
          e.eventKey === "monsterCounterMeteo") &&
        e.point !== undefined
      ) {
        const ptText = e.point === "hidden" ? "(?, ?)" : fmtPoint(e.point);
        const mLabel = `Monster ${getMonsterName(18)}`;
        const tail =
          e.eventKey === "monsterCounterHugeMeteo"
            ? ", but it had no effect; in retaliation, it summoned a huge meteor from space."
            : ", but it had no effect; in retaliation, it is trying to summon meteors from space.";
        return ["--- Hit ", pBold(mLabel), " at ", pName(ptText), tail];
      }
      if (e.eventKey === "missileBankReward" && e.amount !== undefined) {
        return [
          pBold(fmtMoney(e.amount)),
          " drifted ashore onto ",
          pName(fmtIsland(e.island)),
          " and was gladly accepted.",
        ];
      }
      if (e.eventKey === "emigration" && e.amount !== undefined) {
        return [
          pName(fmtIsland(e.island)),
          " sent ",
          pBold(`${fmtPopWithUnit(e.amount)} emigrants`),
          ...(e.target ? [" to ", pName(fmtIsland(e.target))] : []),
          ".",
        ];
      }
      if (e.eventKey === "monsEvo" && e.amount !== undefined) {
        const newName = `Monster ${getMonsterName(e.amount)}`;
        if (e.prevMonsterKind !== undefined) {
          const prevName = `Monster ${getMonsterName(e.prevMonsterKind)}`;
          return [
            pName(fmtIsland(e.island)),
            " fed its pet monster, mutating ",
            pBold(prevName),
            " into ",
            pBold(newName),
            ".",
          ];
        }
        return [
          pName(fmtIsland(e.island)),
          " fed its pet monster, mutating it into ",
          pBold(newName),
          ".",
        ];
      }
      if (e.eventKey === "monsEvoFail") {
        return [
          pName(fmtIsland(e.island)),
          " fed its pet monster, but nothing changed.",
        ];
      }
      if (
        e.eventKey === "onsenEvent" &&
        e.point !== undefined &&
        e.landKind !== undefined
      ) {
        const ptText = e.point === "hidden" ? "(?, ?)" : fmtPoint(e.point);
        return [
          "The ",
          pBold(getLandName(e.landKind, e.landValue ?? 0, e.landOwner)),
          " at ",
          pName(`${fmtIsland(e.island)} ${ptText}`),
          " sank into the sea due to excessive hot spring pumping.",
        ];
      }
      if (e.eventKey === "wideDamageOsen" && e.point !== undefined) {
        const ptText = e.point === "hidden" ? "(?, ?)" : fmtPoint(e.point);
        return [
          "The ",
          pBold(
            getLandName(
              e.landKind ?? lands.Waste,
              e.landValue ?? 0,
              e.landOwner,
            ),
          ),
          " at ",
          pName(`${fmtIsland(e.island)} ${ptText}`),
          " was ",
          pBold("contaminated"),
          " by radiation.",
        ];
      }
      if (
        e.eventKey === "megaMerge" &&
        e.point !== undefined &&
        e.targetPoint !== undefined &&
        e.landKind !== undefined &&
        e.amount !== undefined
      ) {
        const ptText = e.point === "hidden" ? "(?, ?)" : fmtPoint(e.point);
        return [
          "The ",
          pBold(getLandName(e.landKind, e.landValue ?? 0)),
          " at ",
          pName(`${fmtIsland(e.island)} ${ptText}`),
          " and ",
          pName(fmtPoint(e.targetPoint)),
          " merged into a ",
          pBold(getLandName(e.amount, 0)),
          ".",
        ];
      }
      const text = qhakoEventTexts[e.eventKey]?.(e);
      if (text) return text;
      const punishLabel = e.eventKey.startsWith("punish_")
        ? legacyPunishNames[Number(e.eventKey.slice(7))]
        : undefined;
      const label =
        labels[e.eventKey] ??
        (e.eventKey.startsWith("punish_")
          ? `Admin Sanction (${punishLabel ?? e.eventKey.slice(7)})`
          : e.eventKey);
      const ptParts =
        e.point !== undefined
          ? [" at ", pName(e.point === "hidden" ? "(?, ?)" : fmtPoint(e.point))]
          : [];
      return [
        pBold(label),
        " occurred on ",
        pName(fmtIsland(e.island)),
        ...ptParts,
        ...(e.amount !== undefined ? [` (${e.amount})`] : []),
        ".",
      ];
    },
    "qhako.opinion": (e) => {
      const opinionLabels: Record<string, string> = {
        lowForest: "Environmental groups are calling for forest conservation.",
        lowForestProtest:
          "Environmental groups are protesting to demand reforestation.",
        highSea: "Too many undersea structures; Sea Inora may appear.",
        areaOver: "Land area exceeds the safe limit.",
        commerceOver: "Too many commercial districts.",
        commerceUnder: "Citizens are requesting commercial towers.",
        seaPopOver:
          "Undersea population is excessive; monsters may appear in forests or missile bases.",
        lowFood: "Food reserves are running low; expand farms.",
        lowSafety: "Crime is rising; please build a police station.",
        pollutionWarn:
          "Heavy industry risks pollution; add forests or hospitals.",
      };
      return [
        "Citizens of ",
        pName(fmtIsland(e.island)),
        " say: ",
        pBold(opinionLabels[e.opinionKey] ?? e.opinionKey),
      ];
    },
    "qhako.vprize": (e) => {
      const vprizeNames = [
        "Farming King",
        "Industry King",
        "Commerce King",
        "Fishery King",
        "Forest King",
        "Missile King",
        "Decoy King",
        "Monster King",
        "Oil King",
        "Disaster King",
        "Fleet King",
        "Monument King",
        "Space King",
        "Garden King",
      ];
      return [
        pName(fmtIsland(e.island)),
        " won ",
        pBold(
          vprizeNames[e.prizeIndex] ?? `Department Prize #${e.prizeIndex + 1}`,
        ),
        ` on Turn ${e.turn}!`,
      ];
    },
    "qhako.rocket": (e) =>
      e.launched
        ? [
            pName(fmtIsland(e.island)),
            pBold(` launched a rocket! (Reward ${fmtMoney(e.reward)})`),
          ]
        : e.failed
          ? [
              pName(fmtIsland(e.island)),
              " launched a ",
              pCmd("rocket"),
              ", but it ",
              pBold("failed"),
              ".",
            ]
          : [pName(fmtIsland(e.island)), ` built Rocket Pad LV${e.level}.`],
    "qhako.prepareSummary": (e) => {
      if (e.points && e.points.length > 0) {
        let mask = 0;
        const coordTokens: string[] = [];
        for (const pt of e.points) {
          if (pt.kind === "prepare") {
            mask |= 1;
            coordTokens.push(`P(${pt.x}, ${pt.y})`);
          } else if (pt.kind === "reclaim") {
            mask |= 2;
            coordTokens.push(`R(${pt.x}, ${pt.y})`);
          } else if (pt.kind === "destroy") {
            mask |= 4;
            coordTokens.push(`D(${pt.x}, ${pt.y})`);
          } else {
            coordTokens.push(`(${pt.x}, ${pt.y})`);
          }
        }
        const labels: string[] = [];
        if (mask & 1) labels.push("Land Clearing");
        if (mask & 2) labels.push("Reclamation");
        if (mask & 4) labels.push("Excavation");
        const cmdLabel = labels.join(", ") || "Land Clearing";
        const parts: LogPart[] = [
          pCmd(cmdLabel),
          " carried out on ",
          pName(fmtIsland(e.island)),
          ": ",
          coordTokens.join(" "),
        ];
        if (e.count > 1) {
          parts.push(" (", pBold(`${e.count} hexes`), ")");
        }
        parts.push(".");
        return parts;
      }
      return [
        pName(fmtIsland(e.island)),
        ` executed ${e.count} land-clearing commands.`,
      ];
    },
    "qhako.worldStats": (e) => [
      `World Statistics: Total Population ${fmtPopWithUnit(e.pop)}, Total Area ${fmtArea(e.area)}, Total Funds ${fmtMoney(e.money)}${e.bank > 0 ? `, Total Deposits ${fmtMoney(e.bank * 1000)}` : ""}`,
    ],
    "qhako.resourceTrade": (e) => {
      const resLabel =
        e.resource === "ore" ? "ore" : e.resource === "oil" ? "oil" : "weapons";
      const amountUnit =
        e.resource === "ore"
          ? `${fmtNum(e.amount)} t`
          : e.resource === "oil"
            ? `${fmtNum(e.amount * 10000)} bbl`
            : `${fmtNum(e.amount * 10000)} t`;
      const actionWord =
        e.action === "sell" ? "sold" : e.action === "buy" ? "bought" : "sent";
      return [
        pName(fmtIsland(e.island)),
        ` ${actionWord} ${amountUnit} of ${resLabel}`,
        ...(e.target ? [" to ", pName(fmtIsland(e.target))] : []),
        ".",
      ];
    },
    "qhako.missileSummary": (e) => {
      const targetLabel =
        e.target === "海域"
          ? "Ocean"
          : e.target === "宇宙"
            ? "Space"
            : fmtIsland(e.target);
      return [
        missileActor(e.island),
        " fired ",
        pBold(`${e.fired}`),
        " ",
        pCmd(getCmdName(e.comId)),
        " toward ",
        pName(`${targetLabel} ${fmtPoint(e.point)}`),
        ` (hit ${e.hits}, harmless ${e.harmless}, ${e.target === "宇宙" ? "missed" : "weather"} ${e.weather}, intercepted ${e.intercepted}).`,
      ];
    },
    "qhako.shipEvent": (e) => {
      const pointText = e.point === "hidden" ? "(?, ?)" : fmtPoint(e.point);
      const islandPoint = pName(`${fmtIsland(e.island)} ${pointText}`);
      const shipName = getLandName(e.shipKind, 0, e.landOwner);
      if (e.eventKey === "appear" || e.eventKey === "appeared") {
        return [pBold(shipName), " appeared at ", islandPoint, "!!"];
      }
      if (e.eventKey === "left" || e.eventKey === "evacuated") {
        return [pBold(shipName), " left the waters of ", islandPoint, "."];
      }
      if (e.eventKey === "returned") {
        return [pBold(shipName), " returned to ", islandPoint, "!!"];
      }
      if (e.eventKey === "unShipKill") {
        return [
          pBold(shipName),
          " at ",
          islandPoint,
          " was eliminated by UN forces.",
        ];
      }
      if (e.eventKey === "shipWreck") {
        return [
          pBold(shipName),
          " at ",
          islandPoint,
          " was wrecked because its home island no longer exists.",
        ];
      }
      if (e.eventKey === "warpEnter") {
        return [
          pBold(shipName),
          " reached the ",
          pBold(getLandName(lands.Warp, 0)),
          " at ",
          islandPoint,
          " and was ",
          pBold("sucked into the rift in spacetime!!"),
        ];
      }
      const shipActions: Record<string, string> = {
        built: "built",
        sold: "sold",
        dispatched: "dispatched",
        warped: "warped",
        orderChanged: "updated orders for",
        deathtrapSunk: "lost to a deathtrap",
        plundered: "plundered by",
        probeOilFound: "discovered an oil field by",
        monsterHit: "damaged a monster with",
        monsterKilled: "eliminated a monster with",
        pirateHijack: "hijacked by pirates:",
        pirateSink: "sunk by pirates:",
        icebergSink: "sunk by an iceberg:",
        captured: "captured",
      };
      return [
        pName(fmtIsland(e.island)),
        ` ${shipActions[e.eventKey] ?? e.eventKey} `,
        pBold(shipName),
        " at ",
        pName(pointText),
        ".",
      ];
    },
    "qhako.possessVictory": (e) => [
      pName(fmtIsland(e.island)),
      " conquered ",
      pName(fmtIsland(e.target)),
      ` at ${e.ratio}% occupation! (Reward ${fmtMoney(e.reward)})`,
    ],
    "qhako.recon": (e) => [
      pName(fmtIsland(e.island)),
      " scouted ",
      pName(fmtIsland(e.target)),
      " around ",
      pName(fmtPoint(e.point)),
      ` (bases ${e.bases}, traps ${e.traps}).`,
    ],
    "qhako.oceanEvent": (e) => {
      const text = submapEventText(e);
      if (text) return text;
      const oceanLabels: Record<string, string> = {
        monsterCome: "an ocean monster appeared",
        monsterKilled: "defeated an ocean monster",
        monsterHit: "hit an ocean monster",
        missileSplash: "ocean missile splashed",
        monsterAttack: "was raided by an ocean monster",
        shieldHit: "hit an ocean shield",
        playerHit: "hit a player island",
        monsterMove: "ocean monster moved",
        monsterTrample: "ocean monster trampled a vessel/facility",
      };
      return [
        submapPlace(e),
        ...(e.island === "海域" ? [] : [" (", pName(fmtIsland(e.island)), ")"]),
        `: ${oceanLabels[e.eventKey] ?? `Ocean event (${e.eventKey})`}.`,
      ];
    },
    "qhako.spaceEvent": (e) => {
      const text = submapEventText(e);
      if (text) return text;
      const missileResults: Record<string, string> = {
        missileDust: "turned to space dust",
        missileDestroyed: "was destroyed",
        missileDamaged: "was damaged",
      };
      const missileResult = missileResults[e.eventKey];
      if (missileResult && e.point && e.landKind !== undefined) {
        const owner = e.landOwner ? ` (${fmtIsland(e.landOwner)})` : "";
        return [
          "--- hit ",
          pBold(`${getLandName(e.landKind, e.landValue ?? 0)}${owner}`),
          " at ",
          pName(fmtPoint(e.point)),
          `. The area ${missileResult}.`,
        ];
      }
      const spaceLabels: Record<string, string> = {
        spaceMonsterCome: "Space monster appeared",
        spaceMonsterEarthAttack: "Space monster raided Earth",
        spaceDefenceSelfDestruct: "Space defence facility self-destructed",
        monsterKilled: "defeated a space monster",
        monsterHit: "hit a space monster",
        solarWind: "Solar wind struck",
        solarWindEnd: "Solar wind subsided",
        solarWindAbort: "Space command aborted by solar wind",
        rebellion: "Space colony rebelled",
        spaceMonsterAttack: "Space monster raided Earth",
        spaceMonsterMove: "Space monster moved",
        spaceMonsterTrample: "Space monster destroyed a facility",
        wideDamageSpace: "Space wide-area strike landed",
        wideDamageSpaceVoid: "Annihilated into void by wide-area space strike",
        wideDamageSpaceShatter:
          "Shattered into debris by wide-area space strike",
        noSpacePrize: "Aborted (no Space Prize)",
        satelliteFall: "Satellite fell from orbit",
        spaceHugeMeteo:
          "Space warped near a Space Factory and a huge meteor appeared",
      };
      return [
        submapPlace(e),
        ...(e.island === "宇宙" ? [] : [" (", pName(fmtIsland(e.island)), ")"]),
        `: ${spaceLabels[e.eventKey] ?? `Space event (${e.eventKey})`}.`,
      ];
    },
    "qhako.monsterBattle": (e) => {
      const cancelReasons: Record<string, string> = {
        cancelNoMonster: "there is no pet monster",
        cancelInBattle: "the pet monster is in battle",
        cancelTargetNoMonster: "the target has no pet monster or it is away",
        cancelTargetInBattle: "the target is in battle",
        cancelSelfTarget: "the target was your own island",
        cancelNotInBattle: "the pet monster is not in battle",
        cancelTargetHasMonster: "the target already has a pet monster",
        cancelNoTarget: "the target island does not exist",
        cancelNoEsa: "there is no monster feed",
        cancelEsaAid: "you have no feed or the target already has feed",
      };
      if (cancelReasons[e.eventKey]) {
        return [
          pName(fmtIsland(e.island)),
          "'s ",
          pCmd(getCmdName(e.comId ?? 0)),
          ` was cancelled because ${cancelReasons[e.eventKey]}.`,
        ];
      }
      if (e.eventKey === "ensei") {
        return [
          pName(fmtIsland(e.island)),
          " executed ",
          pCmd(getCmdName(e.comId ?? 113)),
          " and sortied to ",
          pName(fmtIsland(e.target ?? "")),
          ".",
        ];
      }
      if (e.eventKey === "flee") {
        return [
          pName(fmtIsland(e.island)),
          "'s pet monster ",
          pBold(e.monsterName),
          " ",
          pBold("fled from battle."),
        ];
      }
      if (e.eventKey === "aid") {
        return [
          pName(fmtIsland(e.island)),
          " transferred its pet monster to ",
          pName(fmtIsland(e.target ?? "")),
          ".",
        ];
      }
      if (e.eventKey === "sell") {
        return [
          pName(fmtIsland(e.island)),
          " executed ",
          pCmd(getCmdName(e.comId ?? 117)),
          ", and the pet monster is gone.",
        ];
      }
      if (e.eventKey === "exer") {
        return [
          pName(fmtIsland(e.island)),
          " executed ",
          pCmd(getCmdName(e.comId ?? 111)),
          " using feed, and the feed was consumed.",
        ];
      }
      if (e.eventKey === "esaAid") {
        return [
          pName(fmtIsland(e.island)),
          " gave monster feed (",
          pBold(e.monsterName),
          ") to ",
          pName(fmtIsland(e.target ?? "")),
          ".",
        ];
      }
      if (e.eventKey === "esaGet") {
        return [
          pName(fmtIsland(e.island)),
          " obtained monster feed (",
          pBold(e.monsterName),
          ").",
        ];
      }
      if (e.eventKey === "noAttack") {
        return [
          pName(fmtIsland(e.island)),
          "'s ",
          pBold(e.monsterName),
          " and ",
          pName(fmtIsland(e.target ?? "")),
          "'s ",
          pBold(e.targetMonsterName ?? ""),
          " stood off without attacking.",
        ];
      }
      if (e.eventKey === "recover") {
        return [
          pName(fmtIsland(e.island)),
          "'s pet monster ",
          pBold(e.monsterName),
          ` recovered ${e.amount ?? 0} HP.`,
        ];
      }
      if (e.eventKey === "reincarnate") {
        return [
          pName(fmtIsland(e.island)),
          "'s pet monster ",
          pBold(e.monsterName),
          " reincarnated as Jibakurei.",
        ];
      }
      if (e.eventKey === "selfDestructFail") {
        return [
          pName(fmtIsland(e.island)),
          "'s pet monster ",
          pBold(e.monsterName),
          " self-destructed.",
        ];
      }
      const attackMsgs: Record<string, string> = {
        attack: `dealt ${e.amount ?? 0} damage.`,
        miss: "attacked, but missed.",
        evade: "attacked, but was evaded.",
        guard: "attacked, but dealt no damage.",
        hardenBlock: "attacked, but could not pierce hardening.",
        selfDestructHit: `self-destructed for ${e.amount ?? 0} damage.`,
        selfDestructMiss: "tried to self-destruct, but missed.",
        critical: `landed a critical strike for ${e.amount ?? 0} damage.`,
        meteorStrike: `unleashed Meteor Strike for ${e.amount ?? 0} damage.`,
      };
      if (attackMsgs[e.eventKey]) {
        return [
          pName(fmtIsland(e.island)),
          "'s ",
          pBold(e.monsterName),
          " vs ",
          pName(fmtIsland(e.target ?? "")),
          ...(e.targetMonsterName ? ["'s ", pBold(e.targetMonsterName)] : []),
          `: ${attackMsgs[e.eventKey]}`,
        ];
      }
      const battleLabels: Record<string, string> = {
        hatched: "hatched",
        win: "won",
        cupChampion: "won the Monster Cup",
      };
      return [
        pName(fmtIsland(e.island)),
        "'s pet monster ",
        pBold(e.monsterName),
        ...(e.target ? [" vs ", pName(fmtIsland(e.target))] : []),
        ` ${battleLabels[e.eventKey] ?? `(${e.eventKey})`}!`,
      ];
    },
  },
  history: {
    "history.discover": (e) => [pName(fmtIsland(e.island)), " was discovered."],
    "history.rename": (e) => [
      pName(fmtIsland(e.oldName)),
      " was renamed to ",
      pName(fmtIsland(e.newName)),
      ".",
    ],
    "history.giveup": (e) => [
      pName(fmtIsland(e.island)),
      " was abandoned and became ",
      pBold("uninhabited"),
      ".",
    ],
    "history.dead": (e) => [
      pName(fmtIsland(e.island)),
      " became ",
      pBold("uninhabited"),
      ".",
    ],
    "history.dead2": (e) => [
      pName(fmtIsland(e.island)),
      " ",
      pBold("sank"),
      " under special rules.",
    ],
    "history.tournamentLose": (e) => [
      pName(fmtIsland(e.island)),
      " was eliminated and ",
      pBold("sank"),
      ".",
    ],
    "history.tournamentWin": (e) => [
      pName(fmtIsland(e.island)),
      " won the ",
      pBold("Championship!!"),
    ],
    "history.tournamentLoseOut": (e) => [
      pName(fmtIsland(e.island)),
      " was eliminated in qualifying and ",
      pBold("sank"),
      ".",
    ],
    "history.delete": (e) => [
      pName(fmtIsland(e.island)),
      " was struck by divine punishment and sank without a trace.",
    ],
    "history.prize": (e) => {
      const label =
        e.turnPrize !== undefined
          ? `Turn ${e.turnPrize} ${prizes[0]}`
          : (prizes[e.prizeKind] ?? "");
      return [pName(fmtIsland(e.island)), " won the ", pBold(label)];
    },
  },
  ui: {
    appTitle: "Hakoniwa Shoto",
    loading: "Loading...",
    noRecords: "No records.",
    layout: {
      backToTop: "Back to Top",
      maintenance: "Maintenance",
      oceanMap: "Ocean Map",
      spaceMap: "Space Map",
      monsterList: "Pet Monsters",
      exchange: "Exchange",
      camp: "Camps",
      ranking: "Ranking",
      history: "History/Stats",
      profiles: "Profiles",
      lbbs: "All BBS",
      analyzer: "Analyzer",
      help: "Help",
      rules: "Server Rules",
      skinLabel: "Skin",
      skins: {
        standard: "Standard",
        khako: "khako",
        khako2: "khako2",
        ra: "ra",
        space: "Space",
        ocean: "Ocean",
      },
      languageLabel: "Language",
    },
    header: {
      rank: "Rank",
      pop: "Population",
      money: "Funds",
      food: "Food",
      area: "Area",
      farm: "Farms",
      factory: "Factories",
      mountain: "Mines",
      ore: "Ore",
      oil: "Oil",
      weapon: "Weapons",
      weather: "Weather",
      forecast: "Forecast",
      rankPoint: "Points",
      sfarm: "Seabed Farm",
      tower: "Commerce",
      seisei: "Refinery",
      bank: "Banks",
      port: "Ports",
      safety: "F/P/H/W",
      weatherNames: ["Clear", "Sunny", "Cloudy", "Fog", "Rain", "Heavy Rain"],
    },
    map: {
      loading: "Loading map...",
      xAxisAlt: "X Axis",
    },
    logList: {
      turnPrefix: (turn) => `Turn ${turn}`,
      secretBadge: "(Secret)",
      separator: ": ",
    },
    bbs: {
      titleSuffix: " Guestbook",
      nameCol: "Name",
      messageCol: "Message",
      actionCol: "Action",
      postButton: "Post",
      passwordLabel: "Password: ",
      indexLabel: "No.: ",
      deleteButton: "Delete",
      indexCol: "No.",
      entriesCol: "Entries",
      emptyEntry: "(Empty)",
      postedOk: "Message posted.",
      postFailed: "Failed to post message.",
      deletedOk: "Entry deleted.",
      deleteFailed: "Failed to delete entry.",
      filterSourceLabel: "Board:",
      filterAll: "All",
      filterIslands: "Islands",
      filterSpace: "Space",
      filterOcean: "Ocean",
      filterVisibilityLabel: "Visibility:",
      typePublic: "Public",
      typeSecret: "Secret",
      postTargetLabel: "Target:",
      postTypeLabel: "Post type",
    },
    home: {
      fetchError: "Failed to fetch data from the server.",
      advanceTurn: "Advance Turn",
      advancingTurn: "Advancing...",
      nextUpdatePrefix: "Next update: ",
      loginHeading: "To Your Island",
      loginIslandPrompt: "Which island do you want to enter?",
      noIslandsOption: "No islands registered",
      loginPasswordPrompt: "Enter your password",
      loginSubmit: "Same Window",
      loginSubmitNewWindow: "New Window",
      islandsHeading: "Islands Status",
      islandsHintBefore: "Click an island name to ",
      islandsHintBold: "visit",
      islandsHintAfter: " it.",
      colRank: "Rank",
      colIsland: "Island",
      colPop: "Pop",
      colArea: "Area",
      colMoney: "Funds",
      colFood: "Food",
      colFarm: "Farms",
      colFactory: "Factories",
      colMountain: "Mines",
      commentLabel: "Comment: ",
      commentUnregistered: "(Not set)",
      newIslandHeading: "Discover a New Island",
      newIslandNamePrompt: "Island name",
      newIslandSuffix: " Island",
      newIslandTournamentMonsterPrompt: "Guardian Monster (Monster Battle)",
      newIslandPasswordPrompt: "Password",
      newIslandPasswordConfirmPrompt: "Confirm password",
      newIslandSubmit: "Discover Island",
      newIslandFull:
        "Maximum number of islands reached. Registration is currently closed.",
      newIslandFailed: "Failed to create island.",
      changeHeading: "Rename Island / Change Password",
      changeCostNotice: (costText) => `(Note) Renaming costs ${costText}.`,
      changeIslandPrompt: "Which island?",
      changeNamePrompt: "New name (if changing)",
      changeNameSuffix: " Island",
      changeOldPasswordPrompt: "Current password (required)",
      changeNewPasswordPrompt: "New password (if changing)",
      changeNewPasswordConfirmPrompt: "Confirm new password (if changing)",
      changeSubmit: "Update",
      changeSubmitting: "Updating...",
      changeSuccess: "Update completed.",
      changeFailed: "Update failed.",
      recentLogsHeading: "Recent Events",
      historyHeading: "World History",
      modeSimple: "Simple List",
      modeDetail: "Detailed List",
      modeSettings: "Register / Settings",
      bfHeading: "Battle Fields",
      gameEndedBanner: (winner) =>
        winner ? `Game Over! Winner: ${winner}` : "Game Over!",
      tournamentBanner: (phase, round) =>
        `Tournament Active: Phase ${phase} / Round ${round}`,
      colProtection: "Prot",
      colOwner: "Owner",
      colWeather: "Weather",
      colMonsters: "Monsters",
      colWarExp: "WarExp",
      colOpponent: "Opponent",
    },
    islandPage: {
      notFound: "Island not found.",
      loadFailed: "Failed to load island data.",
      jumpToIslandLabel: "Jump to island: ",
      jumpToIslandButton: "Visit",
      authVisitToggle: "Show Own Ships",
      welcomeTitle: (formatted) => ["Welcome to ", pName(formatted), "!!"],
      recentLogsTitle: (formatted) => ["Recent Events on ", pName(formatted)],
      categoryAll: "All",
      categoryDevelop: "Terrain",
      categoryBuild: "Build",
      categoryAttack: "Attack",
      categoryManage: "Manage",
      categoryAuto: "Auto",
      hidePopupLabel: "Hide popup",
      closeMenu: "Close menu",
      allWasteShort: "ALL",
      popupDevelopTitle: "Terrain",
      popupBuildTitle: "Build",
      popupAttackTitle: "Attack",
      moveCommandField: "Move Plan",
      moveUpLabel: "▲",
      moveDownLabel: "▼",
      dragHint: "Drag to reorder / drop outside to delete",
      dragDropDeleteHint: "Drop outside to delete",
      dblClickQtyHint: "Double-click a row to edit quantity",
      quantityPopupTitle: "Quantity",
      showTargetMap: "View",
      selectOwnIsland: "Own",
      selectPrevTarget: "Previous",
      targetMapTitle: (islandName) => `Target Map: ${islandName}`,
      targetMapHint:
        "Click a tile to set target coordinates and insert an attack command.",
      targetMapClose: "Close",
      targetMapLoading: "Loading map...",
      targetMapAdded: (slot, cmdName, x, y) =>
        `Inserted ${cmdName} at (${x}, ${y}) into #${slot}.`,
      autoCommandLabel: "Auto",
      autoExecuteButton: "Run Auto",
      mapStatusPlaceholder:
        "Hover over a map tile to inspect terrain and plans.",
      submitReminder: "Don't forget to click Submit Plans when finished.",
      unsavedLeaveWarning:
        "You have unsaved development plans. Leave this page?",
      shortcutHeading: "Keyboard Shortcuts",
      shortcutLines: [
        "0-9=Qty  Del=Delete  BS=Prev Del  Ins=Do Nothing  -=Insert Row  .=Delete Row",
        "Z=Leveling  E=Prepare  S=Forest  U=Reclaim  P=Build Present  Y=Monster Lure",
        "K=Excavate  N=Farm  F=Factory  B=Missile Base",
        "D=Defense  M=PP Missile  A=Propaganda  Esc=Close",
      ],
    },
    newIslandPage: {
      discovered: "A new island was discovered!!",
      named: (formatted) => ["Named ", pName(formatted), "."],
    },
    loginPage: {
      selectIslandToLogin: "Please select your island and log in.",
      invalidPassword: "Incorrect password.",
      loginFailed: "Login failed.",
      uninhabited: "Uninhabited",
      unknownCommand: (id) => `Command #${id}`,
      submitFailed: "Failed to submit plans.",
      commentUpdated: "Comment updated.",
      commentUpdateFailed: "Failed to update comment.",
      loginHeading: "To Your Island",
      islandLabel: "Island: ",
      selectPrompt: "Select an island",
      passwordLabel: "Password: ",
      loginSubmit: "Manage Island",
      planTitle: (formatted) => [pName(formatted), " Development Plan"],
      submitPlan: "Submit Plans",
      submittingPlan: "Submitting...",
      passwordField: "Password",
      slotField: "Plan Slot",
      commandField: "Command",
      commandInputField: "Edit Action",
      addButton: "Insert",
      overwriteButton: "Overwrite",
      deleteButton: "Delete",
      pointField: "Coordinates",
      amountField: "Quantity",
      targetField: "Target Island",
      unsentBanner: "----- Unsaved Changes -----",
      sentBanner: "----- Plans Saved -----",
      formatSlotMissile: (targetIsland, x, y, cmdName) => [
        `${cmdName} -> ${targetIsland} `,
        `(${x}, ${y})`,
      ],
      formatSlotTarget: (targetIsland, cmdName) => [
        `${cmdName} -> ${targetIsland}`,
      ],
      formatSlotPoint: (x, y, cmdName) => [`${cmdName} at `, `(${x}, ${y})`],
      commentHeading: "Update Comment",
      commentLabel: "Comment ",
      commentSubmit: "Update Comment",
      commentSubmitting: "Updating...",
      recentLogsTitle: (formatted) => ["Recent Events on ", pName(formatted)],
      categoryAll: "All",
      categoryDevelop: "Terrain",
      categoryBuild: "Build",
      categoryAttack: "Attack",
      categoryManage: "Manage",
      categoryAuto: "Auto",
      hidePopupLabel: "Hide popup",
      closeMenu: "Close menu",
      allWasteShort: "ALL",
      popupDevelopTitle: "Terrain",
      popupBuildTitle: "Build",
      popupAttackTitle: "Attack",
      moveCommandField: "Move Plan",
      moveUpLabel: "▲",
      moveDownLabel: "▼",
      dragHint: "Drag to reorder / drop outside to delete",
      dragDropDeleteHint: "Drop outside to delete",
      dblClickQtyHint: "Double-click a row to edit quantity",
      quantityPopupTitle: "Quantity",
      showTargetMap: "View",
      selectOwnIsland: "Own",
      selectPrevTarget: "Previous",
      targetMapTitle: (islandName) => `Target Map: ${islandName}`,
      targetMapHint:
        "Click a tile to set target coordinates and insert an attack command.",
      targetMapClose: "Close",
      targetMapLoading: "Loading map...",
      targetMapAdded: (slot, cmdName, x, y) =>
        `Inserted ${cmdName} at (${x}, ${y}) into #${slot}.`,
      autoCommandLabel: "Auto",
      autoExecuteButton: "Run Auto",
      mapStatusPlaceholder:
        "Hover over a map tile to inspect terrain and plans.",
      submitReminder: "Don't forget to click Submit Plans when finished.",
      unsavedLeaveWarning:
        "You have unsaved development plans. Leave this page?",
      shortcutHeading: "Keyboard Shortcuts",
      shortcutLines: [
        "0-9=Qty  Del=Delete  BS=Prev Del  Ins=Do Nothing  -=Insert Row  .=Delete Row",
        "Z=Leveling  E=Prepare  S=Forest  U=Reclaim  P=Build Present  Y=Monster Lure",
        "K=Excavate  N=Farm  F=Factory  B=Missile Base",
        "D=Defense  M=PP Missile  A=Propaganda  Esc=Close",
      ],
      commandHelpHeading: "Command Help",
      navHeading: "Quick Jump",
      islandSettingsHeading: "Island Settings (9 Flags & Owner Info)",
      islandSettingsSave: "Save Island Settings",
      islandSettingsSaved: "Island settings saved",
      ownerNameLabel: "Owner Name",
      commentLabelsLabel: "Labels (comma-separated)",
      orderFlagLabels: [
        "Hide Updated Exchange Notice",
        "Auto Monster Guided Missile (forced launch while a monster is present)",
        "Mines Produce Money (OFF: Ore)",
        "Show Visitor BBS Before Logs",
        "Factories Produce Money (OFF: Weapons)",
        "Lightweight Development View",
        "Keep Weather-Aborted Commands (Max 10)",
        "Fire Station Auto-Recovery",
        "Oilfields Produce Money (OFF: Oil)",
      ],
      orderFlagHelp: [
        {
          title: "Auto Monster Guided Missile",
          lines: [
            "If at least one monster is on your island when the turn starts, a monster guided missile launch is forced in as the first command.",
            "When it launches, your original first command is not executed (domestic commands still are).",
            "If the monster is already gone, a cancellation is logged and your original first command is executed.",
          ],
        },
        {
          title: "Keep Weather-Aborted Commands",
          lines: [
            "Undersea city construction, rocket launches and colony drops stay in your plan when bad weather aborts them, up to 10 times (with 11 undersea cities in a row, the 11th is dropped).",
            "This can leave a turn with no action. After the set number of idle turns, abandoning the island overwrites the first command even if you have commands planned.",
          ],
        },
        {
          title: "Fire Station Auto-Recovery",
          lines: [
            "On the turn a fire station burns down, a command to rebuild it at the same point is placed at the top (with leveling first on land).",
            "If your plan is full, the last commands are cut off.",
            "The commands are placed at the top even during a war.",
          ],
        },
      ],
      categoryMissile: "Missiles",
      categoryMonster: "Pet Monster",
      categorySpace: "Space",
      categoryOcean: "Ocean",
      presentPopupLabel: "Presents",
      popupPresentTitle: "Presents",
      popupMissileTitle: "Missiles",
      popupUndergroundTitle: "Underground Build",
      popupSpaceTitle: "Space Operations",
      popupOceanTitle: "Ocean Operations",
      presentNames: [
        "Park",
        "Stadium",
        "Dome",
        "Casino",
        "Amusement Park",
        "School",
        "Airport",
        "Metropolis",
        "Zoo",
        "Expo",
        "Monster Monument",
        "Disaster Monument",
      ],
      presentBuild: "Build",
      presentAid: "Gift",
      presentBuildLabel: (name) => `Build ${name}`,
      presentAidLabel: (name, count) => `Gift ${name} (${count})`,
      noPresents: "No presents in inventory.",
      ugFacilityNames: [
        "Underground City",
        "Underground Farm",
        "Underground Factory",
        "Underground Missile Base",
        "Synthetic Oil Plant",
      ],
      allForestShort: "ALL",
      point2Field: "Coords 2",
      lockCoord1: "Coord 1",
      lockCoord2: "Coord 2",
      targetModeIsland: "Island",
      targetModeUnderground: "Underground",
      targetModeSpace: "Space",
      targetModeOcean: "Ocean",
      formatSlotPoint2: (x, y, tx, ty, cmdName) => [
        `${cmdName} `,
        `(${x}, ${y})->(${tx}, ${ty})`,
      ],
      formatSlotSpace: (spaceName, x, y, cmdName, particle = "で") => [
        `${cmdName} ${particle === "へ" ? "to" : "at"} ${spaceName} `,
        `(${x}, ${y})`,
      ],
      undergroundHeading: "Underground Map (click to set Coord 1 & Coord 2)",
      petMonsterHeading: "Pet Monster Profile",
      petMonsterNameLabel: "Name",
      petMonsterImageLabel: "Image URL",
      petMonsterSave: "Save",
      petMonsterSaved: "Pet monster profile updated.",
      exchangeNotice: (count) =>
        `${count} active offer(s) currently listed on the Resource Exchange.`,
      floatingNaviLabel: "Floating Navi",
      punishNames,
    },
    rankingPage: {
      islandNameLabel: "Island",
      pointsLabel: "Points",
      monsterKillsLabel: "Kills",
      monsterKillCountLabel: "Defeated",
    },
    helpPage: {
      title: "Hakoniwa Shoto (qhako) Help",
      subtitle:
        "Rules, Game Modes, Terrain, Monsters, Ships & Shortcuts Reference",
    },
    historyPage: {
      delayedCommandsEmpty: "There are currently no pending delayed commands.",
    },
    rulesPage: {
      title: "Current Server Rules & Settings",
      loading: "Loading server rules...",
      labels: {
        tournamentMode: "Tournament Mode",
        warMode: "War Mode",
        survivalMode: "Survival Mode",
        allyMode: "Faction (Ally) Mode",
        allyBbs: "Allow authenticated tourists to view faction secret BBS",
        allyDisp: "Allow viewing faction commands/forces in Camp HQ",
        flexTime: "Flexible Update Schedule (flexTime)",
        giveupTurn: "Auto-abandon Turn Threshold",
        costChangeName: "Island Rename Cost",
        bigcityFood: "Big City Food Consumption (bigcityFood)",
        bigcityFoodNormal: "Same as normal town",
        bigcityFoodTriple: "Triple consumption (+400)",
        bigCityMFlg: "Monster Spawn on Big City (bigCityMFlg)",
        aidMinPopUnlimited: "Unlimited",
        spaceEfficiency: "Space Factory/Farm Efficiency (spaceEfficiency)",
        spaceIncome:
          "Space Factory/Farm Surface Income per 1k Pop (spaceIncome)",
        dBaseAuto: "Defense Facility Self-Destruct When Trampled",
        maxExpPoint: "Max Base Experience Points",
        winMoney: "Possess Victory Reward: Money (winMoney)",
        winFood: "Possess Victory Reward: Food (winFood)",
        winWeapon: "Possess Victory Reward: Weapon (winWeapon)",
        colonyDelayTurns: "Delayed Command: Colony Drop Turns",
        sSendMonsterDelayTurns: "Delayed Command: S-Monster Dispatch Turns",
        sendMonsterDelayTurns: "Delayed Command: Monster Dispatch Turns",
        disableBuyCommand: "Disable Resource Purchase Command",
      },
    },
    maintenancePage: {
      title: "Hakoniwa Shoto Maintenance",
      authFailed: "Authentication failed.",
      resetFailed: "Reset failed.",
      resetSuccess: "Game data has been reset.",
      invalidUnixSeconds: "Please enter valid UNIX seconds.",
      timeUpdateFailed: "Failed to update timestamp.",
      timeUpdateSuccess: "Last update time has been updated.",
      backupCreateFailed: "Failed to create backup.",
      backupCreateSuccess: "Backup created.",
      backupRestoreFailed: "Failed to restore backup.",
      backupRestoreSuccess: (slot) => `Restored backup ${slot}.`,
      backupDeleteFailed: "Failed to delete backup.",
      backupDeleteSuccess: (slot) => `Deleted backup ${slot}.`,
      masterPasswordLabel: "Master Password: ",
      fetchStatus: "Load Status",
      fetchingStatus: "Loading...",
      activeDataHeading: "Active World",
      statusSummary: (turn, count) =>
        `Turn: ${turn} / Registered Islands: ${count}`,
      lastUpdatedLabel: "Last Updated: ",
      epochPrefix: "UNIX seconds since 1970-01-01: ",
      epochUnitAndSubmit: " sec ",
      updateTimeButton: "Set Timestamp",
      createBackupButton: "Create Backup",
      resetButton: "Reset World Data",
      backupsHeading: "Backups",
      noBackups: "No backups available.",
      colSlot: "Slot",
      colTurn: "Turn",
      colLastUpdated: "Last Updated",
      colCreatedAt: "Created At",
      colActions: "Actions",
      backupSlotLabel: (slot) => `Backup ${slot}`,
      restoreButton: "Restore",
      deleteButton: "Delete",
      autoBackupDisabledNote:
        "Note: Automatic turn-based backups to backup slots are disabled on Cloudflare Workers (manual create/restore only). Use Point-in-Time Recovery (PITR) below to recover past points in time.",
      pitrHeading: "Point-in-Time Recovery (PITR / Durable Objects SQLite)",
      pitrDescription: (days) =>
        `Restore the entire SQLite-backed Cloudflare Durable Object database to any point within the last ${days} days or to a specific bookmark.`,
      pitrStatusAvailable: (days) => `Available (up to ${days} days retention)`,
      pitrStatusUnavailableLocal:
        "PITR API is unavailable in the current runtime (e.g., local wrangler dev). It becomes active once deployed to Cloudflare Workers.",
      pitrStatusUnsupported:
        "PITR is not available in this runtime (Node.js). It is exclusive to Cloudflare Workers with SQLite-backed Durable Objects.",
      pitrCurrentBookmarkLabel: "Current Bookmark: ",
      pitrRefreshBookmarkButton: "Refresh Bookmark",
      pitrCopyButton: "Copy",
      pitrCopiedMessage: "Bookmark copied to clipboard.",
      pitrRestoreByTimeHeading: "Restore by Date/Time (JST)",
      pitrQuickPresetsLabel: "Quick presets: ",
      pitrResolveBookmarkButton: "Resolve Bookmark",
      pitrRestoreByTimeButton: "Restore to This Time...",
      pitrResolvedBookmarkLabel: "Resolved Bookmark: ",
      pitrRestoreByBookmarkHeading: "Restore by Bookmark",
      pitrBookmarkPlaceholder: "Enter bookmark string to restore",
      pitrRestoreByBookmarkButton: "Restore Bookmark...",
      pitrConfirmHeading: "Confirm PITR Restore",
      pitrConfirmDescription:
        "This will roll back the entire Durable Object SQLite database to the target point and restart the session (including manual backup slots stored in SQLite). An undo bookmark will be returned so you can revert if needed.",
      pitrConfirmExecuteButton: "Confirm & Restore",
      pitrCancelButton: "Cancel",
      pitrRestoreSuccess:
        "Point-in-Time Recovery (PITR) restore completed and Durable Object restarted.",
      pitrRestoreFailed: "PITR restore failed.",
      pitrBookmarkFetchFailed: "Failed to fetch PITR bookmark.",
      pitrUndoHeading: "Undo Last Restore",
      pitrUndoBookmarkLabel: "Pre-restore Bookmark (Undo): ",
      pitrUndoButton: "Revert to Pre-restore State...",
      pitrInvalidDateTime:
        "Invalid restore date/time (rollover dates such as Feb 31 are rejected).",
      pitrFutureTimestamp: "Future timestamps are not allowed.",
      pitrOutOfRangeTimestamp: (days) =>
        `Restore timestamp must be within the last ${days} days.`,
      pitrBookmarkRequired: "Please enter a bookmark string to restore.",
    },
  },
} satisfies LocaleBundle;
