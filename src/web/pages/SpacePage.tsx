import {
  type FormEvent,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";
import { Link } from "react-router";
import { lands as Lands } from "../../core/lands";
import { parseBbsLine } from "../components/LocalBbs";
import { SubmapGrid } from "../components/SubmapGrid";
import { useI18n } from "../i18n/I18nContext";
import { apiClient } from "../lib/api";

interface SpaceData {
  spaceMap: {
    size: number;
    grid: Array<Array<{ kind: number; value: number; nation?: number }>>;
    bbs: string[];
  };
  solarFlareTurn?: number;
  topIds: number[];
  stats?: {
    area?: number;
    pop?: number;
    farm?: number;
    factory?: number;
  };
  islands: Array<{
    id: number;
    name: string;
    satellites: number[];
    spaceDissatisfaction: number;
  }>;
  turn: number;
}

export function SpacePage() {
  const { locale, localeCode } = useI18n();
  const isJa = localeCode === "ja";
  const [data, setData] = useState<SpaceData | null>(null);
  const [bbsName, setBbsName] = useState("");
  const [bbsMessage, setBbsMessage] = useState("");

  const load = useCallback(async () => {
    const res = await apiClient.api.space.$get();
    if (res.ok) {
      setData((await res.json()) as SpaceData);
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

    return {
      area: data.stats?.area ?? area,
      pop: data.stats?.pop ?? pop,
      farm: data.stats?.farm ?? farm,
      factory: data.stats?.factory ?? factory,
      occupancy,
    };
  }, [data]);

  async function handlePostBbs(e: FormEvent) {
    e.preventDefault();
    if (!bbsName.trim() || !bbsMessage.trim()) return;
    const res = await apiClient.api.space.bbs.$post({
      json: { name: bbsName, message: bbsMessage },
    });
    if (res.ok) {
      const json = (await res.json()) as { bbs: string[] };
      setBbsMessage("");
      setData((prev) =>
        prev
          ? { ...prev, spaceMap: { ...prev.spaceMap, bbs: json.bbs } }
          : prev,
      );
    }
  }

  if (!data || !spaceStats) {
    return <div>{locale.ui.loading}</div>;
  }

  const size = data.spaceMap.size;
  const topSet = new Set(data.topIds);
  const islandNameMap = new Map(data.islands.map((i) => [i.id, i.name]));

  const solarText =
    typeof data.solarFlareTurn === "number" && data.solarFlareTurn > 0
      ? data.solarFlareTurn <= data.turn
        ? isJa
          ? "太陽風発生中（宇宙施設・衛星に注意）"
          : "Solar Wind Active"
        : isJa
          ? `あと ${data.solarFlareTurn - data.turn} ターン (Turn ${data.solarFlareTurn})`
          : `In ${data.solarFlareTurn - data.turn} turns (Turn ${data.solarFlareTurn})`
      : isJa
        ? "通常"
        : "Normal";

  const sortedIslands = [...data.islands].sort((a, b) => {
    const occA = spaceStats.occupancy.get(a.id)?.total ?? 0;
    const occB = spaceStats.occupancy.get(b.id)?.total ?? 0;
    return occB - occA || a.id - b.id;
  });

  const formattedBbs = data.spaceMap.bbs
    .map((line, idx) => ({ raw: line, parsed: parseBbsLine(line), idx }))
    .filter((item) => item.raw && item.raw !== "0>>");

  return (
    <div className="p-2 space-y-3">
      <h1>
        {locale.ui.layout.spaceMap} (Turn {data.turn})
      </h1>

      <table className="text-xs">
        <thead>
          <tr>
            <th>{isJa ? "ターン" : "Turn"}</th>
            <th>{isJa ? "開発面積" : "Developed Area"}</th>
            <th>{isJa ? "宇宙人口" : "Space Pop"}</th>
            <th>{isJa ? "農場規模" : "Space Farm"}</th>
            <th>{isJa ? "工場規模" : "Space Factory"}</th>
            <th>{isJa ? "太陽風予報" : "Solar Wind"}</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>T{data.turn}</td>
            <td>{spaceStats.area} Hex</td>
            <td>{locale.format.popWithUnit(spaceStats.pop)}</td>
            <td>{locale.format.scale(spaceStats.farm)}</td>
            <td>{locale.format.scale(spaceStats.factory)}</td>
            <td>{solarText}</td>
          </tr>
        </tbody>
      </table>

      <SubmapGrid
        variant="space"
        size={size}
        grid={data.spaceMap.grid}
        islandNameMap={islandNameMap}
        topOwnerIds={topSet}
      />

      {sortedIslands.length > 0 && (
        <div className="my-3">
          <h2>{isJa ? "島別宇宙占有状況" : "Island Space Occupancy"}</h2>
          <table className="text-xs">
            <thead>
              <tr>
                <th>{locale.ui.home.colIsland}</th>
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
                return (
                  <tr key={`sp-isl-${isl.id}`}>
                    <td>
                      {topSet.has(isl.id) ? "★ " : ""}
                      <Link to={`/island/${isl.id}`} className="underline">
                        {locale.format.islandName(isl.name)}
                      </Link>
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

      <hr className="my-3" />
      <h2>{isJa ? "宇宙掲示板" : "Space BBS"}</h2>
      <form onSubmit={handlePostBbs} className="space-x-2 mb-2">
        <input
          type="text"
          placeholder={locale.ui.bbs.nameCol}
          value={bbsName}
          onChange={(e) => setBbsName(e.target.value)}
        />
        <input
          type="text"
          placeholder={locale.ui.bbs.messageCol}
          value={bbsMessage}
          onChange={(e) => setBbsMessage(e.target.value)}
        />
        <button type="submit" className="classic-btn">
          {locale.ui.bbs.postButton}
        </button>
      </form>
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
              {parsed ? (
                <span>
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
