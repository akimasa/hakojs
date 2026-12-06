import { type FormEvent, useCallback, useEffect, useState } from "react";
import { Link } from "react-router";
import { parseBbsLine } from "../components/LocalBbs";
import { useI18n } from "../i18n/I18nContext";
import { apiClient, type IslandNameItem } from "../lib/api";

interface LbbsEntry {
  source: string;
  sourceIslandId?: number;
  turn: number;
  isRecent: boolean;
  secret: boolean;
  postType?: "public" | "secret" | "ally_secret" | "anon";
  speakerName?: string;
  speakerIslandId?: number;
  raw: string;
}

export function LbbsListPage() {
  const { locale } = useI18n();
  const isJa = locale.code === "ja";
  const [entries, setEntries] = useState<LbbsEntry[]>([]);
  const [islands, setIslands] = useState<IslandNameItem[]>([]);
  const [viewerIslandId, setViewerIslandId] = useState(
    () => localStorage.getItem("islandid") ?? "",
  );
  const [password, setPassword] = useState(
    () => localStorage.getItem("password") ?? "",
  );
  const [masterPassword, setMasterPassword] = useState("");
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    async (opts?: { mp?: string; vid?: string; pw?: string }) => {
      setError(null);
      const vidNum = opts?.vid ? Number.parseInt(opts.vid, 10) : Number.NaN;
      const payload: {
        masterPassword?: string;
        viewerIslandId?: number;
        password?: string;
      } = {};
      if (opts?.mp) payload.masterPassword = opts.mp;
      if (!Number.isNaN(vidNum) && vidNum > 0 && opts?.pw) {
        payload.viewerIslandId = vidNum;
        payload.password = opts.pw;
      }
      const res = await apiClient.api.lbbs.$post({ json: payload });
      if (res.ok) {
        const j = (await res.json()) as { entries: LbbsEntry[] };
        setEntries(j.entries);
      } else {
        setError(
          isJa
            ? "認証に失敗しました（パスワードを確認してください）。"
            : "Authentication failed (please check your password).",
        );
      }
    },
    [isJa],
  );

  useEffect(() => {
    void load();
    void apiClient.api.islands.names.$get().then(async (res) => {
      if (res.ok) {
        setIslands((await res.json()) as IslandNameItem[]);
      }
    });
  }, [load]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    await load({ mp: masterPassword, vid: viewerIslandId, pw: password });
  }

  return (
    <div className="p-2">
      <h1>{locale.ui.layout.lbbs}</h1>
      <form
        onSubmit={handleSubmit}
        className="flex flex-wrap items-center gap-2 my-2 text-xs"
      >
        <label className="inline-flex items-center gap-1">
          <span>{isJa ? "自島認証:" : "Island Auth:"}</span>
          <select
            value={viewerIslandId}
            onChange={(e) => setViewerIslandId(e.target.value)}
          >
            <option value="">{isJa ? "(未選択)" : "(None)"}</option>
            {islands.map((isl) => (
              <option key={isl.id} value={isl.id}>
                {isl.name} (#{isl.id})
              </option>
            ))}
          </select>
        </label>
        <input
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder={isJa ? "島パスワード" : "Island Password"}
          size={14}
        />
        <input
          type="password"
          value={masterPassword}
          onChange={(e) => setMasterPassword(e.target.value)}
          placeholder={
            isJa ? "管理人パスワード(任意)" : "Master Password (opt)"
          }
          size={18}
        />
        <button type="submit" className="classic-btn">
          {isJa ? "読み込み" : "Load"}
        </button>
      </form>
      {error && <p className="text-red-700 text-xs mb-2">{error}</p>}
      <table className="w-full text-sm">
        <thead>
          <tr>
            <th>{isJa ? "掲示板" : "Board"}</th>
            <th>{isJa ? "種別" : "Type"}</th>
            <th>{isJa ? "内容" : "Message"}</th>
          </tr>
        </thead>
        <tbody>
          {entries.length === 0 ? (
            <tr>
              <td colSpan={3} className="center text-[#666666]">
                {locale.ui.bbs.emptyEntry}
              </td>
            </tr>
          ) : (
            entries.map((e, idx) => {
              const parsed = parseBbsLine(e.raw);
              return (
                <tr
                  key={`lbbs-all-${idx}`}
                  className={e.isRecent ? "font-semibold" : "opacity-80"}
                >
                  <td className="whitespace-nowrap">
                    {e.sourceIslandId ? (
                      <Link
                        to={`/island/${e.sourceIslandId}`}
                        className="underline"
                      >
                        {e.source}
                      </Link>
                    ) : (
                      e.source
                    )}
                  </td>
                  <td className="center whitespace-nowrap text-xs">
                    {e.postType === "secret" ? (
                      <span className="text-red-700 font-bold">
                        {isJa ? "極秘" : "Secret"}
                      </span>
                    ) : e.postType === "ally_secret" ? (
                      <span className="text-indigo-700 font-bold">
                        {isJa ? "陣営極秘" : "Camp"}
                      </span>
                    ) : e.postType === "anon" ? (
                      <span className="text-[#666666]">
                        {isJa ? "匿名" : "Anon"}
                      </span>
                    ) : (
                      <span>{isJa ? "公開" : "Public"}</span>
                    )}
                  </td>
                  <td>
                    {parsed ? (
                      <>
                        <span>
                          {parsed.name} &gt; {parsed.message}
                        </span>
                        {parsed.speakerName && (
                          <span className="ml-1.5 text-xs text-[#666666]">
                            ({parsed.speakerName})
                          </span>
                        )}
                      </>
                    ) : (
                      e.raw
                    )}
                  </td>
                </tr>
              );
            })
          )}
        </tbody>
      </table>
    </div>
  );
}
