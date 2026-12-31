import type {
  AppChoice,
  AppSettings,
  AppUpdateErrorCode,
  CheckUpdateResponse,
  EditorChoice,
  OptionsResponse,
  Platform,
  UpdateProgress,
} from "../types/contract";

export function shouldShowUpdateBanner(
  response: CheckUpdateResponse | null | undefined,
  manual = false
): response is CheckUpdateResponse & { latest: string; url: string } {
  if (!response) return false;
  if (!response.checked) return false;
  if (!response.newer) return false;
  if (!manual && response.dismissed) return false;
  if (typeof response.url !== "string" || response.url.trim().length === 0) {
    return false;
  }
  if (
    typeof response.latest !== "string" ||
    response.latest.trim().length === 0
  ) {
    return false;
  }
  return true;
}

export function shouldShowUpdateNotice(
  response: CheckUpdateResponse | null | undefined
): response is CheckUpdateResponse & { latest: string; url: string } {
  return shouldShowUpdateBanner(response, false);
}

export type ManualUpdateOutcome =
  | { kind: "newer"; latest: string; url: string }
  | { kind: "up_to_date"; current: string | null }
  | { kind: "failed" };

export function classifyManualUpdateResult(
  response: CheckUpdateResponse | null | undefined
): ManualUpdateOutcome {
  if (!response || !response.checked) {
    return { kind: "failed" };
  }
  if (
    response.newer &&
    typeof response.latest === "string" &&
    response.latest.trim().length > 0 &&
    typeof response.url === "string" &&
    response.url.trim().length > 0
  ) {
    return {
      kind: "newer",
      latest: response.latest,
      url: response.url,
    };
  }
  return {
    kind: "up_to_date",
    current: response.current ?? null,
  };
}

export interface SettingsFormDraft {
  project_root: string;
  editor: EditorChoice;
  terminal: string;
  default_apps: AppChoice[];
  check_updates: boolean;
  chat_reads_projects?: boolean;
}

export function buildSavedSettingsPayload(
  current: AppSettings,
  form: SettingsFormDraft
): AppSettings {
  return {
    ...current,
    project_root: form.project_root.trim() || "~/Developer",
    editor: form.editor,
    terminal: form.terminal || "auto",
    default_apps: form.default_apps.filter((a) => a !== "docker"),
    check_updates: Boolean(form.check_updates),
    chat_reads_projects:
      typeof form.chat_reads_projects === "boolean"
        ? form.chat_reads_projects
        : Boolean(current.chat_reads_projects ?? false),
  };
}

export function buildChatReadsProjectsPayload(
  current: AppSettings,
  enabled: boolean
): AppSettings {
  return {
    ...current,
    default_apps: current.default_apps.filter((a) => a !== "docker"),
    chat_reads_projects: Boolean(enabled),
  };
}

export function isChatReadsProjectsSwitchDisabled(
  settingsLoaded: boolean,
  saving: boolean
): boolean {
  return !settingsLoaded || saving;
}

export type ChatReadsToggleResult =
  | { ok: true; settings: AppSettings }
  | { ok: false; settings: AppSettings; errorMessage: string };

export async function applyChatReadsProjectsToggle(
  current: AppSettings,
  enabled: boolean,
  persist: (next: AppSettings) => Promise<void>,
  formatError: (err: unknown) => string
): Promise<ChatReadsToggleResult> {
  const next = buildChatReadsProjectsPayload(current, enabled);
  try {
    await persist(next);
    return { ok: true, settings: next };
  } catch (err) {
    return {
      ok: false,
      settings: current,
      errorMessage: formatError(err),
    };
  }
}

export interface SaveSettingsFlowResult {
  saved: boolean;
  cleaned: AppSettings;
  rootChanged: boolean;
  languageChanged: boolean;
  nextDefaultParent: string;
  freshOptions: OptionsResponse | null;
  errorMessage: string | null;
}

export async function applySaveSettingsFlow(
  prev: AppSettings,
  next: AppSettings,
  liveTauri: boolean,
  saveSettings: (cleaned: AppSettings) => Promise<void>,
  fetchOptions: () => Promise<OptionsResponse>,
  formatError: (err: unknown) => string
): Promise<SaveSettingsFlowResult> {
  const cleaned: AppSettings = {
    ...next,
    default_apps: next.default_apps.filter((a) => a !== "docker"),
  };
  const rootChanged = cleaned.project_root !== prev.project_root;
  const languageChanged = cleaned.language !== prev.language;
  let nextDefaultParent = cleaned.project_root;
  let freshOptions: OptionsResponse | null = null;

  if (liveTauri) {
    try {
      await saveSettings(cleaned);
    } catch (err) {
      return {
        saved: false,
        cleaned,
        rootChanged,
        languageChanged,
        nextDefaultParent,
        freshOptions: null,
        errorMessage: formatError(err),
      };
    }

    try {
      const opts = await fetchOptions();
      if (opts && Array.isArray(opts.catalog)) {
        freshOptions = opts;
        if (opts.defaults?.target_parent) {
          nextDefaultParent = opts.defaults.target_parent;
        }
      }
    } catch (err) {
      return {
        saved: true,
        cleaned,
        rootChanged,
        languageChanged,
        nextDefaultParent,
        freshOptions: null,
        errorMessage: formatError(err),
      };
    }
  }

  return {
    saved: true,
    cleaned,
    rootChanged,
    languageChanged,
    nextDefaultParent,
    freshOptions,
    errorMessage: null,
  };
}

export function shouldApplySaveSettingsResult(
  reqSeq: number,
  latestSeq: number
): boolean {
  return reqSeq === latestSeq;
}

export function isPathInsideRoot(
  candidatePath: string,
  expandedRootPath: string
): boolean {
  const root = expandedRootPath.trim().replace(/\/+$/, "");
  const cur = candidatePath.trim().replace(/\/+$/, "");
  if (!root || !cur) return false;
  if (cur.includes("..")) return false;
  if (root.startsWith("~") || cur.startsWith("~")) return false;
  return cur === root || cur.startsWith(`${root}/`);
}

// --- App self-update (Contract 11.8) ---

export const APP_UPDATE_ERROR_CODES: readonly AppUpdateErrorCode[] = [
  "update_unsupported",
  "update_check_failed",
  "update_not_found",
  "update_download_failed",
  "update_install_failed",
];

export interface SelfUpdateBusyFlags {
  isRunning: boolean;
  refitRunning: boolean;
  addOptionsRunning: boolean;
  updateFromTemplateRunning: boolean;
  publishRunning: boolean;
  githubRepoRunning: boolean;
  dockerUploadRunning: boolean;
  pullRequestRunning: boolean;
  mergeRunning: boolean;
  checkProjectRunning: boolean;
}

export type AppUpdateFlowState =
  | { status: "idle" }
  | { status: "downloading"; progress: UpdateProgress | null }
  | { status: "ready"; version: string }
  | { status: "applying"; version: string }
  | { status: "mock_restarted"; version: string }
  | { status: "error"; code: string };

export function shouldShowSelfUpdateButton(supported: boolean): boolean {
  return supported === true;
}

export function isAppUpdateReadyOrApplying(
  state: AppUpdateFlowState | null | undefined
): boolean {
  return state?.status === "ready" || state?.status === "applying";
}

export function getSettingsUpdateBannerTextKey(
  state: AppUpdateFlowState | null | undefined
): "update.readyBannerText" | "update.noticeText" {
  return isAppUpdateReadyOrApplying(state)
    ? "update.readyBannerText"
    : "update.noticeText";
}

export function getSettingsSaveButtonVariant(
  showUpdateBanner: boolean,
  showSelfUpdate: boolean,
  state: AppUpdateFlowState | null | undefined
): "primary" | "secondary" {
  return showUpdateBanner && showSelfUpdate && isAppUpdateReadyOrApplying(state)
    ? "secondary"
    : "primary";
}

export function isSelfUpdateLocked(flags: SelfUpdateBusyFlags): boolean {
  return (
    flags.isRunning ||
    flags.refitRunning ||
    flags.addOptionsRunning ||
    flags.updateFromTemplateRunning ||
    flags.publishRunning ||
    flags.githubRepoRunning ||
    flags.dockerUploadRunning ||
    flags.pullRequestRunning ||
    flags.mergeRunning ||
    flags.checkProjectRunning
  );
}

export function computeUpdateProgressPercent(
  progress: UpdateProgress | null | undefined
): number | null {
  if (!progress || typeof progress.total !== "number" || progress.total <= 0) {
    return null;
  }
  const pct = Math.round((progress.downloaded / progress.total) * 100);
  return Math.min(100, Math.max(0, pct));
}

export function getAppUpdateErrorKey(
  code: unknown,
  platform?: Platform | null
):
  | "update.error.unsupported"
  | "update.error.checkFailed"
  | "update.error.notFound"
  | "update.error.downloadFailed"
  | "update.error.installFailed"
  | "update.error.installFailedMac"
  | "update.error.generic" {
  switch (code) {
    case "update_unsupported":
      return "update.error.unsupported";
    case "update_check_failed":
      return "update.error.checkFailed";
    case "update_not_found":
      return "update.error.notFound";
    case "update_download_failed":
      return "update.error.downloadFailed";
    case "update_install_failed":
      return platform === "macos"
        ? "update.error.installFailedMac"
        : "update.error.installFailed";
    default:
      return "update.error.generic";
  }
}
