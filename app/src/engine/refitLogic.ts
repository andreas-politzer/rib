import { BACKEND_ECOSYSTEMS } from "./ecosystems.ts";
import type {
  AddOn,
  FrontendAddon,
  Language,
  LocalizedText,
  OptionsResponse,
  ProjectAdditionPreviewResponse,
  ProjectEntry,
  ProjectRetrofitPreviewResponse,
  ProjectTemplateDiffResponse,
  ProjectUpdatePreviewResponse,
  RefitOption,
  RetrofitOption,
  RetrofitAvailable,
  RetrofitByHandReason,
  RetrofitChanges,
  RetrofitCheck,
  RetrofitChoiceFiles,
  RetrofitChoiceKind,
  RetrofitChoiceListing,
  RetrofitEcosystem,
  RetrofitFrontendFramework,
  RetrofitProjectResponse,
  ReviewItem,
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

export const REFIT_EXTRA_ORDER: readonly RetrofitOption[] = [
  "ci",
  "dockerfile",
  "agents_md",
  "dependabot",
  "precommit",
  "postgres",
  "sqlite",
];

export interface ProjectChipLabels {
  python: string;
  node?: string;
  backends?: Record<string, string>;
  frontend: string;
  desktop?: string;
  frameworks: Record<string, string>;
  addons: Record<string, string>;
  frontendAddons: Record<string, string>;
  extras: Record<RetrofitOption, string>;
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
  for (const backend of BACKEND_ECOSYSTEMS) {
    if (!project.ecosystems.includes(backend)) continue;
    const label =
      labels.backends?.[backend] ||
      (backend === "python"
        ? labels.python
        : backend === "node"
          ? labels.node || "Node/TypeScript"
          : backend.charAt(0).toUpperCase() + backend.slice(1));
    chips.push(label);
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
  if (runKind === "add" && stepName === "install_packages") {
    return "step.install_packages.retrofit";
  }
  return `step.${stepName}`;
}

// --- Refit stage 3 (Contract 5.18 & 5.19: project_retrofit_preview / retrofit_project) ---

const RETROFIT_REASON_KEY_MAP: Record<string, string> = {
  not_a_repo: "refit.reason.not_a_repo",
  dirty: "refit.reason.dirty",
  detached: "refit.reason.detached",
  git_unknown: "refit.reason.git_unknown",
  nothing_to_add: "refit.reason.nothing_to_add",
  nothing_to_update: "refit.reason.nothing_to_update",
  nothing_to_change: "retrofit.reason.nothing_to_change",
  branch_taken: "refit.reason.branch_taken",
  already_enabled: "refit.reason.already_enabled",
  options_not_supported: "refit.reason.options_not_supported",
  render_failed: "refit.reason.render_failed",
  template_missing: "refit.reason.template_missing",
  needs_move: "retrofit.reason.needs_move",
  desktop_needs_frontend: "retrofit.reason.desktop_needs_frontend",
  addon_needs_python: "retrofit.reason.addon_needs_python",
  addon_needs_node: "retrofit.reason.addon_needs_node",
  addon_needs_rust: "retrofit.reason.addon_needs_rust",
  addon_needs_go: "retrofit.reason.addon_needs_go",
  addon_needs_java: "retrofit.reason.addon_needs_java",
  addon_needs_kotlin: "retrofit.reason.addon_needs_kotlin",
  addon_needs_frontend: "retrofit.reason.addon_needs_frontend",
  option_needs_python: "retrofit.reason.option_needs_python",
  option_needs_backend: "retrofit.reason.option_needs_backend",
  in_the_way: "retrofit.reason.in_the_way",
  tools_missing: "retrofit.reason.tools_missing",
  package_not_found: "retrofit.reason.package_not_found",
};

function pickLocalizedText(
  value: LocalizedText | string | null | undefined,
  lang: Language
): string {
  if (!value) return "";
  if (typeof value === "string") return value;
  return value[lang] ?? value.en ?? value.de ?? "";
}

export function resolveRetrofitItemText(
  kind: "part" | "addon" | "frontend_addon",
  id: string,
  lang: Language,
  catalog: {
    addons?: readonly AddOn[];
    frontendAddons?: readonly FrontendAddon[];
    desktop?: OptionsResponse["desktop"];
  },
  lookupUiText?: (key: string) => string | null
): { label: string; hint: string } {
  if (kind === "addon") {
    const found = catalog.addons?.find((a) => a.id === id);
    if (found) {
      return {
        label: pickLocalizedText(found.label, lang) || id,
        hint: pickLocalizedText(found.detail, lang) || "",
      };
    }
    return { label: id, hint: "" };
  }
  if (kind === "frontend_addon") {
    const found = catalog.frontendAddons?.find((a) => a.id === id);
    if (found) {
      return {
        label: pickLocalizedText(found.label, lang) || id,
        hint: pickLocalizedText(found.detail, lang) || "",
      };
    }
    return { label: id, hint: "" };
  }
  if (id === "desktop" && catalog.desktop) {
    return {
      label: pickLocalizedText(catalog.desktop.label, lang) || id,
      hint: pickLocalizedText(catalog.desktop.detail, lang) || "",
    };
  }
  const label = lookupUiText?.(`retrofit.item.${id}.label`) ?? null;
  const hint = lookupUiText?.(`retrofit.item.${id}.hint`) ?? null;
  return {
    label: label && label.length > 0 ? label : id,
    hint: hint ?? "",
  };
}

export function getRetrofitReasonKey(
  reason: string | null | undefined
): string | null {
  if (!reason) return null;
  return (
    (RETROFIT_REASON_KEY_MAP as Record<string, string | undefined>)[reason] ??
    null
  );
}

const RETROFIT_BY_HAND_REASON_MAP: Record<RetrofitByHandReason, string> = {
  never_taken: "retrofit.byHandReason.never_taken",
  differs: "retrofit.byHandReason.differs",
  scripts: "retrofit.byHandReason.scripts",
  unreadable: "retrofit.byHandReason.unreadable",
  packages: "retrofit.byHandReason.packages",
};

export function getRetrofitByHandReasonKey(
  reason: string | null | undefined
): string | null {
  if (!reason) return null;
  return (
    (RETROFIT_BY_HAND_REASON_MAP as Record<string, string | undefined>)[
      reason
    ] ?? null
  );
}

export function hasAvailableRetrofitItems(
  available: RetrofitAvailable | null | undefined
): boolean {
  if (!available) return false;
  return (
    available.options.length > 0 ||
    available.ecosystems.length > 0 ||
    available.addons.length > 0 ||
    available.frontend_addons.length > 0 ||
    (available.licenses?.length ?? 0) > 0
  );
}

export function hasSelectedRetrofitChanges(
  changes: RetrofitChanges | null | undefined
): boolean {
  if (!changes) return false;
  return (
    Boolean(changes.license) ||
    (changes.options?.length ?? 0) > 0 ||
    (changes.ecosystems?.length ?? 0) > 0 ||
    (changes.addons?.length ?? 0) > 0 ||
    (changes.frontend_addons?.length ?? 0) > 0 ||
    (changes.catalog_packages?.length ?? 0) > 0 ||
    (changes.extra_packages?.length ?? 0) > 0 ||
    (changes.frontend_catalog_packages?.length ?? 0) > 0 ||
    (changes.frontend_extra_packages?.length ?? 0) > 0
  );
}

export interface BuildRetrofitChangesInput {
  license?: RetrofitChanges["license"];
  options: RetrofitOption[];
  ecosystems: RetrofitEcosystem[];
  addons: string[];
  frontendAddons: string[];
  frontendFramework: RetrofitFrontendFramework | null;
  desktopIdentifier: string;
  existingFrontendFramework: RetrofitFrontendFramework | null;
  catalogPackages?: string[];
  extraPackages?: string[];
  frontendCatalogPackages?: string[];
  frontendExtraPackages?: string[];
}

export function buildRetrofitChangesPayload(
  input: BuildRetrofitChangesInput
): RetrofitChanges {
  const payload: RetrofitChanges = {};
  if (input.license) {
    payload.license = input.license;
  }
  if (input.options.length > 0) {
    payload.options = [...input.options];
  }
  if (input.ecosystems.length > 0) {
    payload.ecosystems = [...input.ecosystems];
  }
  if (input.addons.length > 0) {
    payload.addons = [...input.addons];
  }
  if (input.frontendAddons.length > 0) {
    payload.frontend_addons = [...input.frontendAddons];
  }
  if (
    input.ecosystems.includes("frontend") &&
    input.existingFrontendFramework === null &&
    input.frontendFramework
  ) {
    payload.frontend_framework = input.frontendFramework;
  }
  if (input.ecosystems.includes("desktop")) {
    const trimmed = input.desktopIdentifier.trim();
    if (trimmed.length > 0) {
      payload.desktop_identifier = trimmed;
    }
  }
  if (input.catalogPackages && input.catalogPackages.length > 0) {
    payload.catalog_packages = [...input.catalogPackages];
  }
  if (input.extraPackages && input.extraPackages.length > 0) {
    payload.extra_packages = [...input.extraPackages];
  }
  if (
    input.frontendCatalogPackages &&
    input.frontendCatalogPackages.length > 0
  ) {
    payload.frontend_catalog_packages = [...input.frontendCatalogPackages];
  }
  if (input.frontendExtraPackages && input.frontendExtraPackages.length > 0) {
    payload.frontend_extra_packages = [...input.frontendExtraPackages];
  }
  return payload;
}

export function hasBlockingRetrofitToolError(
  tools: readonly ReviewItem[] | null | undefined
): boolean {
  if (!Array.isArray(tools)) return false;
  return tools.some((item) => item.status === "error");
}

export function canConfirmRetrofit(input: {
  preview: ProjectRetrofitPreviewResponse | null;
  changes: RetrofitChanges;
  running: boolean;
  previewLoading: boolean;
}): boolean {
  if (input.running || input.previewLoading) return false;
  if (!input.preview) return false;
  if (!hasSelectedRetrofitChanges(input.changes)) return false;
  if (input.preview.blocked !== null) return false;
  if (hasBlockingRetrofitToolError(input.preview.tools)) return false;
  return true;
}

export function extractBlockedInTheWayPaths(
  blockedDetails: Record<string, unknown> | undefined
): string[] {
  if (!blockedDetails) return [];
  const rawPaths = blockedDetails.paths;
  if (Array.isArray(rawPaths)) {
    return rawPaths.filter((p): p is string => typeof p === "string" && p.length > 0);
  }
  const single = blockedDetails.path;
  if (typeof single === "string" && single.length > 0) {
    return [single];
  }
  return [];
}

export interface BlockedPackageInfo {
  packages: string[];
  suggestions: Record<string, string[]>;
}

export function extractBlockedPackageInfo(
  blockedDetails: Record<string, unknown> | undefined
): BlockedPackageInfo {
  if (!blockedDetails) {
    return { packages: [], suggestions: {} };
  }
  const packages = Array.isArray(blockedDetails.packages)
    ? blockedDetails.packages.filter(
        (p): p is string => typeof p === "string" && p.trim().length > 0
      )
    : [];
  const suggestions: Record<string, string[]> = {};
  const rawSuggestions = blockedDetails.suggestions;
  if (
    rawSuggestions &&
    typeof rawSuggestions === "object" &&
    !Array.isArray(rawSuggestions)
  ) {
    for (const [key, val] of Object.entries(
      rawSuggestions as Record<string, unknown>
    )) {
      if (Array.isArray(val)) {
        const clean = val.filter(
          (item): item is string =>
            typeof item === "string" && item.trim().length > 0
        );
        if (clean.length > 0) {
          suggestions[key] = clean;
        }
      }
    }
  }
  return { packages, suggestions };
}

export const RETROFIT_PACKAGE_FIELDS = new Set([
  "catalog_packages",
  "extra_packages",
  "frontend_catalog_packages",
  "frontend_extra_packages",
]);

export function formatRetrofitPackageInvalidRequest(
  code: string | undefined,
  details: Record<string, unknown> | undefined,
  message: string | undefined,
  lang: Language
): string | null {
  if (code !== "invalid_request" || !details) return null;
  const field = typeof details.field === "string" ? details.field : "";
  if (!RETROFIT_PACKAGE_FIELDS.has(field)) return null;

  const isFrontend =
    field === "frontend_catalog_packages" ||
    field === "frontend_extra_packages";
  const isExtra =
    field === "extra_packages" || field === "frontend_extra_packages";

  const fieldLabel =
    lang === "de"
      ? isFrontend
        ? isExtra
          ? "Eigene Frontend-Pakete"
          : "Frontend-Katalogpakete"
        : isExtra
          ? "Eigene Backend-Pakete"
          : "Backend-Katalogpakete"
      : isFrontend
        ? isExtra
          ? "Extra frontend packages"
          : "Frontend catalog packages"
        : isExtra
          ? "Extra backend packages"
          : "Backend catalog packages";

  const trimmedMsg = typeof message === "string" ? message.trim() : "";
  if (trimmedMsg.length > 0) {
    return `${fieldLabel}: ${trimmedMsg}`;
  }
  return lang === "de"
    ? `${fieldLabel}: Ungültige, doppelte oder nicht passende Paketangabe.`
    : `${fieldLabel}: Invalid, duplicate, or unsupported package entry.`;
}

export type RetrofitCheckCategory =
  | "skipped_by_hand"
  | "inconclusive"
  | "ok"
  | "failed";

export function classifyRetrofitCheck(
  check: RetrofitCheck
): RetrofitCheckCategory {
  if (check.skipped === "by_hand") return "skipped_by_hand";
  if (check.inconclusive) return "inconclusive";
  return check.ok ? "ok" : "failed";
}

export function getToolInstallCommand(
  item: Pick<ReviewItem, "status" | "install_command"> | null | undefined
): string | null {
  if (!item || item.status !== "error") return null;
  if (typeof item.install_command !== "string") return null;
  const trimmed = item.install_command.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function formatRetrofitResultHeadline(
  labels: readonly string[],
  lang: "en" | "de"
): string | null {
  const clean = labels.map((l) => l.trim()).filter((l) => l.length > 0);
  if (clean.length === 0) return null;
  if (clean.length > 3) {
    return lang === "de"
      ? `${clean.length} Änderungen nachgerüstet`
      : `${clean.length} changes added`;
  }
  const conj = lang === "de" ? " und " : " and ";
  const joined =
    clean.length === 1
      ? clean[0]
      : clean.length === 2
        ? `${clean[0]}${conj}${clean[1]}`
        : `${clean[0]}, ${clean[1]}${conj}${clean[2]}`;
  return lang === "de" ? `${joined} nachgerüstet` : `${joined} added`;
}

export function getRetrofitHooksStatus(
  result: Pick<RetrofitProjectResponse, "hooks"> | null | undefined
): "installed" | "failed" | null {
  if (result?.hooks === "installed") return "installed";
  if (result?.hooks === "failed") return "failed";
  return null;
}

export function getChoiceListing(
  preview: Pick<ProjectRetrofitPreviewResponse, "by_choice"> | null | undefined,
  kind: RetrofitChoiceKind,
  id: string
): RetrofitChoiceListing | null {
  const list = preview?.by_choice;
  if (!Array.isArray(list)) return null;
  return list.find((item) => item.kind === kind && item.id === id) ?? null;
}

export function countChoiceFiles(
  files: RetrofitChoiceFiles | null | undefined
): number {
  if (!files) return 0;
  return (
    (files.would_add?.length ?? 0) +
    (files.would_replace?.length ?? 0) +
    (files.would_merge?.length ?? 0) +
    (files.by_hand?.length ?? 0) +
    (files.skipped?.length ?? 0)
  );
}

export function hasChoiceFiles(
  files: RetrofitChoiceFiles | null | undefined
): boolean {
  return countChoiceFiles(files) > 0;
}

export function getRetrofitRollbackFolders(
  projectEcosystems: readonly string[],
  selectedEcosystems: readonly string[] = []
): string[] {
  const combined = new Set([...projectEcosystems, ...selectedEcosystems]);
  const folders: string[] = [];
  if (combined.has("node") || combined.has("frontend")) {
    folders.push("node_modules");
  }
  if (combined.has("python")) {
    folders.push(".venv");
  }
  return folders;
}
