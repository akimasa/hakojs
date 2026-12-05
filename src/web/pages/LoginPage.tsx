import {
  type FormEvent,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";
import { useLocation } from "react-router";
import { IslandHeader } from "../components/IslandHeader";
import { IslandMap } from "../components/IslandMap";
import {
  apiClient,
  type CommandDefMap,
  type CommandItem,
  ensureSettings,
  type IslandNameItem,
  type OwnerLoginResponse,
  type SummarySettings,
} from "../lib/api";

interface LoginLocationState {
  id?: string | number;
  password?: string;
}

const MISSILE_KINDS = new Set([31, 32, 33, 34, 35]);

export function LoginPage() {
  const location = useLocation();
  const state = (location.state as LoginLocationState | null) ?? null;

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
  const [commandsMap, setCommandsMap] = useState<CommandDefMap | null>(null);
  const [islandsNames, setIslandsNames] = useState<IslandNameItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);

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
  const [submitMessage, setSubmitMessage] = useState<string | null>(null);

  const loadOwnerSession = useCallback(
    async (idToLoad: string, pwToUse: string) => {
      if (!idToLoad) {
        setLoading(false);
        setAuthError("開発する島を選択してログインしてください。");
        return;
      }
      setLoading(true);
      setAuthError(null);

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
          const errBody = (await loginRes.json()) as { err?: string };
          setIslandData(null);
          setAuthError(errBody.err ?? "パスワードが正しくありません。");
          return;
        }

        const payload = await loginRes.json();
        localStorage.setItem("islandid", idToLoad);
        localStorage.setItem("password", pwToUse);
        setIslandData(payload.island);
        setTurn(payload.turn);
        setTarget(payload.island.id);
        setCommandsDirty(false);
      } catch {
        setAuthError("ログイン処理に失敗しました。");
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

  function commandStr(cost: number, name: string): string {
    if (!settings) return name;
    if (cost === 0) return `${name}(無料)`;
    if (cost < 0) return `${name}(${-cost}${settings.unitFood})`;
    return `${name}(${cost}${settings.unitMoney})`;
  }

  function getIslandNameFromId(id: number): string {
    return islandsNames.find((item) => item.id === id)?.name ?? String(id);
  }

  function getCommandName(cmdId: number): string {
    return (
      commandList.find((item) => item.id === cmdId)?.name ?? `コマンド#${cmdId}`
    );
  }

  function handleAddCommand() {
    if (!islandData) return;
    const cmds = islandData.commands;
    const head = cmds.slice(0, slotNumber - 1);
    const tail = cmds.slice(slotNumber - 1, cmds.length - 1);
    const nextCmd: CommandItem = { kind, x, y, target, arg };
    const updated = [...head, nextCmd, ...tail];
    setIslandData({ ...islandData, commands: updated });
    setCommandsDirty(true);
    setSubmitMessage(null);
    setSlotNumber((prev) => Math.min(prev + 1, cmds.length));
  }

  function handleOverwriteCommand() {
    if (!islandData) return;
    const updated = islandData.commands.map((cmd, idx) =>
      idx === slotNumber - 1 ? { kind, x, y, target, arg } : cmd,
    );
    setIslandData({ ...islandData, commands: updated });
    setCommandsDirty(true);
    setSubmitMessage(null);
  }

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
    setSubmitMessage(null);
  }

  async function handleSubmitCommand(e: FormEvent) {
    e.preventDefault();
    if (!islandData) return;
    setSubmitting(true);
    setSubmitMessage(null);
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
        setSubmitMessage(null);
      } else {
        const err = (await res.json()) as { err?: string };
        setSubmitMessage(err.err ?? "送信に失敗しました。");
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRetryLogin(e: FormEvent) {
    e.preventDefault();
    await loadOwnerSession(islandId, password);
  }

  if (loading) {
    return <div>読み込み中...</div>;
  }

  if (authError || !islandData || !settings || !commandsMap) {
    return (
      <div className="login">
        <div className="header">自分の島へ</div>
        {authError && <p className="err center">{authError}</p>}
        <form onSubmit={handleRetryLogin} className="center">
          <div>
            島：
            <select
              value={islandId}
              onChange={(e) => setIslandId(e.target.value)}
            >
              <option value="">選択してください</option>
              {islandsNames.map((item) => (
                <option key={item.id} value={String(item.id)}>
                  {item.name}島
                </option>
              ))}
            </select>
          </div>
          <div className="mt-2">
            パスワード：
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>
          <div className="mt-2">
            <input type="submit" value="開発しに行く" />
          </div>
        </form>
      </div>
    );
  }

  return (
    <div className="login">
      <div className="header">
        <span className="name">{islandData.name}島</span>開発計画
      </div>
      <div className="mb-2 flex justify-center">
        <IslandHeader island={islandData} settings={settings} />
      </div>
      <div className="main">
        <div className="input">
          <form onSubmit={handleSubmitCommand}>
            <input
              type="submit"
              value={submitting ? "送信中..." : "計画送信"}
              disabled={submitting}
            />
            {submitMessage && <p className="err">{submitMessage}</p>}
            <hr />
            <div>パスワード</div>
            <input
              type="password"
              name="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            <div>計画番号</div>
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
            <div>開発計画</div>
            <select
              name="command"
              value={kind}
              onChange={(e) => setKind(Number(e.target.value))}
            >
              {commandList.map((item) => (
                <option key={item.id} value={item.id}>
                  {commandStr(item.cost, item.name)}
                </option>
              ))}
            </select>
            <div>コマンド入力</div>
            <div className="space-x-2">
              <button
                type="button"
                className="classic-btn"
                onClick={handleAddCommand}
              >
                追加
              </button>
              <button
                type="button"
                className="classic-btn"
                onClick={handleOverwriteCommand}
              >
                上書き
              </button>
              <button
                type="button"
                className="classic-btn"
                onClick={handleDeleteCommand}
              >
                削除
              </button>
            </div>
            <div>座標</div>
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
            <div>数量</div>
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
            <div>目標の島</div>
            <select
              name="target"
              value={target}
              onChange={(e) => setTarget(Number(e.target.value))}
            >
              {islandsNames.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}島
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
            onSelectPoint={(nx, ny) => {
              setX(nx);
              setY(ny);
            }}
          />
        </div>

        <div className={`commands ${commandsDirty ? "dirty" : ""}`}>
          {commandsDirty ? (
            <div className="notsent">－－－－－未送信－－－－－</div>
          ) : (
            <div className="sent">－－－－ 送信済み －－－－</div>
          )}

          {islandData.commands.map((c, idx) => {
            const isSelected = slotNumber === idx + 1;
            const isMissile = MISSILE_KINDS.has(c.kind);
            const cmdName = getCommandName(c.kind);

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
                  {isMissile ? (
                    <>
                      {getIslandNameFromId(c.target)}島
                      <span>
                        ({c.x}, {c.y})
                      </span>
                      へ{cmdName}
                    </>
                  ) : c.kind === commandsMap.donothing.id ||
                    c.kind === commandsMap.propaganda.id ||
                    c.kind === commandsMap.sell.id ? (
                    cmdName
                  ) : c.kind === commandsMap.money.id ||
                    c.kind === commandsMap.food.id ? (
                    <>
                      {getIslandNameFromId(c.target)}島へ{cmdName}
                    </>
                  ) : (
                    <>
                      <span>
                        ({c.x}, {c.y})
                      </span>
                      で{cmdName}
                    </>
                  )}
                  {isMissile ? (
                    <> ({c.arg > 0 ? `${c.arg}発` : "無制限"})</>
                  ) : c.arg > 0 ? (
                    c.kind === commandsMap.sell.id ||
                    c.kind === commandsMap.food.id ? (
                      <>
                        ({c.arg}
                        {settings.unitFood})
                      </>
                    ) : c.kind === commandsMap.money.id ? (
                      <>
                        ({c.arg}
                        {settings.unitMoney})
                      </>
                    ) : (
                      <>({c.arg}回)</>
                    )
                  ) : null}
                </button>
              </div>
            );
          })}

          {commandsDirty ? (
            <div className="notsent">－－－－－未送信－－－－－</div>
          ) : (
            <div className="sent">－－－－ 送信済み －－－－</div>
          )}
        </div>
      </div>
    </div>
  );
}
