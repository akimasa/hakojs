import { useEffect, useState } from "react";
import { useLocation } from "react-router";
import { IslandHeader } from "../components/IslandHeader";
import { IslandMap } from "../components/IslandMap";
import {
  apiClient,
  ensureSettings,
  type OwnerLoginResponse,
  type SummarySettings,
} from "../lib/api";

interface NewIslandLocationState {
  id?: number;
  name?: string;
  password?: string;
  err?: string;
}

export function NewIslandPage() {
  const location = useLocation();
  const state = (location.state as NewIslandLocationState | null) ?? null;

  const [islandData, setIslandData] = useState<
    OwnerLoginResponse["island"] | null
  >(null);
  const [turn, setTurn] = useState<number>(1);
  const [settings, setSettings] = useState<SummarySettings | null>(null);

  useEffect(() => {
    if (!state?.id || !state.password) return;
    let cancelled = false;
    const targetId = String(state.id);
    const pw = state.password;

    async function load() {
      const [loadedSettings, res] = await Promise.all([
        ensureSettings(),
        apiClient.api.island[":id"].login.$post({
          param: { id: targetId },
          json: { password: pw },
        }),
      ]);
      if (!cancelled) {
        setSettings(loadedSettings);
        if (res.ok) {
          const body = await res.json();
          setIslandData(body.island);
          setTurn(body.turn);
        }
      }
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, [state]);

  return (
    <div>
      {state?.err && <p className="err big">{state.err}</p>}
      {state?.name && (
        <div className="big center">
          <p>島を発見しました！！</p>
          <p>
            <span className="name">「{state.name}島」</span>と命名します。
          </p>
        </div>
      )}
      {islandData && settings && (
        <div>
          <IslandHeader island={islandData} settings={settings} />
          <IslandMap lands={islandData.lands} settings={settings} turn={turn} />
        </div>
      )}
    </div>
  );
}
