export type Language = "en" | "de";

export type LocalizedText = string | { en: string; de: string };

export type AppChoice = "warp" | "editor" | "finder" | "docker";

export type Platform = "macos" | "linux" | "windows";

export type EditorChoice = "auto" | "codium" | "code" | "cursor";

export type LicenseOption = "MIT" | "Apache-2.0" | "GPL-3.0" | "none" | null;

export type Ecosystem = "python" | "node" | "rust" | "go" | "java" | "kotlin" | "frontend" | "desktop";

// A backend language (contract 1.9): a project has at most one of them.
export interface BackendInfo {
  id: "python" | "node" | "rust" | "go" | "java" | "kotlin";
  label: LocalizedText;
  detail: LocalizedText;
  node_min: string | null;
  /** Java and Kotlin only: the oldest JDK. */
  java_min?: string;
}

export interface DesktopOptionInfo {
  label: LocalizedText;
  detail: LocalizedText;
  adds: LocalizedText;
  rust_min: string;
}

export interface FrontendFramework {
  id: string;
  label: LocalizedText;
  node_min: string;
}

export interface FrontendAddon {
  id: string;
  label: LocalizedText;
  detail: LocalizedText;
  adds: LocalizedText;
  frameworks: string[];
  node_min: string | null;
}

export interface TemplateOptions {
  python_version: string | null;
  addons: string[];
  ci: boolean;
  dockerfile: boolean;
  agents_md: boolean;
  precommit?: boolean;
  dependabot?: boolean;
  /** A Postgres database for the backend; needs a backend part. */
  postgres?: boolean;
  /** A SQLite database in a local file for the backend; needs a backend part. Can be
   * combined with `postgres`. */
  sqlite?: boolean;
  frontend_framework: string | null;
  frontend_addons?: string[];
  desktop_identifier?: string | null;
}

export interface GithubConfig {
  create: boolean;
  repo_name: string;
  visibility: "private" | "public";
  license: LicenseOption;
  description: string;
  push: boolean;
}

export type DockerPushTarget = "ghcr" | "dockerhub";

export interface Draft {
  ecosystems: Ecosystem[];
  based_on_preset: string | null;
  project_name: string;
  readme_intro: string;
  template_options: TemplateOptions;
  catalog_packages: string[];
  extra_packages: string[];
  suggested_extra_packages: string[];
  // Packages of the frontend part (1.13). The engine always sends both.
  frontend_catalog_packages?: string[];
  frontend_extra_packages?: string[];
  folders: string[];
  github: GithubConfig;
  docker_build: boolean;
  docker_push: DockerPushTarget[];
  docker_hub_user: string;
  apps_to_open: AppChoice[];
}

export interface CatalogPackage {
  id: string;
  name: string;
  area: LocalizedText;
  kind: "runtime" | "dev";
  reason: LocalizedText;
  /** The backend language the package belongs to, or "frontend". */
  ecosystem: "python" | "node" | "rust" | "go" | "java" | "kotlin" | "frontend";
  /** Only "frontend": the frameworks the package works with. */
  frameworks?: string[];
  /** Install name; set for every language but Python. */
  package?: string;
  /** Rust only. */
  features?: string[];
}

export interface PresetSettings {
  ecosystems?: Ecosystem[];
  template_options: TemplateOptions;
  catalog_packages: string[];
  frontend_catalog_packages?: string[];
  folders: string[];
}

export interface Preset {
  id: string;
  name: LocalizedText;
  description: LocalizedText;
  revision: string;
  built_in?: boolean;
  settings: PresetSettings;
}

export interface AlwaysIncludedItem {
  id: string;
  label: LocalizedText;
  detail: LocalizedText;
  parts?: Ecosystem[];
}

export interface AddOn {
  id: string;
  ecosystem: string;
  label: LocalizedText;
  detail: LocalizedText;
  adds: LocalizedText;
  auto_packages: string[];
}

export interface OptionsResponse {
  platform: Platform;
  app_labels: Record<AppChoice, string>;
  defaults: {
    target_parent: string;
    python_version: string;
    addons: string[];
    ecosystems?: Ecosystem[];
    frontend_framework?: string | null;
    frontend_addons?: string[];
  };
  languages: Language[];
  default_language: Language;
  catalog: CatalogPackage[];
  presets: Preset[];
  always_included: AlwaysIncludedItem[];
  template_revision: string;
  backends?: BackendInfo[];
  addons: AddOn[];
  frontend_frameworks?: FrontendFramework[];
  frontend_addons?: FrontendAddon[];
  desktop?: DesktopOptionInfo;
}

export interface AppSettings {
  project_root: string;
  editor: EditorChoice;
  terminal: string;
  default_apps: AppChoice[];
  python_versions: string[];
  language: Language;
  check_updates: boolean;
  /** May a chat read the project list (contract 3.4)? Off by default. */
  chat_reads_projects?: boolean;
}

export interface InboxDraftSummary {
  draft_id: string;
  project_name: string;
  revision: number;
  status: "open" | "running" | "failed_resumable" | "completed" | "discarded" | "expired";
  source: "chat" | "app";
  updated_at: string;
  changed_fields: string[];
}

export type ProposalKind =
  | "retrofit"
  | "commit"
  | "push"
  | "merge"
  | "pull_request"
  | "github"
  | "docker";

export type ProposalStatus =
  | "open"
  | "running"
  | "done"
  | "failed"
  | "discarded"
  | "replaced";

export interface InboxProposal {
  proposal_id: string;
  kind: ProposalKind;
  path: string;
  project_name: string;
  changes: Record<string, unknown>;
  preview: Record<string, unknown>;
  status: ProposalStatus;
  result: Record<string, unknown> | null;
  created_at: string;
}

export interface LoadedDraft {
  draft_id: string;
  revision: number;
  status: InboxDraftSummary["status"];
  source: "chat" | "app";
  changed_fields: string[];
  draft: Draft;
}

export interface DerivedNames {
  project_name: string;
  folder_name: string;
  package_name: string;
  repo_name: string;
}

export interface FileTreeNode {
  name: string;
  type: "dir" | "file";
  children?: FileTreeNode[];
}

export type TargetBlockedReason = "parent_is_file" | "name_too_long";

export interface CheckTargetResponse {
  target_dir: string;
  status: "free" | "exists" | "outside_root" | "blocked";
  reason?: TargetBlockedReason | null;
  creates_parent?: boolean;
}

export interface ReviewItem {
  id: string;
  label: string;
  status: "ok" | "warning" | "error";
  key: string;
  params: Record<string, string | number | string[]>;
  detail: string;
  install_command?: string;
  highlight?: boolean;
  tree?: FileTreeNode;
  runtime?: string[];
  dev?: string[];
  extra?: string[];
  inactive_suggestions?: string[];
  did_you_mean?: string[];
  unknown_package?: string | null;
  folders?: string[];
}

export interface ReviewResponse {
  can_generate: boolean;
  blocking_message: string | null;
  blocking_item: string | null;
  items: ReviewItem[];
}

export type StepRunStatus = "pending" | "started" | "done" | "skipped" | "failed";

export interface StepItem {
  step: string;
  status: StepRunStatus;
}

export interface ProgressEvent {
  v: number;
  id: string;
  type: "progress";
  steps?: StepItem[];
  step?: string;
  state?: string;
  status?: StepRunStatus;
}

export interface OutputEvent {
  v: number;
  id: string;
  type: "output";
  step: string;
  stream: "stdout" | "stderr";
  text: string;
}

export type RunEvent = ProgressEvent | OutputEvent;

export interface RunResult {
  ok: boolean;
  final_state: "COMPLETED" | "github_pending" | "image_push_pending" | "failed";
  project_path: string;
  repo_url: string | null;
  image_ref: string | null;
  image_refs?: string[];
  local_image?: string | null;
  local_images?: string[];
  failed_step: string | null;
  can_resume: boolean;
  warnings: string[];
  error?: {
    code: string;
    message: string;
    details?: unknown;
  };
}

export type MockScenario =
  | "ok"
  | "addons"
  | "warning"
  | "error"
  | "docker_hub"
  | "docker_not_running"
  | "frontend"
  | "frontend_node_too_old"
  | "frontend_addons"
  | "frontend_addons_node_too_old"
  | "target_parent_is_file"
  | "target_name_too_long";
export type MockRunMode =
  | "success"
  | "docker"
  | "partial_failure"
  | "docker_push_denied"
  | "create_project_failed"
  | "install_frontend_failed";

export interface ResumeDockerOverrides {
  docker_hub_user?: string;
  docker_push?: DockerPushTarget[];
}

export type ChatClientKind = "config_file" | "cli";

export interface ChatClientInfo {
  id: string;
  name: string;
  kind: ChatClientKind;
  detected: boolean;
  connected: boolean;
  config_path: string | null;
  needs_restart: boolean;
}

export interface ListClientsResponse {
  clients: ChatClientInfo[];
  entry: {
    command: string;
    args: string[];
  };
  manual_config: string;
}

export interface ClientActionResponse {
  ok: true;
  client_id: string;
  config_path: string | null;
  backup_path: string | null;
  changed: boolean;
  needs_restart: boolean;
}

export type ProjectManifestState = "ok" | "none" | "unreadable" | "newer_schema";

export type ProjectSource = "scan" | "remembered" | "added";

export type ProjectCommandId =
  | "folder"
  | "install"
  | "env_file"
  | "db_start"
  | "compose_up"
  | "env_load"
  | "start"
  | "window"
  | "test"
  | "lint"
  | "hooks"
  | "compose_down"
  | "docker_build"
  | "frontend_folder"
  | "frontend_install"
  | "frontend_start"
  | "frontend_window"
  | "frontend_test"
  | "frontend_lint";

/** One command of a project, in typing order. Rib shows it and never runs it. */
export interface ProjectCommand {
  id: ProjectCommandId;
  command: string;
}

/** Answer to `project_update_check`: is there a file Rib could take over? */
export interface ProjectUpdateCheckResponse {
  available: boolean;
}

export interface ProjectEntry {
  path: string;
  display_path: string;
  name: string;
  ecosystems: Ecosystem[];
  frontend_framework: string | null;
  addons: string[];
  frontend_addons: string[];
  extras?: RetrofitOption[];
  rib_version: string | null;
  description: string;
  manifest_state: ProjectManifestState;
  source: ProjectSource;
  hidden: boolean;
  removable?: boolean;
  template_changed: boolean | null;
  commands?: ProjectCommand[];
  /** Public Docker Hub pages remembered after an upload (Contract 5.15). */
  docker_hub_urls: string[];
  /** When the folder was made, Unix seconds; null where the system does not say. */
  created_at: number | null;
}

export interface ListProjectsResponse {
  projects: ProjectEntry[];
}

export interface ProjectGitStatus {
  is_repo: boolean;
  branch: string | null;
  detached: boolean | null;
  dirty: boolean | null;
  github_url: string | null;
  has_remote?: boolean | null;
  ahead?: number | null;
  is_default_branch?: boolean | null;
}

export interface GetProjectStatusResponse {
  git: ProjectGitStatus;
}

export type OpenProjectFailureReason =
  | "not_installed"
  | "not_supported"
  | "start_failed";

export interface OpenProjectFailure {
  id: AppChoice;
  reason: OpenProjectFailureReason;
}

export interface OpenProjectResponse {
  opened: AppChoice[];
  failed: OpenProjectFailure[];
}

export interface ProjectAsDraftDroppedItem {
  field: string;
  value: unknown;
}

export interface ProjectAsDraftEquipment {
  ecosystems: Ecosystem[];
  template_options: TemplateOptions;
  catalog_packages: string[];
  extra_packages: string[];
  frontend_catalog_packages?: string[];
  frontend_extra_packages?: string[];
  folders: string[];
}

export interface ProjectAsDraftResponse {
  draft: ProjectAsDraftEquipment;
  dropped: ProjectAsDraftDroppedItem[];
}

// --- Refit stage 1 (Contract 5.7 & 5.8) ---

export type TemplateDiffState =
  | "template_newer"
  | "yours"
  | "both_changed"
  | "new_in_template"
  | "removed_in_template"
  | "deleted_by_you";

export interface TemplateDiffFile {
  path: string;
  state: TemplateDiffState;
}

export interface TemplateDiffCounts {
  same: number;
  template_newer: number;
  yours: number;
  both_changed: number;
  new_in_template: number;
  removed_in_template: number;
  deleted_by_you: number;
}

export interface ProjectTemplateDiffResponse {
  template_revision: {
    project: string | null;
    current: string;
  };
  files: TemplateDiffFile[];
  counts: TemplateDiffCounts;
  not_compared: string[];
}

export type RefitOption = "ci" | "dockerfile" | "agents_md";

// The options of the retrofit request (contract 5.18): the three above, plus two that
// came with 0.17.0. `precommit` also installs a package and the Git hooks.
export type RetrofitOption = RefitOption | "dependabot" | "precommit" | "postgres" | "sqlite";

export type RefitBlockedReason =
  | "not_a_repo"
  | "dirty"
  | "detached"
  | "git_unknown"
  | "nothing_to_add"
  | "nothing_to_update"
  | "branch_taken"
  | "already_enabled";

export type DiffNotPossibleReason =
  | "options_not_supported"
  | "render_failed"
  | "template_missing";

export type RefitSkipReason = "exists" | "link" | "not_a_folder";

export interface RefitSkippedItem {
  path: string;
  reason: RefitSkipReason;
}

export interface ProjectAdditionGitInfo {
  is_repo: boolean;
  branch: string | null;
  detached: boolean | null;
  dirty: boolean | null;
}

export interface ProjectAdditionPreviewResponse {
  available: RefitOption[];
  options: RefitOption[];
  would_add: string[];
  would_skip: RefitSkippedItem[];
  git: ProjectAdditionGitInfo;
  blocked: RefitBlockedReason | null;
  branch: string | null;
  checks: string[];
}

export interface AddToProjectCheck {
  name: string;
  ok: boolean;
}

export interface AddToProjectResponse {
  branch: string | null;
  previous_branch: string | null;
  added: string[];
  skipped: RefitSkippedItem[];
  checks: AddToProjectCheck[];
}

// --- Refit stage 3 (Contract 5.18 & 5.19) ---

export type RetrofitEcosystem = "frontend" | "desktop";
export type RetrofitFrontendFramework = "react" | "vue" | "svelte";

export interface RetrofitChanges {
  options?: RetrofitOption[];
  ecosystems?: RetrofitEcosystem[];
  addons?: string[];
  frontend_addons?: string[];
  frontend_framework?: RetrofitFrontendFramework | null;
  desktop_identifier?: string | null;
  license?: RetrofitLicense | null;
  /** Single packages for parts the project already has (Contract 5.18.1). */
  catalog_packages?: string[];
  extra_packages?: string[];
  frontend_catalog_packages?: string[];
  frontend_extra_packages?: string[];
}

/** Catalog ids the project declares already (shown as present, not selectable). */
export interface RetrofitPresentPackages {
  backend: string[];
  frontend: string[];
}

export interface RetrofitAvailable {
  options: RetrofitOption[];
  ecosystems: RetrofitEcosystem[];
  addons: string[];
  frontend_addons: string[];
  /** Licenses the project can get; empty when it has one (Contract 5.18.2). */
  licenses?: RetrofitLicense[];
}

export type RetrofitLicense = "MIT" | "Apache-2.0" | "GPL-3.0";

export interface RetrofitDefaults {
  frontend_framework: RetrofitFrontendFramework;
  desktop_identifier: string;
  existing_frontend_framework: RetrofitFrontendFramework | null;
}

export type RetrofitBlockedReason =
  | RefitBlockedReason
  | "nothing_to_change"
  | "needs_move"
  | "desktop_needs_frontend"
  | "addon_needs_python"
  | "addon_needs_node"
  | "addon_needs_java"
  | "addon_needs_kotlin"
  | "addon_needs_frontend"
  | "option_needs_python"
  | "option_needs_backend"
  | "in_the_way"
  | "package_not_found"
  | "tools_missing";

export type RetrofitByHandReason =
  | "never_taken"
  | "differs"
  | "scripts"
  | "unreadable"
  | "packages";

export interface RetrofitByHandItem {
  path: string;
  reason: RetrofitByHandReason;
  patch?: string;
  truncated?: boolean;
}

export type RetrofitInstall =
  | { tool: "uv"; packages: string[] }
  | { tool: "npm"; folder: string; packages?: string[] }
  | { tool: "gradle"; packages: string[] }
  | { tool: "cargo"; packages: string[] }
  | { tool: "go"; packages: string[] };

export type RetrofitChoiceKind = "part" | "addon" | "frontend_addon" | "option";

/** The files of one choice (or the ones no choice explains). */
export interface RetrofitChoiceFiles {
  would_add: string[];
  would_replace: string[];
  would_merge: string[];
  by_hand: RetrofitByHandItem[];
  skipped: RefitSkippedItem[];
}

export interface RetrofitChoiceListing extends RetrofitChoiceFiles {
  kind: RetrofitChoiceKind;
  id: string;
}

export interface ProjectRetrofitPreviewResponse {
  available: RetrofitAvailable;
  defaults: RetrofitDefaults;
  changes: RetrofitChanges;
  present_packages: RetrofitPresentPackages;
  would_add: string[];
  would_replace: string[];
  would_merge: string[];
  by_choice: RetrofitChoiceListing[];
  shared: RetrofitChoiceFiles;
  scripts: string[];
  by_hand: RetrofitByHandItem[];
  skipped: RefitSkippedItem[];
  installs: RetrofitInstall[];
  tools: ReviewItem[];
  git: ProjectAdditionGitInfo;
  blocked: RetrofitBlockedReason | null;
  blocked_details?: Record<string, unknown>;
  branch: string | null;
  checks: string[];
}

export interface RetrofitCheck {
  name: string;
  ok: boolean;
  inconclusive?: boolean;
  skipped?: "by_hand";
}

export interface RetrofitProjectResponse {
  branch: string | null;
  previous_branch: string | null;
  added: string[];
  replaced: string[];
  merged: string[];
  scripts: string[];
  by_hand: RetrofitByHandItem[];
  skipped: RefitSkippedItem[];
  installed: string[];
  // Only with `precommit`: are the hooks turned on? Otherwise null (5.19).
  hooks: "installed" | "failed" | null;
  // The command that turns them on by hand; null when `hooks` is null.
  hooks_command: string | null;
  checks: RetrofitCheck[];
}

// --- Check project (Contract 5.20) ---

export interface ProjectCheckResult {
  name: string;
  ok: boolean;
}

export interface CheckProjectResponse {
  checks: ProjectCheckResult[];
  all_ok: boolean;
}

// --- Pull request (Contract 5.21) ---

export type PrBlockedReason =
  | "not_a_repo"
  | "git_unreadable"
  | "detached"
  | "no_remote"
  | "default_branch"
  | "not_github"
  | "not_pushed"
  | "nothing_to_compare"
  | "gh_missing"
  | "gh_not_logged_in";

export interface ProjectPrPreviewResponse {
  branch: string | null;
  base: string | null;
  title: string;
  blocked: PrBlockedReason | null;
}

export interface CreatePullRequestPayload {
  path: string;
  title: string;
  body?: string;
  draft?: boolean;
}

export interface CreatePullRequestResponse {
  url: string | null;
  branch: string;
  base: string | null;
}

// --- Save a project as a recipe (Contract 5.22) ---

export interface SaveProjectAsRecipeResponse {
  recipe_id: string;
  revision: string;
}

// --- Refit stage 2a & 5.10 (Contract 5.9 & 5.10) ---

export type TemplateUpdateAction = "replace" | "create";

export interface TemplateUpdateItem {
  path: string;
  action: TemplateUpdateAction;
}

export type TemplateUpdateSkipReason =
  | "changed_by_you"
  | "both_changed"
  | "deleted_by_you"
  | "removed_in_template"
  | "exists"
  | "link"
  | "not_a_folder";

export interface TemplateUpdateSkipItem {
  path: string;
  state?: TemplateDiffState;
  reason: TemplateUpdateSkipReason;
}

export interface ProjectUpdatePreviewResponse {
  update: TemplateUpdateItem[];
  skip: TemplateUpdateSkipItem[];
  by_hand: string[];
  git: ProjectAdditionGitInfo;
  blocked: RefitBlockedReason | null;
  branch: string | null;
  checks: string[];
  needs_install: boolean;
}

export interface UpdateFromTemplateCheck {
  name: string;
  ok?: boolean;
  skipped?: string;
}

export interface UpdateFromTemplateResponse {
  branch: string | null;
  previous_branch: string | null;
  replaced: string[];
  created: string[];
  skipped: TemplateUpdateSkipItem[];
  checks: UpdateFromTemplateCheck[];
  needs_install: boolean;
  revision_updated: boolean;
}

export interface RemoveProjectResponse {
  removed: boolean;
}

// --- Publish stage 2b (Contract 5.11 & 5.12: Commit & Push) ---

export type CommitChangeState = "modified" | "new" | "deleted" | "renamed";

export interface CommitChangeItem {
  path: string;
  state: CommitChangeState;
  suspicious: boolean;
}

export type CommitBlockedReason =
  | "not_a_repo"
  | "git_unreadable"
  | "detached"
  | "operation_in_progress"
  | "already_staged"
  | "identity_missing"
  | "too_many_changes"
  | "nothing_to_commit";

export interface ProjectCommitPreviewResponse {
  branch: string | null;
  detached: boolean;
  has_remote: boolean;
  identity: {
    name: boolean;
    email: boolean;
  };
  changes: CommitChangeItem[];
  left_out: string[];
  suggested_message: string;
  blocked: CommitBlockedReason | null;
}

export interface CommitProjectResponse {
  branch: string | null;
  committed: string[];
  commit: string;
  has_remote: boolean;
}

export type PushBlockedReason =
  | "not_a_repo"
  | "git_unreadable"
  | "detached"
  | "no_remote"
  | "nothing_to_push";

export interface ProjectPushPreviewResponse {
  /** 5.23: merged branches of Rib that this push removes from the remote. */
  removes_remote_branches: string[];
  branch: string | null;
  detached: boolean;
  has_remote: boolean;
  github_url: string | null;
  upstream: boolean;
  ahead: number;
  dirty: boolean;
  is_default_branch: boolean;
  blocked: PushBlockedReason | null;
}

export interface PushProjectResponse {
  removed_remote_branches: string[];
  kept_remote_branches: string[];
  branch: string | null;
  pushed: number;
  upstream_set: boolean;
  github_url: string | null;
}

export type PublishErrorCode =
  | "publish_blocked"
  | "commit_failed"
  | "push_rejected"
  | "push_auth"
  | "push_hook_failed"
  | "push_failed"
  | "repo_name_taken"
  | "remote_unlink_failed";

export interface PublishErrorDetails {
  reason?: string;
  step?: string;
  exit_code?: number;
  timed_out?: boolean;
  output?: string[] | string;
  path?: string;
}

export type PublishStepName =
  | "check_state"
  | "stage_files"
  | "commit"
  | "push"
  | "create_repo";

// --- Publish stage 2b part B (Contract 5.13: Create GitHub repo afterwards) ---

export type GithubRepoVisibility = "private" | "public";

export type GithubRepoBlockedReason =
  | "not_a_repo"
  | "has_remote"
  | "gh_missing"
  | "gh_not_logged_in";

export interface ProjectGithubPreviewResponse {
  repo_name: string;
  visibility: GithubRepoVisibility;
  description: string;
  has_commits: boolean;
  blocked: GithubRepoBlockedReason | null;
  /** Whether the folder holds a license file. */
  has_license?: boolean;
}

export interface CreateGithubRepoPayload {
  path: string;
  repo_name: string;
  visibility: GithubRepoVisibility;
  confirm_public?: true;
  description?: string;
}

export interface CreateGithubRepoResponse {
  repo_url: string | null;
  visibility: GithubRepoVisibility;
  has_commits: boolean;
}

// --- Remove remote link (Contract 5.14) ---

export interface UnlinkRemoteResponse {
  unlinked: boolean;
}

// --- Forget the remembered Docker Hub link (Contract 5.15) ---

export interface UnlinkDockerHubResponse {
  unlinked: boolean;
}

// --- Upload Docker images to Docker Hub afterwards (Contract 5.15) ---

export interface ProjectDockerImageInfo {
  image: string;
  folder: string;
  dockerfile: string;
  dockerfile_found: boolean;
}

export type ProjectDockerBlockedReason =
  | "no_dockerfile"
  | "invalid_name"
  | "docker_not_running";

export interface ProjectDockerPreviewResponse {
  images: ProjectDockerImageInfo[];
  missing: string[];
  docker_running: boolean | null;
  hub_signed_in: boolean | null;
  hub_user: string | null;
  blocked: ProjectDockerBlockedReason | null;
}

export interface PushDockerProjectPayload {
  path: string;
  docker_hub_user: string;
}

export interface PushDockerProjectResponse {
  image_refs: string[];
  hub_user: string;
  unchanged: boolean;
}

export type ProjectDeleteBlockedReason =
  | "linked"
  | "other_drive"
  | "protected"
  | "contains_projects";

export interface ProjectDeletePreviewResponse {
  path: string;
  display_path: string;
  name: string;
  blocked: ProjectDeleteBlockedReason | null;
  git: ProjectGitStatus | null;
}

export interface DeleteProjectResponse {
  trashed: true;
  name: string;
}

export interface CheckUpdateResponse {
  checked: boolean;
  current: string | null;
  latest: string | null;
  newer: boolean;
  url: string | null;
  dismissed: boolean;
}

export interface DismissUpdateResponse {
  dismissed: true;
  version: string;
}

/** 5.23: why the current branch cannot be brought into the default branch. */
export type MergeBlockedReason =
  | "not_a_repo"
  | "detached"
  | "git_unreadable"
  | "operation_in_progress"
  | "no_default_branch"
  | "default_branch"
  | "uncommitted_changes"
  | "unknown_branch"
  | "nothing_to_merge"
  | "diverged";

export interface ProjectMergePreviewResponse {
  removes_branches: string[];
  branch: string | null;
  detached: boolean | null;
  target: string | null;
  commits: number;
  has_remote: boolean;
  blocked: MergeBlockedReason | null;
}

export interface MergeIntoDefaultResponse {
  removed_branches: string[];
  kept_branches: string[];
  branch: string;
  target: string;
  merged: number;
  has_remote: boolean;
}

/** 5.24: the overview of a project's branches. */
export type BranchState =
  | "main"
  | "ahead"
  | "inside"
  | "merged"
  | "diverged"
  | "no_main";

export type BranchAction =
  | "commit"
  | "merge"
  | "push"
  | "pull_request"
  | "switch"
  | "cleanup";

export interface BranchRow {
  name: string;
  current: boolean;
  is_main: boolean;
  by_rib: boolean;
  state: BranchState;
  inside: string | null;
  ahead: number;
  commits: { date: string; subject: string }[];
  uncommitted: boolean;
  unpushed: number | null;
  actions: BranchAction[];
}

export interface ListBranchesResponse {
  current: string | null;
  detached: boolean | null;
  main: string | null;
  dirty: boolean;
  has_remote: boolean;
  github_url: string | null;
  more: number;
  blocked: "not_a_repo" | "git_unreadable" | null;
  branches: BranchRow[];
}

export interface SwitchBranchResponse {
  branch: string;
}

export interface CleanupBranchResponse {
  removed: string;
}

// Self-update (contract 11.8). These come from the bridge, not from the engine.
export interface UpdateProgress {
  downloaded: number;
  total: number | null;
}

export type AppUpdateErrorCode =
  | "update_unsupported"
  | "update_check_failed"
  | "update_not_found"
  | "update_download_failed"
  | "update_install_failed";
