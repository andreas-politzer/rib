import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { ask, open as openDialog } from "@tauri-apps/plugin-dialog";
import { openUrl } from "@tauri-apps/plugin-opener";
import { isSafeDockerHubUrl, isSafeGithubUrl } from "./projectsLogic";
import type {
  AddToProjectResponse,
  CheckProjectResponse,
  CreatePullRequestPayload,
  CreatePullRequestResponse,
  MergeIntoDefaultResponse,
  ListBranchesResponse,
  SwitchBranchResponse,
  CleanupBranchResponse,
  ProjectMergePreviewResponse,
  ProjectPrPreviewResponse,
  SaveProjectAsRecipeResponse,
  ProjectRetrofitPreviewResponse,
  RetrofitChanges,
  RetrofitProjectResponse,
  CommitProjectResponse,
  CreateGithubRepoPayload,
  CheckUpdateResponse,
  CreateGithubRepoResponse,
  DeleteProjectResponse,
  DismissUpdateResponse,
  Draft,
  ProjectAdditionPreviewResponse,
  ProjectCommitPreviewResponse,
  ProjectDeletePreviewResponse,
  ProjectDockerPreviewResponse,
  ProjectGithubPreviewResponse,
  ProjectPushPreviewResponse,
  ProjectTemplateDiffResponse,
  ProjectUpdateCheckResponse,
  ProjectUpdatePreviewResponse,
  PushDockerProjectResponse,
  PushProjectResponse,
  RefitOption,
  RemoveProjectResponse,
  RunEvent,
  UnlinkDockerHubResponse,
  UnlinkRemoteResponse,
  UpdateFromTemplateResponse,
  UpdateProgress,
} from "../types/contract";

export interface BridgeError {
  code: string;
  message: string;
  details?: unknown;
  current_draft?: Draft;
}

interface PendingRequest {
  resolve: (data: unknown) => void;
  reject: (err: BridgeError) => void;
  onEvent?: (ev: RunEvent) => void;
}

let reqCounter = 0;
const pending = new Map<string, PendingRequest>();

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export function isLiveTauriMode(): boolean {
  if (!isTauriRuntime()) return false;
  const params = new URLSearchParams(window.location.search);
  return params.get("mock") !== "1";
}

export async function initTauriBridge(
  handlers: {
    onEngineExited: (exitCode: number | null) => void;
    onInboxChanged: () => void;
  },
  isCancelled: () => boolean
): Promise<() => void> {
  const unlisteners: UnlistenFn[] = [];

  function cleanupAll() {
    while (unlisteners.length > 0) {
      const fn = unlisteners.pop();
      fn?.();
    }
  }

  const unlistenEvent = await listen<string>("engine-event", (event) => {
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(event.payload) as Record<string, unknown>;
    } catch {
      return;
    }

    const id =
      typeof parsed.id === "string" || typeof parsed.id === "number"
        ? String(parsed.id)
        : "";
    const msgType = typeof parsed.type === "string" ? parsed.type : "";
    const entry = pending.get(id);
    if (!entry) return;

    if (msgType === "progress" || msgType === "output") {
      entry.onEvent?.(parsed as unknown as RunEvent);
      return;
    }

    if (msgType === "result") {
      pending.delete(id);
      entry.resolve(parsed);
      return;
    }

    if (msgType === "error") {
      pending.delete(id);
      entry.reject({
        code: typeof parsed.code === "string" ? parsed.code : "internal_error",
        message:
          typeof parsed.message === "string" ? parsed.message : "Engine error",
        details: parsed.details,
        current_draft: parsed.current_draft as Draft | undefined,
      });
    }
  });
  if (isCancelled()) {
    unlistenEvent();
    return () => {};
  }
  unlisteners.push(unlistenEvent);

  const unlistenExit = await listen<{ code: number | null }>(
    "engine-exited",
    (event) => {
      const exitCode = event.payload?.code ?? null;
      const err: BridgeError = {
        code: "engine_exited",
        message: "The engine has stopped.",
        details: { exit_code: exitCode },
      };
      for (const [id, entry] of pending.entries()) {
        pending.delete(id);
        entry.reject(err);
      }
      handlers.onEngineExited(exitCode);
    }
  );
  if (isCancelled()) {
    unlistenExit();
    cleanupAll();
    return () => {};
  }
  unlisteners.push(unlistenExit);

  const unlistenInbox = await listen("inbox-changed", () => {
    handlers.onInboxChanged();
  });
  if (isCancelled()) {
    unlistenInbox();
    cleanupAll();
    return () => {};
  }
  unlisteners.push(unlistenInbox);

  return cleanupAll;
}

/**
 * One request line. A payload is often an earlier answer (get_settings), which still
 * carries that answer's envelope. It must never replace this request's own one.
 */
export function requestLine(
  type: string,
  id: string,
  payload: Record<string, unknown>
): string {
  const { v: _v, id: _id, type: _type, ok: _ok, ...body } = payload;
  return JSON.stringify({ v: 1, id, type, ...body });
}

export async function sendEngineRequest<T>(
  type: string,
  payload: Record<string, unknown> = {},
  onEvent?: (ev: RunEvent) => void
): Promise<T> {
  reqCounter += 1;
  const id = `app-${reqCounter}`;
  const message = requestLine(type, id, payload);

  return new Promise<T>((resolve, reject) => {
    pending.set(id, {
      resolve: (data) => resolve(data as T),
      reject,
      onEvent,
    });

    invoke("engine_request", { message }).catch((err) => {
      pending.delete(id);
      reject({
        code: "engine_not_ready",
        message: typeof err === "string" ? err : "Bridge call failed",
      });
    });
  });
}

export async function restartTauriEngine(): Promise<void> {
  await invoke("engine_restart");
}

export async function requestProjectTemplateDiff(
  path: string
): Promise<ProjectTemplateDiffResponse> {
  return sendEngineRequest<ProjectTemplateDiffResponse>(
    "project_template_diff",
    { path }
  );
}

export async function requestProjectUpdateCheck(
  path: string
): Promise<ProjectUpdateCheckResponse> {
  return sendEngineRequest<ProjectUpdateCheckResponse>("project_update_check", {
    path,
  });
}

export async function requestProjectAdditionPreview(
  path: string,
  options?: RefitOption[],
  withoutGit = false
): Promise<ProjectAdditionPreviewResponse> {
  const payload: Record<string, unknown> = { path, without_git: withoutGit };
  if (options && options.length > 0) {
    payload.options = options;
  }
  return sendEngineRequest<ProjectAdditionPreviewResponse>(
    "project_addition_preview",
    payload
  );
}

export async function requestAddToProject(
  path: string,
  options: RefitOption[],
  withoutGit: boolean,
  runChecks: boolean,
  onEvent: (ev: RunEvent) => void
): Promise<AddToProjectResponse> {
  return sendEngineRequest<AddToProjectResponse>(
    "add_to_project",
    {
      path,
      options,
      without_git: withoutGit,
      run_checks: runChecks,
    },
    onEvent
  );
}

export async function requestProjectRetrofitPreview(
  path: string,
  changes?: RetrofitChanges
): Promise<ProjectRetrofitPreviewResponse> {
  const payload: Record<string, unknown> = { path };
  if (changes) {
    payload.changes = changes;
  }
  return sendEngineRequest<ProjectRetrofitPreviewResponse>(
    "project_retrofit_preview",
    payload
  );
}

export async function requestRetrofitProject(
  path: string,
  changes: RetrofitChanges,
  runChecks: boolean,
  onEvent: (ev: RunEvent) => void
): Promise<RetrofitProjectResponse> {
  return sendEngineRequest<RetrofitProjectResponse>(
    "retrofit_project",
    { path, changes, run_checks: runChecks },
    onEvent
  );
}

export async function requestProjectUpdatePreview(
  path: string,
  files?: string[]
): Promise<ProjectUpdatePreviewResponse> {
  const payload: Record<string, unknown> = { path };
  if (files && files.length > 0) {
    payload.files = files;
  }
  return sendEngineRequest<ProjectUpdatePreviewResponse>(
    "project_update_preview",
    payload
  );
}

export async function requestUpdateFromTemplate(
  path: string,
  files: string[],
  runChecks: boolean,
  onEvent: (ev: RunEvent) => void
): Promise<UpdateFromTemplateResponse> {
  return sendEngineRequest<UpdateFromTemplateResponse>(
    "update_from_template",
    {
      path,
      files,
      run_checks: runChecks,
    },
    onEvent
  );
}

export async function requestRemoveProject(
  path: string
): Promise<RemoveProjectResponse> {
  return sendEngineRequest<RemoveProjectResponse>("remove_project", { path });
}

export async function requestProjectCommitPreview(
  path: string
): Promise<ProjectCommitPreviewResponse> {
  return sendEngineRequest<ProjectCommitPreviewResponse>(
    "project_commit_preview",
    { path }
  );
}

export async function requestCommitProject(
  path: string,
  files: string[],
  message: string,
  onEvent: (ev: RunEvent) => void
): Promise<CommitProjectResponse> {
  return sendEngineRequest<CommitProjectResponse>(
    "commit_project",
    { path, files, message },
    onEvent
  );
}

export async function requestProjectPushPreview(
  path: string
): Promise<ProjectPushPreviewResponse> {
  return sendEngineRequest<ProjectPushPreviewResponse>(
    "project_push_preview",
    { path }
  );
}

export async function requestPushProject(
  path: string,
  onEvent: (ev: RunEvent) => void
): Promise<PushProjectResponse> {
  return sendEngineRequest<PushProjectResponse>(
    "push_project",
    { path },
    onEvent
  );
}

export async function requestProjectGithubPreview(
  path: string
): Promise<ProjectGithubPreviewResponse> {
  return sendEngineRequest<ProjectGithubPreviewResponse>(
    "project_github_preview",
    { path }
  );
}

export async function requestCreateGithubRepo(
  payload: CreateGithubRepoPayload,
  onEvent: (ev: RunEvent) => void
): Promise<CreateGithubRepoResponse> {
  return sendEngineRequest<CreateGithubRepoResponse>(
    "create_github_repo",
    payload as unknown as Record<string, unknown>,
    onEvent
  );
}

export async function requestCheckProject(
  path: string,
  onEvent: (ev: RunEvent) => void
): Promise<CheckProjectResponse> {
  return sendEngineRequest<CheckProjectResponse>(
    "check_project",
    { path },
    onEvent
  );
}

export async function requestProjectPrPreview(
  path: string
): Promise<ProjectPrPreviewResponse> {
  return sendEngineRequest<ProjectPrPreviewResponse>("project_pr_preview", {
    path,
  });
}

export async function requestCreatePullRequest(
  payload: CreatePullRequestPayload,
  onEvent: (ev: RunEvent) => void
): Promise<CreatePullRequestResponse> {
  return sendEngineRequest<CreatePullRequestResponse>(
    "create_pull_request",
    payload as unknown as Record<string, unknown>,
    onEvent
  );
}

export async function requestProjectMergePreview(
  path: string,
  branch?: string
): Promise<ProjectMergePreviewResponse> {
  return sendEngineRequest<ProjectMergePreviewResponse>(
    "project_merge_preview",
    branch ? { path, branch } : { path }
  );
}

export async function requestMergeIntoDefault(
  path: string,
  onEvent: (ev: RunEvent) => void,
  branch?: string
): Promise<MergeIntoDefaultResponse> {
  return sendEngineRequest<MergeIntoDefaultResponse>(
    "merge_into_default",
    branch ? { path, branch } : { path },
    onEvent
  );
}

export async function requestListBranches(
  path: string
): Promise<ListBranchesResponse> {
  return sendEngineRequest<ListBranchesResponse>("list_branches", { path });
}

export async function requestSwitchBranch(
  path: string,
  branch: string
): Promise<SwitchBranchResponse> {
  return sendEngineRequest<SwitchBranchResponse>("switch_branch", {
    path,
    branch,
  });
}

export async function requestCleanupBranch(
  path: string,
  branch: string
): Promise<CleanupBranchResponse> {
  return sendEngineRequest<CleanupBranchResponse>("cleanup_branch", {
    path,
    branch,
  });
}

export async function requestSaveProjectAsRecipe(
  path: string,
  name: string,
  description: string
): Promise<SaveProjectAsRecipeResponse> {
  return sendEngineRequest<SaveProjectAsRecipeResponse>(
    "save_project_as_recipe",
    { path, name, description }
  );
}

export async function requestUnlinkRemote(
  path: string
): Promise<UnlinkRemoteResponse> {
  return sendEngineRequest<UnlinkRemoteResponse>("unlink_remote", { path });
}

export async function requestUnlinkDockerHub(
  path: string
): Promise<UnlinkDockerHubResponse> {
  return sendEngineRequest<UnlinkDockerHubResponse>("unlink_docker_hub", { path });
}

export async function requestProjectDockerPreview(
  path: string
): Promise<ProjectDockerPreviewResponse> {
  return sendEngineRequest<ProjectDockerPreviewResponse>(
    "project_docker_preview",
    { path }
  );
}

export async function requestProjectDeletePreview(
  path: string
): Promise<ProjectDeletePreviewResponse> {
  return sendEngineRequest<ProjectDeletePreviewResponse>(
    "project_delete_preview",
    { path }
  );
}

export async function requestDeleteProject(
  path: string,
  confirmName: string
): Promise<DeleteProjectResponse> {
  return sendEngineRequest<DeleteProjectResponse>("delete_project", {
    path,
    confirm_name: confirmName,
  });
}

export async function requestCheckUpdate(
  manual: boolean
): Promise<CheckUpdateResponse> {
  return sendEngineRequest<CheckUpdateResponse>("check_update", { manual });
}

export async function requestDismissUpdate(
  version: string
): Promise<DismissUpdateResponse> {
  return sendEngineRequest<DismissUpdateResponse>("dismiss_update", {
    version,
  });
}

export async function requestPushDockerProject(
  path: string,
  dockerHubUser: string,
  onEvent: (ev: RunEvent) => void
): Promise<PushDockerProjectResponse> {
  return sendEngineRequest<PushDockerProjectResponse>(
    "push_docker_project",
    { path, docker_hub_user: dockerHubUser },
    onEvent
  );
}

/** Opens a link in the system browser. Inside the desktop app the plugin does it
 * (its permission only allows GitHub repository addresses); in a plain browser the
 * normal link behaviour is kept, so this returns false and the caller does nothing. */
export async function openExternalLink(url: string): Promise<boolean> {
  if (!isSafeGithubUrl(url) && !isSafeDockerHubUrl(url)) {
    throw new Error("Unsupported external URL");
  }
  if (!isTauriRuntime()) return false;
  await openUrl(url);
  return true;
}

export async function pickFolderNative(
  defaultPath?: string
): Promise<string | null> {
  if (!isTauriRuntime()) return null;
  const selected = await openDialog({
    directory: true,
    multiple: false,
    defaultPath,
  });
  if (typeof selected === "string") return selected;
  return null;
}

export interface CloseConfirmPrompt {
  title: string;
  message: string;
  okLabel: string;
  cancelLabel: string;
}

export async function attachCloseGuard(
  isRunningRef: { current: boolean },
  getConfirmPrompt: () => CloseConfirmPrompt,
  isCancelled: () => boolean
): Promise<() => void> {
  if (!isTauriRuntime()) return () => {};
  const win = getCurrentWindow();
  const unlisten = await win.onCloseRequested(async (event) => {
    if (isRunningRef.current) {
      const prompt = getConfirmPrompt();
      const ok = await ask(prompt.message, {
        title: prompt.title,
        kind: "warning",
        okLabel: prompt.okLabel,
        cancelLabel: prompt.cancelLabel,
      });
      if (!ok) {
        event.preventDefault();
      }
    }
  });
  if (isCancelled()) {
    unlisten();
    return () => {};
  }
  return unlisten;
}

export async function attachWindowFocusListener(
  onFocused: () => void,
  isCancelled: () => boolean
): Promise<() => void> {
  if (!isTauriRuntime()) return () => {};
  try {
    const win = getCurrentWindow();
    const unlisten = await win.onFocusChanged(({ payload: focused }) => {
      if (focused) {
        onFocused();
      }
    });
    if (isCancelled()) {
      unlisten();
      return () => {};
    }
    return unlisten;
  } catch {
    return () => {};
  }
}

/** Can this installation replace itself? False in the browser, in development
 * builds and for the Linux .deb package (contract 11.8). */
export async function isAppUpdateSupported(): Promise<boolean> {
  if (!isTauriRuntime()) return false;
  try {
    return await invoke<boolean>("app_update_supported");
  } catch {
    return false;
  }
}

/** Downloads and verifies the update; nothing is installed yet. Resolves with the
 * version, rejects with an AppUpdateErrorCode string. */
export async function downloadAppUpdate(
  onProgress: (progress: UpdateProgress) => void
): Promise<string> {
  const unlisten = await listen<UpdateProgress>("update-progress", (event) =>
    onProgress(event.payload)
  );
  try {
    return await invoke<string>("app_update_download");
  } finally {
    unlisten();
  }
}

/** Installs the downloaded update and restarts Rib. Only returns if that failed,
 * by rejecting with an AppUpdateErrorCode string. */
export async function applyAppUpdate(): Promise<void> {
  await invoke("app_update_apply");
}
