import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CommandDef } from "../../core/coms";
import { useI18n } from "../i18n/I18nContext";
import type { CommandDefMap, CommandItem } from "../lib/api";
import { getAutoCommandOptions, isMissileCommand } from "../lib/commandEditor";
import { renderLogParts } from "./LogList";

const DRAG_THRESHOLD_PX = 5;

const TARGET_POINT_ATTACK_IDS = new Set([66, 67, 68]);
const TARGET_ISLAND_ONLY_IDS = new Set([
  35, 43, 44, 57, 65, 69, 70, 71, 82, 98, 102, 104, 106, 113, 115, 116, 144,
]);
const NO_COORD_IDS = new Set([
  41, 42, 45, 46, 101, 103, 105, 107, 108, 109, 110, 111, 112, 114, 117, 123,
  139,
]);
const SELL_RESOURCE_IDS = new Set([101, 103, 105]);
const TWO_COORD_IDS = new Set([36, 86]);
const SPACE_COORD_IDS = new Set([
  120, 121, 122, 124, 125, 126, 127, 128, 129, 130, 131, 132, 133, 134, 135,
  136, 137, 138, 143,
]);
const OCEAN_COORD_IDS = new Set([140, 141, 142]);
const REPEATABLE_BUILD_IDS = new Set([
  12, 13, 14, 15, 22, 25, 30, 120, 122, 124, 125,
]);

const DIR_NAMES_JA = ["", "右上", "右", "右下", "左下", "左", "左上"] as const;
const DIR_NAMES_EN = ["", "NE", "E", "SE", "SW", "W", "NW"] as const;

const SHIP_ORDER_JA = ["特殊", "移動", "防御", "撤退", "攻撃"] as const;
const SHIP_ORDER_EN = [
  "Special",
  "Move",
  "Defend",
  "Retreat",
  "Attack",
] as const;

const MONUMENT_JA = ["モノリス", "平和記念", "戦いの碑", "廉価記念碑"] as const;
const MONUMENT_EN = [
  "Monolith",
  "Peace Monument",
  "Battle Monument",
  "Budget Monument",
] as const;

const SMONUMENT_JA = ["海底記念碑", "海底記念碑(青)"] as const;
const SMONUMENT_EN = ["Undersea Monument", "Undersea Monument (Blue)"] as const;

const SEND_MONSTER_JA = [
  "メカいのら派遣",
  "メカジラ派遣",
  "グラテネスいのら派遣",
  "海底メカいのら派遣",
] as const;
const SEND_MONSTER_EN = [
  "Send Mecha-Inora",
  "Send Mecha-Zilla",
  "Send Gratenes",
  "Send Sea Mecha-Inora",
] as const;

interface DragState {
  fromIndex: number;
  startX: number;
  startY: number;
  clientX: number;
  clientY: number;
  active: boolean;
  insertIndex: number | null;
  isOutside: boolean;
}

interface CommandListPanelProps {
  ownIslandId?: number;
  commands: CommandItem[];
  commandsMap: CommandDefMap;
  slotNumber: number;
  commandsDirty: boolean;
  getIslandDisplayName: (id: number) => string;
  onSelectSlot: (slotNumber: number) => void;
  onOpenQuantityPopup: (
    index: number,
    anchor: { clientX: number; clientY: number },
  ) => void;
  onMoveCommand: (fromIndex: number, targetInsertIndex: number) => void;
  onDeleteCommandAt: (index: number) => void;
  onExecuteAutoCommand: (autoKind: number) => void;
}

export function CommandListPanel({
  ownIslandId,
  commands,
  commandsMap,
  slotNumber,
  commandsDirty,
  getIslandDisplayName,
  onSelectSlot,
  onOpenQuantityPopup,
  onMoveCommand,
  onDeleteCommandAt,
  onExecuteAutoCommand,
}: CommandListPanelProps) {
  const { locale } = useI18n();
  const isJa = locale.code === "ja";
  const listRef = useRef<HTMLDivElement>(null);
  const rowRefs = useRef<Array<HTMLDivElement | null>>([]);
  const suppressNextClickRef = useRef(false);

  const [autoKind, setAutoKind] = useState<number>(commandsMap.autoPrepare.id);
  const [drag, setDrag] = useState<DragState | null>(null);

  const commandDefs = useMemo(() => Object.values(commandsMap), [commandsMap]);
  const autoCommands = useMemo(
    () => getAutoCommandOptions(commandsMap),
    [commandsMap],
  );

  const getCommandDef = useCallback(
    (cmdId: number): CommandDef | undefined =>
      commandDefs.find((item) => item.id === cmdId),
    [commandDefs],
  );

  const getCommandLabel = useCallback(
    (cmdId: number, fallbackName?: string): string =>
      locale.commands[cmdId] ??
      fallbackName ??
      locale.ui.loginPage.unknownCommand(cmdId),
    [locale],
  );

  const computeDropTarget = useCallback(
    (clientX: number, clientY: number) => {
      const container = listRef.current;
      if (!container) {
        return { insertIndex: null, isOutside: true };
      }
      const rect = container.getBoundingClientRect();
      const inside =
        clientX >= rect.left &&
        clientX <= rect.right &&
        clientY >= rect.top &&
        clientY <= rect.bottom;

      if (!inside) {
        return { insertIndex: null, isOutside: true };
      }

      let insertIndex = commands.length;
      for (let i = 0; i < commands.length; i++) {
        const row = rowRefs.current[i];
        if (!row) continue;
        const rowRect = row.getBoundingClientRect();
        const midY = rowRect.top + rowRect.height / 2;
        if (clientY < midY) {
          insertIndex = i;
          break;
        }
      }
      return { insertIndex, isOutside: false };
    },
    [commands.length],
  );

  useEffect(() => {
    if (!drag) return;
    const activeDrag = drag;

    function handlePointerMove(e: PointerEvent) {
      const dx = e.clientX - activeDrag.startX;
      const dy = e.clientY - activeDrag.startY;
      const becameActive =
        activeDrag.active || Math.hypot(dx, dy) >= DRAG_THRESHOLD_PX;

      if (!becameActive) {
        setDrag((prev) =>
          prev ? { ...prev, clientX: e.clientX, clientY: e.clientY } : null,
        );
        return;
      }

      const target = computeDropTarget(e.clientX, e.clientY);
      setDrag((prev) =>
        prev
          ? {
              ...prev,
              active: true,
              clientX: e.clientX,
              clientY: e.clientY,
              insertIndex: target.insertIndex,
              isOutside: target.isOutside,
            }
          : null,
      );
    }

    function handlePointerUp(e: PointerEvent) {
      if (activeDrag.active) {
        suppressNextClickRef.current = true;
        window.setTimeout(() => {
          suppressNextClickRef.current = false;
        }, 0);

        const target = computeDropTarget(e.clientX, e.clientY);
        if (target.isOutside) {
          onDeleteCommandAt(activeDrag.fromIndex);
        } else if (target.insertIndex !== null) {
          onMoveCommand(activeDrag.fromIndex, target.insertIndex);
        }
      }
      setDrag(null);
    }

    function handlePointerCancel() {
      setDrag(null);
    }

    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setDrag(null);
      }
    }

    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", handlePointerUp);
    window.addEventListener("pointercancel", handlePointerCancel);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", handlePointerUp);
      window.removeEventListener("pointercancel", handlePointerCancel);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [computeDropTarget, drag, onDeleteCommandAt, onMoveCommand]);

  const ghostCmd = drag?.active ? commands[drag.fromIndex] : undefined;
  const ghostDef = ghostCmd ? getCommandDef(ghostCmd.kind) : undefined;
  const ghostLabel = ghostCmd
    ? getCommandLabel(ghostCmd.kind, ghostDef?.name)
    : "";

  const formatSlotContent = (c: CommandItem) => {
    const cmdDef = getCommandDef(c.kind);
    const cmdName = getCommandLabel(c.kind, cmdDef?.name);
    const rawCost = cmdDef?.cost ?? 0;
    const totalAmount = (c.arg === 0 ? 1 : c.arg) * Math.abs(rawCost);
    const dirIdx = Math.max(1, Math.min(6, c.arg));
    const dirLabel = (isJa ? DIR_NAMES_JA : DIR_NAMES_EN)[dirIdx];

    // 地ならし ALL (1枠コマンド arg=22)
    if (c.kind === commandsMap.prepare2.id && c.arg === 22) {
      return isJa ? "荒地全て地ならし" : "Level All Wastelands";
    }

    // コロニー落し SSS1 / SSS2
    if (c.kind === 65 && (c.arg === 1 || c.arg === 2)) {
      return isJa
        ? `スーパーシールドシステム発動！！(${c.arg})`
        : `Super Shield System (${c.arg})`;
    }

    // 怪獣派遣 4種別
    if (c.kind === 35) {
      const mIdx = c.arg >= 1 && c.arg <= 3 ? c.arg : 0;
      const mLabel = (isJa ? SEND_MONSTER_JA : SEND_MONSTER_EN)[mIdx];
      return renderLogParts(
        locale.ui.loginPage.formatSlotTarget(
          getIslandDisplayName(c.target),
          mLabel,
        ),
      );
    }

    // ダミー命令 3種別
    if (c.kind === 68) {
      const dummyLabel =
        c.arg === 1
          ? isJa
            ? "ダミー採掘場"
            : "Dummy Mine"
          : c.arg === 2
            ? isJa
              ? "ダミー埋め立て"
              : "Dummy Reclaim"
            : isJa
              ? "ダミー農場"
              : "Dummy Farm";
      return renderLogParts(
        locale.ui.loginPage.formatSlotPoint(c.x, c.y, dummyLabel),
      );
    }

    // 転移装置 / 転移先装置
    if (c.kind === 36) {
      if (c.arg === 0) {
        const dest = getIslandDisplayName(c.target);
        return (
          <>
            {renderLogParts(
              locale.ui.loginPage.formatSlotPoint(c.x, c.y, cmdName),
            )}
            {isJa ? `（${dest}行き）` : ` (to ${dest})`}
          </>
        );
      }
      const recvLabel = isJa ? "転移先装置建設" : "Build Warp Receiver";
      return (
        <>
          {renderLogParts(
            locale.ui.loginPage.formatSlotPoint(c.x, c.y, recvLabel),
          )}
          {` (${dirLabel})`}
        </>
      );
    }

    // 船指令変更 (81)
    if (c.kind === 81) {
      const orderIdx = Math.max(0, Math.min(4, c.arg));
      const orderLabel = (isJa ? SHIP_ORDER_JA : SHIP_ORDER_EN)[orderIdx];
      return (
        <>
          {renderLogParts(
            locale.ui.loginPage.formatSlotMissile(
              getIslandDisplayName(c.target),
              c.x,
              c.y,
              cmdName,
            ),
          )}
          {` (${orderLabel})`}
        </>
      );
    }

    // 宇宙食料打上げ (123)
    if (c.kind === 123) {
      const amount = (c.arg === 0 ? 1 : c.arg) * 100;
      return `${cmdName} (${locale.format.food(amount)})`;
    }

    // 資源購入 (107..109)
    if (c.kind >= 107 && c.kind <= 109) {
      return `${cmdName} (${c.arg === 0 ? 1 : c.arg})`;
    }

    // 宇宙マップ対象コマンド (120..122, 124..138, 143)
    if (SPACE_COORD_IDS.has(c.kind)) {
      const spacePrefix = isJa ? "宇宙" : "Space";
      const isSpaceMissile = c.kind === 127 || c.kind === 137 || c.kind === 138;
      let extra = "";
      if (isSpaceMissile) {
        extra = ` (${locale.format.missileArg(c.arg)})`;
      } else if (c.kind === 134 && c.arg > 0) {
        extra = ` (${c.arg})`;
      } else if (REPEATABLE_BUILD_IDS.has(c.kind) && c.arg > 0) {
        extra = ` (${locale.format.repeatCount(c.arg)})`;
      }
      return (
        <>
          {renderLogParts(
            locale.ui.loginPage.formatSlotMissile(
              spacePrefix,
              c.x,
              c.y,
              cmdName,
            ),
          )}
          {extra}
        </>
      );
    }

    // 海域ミサイル (140..142)
    if (OCEAN_COORD_IDS.has(c.kind)) {
      const oceanPrefix = isJa ? "海域" : "Ocean";
      return (
        <>
          {renderLogParts(
            locale.ui.loginPage.formatSlotMissile(
              oceanPrefix,
              c.x,
              c.y,
              cmdName,
            ),
          )}
          {` (${locale.format.missileArg(c.arg)})`}
        </>
      );
    }

    const isMissile = isMissileCommand(c.kind);
    const isTargetPointAttack = TARGET_POINT_ATTACK_IDS.has(c.kind);
    const isTargetOnly = TARGET_ISLAND_ONLY_IDS.has(c.kind);
    const isNoCoord = NO_COORD_IDS.has(c.kind);
    const hasCoord2 =
      TWO_COORD_IDS.has(c.kind) && c.tx !== undefined && c.ty !== undefined;

    const presentName =
      c.kind === 20 || c.kind === 98
        ? locale.ui.loginPage.presentNames[
            Math.max(
              0,
              Math.min(locale.ui.loginPage.presentNames.length - 1, c.arg),
            )
          ]
        : undefined;
    const ugFacName =
      c.kind === 86 ? locale.ui.loginPage.ugFacilityNames[c.arg] : undefined;

    let mainPart: React.ReactNode;
    if (c.kind === 10) {
      // 移民
      mainPart = isJa
        ? `(${c.x},${c.y})の人を${getIslandDisplayName(c.target)}へ${cmdName}`
        : `${cmdName} (${c.x},${c.y}) -> ${getIslandDisplayName(c.target)}`;
    } else if (isTargetOnly) {
      mainPart = renderLogParts(
        locale.ui.loginPage.formatSlotTarget(
          getIslandDisplayName(c.target),
          cmdName,
        ),
      );
    } else if (SELL_RESOURCE_IDS.has(c.kind) && ownIslandId !== undefined) {
      // Perl hako-map.cgi:2343-2346 / hako-js.cgi:423-427: 売却も「○○島へ…(n)」と出す。
      // hakojs の売却は目標の島を見ずに自島の資源を売るので、島名は自島に固定する
      mainPart = renderLogParts(
        locale.ui.loginPage.formatSlotTarget(
          getIslandDisplayName(ownIslandId),
          cmdName,
        ),
      );
    } else if (isNoCoord) {
      mainPart = cmdName;
    } else if (isMissile || isTargetPointAttack) {
      mainPart = renderLogParts(
        locale.ui.loginPage.formatSlotMissile(
          getIslandDisplayName(c.target),
          c.x,
          c.y,
          cmdName,
        ),
      );
    } else if (hasCoord2 && c.tx !== undefined && c.ty !== undefined) {
      mainPart = renderLogParts(
        locale.ui.loginPage.formatSlotPoint2(c.x, c.y, c.tx, c.ty, cmdName),
      );
    } else {
      mainPart = renderLogParts(
        locale.ui.loginPage.formatSlotPoint(c.x, c.y, cmdName),
      );
    }

    let suffix: React.ReactNode = null;
    if (c.kind === 58) {
      // 誘導弾は常に1発
      suffix = <> ({locale.format.missileArg(1)})</>;
    } else if (isMissile && c.kind !== 57 && c.kind !== 139) {
      suffix = <> ({locale.format.missileArg(c.arg)})</>;
    } else if (presentName) {
      suffix = <> ({presentName})</>;
    } else if (ugFacName) {
      suffix = <> ({ugFacName})</>;
    } else if (c.kind === 70 || c.kind === 71 || c.kind === 82) {
      suffix = <> ({dirLabel})</>;
    } else if (c.kind === 18) {
      const mName = (isJa ? MONUMENT_JA : MONUMENT_EN)[c.arg];
      if (mName) {
        suffix = (
          <>
            {" "}
            ({mName}
            {c.target > 0 ? ` / ${getIslandDisplayName(c.target)}` : ""})
          </>
        );
      }
    } else if (c.kind === 38) {
      const smName = (isJa ? SMONUMENT_JA : SMONUMENT_EN)[c.arg];
      if (smName) {
        suffix = (
          <>
            {" "}
            ({smName}
            {c.target > 0 ? ` / ${getIslandDisplayName(c.target)}` : ""})
          </>
        );
      }
    } else if (c.kind === 16 && (c.arg === 1 || c.arg === 2)) {
      suffix = <> ({c.arg === 1 ? "ST" : isJa ? "霧" : "Fog"})</>;
    } else if (
      c.kind === commandsMap.sell.id ||
      c.kind === commandsMap.food.id
    ) {
      suffix = <> ({locale.format.food(totalAmount)})</>;
    } else if (c.kind === commandsMap.money.id) {
      suffix = <> ({locale.format.money(totalAmount)})</>;
    } else if (c.kind >= 101 && c.kind <= 106) {
      suffix = <> ({c.arg === 0 ? 1 : c.arg})</>;
    } else if (
      (c.kind === commandsMap.destroy.id && c.arg > 0) ||
      c.kind === 8 ||
      c.kind === 21
    ) {
      const budget = (c.arg === 0 ? 1 : c.arg) * Math.abs(rawCost);
      suffix = <> ({locale.format.budget(budget)})</>;
    } else if (
      (REPEATABLE_BUILD_IDS.has(c.kind) || c.kind === 45) &&
      c.arg > 0
    ) {
      suffix = <> ({locale.format.repeatCount(c.arg)})</>;
    } else if (c.kind === 69) {
      const maxMonsterIdx = Math.min(
        35,
        Math.max(0, ...Object.keys(locale.monsters).map(Number)),
      );
      const clampedArg = Math.max(0, Math.min(maxMonsterIdx, c.arg));
      const monName = locale.monsters[clampedArg] ?? `#${clampedArg}`;
      suffix = <> ({monName})</>;
    } else if (c.kind === 80) {
      suffix = <> ({c.arg})</>;
    }

    return (
      <>
        {mainPart}
        {suffix}
      </>
    );
  };

  return (
    <div className={`commands ${commandsDirty ? "dirty" : ""}`}>
      <div className="mb-2 text-center border-b border-[#88aaaa] pb-2">
        <div className="font-bold text-sm mb-1">
          {locale.ui.loginPage.autoCommandLabel}
        </div>
        <div className="flex flex-wrap items-center justify-center gap-1">
          <select
            aria-label={locale.ui.loginPage.autoCommandLabel}
            value={autoKind}
            onChange={(e) => setAutoKind(Number(e.target.value))}
          >
            {autoCommands.map((item) => (
              <option key={item.id} value={item.id}>
                {locale.format.commandWithCost(
                  getCommandLabel(item.id, item.name),
                  item.cost,
                )}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="classic-btn"
            onClick={() => onExecuteAutoCommand(autoKind)}
          >
            {locale.ui.loginPage.autoExecuteButton}
          </button>
        </div>
      </div>

      {commandsDirty ? (
        <div className="notsent">{locale.ui.loginPage.unsentBanner}</div>
      ) : (
        <div className="sent">{locale.ui.loginPage.sentBanner}</div>
      )}

      <div ref={listRef} className="command-list-items select-none">
        {commands.map((c, idx) => {
          const isSelected = slotNumber === idx + 1;
          const slotStr = String(idx + 1).padStart(2, "0");

          const showDropBefore =
            drag?.active && !drag.isOutside && drag.insertIndex === idx;
          const showDropAfter =
            drag?.active &&
            !drag.isOutside &&
            idx === commands.length - 1 &&
            drag.insertIndex === commands.length;

          return (
            <div
              key={`slot-${idx + 1}`}
              ref={(el) => {
                rowRefs.current[idx] = el;
              }}
              className={`${showDropBefore ? "command-drop-before" : ""} ${
                showDropAfter ? "command-drop-after" : ""
              }`}
            >
              <button
                type="button"
                onPointerDown={(e) => {
                  if (e.button !== 0) return;
                  setDrag({
                    fromIndex: idx,
                    startX: e.clientX,
                    startY: e.clientY,
                    clientX: e.clientX,
                    clientY: e.clientY,
                    active: false,
                    insertIndex: idx,
                    isOutside: false,
                  });
                }}
                onClick={() => {
                  if (suppressNextClickRef.current) return;
                  onSelectSlot(idx + 1);
                }}
                onDoubleClick={(e) => {
                  onSelectSlot(idx + 1);
                  onOpenQuantityPopup(idx, {
                    clientX: e.clientX,
                    clientY: e.clientY,
                  });
                }}
                className={`command w-full text-left border-0 bg-transparent ${
                  isSelected ? "selected" : ""
                }`}
              >
                {slotStr}: {formatSlotContent(c)}
              </button>
            </div>
          );
        })}
      </div>

      {commandsDirty ? (
        <div className="notsent">{locale.ui.loginPage.unsentBanner}</div>
      ) : (
        <div className="sent">{locale.ui.loginPage.sentBanner}</div>
      )}

      <div className="mt-2 text-xs text-[#444444] leading-snug">
        <div>{locale.ui.loginPage.dragHint}</div>
        <div>{locale.ui.loginPage.dblClickQtyHint}</div>
      </div>

      {drag?.active && ghostCmd && (
        <div
          className={`drag-ghost ${drag.isOutside ? "drag-ghost-delete" : ""}`}
          style={{
            left: `${drag.clientX + 12}px`,
            top: `${drag.clientY - 14}px`,
          }}
        >
          <strong>
            {drag.fromIndex + 1}: {ghostLabel}
          </strong>
          {drag.isOutside && (
            <span className="ml-2 text-xs">
              ({locale.ui.loginPage.dragDropDeleteHint})
            </span>
          )}
        </div>
      )}
    </div>
  );
}
