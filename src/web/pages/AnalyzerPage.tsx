import { type FormEvent, useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { useI18n } from "../i18n/I18nContext";
import { apiClient } from "../lib/api";

export interface AnalyzerRecentEntry {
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

export interface AnalyzerStats {
  total: number;
  byCategory: Record<string, number>;
  recent: AnalyzerRecentEntry[];
  byDate?: Record<string, number>;
  byDay?: Record<string, number>;
  byHour?: Record<string, number> | number[];
  byReferer?: Record<string, number>;
  byHost?: Record<string, number>;
  byIp?: Record<string, number>;
  byUa?: Record<string, number>;
  byIsland?: Record<string, number>;
  authenticated?: boolean;
  refererHide?: boolean;
}

const JST_OFFSET_MS = 9 * 60 * 60 * 1000;

function formatPct(count: number, total: number): string {
  if (total <= 0) return "0.0%";
  return `${((count / total) * 100).toFixed(1)}%`;
}

export function toJstDayKey(timestamp: number): string {
  const d = new Date(timestamp + JST_OFFSET_MS);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function toJstHour(timestamp: number): number {
  return new Date(timestamp + JST_OFFSET_MS).getUTCHours();
}

/**
 * Perl analyzer.cgi:207-212: ホスト名正規化 (*.domain.co.jp / YahooBB***.bbtec.net)
 */
export function normalizeAnalyzerHost(host: string): string {
  const trimmed = host.trim();
  const jpMatch = trimmed.match(/^.+\.([^.]+)\.(ac|ne|go|gr|co|or|ad)\.jp$/i);
  if (jpMatch) {
    return `*.${jpMatch[1]}.${jpMatch[2]}.jp`;
  }
  if (/^YahooBB\d+\.bbtec\.net$/i.test(trimmed)) {
    return "YahooBB***.bbtec.net";
  }
  return trimmed;
}

export function isSafeHttpUrl(raw: string): boolean {
  return /^https?:\/\/[^\s<>"]+$/i.test(raw.trim());
}

export function buildDerivedAnalyzerStats(stats: AnalyzerStats) {
  const byHour = Array.from({ length: 24 }, () => 0);
  if (Array.isArray(stats.byHour)) {
    for (let h = 0; h < 24; h++) {
      byHour[h] = stats.byHour[h] ?? 0;
    }
  } else if (stats.byHour) {
    for (const [k, v] of Object.entries(stats.byHour)) {
      const hr = Number.parseInt(k, 10);
      if (!Number.isNaN(hr) && hr >= 0 && hr < 24) {
        byHour[hr] = v;
      }
    }
  }

  const hasApiHour =
    (Array.isArray(stats.byHour) && stats.byHour.some((v) => v > 0)) ||
    (stats.byHour !== undefined &&
      !Array.isArray(stats.byHour) &&
      Object.values(stats.byHour).some((v) => v > 0));

  const byPath = new Map<string, number>();
  const byDayMap = new Map<string, number>();
  const byRefererMap = new Map<string, number>();
  const byHostMap = new Map<string, number>();
  const byIpMap = new Map<string, number>();
  const byUaMap = new Map<string, number>();
  const byIslandMap = new Map<string, number>();

  for (const entry of stats.recent) {
    if (!hasApiHour) {
      const hour = toJstHour(entry.at);
      if (hour >= 0 && hour < 24) {
        byHour[hour]++;
      }
    }
    byPath.set(entry.path, (byPath.get(entry.path) ?? 0) + 1);
    const dayKey = toJstDayKey(entry.at);
    byDayMap.set(dayKey, (byDayMap.get(dayKey) ?? 0) + 1);
    const refKey = entry.referer || "none";
    byRefererMap.set(refKey, (byRefererMap.get(refKey) ?? 0) + 1);

    const hostKey = entry.host ? normalizeAnalyzerHost(entry.host) : "none";
    byHostMap.set(hostKey, (byHostMap.get(hostKey) ?? 0) + 1);

    const ipKey = entry.ip || "none";
    byIpMap.set(ipKey, (byIpMap.get(ipKey) ?? 0) + 1);

    const uaKey = entry.userAgent ?? entry.ua ?? "none";
    byUaMap.set(uaKey, (byUaMap.get(uaKey) ?? 0) + 1);

    const islandKey =
      entry.islandId !== undefined
        ? typeof entry.islandId === "number"
          ? `#${entry.islandId}`
          : entry.islandId
        : "none";
    byIslandMap.set(islandKey, (byIslandMap.get(islandKey) ?? 0) + 1);
  }

  const dailySource = stats.byDate ?? stats.byDay;
  const dailyEntries: Array<[string, number]> = dailySource
    ? Object.entries(dailySource).sort((a, b) => b[0].localeCompare(a[0]))
    : [...byDayMap.entries()].sort((a, b) => b[0].localeCompare(a[0]));

  // Perl analyzer.cgi:176-269: 各カテゴリの実記録合計を分母にし、割合合計が100%になるよう算出する
  const recentTotal = Math.max(1, stats.recent.length);
  const hourSum = byHour.reduce((acc, v) => acc + v, 0);
  const hourTotal = Math.max(1, hourSum);
  const dailySum = dailyEntries.reduce((acc, [, v]) => acc + v, 0);
  const dailyTotal = Math.max(1, dailySum);
  const maxHour = Math.max(1, ...byHour);
  const maxDay = Math.max(1, ...dailyEntries.map(([, v]) => v));
  const topPaths = [...byPath.entries()].sort((a, b) => b[1] - a[1]);

  // Perl analyzer.cgi:259-266: 空値は 'none' として計上し、Top 10 打ち切りせず全件降順表示。
  // 200キー上限超過ドロップ分は 'none' に合算せず、当該カテゴリの実際の記録合計を分母とする。
  const toSortedTop = (
    apiRec: Record<string, number> | undefined,
    fallback: Map<string, number>,
  ): { rows: Array<[string, number]>; total: number } => {
    const map = new Map<string, number>();
    if (apiRec && Object.keys(apiRec).length > 0) {
      for (const [k, v] of Object.entries(apiRec)) {
        const key = k === "" ? "none" : k;
        map.set(key, (map.get(key) ?? 0) + v);
      }
    } else {
      for (const [k, v] of fallback.entries()) {
        map.set(k, v);
      }
    }
    const sum = [...map.values()].reduce((acc, v) => acc + v, 0);
    return {
      rows: [...map.entries()].sort((a, b) => b[1] - a[1]),
      total: Math.max(1, sum),
    };
  };

  return {
    byHour,
    hourTotal,
    maxHour,
    recentTotal,
    dailyEntries,
    dailyTotal,
    maxDay,
    topPaths,
    topReferers: toSortedTop(stats.byReferer, byRefererMap),
    topHosts: toSortedTop(stats.byHost, byHostMap),
    topIps: toSortedTop(stats.byIp, byIpMap),
    topUas: toSortedTop(stats.byUa, byUaMap),
    topIslands: toSortedTop(stats.byIsland, byIslandMap),
  };
}

export function AnalyzerPage() {
  const { localeCode, locale, resolveApiError } = useI18n();
  const isJa = localeCode === "ja";
  const [searchParams] = useSearchParams();
  const [password, setPassword] = useState("");
  const [stats, setStats] = useState<AnalyzerStats | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const sweepUrl = searchParams.get("url");

  const derived = useMemo(
    () => (stats ? buildDerivedAnalyzerStats(stats) : null),
    [stats],
  );

  // 未認証時は公開カテゴリ（日別・時間帯・UA）のみ初期表示（ホスト別集計は非公開）
  useEffect(() => {
    if (sweepUrl) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await apiClient.api.analyzer.$get();
        if (res.ok && !cancelled) {
          setStats((await res.json()) as AnalyzerStats);
        }
      } catch {
        // ignore initial public fetch failure
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [sweepUrl]);

  // Perl analyzer.cgi:93-127: Referrer-Sweeper (?url=...)
  if (sweepUrl) {
    const valid = isSafeHttpUrl(sweepUrl);
    return (
      <div className="p-4 space-y-3">
        <h1>Referrer-Sweeper</h1>
        {valid ? (
          <>
            <p className="text-sm">
              {isJa
                ? "リファラを送出せずに外部リンクへ移動します。下のリンクをクリックしてください。"
                : "Navigating to external URL without sending Referer header. Click the link below."}
            </p>
            <div>
              <a
                href={sweepUrl}
                target="_blank"
                rel="noreferrer noopener"
                className="underline font-mono text-sm break-all"
              >
                {sweepUrl}
              </a>
            </div>
          </>
        ) : (
          <p className="err text-sm">
            {isJa ? "不正なURLです。" : "Invalid URL."}
          </p>
        )}
        <div>
          <Link to="/analyzer" className="underline text-xs">
            {isJa ? "[アクセス解析へ戻る]" : "[Back to Analyzer]"}
          </Link>
        </div>
      </div>
    );
  }

  async function handleFetch(e: FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    if (!password) {
      const res = await apiClient.api.analyzer.$get();
      if (res.ok) {
        setStats((await res.json()) as AnalyzerStats);
      } else {
        setErrorMsg(
          isJa
            ? "アクセス解析の取得に失敗しました。"
            : "Failed to load access analytics.",
        );
      }
      return;
    }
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

  const categoryTotal = stats
    ? Math.max(
        stats.total,
        Object.values(stats.byCategory).reduce((a, b) => a + b, 0),
      )
    : 0;

  const isAuthenticated = stats?.authenticated !== false;
  const refererHide = !isAuthenticated || (stats?.refererHide ?? true);

  const extraSections: Array<{
    key: string;
    title: string;
    label: string;
    rows: Array<[string, number]>;
    total: number;
    isReferer?: boolean;
  }> = derived
    ? [
        ...(refererHide
          ? []
          : [
              {
                key: "referer",
                title: isJa ? "リファラ別集計" : "By Referer",
                label: isJa ? "リファラ" : "Referer",
                rows: derived.topReferers.rows,
                total: derived.topReferers.total,
                isReferer: true,
              },
            ]),
        ...(isAuthenticated
          ? [
              {
                key: "host",
                title: isJa ? "ホスト別集計" : "By Host",
                label: isJa ? "ホスト" : "Host",
                rows: derived.topHosts.rows,
                total: derived.topHosts.total,
              },
              {
                key: "ip",
                title: isJa ? "IP別集計" : "By IP",
                label: "IP",
                rows: derived.topIps.rows,
                total: derived.topIps.total,
              },
            ]
          : []),
        {
          key: "ua",
          title: isJa ? "ユーザーエージェント別集計" : "By User Agent",
          label: "UA",
          rows: derived.topUas.rows,
          total: derived.topUas.total,
        },
        ...(isAuthenticated
          ? [
              {
                key: "island",
                title: isJa ? "島ID別集計" : "By Island",
                label: isJa ? "島" : "Island",
                rows: derived.topIslands.rows,
                total: derived.topIslands.total,
              },
            ]
          : []),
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
          {!isAuthenticated && (
            <p className="text-xs opacity-80">
              {isJa
                ? "未認証モード（公開カテゴリのみ表示中）：管理パスワードを入力するとホスト・IP・島ID・リファラ・直近アクセス履歴を表示できます。"
                : "Public mode (public categories only): enter the master password to view Host, IP, Island ID, Referer, and recent access logs."}
            </p>
          )}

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
                ? "時間帯別アクセス (JST 00〜23時)"
                : "Hourly Distribution (JST 00-23)"}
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
                    <td>{formatPct(cnt, derived.hourTotal)}</td>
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

          {isAuthenticated && derived.topPaths.length > 0 && (
            <div>
              <h2>{isJa ? "パス別集計" : "By Path"}</h2>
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
                        <td className="max-w-md truncate">
                          {sec.isReferer && isSafeHttpUrl(k) ? (
                            <Link
                              to={`/analyzer?url=${encodeURIComponent(k)}`}
                              className="underline"
                            >
                              {k}
                            </Link>
                          ) : (
                            k
                          )}
                        </td>
                        <td>{cnt}</td>
                        <td>{formatPct(cnt, sec.total)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          })}

          {isAuthenticated && stats.recent.length > 0 && (
            <div>
              <h2>
                {isJa
                  ? "直近アクセス履歴 (最大50件)"
                  : "Recent Requests (Top 50)"}
              </h2>
              <div className="overflow-x-auto">
                <table className="text-xs">
                  <thead>
                    <tr>
                      <th>{isJa ? "時刻" : "Date"}</th>
                      <th>{isJa ? "島ID" : "ID"}</th>
                      <th>{isJa ? "ホスト" : "Host"}</th>
                      <th>IP</th>
                      <th>{isJa ? "ブラウザ (UA)" : "Agent"}</th>
                      {!refererHide && <th>{isJa ? "リファラ" : "Referer"}</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {stats.recent.slice(0, 50).map((entry, idx) => {
                      const uaVal = entry.userAgent ?? entry.ua ?? "-";
                      const islandLabel =
                        entry.islandId !== undefined
                          ? typeof entry.islandId === "number"
                            ? `#${entry.islandId}`
                            : entry.islandId
                          : "-";
                      return (
                        <tr key={`${entry.at}-${idx}`}>
                          <td className="whitespace-nowrap font-mono">
                            {new Date(entry.at).toLocaleString(
                              locale.dateLocale,
                              { timeZone: "Asia/Tokyo" },
                            )}
                          </td>
                          <td className="font-mono">{islandLabel}</td>
                          <td className="max-w-36 truncate">
                            {entry.host || "-"}
                          </td>
                          <td className="font-mono">{entry.ip || "-"}</td>
                          <td className="max-w-44 truncate">{uaVal}</td>
                          {!refererHide && (
                            <td className="max-w-52 truncate">
                              {entry.referer && isSafeHttpUrl(entry.referer) ? (
                                <Link
                                  to={`/analyzer?url=${encodeURIComponent(entry.referer)}`}
                                  className="underline"
                                >
                                  {entry.referer}
                                </Link>
                              ) : (
                                entry.referer || "-"
                              )}
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
