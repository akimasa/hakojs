import {
  type FormEvent,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";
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
  masked?: boolean;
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
  const [groupByIsland, setGroupByIsland] = useState(false);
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

  const groupedEntries = useMemo(() => {
    const map = new Map<
      string,
      { source: string; sourceIslandId?: number; items: LbbsEntry[] }
    >();
    for (const e of entries) {
      const key =
        e.sourceIslandId !== undefined
          ? `isl-${e.sourceIslandId}`
          : `src-${e.source}`;
      const existing = map.get(key);
      if (existing) {
        existing.items.push(e);
      } else {
        map.set(key, {
          source: e.source,
          sourceIslandId: e.sourceIslandId,
          items: [e],
        });
      }
    }
    return Array.from(map.values());
  }, [entries]);

  function renderTypeBadge(e: LbbsEntry) {
    if (e.postType === "secret" || (e.secret && e.postType !== "ally_secret")) {
      return (
        <span className="text-red-700 font-bold">
          {isJa ? "極秘" : "Secret"}
        </span>
      );
    }
    if (e.postType === "ally_secret") {
      return (
        <span className="text-indigo-700 font-bold">
          {isJa ? "陣営極秘" : "Camp"}
        </span>
      );
    }
    if (e.postType === "anon") {
      return <span className="text-[#666666]">{isJa ? "匿名" : "Anon"}</span>;
    }
    return <span>{isJa ? "公開" : "Public"}</span>;
  }

  function renderMessageCell(e: LbbsEntry) {
    const parsed = parseBbsLine(e.raw);
    const isMasked =
      Boolean(e.masked) ||
      Boolean(parsed?.masked) ||
      (e.secret && (!parsed || parsed.message === "- 極秘 -"));

    if (isMasked) {
      return (
        <span className="text-red-700 italic font-semibold">- 極秘 -</span>
      );
    }

    if (!parsed) {
      return <span>{e.raw}</span>;
    }

    const speakerId = e.speakerIslandId ?? parsed.speakerIslandId;
    const speakerName = e.speakerName || parsed.speakerName;
    const isOwner = parsed.isOwner;

    return (
      <span>
        <span
          className={
            isOwner
              ? "inline-block px-1 mr-1 text-[10px] rounded bg-[#dbeafe] text-[#1e40af] font-bold"
              : "inline-block px-1 mr-1 text-[10px] rounded bg-[#ecfdf5] text-[#065f46]"
          }
        >
          {isOwner ? (isJa ? "島主" : "Owner") : isJa ? "観光" : "Guest"}
        </span>
        <span
          className={isOwner ? "font-bold text-[#1e3a8a]" : "text-[#14532d]"}
        >
          {parsed.name}
        </span>
        {" > "}
        <span>{parsed.message}</span>
        {speakerName && (
          <span className="ml-1.5 text-xs text-[#666666]">
            (
            {speakerId && speakerId > 0 ? (
              <Link to={`/island/${speakerId}`} className="underline">
                {speakerName}
              </Link>
            ) : (
              speakerName
            )}
            )
          </span>
        )}
      </span>
    );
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
        <button
          type="button"
          className="classic-btn"
          onClick={() => setGroupByIsland((v) => !v)}
        >
          {groupByIsland
            ? isJa
              ? "一覧表示に切替"
              : "Switch to Flat List"
            : isJa
              ? "島別グループ表示"
              : "Group by Island"}
        </button>
      </form>
      {error && <p className="text-red-700 text-xs mb-2">{error}</p>}

      {entries.length === 0 ? (
        <p className="center text-[#666666] text-sm">
          {locale.ui.bbs.emptyEntry}
        </p>
      ) : groupByIsland ? (
        <div className="space-y-3">
          {groupedEntries.map((group) => (
            <div
              key={`grp-${group.sourceIslandId ?? group.source}`}
              className="border border-[var(--border-color)] p-2"
            >
              <div className="font-bold text-sm mb-1 border-b border-[#ddeeee] pb-0.5">
                {group.sourceIslandId ? (
                  <Link
                    to={`/island/${group.sourceIslandId}`}
                    className="underline"
                  >
                    {group.source}
                  </Link>
                ) : (
                  group.source
                )}{" "}
                <span className="text-xs font-normal text-[#666666]">
                  ({group.items.length})
                </span>
              </div>
              <table className="w-full text-sm">
                <thead>
                  <tr>
                    <th className="w-20">{isJa ? "種別" : "Type"}</th>
                    <th>{isJa ? "内容" : "Message"}</th>
                  </tr>
                </thead>
                <tbody>
                  {group.items.map((e, idx) => (
                    <tr
                      key={`lbbs-grp-${group.source}-${idx}`}
                      className={e.isRecent ? "font-semibold" : "opacity-80"}
                    >
                      <td className="center whitespace-nowrap text-xs">
                        {renderTypeBadge(e)}
                      </td>
                      <td>{renderMessageCell(e)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        </div>
      ) : (
        <table className="w-full text-sm">
          <thead>
            <tr>
              <th>{isJa ? "掲示板" : "Board"}</th>
              <th>{isJa ? "種別" : "Type"}</th>
              <th>{isJa ? "内容" : "Message"}</th>
            </tr>
          </thead>
          <tbody>
            {entries.map((e, idx) => (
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
                  {renderTypeBadge(e)}
                </td>
                <td>{renderMessageCell(e)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
