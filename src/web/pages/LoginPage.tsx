import {
  type FormEvent,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";
import { useLocation } from "react-router";
import { CommandListPanel } from "../components/CommandListPanel";
import { CommandPopupMenu } from "../components/CommandPopupMenu";
import { IslandHeader } from "../components/IslandHeader";
import {
  type HoveredCellInfo,
  IslandMap,
  type MapPointAnchor,
} from "../components/IslandMap";
import { LocalBbs } from "../components/LocalBbs";
import { LogList, renderLogParts } from "../components/LogList";
import { QuantityPopup } from "../components/QuantityPopup";
import { TargetMapModal } from "../components/TargetMapModal";
import { useI18n } from "../i18n/I18nContext";
import {
  apiClient,
  type CommandDefMap,
  type CommandItem,
  ensureSettings,
  type IslandNameItem,
  type LogEntryDto,
  type OwnerLoginResponse,
  type SummarySettings,
} from "../lib/api";
import {
  applyAutoDeleteCommand,
  applyAutoWasteCommand,
  type CommandCategory,
  type CommandEditResult,
  deleteCommand,
  filterCommandsByCategory,
  insertCommand,
  moveCommandDown,
  moveCommandTo,
  moveCommandUp,
  overwriteCommand,
  QUANTITY_OPTIONS,
  SHORTCUT_KEY_TO_COMMAND_ID,
  updateCommandArg,
} from "../lib/commandEditor";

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
  const { locale, resolveApiError } = useI18n();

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
  const [popupAnchor, setPopupAnchor] = useState<MapPointAnchor | null>(null);
  const [qtyPopup, setQtyPopup] = useState<{
    index: number;
    clientX: number;
    clientY: number;
  } | null>(null);
  const [targetMapOpen, setTargetMapOpen] = useState(false);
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
  const [commentLabelsInput, setCommentLabelsInput] = useState("");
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
        setIslandData(payload.island);
        setCommentInput(payload.island.comment);
        const islAny = payload.island as unknown as {
          orderFlags?: number;
          ownerName?: string;
          commentLabels?: string[];
        };
        setOrderFlags(islAny.orderFlags ?? 0);
        setOwnerNameInput(islAny.ownerName ?? "");
        setCommentLabelsInput((islAny.commentLabels ?? []).join(", "));
        setSettingsMsg(null);
        setTurn(payload.turn);
        setOwnerLogs(payload.logs);
        setTarget(payload.island.id);
        setSlotNumber(1);
        setPopupAnchor(null);
        setQtyPopup(null);
        setTargetMapOpen(false);
        setHoveredStatus(null);
        setCommandsDirty(false);

        const maxCoord = Math.max(0, loadedSettings.islandSize - 1);
        setX((prev) => Math.max(0, Math.min(prev, maxCoord)));
        setY((prev) => Math.max(0, Math.min(prev, maxCoord)));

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

  const commandList = useMemo(() => {
    if (!commandsMap) return [];
    return Object.values(commandsMap);
  }, [commandsMap]);

  const filteredCommands = useMemo(
    () => filterCommandsByCategory(commandList, category),
    [category, commandList],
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
      const raw = islandsNames.find((item) => item.id === id)?.name;
      return raw
        ? locale.format.islandName(raw)
        : locale.ui.loginPage.uninhabited;
    },
    [islandsNames, locale],
  );

  const commitEditResult = useCallback((result: CommandEditResult) => {
    setIslandData((prev) =>
      prev ? { ...prev, commands: result.commands } : prev,
    );
    setSlotNumber(result.nextIndex + 1);
    setCommandsDirty(true);
    setSubmitFeedback(null);
  }, []);

  const executeAutoCommand = useCallback(
    (autoKind: number, baseSlotIndex: number) => {
      if (!islandData || !commandsMap || !settings) return;
      if (
        autoKind === commandsMap.autoPrepare.id ||
        autoKind === commandsMap.autoPrepare2.id
      ) {
        const targetKind =
          autoKind === commandsMap.autoPrepare.id
            ? commandsMap.prepare.id
            : commandsMap.prepare2.id;
        commitEditResult(
          applyAutoWasteCommand(
            islandData.commands,
            baseSlotIndex,
            islandData.lands,
            settings.islandSize,
            targetKind,
          ),
        );
        return;
      }
      if (autoKind === commandsMap.autoDelete.id) {
        commitEditResult(
          applyAutoDeleteCommand(
            islandData.commands,
            baseSlotIndex,
            commandsMap.donothing.id,
          ),
        );
      }
    },
    [commandsMap, commitEditResult, islandData, settings],
  );

  const applyCommandEdit = useCallback(
    (
      mode: "insert" | "overwrite",
      overrideKind?: number,
      overrideX?: number,
      overrideY?: number,
    ) => {
      if (!islandData || !commandsMap || !settings) return;
      const activeKind = overrideKind ?? kind;
      const insertIdx = slotNumber - 1;

      if (
        activeKind === commandsMap.autoPrepare.id ||
        activeKind === commandsMap.autoPrepare2.id ||
        activeKind === commandsMap.autoDelete.id
      ) {
        executeAutoCommand(activeKind, insertIdx);
        setPopupAnchor(null);
        return;
      }

      const nextCmd: CommandItem = {
        kind: activeKind,
        x: overrideX ?? x,
        y: overrideY ?? y,
        target,
        arg,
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
      if (e.altKey || e.ctrlKey || e.metaKey) return;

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
        handleDeleteAt(slotNumber - 1);
        return;
      }

      if (e.key === "." || e.code === "NumpadDecimal") {
        e.preventDefault();
        applyCommandEdit("insert", kind);
        return;
      }

      if (e.key === "Delete") {
        e.preventDefault();
        handleDeleteAt(slotNumber - 1);
        return;
      }

      if (e.key === "Backspace") {
        e.preventDefault();
        if (slotNumber > 1) {
          handleDeleteAt(slotNumber - 2);
        }
        return;
      }

      if (e.key === "Insert") {
        e.preventDefault();
        applyCommandEdit("insert", activeCommandsMap.donothing.id);
        return;
      }

      const upper = e.key.toUpperCase();
      const mappedId = SHORTCUT_KEY_TO_COMMAND_ID[upper];
      if (mappedId !== undefined) {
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
    kind,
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
      const labels = commentLabelsInput
        .split(",")
        .map((s) => s.trim())
        .filter((s) => s.length > 0)
        .slice(0, 5);
      const res = await fetch(`/api/island/${islandData.id}/settings`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          password,
          orderFlags,
          ownerName: ownerNameInput,
          commentLabels: labels,
        }),
      });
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
          commands: islandData.commands,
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
      const res = await apiClient.api.island[":id"].comment.$post({
        param: { id: String(islandData.id) },
        json: {
          password,
          comment: commentInput,
        },
      });
      const body = (await res.json()) as {
        ok?: boolean;
        comment?: string;
        errCode?: string;
        err?: string;
      };
      if (res.ok) {
        setIslandData({ ...islandData, comment: body.comment ?? commentInput });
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
              {islandsNames.map((item) => (
                <option key={item.id} value={String(item.id)}>
                  {locale.format.islandName(item.name)}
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

  const formattedIslandName = locale.format.islandName(islandData.name);
  const canSelectPrevTarget =
    prevTargetId !== null &&
    prevTargetId !== target &&
    islandsNames.some((item) => item.id === prevTargetId);

  return (
    <div className="login">
      <div className="header">
        {renderLogParts(locale.ui.loginPage.planTitle(formattedIslandName))}
      </div>
      <div className="mb-2 flex justify-center">
        <IslandHeader island={islandData} settings={settings} />
      </div>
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
            <div className="flex items-center justify-center gap-2">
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
                <option value="attack">
                  {locale.ui.loginPage.categoryAttack}
                </option>
                <option value="manage">
                  {locale.ui.loginPage.categoryManage}
                </option>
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
            <div>{locale.ui.loginPage.pointField}</div>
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
            <select
              name="target"
              value={target}
              onChange={(e) => selectTargetIsland(Number(e.target.value))}
            >
              {islandsNames.map((item) => (
                <option key={item.id} value={item.id}>
                  {locale.format.islandName(item.name)}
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
                <div className="mt-2 p-1.5 text-left text-xs font-normal border border-[var(--border-color)] bg-[var(--panel-bg)]">
                  <div className="font-bold">
                    {locale.ui.loginPage.commandHelpHeading}:{" "}
                    {getCommandLabel(selDef.id, selDef.name)}
                  </div>
                  <div>
                    ID #{selDef.id} / Cost: {costLabel}
                  </div>
                </div>
              );
            })()}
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
            selectedPoint={{ x, y }}
            commands={islandData.commands}
            commandsMap={commandsMap}
            showBottomNavi={false}
            onHoverCell={(info) => {
              if (info) {
                setHoveredStatus(info);
              }
            }}
            onSelectPoint={(nx, ny, anchor) => {
              setX(nx);
              setY(ny);
              if (!hidePopup && anchor) {
                setPopupAnchor(anchor);
              }
            }}
          />
        </div>

        <CommandListPanel
          commands={islandData.commands}
          commandsMap={commandsMap}
          slotNumber={slotNumber}
          commandsDirty={commandsDirty}
          getIslandDisplayName={getIslandDisplayName}
          onSelectSlot={setSlotNumber}
          onOpenQuantityPopup={(idx, anchor) => {
            setPopupAnchor(null);
            setQtyPopup({ index: idx, ...anchor });
          }}
          onMoveCommand={handleMoveTo}
          onDeleteCommandAt={handleDeleteAt}
          onExecuteAutoCommand={(autoKind) =>
            executeAutoCommand(autoKind, slotNumber - 1)
          }
        />
      </div>

      {popupAnchor && (
        <CommandPopupMenu
          anchor={popupAnchor}
          point={{ x, y }}
          mode="owner"
          commandsMap={commandsMap}
          onSelectCommand={(cmdId) => applyCommandEdit("insert", cmdId)}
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
      )}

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
          ownTurn={turn}
          settings={settings}
          commandsMap={commandsMap}
          onPickPoint={(nx, ny) => {
            setX(nx);
            setY(ny);
          }}
          onQuickInsertAttack={(cmdId, nx, ny) => {
            const usedSlot = slotNumber;
            applyCommandEdit("insert", cmdId, nx, ny);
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

      <hr />
      <div className="center">
        <div className="big">{locale.ui.loginPage.commentHeading}</div>
        {commentMsg && <p>{commentMsg}</p>}
        <form onSubmit={handleUpdateComment}>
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
        </form>
      </div>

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
            <label>
              {locale.ui.loginPage.commentLabelsLabel}:{" "}
              <input
                type="text"
                size={30}
                value={commentLabelsInput}
                onChange={(e) => setCommentLabelsInput(e.target.value)}
              />
            </label>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-1">
            {locale.ui.loginPage.orderFlagLabels.map((label, bitIdx) => {
              const bit = 1 << bitIdx;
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
      </div>

      <div id="sec-bbs">
        <LocalBbs
          islandId={islandData.id}
          islandName={islandData.name}
          bbs={islandData.bbs}
          settings={settings}
          mode="owner"
          ownerPassword={password}
          onUpdateBbs={(nextBbs) =>
            setIslandData((prev) => (prev ? { ...prev, bbs: nextBbs } : prev))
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
