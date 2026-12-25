import {
  type FormEvent,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";
import { Link, useLocation } from "react-router";
import { normalizeCommandArgs } from "../../core/commandArgs";
import { CommandListPanel } from "../components/CommandListPanel";
import {
  CommandPopupMenu,
  type PopupMenuMode,
} from "../components/CommandPopupMenu";
import { IslandHeader } from "../components/IslandHeader";
import {
  type HoveredCellInfo,
  IslandMap,
  type MapPointAnchor,
} from "../components/IslandMap";
import { LocalBbs, parseBbsLine } from "../components/LocalBbs";
import { LogList, renderLogParts } from "../components/LogList";
import {
  createMapTerrainLabelResolver,
  MapStatsTable,
} from "../components/MapStatsTable";
import { OwnerLinks } from "../components/OwnerLinks";
import { QuantityPopup } from "../components/QuantityPopup";
import { TargetMapModal, type TargetTab } from "../components/TargetMapModal";
import { useI18n } from "../i18n/I18nContext";
import {
  apiClient,
  type CommandDefMap,
  type CommandItem,
  ensureSettings,
  type IslandNameItem,
  isMaintenanceResponse,
  type LogEntryDto,
  maintenanceFetch,
  type OwnerLoginResponse,
  type SummarySettings,
  setOwnerIslandId,
} from "../lib/api";
import {
  applyAutoCutCommand,
  applyAutoDeleteCommand,
  applyAutoWasteCommand,
  type CommandCategory,
  type CommandEditResult,
  deleteCommand,
  filterCommandsByCategory,
  formatCellCommands,
  getCommandUsageHint,
  insertCommand,
  moveCommandDown,
  moveCommandTo,
  moveCommandUp,
  overwriteCommand,
  QUANTITY_OPTIONS,
  resolveShortcutCommandId,
  shouldStoreCoord2,
  updateCommandArg,
} from "../lib/commandEditor";
import {
  COMMENT_LABEL_OPTIONS,
  COMMENT_LABEL_SPARE,
} from "../lib/commentLabels";
import { formatExchangeAmount } from "../lib/exchange";
import { getTournamentSetting } from "../lib/gameModeFlags";
import {
  buildIslandSelectOptions,
  formatIslandOptionLabel,
  formatPlanIslandName,
  resolveInitialTargetId,
} from "../lib/islandList";
import {
  getLandMeta,
  getUndergroundCellLabel,
  getUndergroundImage,
} from "../lib/landMeta";
import {
  readTransparentOwnShips,
  writeTransparentOwnShips,
} from "../lib/myshipPrefs";
import {
  type ExtendedPetMonster,
  getPetGrowthLabel,
  resolvePetFeedLabel,
  resolvePetMonsterImageUrl,
} from "../lib/petMonster";

export { COMMENT_LABEL_OPTIONS, COMMENT_LABEL_SPARE };

/**
 * Perl init-game.cgi:301-302 / hako-map.cgi:2820-2823: 意志表示 固定4チェックボックス (@HlabelName[0..3], @HlabelImage[0..3])
 * インデックス0は二値トグル (ON: 拒否 / label00_2.gif, OFF: 許可 / label00_1.gif)
 */
/**
 * Perl hako-map.cgi:3342 / hako-main.cgi:1428 準拠:
 * 育成怪獣設定 (monstersetup) の画像 URL 入力上限 (maxlength=80)
 */
export const MONSTER_IMAGE_URL_MAX_LENGTH = 80;

export interface MonsterSetupFormProps {
  nameLabel: string;
  imageLabel: string;
  submitLabel: string;
  petName: string;
  petImage: string;
  saving?: boolean;
  onPetNameChange: (value: string) => void;
  onPetImageChange: (value: string) => void;
  onSubmit: (e: FormEvent) => void;
}

export function MonsterSetupForm({
  nameLabel,
  imageLabel,
  submitLabel,
  petName,
  petImage,
  saving = false,
  onPetNameChange,
  onPetImageChange,
  onSubmit,
}: MonsterSetupFormProps) {
  return (
    <form
      onSubmit={onSubmit}
      className="flex flex-wrap items-center justify-center gap-2 text-sm"
    >
      <label>
        {nameLabel}:{" "}
        <input
          type="text"
          maxLength={32}
          value={petName}
          onChange={(e) => onPetNameChange(e.target.value)}
        />
      </label>
      <label>
        {imageLabel}:{" "}
        <input
          type="text"
          maxLength={MONSTER_IMAGE_URL_MAX_LENGTH}
          size={30}
          value={petImage}
          onChange={(e) => onPetImageChange(e.target.value)}
        />
      </label>
      <input type="submit" value={submitLabel} disabled={saving} />
    </form>
  );
}

/** Perl hako-map.cgi:2617-2625: 先頭の書き込みのターン数。記帳が無ければ null */
export function extractLatestBbsTurn(bbs: readonly string[]): number | null {
  return parseBbsLine(bbs[0] ?? "")?.turn ?? null;
}

/**
 * Perl hako-map.cgi:2599-2636 (tempCLbbs): order & 256 有効時の軽量化簡易サマリ
 */
export function LightweightOwnerSummary({
  comment,
  bbs,
  petMonster,
  isInMonsterBattle,
  isJa,
  onExpand,
}: {
  comment: string;
  bbs: readonly string[];
  petMonster: { name: string } | null | undefined;
  isInMonsterBattle: boolean;
  isJa: boolean;
  onExpand: () => void;
}) {
  const latestTurn = extractLatestBbsTurn(bbs);
  return (
    <div id="sec-lightweight-summary" className="my-3 text-sm space-y-1">
      <div className="mb-2">
        <button type="button" className="classic-btn" onClick={onExpand}>
          {isJa
            ? "コメント・観光者通信・近況・怪獣バトル・地下表示"
            : "Show Comment, Visitor BBS, Logs, Monster Battle & Underground"}
        </button>
      </div>
      <div>
        {isJa ? "コメント：" : "Comment: "}
        {comment || (isJa ? "（なし）" : "(None)")}
      </div>
      {latestTurn !== null && (
        <div>
          {isJa
            ? `最新の観光者通信書き込み: ${latestTurn} ターン目`
            : `Latest Visitor BBS Post: Turn ${latestTurn}`}
        </div>
      )}
      {petMonster && (
        <div>
          {isInMonsterBattle
            ? isJa
              ? "怪獣バトル対戦中！！"
              : "In Monster Battle!!"
            : isJa
              ? `飼育怪獣：${petMonster.name}`
              : `Pet Monster: ${petMonster.name}`}
        </div>
      )}
    </div>
  );
}

const MONTH_NAMES_JA = [
  "",
  "睦月",
  "如月",
  "弥生",
  "卯月",
  "皐月",
  "水無月",
  "文月",
  "葉月",
  "長月",
  "神無月",
  "霜月",
  "師走",
] as const;

const MONTH_NAMES_EN = [
  "",
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

const EXCHANGE_RES_JA: Record<string, string> = {
  money: "資金",
  food: "食料",
  ore: "鉱石",
  oil: "原油",
  weapon: "兵器",
};

const EXCHANGE_RES_EN: Record<string, string> = {
  money: "Money",
  food: "Food",
  ore: "Ore",
  oil: "Oil",
  weapon: "Weapon",
};

export interface ExchangeOfferItem {
  id: number;
  sellerId: number;
  sellResource: string;
  sellAmount: number;
  wantResource: string;
  wantAmount: number;
  bidderId: number;
  bidAmount: number;
  npc?: string;
  rtime?: number;
  updatedAt?: number;
}

export function filterUpdatedExchangeOffers(
  offers: ExchangeOfferItem[],
  cmdtime: number,
): ExchangeOfferItem[] {
  return offers.filter((o) => {
    if (o.sellerId === -99999) return false;
    const rtime = o.rtime ?? o.updatedAt;
    if (rtime !== undefined && cmdtime > rtime) return false;
    return true;
  });
}

/** 応募の数量と島。応募がまだ無ければ 0 と空欄 (Perl exchange.cgi:216-276 infoExchange2) */
export function getExchangeBidView(
  offer: Pick<ExchangeOfferItem, "bidderId" | "bidAmount">,
): { amount: number; bidderId: number | null } {
  return offer.bidderId > 0
    ? { amount: offer.bidAmount, bidderId: offer.bidderId }
    : { amount: 0, bidderId: null };
}

export function formatMonthName(turn: number, isJa: boolean): string {
  const idx = (Math.max(0, turn) % 12) + 1;
  return isJa ? MONTH_NAMES_JA[idx] : MONTH_NAMES_EN[idx];
}

interface LoginLocationState {
  id?: string | number;
  password?: string;
}

interface ApiFeedback {
  errCode?: string;
  err?: string;
  fallbackKey?:
    | "selectIslandToLogin"
    | "invalidPassword"
    | "loginFailed"
    | "submitFailed"
    | "commentUpdated"
    | "commentUpdateFailed";
}

const STORAGE_HIDE_POPUP = "hakojs_hide_popup";
const STORAGE_PREV_TARGET = "hakojs_prev_target";
const STORAGE_LAST_KIND = "hakojs_last_kind";
const STORAGE_LAST_X = "hakojs_last_x";
const STORAGE_LAST_Y = "hakojs_last_y";

function readStoredInt(key: string): number | null {
  const raw = localStorage.getItem(key);
  if (raw === null) return null;
  const parsed = Number.parseInt(raw, 10);
  return Number.isNaN(parsed) ? null : parsed;
}

export function LoginPage() {
  const location = useLocation();
  const state = (location.state as LoginLocationState | null) ?? null;
  const { locale, localeCode, resolveApiError } = useI18n();

  const initialId =
    state?.id !== undefined
      ? String(state.id)
      : (localStorage.getItem("islandid") ?? "");
  const initialPassword =
    state?.password !== undefined
      ? state.password
      : (localStorage.getItem("password") ?? "");

  const [islandId, setIslandId] = useState(initialId);
  const [password, setPassword] = useState(initialPassword);
  const [settings, setSettings] = useState<SummarySettings | null>(null);
  const [islandData, setIslandData] = useState<
    OwnerLoginResponse["island"] | null
  >(null);
  const [turn, setTurn] = useState<number>(1);
  const [ownerLogs, setOwnerLogs] = useState<LogEntryDto[]>([]);
  const [commandsMap, setCommandsMap] = useState<CommandDefMap | null>(null);
  const [islandsNames, setIslandsNames] = useState<IslandNameItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [authErrorState, setAuthErrorState] = useState<ApiFeedback | null>(
    null,
  );

  const [slotNumber, setSlotNumber] = useState(1);
  const [category, setCategory] = useState<CommandCategory>("all");
  const [kind, setKind] = useState(() => readStoredInt(STORAGE_LAST_KIND) ?? 1);
  const [x, setX] = useState(() => readStoredInt(STORAGE_LAST_X) ?? 0);
  const [y, setY] = useState(() => readStoredInt(STORAGE_LAST_Y) ?? 0);
  const [tx, setTx] = useState(0);
  const [ty, setTy] = useState(0);
  const [lockCoord1, setLockCoord1] = useState(true);
  const [lockCoord2, setLockCoord2] = useState(false);
  const [presentPopupMode, setPresentPopupMode] = useState(false);
  const [popupMode, setPopupMode] = useState<PopupMenuMode>("owner");
  const [exchangeOffers, setExchangeOffers] = useState<ExchangeOfferItem[]>([]);
  const [islandAllyMap, setIslandAllyMap] = useState<Map<number, number>>(
    () => new Map(),
  );
  const [tournamentOpponentId, setTournamentOpponentId] = useState<
    number | null
  >(null);
  const [allPetMonsters, setAllPetMonsters] = useState<
    Array<{ islandId: number; islandName: string; monster: ExtendedPetMonster }>
  >([]);
  const [petNameInput, setPetNameInput] = useState("");
  const [petImageInput, setPetImageInput] = useState("");
  const [petSaving, setPetSaving] = useState(false);
  const [petSavedMsg, setPetSavedMsg] = useState<string | null>(null);
  const [arg, setArg] = useState(0);
  const [target, setTarget] = useState<number>(
    () => Number.parseInt(initialId, 10) || 1,
  );
  const [prevTargetId, setPrevTargetId] = useState<number | null>(() =>
    readStoredInt(STORAGE_PREV_TARGET),
  );
  const [hidePopup, setHidePopup] = useState<boolean>(
    () => localStorage.getItem(STORAGE_HIDE_POPUP) === "1",
  );
  const [transparentOwnShips, setTransparentOwnShips] = useState<boolean>(() =>
    readTransparentOwnShips(),
  );
  const [popupAnchor, setPopupAnchor] = useState<MapPointAnchor | null>(null);
  const [qtyPopup, setQtyPopup] = useState<{
    index: number;
    clientX: number;
    clientY: number;
  } | null>(null);
  const [targetMapOpen, setTargetMapOpen] = useState(false);
  const [targetMapInitialTab, setTargetMapInitialTab] =
    useState<TargetTab>("island");
  const [hoveredStatus, setHoveredStatus] = useState<HoveredCellInfo | null>(
    null,
  );

  const [commandsDirty, setCommandsDirty] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitFeedback, setSubmitFeedback] = useState<ApiFeedback | null>(
    null,
  );

  const [commentInput, setCommentInput] = useState("");
  const [commentFeedback, setCommentFeedback] = useState<ApiFeedback | null>(
    null,
  );
  const [submittingComment, setSubmittingComment] = useState(false);

  const [orderFlags, setOrderFlags] = useState(0);
  const [ownerNameInput, setOwnerNameInput] = useState("");
  const [selectedCommentLabels, setSelectedCommentLabels] = useState<boolean[]>(
    [false, false, false, false],
  );
  const [lightweightExpanded, setLightweightExpanded] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [settingsMsg, setSettingsMsg] = useState<string | null>(null);

  const loadOwnerSession = useCallback(
    async (idToLoad: string, pwToUse: string) => {
      if (!idToLoad) {
        setLoading(false);
        setAuthErrorState({ fallbackKey: "selectIslandToLogin" });
        return;
      }
      setLoading(true);
      setAuthErrorState(null);

      try {
        const [loadedSettings, loginRes, cmdsRes, namesRes] = await Promise.all(
          [
            ensureSettings(),
            apiClient.api.island[":id"].login.$post({
              param: { id: idToLoad },
              json: { password: pwToUse },
            }),
            apiClient.api.commands.$get(),
            apiClient.api.islands.names.$get(),
          ],
        );

        setSettings(loadedSettings);
        if ([loginRes, cmdsRes, namesRes].some(isMaintenanceResponse)) {
          setIslandData(null);
          setAuthErrorState({
            errCode: "MAINTENANCE",
            fallbackKey: "loginFailed",
          });
          return;
        }
        const cmds = await cmdsRes.json();
        const names = await namesRes.json();
        setCommandsMap(cmds);
        setIslandsNames(names);

        if (!loginRes.ok) {
          const errBody = (await loginRes.json()) as {
            errCode?: string;
            err?: string;
          };
          setIslandData(null);
          setAuthErrorState({
            errCode: errBody.errCode,
            err: errBody.err,
            fallbackKey: "invalidPassword",
          });
          return;
        }

        const payload = await loginRes.json();
        localStorage.setItem("islandid", idToLoad);
        localStorage.setItem("password", pwToUse);
        setOwnerIslandId(idToLoad);
        setIslandData(payload.island);
        setCommentInput(payload.island.comment);
        const islAny = payload.island as unknown as {
          orderFlags?: number;
          ownerName?: string;
          commentLabels?: string[];
        };
        setOrderFlags(islAny.orderFlags ?? 0);
        setOwnerNameInput(islAny.ownerName ?? "");
        const existingLabels = new Set(islAny.commentLabels ?? []);
        setSelectedCommentLabels(
          COMMENT_LABEL_OPTIONS.map(
            (opt) => existingLabels.has(opt.ja) || existingLabels.has(opt.en),
          ),
        );
        setLightweightExpanded(false);
        setPetNameInput(payload.island.petMonster?.name ?? "");
        setPetImageInput(payload.island.petMonster?.imageUrl ?? "");
        setPetSavedMsg(null);
        setSettingsMsg(null);
        void apiClient.api.exchange
          .$get()
          .then(async (exRes) => {
            if (exRes.ok) {
              const exJson = (await exRes.json()) as {
                offers?: ExchangeOfferItem[];
              };
              setExchangeOffers(exJson.offers ?? []);
            }
          })
          .catch(() => {});
        void apiClient.api.monsters
          .$get()
          .then(async (mRes) => {
            if (mRes.ok) {
              const mJson = (await mRes.json()) as {
                monsters?: Array<{
                  islandId: number;
                  islandName: string;
                  monster: ExtendedPetMonster;
                }>;
              };
              setAllPetMonsters(mJson.monsters ?? []);
            }
          })
          .catch(() => {});
        const islExt = payload.island as unknown as {
          fightId?: number;
          tournamentOpponentId?: number;
        };
        const directOpp = islExt.fightId ?? islExt.tournamentOpponentId ?? null;
        setTournamentOpponentId(directOpp && directOpp > 0 ? directOpp : null);
        const isTournament = getTournamentSetting(loadedSettings) > 0;
        if (isTournament) {
          void apiClient.api.tournament.fights
            .$get()
            .then(async (tRes) => {
              if (!tRes.ok) return;
              const tJson = await tRes.json();
              const pair = tJson.pairs?.find(
                (pr) =>
                  (pr.islandAId === payload.island.id ||
                    pr.islandBId === payload.island.id) &&
                  !pr.winnerId,
              );
              if (pair) {
                const oppId =
                  pair.islandAId === payload.island.id
                    ? pair.islandBId
                    : pair.islandAId;
                if (oppId > 0) {
                  setTournamentOpponentId(oppId);
                  // 応答を待つ間に選び直した目標は変えない
                  const ownId = payload.island.id;
                  setTarget((prev) =>
                    prev === ownId
                      ? resolveInitialTargetId(ownId, oppId, names, true)
                      : prev,
                  );
                }
              }
            })
            .catch(() => {});
        }
        if (((loadedSettings as { allyFlg?: number }).allyFlg ?? 0) > 0) {
          void apiClient.api.islands
            .$get()
            .then(async (sumRes) => {
              if (!sumRes.ok) return;
              const sumJson = (await sumRes.json()) as {
                islands?: Array<{ id: number; ally?: number }>;
              };
              const aMap = new Map<number, number>();
              for (const isl of sumJson.islands ?? []) {
                if ((isl.ally ?? 0) > 0) aMap.set(isl.id, isl.ally ?? 0);
              }
              setIslandAllyMap(aMap);
            })
            .catch(() => {});
        } else {
          setIslandAllyMap(new Map());
        }
        setTurn(payload.turn);
        setOwnerLogs(payload.logs);
        setTarget(
          resolveInitialTargetId(
            payload.island.id,
            directOpp,
            names,
            isTournament,
          ),
        );
        setSlotNumber(1);
        setPopupAnchor(null);
        setQtyPopup(null);
        setTargetMapOpen(false);
        setHoveredStatus(null);
        setCommandsDirty(false);

        const maxCoord = Math.max(0, loadedSettings.islandSize - 1);
        setX((prev) => Math.max(0, Math.min(prev, maxCoord)));
        setY((prev) => Math.max(0, Math.min(prev, maxCoord)));
        setTx((prev) => Math.max(0, Math.min(prev, maxCoord)));
        setTy((prev) => Math.max(0, Math.min(prev, maxCoord)));

        const allCmdIds = new Set(Object.values(cmds).map((item) => item.id));
        setKind((prev) => (allCmdIds.has(prev) ? prev : cmds.prepare.id));
      } catch {
        setAuthErrorState({ fallbackKey: "loginFailed" });
      } finally {
        setLoading(false);
      }
    },
    [],
  );

  useEffect(() => {
    void loadOwnerSession(initialId, initialPassword);
  }, [initialId, initialPassword, loadOwnerSession]);

  useEffect(() => {
    localStorage.setItem(STORAGE_LAST_KIND, String(kind));
  }, [kind]);

  useEffect(() => {
    localStorage.setItem(STORAGE_LAST_X, String(x));
  }, [x]);

  useEffect(() => {
    localStorage.setItem(STORAGE_LAST_Y, String(y));
  }, [y]);

  useEffect(() => {
    localStorage.setItem(STORAGE_HIDE_POPUP, hidePopup ? "1" : "0");
  }, [hidePopup]);

  useEffect(() => {
    if (!commandsDirty) return;
    function handleBeforeUnload(e: BeforeUnloadEvent) {
      e.preventDefault();
      e.returnValue = locale.ui.loginPage.unsavedLeaveWarning;
    }
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => {
      window.removeEventListener("beforeunload", handleBeforeUnload);
    };
  }, [commandsDirty, locale.ui.loginPage.unsavedLeaveWarning]);

  const islandNameMap = useMemo(
    () => new Map(islandsNames.map((item) => [item.id, item.name])),
    [islandsNames],
  );

  const commandList = useMemo(() => {
    if (!commandsMap) return [];
    return Object.values(commandsMap);
  }, [commandsMap]);

  const filteredCommands = useMemo(
    () =>
      filterCommandsByCategory(commandList, category, {
        disableBuyCommand: settings?.disableBuyCommand,
        excludeAutoCut: true,
        ruleset: settings?.ruleset,
      }),
    [category, commandList, settings?.disableBuyCommand, settings?.ruleset],
  );

  function resolveFeedback(fb: ApiFeedback | null): string | null {
    if (!fb) return null;
    const fallback = fb.fallbackKey ? locale.ui.loginPage[fb.fallbackKey] : "";
    return resolveApiError(fb, fallback);
  }

  const getCommandLabel = useCallback(
    (cmdId: number, fallbackName?: string): string =>
      locale.commands[cmdId] ??
      fallbackName ??
      locale.ui.loginPage.unknownCommand(cmdId),
    [locale],
  );

  const getIslandDisplayName = useCallback(
    (id: number): string => {
      const item = islandsNames.find((entry) => entry.id === id);
      if (!item?.name) return locale.ui.loginPage.uninhabited;
      return formatIslandOptionLabel(item, {
        settings,
        allyMap: islandAllyMap,
        formatName: locale.format.islandName,
      });
    },
    [islandAllyMap, islandsNames, locale, settings],
  );

  const getPlanIslandName = useCallback(
    (id: number): string => {
      const item = islandsNames.find((entry) => entry.id === id);
      if (!item?.name) return locale.ui.loginPage.uninhabited;
      return formatPlanIslandName(item, {
        settings,
        allyMap: islandAllyMap,
        formatName: locale.format.islandName,
      });
    },
    [islandAllyMap, islandsNames, locale, settings],
  );

  const commitEditResult = useCallback((result: CommandEditResult) => {
    setIslandData((prev) =>
      prev
        ? { ...prev, commands: normalizeCommandArgs(result.commands) }
        : prev,
    );
    setSlotNumber(result.nextIndex + 1);
    setCommandsDirty(true);
    setSubmitFeedback(null);
  }, []);

  const submitCommandsImmediate = useCallback(
    async (nextCommands: CommandItem[]) => {
      if (!islandData) return;
      setSubmitting(true);
      setSubmitFeedback(null);
      try {
        const res = await apiClient.api.island[":id"].command.update.$post({
          param: { id: String(islandData.id) },
          json: {
            password,
            commands: normalizeCommandArgs(nextCommands),
          },
        });
        if (res.ok) {
          setCommandsDirty(false);
          setSubmitFeedback(null);
        } else {
          const err = (await res.json()) as { errCode?: string; err?: string };
          setSubmitFeedback({
            errCode: err.errCode,
            err: err.err,
            fallbackKey: "submitFailed",
          });
        }
      } finally {
        setSubmitting(false);
      }
    },
    [islandData, password],
  );

  const executeAutoCommand = useCallback(
    (autoKind: number, baseSlotIndex: number, immediateSubmit = false) => {
      if (!islandData || !commandsMap || !settings) return;
      let result: CommandEditResult | null = null;
      if (
        autoKind === commandsMap.autoPrepare.id ||
        autoKind === commandsMap.autoPrepare2.id
      ) {
        const targetKind =
          autoKind === commandsMap.autoPrepare.id
            ? commandsMap.prepare.id
            : commandsMap.prepare2.id;
        result = applyAutoWasteCommand(
          islandData.commands,
          baseSlotIndex,
          islandData.lands,
          settings.islandSize,
          targetKind,
          Math.random,
          {
            foggedWaste: islandData.foggedWaste,
            ruleset: settings.ruleset,
          },
        );
      } else if (
        "autoCut" in commandsMap &&
        commandsMap.autoCut &&
        autoKind === commandsMap.autoCut.id
      ) {
        result = applyAutoCutCommand(
          islandData.commands,
          baseSlotIndex,
          islandData.lands,
          settings.islandSize,
          commandsMap.selltree.id,
          Math.random,
          arg,
        );
      } else if (autoKind === commandsMap.autoDelete.id) {
        result = applyAutoDeleteCommand(
          islandData.commands,
          baseSlotIndex,
          commandsMap.donothing.id,
        );
      }
      if (!result) return;
      commitEditResult(result);
      if (immediateSubmit) {
        void submitCommandsImmediate(result.commands);
      }
    },
    [
      arg,
      commandsMap,
      commitEditResult,
      islandData,
      settings,
      submitCommandsImmediate,
    ],
  );

  const applyCommandEdit = useCallback(
    (
      mode: "insert" | "overwrite",
      overrideKind?: number,
      overrideX?: number,
      overrideY?: number,
      overrideArg?: number,
      overrideTx?: number,
      overrideTy?: number,
    ) => {
      if (!islandData || !commandsMap || !settings) return;
      const activeKind = overrideKind ?? kind;
      const insertIdx = slotNumber - 1;

      if (
        activeKind === commandsMap.autoPrepare.id ||
        activeKind === commandsMap.autoPrepare2.id ||
        activeKind === commandsMap.autoDelete.id ||
        ("autoCut" in commandsMap &&
          commandsMap.autoCut &&
          activeKind === commandsMap.autoCut.id)
      ) {
        executeAutoCommand(activeKind, insertIdx);
        setPopupAnchor(null);
        return;
      }

      const nextTx = overrideTx ?? tx;
      const nextTy = overrideTy ?? ty;
      const includeCoord2 = shouldStoreCoord2(
        settings.ruleset,
        overrideTx,
        overrideTy,
      );

      const nextCmd: CommandItem = {
        kind: activeKind,
        x: overrideX ?? x,
        y: overrideY ?? y,
        target,
        arg: overrideArg ?? arg,
        ...(includeCoord2 ? { tx: nextTx, ty: nextTy } : {}),
      };
      const result =
        mode === "insert"
          ? insertCommand(islandData.commands, insertIdx, nextCmd)
          : overwriteCommand(islandData.commands, insertIdx, nextCmd);
      commitEditResult(result);
      setPopupAnchor(null);
    },
    [
      arg,
      commandsMap,
      commitEditResult,
      executeAutoCommand,
      islandData,
      kind,
      settings,
      slotNumber,
      target,
      tx,
      ty,
      x,
      y,
    ],
  );

  const handleDeleteAt = useCallback(
    (index: number) => {
      if (!islandData || !commandsMap) return;
      commitEditResult(
        deleteCommand(islandData.commands, index, commandsMap.donothing.id),
      );
    },
    [commandsMap, commitEditResult, islandData],
  );

  const handleMoveUp = useCallback(() => {
    if (!islandData) return;
    const result = moveCommandUp(islandData.commands, slotNumber - 1);
    if (result.commands === islandData.commands) return;
    commitEditResult(result);
  }, [commitEditResult, islandData, slotNumber]);

  const handleMoveDown = useCallback(() => {
    if (!islandData) return;
    const result = moveCommandDown(islandData.commands, slotNumber - 1);
    if (result.commands === islandData.commands) return;
    commitEditResult(result);
  }, [commitEditResult, islandData, slotNumber]);

  const handleMoveTo = useCallback(
    (fromIndex: number, targetInsertIndex: number) => {
      if (!islandData) return;
      const result = moveCommandTo(
        islandData.commands,
        fromIndex,
        targetInsertIndex,
      );
      if (result.commands === islandData.commands) return;
      commitEditResult(result);
    },
    [commitEditResult, islandData],
  );

  const handleUpdateArgAt = useCallback(
    (index: number, nextArg: number) => {
      if (!islandData) return;
      commitEditResult(updateCommandArg(islandData.commands, index, nextArg));
    },
    [commitEditResult, islandData],
  );

  const selectTargetIsland = useCallback(
    (nextTargetId: number) => {
      if (nextTargetId !== target) {
        setPrevTargetId(target);
        localStorage.setItem(STORAGE_PREV_TARGET, String(target));
      }
      setTarget(nextTargetId);
    },
    [target],
  );

  useEffect(() => {
    if (!islandData || !commandsMap || !settings) return;
    const activeCommandsMap = commandsMap;

    function handleKeyDown(e: KeyboardEvent) {
      if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;

      const targetEl = e.target as HTMLElement | null;
      const tag = targetEl?.tagName?.toUpperCase() ?? "";
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") {
        return;
      }

      if (targetMapOpen) {
        return;
      }

      if (
        (e.key >= "0" && e.key <= "9") ||
        (e.code.startsWith("Numpad") && e.code.length === 7)
      ) {
        const digit = e.code.startsWith("Numpad") ? e.code.slice(6) : e.key;
        if (digit >= "0" && digit <= "9") {
          setArg(Number(digit));
          return;
        }
      }

      if (e.key === "-" || e.code === "NumpadSubtract") {
        e.preventDefault();
        applyCommandEdit("insert", activeCommandsMap.donothing.id);
        return;
      }

      if (e.key === "." || e.code === "NumpadDecimal") {
        e.preventDefault();
        handleDeleteAt(slotNumber - 1);
        return;
      }

      if (e.key === "Delete") {
        e.preventDefault();
        handleDeleteAt(slotNumber - 1);
        return;
      }

      if (e.key === "Backspace") {
        e.preventDefault();
        handleDeleteAt(slotNumber > 1 ? slotNumber - 2 : 0);
        return;
      }

      if (e.key === "Insert") {
        e.preventDefault();
        applyCommandEdit("insert", activeCommandsMap.donothing.id);
        return;
      }

      const mappedId = resolveShortcutCommandId(
        e.key,
        e.shiftKey,
        (settings as { ruleset?: string }).ruleset,
        activeCommandsMap,
      );
      if (mappedId !== null) {
        e.preventDefault();
        applyCommandEdit("insert", mappedId);
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [
    applyCommandEdit,
    commandsMap,
    handleDeleteAt,
    islandData,
    settings,
    slotNumber,
    targetMapOpen,
  ]);

  async function handleSaveIslandSettings(e: FormEvent) {
    e.preventDefault();
    if (!islandData) return;
    setSavingSettings(true);
    setSettingsMsg(null);
    try {
      const labels = COMMENT_LABEL_OPTIONS.filter(
        (_, idx) => selectedCommentLabels[idx],
      ).map((opt) => opt.ja);
      const res = await maintenanceFetch(
        `/api/island/${islandData.id}/settings`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            password,
            orderFlags,
            ownerName: ownerNameInput,
            commentLabels: labels,
          }),
        },
      );
      if (res.ok) {
        setSettingsMsg(locale.ui.loginPage.islandSettingsSaved);
      } else {
        const err = (await res.json()) as { errCode?: string; err?: string };
        setSettingsMsg(resolveApiError(err, locale.ui.loginPage.submitFailed));
      }
    } finally {
      setSavingSettings(false);
    }
  }

  async function handleSavePetMonster(e: FormEvent) {
    e.preventDefault();
    if (!islandData) return;
    setPetSaving(true);
    setPetSavedMsg(null);
    try {
      const res = await apiClient.api.island[":id"].monster.profile.$post({
        param: { id: String(islandData.id) },
        json: {
          password,
          name: petNameInput,
          imageUrl: petImageInput,
        },
      });
      if (res.ok) {
        const body = (await res.json()) as {
          monster?: OwnerLoginResponse["island"]["petMonster"];
        };
        const updatedMonster = body.monster;
        if (updatedMonster) {
          setIslandData((prev) =>
            prev ? { ...prev, petMonster: updatedMonster } : prev,
          );
        }
        setPetSavedMsg(locale.ui.loginPage.petMonsterSaved);
      } else {
        setPetSavedMsg(locale.ui.loginPage.submitFailed);
      }
    } finally {
      setPetSaving(false);
    }
  }

  async function handleSubmitCommand(e: FormEvent) {
    e.preventDefault();
    if (!islandData) return;
    setSubmitting(true);
    setSubmitFeedback(null);
    try {
      const res = await apiClient.api.island[":id"].command.update.$post({
        param: { id: String(islandData.id) },
        json: {
          password,
          commands: normalizeCommandArgs(islandData.commands),
        },
      });
      if (res.ok) {
        setCommandsDirty(false);
        setSubmitFeedback(null);
      } else {
        const err = (await res.json()) as { errCode?: string; err?: string };
        setSubmitFeedback({
          errCode: err.errCode,
          err: err.err,
          fallbackKey: "submitFailed",
        });
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function handleUpdateComment(e: FormEvent) {
    e.preventDefault();
    if (!islandData) return;
    setSubmittingComment(true);
    setCommentFeedback(null);
    try {
      const nextLabels = COMMENT_LABEL_OPTIONS.filter(
        (_, idx) => selectedCommentLabels[idx],
      ).map((opt) => opt.ja);
      const res = await apiClient.api.island[":id"].comment.$post({
        param: { id: String(islandData.id) },
        json: {
          password,
          comment: commentInput,
          commentLabels: nextLabels,
        },
      });
      const body = (await res.json()) as {
        ok?: boolean;
        comment?: string;
        commentLabels?: string[];
        errCode?: string;
        err?: string;
      };
      if (res.ok) {
        setIslandData({
          ...islandData,
          comment: body.comment ?? commentInput,
          commentLabels: body.commentLabels ?? nextLabels,
        });
        setCommentFeedback({ fallbackKey: "commentUpdated" });
      } else {
        setCommentFeedback({
          errCode: body.errCode,
          err: body.err,
          fallbackKey: "commentUpdateFailed",
        });
      }
    } finally {
      setSubmittingComment(false);
    }
  }

  async function handleRetryLogin(e: FormEvent) {
    e.preventDefault();
    await loadOwnerSession(islandId, password);
  }

  if (loading) {
    return <div>{locale.ui.loading}</div>;
  }

  const authError = resolveFeedback(authErrorState);
  const submitMessage = resolveFeedback(submitFeedback);
  const commentMsg = resolveFeedback(commentFeedback);

  if (authError || !islandData || !settings || !commandsMap) {
    return (
      <div className="login">
        <div className="header">{locale.ui.loginPage.loginHeading}</div>
        {authError && <p className="err center">{authError}</p>}
        <form onSubmit={handleRetryLogin} className="center">
          <div>
            {locale.ui.loginPage.islandLabel}
            <select
              value={islandId}
              onChange={(e) => setIslandId(e.target.value)}
            >
              <option value="">{locale.ui.loginPage.selectPrompt}</option>
              {buildIslandSelectOptions(islandsNames, {
                settings,
                allyMap: islandAllyMap,
                formatName: locale.format.islandName,
              }).map((opt) => (
                <option key={opt.id} value={String(opt.id)}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
          <div className="mt-2">
            {locale.ui.loginPage.passwordLabel}
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>
          <div className="mt-2">
            <input type="submit" value={locale.ui.loginPage.loginSubmit} />
          </div>
        </form>
      </div>
    );
  }

  const isJa = localeCode === "ja";
  const formattedIslandName = locale.format.islandName(islandData.name);
  const monthName = formatMonthName(turn, isJa);
  const isTournamentMode = getTournamentSetting(settings) > 0;
  const showAllyMarks =
    ((settings as { allyFlg?: number }).allyFlg ?? 0) > 0 && !isTournamentMode;

  const targetIslandOptions = (() => {
    const list = (() => {
      if (isTournamentMode && tournamentOpponentId) {
        const oppItem = islandsNames.find(
          (item) => item.id === tournamentOpponentId,
        );
        const ownItem = islandsNames.find((item) => item.id === islandData.id);
        if (oppItem) {
          return ownItem ? [oppItem, ownItem] : [oppItem];
        }
      }
      return islandsNames;
    })();
    return buildIslandSelectOptions(list, {
      showAllyMarks,
      allyMap: islandAllyMap,
      formatName: locale.format.islandName,
    });
  })();

  const canSelectPrevTarget =
    prevTargetId !== null &&
    prevTargetId !== target &&
    targetIslandOptions.some((item) => item.id === prevTargetId);

  const ownerCmdTime =
    (islandData as unknown as { cmdtime?: number }).cmdtime ?? 0;
  const updatedExchangeOffers = filterUpdatedExchangeOffers(
    exchangeOffers,
    ownerCmdTime,
  );

  return (
    <div className="login island-custom-scope">
      <div className="header">
        <span className="mr-2">
          {isJa
            ? `ターン${turn} (${monthName})`
            : `Turn ${turn} (${monthName})`}
        </span>
        {renderLogParts(locale.ui.loginPage.planTitle(formattedIslandName))}
      </div>
      <OwnerLinks islandId={islandData.id} settings={settings} isJa={isJa} />
      <div className="mb-2 flex justify-center">
        <IslandHeader
          island={islandData}
          settings={settings}
          solarWindActive={islandData.solarWindActive}
        />
      </div>
      {settings.ruleset === "qhako" &&
        updatedExchangeOffers.length > 0 &&
        (orderFlags & 8) === 0 && (
          <div className="mb-2 flex flex-col items-center text-xs">
            <div className="mb-1">
              <Link to="/exchange">
                {isJa
                  ? `更新された取引情報 (${updatedExchangeOffers.length}件)`
                  : locale.ui.loginPage.exchangeNotice(
                      updatedExchangeOffers.length,
                    )}
              </Link>
            </div>
            <table>
              <thead>
                <tr>
                  <th>{isJa ? "取引番号" : "ID"}</th>
                  <th>{isJa ? "提供資源" : "Sell"}</th>
                  <th>{isJa ? "数量" : "Qty"}</th>
                  <th>{isJa ? "希望資源" : "Want"}</th>
                  <th>{isJa ? "数量" : "Qty"}</th>
                  <th>{isJa ? "応募数量" : "Bid Qty"}</th>
                  <th>{isJa ? "応募島名" : "Bidder"}</th>
                </tr>
              </thead>
              <tbody>
                {updatedExchangeOffers.map((offer) => {
                  const resDict = isJa ? EXCHANGE_RES_JA : EXCHANGE_RES_EN;
                  const bid = getExchangeBidView(offer);
                  return (
                    <tr key={`ex2-${offer.id}`}>
                      <td className="text-right">{offer.id}</td>
                      <td>
                        {resDict[offer.sellResource] ?? offer.sellResource}
                      </td>
                      <td className="text-right">
                        {formatExchangeAmount(
                          locale.format,
                          offer.sellResource,
                          offer.sellAmount,
                        )}
                      </td>
                      <td>
                        {resDict[offer.wantResource] ?? offer.wantResource}
                      </td>
                      <td className="text-right">
                        {formatExchangeAmount(
                          locale.format,
                          offer.wantResource,
                          offer.wantAmount,
                        )}
                      </td>
                      <td className="text-right">
                        {formatExchangeAmount(
                          locale.format,
                          offer.wantResource,
                          bid.amount,
                        )}
                      </td>
                      <td>
                        {bid.bidderId !== null &&
                          getIslandDisplayName(bid.bidderId)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      <div className="main">
        <div className="input">
          <form onSubmit={handleSubmitCommand}>
            <div>{locale.ui.loginPage.slotField}</div>
            <select
              name="number"
              value={slotNumber}
              onChange={(e) => setSlotNumber(Number(e.target.value))}
            >
              {Array.from({ length: settings.commandMax }, (_, i) => i + 1).map(
                (n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ),
              )}
            </select>
            <hr />
            <div className="flex flex-wrap items-center justify-center gap-2">
              <span>{locale.ui.loginPage.commandField}</span>
              <label className="text-xs font-normal inline-flex items-center gap-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={hidePopup}
                  onChange={(e) => {
                    setHidePopup(e.target.checked);
                    if (e.target.checked) setPopupAnchor(null);
                  }}
                />
                {locale.ui.loginPage.hidePopupLabel}
              </label>
              {settings.ruleset === "qhako" && (
                <>
                  <label className="text-xs font-normal inline-flex items-center gap-1 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={presentPopupMode}
                      onChange={(e) => setPresentPopupMode(e.target.checked)}
                    />
                    {locale.ui.loginPage.presentPopupLabel}
                  </label>
                  <label className="text-xs font-normal inline-flex items-center gap-1 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={transparentOwnShips}
                      onChange={(e) => {
                        const next = e.target.checked;
                        setTransparentOwnShips(next);
                        writeTransparentOwnShips(next);
                      }}
                    />
                    {localeCode === "ja"
                      ? "自島船透過"
                      : "Transparent Own Ships"}
                  </label>
                </>
              )}
            </div>
            <div className="mt-1">
              <select
                aria-label={locale.ui.loginPage.commandField}
                value={category}
                onChange={(e) => {
                  const nextCat = e.target.value as CommandCategory;
                  setCategory(nextCat);
                  const nextList = filterCommandsByCategory(
                    commandList,
                    nextCat,
                    {
                      disableBuyCommand: settings.disableBuyCommand,
                      excludeAutoCut: true,
                      ruleset: settings.ruleset,
                    },
                  );
                  if (
                    nextList.length > 0 &&
                    !nextList.some((item) => item.id === kind)
                  ) {
                    setKind(nextList[0].id);
                  }
                }}
              >
                <option value="all">{locale.ui.loginPage.categoryAll}</option>
                <option value="develop">
                  {locale.ui.loginPage.categoryDevelop}
                </option>
                <option value="build">
                  {locale.ui.loginPage.categoryBuild}
                </option>
                <option value="missile">
                  {locale.ui.loginPage.categoryMissile}
                </option>
                <option value="attack">
                  {locale.ui.loginPage.categoryAttack}
                </option>
                <option value="manage">
                  {locale.ui.loginPage.categoryManage}
                </option>
                {settings.ruleset === "qhako" && (
                  <>
                    <option value="monster">
                      {locale.ui.loginPage.categoryMonster}
                    </option>
                    <option value="space">
                      {locale.ui.loginPage.categorySpace}
                    </option>
                    <option value="ocean">
                      {locale.ui.loginPage.categoryOcean}
                    </option>
                  </>
                )}
                <option value="auto">{locale.ui.loginPage.categoryAuto}</option>
              </select>
            </div>
            <div className="mt-1">
              <select
                name="command"
                value={kind}
                onChange={(e) => setKind(Number(e.target.value))}
              >
                {filteredCommands.map((item) => (
                  <option key={item.id} value={item.id}>
                    {locale.format.commandWithCost(
                      getCommandLabel(item.id, item.name),
                      item.cost,
                    )}
                  </option>
                ))}
              </select>
            </div>
            {(() => {
              const selDef = commandList.find((c) => c.id === kind);
              if (!selDef) return null;
              const costLabel =
                selDef.cost > 0
                  ? locale.format.money(selDef.cost)
                  : selDef.cost < 0
                    ? locale.format.food(-selDef.cost)
                    : "0";
              return (
                <div className="mt-1.5 p-1.5 text-left text-xs font-normal border border-[var(--border-color)] bg-[var(--panel-bg)]">
                  <div className="font-bold">
                    {locale.ui.loginPage.commandHelpHeading}:{" "}
                    {getCommandLabel(selDef.id, selDef.name)} ({costLabel})
                  </div>
                  <div className="mt-0.5 text-[11px] leading-snug opacity-90">
                    {getCommandUsageHint(selDef.id, localeCode === "ja")}
                  </div>
                </div>
              );
            })()}
            <hr />
            <div>{locale.ui.loginPage.commandInputField}</div>
            <div className="space-x-2 mt-1">
              <button
                type="button"
                className="classic-btn"
                onClick={() => applyCommandEdit("insert")}
              >
                {locale.ui.loginPage.addButton}
              </button>
              <button
                type="button"
                className="classic-btn"
                onClick={() => applyCommandEdit("overwrite")}
              >
                {locale.ui.loginPage.overwriteButton}
              </button>
              <button
                type="button"
                className="classic-btn"
                onClick={() => handleDeleteAt(slotNumber - 1)}
              >
                {locale.ui.loginPage.deleteButton}
              </button>
            </div>
            <hr />
            <div className="flex items-center justify-center gap-2">
              <span>{locale.ui.loginPage.pointField}</span>
              {settings.ruleset === "qhako" && (
                <label className="text-xs font-normal inline-flex items-center gap-0.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={lockCoord1}
                    onChange={(e) => setLockCoord1(e.target.checked)}
                  />
                  {locale.ui.loginPage.lockCoord1}
                </label>
              )}
            </div>
            <select
              name="x"
              value={x}
              onChange={(e) => setX(Number(e.target.value))}
            >
              {Array.from({ length: settings.islandSize }, (_, n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
            ,&nbsp;
            <select
              name="y"
              value={y}
              onChange={(e) => setY(Number(e.target.value))}
            >
              {Array.from({ length: settings.islandSize }, (_, n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
            {settings.ruleset === "qhako" && (
              <div className="mt-1">
                <div className="flex items-center justify-center gap-2">
                  <span>{locale.ui.loginPage.point2Field}</span>
                  <label className="text-xs font-normal inline-flex items-center gap-0.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={lockCoord2}
                      onChange={(e) => setLockCoord2(e.target.checked)}
                    />
                    {locale.ui.loginPage.lockCoord2}
                  </label>
                </div>
                <select
                  name="tx"
                  value={tx}
                  onChange={(e) => setTx(Number(e.target.value))}
                >
                  {Array.from({ length: settings.islandSize }, (_, n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
                ,&nbsp;
                <select
                  name="ty"
                  value={ty}
                  onChange={(e) => setTy(Number(e.target.value))}
                >
                  {Array.from({ length: settings.islandSize }, (_, n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div className="mt-1">{locale.ui.loginPage.amountField}</div>
            <select
              name="amount"
              value={arg}
              onChange={(e) => setArg(Number(e.target.value))}
            >
              {QUANTITY_OPTIONS.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
            <hr />
            <div>{locale.ui.loginPage.targetField}</div>
            <div className="text-xs font-normal space-x-1 my-1">
              <span>[</span>
              <button
                type="button"
                className="underline text-[#0000ee] bg-transparent border-0 p-0 cursor-pointer"
                onClick={() => {
                  setPopupAnchor(null);
                  setTargetMapInitialTab("island");
                  setTargetMapOpen(true);
                }}
              >
                {locale.ui.loginPage.showTargetMap}
              </button>
              <span>/</span>
              <button
                type="button"
                className="underline text-[#0000ee] bg-transparent border-0 p-0 cursor-pointer"
                onClick={() => selectTargetIsland(islandData.id)}
              >
                {locale.ui.loginPage.selectOwnIsland}
              </button>
              {canSelectPrevTarget && prevTargetId !== null && (
                <>
                  <span>/</span>
                  <button
                    type="button"
                    className="underline text-[#0000ee] bg-transparent border-0 p-0 cursor-pointer"
                    onClick={() => selectTargetIsland(prevTargetId)}
                  >
                    {locale.ui.loginPage.selectPrevTarget}
                  </button>
                </>
              )}
              <span>]</span>
            </div>
            {settings.ruleset === "qhako" && (
              <div className="text-xs font-normal space-x-1 my-1">
                <span>[</span>
                <button
                  type="button"
                  className="underline text-[#0000ee] bg-transparent border-0 p-0 cursor-pointer"
                  onClick={() => {
                    setPopupAnchor(null);
                    setTargetMapInitialTab("space");
                    setTargetMapOpen(true);
                  }}
                >
                  {locale.ui.loginPage.targetModeSpace}
                </button>
                <span>/</span>
                <button
                  type="button"
                  className="underline text-[#0000ee] bg-transparent border-0 p-0 cursor-pointer"
                  onClick={() => {
                    setPopupAnchor(null);
                    setTargetMapInitialTab("ocean");
                    setTargetMapOpen(true);
                  }}
                >
                  {locale.ui.loginPage.targetModeOcean}
                </button>
                <span>/</span>
                <button
                  type="button"
                  className="underline text-[#0000ee] bg-transparent border-0 p-0 cursor-pointer"
                  onClick={() => {
                    setPopupAnchor(null);
                    setTargetMapInitialTab("underground");
                    setTargetMapOpen(true);
                  }}
                >
                  {locale.ui.loginPage.targetModeUnderground}
                </button>
                <span>]</span>
              </div>
            )}
            <select
              name="target"
              value={target}
              onChange={(e) => selectTargetIsland(Number(e.target.value))}
            >
              {targetIslandOptions.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>
            <hr />
            <div>{locale.ui.loginPage.moveCommandField}</div>
            <div className="space-x-2 mt-1">
              <button
                type="button"
                className="classic-btn"
                disabled={slotNumber <= 1}
                onClick={handleMoveUp}
              >
                {locale.ui.loginPage.moveUpLabel}
              </button>
              <button
                type="button"
                className="classic-btn"
                disabled={slotNumber >= islandData.commands.length}
                onClick={handleMoveDown}
              >
                {locale.ui.loginPage.moveDownLabel}
              </button>
            </div>
            <hr />
            <input
              type="submit"
              value={
                submitting
                  ? locale.ui.loginPage.submittingPlan
                  : locale.ui.loginPage.submitPlan
              }
              disabled={!commandsDirty || submitting}
            />
            <div className="text-xs font-normal mt-1 text-[#cc0000]">
              {locale.ui.loginPage.submitReminder}
            </div>
            {submitMessage && <p className="err">{submitMessage}</p>}
            <hr />
            <div>{locale.ui.loginPage.passwordField}</div>
            <input
              type="password"
              name="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            <hr />
            <div className="text-left text-xs font-normal leading-snug">
              <div className="font-bold mb-0.5">
                {locale.ui.loginPage.shortcutHeading}
              </div>
              {locale.ui.loginPage.shortcutLines.map((line, i) => (
                <div key={`sc-${i}`}>{line}</div>
              ))}
            </div>
          </form>
        </div>

        <div id="sec-map">
          <div className="map-status" aria-live="polite">
            {hoveredStatus ? (
              <>
                <div className="font-bold">{hoveredStatus.landText}</div>
                <div className="text-[#006600]">
                  {hoveredStatus.commandsText || "\u00a0"}
                </div>
              </>
            ) : (
              <div className="text-[#666666]">
                {locale.ui.loginPage.mapStatusPlaceholder}
              </div>
            )}
          </div>
          <IslandMap
            lands={islandData.lands}
            settings={settings}
            turn={turn}
            viewerIslandId={islandData.id}
            islandNameMap={islandNameMap}
            transparentOwnShips={transparentOwnShips}
            selectedPoint={{ x, y }}
            selectedPoint2={lockCoord2 ? { x: tx, y: ty } : undefined}
            commands={islandData.commands}
            commandsMap={commandsMap}
            showBottomNavi={false}
            showFloatingNavi={true}
            onHoverCell={(info) => {
              if (info) {
                setHoveredStatus(info);
              }
            }}
            onSelectPoint={(nx, ny, anchor) => {
              if (lockCoord1 || settings.ruleset !== "qhako") {
                setX(nx);
                setY(ny);
              }
              if (lockCoord2 && settings.ruleset === "qhako") {
                setTx(nx);
                setTy(ny);
              }
              if (!hidePopup && anchor) {
                setPopupMode(presentPopupMode ? "present" : "owner");
                setPopupAnchor(anchor);
              }
            }}
          />
          <MapStatsTable
            grid={islandData.lands}
            islandNameMap={islandNameMap}
            resolveTerrainLabel={createMapTerrainLabelResolver(
              settings.debug,
              isJa,
              (kind, value) => locale.lands.name(kind, value),
            )}
          />
        </div>

        <CommandListPanel
          commands={islandData.commands}
          commandsMap={commandsMap}
          slotNumber={slotNumber}
          commandsDirty={commandsDirty}
          ownIslandId={islandData.id}
          getIslandDisplayName={getPlanIslandName}
          onSelectSlot={setSlotNumber}
          onOpenQuantityPopup={(idx, anchor) => {
            setPopupAnchor(null);
            setQtyPopup({ index: idx, ...anchor });
          }}
          onMoveCommand={handleMoveTo}
          onDeleteCommandAt={handleDeleteAt}
          onExecuteAutoCommand={(autoKind) =>
            executeAutoCommand(autoKind, slotNumber - 1, true)
          }
        />
      </div>

      {popupAnchor &&
        (() => {
          let popupTerrainLabel: string | undefined;
          let popupCommandsText: string | undefined;
          if (popupMode === "underground") {
            const ugSlot = islandData.underground?.find(
              (slot) => slot.x === x && slot.y === y,
            );
            const ugCell = ugSlot?.grid[tx]?.[ty] ?? { kind: 0, value: 0 };
            popupTerrainLabel = getUndergroundCellLabel(
              ugCell.kind,
              ugCell.value,
              isJa,
              settings.unitPop,
            );
          } else {
            const cell = islandData.lands[x]?.[y] ?? { kind: 0, value: 0 };
            popupTerrainLabel = getLandMeta(cell, settings, locale, turn, {
              viewerIslandId: islandData.id,
              islandNameMap,
            }).alt;
            popupCommandsText = formatCellCommands(
              islandData.commands,
              commandsMap,
              x,
              y,
              locale,
              islandData.id,
            );
          }
          return (
            <CommandPopupMenu
              anchor={popupAnchor}
              point={{ x, y }}
              point2={popupMode === "underground" ? { tx, ty } : undefined}
              terrainLabel={popupTerrainLabel}
              commandsText={popupCommandsText}
              mode={popupMode}
              ruleset={settings.ruleset}
              disableBuyCommand={settings.disableBuyCommand}
              presents={islandData.presents}
              commandsMap={commandsMap}
              onSelectCommand={(cmdId, overrideArg) =>
                applyCommandEdit(
                  "insert",
                  cmdId,
                  undefined,
                  undefined,
                  overrideArg,
                )
              }
              onSelectAutoWaste={(targetKind) => {
                const autoId =
                  targetKind === commandsMap.prepare.id
                    ? commandsMap.autoPrepare.id
                    : commandsMap.autoPrepare2.id;
                executeAutoCommand(autoId, slotNumber - 1);
                setPopupAnchor(null);
              }}
              onClose={() => setPopupAnchor(null)}
            />
          );
        })()}

      {qtyPopup && (
        <QuantityPopup
          anchor={{ clientX: qtyPopup.clientX, clientY: qtyPopup.clientY }}
          currentArg={islandData.commands[qtyPopup.index]?.arg ?? 0}
          onSelect={(nextArg) => handleUpdateArgAt(qtyPopup.index, nextArg)}
          onClose={() => setQtyPopup(null)}
        />
      )}

      {targetMapOpen && (
        <TargetMapModal
          targetIslandId={target}
          ownIsland={islandData}
          ownPassword={password}
          ownLogs={ownerLogs}
          ownTurn={turn}
          settings={settings}
          commandsMap={commandsMap}
          initialTab={targetMapInitialTab}
          islandNameMap={islandNameMap}
          coord1={{ x, y }}
          coord2={{ tx, ty }}
          lockCoord1={lockCoord1}
          lockCoord2={lockCoord2}
          onChangeLockCoord1={setLockCoord1}
          onChangeLockCoord2={setLockCoord2}
          onPickPoint={(nx, ny, ntx, nty) => {
            if (ntx !== undefined && nty !== undefined) {
              setX(nx);
              setY(ny);
              setTx(ntx);
              setTy(nty);
            } else {
              if (lockCoord1 || settings.ruleset !== "qhako") {
                setX(nx);
                setY(ny);
              }
              if (lockCoord2 && settings.ruleset === "qhako") {
                setTx(nx);
                setTy(ny);
              }
            }
          }}
          onQuickInsertAttack={(cmdId, nx, ny, overrideArg, ntx, nty) => {
            const usedSlot = slotNumber;
            applyCommandEdit("insert", cmdId, nx, ny, overrideArg, ntx, nty);
            const def = commandList.find((item) => item.id === cmdId);
            const cmdName = getCommandLabel(cmdId, def?.name);
            return locale.ui.loginPage.targetMapAdded(
              usedSlot,
              cmdName,
              nx,
              ny,
            );
          }}
          onClose={() => setTargetMapOpen(false)}
        />
      )}

      {(orderFlags & 256) !== 0 && !lightweightExpanded ? (
        <>
          <hr />
          <LightweightOwnerSummary
            comment={islandData.comment}
            bbs={islandData.bbs}
            petMonster={islandData.petMonster}
            isInMonsterBattle={Boolean(
              islandData.petMonster &&
                ((islandData.petMonster.away &&
                  islandData.petMonster.targetId) ||
                  allPetMonsters.some(
                    (m) =>
                      m.islandId !== islandData.id &&
                      m.monster.away &&
                      m.monster.targetId === islandData.id,
                  )),
            )}
            isJa={isJa}
            onExpand={() => setLightweightExpanded(true)}
          />
        </>
      ) : (
        <>
          {(orderFlags & 256) !== 0 && (
            <div className="my-2 center">
              <button
                type="button"
                className="classic-btn text-xs"
                onClick={() => setLightweightExpanded(false)}
              >
                {isJa ? "軽量表示に戻す" : "Return to Lightweight View"}
              </button>
            </div>
          )}
          {islandData.underground && islandData.underground.length > 0 && (
            <>
              <hr />
              <div className="center my-2">
                <div className="big mb-2">
                  {locale.ui.loginPage.undergroundHeading}
                </div>
                <div className="flex flex-wrap justify-center gap-4">
                  {islandData.underground.map((slot, sIdx) => (
                    <div
                      key={`owner-ug-${sIdx}`}
                      className="border border-[#664422] bg-[#332211] p-2 text-xs text-[#eeddcc]"
                    >
                      <div className="mb-1 text-center font-mono">
                        {localeCode === "ja" ? "地下" : "UG"}
                        {slot.no ?? sIdx} ({slot.x}, {slot.y})
                      </div>
                      {[0, 1, 2].map((ry) => (
                        <div key={`oug-r-${ry}`} className="flex">
                          {[0, 1, 2].map((rx) => {
                            const cell = slot.grid[rx]?.[ry] ?? {
                              kind: 0,
                              value: 0,
                            };
                            const label = getUndergroundCellLabel(
                              cell.kind,
                              cell.value,
                              localeCode === "ja",
                              settings.unitPop,
                            );
                            const title = `(${rx}, ${ry}) ${label}`;
                            return (
                              <button
                                key={`oug-c-${rx}-${ry}`}
                                type="button"
                                title={title}
                                onClick={(e) => {
                                  setX(slot.x);
                                  setY(slot.y);
                                  setTx(rx);
                                  setTy(ry);
                                  if (!hidePopup) {
                                    setPopupMode("underground");
                                    setPopupAnchor({
                                      clientX: e.clientX,
                                      clientY: e.clientY,
                                    });
                                  }
                                }}
                                className="relative w-8 h-8 border border-[#664422] bg-[#443322] hover:bg-[#664433] text-[#ffeedd] cursor-pointer overflow-hidden flex items-center justify-center p-0"
                              >
                                <img
                                  src={getUndergroundImage(cell.kind)}
                                  alt={title}
                                  width={32}
                                  height={32}
                                  className="absolute inset-0 w-8 h-8 block"
                                  onError={(e) => {
                                    e.currentTarget.style.display = "none";
                                  }}
                                />
                                <span className="relative z-[1] text-[10px] drop-shadow">
                                  {cell.kind === 4 && cell.value > 0
                                    ? `${cell.value}`
                                    : ""}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      ))}
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}

          {islandData.petMonster && (
            <>
              <hr />
              <div className="center my-2">
                <div className="big mb-1">
                  {locale.ui.loginPage.petMonsterHeading}
                </div>
                {(() => {
                  const extPet = islandData.petMonster as ExtendedPetMonster;
                  const petLosses =
                    extPet.losses ?? extPet.loses ?? extPet.lose ?? 0;
                  const origSpecies =
                    extPet.kind > 0
                      ? (locale.monsters[extPet.kind] ?? `#${extPet.kind}`)
                      : isJa
                        ? "　"
                        : "-";
                  const islandEsa = (islandData as { esa?: number }).esa;
                  const feedLabel = resolvePetFeedLabel(
                    extPet,
                    islandEsa,
                    locale.monsters,
                    isJa,
                  );
                  const petImgSrc = resolvePetMonsterImageUrl(
                    extPet,
                    turn,
                    settings,
                  );
                  const stayIslandName =
                    extPet.away && extPet.targetId
                      ? getIslandDisplayName(extPet.targetId)
                      : formattedIslandName;
                  const oppEntry = extPet.opponent
                    ? {
                        islandName:
                          extPet.opponent.islandName ??
                          (extPet.opponent.islandId
                            ? (islandNameMap.get(extPet.opponent.islandId) ??
                              `#${extPet.opponent.islandId}`)
                            : ""),
                        monster: extPet.opponent,
                      }
                    : extPet.targetId
                      ? allPetMonsters.find(
                          (m) => m.islandId === extPet.targetId,
                        )
                      : allPetMonsters.find(
                          (m) =>
                            m.islandId !== islandData.id &&
                            m.monster.away &&
                            m.monster.targetId === islandData.id,
                        );
                  const opp = oppEntry?.monster;
                  const oppLosses = opp
                    ? (opp.losses ?? opp.loses ?? opp.lose ?? 0)
                    : 0;
                  const oppSpecies = opp
                    ? opp.kind > 0
                      ? (locale.monsters[opp.kind] ?? `#${opp.kind}`)
                      : isJa
                        ? "　"
                        : "-"
                    : "";
                  const oppFeedLabel = opp
                    ? resolvePetFeedLabel(opp, undefined, locale.monsters, isJa)
                    : isJa
                      ? "無"
                      : "None";
                  const oppImgSrc = opp
                    ? resolvePetMonsterImageUrl(opp, turn, settings)
                    : "";
                  return (
                    <div className="my-2 flex justify-center overflow-x-auto">
                      <table className="text-xs">
                        <thead>
                          <tr>
                            <th>{isJa ? "島" : "Island"}</th>
                            <th>{isJa ? "怪獣名" : "Name"}</th>
                            <th>{isJa ? "外観" : "Img"}</th>
                            <th>{isJa ? "元怪獣" : "Species"}</th>
                            <th>{isJa ? "勝数" : "Wins"}</th>
                            <th>{isJa ? "負数" : "Losses"}</th>
                            <th>{isJa ? "成長" : "Stage"}</th>
                            <th>HP</th>
                            <th>{isJa ? "攻撃" : "ATK"}</th>
                            <th>{isJa ? "守備" : "DEF"}</th>
                            <th>{isJa ? "回避" : "SPD"}</th>
                            <th>{isJa ? "命中" : "HIT"}</th>
                            <th>{isJa ? "居場所" : "Location"}</th>
                            <th>{isJa ? "餌" : "Feed"}</th>
                          </tr>
                        </thead>
                        <tbody>
                          <tr>
                            <td>{formattedIslandName}</td>
                            <td>{extPet.name}</td>
                            <td>
                              {petImgSrc ? (
                                <img
                                  src={petImgSrc}
                                  alt={extPet.name}
                                  width={32}
                                  height={32}
                                  className="w-8 h-8 inline-block"
                                />
                              ) : (
                                "-"
                              )}
                            </td>
                            <td>{origSpecies}</td>
                            <td>{extPet.wins}</td>
                            <td>{petLosses}</td>
                            <td>{getPetGrowthLabel(extPet, isJa)}</td>
                            <td>
                              {extPet.hp}/{extPet.maxHp}
                            </td>
                            <td>{extPet.atk}</td>
                            <td>{extPet.def}</td>
                            <td>{extPet.spd}</td>
                            <td>{extPet.skl ?? extPet.hit ?? 0}</td>
                            <td>{stayIslandName}</td>
                            <td>{feedLabel}</td>
                          </tr>
                          {opp && (
                            <>
                              <tr>
                                <td
                                  colSpan={14}
                                  className="text-center font-bold text-[#cc0000]"
                                >
                                  VERSUS
                                </td>
                              </tr>
                              <tr>
                                <td>
                                  {oppEntry?.islandName
                                    ? locale.format.islandName(
                                        oppEntry.islandName,
                                      )
                                    : "-"}
                                </td>
                                <td>{opp.name}</td>
                                <td>
                                  {oppImgSrc ? (
                                    <img
                                      src={oppImgSrc}
                                      alt={opp.name}
                                      width={32}
                                      height={32}
                                      className="w-8 h-8 inline-block"
                                    />
                                  ) : (
                                    "-"
                                  )}
                                </td>
                                <td>{oppSpecies}</td>
                                <td>{opp.wins}</td>
                                <td>{oppLosses}</td>
                                <td>{getPetGrowthLabel(opp, isJa)}</td>
                                <td>
                                  {opp.hp}/{opp.maxHp}
                                </td>
                                <td>{opp.atk}</td>
                                <td>{opp.def}</td>
                                <td>{opp.spd}</td>
                                <td>{opp.skl ?? opp.hit ?? 0}</td>
                                <td>{stayIslandName}</td>
                                <td>{oppFeedLabel}</td>
                              </tr>
                            </>
                          )}
                        </tbody>
                      </table>
                    </div>
                  );
                })()}
                {petSavedMsg && <p className="text-sm">{petSavedMsg}</p>}
                <MonsterSetupForm
                  nameLabel={locale.ui.loginPage.petMonsterNameLabel}
                  imageLabel={locale.ui.loginPage.petMonsterImageLabel}
                  submitLabel={locale.ui.loginPage.petMonsterSave}
                  petName={petNameInput}
                  petImage={petImageInput}
                  saving={petSaving}
                  onPetNameChange={setPetNameInput}
                  onPetImageChange={setPetImageInput}
                  onSubmit={handleSavePetMonster}
                />
              </div>
            </>
          )}

          <hr />
          <div className="center">
            <div className="big">{locale.ui.loginPage.commentHeading}</div>
            {commentMsg && <p>{commentMsg}</p>}
            <form onSubmit={handleUpdateComment} className="space-y-2">
              <div>
                {locale.ui.loginPage.commentLabel}
                <input
                  type="text"
                  size={60}
                  maxLength={80}
                  value={commentInput}
                  onChange={(e) => setCommentInput(e.target.value)}
                />{" "}
                <input
                  type="submit"
                  value={
                    submittingComment
                      ? locale.ui.loginPage.commentSubmitting
                      : locale.ui.loginPage.commentSubmit
                  }
                  disabled={submittingComment}
                />
              </div>
              <div className="inline-block text-left text-xs border border-[var(--border-color)] bg-[var(--panel-bg)] p-2">
                <div className="font-bold mb-1">
                  {isJa ? "意志表示" : "Status Flags"}
                </div>
                <div className="flex flex-col gap-1">
                  {COMMENT_LABEL_OPTIONS.map((opt, idx) => (
                    <label key={opt.key} className="flex items-center gap-1">
                      <input
                        type="checkbox"
                        name={opt.key}
                        checked={Boolean(selectedCommentLabels[idx])}
                        onChange={(e) =>
                          setSelectedCommentLabels((prev) =>
                            prev.map((v, i) =>
                              i === idx ? e.target.checked : v,
                            ),
                          )
                        }
                      />
                      <img
                        src={opt.image}
                        alt={isJa ? opt.ja : opt.en}
                        height={16}
                        className="inline-block h-4 w-auto max-w-none"
                      />
                      <span>{isJa ? opt.ja : opt.en}</span>
                    </label>
                  ))}
                </div>
              </div>
            </form>
          </div>
        </>
      )}

      <hr />
      <div id="sec-settings" className="my-3">
        <div className="big center mb-2">
          {locale.ui.loginPage.islandSettingsHeading}
        </div>
        {settingsMsg && <p className="center">{settingsMsg}</p>}
        <form
          onSubmit={handleSaveIslandSettings}
          className="max-w-2xl mx-auto p-2 border border-[var(--border-color)] bg-[var(--panel-bg)] text-sm space-y-2"
        >
          <div className="flex flex-wrap gap-4">
            <label>
              {locale.ui.loginPage.ownerNameLabel}:{" "}
              <input
                type="text"
                maxLength={40}
                value={ownerNameInput}
                onChange={(e) => setOwnerNameInput(e.target.value)}
              />
            </label>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-1">
            {locale.ui.loginPage.orderFlagLabels.map((label, bitIdx) => {
              const bit =
                [8, 16, 32, 64, 128, 256, 512, 1024, 2048][bitIdx] ??
                1 << bitIdx;
              const checked = (orderFlags & bit) !== 0;
              return (
                <label
                  key={`flag-${bitIdx}`}
                  className="flex items-center gap-1"
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={(e) =>
                      setOrderFlags((prev) =>
                        e.target.checked ? prev | bit : prev & ~bit,
                      )
                    }
                  />
                  <span>{label}</span>
                </label>
              );
            })}
          </div>
          <div className="center">
            <input
              type="submit"
              value={locale.ui.loginPage.islandSettingsSave}
              disabled={savingSettings}
            />
          </div>
        </form>
        {settings.ruleset === "qhako" && (
          <div className="max-w-2xl mx-auto mt-2 text-xs space-y-2">
            {locale.ui.loginPage.orderFlagHelp.map((help) => (
              <div key={help.title}>
                <div className="font-bold">{help.title}</div>
                {help.lines.map((line) => (
                  <div key={line}>{line}</div>
                ))}
              </div>
            ))}
          </div>
        )}
      </div>

      {((orderFlags & 256) === 0 || lightweightExpanded) &&
        ((orderFlags & 64) !== 0 ? (
          <>
            <div id="sec-bbs">
              <LocalBbs
                islandId={islandData.id}
                islandName={islandData.name}
                bbs={islandData.bbs}
                settings={settings}
                mode="owner"
                ownerPassword={password}
                onUpdateBbs={(nextBbs) =>
                  setIslandData((prev) =>
                    prev ? { ...prev, bbs: nextBbs } : prev,
                  )
                }
              />
            </div>
            <hr />
            <div id="sec-logs" className="big">
              {renderLogParts(
                locale.ui.loginPage.recentLogsTitle(formattedIslandName),
              )}
            </div>
            <LogList logs={ownerLogs} />
          </>
        ) : (
          <>
            <div id="sec-logs" className="big">
              {renderLogParts(
                locale.ui.loginPage.recentLogsTitle(formattedIslandName),
              )}
            </div>
            <LogList logs={ownerLogs} />
            <hr />
            <div id="sec-bbs">
              <LocalBbs
                islandId={islandData.id}
                islandName={islandData.name}
                bbs={islandData.bbs}
                settings={settings}
                mode="owner"
                ownerPassword={password}
                onUpdateBbs={(nextBbs) =>
                  setIslandData((prev) =>
                    prev ? { ...prev, bbs: nextBbs } : prev,
                  )
                }
              />
            </div>
          </>
        ))}

      <nav
        className="fixed bottom-3 right-3 p-2 border border-[var(--border-color)] bg-[var(--panel-bg)] text-xs flex flex-col gap-1 shadow"
        aria-label={locale.ui.loginPage.navHeading}
      >
        <div className="font-bold">{locale.ui.loginPage.navHeading}</div>
        <a href="#sec-map">Map</a>
        <a href="#sec-settings">Settings</a>
        <a href="#sec-bbs">BBS</a>
        <a href="#sec-logs">Logs</a>
        <button
          type="button"
          className="classic-btn text-xs"
          onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
        >
          ▲ Top
        </button>
      </nav>
    </div>
  );
}
