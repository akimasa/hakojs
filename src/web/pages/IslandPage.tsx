import { type FormEvent, useEffect, useMemo, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router";
import { sanitizePetImageUrl } from "../../core/community";
import type { LogPart } from "../../i18n";
import { IslandHeader } from "../components/IslandHeader";
import { IslandMap } from "../components/IslandMap";
import { LocalBbs } from "../components/LocalBbs";
import { LogList, renderLogParts } from "../components/LogList";
import {
  createMapTerrainLabelResolver,
  MapStatsTable,
} from "../components/MapStatsTable";
import { useI18n } from "../i18n/I18nContext";
import {
  apiClient,
  type CamouflagedIslandResponse,
  ensureSettings,
  type IslandNameItem,
  type SummarySettings,
} from "../lib/api";
import { buildIslandSelectOptions } from "../lib/islandList";
import { getUndergroundCellLabel, getUndergroundImage } from "../lib/landMeta";
import {
  readTransparentOwnShips,
  writeTransparentOwnShips,
} from "../lib/myshipPrefs";

export { sanitizePetImageUrl };

export interface ExtendedPetMonster {
  name: string;
  imageUrl?: string;
  kind: number;
  hp: number;
  maxHp: number;
  atk: number;
  def: number;
  spd: number;
  skl?: number;
  hit?: number;
  exp: number;
  stage: number;
  special?: number;
  away: boolean;
  targetId?: number;
  wins: number;
  losses?: number;
  loses?: number;
  lose?: number;
  esa?: number | string;
  feed?: number | string;
  feedName?: string;
  esaName?: string;
  opponent?: ExtendedPetMonster & { islandId?: number; islandName?: string };
}

export function resolveViewerCustomBg(
  targetProfile: { customBg?: string; useBgImage?: boolean } | null | undefined,
  viewerUseBgImage: boolean | null | undefined,
): string {
  if (!targetProfile?.customBg) return "";
  if (viewerUseBgImage === false) return "";
  return targetProfile.customBg;
}

export function getPetGrowthLabel(
  pet: Pick<ExtendedPetMonster, "atk" | "def" | "spd" | "skl" | "hit"> & {
    stage?: number;
  },
  isJa: boolean,
): string {
  const total = pet.atk + pet.def + pet.spd + (pet.skl ?? pet.hit ?? 0);
  if (total < 12) {
    return isJa ? "幼年" : "Young";
  }
  if (total < 25) {
    return isJa ? "壮年" : "Adult";
  }
  return isJa ? "老年" : "Elder";
}

/**
 * Perl hako-map.cgi:3205-3222: 育成怪獣の外観画像URL解決。
 * カスタム画像URL未設定時は元怪獣の標準画像（硬化ターンは monsterImage2）へフォールバック。
 */
export function resolvePetMonsterImageUrl(
  pet: Pick<ExtendedPetMonster, "imageUrl" | "kind" | "special">,
  turn: number,
  settings: Pick<
    SummarySettings,
    "monsterImage" | "monsterImage2" | "monsterSpecial"
  > | null,
): string {
  const customUrl = sanitizePetImageUrl(pet.imageUrl);
  if (customUrl) {
    return customUrl;
  }
  const kind = pet.kind;
  if (kind < 0) return "";
  const monsterImage = settings?.monsterImage ?? [];
  const monsterImage2 = settings?.monsterImage2 ?? [];
  const monsterSpecial = settings?.monsterSpecial ?? [];
  const special = monsterSpecial[kind] ?? pet.special ?? 0;
  const isHard =
    (special === 3 && turn % 2 === 1) || (special === 4 && turn % 2 === 0);
  const imgFile = (isHard && monsterImage2[kind]) || monsterImage[kind] || "";
  return imgFile ? `/img/${imgFile}` : "";
}

/**
 * Perl hako-map.cgi:3182, 3228: 育成怪獣の餌表示解決。
 * island.esa（怪獣種別ID -> 怪獣名、0 は「無」）を参照する。
 */
/**
 * Perl hako-map.cgi:193-196, 1951-1959:
 * Battle Field (id > 90 / isBattleField) 閲覧時の見出しに (Battle Field) を付与する。
 */
export function buildIslandWelcomeTitleParts(
  welcomeParts: LogPart[],
  island: { id?: number; isBattleField?: boolean },
): LogPart[] {
  const isBattleField =
    Boolean(island.isBattleField) ||
    (island.id !== undefined && island.id > 90);
  if (!isBattleField) return welcomeParts;
  return [...welcomeParts, "(Battle Field)"];
}

export function resolvePetFeedLabel(
  pet: Pick<ExtendedPetMonster, "feedName" | "esaName" | "esa" | "feed">,
  islandEsa: number | undefined,
  monsterNames: Record<number, string> | readonly string[],
  isJa: boolean,
): string {
  if (typeof islandEsa === "number") {
    return islandEsa > 0
      ? (monsterNames[islandEsa] ?? `#${islandEsa}`)
      : isJa
        ? "無"
        : "None";
  }
  const rawFeed = pet.feedName ?? pet.esaName ?? pet.esa ?? pet.feed;
  if (typeof rawFeed === "string" && rawFeed.trim()) {
    return rawFeed;
  }
  if (typeof rawFeed === "number" && rawFeed > 0) {
    return monsterNames[rawFeed] ?? `#${rawFeed}`;
  }
  return isJa ? "無" : "None";
}

export function IslandPage() {
  const { id } = useParams<{ id: string }>();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { locale, resolveApiError } = useI18n();
  const [data, setData] = useState<CamouflagedIslandResponse | null>(null);
  const [settings, setSettings] = useState<SummarySettings | null>(null);
  const [islandNames, setIslandNames] = useState<IslandNameItem[]>([]);
  const [jumpTargetId, setJumpTargetId] = useState<string>(id ?? "");
  const [authVisit, setAuthVisit] = useState(
    () => searchParams.get("authVisit") === "1",
  );
  const [transparentOwnShips, setTransparentOwnShips] = useState<boolean>(() =>
    readTransparentOwnShips(),
  );
  const [viewerUseBgImage, setViewerUseBgImage] = useState<boolean | null>(
    null,
  );
  const [allPetMonsters, setAllPetMonsters] = useState<
    Array<{ islandId: number; islandName: string; monster: ExtendedPetMonster }>
  >([]);
  const [error, setError] = useState<string | null>(null);

  const islandNameMap = useMemo(
    () => new Map(islandNames.map((item) => [item.id, item.name])),
    [islandNames],
  );

  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    setError(null);
    setJumpTargetId(id);

    async function load() {
      try {
        const storedViewerId = Number.parseInt(
          localStorage.getItem("islandid") ?? "",
          10,
        );
        const storedPw = localStorage.getItem("password") ?? "";
        const useAuthVisit =
          authVisit && !Number.isNaN(storedViewerId) && storedPw.length > 0;
        const [loadedSettings, islandRes, namesRes, profilesRes, monstersRes] =
          await Promise.all([
            ensureSettings(),
            useAuthVisit
              ? apiClient.api.island[":id"].visit.$post({
                  param: { id: id ?? "" },
                  json: { viewerIslandId: storedViewerId, password: storedPw },
                })
              : apiClient.api.island[":id"].$get({ param: { id: id ?? "" } }),
            apiClient.api.islands.names.$get(),
            !Number.isNaN(storedViewerId) && storedViewerId > 0
              ? fetch("/api/profiles").catch(() => null)
              : Promise.resolve(null),
            apiClient.api.monsters.$get().catch(() => null),
          ]);
        if (!islandRes.ok) {
          const errJson = (await islandRes.json()) as {
            errCode?: string;
            err?: string;
          };
          if (!cancelled) {
            setError(resolveApiError(errJson, locale.ui.islandPage.notFound));
          }
          return;
        }
        const islandData = await islandRes.json();
        const namesData = namesRes.ok
          ? ((await namesRes.json()) as IslandNameItem[])
          : [];
        let resolvedViewerUseBg: boolean | null = null;
        if (!Number.isNaN(storedViewerId) && storedViewerId > 0) {
          try {
            const rawDraft = localStorage.getItem(
              `hakojs_profile_draft_${storedViewerId}`,
            );
            if (rawDraft) {
              const parsed = JSON.parse(rawDraft) as { useBgImage?: boolean };
              if (typeof parsed.useBgImage === "boolean") {
                resolvedViewerUseBg = parsed.useBgImage;
              }
            }
          } catch {
            // ignore draft parse error
          }
          if (profilesRes?.ok) {
            const profJson = (await profilesRes.json()) as {
              profiles?: Array<{
                islandId?: number;
                id?: number;
                useBgImage?: boolean;
                lastModify?: number;
              }>;
            };
            const viewerProf = profJson.profiles?.find(
              (pr) => (pr.islandId ?? pr.id) === storedViewerId,
            );
            if (viewerProf && typeof viewerProf.useBgImage === "boolean") {
              if (
                resolvedViewerUseBg === null ||
                (viewerProf.lastModify ?? 0) > 0
              ) {
                resolvedViewerUseBg = viewerProf.useBgImage;
              }
            }
          }
          if (
            resolvedViewerUseBg === null &&
            storedViewerId === islandData.island.id &&
            typeof islandData.island.profile?.useBgImage === "boolean"
          ) {
            resolvedViewerUseBg = islandData.island.profile.useBgImage;
          }
        }
        let monstersList: Array<{
          islandId: number;
          islandName: string;
          monster: ExtendedPetMonster;
        }> = [];
        if (monstersRes?.ok) {
          const mJson = (await monstersRes.json()) as {
            monsters?: Array<{
              islandId: number;
              islandName: string;
              monster: ExtendedPetMonster;
            }>;
          };
          monstersList = mJson.monsters ?? [];
        }
        if (!cancelled) {
          setSettings(loadedSettings);
          setData(islandData);
          setIslandNames(namesData);
          setViewerUseBgImage(resolvedViewerUseBg);
          setAllPetMonsters(monstersList);
        }
      } catch {
        if (!cancelled) setError(locale.ui.islandPage.loadFailed);
      }
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, [
    authVisit,
    id,
    locale.ui.islandPage.loadFailed,
    locale.ui.islandPage.notFound,
    resolveApiError,
  ]);

  function handleJumpSubmit(e: FormEvent) {
    e.preventDefault();
    if (jumpTargetId && jumpTargetId !== id) {
      navigate(`/island/${jumpTargetId}`);
    }
  }

  if (error) {
    return <p className="err big">{error}</p>;
  }

  if (!data || !settings) {
    return <div>{locale.ui.loading}</div>;
  }

  const isJa = locale.code === "ja";
  const formattedIslandName = locale.format.islandName(data.island.name);
  const profile =
    data.island.profile && !data.island.profile.hideProfile
      ? data.island.profile
      : null;
  const customBg = resolveViewerCustomBg(profile, viewerUseBgImage);
  const customCss = profile?.customCss ?? "";
  const myhomeImage = profile?.myhomeImage ?? "";
  const storedViewerId = Number.parseInt(
    localStorage.getItem("islandid") ?? "",
    10,
  );
  const storedViewerPw = localStorage.getItem("password") ?? "";
  const activeViewerId =
    authVisit && !Number.isNaN(storedViewerId) && storedViewerId > 0
      ? storedViewerId
      : undefined;
  const pet = data.island.petMonster;

  return (
    <div
      className="island-custom-scope"
      style={
        customBg
          ? {
              backgroundImage: `url(${customBg})`,
              backgroundSize: "cover",
              backgroundPosition: "center",
              padding: "8px",
            }
          : undefined
      }
    >
      {customCss && <style>{customCss}</style>}
      <div className="big center mb-2">
        {renderLogParts(
          buildIslandWelcomeTitleParts(
            locale.ui.islandPage.welcomeTitle(formattedIslandName),
            data.island,
          ),
        )}
      </div>
      {islandNames.length > 0 && (
        <form onSubmit={handleJumpSubmit} className="center mb-2">
          <label>
            {locale.ui.islandPage.jumpToIslandLabel}
            <select
              value={jumpTargetId}
              onChange={(e) => setJumpTargetId(e.target.value)}
            >
              {buildIslandSelectOptions(islandNames, {
                settings,
                formatName: locale.format.islandName,
              }).map((opt) => (
                <option key={opt.id} value={String(opt.id)}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>{" "}
          <button type="submit" disabled={!jumpTargetId || jumpTargetId === id}>
            {locale.ui.islandPage.jumpToIslandButton}
          </button>{" "}
          <label className="ml-2 text-sm">
            <input
              type="checkbox"
              checked={authVisit}
              onChange={(e) => setAuthVisit(e.target.checked)}
            />{" "}
            {locale.ui.islandPage.authVisitToggle}
          </label>
          {authVisit && (
            <label className="ml-2 text-sm">
              <input
                type="checkbox"
                checked={transparentOwnShips}
                onChange={(e) => {
                  const next = e.target.checked;
                  setTransparentOwnShips(next);
                  writeTransparentOwnShips(next);
                }}
              />{" "}
              {isJa ? "自島船透過" : "Transparent Own Ships"}
            </label>
          )}
          {data.island.fogActive && (
            <span className="ml-2 px-1.5 py-0.5 text-xs bg-slate-200 text-slate-800 border border-slate-400">
              {isJa ? "濃霧発生中" : "Fog Active"}
            </span>
          )}
        </form>
      )}
      <div className="mb-2 flex justify-center">
        <IslandHeader island={data.island} settings={settings} />
      </div>
      <div className="flex justify-center">
        <IslandMap
          lands={data.island.lands}
          settings={settings}
          turn={data.turn}
          showFloatingNavi={true}
          myhomeImage={myhomeImage || undefined}
          viewerIslandId={activeViewerId}
          islandNameMap={islandNameMap}
          transparentOwnShips={authVisit && transparentOwnShips}
        />
      </div>

      <MapStatsTable
        grid={data.island.lands}
        islandNameMap={islandNameMap}
        resolveTerrainLabel={createMapTerrainLabelResolver(
          settings.debug,
          isJa,
          (kind, value) => locale.lands.name(kind, value),
        )}
      />

      {data.island.underground && data.island.underground.length > 0 && (
        <div className="my-3 flex flex-wrap justify-center gap-4">
          {data.island.underground.map((slot, sIdx) => (
            <div
              key={`ug-slot-${sIdx}`}
              className="border border-[#664422] bg-[#332211] p-2 text-xs text-[#eeddcc]"
            >
              <div className="mb-1 text-center">
                {isJa ? `地下${sIdx}` : `UG${sIdx}`}{" "}
                {slot.x < 0 ? "(?, ?)" : `(${slot.x}, ${slot.y})`}
              </div>
              {[0, 1, 2].map((ry) => (
                <div key={`ug-r-${ry}`} className="flex">
                  {[0, 1, 2].map((rx) => {
                    const cell = slot.grid[rx]?.[ry] ?? { kind: 0, value: 0 };
                    const label = getUndergroundCellLabel(
                      cell.kind,
                      cell.value,
                      isJa,
                      settings.unitPop,
                    );
                    const title = `(${rx}, ${ry}) ${label}`;
                    return (
                      <div
                        key={`ug-c-${rx}-${ry}`}
                        title={title}
                        className="relative w-8 h-8 border border-[#553311] flex items-center justify-center overflow-hidden"
                      >
                        <img
                          src={getUndergroundImage(cell.kind)}
                          alt={title}
                          width={32}
                          height={32}
                          className="absolute inset-0 w-8 h-8 block"
                          onError={(e) => {
                            e.currentTarget.style.display = "none";
                          }}
                        />
                        <span className="relative z-[1] text-[10px] drop-shadow">
                          {cell.kind === 4 && cell.value > 0
                            ? `${cell.value}`
                            : ""}
                        </span>
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          ))}
        </div>
      )}

      {pet &&
        (() => {
          const extPet = pet as ExtendedPetMonster;
          const petLosses = extPet.losses ?? extPet.loses ?? extPet.lose ?? 0;
          const origSpecies =
            extPet.kind > 0
              ? (locale.monsters[extPet.kind] ?? `#${extPet.kind}`)
              : isJa
                ? "　"
                : "-";
          const islandEsa = (data.island as { esa?: number }).esa;
          const feedLabel = resolvePetFeedLabel(
            extPet,
            islandEsa,
            locale.monsters,
            isJa,
          );
          const petImgSrc = resolvePetMonsterImageUrl(
            extPet,
            data.turn,
            settings,
          );
          const stayIslandName =
            extPet.away && extPet.targetId
              ? locale.format.islandName(
                  islandNameMap.get(extPet.targetId) ?? `#${extPet.targetId}`,
                )
              : formattedIslandName;
          const oppEntry = extPet.opponent
            ? {
                islandName:
                  extPet.opponent.islandName ??
                  (extPet.opponent.islandId
                    ? (islandNameMap.get(extPet.opponent.islandId) ??
                      `#${extPet.opponent.islandId}`)
                    : ""),
                monster: extPet.opponent,
              }
            : extPet.targetId
              ? allPetMonsters.find((m) => m.islandId === extPet.targetId)
              : allPetMonsters.find(
                  (m) =>
                    m.islandId !== data.island.id &&
                    m.monster.away &&
                    m.monster.targetId === data.island.id,
                );
          const opp = oppEntry?.monster;
          const oppLosses = opp
            ? (opp.losses ?? opp.loses ?? opp.lose ?? 0)
            : 0;
          const oppSpecies = opp
            ? opp.kind > 0
              ? (locale.monsters[opp.kind] ?? `#${opp.kind}`)
              : isJa
                ? "　"
                : "-"
            : "";
          const oppFeedLabel = opp
            ? resolvePetFeedLabel(opp, undefined, locale.monsters, isJa)
            : isJa
              ? "無"
              : "None";
          const oppImgSrc = opp
            ? resolvePetMonsterImageUrl(opp, data.turn, settings)
            : "";
          return (
            <div className="my-3 flex justify-center overflow-x-auto">
              <table className="text-xs">
                <thead>
                  <tr>
                    <th colSpan={14}>
                      {isJa ? "怪獣バトル" : "Monster Battle"}
                    </th>
                  </tr>
                  <tr>
                    <th>{isJa ? "島" : "Island"}</th>
                    <th>{isJa ? "怪獣名" : "Name"}</th>
                    <th>{isJa ? "外観" : "Img"}</th>
                    <th>{isJa ? "元怪獣" : "Species"}</th>
                    <th>{isJa ? "勝数" : "Wins"}</th>
                    <th>{isJa ? "負数" : "Losses"}</th>
                    <th>{isJa ? "成長" : "Stage"}</th>
                    <th>HP</th>
                    <th>{isJa ? "攻撃" : "ATK"}</th>
                    <th>{isJa ? "守備" : "DEF"}</th>
                    <th>{isJa ? "回避" : "SPD"}</th>
                    <th>{isJa ? "命中" : "HIT"}</th>
                    <th>{isJa ? "居場所" : "Location"}</th>
                    <th>{isJa ? "餌" : "Feed"}</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>{formattedIslandName}</td>
                    <td>{extPet.name}</td>
                    <td>
                      {petImgSrc ? (
                        <img
                          src={petImgSrc}
                          alt={extPet.name}
                          width={32}
                          height={32}
                          className="w-8 h-8 inline-block"
                        />
                      ) : (
                        "-"
                      )}
                    </td>
                    <td>{origSpecies}</td>
                    <td>{extPet.wins}</td>
                    <td>{petLosses}</td>
                    <td>{getPetGrowthLabel(extPet, isJa)}</td>
                    <td>
                      {extPet.hp}/{extPet.maxHp}
                    </td>
                    <td>{extPet.atk}</td>
                    <td>{extPet.def}</td>
                    <td>{extPet.spd}</td>
                    <td>{extPet.skl ?? extPet.hit ?? 0}</td>
                    <td>{stayIslandName}</td>
                    <td>{feedLabel}</td>
                  </tr>
                  {opp && (
                    <>
                      <tr>
                        <td
                          colSpan={14}
                          className="text-center font-bold text-[#cc0000]"
                        >
                          VERSUS
                        </td>
                      </tr>
                      <tr>
                        <td>
                          {oppEntry?.islandName
                            ? locale.format.islandName(oppEntry.islandName)
                            : "-"}
                        </td>
                        <td>{opp.name}</td>
                        <td>
                          {oppImgSrc ? (
                            <img
                              src={oppImgSrc}
                              alt={opp.name}
                              width={32}
                              height={32}
                              className="w-8 h-8 inline-block"
                            />
                          ) : (
                            "-"
                          )}
                        </td>
                        <td>{oppSpecies}</td>
                        <td>{opp.wins}</td>
                        <td>{oppLosses}</td>
                        <td>{getPetGrowthLabel(opp, isJa)}</td>
                        <td>
                          {opp.hp}/{opp.maxHp}
                        </td>
                        <td>{opp.atk}</td>
                        <td>{opp.def}</td>
                        <td>{opp.spd}</td>
                        <td>{opp.skl ?? opp.hit ?? 0}</td>
                        <td>{stayIslandName}</td>
                        <td>{oppFeedLabel}</td>
                      </tr>
                    </>
                  )}
                </tbody>
              </table>
            </div>
          );
        })()}

      <LocalBbs
        islandId={data.island.id}
        islandName={data.island.name}
        bbs={data.island.bbs}
        settings={settings}
        mode="tourist"
        viewerIslandId={activeViewerId}
        viewerPassword={authVisit ? storedViewerPw : undefined}
        islandNames={islandNames}
        onUpdateBbs={(nextBbs) =>
          setData((prev) =>
            prev ? { ...prev, island: { ...prev.island, bbs: nextBbs } } : prev,
          )
        }
      />

      <hr />
      <div className="big">
        {renderLogParts(
          locale.ui.islandPage.recentLogsTitle(formattedIslandName),
        )}
      </div>
      <LogList logs={data.logs} />
    </div>
  );
}
