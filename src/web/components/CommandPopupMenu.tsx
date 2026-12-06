import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { CommandDef } from "../../core/coms";
import { useI18n } from "../i18n/I18nContext";
import type { CommandDefMap } from "../lib/api";
import {
  getShortcutKeyForCommand,
  POPUP_ATTACK_IDS,
  POPUP_BUILD_IDS,
  POPUP_DEVELOP_IDS,
} from "../lib/commandEditor";

interface CommandPopupMenuProps {
  anchor: { clientX: number; clientY: number };
  point?: { x: number; y: number };
  mode: "owner" | "target";
  commandsMap: CommandDefMap;
  onSelectCommand: (cmdId: number) => void;
  onSelectAutoWaste?: (targetKind: number) => void;
  onClose: () => void;
}

export function CommandPopupMenu({
  anchor,
  point,
  mode,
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
    return locale.format.commandWithCost(
      locale.commands[def.id] ?? def.name,
      def.cost,
    );
  }

  function renderCmdButton(cmdId: number) {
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
        <span>{label}</span>
        {shortcut && <kbd className="popup-menu-kbd">{shortcut}</kbd>}
      </button>
    );
  }

  const headerTitle =
    mode === "owner"
      ? locale.ui.loginPage.popupDevelopTitle
      : locale.ui.loginPage.popupAttackTitle;

  const content = (
    <div
      ref={menuRef}
      className="popup-menu"
      style={{ left: `${pos.left}px`, top: `${pos.top}px` }}
      role="dialog"
      aria-label={headerTitle}
    >
      <div className="popup-menu-header">
        <span className="popup-menu-title">
          {point ? `(${point.x}, ${point.y})` : headerTitle}
        </span>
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
      {mode === "owner" ? (
        <div className="popup-menu-columns">
          <div className="popup-menu-col">
            <div className="popup-menu-heading">
              {locale.ui.loginPage.popupDevelopTitle}
            </div>
            {POPUP_DEVELOP_IDS.map((cmdId) => {
              const showAll =
                cmdId === commandsMap.prepare.id ||
                cmdId === commandsMap.prepare2.id;
              if (!showAll) {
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
                  {onSelectAutoWaste && (
                    <button
                      type="button"
                      title={formatCostTitle(def)}
                      onClick={() => onSelectAutoWaste(cmdId)}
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
            {POPUP_BUILD_IDS.map((cmdId) => renderCmdButton(cmdId))}
          </div>
        </div>
      ) : (
        <div className="popup-menu-col">
          <div className="popup-menu-heading">
            {locale.ui.loginPage.popupAttackTitle}
          </div>
          {POPUP_ATTACK_IDS.map((cmdId) => renderCmdButton(cmdId))}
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
