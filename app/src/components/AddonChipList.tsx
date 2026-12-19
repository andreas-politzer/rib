import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { resolveLocalized } from "../i18n/translate";
import { getUiText } from "../i18n/uiStrings";
import type { Language, LocalizedText } from "../types/contract";

export interface AddonChipItem {
  id: string;
  label: LocalizedText;
  detail: LocalizedText;
  adds: LocalizedText;
}

interface AddonChipListProps {
  namespace: string;
  items: AddonChipItem[];
  selectedIds: string[];
  lang: Language;
  groupAriaLabel: string;
  hint?: string;
  fieldError?: string | null;
  openInfoKey: string | null;
  onToggleAddon: (id: string) => void;
  onToggleInfo: (key: string | null) => void;
}

interface PopoverCoords {
  left: number;
  top?: number;
  bottom?: number;
  maxWidth: number;
}

export function AddonChipList({
  namespace,
  items,
  selectedIds,
  lang,
  groupAriaLabel,
  hint,
  fieldError,
  openInfoKey,
  onToggleAddon,
  onToggleInfo,
}: AddonChipListProps) {
  const buttonRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const [coords, setCoords] = useState<PopoverCoords | null>(null);

  const openItem = items.find((item) => `${namespace}:${item.id}` === openInfoKey);

  useLayoutEffect(() => {
    if (!openItem) {
      setCoords(null);
      return;
    }
    const btn = buttonRefs.current[openItem.id];
    if (!btn) {
      setCoords(null);
      return;
    }

    const updatePosition = () => {
      const rect = btn.getBoundingClientRect();
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const margin = 12;
      const maxWidth = Math.min(280, Math.max(180, vw - margin * 2));
      const popRect = popoverRef.current?.getBoundingClientRect();
      const popWidth = popRect?.width ? Math.min(popRect.width, maxWidth) : maxWidth;
      const popHeight = popRect?.height ?? 120;

      let left = rect.left;
      if (left + popWidth > vw - margin) {
        left = vw - margin - popWidth;
      }
      if (left < margin) {
        left = margin;
      }

      const spaceBelow = vh - rect.bottom - margin;
      const spaceAbove = rect.top - margin;
      if (spaceBelow >= popHeight + 6 || spaceBelow >= spaceAbove) {
        setCoords({ left, top: rect.bottom + 6, maxWidth });
      } else {
        setCoords({ left, bottom: vh - rect.top + 6, maxWidth });
      }
    };

    updatePosition();
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [openItem]);

  useEffect(() => {
    if (!openItem) return;

    const onPointerDown = (ev: PointerEvent) => {
      const target = ev.target as Node | null;
      if (!target) return;
      if (popoverRef.current && popoverRef.current.contains(target)) return;
      const btn = buttonRefs.current[openItem.id];
      if (btn && btn.contains(target)) return;
      onToggleInfo(null);
    };

    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") {
        ev.preventDefault();
        onToggleInfo(null);
      }
    };

    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [openItem, onToggleInfo]);

  if (items.length === 0 && !fieldError) {
    return null;
  }

  return (
    <div className="card-addons-block">
      <div
        className="addons-chip-row card-addons-chip-row"
        role="group"
        aria-label={groupAriaLabel}
      >
        {items.map((addon) => {
          const isSelected = selectedIds.includes(addon.id);
          const labelText = resolveLocalized(addon.label, lang);
          const detailText = resolveLocalized(addon.detail, lang);
          const infoKey = `${namespace}:${addon.id}`;
          const isInfoOpen = openInfoKey === infoKey;
          const infoAriaLabel = getUiText("sec1.addonMoreAbout", lang, {
            label: labelText,
          });

          return (
            <div
              key={addon.id}
              className={`addon-chip-shell ${isSelected ? "is-selected" : ""}`}
            >
              <label className="addon-chip-label" title={detailText}>
                <input
                  type="checkbox"
                  checked={isSelected}
                  onChange={() => onToggleAddon(addon.id)}
                />
                <span>
                  <span className="addon-plus" aria-hidden="true">
                    +{" "}
                  </span>
                  {labelText}
                </span>
              </label>
              <button
                ref={(el) => {
                  buttonRefs.current[addon.id] = el;
                }}
                type="button"
                className={`addon-info-btn ${isInfoOpen ? "is-open" : ""}`}
                aria-label={infoAriaLabel}
                aria-expanded={isInfoOpen}
                title={infoAriaLabel}
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleInfo(isInfoOpen ? null : infoKey);
                }}
              >
                i
              </button>
            </div>
          );
        })}
      </div>

      {hint && <div className="addons-hint">{hint}</div>}

      {fieldError && (
        <div className="field-inline-error" role="alert">
          {fieldError}
        </div>
      )}

      {openItem &&
        createPortal(
          <div
            ref={popoverRef}
            className="addon-info-popover"
            role="dialog"
            aria-label={resolveLocalized(openItem.label, lang)}
            style={
              coords
                ? {
                    left: `${coords.left}px`,
                    top:
                      coords.top !== undefined ? `${coords.top}px` : undefined,
                    bottom:
                      coords.bottom !== undefined
                        ? `${coords.bottom}px`
                        : undefined,
                    maxWidth: `${coords.maxWidth}px`,
                  }
                : { visibility: "hidden", left: 0, top: 0 }
            }
          >
            <div className="addon-info-popover-title">
              {resolveLocalized(openItem.label, lang)}
            </div>
            <div className="addon-info-popover-detail">
              {resolveLocalized(openItem.detail, lang)}
            </div>
            <p className="addon-info-popover-body">
              {resolveLocalized(openItem.adds, lang)}
            </p>
          </div>,
          document.body
        )}
    </div>
  );
}
