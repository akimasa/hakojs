import {
  type FormEvent,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";
import { Link, useLocation } from "react-router";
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

  function formatCommandOption(cost: number, name: string): string {
    if (!settings) return name;
    if (cost === 0) return `${name} (無料)`;
    if (cost < 0) return `${name} (${-cost}${settings.unitFood})`;
    return `${name} (${cost}${settings.unitMoney})`;
  }

  function getIslandName(id: number): string {
    return islandsNames.find((item) => item.id === id)?.name ?? String(id);
  }

  function getCommandName(cmdId: number): string {
    return (
      commandList.find((item) => item.id === cmdId)?.name ?? `コマンド#${cmdId}`
    );
  }

  function describeCommand(c: CommandItem): string {
    if (!commandsMap || !settings) return getCommandName(c.kind);
    const name = getCommandName(c.kind);
    let base = "";

    if (MISSILE_KINDS.has(c.kind)) {
      base = `${getIslandName(c.target)}島 (${c.x}, ${c.y}) へ ${name}`;
    } else if (
      c.kind === commandsMap.donothing.id ||
      c.kind === commandsMap.propaganda.id ||
      c.kind === commandsMap.sell.id
    ) {
      base = name;
    } else if (
      c.kind === commandsMap.money.id ||
      c.kind === commandsMap.food.id
    ) {
      base = `${getIslandName(c.target)}島へ ${name}`;
    } else {
      base = `(${c.x}, ${c.y}) で ${name}`;
    }

    if (MISSILE_KINDS.has(c.kind)) {
      return `${base} (${c.arg > 0 ? `${c.arg}発` : "無制限"})`;
    }
    if (c.arg > 0) {
      if (c.kind === commandsMap.sell.id || c.kind === commandsMap.food.id) {
        return `${base} (${c.arg}${settings.unitFood})`;
      }
      if (c.kind === commandsMap.money.id) {
        return `${base} (${c.arg}${settings.unitMoney})`;
      }
      return `${base} (${c.arg}回)`;
    }
    return base;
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

  async function handleSubmitPlan(e: FormEvent) {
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
        setSubmitMessage("計画をサーバーへ送信しました。");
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
    return (
      <div className="py-12 text-center text-slate-400">
        開発画面を読み込み中...
      </div>
    );
  }

  if (authError || !islandData || !settings || !commandsMap) {
    return (
      <div className="max-w-md mx-auto rounded-2xl border border-slate-800 bg-slate-900/70 p-6 space-y-4">
        <h1 className="text-xl font-bold text-white">自分の島へログイン</h1>
        {authError && (
          <div className="rounded-xl border border-rose-500/40 bg-rose-950/50 px-3.5 py-2.5 text-sm text-rose-200">
            {authError}
          </div>
        )}
        <form onSubmit={handleRetryLogin} className="space-y-3">
          <div>
            <label
              htmlFor="retry-id"
              className="block text-xs text-slate-400 mb-1"
            >
              島
            </label>
            <select
              id="retry-id"
              value={islandId}
              onChange={(e) => setIslandId(e.target.value)}
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
            >
              <option value="">選択してください</option>
              {islandsNames.map((item) => (
                <option key={item.id} value={String(item.id)}>
                  {item.name}島
                </option>
              ))}
            </select>
          </div>
          <div>
            <label
              htmlFor="retry-pw"
              className="block text-xs text-slate-400 mb-1"
            >
              パスワード
            </label>
            <input
              id="retry-pw"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
            />
          </div>
          <button
            type="submit"
            className="w-full rounded-xl bg-emerald-600 hover:bg-emerald-500 px-4 py-2.5 text-sm font-semibold text-white cursor-pointer"
          >
            ログイン
          </button>
        </form>
        <Link
          to="/"
          className="block text-center text-xs text-sky-400 hover:underline"
        >
          ← トップへ戻る
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-xs text-slate-400">ターン {turn} — 開発計画</p>
          <h1 className="text-2xl font-bold text-white">
            <span className="text-emerald-400">{islandData.name}島</span>{" "}
            開発計画
          </h1>
        </div>
        <Link
          to="/"
          className="rounded-xl border border-slate-700 bg-slate-900 hover:bg-slate-800 px-3.5 py-2 text-sm text-slate-200 transition"
        >
          ← トップへ戻る
        </Link>
      </div>

      <IslandHeader island={islandData} settings={settings} />

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* コマンド編集パネル */}
        <form
          onSubmit={handleSubmitPlan}
          className="xl:col-span-3 rounded-2xl border border-slate-800 bg-slate-900/70 p-4 space-y-4"
        >
          <button
            type="submit"
            disabled={submitting}
            className={`w-full rounded-xl px-4 py-2.5 text-sm font-bold text-white transition cursor-pointer disabled:opacity-50 ${
              commandsDirty
                ? "bg-amber-600 hover:bg-amber-500"
                : "bg-emerald-600 hover:bg-emerald-500"
            }`}
          >
            {submitting ? "送信中..." : "計画を送信"}
          </button>

          {submitMessage && (
            <div className="rounded-lg bg-slate-950 border border-slate-800 px-3 py-2 text-xs text-emerald-300">
              {submitMessage}
            </div>
          )}

          <div>
            <label
              htmlFor="cmd-password"
              className="block text-xs font-medium text-slate-400 mb-1"
            >
              パスワード
            </label>
            <input
              id="cmd-password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm text-slate-100"
            />
          </div>

          <div>
            <label
              htmlFor="cmd-slot"
              className="block text-xs font-medium text-slate-400 mb-1"
            >
              計画番号
            </label>
            <select
              id="cmd-slot"
              value={slotNumber}
              onChange={(e) => setSlotNumber(Number(e.target.value))}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm text-slate-100"
            >
              {Array.from({ length: settings.commandMax }, (_, i) => i + 1).map(
                (n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ),
              )}
            </select>
          </div>

          <div>
            <label
              htmlFor="cmd-kind"
              className="block text-xs font-medium text-slate-400 mb-1"
            >
              開発計画
            </label>
            <select
              id="cmd-kind"
              value={kind}
              onChange={(e) => setKind(Number(e.target.value))}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm text-slate-100"
            >
              {commandList.map((item) => (
                <option key={item.id} value={item.id}>
                  {formatCommandOption(item.cost, item.name)}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={handleAddCommand}
              className="rounded-lg bg-sky-600/80 hover:bg-sky-500 py-1.5 text-xs font-semibold text-white cursor-pointer"
            >
              追加
            </button>
            <button
              type="button"
              onClick={handleOverwriteCommand}
              className="rounded-lg bg-indigo-600/80 hover:bg-indigo-500 py-1.5 text-xs font-semibold text-white cursor-pointer"
            >
              上書き
            </button>
            <button
              type="button"
              onClick={handleDeleteCommand}
              className="rounded-lg bg-rose-600/80 hover:bg-rose-500 py-1.5 text-xs font-semibold text-white cursor-pointer"
            >
              削除
            </button>
          </div>

          <div>
            <div className="block text-xs font-medium text-slate-400 mb-1">
              座標 (マップクリック可)
            </div>
            <div className="grid grid-cols-2 gap-2">
              <select
                aria-label="X座標"
                value={x}
                onChange={(e) => setX(Number(e.target.value))}
                className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm text-slate-100"
              >
                {Array.from({ length: settings.islandSize }, (_, n) => (
                  <option key={n} value={n}>
                    X: {n}
                  </option>
                ))}
              </select>
              <select
                aria-label="Y座標"
                value={y}
                onChange={(e) => setY(Number(e.target.value))}
                className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm text-slate-100"
              >
                {Array.from({ length: settings.islandSize }, (_, n) => (
                  <option key={n} value={n}>
                    Y: {n}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label
              htmlFor="cmd-arg"
              className="block text-xs font-medium text-slate-400 mb-1"
            >
              数量
            </label>
            <select
              id="cmd-arg"
              value={arg}
              onChange={(e) => setArg(Number(e.target.value))}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm text-slate-100"
            >
              {Array.from({ length: 100 }, (_, n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="cmd-target"
              className="block text-xs font-medium text-slate-400 mb-1"
            >
              目標の島
            </label>
            <select
              id="cmd-target"
              value={target}
              onChange={(e) => setTarget(Number(e.target.value))}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm text-slate-100"
            >
              {islandsNames.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}島
                </option>
              ))}
            </select>
          </div>
        </form>

        {/* マップ */}
        <div className="xl:col-span-5">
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

        {/* コマンド一覧 */}
        <div className="xl:col-span-4 rounded-2xl border border-slate-800 bg-slate-900/70 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-white">計画一覧</h2>
            <span
              className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                commandsDirty
                  ? "bg-rose-500/20 text-rose-300 border border-rose-500/40"
                  : "bg-emerald-500/20 text-emerald-300 border border-emerald-500/40"
              }`}
            >
              {commandsDirty ? "未送信" : "送信済み"}
            </span>
          </div>

          <div className="space-y-1 max-h-[520px] overflow-y-auto pr-1">
            {islandData.commands.map((cmd, idx) => {
              const isActive = slotNumber === idx + 1;
              return (
                <button
                  key={`slot-${idx + 1}`}
                  type="button"
                  onClick={() => setSlotNumber(idx + 1)}
                  className={`w-full text-left px-3 py-1.5 rounded-lg text-xs transition cursor-pointer flex items-center gap-2 ${
                    isActive
                      ? "bg-amber-500/20 border border-amber-400/50 text-amber-100 font-semibold"
                      : "bg-slate-950/60 border border-slate-800/70 text-slate-300 hover:bg-slate-800/70"
                  }`}
                >
                  <span className="font-mono text-slate-500 w-5 shrink-0">
                    {idx + 1}.
                  </span>
                  <span className="truncate">{describeCommand(cmd)}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
