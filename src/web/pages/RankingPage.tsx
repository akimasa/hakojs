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

interface RankingData {
  monsterKills: Array<{ id: number; name: string; count: number }>;
  vprizes: Array<{
    id: number;
    name: string;
    vprizes?: number[];
    total: number;
    rankPoint: number;
  }>;
  maxPop: Array<{ id: number; name: string; pop: number; turn: number }>;
  prizeMoney?: Record<number, number>;
  shipSinks?: Record<number, number>;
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

  const islandNameOf = (id: number) => {
    const found = islands.find((i) => i.id === id);
    return found ? locale.format.islandName(found.name) : `#${id}`;
  };

  const monsterKillsSorted = [...data.monsterKills].sort(
    (a, b) => b.count - a.count,
  );
  const vprizesSorted = [...data.vprizes].sort(
    (a, b) => b.rankPoint - a.rankPoint || b.total - a.total,
  );
  const maxPopSorted = [...data.maxPop].sort((a, b) => b.pop - a.pop);
  const prizeMoneyRows = Object.entries(data.prizeMoney ?? {})
    .map(([id, amount]) => ({ id: Number(id), amount }))
    .sort((a, b) => b.amount - a.amount);
  const shipSinkRows = Object.entries(data.shipSinks ?? {})
    .map(([id, count]) => ({ id: Number(id), count }))
    .sort((a, b) => b.count - a.count);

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
              <th>{isJa ? "撃退種数" : "Species Defeated"}</th>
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
                <td>{r.count}</td>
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
        <table>
          <thead>
            <tr>
              <th>#</th>
              <th>{locale.ui.home.colIsland}</th>
              <th>{isJa ? "合計" : "Total"}</th>
              <th>{locale.ui.header.rankPoint}</th>
              <th>{isJa ? "内訳(14部門)" : "Breakdown (14)"}</th>
            </tr>
          </thead>
          <tbody>
            {vprizesSorted.map((r, idx) => (
              <tr key={`vp-${r.id}`}>
                <td>{idx + 1}</td>
                <td>
                  <Link to={`/island/${r.id}`}>
                    {locale.format.islandName(r.name)}
                  </Link>
                </td>
                <td>{r.total}</td>
                <td>{r.rankPoint}</td>
                <td className="text-xs font-mono">
                  {(r.vprizes ?? []).join(" / ") || "-"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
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
              </tr>
            </thead>
            <tbody>
              {prizeMoneyRows.map((r, idx) => (
                <tr key={`pm-${r.id}`}>
                  <td>{idx + 1}</td>
                  <td>{islandNameOf(r.id)}</td>
                  <td>{locale.format.money(r.amount)}</td>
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
                <th>{isJa ? "撃沈数" : "Sunk"}</th>
              </tr>
            </thead>
            <tbody>
              {shipSinkRows.map((r, idx) => (
                <tr key={`ss-${r.id}`}>
                  <td>{idx + 1}</td>
                  <td>{islandNameOf(r.id)}</td>
                  <td>{r.count}</td>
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
