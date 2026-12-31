import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import {
  buildCardActionSections,
  buildOneTimeStartApps,
  canConfirmOneTimeStart,
  classifyStartOutcome,
  computeCardMenuPosition,
  findDuplicateProjectNames,
  formatProjectDescription,
  getCardFolderSuffix,
  getInitialOneTimeStartApps,
  getProjectCardCapabilities,
  getProjectGitPills,
  getSafeDockerHubLinks,
  getUploadGithubTarget,
  hasAnyProjectCreatedAt,
  hasProjectCommands,
  isActiveProjectCard,
  isSafeGithubUrl,
  loadProjectSortOrder,
  partitionProjects,
  saveProjectSortOrder,
  selectActiveProjectPath,
  shouldShowVerifiedTemplateBadge,
  sortProjects,
  START_APP_ORDER,
  type CardActionDisabledReason,
  type CardActionItem,
  type ProjectSortOrder,
  type ProjectUpdateCheckValue,
} from "../engine/projectsLogic";
import {
  buildProjectCardChips,
  type ProjectChipLabels,
} from "../engine/refitLogic";
import { isTauriRuntime, openExternalLink } from "../engine/tauriBridge";
import { resolveLocalized } from "../i18n/translate";
import { getUiText, type UiKey } from "../i18n/uiStrings";
import type {
  AppChoice,
  AppSettings,
  Language,
  OpenProjectFailure,
  OpenProjectResponse,
  OptionsResponse,
  ProjectEntry,
  ProjectGitStatus,
} from "../types/contract";

const MAX_CONCURRENT_STATUS = 2;

interface CardExternalLinkProps {
  href: string;
  label: string;
  lang: Language;
  onOpenLinkError: (message: string) => void;
}

function CardExternalLink({
  href,
  label,
  lang,
  onOpenLinkError,
}: CardExternalLinkProps) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      onClick={(event) => {
        if (isTauriRuntime()) {
          event.preventDefault();
          void openExternalLink(href).catch(() => {
            onOpenLinkError(getUiText("link.openFailed", lang));
          });
        }
      }}
      className="result-link project-external-link"
    >
      <span>{label}</span>
      <span className="project-external-link-arrow" aria-hidden="true">
        ↗
      </span>
    </a>
  );
}

interface MyProjectsViewProps {
  lang: Language;
  projects: ProjectEntry[];
  loading: boolean;
  errorMessage: string | null;
  infoNotice?:
    | { kind: "visible"; projectName: string }
    | { kind: "hidden"; projectName: string; path: string }
    | null;
  focusCardSignal?: { path: string; nonce: number } | null;
  options: OptionsResponse;
  settings: AppSettings;
  canPickFolder: boolean;
  isMockMode: boolean;
  refreshNonce: number;
  externalBusyPath?: string | null;
  statusReloadSignal?: { path: string; nonce: number } | null;
  updateAvailableByPath?: Record<string, ProjectUpdateCheckValue>;
  cardErrorsByPath?: Record<string, string>;
  onRefresh: () => void;
  onDismissError: () => void;
  onDismissInfoNotice?: () => void;
  onUnhideFromNotice?: (path: string) => Promise<void>;
  onDismissCardError?: (path: string) => void;
  onOpenLinkError: (message: string) => void;
  onOpenSettings: () => void;
  onReturnToResultPage?: () => void;
  onFetchStatus: (path: string) => Promise<ProjectGitStatus | null>;
  onOpenProject: (
    path: string,
    apps?: AppChoice[]
  ) => Promise<OpenProjectResponse>;
  onRestartLikeProject: (project: ProjectEntry) => Promise<void>;
  onCompareTemplate: (project: ProjectEntry) => void;
  onOpenAddOptions: (project: ProjectEntry) => void;
  onAddProject: () => Promise<void>;
  onToggleHidden: (path: string, hidden: boolean) => Promise<void>;
  onRequestRemoveProject: (project: ProjectEntry) => void;
  onRequestUnlinkRemote: (project: ProjectEntry) => void;
  onRequestUnlinkDockerHub: (project: ProjectEntry) => void;
  onOpenCommit: (
    project: ProjectEntry,
    isDefaultBranch?: boolean | null
  ) => void;
  onOpenPush: (project: ProjectEntry) => void;
  onOpenCreateGithub: (project: ProjectEntry) => void;
  onOpenCheckProject: (project: ProjectEntry) => void;
  onOpenCommands: (project: ProjectEntry) => void;
  onOpenBranches: (project: ProjectEntry) => void;
  onOpenCreatePr: (project: ProjectEntry) => void;
  onOpenSaveAsSetup: (project: ProjectEntry) => void;
  onOpenDockerUpload: (project: ProjectEntry) => void;
  onOpenDeleteProject: (project: ProjectEntry) => void;
}

export function MyProjectsView({
  lang,
  projects,
  loading,
  errorMessage,
  infoNotice = null,
  focusCardSignal = null,
  options,
  settings,
  canPickFolder,
  isMockMode,
  refreshNonce,
  externalBusyPath = null,
  statusReloadSignal = null,
  updateAvailableByPath = {},
  cardErrorsByPath = {},
  onRefresh,
  onDismissError,
  onDismissInfoNotice,
  onUnhideFromNotice,
  onDismissCardError,
  onOpenLinkError,
  onOpenSettings,
  onReturnToResultPage,
  onFetchStatus,
  onOpenProject,
  onRestartLikeProject,
  onCompareTemplate,
  onOpenAddOptions,
  onAddProject,
  onToggleHidden,
  onRequestRemoveProject,
  onRequestUnlinkRemote,
  onRequestUnlinkDockerHub,
  onOpenCommit,
  onOpenPush,
  onOpenCreateGithub,
  onOpenCheckProject,
  onOpenCommands,
  onOpenBranches,
  onOpenCreatePr,
  onOpenSaveAsSetup,
  onOpenDockerUpload,
  onOpenDeleteProject,
}: MyProjectsViewProps) {
  const [showHidden, setShowHidden] = useState(false);
  const [sortOrder, setSortOrder] = useState<ProjectSortOrder>(() =>
    loadProjectSortOrder()
  );
  const [statusMap, setStatusMap] = useState<
    Record<string, ProjectGitStatus | "loading" | "error">
  >({});
  const [openFailuresByPath, setOpenFailuresByPath] = useState<
    Record<string, OpenProjectFailure[]>
  >({});
  const [openedAppsByPath, setOpenedAppsByPath] = useState<
    Record<string, AppChoice[]>
  >({});
  const [startNoAppsHintByPath, setStartNoAppsHintByPath] = useState<
    Record<string, boolean>
  >({});
  const [activeCardPath, setActiveCardPath] = useState<string | null>(null);
  const [startMenu, setStartMenu] = useState<{
    path: string;
    selection: AppChoice[];
    top: number;
    left: number;
  } | null>(null);
  const startMenuRef = useRef<HTMLDivElement | null>(null);
  const startMenuFirstInputRef = useRef<HTMLInputElement | null>(null);
  const startArrowRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const [actionsMenu, setActionsMenu] = useState<{
    path: string;
    top: number;
    left: number;
    placement: "below" | "above";
  } | null>(null);
  const actionsMenuRef = useRef<HTMLDivElement | null>(null);
  const actionsTriggerRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const actionsMenuItemRefs = useRef<HTMLButtonElement[]>([]);
  const openSuccessTimersRef = useRef<Record<string, number>>({});
  const mountedRef = useRef(true);
  const [busyPath, setBusyPath] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);

  const canSortByDate = useMemo(
    () => hasAnyProjectCreatedAt(projects),
    [projects]
  );

  const sortedProjects = useMemo(
    () => sortProjects(projects, canSortByDate ? sortOrder : "name"),
    [projects, canSortByDate, sortOrder]
  );

  const { visible, hidden } = useMemo(
    () => partitionProjects(sortedProjects),
    [sortedProjects]
  );

  function handleSortChange(next: ProjectSortOrder) {
    setSortOrder(next);
    saveProjectSortOrder(next);
  }

  const duplicateNames = useMemo(
    () => findDuplicateProjectNames(showHidden ? projects : visible),
    [projects, visible, showHidden]
  );

  const effectiveDefaultApps: AppChoice[] = settings.default_apps;

  const defaultAppsLabelText = useMemo(
    () =>
      effectiveDefaultApps
        .map((id) => options.app_labels?.[id] || id)
        .join(", "),
    [effectiveDefaultApps, options.app_labels]
  );

  // Lazy serial-friendly git status queue: only visible cards, max 2 in flight, cancelled on unmount
  const generationRef = useRef(0);
  const inFlightRef = useRef(0);
  const queueRef = useRef<string[]>([]);
  const queuedOrLoadedRef = useRef<Set<string>>(new Set());
  const cardNodesRef = useRef<Map<string, HTMLElement>>(new Map());
  const observerRef = useRef<IntersectionObserver | null>(null);
  const onFetchStatusRef = useRef(onFetchStatus);
  onFetchStatusRef.current = onFetchStatus;

  const pumpQueue = useCallback(() => {
    const myGen = generationRef.current;
    while (
      inFlightRef.current < MAX_CONCURRENT_STATUS &&
      queueRef.current.length > 0
    ) {
      const nextPath = queueRef.current.shift()!;
      inFlightRef.current += 1;
      setStatusMap((prev) => ({ ...prev, [nextPath]: "loading" }));
      void onFetchStatusRef
        .current(nextPath)
        .then((git) => {
          if (generationRef.current !== myGen) return;
          if (git) {
            setStatusMap((prev) => ({ ...prev, [nextPath]: git }));
          } else {
            setStatusMap((prev) => ({ ...prev, [nextPath]: "error" }));
          }
        })
        .catch(() => {
          if (generationRef.current !== myGen) return;
          setStatusMap((prev) => ({ ...prev, [nextPath]: "error" }));
        })
        .finally(() => {
          if (generationRef.current !== myGen) return;
          inFlightRef.current = Math.max(0, inFlightRef.current - 1);
          pumpQueue();
        });
    }
  }, []);

  const enqueuePath = useCallback(
    (path: string) => {
      if (queuedOrLoadedRef.current.has(path)) return;
      queuedOrLoadedRef.current.add(path);
      queueRef.current.push(path);
      pumpQueue();
    },
    [pumpQueue]
  );

  const handleRetryStatus = useCallback(
    (path: string) => {
      queuedOrLoadedRef.current.delete(path);
      enqueuePath(path);
    },
    [enqueuePath]
  );

  useEffect(() => {
    if (statusReloadSignal?.path) {
      handleRetryStatus(statusReloadSignal.path);
    }
  }, [statusReloadSignal, handleRetryStatus]);

  useEffect(() => {
    const currentGen = ++generationRef.current;
    inFlightRef.current = 0;
    queueRef.current = [];
    queuedOrLoadedRef.current = new Set();
    setStatusMap({});

    if (typeof IntersectionObserver === "undefined") {
      return () => {
        if (generationRef.current === currentGen) {
          generationRef.current += 1;
        }
      };
    }

    const obs = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            const p = (entry.target as HTMLElement).dataset.projectPath;
            if (p) {
              enqueuePath(p);
              obs.unobserve(entry.target);
            }
          }
        }
      },
      { rootMargin: "80px" }
    );
    observerRef.current = obs;

    for (const [, el] of cardNodesRef.current) {
      obs.observe(el);
    }

    return () => {
      obs.disconnect();
      observerRef.current = null;
      if (generationRef.current === currentGen) {
        generationRef.current += 1;
      }
      queueRef.current = [];
      inFlightRef.current = 0;
    };
  }, [refreshNonce, enqueuePath]);

  useEffect(() => {
    mountedRef.current = true;
    const timers = openSuccessTimersRef.current;
    return () => {
      mountedRef.current = false;
      for (const id of Object.values(timers)) {
        window.clearTimeout(id);
      }
    };
  }, []);

  useEffect(() => {
    if (!focusCardSignal?.path) return;
    const targetPath = focusCardSignal.path;
    setActiveCardPath((prev) => selectActiveProjectPath(prev, targetPath));
    window.requestAnimationFrame(() => {
      const node = cardNodesRef.current.get(targetPath);
      node?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    });
  }, [focusCardSignal]);

  const closeStartMenu = useCallback((returnFocus: boolean) => {
    setStartMenu((prev) => {
      if (prev && returnFocus) {
        const arrow = startArrowRefs.current.get(prev.path);
        window.setTimeout(() => arrow?.focus(), 0);
      }
      return null;
    });
  }, []);

  const closeActionsMenu = useCallback((returnFocus: boolean) => {
    setActionsMenu((prev) => {
      if (prev && returnFocus) {
        const trigger = actionsTriggerRefs.current.get(prev.path);
        window.setTimeout(() => trigger?.focus(), 0);
      }
      return null;
    });
  }, []);

  useLayoutEffect(() => {
    if (!actionsMenu || !actionsMenuRef.current) return;
    const trigger = actionsTriggerRefs.current.get(actionsMenu.path);
    if (!trigger) return;
    const triggerRect = trigger.getBoundingClientRect();
    const menuRect = actionsMenuRef.current.getBoundingClientRect();
    const next = computeCardMenuPosition(
      triggerRect,
      { width: window.innerWidth, height: window.innerHeight },
      { width: menuRect.width || 260, height: menuRect.height || 380 }
    );
    if (
      Math.abs(next.top - actionsMenu.top) > 1 ||
      Math.abs(next.left - actionsMenu.left) > 1 ||
      next.placement !== actionsMenu.placement
    ) {
      setActionsMenu((prev) => (prev ? { ...prev, ...next } : null));
    }
  }, [actionsMenu]);

  useEffect(() => {
    if (!actionsMenu) return;
    actionsMenuItemRefs.current[0]?.focus();

    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        closeActionsMenu(true);
        return;
      }
      if (e.key === "Tab") {
        closeActionsMenu(false);
        return;
      }
      const items = actionsMenuItemRefs.current.filter(Boolean);
      if (items.length === 0) return;
      const activeIdx = items.indexOf(
        document.activeElement as HTMLButtonElement
      );
      if (e.key === "ArrowDown") {
        e.preventDefault();
        const nextIdx = activeIdx < 0 ? 0 : (activeIdx + 1) % items.length;
        items[nextIdx]?.focus();
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        const prevIdx =
          activeIdx <= 0 ? items.length - 1 : activeIdx - 1;
        items[prevIdx]?.focus();
      } else if (e.key === "Home") {
        e.preventDefault();
        items[0]?.focus();
      } else if (e.key === "End") {
        e.preventDefault();
        items[items.length - 1]?.focus();
      }
    }
    function onPointerDown(e: MouseEvent) {
      const target = e.target as Node | null;
      if (!target) return;
      if (actionsMenuRef.current?.contains(target)) return;
      const trigger = actionsTriggerRefs.current.get(actionsMenu!.path);
      if (trigger?.contains(target)) return;
      closeActionsMenu(false);
    }
    function onScrollOrResize(e: Event) {
      if (
        e.type === "scroll" &&
        actionsMenuRef.current &&
        e.target instanceof Node &&
        actionsMenuRef.current.contains(e.target)
      ) {
        return;
      }
      closeActionsMenu(false);
    }

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("mousedown", onPointerDown);
    window.addEventListener("resize", onScrollOrResize);
    window.addEventListener("scroll", onScrollOrResize, true);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("resize", onScrollOrResize);
      window.removeEventListener("scroll", onScrollOrResize, true);
    };
  }, [actionsMenu, closeActionsMenu]);

  useEffect(() => {
    if (!startMenu) return;
    startMenuFirstInputRef.current?.focus();

    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        closeStartMenu(true);
      }
    }
    function onPointerDown(e: MouseEvent) {
      const target = e.target as Node | null;
      if (!target) return;
      if (startMenuRef.current?.contains(target)) return;
      const arrow = startArrowRefs.current.get(startMenu!.path);
      if (arrow?.contains(target)) return;
      closeStartMenu(false);
    }
    function onScrollOrResize() {
      closeStartMenu(false);
    }

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("mousedown", onPointerDown);
    window.addEventListener("resize", onScrollOrResize);
    window.addEventListener("scroll", onScrollOrResize, true);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("resize", onScrollOrResize);
      window.removeEventListener("scroll", onScrollOrResize, true);
    };
  }, [startMenu, closeStartMenu]);

  const registerCardRef = useCallback(
    (path: string) => (el: HTMLElement | null) => {
      const prev = cardNodesRef.current.get(path);
      if (prev && observerRef.current) {
        observerRef.current.unobserve(prev);
      }
      if (el) {
        cardNodesRef.current.set(path, el);
        if (observerRef.current) {
          observerRef.current.observe(el);
        } else {
          enqueuePath(path);
        }
      } else {
        cardNodesRef.current.delete(path);
      }
    },
    [enqueuePath]
  );

  const chipLabels: ProjectChipLabels = useMemo(() => {
    const frameworks: Record<string, string> = {};
    for (const fw of options.frontend_frameworks ?? []) {
      frameworks[fw.id] = resolveLocalized(fw.label, lang);
    }
    const addons: Record<string, string> = {};
    for (const a of options.addons ?? []) {
      addons[a.id] = resolveLocalized(a.label, lang);
    }
    const frontendAddons: Record<string, string> = {};
    for (const fa of options.frontend_addons ?? []) {
      frontendAddons[fa.id] = resolveLocalized(fa.label, lang);
    }
    const backends: Record<string, string> = {};
    for (const b of options.backends ?? []) {
      backends[b.id] = resolveLocalized(b.label, lang);
    }
    return {
      python: backends.python || getUiText("sec1.partPython", lang),
      node: backends.node || getUiText("projects.chipNode", lang),
      backends,
      frontend: getUiText("sec1.partFrontend", lang),
      desktop: getUiText("projects.chipDesktop", lang),
      frameworks,
      addons,
      frontendAddons,
      extras: {
        ci: getUiText("projects.extraChip.ci", lang),
        dockerfile: getUiText("projects.extraChip.dockerfile", lang),
        agents_md: getUiText("projects.extraChip.agents_md", lang),
        dependabot: getUiText("projects.extraChip.dependabot", lang),
        precommit: getUiText("projects.extraChip.precommit", lang),
        postgres: getUiText("projects.extraChip.postgres", lang),
        sqlite: getUiText("projects.extraChip.sqlite", lang),
      },
    };
  }, [
    options.backends,
    options.frontend_frameworks,
    options.addons,
    options.frontend_addons,
    lang,
  ]);

  function buildChips(project: ProjectEntry): string[] {
    return buildProjectCardChips(project, chipLabels);
  }

  function clearOpenedNotice(path: string) {
    const prevTimer = openSuccessTimersRef.current[path];
    if (prevTimer !== undefined) {
      window.clearTimeout(prevTimer);
      delete openSuccessTimersRef.current[path];
    }
    setOpenedAppsByPath((prev) => {
      if (!(path in prev)) return prev;
      const copy = { ...prev };
      delete copy[path];
      return copy;
    });
  }

  const effectiveBusyPath = busyPath ?? externalBusyPath;

  function openStartMenuFor(path: string) {
    if (effectiveBusyPath || loading) return;
    setActionsMenu(null);
    if (startMenu?.path === path) {
      closeStartMenu(false);
      return;
    }
    const anchor = startArrowRefs.current.get(path);
    const rect = anchor?.getBoundingClientRect();
    const menuWidth = 250;
    const menuHeight = 195;
    let left = rect ? rect.left - menuWidth + rect.width : 20;
    let top = rect ? rect.bottom + 6 : 20;
    if (left < 12) left = 12;
    if (left + menuWidth > window.innerWidth - 12) {
      left = Math.max(12, window.innerWidth - menuWidth - 12);
    }
    if (rect && top + menuHeight > window.innerHeight - 12) {
      top = Math.max(12, rect.top - menuHeight - 6);
    }
    setStartMenu({
      path,
      selection: getInitialOneTimeStartApps(effectiveDefaultApps),
      top,
      left,
    });
  }

  async function handleStartClick(path: string, explicitApps?: AppChoice[]) {
    if (effectiveBusyPath || loading) return;
    clearOpenedNotice(path);
    setStartNoAppsHintByPath((prev) => {
      if (!prev[path]) return prev;
      const copy = { ...prev };
      delete copy[path];
      return copy;
    });

    if (
      explicitApps === undefined &&
      classifyStartOutcome(effectiveDefaultApps, null) === "needs_settings"
    ) {
      setStartNoAppsHintByPath((prev) => ({ ...prev, [path]: true }));
      return;
    }

    setBusyPath(path);
    try {
      const res = await onOpenProject(path, explicitApps);
      if (!mountedRef.current) return;
      const outcome = classifyStartOutcome(effectiveDefaultApps, res);
      if (outcome === "needs_settings") {
        setOpenFailuresByPath((prev) => ({ ...prev, [path]: [] }));
        setStartNoAppsHintByPath((prev) => ({ ...prev, [path]: true }));
        return;
      }
      setOpenFailuresByPath((prev) => ({ ...prev, [path]: res.failed }));
      if (res.opened.length > 0) {
        setOpenedAppsByPath((prev) => ({ ...prev, [path]: res.opened }));
        openSuccessTimersRef.current[path] = window.setTimeout(() => {
          delete openSuccessTimersRef.current[path];
          if (!mountedRef.current) return;
          setOpenedAppsByPath((prev) => {
            if (!(path in prev)) return prev;
            const copy = { ...prev };
            delete copy[path];
            return copy;
          });
        }, 6000);
      }
    } finally {
      if (mountedRef.current) {
        setBusyPath(null);
      }
    }
  }

  async function handleRestartClick(project: ProjectEntry) {
    if (effectiveBusyPath || loading || project.manifest_state !== "ok") return;
    clearOpenedNotice(project.path);
    setBusyPath(project.path);
    try {
      await onRestartLikeProject(project);
    } finally {
      if (mountedRef.current) {
        setBusyPath(null);
      }
    }
  }

  async function handleHideClick(path: string, nextHidden: boolean) {
    if (effectiveBusyPath || loading) return;
    clearOpenedNotice(path);
    setBusyPath(path);
    try {
      await onToggleHidden(path, nextHidden);
    } finally {
      if (mountedRef.current) {
        setBusyPath(null);
      }
    }
  }

  function openActionsMenuFor(path: string) {
    if (effectiveBusyPath || loading) return;
    setStartMenu(null);
    if (actionsMenu?.path === path) {
      closeActionsMenu(false);
      return;
    }
    const trigger = actionsTriggerRefs.current.get(path);
    const rect = trigger?.getBoundingClientRect() ?? {
      top: 20,
      bottom: 50,
      left: 20,
      right: 120,
    };
    const pos = computeCardMenuPosition(
      rect,
      { width: window.innerWidth, height: window.innerHeight },
      { width: 260, height: 380 }
    );
    setActionsMenu({ path, ...pos });
  }

  function getCardActionLabel(
    item: CardActionItem,
    project: ProjectEntry
  ): string {
    switch (item.id) {
      case "create_github":
        return getUiText("projects.btnCreateGithub", lang);
      case "branches":
        return getUiText("projects.btnBranches", lang);
      case "create_pr":
        return getUiText("projects.btnCreatePr", lang);
      case "check_project":
        return getUiText("projects.btnCheckProject", lang);
      case "compare_template":
        return getUiText("projects.btnCompareTemplate", lang);
      case "add_options":
        return getUiText("projects.btnAddOptions", lang);
      case "upload_github":
        return getUiText("projects.btnUploadGithub", lang);
      case "docker_upload":
        return getUiText("projects.btnDockerUpload", lang);
      case "save_as_setup":
        return getUiText("projects.btnSaveAsSetup", lang);
      case "restart_setup":
        return getUiText("projects.btnRestart", lang);
      case "unlink_remote":
        return getUiText("projects.btnUnlinkRemote", lang);
      case "unlink_docker_hub":
        return getUiText("projects.btnUnlinkDockerHub", lang);
      case "toggle_hidden":
        return getUiText(
          project.hidden ? "projects.btnShowAgain" : "projects.btnHide",
          lang
        );
      case "remove_from_list":
        return getUiText("projects.btnRemove", lang);
      case "delete_project":
        return getUiText("deleteProject.btn", lang);
    }
  }

  function getCardActionDisabledText(
    reason: CardActionDisabledReason | null
  ): string | null {
    switch (reason) {
      case "busy":
        return getUiText("projects.actionDisabled.busy", lang);
      case "manifest_unreadable":
        return getUiText("projects.actionDisabled.manifestUnreadable", lang);
      case "manifest_newer":
        return getUiText("projects.actionDisabled.manifestNewer", lang);
      case "no_dockerfile":
        return getUiText("projects.actionDisabled.noDockerfile", lang);
      case "already_on_github":
        return getUiText("projects.actionDisabled.alreadyOnGithub", lang);
      case "git_unknown":
        return getUiText("projects.actionDisabled.gitUnknown", lang);
      default:
        return null;
    }
  }

  function handleSelectCardAction(
    item: CardActionItem,
    project: ProjectEntry
  ) {
    if (item.disabled) return;
    closeActionsMenu(true);
    switch (item.id) {
      case "create_github":
        onOpenCreateGithub(project);
        break;
      case "branches":
        onOpenBranches(project);
        break;
      case "create_pr":
        onOpenCreatePr(project);
        break;
      case "check_project":
        onOpenCheckProject(project);
        break;
      case "compare_template":
        onCompareTemplate(project);
        break;
      case "add_options":
        onOpenAddOptions(project);
        break;
      case "upload_github": {
        const rawGit = statusMap[project.path];
        const target = getUploadGithubTarget(
          rawGit && typeof rawGit === "object" ? rawGit : null
        );
        if (target === "commit") {
          onOpenCommit(
            project,
            rawGit && typeof rawGit === "object"
              ? (rawGit.is_default_branch ?? null)
              : null
          );
        } else if (target === "push") {
          onOpenPush(project);
        }
        break;
      }
      case "docker_upload":
        onOpenDockerUpload(project);
        break;
      case "save_as_setup":
        onOpenSaveAsSetup(project);
        break;
      case "restart_setup":
        void handleRestartClick(project);
        break;
      case "unlink_remote":
        onRequestUnlinkRemote(project);
        break;
      case "unlink_docker_hub":
        onRequestUnlinkDockerHub(project);
        break;
      case "toggle_hidden":
        void handleHideClick(project.path, !project.hidden);
        break;
      case "remove_from_list":
        onRequestRemoveProject(project);
        break;
      case "delete_project":
        onOpenDeleteProject(project);
        break;
    }
  }

  async function handleAddClick() {
    if (adding || loading) return;
    setAdding(true);
    try {
      await onAddProject();
    } finally {
      if (mountedRef.current) {
        setAdding(false);
      }
    }
  }

  function renderCard(project: ProjectEntry, cardIndex: number) {
    const chips = buildChips(project);
    const gitState = statusMap[project.path];
    const failures = openFailuresByPath[project.path] ?? [];
    const openedApps = openedAppsByPath[project.path] ?? [];
    const cardError = cardErrorsByPath[project.path] ?? null;
    const isBusy = effectiveBusyPath === project.path;
    const anyBusy = effectiveBusyPath !== null;
    const actionsDisabled = anyBusy || loading;
    const cardCaps = getProjectCardCapabilities(project);
    const canStart = cardCaps.allowStart && !actionsDisabled;
    const showNoAppsCardHint = Boolean(startNoAppsHintByPath[project.path]);
    const isStartMenuOpen = startMenu?.path === project.path;
    const isActionsMenuOpen = actionsMenu?.path === project.path;
    const cardDomId = `project-card-${project.hidden ? "hidden" : "visible"}-${cardIndex}`;
    const startDescId = `${cardDomId}-start-desc`;
    const actionsMenuId = `${cardDomId}-actions-menu`;
    const ribVerDescId = `${cardDomId}-rib-ver`;
    const titleId = `${cardDomId}-title`;
    const gitBothUnknown =
      gitState &&
      typeof gitState === "object" &&
      gitState.is_repo &&
      gitState.detached !== true &&
      gitState.branch === null &&
      gitState.dirty === null;
    const ribVersionTooltip = project.rib_version
      ? getUiText("projects.ribVersionTooltip", lang, {
          version: project.rib_version,
        })
      : undefined;

    const folderSuffix = getCardFolderSuffix(project, duplicateNames);
    const shortDescription = formatProjectDescription(project.description);
    const dockerHubLinks = getSafeDockerHubLinks(project.docker_hub_urls);
    const githubLinkUrl =
      gitState &&
      typeof gitState === "object" &&
      gitState.is_repo &&
      isSafeGithubUrl(gitState.github_url)
        ? gitState.github_url
        : null;

    return (
      <article
        key={project.path}
        ref={registerCardRef(project.path)}
        data-project-path={project.path}
        aria-labelledby={titleId}
        aria-describedby={ribVersionTooltip ? ribVerDescId : undefined}
        aria-busy={isBusy || undefined}
        onMouseDown={() =>
          setActiveCardPath((prev) =>
            selectActiveProjectPath(prev, project.path)
          )
        }
        onFocusCapture={() =>
          setActiveCardPath((prev) =>
            selectActiveProjectPath(prev, project.path)
          )
        }
        className={`project-card ${project.hidden ? "is-hidden-card" : ""} ${isBusy ? "is-busy" : ""} ${isActiveProjectCard(project.path, activeCardPath) ? "is-active-card" : ""}`}
      >
        <div className="project-card-head">
          <div className="project-card-title-col">
            <div className="project-card-title-row">
              <h3
                id={titleId}
                className="project-card-name"
                title={ribVersionTooltip}
              >
                {project.name}
                {folderSuffix && (
                  <span className="project-card-folder-suffix">
                    {" · "}
                    {folderSuffix}
                  </span>
                )}
              </h3>
              {ribVersionTooltip && (
                <span id={ribVerDescId} className="sr-only">
                  {ribVersionTooltip}
                </span>
              )}
              {cardCaps.showManifestWarning === "unreadable" && (
                <span className="warning-tag">
                  {getUiText("projects.manifestUnreadable", lang)}
                </span>
              )}
              {cardCaps.showManifestWarning === "newer_schema" && (
                <span className="warning-tag">
                  {getUiText("projects.manifestNewerSchema", lang)}
                </span>
              )}
              {shouldShowVerifiedTemplateBadge(project, updateAvailableByPath) && (
                <button
                  type="button"
                  className="project-template-badge"
                  disabled={actionsDisabled}
                  title={getUiText("projects.templateChangedTooltip", lang)}
                  onClick={() => onCompareTemplate(project)}
                >
                  {getUiText("projects.templateChangedBadge", lang)}
                </button>
              )}
            </div>
            {shortDescription && (
              <p
                className="project-card-description"
                title={shortDescription}
              >
                {shortDescription}
              </p>
            )}
            <div className="project-card-path mono-inline">
              {project.display_path}
            </div>
          </div>
        </div>

        {cardCaps.showNonRibNote ? (
          <div className="project-non-rib-note">
            {getUiText("projects.nonRibNote", lang)}
          </div>
        ) : chips.length > 0 ? (
          <div className="project-chip-row" title={ribVersionTooltip}>
            {chips.map((label) => (
              <span key={label} className="project-tech-chip">
                {label}
              </span>
            ))}
          </div>
        ) : null}

        <div className="project-git-row">
          {!gitState || gitState === "loading" ? (
            <span className="project-git-placeholder">
              {getUiText("projects.gitLoading", lang)}
            </span>
          ) : gitState === "error" || gitBothUnknown ? (
            <>
              <span className="project-git-placeholder">
                {getUiText("projects.gitPending", lang)}
              </span>
              <button
                type="button"
                className="link-btn"
                disabled={loading}
                onClick={() => handleRetryStatus(project.path)}
              >
                {getUiText("projects.gitRetry", lang)}
              </button>
            </>
          ) : !gitState.is_repo ? null : (
            <>
              {cardCaps.allowGitActions ? (
                <button
                  type="button"
                  className="project-git-branch is-clickable mono-inline"
                  disabled={actionsDisabled}
                  title={getUiText("projects.gitBranchTooltip", lang)}
                  onClick={() => onOpenBranches(project)}
                >
                  <span className="project-git-branch-icon" aria-hidden="true">
                    ☰
                  </span>
                  <span>
                    {gitState.detached === true
                      ? getUiText("projects.gitDetached", lang)
                      : gitState.branch ?? getUiText("projects.gitPending", lang)}
                  </span>
                </button>
              ) : (
                <span className="project-git-branch mono-inline">
                  {gitState.detached === true
                    ? getUiText("projects.gitDetached", lang)
                    : gitState.branch ?? getUiText("projects.gitPending", lang)}
                </span>
              )}
              {(() => {
                const pills = getProjectGitPills(gitState);
                return (
                  <>
                    {pills.showUncommitted && cardCaps.allowGitActions ? (
                      <button
                        type="button"
                        className="project-git-action is-dirty"
                        disabled={actionsDisabled}
                        title={getUiText("projects.gitDirtyActionTooltip", lang)}
                        onClick={() =>
                          onOpenCommit(
                            project,
                            gitState.is_default_branch ?? null
                          )
                        }
                      >
                        <span>{getUiText("projects.gitDirty", lang)}</span>
                        <span aria-hidden="true" className="project-git-action-sign">
                          ▸
                        </span>
                      </button>
                    ) : pills.showClean ? (
                      <span
                        className="project-git-badge is-clean"
                        title={getUiText("projects.gitCleanTooltip", lang)}
                      >
                        {getUiText("projects.gitClean", lang)}
                      </span>
                    ) : (
                      <span className="project-git-placeholder">
                        {getUiText("projects.gitPending", lang)}
                      </span>
                    )}
                    {pills.showNotPushed && cardCaps.allowGitActions && (
                      <button
                        type="button"
                        className="project-git-action is-ahead"
                        disabled={actionsDisabled}
                        title={getUiText("projects.gitNotPushedTooltip", lang)}
                        onClick={() => onOpenPush(project)}
                      >
                        <span>
                          {getUiText("projects.gitNotPushed", lang, {
                            count: pills.aheadCount,
                          })}
                        </span>
                        <span aria-hidden="true" className="project-git-action-sign">
                          ↑
                        </span>
                      </button>
                    )}
                  </>
                );
              })()}
            </>
          )}
        </div>

        {(githubLinkUrl || dockerHubLinks.length > 0) && (
          <div className="project-external-links">
            {githubLinkUrl && (
              <CardExternalLink
                href={githubLinkUrl}
                label={getUiText("projects.githubLink", lang)}
                lang={lang}
                onOpenLinkError={onOpenLinkError}
              />
            )}
            {dockerHubLinks.map((link) => (
              <CardExternalLink
                key={link.url}
                href={link.url}
                label={link.label}
                lang={lang}
                onOpenLinkError={onOpenLinkError}
              />
            ))}
          </div>
        )}

        <div className="project-card-actions-wrap">
          <div className="project-card-actions">
            <div className="start-split-btn">
              <button
                type="button"
                className="btn-primary btn-sm start-split-main"
                disabled={!canStart}
                aria-describedby={startDescId}
                title={
                  effectiveDefaultApps.length > 0
                    ? getUiText("projects.btnStartTooltip", lang, {
                        apps: defaultAppsLabelText,
                      })
                    : getUiText("projects.startNoAppsHint", lang)
                }
                onClick={() => void handleStartClick(project.path)}
              >
                {getUiText("projects.btnStart", lang)}
              </button>
              <button
                type="button"
                ref={(el) => {
                  if (el) {
                    startArrowRefs.current.set(project.path, el);
                  } else {
                    startArrowRefs.current.delete(project.path);
                  }
                }}
                className="btn-primary btn-sm start-split-arrow"
                disabled={actionsDisabled}
                aria-label={getUiText("projects.startMenuLabel", lang)}
                aria-haspopup="dialog"
                aria-expanded={isStartMenuOpen}
                onClick={() => openStartMenuFor(project.path)}
              >
                ▾
              </button>
            </div>
            <span id={startDescId} className="sr-only">
              {effectiveDefaultApps.length > 0
                ? getUiText("projects.btnStartTooltip", lang, {
                    apps: defaultAppsLabelText,
                  })
                : getUiText("projects.startNoAppsHint", lang)}
            </span>

            <button
              type="button"
              ref={(el) => {
                if (el) {
                  actionsTriggerRefs.current.set(project.path, el);
                } else {
                  actionsTriggerRefs.current.delete(project.path);
                }
              }}
              className="btn-secondary btn-sm project-actions-trigger"
              disabled={actionsDisabled}
              aria-haspopup="menu"
              aria-expanded={isActionsMenuOpen}
              aria-controls={isActionsMenuOpen ? actionsMenuId : undefined}
              onClick={() => openActionsMenuFor(project.path)}
              onKeyDown={(e) => {
                if (e.key === "ArrowDown" && !actionsDisabled) {
                  e.preventDefault();
                  if (!isActionsMenuOpen) openActionsMenuFor(project.path);
                }
              }}
            >
              <span>{getUiText("projects.btnActions", lang)}</span>
              <span aria-hidden="true">▾</span>
            </button>

            {hasProjectCommands(project) && (
              <button
                type="button"
                className="btn-secondary btn-sm"
                disabled={actionsDisabled}
                onClick={() => onOpenCommands(project)}
              >
                {getUiText("projects.btnCommands", lang)}
              </button>
            )}
          </div>
        </div>

        {showNoAppsCardHint && (
          <div className="project-start-no-apps" role="status">
            <span>{getUiText("projects.startNoAppsHint", lang)}</span>
            <div className="project-start-no-apps-actions">
              <button
                type="button"
                className="link-btn"
                onClick={() => {
                  setStartNoAppsHintByPath((prev) => {
                    const copy = { ...prev };
                    delete copy[project.path];
                    return copy;
                  });
                  onOpenSettings();
                }}
              >
                {getUiText("projects.openSettingsBtn", lang)}
              </button>
              <button
                type="button"
                className="link-btn projects-error-close"
                aria-label={getUiText("projects.dismissError", lang)}
                onClick={() =>
                  setStartNoAppsHintByPath((prev) => {
                    const copy = { ...prev };
                    delete copy[project.path];
                    return copy;
                  })
                }
              >
                ×
              </button>
            </div>
          </div>
        )}

        {cardError && (
          <div className="project-card-error" role="alert">
            <span>{cardError}</span>
            {onDismissCardError && (
              <button
                type="button"
                className="link-btn projects-error-close"
                aria-label={getUiText("projects.dismissError", lang)}
                onClick={() => onDismissCardError(project.path)}
              >
                ×
              </button>
            )}
          </div>
        )}

        {openedApps.length > 0 && (
          <div className="project-open-success" role="status">
            {getUiText("projects.openedNotice", lang, {
              apps: openedApps
                .map((id) => options.app_labels?.[id] || id)
                .join(", "),
            })}
          </div>
        )}

        {failures.length > 0 && (
          <div className="project-open-failures" role="status">
            {failures.map((f) => {
              const appName = options.app_labels?.[f.id] || f.id;
              const reasonText = getUiText(
                `projects.openFailed.${f.reason}` as UiKey,
                lang
              );
              return (
                <div key={`${f.id}-${f.reason}`}>
                  {appName}: {reasonText}
                </div>
              );
            })}
          </div>
        )}
      </article>
    );
  }

  return (
    <main className="projects-main">
      <section className="panel projects-panel">
        <div className="projects-panel-head">
          <div className="projects-panel-head-title">
            <h2 className="panel-title">{getUiText("projects.title", lang)}</h2>
            <p className="panel-subtitle">
              {getUiText("projects.subtitle", lang, {
                root: settings.project_root,
              })}
            </p>
          </div>
          <div className="projects-panel-head-actions">
            {canSortByDate && (
              <select
                className="mini-select"
                aria-label={getUiText("projects.sortLabel", lang)}
                title={getUiText("projects.sortLabel", lang)}
                value={sortOrder}
                onChange={(e) =>
                  handleSortChange(
                    e.target.value === "name" ? "name" : "newest"
                  )
                }
              >
                <option value="newest">
                  {getUiText("projects.sortNewest", lang)}
                </option>
                <option value="name">
                  {getUiText("projects.sortName", lang)}
                </option>
              </select>
            )}
            {onReturnToResultPage && (
              <button
                type="button"
                className="btn-secondary btn-sm"
                onClick={onReturnToResultPage}
              >
                {getUiText("projects.backToResultBtn", lang)}
              </button>
            )}
            <button
              type="button"
              className="btn-secondary btn-sm"
              disabled={adding || loading || (!canPickFolder && !isMockMode)}
              title={
                !canPickFolder && !isMockMode
                  ? getUiText("projects.addAppOnly", lang)
                  : getUiText("projects.addBtnTooltip", lang)
              }
              onClick={() => void handleAddClick()}
            >
              {getUiText("projects.addBtn", lang)}
            </button>
            <button
              type="button"
              className="btn-secondary btn-sm"
              disabled={loading || adding || effectiveBusyPath !== null}
              onClick={onRefresh}
            >
              {getUiText("projects.refresh", lang)}
            </button>
          </div>
        </div>

        {infoNotice && (
          <div className="projects-info-banner" role="status">
            <span>
              <strong>{infoNotice.projectName}</strong> —{" "}
              {getUiText(
                infoNotice.kind === "hidden"
                  ? "projects.alreadyInListHidden"
                  : "projects.alreadyInListInfo",
                lang
              )}
            </span>
            <div className="projects-info-banner-actions">
              {infoNotice.kind === "hidden" && onUnhideFromNotice && (
                <button
                  type="button"
                  className="btn-secondary btn-sm"
                  disabled={loading || effectiveBusyPath !== null}
                  onClick={() => void onUnhideFromNotice(infoNotice.path)}
                >
                  {getUiText("projects.btnShowAgain", lang)}
                </button>
              )}
              {onDismissInfoNotice && (
                <button
                  type="button"
                  className="link-btn projects-error-close"
                  aria-label={getUiText("projects.dismissError", lang)}
                  onClick={onDismissInfoNotice}
                >
                  ×
                </button>
              )}
            </div>
          </div>
        )}

        {errorMessage && (
          <div className="blocking-banner projects-error-banner" role="alert">
            <span>{errorMessage}</span>
            <button
              type="button"
              className="link-btn projects-error-close"
              aria-label={getUiText("projects.dismissError", lang)}
              onClick={onDismissError}
            >
              ×
            </button>
          </div>
        )}

        <div className="projects-scroll-body">
          {loading && projects.length === 0 ? (
            <div className="projects-empty-state">
              {getUiText("projects.loading", lang)}
            </div>
          ) : visible.length === 0 && hidden.length === 0 ? (
            <div className="projects-empty-state">
              <p className="projects-empty-text">
                {getUiText("projects.empty", lang, {
                  root: settings.project_root,
                })}
              </p>
            </div>
          ) : (
            <>
              {visible.length > 0 && (
                <div className="projects-grid">
                  {visible.map((p, idx) => renderCard(p, idx))}
                </div>
              )}

              {visible.length === 0 && hidden.length > 0 && (
                <p className="projects-all-hidden-note">
                  {getUiText("projects.allHidden", lang)}
                </p>
              )}

              {hidden.length > 0 && (
                <div
                  className={`projects-footer-bar ${visible.length === 0 ? "is-no-top-border" : ""}`}
                >
                  <button
                    type="button"
                    className="link-btn projects-hidden-toggle"
                    onClick={() => setShowHidden((v) => !v)}
                  >
                    {showHidden
                      ? getUiText("projects.hiddenHide", lang)
                      : getUiText("projects.hiddenToggle", lang, {
                          count: hidden.length,
                        })}
                  </button>
                </div>
              )}

              {showHidden && hidden.length > 0 && (
                <div className="projects-grid projects-hidden-section">
                  {hidden.map((p, idx) => renderCard(p, idx))}
                </div>
              )}
            </>
          )}
        </div>
      </section>

      {startMenu &&
        createPortal(
          <div
            ref={startMenuRef}
            className="start-split-menu"
            role="dialog"
            aria-label={getUiText("projects.startMenuLabel", lang)}
            style={{ top: `${startMenu.top}px`, left: `${startMenu.left}px` }}
          >
            <div className="start-split-menu-title">
              {getUiText("projects.startMenuTitle", lang)}
            </div>
            <div className="start-split-menu-list">
              {START_APP_ORDER.map((app, index) => {
                const checked = startMenu.selection.includes(app);
                const neutralLabel = getUiText(
                  `sec5.app.${app}` as UiKey,
                  lang
                );
                const detected = options.app_labels?.[app]?.trim() || "";
                const showDetected =
                  Boolean(detected) &&
                  detected.toLowerCase() !== neutralLabel.toLowerCase();
                return (
                  <label key={app} className="start-split-menu-item">
                    <input
                      ref={index === 0 ? startMenuFirstInputRef : undefined}
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        setStartMenu((prev) => {
                          if (!prev) return null;
                          const nextSel = prev.selection.includes(app)
                            ? prev.selection.filter((id) => id !== app)
                            : [...prev.selection, app];
                          return {
                            ...prev,
                            selection: buildOneTimeStartApps(nextSel),
                          };
                        })
                      }
                    />
                    <span>
                      {neutralLabel}
                      {showDetected && (
                        <span className="app-detected-meta">({detected})</span>
                      )}
                    </span>
                  </label>
                );
              })}
            </div>
            <div className="start-split-menu-foot">
              <button
                type="button"
                className="btn-primary btn-sm"
                disabled={
                  !canConfirmOneTimeStart(
                    startMenu.selection,
                    effectiveBusyPath !== null || loading
                  )
                }
                onClick={() => {
                  const chosenPath = startMenu.path;
                  const chosenApps = buildOneTimeStartApps(startMenu.selection);
                  closeStartMenu(true);
                  void handleStartClick(chosenPath, chosenApps);
                }}
              >
                {getUiText("projects.startMenuConfirm", lang)}
              </button>
            </div>
          </div>,
          document.body
        )}
      {actionsMenu &&
        (() => {
          const targetProject = projects.find(
            (p) => p.path === actionsMenu.path
          );
          if (!targetProject) return null;
          const menuActionsDisabled = effectiveBusyPath !== null || loading;
          const rawTargetGit = statusMap[targetProject.path];
          const targetGit =
            rawTargetGit && typeof rawTargetGit === "object"
              ? rawTargetGit
              : null;
          const sections = buildCardActionSections(
            targetProject,
            menuActionsDisabled,
            targetGit
          );
          actionsMenuItemRefs.current = [];
          let itemIdx = 0;

          return createPortal(
            <div
              ref={actionsMenuRef}
              className={`card-actions-menu is-${actionsMenu.placement}`}
              role="menu"
              aria-label={getUiText("projects.btnActions", lang)}
              style={{
                top: `${actionsMenu.top}px`,
                left: `${actionsMenu.left}px`,
              }}
            >
              {sections.map((sectionItems, secIdx) => (
                <div key={`sec-${secIdx}`} role="group">
                  {secIdx > 0 && (
                    <div className="card-actions-separator" role="separator" />
                  )}
                  {sectionItems.map((item) => {
                    const currentIdx = itemIdx;
                    itemIdx += 1;
                    const reasonText = getCardActionDisabledText(
                      item.disabledReason
                    );
                    const itemTitle =
                      item.id === "toggle_hidden" &&
                      !targetProject.hidden &&
                      !item.disabled
                        ? getUiText("projects.btnHideTip", lang)
                        : item.id === "create_github" && !item.disabled
                          ? getUiText("projects.btnCreateGithubTooltip", lang)
                          : undefined;
                    return (
                      <button
                        key={item.id}
                        ref={(el) => {
                          if (el) {
                            actionsMenuItemRefs.current[currentIdx] = el;
                          }
                        }}
                        type="button"
                        role="menuitem"
                        aria-disabled={item.disabled || undefined}
                        title={itemTitle}
                        className={`card-actions-item ${item.disabled ? "is-disabled" : ""} ${item.danger ? "is-danger" : ""}`}
                        onClick={() =>
                          handleSelectCardAction(item, targetProject)
                        }
                      >
                        <span>{getCardActionLabel(item, targetProject)}</span>
                        {reasonText && (
                          <span className="card-actions-item-reason">
                            {reasonText}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              ))}
            </div>,
            document.body
          );
        })()}
    </main>
  );
}
