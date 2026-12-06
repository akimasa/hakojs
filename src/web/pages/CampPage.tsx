import { type FormEvent, useCallback, useEffect, useState } from "react";
import { useI18n } from "../i18n/I18nContext";
import { apiClient } from "../lib/api";

interface CampSummary {
  ally: number;
  count: number;
  totalPop: number;
  totalArea: number;
  islands: Array<{ id: number; name: string; pop: number; area: number }>;
}

export function CampPage() {
  const { locale } = useI18n();
  const [camps, setCamps] = useState<CampSummary[]>([]);
  const [islandId, setIslandId] = useState(
    () => localStorage.getItem("islandid") ?? "1",
  );
  const [password, setPassword] = useState(
    () => localStorage.getItem("password") ?? "",
  );
  const [hqData, setHqData] = useState<{
    ally: number;
    allies: Array<{
      id: number;
      name: string;
      money: number;
      food: number;
      ore: number;
      oil: number;
      weapon: number;
    }>;
    bbs: Array<{ turn: number; author: string; message: string }>;
  } | null>(null);
  const [bbsAuthor, setBbsAuthor] = useState("");
  const [bbsMessage, setBbsMessage] = useState("");

  const load = useCallback(async () => {
    const res = await apiClient.api.camp.$get();
    if (res.ok) {
      const json = (await res.json()) as { camps: CampSummary[] };
      setCamps(json.camps);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleHqAuth(e: FormEvent) {
    e.preventDefault();
    const res = await apiClient.api.camp.hq.$post({
      json: { islandId: Number(islandId), password },
    });
    if (res.ok) {
      setHqData(await res.json());
    }
  }

  async function handleBbsPost(e: FormEvent) {
    e.preventDefault();
    const res = await apiClient.api.camp.bbs.$post({
      json: {
        islandId: Number(islandId),
        password,
        author: bbsAuthor,
        message: bbsMessage,
      },
    });
    if (res.ok) {
      const json = (await res.json()) as {
        bbs: Array<{ turn: number; author: string; message: string }>;
      };
      setBbsMessage("");
      setHqData((prev) => (prev ? { ...prev, bbs: json.bbs } : prev));
    }
  }

  return (
    <div className="p-2">
      <h1>{locale.ui.layout.camp}</h1>
      <table>
        <thead>
          <tr>
            <th>Camp</th>
            <th>Count</th>
            <th>Total Pop</th>
            <th>Total Area</th>
          </tr>
        </thead>
        <tbody>
          {camps.map((c) => (
            <tr key={c.ally}>
              <td>#{c.ally}</td>
              <td>{c.count}</td>
              <td>{c.totalPop}</td>
              <td>{c.totalArea}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <hr className="my-3" />
      <form onSubmit={handleHqAuth} className="space-x-2">
        <input
          type="number"
          value={islandId}
          onChange={(e) => setIslandId(e.target.value)}
          className="w-20"
        />
        <input
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="Password"
        />
        <button type="submit">HQ</button>
      </form>

      {hqData && (
        <div className="mt-3">
          <h2>HQ (Camp #{hqData.ally})</h2>
          {hqData.allies.map((a) => (
            <div key={a.id}>
              {a.name}: Money {a.money} / Food {a.food} / Ore {a.ore} / Oil{" "}
              {a.oil} / Weapon {a.weapon}
            </div>
          ))}
          <form onSubmit={handleBbsPost} className="space-x-2 my-2">
            <input
              type="text"
              placeholder="Author"
              value={bbsAuthor}
              onChange={(e) => setBbsAuthor(e.target.value)}
            />
            <input
              type="text"
              placeholder="Secret message"
              value={bbsMessage}
              onChange={(e) => setBbsMessage(e.target.value)}
            />
            <button type="submit">Post</button>
          </form>
          {hqData.bbs.map((b, idx) => (
            <div key={`camp-bbs-${idx}`}>
              T{b.turn} {b.author}: {b.message}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
