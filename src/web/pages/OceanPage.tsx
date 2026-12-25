import {
  type FormEvent,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";
import { Link, useNavigate } from "react-router";
import { lands as Lands } from "../../core/lands";
import { LoadStatus } from "../components/LoadStatus";
import type { BbsPostType } from "../components/LocalBbs";
import { LogList } from "../components/LogList";
import { MapStatsTable } from "../components/MapStatsTable";
import {
  resolveSubmapBbsVisibility,
  SubmapBbsSection,
  type SubmapBbsSettings,
} from "../components/SubmapBbsSection";
import { SubmapGrid } from "../components/SubmapGrid";
import { useI18n } from "../i18n/I18nContext";
import {
  apiClient,
  getCachedSettings,
  isMaintenanceResponse,
  type LoadError,
  type LogEntryDto,
  maintenanceFetch,
  readLoadError,
  saveCachedSettings,
} from "../lib/api";

interface OceanData {
  oceanMap: {
    size: number;
    grid: Array<Array<{ kind: number; value: number }>>;
    bbs: string[];
  };
  islands: Array<{ id: number; name: string }>;
  logs?: LogEntryDto[];
  turn: number;
}

function isOceanLog(entry: LogEntryDto): boolean {
  const text = entry.log ?? "";
  return (
    text.includes("海域") ||
    text.includes("海賊船") ||
    text.includes("幽霊船") ||
    text.includes("宝船") ||
    text.includes("艦") ||
    text.includes("船") ||
    text.includes("海竜") ||
    text.includes("流氷")
  );
}

export function OceanPage() {
  const navigate = useNavigate();
  const { locale, localeCode, resolveApiError } = useI18n();
  const isJa = localeCode === "ja";
  const [data, setData] = useState<OceanData | null>(null);
  const [loadError, setLoadError] = useState<LoadError | null>(null);
  const [recentLogs, setRecentLogs] = useState<LogEntryDto[]>([]);
  const [bbsName, setBbsName] = useState(
    () => localStorage.getItem("lbbs_name") ?? "",
  );
  const [bbsMessage, setBbsMessage] = useState("");
  const [bbsPostType, setBbsPostType] = useState<BbsPostType>("public");
  const [bbsIslandId, setBbsIslandId] = useState(
    () => localStorage.getItem("islandid") ?? "",
  );
  const [bbsPassword, setBbsPassword] = useState(
    () => localStorage.getItem("password") ?? "",
  );
  const [deleteIdx, setDeleteIdx] = useState(0);
  const [bbsStatus, setBbsStatus] = useState<string | null>(null);
  const [bbsSettings, setBbsSettings] = useState<SubmapBbsSettings>(() => {
    const cached = getCachedSettings();
    return {
      useLbbs: cached?.useLbbs ?? 1,
      lbbsAuth: cached?.lbbsAuth ?? 1,
      lbbsAnon: cached?.lbbsAnon ?? 0,
      lbbsSpeaker: cached?.lbbsSpeaker ?? 1,
      allyFlg: (cached as { allyFlg?: number } | null)?.allyFlg ?? 0,
      gameMode: cached?.gameMode,
    };
  });
  const bbsVisibility = resolveSubmapBbsVisibility(bbsSettings);

  const [maintenance, setMaintenance] = useState(false);
  const load = useCallback(async () => {
    const [res, logsRes, summaryRes] = await Promise.all([
      apiClient.api.ocean.$get(),
      apiClient.api.history.logs.$post({ json: {} }),
      apiClient.api.islands.$get(),
    ]);
    if (isMaintenanceResponse(res)) {
      setMaintenance(true);
      return;
    }
    if (summaryRes.ok) {
      const summary = await summaryRes.json();
      saveCachedSettings(summary.settings);
      setBbsSettings({
        useLbbs: summary.settings.useLbbs,
        lbbsAuth: summary.settings.lbbsAuth,
        lbbsAnon: summary.settings.lbbsAnon,
        lbbsSpeaker: summary.settings.lbbsSpeaker,
        allyFlg: (summary.settings as { allyFlg?: number }).allyFlg ?? 0,
        gameMode: summary.settings.gameMode,
      });
    }
    if (res.ok) {
      const json = (await res.json()) as OceanData;
      setData(json);
      if (json.logs) {
        setRecentLogs(json.logs);
        return;
      }
    } else {
      setLoadError(await readLoadError(res));
    }
    if (logsRes.ok) {
      const lj = (await logsRes.json()) as { logs: LogEntryDto[] };
      setRecentLogs(lj.logs.filter(isOceanLog).slice(0, 20));
    }
  }, []);

  useEffect(() => {
    load().catch(() => setLoadError({}));
  }, [load]);

  useEffect(() => {
    if (!bbsVisibility.showAnonOption && bbsPostType === "anon") {
      setBbsPostType("public");
    }
  }, [bbsPostType, bbsVisibility.showAnonOption]);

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
    const effectivePostType: BbsPostType =
      bbsVisibility.showAnonOption && bbsPostType === "anon"
        ? "anon"
        : "public";
    const effectiveName =
      effectivePostType === "anon" && !bbsName.trim()
        ? isJa
          ? "匿名"
          : "Anon"
        : bbsName.trim();
    if (!effectiveName || !bbsMessage.trim()) return;
    setBbsStatus(null);
    const parsedIslandId = Number.parseInt(bbsIslandId, 10);
    const res = await maintenanceFetch("/api/ocean/bbs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: effectiveName,
        message: bbsMessage,
        postType: effectivePostType,
        foreignerId:
          bbsVisibility.showAuthFields &&
          !Number.isNaN(parsedIslandId) &&
          parsedIslandId > 0
            ? parsedIslandId
            : undefined,
        password:
          bbsVisibility.showAuthFields && bbsPassword ? bbsPassword : undefined,
      }),
    });
    const body = (await res.json().catch(() => ({}))) as {
      bbs?: string[];
      errCode?: string;
      err?: string;
    };
    if (res.ok && body.bbs) {
      if (bbsName.trim()) {
        localStorage.setItem("lbbs_name", bbsName.trim());
      }
      setBbsMessage("");
      setData((prev) =>
        prev
          ? { ...prev, oceanMap: { ...prev.oceanMap, bbs: body.bbs ?? [] } }
          : prev,
      );
      setBbsStatus(locale.ui.bbs.postedOk);
    } else {
      setBbsStatus(resolveApiError(body, locale.ui.bbs.postFailed));
    }
  }

  async function handleDeleteBbs() {
    setBbsStatus(null);
    const parsedIslandId = Number.parseInt(bbsIslandId, 10);
    const res = await maintenanceFetch("/api/ocean/bbs/delete", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        index: deleteIdx,
        foreignerId:
          !Number.isNaN(parsedIslandId) && parsedIslandId > 0
            ? parsedIslandId
            : undefined,
        password: bbsPassword,
      }),
    });
    const body = (await res.json().catch(() => ({}))) as {
      bbs?: string[];
      errCode?: string;
      err?: string;
    };
    if (res.ok && body.bbs) {
      setData((prev) =>
        prev
          ? { ...prev, oceanMap: { ...prev.oceanMap, bbs: body.bbs ?? [] } }
          : prev,
      );
      setBbsStatus(locale.ui.bbs.deletedOk);
    } else {
      setBbsStatus(resolveApiError(body, locale.ui.bbs.deleteFailed));
    }
  }

  if (maintenance) {
    return <p className="err big">{locale.errors.MAINTENANCE}</p>;
  }

  if (!data || !oceanSummary) {
    return <LoadStatus error={loadError} />;
  }

  const nameMap = new Map(data.islands.map((i) => [i.id, i.name]));
  const size = data.oceanMap.size;

  return (
    <div className="submap-page p-2 space-y-3">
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
        turn={data.turn}
        grid={data.oceanMap.grid}
        islandNameMap={nameMap}
        showMonsterTraits={true}
        isCellClickable={(cell) => cell.kind === Lands.OceanPlayer}
        onSelectCell={(_, __, cell) => {
          if (cell.kind === Lands.OceanPlayer) {
            navigate(`/island/${cell.value}`);
          }
        }}
      />

      <MapStatsTable
        grid={data.oceanMap.grid}
        islandNameMap={nameMap}
        zeroNationLabel={isJa ? "無所属" : "Unclaimed"}
        resolveTerrainLabel={(cell) => locale.lands.name(cell.kind, cell.value)}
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

      {recentLogs.length > 0 && (
        <section className="submap-recent my-3">
          <h2>{isJa ? "海域の近況" : "Recent Ocean Logs"}</h2>
          <LogList logs={recentLogs} />
        </section>
      )}

      <SubmapBbsSection
        variant="ocean"
        bbs={data.oceanMap.bbs}
        islands={data.islands}
        settings={bbsSettings}
        bbsName={bbsName}
        bbsMessage={bbsMessage}
        bbsPostType={bbsPostType}
        bbsIslandId={bbsIslandId}
        bbsPassword={bbsPassword}
        deleteIdx={deleteIdx}
        bbsStatus={bbsStatus}
        onChangeName={setBbsName}
        onChangeMessage={setBbsMessage}
        onChangePostType={setBbsPostType}
        onChangeIslandId={setBbsIslandId}
        onChangePassword={setBbsPassword}
        onChangeDeleteIdx={setDeleteIdx}
        onSubmit={handlePostBbs}
        onDelete={() => void handleDeleteBbs()}
      />
    </div>
  );
}
