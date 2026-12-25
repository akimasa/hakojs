import { type FormEvent, useEffect, useMemo, useState } from "react";
import { Link } from "react-router";
import { unescapeBbsName } from "../../core/lib";
import { useI18n } from "../i18n/I18nContext";
import {
  apiClient,
  type IslandNameItem,
  type SummarySettings,
} from "../lib/api";
import {
  buildIslandSelectOptions,
  type IslandListEntry,
} from "../lib/islandList";

export type BbsPostType = "public" | "secret" | "ally_secret" | "anon";

export interface ParsedBbsView {
  postType: BbsPostType;
  isOwner: boolean;
  speakerName: string;
  speakerIslandId: number;
  turn: number;
  name: string;
  message: string;
  masked: boolean;
}

const CODE_TO_TYPE: Record<number, BbsPostType> = {
  0: "public",
  1: "secret",
  2: "ally_secret",
  3: "anon",
};

export function parseBbsLine(line: string): ParsedBbsView | null {
  if (!line || line === "0>>") return null;

  const qMatch = line.match(/^([0-9]+)<([^<]*)<([0-9]+)>([^>]*)>(.*)$/s);
  if (qMatch) {
    const secretCode = Number.parseInt(qMatch[1], 10);
    const speakerRaw = qMatch[2];
    const ownerFlag = Number.parseInt(qMatch[3], 10);
    const header = qMatch[4];
    const message = qMatch[5];
    if (!header && !message) return null;

    let speakerName = speakerRaw;
    let speakerIslandId = 0;
    const commaIdx = speakerRaw.lastIndexOf(",");
    if (commaIdx > 0) {
      const maybeId = Number.parseInt(speakerRaw.slice(commaIdx + 1), 10);
      if (!Number.isNaN(maybeId) && maybeId > 0) {
        speakerName = speakerRaw.slice(0, commaIdx);
        speakerIslandId = maybeId;
      }
    }

    const turnMatch = header.match(/^([0-9]+)：(.*)$/s);
    const turn = turnMatch ? Number.parseInt(turnMatch[1], 10) : 0;
    return {
      postType: CODE_TO_TYPE[secretCode] ?? "public",
      isOwner: ownerFlag === 1,
      speakerName,
      speakerIslandId,
      turn,
      name: unescapeBbsName(header),
      message,
      masked: header === "-" && message === "- 極秘 -",
    };
  }

  const match = line.match(/^([0-9]+)>([^>]*)>(.*)$/s);
  if (!match) return null;
  if (!match[2] && !match[3]) return null;
  const prefix = Number.parseInt(match[1], 10);
  const turnMatch = match[2].match(/^([0-9]+)：(.*)$/s);
  const turn = turnMatch ? Number.parseInt(turnMatch[1], 10) : 0;
  return {
    postType: prefix === 2 ? "secret" : "public",
    isOwner: prefix === 1,
    speakerName: "",
    speakerIslandId: 0,
    turn,
    name: unescapeBbsName(match[2]),
    message: match[3],
    masked: false,
  };
}

/**
 * Perl hako-map.cgi:572 ("$name$AfterName$addr"): 他島の発言者は島名に「島」を付け、
 * IP アドレスの表示があればその後ろに置く。
 */
export function formatBbsSpeakerName(
  parsed: { speakerName: string; speakerIslandId: number },
  formatIslandName: (name: string) => string,
): string {
  if (parsed.speakerIslandId <= 0) return parsed.speakerName;
  const [, name, addr] = parsed.speakerName.match(/^([^(]*)(.*)$/s) ?? [];
  return `${formatIslandName(name ?? "")}${addr ?? ""}`;
}

export type SecretLabelKind = "secret" | "ally_secret" | null;

/**
 * Perl hako-map.cgi:3000-3007:
 * 発言者の島IDが現存島一覧に存在する場合のみリンク化する。
 */
export function isSpeakerIslandAlive(
  speakerIslandId: number,
  existingIslandIds: ReadonlySet<number>,
): boolean {
  return speakerIslandId > 0 && existingIslandIds.has(speakerIslandId);
}

/**
 * Perl hako-map.cgi:3015-3025:
 * 極秘通信 (secret) をオーナー・投稿者本人以外の同陣営閲覧者が
 * $Hallybbs 経由で閲覧した場合は (陣) ラベルで表示する。
 */
export function resolveBbsSecretLabelKind(
  parsed: Pick<ParsedBbsView, "postType" | "masked" | "speakerIslandId">,
  options: {
    mode: "tourist" | "owner";
    islandId: number;
    viewerIslandId?: number;
    allyBbs?: number;
  },
): SecretLabelKind {
  if (parsed.masked) return null;
  if (parsed.postType === "ally_secret") return "ally_secret";
  if (parsed.postType !== "secret") return null;

  const isOwnerView =
    options.mode === "owner" ||
    (options.viewerIslandId !== undefined &&
      options.viewerIslandId === options.islandId);
  const isAuthorView =
    options.viewerIslandId !== undefined &&
    parsed.speakerIslandId > 0 &&
    options.viewerIslandId === parsed.speakerIslandId;
  const allyBbsEnabled = (options.allyBbs ?? 0) !== 0;

  if (
    !isOwnerView &&
    !isAuthorView &&
    options.viewerIslandId !== undefined &&
    options.viewerIslandId > 0 &&
    allyBbsEnabled
  ) {
    return "ally_secret";
  }
  return "secret";
}

interface LocalBbsProps {
  islandId: number;
  islandName: string;
  bbs: string[];
  settings: SummarySettings;
  mode: "tourist" | "owner";
  ownerPassword?: string;
  viewerIslandId?: number;
  viewerPassword?: string;
  islandNames?: IslandListEntry[];
  onUpdateBbs: (nextBbs: string[]) => void;
}

export function LocalBbs({
  islandId,
  islandName,
  bbs,
  settings,
  mode,
  ownerPassword,
  viewerIslandId,
  viewerPassword,
  islandNames: islandNamesProp,
  onUpdateBbs,
}: LocalBbsProps) {
  const { locale, resolveApiError } = useI18n();
  const isJa = locale.code === "ja";
  const [name, setName] = useState(
    () => localStorage.getItem("lbbs_name") ?? "",
  );
  const [message, setMessage] = useState("");
  const [postType, setPostType] = useState<BbsPostType>("public");
  const [foreignerId, setForeignerId] = useState<string>(() =>
    viewerIslandId
      ? String(viewerIslandId)
      : (localStorage.getItem("islandid") ?? ""),
  );
  const [password, setPassword] = useState(
    ownerPassword ?? viewerPassword ?? localStorage.getItem("password") ?? "",
  );
  const [fetchedIslandNames, setFetchedIslandNames] = useState<
    IslandNameItem[]
  >([]);
  const [deleteIdx, setDeleteIdx] = useState(0);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const islandNames = islandNamesProp ?? fetchedIslandNames;
  const existingIslandIds = useMemo(
    () => new Set(islandNames.map((isl) => isl.id)),
    [islandNames],
  );

  const lbbsAuth = settings.lbbsAuth ?? 1;
  const lbbsAnon = settings.lbbsAnon ?? 0;
  const showSpeaker = (settings.lbbsSpeaker ?? 1) !== 0;
  const allyFlg = settings.allyFlg ?? 0;
  const allyBbs = settings.allyBbs;
  const isTouristAuth = mode === "tourist" && lbbsAuth !== 0;

  useEffect(() => {
    if (mode === "owner" && (postType === "secret" || postType === "anon")) {
      setPostType("public");
    } else if (mode === "tourist" && lbbsAuth === 0 && postType !== "public") {
      setPostType("public");
    } else if (mode === "tourist" && lbbsAnon === 0 && postType === "anon") {
      setPostType("public");
    }
  }, [lbbsAnon, lbbsAuth, mode, postType]);

  useEffect(() => {
    if (viewerIslandId) {
      setForeignerId(String(viewerIslandId));
    }
  }, [viewerIslandId]);

  useEffect(() => {
    if (viewerPassword) {
      setPassword(viewerPassword);
    }
  }, [viewerPassword]);

  useEffect(() => {
    if (islandNamesProp) return;
    let active = true;
    void apiClient.api.islands.names.$get().then(async (res) => {
      if (!active || !res.ok) return;
      const list = (await res.json()) as IslandNameItem[];
      if (active) setFetchedIslandNames(list);
    });
    return () => {
      active = false;
    };
  }, [islandNamesProp]);

  if (settings.useLbbs <= 0) {
    return null;
  }

  const effectivePassword =
    mode === "owner" ? (ownerPassword ?? password) : password;
  const parsedForeignerId = Number.parseInt(foreignerId, 10);
  const hasForeignerId =
    !Number.isNaN(parsedForeignerId) && parsedForeignerId > 0;

  const postTypeOptions: ReadonlyArray<readonly [BbsPostType, string]> =
    mode === "owner"
      ? allyFlg > 0
        ? [
            ["public", isJa ? "公開" : "Public"],
            ["ally_secret", isJa ? "陣営極秘" : "Camp Secret"],
          ]
        : [["public", isJa ? "公開" : "Public"]]
      : lbbsAuth === 0
        ? [["public", isJa ? "公開" : "Public"]]
        : [
            ...(lbbsAnon !== 0
              ? ([["anon", isJa ? "観光客" : "Anonymous"]] as const)
              : []),
            ["public", isJa ? "公開" : "Public"],
            ["secret", isJa ? "極秘" : "Secret"],
            ...(allyFlg > 0
              ? ([["ally_secret", isJa ? "陣営極秘" : "Camp Secret"]] as const)
              : []),
          ];

  async function handlePost(e: FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setStatusMsg(null);
    try {
      const effectivePostType =
        mode === "owner" && (postType === "secret" || postType === "anon")
          ? "public"
          : mode === "tourist" && lbbsAuth === 0
            ? "public"
            : mode === "tourist" && lbbsAnon === 0 && postType === "anon"
              ? "public"
              : postType;
      const effectiveMode =
        mode === "owner"
          ? "owner"
          : lbbsAuth !== 0 && effectivePostType !== "anon" && effectivePassword
            ? "foreigner"
            : "tourist";
      const res = await apiClient.api.island[":id"].bbs.$post({
        param: { id: String(islandId) },
        json: {
          mode: effectiveMode,
          postType: effectivePostType,
          name:
            effectivePostType === "anon" && !name.trim()
              ? isJa
                ? "匿名"
                : "Anon"
              : name,
          message,
          password: effectivePassword || undefined,
          foreignerId:
            effectiveMode === "foreigner" && hasForeignerId
              ? parsedForeignerId
              : undefined,
        },
      });
      const body = (await res.json()) as {
        ok?: boolean;
        bbs?: string[];
        errCode?: string;
        err?: string;
      };
      if (res.ok && body.bbs) {
        if (name.trim()) {
          localStorage.setItem("lbbs_name", name);
        }
        setMessage("");
        onUpdateBbs(body.bbs);
        setStatusMsg(locale.ui.bbs.postedOk);
      } else {
        setStatusMsg(resolveApiError(body, locale.ui.bbs.postFailed));
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDelete() {
    setSubmitting(true);
    setStatusMsg(null);
    try {
      const res = await apiClient.api.island[":id"].bbs.delete.$post({
        param: { id: String(islandId) },
        json: {
          index: deleteIdx,
          password: effectivePassword,
          foreignerId:
            mode === "tourist" && hasForeignerId
              ? parsedForeignerId
              : undefined,
        },
      });
      const body = (await res.json()) as {
        ok?: boolean;
        bbs?: string[];
        errCode?: string;
        err?: string;
      };
      if (res.ok && body.bbs) {
        onUpdateBbs(body.bbs);
        setStatusMsg(locale.ui.bbs.deletedOk);
      } else {
        setStatusMsg(resolveApiError(body, locale.ui.bbs.deleteFailed));
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="mt-4">
      <hr />
      <div className="big center">
        <span className="name">{locale.format.islandName(islandName)}</span>
        {locale.ui.bbs.titleSuffix}
      </div>
      {statusMsg && <p className="center">{statusMsg}</p>}
      <form onSubmit={handlePost} className="my-2 flex justify-center">
        <table>
          <thead>
            <tr>
              <th>{locale.ui.bbs.nameCol}</th>
              <th>{locale.ui.bbs.messageCol}</th>
              <th>{locale.ui.bbs.actionCol}</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>
                <input
                  type="text"
                  size={20}
                  maxLength={32}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={
                    postType === "anon" ? (isJa ? "匿名" : "Anonymous") : ""
                  }
                />
              </td>
              <td>
                <input
                  type="text"
                  size={44}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                />
              </td>
              <td>
                <input
                  type="submit"
                  value={locale.ui.bbs.postButton}
                  disabled={submitting}
                />
              </td>
            </tr>
            {(mode === "owner" || isTouristAuth) &&
              postTypeOptions.length > 1 && (
                <tr>
                  <td colSpan={3} className="text-xs">
                    <div className="flex flex-wrap items-center gap-3">
                      <span className="font-bold">
                        {isJa ? "投稿種別:" : "Type:"}
                      </span>
                      {postTypeOptions.map(([val, label]) => (
                        <label
                          key={val}
                          className="inline-flex items-center gap-1"
                        >
                          <input
                            type="radio"
                            name={`lbbs-type-${islandId}`}
                            checked={postType === val}
                            onChange={() => setPostType(val)}
                          />
                          <span
                            className={
                              val === "secret"
                                ? "text-red-700 font-semibold"
                                : val === "ally_secret"
                                  ? "text-indigo-700 font-semibold"
                                  : ""
                            }
                          >
                            {label}
                          </span>
                        </label>
                      ))}
                    </div>
                  </td>
                </tr>
              )}
            {(mode === "owner" || isTouristAuth) && (
              <tr>
                <td className="text-xs">
                  {mode === "tourist" ? (
                    <div className="flex flex-wrap items-center gap-1">
                      <span>{isJa ? "自島:" : "Island:"}</span>
                      <select
                        value={foreignerId}
                        onChange={(e) => setForeignerId(e.target.value)}
                      >
                        <option value="">
                          {isJa
                            ? "(未選択 / GUEST・管理人)"
                            : "(None / GUEST·Admin)"}
                        </option>
                        {buildIslandSelectOptions(islandNames, {
                          settings,
                          formatName: locale.format.islandName,
                          suffix: (isl) => ` (#${isl.id})`,
                        }).map((opt) => (
                          <option key={opt.id} value={opt.id}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  ) : (
                    <span>{locale.ui.bbs.passwordLabel}</span>
                  )}
                </td>
                <td className="text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="inline-flex items-center gap-1">
                      <span>{locale.ui.bbs.passwordLabel}</span>
                      <input
                        type="password"
                        size={16}
                        value={effectivePassword}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder={
                          mode === "tourist"
                            ? isJa
                              ? "島PW / GUEST / 管理人"
                              : "Island / GUEST / Master"
                            : ""
                        }
                      />
                    </label>
                  </div>
                </td>
                <td className="text-xs">
                  <div className="flex items-center gap-1">
                    <span>{locale.ui.bbs.indexLabel}</span>
                    <select
                      value={deleteIdx}
                      onChange={(e) => setDeleteIdx(Number(e.target.value))}
                    >
                      {Array.from({ length: settings.lbbsMax }, (_, idx) => (
                        <option key={idx} value={idx}>
                          {idx + 1}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      className="classic-btn"
                      disabled={submitting}
                      onClick={handleDelete}
                    >
                      {locale.ui.bbs.deleteButton}
                    </button>
                  </div>
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </form>

      <div className="flex justify-center">
        <table>
          <thead>
            <tr>
              <th>{locale.ui.bbs.indexCol}</th>
              <th>{locale.ui.bbs.entriesCol}</th>
            </tr>
          </thead>
          <tbody>
            {Array.from({ length: settings.lbbsMax }, (_, idx) => {
              const raw = bbs[idx] ?? "0>>";
              const parsed = parseBbsLine(raw);
              const secretLabel = parsed
                ? resolveBbsSecretLabelKind(parsed, {
                    mode,
                    islandId,
                    viewerIslandId,
                    allyBbs,
                  })
                : null;
              const speakerText =
                parsed && settings.ruleset === "qhako"
                  ? formatBbsSpeakerName(parsed, locale.format.islandName)
                  : (parsed?.speakerName ?? "");
              return (
                <tr key={idx}>
                  <td className="center number">{idx + 1}</td>
                  <td>
                    {parsed ? (
                      parsed.masked ? (
                        <div className="center text-[#888888]">
                          {isJa ? "- 極秘 -" : "- Secret -"}
                        </div>
                      ) : (
                        <span
                          className={
                            parsed.isOwner ? "lbbs-owner" : "lbbs-tourist"
                          }
                        >
                          {parsed.name} &gt;{" "}
                          {secretLabel === "secret" && (
                            <span className="text-red-700 font-bold mr-1">
                              {isJa ? "(秘)" : "(Secret)"}
                            </span>
                          )}
                          {secretLabel === "ally_secret" && (
                            <span className="text-indigo-700 font-bold mr-1">
                              {isJa ? "(陣)" : "(Camp)"}
                            </span>
                          )}
                          {parsed.message}
                          {showSpeaker && parsed.speakerName && (
                            <span className="ml-1.5 text-xs text-[#666666] font-semibold">
                              {!parsed.isOwner && "("}
                              {isSpeakerIslandAlive(
                                parsed.speakerIslandId,
                                existingIslandIds,
                              ) ? (
                                <Link
                                  to={`/island/${parsed.speakerIslandId}`}
                                  className="underline"
                                >
                                  {speakerText}
                                </Link>
                              ) : (
                                speakerText
                              )}
                              {!parsed.isOwner && ")"}
                            </span>
                          )}
                        </span>
                      )
                    ) : (
                      <span className="text-[#888888]">
                        {locale.ui.bbs.emptyEntry}
                      </span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
