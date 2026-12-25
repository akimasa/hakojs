import {
  type ClientRequestOptions,
  hc,
  type InferResponseType,
} from "hono/client";
import type { PublicPetMonster } from "../../core/Island";
import type { LocaleBundle, PublicMoney } from "../../i18n";
import type { AppType } from "../../server/api";
import { trackedFetch } from "./cpuTime";

export const DEFAULT_ISLAND_ID_STORAGE_KEY = "islandid";
export const DEFAULT_ISLAND_ID_HEADER = "x-default-island-id";
export const OWNER_ISLAND_ID_STORAGE_KEY = "owner_island_id";
export const OWNER_ISLAND_ID_HEADER = "x-owner-island-id";

function readPositiveStorageId(key: string): string | undefined {
  if (typeof localStorage === "undefined") return undefined;
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return undefined;
    const trimmed = raw.trim();
    return /^[1-9]\d*$/.test(trimmed) ? trimmed : undefined;
  } catch {
    return undefined;
  }
}

export function getDefaultIslandId(): string | undefined {
  return readPositiveStorageId(DEFAULT_ISLAND_ID_STORAGE_KEY);
}

export function getOwnerIslandId(): string | undefined {
  return readPositiveStorageId(OWNER_ISLAND_ID_STORAGE_KEY);
}

export function setOwnerIslandId(id: string | number): void {
  if (typeof localStorage === "undefined") return;
  const trimmed = String(id).trim();
  if (!/^[1-9]\d*$/.test(trimmed)) return;
  try {
    localStorage.setItem(OWNER_ISLAND_ID_STORAGE_KEY, trimmed);
  } catch {
    // ignore storage quota / unavailable errors
  }
}

export function getDefaultIslandHeaders(): Record<string, string> {
  const headers: Record<string, string> = {};
  const defaultIslandId = getDefaultIslandId();
  if (defaultIslandId) {
    headers[DEFAULT_ISLAND_ID_HEADER] = defaultIslandId;
  }
  const ownerIslandId = getOwnerIslandId();
  if (ownerIslandId) {
    headers[OWNER_ISLAND_ID_HEADER] = ownerIslandId;
  }
  return headers;
}

export const MAINTENANCE_PASSWORD_STORAGE_KEY = "maintenance_password";
export const MAINTENANCE_PASSWORD_HEADER = "x-master-password";

/**
 * メンテナンス中に管理人が観光・開発などの画面を使うためのマスターパスワードを、このタブに覚える
 * (Perl では Cookie に残ったパスワードで通す: hako-main.cgi:143-148)。null で消す
 */
export function setMaintenancePassword(password: string | null): void {
  if (typeof sessionStorage === "undefined") return;
  try {
    if (password) {
      sessionStorage.setItem(MAINTENANCE_PASSWORD_STORAGE_KEY, password);
    } else {
      sessionStorage.removeItem(MAINTENANCE_PASSWORD_STORAGE_KEY);
    }
  } catch {
    // ignore storage quota / unavailable errors
  }
}

export function getMaintenanceHeaders(): Record<string, string> {
  if (typeof sessionStorage === "undefined") return {};
  try {
    const password = sessionStorage.getItem(MAINTENANCE_PASSWORD_STORAGE_KEY);
    // ヘッダに載せられない文字を含むと、すべての通信が失敗するので送らない
    return password && /^[\x21-\x7e]+$/.test(password)
      ? { [MAINTENANCE_PASSWORD_HEADER]: password }
      : {};
  } catch {
    return {};
  }
}

/** apiClient を通さない API 呼び出し用。メンテナンス中の管理人の認証を付ける */
export function maintenanceFetch(
  input: string,
  init?: RequestInit,
): Promise<Response> {
  return fetch(input, {
    ...init,
    headers: {
      ...getMaintenanceHeaders(),
      ...(init?.headers as Record<string, string> | undefined),
    },
  });
}

export function isMaintenanceResponse(res: { status: number }): boolean {
  return res.status === 503;
}

export function createApiClient(baseUrl = "/", options?: ClientRequestOptions) {
  return hc<AppType>(baseUrl, {
    fetch: trackedFetch,
    ...options,
    headers: async () => {
      const extraHeaders =
        typeof options?.headers === "function"
          ? await options.headers()
          : options?.headers;
      return {
        ...getDefaultIslandHeaders(),
        ...getMaintenanceHeaders(),
        ...extraHeaders,
      };
    },
  });
}

export function apiFetch(
  input: RequestInfo | URL,
  init?: RequestInit,
): Promise<Response> {
  const headers = new Headers(init?.headers);
  const defaultIslandId = getDefaultIslandId();
  if (defaultIslandId && !headers.has(DEFAULT_ISLAND_ID_HEADER)) {
    headers.set(DEFAULT_ISLAND_ID_HEADER, defaultIslandId);
  }
  const ownerIslandId = getOwnerIslandId();
  if (ownerIslandId && !headers.has(OWNER_ISLAND_ID_HEADER)) {
    headers.set(OWNER_ISLAND_ID_HEADER, ownerIslandId);
  }
  return fetch(input, { ...init, headers });
}

export const apiClient = createApiClient("/");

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

// ランキング・履歴・アクセス解析・怪獣一覧の拡張APIレスポンス型（オプショナルフィールド対応）
export interface RankingMonsterKillRow {
  id: number;
  name: string;
  count: number;
  points?: number;
  own?: Record<string, number>;
  ext?: Record<string, number>;
  breakdown?: Record<string, number>;
}

export interface RankingPrizeMoneyRow {
  id: number;
  name?: string;
  total: number;
  breakdown?: Record<string, number>;
}

export interface RankingShipSinkRow {
  id: number;
  name?: string;
  count: number;
  points?: number;
  sinks?: number;
  breakdown?: Record<string, number>;
}

export interface RankingResponseDto {
  monsterKills: RankingMonsterKillRow[];
  vprizes: Array<{
    id: number;
    name: string;
    vprizes?: number[];
    total: number;
    rankPoint: number;
  }>;
  maxPop: Array<{
    id: number;
    name: string;
    pop: number;
    turn: number;
    alive?: boolean;
  }>;
  prizeMoney?: Record<number, number>;
  prizeMoneyRanking?: RankingPrizeMoneyRow[];
  prizeMoneyDetails?: RankingPrizeMoneyRow[];
  shipSinks?: Record<number, number>;
  shipSinkRanking?: RankingShipSinkRow[];
  shipSinkDetails?: RankingShipSinkRow[];
  startTurn?: number;
}

export interface WorldStatSnapshotDto {
  turn: number;
  islandCount?: number;
  pop: number;
  area?: number;
  money?: number;
  food?: number;
  ore?: number;
  oil?: number;
  weapon?: number;
  farm?: number;
  factory?: number;
  port?: number;
  mountain?: number;
  tower?: number;
  totalMissileA?: number;
}

export interface HistoryStatsResponseDto {
  turn: number;
  islands: Array<{
    id: number;
    name: string;
    weather: number;
    weatherHistory?: number[];
    pop: number;
    area: number;
    money: PublicMoney | null;
    food: number;
    farm?: number;
    factory?: number;
    port?: number;
    mountain?: number;
    tower?: number;
  }>;
  delayedCommands?: Array<{
    executeTurn: number;
    registeredTurn?: number;
    turn2?: number;
    islandId: number;
    kind: number;
    target: number;
    x: number;
    y: number;
    arg?: number;
    tx?: number;
    ty?: number;
  }>;
  worldStatsHistory?: WorldStatSnapshotDto[];
  worldHistory?: WorldStatSnapshotDto[];
  statHistory?: WorldStatSnapshotDto[];
}

export interface AnalyzerRecentEntryDto {
  path: string;
  category: string;
  at: number;
  referer?: string;
  host?: string;
  ip?: string;
  ua?: string;
  userAgent?: string;
  islandId?: number | string;
}

export interface AnalyzerStatsResponseDto {
  total: number;
  byCategory: Record<string, number>;
  recent: AnalyzerRecentEntryDto[];
  byDate?: Record<string, number>;
  byDay?: Record<string, number>;
  byReferer?: Record<string, number>;
  byHost?: Record<string, number>;
  byIp?: Record<string, number>;
  byUa?: Record<string, number>;
  byIsland?: Record<string, number>;
  byHour?: Record<string, number>;
}

export interface ExtendedPetMonsterDto extends PublicPetMonster {
  loses?: number;
  losses?: number;
  lose?: number;
  esa?: number | string;
  feed?: number | string;
  feedName?: string;
  growthStage?: string;
  opponentId?: number;
  opponentName?: string;
  statusLabel?: string;
  hardened?: boolean;
  skl?: number;
}

export interface MonsterListItemDto {
  islandId: number;
  islandName: string;
  monster: ExtendedPetMonsterDto;
}

/** 画面のデータを取得できなかった理由。通信の失敗では空になる */
export interface LoadError {
  status?: number;
  errCode?: string;
  err?: string;
}

export async function readLoadError(res: {
  status: number;
  json(): Promise<unknown>;
}): Promise<LoadError> {
  const body = (await res.json().catch(() => null)) as LoadError | null;
  return { status: res.status, errCode: body?.errCode, err: body?.err };
}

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
  const { settings } = isMaintenanceResponse(res)
    ? await fetchViewInfo()
    : await res.json();
  saveCachedSettings(settings);
  return settings;
}

/** トップページの API が止まるメンテナンス中に、代わりに使う値 */
export async function fetchViewInfo() {
  const res = await apiClient.api["view-info"].$get();
  if (!res.ok) throw new Error(`view-info: ${res.status}`);
  return res.json();
}

export function formatIslandScale(
  island: { farm: number; factory: number; mountain: number; port?: number },
  locale: LocaleBundle,
) {
  // Perl hako-top.cgi:366: 工業規模 = factory + port
  const industryTotal = island.factory + (island.port ?? 0);
  return {
    farm: locale.format.scale(island.farm),
    factory: locale.format.scale(industryTotal),
    industry: locale.format.scale(industryTotal),
    mountain: locale.format.scale(island.mountain),
    port: locale.format.scale(island.port ?? 0),
  };
}
