import { useEffect, useState } from "react";
import { useI18n } from "../i18n/I18nContext";
import { ensureSettings, type SummarySettings } from "../lib/api";

type HelpTab =
  | "overview"
  | "terrain"
  | "monsters"
  | "ships"
  | "space"
  | "underground"
  | "income";

interface RefRow {
  icon?: string;
  nameJa: string;
  nameEn: string;
  statJa: string;
  statEn: string;
  descJa: string;
  descEn: string;
}

const TERRAIN_ROWS: readonly RefRow[] = [
  {
    icon: "/img/land0.gif",
    nameJa: "海 / 浅瀬 / 養殖場",
    nameEn: "Sea / Shallow / Aquaculture",
    statJa: "海0 / 浅瀬1 / 養殖10+",
    statEn: "Sea 0 / Shallow 1 / Aqua 10+",
    descJa: "浅瀬は埋め立てで荒地に。養殖場は食料を自動生産。",
    descEn: "Shallows reclaim into waste; aquaculture produces food.",
  },
  {
    icon: "/img/land3.gif",
    nameJa: "村 / 町 / 都市 / 大都市 / 巨大都市 / 超巨大都市",
    nameEn: "Town / Big / Mega / Huge City",
    statJa: "人口 100〜5000+",
    statEn: "Pop 100–5000+",
    descJa: "周囲の農場・商業により自然成長。7マス合体で超巨大都市化。",
    descEn: "Grows naturally; 7 adjacent large towns merge into a Huge City.",
  },
  {
    icon: "/img/land6.gif",
    nameJa: "森",
    nameEn: "Forest",
    statJa: "伐採 5億/100本",
    statEn: "Sell 5/100 trees",
    descJa:
      "森林率の維持・汚染防止に寄与。ミサイル基地は観光者から森に見える。",
    descEn: "Maintains forest ratio & prevents pollution. Hides Missile Bases.",
  },
  {
    icon: "/img/land7.gif",
    nameJa: "農場 / 海底農場 / 巨大農場",
    nameEn: "Farm / Sea Farm / Mega Farm",
    statJa: "食料生産",
    statEn: "Food production",
    descJa: "人口に応じた食料を生産。2マス合体で巨大農場化。",
    descEn: "Produces food; 2 adjacent max farms merge into a Mega Farm.",
  },
  {
    icon: "/img/land8.gif",
    nameJa: "工場 / 巨大工場 / 精製場",
    nameEn: "Factory / Mega Factory / Refinery",
    statJa: "資金・石油・兵器",
    statEn: "Money / Oil / Weapons",
    descJa:
      "精製場は鉱石から石油を精製、工場は鉱石＋石油から資金・兵器を生産。",
    descEn: "Refineries turn ore into oil; factories produce funds & weapons.",
  },
  {
    icon: "/img/land15.gif",
    nameJa: "山 / 採掘場",
    nameEn: "Mountain / Mine",
    statJa: "鉱石・資金生産",
    statEn: "Ore & Funds",
    descJa: "採掘場整備で鉱石と資金を生産。",
    descEn: "Mines produce ore and funds every turn.",
  },
  {
    icon: "/img/land9.gif",
    nameJa: "ミサイル基地 / 海底基地",
    nameEn: "Missile Base / Sea Base",
    statJa: "Lv1〜6 (経験値制)",
    statEn: "Lv1–6 (EXP-based)",
    descJa: "ミサイル発射数と艦船攻撃力を決定。海底基地は海として偽装される。",
    descEn:
      "Determines missile salvo capacity. Sea Bases are camouflaged as sea.",
  },
  {
    icon: "/img/land10.gif",
    nameJa: "防衛施設 (通常 / S / SS / ST / SST / 霧 / S霧)",
    nameEn: "Defense (Normal / S / SS / ST / SST / Fog)",
    statJa: "迎撃・霧展開",
    statEn: "Intercept & Fog",
    descJa: "周囲2ヘクスへのミサイルを迎撃。霧/S霧は周囲を濃霧で隠蔽。",
    descEn:
      "Intercepts missiles within 2 hexes; Fog variants conceal nearby tiles.",
  },
  {
    icon: "/img/land23.gif",
    nameJa: "商業ビル / 巨大ビル / 銀行 / 港",
    nameEn: "Commerce / Mega Tower / Bank / Port",
    statJa: "商業・利子・交易",
    statEn: "Commerce / Interest / Trade",
    descJa: "人口に応じた商業収入・資金利子・艦船建造/交易拠点を提供。",
    descEn:
      "Generates commerce income, bank interest, and shipyard/trade access.",
  },
  {
    icon: "/img/land34.gif",
    nameJa: "消防署 / 警察署 / 病院 / 風車 / 防波堤",
    nameEn: "Fire / Police / Hospital / Windmill / Breakwater",
    statJa: "防災・治安・発電",
    statEn: "Safety & Disaster Shield",
    descJa: "火災・スラム・疫病・津波被害を軽減し、風車は環境改善に寄与。",
    descEn: "Mitigates fire, slums, plague, and tsunami damage.",
  },
  {
    icon: "/img/land51.gif",
    nameJa: "マイホーム / 花 / トランプ / 記念碑 / ロケット台",
    nameEn: "Myhome / Flower / Trump / Monument / Rocket Pad",
    statJa: "装飾・宇宙進出",
    statEn: "Decor & Space Launch",
    descJa:
      "マイホームはプロフィール画像を表示。ロケット台はLv1から打ち上げでき、成功すると宇宙進出可能。",
    descEn:
      "Myhome renders your profile icon. A Rocket Pad can launch from Lv1; success unlocks Space.",
  },
  {
    icon: "/img/land57.gif",
    nameJa: "土管 / 転移装置 / デストラップ",
    nameEn: "Pipe (Dokan) / Warp / Deathtrap",
    statJa: "地下・転送・罠",
    statEn: "Underground / Warp / Trap",
    descJa: "土管は地下3×3スロットの入口。デストラップは海に偽装される罠。",
    descEn: "Pipes open 3x3 underground slots; Deathtrap disguises as sea.",
  },
];

export const SHIP_ROWS: readonly RefRow[] = [
  {
    icon: "/img/ship01.gif",
    nameJa: "海賊船",
    nameEn: "Pirate Ship",
    statJa: "HP3 / 敵対艦",
    statEn: "HP 3 / Hostile",
    descJa: "周囲の資金や食料を略奪する敵性艦船。ミサイル等で撃沈可能。",
    descEn: "Raids nearby resources; can be sunk by missiles or allied ships.",
  },
  {
    icon: "/img/ship02.gif",
    nameJa: "海獣掃討艇",
    nameEn: "Monster Sweeper",
    statJa: "HP2 / 建造・派遣",
    statEn: "HP 2 / Buildable",
    descJa: "怪獣への対抗・掃討に特化した艦船。",
    descEn: "Specialized vessel for engaging and sweeping monsters.",
  },
  {
    icon: "/img/ship03.gif",
    nameJa: "イージス艦",
    nameEn: "Aegis Cruiser",
    statJa: "HP4 / 防空艦",
    statEn: "HP 4 / Air Defense",
    descJa: "高い耐久と広域ミサイル迎撃能力を持つ主力防衛艦。",
    descEn: "High-HP fleet air-defense vessel with missile interception.",
  },
  {
    icon: "/img/ship04.gif",
    nameJa: "海底探査船",
    nameEn: "Seabed Probe",
    statJa: "HP2 / 探査艦",
    statEn: "HP 2 / Survey",
    descJa: "海底資源探査や偵察に利用。他島からも船として見える。",
    descEn: "Used for recon and probing; visible as a ship to other islands.",
  },
  {
    icon: "/img/land0.gif",
    nameJa: "幽霊船",
    nameEn: "Ghost Ship",
    statJa: "HP1 / 特殊出現",
    statEn: "HP 1 / Special",
    descJa:
      "海域・島近海に現れる謎の艦船。海に見える。撃沈で報酬を得られることがある。",
    descEn:
      "Mysterious wandering vessel camouflaged as sea; sinking it may yield rewards.",
  },
  {
    icon: "/img/ship08.gif",
    nameJa: "宝船",
    nameEn: "Treasure Ship",
    statJa: "HP1 / 幸運艦",
    statEn: "HP 1 / Lucky",
    descJa: "来航すると資金・資源ボーナスをもたらす幸運の船。",
    descEn: "Brings bonus funds or resources when visiting.",
  },
  {
    icon: "/img/ship09.gif",
    nameJa: "小型漁船 / 中型漁船 / 大型漁船",
    nameEn: "Small / Medium / Large Fishing Boat",
    statJa: "HP1〜3 / 食料収入",
    statEn: "HP 1–3 / Food",
    descJa: "海域で漁獲を行い毎ターン食料収入をもたらす。",
    descEn: "Harvests seafood every turn to supplement island food.",
  },
  {
    icon: "/img/ship12.gif",
    nameJa: "翼竜",
    nameEn: "Winged Dragon",
    statJa: "HP4 / 飛来ユニット",
    statEn: "HP 4 / Aerial",
    descJa: "海上を移動する飛来怪獣系ユニット。",
    descEn: "Aerial creature patrolling sea hexes.",
  },
  {
    icon: "/img/ship13.gif",
    nameJa: "流氷 / 夫婦岩",
    nameEn: "Ice Floe / Couple Rock",
    statJa: "冬季・景観オブジェクト",
    statEn: "Seasonal / Landmark",
    descJa: "冬季に現れる流氷や海域の景観地形。",
    descEn: "Winter drift ice and coastal sea landmarks.",
  },
  {
    icon: "/img/ship15.gif",
    nameJa: "豪華客船",
    nameEn: "Luxury Liner",
    statJa: "HP2 / 観光収入",
    statEn: "HP 2 / Tourism",
    descJa: "寄港中に観光収入を生み出す大型客船。",
    descEn: "Generates tourism revenue while cruising near your island.",
  },
  {
    icon: "/img/ship161.gif",
    nameJa: "海風船",
    nameEn: "Sea Balloon",
    statJa: "HP1〜6 (出現時に決まる) / 漂流ユニット",
    statEn: "HP 1–6 (random) / Drifter",
    descJa: "風に乗って漂流する特殊海上オブジェクト。",
    descEn: "Special drifting balloon over sea tiles.",
  },
];

// Perl init-game.cgi:354-364 準拠
export const MONSTER_SPECIAL_DESC_JA: Record<number, string> = {
  0: "特になし",
  1: "足が速い（最大2歩）",
  2: "足がとても速い",
  3: "奇数ターン硬化",
  4: "偶数ターン硬化",
  5: "常に硬化（攻撃は25%の確率でだけ当たる）",
  6: "命令の処理より先に移動（最大1歩）",
  7: "命令の処理より先に移動（何歩歩くか不定）",
  8: "濃霧発生（周囲1ヘクス隠蔽）",
  9: "毎ターン体力を全回復",
};

export const MONSTER_SPECIAL_DESC_EN: Record<number, string> = {
  0: "None",
  1: "Fast (up to 2 steps)",
  2: "Very fast",
  3: "Hardened on odd turns",
  4: "Hardened on even turns",
  5: "Always hardened (attacks land only 25% of the time)",
  6: "Moves before commands are processed (up to 1 step)",
  7: "Moves before commands are processed (any number of steps)",
  8: "Fog aura (conceals adjacent hexes)",
  9: "Fully recovers HP every turn",
};

export function HelpPage() {
  const { locale, localeCode } = useI18n();
  const isJa = localeCode === "ja";
  const [tab, setTab] = useState<HelpTab>("overview");
  const [settings, setSettings] = useState<SummarySettings | null>(null);
  const [failedIcons, setFailedIcons] = useState<Record<string, boolean>>({});

  useEffect(() => {
    let active = true;
    void ensureSettings().then((s) => {
      if (active) setSettings(s);
    });
    return () => {
      active = false;
    };
  }, []);

  function renderIcon(src?: string, alt = "") {
    if (!src || failedIcons[src]) {
      return (
        <span className="inline-block w-6 h-6 bg-[#d8eed8] border border-[#88aaaa] text-[10px] leading-6 text-center">
          ■
        </span>
      );
    }
    return (
      <img
        src={src}
        alt={alt}
        width={24}
        height={24}
        className="w-6 h-6 inline-block"
        onError={() =>
          setFailedIcons((prev) =>
            prev[src] ? prev : { ...prev, [src]: true },
          )
        }
      />
    );
  }

  const tabs: Array<[HelpTab, string]> = [
    ["overview", isJa ? "基本・モード" : "Overview"],
    ["terrain", isJa ? "地形リファレンス" : "Terrain"],
    ["monsters", isJa ? "怪獣36種・育成" : "Monsters (36)"],
    ["ships", isJa ? "艦船14種・海域" : "Ships & Ocean"],
    ["space", isJa ? "宇宙・人工衛星" : "Space"],
    ["underground", isJa ? "地下開発" : "Underground"],
    ["income", isJa ? "収入・5資源経済" : "Economy & Income"],
  ];

  return (
    <div className="space-y-4 max-w-5xl">
      <h1>{locale.ui.helpPage.title}</h1>
      <p>{locale.ui.helpPage.subtitle}</p>

      <div className="flex flex-wrap gap-1.5">
        {tabs.map(([key, label]) => (
          <button
            key={key}
            type="button"
            className="classic-btn text-xs"
            style={
              tab === key
                ? { fontWeight: "bold", textDecoration: "underline" }
                : undefined
            }
            onClick={() => setTab(key)}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === "overview" && (
        <div className="space-y-3">
          <section className="p-3 border border-[var(--border-color)] bg-[var(--panel-bg)]">
            <h2>
              {isJa ? "1. 基本ルール・開発計画" : "1. Core Rules & Plans"}
            </h2>
            <ul className="list-disc pl-6 space-y-1 text-sm">
              <li>
                {isJa
                  ? "毎ターン、開発計画リストの先頭からコマンドが1つ実行されます（資金繰り・整地系連続実行設定を除く）。"
                  : "Each turn executes commands from the top of your development queue."}
              </li>
              <li>
                {isJa
                  ? "未入力時は「資金繰り」となり資金がわずかに増加しますが、連続放置が一定ターンに達すると自動放棄になります。"
                  : "Empty slots default to Do Nothing (+money), and extended inactivity triggers automatic abandonment."}
              </li>
              <li>
                {isJa
                  ? "季節は12ターン周期（1月〜12月）で進行し、100ターンごとに災害半減期が切り替わります。"
                  : "Seasons cycle every 12 turns (Months 1–12), and disaster half-life alternates every 100 turns."}
              </li>
            </ul>
          </section>

          <section className="p-3 border border-[var(--border-color)] bg-[var(--panel-bg)]">
            <h2>{isJa ? "2. 特殊ゲームモード" : "2. Special Game Modes"}</h2>
            <ul className="list-disc pl-6 space-y-1 text-sm">
              <li>
                <strong>{isJa ? "戦争モード (war)" : "War Mode (war)"}</strong>:{" "}
                {isJa
                  ? "初期資金・食料2倍、基地Lv最大、兵器/ミサイル消費1/10、反核運動無効。"
                  : "2x starting funds/food, max initial base level, 1/10 missile cost, anti-nuke disabled."}
              </li>
              <li>
                <strong>
                  {isJa
                    ? "簡易サバイバル (survival)"
                    : "Survival Mode (survival)"}
                </strong>
                :{" "}
                {isJa
                  ? "一定ターンごとに最下位の島が沈没し、最後の1島に賞金が授与されます。"
                  : "Lowest-ranked island sinks every interval until one champion remains."}
              </li>
              <li>
                <strong>
                  {isJa
                    ? "簡易トーナメント (tournament / tournament_monster)"
                    : "Tournament Mode (tournament / tournament_monster)"}
                </strong>
                :{" "}
                {isJa
                  ? "予選・開発・対戦・敗者復活・決勝フェーズでペア対戦を行い優勝を決定します（怪獣付きは怪獣戦力を加算）。"
                  : "Paired bracket across qualifying, develop, battle, repechage, and final phases."}
              </li>
            </ul>
          </section>

          <section className="p-3 border border-[var(--border-color)] bg-[var(--panel-bg)]">
            <h2>
              {isJa ? "3. ショートカットキー一覧" : "3. Keyboard Shortcuts"}
            </h2>
            <div className="text-sm space-y-1">
              {locale.ui.loginPage.shortcutLines.map((line, i) => (
                <div key={`help-sc-${i}`}>{line}</div>
              ))}
            </div>
          </section>
        </div>
      )}

      {tab === "terrain" && (
        <section className="p-3 border border-[var(--border-color)] bg-[var(--panel-bg)]">
          <h2>{isJa ? "地形・施設リファレンス" : "Terrain & Facilities"}</h2>
          <table className="w-full text-xs mt-2">
            <thead>
              <tr>
                <th>{isJa ? "図" : "Icon"}</th>
                <th>{isJa ? "地形・施設" : "Terrain / Facility"}</th>
                <th>{isJa ? "仕様・目安" : "Specs"}</th>
                <th>{isJa ? "効果・特徴" : "Effect"}</th>
              </tr>
            </thead>
            <tbody>
              {TERRAIN_ROWS.map((row, idx) => (
                <tr key={`terr-${idx}`}>
                  <td className="center">{renderIcon(row.icon, row.nameJa)}</td>
                  <td className="font-semibold">
                    {isJa ? row.nameJa : row.nameEn}
                  </td>
                  <td className="whitespace-nowrap">
                    {isJa ? row.statJa : row.statEn}
                  </td>
                  <td>{isJa ? row.descJa : row.descEn}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {tab === "monsters" && (
        <section className="p-3 border border-[var(--border-color)] bg-[var(--panel-bg)] space-y-3">
          <h2>
            {isJa
              ? "怪獣36種＆育成怪獣リファレンス"
              : "36 Monsters & Pet Battles"}
          </h2>
          <p className="text-xs">
            {isJa
              ? "怪獣エッグ購入（3000億円）で育成怪獣を1体所持でき、餌やり・訓練・他島への遠征・怪獣バトル（/monsters）を行えます。また島内には最大36種の野生怪獣＋究想いのらが出現します。"
              : "Purchase a Monster Egg (3,000) to raise a pet monster with feeding, training, and expeditions (/monsters). Up to 36 wild species plus K-Inora can appear."}
          </p>
          <table className="w-full text-xs">
            <thead>
              <tr>
                <th>#</th>
                <th>{isJa ? "図" : "Icon"}</th>
                <th>{isJa ? "怪獣名" : "Name"}</th>
                <th>{isJa ? "特殊能力" : "Special"}</th>
              </tr>
            </thead>
            <tbody>
              {(settings?.monsterName ?? []).map((mName, idx) => {
                const sp = settings?.monsterSpecial[idx] ?? 0;
                const img = settings?.monsterImage[idx] ?? "monster0.gif";
                const spText = isJa
                  ? (MONSTER_SPECIAL_DESC_JA[sp] ?? `Sp.${sp}`)
                  : (MONSTER_SPECIAL_DESC_EN[sp] ?? `Sp.${sp}`);
                return (
                  <tr key={`mon-ref-${idx}`}>
                    <td className="center">{idx}</td>
                    <td className="center">
                      {renderIcon(`/img/${img}`, mName)}
                    </td>
                    <td className="font-semibold">
                      {locale.monsters[idx] ?? mName}
                    </td>
                    <td>
                      [{sp}] {spText}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
      )}

      {tab === "ships" && (
        <section className="p-3 border border-[var(--border-color)] bg-[var(--panel-bg)] space-y-3">
          <h2>
            {isJa
              ? "艦船14種＆共通海域リファレンス"
              : "14 Ships & Shared Ocean"}
          </h2>
          <p className="text-xs">
            {isJa
              ? "港を建設することで艦船の建造・移動・他島への派遣が可能になります。共通海域（/ocean）では諸島の位置関係・海域怪獣・海域ミサイル戦が展開されます。認証観光で「自島船透過」をONにすると自島艦船の下の地形ヒントを確認できます。"
              : "Build a Port to construct, move, and dispatch ships. The Shared Ocean (/ocean) hosts ocean monsters and naval strikes. Enable 'Transparent Own Ships' during authenticated visits to inspect terrain beneath your ships."}
          </p>
          <table className="w-full text-xs">
            <thead>
              <tr>
                <th>{isJa ? "図" : "Icon"}</th>
                <th>{isJa ? "艦船・海上オブジェクト" : "Ship / Sea Object"}</th>
                <th>{isJa ? "区分・耐久" : "Class / HP"}</th>
                <th>{isJa ? "特徴" : "Description"}</th>
              </tr>
            </thead>
            <tbody>
              {SHIP_ROWS.map((row, idx) => (
                <tr key={`ship-${idx}`}>
                  <td className="center">{renderIcon(row.icon, row.nameJa)}</td>
                  <td className="font-semibold">
                    {isJa ? row.nameJa : row.nameEn}
                  </td>
                  <td className="whitespace-nowrap">
                    {isJa ? row.statJa : row.statEn}
                  </td>
                  <td>{isJa ? row.descJa : row.descEn}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {tab === "space" && (
        <section className="p-3 border border-[var(--border-color)] bg-[var(--panel-bg)] space-y-2 text-sm">
          <h2>
            {isJa ? "宇宙開発・人工衛星リファレンス" : "Space & Satellites"}
          </h2>
          <ul className="list-disc pl-6 space-y-1">
            <li>
              {isJa
                ? "ロケット台の打ち上げに成功すると、16×16の共通宇宙マップ（/space）で開発が可能になります。打ち上げはLv1からでき、成功率はLv1で10%、Lv7で70%です。"
                : "A successful Rocket Pad launch unlocks development on the 16x16 shared Space map (/space). You can launch from Lv1; the success rate is 10% at Lv1 and 70% at Lv7."}
            </li>
            <li>
              {isJa
                ? "宇宙施設: 宇宙ユニット / 宇宙都市（宇宙人口加算） / 宇宙農場 / 宇宙工場 / 宇宙ミサイル基地 / 宇宙防衛施設。"
                : "Space facilities: Space Unit, Space City (adds Space Pop), Space Farm, Space Factory, Space Base, Space Defense."}
            </li>
            <li>
              {isJa
                ? "人工衛星5種: 気象衛星・観測衛星・迎撃衛星・軍事衛星・防衛衛星を保有でき、宇宙不満度が高まると生産低下や離反リスクが発生します。"
                : "5 Satellite types (Weather, Recon, Intercept, Military, Defense) can be deployed; high Space Dissatisfaction lowers efficiency."}
            </li>
            <li>
              {isJa
                ? "太陽風予報: 太陽風は前回の終了から30〜59ターン後に始まります。発生中は宇宙系の命令がすべて中止になり、衛星も機能しません。"
                : "Solar Wind: Starts 30–59 turns after the previous one ends. While it blows, all space commands are cancelled and satellites stop working."}
            </li>
          </ul>
        </section>
      )}

      {tab === "underground" && (
        <section className="p-3 border border-[var(--border-color)] bg-[var(--panel-bg)] space-y-2 text-sm">
          <h2>{isJa ? "地下開発リファレンス" : "Underground Development"}</h2>
          <table className="w-full text-xs">
            <thead>
              <tr>
                <th>{isJa ? "図" : "Icon"}</th>
                <th>{isJa ? "地下施設" : "Facility"}</th>
                <th>{isJa ? "役割" : "Role"}</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td className="center">
                  {renderIcon("/img/ug_dokan.gif", "土管")}
                </td>
                <td className="font-semibold">
                  {isJa ? "土管（地上入口）" : "Pipe (Entrance)"}
                </td>
                <td>
                  {isJa
                    ? "最大5スロットの3×3地下空間を開設。観光者には地上座標が隠蔽されます。"
                    : "Opens up to 5 underground 3x3 slots; surface coordinates are hidden from tourists."}
                </td>
              </tr>
              <tr>
                <td className="center">
                  {renderIcon("/img/ug_tosi.gif", "地下都市")}
                </td>
                <td className="font-semibold">
                  {isJa ? "地下都市" : "Underground City"}
                </td>
                <td>
                  {isJa
                    ? "ミサイルや地上災害の影響を受けにくい安全人口を確保。"
                    : "Provides sheltered population protected from surface disasters."}
                </td>
              </tr>
              <tr>
                <td className="center">
                  {renderIcon("/img/ug_farm.gif", "地下農場")}
                </td>
                <td className="font-semibold">
                  {isJa ? "地下農場" : "Underground Farm"}
                </td>
                <td>
                  {isJa
                    ? "天候に左右されず安定した食料を生産。"
                    : "Stable food production unaffected by surface weather."}
                </td>
              </tr>
              <tr>
                <td className="center">
                  {renderIcon("/img/ug_fact.gif", "地下工場")}
                </td>
                <td className="font-semibold">
                  {isJa ? "地下工場" : "Underground Factory"}
                </td>
                <td>
                  {isJa
                    ? "地下で資金・兵器を生産。"
                    : "Produces funds and weapons underground."}
                </td>
              </tr>
              <tr>
                <td className="center">
                  {renderIcon("/img/ug_kiti.gif", "地下基地")}
                </td>
                <td className="font-semibold">
                  {isJa ? "地下基地" : "Underground Base"}
                </td>
                <td>
                  {isJa
                    ? "秘匿性の高い軍事拠点。"
                    : "Concealed underground military base."}
                </td>
              </tr>
              <tr>
                <td className="center">
                  {renderIcon("/img/ug_oil.gif", "地下合成石油")}
                </td>
                <td className="font-semibold">
                  {isJa ? "地下合成石油" : "Synthetic Oil Plant"}
                </td>
                <td>
                  {isJa
                    ? "地下で石油を合成生産。"
                    : "Synthesizes oil underground."}
                </td>
              </tr>
            </tbody>
          </table>
        </section>
      )}

      {tab === "income" && (
        <section className="p-3 border border-[var(--border-color)] bg-[var(--panel-bg)] space-y-2 text-sm">
          <h2>
            {isJa
              ? "収入・5資源経済リファレンス"
              : "Economy & 5-Resource Chain"}
          </h2>
          <table className="w-full text-xs">
            <thead>
              <tr>
                <th>{isJa ? "資源" : "Resource"}</th>
                <th>{isJa ? "主な生産元" : "Primary Source"}</th>
                <th>{isJa ? "主な消費・用途" : "Usage"}</th>
                <th>{isJa ? "売買コマンドレート" : "Buy / Sell Rate"}</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td className="font-semibold">{isJa ? "資金" : "Money"}</td>
                <td>
                  {isJa
                    ? "工場・商業ビル・銀行利子・海底油田・観光"
                    : "Factories, Commerce, Bank Interest, Oil, Tourism"}
                </td>
                <td>
                  {isJa
                    ? "建設・ミサイル・資源購入・取引所"
                    : "Construction, Missiles, Resource Purchases, Exchange"}
                </td>
                <td>-</td>
              </tr>
              <tr>
                <td className="font-semibold">{isJa ? "食料" : "Food"}</td>
                <td>
                  {isJa
                    ? "農場・海底農場・養殖場・漁船・地下農場"
                    : "Farms, Sea Farms, Aquaculture, Fishing Boats"}
                </td>
                <td>
                  {isJa
                    ? "人口維持（毎ターン消費）・輸出・援助"
                    : "Population upkeep, export, aid"}
                </td>
                <td>{isJa ? "輸出: 100単位ごと" : "Export: per 100"}</td>
              </tr>
              <tr>
                <td className="font-semibold">{isJa ? "鉱石" : "Ore"}</td>
                <td>{isJa ? "採掘場（山）" : "Mines (Mountains)"}</td>
                <td>
                  {isJa
                    ? "精製場・工場の原材料・取引所"
                    : "Input for Refineries & Factories"}
                </td>
                <td>
                  {isJa ? "購入: 2億/個 ・ 売却: 1億/個" : "Buy: 2 / Sell: 1"}
                </td>
              </tr>
              <tr>
                <td className="font-semibold">{isJa ? "石油" : "Oil"}</td>
                <td>
                  {isJa
                    ? "精製場・海底油田・地下合成石油"
                    : "Refineries, Oil Fields, Synthetic Plants"}
                </td>
                <td>
                  {isJa
                    ? "工場稼働・兵器生産・艦船運用"
                    : "Factory upkeep, Weapons, Ships"}
                </td>
                <td>
                  {isJa ? "購入: 5億/個 ・ 売却: 2億/個" : "Buy: 5 / Sell: 2"}
                </td>
              </tr>
              <tr>
                <td className="font-semibold">{isJa ? "兵器" : "Weapons"}</td>
                <td>{isJa ? "工場（鉱石＋石油）" : "Factories (Ore + Oil)"}</td>
                <td>
                  {isJa
                    ? "高性能ミサイル・軍事力加算・艦船建造"
                    : "Advanced Missiles, Military Power, Shipbuilding"}
                </td>
                <td>
                  {isJa ? "購入: 24億/個 ・ 売却: 6億/個" : "Buy: 24 / Sell: 6"}
                </td>
              </tr>
            </tbody>
          </table>
        </section>
      )}
    </div>
  );
}
