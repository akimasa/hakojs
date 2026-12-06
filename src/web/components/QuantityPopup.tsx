import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useI18n } from "../i18n/I18nContext";
import { QUANTITY_OPTIONS } from "../lib/commandEditor";

interface QuantityPopupProps {
  anchor: { clientX: number; clientY: number };
  currentArg: number;
  onSelect: (arg: number) => void;
  onClose: () => void;
}

export function QuantityPopup({
  anchor,
  currentArg,
  onSelect,
  onClose,
}: QuantityPopupProps) {
  const { locale } = useI18n();
  const boxRef = useRef<HTMLDivElement>(null);
  const selectRef = useRef<HTMLSelectElement>(null);
  const [pos, setPos] = useState({
    left: anchor.clientX - 10,
    top: anchor.clientY - 40,
  });

  useLayoutEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const maxLeft = Math.max(8, window.innerWidth - rect.width - 8);
    const maxTop = Math.max(8, window.innerHeight - rect.height - 8);
    setPos({
      left: Math.min(Math.max(8, anchor.clientX - 10), maxLeft),
      top: Math.min(Math.max(8, anchor.clientY - 40), maxTop),
    });
    selectRef.current?.focus();
  }, [anchor.clientX, anchor.clientY]);

  useEffect(() => {
    function handleMouseDown(e: MouseEvent) {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) {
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

  const clampedValue = QUANTITY_OPTIONS.includes(currentArg)
    ? currentArg
    : Math.max(0, Math.min(currentArg, 950));

  return createPortal(
    <div
      ref={boxRef}
      className="qty-popup"
      style={{ left: `${pos.left}px`, top: `${pos.top}px` }}
      role="dialog"
      aria-label={locale.ui.loginPage.quantityPopupTitle}
    >
      <div className="qty-popup-header">
        <span>{locale.ui.loginPage.quantityPopupTitle}</span>
        <button
          type="button"
          onClick={onClose}
          className="qty-popup-close"
          aria-label={locale.ui.loginPage.closeMenu}
        >
          ×
        </button>
      </div>
      <select
        ref={selectRef}
        size={12}
        value={clampedValue}
        onChange={(e) => {
          onSelect(Number(e.target.value));
          onClose();
        }}
        className="w-20"
      >
        {QUANTITY_OPTIONS.map((n) => (
          <option key={n} value={n}>
            {n}
          </option>
        ))}
      </select>
    </div>,
    document.body,
  );
}
