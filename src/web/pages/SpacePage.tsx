import {
  type FormEvent,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";
import { Link, useSearchParams } from "react-router";
import { lands as Lands } from "../../core/lands";
import { type BbsPostType, parseBbsLine } from "../components/LocalBbs";
import { LogList } from "../components/LogList";
import { MapStatsTable } from "../components/MapStatsTable";
import { SubmapGrid } from "../components/SubmapGrid";
import { useI18n } from "../i18n/I18nContext";
import { apiClient, type LogEntryDto } from "../lib/api";

export interface SpaceIslandInfo {
  id: number;
  name: string;
  satellites: number[];
  spaceDissatisfaction: number;
  spaceScore?: number;
}

export interface SpaceData {
  spaceMap: {
    size: number;
    grid: Array<
      Array<{
        kind: number;
        value: number;
        value2?: number;
        nation?: number;
        dis?: number;
      }>
    >;
    bbs: string[];
    food?: number;
    foodP?: number;
    foodC?: number;
    area?: number;
    pop?: number;
    farm?: number;
    factory?: number;
  };
  solarFlareTurn?: number;
  topIds: number[];
  stats?: {
    area?: number;
    pop?: number;
    farm?: number;
    factory?: number;
    food?: number;
    foodP?: number;
    foodC?: number;
  };
  islands: SpaceIslandInfo[];
  logs?: LogEntryDto[];
  turn: number;
  baseLevelUp?: number[];
}

export interface SpaceTopRankEntry {
  rank: number;
  id: number;
  name: string;
  score: number;
}

/**
 * Perl hako-map.cgi:912-943: 宇宙資産 1〜5位バー用の5枠を構築する。
 */
export function buildSpaceTop5(
  islands: SpaceIslandInfo[],
  topIds: number[],
  occupancyTotals: ReadonlyMap<number, number>,
): Array<SpaceTopRankEntry | null> {
  const scored = islands
    .map((isl) => ({
      id: isl.id,
      name: isl.name,
      score: isl.spaceScore ?? occupancyTotals.get(isl.id) ?? 0,
    }))
    .filter((item) => item.score > 0 || topIds.includes(item.id))
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      const ia = topIds.indexOf(a.id);
      const ib = topIds.indexOf(b.id);
      if (ia !== -1 && ib !== -1) return ia - ib;
      if (ia !== -1) return -1;
      if (ib !== -1) return 1;
      return a.id - b.id;
    });

  return Array.from({ length: 5 }, (_, idx) => {
    const entry = scored[idx];
    if (!entry) return null;
    return {
      rank: idx + 1,
      id: entry.id,
      name: entry.name,
      score: entry.score,
    };
  });
}

function isSpaceLog(entry: LogEntryDto): boolean {
  const text = entry.log ?? "";
  return (
    text.includes("宇宙") ||
    text.includes("衛星") ||
    text.includes("太陽風") ||
    text.includes("ロケット") ||
    text.includes("スペース")
  );
}

export function SpacePage() {
  const { locale, localeCode, resolveApiError } = useI18n();
  const isJa = localeCode === "ja";
  const [searchParams, setSearchParams] = useSearchParams();
  const [data, setData] = useState<SpaceData | null>(null);
  const [summaryBaseLevelUp, setSummaryBaseLevelUp] = useState<
    number[] | undefined
  >(undefined);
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

  const highlightParam = Number.parseInt(searchParams.get("space") ?? "", 10);
  const highlightedIslandId =
    !Number.isNaN(highlightParam) && highlightParam > 0 ? highlightParam : null;
  const parsedOwnId = Number.parseInt(bbsIslandId, 10);
  const ownIslandId =
    !Number.isNaN(parsedOwnId) && parsedOwnId > 0 ? parsedOwnId : null;

  const load = useCallback(async () => {
    const [res, logsRes, summaryRes] = await Promise.all([
      apiClient.api.space.$get(),
      apiClient.api.history.logs.$post({ json: {} }),
      apiClient.api.islands.$get(),
    ]);
    if (summaryRes.ok) {
      const summary = await summaryRes.json();
      if (Array.isArray(summary.settings?.baseLevelUp)) {
        setSummaryBaseLevelUp(summary.settings.baseLevelUp);
      }
    }
    if (res.ok) {
      const json = (await res.json()) as SpaceData;
      setData(json);
      if (json.logs) {
        setRecentLogs(json.logs);
        return;
      }
    }
    if (logsRes.ok) {
      const lj = (await logsRes.json()) as { logs: LogEntryDto[] };
      setRecentLogs(lj.logs.filter(isSpaceLog).slice(0, 20));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const spaceStats = useMemo(() => {
    if (!data) return null;
    let area = 0;
    let pop = 0;
    let farm = 0;
    let factory = 0;
    const occupancy = new Map<
      number,
      {
        total: number;
        unit: number;
        city: number;
        farm: number;
        factory: number;
        base: number;
        defence: number;
        satellite: number;
      }
    >();

    for (const row of data.spaceMap.grid) {
      for (const cell of row) {
        if (!cell) continue;
        if (
          cell.kind === Lands.SpaceUnit ||
          cell.kind === Lands.SpaceCity ||
          cell.kind === Lands.SpaceFarm ||
          cell.kind === Lands.SpaceFactory ||
          cell.kind === Lands.SpaceBase ||
          cell.kind === Lands.SpaceDefence ||
          cell.kind === Lands.SpaceSatellite
        ) {
          area++;
        }
        if (cell.kind === Lands.SpaceCity) {
          pop += cell.value;
        } else if (cell.kind === Lands.SpaceFarm) {
          farm += cell.value;
        } else if (cell.kind === Lands.SpaceFactory) {
          factory += cell.value;
        }
        const owner = cell.nation ?? 0;
        if (owner > 0) {
          const rec = occupancy.get(owner) ?? {
            total: 0,
            unit: 0,
            city: 0,
            farm: 0,
            factory: 0,
            base: 0,
            defence: 0,
            satellite: 0,
          };
          rec.total++;
          if (cell.kind === Lands.SpaceUnit) rec.unit++;
          else if (cell.kind === Lands.SpaceCity) rec.city++;
          else if (cell.kind === Lands.SpaceFarm) rec.farm++;
          else if (cell.kind === Lands.SpaceFactory) rec.factory++;
          else if (cell.kind === Lands.SpaceBase) rec.base++;
          else if (cell.kind === Lands.SpaceDefence) rec.defence++;
          else if (cell.kind === Lands.SpaceSatellite) rec.satellite++;
          occupancy.set(owner, rec);
        }
      }
    }

    const occupancyTotals = new Map<number, number>();
    for (const [id, rec] of occupancy.entries()) {
      occupancyTotals.set(id, rec.total);
    }

    return {
      area: data.stats?.area ?? data.spaceMap.area ?? area,
      pop: data.stats?.pop ?? data.spaceMap.pop ?? pop,
      farm: data.stats?.farm ?? data.spaceMap.farm ?? farm,
      factory: data.stats?.factory ?? data.spaceMap.factory ?? factory,
      food: data.stats?.food ?? data.spaceMap.food,
      foodP: data.stats?.foodP ?? data.spaceMap.foodP,
      foodC: data.stats?.foodC ?? data.spaceMap.foodC,
      occupancy,
      occupancyTotals,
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
    const res = await fetch("/api/space/bbs", {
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
          ? { ...prev, spaceMap: { ...prev.spaceMap, bbs: body.bbs ?? [] } }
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
    const res = await fetch("/api/space/bbs/delete", {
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
          ? { ...prev, spaceMap: { ...prev.spaceMap, bbs: body.bbs ?? [] } }
          : prev,
      );
      setBbsStatus(locale.ui.bbs.deletedOk);
    } else {
      setBbsStatus(resolveApiError(body, locale.ui.bbs.deleteFailed));
    }
  }

  if (!data || !spaceStats) {
    return <div>{locale.ui.loading}</div>;
  }

  const size = data.spaceMap.size;
  const topSet = new Set(data.topIds);
  const effectiveHighlightSet = highlightedIslandId
    ? new Set([highlightedIslandId])
    : topSet;
  const islandNameMap = new Map(data.islands.map((i) => [i.id, i.name]));
  const top5 = buildSpaceTop5(
    data.islands,
    data.topIds,
    spaceStats.occupancyTotals,
  );

  const isSolarWindActive =
    typeof data.solarFlareTurn === "number" &&
    data.solarFlareTurn > 0 &&
    data.solarFlareTurn <= data.turn;

  const solarText =
    typeof data.solarFlareTurn === "number" && data.solarFlareTurn > 0
      ? isSolarWindActive
        ? isJa
          ? "発生中"
          : "Active"
        : isJa
          ? `${data.solarFlareTurn}ターンから (あと${data.solarFlareTurn - data.turn}T)`
          : `From Turn ${data.solarFlareTurn} (in ${data.solarFlareTurn - data.turn}T)`
      : isJa
        ? "通常"
        : "Normal";

  const farmText =
    spaceStats.farm === 0
      ? isJa
        ? "保有せず"
        : "None"
      : locale.format.scale(spaceStats.farm);
  const factoryText =
    spaceStats.factory === 0
      ? isJa
        ? "保有せず"
        : "None"
      : locale.format.scale(spaceStats.factory);
  const foodText =
    spaceStats.food !== undefined
      ? spaceStats.food <= 0
        ? "0"
        : locale.format.food(spaceStats.food)
      : "-";

  const sortedIslands = [...data.islands].sort((a, b) => {
    const scoreA = a.spaceScore ?? spaceStats.occupancy.get(a.id)?.total ?? 0;
    const scoreB = b.spaceScore ?? spaceStats.occupancy.get(b.id)?.total ?? 0;
    return scoreB - scoreA || a.id - b.id;
  });

  const formattedBbs = data.spaceMap.bbs
    .map((line, idx) => ({ raw: line, parsed: parseBbsLine(line), idx }))
    .filter((item) => item.raw && item.raw !== "0>>");

  const toggleHighlight = (id: number) => {
    const next = new URLSearchParams(searchParams);
    if (highlightedIslandId === id) {
      next.delete("space");
    } else {
      next.set("space", String(id));
    }
    setSearchParams(next);
  };

  return (
    <div className="p-2 space-y-3">
      <h1>
        {locale.ui.layout.spaceMap} (Turn {data.turn})
      </h1>

      {isSolarWindActive && (
        <div className="p-2 border border-[#cc3333] bg-[#fff0f0] text-[#991b1b] text-xs font-bold">
          {isJa
            ? "⚠ 太陽風発生中！宇宙衛星の機能が停止し、宇宙施設に被害が発生する恐れがあります。"
            : "⚠ Solar Wind Active! Space satellites are disrupted and space facilities are at risk."}
        </div>
      )}

      <table className="text-xs">
        <thead>
          <tr>
            <th>{isJa ? "宇宙歴" : "Space Turn"}</th>
            <th>{isJa ? "開発面積" : "Developed Area"}</th>
            <th>{isJa ? "宇宙人口" : "Space Pop"}</th>
            <th>{isJa ? "農場規模" : "Space Farm"}</th>
            <th>{isJa ? "工場規模" : "Space Factory"}</th>
            <th>{isJa ? "残食料" : "Food Reserve"}</th>
            <th>{isJa ? "太陽風予報" : "Solar Wind"}</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>{isJa ? `${data.turn}ターン` : `T${data.turn}`}</td>
            <td>{spaceStats.area} Hex</td>
            <td>{locale.format.popWithUnit(spaceStats.pop)}</td>
            <td>{farmText}</td>
            <td>{factoryText}</td>
            <td>
              {foodText}
              {spaceStats.foodP !== undefined &&
              spaceStats.foodC !== undefined ? (
                <span className="text-[#666666] ml-1">
                  ({spaceStats.foodP - spaceStats.foodC >= 0 ? "+" : ""}
                  {spaceStats.foodP - spaceStats.foodC})
                </span>
              ) : null}
            </td>
            <td className={isSolarWindActive ? "font-bold text-[#cc3333]" : ""}>
              {solarText}
            </td>
          </tr>
        </tbody>
      </table>

      <div>
        <table className="text-xs">
          <thead>
            <tr>
              <th>{isJa ? "宇宙資産 1位" : "Space Assets #1"}</th>
              <th>{isJa ? "2位" : "#2"}</th>
              <th>{isJa ? "3位" : "#3"}</th>
              <th>{isJa ? "4位" : "#4"}</th>
              <th>{isJa ? "5位" : "#5"}</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              {top5.map((entry, idx) => (
                <td key={`space-top-${idx}`}>
                  {entry ? (
                    <button
                      type="button"
                      className={`underline bg-transparent border-0 p-0 cursor-pointer text-xs ${
                        highlightedIslandId === entry.id
                          ? "font-bold text-[#b45309]"
                          : "text-[#1d4ed8]"
                      }`}
                      onClick={() => toggleHighlight(entry.id)}
                    >
                      {locale.format.islandName(entry.name)}({entry.score})
                    </button>
                  ) : (
                    "-"
                  )}
                </td>
              ))}
            </tr>
          </tbody>
        </table>
        {highlightedIslandId && (
          <div className="text-xs mt-1 flex items-center gap-2">
            <span>
              {isJa
                ? `ハイライト中: ${locale.format.islandName(islandNameMap.get(highlightedIslandId) ?? `#${highlightedIslandId}`)}`
                : `Highlighting: ${locale.format.islandName(islandNameMap.get(highlightedIslandId) ?? `#${highlightedIslandId}`)}`}
            </span>
            <button
              type="button"
              className="classic-btn text-xs"
              onClick={() => {
                const next = new URLSearchParams(searchParams);
                next.delete("space");
                setSearchParams(next);
              }}
            >
              {isJa ? "解除" : "Clear"}
            </button>
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-3 text-xs mb-1">
        <span className="inline-flex items-center gap-1">
          <span className="inline-block w-3 h-3 ring-2 ring-inset ring-[#3399ff] bg-[#111133]" />
          {isJa ? "自島占有" : "Own"}
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="inline-block w-3 h-3 ring-2 ring-inset ring-[#ff5555] bg-[#111133]" />
          {isJa ? "指定島占有" : "Selected Island"}
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="inline-block w-3 h-3 ring-1 ring-inset ring-[#999999] bg-[#111133]" />
          {isJa ? "無所属施設" : "Neutral Facility"}
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="inline-block w-3 h-3 border border-[#444466] bg-[#111133]" />
          {isJa ? "虚無・地球" : "Void / Earth"}
        </span>
      </div>

      <SubmapGrid
        variant="space"
        size={size}
        grid={data.spaceMap.grid}
        islandNameMap={islandNameMap}
        ownIslandId={ownIslandId}
        highlightedIslandId={highlightedIslandId}
        topOwnerIds={highlightedIslandId ? undefined : effectiveHighlightSet}
        baseLevelUp={summaryBaseLevelUp ?? data.baseLevelUp}
      />

      <MapStatsTable
        grid={data.spaceMap.grid}
        islandNameMap={islandNameMap}
        zeroNationLabel={isJa ? "無所属" : "Unclaimed"}
        resolveTerrainLabel={(cell) =>
          cell.kind === Lands.Sea
            ? isJa
              ? "虚無"
              : "Void"
            : locale.lands.name(cell.kind, cell.value)
        }
      />

      {sortedIslands.length > 0 && (
        <div className="my-3">
          <h2>{isJa ? "島別宇宙占有状況" : "Island Space Occupancy"}</h2>
          <table className="text-xs">
            <thead>
              <tr>
                <th>{locale.ui.home.colIsland}</th>
                <th>{isJa ? "宇宙資産" : "Score"}</th>
                <th>{isJa ? "占有数" : "Cells"}</th>
                <th>{isJa ? "都市/農/工" : "City/Farm/Fact"}</th>
                <th>{isJa ? "基地/防衛" : "Base/Def"}</th>
                <th>{isJa ? "衛星 (5)" : "Satellites (5)"}</th>
                <th>{isJa ? "不満度" : "Dissatisfaction"}</th>
              </tr>
            </thead>
            <tbody>
              {sortedIslands.map((isl) => {
                const occ = spaceStats.occupancy.get(isl.id);
                const isSelected = highlightedIslandId === isl.id;
                return (
                  <tr
                    key={`sp-isl-${isl.id}`}
                    className={isSelected ? "bg-[#fef3c7]" : undefined}
                  >
                    <td>
                      {topSet.has(isl.id) ? "★ " : ""}
                      <Link to={`/island/${isl.id}`} className="underline">
                        {locale.format.islandName(isl.name)}
                      </Link>
                    </td>
                    <td className="font-mono">
                      {isl.spaceScore ?? occ?.total ?? 0}
                    </td>
                    <td className="font-mono">{occ?.total ?? 0}</td>
                    <td className="font-mono">
                      {occ
                        ? `${occ.city} / ${occ.farm} / ${occ.factory}`
                        : "0 / 0 / 0"}
                    </td>
                    <td className="font-mono">
                      {occ ? `${occ.base} / ${occ.defence}` : "0 / 0"}
                    </td>
                    <td className="font-mono">{isl.satellites.join(" / ")}</td>
                    <td>{isl.spaceDissatisfaction}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {recentLogs.length > 0 && (
        <section className="my-3">
          <h2>{isJa ? "宇宙の近況" : "Recent Space Logs"}</h2>
          <LogList logs={recentLogs} />
        </section>
      )}

      <hr className="my-3" />
      <h2>{isJa ? "宇宙掲示板" : "Space BBS"}</h2>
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
            <option key={`sp-bbs-isl-${isl.id}`} value={String(isl.id)}>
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
                <option key={`sp-del-${item.idx}`} value={item.idx}>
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
              key={`space-bbs-${idx}`}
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
