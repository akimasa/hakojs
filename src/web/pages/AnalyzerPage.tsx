import { type FormEvent, useState } from "react";
import { useI18n } from "../i18n/I18nContext";
import { apiClient } from "../lib/api";

export function AnalyzerPage() {
  const { locale } = useI18n();
  const [password, setPassword] = useState("");
  const [stats, setStats] = useState<{
    total: number;
    byCategory: Record<string, number>;
    recent: Array<{ path: string; category: string; at: number }>;
  } | null>(null);

  async function handleFetch(e: FormEvent) {
    e.preventDefault();
    const res = await apiClient.api.analyzer.$post({ json: { password } });
    if (res.ok) {
      setStats(await res.json());
    }
  }

  return (
    <div className="p-2">
      <h1>{locale.ui.layout.analyzer}</h1>
      <form onSubmit={handleFetch} className="space-x-2 my-2">
        <input
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="Master Password"
        />
        <button type="submit">Analyze</button>
      </form>
      {stats && (
        <div>
          <p>Total Requests: {stats.total}</p>
          <table>
            <thead>
              <tr>
                <th>Category</th>
                <th>Count</th>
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
      )}
    </div>
  );
}
