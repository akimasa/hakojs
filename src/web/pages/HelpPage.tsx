import { useI18n } from "../i18n/I18nContext";

export function HelpPage() {
  const { locale, localeCode } = useI18n();
  const isJa = localeCode === "ja";

  return (
    <div className="space-y-4 max-w-4xl">
      <h1>{locale.ui.helpPage.title}</h1>
      <p>{locale.ui.helpPage.subtitle}</p>

      <section className="p-3 border border-[var(--border-color)] bg-[var(--panel-bg)]">
        <h2>{isJa ? "1. 基本ルール・開発計画" : "1. Core Rules & Plans"}</h2>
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
              {isJa ? "簡易サバイバル (survival)" : "Survival Mode (survival)"}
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
          {isJa
            ? "3. 地形・怪獣・艦船・宇宙・地下・収入"
            : "3. Terrain, Monsters, Ships, Space, Underground & Economy"}
        </h2>
        <ul className="list-disc pl-6 space-y-1 text-sm">
          <li>
            {isJa
              ? "地形: 海・浅瀬・平地・町系(村/町/都市/スラム)・森・農場・工場・採掘場・基地・防衛施設・商業ビル・精製場・銀行・港・記念碑・記念博覧会・各種インフラ。"
              : "Terrain: Sea, Plains, Towns/Slum, Forest, Farm, Factory, Mine, Missile Base, Defense, Commerce, Refinery, Bank, Port, Monuments, Expo."}
          </li>
          <li>
            {isJa
              ? "怪獣: 全36種＋究想いのら。偶数/奇数硬化や高速移動などの特殊能力を持ち、育成怪獣(/monsters)の捕獲・訓練・遠征も可能です。"
              : "Monsters: 36 species + K-Inora with hardening/speed traits, plus trainable pet monsters (/monsters)."}
          </li>
          <li>
            {isJa
              ? "艦船・海域・宇宙・地下: 輸送船/貨物船/イージス艦/海賊船、共通海域(/ocean)、宇宙開発・人工衛星(/space)、地下3×3施設。"
              : "Ships & Submaps: Transport/Cargo/Aegis/Pirate ships, Shared Ocean (/ocean), Space & Satellites (/space), Underground 3x3 slots."}
          </li>
        </ul>
      </section>

      <section className="p-3 border border-[var(--border-color)] bg-[var(--panel-bg)]">
        <h2>{isJa ? "4. ショートカットキー一覧" : "4. Keyboard Shortcuts"}</h2>
        <div className="text-sm space-y-1">
          {locale.ui.loginPage.shortcutLines.map((line, i) => (
            <div key={`help-sc-${i}`}>{line}</div>
          ))}
        </div>
      </section>
    </div>
  );
}
