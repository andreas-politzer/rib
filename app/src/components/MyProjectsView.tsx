import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  findDuplicateProjectNames,
  getCardFolderSuffix,
  isSafeGithubUrl,
  partitionProjects,
} from "../engine/projectsLogic";
import {
  buildProjectCardChips,
  canOpenRefitForProject,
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

interface MyProjectsViewProps {
  lang: Language;
  projects: ProjectEntry[];
  loading: boolean;
  errorMessage: string | null;
  options: OptionsResponse;
  settings: AppSettings;
  canPickFolder: boolean;
  isMockMode: boolean;
  refreshNonce: number;
  externalBusyPath?: string | null;
  statusReloadSignal?: { path: string; nonce: number } | null;
  cardErrorsByPath?: Record<string, string>;
  onRefresh: () => void;
  onDismissError: () => void;
  onDismissCardError?: (path: string) => void;
  onOpenLinkError: (message: string) => void;
  onFetchStatus: (path: string) => Promise<ProjectGitStatus | null>;
  onOpenProject: (path: string) => Promise<OpenProjectResponse>;
  onRestartLikeProject: (project: ProjectEntry) => Promise<void>;
  onCompareTemplate: (project: ProjectEntry) => void;
  onOpenAddOptions: (project: ProjectEntry) => void;
  onAddProject: () => Promise<void>;
  onToggleHidden: (path: string, hidden: boolean) => Promise<void>;
}

export function MyProjectsView({
  lang,
  projects,
  loading,
  errorMessage,
  options,
  settings,
  canPickFolder,
  isMockMode,
  refreshNonce,
  externalBusyPath = null,
  statusReloadSignal = null,
  cardErrorsByPath = {},
  onRefresh,
  onDismissError,
  onDismissCardError,
  onOpenLinkError,
  onFetchStatus,
  onOpenProject,
  onRestartLikeProject,
  onCompareTemplate,
  onOpenAddOptions,
  onAddProject,
  onToggleHidden,
}: MyProjectsViewProps) {
  const [showHidden, setShowHidden] = useState(false);
  const [statusMap, setStatusMap] = useState<
    Record<string, ProjectGitStatus | "loading" | "error">
  >({});
  const [openFailuresByPath, setOpenFailuresByPath] = useState<
    Record<string, OpenProjectFailure[]>
  >({});
  const [openedAppsByPath, setOpenedAppsByPath] = useState<
    Record<string, AppChoice[]>
  >({});
  const openSuccessTimersRef = useRef<Record<string, number>>({});
  const mountedRef = useRef(true);
  const [busyPath, setBusyPath] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);

  const { visible, hidden } = useMemo(
    () => partitionProjects(projects),
    [projects]
  );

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
    return {
      python: getUiText("sec1.partPython", lang),
      frontend: getUiText("sec1.partFrontend", lang),
      frameworks,
      addons,
      frontendAddons,
      extras: {
        ci: getUiText("projects.extraChip.ci", lang),
        dockerfile: getUiText("projects.extraChip.dockerfile", lang),
        agents_md: getUiText("projects.extraChip.agents_md", lang),
      },
    };
  }, [options.frontend_frameworks, options.addons, options.frontend_addons, lang]);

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

  async function handleStartClick(path: string) {
    if (effectiveBusyPath || loading || effectiveDefaultApps.length === 0) return;
    clearOpenedNotice(path);
    setBusyPath(path);
    try {
      const res = await onOpenProject(path);
      if (!mountedRef.current) return;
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
    const canRefit = canOpenRefitForProject(project, actionsDisabled);
    const canRestart = canRefit;
    const canStart = effectiveDefaultApps.length > 0 && !actionsDisabled;
    const cardDomId = `project-card-${project.hidden ? "hidden" : "visible"}-${cardIndex}`;
    const startDescId = `${cardDomId}-start-desc`;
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

    return (
      <article
        key={project.path}
        ref={registerCardRef(project.path)}
        data-project-path={project.path}
        aria-labelledby={titleId}
        aria-describedby={ribVersionTooltip ? ribVerDescId : undefined}
        aria-busy={isBusy || undefined}
        className={`project-card ${project.hidden ? "is-hidden-card" : ""} ${isBusy ? "is-busy" : ""}`}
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
              {project.manifest_state === "unreadable" && (
                <span className="warning-tag">
                  {getUiText("projects.manifestUnreadable", lang)}
                </span>
              )}
              {project.manifest_state === "newer_schema" && (
                <span className="warning-tag">
                  {getUiText("projects.manifestNewerSchema", lang)}
                </span>
              )}
            </div>
            <div className="project-card-path mono-inline">
              {project.display_path}
            </div>
          </div>

          <button
            type="button"
            className="btn-ghost btn-sm"
            disabled={actionsDisabled}
            onClick={() => void handleHideClick(project.path, !project.hidden)}
          >
            {getUiText(
              project.hidden ? "projects.btnShowAgain" : "projects.btnHide",
              lang
            )}
          </button>
        </div>

        {chips.length > 0 && (
          <div className="project-chip-row" title={ribVersionTooltip}>
            {chips.map((label) => (
              <span key={label} className="project-tech-chip">
                {label}
              </span>
            ))}
          </div>
        )}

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
              <span className="project-git-branch mono-inline">
                {gitState.detached === true
                  ? getUiText("projects.gitDetached", lang)
                  : gitState.branch ?? getUiText("projects.gitPending", lang)}
              </span>
              {gitState.dirty === true ? (
                <span className="project-git-badge is-dirty">
                  {getUiText("projects.gitDirty", lang)}
                </span>
              ) : gitState.dirty === false ? (
                <span className="project-git-badge is-clean">
                  {getUiText("projects.gitClean", lang)}
                </span>
              ) : (
                <span className="project-git-placeholder">
                  {getUiText("projects.gitPending", lang)}
                </span>
              )}
              {isSafeGithubUrl(gitState.github_url) && (
                <a
                  href={gitState.github_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={(event) => {
                    if (isTauriRuntime()) {
                      event.preventDefault();
                      void openExternalLink(gitState.github_url as string).catch(
                        () => {
                          onOpenLinkError(getUiText("link.openFailed", lang));
                        }
                      );
                    }
                  }}
                  className="result-link project-github-link"
                >
                  {getUiText("projects.githubLink", lang)}
                </a>
              )}
            </>
          )}
        </div>

        <div className="project-card-actions-wrap">
          <div className="project-card-actions">
            <button
              type="button"
              className="btn-primary btn-sm"
              disabled={!canStart}
              aria-describedby={startDescId}
              title={
                effectiveDefaultApps.length > 0
                  ? getUiText("projects.btnStartTooltip", lang, {
                      apps: defaultAppsLabelText,
                    })
                  : getUiText("projects.noDefaultAppsHint", lang)
              }
              onClick={() => void handleStartClick(project.path)}
            >
              {getUiText("projects.btnStart", lang)}
            </button>
            {effectiveDefaultApps.length > 0 && (
              <span id={startDescId} className="sr-only">
                {getUiText("projects.btnStartTooltip", lang, {
                  apps: defaultAppsLabelText,
                })}
              </span>
            )}

            <button
              type="button"
              className="btn-secondary btn-sm"
              disabled={!canRefit}
              onClick={() => onCompareTemplate(project)}
            >
              {getUiText("projects.btnCompareTemplate", lang)}
            </button>
          </div>

          <div className="project-card-secondary-actions">
            <button
              type="button"
              className="btn-card-secondary"
              disabled={!canRefit}
              onClick={() => onOpenAddOptions(project)}
            >
              {getUiText("projects.btnAddOptions", lang)}
            </button>
            <button
              type="button"
              className="btn-card-secondary"
              disabled={!canRestart}
              onClick={() => void handleRestartClick(project)}
            >
              {getUiText("projects.btnRestart", lang)}
            </button>
          </div>

          {effectiveDefaultApps.length === 0 && (
            <span id={startDescId} className="project-no-apps-hint">
              {getUiText("projects.noDefaultAppsHint", lang)}
            </span>
          )}
        </div>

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
            <button
              type="button"
              className="btn-secondary btn-sm"
              disabled={adding || loading || (!canPickFolder && !isMockMode)}
              title={
                !canPickFolder && !isMockMode
                  ? getUiText("projects.addAppOnly", lang)
                  : undefined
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
    </main>
  );
}
