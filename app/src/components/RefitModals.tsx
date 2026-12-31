import { useEffect, useMemo, useRef, useState } from "react";
import {
  filterCatalogForBackend,
  filterFrontendCatalogForFramework,
  getActiveBackend,
  type BackendEcosystem,
} from "../engine/ecosystems";
import { applyDidYouMeanToExtraPackages } from "../engine/packageSpec";
import {
  getConfirmShortcutLabel,
  isConfirmShortcutEvent,
} from "../engine/projectsLogic";
import {
  buildRetrofitChangesPayload,
  buildSelectedUpdateFiles,
  canConfirmRetrofit,
  canConfirmTemplateUpdate,
  classifyRetrofitCheck,
  countChoiceFiles,
  extractBlockedInTheWayPaths,
  extractBlockedPackageInfo,
  formatRetrofitResultHeadline,
  getAddModalDisplayMode,
  getChoiceListing,
  getRefitReasonKey,
  getRetrofitByHandReasonKey,
  getRetrofitHooksStatus,
  getRetrofitReasonKey,
  getRetrofitRollbackFolders,
  getSkipReasonKey,
  getUpdateSkipReasonKey,
  groupDiffFiles,
  hasAvailableRetrofitItems,
  hasChoiceFiles,
  hasSelectedRetrofitChanges,
  hasTakeableDiffFiles,
  isDiffClean,
  resolveRetrofitItemText,
  selectionNeedsInstall,
  shouldShowNeedsInstallHint,
} from "../engine/refitLogic";
import { resolveLocalized, tEngine, tLabel } from "../i18n/translate";
import { getUiText, hasUiKey, type UiKey } from "../i18n/uiStrings";
import { PackagePicker } from "./PackagePicker";
import { ToolInstallCommand } from "./ToolInstallCommand";
import type {
  AddOn,
  BackendInfo,
  CatalogPackage,
  FrontendAddon,
  Language,
  OptionsResponse,
  ProjectEntry,
  ProjectRetrofitPreviewResponse,
  ProjectTemplateDiffResponse,
  ProjectUpdatePreviewResponse,
  RetrofitOption,
  RetrofitByHandItem,
  RetrofitChanges,
  RetrofitChoiceFiles,
  RetrofitChoiceKind,
  RetrofitEcosystem,
  RetrofitLicense,
  RetrofitFrontendFramework,
  RetrofitProjectResponse,
  UpdateFromTemplateResponse,
} from "../types/contract";

interface TemplateDiffModalProps {
  lang: Language;
  project: ProjectEntry;
  loading: boolean;
  diff: ProjectTemplateDiffResponse | null;
  errorMessage: string | null;
  onOpenAddOptions: () => void;
  onOpenUpdateFromTemplate: () => void;
  onClose: () => void;
}

export function TemplateDiffModal({
  lang,
  project,
  loading,
  diff,
  errorMessage,
  onOpenAddOptions,
  onOpenUpdateFromTemplate,
  onClose,
}: TemplateDiffModalProps) {
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        onClose();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const groups = diff ? groupDiffFiles(diff.files) : [];
  const clean = diff ? isDiffClean(diff) : false;
  const diffCount = diff ? diff.files.length : 0;
  const canTakeOver = diff ? hasTakeableDiffFiles(diff) : false;

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="diff-modal-title"
    >
      <div className="modal-card refit-modal-card">
        <div className="modal-header">
          <h2 id="diff-modal-title" className="modal-title">
            {getUiText("diff.title", lang, { name: project.name })}
          </h2>
          <button
            type="button"
            className="link-btn refit-modal-close"
            aria-label={getUiText("diff.close", lang)}
            onClick={onClose}
          >
            ×
          </button>
        </div>

        <div className="modal-body refit-modal-body">
          {loading ? (
            <p className="refit-muted-note">{getUiText("diff.loading", lang)}</p>
          ) : errorMessage ? (
            <div className="blocking-banner" role="alert">
              {errorMessage}
            </div>
          ) : diff ? (
            <>
              <div className="refit-meta-strip">
                <span className="mono-inline">
                  {getUiText("diff.revisionLabel", lang, {
                    project:
                      diff.template_revision.project ??
                      getUiText("diff.revisionUnknown", lang),
                    current: diff.template_revision.current,
                  })}
                </span>
                <span className="refit-counts-pill">
                  {getUiText("diff.countsSummary", lang, {
                    same: diff.counts.same,
                    different: diffCount,
                  })}
                </span>
              </div>

              {clean ? (
                <div className="refit-clean-banner" role="status">
                  {getUiText("diff.cleanMessage", lang)}
                </div>
              ) : (
                <div className="refit-diff-groups">
                  {groups.map((group) => (
                    <div key={group.state} className="refit-diff-group">
                      <h3 className="refit-group-heading">
                        {getUiText(`diff.state.${group.state}` as UiKey, lang)}{" "}
                        <span className="refit-group-count">
                          ({group.files.length})
                        </span>
                      </h3>
                      {group.state === "template_newer" && (
                        <p className="refit-muted-note">
                          {getUiText("diff.state.template_newer.hint", lang)}
                        </p>
                      )}
                      <ul className="refit-file-list">
                        {group.files.map((item) => (
                          <li
                            key={item.path}
                            className="refit-file-item mono-inline"
                          >
                            {item.path}
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              )}

              <p className="refit-muted-note">
                {getUiText("diff.ownFilesNote", lang)}
              </p>

              {project.manifest_state === "ok" && !canTakeOver && (
                <p className="refit-muted-note">
                  {getUiText("update.noTakeableFilesHint", lang)}
                </p>
              )}

              {diff.not_compared.length > 0 && (
                <div className="refit-not-compared-box">
                  <h3 className="refit-group-heading">
                    {getUiText("diff.notComparedTitle", lang, {
                      count: diff.not_compared.length,
                    })}
                  </h3>
                  <p className="refit-muted-note">
                    {getUiText("diff.notComparedNote", lang)}
                  </p>
                  <ul className="refit-file-list">
                    {diff.not_compared.map((path) => (
                      <li key={path} className="refit-file-item mono-inline">
                        {path}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </>
          ) : null}
        </div>

        <div className="modal-footer">
          {project.manifest_state === "ok" && !loading && !errorMessage && (
            <>
              {canTakeOver && (
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={onOpenUpdateFromTemplate}
                >
                  {getUiText("update.openBtn", lang)}
                </button>
              )}
              <button
                type="button"
                className="btn-secondary"
                onClick={onOpenAddOptions}
              >
                {getUiText("diff.openAddOptions", lang)}
              </button>
            </>
          )}
          <button type="button" className="btn-primary" onClick={onClose}>
            {getUiText("diff.close", lang)}
          </button>
        </div>
      </div>
    </div>
  );
}

interface AddToProjectModalProps {
  lang: Language;
  /** A chat's proposal: the choices the dialog opens with. */
  initialChanges?: RetrofitChanges;
  platform?: string | null;
  project: ProjectEntry;
  availableAddons?: AddOn[];
  availableFrontendAddons?: FrontendAddon[];
  desktopOption?: OptionsResponse["desktop"];
  catalog?: CatalogPackage[];
  backends?: BackendInfo[];
  running: boolean;
  result: RetrofitProjectResponse | null;
  runError: string | null;
  onSuggestPackages?: (
    prefix: string,
    ecosystem: BackendEcosystem
  ) => Promise<string[]>;
  onFetchPreview: (
    project: ProjectEntry,
    changes?: RetrofitChanges
  ) => Promise<ProjectRetrofitPreviewResponse>;
  onConfirm: (
    project: ProjectEntry,
    changes: RetrofitChanges,
    runChecks: boolean
  ) => Promise<void>;
  onClose: () => void;
}

const FRAMEWORKS: readonly RetrofitFrontendFramework[] = [
  "react",
  "vue",
  "svelte",
];

function renderByHandList(items: RetrofitByHandItem[], lang: Language) {
  return (
    <div className="refit-diff-group">
      <h3 className="refit-group-heading">
        {getUiText("retrofit.previewByHand", lang, { count: items.length })}
      </h3>
      <ul className="refit-file-list">
        {items.map((item) => {
          const reasonKey = getRetrofitByHandReasonKey(item.reason);
          const reasonText = reasonKey
            ? getUiText(reasonKey as UiKey, lang)
            : item.reason;
          return (
            <li key={item.path} className="retrofit-by-hand-item">
              <div>
                <span className="mono-inline">{item.path}</span> — {reasonText}
              </div>
              {item.patch && (
                <details className="retrofit-patch-details">
                  <summary>
                    <span>{getUiText("retrofit.showPatch", lang)}</span>
                    {item.truncated && (
                      <span className="retrofit-truncated-badge">
                        {getUiText("retrofit.patchTruncated", lang)}
                      </span>
                    )}
                  </summary>
                  <pre className="retrofit-patch-code">{item.patch}</pre>
                </details>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function renderChoiceFilesGroups(files: RetrofitChoiceFiles, lang: Language) {
  return (
    <div className="retrofit-choice-groups">
      {files.would_add.length > 0 && (
        <div className="refit-diff-group">
          <h4 className="refit-group-heading">
            {getUiText("refit.wouldAddTitle", lang, {
              count: files.would_add.length,
            })}
          </h4>
          <ul className="refit-file-list">
            {files.would_add.map((path) => (
              <li key={path} className="refit-file-item mono-inline">
                {path}
              </li>
            ))}
          </ul>
        </div>
      )}

      {files.would_replace.length > 0 && (
        <div className="refit-diff-group">
          <h4 className="refit-group-heading">
            {getUiText("retrofit.previewReplace", lang, {
              count: files.would_replace.length,
            })}
          </h4>
          <ul className="refit-file-list">
            {files.would_replace.map((path) => (
              <li key={path} className="refit-file-item mono-inline">
                {path}
              </li>
            ))}
          </ul>
        </div>
      )}

      {files.would_merge.length > 0 && (
        <div className="refit-diff-group">
          <h4 className="refit-group-heading">
            {getUiText("retrofit.previewMerge", lang, {
              count: files.would_merge.length,
            })}
          </h4>
          <ul className="refit-file-list">
            {files.would_merge.map((path) => (
              <li key={path} className="refit-file-item mono-inline">
                {path}
              </li>
            ))}
          </ul>
        </div>
      )}

      {files.by_hand.length > 0 && renderByHandList(files.by_hand, lang)}

      {files.skipped.length > 0 && (
        <div className="refit-diff-group">
          <h4 className="refit-group-heading">
            {getUiText("refit.wouldSkipTitle", lang, {
              count: files.skipped.length,
            })}
          </h4>
          <ul className="refit-file-list">
            {files.skipped.map((item) => {
              const skipKey = getSkipReasonKey(item.reason);
              const reasonText = skipKey
                ? getUiText(skipKey as UiKey, lang)
                : item.reason;
              return (
                <li key={item.path} className="refit-file-item">
                  <span className="mono-inline">{item.path}</span> —{" "}
                  {reasonText}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}

export function AddToProjectModal({
  lang,
  initialChanges,
  platform = null,
  project,
  availableAddons = [],
  availableFrontendAddons = [],
  desktopOption,
  catalog = [],
  backends = [],
  running,
  result,
  runError,
  onSuggestPackages,
  onFetchPreview,
  onConfirm,
  onClose,
}: AddToProjectModalProps) {
  const [preview, setPreview] =
    useState<ProjectRetrofitPreviewResponse | null>(null);
  const [previewLoading, setPreviewLoading] = useState(true);
  const [previewError, setPreviewError] = useState<string | null>(null);

  const [selectedOptions, setSelectedOptions] = useState<RetrofitOption[]>(initialChanges?.options ?? []);
  const [selectedLicense, setSelectedLicense] = useState<RetrofitLicense | "">(
    initialChanges?.license ?? ""
  );
  const [selectedEcosystems, setSelectedEcosystems] = useState<
    RetrofitEcosystem[]
  >(initialChanges?.ecosystems ?? []);
  const [selectedAddons, setSelectedAddons] = useState<string[]>(initialChanges?.addons ?? []);
  const [selectedFrontendAddons, setSelectedFrontendAddons] = useState<
    string[]
  >(initialChanges?.frontend_addons ?? []);
  const [selectedCatalogPackages, setSelectedCatalogPackages] = useState<
    string[]
  >(initialChanges?.catalog_packages ?? []);
  const [selectedExtraPackages, setSelectedExtraPackages] = useState<string[]>(
    []
  );
  const [selectedFrontendCatalogPackages, setSelectedFrontendCatalogPackages] =
    useState<string[]>(initialChanges?.frontend_catalog_packages ?? []);
  const [selectedFrontendExtraPackages, setSelectedFrontendExtraPackages] =
    useState<string[]>([]);
  const [frontendFramework, setFrontendFramework] =
    useState<RetrofitFrontendFramework>(initialChanges?.frontend_framework ?? "react");
  const [desktopIdentifier, setDesktopIdentifier] = useState<string>(
    initialChanges?.desktop_identifier ?? ""
  );
  const [defaultsLoaded, setDefaultsLoaded] = useState(false);
  const [runChecks, setRunChecks] = useState<boolean>(true);
  const [collapsedChoices, setCollapsedChoices] = useState<
    Record<string, boolean>
  >({});

  const defaultsLoadedRef = useRef(false);
  const previewReqIdRef = useRef(0);
  const onFetchPreviewRef = useRef(onFetchPreview);
  onFetchPreviewRef.current = onFetchPreview;

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.defaultPrevented) return;
      if (e.key === "Escape" && !running) {
        onClose();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose, running]);

  const existingFrontendFramework =
    preview?.defaults.existing_frontend_framework ?? null;

  const projectBackend = useMemo(
    () => getActiveBackend(project.ecosystems),
    [project.ecosystems]
  );
  const projectHasFrontend = project.ecosystems.includes("frontend");
  const hasPackagePicker = projectBackend !== null || projectHasFrontend;

  const backendCatalog = useMemo(
    () => filterCatalogForBackend(catalog, projectBackend),
    [catalog, projectBackend]
  );
  const frontendCatalog = useMemo(
    () =>
      projectHasFrontend
        ? filterFrontendCatalogForFramework(catalog, existingFrontendFramework)
        : [],
    [catalog, projectHasFrontend, existingFrontendFramework]
  );
  const backendLabel = useMemo(() => {
    if (!projectBackend) return "";
    const found = backends.find((b) => b.id === projectBackend);
    return found ? resolveLocalized(found.label, lang) : projectBackend;
  }, [backends, projectBackend, lang]);

  const suggestPackagesFallback = useMemo(
    () => onSuggestPackages ?? (async () => []),
    [onSuggestPackages]
  );

  const changesPayload = useMemo(
    () =>
      buildRetrofitChangesPayload({
        license: selectedLicense || null,
        options: selectedOptions,
        ecosystems: selectedEcosystems,
        addons: selectedAddons,
        frontendAddons: selectedFrontendAddons,
        frontendFramework,
        desktopIdentifier,
        existingFrontendFramework,
        catalogPackages: selectedCatalogPackages,
        extraPackages: selectedExtraPackages,
        frontendCatalogPackages: selectedFrontendCatalogPackages,
        frontendExtraPackages: selectedFrontendExtraPackages,
      }),
    [
      selectedLicense,
      selectedOptions,
      selectedEcosystems,
      selectedAddons,
      selectedFrontendAddons,
      frontendFramework,
      desktopIdentifier,
      existingFrontendFramework,
      selectedCatalogPackages,
      selectedExtraPackages,
      selectedFrontendCatalogPackages,
      selectedFrontendExtraPackages,
    ]
  );

  const hasSelection = hasSelectedRetrofitChanges(changesPayload);

  // Initial empty preview call to fetch available items and defaults
  useEffect(() => {
    defaultsLoadedRef.current = false;
    const reqId = ++previewReqIdRef.current;
    setPreviewLoading(true);
    setPreviewError(null);
    void onFetchPreviewRef
      .current(project)
      .then((res) => {
        if (reqId !== previewReqIdRef.current) return;
        setPreview(res);
        if (!defaultsLoadedRef.current) {
          defaultsLoadedRef.current = true;
          setDefaultsLoaded(true);
          if (res.defaults?.frontend_framework && !initialChanges?.frontend_framework) {
            setFrontendFramework(res.defaults.frontend_framework);
          }
          if (res.defaults?.desktop_identifier && !initialChanges?.desktop_identifier) {
            setDesktopIdentifier(res.defaults.desktop_identifier);
          }
        }
      })
      .catch((err) => {
        if (reqId !== previewReqIdRef.current) return;
        const msg =
          err instanceof Error
            ? err.message
            : typeof err === "string"
              ? err
              : getUiText("refit.reason.git_unknown", lang);
        setPreviewError(msg);
      })
      .finally(() => {
        if (reqId !== previewReqIdRef.current) return;
        setPreviewLoading(false);
      });
  }, [project, lang]);

  // Debounced preview re-request whenever selection or extra inputs change
  useEffect(() => {
    if (!defaultsLoadedRef.current) return;
    if (!hasSelection) {
      setPreview((prev) =>
        prev
          ? {
              ...prev,
              changes: {},
              would_add: [],
              would_replace: [],
              would_merge: [],
              by_choice: [],
              shared: {
                would_add: [],
                would_replace: [],
                would_merge: [],
                by_hand: [],
                skipped: [],
              },
              scripts: [],
              by_hand: [],
              skipped: [],
              installs: [],
              tools: [],
              blocked: null,
              blocked_details: undefined,
              branch: null,
              checks: [],
            }
          : prev
      );
      setPreviewLoading(false);
      return;
    }

    setPreviewLoading(true);
    setPreviewError(null);
    const timer = window.setTimeout(() => {
      const reqId = ++previewReqIdRef.current;
      void onFetchPreviewRef
        .current(project, changesPayload)
        .then((res) => {
          if (reqId !== previewReqIdRef.current) return;
          setPreview(res);
        })
        .catch((err) => {
          if (reqId !== previewReqIdRef.current) return;
          const msg =
            err instanceof Error
              ? err.message
              : typeof err === "string"
                ? err
                : getUiText("refit.reason.git_unknown", lang);
          setPreviewError(msg);
        })
        .finally(() => {
          if (reqId !== previewReqIdRef.current) return;
          setPreviewLoading(false);
        });
    }, 220);

    return () => window.clearTimeout(timer);
  }, [defaultsLoaded, project, changesPayload, hasSelection, lang]);

  function toggleList<T extends string>(
    setter: React.Dispatch<React.SetStateAction<T[]>>,
    item: T
  ) {
    if (running || result) return;
    setter((prev) =>
      prev.includes(item) ? prev.filter((x) => x !== item) : [...prev, item]
    );
  }

  function toggleChoiceExpanded(choiceKey: string) {
    setCollapsedChoices((prev) => ({
      ...prev,
      [choiceKey]: !prev[choiceKey],
    }));
  }

  function renderChoicePreview(
    kind: RetrofitChoiceKind,
    id: string,
    label: string,
    checked: boolean
  ) {
    if (!checked || !preview) return null;
    if (previewLoading && !getChoiceListing(preview, kind, id)) {
      return (
        <p className="refit-muted-note retrofit-choice-loading">
          {getUiText("refit.previewLoading", lang)}
        </p>
      );
    }
    const listing = getChoiceListing(preview, kind, id);
    if (!listing || !hasChoiceFiles(listing)) {
      return (
        <p className="refit-muted-note retrofit-choice-empty">
          {getUiText("retrofit.choiceNoFiles", lang)}
        </p>
      );
    }
    const choiceKey = `${kind}:${id}`;
    const isExpanded = !collapsedChoices[choiceKey];
    const panelId = `retrofit-choice-panel-${kind}-${id}`;
    const fileCount = countChoiceFiles(listing);
    return (
      <div className="retrofit-choice-card">
        <button
          type="button"
          className="retrofit-choice-toggle"
          aria-expanded={isExpanded}
          aria-controls={panelId}
          onClick={() => toggleChoiceExpanded(choiceKey)}
        >
          <span>
            {getUiText("retrofit.choicePreviewToggle", lang, {
              name: label,
              count: fileCount,
            })}
          </span>
          <span className="retrofit-choice-chevron" aria-hidden="true">
            {isExpanded ? "▾" : "▸"}
          </span>
        </button>
        {isExpanded && (
          <div id={panelId} className="retrofit-choice-body">
            {renderChoiceFilesGroups(listing, lang)}
          </div>
        )}
      </div>
    );
  }

  // A failed preview leaves the earlier answer in place, which says nothing
  // about the current selection.
  const canConfirm =
    previewError === null &&
    canConfirmRetrofit({
      preview,
      changes: changesPayload,
      running,
      previewLoading,
    });

  useEffect(() => {
    if (!canConfirm || result) return;
    function onKeyDown(ev: KeyboardEvent) {
      if (isConfirmShortcutEvent(ev)) {
        ev.preventDefault();
        void onConfirm(project, changesPayload, runChecks);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [canConfirm, result, onConfirm, project, changesPayload, runChecks]);

  const shortcutLabel = getConfirmShortcutLabel(platform);
  const hooksStatus = getRetrofitHooksStatus(result);

  const blockedReasonKey = getRetrofitReasonKey(preview?.blocked);
  const inTheWayPaths =
    preview?.blocked === "in_the_way"
      ? extractBlockedInTheWayPaths(preview.blocked_details)
      : [];
  const blockedPackageInfo = useMemo(
    () => extractBlockedPackageInfo(preview?.blocked_details),
    [preview?.blocked_details]
  );

  function handleApplyBlockedSuggestion(
    unknownPackage: string,
    chosenName: string
  ) {
    if (projectBackend) {
      setSelectedExtraPackages((prev) =>
        applyDidYouMeanToExtraPackages(
          prev,
          unknownPackage,
          chosenName,
          projectBackend
        )
      );
    }
    if (projectHasFrontend) {
      setSelectedFrontendExtraPackages((prev) =>
        applyDidYouMeanToExtraPackages(prev, unknownPackage, chosenName, "node")
      );
    }
  }

  const anyCheckFailed = Boolean(
    result?.checks.some((c) => classifyRetrofitCheck(c) === "failed")
  );
  const displayMode = getAddModalDisplayMode({
    running,
    hasResult: result !== null,
  });

  const showFrameworkPicker =
    selectedEcosystems.includes("frontend") &&
    existingFrontendFramework === null;
  const showDesktopIdInput = selectedEcosystems.includes("desktop");

  function resolveItem(
    kind: "part" | "addon" | "frontend_addon",
    id: string
  ): { label: string; hint: string } {
    return resolveRetrofitItemText(
      kind,
      id,
      lang,
      {
        addons: availableAddons,
        frontendAddons: availableFrontendAddons,
        desktop: desktopOption,
      },
      (key) => (hasUiKey(key) ? getUiText(key, lang) : null)
    );
  }

  const selectedLabels = useMemo(() => {
    const out: string[] = [];
    for (const eco of selectedEcosystems) out.push(resolveItem("part", eco).label);
    for (const addon of selectedAddons) out.push(resolveItem("addon", addon).label);
    for (const feAddon of selectedFrontendAddons) {
      out.push(resolveItem("frontend_addon", feAddon).label);
    }
    for (const opt of selectedOptions) {
      const optKey = `refit.opt.${opt}.label`;
      out.push(hasUiKey(optKey) ? getUiText(optKey, lang) : opt);
    }
    if (
      selectedCatalogPackages.length > 0 ||
      selectedExtraPackages.length > 0 ||
      selectedFrontendCatalogPackages.length > 0 ||
      selectedFrontendExtraPackages.length > 0
    ) {
      out.push(getUiText("retrofit.group.packages", lang));
    }
    return out;
  }, [
    selectedEcosystems,
    selectedAddons,
    selectedFrontendAddons,
    selectedOptions,
    selectedCatalogPackages,
    selectedExtraPackages,
    selectedFrontendCatalogPackages,
    selectedFrontendExtraPackages,
    availableAddons,
    availableFrontendAddons,
    desktopOption,
    lang,
  ]);
  const resultHeadline =
    formatRetrofitResultHeadline(selectedLabels, lang) ??
    getUiText("refit.resultTitle", lang);

  return (
    <div
      className={`modal-backdrop ${displayMode === "hidden" ? "is-hidden-while-running" : ""}`}
      role="dialog"
      aria-modal={displayMode === "hidden" ? undefined : "true"}
      aria-hidden={displayMode === "hidden" ? "true" : undefined}
      aria-labelledby="refit-modal-title"
    >
      <div className="modal-card refit-modal-card">
        <div className="modal-header">
          <h2 id="refit-modal-title" className="modal-title">
            {getUiText("refit.title", lang, { name: project.name })}
          </h2>
          <button
            type="button"
            className="link-btn refit-modal-close"
            disabled={running}
            aria-label={getUiText("refit.closeBtn", lang)}
            onClick={onClose}
          >
            ×
          </button>
        </div>

        <div className="modal-body refit-modal-body">
          {result ? (
            <div className="refit-result-block">
              <div className="refit-clean-banner" role="status">
                <strong>{resultHeadline}</strong>
                <div>
                  {result.branch
                    ? getUiText("refit.resultBranch", lang, {
                        branch: result.branch,
                        prev: result.previous_branch ?? "—",
                      })
                    : getUiText("refit.resultNoBranch", lang)}
                </div>
              </div>

              {result.installed.length > 0 && (
                <p className="refit-muted-note">
                  {getUiText("retrofit.resultInstalled", lang, {
                    tools: result.installed.join(", "),
                  })}
                </p>
              )}

              {result.added.length > 0 && (
                <div className="refit-diff-group">
                  <h3 className="refit-group-heading">
                    {getUiText("refit.resultAdded", lang, {
                      count: result.added.length,
                    })}
                  </h3>
                  <ul className="refit-file-list">
                    {result.added.map((path) => (
                      <li key={path} className="refit-file-item mono-inline">
                        {path}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {result.replaced.length > 0 && (
                <div className="refit-diff-group">
                  <h3 className="refit-group-heading">
                    {getUiText("retrofit.resultReplaced", lang, {
                      count: result.replaced.length,
                    })}
                  </h3>
                  <ul className="refit-file-list">
                    {result.replaced.map((path) => (
                      <li key={path} className="refit-file-item mono-inline">
                        {path}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {result.merged.length > 0 && (
                <div className="refit-diff-group">
                  <h3 className="refit-group-heading">
                    {getUiText("retrofit.resultMerged", lang, {
                      count: result.merged.length,
                    })}
                  </h3>
                  <ul className="refit-file-list">
                    {result.merged.map((path) => (
                      <li key={path} className="refit-file-item mono-inline">
                        {path}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {result.scripts.length > 0 && (
                <div className="refit-diff-group">
                  <h3 className="refit-group-heading">
                    {getUiText("retrofit.resultScripts", lang, {
                      count: result.scripts.length,
                    })}
                  </h3>
                  <ul className="refit-file-list">
                    {result.scripts.map((line) => (
                      <li key={line} className="refit-file-item mono-inline">
                        {line}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {result.skipped.length > 0 && (
                <div className="refit-diff-group">
                  <h3 className="refit-group-heading">
                    {getUiText("refit.resultSkipped", lang, {
                      count: result.skipped.length,
                    })}
                  </h3>
                  <ul className="refit-file-list">
                    {result.skipped.map((item) => {
                      const skipKey = getSkipReasonKey(item.reason);
                      const reasonText = skipKey
                        ? getUiText(skipKey as UiKey, lang)
                        : item.reason;
                      return (
                        <li key={item.path} className="refit-file-item">
                          <span className="mono-inline">{item.path}</span> —{" "}
                          {reasonText}
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}

              {result.by_hand.length > 0 &&
                renderByHandList(result.by_hand, lang)}

              {hooksStatus === "installed" && (
                <p className="refit-muted-note" role="status">
                  {getUiText("retrofit.hooksInstalled", lang)}
                </p>
              )}

              {hooksStatus === "failed" && (
                <div className="update-needs-install-banner" role="alert">
                  <div>{getUiText("retrofit.hooksFailed", lang)}</div>
                  {result.hooks_command && (
                    <ToolInstallCommand
                      item={{
                        status: "error",
                        install_command: result.hooks_command,
                      }}
                      lang={lang}
                    />
                  )}
                </div>
              )}

              {result.checks.length > 0 && (
                <div className="refit-diff-group">
                  <h3 className="refit-group-heading">
                    {getUiText("refit.resultChecks", lang)}
                  </h3>
                  <ul className="refit-check-list">
                    {result.checks.map((chk) => {
                      const cat = classifyRetrofitCheck(chk);
                      const statusClass =
                        cat === "ok"
                          ? "is-ok"
                          : cat === "failed"
                            ? "is-failed"
                            : cat === "inconclusive"
                              ? "is-inconclusive"
                              : "is-skipped";
                      const statusText =
                        cat === "ok"
                          ? getUiText("refit.checkOk", lang)
                          : cat === "failed"
                            ? getUiText("refit.checkFailed", lang)
                            : cat === "inconclusive"
                              ? getUiText("retrofit.checkInconclusive", lang)
                              : getUiText("retrofit.checkSkippedByHand", lang);
                      return (
                        <li
                          key={chk.name}
                          className={`refit-check-item ${statusClass}`}
                        >
                          <span className="mono-inline">{chk.name}</span>:{" "}
                          {statusText}
                        </li>
                      );
                    })}
                  </ul>
                  {anyCheckFailed && (
                    <p className="refit-muted-note">
                      {getUiText("refit.checkFailedNote", lang)}
                    </p>
                  )}
                </div>
              )}

              <p className="refit-muted-note">
                {getUiText("refit.commitReminder", lang)}
              </p>
            </div>
          ) : (
            <>
              {runError && (
                <div className="blocking-banner" role="alert">
                  {runError}
                </div>
              )}

              {previewError && (
                <div className="blocking-banner" role="alert">
                  {previewError}
                </div>
              )}

              {previewLoading && !preview ? (
                <p className="refit-muted-note">
                  {getUiText("refit.loading", lang)}
                </p>
              ) : preview &&
                !hasAvailableRetrofitItems(preview.available) &&
                !hasPackagePicker ? (
                <p className="refit-muted-note">
                  {getUiText("refit.noneAvailable", lang)}
                </p>
              ) : preview ? (
                <>
                  <p className="refit-safety-note">
                    {getUiText("refit.safetyNote", lang)}
                  </p>

                  {preview.available.ecosystems.length > 0 && (
                    <div className="retrofit-group">
                      <div className="field-label">
                        {getUiText("retrofit.group.ecosystems", lang)}
                      </div>
                      <div className="refit-options-list">
                        {preview.available.ecosystems.map((eco) => {
                          const checked = selectedEcosystems.includes(eco);
                          const { label, hint } = resolveItem("part", eco);
                          return (
                            <div
                              key={eco}
                              className={`retrofit-choice-wrap ${checked ? "is-checked" : ""}`}
                            >
                              <label
                                className={`toggle-card compact-card ${checked ? "is-checked" : ""}`}
                              >
                                <input
                                  type="checkbox"
                                  disabled={running}
                                  checked={checked}
                                  onChange={() =>
                                    toggleList(setSelectedEcosystems, eco)
                                  }
                                />
                                <div>
                                  <div className="toggle-title">{label}</div>
                                  {hint && (
                                    <div className="toggle-hint">{hint}</div>
                                  )}
                                </div>
                              </label>
                              {renderChoicePreview("part", eco, label, checked)}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {(showFrameworkPicker || showDesktopIdInput) && (
                    <div className="retrofit-extra-inputs">
                      {showFrameworkPicker && (
                        <label className="field">
                          <span className="field-label">
                            {getUiText("retrofit.frameworkLabel", lang)}
                          </span>
                          <select
                            className="input"
                            disabled={running}
                            value={frontendFramework}
                            onChange={(e) =>
                              setFrontendFramework(
                                e.target.value as RetrofitFrontendFramework
                              )
                            }
                          >
                            {FRAMEWORKS.map((fw) => (
                              <option key={fw} value={fw}>
                                {fw === "react"
                                  ? "React"
                                  : fw === "vue"
                                    ? "Vue"
                                    : "Svelte"}
                              </option>
                            ))}
                          </select>
                          <span className="field-hint">
                            {getUiText("retrofit.newFrontendPackagesHint", lang)}
                          </span>
                        </label>
                      )}
                      {showDesktopIdInput && (
                        <label className="field">
                          <span className="field-label">
                            {getUiText("retrofit.desktopIdLabel", lang)}
                          </span>
                          <input
                            type="text"
                            className="input mono-inline"
                            disabled={running}
                            autoCapitalize="off"
                            autoCorrect="off"
                            spellCheck={false}
                            value={desktopIdentifier}
                            onChange={(e) =>
                              setDesktopIdentifier(e.target.value)
                            }
                          />
                          <span className="field-hint">
                            {getUiText("retrofit.desktopIdHint", lang)}
                          </span>
                        </label>
                      )}
                    </div>
                  )}

                  {preview.available.addons.length > 0 && (
                    <div className="retrofit-group">
                      <div className="field-label">
                        {getUiText("retrofit.group.addons", lang)}
                      </div>
                      <div className="refit-options-list">
                        {preview.available.addons.map((addon) => {
                          const checked = selectedAddons.includes(addon);
                          const { label, hint } = resolveItem("addon", addon);
                          return (
                            <div
                              key={addon}
                              className={`retrofit-choice-wrap ${checked ? "is-checked" : ""}`}
                            >
                              <label
                                className={`toggle-card compact-card ${checked ? "is-checked" : ""}`}
                              >
                                <input
                                  type="checkbox"
                                  disabled={running}
                                  checked={checked}
                                  onChange={() =>
                                    toggleList(setSelectedAddons, addon)
                                  }
                                />
                                <div>
                                  <div className="toggle-title">{label}</div>
                                  {hint && (
                                    <div className="toggle-hint">{hint}</div>
                                  )}
                                </div>
                              </label>
                              {renderChoicePreview(
                                "addon",
                                addon,
                                label,
                                checked
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {preview.available.frontend_addons.length > 0 && (
                    <div className="retrofit-group">
                      <div className="field-label">
                        {getUiText("retrofit.group.frontendAddons", lang)}
                      </div>
                      <div className="refit-options-list">
                        {preview.available.frontend_addons.map((feAddon) => {
                          const checked =
                            selectedFrontendAddons.includes(feAddon);
                          const { label, hint } = resolveItem(
                            "frontend_addon",
                            feAddon
                          );
                          return (
                            <div
                              key={feAddon}
                              className={`retrofit-choice-wrap ${checked ? "is-checked" : ""}`}
                            >
                              <label
                                className={`toggle-card compact-card ${checked ? "is-checked" : ""}`}
                              >
                                <input
                                  type="checkbox"
                                  disabled={running}
                                  checked={checked}
                                  onChange={() =>
                                    toggleList(
                                      setSelectedFrontendAddons,
                                      feAddon
                                    )
                                  }
                                />
                                <div>
                                  <div className="toggle-title">{label}</div>
                                  {hint && (
                                    <div className="toggle-hint">{hint}</div>
                                  )}
                                </div>
                              </label>
                              {renderChoicePreview(
                                "frontend_addon",
                                feAddon,
                                label,
                                checked
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {preview.available.options.length > 0 && (
                    <div className="retrofit-group">
                      <div className="field-label">
                        {getUiText("retrofit.group.options", lang)}
                      </div>
                      <div className="refit-options-list">
                        {preview.available.options.map((opt) => {
                          const checked = selectedOptions.includes(opt);
                          const label = getUiText(
                            `refit.opt.${opt}.label` as UiKey,
                            lang
                          );
                          return (
                            <div
                              key={opt}
                              className={`retrofit-choice-wrap ${checked ? "is-checked" : ""}`}
                            >
                              <label
                                className={`toggle-card compact-card ${checked ? "is-checked" : ""}`}
                              >
                                <input
                                  type="checkbox"
                                  disabled={running}
                                  checked={checked}
                                  onChange={() =>
                                    toggleList(setSelectedOptions, opt)
                                  }
                                />
                                <div>
                                  <div className="toggle-title">{label}</div>
                                  <div className="toggle-hint">
                                    {getUiText(
                                      `refit.opt.${opt}.desc` as UiKey,
                                      lang
                                    )}
                                    {opt === "ci" && (
                                      <>
                                        {" "}
                                        {getUiText(
                                          "refit.opt.ci.githubNote",
                                          lang
                                        )}
                                      </>
                                    )}
                                  </div>
                                </div>
                              </label>
                              {renderChoicePreview(
                                "option",
                                opt,
                                label,
                                checked
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {(preview.available.licenses?.length ?? 0) > 0 && (
                    <div className="retrofit-group">
                      <label className="field">
                        <span className="field-label">
                          {getUiText("retrofit.group.license", lang)}
                        </span>
                        <select
                          className="input"
                          disabled={running}
                          value={selectedLicense}
                          onChange={(e) =>
                            setSelectedLicense(
                              e.target.value as RetrofitLicense | ""
                            )
                          }
                        >
                          <option value="">
                            {getUiText("retrofit.license.none", lang)}
                          </option>
                          {preview.available.licenses?.map((name) => (
                            <option key={name} value={name}>
                              {name}
                            </option>
                          ))}
                        </select>
                        <span className="field-hint">
                          {getUiText("retrofit.license.hint", lang)}
                        </span>
                      </label>
                    </div>
                  )}

                  {hasPackagePicker && (
                    <div className="retrofit-group retrofit-packages-section">
                      <div className="field-label">
                        {getUiText("retrofit.group.packages", lang)}
                      </div>
                      {projectBackend && (
                        <PackagePicker
                          lang={lang}
                          title={getUiText("sec3.packagesTitle", lang, {
                            backend: backendLabel,
                          })}
                          packages={backendCatalog}
                          grouped={projectBackend === "python"}
                          selectedIds={selectedCatalogPackages}
                          presentIds={preview.present_packages?.backend ?? []}
                          extraEcosystem={projectBackend}
                          extraPackages={selectedExtraPackages}
                          maxExtra={20}
                          disabled={running}
                          onToggleCatalog={(id) =>
                            toggleList(setSelectedCatalogPackages, id)
                          }
                          onAddExtra={(spec) =>
                            setSelectedExtraPackages((prev) => [...prev, spec])
                          }
                          onRemoveExtra={(spec) =>
                            setSelectedExtraPackages((prev) =>
                              prev.filter((p) => p !== spec)
                            )
                          }
                          onSuggestPackages={suggestPackagesFallback}
                        />
                      )}
                      {projectHasFrontend && (
                        <PackagePicker
                          lang={lang}
                          title={getUiText("sec3.frontendPackagesTitle", lang)}
                          packages={frontendCatalog}
                          grouped={false}
                          selectedIds={selectedFrontendCatalogPackages}
                          presentIds={preview.present_packages?.frontend ?? []}
                          extraEcosystem="node"
                          extraPackages={selectedFrontendExtraPackages}
                          maxExtra={20}
                          disabled={running}
                          onToggleCatalog={(id) =>
                            toggleList(setSelectedFrontendCatalogPackages, id)
                          }
                          onAddExtra={(spec) =>
                            setSelectedFrontendExtraPackages((prev) => [
                              ...prev,
                              spec,
                            ])
                          }
                          onRemoveExtra={(spec) =>
                            setSelectedFrontendExtraPackages((prev) =>
                              prev.filter((p) => p !== spec)
                            )
                          }
                          onSuggestPackages={suggestPackagesFallback}
                        />
                      )}
                    </div>
                  )}

                  {preview.tools.length > 0 && (
                    <div className="refit-diff-group">
                      <h3 className="refit-group-heading">
                        {getUiText("retrofit.previewTools", lang)}
                      </h3>
                      <div className="retrofit-tool-list">
                        {preview.tools.map((tool) => (
                          <div
                            key={`${tool.id}-${tool.key ?? tool.label}`}
                            className={`retrofit-tool-row is-${tool.status}`}
                            role={tool.status === "error" ? "alert" : "status"}
                          >
                            <strong>
                              {tLabel(tool.id, lang, tool.label)}
                            </strong>
                            <span>
                              {tEngine(
                                tool.key,
                                tool.params,
                                lang,
                                tool.detail
                              )}
                            </span>
                            <ToolInstallCommand item={tool} lang={lang} />
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {preview.blocked && (
                    <div className="blocking-banner" role="alert">
                      <div>
                        {blockedReasonKey
                          ? getUiText(blockedReasonKey as UiKey, lang)
                          : preview.blocked}
                      </div>
                      {inTheWayPaths.length > 0 && (
                        <ul className="refit-file-list">
                          {inTheWayPaths.map((p) => (
                            <li key={p} className="refit-file-item mono-inline">
                              {p}
                            </li>
                          ))}
                        </ul>
                      )}
                      {preview.blocked === "already_enabled" &&
                        blockedPackageInfo.packages.length > 0 && (
                          <div className="mono-inline">
                            {getUiText(
                              "retrofit.reason.already_enabled_packages",
                              lang,
                              {
                                packages:
                                  blockedPackageInfo.packages.join(", "),
                              }
                            )}
                          </div>
                        )}
                      {preview.blocked === "package_not_found" &&
                        blockedPackageInfo.packages.length > 0 && (
                          <ul className="refit-file-list">
                            {blockedPackageInfo.packages.map((pkgName) => {
                              const pkgSuggestions =
                                blockedPackageInfo.suggestions[pkgName] ?? [];
                              return (
                                <li key={pkgName} className="refit-file-item">
                                  <span className="mono-inline">{pkgName}</span>
                                  {pkgSuggestions.length > 0 && (
                                    <div className="retrofit-pkg-suggestions">
                                      <span>
                                        {getUiText("retrofit.didYouMean", lang)}
                                      </span>
                                      {pkgSuggestions.map((choice) => (
                                        <button
                                          key={choice}
                                          type="button"
                                          className="retrofit-pkg-suggest-btn mono-inline"
                                          disabled={running}
                                          onClick={() =>
                                            handleApplyBlockedSuggestion(
                                              pkgName,
                                              choice
                                            )
                                          }
                                        >
                                          {choice}
                                        </button>
                                      ))}
                                    </div>
                                  )}
                                </li>
                              );
                            })}
                          </ul>
                        )}
                    </div>
                  )}

                  {hasSelection && !previewLoading && (
                    <div className="refit-preview-details">
                      <div className="refit-meta-strip">
                        {(preview.branch || !preview.blocked) && (
                          <span>
                            {preview.branch
                              ? getUiText("refit.branchPreview", lang, {
                                  branch: preview.branch,
                                })
                              : getUiText("refit.branchNone", lang)}
                          </span>
                        )}
                        {preview.checks.length > 0 && (
                          <span>
                            {getUiText("refit.checksPreview", lang, {
                              checks: preview.checks.join(", "),
                            })}
                          </span>
                        )}
                      </div>

                      {preview.scripts.length > 0 && (
                        <div className="refit-diff-group">
                          <h3 className="refit-group-heading">
                            {getUiText("retrofit.previewScripts", lang, {
                              count: preview.scripts.length,
                            })}
                          </h3>
                          <ul className="refit-file-list">
                            {preview.scripts.map((line) => (
                              <li
                                key={line}
                                className="refit-file-item mono-inline"
                              >
                                {line}
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {preview.installs.length > 0 && (
                        <div className="refit-diff-group">
                          <h3 className="refit-group-heading">
                            {getUiText("retrofit.previewInstalls", lang)}
                          </h3>
                          <ul className="refit-file-list">
                            {preview.installs.map((inst, idx) => (
                              <li
                                key={`${inst.tool}-${idx}`}
                                className="refit-file-item mono-inline"
                              >
                                {inst.tool === "uv"
                                  ? getUiText("retrofit.installUv", lang, {
                                      packages: inst.packages.join(", "),
                                    })
                                  : inst.tool === "cargo"
                                    ? inst.packages.length > 0
                                      ? getUiText("retrofit.installCargo", lang, {
                                          packages: inst.packages.join(", "),
                                        })
                                      : getUiText(
                                          "retrofit.installCargoFetch",
                                          lang
                                        )
                                    : inst.tool === "go"
                                      ? inst.packages.length > 0
                                        ? getUiText("retrofit.installGo", lang, {
                                            packages: inst.packages.join(", "),
                                          })
                                        : getUiText(
                                            "retrofit.installGoDownload",
                                            lang
                                          )
                                      : inst.tool === "gradle"
                                        ? getUiText(
                                            "retrofit.installGradle",
                                            lang,
                                            {
                                              packages:
                                                inst.packages.join(", "),
                                            }
                                          )
                                        : inst.packages &&
                                            inst.packages.length > 0
                                          ? getUiText(
                                              "retrofit.installNpmPackages",
                                              lang,
                                              {
                                                folder:
                                                  inst.folder ||
                                                  getUiText("retrofit.thisProject", lang),
                                                packages:
                                                  inst.packages.join(", "),
                                              }
                                            )
                                          : getUiText(
                                              "retrofit.installNpm",
                                              lang,
                                              {
                                                folder:
                                                  inst.folder ||
                                                  getUiText("retrofit.thisProject", lang),
                                              }
                                            )}
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {hasChoiceFiles(preview.shared) && (
                        <div className="refit-diff-group retrofit-shared-block">
                          <h3 className="refit-group-heading">
                            {getUiText("retrofit.sharedChangesTitle", lang)}
                          </h3>
                          {renderChoiceFilesGroups(preview.shared, lang)}
                        </div>
                      )}

                      {(() => {
                        const rollbackFolders = getRetrofitRollbackFolders(
                          project.ecosystems,
                          selectedEcosystems
                        );
                        if (rollbackFolders.length === 0) return null;
                        return (
                          <p className="refit-muted-note">
                            {rollbackFolders.length === 1
                              ? getUiText("retrofit.rollbackNoteSingle", lang, {
                                  folder: rollbackFolders[0],
                                })
                              : getUiText("retrofit.rollbackNote", lang)}
                          </p>
                        );
                      })()}

                      <label className="retrofit-run-checks-label">
                        <input
                          type="checkbox"
                          disabled={running}
                          checked={runChecks}
                          onChange={(e) => setRunChecks(e.target.checked)}
                        />
                        <span>
                          {getUiText("retrofit.runChecksLabel", lang)}
                        </span>
                      </label>
                    </div>
                  )}
                </>
              ) : null}
            </>
          )}
        </div>

        <div className="modal-footer">
          {result ? (
            <button type="button" className="btn-primary" onClick={onClose}>
              {getUiText("refit.closeBtn", lang)}
            </button>
          ) : (
            <>
              <button
                type="button"
                className="btn-secondary"
                disabled={running}
                onClick={onClose}
              >
                {getUiText("refit.cancelBtn", lang)}
              </button>
              <button
                type="button"
                className="btn-primary"
                disabled={!canConfirm}
                onClick={() =>
                  void onConfirm(project, changesPayload, runChecks)
                }
              >
                <span>
                  {getUiText(
                    running ? "refit.runningBtn" : "refit.confirmBtn",
                    lang
                  )}
                </span>
                {!running && (
                  <span className="btn-shortcut-hint" aria-hidden="true">
                    {shortcutLabel}
                  </span>
                )}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

interface UpdateFromTemplateModalProps {
  lang: Language;
  project: ProjectEntry;
  running: boolean;
  result: UpdateFromTemplateResponse | null;
  runError: string | null;
  fileChangedError: boolean;
  onFetchPreview: (
    project: ProjectEntry
  ) => Promise<ProjectUpdatePreviewResponse>;
  onConfirm: (project: ProjectEntry, files: string[]) => Promise<void>;
  onReloadDiff: () => void;
  onClose: () => void;
}

export function UpdateFromTemplateModal({
  lang,
  project,
  running,
  result,
  runError,
  fileChangedError,
  onFetchPreview,
  onConfirm,
  onReloadDiff,
  onClose,
}: UpdateFromTemplateModalProps) {
  const [preview, setPreview] = useState<ProjectUpdatePreviewResponse | null>(
    null
  );
  const [previewLoading, setPreviewLoading] = useState<boolean>(true);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [checkedPaths, setCheckedPaths] = useState<string[]>([]);
  const previewReqRef = useRef<number>(0);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape" && !running) {
        onClose();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose, running]);

  useEffect(() => {
    const reqId = previewReqRef.current + 1;
    previewReqRef.current = reqId;
    setPreviewLoading(true);
    setPreviewError(null);
    onFetchPreview(project)
      .then((res) => {
        if (previewReqRef.current !== reqId) return;
        setPreview(res);
        setCheckedPaths(res.update.map((item) => item.path));
        setPreviewLoading(false);
      })
      .catch((err) => {
        if (previewReqRef.current !== reqId) return;
        setPreviewError(err instanceof Error ? err.message : String(err));
        setPreviewLoading(false);
      });
  }, [project, onFetchPreview]);

  function toggleFile(filePath: string) {
    setCheckedPaths((prev) =>
      prev.includes(filePath)
        ? prev.filter((p) => p !== filePath)
        : [...prev, filePath]
    );
  }

  const selectedFiles = buildSelectedUpdateFiles(preview, checkedPaths);
  const canConfirm = canConfirmTemplateUpdate({
    preview,
    selectedPaths: selectedFiles,
    running: running || previewLoading,
  });

  const blockedReasonKey = preview?.blocked
    ? getRefitReasonKey(preview.blocked)
    : null;
  const anyCheckFailed =
    result?.checks.some((c) => !c.ok && !c.skipped) ?? false;
  const showPreviewNeedsInstall = selectionNeedsInstall(preview, checkedPaths);
  const showResultNeedsInstall = shouldShowNeedsInstallHint(result);
  const displayMode = getAddModalDisplayMode({
    running,
    hasResult: result !== null,
  });

  return (
    <div
      className={`modal-backdrop ${displayMode === "hidden" ? "is-hidden-while-running" : ""}`}
      role="dialog"
      aria-modal={displayMode === "hidden" ? undefined : "true"}
      aria-hidden={displayMode === "hidden" ? "true" : undefined}
      aria-labelledby="update-modal-title"
    >
      <div className="modal-card refit-modal-card">
        <div className="modal-header">
          <h2 id="update-modal-title" className="modal-title">
            {getUiText("update.title", lang, { name: project.name })}
          </h2>
          <button
            type="button"
            className="link-btn refit-modal-close"
            aria-label={getUiText("refit.closeBtn", lang)}
            disabled={running}
            onClick={onClose}
          >
            ×
          </button>
        </div>

        <div className="modal-body refit-modal-body">
          {result ? (
            <div className="refit-result-block">
              <div className="refit-clean-banner" role="status">
                {getUiText("update.resultTitle", lang)}
              </div>

              <div className="refit-meta-strip">
                {result.branch && (
                  <span>
                    {getUiText("refit.resultBranch", lang, {
                      branch: result.branch,
                      prev: result.previous_branch ?? "–",
                    })}
                  </span>
                )}
              </div>

              {showResultNeedsInstall && (
                <div className="update-needs-install-banner" role="note">
                  {getUiText("update.needsInstallResult", lang)}
                </div>
              )}

              {!result.revision_updated && (
                <p className="refit-muted-note">
                  {getUiText("update.revisionNotUpdated", lang)}
                </p>
              )}

              {result.replaced.length > 0 && (
                <div className="refit-diff-group">
                  <h3 className="refit-group-heading">
                    {getUiText("update.resultReplaced", lang, {
                      count: result.replaced.length,
                    })}
                  </h3>
                  <ul className="refit-file-list">
                    {result.replaced.map((path) => (
                      <li key={path} className="refit-file-item mono-inline">
                        {path}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {result.created.length > 0 && (
                <div className="refit-diff-group">
                  <h3 className="refit-group-heading">
                    {getUiText("update.resultCreated", lang, {
                      count: result.created.length,
                    })}
                  </h3>
                  <ul className="refit-file-list">
                    {result.created.map((path) => (
                      <li key={path} className="refit-file-item mono-inline">
                        {path}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {result.skipped.length > 0 && (
                <details className="update-skip-details">
                  <summary className="refit-group-heading">
                    {getUiText("update.skipTitle", lang, {
                      count: result.skipped.length,
                    })}
                  </summary>
                  <ul className="refit-file-list">
                    {result.skipped.map((item) => {
                      const reasonKey = getUpdateSkipReasonKey(item.reason);
                      const reasonText = reasonKey
                        ? getUiText(reasonKey as UiKey, lang)
                        : item.reason;
                      return (
                        <li key={item.path} className="refit-file-item">
                          <span className="mono-inline">{item.path}</span> —{" "}
                          {reasonText}
                        </li>
                      );
                    })}
                  </ul>
                </details>
              )}

              {result.checks.length > 0 && (
                <div className="refit-diff-group">
                  <h3 className="refit-group-heading">
                    {getUiText("refit.resultChecks", lang)}
                  </h3>
                  <ul className="refit-check-list">
                    {result.checks.map((check) => {
                      const isSkipped = Boolean(check.skipped);
                      const statusClass = isSkipped
                        ? "is-skipped"
                        : check.ok
                          ? "is-ok"
                          : "is-failed-red";
                      return (
                        <li
                          key={check.name}
                          className={`refit-check-item ${statusClass}`}
                        >
                          <span className="mono-inline">{check.name}</span>:{" "}
                          <span>
                            {isSkipped
                              ? check.skipped === "needs_install"
                                ? getUiText(
                                    "update.checkSkippedNeedsInstall",
                                    lang
                                  )
                                : check.skipped
                              : check.ok
                                ? getUiText("refit.checkOk", lang)
                                : getUiText("refit.checkFailed", lang)}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                  {anyCheckFailed && (
                    <p className="refit-warning-note" role="alert">
                      {getUiText("update.checkFailedStays", lang)}
                    </p>
                  )}
                </div>
              )}

              <p className="refit-muted-note">
                {getUiText("refit.commitReminder", lang)}
              </p>
            </div>
          ) : (
            <>
              <p className="refit-safety-note">
                {getUiText("update.safetyNote", lang)}
              </p>

              {runError && (
                <div className="blocking-banner" role="alert">
                  <div>{runError}</div>
                  {fileChangedError && (
                    <button
                      type="button"
                      className="btn-secondary"
                      style={{ marginTop: "8px" }}
                      onClick={onReloadDiff}
                    >
                      {getUiText("update.reloadDiffBtn", lang)}
                    </button>
                  )}
                </div>
              )}

              {previewError && (
                <div className="blocking-banner" role="alert">
                  {previewError}
                </div>
              )}

              {previewLoading && !preview ? (
                <p className="refit-muted-note">
                  {getUiText("update.loading", lang)}
                </p>
              ) : preview ? (
                <>
                  {preview.blocked && (
                    <div className="blocking-banner" role="alert">
                      {blockedReasonKey
                        ? getUiText(blockedReasonKey as UiKey, lang)
                        : preview.blocked}
                    </div>
                  )}

                  {showPreviewNeedsInstall && (
                    <div className="update-needs-install-banner" role="note">
                      {getUiText("update.needsInstallPreview", lang)}
                    </div>
                  )}

                  <div className="refit-meta-strip">
                    <span>
                      {preview.branch
                        ? getUiText("refit.branchPreview", lang, {
                            branch: preview.branch,
                          })
                        : getUiText("refit.branchNone", lang)}
                    </span>
                    {preview.checks.length > 0 && (
                      <span>
                        {getUiText("refit.checksPreview", lang, {
                          checks: preview.checks.join(", "),
                        })}
                      </span>
                    )}
                  </div>

                  {preview.update.length > 0 && (
                    <div className="refit-diff-group">
                      <h3 className="refit-group-heading">
                        {getUiText("update.filesTitle", lang, {
                          count: preview.update.length,
                        })}
                      </h3>
                      <div className="update-file-list">
                        {preview.update.map((item) => {
                          const checked = checkedPaths.includes(item.path);
                          const actionKey =
                            item.action === "create"
                              ? "update.action.create"
                              : "update.action.replace";
                          return (
                            <label
                              key={item.path}
                              className="update-file-row"
                            >
                              <input
                                type="checkbox"
                                disabled={running}
                                checked={checked}
                                onChange={() => toggleFile(item.path)}
                              />
                              <span className="mono-inline">{item.path}</span>
                              <span className="update-action-tag">
                                {getUiText(actionKey, lang)}
                              </span>
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {preview.skip.length > 0 && (
                    <details className="update-skip-details">
                      <summary className="refit-group-heading">
                        {getUiText("update.skipTitle", lang, {
                          count: preview.skip.length,
                        })}
                      </summary>
                      <ul className="refit-file-list">
                        {preview.skip.map((item) => {
                          const reasonKey = getUpdateSkipReasonKey(item.reason);
                          const reasonText = reasonKey
                            ? getUiText(reasonKey as UiKey, lang)
                            : item.reason;
                          return (
                            <li key={item.path} className="refit-file-item">
                              <span className="mono-inline">{item.path}</span> —{" "}
                              {reasonText}
                            </li>
                          );
                        })}
                      </ul>
                    </details>
                  )}

                  {preview.by_hand.length > 0 && (
                    <div className="refit-not-compared-box">
                      <h3 className="refit-group-heading">
                        {getUiText("update.byHandTitle", lang, {
                          count: preview.by_hand.length,
                        })}
                      </h3>
                      <p className="refit-muted-note">
                        {getUiText("update.byHandNote", lang)}
                      </p>
                      <ul className="refit-file-list">
                        {preview.by_hand.map((path) => (
                          <li
                            key={path}
                            className="refit-file-item mono-inline"
                          >
                            {path}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </>
              ) : null}
            </>
          )}
        </div>

        <div className="modal-footer">
          {result ? (
            <>
              <button
                type="button"
                className="btn-secondary"
                onClick={onReloadDiff}
              >
                {getUiText("update.backToDiffBtn", lang)}
              </button>
              <button type="button" className="btn-primary" onClick={onClose}>
                {getUiText("refit.closeBtn", lang)}
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                className="btn-secondary"
                disabled={running}
                onClick={onClose}
              >
                {getUiText("refit.cancelBtn", lang)}
              </button>
              <button
                type="button"
                className="btn-primary"
                disabled={!canConfirm}
                onClick={() => void onConfirm(project, selectedFiles)}
              >
                {getUiText(
                  running ? "update.runningBtn" : "update.confirmBtn",
                  lang
                )}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
