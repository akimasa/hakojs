import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router";
import { IslandHeader } from "../components/IslandHeader";
import { IslandMap } from "../components/IslandMap";
import { renderLogParts } from "../components/LogList";
import { useI18n } from "../i18n/I18nContext";
import {
  apiClient,
  ensureSettings,
  type OwnerLoginResponse,
  type SummarySettings,
  setOwnerIslandId,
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
  const { locale, localeCode, resolveApiError } = useI18n();
  const isJa = localeCode === "ja";

  const [islandData, setIslandData] = useState<
    OwnerLoginResponse["island"] | null
  >(null);
  const [turn, setTurn] = useState<number>(1);
  const [settings, setSettings] = useState<SummarySettings | null>(null);

  useEffect(() => {
    if (!state?.id || !state.password) return;
    let cancelled = false;
    const targetIdNum = state.id;
    const targetId = String(targetIdNum);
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
          setOwnerIslandId(targetIdNum);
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
          <p className="text-sm mt-2 space-x-3">
            <Link to="/profiles" className="underline font-bold">
              {isJa
                ? "オーナープロフィールを登録する"
                : "Register Owner Profile"}
            </Link>
            {state.id && (
              <Link to={`/island/${state.id}`} className="underline">
                {isJa ? "作成した島を見る" : "View Your Island"}
              </Link>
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
