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
  return `(残り ${days}日${hours}時間${minutes}分${seconds}秒)`;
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
      const className = currentClass ?? undefined;
      nodes.push(
        isBold ? (
          <b key={`t-${keyCounter++}`} className={className}>
            {text}
          </b>
        ) : (
          <span key={`t-${keyCounter++}`} className={className}>
            {text}
          </span>
        ),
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
    return <div>{errorMsg ?? "読み込み中..."}</div>;
  }

  const nextTime = new Date(
    summary.islandLastTime + summary.settings.unitTime * 1000,
  );

  return (
    <div className="home">
      {errorMsg && <p className="err">{errorMsg}</p>}

      {summary.settings.debug > 0 && (
        <button
          type="button"
          className="classic-btn"
          onClick={handleAdvanceTurn}
          disabled={advancingTurn}
        >
          {advancingTurn ? "進行中..." : "ターンを進める"}
        </button>
      )}

      <h1>ターン{summary.islandTurn}</h1>
      <div className="nexttime">
        <span>次回の更新時間：{nextTime.toLocaleString()}</span>{" "}
        <span id="remainingtime">{remainingText}</span>
      </div>

      <hr />

      <h1>自分の島へ</h1>
      <form onSubmit={handleOwnerSubmit}>
        <div>あなたの島の名前は？</div>
        <select
          value={selectedIslandId}
          onChange={(e) => setSelectedIslandId(e.target.value)}
          disabled={summary.islands.length === 0}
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

        <div>パスワードをどうぞ！！</div>
        <input
          type="password"
          value={loginPassword}
          onChange={(e) => setLoginPassword(e.target.value)}
        />
        <br />
        <input
          type="submit"
          value="開発しに行く"
          disabled={!selectedIslandId}
        />
      </form>

      <hr />

      <h1>諸島の状況</h1>
      <p>
        島の名前をクリックすると、<b>観光</b>することができます。
      </p>
      <table>
        <thead>
          <tr>
            <th>順位</th>
            <th>島</th>
            <th>人口</th>
            <th>面積</th>
            <th>資金</th>
            <th>食料</th>
            <th>農場規模</th>
            <th>工場規模</th>
            <th>採掘場規模</th>
          </tr>
        </thead>
        <tbody>
          {summary.islands.map((island, idx) => {
            const scale = formatIslandScale(island, summary.settings);
            return (
              <tr key={island.id}>
                <td className="rank">{idx + 1}</td>
                <td>
                  <Link to={`/island/${island.id}`}>{island.name}</Link>
                  {island.absent > 0 && `(${island.absent})`}
                </td>
                <td>
                  {island.pop}
                  {summary.settings.unitPop}
                </td>
                <td>
                  {island.area}
                  {summary.settings.unitArea}
                </td>
                <td>
                  {island.money}
                  {summary.settings.unitMoney}
                </td>
                <td>
                  {island.food}
                  {summary.settings.unitFood}
                </td>
                <td>{scale.farm}</td>
                <td>{scale.factory}</td>
                <td>{scale.mountain}</td>
              </tr>
            );
          })}
        </tbody>
      </table>

      <hr />

      <h1>新しい島を探す</h1>
      <form onSubmit={handleNewIslandSubmit}>
        <div>どんな名前をつける予定？</div>
        <input
          type="text"
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
        />
        島<div>パスワードは？</div>
        <input
          type="password"
          name="password"
          value={newPassword}
          onChange={(e) => setNewPassword(e.target.value)}
        />
        <div>念のためパスワードをもう一回</div>
        <input
          type="password"
          name="password2"
          value={newPassword2}
          onChange={(e) => setNewPassword2(e.target.value)}
        />
        <br />
        <input type="submit" value="探しに行く" disabled={submittingNew} />
      </form>

      <hr />

      <h1>島の名前とパスワードの変更</h1>
      <p>
        (注意)名前の変更には
        {summary.settings.costChangeName}
        {summary.settings.unitMoney}かかります。
      </p>
      <form onSubmit={(e) => e.preventDefault()}>
        <div>どの島ですか？</div>
        <select name="islandid">
          {summary.islands.map((island) => (
            <option key={island.id} value={island.id}>
              {island.name}島
            </option>
          ))}
        </select>
        <div>どんな名前に変えますか？(変更する場合のみ)</div>
        <input type="text" name="islandname" />島<div>パスワードは？(必須)</div>
        <input type="password" name="oldpass" />
        <div>新しいパスワードは？(変更する時のみ)</div>
        <input type="password" name="password" />
        <div>念のためパスワードをもう一回(変更する時のみ)</div>
        <input type="password" name="password2" />
        <br />
        <input type="submit" value="変更する" name="ChangeInfoButton" />
      </form>

      <hr />

      <h1>最近の出来事</h1>
      <div>
        {logs
          .filter((item) => !item.secret)
          .slice()
          .reverse()
          .map((item, idx) => (
            <div key={`${item.turn}-${item.id}-${idx}`}>
              {renderLogHtml(item.log)}
            </div>
          ))}
      </div>
    </div>
  );
}
