import {
  type FormEvent,
  Fragment,
  useCallback,
  useEffect,
  useState,
} from "react";
import { Link, useNavigate } from "react-router";
import { hasMonsterPrize, parsePrize } from "../../core/prize";
import type { LocaleBundle } from "../../i18n";
import { LogList, renderHistoryEntry } from "../components/LogList";
import { useI18n } from "../i18n/I18nContext";
import {
  apiClient,
  formatIslandScale,
  type HistoryEntryDto,
  type LogEntryDto,
  type SummaryResponse,
  saveCachedSettings,
} from "../lib/api";

function formatRemainingTime(nextTimeMs: number, locale: LocaleBundle): string {
  let remaining = Math.max(0, nextTimeMs - Date.now());
  remaining = Math.floor(remaining / 1000);
  const days = Math.floor(remaining / 86400);
  remaining -= days * 86400;
  const hours = Math.floor(remaining / 3600);
  remaining -= hours * 3600;
  const minutes = Math.floor(remaining / 60);
  const seconds = remaining - minutes * 60;
  return locale.format.remainingTime(days, hours, minutes, seconds);
}

export function HomePage() {
  const navigate = useNavigate();
  const { locale, resolveApiError } = useI18n();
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
      setErrorMsg(locale.ui.home.fetchError);
    }
  }, [locale.ui.home.fetchError]);

  useEffect(() => {
    void fetchData();
  }, [fetchData]);

  useEffect(() => {
    if (!summary) return;
    const nextTimeMs =
      summary.islandLastTime + summary.settings.unitTime * 1000;
    setRemainingText(formatRemainingTime(nextTimeMs, locale));
    const timer = setInterval(() => {
      setRemainingText(formatRemainingTime(nextTimeMs, locale));
    }, 1000);
    return () => clearInterval(timer);
  }, [summary, locale]);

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

  function handleOwnerOpenNewWindow() {
    if (!selectedIslandId) return;
    localStorage.setItem("islandid", selectedIslandId);
    localStorage.setItem("password", loginPassword);
    window.open("/login", "_blank", "noopener");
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
      const data = (await res.json()) as
        | { id: number }
        | { errCode?: string; err?: string };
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
        navigate("/island/new", {
          state: {
            errCode: data.errCode,
            err: resolveApiError(data, locale.ui.home.newIslandFailed),
          },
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
      const body = (await res.json()) as {
        ok?: boolean;
        errCode?: string;
        err?: string;
      };
      if (res.ok) {
        setChangeName("");
        setChangeOldPassword("");
        setChangePassword("");
        setChangePassword2("");
        setChangeMessage(locale.ui.home.changeSuccess);
        await fetchData();
      } else {
        setChangeError(true);
        setChangeMessage(resolveApiError(body, locale.ui.home.changeFailed));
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
    return <div>{errorMsg ?? locale.ui.loading}</div>;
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
          {advancingTurn
            ? locale.ui.home.advancingTurn
            : locale.ui.home.advanceTurn}
        </button>
      )}

      <h1>{locale.format.turn(summary.islandTurn)}</h1>
      <div className="nexttime">
        <span>
          {locale.ui.home.nextUpdatePrefix}
          {nextTime.toLocaleString(locale.dateLocale)}
        </span>{" "}
        <span id="remainingtime">{remainingText}</span>
      </div>

      <hr />

      <h1>{locale.ui.home.loginHeading}</h1>
      <form onSubmit={handleOwnerSubmit}>
        <div>{locale.ui.home.loginIslandPrompt}</div>
        <select
          value={selectedIslandId}
          onChange={(e) => setSelectedIslandId(e.target.value)}
          disabled={summary.islands.length === 0}
        >
          {summary.islands.length === 0 ? (
            <option value="">{locale.ui.home.noIslandsOption}</option>
          ) : (
            summary.islands.map((island) => (
              <option key={island.id} value={String(island.id)}>
                {locale.format.islandName(island.name)}
              </option>
            ))
          )}
        </select>
        <div>{locale.ui.home.loginPasswordPrompt}</div>
        <input
          type="password"
          value={loginPassword}
          onChange={(e) => setLoginPassword(e.target.value)}
        />
        <br />
        <input
          type="submit"
          value={locale.ui.home.loginSubmit}
          disabled={!selectedIslandId}
        />{" "}
        <button
          type="button"
          onClick={handleOwnerOpenNewWindow}
          disabled={!selectedIslandId}
        >
          {locale.ui.home.loginSubmitNewWindow}
        </button>
      </form>

      <hr />

      <h1>{locale.ui.home.islandsHeading}</h1>
      <p>
        {locale.ui.home.islandsHintBefore}
        <b>{locale.ui.home.islandsHintBold}</b>
        {locale.ui.home.islandsHintAfter}
      </p>
      <table>
        <thead>
          <tr>
            <th>{locale.ui.home.colRank}</th>
            <th>{locale.ui.home.colIsland}</th>
            <th>{locale.ui.home.colPop}</th>
            <th>{locale.ui.home.colArea}</th>
            {showMoneyCol && <th>{locale.ui.home.colMoney}</th>}
            <th>{locale.ui.home.colFood}</th>
            <th>{locale.ui.home.colFarm}</th>
            <th>{locale.ui.home.colFactory}</th>
            <th>{locale.ui.home.colMountain}</th>
          </tr>
        </thead>
        <tbody>
          {summary.islands.map((island) => {
            const scale = formatIslandScale(island, locale);
            const parsedPrize = parsePrize(island.prize);
            const monsterIcons: number[] = [];
            let monsterTitle = "";
            summary.settings.monsterName.forEach((mName, mIdx) => {
              if (hasMonsterPrize(parsedPrize, mIdx)) {
                const localizedName = locale.monsters[mIdx] ?? mName;
                monsterTitle += `[${localizedName}] `;
                monsterIcons.push(mIdx);
              }
            });
            const maxMonster =
              monsterIcons.length > 0
                ? monsterIcons[monsterIcons.length - 1]
                : -1;
            const commentText =
              !island.comment || island.comment === "(未登録)"
                ? locale.ui.home.commentUnregistered
                : island.comment;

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
                      {locale.format.islandName(island.name)}
                      {island.absent > 0 && `(${island.absent})`}
                    </Link>
                    <br />
                    {/* ターン杯の表示 */}
                    {parsedPrize.turns.map((turnNum, tIdx) => (
                      <img
                        key={`turn-prize-${island.id}-${tIdx}`}
                        src="/img/prize0.gif"
                        alt={locale.format.turnPrize(turnNum)}
                        title={locale.format.turnPrize(turnNum)}
                        width={16}
                        height={16}
                        className="prize-icon"
                      />
                    ))}
                    {/* 賞アイコンの表示 */}
                    {Array.from({ length: 9 }, (_, idx) => idx + 1).map((p) => {
                      const bit = 1 << (p - 1);
                      if (!(parsedPrize.flags & bit)) return null;
                      const label =
                        locale.prizes[p] ?? summary.settings.prize[p] ?? "";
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
                    {/* 倒した怪獣リスト */}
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
                  <td>{locale.format.popWithUnit(island.pop)}</td>
                  <td>{locale.format.area(island.area)}</td>
                  {showMoneyCol && (
                    <td>{locale.format.publicMoney(island.money) ?? ""}</td>
                  )}
                  <td>{locale.format.food(island.food)}</td>
                  <td>{scale.farm}</td>
                  <td>{scale.factory}</td>
                  <td>{scale.mountain}</td>
                </tr>
                <tr>
                  <td colSpan={showMoneyCol ? 7 : 6} className="comment-cell">
                    <span className="comment-label">
                      {locale.ui.home.commentLabel}
                    </span>
                    {commentText}
                  </td>
                </tr>
              </Fragment>
            );
          })}
        </tbody>
      </table>

      <hr />

      <h1>{locale.ui.home.newIslandHeading}</h1>
      {summary.islands.length < summary.settings.maxIsland ? (
        <form onSubmit={handleNewIslandSubmit}>
          <div>{locale.ui.home.newIslandNamePrompt}</div>
          <input
            type="text"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
          />
          {locale.ui.home.newIslandSuffix}
          <div>{locale.ui.home.newIslandPasswordPrompt}</div>
          <input
            type="password"
            name="password"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
          />
          <div>{locale.ui.home.newIslandPasswordConfirmPrompt}</div>
          <input
            type="password"
            name="password2"
            value={newPassword2}
            onChange={(e) => setNewPassword2(e.target.value)}
          />
          <br />
          <input
            type="submit"
            value={locale.ui.home.newIslandSubmit}
            disabled={submittingNew}
          />
        </form>
      ) : (
        <p>{locale.ui.home.newIslandFull}</p>
      )}

      <hr />

      <h1>{locale.ui.home.changeHeading}</h1>
      <p>
        {locale.ui.home.changeCostNotice(
          locale.format.money(summary.settings.costChangeName),
        )}
      </p>
      {changeMessage && (
        <p className={changeError ? "err" : ""}>{changeMessage}</p>
      )}
      <form onSubmit={handleChangeInfoSubmit}>
        <div>{locale.ui.home.changeIslandPrompt}</div>
        <select
          name="islandid"
          value={changeIslandId}
          onChange={(e) => setChangeIslandId(e.target.value)}
          disabled={summary.islands.length === 0}
        >
          {summary.islands.map((island) => (
            <option key={island.id} value={String(island.id)}>
              {locale.format.islandName(island.name)}
            </option>
          ))}
        </select>
        <div>{locale.ui.home.changeNamePrompt}</div>
        <input
          type="text"
          name="islandname"
          value={changeName}
          onChange={(e) => setChangeName(e.target.value)}
        />
        {locale.ui.home.changeNameSuffix}
        <div>{locale.ui.home.changeOldPasswordPrompt}</div>
        <input
          type="password"
          name="oldpass"
          value={changeOldPassword}
          onChange={(e) => setChangeOldPassword(e.target.value)}
        />
        <div>{locale.ui.home.changeNewPasswordPrompt}</div>
        <input
          type="password"
          name="password"
          value={changePassword}
          onChange={(e) => setChangePassword(e.target.value)}
        />
        <div>{locale.ui.home.changeNewPasswordConfirmPrompt}</div>
        <input
          type="password"
          name="password2"
          value={changePassword2}
          onChange={(e) => setChangePassword2(e.target.value)}
        />
        <br />
        <input
          type="submit"
          value={
            submittingChange
              ? locale.ui.home.changeSubmitting
              : locale.ui.home.changeSubmit
          }
          name="ChangeInfoButton"
          disabled={!changeIslandId || submittingChange}
        />
      </form>

      <hr />

      <h1>{locale.ui.home.recentLogsHeading}</h1>
      <LogList logs={logs} />

      <hr />

      <h1>{locale.ui.home.historyHeading}</h1>
      <div>
        {history.length === 0 ? (
          <div>{locale.ui.noRecords}</div>
        ) : (
          history
            .slice()
            .reverse()
            .map((item, idx) => (
              <div key={`his-${item.turn}-${idx}`}>
                <span className="number">
                  {locale.ui.logList.turnPrefix(item.turn)}
                </span>
                {locale.ui.logList.separator}
                {renderHistoryEntry(item.log, locale)}
              </div>
            ))
        )}
      </div>
    </div>
  );
}
