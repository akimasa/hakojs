import {
  type FormEvent,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";
import { useLocation } from "react-router";
import { lands as Lands } from "../../core/lands";
import { IslandHeader } from "../components/IslandHeader";
import { IslandMap } from "../components/IslandMap";
import { LocalBbs } from "../components/LocalBbs";
import { LogList, renderLogParts } from "../components/LogList";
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

const MISSILE_KINDS = new Set([31, 32, 33, 34]);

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
  const [kind, setKind] = useState(1);
  const [x, setX] = useState(0);
  const [y, setY] = useState(0);
  const [arg, setArg] = useState(0);
  const [target, setTarget] = useState<number>(
    () => Number.parseInt(initialId, 10) || 1,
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
        setTurn(payload.turn);
        setOwnerLogs(payload.logs);
        setTarget(payload.island.id);
        setCommandsDirty(false);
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

  const commandList = useMemo(() => {
    if (!commandsMap) return [];
    return Object.values(commandsMap);
  }, [commandsMap]);

  function resolveFeedback(fb: ApiFeedback | null): string | null {
    if (!fb) return null;
    const fallback = fb.fallbackKey ? locale.ui.loginPage[fb.fallbackKey] : "";
    return resolveApiError(fb, fallback);
  }

  function getCommandLabel(cmdId: number, fallbackName?: string): string {
    return (
      locale.commands[cmdId] ??
      fallbackName ??
      locale.ui.loginPage.unknownCommand(cmdId)
    );
  }

  function getIslandDisplayName(id: number): string {
    const raw = islandsNames.find((item) => item.id === id)?.name;
    return raw
      ? locale.format.islandName(raw)
      : locale.ui.loginPage.uninhabited;
  }

  function getCommandDef(cmdId: number) {
    return commandList.find((item) => item.id === cmdId);
  }

  function applyCommandEdit(mode: "insert" | "overwrite") {
    if (!islandData || !commandsMap || !settings) return;
    const cmds = islandData.commands;
    const insertIdx = slotNumber - 1;

    if (
      kind === commandsMap.autoPrepare.id ||
      kind === commandsMap.autoPrepare2.id
    ) {
      // フル整地、フル地ならし
      const targetKind =
        kind === commandsMap.autoPrepare.id
          ? commandsMap.prepare.id
          : commandsMap.prepare2.id;
      const wastePoints: Array<{ x: number; y: number }> = [];
      for (let px = 0; px < settings.islandSize; px++) {
        for (let py = 0; py < settings.islandSize; py++) {
          if (islandData.lands[px]?.[py]?.kind === Lands.Waste) {
            wastePoints.push({ x: px, y: py });
          }
        }
      }
      for (let i = wastePoints.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        const tmp = wastePoints[i];
        wastePoints[i] = wastePoints[j];
        wastePoints[j] = tmp;
      }

      const generated: CommandItem[] = wastePoints.map((pt) => ({
        kind: targetKind,
        target: 0,
        x: pt.x,
        y: pt.y,
        arg: 0,
      }));
      const head = cmds.slice(0, insertIdx);
      const tail = cmds.slice(insertIdx);
      const updated = [...head, ...generated, ...tail].slice(0, cmds.length);
      setIslandData({ ...islandData, commands: updated });
      setCommandsDirty(true);
      setSubmitFeedback(null);
      return;
    }

    if (kind === commandsMap.autoDelete.id) {
      // 全消し
      const head = cmds.slice(0, insertIdx);
      const clearedCount = cmds.length - insertIdx;
      const fillers: CommandItem[] = Array.from(
        { length: clearedCount },
        () => ({
          kind: commandsMap.donothing.id,
          x: 0,
          y: 0,
          target: 0,
          arg: 0,
        }),
      );
      setIslandData({ ...islandData, commands: [...head, ...fillers] });
      setCommandsDirty(true);
      setSubmitFeedback(null);
      return;
    }

    // 挿入・上書き（コマンドを登録）
    const nextCmd: CommandItem = { kind, x, y, target, arg };
    if (mode === "insert") {
      const head = cmds.slice(0, insertIdx);
      const tail = cmds.slice(insertIdx, cmds.length - 1);
      setIslandData({ ...islandData, commands: [...head, nextCmd, ...tail] });
      setSlotNumber((prev) => Math.min(prev + 1, cmds.length));
    } else {
      const updated = cmds.map((cmd, idx) =>
        idx === insertIdx ? nextCmd : cmd,
      );
      setIslandData({ ...islandData, commands: updated });
    }
    setCommandsDirty(true);
    setSubmitFeedback(null);
  }

  function handleAddCommand() {
    applyCommandEdit("insert");
  }

  function handleOverwriteCommand() {
    applyCommandEdit("overwrite");
  }

  // コマンドを前にずらし、最後に資金繰り
  function handleDeleteCommand() {
    if (!islandData || !commandsMap) return;
    const cmds = islandData.commands;
    const head = cmds.slice(0, slotNumber - 1);
    const tail = cmds.slice(slotNumber);
    const filler: CommandItem = {
      kind: commandsMap.donothing.id,
      x: 0,
      y: 0,
      target: 0,
      arg: 0,
    };
    setIslandData({ ...islandData, commands: [...head, ...tail, filler] });
    setCommandsDirty(true);
    setSubmitFeedback(null);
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
            <input
              type="submit"
              value={
                submitting
                  ? locale.ui.loginPage.submittingPlan
                  : locale.ui.loginPage.submitPlan
              }
              disabled={submitting}
            />
            {submitMessage && <p className="err">{submitMessage}</p>}
            <hr />
            <div>{locale.ui.loginPage.passwordField}</div>
            <input
              type="password"
              name="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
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
            <div>{locale.ui.loginPage.commandField}</div>
            <select
              name="command"
              value={kind}
              onChange={(e) => setKind(Number(e.target.value))}
            >
              {commandList.map((item) => (
                <option key={item.id} value={item.id}>
                  {locale.format.commandWithCost(
                    getCommandLabel(item.id, item.name),
                    item.cost,
                  )}
                </option>
              ))}
            </select>
            <div>{locale.ui.loginPage.commandInputField}</div>
            <div className="space-x-2">
              <button
                type="button"
                className="classic-btn"
                onClick={handleAddCommand}
              >
                {locale.ui.loginPage.addButton}
              </button>
              <button
                type="button"
                className="classic-btn"
                onClick={handleOverwriteCommand}
              >
                {locale.ui.loginPage.overwriteButton}
              </button>
              <button
                type="button"
                className="classic-btn"
                onClick={handleDeleteCommand}
              >
                {locale.ui.loginPage.deleteButton}
              </button>
            </div>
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
            <div>{locale.ui.loginPage.amountField}</div>
            <select
              name="amount"
              value={arg}
              onChange={(e) => setArg(Number(e.target.value))}
            >
              {Array.from({ length: 100 }, (_, n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
            <div>{locale.ui.loginPage.targetField}</div>
            <select
              name="target"
              value={target}
              onChange={(e) => setTarget(Number(e.target.value))}
            >
              {islandsNames.map((item) => (
                <option key={item.id} value={item.id}>
                  {locale.format.islandName(item.name)}
                </option>
              ))}
            </select>
          </form>
        </div>

        <div>
          <IslandMap
            lands={islandData.lands}
            settings={settings}
            turn={turn}
            selectedPoint={{ x, y }}
            commands={islandData.commands}
            commandsMap={commandsMap}
            onSelectPoint={(nx, ny) => {
              setX(nx);
              setY(ny);
            }}
          />
        </div>

        <div className={`commands ${commandsDirty ? "dirty" : ""}`}>
          {commandsDirty ? (
            <div className="notsent">{locale.ui.loginPage.unsentBanner}</div>
          ) : (
            <div className="sent">{locale.ui.loginPage.sentBanner}</div>
          )}

          {islandData.commands.map((c, idx) => {
            const isSelected = slotNumber === idx + 1;
            const isMissile = MISSILE_KINDS.has(c.kind);
            const cmdDef = getCommandDef(c.kind);
            const cmdName = getCommandLabel(c.kind, cmdDef?.name);
            const rawCost = cmdDef?.cost ?? 0;
            const totalAmount = (c.arg === 0 ? 1 : c.arg) * Math.abs(rawCost);

            return (
              <div key={`slot-${idx + 1}`}>
                <button
                  type="button"
                  onClick={() => setSlotNumber(idx + 1)}
                  className={`command w-full text-left border-0 bg-transparent ${
                    isSelected ? "selected" : ""
                  }`}
                >
                  {idx + 1}.{" "}
                  {isMissile
                    ? renderLogParts(
                        locale.ui.loginPage.formatSlotMissile(
                          getIslandDisplayName(c.target),
                          c.x,
                          c.y,
                          cmdName,
                        ),
                      )
                    : c.kind === commandsMap.sendmonster.id ||
                        c.kind === commandsMap.money.id ||
                        c.kind === commandsMap.food.id
                      ? renderLogParts(
                          locale.ui.loginPage.formatSlotTarget(
                            getIslandDisplayName(c.target),
                            cmdName,
                          ),
                        )
                      : c.kind === commandsMap.donothing.id ||
                          c.kind === commandsMap.giveup.id ||
                          c.kind === commandsMap.propaganda.id ||
                          c.kind === commandsMap.sell.id
                        ? cmdName
                        : renderLogParts(
                            locale.ui.loginPage.formatSlotPoint(
                              c.x,
                              c.y,
                              cmdName,
                            ),
                          )}
                  {isMissile ? (
                    <> ({locale.format.missileArg(c.arg)})</>
                  ) : c.kind === commandsMap.sell.id ||
                    c.kind === commandsMap.food.id ? (
                    <> ({locale.format.food(totalAmount)})</>
                  ) : c.kind === commandsMap.money.id ? (
                    <> ({locale.format.money(totalAmount)})</>
                  ) : c.kind === commandsMap.destroy.id && c.arg > 0 ? (
                    <> ({locale.format.budget(c.arg * rawCost)})</>
                  ) : (c.kind === commandsMap.farm.id ||
                      c.kind === commandsMap.factory.id ||
                      c.kind === commandsMap.mountain.id) &&
                    c.arg > 0 ? (
                    <> ({locale.format.repeatCount(c.arg)})</>
                  ) : null}
                </button>
              </div>
            );
          })}

          {commandsDirty ? (
            <div className="notsent">{locale.ui.loginPage.unsentBanner}</div>
          ) : (
            <div className="sent">{locale.ui.loginPage.sentBanner}</div>
          )}
        </div>
      </div>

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

      <hr />
      <div className="big">
        {renderLogParts(
          locale.ui.loginPage.recentLogsTitle(formattedIslandName),
        )}
      </div>
      <LogList logs={ownerLogs} />
    </div>
  );
}
