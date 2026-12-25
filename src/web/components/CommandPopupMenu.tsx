import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { CommandDef } from "../../core/coms";
import { lands as Lands } from "../../core/lands";
import { useI18n } from "../i18n/I18nContext";
import type { CommandDefMap } from "../lib/api";
import {
  getCommandUsageHint,
  getShortcutKeyForCommand,
  isBuyCommand,
  POPUP_ATTACK_IDS,
  POPUP_BUILD_IDS,
  POPUP_DEVELOP_IDS,
  POPUP_OCEAN_IDS,
  POPUP_QHAKO_ATTACK_IDS,
  POPUP_QHAKO_BUILD_IDS,
  POPUP_QHAKO_DEVELOP_IDS,
  POPUP_QHAKO_MISSILE_IDS,
  POPUP_SPACE_IDS,
} from "../lib/commandEditor";

export type PopupMenuMode =
  | "owner"
  | "present"
  | "target"
  | "underground"
  | "space"
  | "ocean";

interface CommandPopupMenuProps {
  anchor: { clientX: number; clientY: number };
  point?: { x: number; y: number };
  point2?: { tx: number; ty: number };
  terrainLabel?: string;
  commandsText?: string;
  mode: PopupMenuMode;
  ruleset?: string;
  disableBuyCommand?: boolean;
  presents?: number[];
  commandsMap: CommandDefMap;
  onSelectCommand: (cmdId: number, overrideArg?: number) => void;
  onSelectAutoWaste?: (targetKind: number) => void;
  onClose: () => void;
}

// 気象(128)・観測・迎撃・軍事・防衛(132) の順。種類の番号は Perl の @HsEisei と同じ
const FIRST_SATELLITE_COMMAND_ID = 128;

export const POPUP_COMMANDS_MAX_LENGTH = 44;

export function formatPopupTitle(
  point: { x: number; y: number } | undefined,
  point2: { tx: number; ty: number } | undefined,
  terrainLabel: string | undefined,
  fallbackTitle: string,
): string {
  if (!point) return fallbackTitle;
  const coord = point2
    ? `(${point.x}, ${point.y}) → (${point2.tx}, ${point2.ty})`
    : `(${point.x}, ${point.y})`;
  const trimmedTerrain = terrainLabel?.trim();
  return trimmedTerrain ? `${coord} ${trimmedTerrain}` : coord;
}

export function formatPopupCommandsText(
  commandsText: string | undefined,
  maxLength = POPUP_COMMANDS_MAX_LENGTH,
): string | null {
  const trimmed = commandsText?.trim();
  if (!trimmed) return null;
  if (trimmed.length <= maxLength) return trimmed;
  if (maxLength <= 1) return "…";

  const tokens = trimmed.split(/\s+/);
  let acc = "";
  for (const token of tokens) {
    const candidate = acc ? `${acc} ${token}` : token;
    if (candidate.length <= maxLength - 1) {
      acc = candidate;
    } else {
      break;
    }
  }
  if (acc) {
    return `${acc}…`;
  }
  return `${trimmed.slice(0, maxLength - 1)}…`;
}

export function isPopupCommandHidden(
  cmdId: number,
  options?: { disableBuyCommand?: boolean },
): boolean {
  return Boolean(options?.disableBuyCommand && isBuyCommand(cmdId));
}

export function CommandPopupMenu({
  anchor,
  point,
  point2,
  terrainLabel,
  commandsText,
  mode,
  ruleset = "qhako",
  disableBuyCommand = false,
  presents,
  commandsMap,
  onSelectCommand,
  onSelectAutoWaste,
  onClose,
}: CommandPopupMenuProps) {
  const { locale } = useI18n();
  const menuRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({
    left: anchor.clientX + 12,
    top: anchor.clientY + 8,
  });

  const isQhako = ruleset === "qhako";

  const defsById = new Map<number, CommandDef>(
    Object.values(commandsMap).map((def) => [def.id, def]),
  );

  useLayoutEffect(() => {
    const el = menuRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const margin = 8;
    const preferredLeft = anchor.clientX + 12;
    const flippedLeft = anchor.clientX - rect.width - 12;
    const left =
      preferredLeft + rect.width <= window.innerWidth - margin
        ? Math.max(margin, preferredLeft)
        : Math.max(
            margin,
            Math.min(flippedLeft, window.innerWidth - rect.width - margin),
          );

    const preferredTop = anchor.clientY + 8;
    const flippedTop = anchor.clientY - rect.height - 8;
    const top =
      preferredTop + rect.height <= window.innerHeight - margin
        ? Math.max(margin, preferredTop)
        : Math.max(
            margin,
            Math.min(flippedTop, window.innerHeight - rect.height - margin),
          );

    setPos({ left, top });
  }, [anchor.clientX, anchor.clientY]);

  useEffect(() => {
    function handleMouseDown(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose();
      }
    }
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    }
    document.addEventListener("mousedown", handleMouseDown);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleMouseDown);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [onClose]);

  function formatCostTitle(def: CommandDef): string {
    const base = locale.format.commandWithCost(
      locale.commands[def.id] ?? def.name,
      def.cost,
    );
    const hint = getCommandUsageHint(def.id, locale.code === "ja");
    return hint ? `${base} — ${hint}` : base;
  }

  // Perl hako-js.cgi:1615-1643: 目標の地図のメニューは、名前の後に費用を常に出し、衛星は「宇宙気象衛星」などと出す
  const isTargetMapMenu =
    isQhako && (mode === "target" || mode === "space" || mode === "ocean");

  function formatTargetMapLabel(def: CommandDef, label: string): string {
    const satIdx = def.id - FIRST_SATELLITE_COMMAND_ID;
    const name =
      satIdx >= 0 && satIdx < 5
        ? `${locale.code === "ja" ? "宇宙" : "Space "}${locale.lands.name(Lands.SpaceSatellite, satIdx * 1000)}`
        : label;
    return locale.format.commandWithCost(name, def.cost);
  }

  function renderCmdButton(cmdId: number) {
    if (isPopupCommandHidden(cmdId, { disableBuyCommand })) return null;
    const def = defsById.get(cmdId);
    if (!def) return null;
    const label = locale.commands[def.id] ?? def.name;
    const shortcut = getShortcutKeyForCommand(def.id);

    return (
      <button
        key={cmdId}
        type="button"
        title={formatCostTitle(def)}
        onClick={() => onSelectCommand(cmdId)}
        className="popup-menu-item"
      >
        <span>
          {isTargetMapMenu ? formatTargetMapLabel(def, label) : label}
        </span>
        {shortcut && <kbd className="popup-menu-kbd">{shortcut}</kbd>}
      </button>
    );
  }

  const headerTitle =
    mode === "owner"
      ? locale.ui.loginPage.popupDevelopTitle
      : mode === "present"
        ? locale.ui.loginPage.popupPresentTitle
        : mode === "underground"
          ? locale.ui.loginPage.popupUndergroundTitle
          : mode === "space"
            ? locale.ui.loginPage.popupSpaceTitle
            : mode === "ocean"
              ? locale.ui.loginPage.popupOceanTitle
              : locale.ui.loginPage.popupAttackTitle;

  const coordText = formatPopupTitle(point, point2, terrainLabel, headerTitle);
  const displayCommandsText = formatPopupCommandsText(commandsText);

  const isJa = locale.code === "ja";
  const developIds = isQhako ? POPUP_QHAKO_DEVELOP_IDS : POPUP_DEVELOP_IDS;
  const buildIds = isQhako ? POPUP_QHAKO_BUILD_IDS : POPUP_BUILD_IDS;
  const ugCost = defsById.get(86)?.cost ?? 800;
  const ugCostLabel =
    ugCost === 0 ? (isJa ? "無料" : "Free") : locale.format.money(ugCost);
  const ugOilCostLabel = locale.format.money(ugCost * 3);

  const presentEntries = (presents ?? [])
    .slice(0, locale.ui.loginPage.presentNames.length)
    .map((count, idx) => ({
      idx,
      count,
      name: locale.ui.loginPage.presentNames[idx] ?? `#${idx}`,
    }))
    .filter((entry) => entry.count > 0);

  const content = (
    <div
      ref={menuRef}
      className="popup-menu"
      style={{ left: `${pos.left}px`, top: `${pos.top}px` }}
      role="dialog"
      aria-label={headerTitle}
    >
      <div className="popup-menu-header">
        <div className="popup-menu-header-info">
          <div className="popup-menu-title" title={coordText}>
            {coordText}
          </div>
          {displayCommandsText && (
            <div className="popup-menu-commands" title={commandsText}>
              {displayCommandsText}
            </div>
          )}
        </div>
        <button
          type="button"
          onClick={onClose}
          className="popup-menu-close-icon"
          aria-label={locale.ui.loginPage.closeMenu}
          title={locale.ui.loginPage.closeMenu}
        >
          ×
        </button>
      </div>

      {mode === "owner" && (
        <div className="popup-menu-columns">
          <div className="popup-menu-col">
            <div className="popup-menu-heading">
              {locale.ui.loginPage.popupDevelopTitle}
            </div>
            {developIds.map((cmdId) => {
              const showAllWaste =
                cmdId === commandsMap.prepare.id ||
                cmdId === commandsMap.prepare2.id;
              if (!showAllWaste) {
                return renderCmdButton(cmdId);
              }
              const def = defsById.get(cmdId);
              if (!def) return null;
              const label = locale.commands[def.id] ?? def.name;
              const shortcut = getShortcutKeyForCommand(def.id);
              return (
                <div key={cmdId} className="popup-menu-row">
                  <button
                    type="button"
                    title={formatCostTitle(def)}
                    onClick={() => onSelectCommand(cmdId)}
                    className="popup-menu-item flex-1"
                  >
                    <span>{label}</span>
                    {shortcut && (
                      <kbd className="popup-menu-kbd">{shortcut}</kbd>
                    )}
                  </button>
                  {showAllWaste &&
                    (onSelectAutoWaste ||
                      (isQhako && cmdId === commandsMap.prepare2.id)) && (
                      <button
                        type="button"
                        title={formatCostTitle(def)}
                        onClick={() => {
                          if (isQhako && cmdId === commandsMap.prepare2.id) {
                            onSelectCommand(cmdId, 22);
                          } else {
                            onSelectAutoWaste?.(cmdId);
                          }
                        }}
                        className="popup-menu-all"
                      >
                        {locale.ui.loginPage.allWasteShort}
                      </button>
                    )}
                </div>
              );
            })}
          </div>
          <div className="popup-menu-col">
            <div className="popup-menu-heading">
              {locale.ui.loginPage.popupBuildTitle}
            </div>
            {buildIds.map((cmdId) => (
              <div key={`bwrap-${cmdId}`}>
                {renderCmdButton(cmdId)}
                {isQhako && cmdId === 30 && (
                  <hr className="my-1 border-[#88aaaa]" />
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {mode === "present" && (
        <div className="popup-menu-col">
          <div className="popup-menu-heading">
            {locale.ui.loginPage.popupPresentTitle}
          </div>
          <div className="px-2 py-0.5 text-[11px] text-[#555555]">
            {isJa
              ? "プレゼント建設(無料) / プレゼント譲渡(無料)"
              : "Build Present (Free) / Transfer Present (Free)"}
          </div>
          {presentEntries.length === 0 ? (
            <div className="px-2 py-1 text-xs text-[#666666]">
              {locale.ui.loginPage.noPresents}
            </div>
          ) : (
            presentEntries.map((entry) => (
              <div key={`present-${entry.idx}`} className="popup-menu-row">
                <button
                  type="button"
                  onClick={() => onSelectCommand(20, entry.idx)}
                  className="popup-menu-item flex-1"
                >
                  <span>
                    {isJa
                      ? `${entry.name}${locale.ui.loginPage.presentBuild}`
                      : `${entry.name} ${locale.ui.loginPage.presentBuild}`}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => onSelectCommand(98, entry.idx)}
                  className="popup-menu-all"
                >
                  {isJa
                    ? `${entry.name}${locale.ui.loginPage.presentAid}(${entry.count})`
                    : `${locale.ui.loginPage.presentAid} (${entry.count})`}
                </button>
              </div>
            ))
          )}
        </div>
      )}

      {mode === "target" &&
        (isQhako ? (
          <div className="popup-menu-columns">
            <div className="popup-menu-col">
              <div className="popup-menu-heading">
                {locale.ui.loginPage.popupMissileTitle}
              </div>
              {POPUP_QHAKO_MISSILE_IDS.map((cmdId) => renderCmdButton(cmdId))}
            </div>
            <div className="popup-menu-col">
              <div className="popup-menu-heading">
                {locale.ui.loginPage.popupAttackTitle}
              </div>
              {POPUP_QHAKO_ATTACK_IDS.map((cmdId) => renderCmdButton(cmdId))}
            </div>
          </div>
        ) : (
          <div className="popup-menu-col">
            <div className="popup-menu-heading">
              {locale.ui.loginPage.popupAttackTitle}
            </div>
            {POPUP_ATTACK_IDS.map((cmdId) => renderCmdButton(cmdId))}
          </div>
        ))}

      {mode === "underground" && (
        <div className="popup-menu-col">
          <div className="popup-menu-heading">
            {`${locale.ui.loginPage.popupUndergroundTitle}(${ugCostLabel})`}
          </div>
          {locale.ui.loginPage.ugFacilityNames.map((fName, idx) => (
            <button
              key={`ug-fac-${idx}`}
              type="button"
              onClick={() => onSelectCommand(86, idx)}
              className="popup-menu-item"
            >
              <span>{idx === 4 ? `${fName}(${ugOilCostLabel})` : fName}</span>
            </button>
          ))}
        </div>
      )}

      {mode === "space" && (
        <div className="popup-menu-columns">
          <div className="popup-menu-col">
            <div className="popup-menu-heading">
              {locale.ui.loginPage.popupSpaceTitle}
            </div>
            {POPUP_SPACE_IDS.slice(0, 7).map((cmdId) => renderCmdButton(cmdId))}
          </div>
          <div className="popup-menu-col">
            <div className="popup-menu-heading">
              {locale.ui.loginPage.popupSpaceTitle} (2)
            </div>
            {POPUP_SPACE_IDS.slice(7).map((cmdId) => renderCmdButton(cmdId))}
          </div>
        </div>
      )}

      {mode === "ocean" && (
        <div className="popup-menu-col">
          <div className="popup-menu-heading">
            {locale.ui.loginPage.popupOceanTitle}
          </div>
          {POPUP_OCEAN_IDS.map((cmdId) => renderCmdButton(cmdId))}
        </div>
      )}

      <div className="popup-menu-footer">
        <button type="button" onClick={onClose} className="popup-menu-close">
          {locale.ui.loginPage.closeMenu}
        </button>
      </div>
    </div>
  );

  return createPortal(content, document.body);
}
