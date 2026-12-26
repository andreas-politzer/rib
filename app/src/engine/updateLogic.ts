import type {
  AppChoice,
  AppSettings,
  CheckUpdateResponse,
  EditorChoice,
} from "../types/contract";

export function shouldShowUpdateNotice(
  response: CheckUpdateResponse | null | undefined
): response is CheckUpdateResponse & { latest: string; url: string } {
  if (!response) return false;
  if (!response.checked) return false;
  if (!response.newer) return false;
  if (response.dismissed) return false;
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
  };
}
