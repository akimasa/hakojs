import type { FormEvent } from "react";
import { Link } from "react-router";
import { useI18n } from "../i18n/I18nContext";
import {
  buildIslandSelectOptions,
  type IslandListEntry,
} from "../lib/islandList";
import {
  type BbsPostType,
  formatBbsSpeakerName,
  isSpeakerIslandAlive,
  parseBbsLine,
} from "./LocalBbs";

export interface SubmapBbsSettings {
  useLbbs: number;
  lbbsAuth: number;
  lbbsAnon: number;
  lbbsSpeaker?: number;
  allyFlg?: number;
  gameMode?: string;
}

export interface SubmapBbsVisibility {
  showBbsSection: boolean;
  showAuthFields: boolean;
  showAnonOption: boolean;
  showPostTypeSelect: boolean;
  showDeleteControls: boolean;
  showSpeaker: boolean;
}

/**
 * Perl hako-map.cgi:2836-2925 (sub tempLocalbbs mode 3/4 -> sub tempLbbsInput):
 * 宇宙マップ・海域マップの観光者通信の表示制御を useLbbs / lbbsAuth / lbbsAnon / lbbsSpeaker から算出する。
 */
export function resolveSubmapBbsVisibility(
  settings?: Partial<SubmapBbsSettings> | null,
): SubmapBbsVisibility {
  const useLbbs = settings?.useLbbs ?? 1;
  const lbbsAuth = settings?.lbbsAuth ?? 1;
  const lbbsAnon = settings?.lbbsAnon ?? 0;
  const lbbsSpeaker = settings?.lbbsSpeaker ?? 1;
  const showBbsSection = useLbbs > 0;
  const showAuthFields = showBbsSection && lbbsAuth !== 0;
  const showAnonOption = showAuthFields && lbbsAnon !== 0;
  return {
    showBbsSection,
    showAuthFields,
    showAnonOption,
    showPostTypeSelect: showAuthFields,
    showDeleteControls: showAuthFields,
    showSpeaker: showBbsSection && lbbsSpeaker !== 0,
  };
}

export interface SubmapBbsSectionProps {
  variant: "ocean" | "space";
  bbs: string[];
  islands: IslandListEntry[];
  settings?: Partial<SubmapBbsSettings> | null;
  bbsName: string;
  bbsMessage: string;
  bbsPostType: BbsPostType;
  bbsIslandId: string;
  bbsPassword: string;
  deleteIdx: number;
  bbsStatus: string | null;
  onChangeName: (value: string) => void;
  onChangeMessage: (value: string) => void;
  onChangePostType: (value: BbsPostType) => void;
  onChangeIslandId: (value: string) => void;
  onChangePassword: (value: string) => void;
  onChangeDeleteIdx: (value: number) => void;
  onSubmit: (e: FormEvent) => void;
  onDelete: () => void;
}

export function SubmapBbsSection({
  variant,
  bbs,
  islands,
  settings,
  bbsName,
  bbsMessage,
  bbsPostType,
  bbsIslandId,
  bbsPassword,
  deleteIdx,
  bbsStatus,
  onChangeName,
  onChangeMessage,
  onChangePostType,
  onChangeIslandId,
  onChangePassword,
  onChangeDeleteIdx,
  onSubmit,
  onDelete,
}: SubmapBbsSectionProps) {
  const { locale, localeCode } = useI18n();
  const isJa = localeCode === "ja";
  const visibility = resolveSubmapBbsVisibility(settings);

  if (!visibility.showBbsSection) {
    return null;
  }

  const keyPrefix = variant === "ocean" ? "oc" : "sp";
  const heading =
    variant === "ocean"
      ? isJa
        ? "海域掲示板"
        : "Ocean BBS"
      : isJa
        ? "宇宙掲示板"
        : "Space BBS";
  const effectivePostType: BbsPostType =
    visibility.showAnonOption && bbsPostType === "anon" ? "anon" : "public";

  const existingIslandIds = new Set(islands.map((isl) => isl.id));
  const formattedBbs = bbs
    .map((line, idx) => ({ raw: line, parsed: parseBbsLine(line), idx }))
    .filter((item) => item.raw && item.raw !== "0>>");

  return (
    <>
      <hr className="my-3" />
      <h2>{heading}</h2>
      <form
        onSubmit={onSubmit}
        className="flex flex-wrap items-center gap-2 mb-2 text-xs"
      >
        {visibility.showAuthFields && (
          <>
            <select
              value={bbsIslandId}
              onChange={(e) => onChangeIslandId(e.target.value)}
              aria-label={isJa ? "発言島" : "Island"}
            >
              <option value="">{isJa ? "(観光者)" : "(Visitor)"}</option>
              {buildIslandSelectOptions(islands, {
                settings,
                formatName: locale.format.islandName,
              }).map((opt) => (
                <option
                  key={`${keyPrefix}-bbs-isl-${opt.id}`}
                  value={String(opt.id)}
                >
                  {opt.label}
                </option>
              ))}
            </select>
            <input
              type="password"
              placeholder={locale.ui.loginPage.passwordField}
              value={bbsPassword}
              onChange={(e) => onChangePassword(e.target.value)}
              className="w-28"
            />
          </>
        )}
        {visibility.showPostTypeSelect && (
          <select
            value={effectivePostType}
            onChange={(e) => onChangePostType(e.target.value as BbsPostType)}
            aria-label={isJa ? "種別" : "Type"}
          >
            <option value="public">{isJa ? "公開" : "Public"}</option>
            {visibility.showAnonOption && (
              <option value="anon">{isJa ? "匿名" : "Anonymous"}</option>
            )}
          </select>
        )}
        <input
          type="text"
          placeholder={locale.ui.bbs.nameCol}
          value={bbsName}
          onChange={(e) => onChangeName(e.target.value)}
          className="w-28"
        />
        <input
          type="text"
          placeholder={locale.ui.bbs.messageCol}
          value={bbsMessage}
          onChange={(e) => onChangeMessage(e.target.value)}
          className="w-60"
        />
        <button type="submit" className="classic-btn">
          {locale.ui.bbs.postButton}
        </button>
        {visibility.showDeleteControls && formattedBbs.length > 0 && (
          <span className="inline-flex items-center gap-1 ml-2">
            <select
              value={deleteIdx}
              onChange={(e) => onChangeDeleteIdx(Number(e.target.value))}
              aria-label={isJa ? "削除行番号" : "Delete row"}
            >
              {formattedBbs.map((item) => (
                <option key={`${keyPrefix}-del-${item.idx}`} value={item.idx}>
                  #{item.idx + 1}
                </option>
              ))}
            </select>
            <button type="button" className="classic-btn" onClick={onDelete}>
              {locale.ui.bbs.deleteButton}
            </button>
          </span>
        )}
      </form>
      {bbsStatus && <div className="text-xs my-1">{bbsStatus}</div>}
      <div className="space-y-1 text-sm">
        {formattedBbs.length === 0 ? (
          <div className="text-xs text-[#666666]">
            {locale.ui.bbs.emptyEntry}
          </div>
        ) : (
          formattedBbs.map(({ raw, parsed, idx }) => (
            <div
              key={`${variant}-bbs-${idx}`}
              className="border-b border-[#ddeeee] py-0.5"
            >
              <span className="text-xs font-mono text-[#666666] mr-1.5">
                [{idx + 1}]
              </span>
              {parsed ? (
                <span>
                  {parsed.postType === "anon" && (
                    <span className="mr-1 text-xs px-1 bg-[#e2e8f0] text-[#334155] rounded">
                      {isJa ? "匿名" : "Anon"}
                    </span>
                  )}
                  <span
                    className={
                      parsed.isOwner
                        ? "font-bold text-[#1d4ed8]"
                        : "font-semibold"
                    }
                  >
                    {parsed.name}
                  </span>
                  {" > "}
                  <span>{parsed.message}</span>
                  {visibility.showSpeaker && parsed.speakerName && (
                    <span className="ml-1.5 text-xs text-[#666666]">
                      (
                      {isSpeakerIslandAlive(
                        parsed.speakerIslandId,
                        existingIslandIds,
                      ) ? (
                        <Link
                          to={`/island/${parsed.speakerIslandId}`}
                          className="underline"
                        >
                          {formatBbsSpeakerName(
                            parsed,
                            locale.format.islandName,
                          )}
                        </Link>
                      ) : (
                        parsed.speakerName
                      )}
                      )
                    </span>
                  )}
                </span>
              ) : (
                <span>{raw}</span>
              )}
            </div>
          ))
        )}
      </div>
    </>
  );
}
