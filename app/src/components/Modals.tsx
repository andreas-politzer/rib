import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { registerDialogEscape } from "../engine/dialogEscape";
import { BACKEND_ECOSYSTEMS, hasBackendEcosystem } from "../engine/ecosystems";
import { resolveCatalogPackageName } from "../engine/packageSpec";
import {
  buildSavedSettingsPayload,
  classifyManualUpdateResult,
  computeUpdateProgressPercent,
  getAppUpdateErrorKey,
  getSettingsSaveButtonVariant,
  getSettingsUpdateBannerTextKey,
  shouldShowSelfUpdateButton,
  shouldShowUpdateNotice,
  type AppUpdateFlowState,
  type ManualUpdateOutcome,
} from "../engine/updateLogic";
import { resolveLocalized, tError } from "../i18n/translate";
import { getUiText, type UiKey } from "../i18n/uiStrings";
import type {
  AddOn,
  AppChoice,
  AppSettings,
  BackendInfo,
  CatalogPackage,
  CheckUpdateResponse,
  Draft,
  EditorChoice,
  FrontendAddon,
  FrontendFramework,
  Language,
  Platform,
  Preset,
} from "../types/contract";

interface SettingsModalProps {
  lang: Language;
  settings: AppSettings;
  platform: Platform;
  appLabels: Record<AppChoice, string>;
  canPickFolder: boolean;
  onPickFolder: (currentPath: string) => Promise<string | null>;
  updateInfo?: CheckUpdateResponse | null;
  dismissingUpdate?: boolean;
  appUpdateSupported?: boolean;
  appUpdateState?: AppUpdateFlowState;
  selfUpdateLocked?: boolean;
  onDownloadAppUpdate?: () => void;
  onApplyAppUpdate?: () => void;
  onCheckUpdateNow?: () => Promise<CheckUpdateResponse>;
  onOpenUpdateUrl?: (url: string) => void;
  onDismissUpdate?: () => void;
  onSave: (next: AppSettings) => void;
  onClose: () => void;
}

const MACOS_TERMINALS: Array<{ value: string; label: string }> = [
  { value: "warp", label: "Warp" },
  { value: "iterm2", label: "iTerm2" },
  { value: "apple-terminal", label: "Terminal (macOS)" },
];

const LINUX_TERMINALS: Array<{ value: string; label: string }> = [
  { value: "warp-terminal", label: "Warp" },
  { value: "gnome-terminal", label: "GNOME Terminal" },
  { value: "konsole", label: "Konsole" },
  { value: "xfce4-terminal", label: "Xfce Terminal" },
  { value: "kitty", label: "Kitty" },
  { value: "alacritty", label: "Alacritty" },
];

const VALID_EDITORS: EditorChoice[] = ["auto", "codium", "code", "cursor"];

export function SettingsModal({
  lang,
  settings,
  platform,
  appLabels,
  canPickFolder,
  onPickFolder,
  updateInfo = null,
  dismissingUpdate = false,
  appUpdateSupported = false,
  appUpdateState = { status: "idle" },
  selfUpdateLocked = false,
  onDownloadAppUpdate,
  onApplyAppUpdate,
  onCheckUpdateNow,
  onOpenUpdateUrl,
  onDismissUpdate,
  onSave,
  onClose,
}: SettingsModalProps) {
  const [projectRoot, setProjectRoot] = useState(settings.project_root);
  const [editor, setEditor] = useState<EditorChoice>(
    VALID_EDITORS.includes(settings.editor) ? settings.editor : "auto"
  );
  const [terminal, setTerminal] = useState<string>(settings.terminal || "auto");
  const [defaultApps, setDefaultApps] = useState<AppChoice[]>(
    settings.default_apps.filter((a) => a !== "docker")
  );
  const [checkUpdates, setCheckUpdates] = useState<boolean>(
    settings.check_updates ?? true
  );
  const [chatReadsProjects, setChatReadsProjects] = useState<boolean>(
    Boolean(settings.chat_reads_projects)
  );
  const [checkingUpdate, setCheckingUpdate] = useState<boolean>(false);
  const [manualUpdateOutcome, setManualUpdateOutcome] =
    useState<ManualUpdateOutcome | null>(null);

  const settingsBusy =
    checkingUpdate ||
    appUpdateState.status === "downloading" ||
    appUpdateState.status === "applying";

  const showUpdateBanner = shouldShowUpdateNotice(updateInfo);
  const showSelfUpdate = shouldShowSelfUpdateButton(appUpdateSupported);
  const saveButtonVariant = getSettingsSaveButtonVariant(
    showUpdateBanner,
    showSelfUpdate,
    appUpdateState
  );

  const modalBodyRef = useRef<HTMLDivElement | null>(null);
  const updateBannerRef = useRef<HTMLDivElement | null>(null);
  const restartBtnRef = useRef<HTMLButtonElement | null>(null);
  const prevUpdateStatusRef = useRef<AppUpdateFlowState["status"] | null>(null);

  useEffect(() => {
    const prevStatus = prevUpdateStatusRef.current;
    prevUpdateStatusRef.current = appUpdateState.status;
    if (
      appUpdateState.status === "ready" &&
      prevStatus !== "ready" &&
      showUpdateBanner &&
      showSelfUpdate
    ) {
      if (modalBodyRef.current) {
        modalBodyRef.current.scrollTop = 0;
      }
      updateBannerRef.current?.scrollIntoView?.({ block: "nearest" });
      restartBtnRef.current?.focus();
    }
  }, [appUpdateState.status, showUpdateBanner, showSelfUpdate]);

  useEffect(
    () => registerDialogEscape(() => !settingsBusy, onClose),
    [settingsBusy, onClose]
  );

  const visibleApps: AppChoice[] = ["warp", "editor", "finder"];

  const terminalOptions =
    platform === "macos"
      ? MACOS_TERMINALS
      : platform === "linux"
        ? LINUX_TERMINALS
        : [];

  function toggleApp(app: AppChoice) {
    setDefaultApps((prev) =>
      prev.includes(app) ? prev.filter((a) => a !== app) : [...prev, app]
    );
  }

  return createPortal(
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card"
        role="dialog"
        aria-modal="true"
        aria-label={getUiText("modal.settingsTitle", lang)}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <h3>{getUiText("modal.settingsTitle", lang)}</h3>
          <button type="button" className="btn-ghost btn-sm" onClick={onClose}>
            ×
          </button>
        </div>

        <div className="modal-body" ref={modalBodyRef}>
          {showUpdateBanner && (() => {
            const isDownloading = appUpdateState.status === "downloading";
            const isReady = appUpdateState.status === "ready";
            const isApplying = appUpdateState.status === "applying";
            const isMockRestarted = appUpdateState.status === "mock_restarted";
            const bannerTextKey = getSettingsUpdateBannerTextKey(appUpdateState);
            const progressPct =
              appUpdateState.status === "downloading"
                ? computeUpdateProgressPercent(appUpdateState.progress)
                : null;
            return (
              <div
                className="settings-update-banner"
                role="status"
                ref={updateBannerRef}
              >
                <div className="settings-update-banner-text">
                  {getUiText(bannerTextKey, lang, {
                    latest: updateInfo.latest,
                  })}
                </div>

                {isDownloading && (
                  <div className="settings-update-progress">
                    <span>
                      {progressPct !== null
                        ? getUiText("update.downloadingProgress", lang, {
                            percent: progressPct,
                          })
                        : getUiText("update.downloadingIndeterminate", lang)}
                    </span>
                    <progress
                      className="settings-update-progress-bar"
                      max={100}
                      value={progressPct ?? undefined}
                    />
                  </div>
                )}

                {appUpdateState.status === "error" && (
                  <p className="settings-update-error" role="alert">
                    {getUiText(
                      getAppUpdateErrorKey(appUpdateState.code, platform),
                      lang
                    )}
                  </p>
                )}

                {isMockRestarted && (
                  <p className="settings-update-note">
                    {getUiText("update.mockRestartedNote", lang, {
                      version: appUpdateState.version,
                    })}
                  </p>
                )}

                <div className="settings-update-banner-actions">
                  {showSelfUpdate && (isReady || isApplying) && onApplyAppUpdate && (
                    <button
                      ref={restartBtnRef}
                      type="button"
                      className="btn-primary"
                      disabled={selfUpdateLocked || isApplying}
                      onClick={onApplyAppUpdate}
                    >
                      {getUiText(
                        isApplying ? "update.applyingBtn" : "update.restartBtn",
                        lang
                      )}
                    </button>
                  )}

                  {showSelfUpdate &&
                    !isReady &&
                    !isApplying &&
                    !isMockRestarted &&
                    onDownloadAppUpdate && (
                      <button
                        type="button"
                        className="btn-primary btn-sm"
                        disabled={selfUpdateLocked || isDownloading}
                        onClick={onDownloadAppUpdate}
                      >
                        {getUiText(
                          isDownloading
                            ? "update.downloadingBtn"
                            : "update.updateNowBtn",
                          lang
                        )}
                      </button>
                    )}

                  {onOpenUpdateUrl && (
                    <button
                      type="button"
                      className={
                        showSelfUpdate
                          ? "btn-secondary btn-sm"
                          : "btn-primary btn-sm"
                      }
                      onClick={() => onOpenUpdateUrl(updateInfo.url)}
                    >
                      {getUiText("update.openDownloadBtn", lang)}
                    </button>
                  )}

                  {onDismissUpdate && (
                    <button
                      type="button"
                      className="btn-ghost btn-sm"
                      disabled={dismissingUpdate || isDownloading || isApplying}
                      onClick={onDismissUpdate}
                    >
                      {getUiText("update.skipVersionBtn", lang)}
                    </button>
                  )}
                </div>

                {showSelfUpdate && selfUpdateLocked && !isMockRestarted && (
                  <p className="settings-update-note">
                    {getUiText("update.lockedWhileRunning", lang)}
                  </p>
                )}

                {showSelfUpdate && (isReady || isApplying) && (
                  <p className="settings-update-note">
                    {getUiText("update.restartInputsLostNote", lang)}
                    {platform === "windows"
                      ? ` ${getUiText("update.restartWindowsNote", lang)}`
                      : ""}
                  </p>
                )}
              </div>
            );
          })()}

          <div className="field">
            <span className="field-label">
              {getUiText("modal.projectRoot", lang)}
            </span>
            <div className="folder-input-row">
              <input
                type="text"
                className="input mono-inline"
                autoCapitalize="off"
                autoCorrect="off"
                spellCheck={false}
                value={projectRoot}
                onChange={(e) => setProjectRoot(e.target.value)}
              />
              <button
                type="button"
                className="btn-secondary choose-folder-btn"
                disabled={!canPickFolder}
                title={
                  canPickFolder
                    ? getUiText("sec1.chooseFolder", lang)
                    : getUiText("sec1.chooseAppOnly", lang)
                }
                onClick={async () => {
                  const chosen = await onPickFolder(projectRoot);
                  if (chosen) setProjectRoot(chosen);
                }}
              >
                {getUiText("sec1.chooseFolder", lang)}
              </button>
            </div>
          </div>

          <label className="field">
            <span className="field-label">
              {getUiText("modal.editor", lang)}
            </span>
            <select
              className="input"
              value={editor}
              onChange={(e) => {
                const val = e.target.value as EditorChoice;
                setEditor(VALID_EDITORS.includes(val) ? val : "auto");
              }}
            >
              <option value="auto">{getUiText("modal.autoOption", lang)}</option>
              <option value="codium">VSCodium (codium)</option>
              <option value="code">VS Code (code)</option>
              <option value="cursor">Cursor (cursor)</option>
            </select>
          </label>

          <label className="field">
            <span className="field-label">
              {getUiText("modal.terminal", lang)}
            </span>
            <select
              className="input"
              value={terminal}
              onChange={(e) => setTerminal(e.target.value)}
            >
              <option value="auto">{getUiText("modal.autoOption", lang)}</option>
              {terminalOptions.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
            <span className="field-hint">
              {getUiText("modal.autoHint", lang)}
            </span>
          </label>

          <div className="field">
            <span className="field-label">
              {getUiText("modal.defaultApps", lang)}
            </span>
            <p className="settings-default-apps-hint">
              {getUiText("modal.defaultAppsHint", lang)}
            </p>
            <div className="pill-row">
              {visibleApps.map((app) => {
                const active = defaultApps.includes(app);
                const neutralLabel = getUiText(
                  `sec5.app.${app}` as UiKey,
                  lang
                );
                const detected = appLabels[app]?.trim() || "";
                const showDetected =
                  Boolean(detected) &&
                  detected.toLowerCase() !== neutralLabel.toLowerCase();
                return (
                  <button
                    key={app}
                    type="button"
                    className={`pill-toggle ${active ? "is-active" : ""}`}
                    onClick={() => toggleApp(app)}
                  >
                    <span>{neutralLabel}</span>
                    {showDetected && (
                      <span className="app-detected-meta">({detected})</span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="field settings-update-field">
            <div className="settings-update-row">
              <label className="settings-checkbox-label">
                <input
                  type="checkbox"
                  checked={checkUpdates}
                  onChange={(e) => setCheckUpdates(e.target.checked)}
                />
                <span>{getUiText("settings.checkUpdatesLabel", lang)}</span>
              </label>
              {onCheckUpdateNow && (
                <button
                  type="button"
                  className="btn-secondary btn-sm"
                  disabled={checkingUpdate}
                  onClick={async () => {
                    setCheckingUpdate(true);
                    setManualUpdateOutcome(null);
                    try {
                      const res = await onCheckUpdateNow();
                      setManualUpdateOutcome(classifyManualUpdateResult(res));
                    } catch {
                      setManualUpdateOutcome({ kind: "failed" });
                    } finally {
                      setCheckingUpdate(false);
                    }
                  }}
                >
                  {checkingUpdate
                    ? getUiText("settings.checkingUpdateBtn", lang)
                    : getUiText("settings.checkNowBtn", lang)}
                </button>
              )}
            </div>
            <span className="field-hint">
              {getUiText("settings.checkUpdatesHint", lang)}
            </span>
            {manualUpdateOutcome && (
              <div className="settings-update-result" role="status">
                {manualUpdateOutcome.kind === "up_to_date" ? (
                  <span>
                    {manualUpdateOutcome.current
                      ? getUiText("settings.updateUpToDate", lang, {
                          version: manualUpdateOutcome.current,
                        })
                      : getUiText("settings.updateUpToDateNoVersion", lang)}
                  </span>
                ) : manualUpdateOutcome.kind === "newer" ? (
                  <>
                    <span>
                      {getUiText("update.noticeText", lang, {
                        latest: manualUpdateOutcome.latest,
                      })}
                    </span>
                    {onOpenUpdateUrl && (
                      <button
                        type="button"
                        className="link-btn"
                        onClick={() =>
                          onOpenUpdateUrl(manualUpdateOutcome.url)
                        }
                      >
                        {getUiText("update.openDownloadBtn", lang)}
                      </button>
                    )}
                  </>
                ) : (
                  <span>{getUiText("settings.updateCheckFailed", lang)}</span>
                )}
              </div>
            )}
          </div>

          <div className="field settings-update-field">
            <div className="settings-update-row">
              <label className="settings-checkbox-label">
                <input
                  type="checkbox"
                  checked={chatReadsProjects}
                  onChange={(e) => setChatReadsProjects(e.target.checked)}
                />
                <span>
                  {getUiText("settings.chatReadsProjectsLabel", lang)}
                </span>
              </label>
            </div>
            <span className="field-hint">
              {getUiText("settings.chatReadsProjectsHint", lang)}
            </span>
          </div>
        </div>

        <div className="modal-footer">
          <button type="button" className="btn-secondary" onClick={onClose}>
            {getUiText("modal.cancel", lang)}
          </button>
          <button
            type="button"
            className={
              saveButtonVariant === "secondary"
                ? "btn-secondary"
                : "btn-primary"
            }
            onClick={() => {
              onSave(
                buildSavedSettingsPayload(settings, {
                  project_root: projectRoot,
                  editor,
                  terminal,
                  default_apps: defaultApps,
                  check_updates: checkUpdates,
                  chat_reads_projects: chatReadsProjects,
                })
              );
              onClose();
            }}
          >
            {getUiText("modal.save", lang)}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}

interface RecipesModalProps {
  lang: Language;
  recipes: Preset[];
  activePresetId?: string | null;
  locked?: boolean;
  onLoad: (recipe: Preset) => void;
  onRename: (id: string, name: string, description: string) => void;
  onDelete: (id: string) => void;
  onClose: () => void;
}

export function RecipesModal({
  lang,
  recipes,
  activePresetId = null,
  locked = false,
  onLoad,
  onRename,
  onDelete,
  onClose,
}: RecipesModalProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [editDesc, setEditDesc] = useState("");
  const hasOwnPresets = recipes.some((r) => !r.built_in);

  function startEdit(recipe: Preset) {
    setEditingId(recipe.id);
    setEditName(resolveLocalized(recipe.name, lang));
    setEditDesc(resolveLocalized(recipe.description, lang));
  }

  useEffect(
    () =>
      registerDialogEscape(
        () => true,
        () => {
          if (editingId !== null) {
            setEditingId(null);
            return;
          }
          if (confirmDeleteId !== null) {
            setConfirmDeleteId(null);
            return;
          }
          onClose();
        }
      ),
    [editingId, confirmDeleteId, onClose]
  );

  return createPortal(
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card modal-wide"
        role="dialog"
        aria-modal="true"
        aria-label={getUiText("modal.recipesTitle", lang)}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <h3>{getUiText("modal.recipesTitle", lang)}</h3>
          <button type="button" className="btn-ghost btn-sm" onClick={onClose}>
            ×
          </button>
        </div>

        <div className="modal-body recipe-list">
          <p className="recipes-modal-hint">
            {getUiText("modal.recipesHint", lang)}
          </p>
          {locked && (
            <p className="recipes-locked-hint" role="note">
              {getUiText("modal.recipesLockedHint", lang)}
            </p>
          )}
          {recipes.length === 0 ? (
            <p className="recipes-empty-own-hint">
              {getUiText("modal.recipesNoneMatching", lang)}
            </p>
          ) : (
            recipes.map((recipe) => {
              const name = resolveLocalized(recipe.name, lang);
              const desc = resolveLocalized(recipe.description, lang);
              const isEditing = editingId === recipe.id;

              return (
                <div key={recipe.id} className="recipe-row">
                  {isEditing ? (
                    <div className="recipe-edit-form">
                      <input
                        type="text"
                        className="input"
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                      />
                      <input
                        type="text"
                        className="input"
                        value={editDesc}
                        onChange={(e) => setEditDesc(e.target.value)}
                      />
                      <div className="recipe-actions">
                        <button
                          type="button"
                          className="btn-primary btn-sm"
                          onClick={() => {
                            onRename(recipe.id, editName.trim() || name, editDesc.trim());
                            setEditingId(null);
                          }}
                        >
                          {getUiText("modal.save", lang)}
                        </button>
                        <button
                          type="button"
                          className="btn-secondary btn-sm"
                          onClick={() => setEditingId(null)}
                        >
                          {getUiText("modal.cancel", lang)}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="recipe-info">
                        <div className="recipe-title-line">
                          <strong>{name}</strong>
                          {activePresetId && recipe.id === activePresetId && (
                            <span className="loaded-badge">
                              {getUiText("modal.recipeActive", lang)}
                            </span>
                          )}
                          <span className="badge-subtle">
                            {recipe.built_in
                              ? getUiText("modal.recipeBuiltIn", lang)
                              : getUiText("modal.recipeCustom", lang)}
                          </span>
                          <span className="mono-inline muted-text">
                            {recipe.revision}
                          </span>
                        </div>
                        <div className="recipe-desc">{desc}</div>
                      </div>
                      <div className="recipe-actions">
                        <button
                          type="button"
                          className="btn-primary btn-sm"
                          disabled={locked}
                          title={
                            locked
                              ? getUiText("modal.recipesLockedHint", lang)
                              : undefined
                          }
                          onClick={() => {
                            if (locked) return;
                            onLoad(recipe);
                            onClose();
                          }}
                        >
                          {getUiText("modal.recipeUse", lang)}
                        </button>
                        {!recipe.built_in && (
                          <>
                            <button
                              type="button"
                              className="btn-secondary btn-sm"
                              onClick={() => startEdit(recipe)}
                            >
                              {getUiText("modal.recipeRename", lang)}
                            </button>
                            {confirmDeleteId === recipe.id ? (
                              <>
                                <span className="muted-text">
                                  {getUiText("modal.recipeDeleteSure", lang)}
                                </span>
                                <button
                                  type="button"
                                  className="btn-ghost btn-sm danger-text"
                                  onClick={() => {
                                    setConfirmDeleteId(null);
                                    onDelete(recipe.id);
                                  }}
                                >
                                  {getUiText("modal.recipeDeleteYes", lang)}
                                </button>
                                <button
                                  type="button"
                                  className="btn-secondary btn-sm"
                                  onClick={() => setConfirmDeleteId(null)}
                                >
                                  {getUiText("modal.cancel", lang)}
                                </button>
                              </>
                            ) : (
                              <button
                                type="button"
                                className="btn-ghost btn-sm danger-text"
                                onClick={() => setConfirmDeleteId(recipe.id)}
                              >
                                {getUiText("modal.recipeDelete", lang)}
                              </button>
                            )}
                          </>
                        )}
                      </div>
                    </>
                  )}
                </div>
              );
            })
          )}
          {!hasOwnPresets && (
            <p className="recipes-empty-own-hint">
              {getUiText("modal.recipesNoCustomHint", lang)}
            </p>
          )}
        </div>

        <div className="modal-footer">
          <button type="button" className="btn-secondary" onClick={onClose}>
            {getUiText("modal.close", lang)}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}

interface SaveRecipeModalProps {
  lang: Language;
  draft?: Draft | null;
  projectName?: string | null;
  availableBackends?: BackendInfo[];
  availableAddons?: AddOn[];
  availableFrontendAddons?: FrontendAddon[];
  frontendFrameworks?: FrontendFramework[];
  catalog?: CatalogPackage[];
  onSave: (
    name: string,
    description: string
  ) =>
    | Promise<
        { ok: true } | { ok: false; code: string; fallbackMessage: string }
      >
    | { ok: true }
    | { ok: false; code: string; fallbackMessage: string };
  onClose: () => void;
}

export function SaveRecipeModal({
  lang,
  draft = null,
  projectName = null,
  availableBackends = [],
  availableAddons = [],
  availableFrontendAddons = [],
  frontendFrameworks = [],
  catalog = [],
  onSave,
  onClose,
}: SaveRecipeModalProps) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(
    () => registerDialogEscape(() => !saving, onClose),
    [saving, onClose]
  );

  const hasPy = draft ? draft.ecosystems.includes("python") : false;
  const hasAnyBackend = draft ? hasBackendEcosystem(draft) : false;
  const hasFe = draft ? draft.ecosystems.includes("frontend") : false;
  const hasDesktop = draft ? draft.ecosystems.includes("desktop") : false;
  const activeAddons =
    draft && Array.isArray(draft.template_options.addons)
      ? draft.template_options.addons
      : [];
  const addonLabels = activeAddons.map((id) => {
    const found = availableAddons.find((a) => a.id === id);
    return found ? resolveLocalized(found.label, lang) : id;
  });
  const activeFeAddons =
    draft && Array.isArray(draft.template_options.frontend_addons)
      ? draft.template_options.frontend_addons
      : [];
  const feAddonLabels = activeFeAddons.map((id) => {
    const found = availableFrontendAddons.find((a) => a.id === id);
    return found ? resolveLocalized(found.label, lang) : id;
  });
  const fwObj = draft
    ? frontendFrameworks.find(
        (fw) => fw.id === draft.template_options.frontend_framework
      )
    : undefined;
  const fwLabel = fwObj
    ? resolveLocalized(fwObj.label, lang)
    : draft?.template_options.frontend_framework || "";

  const partLabels: string[] = [];
  if (draft) {
    for (const backend of BACKEND_ECOSYSTEMS) {
      if (!draft.ecosystems.includes(backend)) continue;
      const backendObj = availableBackends.find((b) => b.id === backend);
      partLabels.push(
        backendObj
          ? resolveLocalized(backendObj.label, lang)
          : backend === "python"
            ? getUiText("sec1.partPython", lang)
            : backend === "node"
              ? getUiText("sec1.partNode", lang)
              : backend.charAt(0).toUpperCase() + backend.slice(1)
      );
    }
  }
  if (hasFe) partLabels.push(`${getUiText("sec1.partFrontend", lang)} (${fwLabel})`);
  if (hasDesktop) partLabels.push(getUiText("projects.chipDesktop", lang));

  const enabledOptions: string[] = [];
  if (draft && hasPy && draft.template_options.python_version) {
    enabledOptions.push(`Python ${draft.template_options.python_version}`);
  }
  if (hasAnyBackend && addonLabels.length > 0) {
    enabledOptions.push(
      `${getUiText("sec1.addons", lang)}: ${addonLabels.join(", ")}`
    );
  }
  if (hasFe && feAddonLabels.length > 0) {
    enabledOptions.push(
      `${getUiText("sec1.frontendAddons", lang)}: ${feAddonLabels.join(", ")}`
    );
  }
  if (draft?.template_options.ci) enabledOptions.push("ci.yml");
  if (draft?.template_options.dockerfile) enabledOptions.push("Dockerfile");
  if (draft?.template_options.agents_md) enabledOptions.push("AGENTS.md");
  if (draft?.template_options.dependabot) {
    enabledOptions.push(getUiText("sec2.optDependabot", lang));
  }
  if (draft && hasAnyBackend && draft.template_options.postgres) {
    enabledOptions.push(getUiText("sec1.partPostgres", lang));
  }
  if (draft && hasAnyBackend && draft.template_options.sqlite) {
    enabledOptions.push(getUiText("sec1.partSqlite", lang));
  }
  if (draft?.template_options.precommit) {
    enabledOptions.push(getUiText("sec2.optPrecommit", lang));
  }

  async function handleSubmit() {
    if (!name.trim() || saving) return;
    setSaving(true);
    try {
      const res = await onSave(name.trim(), description.trim());
      if (res.ok) {
        setErrorMsg(null);
        onClose();
      } else {
        setErrorMsg(
          res.code === "recipe_same_settings"
            ? res.fallbackMessage
            : tError(res.code, lang, res.fallbackMessage)
        );
      }
    } finally {
      setSaving(false);
    }
  }

  return createPortal(
    <div
      className="modal-backdrop"
      onClick={() => {
        if (!saving) onClose();
      }}
    >
      <div
        className="modal-card"
        role="dialog"
        aria-modal="true"
        aria-label={
          projectName
            ? getUiText("modal.saveProjectRecipeTitle", lang, {
                name: projectName,
              })
            : getUiText("modal.saveRecipeTitle", lang)
        }
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <h3>
            {projectName
              ? getUiText("modal.saveProjectRecipeTitle", lang, {
                  name: projectName,
                })
              : getUiText("modal.saveRecipeTitle", lang)}
          </h3>
          <button
            type="button"
            className="btn-ghost btn-sm"
            disabled={saving}
            onClick={onClose}
          >
            ×
          </button>
        </div>

        <div className="modal-body">
          {errorMsg && (
            <div className="blocking-banner" role="alert">
              {errorMsg}
            </div>
          )}

          <label className="field">
            <span className="field-label">
              {getUiText("modal.recipeName", lang)}
            </span>
            <input
              type="text"
              className={`input ${errorMsg ? "is-input-error" : ""}`}
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (errorMsg) setErrorMsg(null);
              }}
              placeholder={getUiText("modal.recipeNamePlaceholder", lang)}
            />
          </label>
          <label className="field">
            <span className="field-label">
              {getUiText("modal.recipeDesc", lang)}
            </span>
            <input
              type="text"
              className="input"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={getUiText("modal.recipeDescPlaceholder", lang)}
            />
          </label>

          {draft ? (
            <div className="recipe-scope-box">
              <div className="recipe-scope-title">
                {getUiText("modal.recipeScopeTitle", lang)}
              </div>
              <div className="recipe-scope-line">
                <span className="muted-tag">
                  {getUiText("modal.recipeScopeParts", lang)}:
                </span>{" "}
                <span className="mono-inline">{partLabels.join(", ")}</span>
              </div>
              <div className="recipe-scope-line">
                <span className="muted-tag">
                  {getUiText("modal.recipeScopeOptions", lang)}:
                </span>{" "}
                <span className="mono-inline">
                  {enabledOptions.length > 0
                    ? enabledOptions.join(", ")
                    : getUiText("modal.recipeScopeNone", lang)}
                </span>
              </div>
              {hasAnyBackend && (
                <div className="recipe-scope-line">
                  <span className="muted-tag">
                    {getUiText("modal.recipeScopePackages", lang)}:
                  </span>{" "}
                  <span className="mono-inline">
                    {draft.catalog_packages.length > 0
                      ? draft.catalog_packages
                          .map((id) => resolveCatalogPackageName(id, catalog))
                          .join(", ")
                      : getUiText("modal.recipeScopeNone", lang)}
                  </span>
                </div>
              )}
              {hasFe && (draft.frontend_catalog_packages?.length ?? 0) > 0 && (
                <div className="recipe-scope-line">
                  <span className="muted-tag">
                    {getUiText("modal.recipeScopeFrontendPackages", lang)}:
                  </span>{" "}
                  <span className="mono-inline">
                    {(draft.frontend_catalog_packages ?? [])
                      .map((id) => resolveCatalogPackageName(id, catalog))
                      .join(", ")}
                  </span>
                </div>
              )}
              <div className="recipe-scope-line">
                <span className="muted-tag">
                  {getUiText("modal.recipeScopeFolders", lang)}:
                </span>{" "}
                <span className="mono-inline">
                  {draft.folders.length > 0
                    ? draft.folders.join(", ")
                    : getUiText("modal.recipeScopeNone", lang)}
                </span>
              </div>
              <div className="recipe-scope-note">
                {getUiText("modal.recipeScopeExcluded", lang)}
              </div>
            </div>
          ) : (
            <div className="recipe-scope-box">
              <div className="recipe-scope-note">
                {getUiText("modal.saveProjectRecipeScope", lang)}
              </div>
            </div>
          )}
        </div>

        <div className="modal-footer">
          <button
            type="button"
            className="btn-secondary"
            disabled={saving}
            onClick={onClose}
          >
            {getUiText("modal.cancel", lang)}
          </button>
          <button
            type="button"
            className="btn-primary"
            disabled={!name.trim() || saving}
            onClick={() => void handleSubmit()}
          >
            {getUiText("modal.save", lang)}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}

interface ConfirmModalProps {
  title: string;
  message: string;
  confirmLabel: string;
  cancelLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmModal({
  title,
  message,
  confirmLabel,
  cancelLabel,
  onConfirm,
  onCancel,
}: ConfirmModalProps) {
  useEffect(() => registerDialogEscape(() => true, onCancel), [onCancel]);

  return createPortal(
    <div className="modal-backdrop" onClick={onCancel}>
      <div
        className="modal-card"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <h3>{title}</h3>
          <button
            type="button"
            className="btn-ghost btn-sm"
            aria-label={cancelLabel}
            onClick={onCancel}
          >
            ×
          </button>
        </div>
        <div className="modal-body">
          <p className="confirm-modal-text">{message}</p>
        </div>
        <div className="modal-footer">
          <button type="button" className="btn-secondary" onClick={onCancel}>
            {cancelLabel}
          </button>
          <button type="button" className="btn-primary" onClick={onConfirm}>
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
