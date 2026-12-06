import { useEffect, useState } from "react";
import { useI18n } from "../i18n/I18nContext";
import { apiClient } from "../lib/api";

interface RankingData {
  monsterKills: Array<{ id: number; name: string; count: number }>;
  vprizes: Array<{
    id: number;
    name: string;
    total: number;
    rankPoint: number;
  }>;
  maxPop: Array<{ id: number; name: string; pop: number; turn: number }>;
}

export function RankingPage() {
  const { locale } = useI18n();
  const [data, setData] = useState<RankingData | null>(null);

  useEffect(() => {
    async function load() {
      const res = await apiClient.api.ranking.$get();
      if (res.ok) {
        setData((await res.json()) as RankingData);
      }
    }
    void load();
  }, []);

  if (!data) return <div>{locale.ui.loading}</div>;

  return (
    <div className="p-2">
      <h1>{locale.ui.layout.ranking}</h1>
      <h2>Monster Kills</h2>
      {data.monsterKills.map((r) => (
        <div key={`mk-${r.id}`}>
          {r.name}: {r.count}
        </div>
      ))}
      <h2>Department Prizes & Rank Points</h2>
      {data.vprizes.map((r) => (
        <div key={`vp-${r.id}`}>
          {r.name}: {r.total} prizes ({r.rankPoint} pt)
        </div>
      ))}
      <h2>Max Population History</h2>
      {data.maxPop.map((r) => (
        <div key={`mp-${r.id}`}>
          {r.name}: {r.pop * 100} (Turn {r.turn})
        </div>
      ))}
    </div>
  );
}
