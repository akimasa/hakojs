import { type FormEvent, useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router";
import { lands as Lands } from "../../core/lands";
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
  const { locale } = useI18n();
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

  if (!data) {
    return <div>{locale.ui.loading}</div>;
  }

  const nameMap = new Map(data.islands.map((i) => [i.id, i.name]));
  const size = data.oceanMap.size;

  return (
    <div className="p-2">
      <h1>
        {locale.ui.layout.oceanMap} (Turn {data.turn})
      </h1>
      <div className="inline-block border border-[#4488aa] bg-[#226699] p-2">
        {Array.from({ length: size }, (_, y) => (
          <div key={`ocean-row-${y}`} className="flex">
            {Array.from({ length: size }, (_, x) => {
              const cell = data.oceanMap.grid[x]?.[y] ?? { kind: 0, value: 0 };
              const isPlayer = cell.kind === Lands.OceanPlayer;
              const isMonster = cell.kind === Lands.OceanMonster;
              const label = isPlayer
                ? (nameMap.get(cell.value) ?? `#${cell.value}`)
                : isMonster
                  ? `K(${cell.value})`
                  : "~";
              return (
                <button
                  key={`ocean-${x}-${y}`}
                  type="button"
                  title={`(${x},${y}) ${label}`}
                  onClick={() => {
                    if (isPlayer) {
                      navigate(`/island/${cell.value}`);
                    }
                  }}
                  className={`w-8 h-8 text-xs border border-[#3377aa] ${
                    isPlayer
                      ? "bg-[#55bb55] text-white font-bold cursor-pointer"
                      : isMonster
                        ? "bg-[#cc3333] text-white font-bold"
                        : "bg-[#3388bb] text-[#cceeff]"
                  }`}
                >
                  {isPlayer ? label.slice(0, 2) : label}
                </button>
              );
            })}
          </div>
        ))}
      </div>

      <hr className="my-3" />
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
        <button type="submit">{locale.ui.bbs.postButton}</button>
      </form>
      <div>
        {data.oceanMap.bbs.map((line, idx) => (
          <div key={`ocean-bbs-${idx}`}>{line}</div>
        ))}
      </div>
    </div>
  );
}
