import { useI18n } from "../i18n/I18nContext";

export interface MapStatsCell {
  kind: number;
  value: number;
  fog?: boolean;
  nation?: number;
}

export interface NationOccupancyRow {
  nationId: number;
  label: string;
  count: number;
  percent: number;
}

export interface TerrainCountRow {
  label: string;
  count: number;
  percent: number;
}

/**
 * Perl hako-map.cgi:3122-3137 (sub tempMapTotal) 準拠:
 * nation ごとの占有マス数と占有率（小数第2位四捨五入）を集計し、多い順に返す。
 */
export function computeNationOccupancy(
  grid: MapStatsCell[][],
  islandNameMap: Map<number, string> | undefined,
  options: {
    isJa: boolean;
    formatIslandName: (name: string) => string;
    zeroLabel?: string;
  },
): NationOccupancyRow[] {
  const counts = new Map<number, number>();
  let total = 0;
  for (const col of grid) {
    for (const cell of col) {
      if (!cell) continue;
      total++;
      const nationId = cell.nation && cell.nation > 0 ? cell.nation : 0;
      counts.set(nationId, (counts.get(nationId) ?? 0) + 1);
    }
  }
  if (total === 0) return [];

  const zeroLabel = options.zeroLabel ?? (options.isJa ? "自島" : "Own Island");
  const unknownLabel = options.isJa ? "不明" : "Unknown";

  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1] || a[0] - b[0])
    .map(([nationId, count]) => {
      let label: string;
      if (nationId === 0) {
        label = zeroLabel;
      } else {
        const raw = islandNameMap?.get(nationId);
        label = raw ? options.formatIslandName(raw) : unknownLabel;
      }
      // Perl: int($count * 10000 / $total + 0.5) / 100
      const percent = Math.floor((count * 10000) / total + 0.5) / 100;
      return { nationId, label, count, percent };
    });
}

/**
 * 地形種別ごとのマス数と割合を集計（濃霧セルは「濃霧」として集計）。
 */
export function computeTerrainCounts(
  grid: MapStatsCell[][],
  resolveLabel: (cell: MapStatsCell) => string,
  limit = 12,
): TerrainCountRow[] {
  const counts = new Map<string, number>();
  let total = 0;
  for (const col of grid) {
    for (const cell of col) {
      if (!cell) continue;
      total++;
      const label = resolveLabel(cell);
      counts.set(label, (counts.get(label) ?? 0) + 1);
    }
  }
  if (total === 0) return [];
  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([label, count]) => ({
      label,
      count,
      percent: Math.floor((count * 10000) / total + 0.5) / 100,
    }));
}

interface MapStatsTableProps {
  grid: MapStatsCell[][];
  islandNameMap?: Map<number, string>;
  /** 地形内訳も同時に表示する場合はラベル解決関数を渡す */
  resolveTerrainLabel?: (cell: MapStatsCell) => string;
  /** nation=0 の表示名（デフォルト: 自島 / Own Island） */
  zeroNationLabel?: string;
  /** 地形内訳の最大表示数 */
  terrainLimit?: number;
}

export function MapStatsTable({
  grid,
  islandNameMap,
  resolveTerrainLabel,
  zeroNationLabel,
  terrainLimit = 12,
}: MapStatsTableProps) {
  const { locale } = useI18n();
  const isJa = locale.code === "ja";

  const terrainRows = resolveTerrainLabel
    ? computeTerrainCounts(grid, resolveTerrainLabel, terrainLimit)
    : [];
  const occupancyRows = computeNationOccupancy(grid, islandNameMap, {
    isJa,
    formatIslandName: locale.format.islandName,
    zeroLabel: zeroNationLabel,
  });

  if (terrainRows.length === 0 && occupancyRows.length === 0) {
    return null;
  }

  return (
    <div className="my-2 flex flex-col items-center gap-2 text-xs">
      {terrainRows.length > 0 && (
        <div className="flex flex-wrap justify-center gap-1.5">
          {terrainRows.map((row) => (
            <span
              key={`terrain-${row.label}`}
              className="px-1.5 py-0.5 border border-[var(--border-color)] bg-[var(--panel-bg)]"
            >
              {row.label}: <b>{row.count}</b> ({row.percent}%)
            </span>
          ))}
        </div>
      )}
      {occupancyRows.length > 0 && (
        <div>
          <div className="font-bold text-center mb-1">
            {isJa ? "島占有数表" : "Island Occupancy"}
          </div>
          <table className="text-xs">
            <thead>
              <tr>
                <th>{isJa ? "島名" : "Island"}</th>
                <th>{isJa ? "個数" : "Cells"}</th>
                <th>{isJa ? "割合" : "Share"}</th>
              </tr>
            </thead>
            <tbody>
              {occupancyRows.map((row) => (
                <tr key={`nation-${row.nationId}`}>
                  <td>{row.label}</td>
                  <td>{row.count}</td>
                  <td>{row.percent}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
