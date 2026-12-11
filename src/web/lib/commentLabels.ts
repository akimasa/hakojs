/**
 * Perl init-game.cgi:301-302 / hako-map.cgi:2820-2823: 意志表示 固定4チェックボックス (@HlabelName[0..3], @HlabelImage[0..3])
 * インデックス0は二値トグル (ON: 拒否 / label00_2.gif, OFF: 許可 / label00_1.gif)
 */
export const COMMENT_LABEL_OPTIONS = [
  {
    key: "COMMENT_LABEL0",
    ja: "怪獣出現時にミサイル援護を拒否する",
    en: "Decline missile support during monster appearance",
    image: "/img/label00_2.gif",
    offJa: "怪獣出現時にミサイル援護を許可する",
    offEn: "Allow missile support during monster appearance",
    offImage: "/img/label00_1.gif",
  },
  {
    key: "COMMENT_LABEL1",
    ja: "怪獣バトルでの遠征受入を拒否",
    en: "Decline monster battle expeditions",
    image: "/img/label01.gif",
  },
  {
    key: "COMMENT_LABEL2",
    ja: "資金援助できます",
    en: "Can offer financial aid",
    image: "/img/label02.gif",
  },
  {
    key: "COMMENT_LABEL3",
    ja: "資金を援助して欲しい",
    en: "Seeking financial aid",
    image: "/img/label03.gif",
  },
] as const;

export const COMMENT_LABEL_SPARE = {
  key: "COMMENT_LABEL4",
  ja: "予備1",
  en: "Spare 1",
  image: "/img/label04.gif",
} as const;
