import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AddonChipList } from "./components/AddonChipList";
import {
  ConnectChatModal,
  type ClientActionOutcome,
  type ClientErrorInfo,
} from "./components/ConnectChatModal";
import { ConsoleDrawer, type ConsoleLine } from "./components/ConsoleDrawer";
import { MyProjectsView } from "./components/MyProjectsView";
import {
  AddToProjectModal,
  TemplateDiffModal,
  UpdateFromTemplateModal,
} from "./components/RefitModals";
import { PublishModal, type PublishRunError } from "./components/PublishModal";
import { GitHubRepoModal } from "./components/GitHubRepoModal";
import { isBlockedByOutsideFix } from "./engine/dockerPoll";
import {
  canSelectDesktopEcosystem,
  canSendDraftToEngine,
  changeFrontendFrameworkInDraft,
  deriveDesktopIdentifier,
  filterAddonsForBackend,
  filterAlwaysIncludedForEcosystems,
  filterCatalogForBackend,
  filterFrontendAddonsForFramework,
  filterFrontendCatalogForFramework,
  filterPresetsForEcosystems,
  filterValidBackendAddonIds,
  filterValidCatalogPackageIds,
  filterValidFrontendAddonIds,
  filterValidFrontendCatalogPackageIds,
  formatNodeMinDisplay,
  getActiveBackend,
  getBackendSwitchConfirmation,
  getCiHintSpec,
  getDefaultFrontendFramework,
  getEffectiveNodeMin,
  getPresetEcosystems,
  backendRemovalLosesSelection,
  hasAnyPythonOnlySelection,
  hasBackendEcosystem,
  hasDesktopEcosystem,
  hasFrontendEcosystem,
  hasFrontendPackages,
  hasPlaywrightAddon,
  hasPythonEcosystem,
  isBackendEcosystem,
  type BackendEcosystem,
  isValidDesktopIdentifier,
  normalizeEcosystems,
  presetFitsEcosystems,
  resetDraftForNextProject,
  sanitizeDraftForEngine,
  toggleEcosystemInDraft,
} from "./engine/ecosystems";
import { FOLDER_CREATED_REOPENABLE_STEPS } from "./engine/reopenSteps";
import {
  applyDockerStage,
  applyGithubCreateToDraft,
  deriveDockerStage,
  getLicenseSelectValue,
  isLicenseChoiceRequired,
  parseLicenseSelectValue,
  toggleDockerPushTarget,
  type DockerStage,
} from "./engine/dockerStage";
import {
  collectAutoPackages,
  deriveUserPickedPackages,
  getAutoPackageOwners,
  mergeCatalogPackages,
} from "./engine/addonPackages";
import {
  applyDidYouMeanToExtraPackages,
  hasDuplicateExtraPackage,
  replacePackageNameInSpec,
  splitPackageSpec,
  validateExtraPackageSpec,
} from "./engine/packageSpec";
import {
  clearPresetFromDraft,
  resetAllDraftOptions,
} from "./engine/presetReset";
import {
  applyProjectEquipmentToDraft,
  beginProjectsLoad,
  canReturnToResultPage,
  classifyAlreadyListedAfterReload,
  completeProjectsLoad,
  createProjectsLoadTracker,
  findProjectByResultPath,
  formatAddProjectError,
  formatDroppedItem,
  getFolderNameFromPath,
  hasUnsavedFormChanges,
  invalidateProjectsLoad,
  parsePublishBridgeError,
  runSequentialProjectUpdateChecks,
  shouldAutoLoadProjects,
  shouldResetOnNewProjectTab,
  shouldSwitchToNewAfterInboxLoad,
  upsertProjectInList,
  type ProjectsLoadState,
  type ProjectsLoadTracker,
  type ProjectUpdateCheckValue,
} from "./engine/projectsLogic";
import {
  getRefitReasonKey,
  selectConsoleSource,
  type RefitRunKind,
} from "./engine/refitLogic";
import {
  applyChatReadsProjectsToggle,
  applySaveSettingsFlow,
  isPathInsideRoot,
  isSelfUpdateLocked,
  shouldApplySaveSettingsResult,
  shouldShowUpdateBanner,
  shouldShowUpdateNotice,
  type AppUpdateFlowState,
} from "./engine/updateLogic";
import {
  ConfirmModal,
  RecipesModal,
  SaveRecipeModal,
  SettingsModal,
} from "./components/Modals";
import { HelpModal } from "./components/HelpModal";
import { DeleteProjectModal } from "./components/DeleteProjectModal";
import {
  DockerUploadModal,
  type DockerUploadOutputLine,
  type DockerUploadRunError,
  type DockerUploadStepState,
} from "./components/DockerUploadModal";
import {
  BranchesModal,
  CheckProjectModal,
  CommandsModal,
  MergeIntoDefaultModal,
  PullRequestModal,
  type MergeRunError,
  type PullRequestRunError,
  type StreamOutputLine,
} from "./components/ProjectToolsModals";
import { ReviewPanel } from "./components/ReviewPanel";
import { RibTitleBlock } from "./components/RibBrand";
import {
  addMockProject,
  checkMockTarget,
  cleanupMockBranch,
  connectMockClient,
  createEmptyDraft,
  deriveNamesFromRule,
  disconnectMockClient,
  getMockBranches,
  getMockCheckDraft,
  getMockCheckUpdate,
  getMockClients,
  getMockDraft,
  getMockInbox,
  getMockInitialRecipes,
  getMockMergePreview,
  getMockOptions,
  getMockProjectAsDraft,
  getMockProjectCommitPreview,
  getMockProjectDeletePreview,
  getMockProjectDockerPreview,
  runMockDeleteProject,
  getMockProjectGithubPreview,
  getMockProjectPrPreview,
  getMockProjectPushPreview,
  getMockProjectRetrofitPreview,
  getMockProjects,
  getMockProjectStatus,
  getMockProjectTemplateDiff,
  getMockProjectUpdateCheck,
  getMockProjectUpdatePreview,
  getMockSettings,
  hideMockProject,
  mergeMockIntoDefault,
  mockDownloadAppUpdate,
  normalizeDraftDockerFields,
  openMockProject,
  removeMockProject,
  reopenMockDraft,
  runMockCheckProject,
  runMockCommitProject,
  runMockCreateGithubRepo,
  runMockCreatePullRequest,
  runMockDismissUpdate,
  runMockGenerate,
  runMockPushDockerProject,
  runMockPushProject,
  runMockResume,
  runMockRetrofitProject,
  runMockSaveProjectAsRecipe,
  runMockUpdateFromTemplate,
  saveMockRecipe,
  suggestMockPackages,
  switchMockBranch,
  unlinkMockDockerHub,
  unlinkMockRemote,
  updateMockDraft,
} from "./engine/mockBridge";
import {
  applyAppUpdate,
  attachCloseGuard,
  attachWindowFocusListener,
  downloadAppUpdate,
  initTauriBridge,
  isAppUpdateSupported,
  isLiveTauriMode,
  isTauriRuntime,
  openExternalLink,
  pickFolderNative,
  requestCheckProject,
  requestCheckUpdate,
  requestCleanupBranch,
  requestCommitProject,
  requestCreateGithubRepo,
  requestCreatePullRequest,
  requestDismissUpdate,
  requestListBranches,
  requestProjectCommitPreview,
  requestDeleteProject,
  requestMergeIntoDefault,
  requestProjectDeletePreview,
  requestProjectDockerPreview,
  requestProjectGithubPreview,
  requestProjectMergePreview,
  requestProjectPrPreview,
  requestProjectPushPreview,
  requestProjectRetrofitPreview,
  requestProjectTemplateDiff,
  requestProjectUpdateCheck,
  requestProjectUpdatePreview,
  requestPushDockerProject,
  requestPushProject,
  requestRemoveProject,
  requestRetrofitProject,
  requestSaveProjectAsRecipe,
  requestSwitchBranch,
  requestUnlinkDockerHub,
  requestUnlinkRemote,
  requestUpdateFromTemplate,
  restartTauriEngine,
  sendEngineRequest,
  type BridgeError,
} from "./engine/tauriBridge";
import {
  formatErrorDetails,
  resolveLocalized,
  tEngine,
  tError,
} from "./i18n/translate";
import { getUiText, type UiKey } from "./i18n/uiStrings";
import type {
  AppChoice,
  AppSettings,
  BackendInfo,
  CatalogPackage,
  CheckProjectResponse,
  CheckTargetResponse,
  CheckUpdateResponse,
  ClientActionResponse,
  CommitProjectResponse,
  CreateGithubRepoPayload,
  CreateGithubRepoResponse,
  CreatePullRequestPayload,
  CreatePullRequestResponse,
  DockerPushTarget,
  Draft,
  Ecosystem,
  GetProjectStatusResponse,
  InboxDraftSummary,
  Language,
  ListClientsResponse,
  ListProjectsResponse,
  LoadedDraft,
  MergeIntoDefaultResponse,
  MockRunMode,
  MockScenario,
  CleanupBranchResponse,
  ListBranchesResponse,
  OpenProjectResponse,
  OptionsResponse,
  Preset,
  ProjectAsDraftDroppedItem,
  ProjectAsDraftResponse,
  ProjectCommitPreviewResponse,
  ProjectDockerPreviewResponse,
  ProjectEntry,
  ProjectGithubPreviewResponse,
  ProjectGitStatus,
  ProjectMergePreviewResponse,
  ProjectPrPreviewResponse,
  ProjectPushPreviewResponse,
  ProjectRetrofitPreviewResponse,
  ProjectTemplateDiffResponse,
  ProjectUpdatePreviewResponse,
  PushDockerProjectResponse,
  PushProjectResponse,
  RetrofitChanges,
  RetrofitProjectResponse,
  ReviewResponse,
  RunEvent,
  RunResult,
  StepItem,
  SwitchBranchResponse,
  TargetBlockedReason,
  UpdateFromTemplateResponse,
} from "./types/contract";

type ConfigTab = "project" | "blocks" | "publish";
type AppView = "new" | "projects";

const BRIDGE_CODES = new Set([
  "engine_not_found",
  "engine_exited",
  "request_too_large",
  "engine_not_ready",
]);

function translateBridgeOrEngineError(err: BridgeError, lang: Language): string {
  if (BRIDGE_CODES.has(err.code)) {
    const detailsObj =
      err.details && typeof err.details === "object"
        ? (err.details as Record<string, unknown>)
        : {};
    const path =
      typeof detailsObj.path === "string" ? detailsObj.path : "~/Developer/rib";
    return getUiText(`bridge.${err.code}` as UiKey, lang, { path });
  }
  if (
    err.code === "invalid_draft" &&
    err.details &&
    typeof err.details === "object" &&
    !Array.isArray(err.details)
  ) {
    const det = err.details as { reason_key?: unknown; reason?: unknown };
    if (
      typeof det.reason_key === "string" &&
      det.reason_key.trim().length > 0
    ) {
      const fallback =
        typeof det.reason === "string" && det.reason.trim().length > 0
          ? det.reason
          : err.message;
      return tEngine(det.reason_key, undefined, lang, fallback);
    }
  }
  if (err.code === "recipe_same_settings") {
    const det =
      err.details && typeof err.details === "object"
        ? (err.details as Record<string, unknown>)
        : {};
    const base = tError(err.code, lang, err.message);
    return typeof det.name === "string" && det.name.trim().length > 0
      ? `${base} (${det.name})`
      : base;
  }
  return tError(err.code, lang, err.message);
}

export function App() {
  const liveTauri = useMemo(() => isLiveTauriMode(), []);
  const tauriRuntime = useMemo(() => isTauriRuntime(), []);

  const [options, setOptions] = useState<OptionsResponse>(() =>
    getMockOptions()
  );
  const [settings, setSettings] = useState<AppSettings>(() =>
    getMockSettings()
  );
  const [settingsLoaded, setSettingsLoaded] = useState<boolean>(
    () => !tauriRuntime
  );
  const [lang, setLang] = useState<Language>(settings.language);

  const [activeTab, setActiveTab] = useState<ConfigTab>("project");
  const [inbox, setInbox] = useState<InboxDraftSummary[]>(() =>
    liveTauri ? [] : getMockInbox()
  );
  const [inboxOpen, setInboxOpen] = useState(false);
  const inboxWrapperRef = useRef<HTMLDivElement | null>(null);

  const initialLoaded = useMemo(
    () => (liveTauri ? null : getMockDraft("mock-Zk3p9QxT_u1")),
    [liveTauri]
  );
  const [activeDraftId, setActiveDraftId] = useState<string | null>(
    initialLoaded ? initialLoaded.draft_id : null
  );
  const [activeRevision, setActiveRevision] = useState<number>(
    initialLoaded ? initialLoaded.revision : 0
  );
  const [changedFields, setChangedFields] = useState<string[]>(
    initialLoaded ? initialLoaded.changed_fields : []
  );
  const [draft, setDraft] = useState<Draft>(() =>
    initialLoaded
      ? initialLoaded.draft
      : createEmptyDraft(getMockOptions(), getMockSettings())
  );

  const [extraPkgInput, setExtraPkgInput] = useState("");
  const [extraPkgError, setExtraPkgError] = useState<string | null>(null);
  const [pkgSuggestions, setPkgSuggestions] = useState<string[]>([]);
  const [pkgSuggestOpen, setPkgSuggestOpen] = useState(false);
  const [pkgSuggestIndex, setPkgSuggestIndex] = useState(-1);
  const pkgSuggestSeqRef = useRef(0);
  const [fePkgSearch, setFePkgSearch] = useState("");
  const [openFeAreas, setOpenFeAreas] = useState<Record<string, boolean>>({});
  const [feExtraPkgInput, setFeExtraPkgInput] = useState("");
  const [feExtraPkgError, setFeExtraPkgError] = useState<string | null>(null);
  const [fePkgSuggestions, setFePkgSuggestions] = useState<string[]>([]);
  const [fePkgSuggestOpen, setFePkgSuggestOpen] = useState(false);
  const [fePkgSuggestIndex, setFePkgSuggestIndex] = useState(-1);
  const fePkgSuggestSeqRef = useRef(0);
  const [userPickedPackages, setUserPickedPackages] = useState<string[]>(() =>
    deriveUserPickedPackages(
      draft.catalog_packages,
      draft.template_options?.addons ?? [],
      options.addons ?? []
    )
  );
  const [addonsFieldError, setAddonsFieldError] = useState<string | null>(null);
  const [frontendAddonsFieldError, setFrontendAddonsFieldError] = useState<
    string | null
  >(null);
  const [openAddonInfoKey, setOpenAddonInfoKey] = useState<string | null>(null);
  const [dockerFieldErrors, setDockerFieldErrors] = useState<
    Partial<Record<"docker_build" | "docker_push" | "docker_hub_user", string>>
  >({});
  const [parentDir, setParentDir] = useState<string>(
    () => options.defaults.target_parent
  );
  const [parentDirEdited, setParentDirEdited] = useState(false);
  const [folderInput, setFolderInput] = useState("");
  const [readmeOpen, setReadmeOpen] = useState(
    Boolean(initialLoaded?.changed_fields.includes("readme_intro"))
  );
  const [alwaysOpen, setAlwaysOpen] = useState(false);

  const [pkgSearch, setPkgSearch] = useState("");
  const [openAreas, setOpenAreas] = useState<Record<string, boolean>>({});

  const [recipes, setRecipes] = useState<Preset[]>(() =>
    liveTauri ? [] : getMockInitialRecipes()
  );
  const [settingsModalOpen, setSettingsModalOpen] = useState(false);
  const [helpModalOpen, setHelpModalOpen] = useState(false);
  const [updateInfo, setUpdateInfo] = useState<CheckUpdateResponse | null>(null);
  const [dismissingUpdate, setDismissingUpdate] = useState(false);
  const [appUpdateSupported, setAppUpdateSupported] = useState(false);
  const [appUpdateState, setAppUpdateState] = useState<AppUpdateFlowState>({
    status: "idle",
  });
  const startupUpdateCheckedRef = useRef(false);
  const [recipesModalOpen, setRecipesModalOpen] = useState(false);
  const [connectModalOpen, setConnectModalOpen] = useState(false);
  const [saveRecipeModalOpen, setSaveRecipeModalOpen] = useState(false);
  const [confirmDialog, setConfirmDialog] = useState<
    | { type: "remove_preset" }
    | { type: "reset_options" }
    | { type: "disable_python"; clearUnfitPreset: boolean }
    | {
        type: "disable_backend";
        backend: BackendEcosystem;
        clearUnfitPreset: boolean;
      }
    | {
        type: "switch_backend";
        from: BackendEcosystem;
        target: BackendEcosystem;
        clearUnfitPreset: boolean;
      }
    | { type: "disable_frontend_unfit_preset" }
    | { type: "disable_frontend"; clearUnfitPreset: boolean }
    | { type: "restart_like_project"; project: ProjectEntry }
    | { type: "remove_project"; project: ProjectEntry }
    | { type: "unlink_remote"; project: ProjectEntry }
    | { type: "unlink_docker_hub"; project: ProjectEntry }
    | null
  >(null);
  const [savedPresetName, setSavedPresetName] = useState<string | null>(null);
  const [pendingViewPath, setPendingViewPath] = useState<string | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const [conflictNotice, setConflictNotice] = useState<{
    message: string;
    currentRevision: number;
    currentDraft: Draft;
  } | null>(null);

  // Bridge status (live Tauri mode only)
  const [engineStopped, setEngineStopped] = useState(false);
  const [bridgeBanner, setBridgeBanner] = useState<string | null>(null);
  const [startError, setStartError] = useState<string | null>(null);
  const [reviewRefreshNonce, setReviewRefreshNonce] = useState(0);

  // Mock controls (Browser / ?mock=1 only)
  const [mockScenario, setMockScenario] = useState<MockScenario>("ok");
  const [mockRunMode, setMockRunMode] = useState<MockRunMode>("success");

  // Live review response in Tauri mode (null = neutral empty state, never stale)
  const [liveReview, setLiveReview] = useState<ReviewResponse | null>(null);
  const [liveReviewError, setLiveReviewError] = useState<string | null>(null);
  const [targetCheck, setTargetCheck] = useState<CheckTargetResponse | null>(
    null
  );

  // Run & bottom console drawer state (New project)
  const [consoleExpanded, setConsoleExpanded] = useState(false);
  const [isRunning, setIsRunning] = useState(false);
  const [steps, setSteps] = useState<StepItem[]>([]);
  const [consoleLines, setConsoleLines] = useState<ConsoleLine[]>([]);
  const [runResult, setRunResult] = useState<RunResult | null>(null);
  // Separate console/run state for Refit (5.8) so it never clobbers New project state
  const [refitRunning, setRefitRunning] = useState(false);
  const [refitRunKind, setRefitRunKind] = useState<RefitRunKind>(null);
  const [refitSteps, setRefitSteps] = useState<StepItem[]>([]);
  const [refitConsoleLines, setRefitConsoleLines] = useState<ConsoleLine[]>([]);
  const [resumeHubUser, setResumeHubUser] = useState("");
  const [resumeHubError, setResumeHubError] = useState<string | null>(null);
  const [reopenedAfterFolderCreated, setReopenedAfterFolderCreated] =
    useState(false);

  // Top-level view ("new" project vs. "projects" overview)
  const [activeView, setActiveView] = useState<AppView>("new");
  const [projects, setProjects] = useState<ProjectEntry[]>([]);
  const [projectsLoadState, setProjectsLoadState] =
    useState<ProjectsLoadState>("idle");
  const [projectsError, setProjectsError] = useState<string | null>(null);
  const [projectsRefreshNonce, setProjectsRefreshNonce] = useState(0);
  const [updateAvailableByPath, setUpdateAvailableByPath] = useState<
    Record<string, ProjectUpdateCheckValue>
  >({});
  const updateCheckGenRef = useRef(0);
  const [droppedEquipmentNotice, setDroppedEquipmentNotice] = useState<
    ProjectAsDraftDroppedItem[]
  >([]);
  const [restartedFromProjectName, setRestartedFromProjectName] = useState<
    string | null
  >(null);
  const projectNameInputRef = useRef<HTMLInputElement | null>(null);
  const shouldFocusProjectNameRef = useRef(false);
  const projectsLoadTrackerRef = useRef<ProjectsLoadTracker>(
    createProjectsLoadTracker()
  );
  const [statusReloadSignal, setStatusReloadSignal] = useState<{
    path: string;
    nonce: number;
  } | null>(null);
  const [focusCardSignal, setFocusCardSignal] = useState<{
    path: string;
    nonce: number;
  } | null>(null);
  const [projectsInfoNotice, setProjectsInfoNotice] = useState<
    | { kind: "visible"; projectName: string }
    | { kind: "hidden"; projectName: string; path: string }
    | null
  >(null);
  const [cardErrorsByPath, setCardErrorsByPath] = useState<
    Record<string, string>
  >({});
  const [diffModal, setDiffModal] = useState<{
    project: ProjectEntry;
    loading: boolean;
    diff: ProjectTemplateDiffResponse | null;
    error: string | null;
  } | null>(null);
  const [addOptionsModal, setAddOptionsModal] = useState<{
    project: ProjectEntry;
    running: boolean;
    result: RetrofitProjectResponse | null;
    error: string | null;
  } | null>(null);
  const [retrofitMockMode, setRetrofitMockMode] = useState<
    "default" | "blocked" | "inconclusive"
  >("default");
  const [updateModal, setUpdateModal] = useState<{
    project: ProjectEntry;
    running: boolean;
    result: UpdateFromTemplateResponse | null;
    error: string | null;
    fileChanged: boolean;
  } | null>(null);
  const [publishModal, setPublishModal] = useState<{
    project: ProjectEntry;
    initialMode: "commit" | "push";
    initialIsDefaultBranch?: boolean | null;
    running: boolean;
    unlinking: boolean;
    unlinkError: string | null;
    commitResult: CommitProjectResponse | null;
    commitError: PublishRunError | null;
    pushResult: PushProjectResponse | null;
    pushError: PublishRunError | null;
  } | null>(null);
  const [githubRepoModal, setGithubRepoModal] = useState<{
    project: ProjectEntry;
    running: boolean;
    result: CreateGithubRepoResponse | null;
    error: PublishRunError | null;
  } | null>(null);
  const [deleteProjectModal, setDeleteProjectModal] = useState<{
    project: ProjectEntry;
  } | null>(null);
  const [dockerUploadModal, setDockerUploadModal] = useState<{
    project: ProjectEntry;
    running: boolean;
    steps: DockerUploadStepState[];
    outputLines: DockerUploadOutputLine[];
    result: PushDockerProjectResponse | null;
    error: DockerUploadRunError | null;
  } | null>(null);
  const [checkProjectModal, setCheckProjectModal] = useState<{
    project: ProjectEntry;
    running: boolean;
    outputLines: StreamOutputLine[];
    result: CheckProjectResponse | null;
    error: string | null;
  } | null>(null);
  const [pullRequestModal, setPullRequestModal] = useState<{
    project: ProjectEntry;
    running: boolean;
    outputLines: StreamOutputLine[];
    result: CreatePullRequestResponse | null;
    error: PullRequestRunError | null;
  } | null>(null);
  const [mergeModal, setMergeModal] = useState<{
    project: ProjectEntry;
    branch: string | null;
    running: boolean;
    outputLines: StreamOutputLine[];
    result: MergeIntoDefaultResponse | null;
    error: MergeRunError | null;
  } | null>(null);
  const [branchesModal, setBranchesModal] = useState<{
    project: ProjectEntry;
    reloadNonce: number;
  } | null>(null);
  const [commandsModalProject, setCommandsModalProject] =
    useState<ProjectEntry | null>(null);
  const [saveProjectAsRecipeProject, setSaveProjectAsRecipeProject] =
    useState<ProjectEntry | null>(null);

  const isRunningRef = useRef(false);
  isRunningRef.current = isRunning || refitRunning;
  const checkDraftInFlightRef = useRef(false);
  const saveSettingsSeqRef = useRef(0);
  const langRef = useRef<Language>(lang);
  langRef.current = lang;

  const applyDockerFieldError = useCallback(
    (bErr: BridgeError): boolean => {
      if (
        bErr.code !== "invalid_draft" ||
        !bErr.details ||
        typeof bErr.details !== "object" ||
        Array.isArray(bErr.details)
      ) {
        return false;
      }
      const det = bErr.details as {
        field?: unknown;
        reason?: unknown;
        reason_key?: unknown;
      };
      if (det.field === "template_options.frontend_addons") {
        const fallbackReason =
          typeof det.reason === "string" && det.reason.trim().length > 0
            ? det.reason
            : bErr.message;
        const reasonText =
          typeof det.reason_key === "string" && det.reason_key.trim().length > 0
            ? tEngine(det.reason_key, undefined, lang, fallbackReason)
            : fallbackReason;
        setFrontendAddonsFieldError(reasonText);
        return true;
      }
      if (det.field === "template_options.addons") {
        const fallbackReason =
          typeof det.reason === "string" && det.reason.trim().length > 0
            ? det.reason
            : bErr.message;
        const reasonText =
          typeof det.reason_key === "string" && det.reason_key.trim().length > 0
            ? tEngine(det.reason_key, undefined, lang, fallbackReason)
            : fallbackReason;
        setAddonsFieldError(reasonText);
        return true;
      }
      if (
        det.field !== "docker_build" &&
        det.field !== "docker_push" &&
        det.field !== "docker_hub_user"
      ) {
        return false;
      }
      const fallbackReason =
        typeof det.reason === "string" && det.reason.trim().length > 0
          ? det.reason
          : bErr.message;
      const reasonText =
        typeof det.reason_key === "string" && det.reason_key.trim().length > 0
          ? tEngine(det.reason_key, undefined, lang, fallbackReason)
          : fallbackReason;
      setDockerFieldErrors({ [det.field]: reasonText });
      return true;
    },
    [lang]
  );

  const isDraftLocked = isRunning || runResult !== null;

  const derived = useMemo(
    () => deriveNamesFromRule(draft.project_name || "my-project"),
    [draft.project_name]
  );

  const normalizedRoot = settings.project_root.replace(/\/+$/, "");
  const normalizedParent =
    parentDir.trim().replace(/\/+$/, "") || normalizedRoot;
  const targetDir = `${normalizedParent}/${derived.folder_name}`;

  const isOutsideRoot = useMemo(() => {
    if (normalizedParent.includes("..")) return true;
    return (
      normalizedParent !== normalizedRoot &&
      !normalizedParent.startsWith(`${normalizedRoot}/`)
    );
  }, [normalizedParent, normalizedRoot]);

  const review = useMemo(() => {
    if (!canSendDraftToEngine(draft) || !draft.project_name.trim()) {
      return null;
    }
    return liveTauri ? liveReview : getMockCheckDraft(mockScenario, draft);
  }, [draft, liveTauri, liveReview, mockScenario]);

  const showToast = useCallback((msg: string, durationMs = 2600) => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    setToastMessage(msg);
    toastTimerRef.current = window.setTimeout(() => {
      setToastMessage(null);
      toastTimerRef.current = null;
    }, durationMs);
  }, []);

  const handleListClients = useCallback(async (): Promise<
    | { ok: true; data: ListClientsResponse }
    | { ok: false; error: ClientErrorInfo }
  > => {
    if (!liveTauri) {
      return { ok: true, data: getMockClients() };
    }
    try {
      const data =
        await sendEngineRequest<ListClientsResponse>("list_clients");
      return { ok: true, data };
    } catch (err) {
      const bErr = err as BridgeError;
      return {
        ok: false,
        error: {
          code: bErr.code || "engine_error",
          message:
            bErr.message || translateBridgeOrEngineError(bErr, lang),
        },
      };
    }
  }, [liveTauri, lang]);

  const handleConnectClient = useCallback(
    async (clientId: string): Promise<ClientActionOutcome> => {
      if (!liveTauri) {
        const res = connectMockClient(clientId);
        if (res.ok) {
          return { ok: true, data: res };
        }
        return {
          ok: false,
          error: {
            code: res.error.code,
            message: res.error.message,
          },
        };
      }
      try {
        const data = await sendEngineRequest<ClientActionResponse>(
          "connect_client",
          { client_id: clientId }
        );
        return { ok: true, data };
      } catch (err) {
        const bErr = err as BridgeError;
        return {
          ok: false,
          error: {
            code: bErr.code || "engine_error",
            message:
              bErr.message || translateBridgeOrEngineError(bErr, lang),
          },
        };
      }
    },
    [liveTauri, lang]
  );

  const handleDisconnectClient = useCallback(
    async (clientId: string): Promise<ClientActionOutcome> => {
      if (!liveTauri) {
        const res = disconnectMockClient(clientId);
        if (res.ok) {
          return { ok: true, data: res };
        }
        return {
          ok: false,
          error: {
            code: res.error.code,
            message: res.error.message,
          },
        };
      }
      try {
        const data = await sendEngineRequest<ClientActionResponse>(
          "disconnect_client",
          { client_id: clientId }
        );
        return { ok: true, data };
      } catch (err) {
        const bErr = err as BridgeError;
        return {
          ok: false,
          error: {
            code: bErr.code || "engine_error",
            message:
              bErr.message || translateBridgeOrEngineError(bErr, lang),
          },
        };
      }
    },
    [liveTauri, lang]
  );

  const refreshInboxLive = useCallback(async () => {
    if (!liveTauri || isRunningRef.current || engineStopped) return;
    try {
      const res = await sendEngineRequest<{
        drafts?: InboxDraftSummary[];
      }>("list_inbox");
      if (Array.isArray(res.drafts)) {
        setInbox(res.drafts);
      }
    } catch {
      // ignore transient polling errors
    }
  }, [liveTauri, engineStopped]);

  const bootstrapLiveEngine = useCallback(async () => {
    if (!liveTauri) return;
    try {
      const [optRes, setRes, inboxRes, recRes] = await Promise.all([
        sendEngineRequest<OptionsResponse>("get_options"),
        sendEngineRequest<AppSettings>("get_settings"),
        sendEngineRequest<{ drafts?: InboxDraftSummary[] }>("list_inbox"),
        sendEngineRequest<{ recipes?: Preset[] }>("list_recipes"),
      ]);
      setOptions(optRes);
      setSettings(setRes);
      setSettingsLoaded(true);
      setLang(setRes.language);
      setParentDir(optRes.defaults.target_parent || setRes.project_root);
      setParentDirEdited(false);
      if (Array.isArray(inboxRes.drafts)) setInbox(inboxRes.drafts);
      if (Array.isArray(recRes.recipes)) {
        const merged = recRes.recipes.map((r) => {
          const withSettings = optRes.presets.find((p) => p.id === r.id);
          return withSettings ? { ...r, settings: withSettings.settings } : r;
        });
        setRecipes(merged);
      }
      setDraft((prev) => {
        if (prev.project_name) {
          setUserPickedPackages(
            deriveUserPickedPackages(
              prev.catalog_packages,
              prev.template_options?.addons ?? [],
              optRes.addons ?? []
            )
          );
          return prev;
        }
        setUserPickedPackages([]);
        return createEmptyDraft(optRes, setRes);
      });
      setEngineStopped(false);
      setBridgeBanner(null);
      if (!startupUpdateCheckedRef.current) {
        startupUpdateCheckedRef.current = true;
        if (setRes.check_updates) {
          void requestCheckUpdate(false)
            .then((res) => {
              if (shouldShowUpdateNotice(res)) {
                setUpdateInfo(res);
              }
            })
            .catch(() => {
              // Startup update check fails silently by contract 5.17
            });
        }
      }
    } catch (err) {
      const bErr = err as BridgeError;
      if (bErr.code === "engine_exited" || bErr.code === "engine_not_found") {
        setEngineStopped(true);
      }
      setBridgeBanner(translateBridgeOrEngineError(bErr, lang));
    }
  }, [liveTauri, lang]);

  // Initialize Tauri bridge + close confirmation guard (StrictMode cancellation-safe)
  useEffect(() => {
    if (!liveTauri) return;
    let cancelled = false;
    let cleanupBridge = () => {};
    let cleanupClose = () => {};

    initTauriBridge(
      {
        onEngineExited: () => {
          setEngineStopped(true);
          setIsRunning(false);
          setBridgeBanner(getUiText("bridge.engine_exited", lang));
        },
        onInboxChanged: () => {
          void refreshInboxLive();
        },
      },
      () => cancelled
    ).then((fn) => {
      if (cancelled) {
        fn();
        return;
      }
      cleanupBridge = fn;
      void bootstrapLiveEngine();
    });

    attachCloseGuard(
      isRunningRef,
      () => {
        const activeLang = langRef.current;
        return {
          title: getUiText("bridge.confirmCloseTitle", activeLang),
          message: getUiText("bridge.confirmCloseRunning", activeLang),
          okLabel: getUiText("bridge.confirmCloseOk", activeLang),
          cancelLabel: getUiText("bridge.confirmCloseCancel", activeLang),
        };
      },
      () => cancelled
    ).then((fn) => {
      if (cancelled) {
        fn();
        return;
      }
      cleanupClose = fn;
    });

    return () => {
      cancelled = true;
      cleanupBridge();
      cleanupClose();
    };
  }, [liveTauri]); // eslint-disable-line react-hooks/exhaustive-deps

  // Contract 11.6: Poll list_inbox every 3s while window is visible and not running, plus on focus
  useEffect(() => {
    if (!liveTauri) return;
    const interval = window.setInterval(() => {
      if (document.visibilityState === "visible" && !isRunningRef.current) {
        void refreshInboxLive();
      }
    }, 3000);

    const onFocus = () => {
      if (!isRunningRef.current) {
        void refreshInboxLive();
      }
    };
    window.addEventListener("focus", onFocus);

    return () => {
      window.clearInterval(interval);
      window.removeEventListener("focus", onFocus);
    };
  }, [liveTauri, refreshInboxLive]);

  const runCheckTarget = useCallback(
    async (nextTargetDir: string, currentRoot: string) => {
      if (!nextTargetDir.trim()) {
        setTargetCheck(null);
        return;
      }
      if (!liveTauri) {
        setTargetCheck(checkMockTarget(nextTargetDir, currentRoot));
        return;
      }
      if (engineStopped) return;
      try {
        const res = await sendEngineRequest<CheckTargetResponse>(
          "check_target",
          { target_dir: nextTargetDir }
        );
        if (res && typeof res.status === "string") {
          setTargetCheck(res);
        }
      } catch {
        // Ignore transient check_target failures; check_draft covers full validation
      }
    },
    [liveTauri, engineStopped]
  );

  // Keep targetCheck in sync when targetDir or project_root changes
  useEffect(() => {
    if (isDraftLocked) return;
    if (!draft.project_name.trim()) {
      setTargetCheck(null);
      return;
    }
    const timer = window.setTimeout(() => {
      void runCheckTarget(targetDir, settings.project_root);
    }, 220);
    return () => window.clearTimeout(timer);
  }, [
    isDraftLocked,
    draft.project_name,
    targetDir,
    settings.project_root,
    reviewRefreshNonce,
    runCheckTarget,
  ]);

  const handleUseAsProjectRoot = useCallback(async () => {
    const chosenRoot = normalizedParent;
    if (!chosenRoot) return;
    const nextSettings: AppSettings = {
      ...settings,
      project_root: chosenRoot,
      default_apps: settings.default_apps.filter((a) => a !== "docker"),
    };
    if (liveTauri) {
      try {
        await sendEngineRequest("save_settings", { ...nextSettings });
      } catch (err) {
        showToast(translateBridgeOrEngineError(err as BridgeError, lang));
        return;
      }
    }
    setSettings(nextSettings);
    setParentDirEdited(false);
    await runCheckTarget(`${chosenRoot}/${derived.folder_name}`, chosenRoot);
    setReviewRefreshNonce((n) => n + 1);
  }, [
    normalizedParent,
    settings,
    liveTauri,
    showToast,
    lang,
    runCheckTarget,
    derived.folder_name,
  ]);

  // Debounced live check_draft in Tauri mode
  // Contract D1: stop re-checking while running OR after a completed/paused run (isDraftLocked)
  // Contract D2: re-run immediately whenever reviewRefreshNonce bumps (e.g. "Back to review")
  useEffect(() => {
    if (!liveTauri || engineStopped || isDraftLocked) return;
    if (!canSendDraftToEngine(draft) || !draft.project_name.trim()) {
      setLiveReview(null);
      setLiveReviewError(null);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      checkDraftInFlightRef.current = true;
      const draftPayload = sanitizeDraftForEngine(draft);
      const payload = activeDraftId
        ? { draft: draftPayload, target_dir: targetDir, draft_id: activeDraftId }
        : { draft: draftPayload, target_dir: targetDir };
      sendEngineRequest<ReviewResponse>("check_draft", payload)
        .then((res) => {
          if (cancelled) return;
          if (res && Array.isArray(res.items)) {
            setLiveReview(res);
            setLiveReviewError(null);
            setDockerFieldErrors({});
          }
        })
        .catch((err) => {
          if (cancelled) return;
          // Never keep stale review items from a previous project when check_draft errors
          setLiveReview(null);
          const bErr = err as BridgeError;
          setLiveReviewError(translateBridgeOrEngineError(bErr, lang));
          applyDockerFieldError(bErr);
        })
        .finally(() => {
          checkDraftInFlightRef.current = false;
        });
    }, 260);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    liveTauri,
    engineStopped,
    isDraftLocked,
    draft,
    targetDir,
    activeDraftId,
    reviewRefreshNonce,
    lang,
    applyDockerFieldError,
  ]);

  // Auto-recheck while blocked by docker_image.not_running: on window focus + every 3s
  // Stops as soon as it no longer blocks, draft changes, or user leaves the review view.
  const anyModalOpen =
    settingsModalOpen ||
    helpModalOpen ||
    recipesModalOpen ||
    connectModalOpen ||
    saveRecipeModalOpen ||
    confirmDialog !== null;

  // Close Inbox popover on outside click, Escape, modal open, or tab switch
  useEffect(() => {
    if (!inboxOpen) return;
    const onPointerDown = (ev: PointerEvent) => {
      const target = ev.target as Node | null;
      if (
        target &&
        inboxWrapperRef.current &&
        inboxWrapperRef.current.contains(target)
      ) {
        return;
      }
      setInboxOpen(false);
    };
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") {
        setInboxOpen(false);
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [inboxOpen]);

  useEffect(() => {
    if (anyModalOpen) {
      setInboxOpen(false);
      setOpenAddonInfoKey(null);
    }
  }, [anyModalOpen]);

  useEffect(() => {
    setInboxOpen(false);
    setOpenAddonInfoKey(null);
  }, [activeTab]);
  const outsideFixBlocked =
    !isDraftLocked && !anyModalOpen && isBlockedByOutsideFix(review);

  useEffect(() => {
    if (
      !liveTauri ||
      engineStopped ||
      !outsideFixBlocked ||
      !canSendDraftToEngine(draft) ||
      !draft.project_name.trim()
    ) {
      return;
    }
    let cancelled = false;

    const recheck = () => {
      if (cancelled || checkDraftInFlightRef.current || isRunningRef.current) {
        return;
      }
      checkDraftInFlightRef.current = true;
      const draftPayload = sanitizeDraftForEngine(draft);
      const payload = activeDraftId
        ? { draft: draftPayload, target_dir: targetDir, draft_id: activeDraftId }
        : { draft: draftPayload, target_dir: targetDir };
      sendEngineRequest<ReviewResponse>("check_draft", payload)
        .then((res) => {
          if (cancelled) return;
          if (res && Array.isArray(res.items)) {
            setLiveReview(res);
            setLiveReviewError(null);
            setDockerFieldErrors({});
          }
        })
        .catch(() => {
          // Keep current report on screen (no flicker) until next tick or user edit
        })
        .finally(() => {
          checkDraftInFlightRef.current = false;
        });
    };

    const interval = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        recheck();
      }
    }, 3000);

    const onFocus = () => {
      recheck();
    };
    window.addEventListener("focus", onFocus);

    let cleanupTauriFocus: () => void = () => {};
    void attachWindowFocusListener(onFocus, () => cancelled).then((fn) => {
      if (cancelled) {
        fn();
        return;
      }
      cleanupTauriFocus = fn;
    });

    return () => {
      cancelled = true;
      window.clearInterval(interval);
      window.removeEventListener("focus", onFocus);
      cleanupTauriFocus();
    };
  }, [
    liveTauri,
    engineStopped,
    outsideFixBlocked,
    draft,
    targetDir,
    activeDraftId,
  ]);

  // Debounced offline autocomplete for the "add package" input (tab 2)
  useEffect(() => {
    const currentBackend = getActiveBackend(draft);
    const { name } = splitPackageSpec(
      extraPkgInput,
      currentBackend ?? "python"
    );
    if (!currentBackend || isDraftLocked || name.length < 3) {
      pkgSuggestSeqRef.current += 1;
      setPkgSuggestions([]);
      setPkgSuggestIndex(-1);
      return;
    }
    const timer = window.setTimeout(() => {
      const reqSeq = ++pkgSuggestSeqRef.current;
      if (!liveTauri) {
        setPkgSuggestions(suggestMockPackages(name, currentBackend));
        setPkgSuggestIndex(-1);
        return;
      }
      if (engineStopped) {
        setPkgSuggestions([]);
        setPkgSuggestIndex(-1);
        return;
      }
      sendEngineRequest<{ suggestions?: string[] }>("suggest_packages", {
        prefix: name,
        ecosystem: currentBackend,
      })
        .then((res) => {
          if (reqSeq !== pkgSuggestSeqRef.current) return;
          setPkgSuggestions(
            Array.isArray(res?.suggestions) ? res.suggestions.slice(0, 8) : []
          );
          setPkgSuggestIndex(-1);
        })
        .catch(() => {
          if (reqSeq !== pkgSuggestSeqRef.current) return;
          setPkgSuggestions([]);
          setPkgSuggestIndex(-1);
        });
    }, 200);
    return () => window.clearTimeout(timer);
  }, [extraPkgInput, draft.ecosystems, liveTauri, engineStopped, isDraftLocked]);

  const groupedPackages = useMemo(() => {
    const currentBackend = getActiveBackend(draft);
    const backendCatalog = filterCatalogForBackend(
      options.catalog,
      currentBackend
    );
    const query = pkgSearch.trim().toLowerCase();
    const groups = new Map<string, CatalogPackage[]>();

    for (const pkg of backendCatalog) {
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
  }, [options.catalog, draft.ecosystems, pkgSearch, lang]);

  // Debounced offline npm autocomplete for the frontend "add package" input (tab 2)
  useEffect(() => {
    const feOn = hasFrontendEcosystem(draft);
    const { name } = splitPackageSpec(feExtraPkgInput, "node");
    if (!feOn || isDraftLocked || name.length < 3) {
      fePkgSuggestSeqRef.current += 1;
      setFePkgSuggestions([]);
      setFePkgSuggestIndex(-1);
      return;
    }
    const timer = window.setTimeout(() => {
      const reqSeq = ++fePkgSuggestSeqRef.current;
      if (!liveTauri) {
        setFePkgSuggestions(suggestMockPackages(name, "node"));
        setFePkgSuggestIndex(-1);
        return;
      }
      if (engineStopped) {
        setFePkgSuggestions([]);
        setFePkgSuggestIndex(-1);
        return;
      }
      sendEngineRequest<{ suggestions?: string[] }>("suggest_packages", {
        prefix: name,
        ecosystem: "node",
      })
        .then((res) => {
          if (reqSeq !== fePkgSuggestSeqRef.current) return;
          setFePkgSuggestions(
            Array.isArray(res?.suggestions) ? res.suggestions.slice(0, 8) : []
          );
          setFePkgSuggestIndex(-1);
        })
        .catch(() => {
          if (reqSeq !== fePkgSuggestSeqRef.current) return;
          setFePkgSuggestions([]);
          setFePkgSuggestIndex(-1);
        });
    }, 200);
    return () => window.clearTimeout(timer);
  }, [feExtraPkgInput, draft.ecosystems, liveTauri, engineStopped, isDraftLocked]);

  const groupedFrontendPackages = useMemo(() => {
    const feOn = hasFrontendEcosystem(draft);
    const fwId = feOn
      ? draft.template_options.frontend_framework ||
        getDefaultFrontendFramework(options)
      : null;
    const feCatalog = filterFrontendCatalogForFramework(options.catalog, fwId);
    const query = fePkgSearch.trim().toLowerCase();
    const groups = new Map<string, CatalogPackage[]>();

    for (const pkg of feCatalog) {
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
  }, [
    options.catalog,
    options.defaults.frontend_framework,
    options.frontend_frameworks,
    draft.ecosystems,
    draft.template_options.frontend_framework,
    fePkgSearch,
    lang,
  ]);

  async function handleRestartEngine() {
    if (!liveTauri) return;
    try {
      await restartTauriEngine();
      setEngineStopped(false);
      setBridgeBanner(null);
      await bootstrapLiveEngine();
    } catch (err) {
      const path = typeof err === "string" ? err : "~/Developer/rib";
      setEngineStopped(true);
      setBridgeBanner(getUiText("bridge.engine_not_found", lang, { path }));
    }
  }

  function handleLanguageSwitch(nextLang: Language) {
    setLang(nextLang);
    const nextSettings = { ...settings, language: nextLang };
    setSettings(nextSettings);
    if (liveTauri && !engineStopped) {
      void sendEngineRequest("save_settings", { ...nextSettings }).catch(
        (err) => {
          showToast(translateBridgeOrEngineError(err as BridgeError, nextLang));
        }
      );
    }
  }

  async function handleLoadInboxDraft(draftId: string) {
    if (isRunning || refitRunning) {
      showToast(tError("draft_locked", lang));
      return;
    }
    try {
      const loaded = liveTauri
        ? await sendEngineRequest<LoadedDraft>("get_draft", {
            draft_id: draftId,
          })
        : getMockDraft(draftId);

      // Clear any previous completed/paused run state before loading the new draft
      setRunResult(null);
      setResumeHubUser("");
      setResumeHubError(null);
      setSavedPresetName(null);
      setSteps([]);
      setConsoleLines([]);
      setConsoleExpanded(false);
      setStartError(null);
      setConflictNotice(null);
      setReopenedAfterFolderCreated(false);

      const defaultPy = options.defaults.python_version;
      const defaultFw = getDefaultFrontendFramework(options);
      const loadedEco = normalizeEcosystems(
        loaded.draft.ecosystems,
        (loaded.draft as unknown as { ecosystem?: unknown }).ecosystem
      );
      const loadedPyOn = loadedEco.includes("python");
      const loadedBackend = getActiveBackend(loadedEco);
      const loadedFeOn = loadedEco.includes("frontend");
      const loadedPy = loaded.draft.template_options?.python_version;
      const loadedFw = loaded.draft.template_options?.frontend_framework;
      const loadedAddons = filterValidBackendAddonIds(
        loaded.draft.template_options?.addons,
        loadedBackend,
        options.addons ?? []
      );
      const loadedCatalogRaw = filterValidCatalogPackageIds(
        loaded.draft.catalog_packages,
        loadedBackend,
        options.catalog ?? []
      );
      const loadedUserPicked = loadedBackend
        ? deriveUserPickedPackages(
            loadedCatalogRaw,
            loadedAddons,
            options.addons ?? []
          )
        : [];
      const mergedCatalogPkgs = loadedBackend
        ? mergeCatalogPackages(
            loadedAddons,
            loadedUserPicked,
            options.addons ?? []
          )
        : [];

      setActiveDraftId(loaded.draft_id);
      setActiveRevision(loaded.revision);
      setChangedFields(loaded.changed_fields ?? []);
      setUserPickedPackages(loadedUserPicked);
      setAddonsFieldError(null);
      setDraft(
        sanitizeDraftForEngine(
          normalizeDraftDockerFields({
            ...loaded.draft,
            ecosystems: loadedEco,
            template_options: {
              ...loaded.draft.template_options,
              python_version: loadedPyOn
                ? typeof loadedPy === "string" && loadedPy.trim().length > 0
                  ? loadedPy
                  : defaultPy
                : null,
              addons: loadedAddons,
              frontend_framework: loadedFeOn
                ? typeof loadedFw === "string" && loadedFw.trim().length > 0
                  ? loadedFw
                  : defaultFw
                : null,
              frontend_addons: loadedFeOn
                ? filterValidFrontendAddonIds(
                    loaded.draft.template_options?.frontend_addons,
                    typeof loadedFw === "string" && loadedFw.trim().length > 0
                      ? loadedFw
                      : defaultFw,
                    options.frontend_addons ?? []
                  )
                : [],
            },
            catalog_packages: mergedCatalogPkgs,
            extra_packages:
              loadedBackend && Array.isArray(loaded.draft.extra_packages)
                ? loaded.draft.extra_packages
                : [],
            suggested_extra_packages:
              loadedBackend &&
              Array.isArray(loaded.draft.suggested_extra_packages)
                ? loaded.draft.suggested_extra_packages
                : [],
            frontend_catalog_packages: loadedFeOn
              ? filterValidFrontendCatalogPackageIds(
                  loaded.draft.frontend_catalog_packages,
                  typeof loadedFw === "string" && loadedFw.trim().length > 0
                    ? loadedFw
                    : defaultFw,
                  options.catalog ?? []
                )
              : [],
            frontend_extra_packages:
              loadedFeOn && Array.isArray(loaded.draft.frontend_extra_packages)
                ? loaded.draft.frontend_extra_packages
                : [],
            apps_to_open: Array.isArray(loaded.draft.apps_to_open)
              ? loaded.draft.apps_to_open.filter((a) => a !== "docker")
              : [],
          })
        )
      );
      setExtraPkgError(null);
      setDockerFieldErrors({});
      setReadmeOpen(Boolean(loaded.changed_fields?.includes("readme_intro")));
      setInboxOpen(false);
      setReviewRefreshNonce((n) => n + 1);
      if (
        shouldSwitchToNewAfterInboxLoad({
          loaded: true,
          isRunning,
          refitRunning,
        })
      ) {
        setActiveView("new");
      }
    } catch (err) {
      showToast(translateBridgeOrEngineError(err as BridgeError, lang));
    }
  }

  async function handleDiscardInboxDraft(draftId: string) {
    if (isRunning) {
      showToast(tError("draft_locked", lang));
      return;
    }
    if (liveTauri) {
      try {
        await sendEngineRequest("discard_draft", { draft_id: draftId });
      } catch (err) {
        showToast(translateBridgeOrEngineError(err as BridgeError, lang));
        return;
      }
    }
    setInbox((prev) => prev.filter((item) => item.draft_id !== draftId));
    if (activeDraftId === draftId) {
      handleStartFresh();
    }
  }

  function handleViewCreatedProject() {
    const created = runResult?.ok ? runResult.project_path : null;
    if (created) {
      setPendingViewPath(created);
    }
    handleSwitchView("projects");
    // The list may have been loaded before this project existed.
    void loadProjects(false, true);
  }

  // The jump to a new project's card waits until the loaded list contains it.
  useEffect(() => {
    if (!pendingViewPath || activeView !== "projects") return;
    const entry = findProjectByResultPath(projects, pendingViewPath);
    if (!entry) return;
    setPendingViewPath(null);
    setFocusCardSignal((prev) => ({
      path: entry.path,
      nonce: (prev?.nonce ?? 0) + 1,
    }));
  }, [pendingViewPath, activeView, projects]);

  function handleStartFresh() {
    setActiveTab("project");
    setActiveDraftId(null);
    setActiveRevision(0);
    setChangedFields([]);
    setDraft(createEmptyDraft(options, settings));
    setParentDir(options.defaults.target_parent || settings.project_root);
    setParentDirEdited(false);
    setExtraPkgInput("");
    setExtraPkgError(null);
    setUserPickedPackages([]);
    setAddonsFieldError(null);
    setFrontendAddonsFieldError(null);
    setDockerFieldErrors({});
    setStartError(null);
    setConflictNotice(null);
    setReadmeOpen(false);
    setRunResult(null);
    setResumeHubUser("");
    setResumeHubError(null);
    setReopenedAfterFolderCreated(false);
    setDroppedEquipmentNotice([]);
    setRestartedFromProjectName(null);
    setSavedPresetName(null);
    setSteps([]);
    setConsoleLines([]);
    setConsoleExpanded(false);
    setReviewRefreshNonce((n) => n + 1);
  }

  function handleBackToReview() {
    if (isRunning) return;
    // Contract D3: after a completed run, clear activeDraftId and per-project fields
    // so "New project with these settings" keeps equipment without triggering target.exists
    if (runResult?.ok) {
      setActiveDraftId(null);
      setActiveRevision(0);
      setChangedFields([]);
      setDraft((prev) => resetDraftForNextProject(prev));
      setReopenedAfterFolderCreated(false);
    }
    setRunResult(null);
    setResumeHubUser("");
    setResumeHubError(null);
    setStartError(null);
    setConsoleExpanded(false);
    // Contract D2: force fresh check_draft on return
    setReviewRefreshNonce((n) => n + 1);
  }

  async function handleSaveDraft(simulateConflict = false) {
    if (!activeDraftId || isDraftLocked || !canSendDraftToEngine(draft)) return;

    if (liveTauri) {
      try {
        const draftToSave = sanitizeDraftForEngine(draft);
        const res = await sendEngineRequest<{ revision: number }>(
          "update_draft",
          {
            draft_id: activeDraftId,
            base_revision: activeRevision,
            draft: draftToSave,
          }
        );
        setActiveRevision(res.revision);
        setConflictNotice(null);
        showToast(getUiText("header.draftSaved", lang, { rev: res.revision }));
      } catch (err) {
        const bErr = err as BridgeError;
        const detailsObj =
          bErr.details && typeof bErr.details === "object"
            ? (bErr.details as Record<string, unknown>)
            : {};
        if (
          bErr.code === "revision_conflict" &&
          bErr.current_draft &&
          typeof detailsObj.current_revision === "number"
        ) {
          setConflictNotice({
            message: tError("revision_conflict", lang, bErr.message),
            currentRevision: detailsObj.current_revision,
            currentDraft: bErr.current_draft,
          });
          return;
        }
        applyDockerFieldError(bErr);
        showToast(translateBridgeOrEngineError(bErr, lang));
      }
      return;
    }

    const res = updateMockDraft(
      activeDraftId,
      activeRevision,
      draft,
      simulateConflict
    );
    if (res.ok) {
      setActiveRevision(res.revision);
      setConflictNotice(null);
      showToast(getUiText("header.draftSaved", lang, { rev: res.revision }));
      return;
    }

    if (
      res.error.code === "revision_conflict" &&
      res.error.current_draft &&
      typeof res.error.details?.current_revision === "number"
    ) {
      setConflictNotice({
        message: tError("revision_conflict", lang, res.error.message),
        currentRevision: res.error.details.current_revision,
        currentDraft: res.error.current_draft,
      });
      return;
    }

    showToast(tError(res.error.code, lang, res.error.message));
  }

  const availableAddons = options.addons ?? [];
  const activeAddonIds = draft.template_options.addons ?? [];
  const activeAddonAutoPackages = useMemo(
    () => collectAutoPackages(activeAddonIds, availableAddons),
    [activeAddonIds, availableAddons]
  );

  const availableFrontendAddons = options.frontend_addons ?? [];
  const activeFrontendAddonIds = draft.template_options.frontend_addons ?? [];

  function handleToggleFrontendAddon(addonId: string) {
    if (isDraftLocked) return;
    setFrontendAddonsFieldError(null);
    setDraft((prev) => {
      const current = Array.isArray(prev.template_options.frontend_addons)
        ? prev.template_options.frontend_addons
        : [];
      const exists = current.includes(addonId);
      const nextRaw = exists
        ? current.filter((id) => id !== addonId)
        : [...current, addonId];
      const knownOrder = availableFrontendAddons
        .map((a) => a.id)
        .filter((id) => nextRaw.includes(id));
      const unknown = nextRaw.filter((id) => !knownOrder.includes(id));
      const nextFeAddons = Array.from(new Set([...knownOrder, ...unknown]));
      return {
        ...prev,
        template_options: {
          ...prev.template_options,
          frontend_addons: nextFeAddons,
        },
      };
    });
  }

  function handleToggleAddon(addonId: string) {
    if (isDraftLocked) return;
    setAddonsFieldError(null);
    setDraft((prev) => {
      const current = prev.template_options.addons ?? [];
      const exists = current.includes(addonId);
      const nextRaw = exists
        ? current.filter((id) => id !== addonId)
        : [...current, addonId];
      // Preserve canonical order from availableAddons, keeping any unknown IDs at the end
      const knownOrder = availableAddons
        .map((a) => a.id)
        .filter((id) => nextRaw.includes(id));
      const unknown = nextRaw.filter((id) => !knownOrder.includes(id));
      const nextAddons = [...knownOrder, ...unknown];
      const merged = mergeCatalogPackages(
        nextAddons,
        userPickedPackages,
        availableAddons
      );
      return {
        ...prev,
        template_options: {
          ...prev.template_options,
          addons: nextAddons,
        },
        catalog_packages: merged,
      };
    });
  }

  function handleLoadRecipe(recipe: Preset) {
    if (isDraftLocked) return;
    setAddonsFieldError(null);
    const defaultFw = getDefaultFrontendFramework(options);
    const presetEcosystems = getPresetEcosystems(recipe);
    const nextEcosystems =
      draft.ecosystems.length === 0 ||
      !presetFitsEcosystems(recipe, draft.ecosystems)
        ? presetEcosystems
        : draft.ecosystems;
    const pyOn = nextEcosystems.includes("python");
    const nextBackend = getActiveBackend(nextEcosystems);
    const prevBackend = getActiveBackend(draft.ecosystems);
    const feOn = nextEcosystems.includes("frontend");
    const recipeAddons = filterValidBackendAddonIds(
      recipe.settings.template_options.addons,
      nextBackend,
      options.addons ?? []
    );
    const filteredRecipeCatalog = filterValidCatalogPackageIds(
      recipe.settings.catalog_packages,
      nextBackend,
      options.catalog ?? []
    );
    const nextUserPicked = nextBackend
      ? deriveUserPickedPackages(
          filteredRecipeCatalog,
          recipeAddons,
          options.addons ?? []
        )
      : [];
    const mergedPkgs = nextBackend
      ? mergeCatalogPackages(recipeAddons, nextUserPicked, options.addons ?? [])
      : [];
    setUserPickedPackages(nextUserPicked);
    if (prevBackend !== nextBackend) {
      setExtraPkgInput("");
      setExtraPkgError(null);
    }
    setDraft((prev) => {
      const recipeTpl = structuredClone(recipe.settings.template_options);
      const resolvedFw = feOn
        ? recipeTpl.frontend_framework ||
          prev.template_options.frontend_framework ||
          defaultFw
        : null;
      const keepPrevExtras =
        nextBackend !== null && prevBackend === nextBackend;
      return sanitizeDraftForEngine({
        ...prev,
        ecosystems: nextEcosystems,
        based_on_preset: recipe.id,
        template_options: {
          ...recipeTpl,
          python_version: pyOn
            ? recipeTpl.python_version || options.defaults.python_version
            : null,
          addons: recipeAddons,
          frontend_framework: resolvedFw,
          frontend_addons: feOn
            ? filterValidFrontendAddonIds(
                recipeTpl.frontend_addons,
                resolvedFw,
                options.frontend_addons ?? []
              )
            : [],
        },
        catalog_packages: mergedPkgs,
        extra_packages: keepPrevExtras ? prev.extra_packages : [],
        suggested_extra_packages: keepPrevExtras
          ? prev.suggested_extra_packages
          : [],
        frontend_catalog_packages: feOn
          ? filterValidFrontendCatalogPackageIds(
              recipe.settings.frontend_catalog_packages,
              resolvedFw,
              options.catalog ?? []
            )
          : [],
        frontend_extra_packages:
          feOn && prev.ecosystems.includes("frontend")
            ? prev.frontend_extra_packages ?? []
            : [],
        folders: [...recipe.settings.folders],
      });
    });
  }

  function handleAddExtraPackage() {
    if (isDraftLocked) return;
    const currentBackend = getActiveBackend(draft);
    if (!currentBackend) return;
    const clean = extraPkgInput.trim();
    if (!clean) return;
    if (
      !validateExtraPackageSpec(clean, currentBackend) ||
      draft.extra_packages.length >= 20
    ) {
      setExtraPkgError(
        getUiText(
          `sec3.addExtraInvalid.${currentBackend}` as UiKey,
          lang
        )
      );
      return;
    }
    if (hasDuplicateExtraPackage(draft.extra_packages, clean, currentBackend)) {
      setExtraPkgError(getUiText("sec3.addExtraDuplicate", lang));
      return;
    }
    setExtraPkgError(null);
    setDraft((prev) => ({
      ...prev,
      extra_packages: [...prev.extra_packages, clean],
    }));
    setExtraPkgInput("");
    setPkgSuggestions([]);
    setPkgSuggestOpen(false);
    setPkgSuggestIndex(-1);
  }

  function applyPackageSuggestion(chosenName: string) {
    const currentBackend = getActiveBackend(draft) ?? "python";
    setExtraPkgInput((prev) =>
      replacePackageNameInSpec(prev, chosenName, currentBackend)
    );
    setExtraPkgError(null);
    setPkgSuggestions([]);
    setPkgSuggestOpen(false);
    setPkgSuggestIndex(-1);
  }

  function handleApplyPackageSuggestion(
    unknownPackage: string,
    chosenName: string
  ) {
    if (isDraftLocked) return;
    setDraft((prev) => {
      const currentBackend = getActiveBackend(prev) ?? "python";
      return {
        ...prev,
        extra_packages: applyDidYouMeanToExtraPackages(
          prev.extra_packages,
          unknownPackage,
          chosenName,
          currentBackend
        ),
      };
    });
  }

  function handleRemoveExtraPackage(pkgSpec: string) {
    if (isDraftLocked) return;
    setDraft((prev) => ({
      ...prev,
      extra_packages: prev.extra_packages.filter((p) => p !== pkgSpec),
    }));
  }

  function handleToggleFrontendCatalogPkg(id: string) {
    if (isDraftLocked) return;
    setDraft((prev) => {
      const current = prev.frontend_catalog_packages ?? [];
      const exists = current.includes(id);
      return {
        ...prev,
        frontend_catalog_packages: exists
          ? current.filter((p) => p !== id)
          : [...current, id],
      };
    });
  }

  function handleAddFrontendExtraPackage() {
    if (isDraftLocked || !hasFrontendEcosystem(draft)) return;
    const clean = feExtraPkgInput.trim();
    if (!clean) return;
    const currentExtras = draft.frontend_extra_packages ?? [];
    if (
      !validateExtraPackageSpec(clean, "node") ||
      currentExtras.length >= 20
    ) {
      setFeExtraPkgError(getUiText("sec3.addExtraInvalid.node", lang));
      return;
    }
    if (hasDuplicateExtraPackage(currentExtras, clean, "node")) {
      setFeExtraPkgError(getUiText("sec3.addExtraDuplicate", lang));
      return;
    }
    setFeExtraPkgError(null);
    setDraft((prev) => ({
      ...prev,
      frontend_extra_packages: [
        ...(prev.frontend_extra_packages ?? []),
        clean,
      ],
    }));
    setFeExtraPkgInput("");
    setFePkgSuggestions([]);
    setFePkgSuggestOpen(false);
    setFePkgSuggestIndex(-1);
  }

  function applyFrontendPackageSuggestion(chosenName: string) {
    setFeExtraPkgInput((prev) =>
      replacePackageNameInSpec(prev, chosenName, "node")
    );
    setFeExtraPkgError(null);
    setFePkgSuggestions([]);
    setFePkgSuggestOpen(false);
    setFePkgSuggestIndex(-1);
  }

  function handleApplyFrontendPackageSuggestion(
    unknownPackage: string,
    chosenName: string
  ) {
    if (isDraftLocked) return;
    setDraft((prev) => ({
      ...prev,
      frontend_extra_packages: applyDidYouMeanToExtraPackages(
        prev.frontend_extra_packages ?? [],
        unknownPackage,
        chosenName,
        "node"
      ),
    }));
  }

  function handleRemoveFrontendExtraPackage(pkgSpec: string) {
    if (isDraftLocked) return;
    setDraft((prev) => ({
      ...prev,
      frontend_extra_packages: (prev.frontend_extra_packages ?? []).filter(
        (p) => p !== pkgSpec
      ),
    }));
  }

  async function handleAllowSuggestedExtra(pkgName: string) {
    if (isDraftLocked) return;
    const nextDraft: Draft = {
      ...draft,
      suggested_extra_packages: draft.suggested_extra_packages.filter(
        (p) => p !== pkgName
      ),
      extra_packages: draft.extra_packages.includes(pkgName)
        ? draft.extra_packages
        : [...draft.extra_packages, pkgName],
    };
    setDraft(nextDraft);

    if (liveTauri && activeDraftId && canSendDraftToEngine(nextDraft)) {
      try {
        const res = await sendEngineRequest<{ revision: number }>(
          "update_draft",
          {
            draft_id: activeDraftId,
            base_revision: activeRevision,
            draft: sanitizeDraftForEngine(nextDraft),
          }
        );
        setActiveRevision(res.revision);
      } catch (err) {
        const bErr = err as BridgeError;
        const msg = translateBridgeOrEngineError(bErr, lang);
        const det = formatErrorDetails(bErr.details);
        setStartError(det ? `${msg} (${det})` : msg);
      }
    }
  }

  function handleToggleCatalogPkg(id: string) {
    if (isDraftLocked) return;
    if (activeAddonAutoPackages.includes(id)) return;
    const exists = userPickedPackages.includes(id);
    const nextUserPicked = exists
      ? userPickedPackages.filter((p) => p !== id)
      : [...userPickedPackages, id];
    setUserPickedPackages(nextUserPicked);
    setDraft((prev) => ({
      ...prev,
      catalog_packages: mergeCatalogPackages(
        prev.template_options.addons ?? [],
        nextUserPicked,
        availableAddons
      ),
    }));
  }

  function handleAddFolder() {
    if (isDraftLocked) return;
    const clean = folderInput.trim().replace(/^\/+|\/+$/g, "");
    if (!clean || draft.folders.includes(clean)) return;
    setDraft((prev) => ({ ...prev, folders: [...prev.folders, clean] }));
    setFolderInput("");
  }

  function handleRemoveFolder(folder: string) {
    if (isDraftLocked) return;
    setDraft((prev) => ({
      ...prev,
      folders: prev.folders.filter((f) => f !== folder),
    }));
  }

  function handleToggleApp(app: AppChoice) {
    if (isDraftLocked) return;
    setDraft((prev) => {
      const exists = prev.apps_to_open.includes(app);
      return {
        ...prev,
        apps_to_open: exists
          ? prev.apps_to_open.filter((a) => a !== app)
          : [...prev.apps_to_open, app],
      };
    });
  }

  function applyRunEvent(ev: RunEvent) {
    if (ev.type === "progress") {
      if (ev.steps) {
        setSteps(ev.steps);
      } else if (ev.step && ev.status) {
        setSteps((prev) =>
          prev.map((s) =>
            s.step === ev.step ? { ...s, status: ev.status! } : s
          )
        );
      }
    } else if (ev.type === "output") {
      setConsoleLines((prev) => [
        ...prev,
        {
          id: `${ev.id}-${prev.length}`,
          step: ev.step,
          stream: ev.stream,
          text: ev.text,
        },
      ]);
    }
  }

  const refreshOptionsAfterRun = useCallback(async () => {
    if (!liveTauri || engineStopped) return;
    try {
      const freshOpts = await sendEngineRequest<OptionsResponse>("get_options");
      if (freshOpts && Array.isArray(freshOpts.catalog)) {
        setOptions(freshOpts);
        if (freshOpts.defaults?.target_parent) {
          setParentDir(freshOpts.defaults.target_parent);
          setParentDirEdited(false);
        }
      }
    } catch {
      // Keep current options if refresh fails
    }
  }, [liveTauri, engineStopped]);

  async function handleGenerate() {
    if (isDraftLocked || !canSendDraftToEngine(draft)) return;
    setStartError(null);
    setSavedPresetName(null);
    setReopenedAfterFolderCreated(false);
    setConsoleExpanded(true);
    setIsRunning(true);
    setSteps([]);
    setConsoleLines([
      {
        id: "init-0",
        step: "rib",
        stream: "system",
        text: getUiText("run.startingGeneration", lang, { target: targetDir }),
      },
    ]);
    setRunResult(null);

    if (liveTauri) {
      try {
        const draftToRun = sanitizeDraftForEngine(draft);
        let draftIdToRun = activeDraftId;
        if (!draftIdToRun) {
          const saved = await sendEngineRequest<{
            draft_id: string;
            revision: number;
          }>("update_draft", { draft: draftToRun });
          draftIdToRun = saved.draft_id;
          setActiveDraftId(saved.draft_id);
          setActiveRevision(saved.revision);
        } else {
          const saved = await sendEngineRequest<{ revision: number }>(
            "update_draft",
            {
              draft_id: draftIdToRun,
              base_revision: activeRevision,
              draft: draftToRun,
            }
          );
          setActiveRevision(saved.revision);
        }
        const res = await sendEngineRequest<RunResult>(
          "generate",
          { draft_id: draftIdToRun, target_dir: targetDir },
          applyRunEvent
        );
        setRunResult(res);
        setResumeHubUser(draft.docker_hub_user);
        setResumeHubError(null);
        if (res.ok) {
          void refreshOptionsAfterRun();
          setProjectsLoadState("idle");
        }
      } catch (err) {
        const bErr = err as BridgeError;
        applyDockerFieldError(bErr);
        const translated = translateBridgeOrEngineError(bErr, lang);
        const detailStr = formatErrorDetails(bErr.details);
        const fullErr = detailStr ? `${translated} — ${detailStr}` : translated;
        // Contract D5: show error immediately above the console as well as in the console
        setStartError(fullErr);
        setConsoleLines((prev) => [
          ...prev,
          {
            id: `err-${prev.length}`,
            step: "rib",
            stream: "error",
            text: fullErr,
          },
        ]);
        // Pre-validate error leaves draft open (Contract 5.4)
      } finally {
        setIsRunning(false);
      }
      return;
    }

    const res = await runMockGenerate(mockRunMode, applyRunEvent, draft);
    setRunResult(res);
    setResumeHubUser(draft.docker_hub_user);
    setResumeHubError(null);
    setIsRunning(false);
  }

  function extractDockerHubResumeError(bErr: BridgeError): string | null {
    if (
      bErr.code !== "invalid_draft" ||
      !bErr.details ||
      typeof bErr.details !== "object" ||
      Array.isArray(bErr.details)
    ) {
      return null;
    }
    const det = bErr.details as {
      field?: unknown;
      reason?: unknown;
      reason_key?: unknown;
    };
    if (det.field !== "docker_hub_user") return null;
    const fallbackReason =
      typeof det.reason === "string" && det.reason.trim().length > 0
        ? det.reason
        : bErr.message;
    return typeof det.reason_key === "string" && det.reason_key.trim().length > 0
      ? tEngine(det.reason_key, undefined, lang, fallbackReason)
      : fallbackReason;
  }

  async function handleResume(dockerHubUserOverride?: string) {
    if (isRunning) return;
    const hasHubOverride = dockerHubUserOverride !== undefined;
    setStartError(null);
    setResumeHubError(null);
    setConsoleExpanded(true);
    setIsRunning(true);
    setConsoleLines((prev) => [
      ...prev,
      {
        id: `resume-${prev.length}`,
        step: "rib",
        stream: "system",
        text: "Resuming from last completed step ...",
      },
    ]);

    if (liveTauri && activeDraftId) {
      try {
        const payload = hasHubOverride
          ? {
              draft_id: activeDraftId,
              docker_hub_user: dockerHubUserOverride,
            }
          : { draft_id: activeDraftId };
        const res = await sendEngineRequest<RunResult>(
          "resume",
          payload,
          applyRunEvent
        );
        if (hasHubOverride) {
          setDraft((prev) => ({
            ...prev,
            docker_hub_user: dockerHubUserOverride.trim().toLowerCase(),
          }));
        }
        setRunResult(res);
        setResumeHubError(null);
        if (res.ok) {
          void refreshOptionsAfterRun();
          setProjectsLoadState("idle");
        }
      } catch (err) {
        const bErr = err as BridgeError;
        const hubErr = hasHubOverride ? extractDockerHubResumeError(bErr) : null;
        if (hubErr) {
          setResumeHubError(hubErr);
        } else {
          applyDockerFieldError(bErr);
          const translated = translateBridgeOrEngineError(bErr, lang);
          const detailStr = formatErrorDetails(bErr.details);
          const fullErr = detailStr ? `${translated} — ${detailStr}` : translated;
          setStartError(fullErr);
          setConsoleLines((prev) => [
            ...prev,
            {
              id: `err-${prev.length}`,
              step: "rib",
              stream: "error",
              text: fullErr,
            },
          ]);
        }
      } finally {
        setIsRunning(false);
      }
      return;
    }

    try {
      const res = await runMockResume(
        applyRunEvent,
        hasHubOverride ? { docker_hub_user: dockerHubUserOverride } : undefined,
        runResult,
        draft.docker_push
      );
      if (hasHubOverride) {
        setDraft((prev) => ({
          ...prev,
          docker_hub_user: dockerHubUserOverride.trim().toLowerCase(),
        }));
      }
      setRunResult(res);
      setResumeHubError(null);
    } catch (err) {
      const bErr = err as BridgeError;
      const hubErr = hasHubOverride ? extractDockerHubResumeError(bErr) : null;
      if (hubErr) {
        setResumeHubError(hubErr);
      } else {
        setStartError(translateBridgeOrEngineError(bErr, lang));
      }
    } finally {
      setIsRunning(false);
    }
  }

  async function handleReopenDraft() {
    if (isRunning) return;
    setStartError(null);
    setResumeHubError(null);

    try {
      const reopened: LoadedDraft =
        liveTauri && activeDraftId
          ? await sendEngineRequest<LoadedDraft>("reopen_draft", {
              draft_id: activeDraftId,
            })
          : reopenMockDraft(activeDraftId, draft, activeRevision, runResult);

      const defaultPy = options.defaults.python_version;
      const defaultFw = getDefaultFrontendFramework(options);
      const reopenedEco = normalizeEcosystems(
        reopened.draft.ecosystems,
        (reopened.draft as unknown as { ecosystem?: unknown }).ecosystem
      );
      const reopenedPyOn = reopenedEco.includes("python");
      const reopenedBackend = getActiveBackend(reopenedEco);
      const reopenedFeOn = reopenedEco.includes("frontend");
      const loadedPy = reopened.draft.template_options?.python_version;
      const loadedFw = reopened.draft.template_options?.frontend_framework;
      const reopenedAddons = filterValidBackendAddonIds(
        reopened.draft.template_options?.addons,
        reopenedBackend,
        options.addons ?? []
      );
      const reopenedCatalogRaw = filterValidCatalogPackageIds(
        reopened.draft.catalog_packages,
        reopenedBackend,
        options.catalog ?? []
      );
      const reopenedUserPicked = reopenedBackend
        ? deriveUserPickedPackages(
            reopenedCatalogRaw,
            reopenedAddons,
            options.addons ?? []
          )
        : [];
      const mergedCatalogPkgs = reopenedBackend
        ? mergeCatalogPackages(
            reopenedAddons,
            reopenedUserPicked,
            options.addons ?? []
          )
        : [];

      setActiveDraftId(reopened.draft_id);
      setActiveRevision(reopened.revision);
      setChangedFields(reopened.changed_fields ?? []);
      setUserPickedPackages(reopenedUserPicked);
      setAddonsFieldError(null);
      setDraft(
        sanitizeDraftForEngine(
          normalizeDraftDockerFields({
            ...reopened.draft,
            ecosystems: reopenedEco,
            template_options: {
              ...reopened.draft.template_options,
              python_version: reopenedPyOn
                ? typeof loadedPy === "string" && loadedPy.trim().length > 0
                  ? loadedPy
                  : defaultPy
                : null,
              addons: reopenedAddons,
              frontend_framework: reopenedFeOn
                ? typeof loadedFw === "string" && loadedFw.trim().length > 0
                  ? loadedFw
                  : defaultFw
                : null,
              frontend_addons: reopenedFeOn
                ? filterValidFrontendAddonIds(
                    reopened.draft.template_options?.frontend_addons,
                    typeof loadedFw === "string" && loadedFw.trim().length > 0
                      ? loadedFw
                      : defaultFw,
                    options.frontend_addons ?? []
                  )
                : [],
            },
            catalog_packages: mergedCatalogPkgs,
            extra_packages:
              reopenedBackend && Array.isArray(reopened.draft.extra_packages)
                ? reopened.draft.extra_packages
                : [],
            suggested_extra_packages:
              reopenedBackend &&
              Array.isArray(reopened.draft.suggested_extra_packages)
                ? reopened.draft.suggested_extra_packages
                : [],
            frontend_catalog_packages: reopenedFeOn
              ? filterValidFrontendCatalogPackageIds(
                  reopened.draft.frontend_catalog_packages,
                  typeof loadedFw === "string" && loadedFw.trim().length > 0
                    ? loadedFw
                    : defaultFw,
                  options.catalog ?? []
                )
              : [],
            frontend_extra_packages:
              reopenedFeOn &&
              Array.isArray(reopened.draft.frontend_extra_packages)
                ? reopened.draft.frontend_extra_packages
                : [],
            apps_to_open: Array.isArray(reopened.draft.apps_to_open)
              ? reopened.draft.apps_to_open.filter((a) => a !== "docker")
              : [],
          })
        )
      );
      const failedStep = runResult?.failed_step ?? null;
      const folderAlreadyCreated = Boolean(
        failedStep && FOLDER_CREATED_REOPENABLE_STEPS.has(failedStep)
      );
      setReopenedAfterFolderCreated(folderAlreadyCreated);
      setRunResult(null);
      setResumeHubUser("");
      setResumeHubError(null);
      setExtraPkgError(null);
      setDockerFieldErrors({});
      setConflictNotice(null);
      setConsoleExpanded(false);
      setReviewRefreshNonce((n) => n + 1);
    } catch (err) {
      const bErr = err as BridgeError;
      const translated = translateBridgeOrEngineError(bErr, lang);
      const detailStr = formatErrorDetails(bErr.details);
      const fullErr = detailStr ? `${translated} — ${detailStr}` : translated;
      setStartError(fullErr);
      setConsoleLines((prev) => [
        ...prev,
        {
          id: `err-${prev.length}`,
          step: "rib",
          stream: "error",
          text: fullErr,
        },
      ]);
    }
  }

  async function handleToggleChatReadsProjects(
    enabled: boolean
  ): Promise<{ ok: true } | { ok: false; error: string }> {
    const result = await applyChatReadsProjectsToggle(
      settings,
      enabled,
      async (next) => {
        if (liveTauri) {
          await sendEngineRequest("save_settings", { ...next });
        }
      },
      (err) => translateBridgeOrEngineError(err as BridgeError, lang)
    );
    if (!result.ok) {
      return { ok: false, error: result.errorMessage };
    }
    setSettings(result.settings);
    return { ok: true };
  }

  async function handleSaveSettings(next: AppSettings) {
    const reqSeq = ++saveSettingsSeqRef.current;
    const res = await applySaveSettingsFlow(
      settings,
      next,
      liveTauri,
      async (cleaned) => {
        await sendEngineRequest("save_settings", { ...cleaned });
      },
      () => sendEngineRequest<OptionsResponse>("get_options"),
      (err) => translateBridgeOrEngineError(err as BridgeError, lang)
    );
    if (!shouldApplySaveSettingsResult(reqSeq, saveSettingsSeqRef.current)) {
      return;
    }
    if (!res.saved) {
      if (res.errorMessage) showToast(res.errorMessage);
      return;
    }
    setSettings(res.cleaned);
    if (res.languageChanged) {
      setLang(res.cleaned.language);
    }
    if (res.freshOptions) {
      setOptions(res.freshOptions);
    }
    if (res.errorMessage) {
      showToast(res.errorMessage);
    }
    if (res.rootChanged) {
      const curInsideNewRoot = isPathInsideRoot(
        parentDir,
        res.nextDefaultParent
      );
      if (!parentDirEdited || !curInsideNewRoot) {
        setParentDir(res.nextDefaultParent);
        setParentDirEdited(false);
      }
      projectsLoadTrackerRef.current = invalidateProjectsLoad(
        projectsLoadTrackerRef.current,
        "idle"
      );
      setProjectsLoadState(projectsLoadTrackerRef.current.state);
    }
  }

  const triggerProjectUpdateChecks = useCallback(
    (nextProjects: ProjectEntry[]) => {
      const gen = updateCheckGenRef.current + 1;
      updateCheckGenRef.current = gen;
      setUpdateAvailableByPath({});
      void runSequentialProjectUpdateChecks(
        nextProjects,
        (project) =>
          liveTauri
            ? requestProjectUpdateCheck(project.path)
            : getMockProjectUpdateCheck(project),
        (path, value) => {
          setUpdateAvailableByPath((prev) => ({ ...prev, [path]: value }));
        },
        () => updateCheckGenRef.current !== gen
      );
    },
    [liveTauri]
  );

  const loadProjects = useCallback(
    async (bumpNonce = false, silent = false): Promise<ProjectEntry[] | null> => {
      const started = beginProjectsLoad(projectsLoadTrackerRef.current, silent);
      projectsLoadTrackerRef.current = started.tracker;
      const requestId = started.requestId;
      if (!silent) {
        setProjectsLoadState(started.tracker.state);
        setProjectsError(null);
        setProjectsInfoNotice(null);
      }
      try {
        const list = liveTauri
          ? (await sendEngineRequest<ListProjectsResponse>("list_projects"))
              ?.projects ?? []
          : getMockProjects();
        const safeList = Array.isArray(list) ? list : [];
        const done = completeProjectsLoad(
          projectsLoadTrackerRef.current,
          requestId,
          true,
          silent
        );
        projectsLoadTrackerRef.current = done.tracker;
        setProjectsLoadState(done.tracker.state);
        if (!done.applied) {
          return null;
        }
        setProjects(safeList);
        triggerProjectUpdateChecks(safeList);
        if (bumpNonce) {
          setProjectsRefreshNonce((n) => n + 1);
        }
        return safeList;
      } catch (err) {
        const done = completeProjectsLoad(
          projectsLoadTrackerRef.current,
          requestId,
          false,
          silent
        );
        projectsLoadTrackerRef.current = done.tracker;
        setProjectsLoadState(done.tracker.state);
        if (!done.applied) {
          return null;
        }
        setProjectsError(translateBridgeOrEngineError(err as BridgeError, lang));
        return null;
      }
    },
    [liveTauri, lang, triggerProjectUpdateChecks]
  );

  useEffect(() => {
    if (shouldAutoLoadProjects(activeView, projectsLoadState)) {
      void loadProjects(true);
    }
  }, [activeView, projectsLoadState, loadProjects]);

  function handleSwitchView(nextView: AppView) {
    if (nextView === "new" && projectsLoadState === "error") {
      setProjectsLoadState("idle");
    }
    if (nextView !== "new") {
      setRestartedFromProjectName(null);
    } else {
      setPendingViewPath(null);
    }
    setActiveView(nextView);
  }

  function handleNewProjectTabClick() {
    if (shouldResetOnNewProjectTab({ isRunning, runResult })) {
      handleStartFresh();
    }
    handleSwitchView("new");
  }

  useEffect(() => {
    if (
      activeView === "new" &&
      activeTab === "project" &&
      shouldFocusProjectNameRef.current
    ) {
      shouldFocusProjectNameRef.current = false;
      projectNameInputRef.current?.focus();
    }
  }, [activeView, activeTab, restartedFromProjectName]);

  const handleFetchProjectStatus = useCallback(
    async (path: string): Promise<ProjectGitStatus | null> => {
      try {
        if (liveTauri) {
          const res = await sendEngineRequest<GetProjectStatusResponse>(
            "get_project_status",
            { path }
          );
          return res?.git ?? null;
        }
        return await getMockProjectStatus(path);
      } catch {
        return null;
      }
    },
    [liveTauri]
  );

  const handleOpenProject = useCallback(
    async (
      path: string,
      apps?: AppChoice[]
    ): Promise<OpenProjectResponse> => {
      try {
        const res = liveTauri
          ? await sendEngineRequest<OpenProjectResponse>(
              "open_project",
              apps !== undefined ? { path, apps } : { path }
            )
          : openMockProject(path, apps);
        return {
          opened: Array.isArray(res?.opened) ? res.opened : [],
          failed: Array.isArray(res?.failed) ? res.failed : [],
        };
      } catch (err) {
        setProjectsError(translateBridgeOrEngineError(err as BridgeError, lang));
        return { opened: [], failed: [] };
      }
    },
    [liveTauri, lang]
  );

  const executeRestartLikeProject = useCallback(
    async (project: ProjectEntry) => {
      try {
        const res = liveTauri
          ? await sendEngineRequest<ProjectAsDraftResponse>(
              "project_as_draft",
              { path: project.path }
            )
          : getMockProjectAsDraft(project);
        const baseDraft = createEmptyDraft(options, settings);
        const nextDraft = applyProjectEquipmentToDraft(
          res.draft,
          baseDraft,
          options
        );
        const nextUserPicked = hasBackendEcosystem(nextDraft)
          ? deriveUserPickedPackages(
              nextDraft.catalog_packages,
              nextDraft.template_options.addons,
              options.addons ?? []
            )
          : [];
        setActiveTab("project");
        setActiveDraftId(null);
        setActiveRevision(0);
        setChangedFields([]);
        setUserPickedPackages(nextUserPicked);
        setDraft(nextDraft);
        setParentDir(options.defaults.target_parent || settings.project_root);
        setParentDirEdited(false);
        setExtraPkgInput("");
        setExtraPkgError(null);
        setAddonsFieldError(null);
        setFrontendAddonsFieldError(null);
        setDockerFieldErrors({});
        setStartError(null);
        setConflictNotice(null);
        setReadmeOpen(false);
        setRunResult(null);
        setResumeHubUser("");
        setResumeHubError(null);
        setReopenedAfterFolderCreated(false);
        setSavedPresetName(null);
        setSteps([]);
        setConsoleLines([]);
        setConsoleExpanded(false);
        setDroppedEquipmentNotice(
          Array.isArray(res.dropped) ? res.dropped : []
        );
        setRestartedFromProjectName(project.name);
        shouldFocusProjectNameRef.current = true;
        setReviewRefreshNonce((n) => n + 1);
        setActiveView("new");
      } catch (err) {
        setProjectsError(translateBridgeOrEngineError(err as BridgeError, lang));
      }
    },
    [liveTauri, options, settings, lang]
  );

  const handleRestartLikeProject = useCallback(
    async (project: ProjectEntry) => {
      const emptyDefaults = createEmptyDraft(options, settings);
      if (
        hasUnsavedFormChanges(
          draft,
          emptyDefaults,
          activeDraftId,
          parentDirEdited
        )
      ) {
        setConfirmDialog({ type: "restart_like_project", project });
        return;
      }
      await executeRestartLikeProject(project);
    },
    [
      draft,
      options,
      settings,
      activeDraftId,
      parentDirEdited,
      executeRestartLikeProject,
    ]
  );

  const handleAlreadyListedProject = useCallback(
    async (targetPath: string, fallbackFolderName: string) => {
      const beforeProjects = projects;
      const freshList = await loadProjects(false, true);
      const outcome = classifyAlreadyListedAfterReload(
        beforeProjects,
        freshList ?? beforeProjects,
        targetPath
      );
      if (outcome.kind === "newly_appeared") {
        setProjectsError(null);
        setProjectsInfoNotice(null);
        setFocusCardSignal((prev) => ({
          path: outcome.project.path,
          nonce: (prev?.nonce ?? 0) + 1,
        }));
        return;
      }
      if (outcome.kind === "already_visible") {
        setProjectsError(null);
        setProjectsInfoNotice({
          kind: "visible",
          projectName: outcome.project.name,
        });
        setFocusCardSignal((prev) => ({
          path: outcome.project.path,
          nonce: (prev?.nonce ?? 0) + 1,
        }));
        return;
      }
      if (outcome.kind === "hidden") {
        setProjectsError(null);
        setProjectsInfoNotice({
          kind: "hidden",
          projectName: outcome.project.name,
          path: outcome.project.path,
        });
        return;
      }
      setProjectsInfoNotice(null);
      setProjectsError(
        getUiText("projects.alreadyListedNamed", lang, {
          name: fallbackFolderName,
        })
      );
    },
    [loadProjects, projects, lang]
  );

  const handleAddProject = useCallback(async () => {
    setProjectsError(null);
    setProjectsInfoNotice(null);
    if (liveTauri) {
      const picked = await pickFolderNative(settings.project_root);
      if (!picked) return;
      try {
        const entry = await sendEngineRequest<ProjectEntry>("add_project", {
          path: picked,
        });
        projectsLoadTrackerRef.current = invalidateProjectsLoad(
          projectsLoadTrackerRef.current,
          "loaded"
        );
        setProjectsLoadState(projectsLoadTrackerRef.current.state);
        setProjects((prev) => upsertProjectInList(prev, entry));
        setFocusCardSignal((prev) => ({
          path: entry.path,
          nonce: (prev?.nonce ?? 0) + 1,
        }));
      } catch (err) {
        const bErr = err as BridgeError;
        if (bErr.code === "project_already_listed") {
          const detailsPath =
            bErr.details &&
            typeof bErr.details === "object" &&
            typeof (bErr.details as { path?: unknown }).path === "string"
              ? (bErr.details as { path: string }).path
              : picked;
          await handleAlreadyListedProject(
            detailsPath,
            getFolderNameFromPath(picked)
          );
        } else {
          setProjectsError(
            formatAddProjectError(bErr, lang, {
              tEngine,
              translateFallback: translateBridgeOrEngineError,
            })
          );
        }
      }
      return;
    }

    const res = addMockProject(projects);
    if (!res.ok) {
      if (res.error.code === "project_already_listed") {
        await handleAlreadyListedProject(
          res.error.path ?? "",
          res.error.name ?? ""
        );
      } else {
        setProjectsError(
          formatAddProjectError(
            {
              code: res.error.code,
              message: res.error.message,
              details: res.error.details ?? {},
            },
            lang,
            {
              tEngine,
              translateFallback: translateBridgeOrEngineError,
            }
          )
        );
      }
      return;
    }
    projectsLoadTrackerRef.current = invalidateProjectsLoad(
      projectsLoadTrackerRef.current,
      "loaded"
    );
    setProjectsLoadState(projectsLoadTrackerRef.current.state);
    setProjects((prev) => upsertProjectInList(prev, res.project));
    setFocusCardSignal((prev) => ({
      path: res.project.path,
      nonce: (prev?.nonce ?? 0) + 1,
    }));
  }, [
    liveTauri,
    settings.project_root,
    projects,
    lang,
    handleAlreadyListedProject,
  ]);

  const handleToggleProjectHidden = useCallback(
    async (path: string, hidden: boolean) => {
      setProjectsError(null);
      try {
        const entry = liveTauri
          ? await sendEngineRequest<ProjectEntry>("hide_project", {
              path,
              hidden,
            })
          : hideMockProject(projects, path, hidden);
        projectsLoadTrackerRef.current = invalidateProjectsLoad(
          projectsLoadTrackerRef.current,
          "loaded"
        );
        setProjectsLoadState(projectsLoadTrackerRef.current.state);
        setProjects((prev) => upsertProjectInList(prev, entry));
      } catch (err) {
        setProjectsError(translateBridgeOrEngineError(err as BridgeError, lang));
      }
    },
    [liveTauri, projects, lang]
  );

  const formatRefitError = useCallback(
    (bErr: BridgeError): string => {
      const details =
        bErr.details &&
        typeof bErr.details === "object" &&
        !Array.isArray(bErr.details)
          ? (bErr.details as Record<string, unknown>)
          : {};
      if (bErr.code === "step_failed") {
        const stepName =
          typeof details.step === "string" && details.step.trim().length > 0
            ? details.step
            : "refit";
        if (details.rolled_back === true) {
          return getUiText("refit.rolledBackTrue", lang, { step: stepName });
        }
        if (details.rolled_back === false) {
          return getUiText("refit.rolledBackFalse", lang, { step: stepName });
        }
      }
      if (bErr.code === "file_changed") {
        const baseMsg = translateBridgeOrEngineError(bErr, lang);
        const changedPath =
          typeof details.path === "string" && details.path.trim().length > 0
            ? details.path
            : null;
        return changedPath ? `${baseMsg} (${changedPath})` : baseMsg;
      }
      if (bErr.code === "diff_not_possible" || bErr.code === "refit_blocked") {
        const reason =
          typeof details.reason === "string" ? details.reason : null;
        const reasonKey = getRefitReasonKey(reason);
        const reasonText = reasonKey
          ? getUiText(reasonKey as UiKey, lang)
          : translateBridgeOrEngineError(bErr, lang);
        if (
          reason === "options_not_supported" &&
          Array.isArray(details.dropped) &&
          details.dropped.length > 0
        ) {
          const droppedText = (details.dropped as ProjectAsDraftDroppedItem[])
            .map(formatDroppedItem)
            .join("; ");
          return `${reasonText} (${droppedText})`;
        }
        if (
          reason === "already_enabled" &&
          Array.isArray(details.options) &&
          details.options.length > 0
        ) {
          return `${reasonText} (${(details.options as string[]).join(", ")})`;
        }
        return reasonText;
      }
      return translateBridgeOrEngineError(bErr, lang);
    },
    [lang]
  );

  const handleCompareTemplate = useCallback(
    async (project: ProjectEntry) => {
      if (project.manifest_state !== "ok") return;
      setCardErrorsByPath((prev) => {
        if (!(project.path in prev)) return prev;
        const copy = { ...prev };
        delete copy[project.path];
        return copy;
      });
      setDiffModal({ project, loading: true, diff: null, error: null });
      try {
        const diff = liveTauri
          ? await requestProjectTemplateDiff(project.path)
          : await getMockProjectTemplateDiff(project);
        setDiffModal((prev) =>
          prev && prev.project.path === project.path
            ? { ...prev, loading: false, diff, error: null }
            : prev
        );
      } catch (err) {
        const msg = formatRefitError(err as BridgeError);
        setDiffModal((prev) =>
          prev && prev.project.path === project.path
            ? { ...prev, loading: false, diff: null, error: msg }
            : prev
        );
      }
    },
    [liveTauri, formatRefitError]
  );

  const handleOpenAddOptions = useCallback((project: ProjectEntry) => {
    if (project.manifest_state !== "ok") return;
    setDiffModal(null);
    setCardErrorsByPath((prev) => {
      if (!(project.path in prev)) return prev;
      const copy = { ...prev };
      delete copy[project.path];
      return copy;
    });
    setAddOptionsModal({
      project,
      running: false,
      result: null,
      error: null,
    });
  }, []);

  const handleOpenUpdateFromTemplate = useCallback((project: ProjectEntry) => {
    if (project.manifest_state !== "ok") return;
    setDiffModal(null);
    setUpdateModal({
      project,
      running: false,
      result: null,
      error: null,
      fileChanged: false,
    });
  }, []);

  const handleFetchUpdatePreview = useCallback(
    async (
      project: ProjectEntry,
      files?: string[]
    ): Promise<ProjectUpdatePreviewResponse> => {
      try {
        return liveTauri
          ? await requestProjectUpdatePreview(project.path, files)
          : await getMockProjectUpdatePreview(project, files);
      } catch (err) {
        throw new Error(formatRefitError(err as BridgeError));
      }
    },
    [liveTauri, formatRefitError]
  );

  const applyRefitRunEvent = useCallback((ev: RunEvent) => {
    if (ev.type === "progress") {
      if (ev.steps) {
        setRefitSteps(ev.steps);
      } else if (ev.step && ev.status) {
        setRefitSteps((prev) =>
          prev.map((s) =>
            s.step === ev.step ? { ...s, status: ev.status! } : s
          )
        );
      }
    } else if (ev.type === "output") {
      setRefitConsoleLines((prev) => [
        ...prev,
        {
          id: `refit-${ev.id}-${prev.length}`,
          step: ev.step,
          stream: ev.stream,
          text: ev.text,
        },
      ]);
    }
  }, []);

  const handleRunUpdateFromTemplate = useCallback(
    async (project: ProjectEntry, files: string[]) => {
      if (isRunning || refitRunning) return;
      setRefitRunning(true);
      setRefitRunKind("update");
      setRefitSteps([]);
      setRefitConsoleLines([]);
      setConsoleExpanded(true);
      setUpdateModal((prev) =>
        prev && prev.project.path === project.path
          ? { ...prev, running: true, error: null, fileChanged: false }
          : prev
      );
      try {
        const res = liveTauri
          ? await requestUpdateFromTemplate(
              project.path,
              files,
              true,
              applyRefitRunEvent
            )
          : await runMockUpdateFromTemplate(project, files, applyRefitRunEvent);
        setUpdateModal((prev) =>
          prev && prev.project.path === project.path
            ? { ...prev, running: false, result: res, error: null, fileChanged: false }
            : prev
        );
        setStatusReloadSignal((prev) => ({
          path: project.path,
          nonce: (prev?.nonce ?? 0) + 1,
        }));
        void loadProjects(false, true);
      } catch (err) {
        const bErr = err as BridgeError;
        const msg = formatRefitError(bErr);
        setRefitConsoleLines((prev) => [
          ...prev,
          {
            id: `update-err-${prev.length}`,
            step: "rib",
            stream: "error",
            text: msg,
          },
        ]);
        setUpdateModal((prev) =>
          prev && prev.project.path === project.path
            ? {
                ...prev,
                running: false,
                error: msg,
                fileChanged: bErr.code === "file_changed",
              }
            : prev
        );
      } finally {
        setRefitRunning(false);
      }
    },
    [
      isRunning,
      refitRunning,
      liveTauri,
      formatRefitError,
      applyRefitRunEvent,
      loadProjects,
    ]
  );

  const formatPublishError = useCallback(
    (err: BridgeError): PublishRunError =>
      parsePublishBridgeError(err, lang, {
        getUiText: (key, l) => getUiText(key as UiKey, l),
        translateFallback: (e, l) =>
          translateBridgeOrEngineError(e as BridgeError, l),
        tEngine,
      }),
    [lang]
  );

  const handleOpenCommit = useCallback(
    (project: ProjectEntry, isDefaultBranch?: boolean | null) => {
      setPublishModal({
        project,
        initialMode: "commit",
        initialIsDefaultBranch: isDefaultBranch ?? null,
        running: false,
        unlinking: false,
        unlinkError: null,
        commitResult: null,
        commitError: null,
        pushResult: null,
        pushError: null,
      });
    },
    []
  );

  const handleOpenPush = useCallback((project: ProjectEntry) => {
    setPublishModal({
      project,
      initialMode: "push",
      running: false,
      unlinking: false,
      unlinkError: null,
      commitResult: null,
      commitError: null,
      pushResult: null,
      pushError: null,
    });
  }, []);

  const handleFetchCommitPreview = useCallback(
    async (project: ProjectEntry): Promise<ProjectCommitPreviewResponse> => {
      try {
        return liveTauri
          ? await requestProjectCommitPreview(project.path)
          : await getMockProjectCommitPreview(project);
      } catch (err) {
        throw new Error(formatPublishError(err as BridgeError).message);
      }
    },
    [liveTauri, formatPublishError]
  );

  const handleFetchPushPreview = useCallback(
    async (project: ProjectEntry): Promise<ProjectPushPreviewResponse> => {
      try {
        return liveTauri
          ? await requestProjectPushPreview(project.path)
          : await getMockProjectPushPreview(project);
      } catch (err) {
        throw new Error(formatPublishError(err as BridgeError).message);
      }
    },
    [liveTauri, formatPublishError]
  );

  const handleRunCommitProject = useCallback(
    async (project: ProjectEntry, files: string[], message: string) => {
      if (isRunning || refitRunning) return;
      setRefitRunning(true);
      setRefitRunKind(null);
      setRefitSteps([]);
      setRefitConsoleLines([]);
      setConsoleExpanded(true);
      setPublishModal((prev) =>
        prev && prev.project.path === project.path
          ? { ...prev, running: true, commitError: null }
          : prev
      );
      try {
        const res = liveTauri
          ? await requestCommitProject(
              project.path,
              files,
              message,
              applyRefitRunEvent
            )
          : await runMockCommitProject(
              project,
              files,
              message,
              applyRefitRunEvent
            );
        setPublishModal((prev) =>
          prev && prev.project.path === project.path
            ? { ...prev, running: false, commitResult: res, commitError: null }
            : prev
        );
        setStatusReloadSignal((prev) => ({
          path: project.path,
          nonce: (prev?.nonce ?? 0) + 1,
        }));
      } catch (err) {
        const parsed = formatPublishError(err as BridgeError);
        setRefitConsoleLines((prev) => [
          ...prev,
          {
            id: `commit-err-${prev.length}`,
            step: "commit",
            stream: "error",
            text: parsed.message,
          },
        ]);
        setPublishModal((prev) =>
          prev && prev.project.path === project.path
            ? { ...prev, running: false, commitError: parsed }
            : prev
        );
      } finally {
        setRefitRunning(false);
      }
    },
    [
      isRunning,
      refitRunning,
      liveTauri,
      applyRefitRunEvent,
      formatPublishError,
    ]
  );

  const handleRunPushProject = useCallback(
    async (project: ProjectEntry) => {
      if (isRunning || refitRunning) return;
      setRefitRunning(true);
      setRefitRunKind(null);
      setRefitSteps([]);
      setRefitConsoleLines([]);
      setConsoleExpanded(true);
      setPublishModal((prev) =>
        prev && prev.project.path === project.path
          ? { ...prev, running: true, pushError: null }
          : prev
      );
      try {
        const res = liveTauri
          ? await requestPushProject(project.path, applyRefitRunEvent)
          : await runMockPushProject(project, applyRefitRunEvent);
        setPublishModal((prev) =>
          prev && prev.project.path === project.path
            ? { ...prev, running: false, pushResult: res, pushError: null }
            : prev
        );
        setStatusReloadSignal((prev) => ({
          path: project.path,
          nonce: (prev?.nonce ?? 0) + 1,
        }));
      } catch (err) {
        const parsed = formatPublishError(err as BridgeError);
        setRefitConsoleLines((prev) => [
          ...prev,
          {
            id: `push-err-${prev.length}`,
            step: "push",
            stream: "error",
            text: parsed.message,
          },
        ]);
        setPublishModal((prev) =>
          prev && prev.project.path === project.path
            ? { ...prev, running: false, pushError: parsed }
            : prev
        );
      } finally {
        setRefitRunning(false);
      }
    },
    [
      isRunning,
      refitRunning,
      liveTauri,
      applyRefitRunEvent,
      formatPublishError,
    ]
  );

  const handleOpenCreateGithub = useCallback((project: ProjectEntry) => {
    setGithubRepoModal({
      project,
      running: false,
      result: null,
      error: null,
    });
  }, []);

  const handleOpenUpdateUrl = useCallback(
    (url: string) => {
      if (isTauriRuntime()) {
        void openExternalLink(url).catch(() => {
          showToast(getUiText("link.openFailed", lang));
        });
      } else {
        window.open(url, "_blank", "noopener,noreferrer");
      }
    },
    [lang]
  );

  const handleDismissUpdate = useCallback(async () => {
    if (!updateInfo?.latest || dismissingUpdate) return;
    const targetVersion = updateInfo.latest;
    setDismissingUpdate(true);
    try {
      if (liveTauri) {
        await requestDismissUpdate(targetVersion);
      } else {
        await runMockDismissUpdate(targetVersion);
      }
      setUpdateInfo(null);
    } catch (err) {
      showToast(translateBridgeOrEngineError(err as BridgeError, lang));
    } finally {
      setDismissingUpdate(false);
    }
  }, [updateInfo, dismissingUpdate, liveTauri, lang]);

  useEffect(() => {
    let cancelled = false;
    if (!liveTauri) {
      setAppUpdateSupported(true);
      return;
    }
    void isAppUpdateSupported().then((ok) => {
      if (!cancelled) setAppUpdateSupported(ok);
    });
    return () => {
      cancelled = true;
    };
  }, [liveTauri]);

  const selfUpdateLocked = isSelfUpdateLocked({
    isRunning,
    refitRunning,
    addOptionsRunning: Boolean(addOptionsModal?.running),
    updateFromTemplateRunning: Boolean(updateModal?.running),
    publishRunning: Boolean(publishModal?.running),
    githubRepoRunning: Boolean(githubRepoModal?.running),
    dockerUploadRunning: Boolean(dockerUploadModal?.running),
    pullRequestRunning: Boolean(pullRequestModal?.running),
    mergeRunning: Boolean(mergeModal?.running),
    checkProjectRunning: Boolean(checkProjectModal?.running),
  });

  const handleDownloadAppUpdate = useCallback(async () => {
    if (selfUpdateLocked) return;
    if (
      appUpdateState.status === "downloading" ||
      appUpdateState.status === "applying"
    ) {
      return;
    }
    setAppUpdateState({ status: "downloading", progress: null });
    try {
      const version = liveTauri
        ? await downloadAppUpdate((progress) =>
            setAppUpdateState({ status: "downloading", progress })
          )
        : await mockDownloadAppUpdate(
            (progress) => setAppUpdateState({ status: "downloading", progress }),
            typeof window !== "undefined" &&
              new URLSearchParams(window.location.search).get(
                "mock_update_fail"
              ) === "1"
          );
      setAppUpdateState({ status: "ready", version });
    } catch (err) {
      const code =
        typeof err === "string"
          ? err
          : err instanceof Error
            ? err.message
            : "unknown";
      setAppUpdateState({ status: "error", code });
    }
  }, [selfUpdateLocked, appUpdateState.status, liveTauri]);

  const handleApplyAppUpdate = useCallback(async () => {
    if (selfUpdateLocked) return;
    if (appUpdateState.status !== "ready") return;
    const readyVersion = appUpdateState.version;
    if (!liveTauri) {
      setAppUpdateState({ status: "mock_restarted", version: readyVersion });
      return;
    }
    setAppUpdateState({ status: "applying", version: readyVersion });
    try {
      await applyAppUpdate();
    } catch (err) {
      const code =
        typeof err === "string"
          ? err
          : err instanceof Error
            ? err.message
            : "unknown";
      setAppUpdateState({ status: "error", code });
    }
  }, [selfUpdateLocked, appUpdateState, liveTauri]);

  const handleManualCheckUpdate = useCallback(async (): Promise<CheckUpdateResponse> => {
    const res = liveTauri
      ? await requestCheckUpdate(true)
      : await getMockCheckUpdate(true);
    if (shouldShowUpdateBanner(res, true)) {
      setUpdateInfo({ ...res, dismissed: false });
    }
    return res;
  }, [liveTauri]);

  useEffect(() => {
    if (liveTauri || !settings.check_updates) return;
    let cancelled = false;
    void getMockCheckUpdate(false)
      .then((res) => {
        if (!cancelled && shouldShowUpdateNotice(res)) {
          setUpdateInfo(res);
        }
      })
      .catch(() => {
        // Silent in mock mode too
      });
    return () => {
      cancelled = true;
    };
  }, [liveTauri, settings.check_updates]);

  const handleUnlinkRemoteFromCard = useCallback(
    async (project: ProjectEntry) => {
      if (isRunning || refitRunning) return;
      try {
        if (liveTauri) {
          await requestUnlinkRemote(project.path);
          void loadProjects(false, true);
        } else {
          await unlinkMockRemote(project);
        }
        setStatusReloadSignal((prev) => ({
          path: project.path,
          nonce: (prev?.nonce ?? 0) + 1,
        }));
      } catch (err) {
        const msg = translateBridgeOrEngineError(err as BridgeError, lang);
        setCardErrorsByPath((prev) => ({ ...prev, [project.path]: msg }));
      }
    },
    [isRunning, refitRunning, liveTauri, lang, loadProjects]
  );

  const handleUnlinkDockerHubFromCard = useCallback(
    async (project: ProjectEntry) => {
      if (isRunning || refitRunning) return;
      try {
        if (liveTauri) {
          await requestUnlinkDockerHub(project.path);
          void loadProjects(false, true);
        } else {
          await unlinkMockDockerHub(project);
          setProjects((prev) =>
            prev.map((p) =>
              p.path === project.path ? { ...p, docker_hub_urls: [] } : p
            )
          );
        }
      } catch (err) {
        const msg = translateBridgeOrEngineError(err as BridgeError, lang);
        setCardErrorsByPath((prev) => ({ ...prev, [project.path]: msg }));
      }
    },
    [isRunning, refitRunning, liveTauri, lang, loadProjects]
  );

  const handleOpenDockerUpload = useCallback((project: ProjectEntry) => {
    setDockerUploadModal({
      project,
      running: false,
      steps: [],
      outputLines: [],
      result: null,
      error: null,
    });
  }, []);

  const handleFetchDockerPreview = useCallback(
    async (project: ProjectEntry): Promise<ProjectDockerPreviewResponse> => {
      if (liveTauri) {
        return requestProjectDockerPreview(project.path);
      }
      return getMockProjectDockerPreview(project.path);
    },
    [liveTauri]
  );

  const handleRunDockerUpload = useCallback(
    async (project: ProjectEntry, dockerHubUser: string) => {
      if (isRunning || refitRunning) return;
      setRefitRunning(true);
      setDockerUploadModal((prev) =>
        prev && prev.project.path === project.path
          ? {
              ...prev,
              running: true,
              steps: [
                { step: "check_state", status: "pending" },
                { step: "build_docker_image", status: "pending" },
                { step: "push_docker_image", status: "pending" },
              ],
              outputLines: [],
              result: null,
              error: null,
            }
          : prev
      );
      const onDockerEvent = (ev: RunEvent) => {
        setDockerUploadModal((prev) => {
          if (!prev || prev.project.path !== project.path) return prev;
          if (ev.type === "progress") {
            if (Array.isArray(ev.steps)) {
              return {
                ...prev,
                steps: ev.steps.map((s) => ({
                  step: s.step,
                  status: s.status,
                })),
              };
            }
            if (ev.step && ev.status) {
              const found = prev.steps.some((s) => s.step === ev.step);
              const nextSteps = found
                ? prev.steps.map((s) =>
                    s.step === ev.step ? { ...s, status: ev.status! } : s
                  )
                : [...prev.steps, { step: ev.step, status: ev.status }];
              return { ...prev, steps: nextSteps };
            }
          }
          if (ev.type === "output" && typeof ev.text === "string") {
            const nextLines = [
              ...prev.outputLines,
              {
                id: `dk-${prev.outputLines.length}`,
                text: ev.text,
                stream: ev.stream ?? "stdout",
              },
            ].slice(-300);
            return { ...prev, outputLines: nextLines };
          }
          return prev;
        });
      };
      try {
        const res = liveTauri
          ? await requestPushDockerProject(
              project.path,
              dockerHubUser,
              onDockerEvent
            )
          : await runMockPushDockerProject(
              project,
              dockerHubUser,
              onDockerEvent
            );
        setDockerUploadModal((prev) =>
          prev && prev.project.path === project.path
            ? { ...prev, running: false, result: res, error: null }
            : prev
        );
        if (liveTauri) {
          void loadProjects(false, true);
        }
      } catch (err) {
        const bErr = err as BridgeError;
        const details =
          bErr.details && typeof bErr.details === "object"
            ? (bErr.details as Record<string, unknown>)
            : null;
        const rawOutput = details?.output;
        const outputArr = Array.isArray(rawOutput)
          ? rawOutput.map((line) => String(line))
          : typeof rawOutput === "string" && rawOutput.trim()
            ? rawOutput.split("\n")
            : undefined;
        const missingArr = Array.isArray(details?.missing)
          ? details.missing.map((m) => String(m))
          : undefined;
        const parsedError: DockerUploadRunError = {
          code: bErr.code,
          message:
            tError(bErr.code, lang, bErr.message) || bErr.message || "Error",
          reason:
            typeof details?.reason === "string" ? details.reason : undefined,
          missing: missingArr,
          step: typeof details?.step === "string" ? details.step : undefined,
          field: typeof details?.field === "string" ? details.field : undefined,
          output: outputArr,
        };
        setDockerUploadModal((prev) =>
          prev && prev.project.path === project.path
            ? { ...prev, running: false, error: parsedError }
            : prev
        );
      } finally {
        setRefitRunning(false);
      }
    },
    [isRunning, refitRunning, liveTauri, lang]
  );

  const handleRunCheckProject = useCallback(
    async (project: ProjectEntry) => {
      if (isRunning || refitRunning) return;
      setRefitRunning(true);
      setCheckProjectModal({
        project,
        running: true,
        outputLines: [],
        result: null,
        error: null,
      });
      const onCheckEvent = (ev: RunEvent) => {
        if (ev.type === "output") {
          setCheckProjectModal((prev) =>
            prev && prev.project.path === project.path
              ? {
                  ...prev,
                  outputLines: [
                    ...prev.outputLines,
                    {
                      id: `chk-${prev.outputLines.length}`,
                      text: ev.text,
                      stream: ev.stream,
                    },
                  ],
                }
              : prev
          );
        }
      };
      try {
        const res = liveTauri
          ? await requestCheckProject(project.path, onCheckEvent)
          : await runMockCheckProject(project, onCheckEvent);
        setCheckProjectModal((prev) =>
          prev && prev.project.path === project.path
            ? { ...prev, running: false, result: res, error: null }
            : prev
        );
      } catch (err) {
        const bErr = err as BridgeError;
        const msg =
          tError(bErr.code, lang, bErr.message) || bErr.message || "Error";
        setCheckProjectModal((prev) =>
          prev && prev.project.path === project.path
            ? { ...prev, running: false, error: msg }
            : prev
        );
      } finally {
        setRefitRunning(false);
      }
    },
    [isRunning, refitRunning, liveTauri, lang]
  );

  const handleOpenCreatePr = useCallback((project: ProjectEntry) => {
    setPullRequestModal({
      project,
      running: false,
      outputLines: [],
      result: null,
      error: null,
    });
  }, []);

  const handleOpenBranches = useCallback((project: ProjectEntry) => {
    setBranchesModal({ project, reloadNonce: 0 });
  }, []);

  const notifyBranchesChildClosed = useCallback((projectPath: string) => {
    setBranchesModal((prev) =>
      prev && prev.project.path === projectPath
        ? { ...prev, reloadNonce: prev.reloadNonce + 1 }
        : prev
    );
    setStatusReloadSignal((prev) => ({
      path: projectPath,
      nonce: (prev?.nonce ?? 0) + 1,
    }));
  }, []);

  const handleFetchBranches = useCallback(
    async (project: ProjectEntry): Promise<ListBranchesResponse> => {
      return liveTauri
        ? requestListBranches(project.path)
        : getMockBranches(project);
    },
    [liveTauri]
  );

  const handleSwitchBranch = useCallback(
    async (
      project: ProjectEntry,
      branch: string
    ): Promise<SwitchBranchResponse> => {
      const res = liveTauri
        ? await requestSwitchBranch(project.path, branch)
        : await switchMockBranch(project, branch);
      setStatusReloadSignal((prev) => ({
        path: project.path,
        nonce: (prev?.nonce ?? 0) + 1,
      }));
      return res;
    },
    [liveTauri]
  );

  const handleCleanupBranch = useCallback(
    async (
      project: ProjectEntry,
      branch: string
    ): Promise<CleanupBranchResponse> => {
      const res = liveTauri
        ? await requestCleanupBranch(project.path, branch)
        : await cleanupMockBranch(project, branch);
      setStatusReloadSignal((prev) => ({
        path: project.path,
        nonce: (prev?.nonce ?? 0) + 1,
      }));
      return res;
    },
    [liveTauri]
  );

  const handleOpenMergeIntoDefault = useCallback(
    (project: ProjectEntry, branch?: string | null) => {
      setMergeModal({
        project,
        branch: branch ?? null,
        running: false,
        outputLines: [],
        result: null,
        error: null,
      });
    },
    []
  );

  const handleFetchMergePreview = useCallback(
    async (
      project: ProjectEntry,
      branch?: string | null
    ): Promise<ProjectMergePreviewResponse> => {
      return liveTauri
        ? requestProjectMergePreview(project.path, branch ?? undefined)
        : getMockMergePreview(project);
    },
    [liveTauri]
  );

  const handleRunMergeIntoDefault = useCallback(
    async (project: ProjectEntry, branch?: string | null) => {
      if (isRunning || refitRunning) return;
      setRefitRunning(true);
      setMergeModal((prev) =>
        prev && prev.project.path === project.path
          ? { ...prev, running: true, outputLines: [], error: null }
          : prev
      );
      const onMergeEvent = (ev: RunEvent) => {
        if (ev.type === "output") {
          setMergeModal((prev) =>
            prev && prev.project.path === project.path
              ? {
                  ...prev,
                  outputLines: [
                    ...prev.outputLines,
                    {
                      id: `merge-${prev.outputLines.length}`,
                      text: ev.text,
                      stream: ev.stream,
                    },
                  ],
                }
              : prev
          );
        }
      };
      try {
        const res = liveTauri
          ? await requestMergeIntoDefault(
              project.path,
              onMergeEvent,
              branch ?? undefined
            )
          : await mergeMockIntoDefault(project);
        setMergeModal((prev) =>
          prev && prev.project.path === project.path
            ? { ...prev, running: false, result: res, error: null }
            : prev
        );
        setBranchesModal((prev) =>
          prev && prev.project.path === project.path
            ? { ...prev, reloadNonce: prev.reloadNonce + 1 }
            : prev
        );
        setStatusReloadSignal((prev) => ({
          path: project.path,
          nonce: (prev?.nonce ?? 0) + 1,
        }));
      } catch (err) {
        const bErr = err as BridgeError;
        const details =
          bErr.details && typeof bErr.details === "object"
            ? (bErr.details as Record<string, unknown>)
            : null;
        const rawOutput = details?.output;
        const outputArr = Array.isArray(rawOutput)
          ? rawOutput.map((line) => String(line))
          : typeof rawOutput === "string" && rawOutput.trim()
            ? rawOutput.split("\n")
            : undefined;
        const parsedError: MergeRunError = {
          code: bErr.code,
          reason:
            typeof details?.reason === "string" ? details.reason : undefined,
          message:
            tError(bErr.code, lang, bErr.message) || bErr.message || "Error",
          output: outputArr,
        };
        setMergeModal((prev) =>
          prev && prev.project.path === project.path
            ? { ...prev, running: false, error: parsedError }
            : prev
        );
      } finally {
        setRefitRunning(false);
      }
    },
    [isRunning, refitRunning, liveTauri, lang]
  );

  const handleFetchPrPreview = useCallback(
    async (project: ProjectEntry): Promise<ProjectPrPreviewResponse> => {
      return liveTauri
        ? requestProjectPrPreview(project.path)
        : getMockProjectPrPreview(project);
    },
    [liveTauri]
  );

  const handleRunCreatePullRequest = useCallback(
    async (project: ProjectEntry, payload: CreatePullRequestPayload) => {
      if (isRunning || refitRunning) return;
      setRefitRunning(true);
      setPullRequestModal((prev) =>
        prev && prev.project.path === project.path
          ? { ...prev, running: true, outputLines: [], error: null }
          : prev
      );
      const onPrEvent = (ev: RunEvent) => {
        if (ev.type === "output") {
          setPullRequestModal((prev) =>
            prev && prev.project.path === project.path
              ? {
                  ...prev,
                  outputLines: [
                    ...prev.outputLines,
                    {
                      id: `pr-${prev.outputLines.length}`,
                      text: ev.text,
                      stream: ev.stream,
                    },
                  ],
                }
              : prev
          );
        }
      };
      try {
        const res = liveTauri
          ? await requestCreatePullRequest(payload, onPrEvent)
          : await runMockCreatePullRequest(project, payload, onPrEvent);
        setPullRequestModal((prev) =>
          prev && prev.project.path === project.path
            ? { ...prev, running: false, result: res, error: null }
            : prev
        );
      } catch (err) {
        const bErr = err as BridgeError;
        const details =
          bErr.details && typeof bErr.details === "object"
            ? (bErr.details as Record<string, unknown>)
            : null;
        const rawOutput = details?.output;
        const outputArr = Array.isArray(rawOutput)
          ? rawOutput.map((line) => String(line))
          : typeof rawOutput === "string" && rawOutput.trim()
            ? rawOutput.split("\n")
            : undefined;
        const parsedError: PullRequestRunError = {
          code: bErr.code,
          message:
            tError(bErr.code, lang, bErr.message) || bErr.message || "Error",
          output: outputArr,
        };
        setPullRequestModal((prev) =>
          prev && prev.project.path === project.path
            ? { ...prev, running: false, error: parsedError }
            : prev
        );
      } finally {
        setRefitRunning(false);
      }
    },
    [isRunning, refitRunning, liveTauri, lang]
  );

  const handleSaveProjectAsRecipe = useCallback(
    async (
      project: ProjectEntry,
      name: string,
      description: string
    ): Promise<
      { ok: true } | { ok: false; code: string; fallbackMessage: string }
    > => {
      if (liveTauri) {
        try {
          const saved = await requestSaveProjectAsRecipe(
            project.path,
            name,
            description
          );
          try {
            const [freshOpts, recRes] = await Promise.all([
              sendEngineRequest<OptionsResponse>("get_options"),
              sendEngineRequest<{ recipes?: Preset[] }>("list_recipes"),
            ]);
            if (freshOpts && Array.isArray(freshOpts.catalog)) {
              setOptions(freshOpts);
              if (Array.isArray(recRes.recipes)) {
                setRecipes(
                  recRes.recipes.map((r) => {
                    const withSettings = freshOpts.presets.find(
                      (p) => p.id === r.id
                    );
                    return withSettings
                      ? { ...r, settings: withSettings.settings }
                      : r;
                  })
                );
              }
            }
          } catch {
            // The recipe is saved; the list is reloaded at the next start.
          }
          showToast(
            getUiText("modal.recipeSaved", lang, { id: saved.recipe_id }),
            4000
          );
          return { ok: true };
        } catch (err) {
          const bErr = err as BridgeError;
          return {
            ok: false,
            code: bErr.code || "internal_error",
            fallbackMessage: translateBridgeOrEngineError(bErr, lang),
          };
        }
      }
      const res = await runMockSaveProjectAsRecipe(
        recipes,
        name,
        options.template_revision
      );
      if ("error" in res) {
        return {
          ok: false,
          code: res.error.code,
          fallbackMessage: tError(res.error.code, lang),
        };
      }
      const nextRecipe: Preset = {
        id: res.recipe_id,
        name,
        description,
        revision: res.revision || options.template_revision,
        built_in: false,
        settings: {
          ecosystems: [...project.ecosystems],
          template_options: structuredClone(
            createEmptyDraft(options, settings).template_options
          ),
          catalog_packages: [],
          folders: [],
        },
      };
      setRecipes((prev) => [...prev, nextRecipe]);
      showToast(
        getUiText("modal.recipeSaved", lang, { id: res.recipe_id }),
        4000
      );
      return { ok: true };
    },
    [
      liveTauri,
      lang,
      recipes,
      options,
      settings,
      refreshOptionsAfterRun,
      showToast,
    ]
  );

  const handleUnlinkAndCreateRepo = useCallback(
    async (project: ProjectEntry) => {
      if (isRunning || refitRunning) return;
      setPublishModal((prev) =>
        prev && prev.project.path === project.path
          ? { ...prev, unlinking: true, unlinkError: null }
          : prev
      );
      try {
        if (liveTauri) {
          await requestUnlinkRemote(project.path);
        } else {
          await unlinkMockRemote(project);
        }
        setPublishModal(null);
        setStatusReloadSignal((prev) => ({
          path: project.path,
          nonce: (prev?.nonce ?? 0) + 1,
        }));
        handleOpenCreateGithub(project);
      } catch (err) {
        const parsed = formatPublishError(err as BridgeError);
        setPublishModal((prev) =>
          prev && prev.project.path === project.path
            ? { ...prev, unlinking: false, unlinkError: parsed.message }
            : prev
        );
      }
    },
    [
      isRunning,
      refitRunning,
      liveTauri,
      handleOpenCreateGithub,
      formatPublishError,
    ]
  );

  const handleFetchGithubPreview = useCallback(
    async (project: ProjectEntry): Promise<ProjectGithubPreviewResponse> => {
      try {
        return liveTauri
          ? await requestProjectGithubPreview(project.path)
          : await getMockProjectGithubPreview(project);
      } catch (err) {
        throw new Error(formatPublishError(err as BridgeError).message);
      }
    },
    [liveTauri, formatPublishError]
  );

  const handleRunCreateGithubRepo = useCallback(
    async (project: ProjectEntry, payload: CreateGithubRepoPayload) => {
      if (isRunning || refitRunning) return;
      setRefitRunning(true);
      setRefitRunKind(null);
      setRefitSteps([]);
      setRefitConsoleLines([]);
      setConsoleExpanded(true);
      setGithubRepoModal((prev) =>
        prev && prev.project.path === project.path
          ? { ...prev, running: true, error: null }
          : prev
      );
      try {
        const res = liveTauri
          ? await requestCreateGithubRepo(payload, applyRefitRunEvent)
          : await runMockCreateGithubRepo(project, payload, applyRefitRunEvent);
        setGithubRepoModal((prev) =>
          prev && prev.project.path === project.path
            ? { ...prev, running: false, result: res, error: null }
            : prev
        );
        setStatusReloadSignal((prev) => ({
          path: project.path,
          nonce: (prev?.nonce ?? 0) + 1,
        }));
      } catch (err) {
        const parsed = formatPublishError(err as BridgeError);
        setRefitConsoleLines((prev) => [
          ...prev,
          {
            id: `gh-err-${prev.length}`,
            step: "create_repo",
            stream: "error",
            text: parsed.message,
          },
        ]);
        setGithubRepoModal((prev) =>
          prev && prev.project.path === project.path
            ? { ...prev, running: false, error: parsed }
            : prev
        );
      } finally {
        setRefitRunning(false);
      }
    },
    [
      isRunning,
      refitRunning,
      liveTauri,
      applyRefitRunEvent,
      formatPublishError,
    ]
  );

  const handleRemoveProject = useCallback(
    async (project: ProjectEntry) => {
      setProjectsError(null);
      setProjectsInfoNotice(null);
      try {
        if (liveTauri) {
          await requestRemoveProject(project.path);
        } else {
          removeMockProject(projects, project.path);
        }
        await loadProjects(false, true);
      } catch (err) {
        const bErr = err as BridgeError;
        if (bErr.code === "project_not_found") {
          await loadProjects(false, true);
          return;
        }
        setProjectsError(translateBridgeOrEngineError(bErr, lang));
      }
    },
    [liveTauri, projects, loadProjects, lang]
  );

  const handleFetchAdditionPreview = useCallback(
    async (
      project: ProjectEntry,
      changes?: RetrofitChanges
    ): Promise<ProjectRetrofitPreviewResponse> => {
      try {
        if (liveTauri) {
          return await requestProjectRetrofitPreview(project.path, changes);
        }
        const effectiveProject =
          retrofitMockMode === "blocked"
            ? { ...project, path: `${project.path.replace(/\/+$/, "")}/shop` }
            : {
                ...project,
                path: project.path.endsWith("/shop")
                  ? `${project.path}-ok`
                  : project.path,
              };
        return await getMockProjectRetrofitPreview(effectiveProject, changes);
      } catch (err) {
        throw new Error(formatRefitError(err as BridgeError));
      }
    },
    [liveTauri, retrofitMockMode, formatRefitError]
  );

  const handleRunAddToProject = useCallback(
    async (
      project: ProjectEntry,
      changes: RetrofitChanges,
      runChecks: boolean
    ) => {
      if (isRunning || refitRunning) return;
      setRefitRunning(true);
      setRefitRunKind("add");
      setRefitSteps([]);
      setRefitConsoleLines([]);
      setConsoleExpanded(true);
      setAddOptionsModal((prev) =>
        prev && prev.project.path === project.path
          ? { ...prev, running: true, error: null }
          : prev
      );
      try {
        let res: RetrofitProjectResponse;
        if (liveTauri) {
          res = await requestRetrofitProject(
            project.path,
            changes,
            runChecks,
            applyRefitRunEvent
          );
        } else {
          const effectiveProject =
            retrofitMockMode === "blocked"
              ? { ...project, path: `${project.path.replace(/\/+$/, "")}/shop` }
              : {
                  ...project,
                  path: project.path.endsWith("/shop")
                    ? `${project.path}-ok`
                    : project.path,
                };
          const mockRes = await runMockRetrofitProject(
            effectiveProject,
            changes,
            applyRefitRunEvent
          );
          res =
            retrofitMockMode === "inconclusive"
              ? {
                  ...mockRes,
                  checks: mockRes.checks.map((c, i) =>
                    i === 0 ? { ...c, ok: false, inconclusive: true } : c
                  ),
                }
              : mockRes;
        }
        setAddOptionsModal((prev) =>
          prev && prev.project.path === project.path
            ? { ...prev, running: false, result: res, error: null }
            : prev
        );
        setStatusReloadSignal((prev) => ({
          path: project.path,
          nonce: (prev?.nonce ?? 0) + 1,
        }));
        void loadProjects(false, true);
      } catch (err) {
        const bErr = err as BridgeError;
        const msg = formatRefitError(bErr);
        setRefitConsoleLines((prev) => [
          ...prev,
          {
            id: `refit-err-${prev.length}`,
            step: "rib",
            stream: "error",
            text: msg,
          },
        ]);
        setAddOptionsModal((prev) =>
          prev && prev.project.path === project.path
            ? { ...prev, running: false, error: msg }
            : prev
        );
        if (bErr.code === "refit_blocked") {
          setCardErrorsByPath((prev) => ({ ...prev, [project.path]: msg }));
        }
      } finally {
        setRefitRunning(false);
      }
    },
    [
      isRunning,
      refitRunning,
      liveTauri,
      retrofitMockMode,
      formatRefitError,
      applyRefitRunEvent,
      loadProjects,
    ]
  );

  async function handleSaveNewRecipe(
    name: string,
    description: string
  ): Promise<
    { ok: true } | { ok: false; code: string; fallbackMessage: string }
  > {
    if (liveTauri) {
      if (!activeDraftId) {
        return {
          ok: false,
          code: "draft_not_found",
          fallbackMessage: tError("draft_not_found", lang),
        };
      }
      try {
        const saved = await sendEngineRequest<{
          recipe_id: string;
          revision: string;
        }>("save_recipe", {
          name,
          description,
          draft_id: activeDraftId,
        });
        const nextRecipe: Preset = {
          id: saved.recipe_id,
          name,
          description,
          revision: saved.revision || options.template_revision,
          built_in: false,
          settings: {
            ecosystems: [...draft.ecosystems],
            template_options: structuredClone(draft.template_options),
            catalog_packages: [...draft.catalog_packages],
            frontend_catalog_packages: [
              ...(draft.frontend_catalog_packages ?? []),
            ],
            folders: [...draft.folders],
          },
        };
        setRecipes((prev) => [...prev, nextRecipe]);
        setSavedPresetName(name);
        showToast(
          getUiText("modal.recipeSaved", lang, { id: saved.recipe_id }),
          4000
        );
        return { ok: true };
      } catch (err) {
        const bErr = err as BridgeError;
        return {
          ok: false,
          code: bErr.code || "internal_error",
          fallbackMessage: translateBridgeOrEngineError(bErr, lang),
        };
      }
    }

    const res = saveMockRecipe(recipes, name, options.template_revision);
    if (!res.ok) {
      return {
        ok: false,
        code: res.error.code,
        fallbackMessage: res.error.message,
      };
    }
    const nextRecipe: Preset = {
      id: res.recipe_id,
      name,
      description,
      revision: res.revision,
      built_in: false,
      settings: {
        ecosystems: [...draft.ecosystems],
        template_options: structuredClone(draft.template_options),
        catalog_packages: [...draft.catalog_packages],
        frontend_catalog_packages: [
          ...(draft.frontend_catalog_packages ?? []),
        ],
        folders: [...draft.folders],
      },
    };
    setRecipes((prev) => [...prev, nextRecipe]);
    setSavedPresetName(name);
    showToast(getUiText("modal.recipeSaved", lang, { id: res.recipe_id }), 4000);
    return { ok: true };
  }

  async function handleRenameRecipe(
    id: string,
    name: string,
    description: string
  ) {
    if (liveTauri) {
      try {
        await sendEngineRequest("rename_recipe", {
          recipe_id: id,
          name,
          description,
        });
      } catch (err) {
        showToast(translateBridgeOrEngineError(err as BridgeError, lang));
        return;
      }
    }
    setRecipes((prev) =>
      prev.map((r) => (r.id === id ? { ...r, name, description } : r))
    );
  }

  async function handleDeleteRecipe(id: string) {
    if (liveTauri) {
      try {
        await sendEngineRequest("delete_recipe", { recipe_id: id });
      } catch (err) {
        showToast(translateBridgeOrEngineError(err as BridgeError, lang));
        return;
      }
    }
    setRecipes((prev) => prev.filter((r) => r.id !== id));
  }

  function handleSelectDockerStage(stage: DockerStage) {
    if (isDraftLocked) return;
    setDockerFieldErrors({});
    setDraft((prev) => applyDockerStage(prev, stage));
  }

  function handleToggleDockerPushTarget(
    target: DockerPushTarget,
    enabled: boolean
  ) {
    if (isDraftLocked) return;
    setDockerFieldErrors({});
    setDraft((prev) => toggleDockerPushTarget(prev, target, enabled));
  }

  const dockerStage = deriveDockerStage(draft);
  const ghcrPushAllowed = draft.github.create;
  const blockedTargetReason: TargetBlockedReason | null = (() => {
    if (targetCheck?.status === "blocked" && targetCheck.reason) {
      return targetCheck.reason;
    }
    const targetItem = review?.items.find((i) => i.id === "target");
    if (targetItem?.key === "target.parent_is_file") return "parent_is_file";
    if (targetItem?.key === "target.name_too_long") return "name_too_long";
    return null;
  })();
  const isTargetOutsideRoot =
    isOutsideRoot || targetCheck?.status === "outside_root";
  const showDockerHubResumeField = Boolean(
    runResult &&
      !runResult.ok &&
      runResult.can_resume &&
      runResult.error?.code === "docker_push_denied" &&
      draft.docker_push.includes("dockerhub")
  );

  const waitingInboxCount = inbox.filter(
    (item) => item.draft_id !== activeDraftId
  ).length;

  const hasSelectedPart = draft.ecosystems.length > 0;
  const pythonEnabled = hasPythonEcosystem(draft);
  const backendEnabled = hasBackendEcosystem(draft);
  const activeBackend = getActiveBackend(draft);
  const frontendEnabled = hasFrontendEcosystem(draft);
  const desktopEnabled = hasDesktopEcosystem(draft);
  const backendOptionsList: BackendInfo[] = useMemo(
    () =>
      options.backends && options.backends.length > 0
        ? options.backends
        : [
            {
              id: "python",
              label: getUiText("sec1.partPython", lang),
              detail: getUiText("sec1.partPythonDesc", lang),
              node_min: null,
            },
            {
              id: "node",
              label: getUiText("sec1.partNode", lang),
              detail: getUiText("sec1.partNodeDesc", lang, {
                node_min: "22.18",
              }),
              node_min: "22.18.0",
            },
          ],
    [options.backends, lang]
  );
  const defaultBackendId: BackendEcosystem =
    backendOptionsList.find((b) => b.id === "python")?.id ??
    backendOptionsList[0]?.id ??
    "python";
  const activeBackendObj = activeBackend
    ? backendOptionsList.find((b) => b.id === activeBackend) ?? null
    : null;
  const backendLanguagesSummary = useMemo(
    () =>
      backendOptionsList
        .map((b) => resolveLocalized(b.label, lang))
        .join(", "),
    [backendOptionsList, lang]
  );
  const matchingBackendAddons = useMemo(
    () => filterAddonsForBackend(availableAddons, activeBackend),
    [availableAddons, activeBackend]
  );
  const canSelectDesktop = canSelectDesktopEcosystem(draft);
  const desktopIdentifierValue =
    draft.template_options.desktop_identifier ?? "";
  const desktopIdentifierValid =
    !desktopEnabled || isValidDesktopIdentifier(desktopIdentifierValue);
  const derivedDesktopId = deriveDesktopIdentifier(draft.project_name);
  const frontendFrameworks = options.frontend_frameworks ?? [];
  const defaultFrontendFramework = getDefaultFrontendFramework(options);
  const selectedFrameworkId =
    draft.template_options.frontend_framework || defaultFrontendFramework;
  const selectedFrameworkObj =
    frontendFrameworks.find((fw) => fw.id === selectedFrameworkId) ??
    frontendFrameworks[0];
  const frontendFrameworkSummary = useMemo(() => {
    if (frontendEnabled && selectedFrameworkObj) {
      return resolveLocalized(selectedFrameworkObj.label, lang);
    }
    if (frontendFrameworks.length > 1) {
      const names = frontendFrameworks.map((fw) =>
        resolveLocalized(fw.label, lang).replace(/\s*\+\s*TypeScript$/i, "")
      );
      return `${names.join(", ")} + TypeScript`;
    }
    return selectedFrameworkObj
      ? resolveLocalized(selectedFrameworkObj.label, lang)
      : "TypeScript";
  }, [frontendEnabled, selectedFrameworkObj, frontendFrameworks, lang]);
  const frontendNodeMinDisplay = formatNodeMinDisplay(
    getEffectiveNodeMin(
      selectedFrameworkObj?.node_min,
      frontendEnabled ? activeFrontendAddonIds : [],
      availableFrontendAddons
    )
  );
  const matchingFrontendAddons = useMemo(
    () =>
      filterFrontendAddonsForFramework(
        availableFrontendAddons,
        selectedFrameworkId
      ),
    [availableFrontendAddons, selectedFrameworkId]
  );

  const visibleRecipes = useMemo(
    () => filterPresetsForEcosystems(recipes, draft.ecosystems),
    [recipes, draft.ecosystems]
  );

  const visibleAlwaysIncluded = useMemo(
    () =>
      filterAlwaysIncludedForEcosystems(
        options.always_included,
        draft.ecosystems
      ),
    [options.always_included, draft.ecosystems]
  );

  const activePreset = useMemo(() => {
    if (!draft.based_on_preset) return null;
    return recipes.find((r) => r.id === draft.based_on_preset) ?? null;
  }, [draft.based_on_preset, recipes]);

  const activePresetName = activePreset
    ? resolveLocalized(activePreset.name, lang)
    : null;
  const activePresetDescription = activePreset
    ? resolveLocalized(activePreset.description, lang).trim() || undefined
    : undefined;

  function applyEcosystemToggle(part: Ecosystem, clearUnfitPreset = false) {
    setDraft((prev) => {
      let next = toggleEcosystemInDraft(
        prev,
        part,
        options.defaults.python_version,
        defaultFrontendFramework
      );
      if (clearUnfitPreset) {
        const empty = createEmptyDraft(options, settings);
        next = clearPresetFromDraft(next, empty);
      }
      return sanitizeDraftForEngine(next);
    });
    if (isBackendEcosystem(part)) {
      setUserPickedPackages([]);
      setAddonsFieldError(null);
      setExtraPkgInput("");
      setExtraPkgError(null);
      setPkgSuggestions([]);
      setPkgSuggestOpen(false);
      setPkgSuggestIndex(-1);
      setDockerFieldErrors({});
    } else if (part === "frontend") {
      setFePkgSearch("");
      setFeExtraPkgInput("");
      setFeExtraPkgError(null);
      setFePkgSuggestions([]);
      setFePkgSuggestOpen(false);
      setFePkgSuggestIndex(-1);
      setFrontendAddonsFieldError(null);
    } else if (clearUnfitPreset) {
      setUserPickedPackages([]);
      setAddonsFieldError(null);
    }
    setReviewRefreshNonce((n) => n + 1);
  }

  function handleToggleEcosystem(part: Ecosystem) {
    if (isDraftLocked) return;
    const isCurrentlyOn = draft.ecosystems.includes(part);
    if (isCurrentlyOn) {
      const nextEcosystems = draft.ecosystems.filter((e) => e !== part);
      const presetBecomesUnfit = Boolean(
        activePreset &&
          (nextEcosystems.length === 0 ||
            !presetFitsEcosystems(activePreset, nextEcosystems))
      );
      if (part === "python") {
        if (presetBecomesUnfit) {
          setConfirmDialog({ type: "disable_python", clearUnfitPreset: true });
          return;
        }
        if (hasAnyPythonOnlySelection(draft)) {
          setConfirmDialog({ type: "disable_python", clearUnfitPreset: false });
          return;
        }
      } else if (isBackendEcosystem(part)) {
        if (
          presetBecomesUnfit ||
          backendRemovalLosesSelection(draft, availableAddons)
        ) {
          setConfirmDialog({
            type: "disable_backend",
            backend: part,
            clearUnfitPreset: presetBecomesUnfit,
          });
          return;
        }
      } else if (part === "frontend") {
        if (presetBecomesUnfit) {
          setConfirmDialog({ type: "disable_frontend_unfit_preset" });
          return;
        }
        if (hasFrontendPackages(draft)) {
          setConfirmDialog({ type: "disable_frontend", clearUnfitPreset: false });
          return;
        }
      } else if (presetBecomesUnfit) {
        setConfirmDialog({ type: "disable_frontend_unfit_preset" });
        return;
      }
      applyEcosystemToggle(part, false);
      return;
    }
    // Switching directly between backends (e.g. Python <-> Node): confirm if selections or preset would be lost
    if (isBackendEcosystem(part) && backendEnabled) {
      const check = getBackendSwitchConfirmation(
        draft,
        part,
        activePreset,
        availableAddons
      );
      if (check.confirm) {
        setConfirmDialog({
          type: "switch_backend",
          from: check.from,
          target: check.target,
          clearUnfitPreset: check.clearUnfitPreset,
        });
        return;
      }
      applyEcosystemToggle(part, false);
      return;
    }
    const nextEcoPreview = [...draft.ecosystems, part];
    const presetBecomesUnfit = Boolean(
      activePreset && !presetFitsEcosystems(activePreset, nextEcoPreview)
    );
    applyEcosystemToggle(part, presetBecomesUnfit);
  }

  function executeRemovePreset() {
    const empty = createEmptyDraft(options, settings);
    setDraft((prev) => clearPresetFromDraft(prev, empty));
    setUserPickedPackages([]);
    setAddonsFieldError(null);
    setReviewRefreshNonce((n) => n + 1);
  }

  function handleRequestRemovePreset() {
    if (isDraftLocked) return;
    setConfirmDialog({ type: "remove_preset" });
  }

  function executeResetOptions() {
    const empty = createEmptyDraft(options, settings);
    setDraft((prev) => resetAllDraftOptions(prev, empty));
    setUserPickedPackages([]);
    setAddonsFieldError(null);
    setExtraPkgError(null);
    setDockerFieldErrors({});
    setReviewRefreshNonce((n) => n + 1);
  }

  return (
    <div className="app-frame">
      <div className="blueprint-backdrop" aria-hidden="true" />

      <header className="top-bar">
        <RibTitleBlock tagline={getUiText("brand.tagline", lang)} />

        <div className="header-right">
          <div className="header-controls">
            {!liveTauri && (
              <span className="mock-pill">
                {getUiText("header.mockBadge", lang)}
              </span>
            )}

            <button
              type="button"
              className="btn-header"
              title={getUiText("header.recipesTooltip", lang)}
              onClick={() => setRecipesModalOpen(true)}
            >
              {getUiText("header.recipes", lang)}
            </button>

            <button
              type="button"
              className="btn-header"
              disabled={isRunning || isDraftLocked}
              title={getUiText("header.resetOptionsTooltip", lang)}
              onClick={() => setConfirmDialog({ type: "reset_options" })}
            >
              {getUiText("header.resetOptions", lang)}
            </button>

            <span className="header-divider" aria-hidden="true" />

            <div className="inbox-wrapper" ref={inboxWrapperRef}>
              <button
                type="button"
                className="btn-header"
                disabled={isRunning}
                aria-expanded={inboxOpen}
                title={getUiText("header.inboxTooltip", lang)}
                onClick={() => setInboxOpen((v) => !v)}
              >
                <span>{getUiText("header.inbox", lang)}</span>
                {waitingInboxCount > 0 && (
                  <span
                    className="count-badge"
                    title={getUiText("header.inboxTooltip", lang)}
                  >
                    {waitingInboxCount}
                  </span>
                )}
              </button>

              {inboxOpen && (
                <div className="inbox-popover" role="dialog">
                  <div className="inbox-popover-head">
                    <span className="inbox-popover-title">
                      {getUiText("header.inbox", lang)}
                    </span>
                    <button
                      type="button"
                      className="btn-ghost btn-sm inbox-close-btn"
                      aria-label={getUiText("modal.close", lang)}
                      onClick={() => setInboxOpen(false)}
                    >
                      ×
                    </button>
                  </div>
                  {inbox.length === 0 ? (
                    <div className="inbox-empty">
                      {getUiText("header.inboxEmpty", lang)}
                    </div>
                  ) : (
                    inbox.map((item) => {
                      const isLoaded = item.draft_id === activeDraftId;
                      return (
                        <div key={item.draft_id} className="inbox-row">
                          <div className="inbox-info">
                            <div className="inbox-name">
                              <strong>{item.project_name}</strong>{" "}
                              <span className="badge-subtle">
                                {getUiText("header.inboxRev", lang, {
                                  rev: item.revision,
                                })}
                              </span>
                              {isLoaded && (
                                <span className="loaded-badge">
                                  {getUiText("header.inboxLoadedBadge", lang)}
                                </span>
                              )}
                            </div>
                            {item.changed_fields.length > 0 && (
                              <div className="inbox-changed">
                                {getUiText("header.draftChanged", lang, {
                                  fields: item.changed_fields.join(", "),
                                })}
                              </div>
                            )}
                          </div>
                          <div className="inbox-actions">
                            <button
                              type="button"
                              className="btn-primary btn-sm"
                              onClick={() =>
                                void handleLoadInboxDraft(item.draft_id)
                              }
                            >
                              {getUiText("header.inboxLoad", lang)}
                            </button>
                            <button
                              type="button"
                              className="btn-ghost btn-sm"
                              onClick={() =>
                                void handleDiscardInboxDraft(item.draft_id)
                              }
                            >
                              {getUiText("header.inboxDiscard", lang)}
                            </button>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              )}
            </div>

            <button
              type="button"
              className="btn-header"
              onClick={() => setConnectModalOpen(true)}
            >
              {getUiText("header.connectChat", lang)}
            </button>

            <button
              type="button"
              className="btn-header btn-header-icon"
              aria-label={getUiText(
                shouldShowUpdateNotice(updateInfo)
                  ? "header.settingsUpdateAvailable"
                  : "header.settings",
                lang
              )}
              title={getUiText(
                shouldShowUpdateNotice(updateInfo)
                  ? "header.settingsUpdateAvailable"
                  : "header.settings",
                lang
              )}
              onClick={() => setSettingsModalOpen(true)}
            >
              <svg
                width="15"
                height="15"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <circle cx="12" cy="12" r="3" />
                <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.01a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51h.01a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.01a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
              </svg>
              {shouldShowUpdateNotice(updateInfo) && (
                <span className="header-update-dot" aria-hidden="true" />
              )}
            </button>

            <span className="header-divider" aria-hidden="true" />

            <button
              type="button"
              className="btn-header btn-header-help"
              onClick={() => setHelpModalOpen(true)}
            >
              <span className="header-help-icon" aria-hidden="true">
                ?
              </span>
              {getUiText("header.help", lang)}
            </button>

            <div className="lang-switch" role="group" aria-label="Language">
              <button
                type="button"
                className={lang === "en" ? "is-active" : ""}
                onClick={() => handleLanguageSwitch("en")}
              >
                EN
              </button>
              <button
                type="button"
                className={lang === "de" ? "is-active" : ""}
                onClick={() => handleLanguageSwitch("de")}
              >
                DE
              </button>
            </div>
          </div>

          {!liveTauri && (
            <div className="mock-strip">
              <label className="mock-control-item">
                <span>{getUiText("header.scenario", lang)}:</span>
                <select
                  className="mini-select"
                  value={mockScenario}
                  onChange={(e) =>
                    setMockScenario(e.target.value as MockScenario)
                  }
                >
                  <option value="ok">
                    {getUiText("header.scenario.ok", lang)}
                  </option>
                  <option value="addons">
                    {getUiText("header.scenario.addons", lang)}
                  </option>
                  <option value="warning">
                    {getUiText("header.scenario.warning", lang)}
                  </option>
                  <option value="error">
                    {getUiText("header.scenario.error", lang)}
                  </option>
                  <option value="docker_hub">
                    {getUiText("header.scenario.docker_hub", lang)}
                  </option>
                  <option value="docker_not_running">
                    {getUiText("header.scenario.docker_not_running", lang)}
                  </option>
                  <option value="frontend">
                    {getUiText("header.scenario.frontend", lang)}
                  </option>
                  <option value="frontend_node_too_old">
                    {getUiText("header.scenario.frontend_node_too_old", lang)}
                  </option>
                  <option value="frontend_addons">
                    {getUiText("header.scenario.frontend_addons", lang)}
                  </option>
                  <option value="frontend_addons_node_too_old">
                    {getUiText(
                      "header.scenario.frontend_addons_node_too_old",
                      lang
                    )}
                  </option>
                  <option value="target_parent_is_file">
                    {getUiText("header.scenario.target_parent_is_file", lang)}
                  </option>
                  <option value="target_name_too_long">
                    {getUiText("header.scenario.target_name_too_long", lang)}
                  </option>
                </select>
              </label>
              <label className="mock-control-item">
                <span>{getUiText("header.runOutcome", lang)}:</span>
                <select
                  className="mini-select"
                  value={mockRunMode}
                  onChange={(e) =>
                    setMockRunMode(e.target.value as MockRunMode)
                  }
                >
                  <option value="success">
                    {getUiText("header.runOutcome.success", lang)}
                  </option>
                  <option value="docker">
                    {getUiText("header.runOutcome.docker", lang)}
                  </option>
                  <option value="partial_failure">
                    {getUiText("header.runOutcome.partial_failure", lang)}
                  </option>
                  <option value="docker_push_denied">
                    {getUiText("header.runOutcome.docker_push_denied", lang)}
                  </option>
                  <option value="create_project_failed">
                    {getUiText("header.runOutcome.create_project_failed", lang)}
                  </option>
                  <option value="install_frontend_failed">
                    {getUiText(
                      "header.runOutcome.install_frontend_failed",
                      lang
                    )}
                  </option>
                </select>
              </label>
              <span className="scenario-hint">
                {getUiText("header.scenarioHint", lang)}
              </span>
              <label className="mock-control-item">
                <span>{getUiText("retrofit.mockModeLabel", lang)}:</span>
                <select
                  className="mini-select"
                  value={retrofitMockMode}
                  onChange={(e) =>
                    setRetrofitMockMode(
                      e.target.value as "default" | "blocked" | "inconclusive"
                    )
                  }
                >
                  <option value="default">
                    {getUiText("retrofit.mockMode.default", lang)}
                  </option>
                  <option value="blocked">
                    {getUiText("retrofit.mockMode.blocked", lang)}
                  </option>
                  <option value="inconclusive">
                    {getUiText("retrofit.mockMode.inconclusive", lang)}
                  </option>
                </select>
              </label>
            </div>
          )}

          {liveTauri && engineStopped && (
            <div className="engine-stopped-strip" role="alert">
              <strong>{getUiText("bridge.stoppedBanner", lang)}</strong>
              {bridgeBanner && <span>{bridgeBanner}</span>}
              <button
                type="button"
                className="btn-primary btn-sm"
                onClick={() => void handleRestartEngine()}
              >
                {getUiText("bridge.restartBtn", lang)}
              </button>
            </div>
          )}
        </div>
      </header>

      <nav
        className="view-switch-bar"
        aria-label={getUiText("view.navLabel", lang)}
      >
        <div className="view-switch-group">
          <button
            type="button"
            aria-current={activeView === "new" ? "page" : undefined}
            className={`view-switch-btn ${activeView === "new" ? "is-active" : ""}`}
            disabled={refitRunning}
            onClick={handleNewProjectTabClick}
          >
            {getUiText("view.newProject", lang)}
          </button>
          <button
            type="button"
            aria-current={activeView === "projects" ? "page" : undefined}
            className={`view-switch-btn ${activeView === "projects" ? "is-active" : ""}`}
            disabled={isRunning}
            onClick={() => handleSwitchView("projects")}
          >
            {getUiText("view.myProjects", lang)}
          </button>
        </div>
      </nav>

      {toastMessage && <div className="toast-banner">{toastMessage}</div>}

      {activeView === "projects" ? (
        <MyProjectsView
          lang={lang}
          projects={projects}
          loading={projectsLoadState === "loading"}
          errorMessage={projectsError}
          infoNotice={projectsInfoNotice}
          focusCardSignal={focusCardSignal}
          options={options}
          settings={settings}
          canPickFolder={tauriRuntime}
          isMockMode={!liveTauri}
          refreshNonce={projectsRefreshNonce}
          externalBusyPath={
            diffModal?.loading
              ? diffModal.project.path
              : addOptionsModal?.running
                ? addOptionsModal.project.path
                : updateModal?.running
                  ? updateModal.project.path
                  : publishModal?.running
                    ? publishModal.project.path
                    : githubRepoModal?.running
                      ? githubRepoModal.project.path
                      : dockerUploadModal?.running
                        ? dockerUploadModal.project.path
                        : null
          }
          statusReloadSignal={statusReloadSignal}
          updateAvailableByPath={updateAvailableByPath}
          cardErrorsByPath={cardErrorsByPath}
          onRefresh={() => void loadProjects(true)}
          onDismissError={() => setProjectsError(null)}
          onDismissInfoNotice={() => setProjectsInfoNotice(null)}
          onUnhideFromNotice={async (path) => {
            await handleToggleProjectHidden(path, false);
            setProjectsInfoNotice(null);
            setFocusCardSignal((prev) => ({
              path,
              nonce: (prev?.nonce ?? 0) + 1,
            }));
          }}
          onDismissCardError={(p) =>
            setCardErrorsByPath((prev) => {
              const copy = { ...prev };
              delete copy[p];
              return copy;
            })
          }
          onOpenLinkError={(msg) => setProjectsError(msg)}
          onOpenSettings={() => setSettingsModalOpen(true)}
          onReturnToResultPage={
            canReturnToResultPage({ isRunning, runResult })
              ? () => handleSwitchView("new")
              : undefined
          }
          onFetchStatus={handleFetchProjectStatus}
          onOpenProject={handleOpenProject}
          onRestartLikeProject={handleRestartLikeProject}
          onCompareTemplate={(p) => void handleCompareTemplate(p)}
          onOpenAddOptions={handleOpenAddOptions}
          onAddProject={handleAddProject}
          onToggleHidden={handleToggleProjectHidden}
          onRequestRemoveProject={(p) =>
            setConfirmDialog({ type: "remove_project", project: p })
          }
          onRequestUnlinkRemote={(p) =>
            setConfirmDialog({ type: "unlink_remote", project: p })
          }
          onRequestUnlinkDockerHub={(p) =>
            setConfirmDialog({ type: "unlink_docker_hub", project: p })
          }
          onOpenCommit={handleOpenCommit}
          onOpenPush={handleOpenPush}
          onOpenCreateGithub={handleOpenCreateGithub}
          onOpenCheckProject={(p) => void handleRunCheckProject(p)}
          onOpenCommands={(p) => setCommandsModalProject(p)}
          onOpenBranches={handleOpenBranches}
          onOpenCreatePr={handleOpenCreatePr}
          onOpenSaveAsSetup={(p) => setSaveProjectAsRecipeProject(p)}
          onOpenDockerUpload={handleOpenDockerUpload}
          onOpenDeleteProject={(p) => setDeleteProjectModal({ project: p })}
        />
      ) : (
      <main className="workspace-main">
        <section className="panel config-panel">
          <div className="config-top-row">
            <div className="tab-bar" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "project"}
                className={`tab-btn ${activeTab === "project" ? "is-active" : ""}`}
                onClick={() => setActiveTab("project")}
              >
                {getUiText("tab.project", lang)}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "blocks"}
                className={`tab-btn ${activeTab === "blocks" ? "is-active" : ""}`}
                onClick={() => setActiveTab("blocks")}
              >
                {getUiText(
                  backendEnabled || frontendEnabled
                    ? "tab.blocks"
                    : "tab.optionsNoPackages",
                  lang
                )}
                {(() => {
                  const totalPkgCount =
                    (backendEnabled ? draft.catalog_packages.length : 0) +
                    (frontendEnabled
                      ? (draft.frontend_catalog_packages?.length ?? 0)
                      : 0);
                  return totalPkgCount > 0 ? (
                    <span className="tab-count">{totalPkgCount}</span>
                  ) : null;
                })()}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "publish"}
                className={`tab-btn ${activeTab === "publish" ? "is-active" : ""}`}
                onClick={() => setActiveTab("publish")}
              >
                {getUiText("tab.publish", lang)}
              </button>
            </div>

            {activePresetName && (
              <span
                className="preset-active-pill"
                title={activePresetDescription}
              >
                <span>
                  {getUiText("header.basedOnPreset", lang, {
                    name: activePresetName,
                  })}
                </span>
                {!isDraftLocked && (
                  <button
                    type="button"
                    className="chip-remove"
                    aria-label={getUiText("modal.removePresetTitle", lang)}
                    onClick={handleRequestRemovePreset}
                  >
                    ×
                  </button>
                )}
              </span>
            )}

            {activeDraftId && (
              <div className="chat-chip">
                <span className="status-dot status-ok" />
                <span>
                  {getUiText("header.draftBanner", lang, {
                    rev: activeRevision,
                  })}
                </span>
                {!isDraftLocked && (
                  <>
                    <button
                      type="button"
                      className="link-btn"
                      disabled={!hasSelectedPart}
                      onClick={() => void handleSaveDraft(false)}
                    >
                      {getUiText("header.draftSave", lang)}
                    </button>
                    <button
                      type="button"
                      className="link-btn"
                      onClick={handleStartFresh}
                    >
                      {getUiText("header.draftNew", lang)}
                    </button>
                  </>
                )}
              </div>
            )}
          </div>

          {conflictNotice && (
            <div className="blocking-banner" role="alert">
              <span>{conflictNotice.message}</span>{" "}
              <button
                type="button"
                className="link-btn error-link-btn"
                onClick={() => {
                  const conflictEco = normalizeEcosystems(
                    conflictNotice.currentDraft.ecosystems
                  );
                  const conflictBackend = getActiveBackend(conflictEco);
                  const conflictAddons = filterValidBackendAddonIds(
                    conflictNotice.currentDraft.template_options?.addons,
                    conflictBackend,
                    options.addons ?? []
                  );
                  const conflictCatalogRaw = filterValidCatalogPackageIds(
                    conflictNotice.currentDraft.catalog_packages,
                    conflictBackend,
                    options.catalog ?? []
                  );
                  const conflictUserPicked = conflictBackend
                    ? deriveUserPickedPackages(
                        conflictCatalogRaw,
                        conflictAddons,
                        options.addons ?? []
                      )
                    : [];
                  setUserPickedPackages(conflictUserPicked);
                  setAddonsFieldError(null);
                  setDraft(
                    sanitizeDraftForEngine(
                      normalizeDraftDockerFields({
                        ...conflictNotice.currentDraft,
                        ecosystems: conflictEco,
                        template_options: {
                          ...conflictNotice.currentDraft.template_options,
                          addons: conflictAddons,
                        },
                        catalog_packages: conflictBackend
                          ? mergeCatalogPackages(
                              conflictAddons,
                              conflictUserPicked,
                              options.addons ?? []
                            )
                          : [],
                        extra_packages:
                          conflictBackend &&
                          Array.isArray(
                            conflictNotice.currentDraft.extra_packages
                          )
                            ? conflictNotice.currentDraft.extra_packages
                            : [],
                        suggested_extra_packages:
                          conflictBackend &&
                          Array.isArray(
                            conflictNotice.currentDraft.suggested_extra_packages
                          )
                            ? conflictNotice.currentDraft
                                .suggested_extra_packages
                            : [],
                      })
                    )
                  );
                  setActiveRevision(conflictNotice.currentRevision);
                  setConflictNotice(null);
                }}
              >
                {getUiText("header.inboxLoad", lang)} (Rev{" "}
                {conflictNotice.currentRevision})
              </button>
            </div>
          )}

          {isDraftLocked && (
            <div className="locked-banner">
              {runResult?.ok ? (
                getUiText("header.completedNotice", lang)
              ) : (
                <>
                  <strong>{tError("draft_locked", lang)}</strong>{" "}
                  {getUiText("header.lockedNotice", lang)}
                </>
              )}
            </div>
          )}

          {restartedFromProjectName && (
            <div className="restarted-notice-banner" role="status">
              {getUiText("projects.restartedNotice", lang, {
                name: restartedFromProjectName,
              })}
            </div>
          )}

          {droppedEquipmentNotice.length > 0 && (
            <div className="dropped-notice-banner" role="status">
              <span>
                {getUiText("projects.droppedNotice", lang, {
                  items: droppedEquipmentNotice
                    .map(formatDroppedItem)
                    .join("; "),
                })}
              </span>
              <button
                type="button"
                className="link-btn"
                aria-label={getUiText("projects.dismissError", lang)}
                onClick={() => setDroppedEquipmentNotice([])}
              >
                ×
              </button>
            </div>
          )}

          <fieldset className="tab-fieldset" disabled={isDraftLocked}>
            {activeTab === "project" && (
              <div className="tab-content">
                <div
                  className={`field addons-selector-field ${
                    addonsFieldError ? "is-field-error" : ""
                  }`}
                >
                  <div className="addons-base-heading">
                    {getUiText("sec1.projectParts", lang)}
                  </div>
                  <div
                    className="ecosystem-cards-grid"
                    role="group"
                    aria-label={getUiText("sec1.projectParts", lang)}
                  >
                    <div
                      className={`toggle-card ecosystem-part-card ${
                        backendEnabled ? "is-active" : ""
                      }`}
                    >
                      <label className="ecosystem-part-toggle-row">
                        <input
                          type="checkbox"
                          checked={backendEnabled}
                          onChange={() =>
                            handleToggleEcosystem(
                              activeBackend ?? defaultBackendId
                            )
                          }
                        />
                        <div className="ecosystem-part-body">
                          <div className="toggle-title">
                            {getUiText("sec1.partBackend", lang)}
                          </div>
                          {!backendEnabled && (
                            <div className="toggle-hint">
                              {getUiText("sec1.partBackendDesc", lang, {
                                languages: backendLanguagesSummary,
                              })}
                            </div>
                          )}
                        </div>
                      </label>
                      {backendEnabled && activeBackend && (
                        <>
                          {backendOptionsList.length > 1 && (
                            <div className="frontend-framework-inline">
                              <select
                                className="input frontend-framework-select"
                                aria-label={getUiText(
                                  "sec1.backendLanguage",
                                  lang
                                )}
                                value={activeBackend}
                                onChange={(e) =>
                                  handleToggleEcosystem(
                                    e.target.value as BackendEcosystem
                                  )
                                }
                              >
                                {backendOptionsList.map((b) => (
                                  <option key={b.id} value={b.id}>
                                    {resolveLocalized(b.label, lang)}
                                  </option>
                                ))}
                              </select>
                            </div>
                          )}
                          {activeBackendObj && (
                            <div className="toggle-hint">
                              {resolveLocalized(activeBackendObj.detail, lang)}
                            </div>
                          )}
                          {matchingBackendAddons.length > 0 && (
                            <AddonChipList
                              namespace={activeBackend}
                              items={matchingBackendAddons}
                              selectedIds={activeAddonIds}
                              lang={lang}
                              groupAriaLabel={getUiText("sec1.addons", lang)}
                              hint={
                                activeBackend === "python"
                                  ? getUiText("sec1.addonsHint", lang)
                                  : getUiText("sec1.backendAddonsHint", lang, {
                                      backend: activeBackendObj
                                        ? resolveLocalized(
                                            activeBackendObj.label,
                                            lang
                                          )
                                        : activeBackend,
                                    })
                              }
                              fieldError={addonsFieldError}
                              openInfoKey={openAddonInfoKey}
                              onToggleAddon={handleToggleAddon}
                              onToggleInfo={setOpenAddonInfoKey}
                            />
                          )}
                        </>
                      )}
                    </div>
                    {(
                      [
                        [
                          "frontend",
                          "sec1.partFrontend",
                          "sec1.partFrontendDesc",
                        ],
                        [
                          "desktop",
                          "sec1.partDesktop",
                          "sec1.partDesktopNeedsFrontend",
                        ],
                      ] as Array<[Ecosystem, UiKey, UiKey]>
                    ).map(([partId, titleKey, descKey]) => {
                      const isOn = draft.ecosystems.includes(partId);
                      const isDesktopDisabled =
                        partId === "desktop" && !canSelectDesktop;
                      const desktopOpt = options.desktop;
                      const cardTitle =
                        partId === "desktop" && desktopOpt
                          ? resolveLocalized(desktopOpt.label, lang)
                          : getUiText(titleKey, lang);
                      const cardDesc =
                        partId === "frontend"
                          ? getUiText(descKey, lang, {
                              framework: frontendFrameworkSummary,
                              node_min: frontendNodeMinDisplay,
                            })
                          : isDesktopDisabled
                            ? getUiText("sec1.partDesktopNeedsFrontend", lang)
                            : desktopOpt
                              ? `${resolveLocalized(desktopOpt.detail, lang)} ${getUiText(
                                  "sec1.partDesktopRustMin",
                                  lang,
                                  { rust_min: desktopOpt.rust_min }
                                )}`
                              : getUiText("sec1.partDesktopNeedsFrontend", lang);
                      const postgresEnabled =
                        backendEnabled && Boolean(draft.template_options.postgres);
                      const isPostgresDisabled = !backendEnabled;
                      return (
                        <Fragment key={partId}>
                          {partId === "desktop" && (
                            <div
                              className={`toggle-card ecosystem-part-card ${
                                postgresEnabled ? "is-active" : ""
                              } ${isPostgresDisabled ? "is-disabled" : ""}`}
                            >
                              <label className="ecosystem-part-toggle-row">
                                <input
                                  type="checkbox"
                                  checked={postgresEnabled}
                                  disabled={isPostgresDisabled}
                                  onChange={(e) => {
                                    const checked = e.target.checked;
                                    setDraft((prev) =>
                                      sanitizeDraftForEngine({
                                        ...prev,
                                        template_options: {
                                          ...prev.template_options,
                                          postgres: checked,
                                        },
                                      })
                                    );
                                    setReviewRefreshNonce((n) => n + 1);
                                  }}
                                />
                                <div className="ecosystem-part-body">
                                  <div className="toggle-title">
                                    {getUiText("sec1.partPostgres", lang)}
                                  </div>
                                  <div className="toggle-hint">
                                    {getUiText(
                                      isPostgresDisabled
                                        ? "sec1.partPostgresNeedsBackend"
                                        : "sec1.partPostgresDesc",
                                      lang
                                    )}
                                  </div>
                                </div>
                              </label>
                            </div>
                          )}
                          <div
                            className={`toggle-card ecosystem-part-card ${
                              isOn ? "is-active" : ""
                            } ${isDesktopDisabled ? "is-disabled" : ""}`}
                          >
                          <label className="ecosystem-part-toggle-row">
                            <input
                              type="checkbox"
                              checked={isOn}
                              disabled={isDesktopDisabled}
                              onChange={() => handleToggleEcosystem(partId)}
                            />
                            <div className="ecosystem-part-body">
                              <div className="toggle-title">{cardTitle}</div>
                              <div className="toggle-hint">{cardDesc}</div>
                            </div>
                          </label>
                          {partId === "desktop" && isOn && (
                            <div className="desktop-identifier-inline">
                              {desktopOpt && (
                                <div className="toggle-hint">
                                  {resolveLocalized(desktopOpt.adds, lang)}
                                </div>
                              )}
                              <label
                                htmlFor="desktop-identifier-input"
                                className="field-label"
                              >
                                {getUiText("sec1.desktopIdentifier", lang)}
                              </label>
                              <input
                                id="desktop-identifier-input"
                                type="text"
                                className={`input mono-inline ${
                                  !desktopIdentifierValid ? "is-input-error" : ""
                                }`}
                                maxLength={100}
                                autoCapitalize="off"
                                autoCorrect="off"
                                spellCheck={false}
                                value={desktopIdentifierValue}
                                placeholder={
                                  derivedDesktopId || "com.example.my-app"
                                }
                                onChange={(e) => {
                                  const rawVal = e.target.value;
                                  setDraft((prev) => ({
                                    ...prev,
                                    template_options: {
                                      ...prev.template_options,
                                      desktop_identifier:
                                        rawVal.length > 0 ? rawVal : null,
                                    },
                                  }));
                                }}
                              />
                              <div className="toggle-hint">
                                {getUiText("sec1.desktopIdentifierHint", lang, {
                                  placeholder:
                                    derivedDesktopId || "com.example.my-app",
                                })}
                              </div>
                              {!desktopIdentifierValid && (
                                <div className="field-inline-error" role="alert">
                                  {tEngine(
                                    "draft.desktop_identifier_invalid",
                                    undefined,
                                    lang
                                  )}
                                </div>
                              )}
                              {backendEnabled && activeBackend && (
                                <div className="toggle-hint">
                                  {getUiText("sec1.desktopBackendNote", lang, {
                                    backend: activeBackendObj
                                      ? resolveLocalized(
                                          activeBackendObj.label,
                                          lang
                                        )
                                      : activeBackend,
                                  })}
                                </div>
                              )}
                            </div>
                          )}
                          {partId === "frontend" &&
                            isOn &&
                            frontendFrameworks.length > 1 && (
                              <div className="frontend-framework-inline">
                                <select
                                  className="input frontend-framework-select"
                                  aria-label={getUiText(
                                    "sec1.frontendFramework",
                                    lang
                                  )}
                                  value={selectedFrameworkId}
                                  onChange={(e) =>
                                    setDraft((prev) =>
                                      changeFrontendFrameworkInDraft(
                                        prev,
                                        e.target.value,
                                        availableFrontendAddons,
                                        options.catalog
                                      )
                                    )
                                  }
                                >
                                  {frontendFrameworks.map((fw) => (
                                    <option key={fw.id} value={fw.id}>
                                      {resolveLocalized(fw.label, lang)}
                                    </option>
                                  ))}
                                </select>
                              </div>
                            )}
                          {partId === "frontend" && isOn && (
                            <AddonChipList
                              namespace="frontend"
                              items={matchingFrontendAddons}
                              selectedIds={activeFrontendAddonIds}
                              lang={lang}
                              groupAriaLabel={getUiText(
                                "sec1.frontendAddons",
                                lang
                              )}
                              hint={getUiText("sec1.frontendAddonsHint", lang)}
                              fieldError={frontendAddonsFieldError}
                              openInfoKey={openAddonInfoKey}
                              onToggleAddon={handleToggleFrontendAddon}
                              onToggleInfo={setOpenAddonInfoKey}
                            />
                          )}
                          </div>
                        </Fragment>
                      );
                    })}
                  </div>

                  {!hasSelectedPart ? (
                    <div
                      className="ecosystem-parts-note is-choose-prompt"
                      role="status"
                    >
                      {getUiText("sec1.choosePartPrompt", lang)}
                    </div>
                  ) : (
                    pythonEnabled &&
                    frontendEnabled && (
                      <div className="ecosystem-parts-note">
                        {getUiText("sec1.bothPartsNote", lang)}
                      </div>
                    )
                  )}
                </div>

                <div className={pythonEnabled ? "field-grid-2" : ""}>
                  <label className="field">
                    <span className="field-label">
                      {getUiText("sec1.projectName", lang)}
                    </span>
                    <input
                      ref={projectNameInputRef}
                      type="text"
                      className="input"
                      autoCapitalize="off"
                      autoCorrect="off"
                      spellCheck={false}
                      value={draft.project_name}
                      placeholder={getUiText("sec1.projectNamePlaceholder", lang)}
                      onChange={(e) => {
                        const nextName = e.target.value;
                        if (restartedFromProjectName && nextName.length > 0) {
                          setRestartedFromProjectName(null);
                        }
                        const nextDerived = deriveNamesFromRule(nextName);
                        setDraft((prev) => ({
                          ...prev,
                          project_name: nextName,
                          github: {
                            ...prev.github,
                            repo_name: nextDerived.repo_name,
                          },
                        }));
                      }}
                    />
                  </label>

                  {pythonEnabled && (
                    <label className="field">
                      <span className="field-label">
                        {getUiText("sec1.pythonVersion", lang)}
                      </span>
                      <select
                        className="input"
                        value={
                          draft.template_options.python_version ||
                          options.defaults.python_version
                        }
                        onChange={(e) =>
                          setDraft((prev) => ({
                            ...prev,
                            template_options: {
                              ...prev.template_options,
                              python_version: e.target.value,
                            },
                          }))
                        }
                      >
                        {(settings.python_versions.length > 0
                          ? settings.python_versions
                          : [options.defaults.python_version]
                        ).map((v) => (
                          <option key={v} value={v}>
                            Python {v}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                </div>

                <div className="field">
                  <div className="field-label-row">
                    <span className="field-label">
                      {getUiText("sec1.parentDir", lang)}
                    </span>
                    <span className="field-label-hint">
                      {getUiText("sec1.parentDirHint", lang)}
                    </span>
                  </div>
                  <div className="folder-input-row">
                    <input
                      type="text"
                      className={`input mono-inline ${
                        isTargetOutsideRoot || blockedTargetReason
                          ? "is-input-error"
                          : ""
                      }`}
                      autoCapitalize="off"
                      autoCorrect="off"
                      spellCheck={false}
                      value={parentDir}
                      onChange={(e) => {
                        setParentDir(e.target.value);
                        setParentDirEdited(true);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          void runCheckTarget(targetDir, settings.project_root);
                          setReviewRefreshNonce((n) => n + 1);
                        }
                      }}
                    />
                    <button
                      type="button"
                      className="btn-secondary choose-folder-btn"
                      disabled={!tauriRuntime || isDraftLocked}
                      title={
                        tauriRuntime
                          ? getUiText("sec1.chooseFolder", lang)
                          : getUiText("sec1.chooseAppOnly", lang)
                      }
                      onClick={async () => {
                        const chosen = await pickFolderNative(parentDir);
                        if (chosen) {
                          setParentDir(chosen);
                          setParentDirEdited(true);
                          const nextTarget = `${chosen.replace(/\/+$/, "")}/${derived.folder_name}`;
                          void runCheckTarget(nextTarget, settings.project_root);
                        }
                      }}
                    >
                      {getUiText("sec1.chooseFolder", lang)}
                    </button>
                  </div>
                  {isTargetOutsideRoot && (
                    <div className="outside-root-error" role="alert">
                      <div className="outside-root-text">
                        <span>
                          {tEngine(
                            "target.outside_root",
                            { path: targetDir },
                            lang
                          )}
                        </span>{" "}
                        <strong>
                          {getUiText("sec1.outsideRootQuestion", lang)}
                        </strong>
                      </div>
                      <div className="outside-root-actions">
                        <button
                          type="button"
                          className="btn-primary btn-sm"
                          onClick={() => void handleUseAsProjectRoot()}
                        >
                          {getUiText("sec1.useAsProjectRoot", lang)}
                        </button>
                        <button
                          type="button"
                          className="btn-ghost btn-sm"
                          onClick={() => {
                            setParentDir(settings.project_root);
                            setParentDirEdited(false);
                            setReviewRefreshNonce((n) => n + 1);
                          }}
                        >
                          {getUiText("modal.cancel", lang)}
                        </button>
                      </div>
                    </div>
                  )}
                  {!isTargetOutsideRoot && blockedTargetReason && (
                    <div className="outside-root-error" role="alert">
                      {tEngine(
                        `target.${blockedTargetReason}`,
                        { path: targetDir },
                        lang
                      )}
                    </div>
                  )}
                </div>

                <div className="derived-strip">
                  <span>
                    <span className="muted-tag">
                      {getUiText("sec1.derivedFolder", lang)}:
                    </span>{" "}
                    <span className="mono-inline">{derived.folder_name}</span>
                  </span>
                  {pythonEnabled && (
                    <span>
                      <span className="muted-tag">
                        {getUiText("sec1.derivedPackage", lang)}:
                      </span>{" "}
                      <span className="mono-inline">{derived.package_name}</span>
                    </span>
                  )}
                  <span>
                    <span className="muted-tag">
                      {getUiText("sec1.targetDir", lang)}:
                    </span>{" "}
                    <span className="mono-inline">{targetDir}</span>
                  </span>
                  {!isTargetOutsideRoot &&
                    !blockedTargetReason &&
                    (targetCheck?.creates_parent ||
                      review?.items.some(
                        (i) =>
                          i.id === "target" &&
                          i.key === "target.free_new_parent"
                      )) && (
                      <div className="target-new-parent-note" role="status">
                        <span className="info-icon-badge" aria-hidden="true">
                          i
                        </span>
                        <span className="target-new-parent-body">
                          <strong className="info-note-prefix">
                            {getUiText("sec1.newFolderBadge", lang)}
                          </strong>{" "}
                          {tEngine(
                            "target.free_new_parent",
                            { path: targetDir, parent: normalizedParent },
                            lang
                          )}
                        </span>
                      </div>
                    )}
                </div>

                <label className="field">
                  <span className="field-label">
                    {getUiText("sec1.description", lang)}
                  </span>
                  <input
                    type="text"
                    className="input"
                    autoCapitalize="off"
                    autoCorrect="off"
                    spellCheck={false}
                    maxLength={200}
                    value={draft.github.description}
                    placeholder={getUiText("sec1.descriptionPlaceholder", lang)}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        github: { ...prev.github, description: e.target.value },
                      }))
                    }
                  />
                </label>

                {(() => {
                  const licenseRequired = isLicenseChoiceRequired(draft.github);
                  return (
                    <label className="field">
                      <span className="field-label">
                        {getUiText("sec1.license", lang)}
                      </span>
                      <select
                        className="input"
                        value={getLicenseSelectValue(
                          draft.github.license,
                          licenseRequired
                        )}
                        onChange={(e) => {
                          const val = parseLicenseSelectValue(e.target.value);
                          setDraft((prev) => ({
                            ...prev,
                            github: { ...prev.github, license: val },
                          }));
                        }}
                      >
                        {licenseRequired ? (
                          <option value="">
                            {getUiText("sec1.licensePleaseChoose", lang)}
                          </option>
                        ) : (
                          <option value="">
                            {getUiText("sec1.licenseNoneDefault", lang)}
                          </option>
                        )}
                        <option value="MIT">MIT</option>
                        <option value="Apache-2.0">Apache-2.0</option>
                        <option value="GPL-3.0">GPL-3.0</option>
                        {licenseRequired && (
                          <option value="none">
                            {getUiText("sec1.licenseNoLicense", lang)}
                          </option>
                        )}
                      </select>
                      {licenseRequired && (
                        <span className="field-hint">
                          {getUiText("sec1.licensePublicHint", lang)}
                        </span>
                      )}
                    </label>
                  );
                })()}

                <div className="expand-block">
                  <button
                    type="button"
                    className="link-btn"
                    onClick={() => setReadmeOpen((v) => !v)}
                  >
                    {readmeOpen ? "▾" : "▸"}{" "}
                    {getUiText("sec1.readmeToggle", lang)}
                    {changedFields.includes("readme_intro") && (
                      <span className="changed-pill inline-pill">
                        {getUiText("changed.badge", lang)}
                      </span>
                    )}
                  </button>
                  {readmeOpen && (
                    <label className="field nested-field">
                      <span className="field-label">
                        {getUiText("sec1.readmeLabel", lang)}
                      </span>
                      <textarea
                        className={`input textarea ${
                          changedFields.includes("readme_intro")
                            ? "is-chat-updated"
                            : ""
                        }`}
                        autoCapitalize="off"
                        autoCorrect="off"
                        spellCheck={false}
                        rows={2}
                        maxLength={2000}
                        value={draft.readme_intro}
                        onChange={(e) =>
                          setDraft((prev) => ({
                            ...prev,
                            readme_intro: e.target.value,
                          }))
                        }
                      />
                    </label>
                  )}
                </div>

                <div className="field">
                  <span className="field-label">
                    {getUiText("sec1.foldersLabel", lang)}
                  </span>
                  <div className="folder-input-row">
                    <input
                      type="text"
                      className="input mono-inline"
                      autoCapitalize="off"
                      autoCorrect="off"
                      spellCheck={false}
                      value={folderInput}
                      placeholder={getUiText("sec1.foldersPlaceholder", lang)}
                      onChange={(e) => setFolderInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          handleAddFolder();
                        }
                      }}
                    />
                    <button
                      type="button"
                      className="btn-secondary"
                      onClick={handleAddFolder}
                    >
                      {getUiText("sec1.foldersAdd", lang)}
                    </button>
                  </div>
                  {draft.folders.length > 0 && (
                    <div className="folder-chip-row">
                      {draft.folders.map((folder) => (
                        <span key={folder} className="folder-chip">
                          <span className="mono-inline">{folder}/</span>
                          <button
                            type="button"
                            className="chip-remove"
                            onClick={() => handleRemoveFolder(folder)}
                          >
                            ×
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {activeTab === "blocks" && (
              <div className="tab-content">
                {visibleAlwaysIncluded.length > 0 && (
                  <div className="always-box">
                    <button
                      type="button"
                      className="always-toggle"
                      onClick={() => setAlwaysOpen((v) => !v)}
                    >
                      {alwaysOpen ? "▾" : "▸"}{" "}
                      {getUiText("sec2.alwaysIncludedToggle", lang, {
                        count: visibleAlwaysIncluded.length,
                      })}
                    </button>
                    {alwaysOpen && (
                      <div className="always-grid">
                        {visibleAlwaysIncluded.map((item) => (
                          <div key={item.id} className="always-item">
                            <strong>
                              {resolveLocalized(item.label, lang)}
                            </strong>
                            <span>{resolveLocalized(item.detail, lang)}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                <div
                  className={
                    pythonEnabled ? "option-cards-2" : "option-cards-row"
                  }
                >
                  <label className="toggle-card compact-card">
                    <input
                      type="checkbox"
                      checked={draft.template_options.ci}
                      onChange={(e) =>
                        setDraft((prev) => ({
                          ...prev,
                          template_options: {
                            ...prev.template_options,
                            ci: e.target.checked,
                          },
                        }))
                      }
                    />
                    <div>
                      <div className="toggle-title">
                        {getUiText("sec2.optCi", lang)}
                      </div>
                      <div className="toggle-hint">
                        {(() => {
                          const ciSpec = getCiHintSpec(
                            activeBackend,
                            frontendEnabled
                          );
                          if (ciSpec.kind === "frontend") {
                            return getUiText(ciSpec.templateKey, lang);
                          }
                          const checks = getUiText(ciSpec.checksKey, lang);
                          const backendLabel = activeBackendObj
                            ? resolveLocalized(activeBackendObj.label, lang)
                            : activeBackend ?? "";
                          return getUiText(ciSpec.templateKey, lang, {
                            checks,
                            backend: backendLabel,
                          });
                        })()}
                      </div>
                      {hasPlaywrightAddon(draft) && (
                        <div className="toggle-hint">
                          {getUiText("sec2.optCiHintNoE2e", lang)}
                        </div>
                      )}
                      {desktopEnabled && (
                        <div className="toggle-hint">
                          {getUiText("sec2.optCiHintNoDesktop", lang)}
                        </div>
                      )}
                    </div>
                  </label>

                  <label className="toggle-card compact-card">
                    <input
                      type="checkbox"
                      checked={draft.template_options.agents_md}
                      onChange={(e) =>
                        setDraft((prev) => ({
                          ...prev,
                          template_options: {
                            ...prev.template_options,
                            agents_md: e.target.checked,
                          },
                        }))
                      }
                    />
                    <div>
                      <div className="toggle-title">
                        {getUiText("sec2.optAgents", lang)}
                      </div>
                      <div className="toggle-hint">
                        {getUiText("sec2.optAgentsHint", lang)}
                      </div>
                    </div>
                  </label>

                  {hasSelectedPart && (
                    <label className="toggle-card compact-card">
                      <input
                        type="checkbox"
                        checked={Boolean(draft.template_options.dependabot)}
                        onChange={(e) =>
                          setDraft((prev) => ({
                            ...prev,
                            template_options: {
                              ...prev.template_options,
                              dependabot: e.target.checked,
                            },
                          }))
                        }
                      />
                      <div>
                        <div className="toggle-title">
                          {getUiText("sec2.optDependabot", lang)}
                        </div>
                        <div className="toggle-hint">
                          {getUiText("sec2.optDependabotHint", lang)}
                        </div>
                      </div>
                    </label>
                  )}

                  {hasSelectedPart && (
                    <label className="toggle-card compact-card">
                      <input
                        type="checkbox"
                        checked={Boolean(draft.template_options.precommit)}
                        onChange={(e) =>
                          setDraft((prev) => ({
                            ...prev,
                            template_options: {
                              ...prev.template_options,
                              precommit: e.target.checked,
                            },
                          }))
                        }
                      />
                      <div>
                        <div className="toggle-title">
                          {getUiText("sec2.optPrecommit", lang)}
                        </div>
                        <div className="toggle-hint">
                          {getUiText("sec2.optPrecommitHint", lang)}
                        </div>
                      </div>
                    </label>
                  )}
                </div>

                {backendEnabled && activeBackend && (
                  <>
                <div className="pkg-toolbar">
                  <span className="field-label">
                    {getUiText("sec3.packagesTitle", lang, {
                      backend: activeBackendObj
                        ? resolveLocalized(activeBackendObj.label, lang)
                        : activeBackend,
                    })}{" "}
                    (
                    {getUiText("sec3.selectedCount", lang, {
                      count: draft.catalog_packages.length,
                    })}
                    )
                  </span>
                  <input
                    type="search"
                    className="input pkg-search-inline"
                    autoCapitalize="off"
                    autoCorrect="off"
                    spellCheck={false}
                    value={pkgSearch}
                    placeholder={getUiText("sec3.searchPlaceholder", lang)}
                    onChange={(e) => setPkgSearch(e.target.value)}
                  />
                </div>

                <div className="pkg-categories">
                  {groupedPackages.map(([areaName, pkgs]) => {
                    const selectedInArea = pkgs.filter((p) =>
                      draft.catalog_packages.includes(p.id)
                    ).length;
                    const isOpen =
                      pkgSearch.trim().length > 0 ||
                      openAreas[areaName] === true;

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
                            <span className="count-badge">
                              {selectedInArea}
                            </span>
                          )}
                        </button>

                        {isOpen && (
                          <div className="pkg-chip-grid">
                            {pkgs.map((pkg) => {
                              const addonOwners = getAutoPackageOwners(
                                pkg.id,
                                activeAddonIds,
                                availableAddons
                              );
                              const isAutoForAddon = addonOwners.length > 0;
                              const active =
                                isAutoForAddon ||
                                draft.catalog_packages.includes(pkg.id);
                              return (
                                <button
                                  key={pkg.id}
                                  type="button"
                                  disabled={isAutoForAddon}
                                  className={`pkg-chip ${
                                    active ? "is-active" : ""
                                  } ${isAutoForAddon ? "is-addon-auto" : ""}`}
                                  onClick={() => handleToggleCatalogPkg(pkg.id)}
                                >
                                  <div className="pkg-chip-top">
                                    <span className="pkg-chip-name">
                                      {pkg.name}
                                    </span>
                                    <span className="pkg-kind">{pkg.kind}</span>
                                  </div>
                                  {isAutoForAddon && (
                                    <div className="pkg-auto-tag">
                                      {getUiText("sec3.neededByAddons", lang, {
                                        addons: addonOwners
                                          .map((o) =>
                                            resolveLocalized(o.label, lang)
                                          )
                                          .join(", "),
                                      })}
                                    </div>
                                  )}
                                  <div className="pkg-chip-reason">
                                    {resolveLocalized(pkg.reason, lang)}
                                  </div>
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                <div className="field">
                  <span className="field-label">
                    {getUiText(
                      `sec3.addExtraLabel.${activeBackend}` as UiKey,
                      lang
                    )}
                  </span>
                  <div className="extra-pkg-input-wrap">
                    <div className="folder-input-row">
                      <input
                        type="text"
                        className={`input mono-inline ${
                          extraPkgError ? "is-input-error" : ""
                        }`}
                        autoCapitalize="off"
                        autoCorrect="off"
                        spellCheck={false}
                        value={extraPkgInput}
                        placeholder={getUiText(
                          `sec3.addExtraPlaceholder.${activeBackend}` as UiKey,
                          lang
                        )}
                        onFocus={() => setPkgSuggestOpen(true)}
                        onBlur={() => {
                          setPkgSuggestOpen(false);
                          setPkgSuggestIndex(-1);
                        }}
                        onChange={(e) => {
                          setExtraPkgInput(e.target.value);
                          setPkgSuggestOpen(true);
                          if (extraPkgError) setExtraPkgError(null);
                        }}
                        onKeyDown={(e) => {
                          const listVisible =
                            pkgSuggestOpen &&
                            extraPkgInput.trim().length > 0 &&
                            pkgSuggestions.length > 0;
                          if (listVisible && e.key === "ArrowDown") {
                            e.preventDefault();
                            setPkgSuggestIndex((i) =>
                              i + 1 < pkgSuggestions.length ? i + 1 : 0
                            );
                            return;
                          }
                          if (listVisible && e.key === "ArrowUp") {
                            e.preventDefault();
                            setPkgSuggestIndex((i) =>
                              i > 0 ? i - 1 : pkgSuggestions.length - 1
                            );
                            return;
                          }
                          if (listVisible && e.key === "Escape") {
                            e.preventDefault();
                            setPkgSuggestOpen(false);
                            setPkgSuggestIndex(-1);
                            return;
                          }
                          if (e.key === "Enter") {
                            e.preventDefault();
                            if (
                              listVisible &&
                              pkgSuggestIndex >= 0 &&
                              pkgSuggestions[pkgSuggestIndex]
                            ) {
                              applyPackageSuggestion(
                                pkgSuggestions[pkgSuggestIndex]
                              );
                            } else {
                              handleAddExtraPackage();
                            }
                          }
                        }}
                      />
                      <button
                        type="button"
                        className="btn-secondary choose-folder-btn"
                        onClick={handleAddExtraPackage}
                      >
                        {getUiText("sec3.addExtraBtn", lang)}
                      </button>
                    </div>
                    {pkgSuggestOpen &&
                      extraPkgInput.trim().length > 0 &&
                      pkgSuggestions.length > 0 && (
                        <ul className="pkg-suggest-list" role="listbox">
                          {pkgSuggestions.map((name, idx) => (
                            <li
                              key={name}
                              role="option"
                              aria-selected={idx === pkgSuggestIndex}
                            >
                              <button
                                type="button"
                                className={`pkg-suggest-item mono-inline ${
                                  idx === pkgSuggestIndex ? "is-active" : ""
                                }`}
                                onMouseDown={(e) => {
                                  e.preventDefault();
                                  applyPackageSuggestion(name);
                                }}
                              >
                                {name}
                              </button>
                            </li>
                          ))}
                        </ul>
                      )}
                  </div>
                  {extraPkgError && (
                    <div className="outside-root-error" role="alert">
                      {extraPkgError}
                    </div>
                  )}
                  {draft.extra_packages.length > 0 && (
                    <div className="folder-chip-row">
                      {draft.extra_packages.map((pkgSpec) => (
                        <span key={pkgSpec} className="extra-pkg-chip">
                          <span className="mono-inline">{pkgSpec}</span>
                          <button
                            type="button"
                            className="chip-remove"
                            onClick={() => handleRemoveExtraPackage(pkgSpec)}
                          >
                            ×
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                {draft.suggested_extra_packages.length > 0 && (
                  <div className="extra-packages-box">
                    <div className="extra-packages-title">
                      {getUiText("sec3.extraTitle", lang)}
                    </div>
                    <p className="extra-packages-hint">
                      {getUiText("sec3.extraHint", lang)}
                    </p>
                    <div className="extra-list">
                      {draft.suggested_extra_packages.map((pkgName) => (
                        <div key={pkgName} className="extra-row">
                          <div>
                            <span className="mono-inline">{pkgName}</span>{" "}
                            <span className="warning-tag">
                              {getUiText("sec3.extraInactive", lang)}
                            </span>
                          </div>
                          <button
                            type="button"
                            className="btn-secondary btn-sm"
                            onClick={() =>
                              void handleAllowSuggestedExtra(pkgName)
                            }
                          >
                            {getUiText("sec3.extraEnable", lang)}
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                {activeBackend === "go" && (
                  <p className="field-hint">
                    {getUiText("sec3.goModTidyHint", lang)}
                  </p>
                )}
                  </>
                )}

                {frontendEnabled && (
                  <>
                <div className="pkg-toolbar">
                  <span className="field-label">
                    {getUiText("sec3.frontendPackagesTitle", lang)} (
                    {getUiText("sec3.selectedCount", lang, {
                      count: (draft.frontend_catalog_packages ?? []).length,
                    })}
                    )
                  </span>
                  <input
                    type="search"
                    className="input pkg-search-inline"
                    autoCapitalize="off"
                    autoCorrect="off"
                    spellCheck={false}
                    value={fePkgSearch}
                    placeholder={getUiText("sec3.searchPlaceholder", lang)}
                    onChange={(e) => setFePkgSearch(e.target.value)}
                  />
                </div>

                <div className="pkg-categories">
                  {groupedFrontendPackages.map(([areaName, pkgs]) => {
                    const feSelectedIds = draft.frontend_catalog_packages ?? [];
                    const selectedInArea = pkgs.filter((p) =>
                      feSelectedIds.includes(p.id)
                    ).length;
                    const isOpen =
                      fePkgSearch.trim().length > 0 ||
                      openFeAreas[areaName] === true;

                    return (
                      <div key={`fe-${areaName}`} className="pkg-category-tile">
                        <button
                          type="button"
                          className="pkg-category-head"
                          onClick={() =>
                            setOpenFeAreas((prev) => ({
                              ...prev,
                              [areaName]: !isOpen,
                            }))
                          }
                        >
                          <span>
                            {isOpen ? "▾" : "▸"} {areaName}
                          </span>
                          {selectedInArea > 0 && (
                            <span className="count-badge">
                              {selectedInArea}
                            </span>
                          )}
                        </button>

                        {isOpen && (
                          <div className="pkg-chip-grid">
                            {pkgs.map((pkg) => {
                              const active = feSelectedIds.includes(pkg.id);
                              return (
                                <button
                                  key={pkg.id}
                                  type="button"
                                  className={`pkg-chip ${
                                    active ? "is-active" : ""
                                  }`}
                                  onClick={() =>
                                    handleToggleFrontendCatalogPkg(pkg.id)
                                  }
                                >
                                  <div className="pkg-chip-top">
                                    <span className="pkg-chip-name">
                                      {pkg.name}
                                    </span>
                                    <span className="pkg-kind">{pkg.kind}</span>
                                  </div>
                                  <div className="pkg-chip-reason">
                                    {resolveLocalized(pkg.reason, lang)}
                                  </div>
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                <div className="field">
                  <span className="field-label">
                    {getUiText("sec3.addExtraLabel.node", lang)}
                  </span>
                  <div className="extra-pkg-input-wrap">
                    <div className="folder-input-row">
                      <input
                        type="text"
                        className={`input mono-inline ${
                          feExtraPkgError ? "is-input-error" : ""
                        }`}
                        autoCapitalize="off"
                        autoCorrect="off"
                        spellCheck={false}
                        value={feExtraPkgInput}
                        placeholder={getUiText(
                          "sec3.addExtraPlaceholder.node",
                          lang
                        )}
                        onFocus={() => setFePkgSuggestOpen(true)}
                        onBlur={() => {
                          setFePkgSuggestOpen(false);
                          setFePkgSuggestIndex(-1);
                        }}
                        onChange={(e) => {
                          setFeExtraPkgInput(e.target.value);
                          setFePkgSuggestOpen(true);
                          if (feExtraPkgError) setFeExtraPkgError(null);
                        }}
                        onKeyDown={(e) => {
                          const listVisible =
                            fePkgSuggestOpen &&
                            feExtraPkgInput.trim().length > 0 &&
                            fePkgSuggestions.length > 0;
                          if (listVisible && e.key === "ArrowDown") {
                            e.preventDefault();
                            setFePkgSuggestIndex((i) =>
                              i + 1 < fePkgSuggestions.length ? i + 1 : 0
                            );
                            return;
                          }
                          if (listVisible && e.key === "ArrowUp") {
                            e.preventDefault();
                            setFePkgSuggestIndex((i) =>
                              i > 0 ? i - 1 : fePkgSuggestions.length - 1
                            );
                            return;
                          }
                          if (listVisible && e.key === "Escape") {
                            e.preventDefault();
                            setFePkgSuggestOpen(false);
                            setFePkgSuggestIndex(-1);
                            return;
                          }
                          if (e.key === "Enter") {
                            e.preventDefault();
                            if (
                              listVisible &&
                              fePkgSuggestIndex >= 0 &&
                              fePkgSuggestIndex < fePkgSuggestions.length
                            ) {
                              applyFrontendPackageSuggestion(
                                fePkgSuggestions[fePkgSuggestIndex]
                              );
                            } else {
                              handleAddFrontendExtraPackage();
                            }
                          }
                        }}
                      />
                      <button
                        type="button"
                        className="btn-secondary"
                        onClick={handleAddFrontendExtraPackage}
                      >
                        {getUiText("sec3.addExtraBtn", lang)}
                      </button>
                    </div>
                    {fePkgSuggestOpen &&
                      feExtraPkgInput.trim().length > 0 &&
                      fePkgSuggestions.length > 0 && (
                        <ul className="pkg-suggest-list" role="listbox">
                          {fePkgSuggestions.map((name, idx) => (
                            <li
                              key={name}
                              role="option"
                              aria-selected={idx === fePkgSuggestIndex}
                            >
                              <button
                                type="button"
                                className={`pkg-suggest-item mono-inline ${
                                  idx === fePkgSuggestIndex ? "is-active" : ""
                                }`}
                                onMouseDown={(e) => {
                                  e.preventDefault();
                                  applyFrontendPackageSuggestion(name);
                                }}
                              >
                                {name}
                              </button>
                            </li>
                          ))}
                        </ul>
                      )}
                  </div>
                  {feExtraPkgError && (
                    <div className="outside-root-error" role="alert">
                      {feExtraPkgError}
                    </div>
                  )}
                  {(draft.frontend_extra_packages ?? []).length > 0 && (
                    <div className="folder-chip-row">
                      {(draft.frontend_extra_packages ?? []).map((pkgSpec) => (
                        <span key={pkgSpec} className="extra-pkg-chip">
                          <span className="mono-inline">{pkgSpec}</span>
                          <button
                            type="button"
                            className="chip-remove"
                            onClick={() =>
                              handleRemoveFrontendExtraPackage(pkgSpec)
                            }
                          >
                            ×
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                </div>
                  </>
                )}
              </div>
            )}

            {activeTab === "publish" && (
              <div className="tab-content">
                <label className="toggle-card">
                  <input
                    type="checkbox"
                    checked={draft.github.create}
                    onChange={(e) => {
                      const create = e.target.checked;
                      setDockerFieldErrors({});
                      setDraft((prev) => applyGithubCreateToDraft(prev, create));
                    }}
                  />
                  <div className="toggle-title">
                    {getUiText("sec4.createRepo", lang)}
                  </div>
                </label>

                {draft.github.create && (
                  <div className="github-subfields">
                    <div className="field-grid-2">
                      <label className="field">
                        <span className="field-label">
                          {getUiText("sec4.repoName", lang)}
                        </span>
                        <input
                          type="text"
                          className="input mono-inline"
                          autoCapitalize="off"
                          autoCorrect="off"
                          spellCheck={false}
                          value={draft.github.repo_name}
                          onChange={(e) =>
                            setDraft((prev) => ({
                              ...prev,
                              github: {
                                ...prev.github,
                                repo_name: e.target.value,
                              },
                            }))
                          }
                        />
                      </label>

                      <div className="field">
                        <span className="field-label">
                          {getUiText("sec4.visibility", lang)}
                        </span>
                        <div className="pill-row">
                          <button
                            type="button"
                            className={`pill-toggle ${
                              draft.github.visibility === "private"
                                ? "is-active"
                                : ""
                            }`}
                            onClick={() =>
                              setDraft((prev) => ({
                                ...prev,
                                github: {
                                  ...prev.github,
                                  visibility: "private",
                                  push: true,
                                },
                              }))
                            }
                          >
                            {getUiText("sec4.private", lang)}
                          </button>
                          <button
                            type="button"
                            className={`pill-toggle ${
                              draft.github.visibility === "public"
                                ? "is-active is-public"
                                : ""
                            }`}
                            onClick={() =>
                              setDraft((prev) => ({
                                ...prev,
                                github: {
                                  ...prev.github,
                                  visibility: "public",
                                  push: false,
                                },
                              }))
                            }
                          >
                            {getUiText("sec4.public", lang)}
                          </button>
                        </div>
                      </div>
                    </div>

                    {draft.github.visibility === "public" && (
                      <div className="public-box">
                        <div className="public-box-notice">
                          {getUiText("sec4.publicNotice", lang)}
                        </div>
                      </div>
                    )}

                    <label className="toggle-card compact-card">
                      <input
                        type="checkbox"
                        checked={draft.github.push}
                        onChange={(e) =>
                          setDraft((prev) => ({
                            ...prev,
                            github: {
                              ...prev.github,
                              push: e.target.checked,
                            },
                          }))
                        }
                      />
                      <div className="toggle-title">
                        {getUiText("sec4.pushCommit", lang)}
                      </div>
                    </label>
                  </div>
                )}

                <div className="docker-section">
                  <span className="field-label">
                    {getUiText("sec4.dockerTitle", lang)}
                  </span>

                  <div
                    className="pill-row docker-stage-row"
                    role="radiogroup"
                    aria-label={getUiText("sec4.dockerTitle", lang)}
                  >
                    {(
                      [
                        ["none", "sec4.dockerStageNone"],
                        ["file", "sec4.dockerStageFile"],
                        ["build", "sec4.dockerStageBuild"],
                        ["push", "sec4.dockerStagePush"],
                      ] as Array<[DockerStage, UiKey]>
                    ).map(([stageId, labelKey]) => {
                      const active = dockerStage === stageId;
                      return (
                        <button
                          key={stageId}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          disabled={!hasSelectedPart}
                          className={`pill-toggle ${active ? "is-active" : ""}`}
                          onClick={() => handleSelectDockerStage(stageId)}
                        >
                          {getUiText(labelKey, lang)}
                        </button>
                      );
                    })}
                  </div>

                  <div className="field-hint">
                    {!hasSelectedPart
                      ? getUiText("sec4.dockerNeedsPart", lang)
                      : getUiText(
                          dockerStage === "none"
                            ? "sec4.dockerStageHintNone"
                            : dockerStage === "file"
                              ? "sec4.dockerStageHintFile"
                              : dockerStage === "build"
                                ? "sec4.dockerStageHintBuild"
                                : "sec4.dockerStageHintPush",
                          lang
                        )}
                  </div>

                  {backendEnabled && Boolean(draft.template_options.postgres) && (
                    <div className="field-hint">
                      {getUiText("sec4.dockerPostgresNote", lang)}
                    </div>
                  )}

                  {dockerStage === "push" && (
                    <div className="docker-push-subblock">
                      <span className="muted-tag">
                        {getUiText("sec4.dockerPushTargetsLabel", lang)}
                      </span>
                      <div className="docker-push-targets-grid">
                        <label
                          className={`toggle-card compact-card ${
                            !ghcrPushAllowed ? "is-disabled" : ""
                          }`}
                        >
                          <input
                            type="checkbox"
                            disabled={!ghcrPushAllowed}
                            checked={draft.docker_push.includes("ghcr")}
                            onChange={(e) =>
                              handleToggleDockerPushTarget(
                                "ghcr",
                                e.target.checked
                              )
                            }
                          />
                          <div>
                            <div className="toggle-title">
                              {getUiText("sec4.dockerPushGhcr", lang)}
                            </div>
                            <div className="toggle-hint">
                              {getUiText("sec4.dockerPushGhcrHint", lang)}
                            </div>
                          </div>
                        </label>

                        <label className="toggle-card compact-card">
                          <input
                            type="checkbox"
                            checked={draft.docker_push.includes("dockerhub")}
                            onChange={(e) =>
                              handleToggleDockerPushTarget(
                                "dockerhub",
                                e.target.checked
                              )
                            }
                          />
                          <div>
                            <div className="toggle-title">
                              {getUiText("sec4.dockerPushHub", lang)}
                            </div>
                            <div className="toggle-hint">
                              {getUiText("sec4.dockerPushHubHint", lang)}
                            </div>
                          </div>
                        </label>
                      </div>
                    </div>
                  )}

                  {dockerFieldErrors.docker_build && (
                    <div className="field-inline-error" role="alert">
                      {dockerFieldErrors.docker_build}
                    </div>
                  )}
                  {dockerFieldErrors.docker_push && (
                    <div className="field-inline-error" role="alert">
                      {dockerFieldErrors.docker_push}
                    </div>
                  )}

                  {dockerStage === "push" &&
                    draft.docker_push.includes("dockerhub") && (
                      <label className="field docker-hub-user-field">
                        <span className="field-label">
                          {getUiText("sec4.dockerHubUser", lang)}
                        </span>
                        <input
                          type="text"
                          className={`input mono-inline ${
                            dockerFieldErrors.docker_hub_user
                              ? "is-input-error"
                              : ""
                          }`}
                          autoCapitalize="off"
                          autoCorrect="off"
                          spellCheck={false}
                          value={draft.docker_hub_user}
                          placeholder={getUiText(
                            "sec4.dockerHubUserPlaceholder",
                            lang
                          )}
                          onChange={(e) => {
                            setDockerFieldErrors((prev) => ({
                              ...prev,
                              docker_hub_user: undefined,
                            }));
                            setDraft((prev) => ({
                              ...prev,
                              docker_hub_user: e.target.value,
                            }));
                          }}
                        />
                        <span className="field-hint">
                          {getUiText("sec4.dockerHubUserHint", lang)}
                        </span>
                        {dockerFieldErrors.docker_hub_user && (
                          <div className="field-inline-error" role="alert">
                            {dockerFieldErrors.docker_hub_user}
                          </div>
                        )}
                      </label>
                    )}
                </div>

                <div className="apps-section">
                  <span className="field-label">
                    {getUiText("sec5.title", lang)}
                  </span>
                  <div className="pill-row">
                    {(["warp", "editor", "finder"] as AppChoice[]).map((app) => {
                      const active = draft.apps_to_open.includes(app);
                      const neutralLabel = getUiText(
                        `sec5.app.${app}` as UiKey,
                        lang
                      );
                      return (
                        <button
                          key={app}
                          type="button"
                          className={`pill-toggle ${active ? "is-active" : ""}`}
                          onClick={() => handleToggleApp(app)}
                        >
                          {neutralLabel}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
          </fieldset>
        </section>

        <ReviewPanel
          review={review}
          emptyReason={
            !hasSelectedPart
              ? getUiText("sec1.choosePartPrompt", lang)
              : !draft.project_name.trim()
                ? getUiText("review.emptyPrompt", lang)
                : liveReviewError
          }
          lang={lang}
          platform={options.platform}
          shortcutActive={
            activeView === "new" &&
            !settingsModalOpen &&
            !recipesModalOpen &&
            !saveRecipeModalOpen &&
            !saveProjectAsRecipeProject &&
            !helpModalOpen &&
            !connectModalOpen &&
            !confirmDialog &&
            !diffModal &&
            !addOptionsModal &&
            !updateModal &&
            !publishModal &&
            !githubRepoModal &&
            !deleteProjectModal &&
            !dockerUploadModal &&
            !checkProjectModal &&
            !pullRequestModal &&
            !mergeModal &&
            !branchesModal &&
            !commandsModalProject
          }
          availableAddons={availableAddons}
          availableFrontendAddons={availableFrontendAddons}
          isLocked={isDraftLocked}
          isCompleted={runResult?.ok === true}
          forceBlocked={
            !hasSelectedPart ||
            Boolean(blockedTargetReason) ||
            isTargetOutsideRoot
          }
          reopenedAfterFolderCreated={reopenedAfterFolderCreated}
          onRemoveFolder={handleRemoveFolder}
          onApplyPackageSuggestion={handleApplyPackageSuggestion}
          onApplyFrontendPackageSuggestion={
            handleApplyFrontendPackageSuggestion
          }
          onGenerate={() => void handleGenerate()}
          onBackToReview={handleBackToReview}
          onNewProject={handleStartFresh}
          onViewProject={handleViewCreatedProject}
          onOpenSaveRecipe={() => setSaveRecipeModalOpen(true)}
          savedPresetName={savedPresetName}
        />
      </main>
      )}

      {(() => {
        const consoleSource = selectConsoleSource(activeView, refitRunning);
        const showRefitConsole = consoleSource === "refit";
        return (
          <ConsoleDrawer
            lang={lang}
            expanded={consoleExpanded}
            onToggleExpand={() => setConsoleExpanded((v) => !v)}
            isRunning={showRefitConsole ? refitRunning : isRunning}
            steps={showRefitConsole ? refitSteps : steps}
            consoleLines={showRefitConsole ? refitConsoleLines : consoleLines}
            result={showRefitConsole ? null : runResult}
            startError={showRefitConsole ? null : startError}
            refitRunKind={showRefitConsole ? refitRunKind : null}
            desktopStartHint={
              showRefitConsole || !desktopEnabled
                ? null
                : { inFrontendSubdir: backendEnabled }
            }
            postgresStartHint={
              !showRefitConsole &&
              backendEnabled &&
              Boolean(draft.template_options.postgres)
            }
            idleText={
              showRefitConsole
                ? getUiText("console.idleProjects", lang)
                : undefined
            }
            showDockerHubResumeField={
              showRefitConsole ? false : showDockerHubResumeField
            }
            dockerHubResumeValue={resumeHubUser}
            dockerHubResumeError={resumeHubError}
            onChangeDockerHubResume={(val) => {
              setResumeHubUser(val);
              setResumeHubError(null);
            }}
            onDismissStartError={() => setStartError(null)}
            onResume={() => void handleResume()}
            onResumeWithDockerHub={() => void handleResume(resumeHubUser)}
            onReopenDraft={() => void handleReopenDraft()}
            onReset={handleStartFresh}
            onBackToReview={handleBackToReview}
          />
        );
      })()}

      {settingsModalOpen && (
        <SettingsModal
          lang={lang}
          settings={settings}
          platform={options.platform}
          appLabels={options.app_labels}
          canPickFolder={tauriRuntime}
          onPickFolder={(curr) => pickFolderNative(curr)}
          updateInfo={updateInfo}
          dismissingUpdate={dismissingUpdate}
          appUpdateSupported={appUpdateSupported}
          appUpdateState={appUpdateState}
          selfUpdateLocked={selfUpdateLocked}
          onDownloadAppUpdate={() => void handleDownloadAppUpdate()}
          onApplyAppUpdate={() => void handleApplyAppUpdate()}
          onCheckUpdateNow={handleManualCheckUpdate}
          onOpenUpdateUrl={handleOpenUpdateUrl}
          onDismissUpdate={() => void handleDismissUpdate()}
          onSave={(next) => void handleSaveSettings(next)}
          onClose={() => setSettingsModalOpen(false)}
        />
      )}

      {recipesModalOpen && (
        <RecipesModal
          lang={lang}
          recipes={visibleRecipes}
          activePresetId={draft.based_on_preset}
          locked={isDraftLocked}
          onLoad={handleLoadRecipe}
          onRename={handleRenameRecipe}
          onDelete={handleDeleteRecipe}
          onClose={() => setRecipesModalOpen(false)}
        />
      )}

      {connectModalOpen && (
        <ConnectChatModal
          lang={lang}
          chatReadsProjects={Boolean(settings.chat_reads_projects)}
          chatReadsProjectsReady={settingsLoaded}
          onToggleChatReadsProjects={handleToggleChatReadsProjects}
          onListClients={handleListClients}
          onConnectClient={handleConnectClient}
          onDisconnectClient={handleDisconnectClient}
          onClose={() => setConnectModalOpen(false)}
        />
      )}

      {saveRecipeModalOpen && (
        <SaveRecipeModal
          lang={lang}
          draft={draft}
          availableBackends={backendOptionsList}
          availableAddons={availableAddons}
          availableFrontendAddons={availableFrontendAddons}
          frontendFrameworks={frontendFrameworks}
          catalog={options.catalog}
          onSave={handleSaveNewRecipe}
          onClose={() => setSaveRecipeModalOpen(false)}
        />
      )}

      {confirmDialog?.type === "remove_preset" && (
        <ConfirmModal
          title={getUiText("modal.removePresetTitle", lang)}
          message={getUiText("modal.removePresetText", lang)}
          confirmLabel={getUiText("modal.removePresetConfirm", lang)}
          cancelLabel={getUiText("modal.cancel", lang)}
          onConfirm={() => {
            setConfirmDialog(null);
            executeRemovePreset();
          }}
          onCancel={() => setConfirmDialog(null)}
        />
      )}

      {confirmDialog?.type === "reset_options" && (
        <ConfirmModal
          title={getUiText("modal.resetOptionsTitle", lang)}
          message={getUiText("modal.resetOptionsText", lang)}
          confirmLabel={getUiText("modal.resetOptionsConfirm", lang)}
          cancelLabel={getUiText("modal.cancel", lang)}
          onConfirm={() => {
            setConfirmDialog(null);
            executeResetOptions();
          }}
          onCancel={() => setConfirmDialog(null)}
        />
      )}

      {confirmDialog?.type === "disable_python" && (
        <ConfirmModal
          title={getUiText(
            confirmDialog.clearUnfitPreset
              ? "modal.removePresetTitle"
              : "modal.disablePythonTitle",
            lang
          )}
          message={getUiText(
            confirmDialog.clearUnfitPreset
              ? "modal.removePresetText"
              : "modal.disablePythonText",
            lang
          )}
          confirmLabel={getUiText(
            confirmDialog.clearUnfitPreset
              ? "modal.removePresetConfirm"
              : "modal.disablePythonConfirm",
            lang
          )}
          cancelLabel={getUiText("modal.cancel", lang)}
          onConfirm={() => {
            const clearPreset = confirmDialog.clearUnfitPreset;
            setConfirmDialog(null);
            applyEcosystemToggle("python", clearPreset);
          }}
          onCancel={() => setConfirmDialog(null)}
        />
      )}

      {confirmDialog?.type === "disable_backend" && (() => {
        const found = backendOptionsList.find(
          (b) => b.id === confirmDialog.backend
        );
        const backend = found
          ? resolveLocalized(found.label, lang)
          : confirmDialog.backend;
        const unfit = confirmDialog.clearUnfitPreset;
        return (
          <ConfirmModal
            title={getUiText(
              unfit ? "modal.removePresetTitle" : "modal.disableBackendTitle",
              lang,
              { backend }
            )}
            message={getUiText(
              unfit ? "modal.removePresetText" : "modal.disableBackendText",
              lang,
              { backend }
            )}
            confirmLabel={getUiText(
              unfit
                ? "modal.removePresetConfirm"
                : "modal.disablePythonConfirm",
              lang
            )}
            cancelLabel={getUiText("modal.cancel", lang)}
            onConfirm={() => {
              const { backend: part, clearUnfitPreset } = confirmDialog;
              setConfirmDialog(null);
              applyEcosystemToggle(part, clearUnfitPreset);
            }}
            onCancel={() => setConfirmDialog(null)}
          />
        );
      })()}

      {confirmDialog?.type === "switch_backend" && (() => {
        const resolveBackendLabel = (id: BackendEcosystem) => {
          const found = backendOptionsList.find((b) => b.id === id);
          if (found) return resolveLocalized(found.label, lang);
          if (id === "python") return getUiText("sec1.partPython", lang);
          if (id === "node") return getUiText("sec1.partNode", lang);
          return id.charAt(0).toUpperCase() + id.slice(1);
        };
        const targetLabel = resolveBackendLabel(confirmDialog.target);
        const fromLabel = resolveBackendLabel(confirmDialog.from);
        const msgKey =
          confirmDialog.from === "python"
            ? confirmDialog.clearUnfitPreset
              ? "modal.switchFromPythonPresetText"
              : "modal.switchFromPythonText"
            : confirmDialog.clearUnfitPreset
              ? "modal.switchBackendGenericPresetText"
              : "modal.switchBackendGenericText";
        return (
          <ConfirmModal
            title={getUiText("modal.switchBackendTitle", lang, {
              target: targetLabel,
            })}
            message={getUiText(msgKey, lang, {
              target: targetLabel,
              from: fromLabel,
            })}
            confirmLabel={getUiText("modal.switchBackendConfirm", lang, {
              target: targetLabel,
            })}
            cancelLabel={getUiText("modal.cancel", lang)}
            onConfirm={() => {
              const target = confirmDialog.target;
              const clearPreset = confirmDialog.clearUnfitPreset;
              setConfirmDialog(null);
              applyEcosystemToggle(target, clearPreset);
            }}
            onCancel={() => setConfirmDialog(null)}
          />
        );
      })()}

      {confirmDialog?.type === "disable_frontend_unfit_preset" && (
        <ConfirmModal
          title={getUiText("modal.removePresetTitle", lang)}
          message={getUiText("modal.removePresetText", lang)}
          confirmLabel={getUiText("modal.removePresetConfirm", lang)}
          cancelLabel={getUiText("modal.cancel", lang)}
          onConfirm={() => {
            setConfirmDialog(null);
            applyEcosystemToggle("frontend", true);
          }}
          onCancel={() => setConfirmDialog(null)}
        />
      )}

      {confirmDialog?.type === "disable_frontend" && (
        <ConfirmModal
          title={getUiText("modal.disableFrontendTitle", lang)}
          message={getUiText("modal.disableFrontendText", lang)}
          confirmLabel={getUiText("modal.disablePythonConfirm", lang)}
          cancelLabel={getUiText("modal.cancel", lang)}
          onConfirm={() => {
            const clearPreset = confirmDialog.clearUnfitPreset;
            setConfirmDialog(null);
            applyEcosystemToggle("frontend", clearPreset);
          }}
          onCancel={() => setConfirmDialog(null)}
        />
      )}

      {confirmDialog?.type === "restart_like_project" && (
        <ConfirmModal
          title={getUiText("modal.restartLikeProjectTitle", lang)}
          message={getUiText("modal.restartLikeProjectText", lang, {
            name: confirmDialog.project.name,
          })}
          confirmLabel={getUiText("modal.restartLikeProjectConfirm", lang)}
          cancelLabel={getUiText("modal.cancel", lang)}
          onConfirm={() => {
            const targetProject = confirmDialog.project;
            setConfirmDialog(null);
            void executeRestartLikeProject(targetProject);
          }}
          onCancel={() => setConfirmDialog(null)}
        />
      )}

      {confirmDialog?.type === "remove_project" && (
        <ConfirmModal
          title={getUiText("modal.removeProjectTitle", lang)}
          message={getUiText("modal.removeProjectText", lang)}
          confirmLabel={getUiText("modal.removeProjectConfirm", lang)}
          cancelLabel={getUiText("modal.cancel", lang)}
          onConfirm={() => {
            const targetProject = confirmDialog.project;
            setConfirmDialog(null);
            void handleRemoveProject(targetProject);
          }}
          onCancel={() => setConfirmDialog(null)}
        />
      )}

      {confirmDialog?.type === "unlink_remote" && (
        <ConfirmModal
          title={getUiText("modal.unlinkRemoteTitle", lang)}
          message={getUiText("modal.unlinkRemoteText", lang)}
          confirmLabel={getUiText("modal.unlinkRemoteConfirm", lang)}
          cancelLabel={getUiText("modal.cancel", lang)}
          onConfirm={() => {
            const targetProject = confirmDialog.project;
            setConfirmDialog(null);
            void handleUnlinkRemoteFromCard(targetProject);
          }}
          onCancel={() => setConfirmDialog(null)}
        />
      )}

      {confirmDialog?.type === "unlink_docker_hub" && (
        <ConfirmModal
          title={getUiText("modal.unlinkDockerHubTitle", lang)}
          message={getUiText("modal.unlinkDockerHubText", lang)}
          confirmLabel={getUiText("modal.unlinkDockerHubConfirm", lang)}
          cancelLabel={getUiText("modal.cancel", lang)}
          onConfirm={() => {
            const targetProject = confirmDialog.project;
            setConfirmDialog(null);
            void handleUnlinkDockerHubFromCard(targetProject);
          }}
          onCancel={() => setConfirmDialog(null)}
        />
      )}

      {diffModal && (
        <TemplateDiffModal
          lang={lang}
          project={diffModal.project}
          loading={diffModal.loading}
          diff={diffModal.diff}
          errorMessage={diffModal.error}
          onOpenAddOptions={() => handleOpenAddOptions(diffModal.project)}
          onOpenUpdateFromTemplate={() =>
            handleOpenUpdateFromTemplate(diffModal.project)
          }
          onClose={() => setDiffModal(null)}
        />
      )}

      {updateModal && (
        <UpdateFromTemplateModal
          lang={lang}
          project={updateModal.project}
          running={updateModal.running}
          result={updateModal.result}
          runError={updateModal.error}
          fileChangedError={updateModal.fileChanged}
          onFetchPreview={handleFetchUpdatePreview}
          onConfirm={handleRunUpdateFromTemplate}
          onReloadDiff={() => {
            const target = updateModal.project;
            setUpdateModal(null);
            void handleCompareTemplate(target);
          }}
          onClose={() => {
            if (!updateModal.running) {
              setUpdateModal(null);
            }
          }}
        />
      )}

      {commandsModalProject && (
        <CommandsModal
          lang={lang}
          project={commandsModalProject}
          onClose={() => setCommandsModalProject(null)}
        />
      )}

      {branchesModal && (
        <BranchesModal
          lang={lang}
          project={branchesModal.project}
          reloadNonce={branchesModal.reloadNonce}
          suspended={Boolean(
            publishModal || githubRepoModal || pullRequestModal || mergeModal
          )}
          onFetchBranches={handleFetchBranches}
          onSwitchBranch={handleSwitchBranch}
          onCleanupBranch={handleCleanupBranch}
          onOpenCommit={handleOpenCommit}
          onOpenMerge={handleOpenMergeIntoDefault}
          onOpenPush={handleOpenPush}
          onOpenCreatePr={handleOpenCreatePr}
          onClose={() => setBranchesModal(null)}
        />
      )}

      {publishModal && (
        <PublishModal
          lang={lang}
          platform={options.platform}
          project={publishModal.project}
          initialMode={publishModal.initialMode}
          initialIsDefaultBranch={publishModal.initialIsDefaultBranch ?? null}
          running={publishModal.running}
          commitResult={publishModal.commitResult}
          commitError={publishModal.commitError}
          pushResult={publishModal.pushResult}
          pushError={publishModal.pushError}
          unlinking={publishModal.unlinking}
          unlinkError={publishModal.unlinkError}
          onFetchCommitPreview={handleFetchCommitPreview}
          onConfirmCommit={handleRunCommitProject}
          onFetchPushPreview={handleFetchPushPreview}
          onConfirmPush={handleRunPushProject}
          onUnlinkAndCreateRepo={handleUnlinkAndCreateRepo}
          onOpenCreatePr={(p) => {
            setPublishModal(null);
            handleOpenCreatePr(p);
          }}
          onOpenMergeIntoDefault={(p) => {
            setPublishModal(null);
            handleOpenMergeIntoDefault(p);
          }}
          onClearCommitError={() =>
            setPublishModal((prev) =>
              prev ? { ...prev, commitError: null } : prev
            )
          }
          onOpenLinkError={(msg) => setProjectsError(msg)}
          onClose={() => {
            if (!publishModal.running) {
              const path = publishModal.project.path;
              setPublishModal(null);
              notifyBranchesChildClosed(path);
            }
          }}
        />
      )}

      {githubRepoModal && (
        <GitHubRepoModal
          lang={lang}
          project={githubRepoModal.project}
          running={githubRepoModal.running}
          result={githubRepoModal.result}
          runError={githubRepoModal.error}
          onFetchPreview={handleFetchGithubPreview}
          onConfirmCreate={handleRunCreateGithubRepo}
          onOpenPush={(p) => {
            setGithubRepoModal(null);
            handleOpenPush(p);
          }}
          onOpenLinkError={(msg) => setProjectsError(msg)}
          onClose={() => {
            if (!githubRepoModal.running) {
              const path = githubRepoModal.project.path;
              setGithubRepoModal(null);
              notifyBranchesChildClosed(path);
            }
          }}
        />
      )}

      {helpModalOpen && (
        <HelpModal
          lang={lang}
          onLanguageChange={handleLanguageSwitch}
          onClose={() => setHelpModalOpen(false)}
        />
      )}

      {deleteProjectModal && (
        <DeleteProjectModal
          lang={lang}
          project={deleteProjectModal.project}
          onFetchPreview={(project) =>
            liveTauri
              ? requestProjectDeletePreview(project.path)
              : getMockProjectDeletePreview(project.path)
          }
          onConfirm={async (project, confirmName) => {
            if (liveTauri) {
              await requestDeleteProject(project.path, confirmName);
            } else {
              await runMockDeleteProject(project, confirmName);
              removeMockProject(projects, project.path);
            }
          }}
          onListChanged={() => void loadProjects(false, true)}
          onClose={() => setDeleteProjectModal(null)}
        />
      )}

      {dockerUploadModal && (
        <DockerUploadModal
          lang={lang}
          project={dockerUploadModal.project}
          running={dockerUploadModal.running}
          steps={dockerUploadModal.steps}
          outputLines={dockerUploadModal.outputLines}
          result={dockerUploadModal.result}
          runError={dockerUploadModal.error}
          onFetchPreview={handleFetchDockerPreview}
          onConfirmUpload={handleRunDockerUpload}
          onClearError={() =>
            setDockerUploadModal((prev) =>
              prev ? { ...prev, error: null } : prev
            )
          }
          onClose={() => {
            if (!dockerUploadModal.running) {
              setDockerUploadModal(null);
            }
          }}
        />
      )}

      {addOptionsModal && (
        <AddToProjectModal
          lang={lang}
          platform={options.platform}
          project={addOptionsModal.project}
          availableAddons={availableAddons}
          availableFrontendAddons={availableFrontendAddons}
          desktopOption={options.desktop}
          running={addOptionsModal.running}
          result={addOptionsModal.result}
          runError={addOptionsModal.error}
          onFetchPreview={handleFetchAdditionPreview}
          onConfirm={handleRunAddToProject}
          onClose={() => {
            if (!addOptionsModal.running) {
              setAddOptionsModal(null);
            }
          }}
        />
      )}

      {checkProjectModal && (
        <CheckProjectModal
          lang={lang}
          project={checkProjectModal.project}
          running={checkProjectModal.running}
          outputLines={checkProjectModal.outputLines}
          result={checkProjectModal.result}
          runError={checkProjectModal.error}
          onRerun={(p) => void handleRunCheckProject(p)}
          onClose={() => {
            if (!checkProjectModal.running) {
              setCheckProjectModal(null);
            }
          }}
        />
      )}

      {pullRequestModal && (
        <PullRequestModal
          lang={lang}
          platform={options.platform}
          project={pullRequestModal.project}
          running={pullRequestModal.running}
          outputLines={pullRequestModal.outputLines}
          result={pullRequestModal.result}
          runError={pullRequestModal.error}
          onFetchPreview={handleFetchPrPreview}
          onConfirm={handleRunCreatePullRequest}
          onOpenLinkError={(msg) => setProjectsError(msg)}
          onClose={() => {
            if (!pullRequestModal.running) {
              const path = pullRequestModal.project.path;
              setPullRequestModal(null);
              notifyBranchesChildClosed(path);
            }
          }}
        />
      )}

      {mergeModal && (
        <MergeIntoDefaultModal
          lang={lang}
          platform={options.platform}
          project={mergeModal.project}
          branch={mergeModal.branch}
          running={mergeModal.running}
          outputLines={mergeModal.outputLines}
          result={mergeModal.result}
          runError={mergeModal.error}
          onFetchPreview={handleFetchMergePreview}
          onConfirm={handleRunMergeIntoDefault}
          onOpenPush={(p) => {
            setMergeModal(null);
            handleOpenPush(p);
          }}
          onClose={() => {
            if (!mergeModal.running) {
              const path = mergeModal.project.path;
              setMergeModal(null);
              notifyBranchesChildClosed(path);
            }
          }}
        />
      )}

      {saveProjectAsRecipeProject && (
        <SaveRecipeModal
          lang={lang}
          projectName={saveProjectAsRecipeProject.name}
          onSave={(name, desc) =>
            handleSaveProjectAsRecipe(saveProjectAsRecipeProject, name, desc)
          }
          onClose={() => setSaveProjectAsRecipeProject(null)}
        />
      )}
    </div>
  );
}
