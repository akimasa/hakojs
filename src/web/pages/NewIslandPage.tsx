import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router";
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
  const navigate = useNavigate();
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

  if (state?.err) {
    return (
      <div className="max-w-lg mx-auto space-y-4">
        <div className="rounded-2xl border border-rose-500/40 bg-rose-950/50 p-6 text-center space-y-3">
          <h1 className="text-xl font-bold text-rose-200">
            島を作成できませんでした
          </h1>
          <p className="text-sm text-rose-100">{state.err}</p>
        </div>
        <div className="text-center">
          <Link to="/" className="text-sm text-sky-400 hover:underline">
            ← トップへ戻る
          </Link>
        </div>
      </div>
    );
  }

  if (!state?.id) {
    return (
      <div className="text-center space-y-4 py-12">
        <p className="text-slate-400">新規登録情報が見つかりません。</p>
        <Link to="/" className="text-sm text-sky-400 hover:underline">
          ← トップへ戻る
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-emerald-500/40 bg-emerald-950/30 p-6 text-center space-y-2">
        <p className="text-sm text-emerald-300 font-semibold">新しい発見</p>
        <h1 className="text-2xl font-bold text-white">
          島を発見しました！「
          <span className="text-emerald-300">{state.name}島</span>
          」と命名します。
        </h1>
        <div className="pt-2 flex justify-center gap-3">
          <button
            type="button"
            onClick={() =>
              navigate("/login", {
                state: { id: state.id, password: state.password },
              })
            }
            className="rounded-xl bg-emerald-600 hover:bg-emerald-500 px-4 py-2 text-sm font-semibold text-white cursor-pointer"
          >
            この島の開発計画を立てる
          </button>
          <Link
            to="/"
            className="rounded-xl border border-slate-700 bg-slate-900 hover:bg-slate-800 px-4 py-2 text-sm text-slate-200"
          >
            トップへ戻る
          </Link>
        </div>
      </div>

      {islandData && settings && (
        <>
          <IslandHeader island={islandData} settings={settings} />
          <IslandMap lands={islandData.lands} settings={settings} turn={turn} />
        </>
      )}
    </div>
  );
}
