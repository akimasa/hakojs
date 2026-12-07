import { type FormEvent, useMemo, useState } from "react";
import { useI18n } from "../i18n/I18nContext";
import { apiClient } from "../lib/api";

interface AnalyzerStats {
  total: number;
  byCategory: Record<string, number>;
  recent: Array<{
    path: string;
    category: string;
    at: number;
    referer?: string;
    host?: string;
    ip?: string;
    ua?: string;
    islandId?: number;
  }>;
  byDay?: Record<string, number>;
  byReferer?: Record<string, number>;
  byHost?: Record<string, number>;
  byIp?: Record<string, number>;
  byUa?: Record<string, number>;
  byIsland?: Record<string, number>;
}

function formatPct(count: number, total: number): string {
  if (total <= 0) return "0.0%";
  return `${((count / total) * 100).toFixed(1)}%`;
}

function toDayKey(timestamp: number): string {
  const d = new Date(timestamp);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function AnalyzerPage() {
  const { localeCode, locale, resolveApiError } = useI18n();
  const isJa = localeCode === "ja";
  const [password, setPassword] = useState("");
  const [stats, setStats] = useState<AnalyzerStats | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  async function handleFetch(e: FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    const res = await apiClient.api.analyzer.$post({ json: { password } });
    if (res.ok) {
      setStats((await res.json()) as AnalyzerStats);
    } else {
      let errBody: { errCode?: string; err?: string } = {};
      try {
        errBody = (await res.json()) as { errCode?: string; err?: string };
      } catch {
        // ignore JSON parse errors
      }
      setStats(null);
      setErrorMsg(
        resolveApiError(
          errBody,
          res.status === 403
            ? isJa
              ? "管理パスワードが正しくありません。"
              : "Invalid master password."
            : isJa
              ? "アクセス解析の取得に失敗しました。"
              : "Failed to load access analytics.",
        ),
      );
    }
  }

  const derived = useMemo(() => {
    if (!stats) return null;
    const byHour = Array.from({ length: 24 }, () => 0);
    const byPath = new Map<string, number>();
    const byDayMap = new Map<string, number>();
    const byRefererMap = new Map<string, number>();
    const byIpMap = new Map<string, number>();
    const byUaMap = new Map<string, number>();
    const byIslandMap = new Map<string, number>();

    for (const entry of stats.recent) {
      const hour = new Date(entry.at).getHours();
      if (hour >= 0 && hour < 24) {
        byHour[hour]++;
      }
      byPath.set(entry.path, (byPath.get(entry.path) ?? 0) + 1);
      const dayKey = toDayKey(entry.at);
      byDayMap.set(dayKey, (byDayMap.get(dayKey) ?? 0) + 1);
      if (entry.referer) {
        byRefererMap.set(
          entry.referer,
          (byRefererMap.get(entry.referer) ?? 0) + 1,
        );
      }
      if (entry.ip) {
        byIpMap.set(entry.ip, (byIpMap.get(entry.ip) ?? 0) + 1);
      }
      if (entry.ua) {
        byUaMap.set(entry.ua, (byUaMap.get(entry.ua) ?? 0) + 1);
      }
      if (entry.islandId !== undefined) {
        const key = `#${entry.islandId}`;
        byIslandMap.set(key, (byIslandMap.get(key) ?? 0) + 1);
      }
    }

    const dailyEntries: Array<[string, number]> = stats.byDay
      ? Object.entries(stats.byDay).sort((a, b) => b[0].localeCompare(a[0]))
      : [...byDayMap.entries()].sort((a, b) => b[0].localeCompare(a[0]));

    const recentTotal = Math.max(1, stats.recent.length);
    const dailyTotal = Math.max(
      1,
      dailyEntries.reduce((acc, [, v]) => acc + v, 0),
    );
    const maxHour = Math.max(1, ...byHour);
    const maxDay = Math.max(1, ...dailyEntries.map(([, v]) => v));
    const topPaths = [...byPath.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10);

    const toSortedTop = (
      apiRec: Record<string, number> | undefined,
      fallback: Map<string, number>,
    ) => {
      const src = apiRec ? Object.entries(apiRec) : [...fallback.entries()];
      return src.sort((a, b) => b[1] - a[1]).slice(0, 10);
    };

    return {
      byHour,
      maxHour,
      recentTotal,
      dailyEntries,
      dailyTotal,
      maxDay,
      topPaths,
      topReferers: toSortedTop(stats.byReferer, byRefererMap),
      topHosts: stats.byHost
        ? Object.entries(stats.byHost)
            .sort((a, b) => b[1] - a[1])
            .slice(0, 10)
        : [],
      topIps: toSortedTop(stats.byIp, byIpMap),
      topUas: toSortedTop(stats.byUa, byUaMap),
      topIslands: toSortedTop(stats.byIsland, byIslandMap),
    };
  }, [stats]);

  const categoryTotal = stats
    ? Math.max(
        stats.total,
        Object.values(stats.byCategory).reduce((a, b) => a + b, 0),
      )
    : 0;

  const extraSections: Array<{
    key: string;
    title: string;
    label: string;
    rows: Array<[string, number]>;
  }> = derived
    ? [
        {
          key: "referer",
          title: isJa ? "リファラ別上位" : "Top Referers",
          label: isJa ? "リファラ" : "Referer",
          rows: derived.topReferers,
        },
        {
          key: "host",
          title: isJa ? "ホスト別上位" : "Top Hosts",
          label: isJa ? "ホスト" : "Host",
          rows: derived.topHosts,
        },
        {
          key: "ip",
          title: isJa ? "IP別上位" : "Top IPs",
          label: "IP",
          rows: derived.topIps,
        },
        {
          key: "ua",
          title: isJa ? "ユーザーエージェント別上位" : "Top User Agents",
          label: "UA",
          rows: derived.topUas,
        },
        {
          key: "island",
          title: isJa ? "島ID別上位" : "Top Islands",
          label: isJa ? "島" : "Island",
          rows: derived.topIslands,
        },
      ]
    : [];

  return (
    <div className="p-2">
      <h1>{locale.ui.layout.analyzer}</h1>
      <form onSubmit={handleFetch} className="space-x-2 my-2">
        <input
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder={isJa ? "管理パスワード" : "Master Password"}
        />
        <button type="submit" className="classic-btn">
          {isJa ? "解析表示" : "Analyze"}
        </button>
      </form>
      {errorMsg && <p className="err my-2">{errorMsg}</p>}
      {stats && derived && (
        <div className="space-y-4">
          <p>
            {isJa ? "総アクセス数" : "Total Requests"}: {stats.total}
          </p>

          <div>
            <h2>{isJa ? "カテゴリ別集計" : "By Category"}</h2>
            <table>
              <thead>
                <tr>
                  <th>{isJa ? "カテゴリ" : "Category"}</th>
                  <th>{isJa ? "件数" : "Count"}</th>
                  <th>{isJa ? "割合" : "Share"}</th>
                </tr>
              </thead>
              <tbody>
                {Object.entries(stats.byCategory)
                  .sort((a, b) => b[1] - a[1])
                  .map(([cat, cnt]) => (
                    <tr key={cat}>
                      <td>{cat}</td>
                      <td>{cnt}</td>
                      <td>{formatPct(cnt, categoryTotal)}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>

          {derived.dailyEntries.length > 0 && (
            <div>
              <h2>{isJa ? "日別アクセス集計" : "Daily Distribution"}</h2>
              <table>
                <thead>
                  <tr>
                    <th>{isJa ? "日付" : "Date"}</th>
                    <th>{isJa ? "件数" : "Count"}</th>
                    <th>{isJa ? "割合" : "Share"}</th>
                    <th>{isJa ? "グラフ" : "Bar"}</th>
                  </tr>
                </thead>
                <tbody>
                  {derived.dailyEntries.map(([day, cnt]) => (
                    <tr key={day}>
                      <td>{day}</td>
                      <td>{cnt}</td>
                      <td>{formatPct(cnt, derived.dailyTotal)}</td>
                      <td>
                        <div
                          style={{
                            width: `${Math.round((cnt / derived.maxDay) * 160)}px`,
                            height: "10px",
                            backgroundColor: "#059669",
                          }}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div>
            <h2>
              {isJa
                ? "時間帯別アクセス (直近ログ)"
                : "Hourly Distribution (Recent)"}
            </h2>
            <table>
              <thead>
                <tr>
                  <th>{isJa ? "時" : "Hour"}</th>
                  <th>{isJa ? "件数" : "Count"}</th>
                  <th>{isJa ? "割合" : "Share"}</th>
                  <th>{isJa ? "グラフ" : "Bar"}</th>
                </tr>
              </thead>
              <tbody>
                {derived.byHour.map((cnt, hr) => (
                  <tr key={`hr-${hr}`}>
                    <td>{String(hr).padStart(2, "0")}:00</td>
                    <td>{cnt}</td>
                    <td>{formatPct(cnt, derived.recentTotal)}</td>
                    <td>
                      <div
                        style={{
                          width: `${Math.round((cnt / derived.maxHour) * 160)}px`,
                          height: "10px",
                          backgroundColor: "#2563eb",
                        }}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {derived.topPaths.length > 0 && (
            <div>
              <h2>{isJa ? "パス別上位" : "Top Paths"}</h2>
              <table>
                <thead>
                  <tr>
                    <th>{isJa ? "パス" : "Path"}</th>
                    <th>{isJa ? "件数" : "Count"}</th>
                    <th>{isJa ? "割合" : "Share"}</th>
                  </tr>
                </thead>
                <tbody>
                  {derived.topPaths.map(([p, cnt]) => (
                    <tr key={p}>
                      <td>{p}</td>
                      <td>{cnt}</td>
                      <td>{formatPct(cnt, derived.recentTotal)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {extraSections.map((sec) => {
            if (sec.rows.length === 0) return null;
            const secTotal = Math.max(
              1,
              sec.rows.reduce((acc, [, v]) => acc + v, 0),
            );
            return (
              <div key={sec.key}>
                <h2>{sec.title}</h2>
                <table>
                  <thead>
                    <tr>
                      <th>{sec.label}</th>
                      <th>{isJa ? "件数" : "Count"}</th>
                      <th>{isJa ? "割合" : "Share"}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sec.rows.map(([k, cnt]) => (
                      <tr key={`${sec.key}-${k}`}>
                        <td className="max-w-md truncate">{k}</td>
                        <td>{cnt}</td>
                        <td>{formatPct(cnt, secTotal)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          })}

          {stats.recent.length > 0 && (
            <div>
              <h2>{isJa ? "直近アクセス履歴" : "Recent Requests"}</h2>
              <table>
                <thead>
                  <tr>
                    <th>{isJa ? "時刻" : "Time"}</th>
                    <th>{isJa ? "カテゴリ" : "Category"}</th>
                    <th>{isJa ? "パス" : "Path"}</th>
                  </tr>
                </thead>
                <tbody>
                  {stats.recent.slice(0, 20).map((entry, idx) => (
                    <tr key={`${entry.at}-${idx}`}>
                      <td>{new Date(entry.at).toLocaleString()}</td>
                      <td>{entry.category}</td>
                      <td>{entry.path}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
