import rawSettings from "#settings";

export type Ruleset = "classic" | "qhako";
export type GameMode =
  | "normal"
  | "war"
  | "survival"
  | "tournament"
  | "tournament_monster";

export interface FlexTimeSlot {
  startHour: number;
  endHour: number;
  unitTime: number;
}

export interface Settings {
  // ルールセット
  ruleset: Ruleset;

  // パスワード設定
  /** マスターパスワード（すべての島のパスワードを代用可能。例: 他の島のパスワード変更等） */
  masterPassword: string;
  /** 特殊パスワード（名前変更を行うと、その島の資金・食料が最大値になる。実際に名前を変える必要はない） */
  specialPassword: string;
  guestPassword?: string;
  passwordIterations: number;

  // ゲームの進行やファイルなど
  unitTime: number; // 1ターンが何秒か
  /**
   * ターン順の更新間隔。数値は時間単位 (Perl @HflexTime)、オブジェクトは unitTime(秒) だけを使う。
   * 「現在のターン % 個数」番目が次の更新までの間隔になる
   */
  flexTime: Array<number | FlexTimeSlot>;
  lastTurn: number; // 終了ターン上限 (0で無制限)
  repeatTurn: number; // 1回の更新で進めるターン数
  gameMode: GameMode; // ゲームモード
  // 戦争・サバイバル・トーナメントは組み合わせられる (Perl hako-init.cgi の独立した3設定)。
  // gameMode の代わりに書くか、gameModeFlags にまとめて書く (判定は core/gameMode.ts)
  warFlg?: number | boolean; // 戦争モード ($HwarFlg)
  survFlg?: number | boolean; // 簡易サバイバル ($HsurvFlg)
  tournamentMode?: 0 | 1 | 2; // 簡易トーナメント (2:怪獣付き) ($Htournament)
  gameModeFlags?: { war?: boolean; survival?: boolean; tournament?: 0 | 1 | 2 };
  survivalStartTurn: number; // 簡易サバイバル開始ターン ($Hsstartturn)
  survivalInterval: number; // 簡易サバイバル沈没間隔ターン ($Hsurvivalturn)
  survivalPrize: number; // 簡易サバイバル優勝賞金 (qhako では優勝判定が無く使わない)
  maxIsland: number; // 島の最大数
  topLogTurn: number; // トップページに表示するログのターン数
  logMax: number; // ログ保持ターン数
  logOmit2: 0 | 1 | 2; // 整地ログを1本化するか (0:しない, 1:座標あり, 2:座標なし) ($HlogOmit2)
  historyMax: number; // 発見ログ保持行数
  weatherMax: number; // 天気ログ保持行数 ($HWeatherMax)
  useLbbs: number; // ローカル掲示板を使用するかどうか（0:使用しない、1:使用する）
  lbbsMax: number; // ローカル掲示板行数
  lbbsAuth: number; // ローカル掲示板のパスワード認証 (0:無, 1:有) ($HlbbsAuth)
  lbbsAnon: number; // ローカル掲示板の匿名発言許可 (0:禁止, 1:許可) ($HlbbsAnon)
  lbbsSpeaker: number; // ローカル掲示板の発言者名表示 (0:表示しない, 1:表示する) ($HlbbsSpeaker)
  lipdisp: number; // ローカル掲示板IP表示 (0:しない, 1:する) ($Hlipdisp)
  allyFlg: number; // 陣営機能 (0:無効, 1:有効) ($Hallyflg)
  allyBbs: number; // 同陣営内極秘通信の認証観光閲覧 (0:無効, 1:有効) ($Hallybbs)
  allyDisp: number; // 同陣営内命令・戦力の作戦本部参照 (0:無効, 1:有効) ($HallyDisp)
  disHangen: number; // 災害半減期 (0:しない, 1:する, 2:する+TOP表示) ($Hdishangen)
  backupTurn: number; // バックアップを何ターンおきに取るか
  backupTimes: number; // バックアップを何回分残すか
  giveupTurn: number; // 放棄コマンド自動入力ターン数
  commandMax: number; // コマンド入力限界数
  islandSize: number; // 島の大きさ
  /** 他人から資金を見えなくするか（0: 見えない / 1: 見える / 2: 100の位で四捨五入） */
  hideMoneyMode: number;
  debug: number; // デバッグモード（1だと「ターンを進める」ボタンが使用できる）
  // ページ下部の表示 (Perl hako-main.cgi:2520-2551)。管理者名と連絡先は誰でも見られる
  adminName?: string; // 管理者名 ($adminName)。未設定なら表示しない
  adminEmail?: string; // 管理者のメールアドレス ($email)。未設定なら表示しない
  performance?: number; // CPU時間の表示 (0:しない, 1:する) ($Hperformance)

  // 遅延コマンドの遅延ターン数 ($HcomcolonyTurn / $HcomSSendMonsterTurn / $HcomSendMonsterTurn)
  colonyDelayTurns: number; // コロニー落し遅延ターン数
  sSendMonsterDelayTurns: number; // S怪獣派遣遅延ターン数
  sendMonsterDelayTurns: number; // 怪獣派遣遅延ターン数

  // 資金、食料などの設定値と単位
  initialMoney: number; // 初期資金
  initialFood: number; // 初期食料
  maxMoney: number; // 最大資金
  maxFood: number; // 最大食料
  maxOre: number; // 最大鉱石
  maxOil: number; // 最大石油
  maxWeapon: number; // 最大兵器
  aidMinPop: number; // 援助可能最低人口（0なら制限なし）
  attackRestrictTurn: number; // 発見から攻撃系制限ターン数（0なら制限なし）
  initialArea: number; // 初期面積（0ならランダム/classic固定生成）
  initialBase: number; // 初期ミサイル基地数
  possessThreshold: number; // 占有率勝敗閾値（マス数基準、0なら無効）
  unProtectionTurns: number; // 国連保護ターン数（0なら無効）
  disableBuyCommand?: boolean; // 資源購入コマンドを禁止するか ($Hbuycommand)
  unitMoney: string; // お金の単位
  unitFood: string; // 食料の単位
  unitPop: string; // 人口の単位
  unitArea: string; // 広さの単位
  unitTree: string; // 木の数の単位
  treeValue: number; // 木の単位当たりの売値
  costChangeName: number; // 名前変更のコスト
  eatenFood: number; // 人口1単位あたりの食料消費量
  bigcityFood?: number; // 大都市食料追加消費無効化 ($HbigcityFood: 0=400消費あり, 1=なし)
  bigCityMFlg: number; // 大都市への怪獣出現切替 ($HbigCityMFlg: 1=出現する, 0=出現しない)

  // トーナメント予選切替ターン ($HyosenTurn, 既定 48)
  yosenTurn?: number;

  // アクセスログ・解析設定 (Perl init-game.cgi:62,67 / analyzer.cgi:40)
  topAxes: 0 | 1 | 2; // 0:記録しない, 1:開発画面ログイン・資源取引操作のみ記録(Perl準拠・リファラ非記録・遷移記録), 2:トップ系のみ記録
  axesMax: number; // 生アクセスログ最大保持件数 ($HaxesMax, 既定500)
  refererHide: boolean; // リファラ非表示フラグ ($referer_hide, 既定true)

  // セキュリティ検証設定 (Perl init-game.cgi:52-59 / hako-main.cgi:128-202)
  checkID?: number; // クライアント保持ID (localStorage / x-owner-island-id) による重複管理防止 (0:しない, 1:する) ($checkID)
  checkImg?: number; // ローカル画像設定必須チェック (0:しない, 1:する) ($checkImg)
  freePassIds?: number[]; // 重複管理・ローカル画像チェック免除島ID一覧 (@freepass)
  linkCheck?: number; // 直リンク禁止 (0:しない, 1:する) ($Hlinkcheck)
  allowedReferers?: string[]; // 許可リファラURL接頭辞 (@HokURL)
  defaultImageDir?: string; // 既定画像ディレクトリ ($HimageDir)

  // 資源取引所 (Perl exchange.cgi:24-60)。省略時は Perl の既定値。管理画面の指定が優先される
  exchangeDelTurns?: number; // 不成立の取引を破棄するまでのターン数 ($HexchangeDelTurns=12)
  exchangeRates?: number[]; // 資金・食料・鉱石・原油・兵器の数量倍率 (@HexchangeRate=10,10,10,10,10)
  exchangeMerchantPercents?: number[]; // 農業・鉱石・原油・武器組合の出現確率(%) (@HexchangeMerchantPercent=80,60,50,40)
  exchangeAutoMode?: number | boolean; // 島同士の取引 (0:手動, 1:自動) ($HexchangeAutoMode)
  exchangePenaltySwitch?: number | boolean; // 不履行への制裁 (0:行わない, 1:行う) ($HpenaltyExchangeSwitch)
  exchangePenaltyAttack?: 0 | 1 | 2 | 3; // 制裁手段 (0:ミサイル, 1:人造怪獣, 2:記念碑, 3:ランダム) ($HexchangePenaltyAttack)

  // 基地の経験値
  maxExpPoint: number; // 経験値の最大値（ただし、最大でも255まで）
  baseLevelUp: number[]; // ミサイル基地（経験値がいくつでレベルアップか）
  sBaseLevelUp: number[]; // 海底基地（経験値がいくつでレベルアップか）

  // 防衛施設の自爆
  dBaseAuto: number; // 怪獣に踏まれた時自爆するなら1、しないなら0

  // 災害（通常災害発生率、確率は0.1%単位）
  disEarthquake: number; // 地震
  disTsunami: number; // 津波
  disTyphoon: number; // 台風
  disMeteo: number; // 隕石
  disHugeMeteo: number; // 巨大隕石
  disEruption: number; // 噴火
  disAEruption: number; // 再噴火 ($HdisAEruption=4)
  disFire: number; // 火災
  disMaizo: number; // 埋蔵金
  disAkasio: number; // 赤潮 ($HdisAkasio=30)
  disVGHarvest: number; // 大豊作 ($HdisVGHarvest=10)
  disGHarvest: number; // 豊作 ($HdisGHarvest=50)
  disBHarvest: number; // 凶作 ($HdisBHarvest=40)
  disPirate: number; // 海賊船 ($HdisPirate=20)
  disTreasureS: number; // 宝船 ($HdisTreasureS=1)
  disTinka: number; // 温泉による地盤沈下(0.01%単位) ($HdisTinka=9)
  disKLimit: number; // 海底系限界値(%) ($HdisKLimit=50)
  disPollution: number; // 公害(人口1万人当たり0.01%単位) ($HdisPollution=1)
  maxdisPollution: number; // 公害最大(0.1%単位) ($HmaxdisPollution=24)
  disCrime: number; // 犯罪発生率(0.01%単位) ($HdisCrime=10)
  disSHugeMeteo: number; // 宇宙工場1つあたり巨大隕石発生率(0.0001%単位×開発面積) ($HdisSHugeMeteo=25)

  // 地盤沈下
  disFallBorder: number; // 安全限界の広さ(Hex数)
  disFalldown: number; // その広さを超えた場合の確率

  // 怪獣
  disMonsBorder1: number; // 人口基準1(怪獣レベル1)
  disMonsBorder2: number; // 人口基準2(怪獣レベル2)
  disMonsBorder3: number; // 人口基準3(怪獣レベル3)
  disMonsBorder4: number; // 人口基準4(怪獣レベル4)
  disMonsBorder5: number; // 人口基準5(怪獣レベル5)
  disMonster: number; // 単位面積あたりの出現率(0.01%単位)
  disMonsterU: number; // 単位面積あたりの埋め立ていのら・海風船出現値 ($HdisMonsterU=20000)
  disSpaceMonster1: number; // 宇宙での怪獣出現値(怪獣有り) ($HdisSpaceMonster1=30000)
  disSpaceMonster2: number; // 宇宙での怪獣出現値(怪獣無し) ($HdisSpaceMonster2=10000)
  disSeaMonster: number; // 海域での怪獣出現値 ($HdisSeaMonster=8000)
  monsterLevel: number[]; // 各基準において出てくる怪獣の番号の最大値
  monsterLevels: number[][]; // 各基準において出てくる怪獣IDホワイトリスト (@HmonsterL1..L5)
  monsterName: string[]; // 怪獣の名前（0は人造）
  monsterBHP: number[]; // 最低体力
  monsterDHP: number[]; // 体力の幅
  /**
   * 特殊能力の内容:
   * 0: 特になし
   * 1: 足が速い（最大2歩あるく）
   * 2: 足がとても速い（最大何歩あるくか不明）
   * 3: 奇数ターンは硬化
   * 4: 偶数ターンは硬化
   * 5: 常に硬化だが25%で当たる
   * 6: 命令処理より先に移動(0-1歩)
   * 7: 命令処理より先に移動(最大何歩あるくか不明)
   * 8: 周囲1ヘクスに霧を出す
   * 9: 回復する（毎ターンMAX）
   */
  monsterSpecial: number[];
  monsterExp: number[]; // 経験値
  monsterValue: number[]; // 死体の値段
  monsterImage: string[]; // 画像ファイル
  monsterImage2: string[]; // 画像ファイルその2(硬化中)

  // 油田
  oilMoney: number; // 油田の収入
  oilRatio: number; // 油田の枯渇確率

  // 記念碑
  monumentName: string[]; // 記念碑の名前
  monumentImage: string[]; // 画像ファイル

  // 賞関係
  turnPrizeUnit: number; // ターン杯を何ターン毎に出すか
  turnPrizeVarious: number; // 部門賞・統計履歴記録を何ターン毎に行うか
  prize: string[]; // 賞の名前

  // 地形番号
  landSea: number; // 海
  landWaste: number; // 荒地
  landPlains: number; // 平地
  landTown: number; // 町系
  landForest: number; // 森
  landFarm: number; // 農場
  landFactory: number; // 工場
  landBase: number; // ミサイル基地
  landDefence: number; // 防衛施設
  landMountain: number; // 山
  landMonster: number; // 怪獣
  landSbase: number; // 海底基地
  landOil: number; // 海底油田
  landMonument: number; // 記念碑
  landHaribote: number; // ハリボテ
}

// 戦争モード用基地経験値テーブル (Perl init-game.cgi:243-248)
export const WAR_BASE_LEVEL_UP: readonly number[] = [
  10, 30, 50, 70, 100, 150, 200, 250,
];
export const WAR_SBASE_LEVEL_UP: readonly number[] = [20, 60, 120, 200, 250];

export const RULESET_PRESETS: Record<Ruleset, Partial<Settings>> = {
  classic: {
    maxIsland: 30,
    backupTurn: 12,
    commandMax: 20,
    islandSize: 12,
    maxExpPoint: 200,
    baseLevelUp: [20, 60, 120, 200],
    sBaseLevelUp: [50, 200],
    initialMoney: 100,
    maxMoney: 9999,
    maxFood: 9999,
    maxOre: 99999,
    maxOil: 99999,
    maxWeapon: 99999,
    aidMinPop: 0,
    attackRestrictTurn: 0,
    initialArea: 0,
    initialBase: 1,
    costChangeName: 500,
    oilMoney: 1000,
    possessThreshold: 0,
    unProtectionTurns: 0,
    survivalStartTurn: 0,
    survivalInterval: 10,
    colonyDelayTurns: 2,
    sSendMonsterDelayTurns: 2,
    sendMonsterDelayTurns: 1,
    logOmit2: 0,
    lbbsAuth: 0,
    lbbsAnon: 1,
    lbbsSpeaker: 1,
    lipdisp: 0,
    allyFlg: 0,
    allyBbs: 0,
    allyDisp: 0,
    disHangen: 0,
    disHugeMeteo: 5,
    disAEruption: 4,
    disAkasio: 30,
    disVGHarvest: 10,
    disGHarvest: 50,
    disBHarvest: 40,
    disPirate: 20,
    disTreasureS: 1,
    disTinka: 9,
    disKLimit: 50,
    disPollution: 1,
    maxdisPollution: 24,
    disCrime: 10,
    disSHugeMeteo: 25,
    disMonsterU: 20000,
    disSpaceMonster1: 30000,
    disSpaceMonster2: 10000,
    disSeaMonster: 8000,
    bigcityFood: 0,
    bigCityMFlg: 1,
    guestPassword: "guest",
    checkID: 0,
    checkImg: 0,
    freePassIds: [],
    linkCheck: 0,
    allowedReferers: [],
    defaultImageDir: "/img",
    disMonsBorder1: 1000,
    disMonsBorder2: 2500,
    disMonsBorder3: 4000,
    disMonsBorder4: 6000,
    disMonsBorder5: 8000,
    disMonster: 3,
    monsterLevel: [2, 5, 7],
    monsterLevels: [
      [0, 1, 2],
      [0, 1, 2, 3, 4, 5],
      [0, 1, 2, 3, 4, 5, 6, 7],
    ],
    monsterName: [
      "メカいのら",
      "いのら",
      "サンジラ",
      "レッドいのら",
      "ダークいのら",
      "いのらゴースト",
      "クジラ",
      "キングいのら",
    ],
    monsterBHP: [2, 1, 1, 3, 2, 1, 4, 5],
    monsterDHP: [0, 2, 2, 2, 2, 0, 2, 2],
    monsterSpecial: [0, 0, 3, 0, 1, 2, 4, 0],
    monsterExp: [5, 5, 7, 12, 15, 10, 20, 30],
    monsterValue: [0, 400, 500, 1000, 800, 300, 1500, 2000],
    monsterImage: [
      "monster7.gif",
      "monster0.gif",
      "monster5.gif",
      "monster1.gif",
      "monster2.gif",
      "monster8.gif",
      "monster6.gif",
      "monster3.gif",
    ],
    monsterImage2: ["", "", "monster4.gif", "", "", "", "monster4.gif", ""],
    monumentName: ["モノリス", "平和記念碑", "戦いの碑"],
    monumentImage: ["monument0.gif", "monument1.gif", "monument2.gif"],
    prize: [
      "ターン杯",
      "繁栄賞",
      "超繁栄賞",
      "究極繁栄賞",
      "平和賞",
      "超平和賞",
      "究極平和賞",
      "災難賞",
      "超災難賞",
      "究極災難賞",
    ],
  },
  qhako: {
    maxIsland: 20,
    backupTurn: 1,
    commandMax: 30,
    islandSize: 16,
    maxExpPoint: 250,
    baseLevelUp: [20, 60, 120, 200, 250],
    sBaseLevelUp: [50, 200, 250],
    initialMoney: 2000,
    maxMoney: 99999,
    maxFood: 99999,
    maxOre: 9999,
    maxOil: 9999,
    maxWeapon: 9999,
    aidMinPop: 1000,
    attackRestrictTurn: 10,
    initialArea: 0,
    initialBase: 3,
    costChangeName: 0,
    oilMoney: 400,
    possessThreshold: 0,
    unProtectionTurns: 50,
    survivalStartTurn: 100,
    survivalInterval: 6,
    colonyDelayTurns: 2,
    sSendMonsterDelayTurns: 2,
    sendMonsterDelayTurns: 1,
    logOmit2: 1,
    lbbsAuth: 1,
    lbbsAnon: 0,
    lbbsSpeaker: 1,
    lipdisp: 0,
    allyFlg: 0,
    allyBbs: 0,
    allyDisp: 1,
    disHangen: 0,
    disAkasio: 30,
    disVGHarvest: 10,
    disGHarvest: 50,
    disBHarvest: 40,
    disPirate: 20,
    disTreasureS: 1,
    disTinka: 9,
    disKLimit: 50,
    disPollution: 1,
    maxdisPollution: 24,
    disCrime: 10,
    disSHugeMeteo: 25,
    disHugeMeteo: 4,
    disAEruption: 4,
    disMonsterU: 20000,
    disSpaceMonster1: 30000,
    disSpaceMonster2: 10000,
    disSeaMonster: 8000,
    bigcityFood: 0,
    bigCityMFlg: 1,
    guestPassword: "bbsPass",
    checkID: 1,
    checkImg: 0,
    freePassIds: [],
    linkCheck: 0,
    allowedReferers: [],
    defaultImageDir: "/img",
    disMonsBorder1: 1000,
    disMonsBorder2: 2500,
    disMonsBorder3: 4000,
    disMonsBorder4: 6000,
    disMonsBorder5: 8000,
    disMonster: 2.6,
    monsterLevel: [7, 14, 21, 28, 35],
    monsterLevels: [
      [1, 2],
      [1, 2, 3, 4, 5],
      [1, 2, 3, 4, 5, 6, 7],
      [1, 3, 4, 5, 6, 7, 8, 9, 10, 24, 26],
      [3, 4, 5, 6, 7, 8, 9, 10, 19, 24, 26, 27],
    ],
    monsterName: [
      "メカいのら",
      "いのら",
      "サンジラ",
      "レッドいのら",
      "ダークいのら",
      "いのらゴースト",
      "クジラ",
      "キングいのら",
      "メタルいのら",
      "シーいのら",
      "デビルいのら",
      "メカジラ",
      "エンシェントいのら",
      "イダテン",
      "ラピットいのら",
      "ジバクレイ",
      "埋め立ていのら",
      "タイムボカン",
      "反撃いのら",
      "アシュラ",
      "スペースいのら",
      "シーゴースト",
      "グラテネスいのら",
      "カネゴン",
      "リッチいのら",
      "海底メカいのら",
      "迷彩いのら",
      "分裂いのら",
      "てるてるいのら",
      "逆さてるてる",
      "回復いのら",
      "ゴールドゴースト",
      "宇宙怪獣(緑)",
      "宇宙怪獣(黄)",
      "宇宙怪獣(赤)",
      "宇宙怪獣(青)",
    ],
    monsterBHP: [
      2, 1, 1, 3, 2, 1, 4, 5, 2, 3, 6, 2, 2, 1, 2, 2, 2, 2, 5, 8, 5, 3, 2, 2, 2,
      1, 3, 6, 2, 2, 5, 1, 2, 4, 2, 6,
    ],
    monsterDHP: [
      3, 2, 2, 2, 2, 0, 2, 2, 2, 2, 3, 3, 3, 2, 2, 2, 2, 2, 2, 2, 2, 2, 3, 2, 2,
      3, 3, 4, 2, 2, 0, 3, 2, 2, 2, 3,
    ],
    monsterSpecial: [
      2, 0, 3, 0, 1, 2, 4, 0, 2, 0, 1, 5, 5, 6, 7, 2, 0, 0, 8, 0, 7, 7, 8, 0, 0,
      5, 2, 0, 0, 0, 9, 5, 0, 1, 2, 0,
    ],
    monsterExp: [
      10, 5, 7, 12, 15, 10, 20, 30, 100, 35, 50, 10, 20, 15, 40, 15, 15, 20, 80,
      70, 60, 40, 12, 20, 90, 10, 30, 10, 10, 10, 60, 10, 15, 20, 25, 40,
    ],
    monsterValue: [
      0, 400, 500, 1000, 800, 300, 1500, 2000, 1000, 2000, 3000, 100, 3000,
      1000, 2000, 1000, 1200, 1500, 6000, 4000, 3500, 2000, 200, 4000, 300, 100,
      2000, 500, 1000, 1000, 5000, 9999, 2000, 3000, 3500, 5000,
    ],
    monsterImage: [
      "monster7.gif",
      "monster0.gif",
      "monster5.gif",
      "monster1.gif",
      "monster2.gif",
      "monster8.gif",
      "monster6.gif",
      "monster3.gif",
      "monster9.gif",
      "monster10.gif",
      "monster11.gif",
      "monster12.gif",
      "monster13.gif",
      "monster14.gif",
      "monster15.gif",
      "monster16.gif",
      "monster17.gif",
      "monster18.gif",
      "monster19.gif",
      "monster20.gif",
      "monster21.gif",
      "monster22.gif",
      "monster23.gif",
      "monster24.gif",
      "monster25.gif",
      "monster26.gif",
      "land1.gif",
      "monster27.gif",
      "monster28.gif",
      "monster29.gif",
      "monster30.gif",
      "monster31.gif",
      "cmonster1.gif",
      "cmonster2.gif",
      "cmonster3.gif",
      "cmonster4.gif",
    ],
    monsterImage2: [
      "",
      "",
      "monster4.gif",
      "",
      "",
      "",
      "monster4.gif",
      "",
      "",
      "",
      "",
      "",
      "",
      "",
      "",
      "",
      "",
      "",
      "",
      "",
      "",
      "",
      "",
      "",
      "",
      "",
      "",
      "",
      "",
      "",
      "",
      "",
      "",
      "",
      "",
      "",
    ],
    monumentName: [
      "モノリス",
      "平和記念碑",
      "戦いの碑",
      "廉価記念碑",
      "予備記念碑",
      "予備記念碑",
      "予備記念碑",
      "予備記念碑",
      "災害の碑",
      "純金の碑",
      "怪獣記念碑",
      "ロケット記念碑",
      "ロケット台(LV1)",
      "ロケット台(LV2)",
      "ロケット台(LV3)",
      "ロケット台(LV4)",
      "ロケット台(LV5)",
      "ロケット台(LV6)",
      "ロケット台(LV7)",
    ],
    monumentImage: [
      "monument0.gif",
      "monument0.gif",
      "monument0.gif",
      "monument0.gif",
      "monument0.gif",
      "monument0.gif",
      "monument0.gif",
      "monument0.gif",
      "monumentP.gif",
      "monumentG.gif",
      "monumentM.gif",
      "monument3.gif",
      "monument4.gif",
      "monument4.gif",
      "monument4.gif",
      "monument4.gif",
      "monument4.gif",
      "monument4.gif",
      "monument4.gif",
    ],
    prize: [
      "ターン杯",
      "繁栄賞",
      "超繁栄賞",
      "究極繁栄賞",
      "平和賞",
      "超平和賞",
      "究極平和賞",
      "災難賞",
      "超災難賞",
      "究極災難賞",
      "宇宙賞",
      "究想いのら賞",
    ],
  },
};

/**
 * qhako で、設定ファイルに書かれていない項目を補う既定値 (Perl hako-init.cgi / init-game.cgi)。
 * サーバー管理者が決める値なので RULESET_PRESETS には入れず、未定義の項目だけを埋める
 * (RULESET 環境変数などでルールセットを切り替えても settings.json の値を上書きしない)。
 * パスワードは既定値を持たない。
 */
export const QHAKO_CONFIG_DEFAULTS: Partial<Settings> = {
  // hako-init.cgi
  unitTime: 21600, // $HunitTime
  flexTime: [], // $HflexTimeSet = 0
  lastTurn: 0, // $HlastTurn
  repeatTurn: 1, // $HrepeatTurn
  gameMode: "normal", // $HwarFlg = $HsurvFlg = $Htournament = 0
  lbbsMax: 10, // $HlbbsMax
  debug: 0, // Perl は 1。公開範囲が違うため hakojs は無効を既定とする
  initialFood: 100, // $HinitialFood
  performance: 1, // $Hperformance
  // init-game.cgi
  topLogTurn: 12, // $HtopLogTurn
  logMax: 12, // $HlogMax
  historyMax: 10, // $HhistoryMax
  useLbbs: 1, // $HuseLbbs
  backupTimes: 4, // $HbackupTimes
  giveupTurn: 28, // $HgiveupTurn
  hideMoneyMode: 2, // $HhideMoneyMode
  unitMoney: "億円", // $HunitMoney
  unitFood: "00トン", // $HunitFood
  unitPop: "00人", // $HunitPop
  unitArea: "00万坪", // $HunitArea
  unitTree: "00本", // $HunitTree
  treeValue: 5, // $HtreeValue
  eatenFood: 0.2, // $HeatenFood
  dBaseAuto: 1, // $HdBaseAuto
  disEarthquake: 5, // $HdisEarthquake
  disTsunami: 15, // $HdisTsunami
  disTyphoon: 20, // $HdisTyphoon
  disMeteo: 15, // $HdisMeteo
  disEruption: 10, // $HdisEruption
  disFire: 10, // $HdisFire
  disMaizo: 10, // $HdisMaizo
  disFallBorder: 90, // $HdisFallBorder
  disFalldown: 30, // $HdisFalldown
  oilRatio: 40, // $HoilRatio
  turnPrizeUnit: 100, // $HturnPrizeUnit
  // hakojs 独自 (settings.sample.json と同じ値)
  survivalPrize: 20000,
  passwordIterations: 8000,
};

function fillQhakoConfigDefaults(target: Partial<Settings>): void {
  const values = target as Record<string, unknown>;
  for (const [key, value] of Object.entries(QHAKO_CONFIG_DEFAULTS)) {
    if (values[key] === undefined) {
      values[key] = structuredClone(value);
    }
  }
}

const rawPartial = rawSettings as Partial<Settings>;
export function buildDefaultSettings(partial: Partial<Settings>): Settings {
  const initialRuleset: Ruleset = isValidRuleset(partial.ruleset)
    ? partial.ruleset
    : "classic";
  const built = {
    logOmit2: 1,
    topAxes: 1,
    bigCityMFlg: 1,
    axesMax: 500,
    refererHide: true,
    turnPrizeVarious: 20,
    weatherMax: 400,
    ...structuredClone(RULESET_PRESETS[initialRuleset]),
    ...structuredClone(partial),
    ruleset: initialRuleset,
  } as Settings;
  if (initialRuleset === "qhako") {
    fillQhakoConfigDefaults(built);
  }
  return built;
}
export const defaultSettings: Settings = buildDefaultSettings(rawPartial);
const settings: Settings = structuredClone(defaultSettings);

export function isValidRuleset(value: unknown): value is Ruleset {
  return value === "classic" || value === "qhako";
}

export function getRuleset(): Ruleset {
  return settings.ruleset;
}

export function isQhakoRuleset(): boolean {
  return settings.ruleset === "qhako";
}

/** Perl init-game.cgi:259, hako-turn.cgi:45-62: disHangen > 0 かつ百の位が偶数のターンで災害半減期 */
export function isDisasterHalvingTurn(turn: number): boolean {
  return (
    isQhakoRuleset() &&
    settings.disHangen > 0 &&
    Math.floor(turn / 100) % 2 === 0
  );
}

export interface WarFlagLikeSettings {
  ruleset?: Ruleset;
  gameMode?: GameMode;
  gameModeFlags?: { war?: boolean };
  warFlg?: number | boolean;
}

export interface WarFlagLikeHako {
  community?: {
    settingsOverrides?: {
      gameModeFlags?: { war?: boolean };
    };
  };
}

/**
 * 戦争モードフラグ ($HwarFlg) が有効か判定する。
 * 単一 gameMode === "war" に加え、独立 gameModeFlags.war / hako オーバーライドを参照する。
 */
export function isWarFlagEnabled(
  currentSettings: WarFlagLikeSettings = settings as WarFlagLikeSettings,
  hako?: WarFlagLikeHako,
): boolean {
  const overrideWar = hako?.community?.settingsOverrides?.gameModeFlags?.war;
  return (
    Boolean(
      overrideWar ??
        currentSettings.gameModeFlags?.war ??
        currentSettings.warFlg,
    ) || currentSettings.gameMode === "war"
  );
}

export function getEffectiveBaseLevelUp(
  currentSettings: Pick<
    Settings,
    "ruleset" | "gameMode" | "baseLevelUp"
  > = settings,
  warModeOrHako?: boolean | WarFlagLikeHako,
): number[] {
  const isWar =
    typeof warModeOrHako === "boolean"
      ? warModeOrHako
      : isWarFlagEnabled(currentSettings as WarFlagLikeSettings, warModeOrHako);
  if (currentSettings.ruleset === "qhako" && isWar) {
    return [...WAR_BASE_LEVEL_UP];
  }
  return currentSettings.baseLevelUp;
}

export function getEffectiveSBaseLevelUp(
  currentSettings: Pick<
    Settings,
    "ruleset" | "gameMode" | "sBaseLevelUp"
  > = settings,
  warModeOrHako?: boolean | WarFlagLikeHako,
): number[] {
  const isWar =
    typeof warModeOrHako === "boolean"
      ? warModeOrHako
      : isWarFlagEnabled(currentSettings as WarFlagLikeSettings, warModeOrHako);
  if (currentSettings.ruleset === "qhako" && isWar) {
    return [...WAR_SBASE_LEVEL_UP];
  }
  return currentSettings.sBaseLevelUp;
}

export function getMaxBaseLevel(
  currentSettings: Pick<
    Settings,
    "ruleset" | "gameMode" | "baseLevelUp"
  > = settings,
  warModeOrHako?: boolean | WarFlagLikeHako,
): number {
  return getEffectiveBaseLevelUp(currentSettings, warModeOrHako).length + 1;
}

export function getMaxSBaseLevel(
  currentSettings: Pick<
    Settings,
    "ruleset" | "gameMode" | "sBaseLevelUp"
  > = settings,
  warModeOrHako?: boolean | WarFlagLikeHako,
): number {
  return getEffectiveSBaseLevelUp(currentSettings, warModeOrHako).length + 1;
}

export function resetSettingsToDefaults(): void {
  // 既定値に無い任意項目 (gameModeFlags など) が前の状態から残らないようにする
  for (const key of Object.keys(settings) as Array<keyof Settings>) {
    if (!(key in defaultSettings)) {
      delete (settings as Partial<Settings>)[key];
    }
  }
  Object.assign(settings, structuredClone(defaultSettings));
}

export function applyRuleset(
  ruleset: Ruleset,
  overrides?: Partial<Settings>,
): void {
  Object.assign(settings, structuredClone(RULESET_PRESETS[ruleset]));
  settings.ruleset = ruleset;
  if (overrides) {
    Object.assign(settings, overrides);
  }
  if (ruleset === "qhako") {
    fillQhakoConfigDefaults(settings);
  }
}

export function applySettingsOverrides(overrides: Partial<Settings>): void {
  if (
    isValidRuleset(overrides.ruleset) &&
    overrides.ruleset !== settings.ruleset
  ) {
    Object.assign(
      settings,
      structuredClone(RULESET_PRESETS[overrides.ruleset]),
    );
  }
  Object.assign(settings, overrides);
  if (settings.ruleset === "qhako") {
    fillQhakoConfigDefaults(settings);
  }
}

export default settings;
