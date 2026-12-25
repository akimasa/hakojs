import type { ExchangeSettings } from "../../core/community";
import type { LocaleBundle } from "../../i18n/types";

/** 取引品目の数量に単位を付ける (Perl exchange.cgi:36 @HexchangeUnit)。食料の 100 は「10000トン」になる。 */
export function formatExchangeAmount(
  format: LocaleBundle["format"],
  resource: string,
  amount: number,
): string {
  switch (resource) {
    case "money":
      return format.money(amount);
    case "food":
      return format.food(amount);
    case "ore":
      return format.ore(amount);
    case "oil":
      return format.oil(amount);
    case "weapon":
      return format.arms(amount);
    default:
      return String(amount);
  }
}

export interface ExchangeNote {
  text: string;
  warning: boolean;
}

/** 取引所の説明文 (Perl exchange.cgi:368-381)。期限・自動処理・制裁の有無は設定で変わる。 */
export function buildExchangeNotes(
  settings: Pick<ExchangeSettings, "delTurns" | "autoMode" | "penaltySwitch">,
  isJa: boolean,
): ExchangeNote[] {
  const notes: ExchangeNote[] = [
    {
      text: isJa
        ? "取引はオークション形式です。より良い条件を示した島との取引がターン更新で成立します。"
        : "Offers are auctions: the island with the best bid wins when the turn advances.",
      warning: false,
    },
    {
      text: isJa
        ? `取引が成立しないまま ${settings.delTurns} ターンが経過すると登録が抹消されます。`
        : `Offers that find no bidder are removed after ${settings.delTurns} turns.`,
      warning: false,
    },
    settings.autoMode
      ? {
          text: isJa
            ? "島同士の取引は成立時点で行われます。"
            : "Trades between islands are carried out as soon as they are settled.",
          warning: false,
        }
      : {
          text: isJa
            ? "取引が成立したら責任を持って取引を実行してください。自動では実行されません。"
            : "Once a trade is settled, you must carry it out yourself. It is not automatic.",
          warning: true,
        },
    {
      text: isJa
        ? "島以外が募集している取引はターン更新時に自動決済されます。"
        : "Offers from merchants are settled automatically when the turn advances.",
      warning: false,
    },
  ];
  if (settings.penaltySwitch) {
    notes.push({
      text: isJa
        ? "不足があると制裁が行われます。"
        : "Islands that fall short of the promised resources are sanctioned.",
      warning: true,
    });
  }
  return notes;
}
