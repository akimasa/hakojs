import {
  type FormEvent,
  Fragment,
  useCallback,
  useEffect,
  useState,
} from "react";
import { Link, useNavigate } from "react-router";
import { parsePrize } from "../../core/prize";
import { LogList, renderLogHtml } from "../components/LogList";
import {
  apiClient,
  formatIslandScale,
  type HistoryEntryDto,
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

export function HomePage() {
  const navigate = useNavigate();
  const [summary, setSummary] = useState<SummaryResponse | null>(null);
  const [logs, setLogs] = useState<LogEntryDto[]>([]);
  const [history, setHistory] = useState<HistoryEntryDto[]>([]);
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

  const [changeIslandId, setChangeIslandId] = useState<string>(
    () => localStorage.getItem("islandid") ?? "",
  );
  const [changeName, setChangeName] = useState("");
  const [changeOldPassword, setChangeOldPassword] = useState("");
  const [changePassword, setChangePassword] = useState("");
  const [changePassword2, setChangePassword2] = useState("");
  const [changeMessage, setChangeMessage] = useState<string | null>(null);
  const [changeError, setChangeError] = useState(false);
  const [submittingChange, setSubmittingChange] = useState(false);

  const [advancingTurn, setAdvancingTurn] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const fetchData = useCallback(async () => {
    try {
      const [islandsRes, logsRes, historyRes] = await Promise.all([
        apiClient.api.islands.$get(),
        apiClient.api.logs.$get(),
        apiClient.api.history.$get(),
      ]);
      const islandsData = await islandsRes.json();
      const logsData = await logsRes.json();
      const historyData = await historyRes.json();

      setSummary(islandsData);
      setLogs(logsData);
      setHistory(historyData);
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
      setChangeIslandId((prev) => {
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

  async function handleChangeInfoSubmit(e: FormEvent) {
    e.preventDefault();
    if (!changeIslandId) return;
    setSubmittingChange(true);
    setChangeMessage(null);
    setChangeError(false);
    try {
      const res = await apiClient.api.island[":id"].change.$post({
        param: { id: changeIslandId },
        json: {
          name: changeName,
          oldPassword: changeOldPassword,
          password: changePassword,
          password2: changePassword2,
        },
      });
      const body = (await res.json()) as { ok?: boolean; err?: string };
      if (res.ok) {
        setChangeName("");
        setChangeOldPassword("");
        setChangePassword("");
        setChangePassword2("");
        setChangeMessage("変更完了しました");
        await fetchData();
      } else {
        setChangeError(true);
        setChangeMessage(body.err ?? "変更に失敗しました。");
      }
    } finally {
      setSubmittingChange(false);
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
  const showMoneyCol = summary.settings.hideMoneyMode !== 0;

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
            {showMoneyCol && <th>資金</th>}
            <th>食料</th>
            <th>農場規模</th>
            <th>工場規模</th>
            <th>採掘場規模</th>
          </tr>
        </thead>
        <tbody>
          {summary.islands.map((island) => {
            const scale = formatIslandScale(island, summary.settings);
            const parsedPrize = parsePrize(island.prize);
            const monsterIcons: number[] = [];
            let monsterTitle = "";
            summary.settings.monsterName.forEach((mName, mIdx) => {
              if (parsedPrize.monsters & (1 << mIdx)) {
                monsterTitle += `[${mName}] `;
                monsterIcons.push(mIdx);
              }
            });
            const maxMonster =
              monsterIcons.length > 0
                ? monsterIcons[monsterIcons.length - 1]
                : -1;

            return (
              <Fragment key={`island-${island.id}`}>
                <tr>
                  <td className="rank center" rowSpan={2}>
                    {island.rank}
                  </td>
                  <td rowSpan={2}>
                    <Link
                      to={`/island/${island.id}`}
                      className={island.absent > 0 ? "name-absent" : "name"}
                    >
                      {island.name}島{island.absent > 0 && `(${island.absent})`}
                    </Link>
                    <br />
                    {parsedPrize.turns.map((turnNum, tIdx) => (
                      <img
                        key={`turn-prize-${island.id}-${tIdx}`}
                        src="/img/prize0.gif"
                        alt={`${turnNum}${summary.settings.prize[0]}`}
                        title={`${turnNum}${summary.settings.prize[0]}`}
                        width={16}
                        height={16}
                        className="prize-icon"
                      />
                    ))}
                    {Array.from({ length: 9 }, (_, idx) => idx + 1).map((p) => {
                      const bit = 1 << (p - 1);
                      if (!(parsedPrize.flags & bit)) return null;
                      const label = summary.settings.prize[p] ?? "";
                      return (
                        <img
                          key={`flag-prize-${island.id}-${p}`}
                          src={`/img/prize${p}.gif`}
                          alt={label}
                          title={label}
                          width={16}
                          height={16}
                          className="prize-icon"
                        />
                      );
                    })}
                    {maxMonster !== -1 && (
                      <img
                        src={`/img/${summary.settings.monsterImage[maxMonster]}`}
                        alt={monsterTitle.trim()}
                        title={monsterTitle.trim()}
                        width={16}
                        height={16}
                        className="prize-icon"
                      />
                    )}
                  </td>
                  <td>
                    {island.pop}
                    {summary.settings.unitPop}
                  </td>
                  <td>
                    {island.area}
                    {summary.settings.unitArea}
                  </td>
                  {showMoneyCol && <td>{island.money ?? ""}</td>}
                  <td>
                    {island.food}
                    {summary.settings.unitFood}
                  </td>
                  <td>{scale.farm}</td>
                  <td>{scale.factory}</td>
                  <td>{scale.mountain}</td>
                </tr>
                <tr>
                  <td colSpan={showMoneyCol ? 7 : 6} className="comment-cell">
                    <span className="comment-label">コメント：</span>
                    {island.comment}
                  </td>
                </tr>
              </Fragment>
            );
          })}
        </tbody>
      </table>

      <hr />

      <h1>新しい島を探す</h1>
      {summary.islands.length < summary.settings.maxIsland ? (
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
      ) : (
        <p>島の数が最大数です・・・現在登録できません。</p>
      )}

      <hr />

      <h1>島の名前とパスワードの変更</h1>
      <p>
        (注意)名前の変更には
        {summary.settings.costChangeName}
        {summary.settings.unitMoney}かかります。
      </p>
      {changeMessage && (
        <p className={changeError ? "err" : ""}>{changeMessage}</p>
      )}
      <form onSubmit={handleChangeInfoSubmit}>
        <div>どの島ですか？</div>
        <select
          name="islandid"
          value={changeIslandId}
          onChange={(e) => setChangeIslandId(e.target.value)}
          disabled={summary.islands.length === 0}
        >
          {summary.islands.map((island) => (
            <option key={island.id} value={String(island.id)}>
              {island.name}島
            </option>
          ))}
        </select>
        <div>どんな名前に変えますか？(変更する場合のみ)</div>
        <input
          type="text"
          name="islandname"
          value={changeName}
          onChange={(e) => setChangeName(e.target.value)}
        />
        島<div>パスワードは？(必須)</div>
        <input
          type="password"
          name="oldpass"
          value={changeOldPassword}
          onChange={(e) => setChangeOldPassword(e.target.value)}
        />
        <div>新しいパスワードは？(変更する時のみ)</div>
        <input
          type="password"
          name="password"
          value={changePassword}
          onChange={(e) => setChangePassword(e.target.value)}
        />
        <div>念のためパスワードをもう一回(変更する時のみ)</div>
        <input
          type="password"
          name="password2"
          value={changePassword2}
          onChange={(e) => setChangePassword2(e.target.value)}
        />
        <br />
        <input
          type="submit"
          value={submittingChange ? "変更中..." : "変更する"}
          name="ChangeInfoButton"
          disabled={!changeIslandId || submittingChange}
        />
      </form>

      <hr />

      <h1>最近の出来事</h1>
      <LogList logs={logs} />

      <hr />

      <h1>発見の記録</h1>
      <div>
        {history.length === 0 ? (
          <div>記録はありません。</div>
        ) : (
          history
            .slice()
            .reverse()
            .map((item, idx) => (
              <div key={`his-${item.turn}-${idx}`}>
                <span className="number">ターン{item.turn}</span>：
                {renderLogHtml(item.log)}
              </div>
            ))
        )}
      </div>
    </div>
  );
}
