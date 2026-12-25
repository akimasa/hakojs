import {
  type FormEvent,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";
import { Link } from "react-router";
import {
  formatBbsSpeakerName,
  isSpeakerIslandAlive,
  parseBbsLine,
} from "../components/LocalBbs";
import { useI18n } from "../i18n/I18nContext";
import {
  apiClient,
  fetchViewInfo,
  type IslandNameItem,
  type IslandSummaryItem,
  isMaintenanceResponse,
  maintenanceFetch,
} from "../lib/api";
import { buildIslandSelectOptions } from "../lib/islandList";

export interface LbbsEntry {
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

/**
 * Perl lbbslist.cgi:378-384, 395 のビット順で ■/□ 文字列を生成する。
 */
const ORDER_FLAG_BITS = [4, 5, 7, 11, 3, 8, 6, 9, 10] as const;

export function formatOrderFlags(order?: number): string {
  if (order === undefined || order === null) return "";
  return ORDER_FLAG_BITS.map((bit) =>
    (order & (1 << bit)) !== 0 ? "■" : "□",
  ).join("");
}

/**
 * Perl lbbslist.cgi:45, 433: 強調ターン下限クランプ (Math.max(1, currentTurn - 30))
 */
export function isRecentLbbsTurn(
  entryTurn: number,
  currentTurn: number,
  kyoutyouTurn = 30,
): boolean {
  const threshold = Math.max(1, currentTurn - kyoutyouTurn);
  return entryTurn >= threshold;
}

/**
 * Perl lbbslist.cgi:92-96: 島 → 宇宙マップ(Space) → 海域マップ(Ocean) の順に並べる。
 */
export function sortLbbsEntriesSpaceFirst<
  T extends { source: string; sourceIslandId?: number },
>(entries: T[]): T[] {
  const islands: T[] = [];
  const space: T[] = [];
  const ocean: T[] = [];
  const other: T[] = [];
  for (const e of entries) {
    if (e.sourceIslandId !== undefined && e.sourceIslandId > 0) {
      islands.push(e);
    } else if (e.source === "Space" || e.source === "宇宙マップ") {
      space.push(e);
    } else if (e.source === "Ocean" || e.source === "海域マップ") {
      ocean.push(e);
    } else {
      other.push(e);
    }
  }
  return [...islands, ...space, ...ocean, ...other];
}

export type LbbsSourceFilter = "all" | "island" | "space" | "ocean";
export type LbbsVisibilityFilter = "all" | "public" | "secret";

export function isSecretLbbsEntry(
  entry: Pick<LbbsEntry, "secret" | "masked" | "postType">,
): boolean {
  return Boolean(
    entry.masked ||
      entry.secret ||
      entry.postType === "secret" ||
      entry.postType === "ally_secret",
  );
}

export function matchesLbbsSourceFilter(
  entry: Pick<LbbsEntry, "source" | "sourceIslandId">,
  sourceFilter: LbbsSourceFilter,
): boolean {
  if (sourceFilter === "all") return true;
  const isIsland =
    entry.sourceIslandId !== undefined && entry.sourceIslandId > 0;
  if (sourceFilter === "island") return isIsland;
  if (sourceFilter === "space") {
    return (
      !isIsland && (entry.source === "Space" || entry.source === "宇宙マップ")
    );
  }
  return (
    !isIsland && (entry.source === "Ocean" || entry.source === "海域マップ")
  );
}

export function filterLbbsEntries<
  T extends Pick<
    LbbsEntry,
    "source" | "sourceIslandId" | "secret" | "masked" | "postType"
  >,
>(
  entries: T[],
  sourceFilter: LbbsSourceFilter,
  visibilityFilter: LbbsVisibilityFilter,
): T[] {
  return entries.filter((entry) => {
    if (!matchesLbbsSourceFilter(entry, sourceFilter)) return false;
    if (visibilityFilter === "public") return !isSecretLbbsEntry(entry);
    if (visibilityFilter === "secret") return isSecretLbbsEntry(entry);
    return true;
  });
}

export function shouldShowBoardForSourceFilter(
  boardKind: "island" | "space" | "ocean",
  sourceFilter: LbbsSourceFilter,
): boolean {
  return sourceFilter === "all" || boardKind === sourceFilter;
}

export function parseDirectPostTarget(
  targetValue: string,
):
  | { kind: "island"; id: number }
  | { kind: "space" }
  | { kind: "ocean" }
  | null {
  if (targetValue === "space") return { kind: "space" };
  if (targetValue === "ocean") return { kind: "ocean" };
  const id = Number.parseInt(targetValue, 10);
  if (!Number.isNaN(id) && id > 0) return { kind: "island", id };
  return null;
}

/**
 * Perl lbbslist.cgi:425-467: 記帳の無い行も番号を付けて出し、常に lbbsMax 行にする。
 */
export function padLbbsRows(
  items: readonly LbbsEntry[],
  lbbsMax: number,
): Array<LbbsEntry | null> {
  const blanks = Math.max(0, lbbsMax - items.length);
  return [...items, ...Array.from({ length: blanks }, () => null)];
}

interface IslandBoardMeta {
  id: number;
  name: string;
  comment: string;
  orderFlags?: number;
}

export function LbbsListPage() {
  const { locale } = useI18n();
  const isJa = locale.code === "ja";
  const [entries, setEntries] = useState<LbbsEntry[]>([]);
  const [currentTurn, setCurrentTurn] = useState(1);
  const [lbbsMax, setLbbsMax] = useState(0);
  const [islands, setIslands] = useState<IslandNameItem[]>([]);
  const [islandMetas, setIslandMetas] = useState<IslandBoardMeta[]>([]);
  const [viewerIslandId, setViewerIslandId] = useState(
    () => localStorage.getItem("islandid") ?? "",
  );
  const [password, setPassword] = useState(
    () => localStorage.getItem("password") ?? "",
  );
  const [masterPassword, setMasterPassword] = useState("");
  const [groupByIsland, setGroupByIsland] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [postName, setPostName] = useState(
    () => localStorage.getItem("lbbs_name") ?? "",
  );
  const [postDrafts, setPostDrafts] = useState<Record<string, string>>({});
  const [postTypes, setPostTypes] = useState<
    Record<string, "public" | "secret">
  >({});
  const [postStatus, setPostStatus] = useState<string | null>(null);
  const [sourceFilter, setSourceFilter] = useState<LbbsSourceFilter>("all");
  const [visibilityFilter, setVisibilityFilter] =
    useState<LbbsVisibilityFilter>("all");
  const [flatPostTarget, setFlatPostTarget] = useState<string>("space");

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
        setEntries(sortLbbsEntriesSpaceFirst(j.entries));
      } else {
        setError(
          isJa
            ? "一覧を読み込めませんでした。"
            : "Failed to load the message list.",
        );
      }
    },
    [isJa],
  );

  useEffect(() => {
    const savedVid = localStorage.getItem("islandid") ?? "";
    const savedPw = localStorage.getItem("password") ?? "";
    void load({ vid: savedVid, pw: savedPw });
    void Promise.all([
      apiClient.api.islands.names.$get(),
      apiClient.api.islands.$get(),
    ]).then(async ([namesRes, summaryRes]) => {
      if (namesRes.ok) {
        setIslands((await namesRes.json()) as IslandNameItem[]);
      }
      if (summaryRes.ok || isMaintenanceResponse(summaryRes)) {
        const sum = summaryRes.ok
          ? await summaryRes.json()
          : await fetchViewInfo();
        setCurrentTurn(sum.islandTurn ?? 1);
        setLbbsMax(sum.settings?.lbbsMax ?? 0);
        setIslandMetas(
          sum.islands.map(
            (
              i: Pick<IslandSummaryItem, "id" | "name" | "comment"> & {
                orderFlags?: number;
                order?: number;
              },
            ) => ({
              id: i.id,
              name: i.name,
              comment: i.comment ?? "",
              orderFlags: i.orderFlags ?? i.order,
            }),
          ),
        );
      }
    });
  }, [load]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    await load({ mp: masterPassword, vid: viewerIslandId, pw: password });
  }

  async function handleDirectPost(
    boardKey: string,
    target:
      | { kind: "island"; id: number }
      | { kind: "space" }
      | { kind: "ocean" },
  ) {
    const msg = (postDrafts[boardKey] ?? "").trim();
    const author = postName.trim();
    if (!msg || !author) {
      setPostStatus(
        isJa ? "名前と内容を入力してください。" : "Enter name and message.",
      );
      return;
    }
    setPostStatus(null);
    const pType = postTypes[boardKey] ?? "public";
    const vidNum = Number.parseInt(viewerIslandId, 10);
    const hasVid = !Number.isNaN(vidNum) && vidNum > 0;
    const effectivePassword = password || masterPassword || undefined;
    const isMasterOnly = !password && Boolean(masterPassword);
    let res: Response;
    if (target.kind === "island") {
      const isOwner = hasVid && vidNum === target.id && Boolean(password);
      const postToIsland = (
        mode: "owner" | "foreigner" | "tourist",
        foreignerId?: number,
      ) =>
        maintenanceFetch(`/api/island/${target.id}/bbs`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            mode,
            postType: pType,
            name: author,
            message: msg,
            password: effectivePassword,
            foreignerId,
          }),
        });
      if (isOwner || isMasterOnly) {
        res = await postToIsland("owner");
        if (isOwner && res.status === 403) {
          // 島主として通らなくても、ゲスト用パスワードなら GUEST として記帳できる
          // (Perl lbbslist.cgi:419 は自島への記帳も外国者モードで送る)
          res = await postToIsland("foreigner", vidNum);
        }
      } else {
        res = await postToIsland(
          effectivePassword ? "foreigner" : "tourist",
          hasVid ? vidNum : undefined,
        );
      }
    } else if (target.kind === "space") {
      res = await maintenanceFetch("/api/space/bbs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: author,
          message: msg,
          postType: pType,
          foreignerId: !isMasterOnly && hasVid ? vidNum : undefined,
          password: effectivePassword,
        }),
      });
    } else {
      res = await maintenanceFetch("/api/ocean/bbs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: author,
          message: msg,
          postType: pType,
          foreignerId: !isMasterOnly && hasVid ? vidNum : undefined,
          password: effectivePassword,
        }),
      });
    }

    if (res.ok) {
      localStorage.setItem("lbbs_name", author);
      setPostDrafts((prev) => ({ ...prev, [boardKey]: "" }));
      setPostStatus(locale.ui.bbs.postedOk);
      await load({ mp: masterPassword, vid: viewerIslandId, pw: password });
    } else {
      setPostStatus(locale.ui.bbs.postFailed);
    }
  }

  const filteredEntries = useMemo(
    () => filterLbbsEntries(entries, sourceFilter, visibilityFilter),
    [entries, sourceFilter, visibilityFilter],
  );

  const existingIslandIds = useMemo(
    () => new Set(islands.map((isl) => isl.id)),
    [islands],
  );

  const groupedBoards = useMemo(() => {
    const byIsland = new Map<number, LbbsEntry[]>();
    const spaceItems: LbbsEntry[] = [];
    const oceanItems: LbbsEntry[] = [];

    for (const e of filteredEntries) {
      if (e.sourceIslandId !== undefined && e.sourceIslandId > 0) {
        const arr = byIsland.get(e.sourceIslandId) ?? [];
        arr.push(e);
        byIsland.set(e.sourceIslandId, arr);
      } else if (e.source === "Space" || e.source === "宇宙マップ") {
        spaceItems.push(e);
      } else if (e.source === "Ocean" || e.source === "海域マップ") {
        oceanItems.push(e);
      }
    }

    const boards: Array<{
      key: string;
      source: string;
      linkTo: string;
      comment: string;
      orderStr: string;
      target:
        | { kind: "island"; id: number }
        | { kind: "space" }
        | { kind: "ocean" };
      items: LbbsEntry[];
    }> = [];

    // 全島を含める（投稿0件の島も表示）
    const seenIds = new Set<number>();
    for (const meta of islandMetas) {
      seenIds.add(meta.id);
      boards.push({
        key: `isl-${meta.id}`,
        source: locale.format.islandName(meta.name),
        linkTo: `/island/${meta.id}`,
        comment: meta.comment,
        orderStr: formatOrderFlags(meta.orderFlags),
        target: { kind: "island", id: meta.id },
        items: byIsland.get(meta.id) ?? [],
      });
    }
    for (const [id, items] of byIsland.entries()) {
      if (seenIds.has(id)) continue;
      boards.push({
        key: `isl-${id}`,
        source: items[0]?.source ?? `#${id}`,
        linkTo: `/island/${id}`,
        comment: "",
        orderStr: "",
        target: { kind: "island", id },
        items,
      });
    }

    // Perl lbbslist.cgi:95-96 準拠: Space -> Ocean の順
    boards.push({
      key: "src-space",
      source: isJa ? "宇宙マップ" : "Space",
      linkTo: "/space",
      comment: "",
      orderStr: "",
      target: { kind: "space" },
      items: spaceItems,
    });
    boards.push({
      key: "src-ocean",
      source: isJa ? "海域マップ" : "Ocean",
      linkTo: "/ocean",
      comment: "",
      orderStr: "",
      target: { kind: "ocean" },
      items: oceanItems,
    });

    return boards.filter((b) =>
      shouldShowBoardForSourceFilter(b.target.kind, sourceFilter),
    );
  }, [filteredEntries, isJa, islandMetas, locale.format, sourceFilter]);

  const showDirectPostForm =
    Boolean(masterPassword) ||
    (Boolean(viewerIslandId) && Number.parseInt(viewerIslandId, 10) > 0);

  function renderSourceLink(e: LbbsEntry) {
    if (e.sourceIslandId) {
      return (
        <Link to={`/island/${e.sourceIslandId}`} className="underline">
          {e.source}
        </Link>
      );
    }
    if (e.source === "Space" || e.source === "宇宙マップ") {
      return (
        <Link to="/space" className="underline">
          {isJa ? "宇宙マップ" : "Space"}
        </Link>
      );
    }
    if (e.source === "Ocean" || e.source === "海域マップ") {
      return (
        <Link to="/ocean" className="underline">
          {isJa ? "海域マップ" : "Ocean"}
        </Link>
      );
    }
    return <span>{e.source}</span>;
  }

  function renderTypeBadge(e: LbbsEntry) {
    if (e.masked) {
      return (
        <span className="text-red-700 font-bold">
          {isJa ? "極秘" : "Secret"}
        </span>
      );
    }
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
            {!isOwner && "("}
            {isSpeakerIslandAlive(speakerId, existingIslandIds) ? (
              <Link to={`/island/${speakerId}`} className="underline">
                {formatBbsSpeakerName(
                  { speakerName, speakerIslandId: speakerId },
                  locale.format.islandName,
                )}
              </Link>
            ) : (
              speakerName
            )}
            {!isOwner && ")"}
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
            {buildIslandSelectOptions(islands, {
              // Perl lbbslist.cgi:191-197 は所属陣営を読まないので、陣営の印は付かない
              showAllyMarks: false,
              formatName: locale.format.islandName,
              suffix: (isl) => ` (#${isl.id})`,
            }).map((opt) => (
              <option key={opt.id} value={opt.id}>
                {opt.label}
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
      <div className="flex flex-wrap items-center gap-3 my-2 text-xs">
        <label className="inline-flex items-center gap-1">
          <span>{locale.ui.bbs.filterSourceLabel}</span>
          <select
            value={sourceFilter}
            onChange={(e) =>
              setSourceFilter(e.target.value as LbbsSourceFilter)
            }
            aria-label={locale.ui.bbs.filterSourceLabel}
          >
            <option value="all">{locale.ui.bbs.filterAll}</option>
            <option value="island">{locale.ui.bbs.filterIslands}</option>
            <option value="space">{locale.ui.bbs.filterSpace}</option>
            <option value="ocean">{locale.ui.bbs.filterOcean}</option>
          </select>
        </label>
        <label className="inline-flex items-center gap-1">
          <span>{locale.ui.bbs.filterVisibilityLabel}</span>
          <select
            value={visibilityFilter}
            onChange={(e) =>
              setVisibilityFilter(e.target.value as LbbsVisibilityFilter)
            }
            aria-label={locale.ui.bbs.filterVisibilityLabel}
          >
            <option value="all">{locale.ui.bbs.filterAll}</option>
            <option value="public">{locale.ui.bbs.typePublic}</option>
            <option value="secret">{locale.ui.bbs.typeSecret}</option>
          </select>
        </label>
      </div>
      {error && <p className="text-red-700 text-xs mb-2">{error}</p>}
      {postStatus && <p className="text-xs font-semibold mb-2">{postStatus}</p>}

      {groupByIsland ? (
        <div className="space-y-3">
          {groupedBoards.map((board) => (
            <div
              key={board.key}
              className="border border-[var(--border-color)] p-2"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#ddeeee] pb-1 mb-1">
                <div className="font-bold text-sm">
                  <Link to={board.linkTo} className="underline">
                    {board.source}
                  </Link>{" "}
                  {board.orderStr && (
                    <span
                      className="font-mono text-xs text-[#444444] ml-1"
                      title={
                        isJa
                          ? "島ごとの固有設定状態"
                          : "Island order flag state"
                      }
                    >
                      {board.orderStr}
                    </span>
                  )}{" "}
                  <span className="text-xs font-normal text-[#666666]">
                    ({board.items.length})
                  </span>
                </div>
                {board.comment && (
                  <div className="text-xs text-[#555555]">{board.comment}</div>
                )}
              </div>

              {showDirectPostForm && (
                <div className="flex flex-wrap items-center gap-1.5 my-1.5 text-xs bg-[#f4faf4] p-1.5 border border-[#ddeeee]">
                  <input
                    type="text"
                    value={postName}
                    onChange={(e) => setPostName(e.target.value)}
                    placeholder={isJa ? "名前" : "Name"}
                    className="w-24"
                  />
                  <input
                    type="text"
                    value={postDrafts[board.key] ?? ""}
                    onChange={(e) =>
                      setPostDrafts((prev) => ({
                        ...prev,
                        [board.key]: e.target.value,
                      }))
                    }
                    placeholder={isJa ? "直接投稿メッセージ" : "Quick post"}
                    className="flex-1 min-w-40"
                  />
                  <select
                    value={postTypes[board.key] ?? "public"}
                    onChange={(e) =>
                      setPostTypes((prev) => ({
                        ...prev,
                        [board.key]: e.target.value as "public" | "secret",
                      }))
                    }
                    aria-label={locale.ui.bbs.postTypeLabel}
                  >
                    <option value="public">{locale.ui.bbs.typePublic}</option>
                    <option value="secret">{locale.ui.bbs.typeSecret}</option>
                  </select>
                  <button
                    type="button"
                    className="classic-btn"
                    onClick={() =>
                      void handleDirectPost(board.key, board.target)
                    }
                  >
                    {isJa ? "記帳する" : "Post"}
                  </button>
                </div>
              )}

              {/* 公開区分で絞り込んだときは番号が元の行とずれるので、空の行は足さない */}
              {board.items.length === 0 &&
              (visibilityFilter !== "all" || lbbsMax === 0) ? (
                <div className="text-xs text-[#666666] py-1">
                  {locale.ui.bbs.emptyEntry}
                </div>
              ) : (
                <table className="w-full text-sm">
                  <thead>
                    <tr>
                      <th className="w-10">#</th>
                      <th className="w-20">{isJa ? "種別" : "Type"}</th>
                      <th>{isJa ? "内容" : "Message"}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {padLbbsRows(
                      board.items,
                      visibilityFilter === "all" ? lbbsMax : 0,
                    ).map((e, idx) => {
                      // 伏せた極秘も、直近の記帳なら強調する (Perl lbbslist.cgi:432-437, 459)。
                      // 空の行はターン0として比べるので、30ターン目まで強調される。
                      const recent = e
                        ? e.isRecent || isRecentLbbsTurn(e.turn, currentTurn)
                        : currentTurn <= 30;
                      return (
                        <tr
                          key={`lbbs-grp-${board.key}-${idx}`}
                          className={recent ? "font-semibold" : "opacity-80"}
                        >
                          <td className="center font-mono text-xs">
                            {idx + 1}
                          </td>
                          <td className="center whitespace-nowrap text-xs">
                            {e && renderTypeBadge(e)}
                          </td>
                          <td>{e ? renderMessageCell(e) : " > "}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>
          ))}
        </div>
      ) : (
        <div>
          {showDirectPostForm && (
            <div className="flex flex-wrap items-center gap-1.5 my-1.5 text-xs bg-[#f4faf4] p-1.5 border border-[#ddeeee]">
              <input
                type="text"
                value={postName}
                onChange={(e) => setPostName(e.target.value)}
                placeholder={isJa ? "名前" : "Name"}
                className="w-24"
              />
              <select
                value={flatPostTarget}
                onChange={(e) => setFlatPostTarget(e.target.value)}
                aria-label={locale.ui.bbs.postTargetLabel}
              >
                {buildIslandSelectOptions(islands, {
                  showAllyMarks: false,
                  formatName: locale.format.islandName,
                }).map((opt) => (
                  <option key={opt.id} value={String(opt.id)}>
                    {opt.label}
                  </option>
                ))}
                <option value="space">{locale.ui.bbs.filterSpace}</option>
                <option value="ocean">{locale.ui.bbs.filterOcean}</option>
              </select>
              <input
                type="text"
                value={postDrafts["flat-post"] ?? ""}
                onChange={(e) =>
                  setPostDrafts((prev) => ({
                    ...prev,
                    "flat-post": e.target.value,
                  }))
                }
                placeholder={isJa ? "直接投稿メッセージ" : "Quick post"}
                className="flex-1 min-w-40"
              />
              <select
                value={postTypes["flat-post"] ?? "public"}
                onChange={(e) =>
                  setPostTypes((prev) => ({
                    ...prev,
                    "flat-post": e.target.value as "public" | "secret",
                  }))
                }
                aria-label={locale.ui.bbs.postTypeLabel}
              >
                <option value="public">{locale.ui.bbs.typePublic}</option>
                <option value="secret">{locale.ui.bbs.typeSecret}</option>
              </select>
              <button
                type="button"
                className="classic-btn"
                onClick={() => {
                  const target = parseDirectPostTarget(flatPostTarget);
                  if (target) {
                    void handleDirectPost("flat-post", target);
                  }
                }}
              >
                {locale.ui.bbs.postButton}
              </button>
            </div>
          )}
          {filteredEntries.length === 0 ? (
            <p className="center text-[#666666] text-sm">
              {locale.ui.bbs.emptyEntry}
            </p>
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
                {filteredEntries.map((e, idx) => {
                  const recent =
                    e.isRecent || isRecentLbbsTurn(e.turn, currentTurn);
                  return (
                    <tr
                      key={`lbbs-all-${idx}`}
                      className={recent ? "font-semibold" : "opacity-80"}
                    >
                      <td className="whitespace-nowrap">
                        {renderSourceLink(e)}
                      </td>
                      <td className="center whitespace-nowrap text-xs">
                        {renderTypeBadge(e)}
                      </td>
                      <td>{renderMessageCell(e)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      )}

      <p className="text-xs text-[#666666] mt-3">
        {isJa
          ? "□や■の意味は島ごとの固有設定状態です。島名・宇宙マップ・海域マップをクリックすると該当画面へ移動できます。"
          : "□/■ indicators show per-island configuration flags. Click any island, Space, or Ocean link to visit."}
      </p>
    </div>
  );
}
