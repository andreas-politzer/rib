import { shouldShowDockerUpload } from "./dockerPushLogic.ts";
import type {
  AppChoice,
  BranchAction,
  BranchRow,
  BranchState,
  CheckProjectResponse,
  CommitChangeItem,
  CommitChangeState,
  CreateGithubRepoPayload,
  Draft,
  GithubRepoVisibility,
  Language,
  MergeBlockedReason,
  MergeIntoDefaultResponse,
  OpenProjectResponse,
  OptionsResponse,
  PrBlockedReason,
  ProjectAsDraftDroppedItem,
  ProjectAsDraftEquipment,
  ProjectCommand,
  ProjectCommandId,
  ProjectCommitPreviewResponse,
  ProjectEntry,
  ProjectGithubPreviewResponse,
  ProjectGitStatus,
  ProjectMergePreviewResponse,
  ProjectPrPreviewResponse,
  ProjectPushPreviewResponse,
  PublishErrorDetails,
  PushProjectResponse,
} from "../types/contract";
import {
  filterValidBackendAddonIds,
  filterValidCatalogPackageIds,
  filterValidFrontendAddonIds,
  filterValidFrontendCatalogPackageIds,
  getActiveBackend,
  getDefaultFrontendFramework,
  hasBackendEcosystem,
  normalizeEcosystems,
  sanitizeDraftForEngine,
} from "./ecosystems.ts";

export function getFolderNameFromPath(path: string): string {
  const clean = path.replace(/[\\/]+$/, "");
  if (!clean) return path;
  const parts = clean.split(/[\\/]/);
  return parts[parts.length - 1] || clean;
}

export function normalizeProjectPath(path: string): string {
  const unified = path.replace(/\\/g, "/").replace(/\/+$/, "");
  if (/^[A-Za-z]:\//.test(unified) || /^[A-Za-z]:$/.test(unified)) {
    return unified.toLowerCase();
  }
  return unified;
}

/**
 * Finds the list entry of a project that was just created. The run result shows the
 * folder with `~` for the home folder, the list holds the full path.
 */
export function findProjectByResultPath(
  projects: ProjectEntry[],
  resultPath: string
): ProjectEntry | null {
  const wanted = normalizeProjectPath(resultPath);
  const fromHome = wanted.startsWith("~/") ? wanted.slice(1) : null;
  for (const project of projects) {
    const have = normalizeProjectPath(project.path);
    if (have === wanted) return project;
    if (fromHome !== null && have.endsWith(fromHome)) return project;
  }
  return null;
}

export type AlreadyListedOutcome =
  | { kind: "visible"; project: ProjectEntry }
  | { kind: "hidden"; project: ProjectEntry }
  | { kind: "not_found" };

export function resolveAlreadyListedProject(
  projects: readonly ProjectEntry[],
  targetPath: string
): AlreadyListedOutcome {
  const wanted = normalizeProjectPath(targetPath);
  if (!wanted) return { kind: "not_found" };
  const found = projects.find(
    (p) => normalizeProjectPath(p.path) === wanted
  );
  if (!found) return { kind: "not_found" };
  return found.hidden
    ? { kind: "hidden", project: found }
    : { kind: "visible", project: found };
}

export type AlreadyListedAfterReloadOutcome =
  | { kind: "newly_appeared"; project: ProjectEntry }
  | { kind: "already_visible"; project: ProjectEntry }
  | { kind: "hidden"; project: ProjectEntry }
  | { kind: "not_found" };

export function classifyAlreadyListedAfterReload(
  beforeProjects: readonly ProjectEntry[],
  afterProjects: readonly ProjectEntry[],
  targetPath: string
): AlreadyListedAfterReloadOutcome {
  const after = resolveAlreadyListedProject(afterProjects, targetPath);
  if (after.kind === "not_found") return { kind: "not_found" };
  if (after.kind === "hidden") {
    return { kind: "hidden", project: after.project };
  }
  const before = resolveAlreadyListedProject(beforeProjects, targetPath);
  if (before.kind === "visible") {
    return { kind: "already_visible", project: after.project };
  }
  return { kind: "newly_appeared", project: after.project };
}

export function isActiveProjectCard(
  cardPath: string,
  activePath: string | null
): boolean {
  if (!activePath) return false;
  return normalizeProjectPath(cardPath) === normalizeProjectPath(activePath);
}

export function shouldResetOnNewProjectTab(input: {
  isRunning: boolean;
  runResult: { ok: boolean } | null | undefined;
}): boolean {
  return !input.isRunning && input.runResult?.ok === true;
}

export function canReturnToResultPage(input: {
  isRunning: boolean;
  runResult: { ok: boolean } | null | undefined;
}): boolean {
  return !input.isRunning && input.runResult?.ok === true;
}

export function shouldSwitchToNewAfterInboxLoad(input: {
  loaded: boolean;
  isRunning: boolean;
  refitRunning: boolean;
}): boolean {
  return input.loaded && !input.isRunning && !input.refitRunning;
}

export function selectActiveProjectPath(
  currentActivePath: string | null,
  nextPath: string | null
): string | null {
  if (typeof nextPath === "string" && nextPath.trim().length > 0) {
    return nextPath;
  }
  return currentActivePath;
}

export function canRemoveProjectFromList(
  project: Pick<ProjectEntry, "removable"> | null | undefined
): boolean {
  return project?.removable === true;
}

export function showTemplateBadge(
  project:
    | Pick<ProjectEntry, "manifest_state" | "template_changed">
    | null
    | undefined
): boolean {
  return (
    project?.manifest_state === "ok" && project?.template_changed === true
  );
}

export type ProjectUpdateCheckValue = boolean | "error";

export function shouldCheckProjectUpdate(
  project:
    | Pick<ProjectEntry, "manifest_state" | "template_changed">
    | null
    | undefined
): boolean {
  return showTemplateBadge(project);
}

export function shouldShowVerifiedTemplateBadge(
  project:
    | Pick<ProjectEntry, "path" | "manifest_state" | "template_changed">
    | null
    | undefined,
  updateAvailableByPath:
    | Readonly<Record<string, ProjectUpdateCheckValue>>
    | null
    | undefined
): boolean {
  if (!project || !shouldCheckProjectUpdate(project)) return false;
  return updateAvailableByPath?.[project.path] === true;
}

export async function runSequentialProjectUpdateChecks(
  projects: readonly ProjectEntry[],
  checkOne: (project: ProjectEntry) => Promise<{ available: boolean }>,
  onResult: (path: string, value: ProjectUpdateCheckValue) => void,
  isStale: () => boolean
): Promise<void> {
  const candidates = projects.filter((p) => shouldCheckProjectUpdate(p));
  for (const project of candidates) {
    if (isStale()) return;
    try {
      const res = await checkOne(project);
      if (isStale()) return;
      onResult(project.path, res?.available === true);
    } catch {
      if (isStale()) return;
      onResult(project.path, "error");
    }
  }
}

export interface ProjectCardCapabilities {
  showManifestWarning: "unreadable" | "newer_schema" | null;
  showNonRibNote: boolean;
  showRibButtons: boolean;
  showTemplateBadge: boolean;
  allowStart: boolean;
  allowGitActions: boolean;
  allowHideAndRemove: boolean;
}

export function getProjectCardCapabilities(
  project: Pick<ProjectEntry, "manifest_state" | "template_changed">
): ProjectCardCapabilities {
  const state = project.manifest_state;
  const isNone = state === "none";
  return {
    showManifestWarning:
      state === "unreadable" || state === "newer_schema" ? state : null,
    showNonRibNote: isNone,
    showRibButtons: !isNone,
    showTemplateBadge: showTemplateBadge(project),
    allowStart: true,
    allowGitActions: true,
    allowHideAndRemove: true,
  };
}

export function formatAddProjectError(
  err: { code: string; message: string; details?: unknown },
  lang: Language,
  translators: {
    tEngine: (key: string, params: undefined, lang: Language) => string;
    translateFallback: (
      err: { code: string; message: string; details?: unknown },
      lang: Language
    ) => string;
  }
): string {
  const reason =
    err.details &&
    typeof err.details === "object" &&
    typeof (err.details as { reason?: unknown }).reason === "string"
      ? (err.details as { reason: string }).reason
      : null;
  if (err.code === "not_a_rib_project" && reason === "no_manifest") {
    return translators.tEngine("project.not_a_git_folder", undefined, lang);
  }
  return translators.translateFallback(err, lang);
}

// --- Publish stage 2b (Contract 5.11 & 5.12: Commit & Push) ---

export interface ProjectGitPillsState {
  showUncommitted: boolean;
  showClean: boolean;
  showNotPushed: boolean;
  aheadCount: number;
}

export function getProjectGitPills(
  git: ProjectGitStatus | null | undefined
): ProjectGitPillsState {
  if (!git || !git.is_repo) {
    return {
      showUncommitted: false,
      showClean: false,
      showNotPushed: false,
      aheadCount: 0,
    };
  }
  const aheadCount =
    typeof git.ahead === "number" && Number.isFinite(git.ahead) && git.ahead > 0
      ? git.ahead
      : 0;
  return {
    showUncommitted: git.dirty === true,
    showClean: git.dirty === false,
    showNotPushed: git.has_remote === true && aheadCount > 0,
    aheadCount,
  };
}

export function getDefaultCommitSelection(
  changes: CommitChangeItem[]
): string[] {
  return changes.filter((c) => !c.suspicious).map((c) => c.path);
}

export function retainCommitSelection(
  previousSelected: Iterable<string>,
  nextChanges: CommitChangeItem[]
): string[] {
  const prev = new Set<string>(previousSelected);
  return nextChanges.filter((c) => prev.has(c.path)).map((c) => c.path);
}

export function buildSelectedCommitFiles(
  preview: ProjectCommitPreviewResponse | null | undefined,
  checkedPaths: Iterable<string>
): string[] {
  if (!preview) return [];
  const chosen = new Set<string>(checkedPaths);
  const out: string[] = [];
  for (const item of preview.changes) {
    if (chosen.has(item.path)) {
      out.push(item.path);
    }
  }
  return out;
}

export function canConfirmCommit(input: {
  preview: ProjectCommitPreviewResponse | null | undefined;
  selectedPaths: Iterable<string>;
  message: string;
  running: boolean;
}): boolean {
  if (input.running) return false;
  if (!input.preview) return false;
  if (input.preview.blocked !== null) return false;
  if (input.message.trim().length === 0) return false;
  return (
    buildSelectedCommitFiles(input.preview, input.selectedPaths).length > 0
  );
}

export function canConfirmPush(input: {
  preview: ProjectPushPreviewResponse | null | undefined;
  running: boolean;
}): boolean {
  if (input.running) return false;
  if (!input.preview) return false;
  if (input.preview.blocked !== null) return false;
  return input.preview.ahead > 0;
}

export function formatPushRepoLabel(
  githubUrl: string | null | undefined
): string {
  if (isSafeGithubUrl(githubUrl)) {
    try {
      const parsed = new URL(githubUrl);
      const path = parsed.pathname.replace(/^\/+/, "").replace(/\/+$/, "");
      if (path.length > 0) return path;
    } catch {
      return "origin";
    }
  }
  return "origin";
}

const PUBLISH_BLOCKED_REASON_KEY_MAP: Record<string, string> = {
  not_a_repo: "publish.reason.not_a_repo",
  git_unreadable: "publish.reason.git_unreadable",
  detached: "publish.reason.detached",
  operation_in_progress: "publish.reason.operation_in_progress",
  already_staged: "publish.reason.already_staged",
  identity_missing: "publish.reason.identity_missing",
  too_many_changes: "publish.reason.too_many_changes",
  nothing_to_commit: "publish.reason.nothing_to_commit",
  no_remote: "publish.reason.no_remote",
  nothing_to_push: "publish.reason.nothing_to_push",
  has_remote: "githubRepo.reason.has_remote",
  gh_missing: "githubRepo.reason.gh_missing",
  gh_not_logged_in: "githubRepo.reason.gh_not_logged_in",
};

export function getPublishBlockedReasonKey(
  reason: string | null | undefined
): string | null {
  if (!reason) return null;
  return PUBLISH_BLOCKED_REASON_KEY_MAP[reason] ?? null;
}

const COMMIT_STATE_LABEL_KEY_MAP: Record<CommitChangeState, string> = {
  modified: "publish.state.modified",
  new: "publish.state.new",
  deleted: "publish.state.deleted",
  renamed: "publish.state.renamed",
};

export function getCommitStateLabelKey(state: CommitChangeState): string {
  return COMMIT_STATE_LABEL_KEY_MAP[state];
}

export function getPushPrimaryLabelKey(
  hasError: boolean
): "publish.retryBtn" | "publish.pushNowBtn" {
  return hasError ? "publish.retryBtn" : "publish.pushNowBtn";
}

export type PushErrorActionMode = "default" | "repo_missing" | "retry";

export function getPushActionMode(
  pushError: { code?: string; reason?: string } | null | undefined
): PushErrorActionMode {
  if (!pushError) return "default";
  if (
    pushError.code === "push_auth" &&
    pushError.reason === "repository_not_found"
  ) {
    return "repo_missing";
  }
  return "retry";
}

export function getPushErrorHintKey(
  code: string | null | undefined,
  details?: unknown
):
  | "publish.pushHint.hook_failed"
  | "publish.pushHint.repo_missing"
  | "publish.pushHint.auth"
  | "publish.pushHint.rejected"
  | "publish.pushHint.generic" {
  const reason =
    details &&
    typeof details === "object" &&
    typeof (details as { reason?: unknown }).reason === "string"
      ? (details as { reason: string }).reason
      : null;
  switch (code) {
    case "push_hook_failed":
      return "publish.pushHint.hook_failed";
    case "push_auth":
      return reason === "repository_not_found"
        ? "publish.pushHint.repo_missing"
        : "publish.pushHint.auth";
    case "push_rejected":
      return "publish.pushHint.rejected";
    default:
      return "publish.pushHint.generic";
  }
}

export interface ParsedPublishError {
  message: string;
  code?: string;
  reason?: string;
  output?: string[];
  timedOut?: boolean;
  fileChanged?: boolean;
}

export function parsePublishBridgeError(
  err: { code: string; message: string; details?: unknown },
  lang: Language,
  helpers: {
    getUiText: (key: string, lang: Language) => string;
    translateFallback: (
      err: { code: string; message: string; details?: unknown },
      lang: Language
    ) => string;
    tEngine?: (key: string, params: undefined, lang: Language) => string;
  }
): ParsedPublishError {
  const rawDetails =
    err.details && typeof err.details === "object"
      ? (err.details as PublishErrorDetails)
      : {};
  const reason =
    typeof rawDetails.reason === "string" ? rawDetails.reason : undefined;
  const output = Array.isArray(rawDetails.output)
    ? rawDetails.output.filter((l): l is string => typeof l === "string")
    : typeof rawDetails.output === "string" && rawDetails.output.length > 0
      ? rawDetails.output.split(/\r?\n/)
      : undefined;
  if (err.code === "publish_blocked") {
    const reasonKey = getPublishBlockedReasonKey(reason);
    return {
      code: err.code,
      reason,
      message: reasonKey
        ? helpers.getUiText(reasonKey, lang)
        : helpers.translateFallback(err, lang),
    };
  }
  if (err.code === "file_changed") {
    return {
      code: err.code,
      reason,
      message: helpers.getUiText("publish.fileChangedNote", lang),
      fileChanged: true,
    };
  }
  if (
    err.code === "push_auth" &&
    reason === "repository_not_found" &&
    helpers.tEngine
  ) {
    return {
      code: err.code,
      reason,
      message: helpers.tEngine("project.push_repo_missing", undefined, lang),
      output,
      timedOut: rawDetails.timed_out === true,
    };
  }
  return {
    code: err.code,
    reason,
    message: helpers.translateFallback(err, lang),
    output,
    timedOut: rawDetails.timed_out === true,
  };
}

// --- Create GitHub repo afterwards (Contract 5.13) ---

const GITHUB_REPO_NAME_RE = /^[A-Za-z0-9._-]+$/;

export function showCreateGithubButton(
  git: ProjectGitStatus | null | undefined
): boolean {
  return git?.is_repo === true && git.has_remote === false;
}

export function isValidGithubRepoName(name: string): boolean {
  if (name.length < 1 || name.length > 100) return false;
  if (name === "." || name === "..") return false;
  return GITHUB_REPO_NAME_RE.test(name);
}

export function getGithubDescriptionErrorKey(
  description: string
):
  | "githubRepo.descriptionSingleLineHint"
  | "githubRepo.descriptionTooLongHint"
  | null {
  if (/[\r\n]/.test(description)) {
    return "githubRepo.descriptionSingleLineHint";
  }
  if (description.length > 350) {
    return "githubRepo.descriptionTooLongHint";
  }
  return null;
}

export function isValidGithubDescription(description: string): boolean {
  return getGithubDescriptionErrorKey(description) === null;
}

export function canConfirmCreateGithubRepo(input: {
  preview: ProjectGithubPreviewResponse | null | undefined;
  repoName: string;
  visibility: GithubRepoVisibility;
  confirmPublic: boolean;
  description: string;
  running: boolean;
}): boolean {
  if (input.running) return false;
  if (!input.preview) return false;
  if (input.preview.blocked !== null) return false;
  if (!isValidGithubRepoName(input.repoName)) return false;
  if (!isValidGithubDescription(input.description)) return false;
  if (input.visibility === "public" && !input.confirmPublic) return false;
  return true;
}

export function buildCreateGithubRepoPayload(input: {
  path: string;
  repoName: string;
  visibility: GithubRepoVisibility;
  confirmPublic: boolean;
  description: string;
}): CreateGithubRepoPayload {
  if (!isValidGithubDescription(input.description)) {
    throw new Error(
      "GitHub repository description must be a single line of at most 350 characters"
    );
  }
  const payload: CreateGithubRepoPayload = {
    path: input.path,
    repo_name: input.repoName,
    visibility: input.visibility,
  };
  if (input.visibility === "public" && input.confirmPublic) {
    payload.confirm_public = true;
  }
  if (input.description.trim().length > 0) {
    payload.description = input.description.trim();
  }
  return payload;
}

const GITHUB_BLOCKED_REASON_KEY_MAP: Record<string, string> = {
  not_a_repo: "githubRepo.reason.not_a_repo",
  has_remote: "githubRepo.reason.has_remote",
  gh_missing: "githubRepo.reason.gh_missing",
  gh_not_logged_in: "githubRepo.reason.gh_not_logged_in",
};

export function getGithubBlockedReasonKey(
  reason: string | null | undefined
): string | null {
  if (!reason) return null;
  return GITHUB_BLOCKED_REASON_KEY_MAP[reason] ?? null;
}

export async function copyTextToClipboard(
  text: string,
  nav:
    | { clipboard?: { writeText?: (value: string) => Promise<void> } }
    | undefined = typeof navigator !== "undefined" ? navigator : undefined
): Promise<boolean> {
  const writeText = nav?.clipboard?.writeText;
  if (typeof writeText !== "function") return false;
  try {
    await writeText.call(nav!.clipboard, text);
    return true;
  } catch {
    return false;
  }
}

export function findDuplicateProjectNames(
  projects: ProjectEntry[]
): Set<string> {
  const counts = new Map<string, number>();
  for (const p of projects) {
    counts.set(p.name, (counts.get(p.name) ?? 0) + 1);
  }
  const dupes = new Set<string>();
  for (const [name, count] of counts) {
    if (count > 1) {
      dupes.add(name);
    }
  }
  return dupes;
}

export function getCardFolderSuffix(
  project: Pick<ProjectEntry, "name" | "path">,
  duplicateNames: Set<string>
): string | null {
  if (!duplicateNames.has(project.name)) return null;
  const folderName = getFolderNameFromPath(project.path);
  return folderName && folderName !== project.name ? folderName : null;
}

export function partitionProjects(projects: ProjectEntry[]): {
  visible: ProjectEntry[];
  hidden: ProjectEntry[];
} {
  const visible: ProjectEntry[] = [];
  const hidden: ProjectEntry[] = [];
  for (const p of projects) {
    if (p.hidden) {
      hidden.push(p);
    } else {
      visible.push(p);
    }
  }
  return { visible, hidden };
}

export function isSafeGithubUrl(url: string | null | undefined): url is string {
  if (typeof url !== "string") return false;
  const match =
    /^https:\/\/github\.com\/([A-Za-z0-9._-]+)\/([A-Za-z0-9._-]+)(?:\/releases\/tag\/v\d+\.\d+\.\d+|\/pull\/\d+)?$/.exec(
      url
    );
  if (!match) return false;
  const [, owner, repo] = match;
  if (owner === "." || owner === ".." || repo === "." || repo === "..") {
    return false;
  }
  return true;
}

export function isSafeDockerHubUrl(
  url: string | null | undefined
): url is string {
  if (typeof url !== "string") return false;
  const match =
    /^https:\/\/hub\.docker\.com\/r\/([a-z0-9][a-z0-9._-]*)\/([a-z0-9][a-z0-9._-]*)$/.exec(
      url
    );
  if (!match) return false;
  const [, user, image] = match;
  if (
    user === "." ||
    user === ".." ||
    user.includes("..") ||
    image === "." ||
    image === ".." ||
    image.includes("..")
  ) {
    return false;
  }
  return true;
}

export interface DockerHubLinkItem {
  url: string;
  label: string;
}

export function getSafeDockerHubLinks(
  urls: readonly string[] | null | undefined
): DockerHubLinkItem[] {
  if (!Array.isArray(urls) || urls.length === 0) return [];
  const safe = urls.filter((u): u is string => isSafeDockerHubUrl(u));
  if (safe.length === 0) return [];
  if (safe.length === 1) {
    return [{ url: safe[0], label: "Docker Hub" }];
  }
  return safe.map((url) => {
    const lastSeg = url.slice(url.lastIndexOf("/") + 1);
    return { url, label: `Docker Hub: ${lastSeg}` };
  });
}

export function isLatestRequest(
  requestId: number,
  latestRequestId: number
): boolean {
  return requestId === latestRequestId;
}

export function applyProjectEquipmentToDraft(
  equipment: ProjectAsDraftEquipment,
  emptyDefaults: Draft,
  options: OptionsResponse
): Draft {
  const ecosystems = normalizeEcosystems(equipment.ecosystems);
  const pyOn = ecosystems.includes("python");
  const backendOn = hasBackendEcosystem(ecosystems);
  const feOn = ecosystems.includes("frontend");
  const defaultFw = getDefaultFrontendFramework(options);
  const eqTpl = equipment.template_options;
  const resolvedFw = feOn
    ? typeof eqTpl?.frontend_framework === "string" &&
      eqTpl.frontend_framework.trim().length > 0
      ? eqTpl.frontend_framework
      : defaultFw
    : null;
  const validFeAddons = feOn
    ? filterValidFrontendAddonIds(
        eqTpl?.frontend_addons,
        resolvedFw,
        options.frontend_addons ?? []
      )
    : [];

  const activeBackend = getActiveBackend(ecosystems);
  const merged: Draft = {
    ...structuredClone(emptyDefaults),
    ecosystems,
    based_on_preset: null,
    project_name: "",
    readme_intro: "",
    template_options: {
      python_version: pyOn
        ? typeof eqTpl?.python_version === "string" &&
          eqTpl.python_version.trim().length > 0
          ? eqTpl.python_version
          : options.defaults.python_version
        : null,
      addons:
        backendOn && Array.isArray(eqTpl?.addons)
          ? Array.isArray(options.addons) && options.addons.length > 0
            ? filterValidBackendAddonIds(
                eqTpl.addons,
                activeBackend,
                options.addons
              )
            : [...eqTpl.addons]
          : [],
      ci: Boolean(eqTpl?.ci),
      dockerfile: Boolean(eqTpl?.dockerfile),
      agents_md: Boolean(eqTpl?.agents_md),
      precommit: Boolean(eqTpl?.precommit),
      dependabot: Boolean(eqTpl?.dependabot),
      postgres: backendOn && Boolean(eqTpl?.postgres),
      sqlite: backendOn && Boolean(eqTpl?.sqlite),
      frontend_framework: resolvedFw,
      frontend_addons: validFeAddons,
      desktop_identifier: null,
    },
    catalog_packages:
      backendOn && Array.isArray(equipment.catalog_packages)
        ? Array.isArray(options.catalog) && options.catalog.length > 0
          ? filterValidCatalogPackageIds(
              equipment.catalog_packages,
              activeBackend,
              options.catalog
            )
          : [...equipment.catalog_packages]
        : [],
    extra_packages:
      backendOn && Array.isArray(equipment.extra_packages)
        ? [...equipment.extra_packages]
        : [],
    suggested_extra_packages: [],
    frontend_catalog_packages:
      feOn && Array.isArray(equipment.frontend_catalog_packages)
        ? Array.isArray(options.catalog) && options.catalog.length > 0
          ? filterValidFrontendCatalogPackageIds(
              equipment.frontend_catalog_packages,
              resolvedFw,
              options.catalog
            )
          : [...equipment.frontend_catalog_packages]
        : [],
    frontend_extra_packages:
      feOn && Array.isArray(equipment.frontend_extra_packages)
        ? [...equipment.frontend_extra_packages]
        : [],
    folders: Array.isArray(equipment.folders) ? [...equipment.folders] : [],
  };

  return sanitizeDraftForEngine(merged);
}

export type ProjectsLoadState = "idle" | "loading" | "loaded" | "error";

export interface ProjectsLoadTracker {
  latestRequestId: number;
  inFlightCount: number;
  state: ProjectsLoadState;
}

export function createProjectsLoadTracker(): ProjectsLoadTracker {
  return {
    latestRequestId: 0,
    inFlightCount: 0,
    state: "idle",
  };
}

export function getFreshDraftAppsToOpen(): AppChoice[] {
  return [];
}

export const START_APP_ORDER: readonly AppChoice[] = [
  "warp",
  "editor",
  "finder",
];

export type StartOutcomeKind =
  | "needs_settings"
  | "opened"
  | "failed_only"
  | "mixed";

export function classifyStartOutcome(
  defaultApps: readonly AppChoice[],
  response: OpenProjectResponse | null
): StartOutcomeKind {
  if (response === null) {
    return defaultApps.length === 0 ? "needs_settings" : "opened";
  }
  const hasOpened = response.opened.length > 0;
  const hasFailed = response.failed.length > 0;
  if (!hasOpened && !hasFailed) return "needs_settings";
  if (hasOpened && hasFailed) return "mixed";
  if (hasOpened) return "opened";
  return "failed_only";
}

export function getInitialOneTimeStartApps(
  defaultApps: readonly AppChoice[]
): AppChoice[] {
  const present = new Set<AppChoice>(defaultApps);
  return START_APP_ORDER.filter((id) => present.has(id));
}

export function buildOneTimeStartApps(
  selected: Iterable<AppChoice>
): AppChoice[] {
  const present = new Set<AppChoice>(selected);
  return START_APP_ORDER.filter((id) => present.has(id));
}

export function canConfirmOneTimeStart(
  selected: readonly AppChoice[],
  disabled: boolean
): boolean {
  if (disabled) return false;
  return buildOneTimeStartApps(selected).length > 0;
}

export function beginProjectsLoad(
  tracker: ProjectsLoadTracker,
  silent = false
): {
  tracker: ProjectsLoadTracker;
  requestId: number;
} {
  const requestId = tracker.latestRequestId + 1;
  return {
    requestId,
    tracker: {
      latestRequestId: requestId,
      inFlightCount: tracker.inFlightCount + 1,
      state: silent ? tracker.state : "loading",
    },
  };
}

export function completeProjectsLoad(
  tracker: ProjectsLoadTracker,
  requestId: number,
  ok: boolean,
  silent = false
): { tracker: ProjectsLoadTracker; applied: boolean } {
  const nextInFlight = Math.max(0, tracker.inFlightCount - 1);
  if (requestId === tracker.latestRequestId) {
    if (!ok && silent) {
      // Silent reload failed: keep existing list and state untouched
      return {
        applied: false,
        tracker: {
          latestRequestId: tracker.latestRequestId,
          inFlightCount: nextInFlight,
          state: tracker.state,
        },
      };
    }
    return {
      applied: true,
      tracker: {
        latestRequestId: tracker.latestRequestId,
        inFlightCount: nextInFlight,
        state: ok ? "loaded" : "error",
      },
    };
  }
  // Superseded response: never apply its payload, and never leave state stuck in "loading"
  const nextState: ProjectsLoadState =
    nextInFlight === 0 && tracker.state === "loading"
      ? "loaded"
      : tracker.state;
  return {
    applied: false,
    tracker: {
      latestRequestId: tracker.latestRequestId,
      inFlightCount: nextInFlight,
      state: nextState,
    },
  };
}

export function invalidateProjectsLoad(
  tracker: ProjectsLoadTracker,
  nextState: "idle" | "loaded"
): ProjectsLoadTracker {
  return {
    latestRequestId: tracker.latestRequestId + 1,
    inFlightCount: tracker.inFlightCount,
    state: nextState,
  };
}

export function shouldAutoLoadProjects(
  activeView: "new" | "projects",
  loadState: ProjectsLoadState
): boolean {
  return activeView === "projects" && loadState === "idle";
}

export function formatDroppedValue(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value;
  if (typeof value === "boolean" || typeof value === "number") {
    return String(value);
  }
  if (Array.isArray(value)) {
    return value.map((item) => formatDroppedValue(item)).join(", ");
  }
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

export function formatDroppedItem(item: ProjectAsDraftDroppedItem): string {
  const val = formatDroppedValue(item.value);
  return val ? `${item.field}: ${val}` : item.field;
}

export function hasUnsavedFormChanges(
  draft: Draft,
  emptyDefaults: Draft,
  activeDraftId: string | null,
  parentDirEdited: boolean
): boolean {
  if (activeDraftId !== null) return true;
  if (parentDirEdited) return true;
  if (draft.project_name.trim().length > 0) return true;
  if (draft.readme_intro.trim().length > 0) return true;
  if (draft.based_on_preset !== null) return true;
  if (draft.ecosystems.length > 0) return true;
  if (draft.catalog_packages.length > 0) return true;
  if (draft.extra_packages.length > 0) return true;
  if (draft.suggested_extra_packages.length > 0) return true;
  if ((draft.frontend_catalog_packages?.length ?? 0) > 0) return true;
  if ((draft.frontend_extra_packages?.length ?? 0) > 0) return true;
  if (draft.folders.length > 0) return true;
  if (draft.template_options.addons.length > 0) return true;
  if ((draft.template_options.frontend_addons?.length ?? 0) > 0) return true;
  if (
    draft.template_options.ci !== emptyDefaults.template_options.ci ||
    draft.template_options.dockerfile !==
      emptyDefaults.template_options.dockerfile ||
    draft.template_options.agents_md !==
      emptyDefaults.template_options.agents_md ||
    Boolean(draft.template_options.dependabot) !==
      Boolean(emptyDefaults.template_options.dependabot) ||
    Boolean(draft.template_options.postgres) !==
      Boolean(emptyDefaults.template_options.postgres) ||
    Boolean(draft.template_options.sqlite) !==
      Boolean(emptyDefaults.template_options.sqlite) ||
    draft.template_options.precommit !==
      emptyDefaults.template_options.precommit
  ) {
    return true;
  }
  if (
    draft.github.create !== emptyDefaults.github.create ||
    draft.github.visibility !== emptyDefaults.github.visibility ||
    draft.github.push !== emptyDefaults.github.push ||
    (draft.github.description ?? "").trim().length > 0 ||
    (draft.github.license ?? null) !== (emptyDefaults.github.license ?? null)
  ) {
    return true;
  }
  if (
    draft.docker_build !== emptyDefaults.docker_build ||
    draft.docker_push.length > 0 ||
    draft.docker_hub_user !== emptyDefaults.docker_hub_user
  ) {
    return true;
  }
  return false;
}

function comparePlainText(a: string, b: string): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

function compareProjectByName(
  a: Pick<ProjectEntry, "name" | "path">,
  b: Pick<ProjectEntry, "name" | "path">
): number {
  const byName = comparePlainText(a.name.toLowerCase(), b.name.toLowerCase());
  if (byName !== 0) return byName;
  return comparePlainText(a.path, b.path);
}

export type ProjectSortOrder = "newest" | "name";

export const PROJECTS_SORT_STORAGE_KEY = "rib.myProjects.sortOrder";

export function hasAnyProjectCreatedAt(
  projects: readonly Pick<ProjectEntry, "created_at">[]
): boolean {
  return projects.some(
    (p) => typeof p.created_at === "number" && Number.isFinite(p.created_at)
  );
}

export function sortProjects<
  T extends Pick<ProjectEntry, "name" | "path" | "created_at">,
>(projects: readonly T[], order: ProjectSortOrder): T[] {
  const next = [...projects];
  const useDate = order === "newest" && hasAnyProjectCreatedAt(projects);
  return next.sort((a, b) => {
    if (useDate) {
      const aTime =
        typeof a.created_at === "number" && Number.isFinite(a.created_at)
          ? a.created_at
          : null;
      const bTime =
        typeof b.created_at === "number" && Number.isFinite(b.created_at)
          ? b.created_at
          : null;
      if (aTime !== null && bTime !== null) {
        if (bTime !== aTime) return bTime - aTime;
      } else if (aTime !== null) {
        return -1;
      } else if (bTime !== null) {
        return 1;
      }
    }
    return compareProjectByName(a, b);
  });
}

export function loadProjectSortOrder(
  storage?: Pick<Storage, "getItem"> | null
): ProjectSortOrder {
  try {
    const store =
      storage !== undefined
        ? storage
        : typeof window !== "undefined"
          ? window.localStorage
          : null;
    const raw = store?.getItem(PROJECTS_SORT_STORAGE_KEY);
    return raw === "name" ? "name" : "newest";
  } catch {
    return "newest";
  }
}

export function saveProjectSortOrder(
  order: ProjectSortOrder,
  storage?: Pick<Storage, "setItem"> | null
): void {
  try {
    const store =
      storage !== undefined
        ? storage
        : typeof window !== "undefined"
          ? window.localStorage
          : null;
    store?.setItem(PROJECTS_SORT_STORAGE_KEY, order);
  } catch {
    // Ignore storage errors (private mode, quota, restricted webview)
  }
}

export function upsertProjectInList(
  projects: ProjectEntry[],
  entry: ProjectEntry
): ProjectEntry[] {
  const idx = projects.findIndex((p) => p.path === entry.path);
  const next =
    idx >= 0
      ? projects.map((p, i) => (i === idx ? entry : p))
      : [...projects, entry];
  return next.sort(compareProjectByName);
}

export function formatProjectDescription(
  description: string | null | undefined
): string | null {
  if (typeof description !== "string") return null;
  const trimmed = description.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export type CardActionId =
  | "create_github"
  | "branches"
  | "create_pr"
  | "check_project"
  | "compare_template"
  | "add_options"
  | "upload_github"
  | "docker_upload"
  | "save_as_setup"
  | "restart_setup"
  | "unlink_remote"
  | "unlink_docker_hub"
  | "toggle_hidden"
  | "remove_from_list"
  | "delete_project";

export type CardActionDisabledReason =
  | "busy"
  | "manifest_unreadable"
  | "manifest_newer"
  | "no_dockerfile"
  | "already_on_github"
  | "git_unknown";

export interface CardActionItem {
  id: CardActionId;
  section: 1 | 2 | 3;
  disabled: boolean;
  disabledReason: CardActionDisabledReason | null;
  danger?: boolean;
}

function getManifestRefitDisabledReason(
  manifestState: ProjectEntry["manifest_state"],
  actionsDisabled: boolean
): CardActionDisabledReason | null {
  if (actionsDisabled) return "busy";
  if (manifestState === "unreadable") return "manifest_unreadable";
  if (manifestState === "newer_schema") return "manifest_newer";
  return null;
}

export function buildCardActionSections(
  project: Pick<
    ProjectEntry,
    "manifest_state" | "extras" | "removable" | "hidden"
  > & { docker_hub_urls?: string[] },
  actionsDisabled: boolean,
  gitStatus?: ProjectGitStatus | null
): CardActionItem[][] {
  const caps = getProjectCardCapabilities({
    manifest_state: project.manifest_state,
    template_changed: null,
  });
  const sections: CardActionItem[][] = [];
  const busyReason: CardActionDisabledReason | null = actionsDisabled
    ? "busy"
    : null;

  const section1: CardActionItem[] = [];
  if (showCreateGithubButton(gitStatus ?? null) && caps.allowGitActions) {
    section1.push({
      id: "create_github",
      section: 1,
      disabled: actionsDisabled,
      disabledReason: busyReason,
    });
  }
  if (showBranchesAction(gitStatus ?? null) && caps.allowGitActions) {
    section1.push({
      id: "branches",
      section: 1,
      disabled: actionsDisabled,
      disabledReason: busyReason,
    });
  }
  if (showCreatePullRequestAction(gitStatus ?? null) && caps.allowGitActions) {
    section1.push({
      id: "create_pr",
      section: 1,
      disabled: actionsDisabled,
      disabledReason: busyReason,
    });
  }

  const uploadGithubVisible =
    showUploadGithubAction(gitStatus ?? null) && caps.allowGitActions;
  const uploadGithubReason = uploadGithubVisible
    ? getUploadGithubDisabledReason(gitStatus ?? null, actionsDisabled)
    : null;
  const uploadGithubItem: CardActionItem | null = uploadGithubVisible
    ? {
        id: "upload_github",
        section: 1,
        disabled: uploadGithubReason !== null,
        disabledReason: uploadGithubReason,
      }
    : null;

  if (caps.showRibButtons) {
    const refitReason = getManifestRefitDisabledReason(
      project.manifest_state,
      actionsDisabled
    );
    const hasDockerfile = shouldShowDockerUpload(project);
    const dockerReason: CardActionDisabledReason | null =
      refitReason ?? (hasDockerfile ? null : "no_dockerfile");

    section1.push(
      {
        id: "check_project",
        section: 1,
        disabled: refitReason !== null,
        disabledReason: refitReason,
      },
      {
        id: "compare_template",
        section: 1,
        disabled: refitReason !== null,
        disabledReason: refitReason,
      },
      {
        id: "add_options",
        section: 1,
        disabled: refitReason !== null,
        disabledReason: refitReason,
      },
      ...(uploadGithubItem ? [uploadGithubItem] : []),
      {
        id: "docker_upload",
        section: 1,
        disabled: dockerReason !== null,
        disabledReason: dockerReason,
      },
      {
        id: "save_as_setup",
        section: 1,
        disabled: refitReason !== null,
        disabledReason: refitReason,
      },
      {
        id: "restart_setup",
        section: 1,
        disabled: refitReason !== null,
        disabledReason: refitReason,
      }
    );
  } else if (uploadGithubItem) {
    section1.push(uploadGithubItem);
  }

  if (section1.length > 0) {
    sections.push(section1);
  }

  const manageItems: CardActionItem[] = [];
  const hasKnownNoRemote =
    gitStatus !== null &&
    gitStatus !== undefined &&
    (gitStatus.is_repo === false || gitStatus.has_remote === false);
  if (!hasKnownNoRemote) {
    const remoteUnknown = !gitStatus || gitStatus.has_remote !== true;
    const unlinkRemoteReason: CardActionDisabledReason | null = actionsDisabled
      ? "busy"
      : remoteUnknown
        ? "git_unknown"
        : null;
    manageItems.push({
      id: "unlink_remote",
      section: 2,
      disabled: unlinkRemoteReason !== null,
      disabledReason: unlinkRemoteReason,
    });
  }
  if (
    Array.isArray(project.docker_hub_urls) &&
    project.docker_hub_urls.length > 0
  ) {
    manageItems.push({
      id: "unlink_docker_hub",
      section: 2,
      disabled: actionsDisabled,
      disabledReason: busyReason,
    });
  }
  manageItems.push({
    id: "toggle_hidden",
    section: 2,
    disabled: actionsDisabled,
    disabledReason: busyReason,
  });
  if (canRemoveProjectFromList(project)) {
    manageItems.push({
      id: "remove_from_list",
      section: 2,
      disabled: actionsDisabled,
      disabledReason: busyReason,
    });
  }
  sections.push(manageItems);

  sections.push([
    {
      id: "delete_project",
      section: 3,
      disabled: actionsDisabled,
      disabledReason: busyReason,
      danger: true,
    },
  ]);

  return sections;
}

export interface CardMenuRect {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

export function computeCardMenuPosition(
  anchor: CardMenuRect,
  viewport: { width: number; height: number },
  menuSize: { width: number; height: number }
): { top: number; left: number; placement: "below" | "above" } {
  const margin = 8;
  const gap = 6;
  const spaceBelow = viewport.height - anchor.bottom - margin;
  const spaceAbove = anchor.top - margin;
  const shouldFlipUp =
    spaceBelow < menuSize.height + gap && spaceAbove >= spaceBelow;

  const top = shouldFlipUp
    ? Math.max(margin, anchor.top - menuSize.height - gap)
    : Math.min(
        anchor.bottom + gap,
        Math.max(margin, viewport.height - menuSize.height - margin)
      );

  const preferredLeft =
    anchor.left + menuSize.width > viewport.width - margin
      ? anchor.right - menuSize.width
      : anchor.left;
  const left = Math.max(
    margin,
    Math.min(preferredLeft, viewport.width - menuSize.width - margin)
  );

  return {
    top,
    left,
    placement: shouldFlipUp ? "above" : "below",
  };
}

// --- Check project, pull request, keyboard shortcuts (Contract 5.20 to 5.22) ---

export interface CheckProjectSummary {
  tone: "ok" | "failed";
  passed: number;
  failed: number;
  total: number;
}

export function summarizeCheckProjectResult(
  result: CheckProjectResponse | null | undefined
): CheckProjectSummary | null {
  if (!result) return null;
  const checks = Array.isArray(result.checks) ? result.checks : [];
  const passed = checks.filter((c) => c.ok).length;
  const failed = checks.length - passed;
  const tone: "ok" | "failed" = result.all_ok ? "ok" : "failed";
  return {
    tone,
    passed,
    failed,
    total: checks.length,
  };
}

export const PR_BLOCKED_REASONS: readonly PrBlockedReason[] = [
  "default_branch",
  "not_github",
  "not_pushed",
  "nothing_to_compare",
  "gh_missing",
  "gh_not_logged_in",
  "no_remote",
  "detached",
  "not_a_repo",
  "git_unreadable",
];

const PR_BLOCKED_REASON_KEY_MAP: Record<PrBlockedReason, string> = {
  default_branch: "pr.reason.default_branch",
  not_github: "pr.reason.not_github",
  not_pushed: "pr.reason.not_pushed",
  nothing_to_compare: "pr.reason.nothing_to_compare",
  gh_missing: "pr.reason.gh_missing",
  gh_not_logged_in: "pr.reason.gh_not_logged_in",
  no_remote: "pr.reason.no_remote",
  detached: "pr.reason.detached",
  not_a_repo: "pr.reason.not_a_repo",
  git_unreadable: "pr.reason.git_unreadable",
};

export function getPrBlockedReasonKey(
  reason: string | null | undefined
): string | null {
  if (!reason) return null;
  return (PR_BLOCKED_REASON_KEY_MAP as Record<string, string>)[reason] ?? null;
}

export function showCreatePullRequestAction(
  git: ProjectGitStatus | null | undefined
): boolean {
  if (!git || git.is_repo !== true) return false;
  if (git.has_remote !== true) return false;
  if (git.detached === true) return false;
  if (typeof git.branch !== "string" || git.branch.trim().length === 0) {
    return false;
  }
  if (git.is_default_branch === true) return false;
  if (git.is_default_branch === false) return true;
  const branch = git.branch.trim();
  if (branch === "main" || branch === "master") return false;
  return true;
}

export function showUploadGithubAction(
  git: ProjectGitStatus | null | undefined
): boolean {
  return (
    git?.is_repo === true &&
    git.has_remote === true &&
    isSafeGithubUrl(git.github_url)
  );
}

export function getUploadGithubTarget(
  git: ProjectGitStatus | null | undefined
): "commit" | "push" | null {
  if (!showUploadGithubAction(git)) return null;
  if (git!.dirty === true) return "commit";
  if (typeof git!.ahead === "number" && git!.ahead > 0) return "push";
  return null;
}

export function getUploadGithubDisabledReason(
  git: ProjectGitStatus | null | undefined,
  actionsDisabled: boolean
): CardActionDisabledReason | null {
  if (actionsDisabled) return "busy";
  if (!git || !showUploadGithubAction(git)) return "git_unknown";
  if (git.dirty === true) return null;
  if (typeof git.ahead === "number" && git.ahead > 0) return null;
  if (git.dirty === false && git.ahead === 0) return "already_on_github";
  return "git_unknown";
}

export function canOfferPrAfterPush(
  pushResult: PushProjectResponse | null | undefined,
  pushPreview: Pick<ProjectPushPreviewResponse, "is_default_branch"> | null | undefined
): boolean {
  if (!pushResult) return false;
  if (!pushPreview) return false;
  return pushPreview.is_default_branch === false;
}

export function showBranchesAction(
  git: ProjectGitStatus | null | undefined
): boolean {
  return git?.is_repo === true;
}

export function showMergeIntoDefaultAction(
  git: ProjectGitStatus | null | undefined
): boolean {
  return (
    git?.is_repo === true &&
    git.detached !== true &&
    git.is_default_branch === false
  );
}

// --- Branch overview (Contract 5.24) ---

export const BRANCH_STATES: readonly BranchState[] = [
  "main",
  "ahead",
  "inside",
  "merged",
  "diverged",
  "no_main",
];

export const BRANCH_ACTIONS: readonly BranchAction[] = [
  "commit",
  "merge",
  "push",
  "pull_request",
  "switch",
  "cleanup",
];

const BRANCH_STATE_KEY_MAP: Record<BranchState, string> = {
  main: "branches.state.main",
  ahead: "branches.state.ahead",
  inside: "branches.state.inside",
  merged: "branches.state.merged",
  diverged: "branches.state.diverged",
  no_main: "branches.state.no_main",
};

const BRANCH_ACTION_LABEL_KEY_MAP: Record<BranchAction, string> = {
  commit: "branches.action.commit",
  merge: "branches.action.merge",
  push: "branches.action.push",
  pull_request: "branches.action.pull_request",
  switch: "branches.action.switch",
  cleanup: "branches.action.cleanup",
};

const BRANCH_ERROR_REASON_KEY_MAP: Record<string, string> = {
  not_a_repo: "merge.reason.not_a_repo",
  unknown_branch: "merge.reason.unknown_branch",
  operation_in_progress: "merge.reason.operation_in_progress",
  git_unreadable: "merge.reason.git_unreadable",
  uncommitted_changes: "merge.reason.uncommitted_changes",
  no_default_branch: "merge.reason.no_default_branch",
  not_ribs_branch: "branches.reason.not_ribs_branch",
  not_merged: "branches.reason.not_merged",
};

export function getBranchStateKey(state: BranchState): string {
  return BRANCH_STATE_KEY_MAP[state];
}

export function getBranchActionLabelKey(action: BranchAction): string {
  return BRANCH_ACTION_LABEL_KEY_MAP[action];
}

export function getBranchErrorReasonKey(
  reason: string | null | undefined
): string | null {
  if (!reason) return null;
  return BRANCH_ERROR_REASON_KEY_MAP[reason] ?? null;
}

export function getMainBranchUnpushedKey(
  unpushed: number | null
):
  | "branches.mainUnpushed.localOnly"
  | "branches.mainUnpushed.none"
  | "branches.mainUnpushed.count" {
  if (unpushed === null) return "branches.mainUnpushed.localOnly";
  if (unpushed <= 0) return "branches.mainUnpushed.none";
  return "branches.mainUnpushed.count";
}

export function getDivergedExtraHintKey(
  row: Pick<BranchRow, "state" | "actions">,
  githubUrl: string | null | undefined
): "branches.divergedHint.github" | "branches.divergedHint.terminal" | null {
  if (row.state !== "diverged") return null;
  if (row.actions.includes("pull_request")) return null;
  return isSafeGithubUrl(githubUrl)
    ? "branches.divergedHint.github"
    : "branches.divergedHint.terminal";
}

export function formatCommitDate(isoDate: string, lang: Language): string {
  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) return isoDate;
  const locale = lang === "de" ? "de-DE" : "en-GB";
  try {
    return new Intl.DateTimeFormat(locale, {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }).format(parsed);
  } catch {
    return isoDate;
  }
}

export function canOfferMergeAfterCommit(
  commitResult: { committed: string[] } | null | undefined,
  isDefaultBranch: boolean | null | undefined
): boolean {
  return Boolean(commitResult) && isDefaultBranch === false;
}

export function canOfferMergeAfterPush(
  pushResult: PushProjectResponse | null | undefined,
  pushPreview: Pick<ProjectPushPreviewResponse, "is_default_branch"> | null | undefined
): boolean {
  return Boolean(pushResult && pushPreview && pushPreview.is_default_branch === false);
}

export function canOfferPushAfterMerge(
  result: Pick<MergeIntoDefaultResponse, "has_remote"> | null | undefined
): boolean {
  return Boolean(result && result.has_remote === true);
}

export const MERGE_BLOCKED_REASONS: readonly MergeBlockedReason[] = [
  "not_a_repo",
  "detached",
  "git_unreadable",
  "operation_in_progress",
  "no_default_branch",
  "default_branch",
  "uncommitted_changes",
  "unknown_branch",
  "nothing_to_merge",
  "diverged",
];

const MERGE_BLOCKED_REASON_KEY_MAP: Record<MergeBlockedReason, string> = {
  not_a_repo: "merge.reason.not_a_repo",
  detached: "merge.reason.detached",
  git_unreadable: "merge.reason.git_unreadable",
  operation_in_progress: "merge.reason.operation_in_progress",
  no_default_branch: "merge.reason.no_default_branch",
  default_branch: "merge.reason.default_branch",
  uncommitted_changes: "merge.reason.uncommitted_changes",
  unknown_branch: "merge.reason.unknown_branch",
  nothing_to_merge: "merge.reason.nothing_to_merge",
  diverged: "merge.reason.diverged",
};

export function getMergeBlockedReasonKey(
  reason: string | null | undefined
): string | null {
  if (!reason) return null;
  return (
    (MERGE_BLOCKED_REASON_KEY_MAP as Record<string, string>)[reason] ?? null
  );
}

export function canConfirmMergeIntoDefault(
  preview: ProjectMergePreviewResponse | null | undefined,
  running: boolean
): boolean {
  return !running && Boolean(preview) && preview!.blocked === null;
}

export function getIncludedEarlierBranches(
  preview: Pick<ProjectMergePreviewResponse, "branch" | "removes_branches"> | null | undefined
): string[] {
  if (!preview || !Array.isArray(preview.removes_branches)) return [];
  return preview.removes_branches.filter((b) => b !== preview.branch);
}

export function shouldShowRemoteBranchCleanupNote(
  branches: readonly string[] | null | undefined
): boolean {
  return Array.isArray(branches) && branches.length > 0;
}

export function getRemoteCleanupTargetKind(
  githubUrl: string | null | undefined
): "github" | "remote" {
  return isSafeGithubUrl(githubUrl) ? "github" : "remote";
}

export function isValidPrTitle(title: string): boolean {
  if (/[\r\n]/.test(title)) return false;
  const trimmed = title.trim();
  return trimmed.length >= 1 && trimmed.length <= 256;
}

export function isValidPrBody(body: string): boolean {
  return body.length <= 5000;
}

export function canConfirmPullRequest(input: {
  preview: ProjectPrPreviewResponse | null | undefined;
  title: string;
  body: string;
  running: boolean;
}): boolean {
  if (input.running) return false;
  if (!input.preview) return false;
  if (input.preview.blocked !== null) return false;
  if (!isValidPrTitle(input.title)) return false;
  if (!isValidPrBody(input.body)) return false;
  return true;
}

export function isConfirmShortcutEvent(ev: {
  key: string;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
}): boolean {
  if (ev.key !== "Enter") return false;
  if (ev.altKey || ev.shiftKey) return false;
  return ev.metaKey || ev.ctrlKey;
}

export function getConfirmShortcutLabel(platform?: string | null): string {
  if (platform === "macos") return "⌘↵";
  if (platform === "windows" || platform === "linux") return "Ctrl+↵";
  if (
    typeof navigator !== "undefined" &&
    typeof navigator.platform === "string" &&
    /mac/i.test(navigator.platform)
  ) {
    return "⌘↵";
  }
  return "Ctrl+↵";
}

// --- Per-project command cheat sheet ("Befehle" / "Commands") ---

export const PROJECT_COMMAND_IDS: readonly ProjectCommandId[] = [
  "folder",
  "install",
  "env_file",
  "db_start",
  "compose_up",
  "env_load",
  "start",
  "window",
  "test",
  "lint",
  "compose_down",
  "hooks",
  "docker_build",
  "frontend_folder",
  "frontend_install",
  "frontend_start",
  "frontend_window",
  "frontend_test",
  "frontend_lint",
];

export function hasProjectCommands(
  project: Pick<ProjectEntry, "commands"> | null | undefined
): boolean {
  return Array.isArray(project?.commands) && project.commands.length > 0;
}

export function partitionProjectCommands(
  commands: readonly ProjectCommand[] | null | undefined
): {
  main: ProjectCommand[];
  frontend: ProjectCommand[];
  hasComposeUp: boolean;
} {
  if (!Array.isArray(commands) || commands.length === 0) {
    return { main: [], frontend: [], hasComposeUp: false };
  }
  const main: ProjectCommand[] = [];
  const frontend: ProjectCommand[] = [];
  let hasComposeUp = false;
  for (const cmd of commands) {
    if (cmd.id === "compose_up") hasComposeUp = true;
    if (cmd.id.startsWith("frontend_")) {
      frontend.push(cmd);
    } else {
      main.push(cmd);
    }
  }
  return { main, frontend, hasComposeUp };
}

export function getProjectCommandLabelKey(
  id: ProjectCommandId,
  hasComposeUp: boolean
): string {
  if (id === "start" && hasComposeUp) {
    return "commands.label.startWithoutDocker";
  }
  switch (id) {
    case "frontend_install":
      return "commands.label.install";
    case "frontend_start":
      return "commands.label.start";
    case "frontend_window":
      return "commands.label.window";
    case "frontend_test":
      return "commands.label.test";
    case "frontend_lint":
      return "commands.label.lint";
    default:
      return `commands.label.${id}`;
  }
}
