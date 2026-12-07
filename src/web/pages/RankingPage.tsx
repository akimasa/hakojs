import { useEffect, useState } from "react";
import { Link } from "react-router";
import type { Land } from "../../core/Island";
import { IslandMap } from "../components/IslandMap";
import { useI18n } from "../i18n/I18nContext";
import {
  apiClient,
  ensureSettings,
  type IslandNameItem,
  type SummarySettings,
} from "../lib/api";

interface MonsterKillRow {
  id: number;
  name: string;
  count: number;
  points?: number;
  breakdown?: Record<string, number>;
}

interface PrizeMoneyDetail {
  id: number;
  name?: string;
  total: number;
  breakdown?: Record<string, number>;
}

interface ShipSinkDetail {
  id: number;
  name?: string;
  count: number;
  points?: number;
  breakdown?: Record<string, number>;
}

interface RankingData {
  monsterKills: MonsterKillRow[];
  vprizes: Array<{
    id: number;
    name: string;
    vprizes?: number[];
    total: number;
    rankPoint: number;
  }>;
  maxPop: Array<{ id: number; name: string; pop: number; turn: number }>;
  prizeMoney?: Record<number, number>;
  prizeMoneyDetails?: PrizeMoneyDetail[];
  shipSinks?: Record<number, number>;
  shipSinkDetails?: ShipSinkDetail[];
}

interface TournamentMatchRecord {
  turn: number;
  phase: string;
  winnerId: number;
  winnerName: string;
  loserId: number;
  loserName: string;
}

interface TournamentFightData {
  phase: string;
  round: number;
  logs: string[];
  matchRecords: TournamentMatchRecord[];
  loserMapIds: number[];
}

interface FightMapSnap {
  islandId: number;
  islandName: string;
  turn: number;
  phase: string;
  lands: Land[][];
}

const VPRIZE_NAMES_JA = [
  "農業王",
  "工業王",
  "商業王",
  "水産王",
  "森林王",
  "ミサイル王",
  "ハリボテ王",
  "怪獣王",
  "石油王",
  "災害王",
  "船舶王",
  "記念碑王",
  "宇宙王",
  "園芸王",
] as const;

const VPRIZE_NAMES_EN = [
  "Farm",
  "Industry",
  "Commerce",
  "Fishery",
  "Forest",
  "Missile",
  "Decoy",
  "Monster",
  "Oil",
  "Disaster",
  "Ship",
  "Monument",
  "Space",
  "Garden",
] as const;

function formatBreakdown(breakdown?: Record<string, number>): string {
  if (!breakdown) return "-";
  const parts = Object.entries(breakdown)
    .filter(([, v]) => v > 0)
    .map(([k, v]) => `${k}:${v}`);
  return parts.length > 0 ? parts.join(", ") : "-";
}

export function RankingPage() {
  const { locale, localeCode } = useI18n();
  const isJa = localeCode === "ja";
  const [data, setData] = useState<RankingData | null>(null);
  const [fights, setFights] = useState<TournamentFightData | null>(null);
  const [selectedMap, setSelectedMap] = useState<FightMapSnap | null>(null);
  const [mapSettings, setMapSettings] = useState<SummarySettings | null>(null);
  const [islands, setIslands] = useState<IslandNameItem[]>([]);

  useEffect(() => {
    async function load() {
      const [res, namesRes] = await Promise.all([
        apiClient.api.ranking.$get(),
        apiClient.api.islands.names.$get(),
      ]);
      if (res.ok) {
        setData((await res.json()) as RankingData);
      }
      if (namesRes.ok) {
        setIslands((await namesRes.json()) as IslandNameItem[]);
      }
      const s = await ensureSettings();
      setMapSettings(s);
      const fightsRes = await fetch("/api/tournament/fights");
      if (fightsRes.ok) {
        setFights((await fightsRes.json()) as TournamentFightData);
      }
    }
    void load();
  }, []);

  if (!data) return <div>{locale.ui.loading}</div>;

  const islandNameOf = (id: number, fallbackName?: string) => {
    if (fallbackName) return locale.format.islandName(fallbackName);
    const found = islands.find((i) => i.id === id);
    return found ? locale.format.islandName(found.name) : `#${id}`;
  };

  const hasMonsterPoints = data.monsterKills.some(
    (r) => r.points !== undefined,
  );
  const hasMonsterBreakdown = data.monsterKills.some(
    (r) => r.breakdown && Object.keys(r.breakdown).length > 0,
  );
  const monsterKillsSorted = [...data.monsterKills].sort(
    (a, b) => (b.points ?? 0) - (a.points ?? 0) || b.count - a.count,
  );

  const vprizesSorted = [...data.vprizes].sort(
    (a, b) => b.total - a.total || b.rankPoint - a.rankPoint,
  );

  const maxPopSorted = [...data.maxPop].sort((a, b) => b.pop - a.pop);

  const prizeMoneyRows: PrizeMoneyDetail[] = data.prizeMoneyDetails
    ? [...data.prizeMoneyDetails].sort((a, b) => b.total - a.total)
    : Object.entries(data.prizeMoney ?? {})
        .map(([id, amount]) => ({ id: Number(id), total: amount }))
        .sort((a, b) => b.total - a.total);
  const hasPrizeBreakdown = prizeMoneyRows.some(
    (r) => r.breakdown && Object.keys(r.breakdown).length > 0,
  );

  const shipSinkRows: ShipSinkDetail[] = data.shipSinkDetails
    ? [...data.shipSinkDetails].sort(
        (a, b) => (b.points ?? 0) - (a.points ?? 0) || b.count - a.count,
      )
    : Object.entries(data.shipSinks ?? {})
        .map(([id, count]) => ({ id: Number(id), count }))
        .sort((a, b) => b.count - a.count);
  const hasShipPoints = shipSinkRows.some((r) => r.points !== undefined);
  const hasShipBreakdown = shipSinkRows.some(
    (r) => r.breakdown && Object.keys(r.breakdown).length > 0,
  );

  const vprizeLabels = isJa ? VPRIZE_NAMES_JA : VPRIZE_NAMES_EN;

  return (
    <div className="p-2 space-y-4">
      <h1>{locale.ui.layout.ranking}</h1>

      <section>
        <h2>{isJa ? "1. 怪獣撃退ランキング" : "1. Monster Kills"}</h2>
        <table>
          <thead>
            <tr>
              <th>#</th>
              <th>{locale.ui.home.colIsland}</th>
              {hasMonsterPoints && <th>{isJa ? "ポイント" : "Points"}</th>}
              <th>{isJa ? "撃退種数" : "Species Defeated"}</th>
              {hasMonsterBreakdown && <th>{isJa ? "内訳" : "Breakdown"}</th>}
            </tr>
          </thead>
          <tbody>
            {monsterKillsSorted.map((r, idx) => (
              <tr key={`mk-${r.id}`}>
                <td>{idx + 1}</td>
                <td>
                  <Link to={`/island/${r.id}`}>
                    {locale.format.islandName(r.name)}
                  </Link>
                </td>
                {hasMonsterPoints && (
                  <td className="font-mono">{r.points ?? 0}</td>
                )}
                <td>{r.count}</td>
                {hasMonsterBreakdown && (
                  <td className="text-xs">{formatBreakdown(r.breakdown)}</td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section>
        <h2>
          {isJa
            ? "2. 部門賞・順位点ランキング"
            : "2. Department Prizes & Rank Points"}
        </h2>
        <div className="overflow-x-auto">
          <table className="text-xs">
            <thead>
              <tr>
                <th>#</th>
                <th>{locale.ui.home.colIsland}</th>
                <th>{isJa ? "部門賞計" : "Total"}</th>
                <th>{locale.ui.header.rankPoint}</th>
                {vprizeLabels.map((label, idx) => (
                  <th key={`vph-${idx}`} className="whitespace-nowrap">
                    <span className="inline-flex items-center gap-0.5">
                      <img
                        src={`/img/Vprize${idx + 1}.gif`}
                        alt={label}
                        width={16}
                        height={16}
                        onError={(e) => {
                          e.currentTarget.style.display = "none";
                        }}
                      />
                      <span>{label}</span>
                    </span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {vprizesSorted.map((r, idx) => (
                <tr key={`vp-${r.id}`}>
                  <td>{idx + 1}</td>
                  <td className="whitespace-nowrap">
                    <Link to={`/island/${r.id}`}>
                      {locale.format.islandName(r.name)}
                    </Link>
                  </td>
                  <td className="font-bold">{r.total}</td>
                  <td>{r.rankPoint}</td>
                  {vprizeLabels.map((_, pIdx) => {
                    const cnt = r.vprizes?.[pIdx] ?? 0;
                    return (
                      <td
                        key={`vp-${r.id}-${pIdx}`}
                        className={
                          cnt > 0 ? "center font-bold" : "center text-[#999999]"
                        }
                      >
                        {cnt}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section>
        <h2>{isJa ? "3. 獲得賞金ランキング" : "3. Prize Money"}</h2>
        {prizeMoneyRows.length === 0 ? (
          <p>{locale.ui.noRecords}</p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>#</th>
                <th>{locale.ui.home.colIsland}</th>
                <th>{isJa ? "累計賞金" : "Total Prize Money"}</th>
                {hasPrizeBreakdown && <th>{isJa ? "内訳" : "Breakdown"}</th>}
              </tr>
            </thead>
            <tbody>
              {prizeMoneyRows.map((r, idx) => (
                <tr key={`pm-${r.id}`}>
                  <td>{idx + 1}</td>
                  <td>
                    <Link to={`/island/${r.id}`}>
                      {islandNameOf(r.id, r.name)}
                    </Link>
                  </td>
                  <td>{locale.format.money(r.total)}</td>
                  {hasPrizeBreakdown && (
                    <td className="text-xs">{formatBreakdown(r.breakdown)}</td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section>
        <h2>{isJa ? "4. 艦船撃沈ランキング" : "4. Ships Sunk"}</h2>
        {shipSinkRows.length === 0 ? (
          <p>{locale.ui.noRecords}</p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>#</th>
                <th>{locale.ui.home.colIsland}</th>
                {hasShipPoints && <th>{isJa ? "ポイント" : "Points"}</th>}
                <th>{isJa ? "撃沈数" : "Sunk"}</th>
                {hasShipBreakdown && <th>{isJa ? "内訳" : "Breakdown"}</th>}
              </tr>
            </thead>
            <tbody>
              {shipSinkRows.map((r, idx) => (
                <tr key={`ss-${r.id}`}>
                  <td>{idx + 1}</td>
                  <td>
                    <Link to={`/island/${r.id}`}>
                      {islandNameOf(r.id, r.name)}
                    </Link>
                  </td>
                  {hasShipPoints && (
                    <td className="font-mono">{r.points ?? 0}</td>
                  )}
                  <td>{r.count}</td>
                  {hasShipBreakdown && (
                    <td className="text-xs">{formatBreakdown(r.breakdown)}</td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section>
        <h2>{isJa ? "5. 歴代最大人口ランキング" : "5. All-Time Max Pop"}</h2>
        {maxPopSorted.length === 0 ? (
          <p>{locale.ui.noRecords}</p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>#</th>
                <th>{locale.ui.home.colIsland}</th>
                <th>{locale.ui.home.colPop}</th>
                <th>Turn</th>
              </tr>
            </thead>
            <tbody>
              {maxPopSorted.map((r, idx) => (
                <tr key={`mp-${r.id}`}>
                  <td>{idx + 1}</td>
                  <td>{locale.format.islandName(r.name)}</td>
                  <td>{locale.format.popWithUnit(r.pop)}</td>
                  <td>T{r.turn}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section>
        <h2>
          {isJa
            ? "6. トーナメント対戦記録（FightView）"
            : "6. Tournament Fight Log"}
        </h2>
        {!fights || fights.matchRecords.length === 0 ? (
          <p>{locale.ui.noRecords}</p>
        ) : (
          <>
            <table>
              <thead>
                <tr>
                  <th>Turn</th>
                  <th>{isJa ? "フェーズ" : "Phase"}</th>
                  <th>{isJa ? "勝者" : "Winner"}</th>
                  <th>{isJa ? "敗者（マップ閲覧）" : "Loser (View Map)"}</th>
                </tr>
              </thead>
              <tbody>
                {fights.matchRecords.map((m, idx) => (
                  <tr key={`tf-${m.turn}-${m.loserId}-${idx}`}>
                    <td>T{m.turn}</td>
                    <td>{m.phase}</td>
                    <td>{locale.format.islandName(m.winnerName)}</td>
                    <td>
                      {fights.loserMapIds.includes(m.loserId) ? (
                        <button
                          type="button"
                          onClick={() => {
                            fetch(`/api/tournament/fight-map/${m.loserId}`)
                              .then((r) => (r.ok ? r.json() : null))
                              .then((snap) => {
                                if (snap) setSelectedMap(snap as FightMapSnap);
                              })
                              .catch(() => {});
                          }}
                        >
                          {locale.format.islandName(m.loserName)}
                        </button>
                      ) : (
                        locale.format.islandName(m.loserName)
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {selectedMap && mapSettings && (
              <div style={{ marginTop: "1rem" }}>
                <h3>
                  {isJa
                    ? `敗戦時マップ: ${selectedMap.islandName} (T${selectedMap.turn} / ${selectedMap.phase})`
                    : `Defeat Map: ${selectedMap.islandName} (T${selectedMap.turn} / ${selectedMap.phase})`}
                </h3>
                <IslandMap lands={selectedMap.lands} settings={mapSettings} />
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
}
