import {
  type FormEvent,
  Fragment,
  useCallback,
  useEffect,
  useState,
} from "react";
import { Link, useNavigate } from "react-router";
import { hasMonsterPrize, parsePrize } from "../../core/prize";
import { parseWeather } from "../../core/weather";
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
import { WEATHER_ICON_URLS } from "../lib/landMeta";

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

type HomeViewMode = "simple" | "detail" | "settings";
const STORAGE_HOME_MODE = "hakojs_home_mode";

export function HomePage() {
  const navigate = useNavigate();
  const { locale, resolveApiError } = useI18n();
  const [homeMode, setHomeMode] = useState<HomeViewMode>(() => {
    const saved = localStorage.getItem(STORAGE_HOME_MODE);
    return saved === "simple" || saved === "detail" || saved === "settings"
      ? saved
      : "detail";
  });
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
  const [newOwnerName, setNewOwnerName] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [newPassword2, setNewPassword2] = useState("");
  const [submittingNew, setSubmittingNew] = useState(false);

  const [changeIslandId, setChangeIslandId] = useState<string>(
    () => localStorage.getItem("islandid") ?? "",
  );
  const [changeName, setChangeName] = useState("");
  const [changeOwnerName, setChangeOwnerName] = useState("");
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
    localStorage.setItem(STORAGE_HOME_MODE, homeMode);
  }, [homeMode]);

  useEffect(() => {
    if (!summary) return;
    const unitSec = summary.effectiveUnitTime ?? summary.settings.unitTime;
    const nextTimeMs = summary.islandLastTime + unitSec * 1000;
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
          ownerName: newOwnerName.trim() || undefined,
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
          ownerName: changeOwnerName.trim() || undefined,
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
        setChangeOwnerName("");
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

  const unitSec = summary.effectiveUnitTime ?? summary.settings.unitTime;
  const nextTime = new Date(summary.islandLastTime + unitSec * 1000);
  const showMoneyCol = summary.settings.hideMoneyMode !== 0;
  const normalIslands = summary.islands.filter((i) => !i.isBattleField);
  const bfIslands = summary.islands.filter((i) => i.isBattleField);
  const isDetail = homeMode === "detail";
  const detailColCount = (showMoneyCol ? 7 : 6) + (isDetail ? 6 : 0);

  function renderIslandRows(list: NonNullable<typeof summary>["islands"]) {
    return list.map((island) => {
      const scale = formatIslandScale(island, locale);
      const parsedPrize = parsePrize(island.prize);
      const monsterIcons: number[] = [];
      let monsterTitle = "";
      summary?.settings.monsterName.forEach((mName, mIdx) => {
        if (hasMonsterPrize(parsedPrize, mIdx)) {
          const localizedName = locale.monsters[mIdx] ?? mName;
          monsterTitle += `[${localizedName}] `;
          monsterIcons.push(mIdx);
        }
      });
      const maxMonster =
        monsterIcons.length > 0 ? monsterIcons[monsterIcons.length - 1] : -1;
      const commentText =
        !island.comment || island.comment === "(未登録)"
          ? locale.ui.home.commentUnregistered
          : island.comment;
      const turnPrizeCount = parsedPrize.turns.length;
      const vprizeCount = (island.vprizes ?? []).reduce((a, b) => a + b, 0);
      const presentCount = (island.presents ?? []).reduce((a, b) => a + b, 0);
      const protMark = island.predelete
        ? "△"
        : (island.evil ?? 0) > 0
          ? "○"
          : "×";
      const weatherInfo = parseWeather(island.weather ?? 1114);
      const weatherText =
        locale.ui.header.weatherNames[weatherInfo.today] ?? "";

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
              {isDetail &&
                (island.commentLabels ?? []).map((lbl, lIdx) => (
                  <span
                    key={`lbl-${island.id}-${lIdx}`}
                    className="ml-1 text-xs px-1 border border-[var(--border-color)]"
                  >
                    {lbl}
                  </span>
                ))}
              <br />
              {/* ターン杯集約表示（段階アイコン） */}
              {turnPrizeCount > 0 && (
                <span
                  title={parsedPrize.turns
                    .map((t) => locale.format.turnPrize(t))
                    .join(", ")}
                  className="inline-flex items-center mr-1 text-xs"
                >
                  <img
                    src="/img/prize0.gif"
                    alt="Turn Prize"
                    width={16}
                    height={16}
                    className="prize-icon"
                  />
                  {turnPrizeCount > 1 && <span>×{turnPrizeCount}</span>}
                </span>
              )}
              {/* 部門賞アイコン(Vprize1..14.gif)・プレゼント集約 */}
              {(island.vprizes ?? []).map((cnt, vpIdx) =>
                cnt > 0 ? (
                  <span
                    key={`vp-${island.id}-${vpIdx}`}
                    className="inline-flex items-center mr-1 text-xs"
                    title={`Vprize #${vpIdx + 1} ×${cnt}`}
                  >
                    <img
                      src={`/img/Vprize${vpIdx + 1}.gif`}
                      alt={`Vprize${vpIdx + 1}`}
                      width={16}
                      height={16}
                      className="prize-icon"
                      onError={(e) => {
                        e.currentTarget.style.display = "none";
                      }}
                    />
                    {cnt > 1 && <span>×{cnt}</span>}
                  </span>
                ) : null,
              )}
              {vprizeCount > 0 && (
                <span className="mr-1 text-xs" title="Department Prizes">
                  🏅×{vprizeCount}
                </span>
              )}
              {presentCount > 0 && (
                <span className="mr-1 text-xs" title="Presents">
                  🎁×{presentCount}
                </span>
              )}
              {/* 賞アイコンの表示 */}
              {Array.from({ length: 9 }, (_, idx) => idx + 1).map((p) => {
                const bit = 1 << (p - 1);
                if (!(parsedPrize.flags & bit)) return null;
                const label =
                  locale.prizes[p] ?? summary?.settings.prize[p] ?? "";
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
                  src={`/img/${summary?.settings.monsterImage[maxMonster]}`}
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
            {isDetail && (
              <>
                <td className="center">{protMark}</td>
                <td>{island.ownerName || "-"}</td>
                <td className="center">
                  <span className="inline-flex items-center gap-1">
                    <img
                      src={
                        WEATHER_ICON_URLS[weatherInfo.today] ??
                        WEATHER_ICON_URLS[1]
                      }
                      alt={weatherText}
                      width={16}
                      height={16}
                      className="w-4 h-4 inline-block"
                      onError={(e) => {
                        e.currentTarget.style.display = "none";
                      }}
                    />
                    <span>{weatherText || "-"}</span>
                  </span>
                </td>
                <td className="center">{island.monsterCount ?? 0}</td>
                <td className="center">{island.warExp ?? 0}</td>
                <td>{island.tournamentOpponentName || "-"}</td>
              </>
            )}
          </tr>
          <tr>
            <td colSpan={detailColCount} className="comment-cell">
              <span className="comment-label">
                {locale.ui.home.commentLabel}
              </span>
              {commentText}
            </td>
          </tr>
        </Fragment>
      );
    });
  }

  return (
    <div className="home">
      {errorMsg && <p className="err">{errorMsg}</p>}

      {summary.gameEnded && (
        <div className="p-2 mb-2 border-2 border-[var(--border-color)] font-bold">
          {locale.ui.home.gameEndedBanner(summary.gameWinnerName ?? "")}
        </div>
      )}

      {summary.tournament &&
        summary.tournament.phase !== "idle" &&
        summary.tournament.phase !== "finished" && (
          <div className="p-2 mb-2 border border-[var(--border-color)] text-sm">
            {locale.ui.home.tournamentBanner(
              summary.tournament.phase,
              summary.tournament.round,
            )}
          </div>
        )}

      <div className="flex gap-2 mb-2">
        {(["simple", "detail", "settings"] as const).map((m) => (
          <button
            key={m}
            type="button"
            className="classic-btn"
            style={
              homeMode === m
                ? { fontWeight: "bold", textDecoration: "underline" }
                : undefined
            }
            onClick={() => setHomeMode(m)}
          >
            {m === "simple"
              ? locale.ui.home.modeSimple
              : m === "detail"
                ? locale.ui.home.modeDetail
                : locale.ui.home.modeSettings}
          </button>
        ))}
      </div>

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

      <h1>
        {locale.format.turn(summary.islandTurn)}
        {summary.settings.ruleset === "qhako" && (
          <span className="ml-2 text-sm font-normal">
            (
            {locale.code === "ja"
              ? `${summary.seasonMonth}月`
              : `Month ${summary.seasonMonth}`}
            )
          </span>
        )}
      </h1>
      <div className="nexttime">
        <span>
          {locale.ui.home.nextUpdatePrefix}
          {nextTime.toLocaleString(locale.dateLocale)}
        </span>{" "}
        <span id="remainingtime">{remainingText}</span>
        {summary.settings.ruleset === "qhako" && (
          <span className="ml-3 text-xs space-x-2">
            <span className="px-1.5 py-0.5 border border-[var(--border-color)]">
              {summary.solarWind.active
                ? locale.code === "ja"
                  ? "太陽風発生中"
                  : "Solar Wind Active"
                : locale.code === "ja"
                  ? `太陽風予報: T${summary.solarWind.nextTurn}〜`
                  : `Solar Wind: T${summary.solarWind.nextTurn}+`}
            </span>
            {summary.disasterHalfLife && (
              <span className="px-1.5 py-0.5 border border-emerald-600 text-emerald-800 bg-emerald-50">
                {locale.code === "ja" ? "災害率半減中" : "Disaster Half-Life"}
              </span>
            )}
          </span>
        )}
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

      {homeMode !== "settings" && (
        <>
          {summary.settings.ruleset === "qhako" &&
            summary.campSummary.length > 0 && (
              <div className="mb-3">
                <h2>
                  {locale.code === "ja" ? "各陣営の状況" : "Camp Summary"}
                </h2>
                <table className="text-xs">
                  <thead>
                    <tr>
                      <th>{locale.code === "ja" ? "順位" : "Rank"}</th>
                      <th>{locale.code === "ja" ? "陣営" : "Camp"}</th>
                      <th>{locale.code === "ja" ? "島数" : "Islands"}</th>
                      <th>{locale.code === "ja" ? "総人口" : "Total Pop"}</th>
                      <th>{locale.code === "ja" ? "占有率" : "Share"}</th>
                      <th>{locale.code === "ja" ? "総領土" : "Total Area"}</th>
                      <th>{locale.code === "ja" ? "総経済力" : "Economy"}</th>
                      <th>{locale.code === "ja" ? "総軍事力" : "Military"}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {summary.campSummary.map((c, idx) => (
                      <tr key={`camp-sum-${c.ally}`}>
                        <td className="center">{idx + 1}</td>
                        <td>
                          {c.ally === 0
                            ? locale.code === "ja"
                              ? "無所属"
                              : "Independent"
                            : locale.code === "ja"
                              ? `陣営 #${c.ally}`
                              : `Camp #${c.ally}`}
                        </td>
                        <td className="center">{c.islandCount}</td>
                        <td>{locale.format.popWithUnit(c.totalPop)}</td>
                        <td className="center">{c.sharePercent}%</td>
                        <td>{locale.format.area(c.totalArea)}</td>
                        <td>{locale.format.money(c.totalMoney)}</td>
                        <td className="center">{c.totalMilitary}P</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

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
                {isDetail && (
                  <>
                    <th>{locale.ui.home.colProtection}</th>
                    <th>{locale.ui.home.colOwner}</th>
                    <th>{locale.ui.home.colWeather}</th>
                    <th>{locale.ui.home.colMonsters}</th>
                    <th>{locale.ui.home.colWarExp}</th>
                    <th>{locale.ui.home.colOpponent}</th>
                  </>
                )}
              </tr>
            </thead>
            <tbody>{renderIslandRows(normalIslands)}</tbody>
          </table>

          {bfIslands.length > 0 && (
            <>
              <h2>{locale.ui.home.bfHeading}</h2>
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
                    {isDetail && (
                      <>
                        <th>{locale.ui.home.colProtection}</th>
                        <th>{locale.ui.home.colOwner}</th>
                        <th>{locale.ui.home.colWeather}</th>
                        <th>{locale.ui.home.colMonsters}</th>
                        <th>{locale.ui.home.colWarExp}</th>
                        <th>{locale.ui.home.colOpponent}</th>
                      </>
                    )}
                  </tr>
                </thead>
                <tbody>{renderIslandRows(bfIslands)}</tbody>
              </table>
            </>
          )}

          <hr />
        </>
      )}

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
          <div>
            {locale.code === "ja"
              ? "オーナー名（省略可）"
              : "Owner Name (optional)"}
          </div>
          <input
            type="text"
            maxLength={40}
            value={newOwnerName}
            onChange={(e) => setNewOwnerName(e.target.value)}
          />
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
        <div>
          {locale.code === "ja"
            ? "オーナー名を変更する場合のみ入力"
            : "New Owner Name (optional)"}
        </div>
        <input
          type="text"
          name="ownername"
          maxLength={40}
          value={changeOwnerName}
          onChange={(e) => setChangeOwnerName(e.target.value)}
        />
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
