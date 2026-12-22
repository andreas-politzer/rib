import type {
  ProjectAdditionPreviewResponse,
  ProjectEntry,
  ProjectTemplateDiffResponse,
  ProjectUpdatePreviewResponse,
  RefitOption,
  TemplateDiffFile,
  TemplateDiffState,
} from "../types/contract";

export const DIFF_STATE_ORDER: readonly TemplateDiffState[] = [
  "template_newer",
  "new_in_template",
  "both_changed",
  "yours",
  "removed_in_template",
  "deleted_by_you",
];

export interface DiffGroup {
  state: TemplateDiffState;
  files: TemplateDiffFile[];
}

export function groupDiffFiles(files: TemplateDiffFile[]): DiffGroup[] {
  const byState = new Map<TemplateDiffState, TemplateDiffFile[]>();
  for (const file of files) {
    const bucket = byState.get(file.state);
    if (bucket) {
      bucket.push(file);
    } else {
      byState.set(file.state, [file]);
    }
  }
  const groups: DiffGroup[] = [];
  for (const state of DIFF_STATE_ORDER) {
    const items = byState.get(state);
    if (items && items.length > 0) {
      groups.push({ state, files: items });
    }
  }
  return groups;
}

export function isDiffClean(diff: ProjectTemplateDiffResponse): boolean {
  return (
    diff.files.length === 0 &&
    diff.template_revision.project !== null &&
    diff.template_revision.project === diff.template_revision.current
  );
}

const REFIT_REASON_KEY_MAP: Record<string, string> = {
  not_a_repo: "refit.reason.not_a_repo",
  dirty: "refit.reason.dirty",
  detached: "refit.reason.detached",
  git_unknown: "refit.reason.git_unknown",
  nothing_to_add: "refit.reason.nothing_to_add",
  nothing_to_update: "refit.reason.nothing_to_update",
  branch_taken: "refit.reason.branch_taken",
  already_enabled: "refit.reason.already_enabled",
  options_not_supported: "refit.reason.options_not_supported",
  render_failed: "refit.reason.render_failed",
  template_missing: "refit.reason.template_missing",
};

export function getRefitReasonKey(reason: string | null | undefined): string | null {
  if (!reason) return null;
  return REFIT_REASON_KEY_MAP[reason] ?? null;
}

const SKIP_REASON_KEY_MAP: Record<string, string> = {
  exists: "refit.skipReason.exists",
  link: "refit.skipReason.link",
  not_a_folder: "refit.skipReason.not_a_folder",
};

export function getSkipReasonKey(reason: string | null | undefined): string | null {
  if (!reason) return null;
  return SKIP_REASON_KEY_MAP[reason] ?? null;
}

export function canOpenRefitForProject(
  project: Pick<ProjectEntry, "manifest_state">,
  actionsDisabled: boolean
): boolean {
  return project.manifest_state === "ok" && !actionsDisabled;
}

export interface ConfirmAdditionRuleInput {
  preview: ProjectAdditionPreviewResponse | null;
  selectedOptions: RefitOption[];
  withoutGitConfirmed: boolean;
  running: boolean;
}

export function canConfirmAddition({
  preview,
  selectedOptions,
  withoutGitConfirmed,
  running,
}: ConfirmAdditionRuleInput): boolean {
  if (running) return false;
  if (selectedOptions.length === 0) return false;
  if (!preview) return false;
  if (preview.would_add.length === 0) return false;
  if (preview.blocked === null) return true;
  if (preview.blocked === "not_a_repo") {
    return withoutGitConfirmed;
  }
  return false;
}

export type AddModalDisplayMode = "hidden" | "form" | "result";

export function getAddModalDisplayMode(input: {
  running: boolean;
  hasResult: boolean;
}): AddModalDisplayMode {
  if (input.running) return "hidden";
  if (input.hasResult) return "result";
  return "form";
}

export const REFIT_EXTRA_ORDER: readonly RefitOption[] = [
  "ci",
  "dockerfile",
  "agents_md",
];

export interface ProjectChipLabels {
  python: string;
  frontend: string;
  desktop?: string;
  frameworks: Record<string, string>;
  addons: Record<string, string>;
  frontendAddons: Record<string, string>;
  extras: Record<RefitOption, string>;
}

export function buildProjectCardChips(
  project: Pick<
    ProjectEntry,
    | "manifest_state"
    | "ecosystems"
    | "frontend_framework"
    | "addons"
    | "frontend_addons"
    | "extras"
  >,
  labels: ProjectChipLabels
): string[] {
  if (project.manifest_state !== "ok") return [];
  const chips: string[] = [];
  if (project.ecosystems.includes("python")) {
    chips.push(labels.python);
  }
  if (project.ecosystems.includes("frontend")) {
    const fwLabel =
      project.frontend_framework &&
      labels.frameworks[project.frontend_framework];
    chips.push(fwLabel || labels.frontend);
  }
  if (project.ecosystems.includes("desktop")) {
    chips.push(labels.desktop || "Desktop");
  }
  for (const id of project.addons) {
    chips.push(labels.addons[id] || id);
  }
  for (const id of project.frontend_addons) {
    chips.push(labels.frontendAddons[id] || id);
  }
  if (Array.isArray(project.extras) && project.extras.length > 0) {
    const present = new Set<string>(project.extras);
    for (const extraId of REFIT_EXTRA_ORDER) {
      if (present.has(extraId)) {
        chips.push(labels.extras[extraId]);
      }
    }
  }
  return chips;
}

export type ConsoleSource = "generate" | "refit";

export function selectConsoleSource(
  activeView: "new" | "projects",
  refitRunning: boolean
): ConsoleSource {
  if (refitRunning || activeView === "projects") return "refit";
  return "generate";
}

const UPDATE_SKIP_REASON_KEY_MAP: Record<string, string> = {
  changed_by_you: "update.skipReason.changed_by_you",
  both_changed: "update.skipReason.both_changed",
  deleted_by_you: "update.skipReason.deleted_by_you",
  removed_in_template: "update.skipReason.removed_in_template",
  exists: "refit.skipReason.exists",
  link: "refit.skipReason.link",
  not_a_folder: "refit.skipReason.not_a_folder",
};

export function getUpdateSkipReasonKey(
  reason: string | null | undefined
): string | null {
  if (!reason) return null;
  return UPDATE_SKIP_REASON_KEY_MAP[reason] ?? null;
}

export function hasTakeableDiffFiles(
  diff: ProjectTemplateDiffResponse | null
): boolean {
  if (!diff) return false;
  return diff.files.some(
    (f) => f.state === "template_newer" || f.state === "new_in_template"
  );
}

export function buildSelectedUpdateFiles(
  preview: ProjectUpdatePreviewResponse | null,
  checkedPaths: Iterable<string>
): string[] {
  if (!preview) return [];
  const chosen = new Set<string>(checkedPaths);
  const result: string[] = [];
  for (const item of preview.update) {
    if (chosen.has(item.path)) {
      result.push(item.path);
    }
  }
  return result;
}

export function canConfirmTemplateUpdate(input: {
  preview: ProjectUpdatePreviewResponse | null;
  selectedPaths: Iterable<string>;
  running: boolean;
}): boolean {
  if (input.running) return false;
  if (!input.preview) return false;
  if (input.preview.blocked !== null) return false;
  return buildSelectedUpdateFiles(input.preview, input.selectedPaths).length > 0;
}

export function shouldShowNeedsInstallHint(
  data: { needs_install?: boolean } | null | undefined
): boolean {
  return data?.needs_install === true;
}

export function selectionNeedsInstall(
  preview: ProjectUpdatePreviewResponse | null | undefined,
  checkedPaths: Iterable<string>
): boolean {
  if (!preview) return false;
  const chosen = new Set<string>(checkedPaths);
  return preview.update.some(
    (item) =>
      chosen.has(item.path) &&
      (item.path === "package.json" || item.path.endsWith("/package.json"))
  );
}

export type RefitRunKind = "add" | "update" | null;

export function getRefitStepLabelKey(
  stepName: string,
  runKind: RefitRunKind
): string {
  if (runKind === "update" && stepName === "write_files") {
    return "step.write_files.update";
  }
  return `step.${stepName}`;
}
