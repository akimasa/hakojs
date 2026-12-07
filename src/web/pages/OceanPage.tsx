import {
  type FormEvent,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";
import { Link, useNavigate } from "react-router";
import { lands as Lands } from "../../core/lands";
import { parseBbsLine } from "../components/LocalBbs";
import { SubmapGrid } from "../components/SubmapGrid";
import { useI18n } from "../i18n/I18nContext";
import { apiClient } from "../lib/api";

interface OceanData {
  oceanMap: {
    size: number;
    grid: Array<Array<{ kind: number; value: number }>>;
    bbs: string[];
  };
  islands: Array<{ id: number; name: string }>;
  turn: number;
}

export function OceanPage() {
  const navigate = useNavigate();
  const { locale, localeCode } = useI18n();
  const isJa = localeCode === "ja";
  const [data, setData] = useState<OceanData | null>(null);
  const [bbsName, setBbsName] = useState("");
  const [bbsMessage, setBbsMessage] = useState("");

  const load = useCallback(async () => {
    const res = await apiClient.api.ocean.$get();
    if (res.ok) {
      setData((await res.json()) as OceanData);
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
    if (!bbsName.trim() || !bbsMessage.trim()) return;
    const res = await apiClient.api.ocean.bbs.$post({
      json: { name: bbsName, message: bbsMessage },
    });
    if (res.ok) {
      const json = (await res.json()) as { bbs: string[] };
      setBbsMessage("");
      setData((prev) =>
        prev
          ? { ...prev, oceanMap: { ...prev.oceanMap, bbs: json.bbs } }
          : prev,
      );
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
        grid={data.oceanMap.grid}
        islandNameMap={nameMap}
        isCellClickable={(cell) => cell.kind === Lands.OceanPlayer}
        onSelectCell={(_, __, cell) => {
          if (cell.kind === Lands.OceanPlayer) {
            navigate(`/island/${cell.value}`);
          }
        }}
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

      <hr className="my-3" />
      <h2>{isJa ? "海域掲示板" : "Ocean BBS"}</h2>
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
              key={`ocean-bbs-${idx}`}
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
