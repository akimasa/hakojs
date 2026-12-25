import { parseLogEvent } from "./events";
import { en } from "./locales/en";
import { ja } from "./locales/ja";
import type { LocaleBundle, LogEvent } from "./types";

const locales: LocaleBundle[] = [ja, en];

/** 地形種別と値の組で持つフィールド */
const LAND_FIELDS = [
  ["landKind", "landValue"],
  ["revertedLandKind", "revertedLandValue"],
] as const;

/** 文の選択に使う、常に残すフィールド */
const BASE_FIELDS = new Set(["v", "kind", "eventKey", "island"]);

/** 保存済みの古い公開ログで、文に出てしまう内部値 (qhako.event) */
const LEGACY_HIDDEN_FIELDS: Record<string, readonly string[]> = {
  // 撃とうとした座標
  sss2Blocked: ["point"],
  // 半減後の規模
  bankBailout: ["amount"],
  // 工作の種類
  spyFail: ["amount"],
};

/**
 * 地形の値を、どの言語でも同じ呼び名になる最小の値へ丸める。
 * 呼び名の区別（村・町・都市、防衛施設の種類など）だけを残し、経験値や規模は落とす。
 */
export function toPublicLandValue(kind: number, value: number): number {
  const names = locales.map((l) => l.lands.name(kind, value));
  for (let v = 0; v < value; v++) {
    if (locales.every((l, i) => l.lands.name(kind, v) === names[i])) return v;
  }
  return value < 0 &&
    locales.every((l, i) => l.lands.name(kind, 0) === names[i])
    ? 0
    : value;
}

function render(event: Record<string, unknown>): string | null {
  try {
    return JSON.stringify(
      locales.map((l) =>
        (l.logs[event.kind as LogEvent["kind"]] as (e: unknown) => unknown)(
          event,
        ),
      ),
    );
  } catch {
    return null;
  }
}

/**
 * API が返すログから、画面の文に出ない値を除く。
 * - 地形の値は、呼び名が変わらない範囲で丸める（公開・機密とも。ST ミサイルの機密ログは相手の島の地形を持つため）
 * - 公開ログは、除いてもどの言語の文も変わらないフィールドを除く
 *
 * 保存されているログ自体は変えないので、古いログにも効く。
 */
export function sanitizeLogForApi(raw: string, secret: boolean): string {
  const parsed = parseLogEvent(raw);
  if (!parsed) return raw;
  let event = { ...parsed } as Record<string, unknown>;

  for (const [kindField, valueField] of LAND_FIELDS) {
    const kind = event[kindField];
    const value = event[valueField];
    if (typeof kind === "number" && typeof value === "number") {
      event[valueField] = toPublicLandValue(kind, value);
    }
  }
  if (secret) return JSON.stringify(event);

  if (event.kind === "qhako.event") {
    for (const field of LEGACY_HIDDEN_FIELDS[String(event.eventKey)] ?? []) {
      delete event[field];
    }
  }
  const text = render(event);
  if (text !== null) {
    for (const field of Object.keys(event)) {
      if (BASE_FIELDS.has(field)) continue;
      const { [field]: _removed, ...rest } = event;
      if (render(rest) === text) event = rest;
    }
  }
  return JSON.stringify(event);
}
