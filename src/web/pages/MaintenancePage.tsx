import { type FormEvent, useMemo, useState } from "react";
import { Link } from "react-router";
import { IslandMap } from "../components/IslandMap";
import { SubmapGrid } from "../components/SubmapGrid";
import { useI18n } from "../i18n/I18nContext";
import {
  apiClient,
  ensureSettings,
  getCachedSettings,
  type IslandNameItem,
  type LandCell,
  type MaintenanceStatusResponse,
  type SummarySettings,
  setMaintenancePassword,
} from "../lib/api";
import { buildIslandSelectOptions } from "../lib/islandList";
import { LAND_KIND_OPTIONS } from "../lib/landKindOptions";
import type { SubmapCell } from "../lib/submapMeta";

interface ExtendedMaintenanceStatus extends MaintenanceStatusResponse {
  islandSize?: number;
  frozenIslands?: Array<{ id: number; name: string }>;
}

const BF_PRESETS_JA = [
  { value: "1", label: "1: 中心に島（標準）" },
  { value: "2", label: "2: 全面海" },
  { value: "3", label: "3: 平地だらけ" },
  { value: "4", label: "4: 都市Lv200だらけ" },
] as const;

const BF_PRESETS_EN = [
  { value: "1", label: "1: Center Island (Standard)" },
  { value: "2", label: "2: All Sea" },
  { value: "3", label: "3: All Plains" },
  { value: "4", label: "4: All Cities (Lv200)" },
] as const;

const JST_OFFSET_MS = 9 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

export const PITR_QUICK_PRESETS = [
  {
    key: "10m",
    offsetMs: 10 * 60 * 1000,
    labelJa: "10分前",
    labelEn: "10m ago",
  },
  {
    key: "1h",
    offsetMs: 60 * 60 * 1000,
    labelJa: "1時間前",
    labelEn: "1h ago",
  },
  {
    key: "6h",
    offsetMs: 6 * 60 * 60 * 1000,
    labelJa: "6時間前",
    labelEn: "6h ago",
  },
  { key: "24h", offsetMs: DAY_MS, labelJa: "24時間前", labelEn: "24h ago" },
  { key: "3d", offsetMs: 3 * DAY_MS, labelJa: "3日前", labelEn: "3d ago" },
  { key: "7d", offsetMs: 7 * DAY_MS, labelJa: "7日前", labelEn: "7d ago" },
  { key: "14d", offsetMs: 14 * DAY_MS, labelJa: "14日前", labelEn: "14d ago" },
  { key: "29d", offsetMs: 29 * DAY_MS, labelJa: "29日前", labelEn: "29d ago" },
] as const;

export type PitrTimestampValidationResult =
  | "ok"
  | "invalid"
  | "future"
  | "out_of_range";

export function validatePitrTargetMs(
  ms: number | null,
  nowMs: number,
  maxRetentionDays = 30,
): PitrTimestampValidationResult {
  if (ms === null || !Number.isFinite(ms) || ms < 0) {
    return "invalid";
  }
  if (ms > nowMs) {
    return "future";
  }
  if (ms < nowMs - maxRetentionDays * DAY_MS) {
    return "out_of_range";
  }
  return "ok";
}

export function formatJstDateTime(ms: number, isJa: boolean): string {
  const p = msToJstParts(ms);
  const pad2 = (n: number) => String(n).padStart(2, "0");
  if (isJa) {
    return `${p.year}年${pad2(p.month)}月${pad2(p.day)}日 ${pad2(p.hour)}:${pad2(p.minute)}:${pad2(p.second)} (JST)`;
  }
  return `${p.year}-${pad2(p.month)}-${pad2(p.day)} ${pad2(p.hour)}:${pad2(p.minute)}:${pad2(p.second)} (JST)`;
}

export interface PitrPendingConfirm {
  mode: "timestamp" | "bookmark";
  timestamp?: number;
  bookmark?: string;
  label: string;
}

export interface PitrLastRestoreInfo {
  restoredBookmark: string;
  undoBookmark: string;
  timestamp?: number;
}

export interface PitrStatusView {
  supported: boolean;
  available: boolean;
  maxRetentionDays: number;
  currentBookmark: string | null;
  unavailableReason?: string;
}

export interface PitrRecoverySectionProps {
  pitr: PitrStatusView;
  isJa: boolean;
  busy: boolean;
  dtYear: string;
  dtMonth: string;
  dtDay: string;
  dtHour: string;
  dtMinute: string;
  dtSecond: string;
  onChangeYear: (v: string) => void;
  onChangeMonth: (v: string) => void;
  onChangeDay: (v: string) => void;
  onChangeHour: (v: string) => void;
  onChangeMinute: (v: string) => void;
  onChangeSecond: (v: string) => void;
  bookmarkInput: string;
  onChangeBookmarkInput: (v: string) => void;
  resolvedBookmark: { bookmark: string; timestamp: number } | null;
  pendingConfirm: PitrPendingConfirm | null;
  lastRestore: PitrLastRestoreInfo | null;
  onApplyPreset: (offsetMs: number) => void;
  onRefreshCurrentBookmark: () => void;
  onCopyBookmark: (bookmark: string) => void;
  onResolveBookmark: () => void;
  onRequestRestoreByTime: () => void;
  onRequestRestoreByBookmark: () => void;
  onRequestUndoRestore: (undoBookmark: string) => void;
  onConfirmRestore: () => void;
  onCancelConfirm: () => void;
}

export function PitrRecoverySection(props: PitrRecoverySectionProps) {
  const { locale } = useI18n();
  const t = locale.ui.maintenancePage;
  const { pitr, isJa, busy } = props;
  const disabled = busy || !pitr.available;
  const maxDays = pitr.maxRetentionDays || 30;

  return (
    <div className="space-y-3 my-2 text-sm">
      <h2>{t.pitrHeading}</h2>
      <p className="text-xs">{t.pitrDescription(maxDays)}</p>

      <div className="p-2 border border-[var(--border-color)] bg-[var(--panel-bg)] space-y-2 text-xs">
        <div className="font-bold">
          {pitr.available
            ? t.pitrStatusAvailable(maxDays)
            : pitr.supported
              ? t.pitrStatusUnavailableLocal
              : t.pitrStatusUnsupported}
        </div>
        {!pitr.available && pitr.supported && pitr.unavailableReason && (
          <div className="opacity-80 break-all">({pitr.unavailableReason})</div>
        )}
        {pitr.available && (
          <div className="flex flex-wrap items-center gap-2">
            <span>{t.pitrCurrentBookmarkLabel}</span>
            <code className="px-1 py-0.5 border border-[var(--border-color)] break-all">
              {pitr.currentBookmark ?? "-"}
            </code>
            <button
              type="button"
              className="classic-btn"
              disabled={disabled}
              onClick={props.onRefreshCurrentBookmark}
            >
              {t.pitrRefreshBookmarkButton}
            </button>
            {pitr.currentBookmark && (
              <button
                type="button"
                className="classic-btn"
                disabled={busy}
                onClick={() =>
                  pitr.currentBookmark &&
                  props.onCopyBookmark(pitr.currentBookmark)
                }
              >
                {t.pitrCopyButton}
              </button>
            )}
          </div>
        )}
      </div>

      {props.lastRestore && (
        <div className="p-2 border border-[var(--border-color)] bg-[var(--panel-bg)] space-y-1 text-xs">
          <div className="font-bold">{t.pitrUndoHeading}</div>
          <div className="flex flex-wrap items-center gap-2">
            <span>{t.pitrUndoBookmarkLabel}</span>
            <code className="px-1 py-0.5 border border-[var(--border-color)] break-all">
              {props.lastRestore.undoBookmark}
            </code>
            <button
              type="button"
              className="classic-btn"
              disabled={busy}
              onClick={() =>
                props.lastRestore &&
                props.onCopyBookmark(props.lastRestore.undoBookmark)
              }
            >
              {t.pitrCopyButton}
            </button>
            <button
              type="button"
              className="classic-btn"
              disabled={disabled}
              onClick={() =>
                props.lastRestore &&
                props.onRequestUndoRestore(props.lastRestore.undoBookmark)
              }
            >
              {t.pitrUndoButton}
            </button>
          </div>
        </div>
      )}

      <div className="p-2 border border-[var(--border-color)] bg-[var(--panel-bg)] space-y-2 text-xs">
        <div className="font-bold">{t.pitrRestoreByTimeHeading}</div>
        <div className="flex flex-wrap items-center gap-1">
          <span>{t.pitrQuickPresetsLabel}</span>
          {PITR_QUICK_PRESETS.map((preset) => (
            <button
              key={preset.key}
              type="button"
              className="classic-btn"
              disabled={disabled}
              onClick={() => props.onApplyPreset(preset.offsetMs)}
            >
              {isJa ? preset.labelJa : preset.labelEn}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-1">
          <input
            type="number"
            value={props.dtYear}
            onChange={(e) => props.onChangeYear(e.target.value)}
            disabled={disabled}
            className="w-16"
            aria-label={isJa ? "PITR復元年" : "PITR Year"}
          />
          <span>{isJa ? "年" : "/"}</span>
          <input
            type="number"
            min={1}
            max={12}
            value={props.dtMonth}
            onChange={(e) => props.onChangeMonth(e.target.value)}
            disabled={disabled}
            className="w-12"
            aria-label={isJa ? "PITR復元月" : "PITR Month"}
          />
          <span>{isJa ? "月" : "/"}</span>
          <input
            type="number"
            min={1}
            max={31}
            value={props.dtDay}
            onChange={(e) => props.onChangeDay(e.target.value)}
            disabled={disabled}
            className="w-12"
            aria-label={isJa ? "PITR復元日" : "PITR Day"}
          />
          <span>{isJa ? "日" : " "}</span>
          <input
            type="number"
            min={0}
            max={23}
            value={props.dtHour}
            onChange={(e) => props.onChangeHour(e.target.value)}
            disabled={disabled}
            className="w-12"
            aria-label={isJa ? "PITR復元時" : "PITR Hour"}
          />
          <span>{isJa ? "時" : ":"}</span>
          <input
            type="number"
            min={0}
            max={59}
            value={props.dtMinute}
            onChange={(e) => props.onChangeMinute(e.target.value)}
            disabled={disabled}
            className="w-12"
            aria-label={isJa ? "PITR復元分" : "PITR Minute"}
          />
          <span>{isJa ? "分" : ":"}</span>
          <input
            type="number"
            min={0}
            max={59}
            value={props.dtSecond}
            onChange={(e) => props.onChangeSecond(e.target.value)}
            disabled={disabled}
            className="w-12"
            aria-label={isJa ? "PITR復元秒" : "PITR Second"}
          />
          <span>{isJa ? "秒 (JST)" : "(JST)"}</span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className="classic-btn"
            disabled={disabled}
            onClick={props.onResolveBookmark}
          >
            {t.pitrResolveBookmarkButton}
          </button>
          <button
            type="button"
            className="classic-btn"
            disabled={disabled}
            onClick={props.onRequestRestoreByTime}
          >
            {t.pitrRestoreByTimeButton}
          </button>
        </div>

        {props.resolvedBookmark && (
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <span>{t.pitrResolvedBookmarkLabel}</span>
            <code className="px-1 py-0.5 border border-[var(--border-color)] break-all">
              {props.resolvedBookmark.bookmark}
            </code>
            <span>
              ({formatJstDateTime(props.resolvedBookmark.timestamp, isJa)})
            </span>
            <button
              type="button"
              className="classic-btn"
              disabled={busy}
              onClick={() =>
                props.resolvedBookmark &&
                props.onCopyBookmark(props.resolvedBookmark.bookmark)
              }
            >
              {t.pitrCopyButton}
            </button>
          </div>
        )}
      </div>

      <div className="p-2 border border-[var(--border-color)] bg-[var(--panel-bg)] space-y-2 text-xs">
        <div className="font-bold">{t.pitrRestoreByBookmarkHeading}</div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            value={props.bookmarkInput}
            onChange={(e) => props.onChangeBookmarkInput(e.target.value)}
            disabled={disabled}
            placeholder={t.pitrBookmarkPlaceholder}
            className="w-80 max-w-full"
            aria-label={t.pitrRestoreByBookmarkHeading}
          />
          <button
            type="button"
            className="classic-btn"
            disabled={disabled}
            onClick={props.onRequestRestoreByBookmark}
          >
            {t.pitrRestoreByBookmarkButton}
          </button>
        </div>
      </div>

      {props.pendingConfirm && (
        <div className="p-2 border-2 border-[var(--border-color)] bg-[var(--panel-bg)] space-y-2 text-xs">
          <div className="font-bold err">{t.pitrConfirmHeading}</div>
          <p>{t.pitrConfirmDescription}</p>
          <p className="font-bold break-all">{props.pendingConfirm.label}</p>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              className="classic-btn"
              disabled={disabled}
              onClick={props.onConfirmRestore}
            >
              {t.pitrConfirmExecuteButton}
            </button>
            <button
              type="button"
              className="classic-btn"
              disabled={busy}
              onClick={props.onCancelConfirm}
            >
              {t.pitrCancelButton}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export interface AdminPresentPayload {
  password: string;
  islandId: number;
  money?: number;
  food?: number;
  log?: string;
}

export function buildAdminPresentPayload(params: {
  password: string;
  islandId: number;
  money: string;
  food: string;
  log: string;
}): AdminPresentPayload {
  const moneyVal = Number.parseInt(params.money, 10) || 0;
  const foodVal = Number.parseInt(params.food, 10) || 0;
  const trimmedLog = params.log.trim();
  return {
    password: params.password,
    islandId: params.islandId,
    ...(moneyVal !== 0 ? { money: moneyVal } : {}),
    ...(foodVal !== 0 ? { food: foodVal } : {}),
    ...(trimmedLog ? { log: trimmedLog } : {}),
  };
}

export interface JstDateParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

export function msToJstParts(ms: number): JstDateParts {
  const d = new Date(ms + JST_OFFSET_MS);
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
    hour: d.getUTCHours(),
    minute: d.getUTCMinutes(),
    second: d.getUTCSeconds(),
  };
}

/**
 * JST (UTC+9) 固定で年月日時分秒を UTC epoch ms に変換する。
 * 2月31日・4月31日・非閏年2月29日などの繰り上がり日時は null を返す。
 */
export function jstPartsToMs(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  second: number,
): number | null {
  if (
    [year, month, day, hour, minute, second].some(
      (v) => !Number.isInteger(v) || Number.isNaN(v),
    ) ||
    year < 1970 ||
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31 ||
    hour < 0 ||
    hour > 23 ||
    minute < 0 ||
    minute > 59 ||
    second < 0 ||
    second > 59
  ) {
    return null;
  }
  const jstUtcMs = Date.UTC(year, month - 1, day, hour, minute, second);
  const check = new Date(jstUtcMs);
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day ||
    check.getUTCHours() !== hour ||
    check.getUTCMinutes() !== minute ||
    check.getUTCSeconds() !== second
  ) {
    return null;
  }
  const utcMs = jstUtcMs - JST_OFFSET_MS;
  return utcMs >= 0 ? utcMs : null;
}

export function MaintenancePage() {
  const { locale, localeCode, resolveApiError } = useI18n();
  const isJa = localeCode === "ja";
  const [password, setPassword] = useState("");
  const [specialPassword, setSpecialPassword] = useState("");
  const [status, setStatus] = useState<ExtendedMaintenanceStatus | null>(null);
  const [epochSecInput, setEpochSecInput] = useState("");
  const [dtYear, setDtYear] = useState("");
  const [dtMonth, setDtMonth] = useState("");
  const [dtDay, setDtDay] = useState("");
  const [dtHour, setDtHour] = useState("");
  const [dtMinute, setDtMinute] = useState("");
  const [dtSecond, setDtSecond] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [islands, setIslands] = useState<IslandNameItem[]>([]);
  const [frozenIslands, setFrozenIslands] = useState<
    Array<{ id: number; name: string }>
  >([]);
  const [islandSize, setIslandSize] = useState(16);
  const [targetId, setTargetId] = useState("1");
  const [presentMoney, setPresentMoney] = useState("0");
  const [presentFood, setPresentFood] = useState("0");
  const [presentLog, setPresentLog] = useState("");
  const [punishKind, setPunishKind] = useState("0");
  const [punishX, setPunishX] = useState("0");
  const [punishY, setPunishY] = useState("0");
  const [bfName, setBfName] = useState("BF1");
  const [bfPreset, setBfPreset] = useState("1");
  const [bfPassword, setBfPassword] = useState("");
  const [bfPassword2, setBfPassword2] = useState("");
  const [bfOwnerName, setBfOwnerName] = useState("");
  const [lockOn, setLockOn] = useState(false);
  const [adminOnlyCreate, setAdminOnlyCreate] = useState(false);
  const [editX, setEditX] = useState("0");
  const [editY, setEditY] = useState("0");
  const [editKind, setEditKind] = useState("0");
  const [editMap, setEditMap] = useState<{
    islandId: number;
    turn: number;
    lands: LandCell[][];
    settings: SummarySettings;
  } | null>(null);
  const [editValue, setEditValue] = useState("0");
  const [editMoney, setEditMoney] = useState("");
  const [editFood, setEditFood] = useState("");
  const [editOre, setEditOre] = useState("");
  const [editOil, setEditOil] = useState("");
  const [editWeapon, setEditWeapon] = useState("");
  const [editAlly, setEditAlly] = useState("");
  const [editEvil, setEditEvil] = useState("");
  const [editComment, setEditComment] = useState("");
  const [oceanPreview, setOceanPreview] = useState<{
    size: number;
    turn: number;
    grid: SubmapCell[][];
    currentGrid: SubmapCell[][];
    islandNames: Array<{ id: number; name: string }>;
  } | null>(null);

  const oceanPreviewNameMap = useMemo(
    () =>
      new Map(
        (oceanPreview?.islandNames ?? islands).map((item) => [
          item.id,
          item.name,
        ]),
      ),
    [islands, oceanPreview?.islandNames],
  );
  const [editIcSpace, setEditIcSpace] = useState(false);
  const [cfgUnitTime, setCfgUnitTime] = useState("21600");
  const [cfgLastTurn, setCfgLastTurn] = useState("0");
  const [cfgRepeatTurn, setCfgRepeatTurn] = useState("1");
  const [cfgMaxIsland, setCfgMaxIsland] = useState("20");
  const [cfgModeFlags, setCfgModeFlags] = useState<{
    war: boolean;
    survival: boolean;
    tournament: 0 | 1 | 2;
  }>({ war: false, survival: false, tournament: 0 });
  const [cfgPossess, setCfgPossess] = useState("70");
  const [cfgExDelTurns, setCfgExDelTurns] = useState("12");
  const [cfgExRates, setCfgExRates] = useState("10,10,10,10,10");
  const [cfgExPercents, setCfgExPercents] = useState("80,60,50,40");
  const [cfgExAuto, setCfgExAuto] = useState(true);
  const [cfgExPenalty, setCfgExPenalty] = useState(true);
  const [cfgExAttack, setCfgExAttack] = useState<0 | 1 | 2 | 3>(3);
  const [cfgDebug, setCfgDebug] = useState("0");
  const [cfgTopLogTurn, setCfgTopLogTurn] = useState("12");
  const [cfgLogMax, setCfgLogMax] = useState("12");
  const [pitrYear, setPitrYear] = useState("");
  const [pitrMonth, setPitrMonth] = useState("");
  const [pitrDay, setPitrDay] = useState("");
  const [pitrHour, setPitrHour] = useState("");
  const [pitrMinute, setPitrMinute] = useState("");
  const [pitrSecond, setPitrSecond] = useState("");
  const [pitrBookmarkInput, setPitrBookmarkInput] = useState("");
  const [pitrResolvedBookmark, setPitrResolvedBookmark] = useState<{
    bookmark: string;
    timestamp: number;
  } | null>(null);
  const [pitrPendingConfirm, setPitrPendingConfirm] =
    useState<PitrPendingConfirm | null>(null);
  const [pitrLastRestore, setPitrLastRestore] =
    useState<PitrLastRestoreInfo | null>(null);

  function syncPitrDateInputsFromMs(ms: number) {
    const p = msToJstParts(ms);
    setPitrYear(String(p.year));
    setPitrMonth(String(p.month));
    setPitrDay(String(p.day));
    setPitrHour(String(p.hour));
    setPitrMinute(String(p.minute));
    setPitrSecond(String(p.second));
  }

  function syncDateInputsFromMs(ms: number) {
    const p = msToJstParts(ms);
    setEpochSecInput(String(Math.floor(ms / 1000)));
    setDtYear(String(p.year));
    setDtMonth(String(p.month));
    setDtDay(String(p.day));
    setDtHour(String(p.hour));
    setDtMinute(String(p.minute));
    setDtSecond(String(p.second));
  }

  async function refreshStatus(pw: string) {
    const res = await apiClient.api.maintenance.status.$post({
      json: { password: pw },
    });
    if (!res.ok) {
      const err = (await res.json()) as { errCode?: string; err?: string };
      setErrorMsg(resolveApiError(err, locale.ui.maintenancePage.authFailed));
      setStatus(null);
      return;
    }
    const body = (await res.json()) as ExtendedMaintenanceStatus;
    setStatus(body);
    setMaintenancePassword(body.maintenanceLock ? pw : null);
    syncDateInputsFromMs(body.islandLastTime);
    if (!pitrYear) {
      syncPitrDateInputsFromMs(Date.now() - 60 * 60 * 1000);
    }
    if (body.maintenanceLock !== undefined) {
      setLockOn(Boolean(body.maintenanceLock));
    }
    if (body.adminOnlyCreate !== undefined) {
      setAdminOnlyCreate(Boolean(body.adminOnlyCreate));
    }
    if (body.islandSize !== undefined && body.islandSize > 0) {
      setIslandSize(body.islandSize);
    } else {
      try {
        const s = await ensureSettings();
        if (s.islandSize > 0) setIslandSize(s.islandSize);
      } catch {
        // ignore
      }
    }
    if (body.gameSettings) {
      setCfgUnitTime(String(body.gameSettings.unitTime));
      setCfgLastTurn(String(body.gameSettings.lastTurn));
      setCfgRepeatTurn(String(body.gameSettings.repeatTurn));
      if (body.gameSettings.maxIsland !== undefined) {
        setCfgMaxIsland(String(body.gameSettings.maxIsland));
      }
      setCfgModeFlags(body.gameSettings.gameModeFlags);
      setCfgPossess(String(body.gameSettings.possessThreshold));
      const exchange = body.gameSettings.exchange;
      setCfgExDelTurns(String(exchange.delTurns));
      setCfgExRates(exchange.rates.join(","));
      setCfgExPercents(exchange.merchantPercents.join(","));
      setCfgExAuto(exchange.autoMode);
      setCfgExPenalty(exchange.penaltySwitch);
      setCfgExAttack(exchange.penaltyAttack);
      setCfgDebug(String(body.gameSettings.debug));
      setCfgTopLogTurn(String(body.gameSettings.topLogTurn));
      setCfgLogMax(String(body.gameSettings.logMax));
    }
    setErrorMsg(null);
    const [namesRes, summaryRes] = await Promise.all([
      apiClient.api.islands.names.$get(),
      apiClient.api.islands.$get(),
    ]);
    if (namesRes.ok) {
      const list = (await namesRes.json()) as IslandNameItem[];
      setIslands(list);
      if (list.length > 0 && !list.some((i) => String(i.id) === targetId)) {
        setTargetId(String(list[0].id));
      }
    }
    if (body.frozenIslands) {
      setFrozenIslands(body.frozenIslands);
    } else if (summaryRes.ok) {
      const sum = await summaryRes.json();
      setFrozenIslands(
        sum.islands
          .filter((i) => Boolean(i.predelete))
          .map((i) => ({ id: i.id, name: i.name })),
      );
    }
  }

  async function loadEditMap() {
    const islandId = Number(targetId);
    const [res, settings] = await Promise.all([
      apiClient.api.maintenance["land-map"].$post({
        json: { password, islandId },
      }),
      ensureSettings(),
    ]);
    if (!res.ok) {
      const err = (await res.json()) as { errCode?: string; err?: string };
      setEditMap(null);
      setErrorMsg(
        resolveApiError(
          err,
          isJa ? "地図を開けませんでした。" : "Failed to open the map.",
        ),
      );
      return;
    }
    const { turn, lands } = await res.json();
    setEditMap({ islandId, turn, lands, settings });
  }

  async function handleLogin(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMessage(null);
    try {
      await refreshStatus(password);
    } finally {
      setBusy(false);
    }
  }

  async function handleReset() {
    setBusy(true);
    setMessage(null);
    setErrorMsg(null);
    try {
      const res = await apiClient.api.maintenance.reset.$post({
        json: { password },
      });
      if (!res.ok) {
        const err = (await res.json()) as { errCode?: string; err?: string };
        setErrorMsg(
          resolveApiError(err, locale.ui.maintenancePage.resetFailed),
        );
        return;
      }
      setMessage(locale.ui.maintenancePage.resetSuccess);
      await refreshStatus(password);
    } finally {
      setBusy(false);
    }
  }

  async function submitLastTimeMs(ms: number) {
    setBusy(true);
    setMessage(null);
    setErrorMsg(null);
    try {
      const res = await apiClient.api.maintenance.time.$post({
        json: { password, islandLastTime: ms },
      });
      if (!res.ok) {
        const err = (await res.json()) as { errCode?: string; err?: string };
        setErrorMsg(
          resolveApiError(err, locale.ui.maintenancePage.timeUpdateFailed),
        );
        return;
      }
      setMessage(locale.ui.maintenancePage.timeUpdateSuccess);
      await refreshStatus(password);
    } finally {
      setBusy(false);
    }
  }

  async function handleUpdateTime(e: FormEvent) {
    e.preventDefault();
    const sec = Number.parseInt(epochSecInput, 10);
    if (Number.isNaN(sec) || sec < 0) {
      setErrorMsg(locale.ui.maintenancePage.invalidUnixSeconds);
      return;
    }
    await submitLastTimeMs(sec * 1000);
  }

  async function handleUpdateDateTime(e: FormEvent) {
    e.preventDefault();
    const y = Number.parseInt(dtYear, 10);
    const mo = Number.parseInt(dtMonth, 10);
    const d = Number.parseInt(dtDay, 10);
    const h = Number.parseInt(dtHour, 10);
    const mi = Number.parseInt(dtMinute, 10);
    const s = Number.parseInt(dtSecond, 10);
    const ms = jstPartsToMs(y, mo, d, h, mi, s);
    if (ms === null) {
      setErrorMsg(
        isJa
          ? "日時指定が不正です（存在しない日付や範囲外の値は指定できません）。"
          : "Invalid JST date/time (rollover dates such as Feb 31 are rejected).",
      );
      return;
    }
    await submitLastTimeMs(ms);
  }

  async function handleCreateBackup() {
    setBusy(true);
    setMessage(null);
    setErrorMsg(null);
    try {
      const res = await apiClient.api.maintenance.backup.create.$post({
        json: { password },
      });
      if (!res.ok) {
        const err = (await res.json()) as { errCode?: string; err?: string };
        setErrorMsg(
          resolveApiError(err, locale.ui.maintenancePage.backupCreateFailed),
        );
        return;
      }
      setMessage(locale.ui.maintenancePage.backupCreateSuccess);
      await refreshStatus(password);
    } finally {
      setBusy(false);
    }
  }

  async function handleRestoreBackup(slot: number) {
    setBusy(true);
    setMessage(null);
    setErrorMsg(null);
    try {
      const res = await apiClient.api.maintenance.backup.restore.$post({
        json: { password, slot },
      });
      if (!res.ok) {
        const err = (await res.json()) as { errCode?: string; err?: string };
        setErrorMsg(
          resolveApiError(err, locale.ui.maintenancePage.backupRestoreFailed),
        );
        return;
      }
      setMessage(locale.ui.maintenancePage.backupRestoreSuccess(slot));
      await refreshStatus(password);
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteBackup(slot: number) {
    setBusy(true);
    setMessage(null);
    setErrorMsg(null);
    try {
      const res = await apiClient.api.maintenance.backup.delete.$post({
        json: { password, slot },
      });
      if (!res.ok) {
        const err = (await res.json()) as { errCode?: string; err?: string };
        setErrorMsg(
          resolveApiError(err, locale.ui.maintenancePage.backupDeleteFailed),
        );
        return;
      }
      setMessage(locale.ui.maintenancePage.backupDeleteSuccess(slot));
      await refreshStatus(password);
    } finally {
      setBusy(false);
    }
  }

  function parseValidatedPitrTimestamp(): number | null {
    const t = locale.ui.maintenancePage;
    const maxDays = status?.pitr?.maxRetentionDays ?? 30;
    const ms = jstPartsToMs(
      Number.parseInt(pitrYear, 10),
      Number.parseInt(pitrMonth, 10),
      Number.parseInt(pitrDay, 10),
      Number.parseInt(pitrHour, 10),
      Number.parseInt(pitrMinute, 10),
      Number.parseInt(pitrSecond, 10),
    );
    const check = validatePitrTargetMs(ms, Date.now(), maxDays);
    if (check === "invalid") {
      setErrorMsg(t.pitrInvalidDateTime);
      return null;
    }
    if (check === "future") {
      setErrorMsg(t.pitrFutureTimestamp);
      return null;
    }
    if (check === "out_of_range") {
      setErrorMsg(t.pitrOutOfRangeTimestamp(maxDays));
      return null;
    }
    return ms;
  }

  function formatPitrApiError(
    err: { errCode?: string; err?: string; detail?: string },
    fallback: string,
  ): string {
    const base = resolveApiError(err, fallback);
    return err.detail ? `${base} (${err.detail})` : base;
  }

  async function handleCopyBookmark(bookmark: string) {
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(bookmark);
        setMessage(locale.ui.maintenancePage.pitrCopiedMessage);
        setErrorMsg(null);
      }
    } catch {
      // ignore clipboard errors
    }
  }

  async function handleRefreshCurrentBookmark() {
    setBusy(true);
    setMessage(null);
    setErrorMsg(null);
    try {
      const res = await apiClient.api.maintenance.pitr.bookmark.$post({
        json: { password },
      });
      if (!res.ok) {
        const err = (await res.json()) as {
          errCode?: string;
          err?: string;
          detail?: string;
        };
        setErrorMsg(
          formatPitrApiError(
            err,
            locale.ui.maintenancePage.pitrBookmarkFetchFailed,
          ),
        );
        return;
      }
      const data = await res.json();
      setStatus((prev) =>
        prev
          ? {
              ...prev,
              pitr: {
                ...(prev.pitr ?? {
                  supported: true,
                  available: true,
                  maxRetentionDays: 30,
                  currentBookmark: null,
                }),
                currentBookmark: data.bookmark,
              },
            }
          : prev,
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleResolvePitrBookmark() {
    setMessage(null);
    setErrorMsg(null);
    const ms = parseValidatedPitrTimestamp();
    if (ms === null) return;
    setBusy(true);
    try {
      const res = await apiClient.api.maintenance.pitr.bookmark.$post({
        json: { password, timestamp: ms },
      });
      if (!res.ok) {
        const err = (await res.json()) as {
          errCode?: string;
          err?: string;
          detail?: string;
        };
        setErrorMsg(
          formatPitrApiError(
            err,
            locale.ui.maintenancePage.pitrBookmarkFetchFailed,
          ),
        );
        return;
      }
      const data = await res.json();
      setPitrResolvedBookmark({
        bookmark: data.bookmark,
        timestamp: data.timestamp,
      });
      setPitrBookmarkInput(data.bookmark);
    } finally {
      setBusy(false);
    }
  }

  function handleRequestRestoreByTime() {
    setMessage(null);
    setErrorMsg(null);
    const ms = parseValidatedPitrTimestamp();
    if (ms === null) return;
    setPitrPendingConfirm({
      mode: "timestamp",
      timestamp: ms,
      label: isJa
        ? `復元対象日時：${formatJstDateTime(ms, true)}`
        : `Target Date/Time: ${formatJstDateTime(ms, false)}`,
    });
  }

  function handleRequestRestoreByBookmark() {
    setMessage(null);
    setErrorMsg(null);
    const trimmed = pitrBookmarkInput.trim();
    if (!trimmed) {
      setErrorMsg(locale.ui.maintenancePage.pitrBookmarkRequired);
      return;
    }
    setPitrPendingConfirm({
      mode: "bookmark",
      bookmark: trimmed,
      label: isJa
        ? `復元対象ブックマーク：${trimmed}`
        : `Target Bookmark: ${trimmed}`,
    });
  }

  function handleRequestUndoRestore(undoBookmark: string) {
    setMessage(null);
    setErrorMsg(null);
    setPitrBookmarkInput(undoBookmark);
    setPitrPendingConfirm({
      mode: "bookmark",
      bookmark: undoBookmark,
      label: isJa
        ? `復元前の状態ブックマーク (Undo)：${undoBookmark}`
        : `Pre-restore Undo Bookmark: ${undoBookmark}`,
    });
  }

  async function handleConfirmPitrRestore() {
    if (!pitrPendingConfirm) return;
    setBusy(true);
    setMessage(null);
    setErrorMsg(null);
    try {
      const payload =
        pitrPendingConfirm.mode === "bookmark"
          ? { password, bookmark: pitrPendingConfirm.bookmark }
          : { password, timestamp: pitrPendingConfirm.timestamp };
      const res = await apiClient.api.maintenance.pitr.restore.$post({
        json: payload,
      });
      if (!res.ok) {
        const err = (await res.json()) as {
          errCode?: string;
          err?: string;
          detail?: string;
        };
        setErrorMsg(
          formatPitrApiError(err, locale.ui.maintenancePage.pitrRestoreFailed),
        );
        return;
      }
      const data = await res.json();
      setPitrPendingConfirm(null);
      setPitrLastRestore({
        restoredBookmark: data.restoredBookmark,
        undoBookmark: data.undoBookmark,
        ...("timestamp" in data && typeof data.timestamp === "number"
          ? { timestamp: data.timestamp }
          : {}),
      });
      setMessage(locale.ui.maintenancePage.pitrRestoreSuccess);
      await refreshStatus(password);
    } finally {
      setBusy(false);
    }
  }

  const maxCoord = Math.max(0, islandSize - 1);
  const bfPresets = isJa ? BF_PRESETS_JA : BF_PRESETS_EN;

  return (
    <div>
      <h1>{locale.ui.maintenancePage.title}</h1>
      {errorMsg && <p className="err">{errorMsg}</p>}
      {message && <p>{message}</p>}

      <form onSubmit={handleLogin} className="mb-4">
        <label>
          {locale.ui.maintenancePage.masterPasswordLabel}
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>{" "}
        <input
          type="submit"
          value={
            busy
              ? locale.ui.maintenancePage.fetchingStatus
              : locale.ui.maintenancePage.fetchStatus
          }
          disabled={busy}
        />
      </form>

      {status && (
        <div>
          <hr />
          <h2>{locale.ui.maintenancePage.activeDataHeading}</h2>
          <p>
            {locale.ui.maintenancePage.statusSummary(
              status.islandTurn,
              status.islandCount,
            )}
          </p>
          <p>
            {locale.ui.maintenancePage.lastUpdatedLabel}
            {new Date(status.islandLastTime).toLocaleString(locale.dateLocale)}
          </p>

          <form onSubmit={handleUpdateTime} className="my-2">
            {locale.ui.maintenancePage.epochPrefix}
            <input
              type="text"
              size={16}
              value={epochSecInput}
              onChange={(e) => setEpochSecInput(e.target.value)}
            />
            {locale.ui.maintenancePage.epochUnitAndSubmit}
            <input
              type="submit"
              value={locale.ui.maintenancePage.updateTimeButton}
              disabled={busy}
            />
          </form>

          <form
            onSubmit={handleUpdateDateTime}
            className="flex flex-wrap items-center gap-1 my-2 text-xs"
          >
            <span>{isJa ? "日時指定 (JST):" : "Date/Time (JST):"}</span>
            <input
              type="number"
              value={dtYear}
              onChange={(e) => setDtYear(e.target.value)}
              className="w-16"
              aria-label={isJa ? "年" : "Year"}
            />
            <span>{isJa ? "年" : "/"}</span>
            <input
              type="number"
              min={1}
              max={12}
              value={dtMonth}
              onChange={(e) => setDtMonth(e.target.value)}
              className="w-12"
              aria-label={isJa ? "月" : "Month"}
            />
            <span>{isJa ? "月" : "/"}</span>
            <input
              type="number"
              min={1}
              max={31}
              value={dtDay}
              onChange={(e) => setDtDay(e.target.value)}
              className="w-12"
              aria-label={isJa ? "日" : "Day"}
            />
            <span>{isJa ? "日" : " "}</span>
            <input
              type="number"
              min={0}
              max={23}
              value={dtHour}
              onChange={(e) => setDtHour(e.target.value)}
              className="w-12"
              aria-label={isJa ? "時" : "Hour"}
            />
            <span>{isJa ? "時" : ":"}</span>
            <input
              type="number"
              min={0}
              max={59}
              value={dtMinute}
              onChange={(e) => setDtMinute(e.target.value)}
              className="w-12"
              aria-label={isJa ? "分" : "Minute"}
            />
            <span>{isJa ? "分" : ":"}</span>
            <input
              type="number"
              min={0}
              max={59}
              value={dtSecond}
              onChange={(e) => setDtSecond(e.target.value)}
              className="w-12"
              aria-label={isJa ? "秒" : "Second"}
            />
            <span>{isJa ? "秒" : ""}</span>
            <button type="submit" className="classic-btn" disabled={busy}>
              {isJa ? "日時で変更" : "Set Date/Time"}
            </button>
          </form>

          <div className="space-x-2 my-3">
            <button
              type="button"
              className="classic-btn"
              disabled={busy}
              onClick={handleCreateBackup}
            >
              {locale.ui.maintenancePage.createBackupButton}
            </button>
            <button
              type="button"
              className="classic-btn"
              disabled={busy}
              onClick={handleReset}
            >
              {locale.ui.maintenancePage.resetButton}
            </button>
          </div>

          <hr />
          <h2>{locale.ui.maintenancePage.backupsHeading}</h2>
          {status.autoBackupOnTurn === false && (
            <p className="text-xs my-1">
              {locale.ui.maintenancePage.autoBackupDisabledNote}
            </p>
          )}
          {status.backups.length === 0 ? (
            <p>{locale.ui.maintenancePage.noBackups}</p>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>{locale.ui.maintenancePage.colSlot}</th>
                  <th>{locale.ui.maintenancePage.colTurn}</th>
                  <th>{locale.ui.maintenancePage.colLastUpdated}</th>
                  <th>{locale.ui.maintenancePage.colCreatedAt}</th>
                  <th>{locale.ui.maintenancePage.colActions}</th>
                </tr>
              </thead>
              <tbody>
                {status.backups.map((b) => (
                  <tr key={b.slot}>
                    <td>{locale.ui.maintenancePage.backupSlotLabel(b.slot)}</td>
                    <td>{b.turn}</td>
                    <td>
                      {new Date(b.islandLastTime).toLocaleString(
                        locale.dateLocale,
                      )}
                    </td>
                    <td>
                      {new Date(b.createdAt).toLocaleString(locale.dateLocale)}
                    </td>
                    <td className="space-x-2">
                      <button
                        type="button"
                        className="classic-btn"
                        disabled={busy}
                        onClick={() => handleRestoreBackup(b.slot)}
                      >
                        {locale.ui.maintenancePage.restoreButton}
                      </button>
                      <button
                        type="button"
                        className="classic-btn"
                        disabled={busy}
                        onClick={() => handleDeleteBackup(b.slot)}
                      >
                        {locale.ui.maintenancePage.deleteButton}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {status.pitr && (
            <>
              <hr className="my-3" />
              <PitrRecoverySection
                pitr={status.pitr}
                isJa={isJa}
                busy={busy}
                dtYear={pitrYear}
                dtMonth={pitrMonth}
                dtDay={pitrDay}
                dtHour={pitrHour}
                dtMinute={pitrMinute}
                dtSecond={pitrSecond}
                onChangeYear={setPitrYear}
                onChangeMonth={setPitrMonth}
                onChangeDay={setPitrDay}
                onChangeHour={setPitrHour}
                onChangeMinute={setPitrMinute}
                onChangeSecond={setPitrSecond}
                bookmarkInput={pitrBookmarkInput}
                onChangeBookmarkInput={setPitrBookmarkInput}
                resolvedBookmark={pitrResolvedBookmark}
                pendingConfirm={pitrPendingConfirm}
                lastRestore={pitrLastRestore}
                onApplyPreset={(offsetMs) => {
                  setPitrResolvedBookmark(null);
                  syncPitrDateInputsFromMs(Date.now() - offsetMs);
                }}
                onRefreshCurrentBookmark={handleRefreshCurrentBookmark}
                onCopyBookmark={handleCopyBookmark}
                onResolveBookmark={handleResolvePitrBookmark}
                onRequestRestoreByTime={handleRequestRestoreByTime}
                onRequestRestoreByBookmark={handleRequestRestoreByBookmark}
                onRequestUndoRestore={handleRequestUndoRestore}
                onConfirmRestore={handleConfirmPitrRestore}
                onCancelConfirm={() => setPitrPendingConfirm(null)}
              />
            </>
          )}

          <hr className="my-3" />
          <h2>{isJa ? "管理人室（qhako拡張）" : "Admin Controls (qhako)"}</h2>
          <div className="space-y-3 my-2 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <label htmlFor="maint-target-island">
                {isJa ? "対象島:" : "Target Island:"}
              </label>
              {islands.length > 0 ? (
                <select
                  id="maint-target-island"
                  value={targetId}
                  onChange={(e) => setTargetId(e.target.value)}
                >
                  {buildIslandSelectOptions(islands, {
                    settings: getCachedSettings(),
                    formatName: locale.format.islandName,
                    suffix: (item) => ` (#${item.id})`,
                  }).map((opt) => (
                    <option key={opt.id} value={String(opt.id)}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  id="maint-target-island"
                  type="number"
                  value={targetId}
                  onChange={(e) => setTargetId(e.target.value)}
                  className="w-20"
                />
              )}
              <button
                type="button"
                className="classic-btn"
                disabled={busy}
                onClick={async () => {
                  const res = await apiClient.api.maintenance.freeze.$post({
                    json: { password, islandId: Number(targetId) },
                  });
                  setMessage(
                    res.ok
                      ? isJa
                        ? "管理人あずかり状態を切り替えました。"
                        : "Freeze toggled."
                      : isJa
                        ? "管理人あずかりの切替に失敗しました。"
                        : "Freeze failed",
                  );
                  await refreshStatus(password);
                }}
              >
                {isJa ? "管理人あずかり(凍結切替)" : "Freeze / Unfreeze"}
              </button>
              <input
                type="password"
                value={specialPassword}
                onChange={(e) => setSpecialPassword(e.target.value)}
                placeholder={
                  isJa
                    ? "特殊パスワード(強制削除)"
                    : "Special Password (delete)"
                }
                aria-label={
                  isJa
                    ? "強制削除用の特殊パスワード"
                    : "Special password for force delete"
                }
                className="w-44"
              />
              <button
                type="button"
                className="classic-btn"
                disabled={busy || specialPassword === ""}
                onClick={async () => {
                  const res = await apiClient.api.maintenance[
                    "force-delete"
                  ].$post({
                    json: {
                      password: specialPassword,
                      islandId: Number(targetId),
                    },
                  });
                  setMessage(
                    res.ok
                      ? isJa
                        ? "島を強制削除しました。"
                        : "Force deleted."
                      : isJa
                        ? "強制削除に失敗しました。特殊パスワードを確認してください。"
                        : "Delete failed. Check the special password.",
                  );
                  await refreshStatus(password);
                }}
              >
                {isJa ? "強制削除" : "Force Delete"}
              </button>
            </div>
            <p className="text-xs">
              {isJa
                ? "※ この画面の操作は上のマスターパスワードで行います。特殊パスワードが通るのは強制削除だけです。"
                : "Note: Actions here use the master password above. Only Force Delete takes the special password."}
            </p>

            {frozenIslands.length > 0 && (
              <div className="p-2 border border-[var(--border-color)] bg-[var(--panel-bg)] text-xs">
                <div className="font-bold mb-1">
                  {isJa
                    ? `管理人預かり中の島 (${frozenIslands.length})`
                    : `Frozen Islands (${frozenIslands.length})`}
                </div>
                <div className="flex flex-wrap gap-2">
                  {frozenIslands.map((fi) => (
                    <Link
                      key={`frozen-${fi.id}`}
                      to={`/island/${fi.id}`}
                      className="underline"
                    >
                      {locale.format.islandName(fi.name)} (#{fi.id})
                    </Link>
                  ))}
                </div>
              </div>
            )}

            <div className="p-2 border border-[var(--border-color)] bg-[var(--panel-bg)] space-y-2 text-xs">
              <div className="font-bold">
                {isJa
                  ? "管理人プレゼント（資金・食料＋任意ログ）"
                  : "Admin Present (Money / Food / Log)"}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <label>
                  {isJa ? "資金:" : "Money:"}{" "}
                  <input
                    type="number"
                    value={presentMoney}
                    onChange={(e) => setPresentMoney(e.target.value)}
                    className="w-24"
                  />
                </label>
                <label>
                  {isJa ? "食料:" : "Food:"}{" "}
                  <input
                    type="number"
                    value={presentFood}
                    onChange={(e) => setPresentFood(e.target.value)}
                    className="w-24"
                  />
                </label>
                <input
                  type="text"
                  value={presentLog}
                  onChange={(e) => setPresentLog(e.target.value)}
                  placeholder={
                    isJa ? "任意ログメッセージ" : "Optional log message"
                  }
                  className="w-48"
                />
                <button
                  type="button"
                  className="classic-btn"
                  disabled={busy}
                  onClick={async () => {
                    const payload = buildAdminPresentPayload({
                      password,
                      islandId: Number(targetId),
                      money: presentMoney,
                      food: presentFood,
                      log: presentLog,
                    });
                    if (!payload.money && !payload.food) {
                      setMessage(null);
                      setErrorMsg(
                        isJa
                          ? "プレゼントの内容がおかしいようです。"
                          : "Enter an amount of money or food to send.",
                      );
                      return;
                    }
                    setErrorMsg(null);
                    const res = await fetch("/api/maintenance/present", {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify(payload),
                    });
                    setMessage(
                      res.ok
                        ? isJa
                          ? "プレゼントを贈呈しました。"
                          : "Present sent."
                        : isJa
                          ? "プレゼント贈呈に失敗しました。"
                          : "Present failed",
                    );
                    if (res.ok) {
                      setPresentLog("");
                    }
                  }}
                >
                  {isJa ? "プレゼント贈呈" : "Send Present"}
                </button>
              </div>
            </div>

            <div className="p-2 border border-[var(--border-color)] bg-[var(--panel-bg)] space-y-2 text-xs">
              <div className="font-bold">
                {isJa
                  ? `管理人制裁（予約キュー＋座標指定 0〜${maxCoord}）`
                  : `Admin Sanction (Queue + Coords 0-${maxCoord})`}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={punishKind}
                  onChange={(e) => setPunishKind(e.target.value)}
                >
                  {locale.ui.loginPage.punishNames.map((pName, idx) => (
                    <option key={`pun-${idx}`} value={String(idx)}>
                      {idx}: {pName}
                    </option>
                  ))}
                </select>
                <label>
                  X:{" "}
                  <input
                    type="number"
                    min={0}
                    max={maxCoord}
                    value={punishX}
                    onChange={(e) => setPunishX(e.target.value)}
                    className="w-16"
                  />
                </label>
                <label>
                  Y:{" "}
                  <input
                    type="number"
                    min={0}
                    max={maxCoord}
                    value={punishY}
                    onChange={(e) => setPunishY(e.target.value)}
                    className="w-16"
                  />
                </label>
                <button
                  type="button"
                  className="classic-btn"
                  disabled={busy}
                  onClick={async () => {
                    const px = Number.parseInt(punishX, 10);
                    const py = Number.parseInt(punishY, 10);
                    if (
                      Number.isNaN(px) ||
                      Number.isNaN(py) ||
                      px < 0 ||
                      px > maxCoord ||
                      py < 0 ||
                      py > maxCoord
                    ) {
                      setErrorMsg(
                        isJa
                          ? `制裁座標は 0〜${maxCoord} の範囲で指定してください。`
                          : `Sanction coords must be between 0 and ${maxCoord}.`,
                      );
                      return;
                    }
                    setErrorMsg(null);
                    const res = await fetch("/api/maintenance/punish", {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({
                        password,
                        islandId: Number(targetId),
                        kind: Number(punishKind),
                        x: px,
                        y: py,
                      }),
                    });
                    setMessage(
                      res.ok
                        ? punishKind === "0"
                          ? isJa
                            ? "この島の制裁の予約を取り消しました。"
                            : "Queued sanction for this island cancelled."
                          : isJa
                            ? "管理人制裁を予約しました。次のターンに実行されます。"
                            : "Sanction queued for the next turn."
                        : isJa
                          ? "管理人制裁に失敗しました。"
                          : "Punish failed",
                    );
                    if (res.ok) {
                      const { queue } = (await res.json()) as {
                        queue: ExtendedMaintenanceStatus["punishQueue"];
                      };
                      setStatus((prev) =>
                        prev ? { ...prev, punishQueue: queue } : prev,
                      );
                    }
                  }}
                >
                  {punishKind === "0"
                    ? isJa
                      ? "予約を取り消す"
                      : "Cancel Sanction"
                    : isJa
                      ? "制裁を予約する"
                      : "Queue Sanction"}
                </button>
              </div>
              <p>
                {isJa
                  ? "制裁は次のターンに実行されます。同じ島に予約し直すと、前の予約と入れ替わります。"
                  : "Sanctions run on the next turn. A new one replaces the island's previous one."}
              </p>
              {status.punishQueue.length > 0 ? (
                <table>
                  <thead>
                    <tr>
                      <th>{isJa ? "島名" : "Island"}</th>
                      <th>{isJa ? "制裁内容" : "Sanction"}</th>
                      <th>{isJa ? "座標" : "Coords"}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {status.punishQueue.map((entry) => {
                      const name = islands.find(
                        (i) => i.id === entry.islandId,
                      )?.name;
                      return (
                        <tr key={`punish-${entry.islandId}`}>
                          <td>
                            {name !== undefined
                              ? locale.format.islandName(name)
                              : `#${entry.islandId}`}
                          </td>
                          <td>{locale.ui.loginPage.punishNames[entry.kind]}</td>
                          <td>
                            ({entry.x}, {entry.y})
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              ) : (
                <p>
                  {isJa
                    ? "予約中の制裁はありません。"
                    : "No sanctions are queued."}
                </p>
              )}
            </div>

            <div className="p-2 border border-[var(--border-color)] bg-[var(--panel-bg)] space-y-2">
              <div className="font-bold">
                {isJa
                  ? "Battle Field作成 & ロック管理"
                  : "Battle Field & Lock Controls"}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  value={bfName}
                  onChange={(e) => setBfName(e.target.value)}
                  placeholder={isJa ? "BF名" : "BF Name"}
                  className="w-28"
                />
                <select
                  value={bfPreset}
                  onChange={(e) => setBfPreset(e.target.value)}
                  aria-label={isJa ? "BF地形プリセット" : "BF Terrain Preset"}
                >
                  {bfPresets.map((p) => (
                    <option key={`bfp-${p.value}`} value={p.value}>
                      {p.label}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  value={bfOwnerName}
                  onChange={(e) => setBfOwnerName(e.target.value)}
                  placeholder={isJa ? "オーナー名(任意)" : "Owner Name (opt)"}
                  className="w-32"
                />
                <input
                  type="password"
                  value={bfPassword}
                  onChange={(e) => setBfPassword(e.target.value)}
                  placeholder={isJa ? "BFパスワード" : "BF Password"}
                  className="w-32"
                />
                <input
                  type="password"
                  value={bfPassword2}
                  onChange={(e) => setBfPassword2(e.target.value)}
                  placeholder={
                    isJa ? "BFパスワード(確認)" : "BF Password (confirm)"
                  }
                  className="w-40"
                />
                <button
                  type="button"
                  className="classic-btn"
                  disabled={busy}
                  onClick={async () => {
                    setMessage(null);
                    setErrorMsg(null);
                    const res = await fetch("/api/maintenance/bf", {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({
                        password,
                        name: bfName,
                        preset: Number(bfPreset),
                        ...(bfOwnerName.trim()
                          ? { ownerName: bfOwnerName.trim() }
                          : {}),
                        bfPassword,
                        bfPassword2,
                      }),
                    });
                    if (!res.ok) {
                      const err = (await res.json()) as {
                        errCode?: string;
                        err?: string;
                      };
                      setErrorMsg(
                        resolveApiError(
                          err,
                          isJa
                            ? "Battle Fieldの作成に失敗しました。"
                            : "BF failed",
                        ),
                      );
                      return;
                    }
                    setBfPassword("");
                    setBfPassword2("");
                    setMessage(
                      isJa ? "Battle Fieldを作成しました。" : "BF created.",
                    );
                    await refreshStatus(password);
                  }}
                >
                  {isJa ? "Battle Field作成" : "Create BF"}
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <label className="inline-flex items-center gap-1">
                  <input
                    type="checkbox"
                    checked={adminOnlyCreate}
                    onChange={(e) => setAdminOnlyCreate(e.target.checked)}
                  />
                  {isJa ? "管理者限定島作成" : "Admin-only create"}
                </label>
                <button
                  type="button"
                  className="classic-btn"
                  disabled={busy}
                  onClick={async () => {
                    const nextLock = !lockOn;
                    const res = await apiClient.api.maintenance.lock.$post({
                      json: {
                        password,
                        maintenanceLock: nextLock,
                        adminOnlyCreate,
                      },
                    });
                    if (res.ok) {
                      setLockOn(nextLock);
                      setMaintenancePassword(nextLock ? password : null);
                      setMessage(
                        nextLock
                          ? isJa
                            ? "メンテロックを有効にしました。"
                            : "Maintenance Locked"
                          : isJa
                            ? "メンテロックを解除しました。"
                            : "Maintenance Unlocked",
                      );
                    }
                  }}
                >
                  {lockOn
                    ? isJa
                      ? "メンテロック解除"
                      : "Unlock Maintenance"
                    : isJa
                      ? "メンテロック有効"
                      : "Lock Maintenance"}
                </button>
              </div>
              {lockOn && (
                <p className="text-xs">
                  {isJa
                    ? "メンテナンス中も、このタブでは観光や開発の画面を使えます: "
                    : "Pages stay available to you in this tab during maintenance: "}
                  <Link to={`/island/${targetId}`}>
                    {isJa ? "対象島を観光" : "View target island"}
                  </Link>{" "}
                  <Link to="/login">{isJa ? "開発画面" : "Develop"}</Link>
                </p>
              )}
            </div>

            <div className="p-2 border border-[var(--border-color)] bg-[var(--panel-bg)] space-y-2">
              <div className="font-bold">
                {isJa
                  ? `地形直接編集 (座標 0〜${maxCoord})`
                  : `Direct Terrain Edit (Coords 0-${maxCoord})`}
              </div>
              <button
                type="button"
                className="classic-btn"
                disabled={busy}
                onClick={async () => {
                  setErrorMsg(null);
                  await loadEditMap();
                }}
              >
                {isJa ? "対象島のマップを開く" : "Open Target Island Map"}
              </button>
              {editMap?.islandId === Number(targetId) && (
                <div>
                  <p className="text-xs">
                    {isJa
                      ? "偽装の無い地図です。押した場所の座標が入ります。"
                      : "Undisguised map. Click a cell to fill in its coordinates."}
                  </p>
                  <IslandMap
                    lands={editMap.lands}
                    settings={editMap.settings}
                    turn={editMap.turn}
                    islandNameMap={
                      new Map(islands.map((item) => [item.id, item.name]))
                    }
                    selectedPoint={{ x: Number(editX), y: Number(editY) }}
                    onSelectPoint={(x, y) => {
                      setEditX(String(x));
                      setEditY(String(y));
                    }}
                  />
                </div>
              )}
              <div className="flex flex-wrap items-center gap-2">
                <label>
                  X:{" "}
                  <input
                    type="number"
                    min={0}
                    max={maxCoord}
                    value={editX}
                    onChange={(e) => setEditX(e.target.value)}
                    className="w-16"
                  />
                </label>
                <label>
                  Y:{" "}
                  <input
                    type="number"
                    min={0}
                    max={maxCoord}
                    value={editY}
                    onChange={(e) => setEditY(e.target.value)}
                    className="w-16"
                  />
                </label>
                <label>
                  {isJa ? "地形:" : "Terrain:"}{" "}
                  <select
                    value={editKind}
                    onChange={(e) => setEditKind(e.target.value)}
                  >
                    {LAND_KIND_OPTIONS.map((opt) => (
                      <option key={opt.kind} value={String(opt.kind)}>
                        {isJa ? opt.ja : opt.en}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  {isJa ? "地形の値:" : "Value:"}{" "}
                  <input
                    type="number"
                    min={0}
                    value={editValue}
                    onChange={(e) => setEditValue(e.target.value)}
                    className="w-20"
                  />
                </label>
                <button
                  type="button"
                  className="classic-btn"
                  disabled={busy}
                  onClick={async () => {
                    const xVal = Number(editX);
                    const yVal = Number(editY);
                    if (
                      xVal < 0 ||
                      xVal > maxCoord ||
                      yVal < 0 ||
                      yVal > maxCoord
                    ) {
                      setErrorMsg(
                        isJa
                          ? `座標は 0〜${maxCoord} の範囲で指定してください。`
                          : `Coordinates must be between 0 and ${maxCoord}.`,
                      );
                      return;
                    }
                    setErrorMsg(null);
                    const res = await apiClient.api.maintenance[
                      "edit-land"
                    ].$post({
                      json: {
                        password,
                        islandId: Number(targetId),
                        x: xVal,
                        y: yVal,
                        kind: Number(editKind),
                        value: Number(editValue),
                      },
                    });
                    setMessage(
                      res.ok
                        ? isJa
                          ? "地形を更新しました。"
                          : "Terrain updated."
                        : "Terrain update failed",
                    );
                    if (res.ok && editMap?.islandId === Number(targetId)) {
                      await loadEditMap();
                    }
                  }}
                >
                  {isJa ? "地形反映" : "Apply Terrain"}
                </button>
              </div>
              <p className="text-xs">
                {isJa
                  ? "値の目安: 通常 0〜200 / ミサイル基地 0〜250 / 怪獣 1〜3199 / 船 0〜59999"
                  : "Typical values: 0-200 / missile bases 0-250 / monsters 1-3199 / ships 0-59999"}
              </p>
            </div>

            <div className="p-2 border border-[var(--border-color)] bg-[var(--panel-bg)] space-y-2">
              <div className="font-bold">
                {isJa
                  ? "島データ強制変更（空欄は変更なし）"
                  : "Force Edit Island Data"}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="number"
                  placeholder={locale.ui.header.money}
                  value={editMoney}
                  onChange={(e) => setEditMoney(e.target.value)}
                  className="w-24"
                />
                <input
                  type="number"
                  placeholder={locale.ui.header.food}
                  value={editFood}
                  onChange={(e) => setEditFood(e.target.value)}
                  className="w-24"
                />
                <input
                  type="number"
                  placeholder={locale.ui.header.ore}
                  value={editOre}
                  onChange={(e) => setEditOre(e.target.value)}
                  className="w-20"
                />
                <input
                  type="number"
                  placeholder={locale.ui.header.oil}
                  value={editOil}
                  onChange={(e) => setEditOil(e.target.value)}
                  className="w-20"
                />
                <input
                  type="number"
                  placeholder={locale.ui.header.weapon}
                  value={editWeapon}
                  onChange={(e) => setEditWeapon(e.target.value)}
                  className="w-20"
                />
                <input
                  type="number"
                  placeholder={isJa ? "陣営" : "Ally"}
                  value={editAlly}
                  onChange={(e) => setEditAlly(e.target.value)}
                  className="w-16"
                />
                <input
                  type="number"
                  placeholder={isJa ? "悪評度 (evil)" : "Evil"}
                  value={editEvil}
                  onChange={(e) => setEditEvil(e.target.value)}
                  className="w-24"
                />
                <input
                  type="text"
                  placeholder={isJa ? "コメント" : "Comment"}
                  value={editComment}
                  onChange={(e) => setEditComment(e.target.value)}
                  className="w-40"
                />
                <label className="inline-flex items-center gap-1 text-xs">
                  <input
                    type="checkbox"
                    checked={editIcSpace}
                    onChange={(e) => setEditIcSpace(e.target.checked)}
                  />
                  {isJa
                    ? "宇宙賞付与 (icSpace)"
                    : "Grant Space Prize (icSpace)"}
                </label>
                <button
                  type="button"
                  className="classic-btn"
                  disabled={busy}
                  onClick={async () => {
                    const res = await apiClient.api.maintenance[
                      "edit-island"
                    ].$post({
                      json: {
                        password,
                        islandId: Number(targetId),
                        ...(editMoney !== ""
                          ? { money: Number(editMoney) }
                          : {}),
                        ...(editFood !== "" ? { food: Number(editFood) } : {}),
                        ...(editOre !== "" ? { ore: Number(editOre) } : {}),
                        ...(editOil !== "" ? { oil: Number(editOil) } : {}),
                        ...(editWeapon !== ""
                          ? { weapon: Number(editWeapon) }
                          : {}),
                        ...(editAlly !== "" ? { ally: Number(editAlly) } : {}),
                        ...(editEvil !== "" ? { evil: Number(editEvil) } : {}),
                        ...(editComment !== "" ? { comment: editComment } : {}),
                        ...(editIcSpace ? { icSpace: true } : {}),
                      },
                    });
                    setMessage(
                      res.ok
                        ? isJa
                          ? "島データを更新しました。"
                          : "Island data updated."
                        : "Island update failed",
                    );
                  }}
                >
                  {isJa ? "島データ反映" : "Apply Data"}
                </button>
              </div>
            </div>

            <div className="border-t border-[var(--border-color)] pt-2">
              <div className="font-semibold mb-1">
                {isJa
                  ? "ゲーム設定変更 (setupMode)"
                  : "Game Settings (setupMode)"}
              </div>
              <div className="flex flex-wrap gap-2 items-center">
                <label>
                  {isJa ? "1ターン秒" : "Unit sec"}{" "}
                  <input
                    type="number"
                    min={1}
                    value={cfgUnitTime}
                    onChange={(e) => setCfgUnitTime(e.target.value)}
                    className="w-20"
                  />
                </label>
                <label>
                  {isJa ? "終了ターン" : "Last turn"}{" "}
                  <input
                    type="number"
                    min={0}
                    value={cfgLastTurn}
                    onChange={(e) => setCfgLastTurn(e.target.value)}
                    className="w-20"
                  />
                </label>
                <label>
                  {isJa ? "連続進行" : "Repeat"}{" "}
                  <input
                    type="number"
                    min={1}
                    value={cfgRepeatTurn}
                    onChange={(e) => setCfgRepeatTurn(e.target.value)}
                    className="w-16"
                  />
                </label>
                <label>
                  {isJa ? "最大島数" : "Max islands"}{" "}
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={cfgMaxIsland}
                    onChange={(e) => setCfgMaxIsland(e.target.value)}
                    className="w-16"
                  />
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={cfgModeFlags.war}
                    onChange={(e) => {
                      const war = e.target.checked;
                      setCfgModeFlags((prev) => ({ ...prev, war }));
                    }}
                  />{" "}
                  {isJa ? "戦争" : "War"}
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={cfgModeFlags.survival}
                    onChange={(e) => {
                      const survival = e.target.checked;
                      setCfgModeFlags((prev) => ({ ...prev, survival }));
                    }}
                  />{" "}
                  {isJa ? "サバイバル" : "Survival"}
                </label>
                <label>
                  {isJa ? "トーナメント" : "Tournament"}{" "}
                  <select
                    value={cfgModeFlags.tournament}
                    onChange={(e) => {
                      const tournament = Number(e.target.value) as 0 | 1 | 2;
                      setCfgModeFlags((prev) => ({ ...prev, tournament }));
                    }}
                  >
                    <option value={0}>OFF</option>
                    <option value={1}>ON</option>
                    <option value={2}>
                      {isJa ? "ON(怪獣付き)" : "ON (with monsters)"}
                    </option>
                  </select>
                </label>
                <label>
                  {isJa ? "負けになる自島占有数" : "Defeat below own hexes"}{" "}
                  <input
                    type="number"
                    min={0}
                    max={10000}
                    value={cfgPossess}
                    onChange={(e) => setCfgPossess(e.target.value)}
                    className="w-16"
                  />{" "}
                  {isJa ? "マス未満 (0で無効)" : "hexes (0: off)"}
                </label>
                <label>
                  {isJa ? "デバッグ" : "Debug"}{" "}
                  <select
                    value={cfgDebug}
                    onChange={(e) => setCfgDebug(e.target.value)}
                  >
                    <option value="0">0 (OFF)</option>
                    <option value="1">1 (ON)</option>
                  </select>
                </label>
                <label>
                  {isJa ? "ログ表示/保持" : "Log turns"}{" "}
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={cfgTopLogTurn}
                    onChange={(e) => setCfgTopLogTurn(e.target.value)}
                    className="w-14"
                  />
                  /
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={cfgLogMax}
                    onChange={(e) => setCfgLogMax(e.target.value)}
                    className="w-14"
                  />
                </label>
                <label>
                  {isJa ? "取引の期限(ターン)" : "Offer expiry (turns)"}{" "}
                  <input
                    type="number"
                    min={1}
                    value={cfgExDelTurns}
                    onChange={(e) => setCfgExDelTurns(e.target.value)}
                    className="w-14"
                  />
                </label>
                <label>
                  {isJa
                    ? "取引の倍率(資金,食料,鉱石,原油,兵器)"
                    : "Trade units (money,food,ore,oil,weapon)"}{" "}
                  <input
                    type="text"
                    value={cfgExRates}
                    onChange={(e) => setCfgExRates(e.target.value)}
                    className="w-32"
                  />
                </label>
                <label>
                  {isJa
                    ? "商人の出現率%(農業,鉱石,原油,武器)"
                    : "Merchant % (food,ore,oil,weapon)"}{" "}
                  <input
                    type="text"
                    value={cfgExPercents}
                    onChange={(e) => setCfgExPercents(e.target.value)}
                    className="w-28"
                  />
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={cfgExAuto}
                    onChange={(e) => setCfgExAuto(e.target.checked)}
                  />{" "}
                  {isJa
                    ? "島同士の取引を自動処理"
                    : "Settle trades automatically"}
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={cfgExPenalty}
                    onChange={(e) => setCfgExPenalty(e.target.checked)}
                  />{" "}
                  {isJa ? "取引不履行に制裁" : "Penalize defaults"}
                </label>
                <label>
                  {isJa ? "制裁手段" : "Penalty"}{" "}
                  <select
                    value={cfgExAttack}
                    onChange={(e) =>
                      setCfgExAttack(Number(e.target.value) as 0 | 1 | 2 | 3)
                    }
                  >
                    <option value={0}>{isJa ? "ミサイル" : "Missiles"}</option>
                    <option value={1}>{isJa ? "人造怪獣" : "Monsters"}</option>
                    <option value={2}>{isJa ? "記念碑" : "Monuments"}</option>
                    <option value={3}>{isJa ? "ランダム" : "Random"}</option>
                  </select>
                </label>
                <button
                  type="button"
                  className="classic-btn"
                  disabled={busy}
                  onClick={async () => {
                    const res = await apiClient.api.maintenance.settings.$post({
                      json: {
                        password,
                        unitTime: Number(cfgUnitTime),
                        lastTurn: Number(cfgLastTurn),
                        repeatTurn: Number(cfgRepeatTurn),
                        maxIsland: Number(cfgMaxIsland),
                        gameModeFlags: cfgModeFlags,
                        possessThreshold: Number(cfgPossess),
                        exchange: {
                          delTurns: Number(cfgExDelTurns),
                          rates: cfgExRates
                            .split(",")
                            .map((v) => Number.parseInt(v, 10)),
                          merchantPercents: cfgExPercents
                            .split(",")
                            .map((v) => Number.parseInt(v, 10)),
                          autoMode: cfgExAuto,
                          penaltySwitch: cfgExPenalty,
                          penaltyAttack: cfgExAttack,
                        },
                        debug: Number(cfgDebug),
                        topLogTurn: Number(cfgTopLogTurn),
                        logMax: Number(cfgLogMax),
                      },
                    });
                    setMessage(
                      res.ok
                        ? isJa
                          ? "ゲーム設定を更新しました。"
                          : "Game settings updated."
                        : "Settings update failed",
                    );
                  }}
                >
                  {isJa ? "設定反映" : "Apply Settings"}
                </button>
              </div>
            </div>

            <div className="border-t border-[var(--border-color)] pt-2 space-y-2">
              <div className="font-semibold">
                {isJa
                  ? "海域マップ再生成（プレビュー・反映）"
                  : "Regenerate Ocean Map (Preview & Apply)"}
              </div>
              <p className="text-xs opacity-90">
                {isJa
                  ? "現役島（シールド耐久含む）と海域BBSを保持したまま、島の配置を偏りなく再生成します。プレビューを確認し、納得できる配置になってから反映できます。"
                  : "Regenerates the ocean map with balanced island distribution while keeping active islands (including shield HP) and ocean BBS. Preview before applying."}
              </p>
              <div className="flex flex-wrap gap-2 items-center">
                <button
                  type="button"
                  className="classic-btn"
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    setErrorMsg(null);
                    setMessage(null);
                    try {
                      const res =
                        await apiClient.api.maintenance.ocean.preview.$post({
                          json: { password },
                        });
                      if (!res.ok) {
                        const errBody = (await res.json()) as {
                          errCode?: string;
                          err?: string;
                        };
                        setErrorMsg(
                          resolveApiError(
                            errBody,
                            isJa
                              ? "海域マップのプレビュー生成に失敗しました。"
                              : "Failed to generate ocean map preview.",
                          ),
                        );
                        return;
                      }
                      const body = (await res.json()) as {
                        size: number;
                        turn: number;
                        grid: SubmapCell[][];
                        currentGrid: SubmapCell[][];
                        islandNames: Array<{ id: number; name: string }>;
                      };
                      setOceanPreview({
                        size: body.size,
                        turn: body.turn,
                        grid: body.grid,
                        currentGrid: body.currentGrid,
                        islandNames: body.islandNames,
                      });
                      setMessage(
                        isJa
                          ? "海域マップの再生成プレビューを作成しました。内容を確認して「この海域マップを反映」を押してください。"
                          : "Generated ocean map preview. Review it and click Apply to save.",
                      );
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  {oceanPreview
                    ? isJa
                      ? "もう一度再生成（プレビュー更新）"
                      : "Regenerate Preview"
                    : isJa
                      ? "海域マップを再生成（プレビュー）"
                      : "Generate Ocean Preview"}
                </button>
                {oceanPreview && (
                  <>
                    <button
                      type="button"
                      className="classic-btn font-bold"
                      disabled={busy}
                      onClick={async () => {
                        setBusy(true);
                        setErrorMsg(null);
                        setMessage(null);
                        try {
                          const res =
                            await apiClient.api.maintenance.ocean.apply.$post({
                              json: {
                                password,
                                size: oceanPreview.size,
                                grid: oceanPreview.grid,
                              },
                            });
                          if (!res.ok) {
                            const errBody = (await res.json()) as {
                              errCode?: string;
                              err?: string;
                            };
                            setErrorMsg(
                              resolveApiError(
                                errBody,
                                isJa
                                  ? "海域マップの反映に失敗しました。"
                                  : "Failed to apply ocean map.",
                              ),
                            );
                            return;
                          }
                          const appliedGrid = oceanPreview.grid;
                          setOceanPreview((prev) =>
                            prev ? { ...prev, currentGrid: appliedGrid } : null,
                          );
                          setMessage(
                            isJa
                              ? "再生成した海域マップを反映しました。"
                              : "Applied regenerated ocean map.",
                          );
                        } finally {
                          setBusy(false);
                        }
                      }}
                    >
                      {isJa ? "この海域マップを反映" : "Apply Previewed Map"}
                    </button>
                    <button
                      type="button"
                      className="classic-btn"
                      disabled={busy}
                      onClick={() => setOceanPreview(null)}
                    >
                      {isJa ? "プレビューを閉じる" : "Close Preview"}
                    </button>
                  </>
                )}
              </div>
              {oceanPreview && (
                <div className="flex flex-wrap gap-6 pt-2">
                  <div>
                    <div className="font-semibold mb-1">
                      {isJa ? "現在の海域マップ" : "Current Ocean Map"}
                    </div>
                    <SubmapGrid
                      variant="ocean"
                      size={oceanPreview.size}
                      turn={oceanPreview.turn}
                      grid={oceanPreview.currentGrid}
                      islandNameMap={oceanPreviewNameMap}
                      showBottomNavi={true}
                    />
                  </div>
                  <div>
                    <div className="font-semibold mb-1 text-[#006600]">
                      {isJa ? "再生成プレビュー" : "Regenerated Preview"}
                    </div>
                    <SubmapGrid
                      variant="ocean"
                      size={oceanPreview.size}
                      turn={oceanPreview.turn}
                      grid={oceanPreview.grid}
                      islandNameMap={oceanPreviewNameMap}
                      showBottomNavi={true}
                    />
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
