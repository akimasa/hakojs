import {
  type FormEvent,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";
import { Link, useNavigate } from "react-router";
import { lands as Lands } from "../../core/lands";
import { type BbsPostType, parseBbsLine } from "../components/LocalBbs";
import { LogList } from "../components/LogList";
import { MapStatsTable } from "../components/MapStatsTable";
import { SubmapGrid } from "../components/SubmapGrid";
import { useI18n } from "../i18n/I18nContext";
import { apiClient, type LogEntryDto } from "../lib/api";

interface OceanData {
  oceanMap: {
    size: number;
    grid: Array<Array<{ kind: number; value: number }>>;
    bbs: string[];
  };
  islands: Array<{ id: number; name: string }>;
  logs?: LogEntryDto[];
  turn: number;
}

function isOceanLog(entry: LogEntryDto): boolean {
  const text = entry.log ?? "";
  return (
    text.includes("海域") ||
    text.includes("海賊船") ||
    text.includes("幽霊船") ||
    text.includes("宝船") ||
    text.includes("艦") ||
    text.includes("船") ||
    text.includes("海竜") ||
    text.includes("流氷")
  );
}

export function OceanPage() {
  const navigate = useNavigate();
  const { locale, localeCode, resolveApiError } = useI18n();
  const isJa = localeCode === "ja";
  const [data, setData] = useState<OceanData | null>(null);
  const [recentLogs, setRecentLogs] = useState<LogEntryDto[]>([]);
  const [bbsName, setBbsName] = useState(
    () => localStorage.getItem("lbbs_name") ?? "",
  );
  const [bbsMessage, setBbsMessage] = useState("");
  const [bbsPostType, setBbsPostType] = useState<BbsPostType>("public");
  const [bbsIslandId, setBbsIslandId] = useState(
    () => localStorage.getItem("islandid") ?? "",
  );
  const [bbsPassword, setBbsPassword] = useState(
    () => localStorage.getItem("password") ?? "",
  );
  const [deleteIdx, setDeleteIdx] = useState(0);
  const [bbsStatus, setBbsStatus] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [res, logsRes] = await Promise.all([
      apiClient.api.ocean.$get(),
      apiClient.api.history.logs.$post({ json: {} }),
    ]);
    if (res.ok) {
      const json = (await res.json()) as OceanData;
      setData(json);
      if (json.logs) {
        setRecentLogs(json.logs);
        return;
      }
    }
    if (logsRes.ok) {
      const lj = (await logsRes.json()) as { logs: LogEntryDto[] };
      setRecentLogs(lj.logs.filter(isOceanLog).slice(0, 20));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const oceanSummary = useMemo(() => {
    if (!data) return null;
    let uninhabited = 0;
    let monsters = 0;
    let ships = 0;
    const islandPositions = new Map<number, { x: number; y: number }>();

    for (let x = 0; x < data.oceanMap.grid.length; x++) {
      const row = data.oceanMap.grid[x];
      if (!row) continue;
      for (let y = 0; y < row.length; y++) {
        const cell = row[y];
        if (!cell) continue;
        if (cell.kind === Lands.OceanIsland) {
          uninhabited++;
        } else if (cell.kind === Lands.OceanPlayer) {
          islandPositions.set(cell.value, { x, y });
        } else if (
          cell.kind === Lands.OceanMonster ||
          cell.kind === Lands.Monster
        ) {
          monsters++;
        } else if (cell.kind >= 101 && cell.kind <= 116) {
          ships++;
        }
      }
    }

    return {
      playerCount: islandPositions.size,
      uninhabited,
      monsters,
      ships,
      islandPositions,
    };
  }, [data]);

  async function handlePostBbs(e: FormEvent) {
    e.preventDefault();
    const effectiveName =
      bbsPostType === "anon" && !bbsName.trim()
        ? isJa
          ? "匿名"
          : "Anon"
        : bbsName.trim();
    if (!effectiveName || !bbsMessage.trim()) return;
    setBbsStatus(null);
    const parsedIslandId = Number.parseInt(bbsIslandId, 10);
    const res = await fetch("/api/ocean/bbs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: effectiveName,
        message: bbsMessage,
        postType: bbsPostType,
        foreignerId:
          !Number.isNaN(parsedIslandId) && parsedIslandId > 0
            ? parsedIslandId
            : undefined,
        password: bbsPassword || undefined,
      }),
    });
    const body = (await res.json().catch(() => ({}))) as {
      bbs?: string[];
      errCode?: string;
      err?: string;
    };
    if (res.ok && body.bbs) {
      if (bbsName.trim()) {
        localStorage.setItem("lbbs_name", bbsName.trim());
      }
      setBbsMessage("");
      setData((prev) =>
        prev
          ? { ...prev, oceanMap: { ...prev.oceanMap, bbs: body.bbs ?? [] } }
          : prev,
      );
      setBbsStatus(locale.ui.bbs.postedOk);
    } else {
      setBbsStatus(resolveApiError(body, locale.ui.bbs.postFailed));
    }
  }

  async function handleDeleteBbs() {
    setBbsStatus(null);
    const parsedIslandId = Number.parseInt(bbsIslandId, 10);
    const res = await fetch("/api/ocean/bbs/delete", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        index: deleteIdx,
        foreignerId:
          !Number.isNaN(parsedIslandId) && parsedIslandId > 0
            ? parsedIslandId
            : undefined,
        password: bbsPassword,
      }),
    });
    const body = (await res.json().catch(() => ({}))) as {
      bbs?: string[];
      errCode?: string;
      err?: string;
    };
    if (res.ok && body.bbs) {
      setData((prev) =>
        prev
          ? { ...prev, oceanMap: { ...prev.oceanMap, bbs: body.bbs ?? [] } }
          : prev,
      );
      setBbsStatus(locale.ui.bbs.deletedOk);
    } else {
      setBbsStatus(resolveApiError(body, locale.ui.bbs.deleteFailed));
    }
  }

  if (!data || !oceanSummary) {
    return <div>{locale.ui.loading}</div>;
  }

  const nameMap = new Map(data.islands.map((i) => [i.id, i.name]));
  const size = data.oceanMap.size;

  const formattedBbs = data.oceanMap.bbs
    .map((line, idx) => ({ raw: line, parsed: parseBbsLine(line), idx }))
    .filter((item) => item.raw && item.raw !== "0>>");

  return (
    <div className="p-2 space-y-3">
      <h1>
        {locale.ui.layout.oceanMap} (Turn {data.turn})
      </h1>

      <table className="text-xs">
        <thead>
          <tr>
            <th>{isJa ? "ターン" : "Turn"}</th>
            <th>{isJa ? "配置島数" : "Player Islands"}</th>
            <th>{isJa ? "無人島" : "Uninhabited"}</th>
            <th>{isJa ? "海域怪獣" : "Monsters"}</th>
            <th>{isJa ? "航行艦船" : "Ships"}</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>T{data.turn}</td>
            <td>{oceanSummary.playerCount}</td>
            <td>{oceanSummary.uninhabited}</td>
            <td>{oceanSummary.monsters}</td>
            <td>{oceanSummary.ships}</td>
          </tr>
        </tbody>
      </table>

      <SubmapGrid
        variant="ocean"
        size={size}
        turn={data.turn}
        grid={data.oceanMap.grid}
        islandNameMap={nameMap}
        isCellClickable={(cell) => cell.kind === Lands.OceanPlayer}
        onSelectCell={(_, __, cell) => {
          if (cell.kind === Lands.OceanPlayer) {
            navigate(`/island/${cell.value}`);
          }
        }}
      />

      <MapStatsTable
        grid={data.oceanMap.grid}
        islandNameMap={nameMap}
        zeroNationLabel={isJa ? "無所属" : "Unclaimed"}
        resolveTerrainLabel={(cell) => locale.lands.name(cell.kind, cell.value)}
      />

      {data.islands.length > 0 && (
        <div className="my-3">
          <h2>{isJa ? "島別海域座標" : "Island Ocean Coordinates"}</h2>
          <table className="text-xs">
            <thead>
              <tr>
                <th>{locale.ui.home.colIsland}</th>
                <th>{isJa ? "海域座標" : "Ocean Coords"}</th>
              </tr>
            </thead>
            <tbody>
              {data.islands.map((isl) => {
                const pos = oceanSummary.islandPositions.get(isl.id);
                return (
                  <tr key={`oc-isl-${isl.id}`}>
                    <td>
                      <Link to={`/island/${isl.id}`} className="underline">
                        {locale.format.islandName(isl.name)}
                      </Link>
                    </td>
                    <td className="font-mono">
                      {pos ? `(${pos.x}, ${pos.y})` : "-"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {recentLogs.length > 0 && (
        <section className="my-3">
          <h2>{isJa ? "海域の近況" : "Recent Ocean Logs"}</h2>
          <LogList logs={recentLogs} />
        </section>
      )}

      <hr className="my-3" />
      <h2>{isJa ? "海域掲示板" : "Ocean BBS"}</h2>
      <form
        onSubmit={handlePostBbs}
        className="flex flex-wrap items-center gap-2 mb-2 text-xs"
      >
        <select
          value={bbsIslandId}
          onChange={(e) => setBbsIslandId(e.target.value)}
          aria-label={isJa ? "発言島" : "Island"}
        >
          <option value="">{isJa ? "(観光者)" : "(Visitor)"}</option>
          {data.islands.map((isl) => (
            <option key={`oc-bbs-isl-${isl.id}`} value={String(isl.id)}>
              {locale.format.islandName(isl.name)}
            </option>
          ))}
        </select>
        <input
          type="password"
          placeholder={locale.ui.loginPage.passwordField}
          value={bbsPassword}
          onChange={(e) => setBbsPassword(e.target.value)}
          className="w-28"
        />
        <select
          value={bbsPostType}
          onChange={(e) => setBbsPostType(e.target.value as BbsPostType)}
          aria-label={isJa ? "種別" : "Type"}
        >
          <option value="public">{isJa ? "公開" : "Public"}</option>
          <option value="anon">{isJa ? "匿名" : "Anonymous"}</option>
        </select>
        <input
          type="text"
          placeholder={locale.ui.bbs.nameCol}
          value={bbsName}
          onChange={(e) => setBbsName(e.target.value)}
          className="w-28"
        />
        <input
          type="text"
          placeholder={locale.ui.bbs.messageCol}
          value={bbsMessage}
          onChange={(e) => setBbsMessage(e.target.value)}
          className="w-60"
        />
        <button type="submit" className="classic-btn">
          {locale.ui.bbs.postButton}
        </button>
        {formattedBbs.length > 0 && (
          <span className="inline-flex items-center gap-1 ml-2">
            <select
              value={deleteIdx}
              onChange={(e) => setDeleteIdx(Number(e.target.value))}
              aria-label={isJa ? "削除行番号" : "Delete row"}
            >
              {formattedBbs.map((item) => (
                <option key={`oc-del-${item.idx}`} value={item.idx}>
                  #{item.idx + 1}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="classic-btn"
              onClick={() => void handleDeleteBbs()}
            >
              {locale.ui.bbs.deleteButton}
            </button>
          </span>
        )}
      </form>
      {bbsStatus && <div className="text-xs my-1">{bbsStatus}</div>}
      <div className="space-y-1 text-sm">
        {formattedBbs.length === 0 ? (
          <div className="text-xs text-[#666666]">
            {locale.ui.bbs.emptyEntry}
          </div>
        ) : (
          formattedBbs.map(({ raw, parsed, idx }) => (
            <div
              key={`ocean-bbs-${idx}`}
              className="border-b border-[#ddeeee] py-0.5"
            >
              <span className="text-xs font-mono text-[#666666] mr-1.5">
                [{idx + 1}]
              </span>
              {parsed ? (
                <span>
                  {parsed.postType === "anon" && (
                    <span className="mr-1 text-xs px-1 bg-[#e2e8f0] text-[#334155] rounded">
                      {isJa ? "匿名" : "Anon"}
                    </span>
                  )}
                  <span
                    className={
                      parsed.isOwner
                        ? "font-bold text-[#1d4ed8]"
                        : "font-semibold"
                    }
                  >
                    {parsed.name}
                  </span>
                  {" > "}
                  <span>{parsed.message}</span>
                  {parsed.speakerName && (
                    <span className="ml-1.5 text-xs text-[#666666]">
                      (
                      {parsed.speakerIslandId > 0 ? (
                        <Link
                          to={`/island/${parsed.speakerIslandId}`}
                          className="underline"
                        >
                          {parsed.speakerName}
                        </Link>
                      ) : (
                        parsed.speakerName
                      )}
                      )
                    </span>
                  )}
                </span>
              ) : (
                <span>{raw}</span>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
}
