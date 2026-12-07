import { type FormEvent, useMemo, useState } from "react";
import { useI18n } from "../i18n/I18nContext";
import { apiClient } from "../lib/api";

interface AnalyzerStats {
  total: number;
  byCategory: Record<string, number>;
  recent: Array<{ path: string; category: string; at: number }>;
}

export function AnalyzerPage() {
  const { localeCode, locale } = useI18n();
  const isJa = localeCode === "ja";
  const [password, setPassword] = useState("");
  const [stats, setStats] = useState<AnalyzerStats | null>(null);

  async function handleFetch(e: FormEvent) {
    e.preventDefault();
    const res = await apiClient.api.analyzer.$post({ json: { password } });
    if (res.ok) {
      setStats(await res.json());
    }
  }

  const derived = useMemo(() => {
    if (!stats) return null;
    const byHour = Array.from({ length: 24 }, () => 0);
    const byPath = new Map<string, number>();
    for (const entry of stats.recent) {
      const hour = new Date(entry.at).getHours();
      if (hour >= 0 && hour < 24) {
        byHour[hour]++;
      }
      byPath.set(entry.path, (byPath.get(entry.path) ?? 0) + 1);
    }
    const maxHour = Math.max(1, ...byHour);
    const topPaths = [...byPath.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10);
    return { byHour, maxHour, topPaths };
  }, [stats]);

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
        <button type="submit">{isJa ? "解析表示" : "Analyze"}</button>
      </form>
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
                </tr>
              </thead>
              <tbody>
                {Object.entries(stats.byCategory).map(([cat, cnt]) => (
                  <tr key={cat}>
                    <td>{cat}</td>
                    <td>{cnt}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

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
                  <th>{isJa ? "グラフ" : "Bar"}</th>
                </tr>
              </thead>
              <tbody>
                {derived.byHour.map((cnt, hr) => (
                  <tr key={`hr-${hr}`}>
                    <td>{String(hr).padStart(2, "0")}:00</td>
                    <td>{cnt}</td>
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
                  </tr>
                </thead>
                <tbody>
                  {derived.topPaths.map(([p, cnt]) => (
                    <tr key={p}>
                      <td>{p}</td>
                      <td>{cnt}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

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
                  {stats.recent
                    .slice(-20)
                    .reverse()
                    .map((entry, idx) => (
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
