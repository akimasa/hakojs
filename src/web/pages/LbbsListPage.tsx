import { type FormEvent, useCallback, useEffect, useState } from "react";
import { useI18n } from "../i18n/I18nContext";
import { apiClient } from "../lib/api";

interface LbbsEntry {
  source: string;
  turn: number;
  isRecent: boolean;
  secret: boolean;
  raw: string;
}

export function LbbsListPage() {
  const { locale } = useI18n();
  const [entries, setEntries] = useState<LbbsEntry[]>([]);
  const [masterPassword, setMasterPassword] = useState("");

  const load = useCallback(async (mp?: string) => {
    const res = await apiClient.api.lbbs.$post({
      json: mp ? { masterPassword: mp } : {},
    });
    if (res.ok) {
      const j = (await res.json()) as { entries: LbbsEntry[] };
      setEntries(j.entries);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    await load(masterPassword);
  }

  return (
    <div className="p-2">
      <h1>{locale.ui.layout.lbbs}</h1>
      <form onSubmit={handleSubmit} className="space-x-2 my-2">
        <input
          type="password"
          value={masterPassword}
          onChange={(e) => setMasterPassword(e.target.value)}
          placeholder="Master Password (optional)"
        />
        <button type="submit">Load</button>
      </form>
      {entries.map((e, idx) => (
        <div
          key={`lbbs-all-${idx}`}
          className={e.isRecent ? "font-bold" : "opacity-80"}
        >
          [{e.source}] {e.secret ? "(Secret) " : ""}
          {e.raw}
        </div>
      ))}
    </div>
  );
}
