import { hc, type InferResponseType } from "hono/client";
import type { AppType } from "../../server/app";

export const apiClient = hc<AppType>("/");

export type SummaryResponse = InferResponseType<
  typeof apiClient.api.islands.$get,
  200
>;
export type SummarySettings = SummaryResponse["settings"];
export type IslandSummaryItem = SummaryResponse["islands"][number];
export type IslandNameItem = InferResponseType<
  typeof apiClient.api.islands.names.$get,
  200
>[number];
export type CommandDefMap = InferResponseType<
  typeof apiClient.api.commands.$get,
  200
>;
export type LogEntryDto = InferResponseType<
  typeof apiClient.api.logs.$get,
  200
>[number];
export type HistoryEntryDto = InferResponseType<
  typeof apiClient.api.history.$get,
  200
>[number];
export type CamouflagedIslandResponse = InferResponseType<
  (typeof apiClient.api.island)[":id"]["$get"],
  200
>;
export type OwnerLoginResponse = InferResponseType<
  (typeof apiClient.api.island)[":id"]["login"]["$post"],
  200
>;
export type MaintenanceStatusResponse = InferResponseType<
  typeof apiClient.api.maintenance.status.$post,
  200
>;

export type CommandItem = OwnerLoginResponse["island"]["commands"][number];
export type LandCell =
  CamouflagedIslandResponse["island"]["lands"][number][number];

const SETTINGS_STORAGE_KEY = "hakojs_settings_v2";

export function saveCachedSettings(settings: SummarySettings): void {
  localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
}

export function getCachedSettings(): SummarySettings | null {
  const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as SummarySettings;
  } catch {
    return null;
  }
}

export async function ensureSettings(): Promise<SummarySettings> {
  const cached = getCachedSettings();
  if (cached) return cached;
  const res = await apiClient.api.islands.$get();
  const data = await res.json();
  saveCachedSettings(data.settings);
  return data.settings;
}

export function formatIslandScale(
  island: { farm: number; factory: number; mountain: number },
  settings: SummarySettings,
) {
  return {
    farm: island.farm > 0 ? `${island.farm}0${settings.unitPop}` : "保有せず",
    factory:
      island.factory > 0 ? `${island.factory}0${settings.unitPop}` : "保有せず",
    mountain:
      island.mountain > 0
        ? `${island.mountain}0${settings.unitPop}`
        : "保有せず",
  };
}
