import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { BackendEcosystem } from "../engine/ecosystems";
import {
  hasDuplicateExtraPackage,
  replacePackageNameInSpec,
  splitPackageSpec,
  validateExtraPackageSpec,
} from "../engine/packageSpec";
import { resolveLocalized } from "../i18n/translate";
import { getUiText, type UiKey } from "../i18n/uiStrings";
import type { CatalogPackage, Language } from "../types/contract";

export interface PackagePickerProps {
  lang: Language;
  title: string;
  packages: readonly CatalogPackage[];
  grouped: boolean;
  selectedIds: readonly string[];
  autoOwnersById?: Readonly<Record<string, readonly string[]>>;
  presentIds?: readonly string[];
  extraEcosystem: BackendEcosystem;
  extraPackages: readonly string[];
  maxExtra?: number;
  disabled?: boolean;
  onToggleCatalog: (id: string) => void;
  onAddExtra: (spec: string) => void;
  onRemoveExtra: (spec: string) => void;
  onSuggestPackages: (
    prefix: string,
    ecosystem: BackendEcosystem
  ) => Promise<string[]>;
  footer?: ReactNode;
}

export function PackagePicker({
  lang,
  title,
  packages,
  grouped,
  selectedIds,
  autoOwnersById,
  presentIds,
  extraEcosystem,
  extraPackages,
  maxExtra = 20,
  disabled = false,
  onToggleCatalog,
  onAddExtra,
  onRemoveExtra,
  onSuggestPackages,
  footer,
}: PackagePickerProps) {
  const [pkgSearch, setPkgSearch] = useState("");
  const [openAreas, setOpenAreas] = useState<Record<string, boolean>>({});
  const [extraInput, setExtraInput] = useState("");
  const [extraError, setExtraError] = useState<string | null>(null);
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [suggestOpen, setSuggestOpen] = useState(false);
  const [suggestIndex, setSuggestIndex] = useState(-1);

  const suggestSeqRef = useRef(0);
  const onSuggestRef = useRef(onSuggestPackages);
  onSuggestRef.current = onSuggestPackages;

  useEffect(() => {
    setPkgSearch("");
    setOpenAreas({});
    setExtraInput("");
    setExtraError(null);
    setSuggestions([]);
    setSuggestOpen(false);
    setSuggestIndex(-1);
  }, [extraEcosystem]);

  useEffect(() => {
    const { name } = splitPackageSpec(extraInput, extraEcosystem);
    if (disabled || name.length < 3) {
      suggestSeqRef.current += 1;
      setSuggestions([]);
      setSuggestIndex(-1);
      return;
    }
    const timer = window.setTimeout(() => {
      const reqSeq = ++suggestSeqRef.current;
      void onSuggestRef
        .current(name, extraEcosystem)
        .then((list) => {
          if (reqSeq !== suggestSeqRef.current) return;
          setSuggestions(Array.isArray(list) ? list.slice(0, 8) : []);
          setSuggestIndex(-1);
        })
        .catch(() => {
          if (reqSeq !== suggestSeqRef.current) return;
          setSuggestions([]);
          setSuggestIndex(-1);
        });
    }, 200);
    return () => window.clearTimeout(timer);
  }, [extraInput, extraEcosystem, disabled]);

  const presentSet = useMemo(() => new Set(presentIds ?? []), [presentIds]);
  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);

  const groupedPackages = useMemo(() => {
    if (!grouped) return [];
    const query = pkgSearch.trim().toLowerCase();
    const groups = new Map<string, CatalogPackage[]>();
    for (const pkg of packages) {
      const areaLabel = resolveLocalized(pkg.area, lang);
      const reasonLabel = resolveLocalized(pkg.reason, lang);
      if (
        query &&
        !pkg.name.toLowerCase().includes(query) &&
        !pkg.id.toLowerCase().includes(query) &&
        !reasonLabel.toLowerCase().includes(query) &&
        !areaLabel.toLowerCase().includes(query)
      ) {
        continue;
      }
      const existing = groups.get(areaLabel) ?? [];
      existing.push(pkg);
      groups.set(areaLabel, existing);
    }
    return Array.from(groups.entries());
  }, [grouped, packages, pkgSearch, lang]);

  function handleAddExtra() {
    if (disabled) return;
    const clean = extraInput.trim();
    if (!clean) return;
    if (
      !validateExtraPackageSpec(clean, extraEcosystem) ||
      extraPackages.length >= maxExtra
    ) {
      setExtraError(
        getUiText(`sec3.addExtraInvalid.${extraEcosystem}` as UiKey, lang)
      );
      return;
    }
    if (hasDuplicateExtraPackage(extraPackages, clean, extraEcosystem)) {
      setExtraError(getUiText("sec3.addExtraDuplicate", lang));
      return;
    }
    setExtraError(null);
    onAddExtra(clean);
    setExtraInput("");
    setSuggestions([]);
    setSuggestOpen(false);
    setSuggestIndex(-1);
  }

  function applySuggestion(chosenName: string) {
    setExtraInput((prev) =>
      replacePackageNameInSpec(prev, chosenName, extraEcosystem)
    );
    setExtraError(null);
    setSuggestions([]);
    setSuggestOpen(false);
    setSuggestIndex(-1);
  }

  function renderChip(pkg: CatalogPackage) {
    const isPresent = presentSet.has(pkg.id);
    const autoOwners = autoOwnersById?.[pkg.id] ?? [];
    const isAutoForAddon = !isPresent && autoOwners.length > 0;
    const active = isPresent || isAutoForAddon || selectedSet.has(pkg.id);
    const chipDisabled = disabled || isPresent || isAutoForAddon;

    return (
      <button
        key={pkg.id}
        type="button"
        role="checkbox"
        aria-checked={active}
        disabled={chipDisabled}
        className={`pkg-chip ${active ? "is-active" : ""} ${
          isAutoForAddon ? "is-addon-auto" : ""
        } ${isPresent ? "is-present" : ""}`}
        onClick={() => {
          if (!chipDisabled) {
            onToggleCatalog(pkg.id);
          }
        }}
      >
        <div className="pkg-chip-top">
          <span className="pkg-chip-title">
            <span className="pkg-chip-check" aria-hidden="true">
              {active ? "✓" : ""}
            </span>
            <span className="pkg-chip-name">{pkg.name}</span>
          </span>
          <span className="pkg-kind">{pkg.kind}</span>
        </div>
        {isPresent && (
          <div className="pkg-present-tag">
            {getUiText("retrofit.pkgAlreadyPresent", lang)}
          </div>
        )}
        {isAutoForAddon && (
          <div className="pkg-auto-tag">
            {getUiText("sec3.neededByAddons", lang, {
              addons: autoOwners.join(", "),
            })}
          </div>
        )}
        <div className="pkg-chip-reason">
          {resolveLocalized(pkg.reason, lang)}
        </div>
      </button>
    );
  }

  return (
    <>
      <div className="pkg-toolbar">
        <span className="field-label">
          {title} (
          {getUiText("sec3.selectedCount", lang, {
            count: selectedIds.length,
          })}
          )
        </span>
        {grouped && (
          <input
            type="search"
            className="input pkg-search-inline"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            disabled={disabled}
            value={pkgSearch}
            placeholder={getUiText("sec3.searchPlaceholder", lang)}
            onChange={(e) => setPkgSearch(e.target.value)}
          />
        )}
      </div>

      {grouped ? (
        <div className="pkg-categories">
          {groupedPackages.map(([areaName, pkgs]) => {
            const selectedInArea = pkgs.filter((p) =>
              selectedSet.has(p.id)
            ).length;
            const isOpen =
              pkgSearch.trim().length > 0 || openAreas[areaName] === true;

            return (
              <div key={areaName} className="pkg-category-tile">
                <button
                  type="button"
                  className="pkg-category-head"
                  onClick={() =>
                    setOpenAreas((prev) => ({
                      ...prev,
                      [areaName]: !isOpen,
                    }))
                  }
                >
                  <span>
                    {isOpen ? "▾" : "▸"} {areaName}
                  </span>
                  {selectedInArea > 0 && (
                    <span className="count-badge">{selectedInArea}</span>
                  )}
                </button>

                {isOpen && (
                  <div className="pkg-chip-grid">{pkgs.map(renderChip)}</div>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <div className="pkg-chip-grid-flat">{packages.map(renderChip)}</div>
      )}

      <div className="field">
        <span className="field-label">
          {getUiText(`sec3.addExtraLabel.${extraEcosystem}` as UiKey, lang)}
        </span>
        <div className="extra-pkg-input-wrap">
          <div className="folder-input-row">
            <input
              type="text"
              className={`input mono-inline ${
                extraError ? "is-input-error" : ""
              }`}
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
              disabled={disabled}
              value={extraInput}
              placeholder={getUiText(
                `sec3.addExtraPlaceholder.${extraEcosystem}` as UiKey,
                lang
              )}
              onFocus={() => setSuggestOpen(true)}
              onBlur={() => {
                setSuggestOpen(false);
                setSuggestIndex(-1);
              }}
              onChange={(e) => {
                setExtraInput(e.target.value);
                setSuggestOpen(true);
                if (extraError) setExtraError(null);
              }}
              onKeyDown={(e) => {
                const listVisible =
                  suggestOpen &&
                  extraInput.trim().length > 0 &&
                  suggestions.length > 0;
                if (listVisible && e.key === "ArrowDown") {
                  e.preventDefault();
                  setSuggestIndex((i) =>
                    i + 1 < suggestions.length ? i + 1 : 0
                  );
                  return;
                }
                if (listVisible && e.key === "ArrowUp") {
                  e.preventDefault();
                  setSuggestIndex((i) =>
                    i > 0 ? i - 1 : suggestions.length - 1
                  );
                  return;
                }
                if (listVisible && e.key === "Escape") {
                  e.preventDefault();
                  e.stopPropagation();
                  setSuggestOpen(false);
                  setSuggestIndex(-1);
                  return;
                }
                if (e.key === "Enter") {
                  e.preventDefault();
                  if (
                    listVisible &&
                    suggestIndex >= 0 &&
                    suggestions[suggestIndex]
                  ) {
                    applySuggestion(suggestions[suggestIndex]);
                  } else {
                    handleAddExtra();
                  }
                }
              }}
            />
            <button
              type="button"
              className="btn-secondary choose-folder-btn"
              disabled={disabled}
              onClick={handleAddExtra}
            >
              {getUiText("sec3.addExtraBtn", lang)}
            </button>
          </div>
          {suggestOpen &&
            extraInput.trim().length > 0 &&
            suggestions.length > 0 && (
              <ul className="pkg-suggest-list" role="listbox">
                {suggestions.map((name, idx) => (
                  <li
                    key={name}
                    role="option"
                    aria-selected={idx === suggestIndex}
                  >
                    <button
                      type="button"
                      className={`pkg-suggest-item mono-inline ${
                        idx === suggestIndex ? "is-active" : ""
                      }`}
                      onMouseDown={(e) => {
                        e.preventDefault();
                        applySuggestion(name);
                      }}
                    >
                      {name}
                    </button>
                  </li>
                ))}
              </ul>
            )}
        </div>
        {extraError && (
          <div className="outside-root-error" role="alert">
            {extraError}
          </div>
        )}
        {extraPackages.length > 0 && (
          <div className="folder-chip-row">
            {extraPackages.map((pkgSpec) => (
              <span key={pkgSpec} className="extra-pkg-chip">
                <span className="mono-inline">{pkgSpec}</span>
                <button
                  type="button"
                  className="chip-remove"
                  disabled={disabled}
                  onClick={() => onRemoveExtra(pkgSpec)}
                >
                  ×
                </button>
              </span>
            ))}
          </div>
        )}
      </div>

      {footer}
    </>
  );
}
