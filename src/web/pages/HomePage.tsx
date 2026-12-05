import {
  type FormEvent,
  Fragment,
  type ReactNode,
  useCallback,
  useEffect,
  useState,
} from "react";
import { Link, useNavigate } from "react-router";
import {
  apiClient,
  formatIslandScale,
  type LogEntryDto,
  type SummaryResponse,
  saveCachedSettings,
} from "../lib/api";

function formatRemainingTime(nextTimeMs: number): string {
  let remaining = Math.max(0, nextTimeMs - Date.now());
  remaining = Math.floor(remaining / 1000);
  const days = Math.floor(remaining / 86400);
  remaining -= days * 86400;
  const hours = Math.floor(remaining / 3600);
  remaining -= hours * 3600;
  const minutes = Math.floor(remaining / 60);
  const seconds = remaining - minutes * 60;
  return `残り ${days}日${hours}時間${minutes}分${seconds}秒`;
}

function renderLogHtml(html: string): ReactNode {
  const tokenRegex = /(<span class="([^"]*)">|<\/span>|<b>|<\/b>|<B>|<\/B>)/g;
  const nodes: ReactNode[] = [];
  let lastIndex = 0;
  let currentClass: string | null = null;
  let isBold = false;
  let keyCounter = 0;

  for (const match of html.matchAll(tokenRegex)) {
    const idx = match.index ?? 0;
    if (idx > lastIndex) {
      const text = html.slice(lastIndex, idx);
      nodes.push(
        <span
          key={`t-${keyCounter++}`}
          className={[currentClass, isBold ? "font-bold text-slate-100" : ""]
            .filter(Boolean)
            .join(" ")}
        >
          {text}
        </span>,
      );
    }

    const token = match[1];
    if (token.startsWith("<span")) {
      currentClass = match[2] ?? null;
    } else if (token === "</span>") {
      currentClass = null;
    } else if (token === "<b>" || token === "<B>") {
      isBold = true;
    } else if (token === "</b>" || token === "</B>") {
      isBold = false;
    }

    lastIndex = idx + token.length;
  }

  if (lastIndex < html.length) {
    nodes.push(
      <Fragment key={`t-${keyCounter++}`}>{html.slice(lastIndex)}</Fragment>,
    );
  }

  return nodes;
}

export function HomePage() {
  const navigate = useNavigate();
  const [summary, setSummary] = useState<SummaryResponse | null>(null);
  const [logs, setLogs] = useState<LogEntryDto[]>([]);
  const [remainingText, setRemainingText] = useState("");
  const [selectedIslandId, setSelectedIslandId] = useState<string>(
    () => localStorage.getItem("islandid") ?? "",
  );
  const [loginPassword, setLoginPassword] = useState<string>(
    () => localStorage.getItem("password") ?? "",
  );
  const [newName, setNewName] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [newPassword2, setNewPassword2] = useState("");
  const [submittingNew, setSubmittingNew] = useState(false);
  const [advancingTurn, setAdvancingTurn] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const fetchData = useCallback(async () => {
    try {
      const [islandsRes, logsRes] = await Promise.all([
        apiClient.api.islands.$get(),
        apiClient.api.logs.$get(),
      ]);
      const islandsData = await islandsRes.json();
      const logsData = await logsRes.json();

      setSummary(islandsData);
      setLogs(logsData);
      saveCachedSettings(islandsData.settings);

      setSelectedIslandId((prev) => {
        if (
          prev &&
          islandsData.islands.some((item) => String(item.id) === prev)
        ) {
          return prev;
        }
        return islandsData.islands[0] ? String(islandsData.islands[0].id) : "";
      });
    } catch {
      setErrorMsg("サーバーからのデータ取得に失敗しました。");
    }
  }, []);

  useEffect(() => {
    void fetchData();
  }, [fetchData]);

  useEffect(() => {
    if (!summary) return;
    const nextTimeMs =
      summary.islandLastTime + summary.settings.unitTime * 1000;
    setRemainingText(formatRemainingTime(nextTimeMs));
    const timer = setInterval(() => {
      setRemainingText(formatRemainingTime(nextTimeMs));
    }, 1000);
    return () => clearInterval(timer);
  }, [summary]);

  function handleOwnerSubmit(e: FormEvent) {
    e.preventDefault();
    if (!selectedIslandId) return;
    localStorage.setItem("islandid", selectedIslandId);
    localStorage.setItem("password", loginPassword);
    navigate("/login", {
      state: {
        id: selectedIslandId,
        password: loginPassword,
      },
    });
  }

  async function handleNewIslandSubmit(e: FormEvent) {
    e.preventDefault();
    setSubmittingNew(true);
    try {
      const res = await apiClient.api.island.new.$post({
        json: {
          name: newName,
          password: newPassword,
          password2: newPassword2,
        },
      });
      const data = await res.json();
      if ("id" in data) {
        localStorage.setItem("islandid", String(data.id));
        localStorage.setItem("password", newPassword);
        navigate("/island/new", {
          state: {
            id: data.id,
            name: newName,
            password: newPassword,
          },
        });
      } else {
        const errMessage =
          "err" in data && typeof data.err === "string"
            ? data.err
            : "島の作成に失敗しました。";
        navigate("/island/new", {
          state: { err: errMessage },
        });
      }
    } finally {
      setSubmittingNew(false);
    }
  }

  async function handleAdvanceTurn() {
    setAdvancingTurn(true);
    try {
      await apiClient.api.debug.$get();
      await fetchData();
    } finally {
      setAdvancingTurn(false);
    }
  }

  if (!summary) {
    return (
      <div className="py-12 text-center text-slate-400">
        {errorMsg ?? "諸島データを読み込み中..."}
      </div>
    );
  }

  const nextTime = new Date(
    summary.islandLastTime + summary.settings.unitTime * 1000,
  );

  return (
    <div className="space-y-8">
      {errorMsg && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-950/50 px-4 py-3 text-sm text-rose-200">
          {errorMsg}
        </div>
      )}

      {/* ターンステータス */}
      <section className="rounded-2xl border border-slate-800 bg-gradient-to-br from-slate-900 to-slate-900/60 p-6 shadow-xl">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full bg-emerald-500/10 border border-emerald-500/30 px-3 py-1 text-xs font-medium text-emerald-300">
              現在のターン
            </div>
            <h1 className="mt-2 text-3xl font-bold tracking-tight text-white">
              ターン {summary.islandTurn}
            </h1>
            <p className="mt-1 text-sm text-slate-400">
              次回の更新時間: {nextTime.toLocaleString("ja-JP")}
              <span className="ml-2 font-mono text-amber-300">
                ({remainingText})
              </span>
            </p>
          </div>

          {summary.settings.debug > 0 && (
            <button
              type="button"
              onClick={handleAdvanceTurn}
              disabled={advancingTurn}
              className="rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/40 px-4 py-2.5 text-sm font-semibold text-amber-200 transition cursor-pointer disabled:opacity-50"
            >
              {advancingTurn ? "進行中..." : "ターンを進める (Debug)"}
            </button>
          )}
        </div>
      </section>

      {/* ログイン & 新規島発見 */}
      <section className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <form
          onSubmit={handleOwnerSubmit}
          className="rounded-2xl border border-slate-800 bg-slate-900/70 p-6 space-y-4"
        >
          <h2 className="text-lg font-bold text-white">自分の島へ</h2>
          <div>
            <label
              htmlFor="owner-island"
              className="block text-xs font-medium text-slate-400 mb-1"
            >
              あなたの島の名前は？
            </label>
            <select
              id="owner-island"
              value={selectedIslandId}
              onChange={(e) => setSelectedIslandId(e.target.value)}
              disabled={summary.islands.length === 0}
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
            >
              {summary.islands.length === 0 ? (
                <option value="">登録されている島がありません</option>
              ) : (
                summary.islands.map((island) => (
                  <option key={island.id} value={String(island.id)}>
                    {island.name}島
                  </option>
                ))
              )}
            </select>
          </div>
          <div>
            <label
              htmlFor="owner-password"
              className="block text-xs font-medium text-slate-400 mb-1"
            >
              パスワード
            </label>
            <input
              id="owner-password"
              type="password"
              value={loginPassword}
              onChange={(e) => setLoginPassword(e.target.value)}
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
              placeholder="パスワードを入力"
            />
          </div>
          <button
            type="submit"
            disabled={!selectedIslandId}
            className="w-full rounded-xl bg-emerald-600 hover:bg-emerald-500 px-4 py-2.5 text-sm font-semibold text-white transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
          >
            開発しに行く
          </button>
        </form>

        <form
          onSubmit={handleNewIslandSubmit}
          className="rounded-2xl border border-slate-800 bg-slate-900/70 p-6 space-y-4"
        >
          <h2 className="text-lg font-bold text-white">新しい島を探す</h2>
          <div>
            <label
              htmlFor="new-name"
              className="block text-xs font-medium text-slate-400 mb-1"
            >
              どんな名前をつける予定？
            </label>
            <div className="flex items-center gap-2">
              <input
                id="new-name"
                type="text"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                className="flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500"
                placeholder="例: ひょうたん"
              />
              <span className="text-sm font-semibold text-slate-300">島</span>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="new-pass"
                className="block text-xs font-medium text-slate-400 mb-1"
              >
                パスワード
              </label>
              <input
                id="new-pass"
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500"
              />
            </div>
            <div>
              <label
                htmlFor="new-pass2"
                className="block text-xs font-medium text-slate-400 mb-1"
              >
                パスワード (確認)
              </label>
              <input
                id="new-pass2"
                type="password"
                value={newPassword2}
                onChange={(e) => setNewPassword2(e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500"
              />
            </div>
          </div>
          <button
            type="submit"
            disabled={submittingNew}
            className="w-full rounded-xl bg-sky-600 hover:bg-sky-500 px-4 py-2.5 text-sm font-semibold text-white transition cursor-pointer disabled:opacity-50"
          >
            {submittingNew ? "探索中..." : "探しに行く"}
          </button>
        </form>
      </section>

      {/* 諸島の状況 */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900/70 overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-bold text-white">諸島の状況</h2>
            <p className="text-xs text-slate-400">
              島の名前をクリックすると観光することができます。
            </p>
          </div>
          <span className="text-xs text-slate-400 font-mono">
            {summary.islands.length} / {summary.settings.maxIsland} 島
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-950/70 text-xs uppercase text-slate-400">
              <tr>
                <th className="px-4 py-3">順位</th>
                <th className="px-4 py-3">島</th>
                <th className="px-4 py-3">人口</th>
                <th className="px-4 py-3">面積</th>
                <th className="px-4 py-3">資金</th>
                <th className="px-4 py-3">食料</th>
                <th className="px-4 py-3">農場規模</th>
                <th className="px-4 py-3">工場規模</th>
                <th className="px-4 py-3">採掘場規模</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80">
              {summary.islands.length === 0 ? (
                <tr>
                  <td
                    colSpan={9}
                    className="px-4 py-8 text-center text-slate-500"
                  >
                    まだ島がありません。「新しい島を探す」から最初の島を作成してください。
                  </td>
                </tr>
              ) : (
                summary.islands.map((island, idx) => {
                  const scale = formatIslandScale(island, summary.settings);
                  return (
                    <tr
                      key={island.id}
                      className="hover:bg-slate-800/40 transition"
                    >
                      <td className="px-4 py-3 font-mono text-slate-400">
                        {idx + 1}
                      </td>
                      <td className="px-4 py-3 font-medium">
                        <Link
                          to={`/island/${island.id}`}
                          className="text-sky-400 hover:text-sky-300 hover:underline"
                        >
                          {island.name}島
                        </Link>
                        {island.absent > 0 && (
                          <span className="ml-1.5 text-xs text-amber-400/90">
                            ({island.absent})
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 tabular-nums">
                        {island.pop}
                        {summary.settings.unitPop}
                      </td>
                      <td className="px-4 py-3 tabular-nums">
                        {island.area}
                        {summary.settings.unitArea}
                      </td>
                      <td className="px-4 py-3 tabular-nums">
                        {island.money}
                        {summary.settings.unitMoney}
                      </td>
                      <td className="px-4 py-3 tabular-nums">
                        {island.food}
                        {summary.settings.unitFood}
                      </td>
                      <td className="px-4 py-3 text-slate-300">{scale.farm}</td>
                      <td className="px-4 py-3 text-slate-300">
                        {scale.factory}
                      </td>
                      <td className="px-4 py-3 text-slate-300">
                        {scale.mountain}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* 最近の出来事 */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-6 space-y-3">
        <h2 className="text-lg font-bold text-white">最近の出来事</h2>
        {logs.length === 0 ? (
          <p className="text-sm text-slate-500">まだ出来事はありません。</p>
        ) : (
          <ul className="space-y-2 text-sm text-slate-300 hako-log">
            {logs
              .filter((item) => !item.secret)
              .slice()
              .reverse()
              .map((item, idx) => (
                <li
                  key={`${item.turn}-${item.id}-${idx}`}
                  className="rounded-lg bg-slate-950/60 border border-slate-800/70 px-3.5 py-2 leading-relaxed"
                >
                  <span className="mr-2 font-mono text-xs text-slate-500">
                    [T{item.turn}]
                  </span>
                  {renderLogHtml(item.log)}
                </li>
              ))}
          </ul>
        )}
      </section>
    </div>
  );
}
