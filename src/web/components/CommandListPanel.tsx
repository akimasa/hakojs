import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CommandDef } from "../../core/coms";
import { useI18n } from "../i18n/I18nContext";
import type { CommandDefMap, CommandItem } from "../lib/api";
import { renderLogParts } from "./LogList";

const MISSILE_KINDS = new Set([31, 32, 33, 34]);
const DRAG_THRESHOLD_PX = 5;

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
  const listRef = useRef<HTMLDivElement>(null);
  const rowRefs = useRef<Array<HTMLDivElement | null>>([]);
  const suppressNextClickRef = useRef(false);

  const [autoKind, setAutoKind] = useState<number>(commandsMap.autoPrepare.id);
  const [drag, setDrag] = useState<DragState | null>(null);

  const commandDefs = useMemo(() => Object.values(commandsMap), [commandsMap]);
  const autoCommands = useMemo(
    () => [
      commandsMap.autoPrepare,
      commandsMap.autoPrepare2,
      commandsMap.autoDelete,
    ],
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
          const isMissile = MISSILE_KINDS.has(c.kind);
          const cmdDef = getCommandDef(c.kind);
          const cmdName = getCommandLabel(c.kind, cmdDef?.name);
          const rawCost = cmdDef?.cost ?? 0;
          const totalAmount = (c.arg === 0 ? 1 : c.arg) * Math.abs(rawCost);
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
                {slotStr}:{" "}
                {isMissile
                  ? renderLogParts(
                      locale.ui.loginPage.formatSlotMissile(
                        getIslandDisplayName(c.target),
                        c.x,
                        c.y,
                        cmdName,
                      ),
                    )
                  : c.kind === commandsMap.sendmonster.id ||
                      c.kind === commandsMap.money.id ||
                      c.kind === commandsMap.food.id
                    ? renderLogParts(
                        locale.ui.loginPage.formatSlotTarget(
                          getIslandDisplayName(c.target),
                          cmdName,
                        ),
                      )
                    : c.kind === commandsMap.donothing.id ||
                        c.kind === commandsMap.giveup.id ||
                        c.kind === commandsMap.propaganda.id ||
                        c.kind === commandsMap.sell.id
                      ? cmdName
                      : renderLogParts(
                          locale.ui.loginPage.formatSlotPoint(
                            c.x,
                            c.y,
                            cmdName,
                          ),
                        )}
                {isMissile ? (
                  <> ({locale.format.missileArg(c.arg)})</>
                ) : c.kind === commandsMap.sell.id ||
                  c.kind === commandsMap.food.id ? (
                  <> ({locale.format.food(totalAmount)})</>
                ) : c.kind === commandsMap.money.id ? (
                  <> ({locale.format.money(totalAmount)})</>
                ) : c.kind === commandsMap.destroy.id && c.arg > 0 ? (
                  <> ({locale.format.budget(c.arg * rawCost)})</>
                ) : (c.kind === commandsMap.farm.id ||
                    c.kind === commandsMap.factory.id ||
                    c.kind === commandsMap.mountain.id) &&
                  c.arg > 0 ? (
                  <> ({locale.format.repeatCount(c.arg)})</>
                ) : null}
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
