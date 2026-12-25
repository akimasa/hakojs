export type LogStyle = "name" | "command" | "point" | "disaster" | "bold";

export type LogPart = string | { style: LogStyle; text: string };

export type Point = [number, number];

export type SeichiPointKind = "prepare" | "reclaim" | "destroy";

export interface SeichiLogPoint {
  x: number;
  y: number;
  kind: SeichiPointKind;
}

export type PublicMoney =
  | { kind: "exact"; value: number }
  | { kind: "below"; value: number }
  | { kind: "approx"; value: number };

export type ErrorCode =
  | "ISLAND_FULL"
  | "ISLAND_NAME_REQUIRED"
  | "ISLAND_NAME_INVALID"
  | "ISLAND_NAME_TAKEN"
  | "PASSWORD_REQUIRED"
  | "PASSWORD_MISMATCH"
  | "PASSWORD_INVALID"
  | "ISLAND_NOT_FOUND"
  | "INSUFFICIENT_MONEY"
  | "CHANGE_EMPTY"
  | "BBS_EMPTY"
  | "BBS_DISABLED"
  | "INVALID_COMMAND"
  | "FORBIDDEN"
  | "MAINTENANCE"
  | "DEBUG_DISABLED"
  | "MASTER_PASSWORD_INVALID"
  | "BACKUP_NOT_FOUND"
  | "PITR_NOT_SUPPORTED"
  | "PITR_UNAVAILABLE"
  | "PITR_INVALID_TIMESTAMP"
  | "PITR_TIMESTAMP_OUT_OF_RANGE"
  | "PITR_FAILED";

export type LandSuccessLabelKey =
  | "autoCut"
  | "fujiBuild"
  | "sellFish"
  | "aquaculture"
  | "warpDest"
  | "underseaFireStation"
  | "rocketPad"
  | "underseaDeathtrap"
  | "ugCity"
  | "ugFarm"
  | "ugFactory"
  | "ugBase"
  | "ugOilFactory";

export type SearchResultOutcome =
  | "gold"
  | "copper"
  | "coal"
  | "onsen"
  | "groundwater"
  | "monster"
  | "none";

/** 取引で渡す資源と量 */
export interface LogTrade {
  resource: "money" | "food" | "ore" | "oil" | "weapon";
  amount: number;
}

export type LogEvent =
  | {
      v: 1;
      kind: "command.cancel.noMoney";
      island: string;
      comId: number;
    }
  | {
      v: 1;
      kind: "command.cancel.noWeapon";
      island: string;
      comId: number;
      purpose: "missile" | "colony" | "monster";
    }
  | {
      v: 1;
      kind: "command.cancel.noFood";
      island: string;
      comId: number;
    }
  | {
      v: 1;
      kind: "command.cancel.landFail";
      island: string;
      comId: number;
      point: Point;
      landKind: number;
      landValue: number;
      landOwner?: string;
    }
  | {
      v: 1;
      kind: "command.cancel.noLandAround";
      island: string;
      comId: number;
      point: Point;
      requiredTerrain?: "land" | "sea";
    }
  | {
      v: 1;
      kind: "command.cancel.noTargetPeople";
      island: string;
      comId: number;
    }
  | {
      v: 1;
      kind: "command.cancel.noTarget";
      island: string;
      comId: number;
    }
  | {
      v: 1;
      kind: "command.cancel.noMonster";
      island: string;
      comId: number;
    }
  | {
      v: 1;
      kind: "command.cancel.maxLevel";
      island: string;
      comId: number;
    }
  | {
      v: 1;
      kind: "command.landSuccess";
      island: string;
      comId: number;
      point?: Point | "hidden";
      /** 地下マップの座標 */
      undergroundPoint?: Point;
      labelKey?: LandSuccessLabelKey;
    }
  | {
      v: 1;
      kind: "command.plantPublic";
      island: string;
    }
  | {
      v: 1;
      kind: "command.maizo";
      island: string;
      comId: number;
      amount: number;
    }
  | {
      v: 1;
      kind: "command.gold";
      island: string;
      comId: number;
      amount: number;
    }
  | {
      v: 1;
      kind: "command.oilFound";
      island: string;
      comId: number;
      point: Point;
      budget: number;
    }
  | {
      v: 1;
      kind: "command.oilNotFound";
      island: string;
      comId: number;
      point: Point;
      budget: number;
    }
  | {
      v: 1;
      kind: "command.onsenFound";
      island: string;
      comId: number;
      point: Point;
      budget: number;
    }
  | {
      v: 1;
      kind: "command.onsenNotFound";
      island: string;
      comId: number;
      point: Point;
      budget: number;
    }
  | {
      v: 1;
      kind: "command.searchResult";
      island: string;
      comId: number;
      point: Point;
      budget: number;
      outcome: SearchResultOutcome;
    }
  | {
      v: 1;
      kind: "command.dbaseSelfDestructSet";
      island: string;
      point: Point;
      landKind: number;
      landValue: number;
    }
  | {
      v: 1;
      kind: "command.monumentLaunch";
      island: string;
      point: Point;
      landKind: number;
      landValue: number;
    }
  | {
      v: 1;
      kind: "command.sendMonster";
      island: string;
      target: string;
    }
  | {
      v: 1;
      kind: "command.sendMonsterArrive";
      island: string;
      target: string;
    }
  | {
      v: 1;
      kind: "command.sellFood";
      island: string;
      comId: number;
      amount: number;
    }
  | {
      v: 1;
      kind: "command.aid";
      island: string;
      target: string;
      comId: number;
      resource: "food" | "money";
      amount: number;
    }
  | {
      v: 1;
      kind: "command.giveup";
      island: string;
    }
  | {
      v: 1;
      kind: "missile.noBase";
      island: string;
      comId: number;
    }
  | {
      v: 1;
      kind: "missile.outOfBounds";
      island?: string;
      target: string;
      point: Point;
      comId: number;
    }
  | {
      v: 1;
      kind: "missile.caught";
      island?: string;
      target: string;
      point: Point;
      targetPoint: Point;
      comId: number;
    }
  | {
      v: 1;
      kind: "missile.noDamage";
      island?: string;
      target: string;
      point: Point;
      targetPoint: Point;
      comId: number;
      landKind: number;
      landValue: number;
      landOwner?: string;
    }
  | {
      v: 1;
      kind: "missile.ldMountain";
      island: string;
      target: string;
      point: Point;
      targetPoint: Point;
      comId: number;
      landKind: number;
      landValue: number;
    }
  | {
      v: 1;
      kind: "missile.ldSbase";
      island: string;
      target: string;
      point: Point;
      targetPoint: Point;
      comId: number;
      landKind: number;
      landValue: number;
    }
  | {
      v: 1;
      kind: "missile.ldMonster";
      island: string;
      target: string;
      point: Point;
      targetPoint: Point;
      comId: number;
      monsterKind: number;
    }
  | {
      v: 1;
      kind: "missile.ldSea";
      island: string;
      target: string;
      point: Point;
      targetPoint: Point;
      comId: number;
      landKind: number;
      landValue: number;
      landOwner?: string;
    }
  | {
      v: 1;
      kind: "missile.ldLand";
      island: string;
      target: string;
      point: Point;
      targetPoint: Point;
      comId: number;
      landKind: number;
      landValue: number;
      landOwner?: string;
    }
  | {
      v: 1;
      kind: "missile.waste";
      island?: string;
      target: string;
      point: Point;
      targetPoint: Point;
      comId: number;
      landKind: number;
      landValue: number;
      landOwner?: string;
    }
  | {
      v: 1;
      kind: "missile.monsterHard";
      island?: string;
      target: string;
      point: Point;
      targetPoint: Point;
      comId: number;
      monsterKind: number;
    }
  | {
      v: 1;
      kind: "missile.monsterKill";
      island?: string;
      target: string;
      point: Point;
      targetPoint: Point;
      comId: number;
      monsterKind: number;
    }
  | {
      v: 1;
      kind: "missile.monsterDamage";
      island?: string;
      target: string;
      point: Point;
      targetPoint: Point;
      comId: number;
      monsterKind: number;
    }
  | {
      v: 1;
      kind: "missile.hit";
      island?: string;
      target: string;
      point: Point;
      targetPoint: Point;
      comId: number;
      landKind: number;
      landValue: number;
      landOwner?: string;
      /** 壊れずに残ったとき */
      survived?: boolean;
      /** 巨大地形が戻った先の施設 */
      revertedLandKind?: number;
      revertedLandValue?: number;
    }
  | {
      v: 1;
      kind: "missile.trumpFlip";
      island?: string;
      target: string;
      point: Point;
      targetPoint: Point;
      comId: number;
      cardNumber: number;
    }
  | {
      v: 1;
      kind: "missile.monsterMoney";
      monsterKind: number;
      amount: number;
    }
  | {
      v: 1;
      kind: "missile.refugees";
      island: string;
      amount: number;
    }
  | {
      v: 1;
      kind: "growth.dbaseSelfDestruct";
      island: string;
      point: Point;
      landKind: number;
      landValue: number;
    }
  | {
      v: 1;
      kind: "growth.oilIncome";
      island: string;
      point: Point;
      landKind: number;
      landValue: number;
      amount: number;
      unit?: "money" | "oil";
    }
  | {
      v: 1;
      kind: "growth.oilDry";
      island: string;
      point: Point;
      landKind: number;
      landValue: number;
    }
  | {
      v: 1;
      kind: "growth.slum";
      island: string;
      point: Point;
      landKind: number;
      landValue: number;
    }
  | {
      v: 1;
      kind: "growth.monsterDbaseTrigger";
      island: string;
      point: Point;
      landKind: number;
      landValue: number;
      monsterKind: number;
    }
  | {
      v: 1;
      kind: "growth.monsterTrample";
      island: string;
      point: Point;
      landKind: number;
      landValue: number;
      landOwner?: string;
      monsterKind: number;
    }
  | {
      v: 1;
      kind: "disaster.fire";
      island: string;
      point: Point;
      landKind: number;
      landValue: number;
    }
  | {
      v: 1;
      kind: "wideDamage.vanish";
      island: string;
      point: Point;
      landKind: number;
      landValue: number;
      landOwner?: string;
    }
  | {
      v: 1;
      kind: "wideDamage.monsterSink";
      island: string;
      point: Point;
      monsterKind: number;
    }
  | {
      v: 1;
      kind: "wideDamage.sink";
      island: string;
      point: Point;
      landKind: number;
      landValue: number;
      landOwner?: string;
    }
  | {
      v: 1;
      kind: "wideDamage.monsterBlown";
      island: string;
      point: Point;
      monsterKind: number;
    }
  | {
      v: 1;
      kind: "wideDamage.waste";
      island: string;
      point: Point;
      landKind: number;
      landValue: number;
      landOwner?: string;
    }
  | {
      v: 1;
      kind: "disaster.earthquakeStart";
      island: string;
      point?: Point;
    }
  | {
      v: 1;
      kind: "disaster.earthquakeHit";
      island: string;
      point: Point;
      landKind: number;
      landValue: number;
      damaged?: boolean;
    }
  | {
      v: 1;
      kind: "disaster.starvationStart";
      island: string;
    }
  | {
      v: 1;
      kind: "disaster.starvationHit";
      island: string;
      point: Point;
      landKind: number;
      landValue: number;
      revertedLandKind?: number;
      revertedLandValue?: number;
    }
  | {
      v: 1;
      kind: "disaster.tsunamiStart";
      island: string;
    }
  | {
      v: 1;
      kind: "disaster.tsunamiHit";
      island: string;
      point: Point;
      landKind: number;
      landValue: number;
      damaged?: boolean;
    }
  | {
      v: 1;
      kind: "disaster.monsterAppear";
      island: string;
      point: Point;
      landKind: number;
      landValue: number;
      monsterKind: number;
    }
  | {
      v: 1;
      kind: "disaster.falldownStart";
      island: string;
    }
  | {
      v: 1;
      kind: "disaster.falldownHit";
      island: string;
      point: Point;
      landKind: number;
      landValue: number;
    }
  | {
      v: 1;
      kind: "disaster.typhoonStart";
      island: string;
    }
  | {
      v: 1;
      kind: "disaster.typhoonHit";
      island: string;
      point: Point;
      landKind: number;
      landValue: number;
      landOwner?: string;
      outcome?: "blown" | "damaged" | "destroyed" | "shipwrecked";
    }
  | {
      v: 1;
      kind: "disaster.hugeMeteo";
      island: string;
      point: Point;
    }
  | {
      v: 1;
      kind: "disaster.bigMissile";
      island: string;
      point: Point;
    }
  | {
      v: 1;
      kind: "disaster.meteoSea";
      island: string;
      point: Point;
      landKind: number;
      landValue: number;
    }
  | {
      v: 1;
      kind: "disaster.meteoMountain";
      island: string;
      point: Point;
      landKind: number;
      landValue: number;
    }
  | {
      v: 1;
      kind: "disaster.meteoSbase";
      island: string;
      point: Point;
      landKind: number;
      landValue: number;
    }
  | {
      v: 1;
      kind: "disaster.meteoMonster";
      island: string;
      point: Point;
      monsterKind: number;
    }
  | {
      v: 1;
      kind: "disaster.meteoShallow";
      island: string;
      point: Point;
    }
  | {
      v: 1;
      kind: "disaster.meteoLand";
      island: string;
      point: Point;
      landKind: number;
      landValue: number;
      landOwner?: string;
    }
  | {
      v: 1;
      kind: "disaster.eruptionStart";
      island: string;
      point: Point;
      reEruption?: boolean;
      landKind?: number;
      landValue?: number;
      landOwner?: string;
    }
  | {
      v: 1;
      kind: "disaster.eruptionLand";
      island: string;
      point: Point;
      landKind: number;
      landValue: number;
      landOwner?: string;
    }
  | {
      v: 1;
      kind: "disaster.eruptionShallow";
      island: string;
      point: Point;
      landKind: number;
      landValue: number;
      landOwner?: string;
    }
  | {
      v: 1;
      kind: "disaster.eruptionDamage";
      island: string;
      point: Point;
      landKind: number;
      landValue: number;
      landOwner?: string;
    }
  | {
      v: 1;
      kind: "island.prize";
      island: string;
      prizeKind: number;
      turnPrize?: number;
    }
  | {
      v: 1;
      kind: "island.dead";
      island: string;
    }
  | {
      v: 1;
      kind: "qhako.event";
      eventKey: string;
      island: string;
      target?: string;
      amount?: number;
      point?: Point | "hidden";
      targetPoint?: Point;
      landKind?: number;
      landValue?: number;
      landOwner?: string;
      /** 変化した後の地形 */
      revertedLandKind?: number;
      revertedLandValue?: number;
      comId?: number;
      monsterKind?: number;
      /** 同じ eventKey の中で文を分ける種別 */
      detail?: string;
      /** 取引所のログ: 渡す資源、受け取る資源、制裁の回数 (制裁しないときは無し) */
      trade?: LogTrade;
      tradeFor?: LogTrade;
      penalty?: number;
      prevMonsterKind?: number;
      winReason?: "win" | "bye";
      tournamentStage?: "final" | "semifinal" | "round";
      nextRound?: number;
    }
  | {
      v: 1;
      kind: "qhako.opinion";
      island: string;
      opinionKey: string;
    }
  | {
      v: 1;
      kind: "qhako.vprize";
      island: string;
      prizeIndex: number;
      turn: number;
    }
  | {
      v: 1;
      kind: "qhako.rocket";
      island: string;
      level: number;
      launched: boolean;
      failed?: boolean;
      reward: number;
    }
  | {
      v: 1;
      kind: "qhako.prepareSummary";
      island: string;
      count: number;
      points?: SeichiLogPoint[];
    }
  | {
      v: 1;
      kind: "qhako.worldStats";
      pop: number;
      area: number;
      money: number;
      bank: number;
    }
  | {
      v: 1;
      kind: "qhako.resourceTrade";
      island: string;
      target?: string;
      resource: "ore" | "oil" | "weapon";
      action: "sell" | "aid" | "buy";
      amount: number;
    }
  | {
      v: 1;
      kind: "qhako.missileSummary";
      island?: string;
      target: string;
      point: Point;
      comId: number;
      fired: number;
      hits: number;
      harmless: number;
      weather: number;
      intercepted: number;
    }
  | {
      v: 1;
      kind: "qhako.shipEvent";
      island: string;
      eventKey: string;
      shipKind: number;
      point: Point | "hidden";
      target?: string;
      order?: number;
      landKind?: number;
      landValue?: number;
      landOwner?: string;
      monsterKind?: number;
    }
  | {
      v: 1;
      kind: "qhako.possessVictory";
      island: string;
      target: string;
      ratio: number;
      reward: number;
    }
  | {
      v: 1;
      kind: "qhako.recon";
      island: string;
      target: string;
      point: Point;
      bases: number;
      traps: number;
    }
  | {
      v: 1;
      kind: "qhako.oceanEvent";
      island: string;
      eventKey: string;
      point?: Point;
      monsterKind?: number;
      landKind?: number;
      landValue?: number;
      landOwner?: string;
      comId?: number;
      amount?: number;
    }
  | {
      v: 1;
      kind: "qhako.spaceEvent";
      island: string;
      eventKey: string;
      point?: Point;
      monsterKind?: number;
      landKind?: number;
      landValue?: number;
      landOwner?: string;
      comId?: number;
      amount?: number;
    }
  | {
      v: 1;
      kind: "qhako.monsterBattle";
      island: string;
      target?: string;
      eventKey: string;
      monsterName: string;
      targetMonsterName?: string;
      amount?: number;
      comId?: number;
    };

export type HistoryEvent =
  | {
      v: 1;
      kind: "history.discover";
      island: string;
    }
  | {
      v: 1;
      kind: "history.rename";
      oldName: string;
      newName: string;
    }
  | {
      v: 1;
      kind: "history.giveup";
      island: string;
    }
  | {
      v: 1;
      kind: "history.dead";
      island: string;
    }
  | {
      v: 1;
      kind: "history.dead2";
      island: string;
    }
  | {
      v: 1;
      kind: "history.tournamentLose";
      island: string;
    }
  | {
      v: 1;
      kind: "history.tournamentWin";
      island: string;
    }
  | {
      v: 1;
      kind: "history.tournamentLoseOut";
      island: string;
    }
  | {
      v: 1;
      kind: "history.delete";
      island: string;
    }
  | {
      v: 1;
      kind: "history.prize";
      island: string;
      prizeKind: number;
      turnPrize?: number;
    };

export interface LocaleBundle {
  code: string;
  label: string;
  dateLocale: string;
  format: {
    islandName: (name: string) => string;
    money: (v: number) => string;
    publicMoney: (pm: PublicMoney | null) => string | null;
    pop: (v: number) => string;
    popWithUnit: (v: number) => string;
    food: (v: number) => string;
    ore: (v: number) => string;
    oil: (v: number) => string;
    arms: (v: number) => string;
    area: (v: number) => string;
    tree: (v: number) => string;
    seasonMonth: (month: number) => string;
    scale: (v: number) => string;
    remainingTime: (
      days: number,
      hours: number,
      minutes: number,
      seconds: number,
    ) => string;
    turn: (n: number) => string;
    turnPrize: (turnNum: number) => string;
    commandWithCost: (name: string, cost: number) => string;
    missileArg: (arg: number) => string;
    budget: (amount: number) => string;
    repeatCount: (n: number) => string;
    baseAlt: (level: number, exp: number) => string;
    sbaseAlt: (level: number, exp: number) => string;
    forestAlt: (value: number) => string;
    townAlt: (label: string, value: number) => string;
    mountainMineAlt: (value: number) => string;
    facilityAlt: (label: string, value: number) => string;
    monsterAlt: (name: string, hp: number) => string;
  };
  commands: Record<number, string>;
  lands: {
    name: (kind: number, value: number, ownerIslandName?: string) => string;
    symbol: (kind: number, value: number) => string;
    seaShallowAlt: string;
  };
  monsters: Record<number, string>;
  monuments: Record<number, string>;
  monumentFallback: string;
  prizes: Record<number, string>;
  errors: Record<ErrorCode, string>;
  logs: {
    [K in LogEvent["kind"]]: (e: Extract<LogEvent, { kind: K }>) => LogPart[];
  };
  history: {
    [K in HistoryEvent["kind"]]: (
      e: Extract<HistoryEvent, { kind: K }>,
    ) => LogPart[];
  };
  ui: {
    appTitle: string;
    loading: string;
    noRecords: string;
    layout: {
      backToTop: string;
      maintenance: string;
      oceanMap: string;
      spaceMap: string;
      monsterList: string;
      exchange: string;
      camp: string;
      ranking: string;
      history: string;
      profiles: string;
      lbbs: string;
      analyzer: string;
      help: string;
      rules: string;
      skinLabel: string;
      skins: {
        standard: string;
        khako: string;
        khako2: string;
        ra: string;
        space: string;
        ocean: string;
      };
      languageLabel: string;
    };
    header: {
      rank: string;
      pop: string;
      money: string;
      food: string;
      area: string;
      farm: string;
      factory: string;
      mountain: string;
      ore: string;
      oil: string;
      weapon: string;
      weather: string;
      forecast: string;
      rankPoint: string;
      sfarm: string;
      tower: string;
      seisei: string;
      bank: string;
      port: string;
      safety: string;
      weatherNames: readonly string[];
    };
    map: {
      loading: string;
      xAxisAlt: string;
    };
    logList: {
      turnPrefix: (turn: number) => string;
      secretBadge: string;
      separator: string;
    };
    bbs: {
      titleSuffix: string;
      nameCol: string;
      messageCol: string;
      actionCol: string;
      postButton: string;
      passwordLabel: string;
      indexLabel: string;
      deleteButton: string;
      indexCol: string;
      entriesCol: string;
      emptyEntry: string;
      postedOk: string;
      postFailed: string;
      deletedOk: string;
      deleteFailed: string;
      filterSourceLabel: string;
      filterAll: string;
      filterIslands: string;
      filterSpace: string;
      filterOcean: string;
      filterVisibilityLabel: string;
      typePublic: string;
      typeSecret: string;
      postTargetLabel: string;
      postTypeLabel: string;
    };
    home: {
      fetchError: string;
      advanceTurn: string;
      advancingTurn: string;
      nextUpdatePrefix: string;
      loginHeading: string;
      loginIslandPrompt: string;
      noIslandsOption: string;
      loginPasswordPrompt: string;
      loginSubmit: string;
      loginSubmitNewWindow: string;
      islandsHeading: string;
      islandsHintBefore: string;
      islandsHintBold: string;
      islandsHintAfter: string;
      colRank: string;
      colIsland: string;
      colPop: string;
      colArea: string;
      colMoney: string;
      colFood: string;
      colFarm: string;
      colFactory: string;
      colMountain: string;
      commentLabel: string;
      commentUnregistered: string;
      newIslandHeading: string;
      newIslandNamePrompt: string;
      newIslandSuffix: string;
      newIslandTournamentMonsterPrompt: string;
      newIslandPasswordPrompt: string;
      newIslandPasswordConfirmPrompt: string;
      newIslandSubmit: string;
      newIslandFull: string;
      newIslandFailed: string;
      changeHeading: string;
      changeCostNotice: (costText: string) => string;
      changeIslandPrompt: string;
      changeNamePrompt: string;
      changeNameSuffix: string;
      changeOldPasswordPrompt: string;
      changeNewPasswordPrompt: string;
      changeNewPasswordConfirmPrompt: string;
      changeSubmit: string;
      changeSubmitting: string;
      changeSuccess: string;
      changeFailed: string;
      recentLogsHeading: string;
      historyHeading: string;
      modeSimple: string;
      modeDetail: string;
      modeSettings: string;
      bfHeading: string;
      gameEndedBanner: (winner: string) => string;
      tournamentBanner: (phase: string, round: number) => string;
      colProtection: string;
      colOwner: string;
      colWeather: string;
      colMonsters: string;
      colWarExp: string;
      colOpponent: string;
    };
    islandPage: {
      notFound: string;
      loadFailed: string;
      jumpToIslandLabel: string;
      jumpToIslandButton: string;
      authVisitToggle: string;
      welcomeTitle: (formattedIslandName: string) => LogPart[];
      recentLogsTitle: (formattedIslandName: string) => LogPart[];
      categoryAll: string;
      categoryDevelop: string;
      categoryBuild: string;
      categoryAttack: string;
      categoryManage: string;
      categoryAuto: string;
      hidePopupLabel: string;
      closeMenu: string;
      allWasteShort: string;
      popupDevelopTitle: string;
      popupBuildTitle: string;
      popupAttackTitle: string;
      moveCommandField: string;
      moveUpLabel: string;
      moveDownLabel: string;
      dragHint: string;
      dragDropDeleteHint: string;
      dblClickQtyHint: string;
      quantityPopupTitle: string;
      showTargetMap: string;
      selectOwnIsland: string;
      selectPrevTarget: string;
      targetMapTitle: (islandName: string) => string;
      targetMapHint: string;
      targetMapClose: string;
      targetMapLoading: string;
      targetMapAdded: (
        slot: number,
        cmdName: string,
        x: number,
        y: number,
      ) => string;
      autoCommandLabel: string;
      autoExecuteButton: string;
      mapStatusPlaceholder: string;
      submitReminder: string;
      unsavedLeaveWarning: string;
      shortcutHeading: string;
      shortcutLines: string[];
    };
    newIslandPage: {
      discovered: string;
      named: (formattedIslandName: string) => LogPart[];
    };
    loginPage: {
      selectIslandToLogin: string;
      invalidPassword: string;
      loginFailed: string;
      uninhabited: string;
      unknownCommand: (id: number) => string;
      submitFailed: string;
      commentUpdated: string;
      commentUpdateFailed: string;
      loginHeading: string;
      islandLabel: string;
      selectPrompt: string;
      passwordLabel: string;
      loginSubmit: string;
      planTitle: (formattedIslandName: string) => LogPart[];
      submitPlan: string;
      submittingPlan: string;
      passwordField: string;
      slotField: string;
      commandField: string;
      commandInputField: string;
      addButton: string;
      overwriteButton: string;
      deleteButton: string;
      pointField: string;
      amountField: string;
      targetField: string;
      unsentBanner: string;
      sentBanner: string;
      formatSlotMissile: (
        targetIsland: string,
        x: number,
        y: number,
        cmdName: string,
      ) => LogPart[];
      formatSlotTarget: (targetIsland: string, cmdName: string) => LogPart[];
      formatSlotPoint: (x: number, y: number, cmdName: string) => LogPart[];
      commentHeading: string;
      commentLabel: string;
      commentSubmit: string;
      commentSubmitting: string;
      recentLogsTitle: (formattedIslandName: string) => LogPart[];
      categoryAll: string;
      categoryDevelop: string;
      categoryBuild: string;
      categoryAttack: string;
      categoryManage: string;
      categoryAuto: string;
      hidePopupLabel: string;
      closeMenu: string;
      allWasteShort: string;
      popupDevelopTitle: string;
      popupBuildTitle: string;
      popupAttackTitle: string;
      moveCommandField: string;
      moveUpLabel: string;
      moveDownLabel: string;
      dragHint: string;
      dragDropDeleteHint: string;
      dblClickQtyHint: string;
      quantityPopupTitle: string;
      showTargetMap: string;
      selectOwnIsland: string;
      selectPrevTarget: string;
      targetMapTitle: (islandName: string) => string;
      targetMapHint: string;
      targetMapClose: string;
      targetMapLoading: string;
      targetMapAdded: (
        slot: number,
        cmdName: string,
        x: number,
        y: number,
      ) => string;
      autoCommandLabel: string;
      autoExecuteButton: string;
      mapStatusPlaceholder: string;
      submitReminder: string;
      unsavedLeaveWarning: string;
      shortcutHeading: string;
      shortcutLines: string[];
      commandHelpHeading: string;
      navHeading: string;
      islandSettingsHeading: string;
      islandSettingsSave: string;
      islandSettingsSaved: string;
      ownerNameLabel: string;
      commentLabelsLabel: string;
      orderFlagLabels: readonly string[];
      orderFlagHelp: readonly { title: string; lines: readonly string[] }[];
      categoryMissile: string;
      categoryMonster: string;
      categorySpace: string;
      categoryOcean: string;
      presentPopupLabel: string;
      popupPresentTitle: string;
      popupMissileTitle: string;
      popupUndergroundTitle: string;
      popupSpaceTitle: string;
      popupOceanTitle: string;
      presentNames: readonly string[];
      presentBuild: string;
      presentAid: string;
      presentBuildLabel: (name: string) => string;
      presentAidLabel: (name: string, count: number) => string;
      noPresents: string;
      ugFacilityNames: readonly string[];
      allForestShort: string;
      point2Field: string;
      lockCoord1: string;
      lockCoord2: string;
      targetModeIsland: string;
      targetModeUnderground: string;
      targetModeSpace: string;
      targetModeOcean: string;
      formatSlotPoint2: (
        x: number,
        y: number,
        tx: number,
        ty: number,
        cmdName: string,
      ) => LogPart[];
      formatSlotSpace: (
        spaceName: string,
        x: number,
        y: number,
        cmdName: string,
        particle?: "で" | "に" | "へ",
      ) => LogPart[];
      undergroundHeading: string;
      petMonsterHeading: string;
      petMonsterNameLabel: string;
      petMonsterImageLabel: string;
      petMonsterSave: string;
      petMonsterSaved: string;
      exchangeNotice: (count: number) => string;
      floatingNaviLabel: string;
      punishNames: readonly string[];
    };
    historyPage: {
      delayedCommandsEmpty: string;
    };
    rankingPage: {
      islandNameLabel: string;
      pointsLabel: string;
      monsterKillsLabel: string;
      monsterKillCountLabel: string;
    };
    helpPage: {
      title: string;
      subtitle: string;
    };
    rulesPage: {
      title: string;
      loading: string;
      labels: {
        tournamentMode: string;
        warMode: string;
        survivalMode: string;
        allyMode: string;
        allyBbs: string;
        allyDisp: string;
        flexTime: string;
        giveupTurn: string;
        costChangeName: string;
        bigcityFood: string;
        bigcityFoodNormal: string;
        bigcityFoodTriple: string;
        bigCityMFlg: string;
        aidMinPopUnlimited: string;
        spaceEfficiency: string;
        spaceIncome: string;
        dBaseAuto: string;
        maxExpPoint: string;
        winMoney: string;
        winFood: string;
        winWeapon: string;
        colonyDelayTurns: string;
        sSendMonsterDelayTurns: string;
        sendMonsterDelayTurns: string;
        disableBuyCommand: string;
      };
    };
    maintenancePage: {
      title: string;
      authFailed: string;
      resetFailed: string;
      resetSuccess: string;
      invalidUnixSeconds: string;
      timeUpdateFailed: string;
      timeUpdateSuccess: string;
      backupCreateFailed: string;
      backupCreateSuccess: string;
      backupRestoreFailed: string;
      backupRestoreSuccess: (slot: number) => string;
      backupDeleteFailed: string;
      backupDeleteSuccess: (slot: number) => string;
      masterPasswordLabel: string;
      fetchStatus: string;
      fetchingStatus: string;
      activeDataHeading: string;
      statusSummary: (turn: number, count: number) => string;
      lastUpdatedLabel: string;
      epochPrefix: string;
      epochUnitAndSubmit: string;
      updateTimeButton: string;
      createBackupButton: string;
      resetButton: string;
      backupsHeading: string;
      noBackups: string;
      colSlot: string;
      colTurn: string;
      colLastUpdated: string;
      colCreatedAt: string;
      colActions: string;
      backupSlotLabel: (slot: number) => string;
      restoreButton: string;
      deleteButton: string;
      autoBackupDisabledNote: string;
      pitrHeading: string;
      pitrDescription: (days: number) => string;
      pitrStatusAvailable: (days: number) => string;
      pitrStatusUnavailableLocal: string;
      pitrStatusUnsupported: string;
      pitrCurrentBookmarkLabel: string;
      pitrRefreshBookmarkButton: string;
      pitrCopyButton: string;
      pitrCopiedMessage: string;
      pitrRestoreByTimeHeading: string;
      pitrQuickPresetsLabel: string;
      pitrResolveBookmarkButton: string;
      pitrRestoreByTimeButton: string;
      pitrResolvedBookmarkLabel: string;
      pitrRestoreByBookmarkHeading: string;
      pitrBookmarkPlaceholder: string;
      pitrRestoreByBookmarkButton: string;
      pitrConfirmHeading: string;
      pitrConfirmDescription: string;
      pitrConfirmExecuteButton: string;
      pitrCancelButton: string;
      pitrRestoreSuccess: string;
      pitrRestoreFailed: string;
      pitrBookmarkFetchFailed: string;
      pitrUndoHeading: string;
      pitrUndoBookmarkLabel: string;
      pitrUndoButton: string;
      pitrInvalidDateTime: string;
      pitrFutureTimestamp: string;
      pitrOutOfRangeTimestamp: (days: number) => string;
      pitrBookmarkRequired: string;
    };
  };
}
