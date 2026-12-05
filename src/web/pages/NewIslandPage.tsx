import { useEffect, useState } from "react";
import { useLocation } from "react-router";
import { IslandHeader } from "../components/IslandHeader";
import { IslandMap } from "../components/IslandMap";
import { renderLogParts } from "../components/LogList";
import { useI18n } from "../i18n/I18nContext";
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
  errCode?: string;
  err?: string;
}

export function NewIslandPage() {
  const location = useLocation();
  const state = (location.state as NewIslandLocationState | null) ?? null;
  const { locale, resolveApiError } = useI18n();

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

  const errorText =
    state?.errCode || state?.err
      ? resolveApiError(state, state.err ?? "")
      : null;

  return (
    <div>
      {errorText && <p className="err big">{errorText}</p>}
      {state?.name && (
        <div className="big center">
          <p>{locale.ui.newIslandPage.discovered}</p>
          <p>
            {renderLogParts(
              locale.ui.newIslandPage.named(
                locale.format.islandName(state.name),
              ),
            )}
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
