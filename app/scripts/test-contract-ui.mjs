import assert from "node:assert/strict";
import { readFileSync as readFileRaw } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import {
  buildDesktopStartCommand,
  buildPostgresStartCommand,
  canSelectDesktopEcosystem,
  canSendDraftToEngine,
  changeFrontendFrameworkInDraft,
  deriveDesktopIdentifier,
  ECOSYSTEM_ORDER,
  filterAddonsForBackend,
  filterCatalogForBackend,
  filterFrontendCatalogForFramework,
  filterValidCatalogPackageIds,
  getActiveBackend,
  backendRemovalLosesSelection,
  getBackendSwitchConfirmation,
  hasBackendEcosystem,
  getCiHintSpec,
  hasDesktopEcosystem,
  hasFrontendPackages,
  hasNodeEcosystem,
  BACKEND_ECOSYSTEMS,
  isValidDesktopIdentifier,
  normalizeDesktopIdentifierForEngine,
  normalizeEcosystems,
  quoteShellPath,
  resetDraftForNextProject,
  sanitizeDraftForEngine,
  toggleEcosystemInDraft,
} from "../src/engine/ecosystems.ts";
import {
  deleteNameMatches,
  deleteWarnings,
} from "../src/engine/deleteProjectLogic.ts";
import {
  applyDidYouMeanToExtraPackages,
  hasDuplicateExtraPackage,
  replacePackageNameInSpec,
  resolveCatalogPackageName,
  splitPackageSpec,
  validateExtraPackageSpec,
} from "../src/engine/packageSpec.ts";
import {
  handleDialogEscapeStack,
  shouldIgnoreEscapeTarget,
} from "../src/engine/dialogEscape.ts";
import {
  applyGithubCreateToDraft,
  getLicenseSelectValue,
  isLicenseChoiceRequired,
  parseLicenseSelectValue,
} from "../src/engine/dockerStage.ts";
import { isBlockedByOutsideFix as realIsBlockedByOutsideFix } from "../src/engine/dockerPoll.ts";
import {
  FOLDER_CREATED_REOPENABLE_STEPS,
  REOPENABLE_STEPS,
} from "../src/engine/reopenSteps.ts";
import {
  applyProjectEquipmentToDraft,
  beginProjectsLoad,
  buildCardActionSections,
  buildCreateGithubRepoPayload,
  buildOneTimeStartApps,
  buildSelectedCommitFiles,
  canConfirmCommit,
  canConfirmCreateGithubRepo,
  canConfirmMergeIntoDefault,
  canConfirmOneTimeStart,
  canConfirmPullRequest,
  canConfirmPush,
  canOfferMergeAfterCommit,
  canOfferMergeAfterPush,
  canOfferPrAfterPush,
  canOfferPushAfterMerge,
  canRemoveProjectFromList,
  canReturnToResultPage,
  classifyAlreadyListedAfterReload,
  classifyStartOutcome,
  completeProjectsLoad,
  computeCardMenuPosition,
  copyTextToClipboard,
  createProjectsLoadTracker,
  findDuplicateProjectNames,
  formatAddProjectError,
  formatDroppedItem,
  formatDroppedValue,
  formatProjectDescription,
  formatPushRepoLabel,
  getCardFolderSuffix,
  getCommitStateLabelKey,
  getConfirmShortcutLabel,
  getDefaultCommitSelection,
  getFolderNameFromPath,
  getFreshDraftAppsToOpen,
  getGithubBlockedReasonKey,
  getGithubDescriptionErrorKey,
  getInitialOneTimeStartApps,
  getMergeBlockedReasonKey,
  getPrBlockedReasonKey,
  getProjectCardCapabilities,
  getProjectGitPills,
  getPublishBlockedReasonKey,
  getPushActionMode,
  getPushErrorHintKey,
  getPushPrimaryLabelKey,
  getRemoteCleanupTargetKind,
  getSafeDockerHubLinks,
  getUploadGithubDisabledReason,
  getUploadGithubTarget,
  findProjectByResultPath,
  hasUnsavedFormChanges,
  invalidateProjectsLoad,
  isActiveProjectCard,
  isConfirmShortcutEvent,
  isLatestRequest,
  isSafeDockerHubUrl,
  isSafeGithubUrl,
  isValidGithubDescription,
  isValidGithubRepoName,
  isValidPrTitle,
  MERGE_BLOCKED_REASONS,
  BRANCH_ACTIONS,
  BRANCH_STATES,
  formatCommitDate,
  getBranchActionLabelKey,
  getBranchErrorReasonKey,
  getBranchStateKey,
  getDivergedExtraHintKey,
  getIncludedEarlierBranches,
  getMainBranchUnpushedKey,
  getProjectCommandLabelKey,
  hasAnyProjectCreatedAt,
  hasProjectCommands,
  loadProjectSortOrder,
  normalizeProjectPath,
  parsePublishBridgeError,
  partitionProjectCommands,
  partitionProjects,
  PROJECT_COMMAND_IDS,
  PR_BLOCKED_REASONS,
  resolveAlreadyListedProject,
  retainCommitSelection,
  runSequentialProjectUpdateChecks,
  saveProjectSortOrder,
  selectActiveProjectPath,
  shouldAutoLoadProjects,
  shouldCheckProjectUpdate,
  shouldResetOnNewProjectTab,
  shouldShowVerifiedTemplateBadge,
  sortProjects,
  shouldSwitchToNewAfterInboxLoad,
  shouldShowRemoteBranchCleanupNote,
  showBranchesAction,
  showCreateGithubButton,
  showCreatePullRequestAction,
  showMergeIntoDefaultAction,
  showTemplateBadge,
  showUploadGithubAction,
  START_APP_ORDER,
  summarizeCheckProjectResult,
  upsertProjectInList,
} from "../src/engine/projectsLogic.ts";
import {
  APP_UPDATE_ERROR_CODES,
  applyChatReadsProjectsToggle,
  applySaveSettingsFlow,
  buildChatReadsProjectsPayload,
  buildSavedSettingsPayload,
  classifyManualUpdateResult,
  computeUpdateProgressPercent,
  getAppUpdateErrorKey,
  getSettingsSaveButtonVariant,
  getSettingsUpdateBannerTextKey,
  isAppUpdateReadyOrApplying,
  isChatReadsProjectsSwitchDisabled,
  isPathInsideRoot,
  isSelfUpdateLocked,
  shouldApplySaveSettingsResult,
  shouldShowSelfUpdateButton,
  shouldShowUpdateBanner,
  shouldShowUpdateNotice,
} from "../src/engine/updateLogic.ts";
import { getUiText, uiStrings } from "../src/i18n/uiStrings.ts";
import {
  buildProposalPreview,
  formatProposalActionError,
  formatProposalFailure,
  formatProposalSuccess,
  formatProposalTime,
  mergeInboxProposals,
  proposalNeedsPublicConfirm,
} from "../src/engine/inboxProposals.ts";
import {
  createInitialOpenHelpBlocks,
  openHelpBlock,
  resolveRelatedHelpBlocks,
  selectHelpLanguage,
  toggleHelpBlock,
  validateHelpContent,
} from "../src/engine/helpLogic.ts";
import {
  buildReferences,
  canConfirm,
  normalizeHubName,
  shouldShowDockerUpload,
  validateHubName,
  warningsFor,
} from "../src/engine/dockerPushLogic.ts";
import {
  buildProjectCardChips,
  buildRetrofitChangesPayload,
  buildSelectedUpdateFiles,
  canConfirmAddition,
  canConfirmRetrofit,
  canConfirmTemplateUpdate,
  canOpenRefitForProject,
  classifyRetrofitCheck,
  countChoiceFiles,
  DIFF_STATE_ORDER,
  extractBlockedInTheWayPaths,
  formatRetrofitResultHeadline,
  getAddModalDisplayMode,
  getChoiceListing,
  getRefitReasonKey,
  getRefitStepLabelKey,
  getRetrofitByHandReasonKey,
  extractBlockedPackageInfo,
  formatRetrofitPackageInvalidRequest,
  getRetrofitHooksStatus,
  getRetrofitReasonKey,
  getRetrofitRollbackFolders,
  getSkipReasonKey,
  getToolInstallCommand,
  getUpdateSkipReasonKey,
  hasBlockingRetrofitToolError,
  hasChoiceFiles,
  hasSelectedRetrofitChanges,
  groupDiffFiles,
  hasTakeableDiffFiles,
  isDiffClean,
  resolveRetrofitItemText,
  selectConsoleSource,
  selectionNeedsInstall,
  shouldShowNeedsInstallHint,
} from "../src/engine/refitLogic.ts";

// On Windows Git can check files out with CRLF line endings. The source-text checks
// below look for patterns that contain "\n", so text files are read with LF only.
function readFileSync(path, encoding) {
  const content = readFileRaw(path, encoding);
  return typeof content === "string" ? content.replace(/\r\n/g, "\n") : content;
}

const __dirname = dirname(fileURLToPath(import.meta.url));
const appRoot = resolve(__dirname, "..");

const messages = JSON.parse(
  readFileSync(resolve(appRoot, "src/data/messages.json"), "utf8")
);
const mocks = JSON.parse(
  readFileSync(resolve(appRoot, "src/data/mock_responses.json"), "utf8")
);

// Mirror of formatErrorDetails from src/i18n/translate.ts for Node-level contract verification
function formatSingleDetailObject(obj) {
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) return null;
  if (typeof obj.field === "string" && typeof obj.reason === "string") {
    return `${obj.field}: ${obj.reason}`;
  }
  if (typeof obj.reason === "string") return obj.reason;
  if (typeof obj.step === "string") {
    const headerBits = [`step=${obj.step}`];
    if (typeof obj.exit_code === "number") {
      headerBits.push(`exit=${obj.exit_code}`);
    }
    const header = headerBits.join(" · ");
    if (Array.isArray(obj.output)) {
      const lines = obj.output
        .filter((l) => typeof l === "string")
        .map((l) => l.trimEnd())
        .filter((l) => l.length > 0)
        .slice(-10);
      return lines.length > 0 ? `${header}\n${lines.join("\n")}` : header;
    }
    if (typeof obj.output === "string" && obj.output.trim().length > 0) {
      const lines = obj.output.trim().split(/\r?\n/).slice(-10);
      return `${header}\n${lines.join("\n")}`;
    }
    return header;
  }
  return null;
}

function formatErrorDetails(details) {
  if (details === null || details === undefined) return null;
  if (Array.isArray(details)) {
    const parts = details.map(formatSingleDetailObject).filter(Boolean);
    return parts.length > 0 ? parts.join(" · ") : null;
  }
  if (typeof details === "object") return formatSingleDetailObject(details);
  return null;
}

// 1. Symmetric en/de keys in messages.json and non-empty values
const enKeys = Object.keys(messages.en).sort();
const deKeys = Object.keys(messages.de).sort();
assert.deepEqual(enKeys, deKeys, "en and de keys in messages.json must match");
for (const k of enKeys) {
  assert.ok(messages.en[k].length > 0, `Empty en value for ${k}`);
  assert.ok(messages.de[k].length > 0, `Empty de value for ${k}`);
}

// 2. All review item keys in mock_responses exist in messages.json
for (const scenario of [
  "check_draft_ok",
  "check_draft_warning",
  "check_draft_error",
  "check_draft_addons",
  "check_draft_frontend",
  "check_draft_frontend_node_too_old",
  "check_draft_frontend_addons",
  "check_draft_frontend_addons_node_too_old",
]) {
  const resp = mocks.app[scenario];
  for (const item of resp.items) {
    assert.ok(
      messages.en[item.key],
      `Missing key '${item.key}' in messages.json (from ${scenario})`
    );
    assert.ok(
      messages.en[`label.${item.id}`],
      `Missing label.${item.id} in messages.json`
    );
  }
}

// 3. Python versions & defaults present in mocks (3.11-3.14, default 3.12)
assert.equal(mocks.app.get_options.defaults.python_version, "3.12");
assert.deepEqual(mocks.app.get_settings.python_versions, [
  "3.11",
  "3.12",
  "3.13",
  "3.14",
]);

// 4. Error details: {field, reason}, step_failed with output as list (>10 lines truncated) AND string, plus null/undefined
const invalidDetails = mocks.mcp.open_project_draft_invalid.error.details;
assert.ok(formatErrorDetails(invalidDetails)?.includes("github.license"));
assert.equal(formatErrorDetails(null), null);
assert.equal(formatErrorDetails(undefined), null);
assert.equal(formatErrorDetails("raw"), null);

const manyLines = Array.from({ length: 15 }, (_, i) => `line ${i + 1}`);
const formattedList = formatErrorDetails({
  step: "verify_project",
  exit_code: 1,
  output: manyLines,
});
assert.ok(formattedList?.startsWith("step=verify_project · exit=1\nline 6"));
assert.ok(formattedList?.endsWith("line 15"));
assert.ok(!formattedList?.includes("line 5\n"));

const formattedString = formatErrorDetails({
  step: "verify_project",
  exit_code: 2,
  output: "error line A\nerror line B",
});
assert.equal(
  formattedString,
  "step=verify_project · exit=2\nerror line A\nerror line B"
);

// 5. revision_conflict mock contains details.current_revision and error.current_draft
const revConflict = mocks.mcp.open_project_draft_revision_conflict;
assert.equal(revConflict.error.code, "revision_conflict");
assert.equal(typeof revConflict.error.details.current_revision, "number");
assert.ok(revConflict.error.current_draft?.project_name);

// 6. docker_image keys, packages.count_extra, & recipe/client error keys exist in en and de
for (const key of [
  "packages.count_extra",
  "packages.unresolvable",
  "packages.unresolvable_suggest",
  "target.continue",
  "target.free_new_parent",
  "target.parent_is_file",
  "target.name_too_long",
  "error.target_unusable",
  "error.docker_not_running",
  "error.docker_push_denied",
  "docker_image.local",
  "docker_image.ghcr",
  "docker_image.dockerhub",
  "docker_image.both",
  "docker_image.not_running",
  "docker_image.ghcr_scope_missing",
  "docker_image.hub_not_signed_in",
  "docker_image.hub_user_mismatch",
  "docker_image.ghcr_not_signed_in",
  "github.repo_exists",
  "draft.docker_needs_dockerfile",
  "draft.docker_ghcr_needs_github",
  "draft.docker_hub_user_required",
  "draft.docker_hub_user_invalid",
  "draft.docker_targets_invalid",
  "error.recipe_not_found",
  "error.recipe_exists",
  "error.recipe_built_in",
  "error.client_not_found",
  "error.client_config_invalid",
  "label.addons",
  "addons.list",
  "addons.list_docker_api",
  "addons.list_docker_api_mcp",
  "draft.option_needs_python",
  "draft.option_needs_frontend",
  "label.frontend",
  "label.frontend_addons",
  "frontend_addons.list",
  "frontend.ok",
  "frontend.node_missing",
  "frontend.node_too_old",
  "frontend.npm_missing",
]) {
  assert.ok(messages.en[key], `Missing en key: ${key}`);
  assert.ok(messages.de[key], `Missing de key: ${key}`);
}
assert.equal(messages.en["docker_image.ok"], undefined);
assert.equal(mocks.app.get_options.limits.extra_packages_max, 20);
assert.ok(
  ["macos", "linux", "windows"].includes(mocks.app.get_options.platform),
  "get_options.platform must be macos, linux, or windows"
);
for (const appId of ["warp", "editor", "finder", "docker"]) {
  assert.equal(
    typeof mocks.app.get_options.app_labels?.[appId],
    "string",
    `get_options.app_labels.${appId} missing`
  );
}
assert.equal(typeof mocks.app.get_settings.terminal, "string");
assert.equal(mocks.app.get_options.kinds, undefined, "get_options.kinds must be removed");
assert.equal(mocks.app.get_options.defaults.kind, undefined, "defaults.kind must be removed");
assert.ok(Array.isArray(mocks.app.get_options.addons));
assert.ok(
  mocks.app.get_options.addons.some(
    (a) =>
      a.id === "mcp_server" &&
      a.ecosystem === "python" &&
      Array.isArray(a.auto_packages) &&
      a.auto_packages.includes("mcp")
  ),
  "get_options.addons must include mcp_server with ecosystem 'python' and auto_packages ['mcp']"
);
assert.ok(
  mocks.app.get_options.addons.some(
    (a) =>
      a.id === "api" &&
      a.ecosystem === "python" &&
      Array.isArray(a.auto_packages) &&
      a.auto_packages.includes("fastapi") &&
      a.auto_packages.includes("uvicorn") &&
      a.auto_packages.includes("httpx2")
  ),
  "get_options.addons must include api with auto_packages ['fastapi', 'uvicorn', 'httpx2']"
);
assert.deepEqual(mocks.app.get_options.defaults.addons, []);

// 7. Docker v2 mocks (check_draft_docker_hub, check_draft_docker_not_running, generate_result_docker)
assert.ok(Array.isArray(mocks.app.check_draft_docker_hub?.items));
const dockerHubItem = mocks.app.check_draft_docker_hub.items.find(
  (i) => i.id === "docker_image" && i.key === "docker_image.dockerhub"
);
assert.ok(dockerHubItem);
assert.equal(dockerHubItem.params?.hub_image, "mockhub/mein-tool:latest");
assert.ok(messages.en["docker_image.dockerhub"].includes("{hub_image}"));
assert.ok(messages.de["docker_image.dockerhub"].includes("{hub_image}"));
assert.ok(messages.en["docker_image.both"].includes("{hub_image}"));
assert.ok(messages.de["docker_image.both"].includes("{hub_image}"));
assert.equal(mocks.app.check_draft_docker_not_running?.can_generate, false);
assert.equal(mocks.app.check_draft_docker_not_running?.blocking_item, "docker_image");
assert.ok(Array.isArray(mocks.app.generate_result_docker?.image_refs));
assert.equal(mocks.app.generate_result_docker.image_refs.length, 2);
assert.equal(mocks.app.generate_result_docker.local_image, "mein-tool:latest");
assert.ok(
  Array.isArray(mocks.app.generate_result_docker?.local_images) &&
    mocks.app.generate_result_docker.local_images.includes("mein-tool:latest"),
  "generate_result_docker must carry local_images list"
);

// 8. Connect chat (Section 5.5) mocks & safety checks
assert.ok(Array.isArray(mocks.app.list_clients?.clients));
assert.ok(mocks.app.list_clients.clients.length >= 3);
assert.equal(typeof mocks.app.list_clients.manual_config, "string");
assert.equal(mocks.app.connect_client?.ok, true);
assert.equal(mocks.app.disconnect_client?.ok, true);
const errorCodes = (mocks.app.error_examples || []).map((e) => e.code);
assert.ok(errorCodes.includes("client_config_invalid"));
assert.ok(errorCodes.includes("client_not_found"));

const connectModalSrc = readFileSync(
  resolve(appRoot, "src/components/ConnectChatModal.tsx"),
  "utf8"
);
assert.ok(
  !connectModalSrc.includes(".entry"),
  "ConnectChatModal must never render or display client entry paths"
);
assert.ok(
  !connectModalSrc.includes("dangerouslySetInnerHTML"),
  "ConnectChatModal must never use dangerouslySetInnerHTML"
);

// 9. Auto-recheck when blocked by an outside fix (docker_image or frontend)
const OUTSIDE_FIX_DOCKER_KEYS = new Set([
  "docker_image.not_running",
  "docker_image.ghcr_scope_missing",
]);
const OUTSIDE_FIX_FRONTEND_KEYS = new Set([
  "frontend.node_missing",
  "frontend.node_too_old",
  "frontend.npm_missing",
]);

function isBlockedByOutsideFix(review) {
  if (!review || review.can_generate) return false;
  return review.items.some((item) => {
    if (item.status !== "error") return false;
    if (item.id === "docker_image") {
      return OUTSIDE_FIX_DOCKER_KEYS.has(item.key);
    }
    if (item.id === "frontend") {
      return OUTSIDE_FIX_FRONTEND_KEYS.has(item.key);
    }
    return false;
  });
}

assert.equal(isBlockedByOutsideFix(mocks.app.check_draft_docker_not_running), true);
assert.equal(
  isBlockedByOutsideFix({
    can_generate: false,
    blocking_item: "docker_image",
    blocking_message: "missing scope",
    items: [
      { id: "docker_image", status: "error", key: "docker_image.ghcr_scope_missing", params: {}, detail: "" },
    ],
  }),
  true
);
assert.equal(
  isBlockedByOutsideFix(mocks.app.check_draft_frontend_node_too_old),
  true,
  "frontend.node_too_old must trigger polling"
);
assert.equal(
  isBlockedByOutsideFix({
    can_generate: false,
    blocking_item: "frontend",
    blocking_message: "node missing",
    items: [
      { id: "frontend", status: "error", key: "frontend.node_missing", params: { required: "22.12.0" }, detail: "" },
    ],
  }),
  true,
  "frontend.node_missing must trigger polling"
);
assert.equal(
  isBlockedByOutsideFix({
    can_generate: false,
    blocking_item: "frontend",
    blocking_message: "npm missing",
    items: [
      { id: "frontend", status: "error", key: "frontend.npm_missing", params: {}, detail: "" },
    ],
  }),
  true,
  "frontend.npm_missing must trigger polling"
);
assert.equal(
  isBlockedByOutsideFix(mocks.app.check_draft_frontend),
  false,
  "frontend.ok must NOT trigger polling"
);
assert.equal(
  isBlockedByOutsideFix(mocks.app.check_draft_frontend_addons_node_too_old),
  true,
  "check_draft_frontend_addons_node_too_old must trigger polling"
);
assert.equal(
  isBlockedByOutsideFix(mocks.app.check_draft_frontend_addons),
  false,
  "check_draft_frontend_addons (ok) must NOT trigger polling"
);
assert.equal(
  isBlockedByOutsideFix({
    can_generate: false,
    blocking_item: "github",
    blocking_message: "repo exists",
    items: [
      { id: "github", status: "error", key: "github.repo_exists", params: { repo: "mein-tool" }, detail: "" },
    ],
  }),
  false,
  "github.repo_exists must NOT trigger polling"
);
assert.equal(isBlockedByOutsideFix(mocks.app.check_draft_error), false);
assert.equal(isBlockedByOutsideFix(mocks.app.check_draft_ok), false);
assert.equal(isBlockedByOutsideFix(mocks.app.check_draft_warning), false);
assert.equal(isBlockedByOutsideFix(mocks.app.check_draft_docker_hub), false);

{
  const sequence = [
    mocks.app.check_draft_docker_not_running,
    mocks.app.check_draft_ok,
  ];
  let callCount = 0;
  let inFlight = false;
  let currentReport = sequence[0];
  let resolveSecond;

  const triggerCheck = () => {
    if (!isBlockedByOutsideFix(currentReport) || inFlight) return false;
    inFlight = true;
    callCount += 1;
    const idx = Math.min(callCount, sequence.length - 1);
    new Promise((resolve) => {
      resolveSecond = () => resolve(sequence[idx]);
    }).then((nextReport) => {
      currentReport = nextReport;
      inFlight = false;
    });
    return true;
  };

  // First poll starts while blocked; old report remains visible (no flicker)
  assert.equal(triggerCheck(), true);
  assert.equal(callCount, 1);
  assert.equal(currentReport.blocking_item, "docker_image");

  // Overlapping tick while in-flight is skipped
  assert.equal(triggerCheck(), false);
  assert.equal(callCount, 1);

  // Second call resolves to ok -> unblocks and stops further polling
  resolveSecond();
  await Promise.resolve();
  assert.equal(currentReport.can_generate, true);
  assert.equal(isBlockedByOutsideFix(currentReport), false);
  assert.equal(triggerCheck(), false);
  assert.equal(callCount, 1);
}

// 10. Activity feedback & Docker Hub inline resume strings (EN & DE)
const uiStringsSrc = readFileSync(
  resolve(appRoot, "src/i18n/uiStrings.ts"),
  "utf8"
);
for (const key of [
  "run.elapsed",
  "run.quietHint",
  "run.backToInputsBtn",
  "header.runOutcome.docker_push_denied",
  "header.runOutcome.create_project_failed",
  "sec1.basePython",
  "sec1.addons",
  "sec1.addonsHint",
  "sec3.neededByAddons",
  "header.scenario.addons",
  "sec1.parentDirHint",
  "sec1.newFolderBadge",
  "sec1.outsideRootQuestion",
  "sec1.useAsProjectRoot",
  "header.scenario.target_parent_is_file",
  "header.scenario.target_name_too_long",
  "review.appsEmptyHint",
  "review.replaceWith",
  "review.reopenedFolderExistsHint",
  "sec4.dockerStageNone",
  "sec4.dockerStageFile",
  "sec4.dockerStageBuild",
  "sec4.dockerStagePush",
  "sec4.dockerStageHintNone",
  "sec4.dockerStageHintFile",
  "sec4.dockerStageHintBuild",
  "sec4.dockerStageHintPush",
  "sec4.dockerPushTargetsLabel",
  "sec2.optPrecommit",
  "sec2.optPrecommitHint",
  "header.basedOnPreset",
  "header.resetOptions",
  "header.resetOptionsTooltip",
  "modal.recipeActive",
  "modal.recipesHint",
  "modal.recipesNoCustomHint",
  "modal.removePresetTitle",
  "modal.removePresetText",
  "modal.removePresetConfirm",
  "modal.resetOptionsTitle",
  "modal.resetOptionsText",
  "modal.resetOptionsConfirm",
]) {
  const occurrences = uiStringsSrc.split(`"${key}"`).length - 1;
  assert.equal(
    occurrences,
    2,
    `Expected EN and DE entries for uiStrings key ${key}, found ${occurrences}`
  );
}

// 11. Add-on package ownership logic (mirror of src/engine/addonPackages.ts)
function collectAutoPackages(activeAddonIds, availableAddons) {
  const result = [];
  const seen = new Set();
  for (const id of activeAddonIds) {
    const addon = availableAddons.find((a) => a.id === id);
    if (!addon) continue;
    for (const pkg of addon.auto_packages) {
      if (!seen.has(pkg)) {
        seen.add(pkg);
        result.push(pkg);
      }
    }
  }
  return result;
}

function deriveUserPickedPackages(catalogPackages, activeAddonIds, availableAddons) {
  const autoSet = new Set(collectAutoPackages(activeAddonIds, availableAddons));
  const picked = [];
  const seen = new Set();
  for (const pkg of catalogPackages) {
    if (!autoSet.has(pkg) && !seen.has(pkg)) {
      seen.add(pkg);
      picked.push(pkg);
    }
  }
  return picked;
}

function mergeCatalogPackages(activeAddonIds, userPickedPackages, availableAddons) {
  const autoPkgs = collectAutoPackages(activeAddonIds, availableAddons);
  const autoSet = new Set(autoPkgs);
  const rest = [];
  const seen = new Set();
  for (const pkg of userPickedPackages) {
    if (!autoSet.has(pkg) && !seen.has(pkg)) {
      seen.add(pkg);
      rest.push(pkg);
    }
  }
  return [...autoPkgs, ...rest];
}

function getAutoPackageOwners(pkgId, activeAddonIds, availableAddons) {
  const owners = [];
  for (const id of activeAddonIds) {
    const addon = availableAddons.find((a) => a.id === id);
    if (addon && addon.auto_packages.includes(pkgId)) {
      owners.push(addon);
    }
  }
  return owners;
}

// 11a. Toggle add-on A off while B still needs a shared package -> shared package stays
{
  const fakeAddons = [
    { id: "a", ecosystem: "python", label: { en: "A", de: "A" }, detail: { en: "", de: "" }, auto_packages: ["httpx", "fastapi"] },
    { id: "b", ecosystem: "python", label: { en: "B", de: "B" }, detail: { en: "", de: "" }, auto_packages: ["httpx", "mcp"] },
  ];
  const userPicked = ["rich"];
  // Both active -> owners of httpx are [A, B]
  assert.deepEqual(
    getAutoPackageOwners("httpx", ["a", "b"], fakeAddons).map((o) => o.id),
    ["a", "b"]
  );
  // Toggle A off, B stays active -> httpx stays, fastapi removed, rich stays
  const afterToggleAOff = mergeCatalogPackages(["b"], userPicked, fakeAddons);
  assert.deepEqual(afterToggleAOff, ["httpx", "mcp", "rich"]);
  assert.deepEqual(
    getAutoPackageOwners("httpx", ["b"], fakeAddons).map((o) => o.id),
    ["b"]
  );
}

// 11b. Chat draft with addons: ["api"] and httpx2 in catalog_packages -> unchecking api removes fastapi, uvicorn, httpx2
{
  const realAddons = mocks.app.get_options.addons;
  const chatCatalogPkgs = ["fastapi", "uvicorn", "httpx2", "pydantic"];
  const userPicked = deriveUserPickedPackages(chatCatalogPkgs, ["api"], realAddons);
  assert.deepEqual(userPicked, ["pydantic"]);
  const afterUncheckApi = mergeCatalogPackages([], userPicked, realAddons);
  assert.deepEqual(afterUncheckApi, ["pydantic"]);
}

// 11c. Recipe load sets add-ons and user packages correctly (only data-analysis is built-in)
{
  const realAddons = mocks.app.get_options.addons;
  const presets = mocks.app.get_options.presets;

  assert.equal(
    presets.find((p) => p.id === "web-api"),
    undefined,
    "Built-in preset web-api must be removed"
  );
  assert.equal(
    presets.find((p) => p.id === "mcp-server"),
    undefined,
    "Built-in preset mcp-server must be removed"
  );

  const dataAnalysis = presets.find((p) => p.id === "data-analysis");
  assert.ok(dataAnalysis, "Preset data-analysis must exist");
  assert.deepEqual(dataAnalysis.settings.template_options.addons, []);
  const dataUser = deriveUserPickedPackages(dataAnalysis.settings.catalog_packages, [], realAddons);
  assert.ok(dataUser.includes("pandas") && dataUser.includes("numpy") && dataUser.includes("ipykernel"));

  // Custom recipe carrying an add-on still separates auto vs user-picked packages
  const customApiPkgs = ["fastapi", "uvicorn", "httpx2", "pydantic"];
  const customApiUser = deriveUserPickedPackages(customApiPkgs, ["api"], realAddons);
  assert.deepEqual(customApiUser, ["pydantic"]);
  assert.deepEqual(
    mergeCatalogPackages(["api"], customApiUser, realAddons),
    ["fastapi", "uvicorn", "httpx2", "pydantic"]
  );
}

// 11d. Review item "addons" carries params.addons as list of IDs and localizes to German labels on DE
{
  const addonsItem = mocks.app.check_draft_addons.items.find(
    (i) => i.id === "addons"
  );
  assert.ok(addonsItem, "check_draft_addons must contain an addons item");
  assert.ok(
    Array.isArray(addonsItem.params?.addons),
    "addons review item params.addons must be an array of IDs"
  );
  const realAddons = mocks.app.get_options.addons;
  const renderAddons = (lang) => {
    const names = addonsItem.params.addons
      .map((id) => {
        const found = realAddons.find((a) => a.id === id);
        if (!found) return id;
        return typeof found.label === "string"
          ? found.label
          : found.label[lang] || found.label.en;
      })
      .join(", ");
    return messages[lang][addonsItem.key].replaceAll("{addons}", names);
  };
  const renderedDe = renderAddons("de");
  const renderedEn = renderAddons("en");
  assert.ok(
    renderedDe.includes("MCP-Server") && renderedDe.includes("API-Dienst"),
    `Expected German add-on labels in DE review text, got: ${renderedDe}`
  );
  assert.ok(
    !renderedDe.includes("MCP server") && !renderedDe.includes("API service"),
    `DE review text must not contain English add-on labels, got: ${renderedDe}`
  );
  assert.ok(
    renderedEn.includes("MCP server") && renderedEn.includes("API service"),
    `Expected English add-on labels in EN review text, got: ${renderedEn}`
  );
}

// 11e. Top-of-Tab-1 base heading + indented + add-on chips (no disabled chip, adds text on tick)
{
  const realAddons = mocks.app.get_options.addons;
  for (const addon of realAddons) {
    assert.ok(
      typeof addon.adds?.en === "string" && addon.adds.en.length > 0,
      `get_options.addons[${addon.id}].adds.en missing`
    );
    assert.ok(
      typeof addon.adds?.de === "string" && addon.adds.de.length > 0,
      `get_options.addons[${addon.id}].adds.de missing`
    );
  }
  const appSrc = readFileSync(resolve(appRoot, "src/App.tsx"), "utf8");
  const addonChipListSrc = readFileSync(
    resolve(appRoot, "src/components/AddonChipList.tsx"),
    "utf8"
  );
  const baseHeadingIdx = appSrc.indexOf("addons-base-heading");
  const chipListIdx = appSrc.indexOf("<AddonChipList");
  const projectNameIdx = appSrc.indexOf('getUiText("sec1.projectName"');
  assert.ok(baseHeadingIdx > 0, "App.tsx must render addons-base-heading");
  assert.ok(
    chipListIdx > baseHeadingIdx,
    "addons-base-heading must appear above AddonChipList"
  );
  assert.ok(
    chipListIdx < projectNameIdx,
    "AddonChipList must appear before the project name field on tab 1"
  );
  assert.ok(
    addonChipListSrc.includes("addons-chip-row") &&
      addonChipListSrc.includes("resolveLocalized(openItem.adds, lang)"),
    "AddonChipList.tsx must render addons-chip-row and localized adds text in its info popover"
  );
  assert.ok(
    !appSrc.includes("addon-chip is-base") && !appSrc.includes("checked disabled"),
    "There must be no disabled base chip in the add-ons row"
  );
  assert.deepEqual(
    mocks.app.get_options.defaults.addons,
    [],
    "Fresh state default addons must be empty (no add-on ticked)"
  );
}

// 12. suggest_packages mock & did-you-mean package spec replacement
{
  assert.ok(
    Array.isArray(mocks.app.suggest_packages?.suggestions) &&
      mocks.app.suggest_packages.suggestions.length > 0,
    "mocks.app.suggest_packages.suggestions must be a non-empty array"
  );
  const splitSpec = (raw) => {
    const trimmed = raw.trim();
    const idx = trimmed.search(/[[\]<>=!~]/);
    return idx < 0
      ? { name: trimmed, suffix: "" }
      : { name: trimmed.slice(0, idx).trim(), suffix: trimmed.slice(idx) };
  };
  const normName = (n) => n.trim().toLowerCase().replace(/[-_.]+/g, "-");
  const applyDym = (list, unknown, chosen) => {
    const uNorm = normName(unknown);
    const cNorm = normName(chosen);
    const hasChosen = list.some((s) => normName(splitSpec(s).name) === cNorm);
    const out = [];
    for (const s of list) {
      const { name, suffix } = splitSpec(s);
      if (normName(name) === uNorm) {
        if (!hasChosen) out.push(`${chosen}${suffix}`);
        continue;
      }
      out.push(s);
    }
    return out;
  };
  assert.deepEqual(
    applyDym(["lightgbn>=4", "rich"], "lightgbn", "lightgbm"),
    ["lightgbm>=4", "rich"],
    "Did-you-mean replacement must keep version suffix"
  );
  assert.deepEqual(
    applyDym(["Light_GBN>=4", "rich"], "light-gbn", "lightgbm"),
    ["lightgbm>=4", "rich"],
    "Did-you-mean replacement must normalize PyPI separators (Light_GBN vs light-gbn) and keep version suffix"
  );
  assert.deepEqual(
    applyDym(["my.pkg[extra]>=1.0"], "my-pkg", "my-other"),
    ["my-other[extra]>=1.0"],
    "Did-you-mean replacement must normalize dots (my.pkg vs my-pkg) and keep extras/version suffix"
  );
  assert.deepEqual(
    applyDym(["Light_GBN>=4", "light_gbm"], "light-gbn", "light-gbm"),
    ["light_gbm"],
    "Did-you-mean replacement must remove wrong entry if normalized chosen name already exists"
  );
}

// 13. Docker 4-stage mapping (mirror of src/engine/dockerStage.ts) & orphaned strings removed
{
  for (const removedKey of [
    "sec2.optDocker",
    "sec2.optDockerHint",
    "sec4.dockerRequiresDockerfile",
    "sec4.dockerBuildImplied",
    "sec4.dockerPush",
    "sec4.dockerPushHint",
  ]) {
    assert.equal(
      uiStringsSrc.includes(`"${removedKey}"`),
      false,
      `Orphaned Docker UI string ${removedKey} must be removed`
    );
  }

  const deriveStage = (d) => {
    if (Array.isArray(d.docker_push) && d.docker_push.length > 0) return "push";
    if (d.docker_build) return "build";
    if (d.template_options.dockerfile) return "file";
    return "none";
  };
  const applyStage = (d, stage) => {
    if (stage === "none") {
      return { ...d, template_options: { ...d.template_options, dockerfile: false }, docker_build: false, docker_push: [] };
    }
    if (stage === "file") {
      return { ...d, template_options: { ...d.template_options, dockerfile: true }, docker_build: false, docker_push: [] };
    }
    if (stage === "build") {
      return { ...d, template_options: { ...d.template_options, dockerfile: true }, docker_build: true, docker_push: [] };
    }
    const validExisting = d.docker_push.filter((t) => t === "dockerhub" || (t === "ghcr" && d.github.create));
    const nextPush = validExisting.length > 0 ? validExisting : d.github.create ? ["ghcr"] : ["dockerhub"];
    return { ...d, template_options: { ...d.template_options, dockerfile: true }, docker_build: true, docker_push: nextPush };
  };
  const toggleTarget = (d, target, enabled) => {
    const s = new Set(d.docker_push);
    if (enabled) s.add(target);
    else s.delete(target);
    const ordered = [];
    if (s.has("ghcr")) ordered.push("ghcr");
    if (s.has("dockerhub")) ordered.push("dockerhub");
    return { ...d, template_options: { ...d.template_options, dockerfile: true }, docker_build: true, docker_push: ordered };
  };
  const setGithub = (d, create) => ({
    ...d,
    github: { ...d.github, create },
    docker_push: create ? d.docker_push : d.docker_push.filter((t) => t !== "ghcr"),
  });

  const base = {
    template_options: { dockerfile: false },
    docker_build: false,
    docker_push: [],
    github: { create: true },
  };
  assert.equal(deriveStage(base), "none");

  // Push preselects ghcr when github.create is true, dockerhub when false
  const pushedGh = applyStage(base, "push");
  assert.deepEqual(pushedGh.docker_push, ["ghcr"]);
  assert.equal(pushedGh.template_options.dockerfile, true);
  assert.equal(pushedGh.docker_build, true);

  const pushedNoGh = applyStage({ ...base, github: { create: false } }, "push");
  assert.deepEqual(pushedNoGh.docker_push, ["dockerhub"]);

  // Both push targets at once
  const both = toggleTarget(pushedGh, "dockerhub", true);
  assert.deepEqual(both.docker_push, ["ghcr", "dockerhub"]);
  assert.equal(deriveStage(both), "push");

  // Switching GitHub off removes ghcr, keeps dockerhub
  const ghOff = setGithub(both, false);
  assert.deepEqual(ghOff.docker_push, ["dockerhub"]);
  assert.equal(deriveStage(ghOff), "push");

  // Unticking the last target falls back to "build"
  const fellBack = toggleTarget(ghOff, "dockerhub", false);
  assert.deepEqual(fellBack.docker_push, []);
  assert.equal(fellBack.docker_build, true);
  assert.equal(fellBack.template_options.dockerfile, true);
  assert.equal(deriveStage(fellBack), "build");

  // Impossible chat draft (push without dockerfile) derives highest intention ("push") without mutating draft
  const impossible = {
    template_options: { dockerfile: false },
    docker_build: false,
    docker_push: ["dockerhub"],
    github: { create: false },
  };
  assert.equal(deriveStage(impossible), "push");
  assert.equal(impossible.template_options.dockerfile, false);

  // Same-stage click on "push" rewrites all three fields consistently (repairs impossible draft)
  const repaired = applyStage(impossible, "push");
  assert.equal(repaired.template_options.dockerfile, true);
  assert.equal(repaired.docker_build, true);
  assert.deepEqual(repaired.docker_push, ["dockerhub"]);
}

// 14. Preset removal & full options reset (mirror of src/engine/presetReset.ts)
{
  const deriveRepoName = (projectName) => {
    const normalized = projectName
      .toLowerCase()
      .replaceAll("ä", "ae")
      .replaceAll("ö", "oe")
      .replaceAll("ü", "ue")
      .replaceAll("ß", "ss")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "");
    return normalized || "my-project";
  };
  const clearPreset = (draft, empty) => {
    const hasDockerIntention =
      draft.docker_build ||
      (Array.isArray(draft.docker_push) && draft.docker_push.length > 0);
    const nextTemplateOptions = structuredClone(empty.template_options);
    if (hasDockerIntention) {
      nextTemplateOptions.dockerfile = true;
    }
    return {
      ...draft,
      based_on_preset: null,
      template_options: nextTemplateOptions,
      catalog_packages: [...empty.catalog_packages],
      folders: [...empty.folders],
    };
  };
  const resetAll = (draft, empty) => {
    const next = structuredClone(empty);
    const repoName = draft.project_name.trim()
      ? deriveRepoName(draft.project_name)
      : "";
    return {
      ...next,
      project_name: draft.project_name,
      readme_intro: draft.readme_intro,
      github: { ...next.github, repo_name: repoName },
    };
  };

  const empty = {
    ecosystems: ["python"],
    based_on_preset: null,
    project_name: "",
    readme_intro: "",
    template_options: {
      python_version: "3.12",
      addons: [],
      ci: false,
      dockerfile: false,
      agents_md: false,
      precommit: false,
      frontend_framework: null,
    },
    catalog_packages: [],
    extra_packages: [],
    suggested_extra_packages: [],
    folders: [],
    github: { create: false, repo_name: "", visibility: "private", license: null, description: "", push: true },
    docker_build: false,
    docker_push: [],
    docker_hub_user: "",
    apps_to_open: ["warp", "editor"],
  };
  const preset = mocks.app.get_options.presets.find((p) => p.id === "data-analysis");
  assert.ok(preset, "data-analysis preset must exist");

  const loadedDraft = {
    ...structuredClone(empty),
    based_on_preset: preset.id,
    project_name: "Mein Tool",
    readme_intro: "Keep this intro.",
    template_options: structuredClone(preset.settings.template_options),
    catalog_packages: [...preset.settings.catalog_packages],
    folders: [...preset.settings.folders],
    extra_packages: ["rich>=13"],
    github: { create: true, repo_name: "mein-tool", visibility: "private", license: null, description: "desc", push: true },
    docker_build: true,
    docker_push: ["ghcr"],
    docker_hub_user: "myuser",
    apps_to_open: ["editor"],
  };

  const modifiedDraft = {
    ...loadedDraft,
    catalog_packages: [...loadedDraft.catalog_packages, "duckdb"],
  };

  // Clear preset WITH Docker intention keeps dockerfile = true so tab 3 stays valid
  const clearedWithDocker = clearPreset(modifiedDraft, empty);
  assert.equal(clearedWithDocker.based_on_preset, null);
  assert.equal(clearedWithDocker.project_name, "Mein Tool");
  assert.equal(clearedWithDocker.readme_intro, "Keep this intro.");
  assert.deepEqual(clearedWithDocker.extra_packages, ["rich>=13"]);
  assert.equal(clearedWithDocker.github.create, true);
  assert.equal(clearedWithDocker.docker_build, true);
  assert.deepEqual(clearedWithDocker.docker_push, ["ghcr"]);
  assert.equal(clearedWithDocker.docker_hub_user, "myuser");
  assert.deepEqual(clearedWithDocker.apps_to_open, ["editor"]);
  assert.deepEqual(clearedWithDocker.catalog_packages, []);
  assert.deepEqual(clearedWithDocker.folders, []);
  assert.equal(clearedWithDocker.template_options.dockerfile, true);

  // Clear preset WITHOUT Docker intention resets dockerfile to false
  const clearedNoDocker = clearPreset(
    { ...modifiedDraft, docker_build: false, docker_push: [] },
    empty
  );
  assert.equal(clearedNoDocker.based_on_preset, null);
  assert.equal(clearedNoDocker.template_options.dockerfile, false);

  // Full reset keeps ONLY project_name and readme_intro, and derives github.repo_name from project_name
  const fullReset = resetAll(modifiedDraft, empty);
  assert.equal(fullReset.project_name, "Mein Tool");
  assert.equal(fullReset.readme_intro, "Keep this intro.");
  assert.equal(fullReset.based_on_preset, null);
  assert.deepEqual(fullReset.extra_packages, []);
  assert.equal(fullReset.github.create, false);
  assert.equal(fullReset.github.repo_name, "mein-tool");
  assert.equal(fullReset.docker_build, false);
  assert.deepEqual(fullReset.docker_push, []);
  assert.equal(fullReset.docker_hub_user, "");
  assert.deepEqual(fullReset.apps_to_open, ["warp", "editor"]);

  // Verify modal.removePresetText no longer says "changes" / "Änderungen"
  const removePresetLines = uiStringsSrc
    .split("\n")
    .filter((l) => l.includes('"modal.removePresetText"'))
    .join(" ");
  assert.ok(
    !/changes|Änderungen/i.test(removePresetLines),
    "modal.removePresetText must not mention 'changes' / 'Änderungen'"
  );
}

// 15. Frontend & Desktop ecosystems: draft ecosystems, python-only reset, preset filtering, and 13 steps
{
  const expectedSteps = [
    "validate",
    "create_project",
    "install_packages",
    "install_frontend",
    "verify_project",
    "verify_frontend",
    "verify_desktop",
    "init_git",
    "create_github_repo",
    "push_initial_commit",
    "build_docker_image",
    "push_docker_image",
    "open_apps",
  ];

  // Verify mock_responses generate_events_success steps order (accepts 13 steps, or 12 if mock_responses.json has not added verify_desktop yet)
  const initStepEvent = mocks.app.generate_events_success.lines.find(
    (l) => l.type === "progress" && Array.isArray(l.steps)
  );
  assert.ok(initStepEvent, "generate_events_success must include initial steps");
  const mockStepNames = initStepEvent.steps.map((s) => s.step);
  const expectedWithoutDesktop = expectedSteps.filter(
    (s) => s !== "verify_desktop"
  );
  assert.ok(
    JSON.stringify(mockStepNames) === JSON.stringify(expectedSteps) ||
      JSON.stringify(mockStepNames) === JSON.stringify(expectedWithoutDesktop),
    "generate_events_success steps must match contract order"
  );

  // Verify all step labels exist in uiStrings.ts (EN and DE)
  for (const stepName of expectedSteps) {
    const matches = uiStringsSrc.match(
      new RegExp(`"step\\.${stepName}":`, "g")
    );
    assert.equal(
      matches?.length,
      2,
      `uiStrings.ts must define step.${stepName} in both EN and DE`
    );
  }

  // Verify hard-coded steps arrays in mockBridge.ts all match the 13 contract steps
  const mockBridgeSrc = readFileSync(
    resolve(appRoot, "src/engine/mockBridge.ts"),
    "utf8"
  );
  const stepBlocks = [
    ...mockBridgeSrc.matchAll(/steps:\s*\[([\s\S]*?)\]/g),
  ];
  assert.ok(
    stepBlocks.length >= 3,
    "mockBridge.ts must have at least 3 hard-coded steps arrays"
  );
  for (const [, block] of stepBlocks) {
    const stepNames = [...block.matchAll(/step:\s*"([^"]+)"/g)].map(
      (m) => m[1]
    );
    assert.deepEqual(
      stepNames,
      expectedSteps,
      "Every hard-coded steps array in mockBridge.ts must match the 13 contract steps"
    );
  }

  // Verify get_options has frontend_frameworks and defaults.ecosystems = []
  assert.ok(
    Array.isArray(mocks.app.get_options.frontend_frameworks) &&
      mocks.app.get_options.frontend_frameworks.length >= 1,
    "get_options.frontend_frameworks must be non-empty"
  );
  assert.equal(mocks.app.get_options.frontend_frameworks[0].id, "react");
  assert.deepEqual(
    mocks.app.get_options.defaults.ecosystems,
    [],
    "get_options.defaults.ecosystems must be [] (no preselection)"
  );

  // Verify ecosystems helper rules (mirror of src/engine/ecosystems.ts)
  const ECOSYSTEM_ORDER = ["python", "frontend"];
  const normalizeEco = (raw, legacy) => {
    const set = new Set();
    if (Array.isArray(raw)) {
      for (const x of raw) {
        if (x === "python" || x === "frontend") set.add(x);
      }
      return ECOSYSTEM_ORDER.filter((e) => set.has(e));
    }
    if (legacy === "python" || legacy === "frontend") {
      return [legacy];
    }
    return [];
  };
  const canSendToEngine = (d) => Array.isArray(d.ecosystems) && d.ecosystems.length > 0;
  const clearPy = (d) => ({
    ...d,
    template_options: {
      ...d.template_options,
      python_version: null,
      addons: [],
      precommit: false,
    },
    catalog_packages: [],
    extra_packages: [],
    suggested_extra_packages: [],
  });
  const clearDocker = (d) => ({
    ...d,
    template_options: {
      ...d.template_options,
      dockerfile: false,
    },
    docker_build: false,
    docker_push: [],
    docker_hub_user: "",
  });
  const toggleEco = (d, part) => {
    const cur = normalizeEco(d.ecosystems);
    if (cur.includes(part)) {
      const nextEco = cur.filter((e) => e !== part);
      const next =
        part === "python"
          ? clearPy({ ...d, ecosystems: nextEco })
          : {
              ...d,
              ecosystems: nextEco,
              template_options: {
                ...d.template_options,
                frontend_framework: null,
              },
            };
      return nextEco.length === 0 ? clearDocker(next) : next;
    }
    const nextEco = ECOSYSTEM_ORDER.filter(
      (e) => cur.includes(e) || e === part
    );
    if (part === "python") {
      return {
        ...d,
        ecosystems: nextEco,
        template_options: {
          ...d.template_options,
          python_version: d.template_options.python_version || "3.12",
        },
      };
    }
    return {
      ...d,
      ecosystems: nextEco,
      template_options: {
        ...d.template_options,
        frontend_framework: d.template_options.frontend_framework || "react",
      },
    };
  };

  // Fresh draft starts empty; empty list never falls back to ["python"], only legacy `ecosystem` does
  assert.deepEqual(normalizeEco([]), []);
  assert.deepEqual(normalizeEco(undefined, "python"), ["python"]);
  const freshDraft = {
    ecosystems: normalizeEco(mocks.app.get_options.defaults.ecosystems),
    template_options: {
      python_version: null,
      addons: [],
      ci: false,
      dockerfile: false,
      agents_md: false,
      precommit: false,
      frontend_framework: null,
    },
    catalog_packages: [],
    extra_packages: [],
    suggested_extra_packages: [],
    docker_build: false,
    docker_push: [],
    docker_hub_user: "",
  };
  assert.deepEqual(freshDraft.ecosystems, []);
  assert.equal(
    canSendToEngine(freshDraft),
    false,
    "Engine must not be called while ecosystems is []"
  );

  let testDraft = {
    ecosystems: ["python"],
    template_options: {
      python_version: "3.12",
      addons: ["api"],
      ci: true,
      dockerfile: true,
      agents_md: true,
      precommit: true,
      frontend_framework: null,
    },
    catalog_packages: ["fastapi", "uvicorn", "httpx", "pandas"],
    extra_packages: ["rich>=13"],
    suggested_extra_packages: ["click"],
    docker_build: true,
    docker_push: ["ghcr", "dockerhub"],
    docker_hub_user: "mockhub",
  };

  // Turning off the last remaining part is allowed and yields ecosystems: []
  const switchedAllOff = toggleEco(testDraft, "python");
  assert.deepEqual(switchedAllOff.ecosystems, []);
  assert.equal(switchedAllOff.template_options.python_version, null);
  assert.equal(canSendToEngine(switchedAllOff), false);

  // Turning frontend on sets frontend_framework to "react"
  testDraft = toggleEco(testDraft, "frontend");
  assert.deepEqual(testDraft.ecosystems, ["python", "frontend"]);
  assert.equal(testDraft.template_options.frontend_framework, "react");
  assert.equal(canSendToEngine(testDraft), true);

  // Turning python off clears python-only fields (python_version must be null, never "")
  // while KEEPING Docker fields (dockerfile, docker_build, docker_push, docker_hub_user) for frontend!
  const frontendOnly = toggleEco(testDraft, "python");
  assert.deepEqual(frontendOnly.ecosystems, ["frontend"]);
  assert.equal(frontendOnly.template_options.python_version, null);
  assert.notEqual(frontendOnly.template_options.python_version, "");
  assert.deepEqual(frontendOnly.template_options.addons, []);
  assert.equal(frontendOnly.template_options.precommit, false);
  assert.equal(frontendOnly.template_options.dockerfile, true);
  assert.equal(frontendOnly.template_options.ci, true);
  assert.equal(frontendOnly.template_options.agents_md, true);
  assert.equal(frontendOnly.template_options.frontend_framework, "react");
  assert.deepEqual(frontendOnly.catalog_packages, []);
  assert.deepEqual(frontendOnly.extra_packages, []);
  assert.deepEqual(frontendOnly.suggested_extra_packages, []);
  assert.equal(frontendOnly.docker_build, true);
  assert.deepEqual(frontendOnly.docker_push, ["ghcr", "dockerhub"]);
  assert.equal(frontendOnly.docker_hub_user, "mockhub");

  // Turning off the last remaining frontend part yields [] and clears frontend_framework AND Docker fields
  const emptyAgain = toggleEco(frontendOnly, "frontend");
  assert.deepEqual(emptyAgain.ecosystems, []);
  assert.equal(emptyAgain.template_options.frontend_framework, null);
  assert.equal(emptyAgain.template_options.dockerfile, false);
  assert.equal(emptyAgain.docker_build, false);
  assert.deepEqual(emptyAgain.docker_push, []);
  assert.equal(emptyAgain.docker_hub_user, "");
  assert.equal(canSendToEngine(emptyAgain), false);

  // Turning python back on restores default python_version, then turning frontend off clears frontend_framework
  const bothAgain = toggleEco(frontendOnly, "python");
  assert.equal(bothAgain.template_options.python_version, "3.12");
  const pythonOnlyAgain = toggleEco(bothAgain, "frontend");
  assert.deepEqual(pythonOnlyAgain.ecosystems, ["python"]);
  assert.equal(pythonOnlyAgain.template_options.frontend_framework, null);

  // Preset filtering by ecosystems: empty selection shows ALL presets; loading one sets ecosystems
  const samplePresets = [
    { id: "data-analysis", settings: { ecosystems: ["python"] } },
    { id: "react-starter", settings: { ecosystems: ["frontend"] } },
    { id: "fullstack", settings: { ecosystems: ["python", "frontend"] } },
    { id: "legacy-preset", settings: {} },
  ];
  const getPresetEco = (p) => {
    const n = normalizeEco(p.settings.ecosystems);
    return n.length > 0 ? n : ["python"];
  };
  const filterPresets = (list, draftEco) => {
    if (draftEco.length === 0) return list;
    return list.filter((p) =>
      getPresetEco(p).every((e) => draftEco.includes(e))
    );
  };
  assert.deepEqual(
    filterPresets(samplePresets, []).map((p) => p.id),
    ["data-analysis", "react-starter", "fullstack", "legacy-preset"],
    "Empty selection must show all presets"
  );
  assert.deepEqual(
    filterPresets(samplePresets, ["python"]).map((p) => p.id),
    ["data-analysis", "legacy-preset"]
  );
  assert.deepEqual(
    filterPresets(samplePresets, ["frontend"]).map((p) => p.id),
    ["react-starter"]
  );
  assert.deepEqual(
    filterPresets(samplePresets, ["python", "frontend"]).map((p) => p.id),
    ["data-analysis", "react-starter", "fullstack", "legacy-preset"]
  );
  // Applying a preset onto an empty draft adopts the preset's ecosystems
  const appliedFromEmpty = {
    ...freshDraft,
    ecosystems: getPresetEco(samplePresets[1]),
  };
  assert.deepEqual(appliedFromEmpty.ecosystems, ["frontend"]);

  // Three frameworks mock (react, vue, svelte): select appears inside Frontend card only when ticked
  const threeFrameworks = [
    { id: "react", label: { en: "React + TypeScript", de: "React + TypeScript" }, node_min: "22.12.0" },
    { id: "vue", label: { en: "Vue + TypeScript", de: "Vue + TypeScript" }, node_min: "22.12.0" },
    { id: "svelte", label: { en: "Svelte + TypeScript", de: "Svelte + TypeScript" }, node_min: "22.12.0" },
  ];
  const shouldShowFrameworkSelect = (draftEco, frameworks) =>
    draftEco.includes("frontend") && frameworks.length > 1;
  assert.equal(shouldShowFrameworkSelect([], threeFrameworks), false);
  assert.equal(shouldShowFrameworkSelect(["python"], threeFrameworks), false);
  assert.equal(shouldShowFrameworkSelect(["frontend"], threeFrameworks), true);
  assert.deepEqual(
    mocks.app.get_options.frontend_frameworks.map((f) => f.id),
    ["react", "vue", "svelte"]
  );
  assert.equal(
    shouldShowFrameworkSelect(["frontend"], mocks.app.get_options.frontend_frameworks),
    true,
    "Two frameworks show a select in the Frontend card"
  );
  assert.equal(
    shouldShowFrameworkSelect(["frontend"], mocks.app.get_options.frontend_frameworks.slice(0, 1)),
    false,
    "Single framework must not show a select"
  );
  const vueDraft = {
    ...frontendOnly,
    template_options: {
      ...frontendOnly.template_options,
      frontend_framework: "vue",
    },
  };
  assert.equal(vueDraft.template_options.frontend_framework, "vue");
  const svelteDraft = {
    ...frontendOnly,
    template_options: {
      ...frontendOnly.template_options,
      frontend_framework: "svelte",
    },
  };
  assert.equal(svelteDraft.template_options.frontend_framework, "svelte");

  // Verify always_included items carry `parts` and filter cleanly by ecosystems
  const alwaysItems = mocks.app.get_options.always_included;
  assert.ok(Array.isArray(alwaysItems) && alwaysItems.length > 0);
  for (const item of alwaysItems) {
    assert.ok(
      Array.isArray(item.parts) && item.parts.length > 0,
      `always_included item '${item.id}' must define non-empty parts`
    );
  }
  const filterAlways = (items, eco) =>
    items.filter((it) => it.parts.some((p) => eco.includes(p)));
  const pyOnlyAlways = filterAlways(alwaysItems, ["python"]);
  const nodeOnlyAlways = filterAlways(alwaysItems, ["node"]);
  const rustOnlyAlways = filterAlways(alwaysItems, ["rust"]);
  const goOnlyAlways = filterAlways(alwaysItems, ["go"]);
  const feOnlyAlways = filterAlways(alwaysItems, ["frontend"]);
  const bothAlways = filterAlways(alwaysItems, ["python", "frontend"]);
  const otherBackendOnlyItems = alwaysItems.filter((it) =>
    it.parts.every((p) => p !== "python" && p !== "frontend")
  );
  assert.ok(
    pyOnlyAlways.some((i) => i.id === "uv") &&
      !pyOnlyAlways.some((i) => i.parts.length === 1 && i.parts[0] === "frontend") &&
      !pyOnlyAlways.some((i) => i.parts.length === 1 && i.parts[0] === "node") &&
      !pyOnlyAlways.some((i) => i.parts.length === 1 && i.parts[0] === "rust") &&
      !pyOnlyAlways.some((i) => i.parts.length === 1 && i.parts[0] === "go"),
    "python-only always_included must include python items and exclude frontend/node/rust/go-only items"
  );
  assert.ok(
    nodeOnlyAlways.length > 0 &&
      !nodeOnlyAlways.some((i) => i.parts.length === 1 && i.parts[0] === "python") &&
      !nodeOnlyAlways.some((i) => i.parts.length === 1 && i.parts[0] === "rust") &&
      !nodeOnlyAlways.some((i) => i.parts.length === 1 && i.parts[0] === "go") &&
      !nodeOnlyAlways.some((i) => i.parts.length === 1 && i.parts[0] === "frontend"),
    "node-only always_included must be non-empty and exclude python/rust/go/frontend-only items"
  );
  assert.ok(
    rustOnlyAlways.length > 0 &&
      !rustOnlyAlways.some((i) => i.parts.length === 1 && i.parts[0] === "python") &&
      !rustOnlyAlways.some((i) => i.parts.length === 1 && i.parts[0] === "node") &&
      !rustOnlyAlways.some((i) => i.parts.length === 1 && i.parts[0] === "go") &&
      !rustOnlyAlways.some((i) => i.parts.length === 1 && i.parts[0] === "frontend"),
    "rust-only always_included must be non-empty and exclude python/node/go/frontend-only items"
  );
  assert.ok(
    goOnlyAlways.length > 0 &&
      !goOnlyAlways.some((i) => i.parts.length === 1 && i.parts[0] === "python") &&
      !goOnlyAlways.some((i) => i.parts.length === 1 && i.parts[0] === "node") &&
      !goOnlyAlways.some((i) => i.parts.length === 1 && i.parts[0] === "rust") &&
      !goOnlyAlways.some((i) => i.parts.length === 1 && i.parts[0] === "frontend"),
    "go-only always_included must be non-empty and exclude python/node/rust/frontend-only items"
  );
  assert.ok(
    feOnlyAlways.length > 0 &&
      !feOnlyAlways.some((i) => i.parts.length === 1 && i.parts[0] === "python") &&
      !feOnlyAlways.some((i) => i.parts.length === 1 && i.parts[0] === "node") &&
      !feOnlyAlways.some((i) => i.parts.length === 1 && i.parts[0] === "rust") &&
      !feOnlyAlways.some((i) => i.parts.length === 1 && i.parts[0] === "go"),
    "frontend-only always_included must include frontend/shared items and exclude backend-only items"
  );
  assert.equal(
    bothAlways.length,
    alwaysItems.length - otherBackendOnlyItems.length,
    "python+frontend always_included must include everything except other-backend-only items (node/rust)"
  );

  assert.ok(
    uiStringsSrc.includes('"tab.blocks": "2. Options & Packages"') &&
      uiStringsSrc.includes('"tab.blocks": "2. Optionen & Pakete"'),
    "uiStrings.ts must define EN/DE tab.blocks as Options & Packages / Optionen & Pakete"
  );

  // Verify tab.publish uses Open/Öffnen, tab.publishNoDocker is removed, and tab.optionsNoPackages exists
  assert.ok(
    uiStringsSrc.includes('"tab.publish": "3. GitHub, Docker & Open"') &&
      uiStringsSrc.includes('"tab.publish": "3. GitHub, Docker & Öffnen"'),
    "uiStrings.ts must define EN/DE tab.publish with Open / Öffnen"
  );
  assert.equal(
    uiStringsSrc.includes('"tab.publishNoDocker"'),
    false,
    "unused tab.publishNoDocker must be removed from uiStrings.ts"
  );
  assert.ok(
    uiStringsSrc.includes('"tab.optionsNoPackages": "2. Options"'),
    "uiStrings.ts must define EN tab.optionsNoPackages"
  );
  assert.ok(
    uiStringsSrc.includes('"tab.optionsNoPackages": "2. Optionen"'),
    "uiStrings.ts must define DE tab.optionsNoPackages"
  );

  // Verify part card strings and updated addonsHint exist in both EN and DE (sec1.partLastRequired removed)
  assert.ok(
    !uiStringsSrc.includes('"sec1.partLastRequired"'),
    "sec1.partLastRequired must be removed"
  );
  for (const key of [
    "sec1.projectParts",
    "sec1.partPython",
    "sec1.partPythonDesc",
    "sec1.partFrontend",
    "sec1.partFrontendDesc",
    "sec1.bothPartsNote",
    "sec1.choosePartPrompt",
    "sec1.addonsHint",
    "run.quietHint",
    "run.quietHint.install_packages",
    "run.quietHint.install_frontend",
    "run.quietHint.verify",
    "run.quietHint.docker",
  ]) {
    const matches = uiStringsSrc.match(new RegExp(`"${key.replaceAll(".", "\\.")}":`, "g"));
    assert.equal(matches?.length, 2, `uiStrings.ts must define ${key} in both EN and DE`);
  }

  // Verify step-specific quiet hint mapping (Docker text ONLY for Docker steps)
  const getQuietHintKey = (stepName) => {
    switch (stepName) {
      case "install_packages":
        return "run.quietHint.install_packages";
      case "install_frontend":
        return "run.quietHint.install_frontend";
      case "verify_project":
      case "verify_frontend":
        return "run.quietHint.verify";
      case "build_docker_image":
      case "push_docker_image":
        return "run.quietHint.docker";
      default:
        return "run.quietHint";
    }
  };
  assert.equal(getQuietHintKey("install_packages"), "run.quietHint.install_packages");
  assert.equal(getQuietHintKey("install_frontend"), "run.quietHint.install_frontend");
  assert.equal(getQuietHintKey("verify_project"), "run.quietHint.verify");
  assert.equal(getQuietHintKey("verify_frontend"), "run.quietHint.verify");
  assert.equal(getQuietHintKey("build_docker_image"), "run.quietHint.docker");
  assert.equal(getQuietHintKey("push_docker_image"), "run.quietHint.docker");
  for (const otherStep of ["validate", "create_project", "init_git", "create_github_repo", "push_initial_commit", "open_apps", null]) {
    assert.equal(getQuietHintKey(otherStep), "run.quietHint");
  }
  const nonDockerQuietLines = uiStringsSrc
    .split("\n")
    .filter(
      (l) =>
        (l.includes('"run.quietHint":') ||
          l.includes('"run.quietHint.install_packages":') ||
          l.includes('"run.quietHint.install_frontend":') ||
          l.includes('"run.quietHint.verify":'))
    )
    .join(" ");
  assert.ok(
    !/docker/i.test(nonDockerQuietLines),
    "Non-Docker quiet hints must never mention Docker"
  );

  // Verify Draft type and mockBridge do not send legacy `ecosystem:` field
  const contractTsSrc = readFileSync(
    resolve(appRoot, "src/types/contract.ts"),
    "utf8"
  );
  assert.ok(
    contractTsSrc.includes("ecosystems: Ecosystem[];"),
    "Draft interface must use ecosystems: Ecosystem[]"
  );
  assert.ok(
    !mockBridgeSrc.includes('ecosystem: "python"'),
    "mockBridge.ts must not construct drafts with legacy ecosystem field"
  );
}

// 16. Frontend add-ons (react_router, tailwind), dynamic node_min, mock flows, and New project button on completed run
{
  const feAddons = mocks.app.get_options.frontend_addons;
  assert.ok(Array.isArray(feAddons) && feAddons.length >= 2);
  assert.deepEqual(mocks.app.get_options.defaults.frontend_addons, []);
  const rr = feAddons.find((a) => a.id === "react_router");
  const tw = feAddons.find((a) => a.id === "tailwind");
  assert.ok(rr && rr.node_min === "22.22.0" && rr.frameworks.includes("react"));
  assert.ok(tw && tw.node_min === null && tw.frameworks.includes("react"));

  // Framework change drops add-ons that do not support the new framework
  const changeFw = (currentIds, nextFw, catalog) => {
    const allowed = new Set(
      catalog.filter((a) => a.frameworks.includes(nextFw)).map((a) => a.id)
    );
    return currentIds.filter((id) => allowed.has(id));
  };
  assert.deepEqual(changeFw(["react_router", "tailwind"], "react", feAddons), [
    "react_router",
    "tailwind",
  ]);
  assert.deepEqual(changeFw(["react_router", "tailwind"], "vue", feAddons), [
    "tailwind",
  ]);
  assert.deepEqual(changeFw(["vue_router", "tailwind"], "react", feAddons), [
    "tailwind",
  ]);
  assert.deepEqual(changeFw(["vue_router", "tailwind"], "svelte", feAddons), [
    "tailwind",
  ]);
  assert.deepEqual(
    feAddons.filter((a) => a.frameworks.includes("svelte")).map((a) => a.id),
    ["tailwind", "tanstack_query", "playwright"],
    "Svelte must show Tailwind CSS, TanStack Query and Playwright, no router"
  );

  // Mock flow 1: frontend only + both add-ons (check_draft_frontend_addons)
  const feAddonsReview = mocks.app.check_draft_frontend_addons;
  assert.equal(feAddonsReview.can_generate, true);
  const feAddonsItem = feAddonsReview.items.find(
    (i) => i.id === "frontend_addons"
  );
  assert.ok(feAddonsItem);
  assert.deepEqual(feAddonsItem.params.addons, ["react_router", "tailwind"]);
  assert.equal(
    feAddonsReview.items.some((i) => i.id === "packages" || i.id === "addons"),
    false
  );
  const resolvedEn = feAddonsItem.params.addons
    .map((id) => feAddons.find((a) => a.id === id)?.label.en ?? id)
    .join(", ");
  const resolvedDe = feAddonsItem.params.addons
    .map((id) => feAddons.find((a) => a.id === id)?.label.de ?? id)
    .join(", ");
  assert.equal(
    messages.en["frontend_addons.list"].replace("{addons}", resolvedEn),
    "On top of the plain framework: React Router, Tailwind CSS"
  );
  assert.equal(
    messages.de["frontend_addons.list"].replace("{addons}", resolvedDe),
    "Zusätzlich zum reinen Rahmenwerk: React Router, Tailwind CSS"
  );

  // Mock flow 2: frontend only + React Router with Node too old (22.22.2 required)
  const feAddonsTooOld = mocks.app.check_draft_frontend_addons_node_too_old;
  assert.equal(feAddonsTooOld.can_generate, false);
  assert.equal(feAddonsTooOld.blocking_item, "frontend");
  const feCheckItem = feAddonsTooOld.items.find((i) => i.id === "frontend");
  assert.equal(feCheckItem?.params?.required, "22.22.2");
  const feTooOldAddonsItem = feAddonsTooOld.items.find(
    (i) => i.id === "frontend_addons"
  );
  assert.deepEqual(feTooOldAddonsItem?.params?.addons, ["react_router"]);

  // Mock flow 3: both parts + Tailwind only (verify frontend_addons does not mix into Python addons)
  const bothTailwindDraft = {
    ecosystems: ["python", "frontend"],
    template_options: {
      python_version: "3.12",
      addons: [],
      frontend_framework: "react",
      frontend_addons: ["tailwind"],
    },
  };
  assert.deepEqual(bothTailwindDraft.template_options.addons, []);
  assert.deepEqual(bothTailwindDraft.template_options.frontend_addons, [
    "tailwind",
  ]);

  // Dynamic {framework} and {node_min} in sec1.partFrontendDesc (no hard-coded React or 22.x in uiStrings.ts)
  const feDescLines = uiStringsSrc
    .split("\n")
    .filter((l) => l.includes('"sec1.partFrontendDesc"'));
  assert.equal(feDescLines.length, 2);
  for (const line of feDescLines) {
    assert.ok(
      line.includes("{framework}") &&
        line.includes("{node_min}") &&
        !line.includes("React") &&
        !line.includes("22."),
      "sec1.partFrontendDesc must use {framework} and {node_min} placeholders, not hard-coded React or 22.x"
    );
  }
  assert.ok(
    uiStringsSrc.includes('"header.runOutcome.install_frontend_failed"'),
    "uiStrings.ts must define header.runOutcome.install_frontend_failed"
  );

  // ReviewPanel and ConsoleDrawer expose New project button on completed runs
  const reviewPanelSrc = readFileSync(
    resolve(appRoot, "src/components/ReviewPanel.tsx"),
    "utf8"
  );
  const consoleDrawerSrc = readFileSync(
    resolve(appRoot, "src/components/ConsoleDrawer.tsx"),
    "utf8"
  );
  assert.ok(
    reviewPanelSrc.includes('getUiText("run.newProjectBtn", lang)'),
    "ReviewPanel must render New project button when run is completed"
  );
  // Finish screen (0.15.0): the actions of a finished run live in the review footer
  // only, in the order view project, save as setup, then new project. The console
  // keeps output and the actions for a failed run.
  for (const key of [
    "run.viewProjectBtn",
    "run.saveRecipeBtn",
    "run.saveRecipeHint",
    "run.editAsNewProject",
  ]) {
    assert.ok(
      reviewPanelSrc.includes(`getUiText("${key}", lang)`),
      `ReviewPanel finish footer must use ${key}`
    );
  }
  assert.ok(
    reviewPanelSrc.indexOf("run.viewProjectBtn") <
      reviewPanelSrc.indexOf("run.saveRecipeBtn") &&
      reviewPanelSrc.indexOf("run.saveRecipeBtn") <
        reviewPanelSrc.indexOf("run.newProjectBtn"),
    "finish footer order: view project, save as setup, new project"
  );
  assert.ok(
    !consoleDrawerSrc.includes("run.saveRecipeBtn") &&
      !consoleDrawerSrc.includes("run.editAsNewProject") &&
      !consoleDrawerSrc.includes("console-bar-btn-primary"),
    "ConsoleDrawer must not offer finish-screen actions for a successful run"
  );
  {
    const listed = [
      { path: "/Users/someone/Developer/rib-tests/docker-test" },
      { path: "/Users/someone/Developer/other" },
    ];
    assert.equal(
      findProjectByResultPath(listed, "~/Developer/rib-tests/docker-test"),
      listed[0],
      "~ path of the run result must find the card"
    );
    assert.equal(
      findProjectByResultPath(listed, "/Users/someone/Developer/other"),
      listed[1]
    );
    assert.equal(findProjectByResultPath(listed, "~/Developer/none"), null);
    assert.equal(
      findProjectByResultPath(listed, "~/Developer/rib-tests/docker"),
      null,
      "a path that only shares a prefix must not match"
    );
  }

  // Verify shared REOPENABLE_STEPS in reopenSteps.ts and imported by ConsoleDrawer, mockBridge, and App
  const extractSetSteps = (src, varName) => {
    const m = src.match(
      new RegExp(
        `export\\s+const\\s+${varName}[^=]*=\\s*new\\s+Set\\(\\[([\\s\\S]*?)\\]\\)`
      )
    );
    assert.ok(m, `Could not find ${varName}`);
    return [...m[1].matchAll(/"([^"]+)"/g)].map((x) => x[1]);
  };
  const reopenStepsSrc = readFileSync(
    resolve(appRoot, "src/engine/reopenSteps.ts"),
    "utf8"
  );
  const mockBridgeSrcForReopen = readFileSync(
    resolve(appRoot, "src/engine/mockBridge.ts"),
    "utf8"
  );
  const sharedReopenable = extractSetSteps(reopenStepsSrc, "REOPENABLE_STEPS");
  const folderCreatedSteps = extractSetSteps(
    reopenStepsSrc,
    "FOLDER_CREATED_REOPENABLE_STEPS"
  );
  assert.ok(sharedReopenable.includes("install_frontend"));
  assert.ok(sharedReopenable.includes("verify_frontend"));
  assert.ok(!sharedReopenable.includes("create_github_repo"));
  assert.ok(!sharedReopenable.includes("push_initial_commit"));
  assert.ok(folderCreatedSteps.includes("install_frontend"));
  assert.ok(folderCreatedSteps.includes("verify_frontend"));
  assert.ok(
    consoleDrawerSrc.includes('from "../engine/reopenSteps"'),
    "ConsoleDrawer.tsx must import REOPENABLE_STEPS from reopenSteps.ts"
  );
  assert.ok(
    mockBridgeSrcForReopen.includes('from "./reopenSteps"'),
    "mockBridge.ts must import REOPENABLE_STEPS from reopenSteps.ts"
  );
  assert.ok(
    mockBridgeSrcForReopen.includes('mode === "install_frontend_failed"'),
    "mockBridge.ts must support install_frontend_failed mock run mode"
  );

  // Verify shared AddonChipList component used for both Python and Frontend cards, with info popover and no inline adds list
  const appSrc = readFileSync(resolve(appRoot, "src/App.tsx"), "utf8");
  assert.ok(
    appSrc.includes("namespace={activeBackend}") &&
      appSrc.includes('namespace="frontend"'),
    "App.tsx must render AddonChipList for both Backend and Frontend cards"
  );
  assert.ok(
    !appSrc.includes("addons-adds-list"),
    "App.tsx must not render always-visible addons-adds-list under chips"
  );
  assert.ok(
    uiStringsSrc.includes('"sec1.addonMoreAbout": "More about {label}"') &&
      uiStringsSrc.includes('"sec1.addonMoreAbout": "Mehr zu {label}"'),
    "uiStrings.ts must define sec1.addonMoreAbout in EN and DE"
  );

  // Verify renamed finished-run buttons and matching completedNotice banner (EN and DE)
  assert.ok(
    uiStringsSrc.includes('"run.newProjectBtn": "New project, empty"') &&
      uiStringsSrc.includes('"run.newProjectBtn": "Neues Projekt, leer"'),
    "run.newProjectBtn must use the renamed EN/DE texts"
  );
  assert.ok(
    uiStringsSrc.includes(
      '"run.editAsNewProject": "New project with these settings"'
    ) &&
      uiStringsSrc.includes(
        '"run.editAsNewProject": "Neues Projekt mit diesen Einstellungen"'
      ),
    "run.editAsNewProject must use the renamed EN/DE texts"
  );
  assert.ok(
    uiStringsSrc.includes(
      "'New project with these settings' keeps these settings for the next project, 'New project, empty' starts empty."
    ) &&
      uiStringsSrc.includes(
        "'Neues Projekt mit diesen Einstellungen' behält diese Einstellungen für das nächste Projekt, 'Neues Projekt, leer' beginnt leer."
      ),
    "header.completedNotice must match the renamed button labels in EN and DE"
  );

  // Verify Docker-for-frontend: ConsoleDrawer renders local_images & twoImagesHint, and disablePythonText keeps Docker
  assert.ok(
    consoleDrawerSrc.includes("result.local_images") &&
      consoleDrawerSrc.includes('"run.localImages"') &&
      consoleDrawerSrc.includes('"run.twoImagesHint"'),
    "ConsoleDrawer.tsx must render all local_images and the two-image hint"
  );
  for (const key of ["run.localImages", "run.twoImagesHint"]) {
    const matches = uiStringsSrc.match(
      new RegExp(`"${key.replaceAll(".", "\\.")}":`, "g")
    );
    assert.equal(matches?.length, 2, `uiStrings.ts must define ${key} in EN and DE`);
  }
  const disablePyLines = uiStringsSrc
    .split("\n")
    .filter((l) => l.includes('"modal.disablePythonText"'))
    .join(" ");
  assert.ok(
    disablePyLines.includes("Frontend, GitHub, Docker"),
    "modal.disablePythonText must state that Docker stays when Python is switched off"
  );
  const presetResetSrc = readFileSync(
    resolve(appRoot, "src/engine/presetReset.ts"),
    "utf8"
  );
  assert.ok(
    !presetResetSrc.includes("pyOn &&\n    (draft.docker_build"),
    "presetReset.ts must not restrict Docker intention to Python-only"
  );

  // Verify Playwright CI hint string (EN/DE) and pure helper logic
  assert.ok(
    uiStringsSrc.includes(
      '"sec2.optCiHintNoE2e": "Playwright end-to-end tests are not run by the CI."'
    ) &&
      uiStringsSrc.includes(
        '"sec2.optCiHintNoE2e": "Die Playwright-E2E-Tests führt die CI nicht aus."'
      ),
    "uiStrings.ts must define sec2.optCiHintNoE2e in EN and DE"
  );
  const hasPlaywright = (d) =>
    Array.isArray(d.ecosystems) &&
    d.ecosystems.includes("frontend") &&
    Array.isArray(d.template_options?.frontend_addons) &&
    d.template_options.frontend_addons.includes("playwright");
  assert.equal(
    hasPlaywright({
      ecosystems: ["frontend"],
      template_options: { frontend_addons: ["playwright"] },
    }),
    true
  );
  assert.equal(
    hasPlaywright({
      ecosystems: ["python", "frontend"],
      template_options: { frontend_addons: ["tailwind", "playwright"] },
    }),
    true
  );
  assert.equal(
    hasPlaywright({
      ecosystems: ["python"],
      template_options: { frontend_addons: ["playwright"] },
    }),
    false
  );
  assert.equal(
    hasPlaywright({
      ecosystems: ["frontend"],
      template_options: { frontend_addons: ["tailwind"] },
    }),
    false
  );
  assert.equal(
    hasPlaywright({
      ecosystems: [],
      template_options: { frontend_addons: [] },
    }),
    false
  );
}

// 19. My Projects (contract 5.6): mocks, error codes, GitHub URL validation, UI strings
{
  for (const code of [
    "project_not_found",
    "not_a_rib_project",
    "project_already_listed",
  ]) {
    assert.ok(
      messages.en[`error.${code}`] && messages.de[`error.${code}`],
      `messages.json must define EN and DE for error.${code}`
    );
    assert.ok(
      mocks.app.error_examples.some((e) => e.code === code),
      `mock_responses.json app.error_examples must include ${code}`
    );
  }

  assert.ok(Array.isArray(mocks.app.list_projects?.projects));
  assert.ok(mocks.app.list_projects.projects.length >= 3);
  assert.deepEqual(mocks.app.list_projects_empty?.projects, []);

  // Hidden projects come in the same list with hidden: true
  const hiddenCount = mocks.app.list_projects.projects.filter(
    (p) => p.hidden
  ).length;
  const visibleCount = mocks.app.list_projects.projects.filter(
    (p) => !p.hidden
  ).length;
  assert.ok(hiddenCount >= 1 && visibleCount >= 1);

  // Unreadable manifest entry exists with empty tech lists
  const unreadable = mocks.app.list_projects.projects.find(
    (p) => p.manifest_state === "unreadable"
  );
  assert.ok(unreadable);
  assert.deepEqual(unreadable.ecosystems, []);
  assert.equal(unreadable.rib_version, null);

  // Git status variants
  assert.equal(mocks.app.get_project_status.git.is_repo, true);
  assert.equal(mocks.app.get_project_status.git.dirty, false);
  assert.equal(mocks.app.get_project_status_dirty.git.dirty, true);
  assert.equal(mocks.app.get_project_status_no_repo.git.is_repo, false);
  assert.equal(mocks.app.get_project_status_no_repo.git.branch, null);
  assert.equal(mocks.app.get_project_status_detached.git.branch, null);

  // Open project partial failures
  assert.deepEqual(mocks.app.open_project.failed, []);
  assert.ok(mocks.app.open_project_partial.failed.length >= 1);

  // project_as_draft returns equipment without project_name / readme_intro / github
  assert.equal(
    "project_name" in mocks.app.project_as_draft.draft,
    false,
    "project_as_draft.draft must not include project_name"
  );
  assert.equal(
    "readme_intro" in mocks.app.project_as_draft.draft,
    false,
    "project_as_draft.draft must not include readme_intro"
  );
  assert.equal(
    "github" in mocks.app.project_as_draft.draft,
    false,
    "project_as_draft.draft must not include github"
  );
  assert.ok(mocks.app.project_as_draft_dropped.dropped.length >= 1);

  // Strict GitHub URL check (real isSafeGithubUrl from src/engine/projectsLogic.ts)
  assert.equal(isSafeGithubUrl("https://github.com/andypol/shop"), true);
  assert.equal(isSafeGithubUrl("https://github.com/andypol/rib"), true);
  assert.equal(isSafeGithubUrl("http://github.com/andypol/shop"), false);
  assert.equal(isSafeGithubUrl("https://github.com/./x"), false);
  assert.equal(isSafeGithubUrl("https://github.com/x/.."), false);
  assert.equal(isSafeGithubUrl("https://github.com/../x"), false);
  assert.equal(isSafeGithubUrl("https://github.com/x/."), false);
  assert.equal(isSafeGithubUrl("https://github.com/andypol/shop/issues"), false);
  assert.equal(
    isSafeGithubUrl("https://user:token@github.com/andypol/shop"),
    false
  );
  assert.equal(isSafeGithubUrl("https://evil-github.com/andypol/shop"), false);
  assert.equal(isSafeGithubUrl("https://github.com/andypol/shop?tab=1"), false);
  assert.equal(isSafeGithubUrl(null), false);
  assert.equal(isSafeGithubUrl(undefined), false);

  // UI strings EN/DE parity for view switcher & My projects
  for (const key of [
    "view.navLabel",
    "view.newProject",
    "view.myProjects",
    "link.openFailed",
    "projects.title",
    "projects.subtitle",
    "projects.refresh",
    "projects.loading",
    "projects.empty",
    "projects.allHidden",
    "projects.addBtn",
    "projects.addAppOnly",
    "projects.hiddenToggle",
    "projects.hiddenHide",
    "projects.btnStart",
    "projects.btnStartTooltip",
    "projects.btnRestart",
    "projects.btnHide",
    "projects.btnShowAgain",
    "projects.ribVersionTooltip",
    "projects.manifestUnreadable",
    "projects.manifestNewerSchema",
    "projects.gitLoading",
    "projects.gitDetached",
    "projects.gitClean",
    "projects.gitDirty",
    "projects.gitPending",
    "projects.gitRetry",
    "projects.githubLink",
    "projects.openedNotice",
    "projects.alreadyListedNamed",
    "projects.dismissError",
    "projects.openFailed.not_installed",
    "projects.openFailed.not_supported",
    "projects.openFailed.start_failed",
    "projects.droppedNotice",
    "projects.restartedNotice",
    "modal.restartLikeProjectTitle",
    "modal.restartLikeProjectText",
    "modal.restartLikeProjectConfirm",
  ]) {
    const matches = uiStringsSrc.match(
      new RegExp(`"${key.replaceAll(".", "\\.")}":`, "g")
    );
    assert.equal(
      matches?.length,
      2,
      `uiStrings.ts must define ${key} in both EN and DE`
    );
  }

  // Verify loadProjects error path cannot loop automatically (real shouldAutoLoadProjects)
  let loadState = "idle";
  let listCalls = 0;
  const runEffect = (view, failOnce) => {
    if (!shouldAutoLoadProjects(view, loadState)) return;
    listCalls += 1;
    loadState = "loading";
    loadState = failOnce ? "error" : "loaded";
  };
  runEffect("projects", true);
  assert.equal(listCalls, 1);
  assert.equal(loadState, "error");
  // Re-running effect while still on "projects" with "error" must NOT trigger another call
  runEffect("projects", true);
  runEffect("projects", true);
  assert.equal(listCalls, 1, "Failed list_projects must not auto-retry");
  // Switching away resets "error" -> "idle", so returning retries once
  if (loadState === "error") loadState = "idle";
  assert.equal(shouldAutoLoadProjects("new", "idle"), false);
  runEffect("projects", false);
  assert.equal(listCalls, 2);
  assert.equal(loadState, "loaded");

  // Verify real formatDroppedValue / formatDroppedItem handles string, boolean, number, array, object, null
  const droppedFromMock = mocks.app.project_as_draft_dropped.dropped;
  assert.ok(
    droppedFromMock.some(
      (d) =>
        d.field === "template_options.shiny_new_option" && d.value === true
    ),
    "mock project_as_draft_dropped must contain boolean value example"
  );
  assert.equal(
    formatDroppedItem({ field: "template_options.shiny_new_option", value: true }),
    "template_options.shiny_new_option: true"
  );
  assert.equal(
    formatDroppedItem({ field: "template_options.addons", value: ["a", "b"] }),
    "template_options.addons: a, b"
  );
  assert.equal(
    formatDroppedItem({ field: "x", value: { k: 1 } }),
    'x: {"k":1}'
  );
  assert.equal(formatDroppedValue(null), "");
  assert.equal(formatDroppedItem({ field: "only_field", value: null }), "only_field");

  // Verify real partitionProjects (normal mixed list + edge cases: empty, all hidden)
  const mockProjectsList = mocks.app.list_projects.projects;
  const partitioned = partitionProjects(mockProjectsList);
  assert.equal(
    partitioned.visible.length + partitioned.hidden.length,
    mockProjectsList.length
  );
  assert.ok(partitioned.visible.every((p) => !p.hidden));
  assert.ok(partitioned.hidden.every((p) => p.hidden));
  assert.deepEqual(partitionProjects([]), { visible: [], hidden: [] });
  const allHiddenPart = partitionProjects(
    mockProjectsList.map((p) => ({ ...p, hidden: true }))
  );
  assert.equal(allHiddenPart.visible.length, 0);
  assert.equal(allHiddenPart.hidden.length, mockProjectsList.length);

  // Verify real upsertProjectInList (normal insert in sorted order + edge cases: update existing path, tie-break by path)
  const makeEntry = (name, path, hidden = false) => ({
    path,
    display_path: path,
    name,
    ecosystems: ["python"],
    frontend_framework: null,
    addons: [],
    frontend_addons: [],
    rib_version: "0.10.0",
    manifest_state: "ok",
    source: "scan",
    hidden,
  });
  const baseList = [
    makeEntry("Beta", "/p/beta"),
    makeEntry("alpha", "/p/alpha"),
  ];
  const inserted = upsertProjectInList(baseList, makeEntry("Alpha", "/p/a-first"));
  assert.deepEqual(
    inserted.map((p) => p.path),
    ["/p/a-first", "/p/alpha", "/p/beta"],
    "upsertProjectInList must sort case-insensitively by name, then plain-text by path"
  );
  const updatedExisting = upsertProjectInList(
    inserted,
    makeEntry("alpha", "/p/alpha", true)
  );
  assert.equal(updatedExisting.length, 3, "Updating an existing path must not duplicate it");
  assert.equal(
    updatedExisting.find((p) => p.path === "/p/alpha")?.hidden,
    true
  );

  // Verify real applyProjectEquipmentToDraft (normal case from mock + edge case: frontend-only drops python fields & invalid frontend addons)
  const mockOptions = mocks.app.get_options;
  const emptyDefaults = {
    ecosystems: [],
    based_on_preset: null,
    project_name: "",
    project_slug: "",
    package_name: "",
    description: "",
    readme_intro: "",
    template_options: {
      python_version: null,
      addons: [],
      ci: true,
      dockerfile: false,
      agents_md: true,
      precommit: false,
      frontend_framework: null,
      frontend_addons: [],
    },
    catalog_packages: [],
    suggested_extra_packages: [],
    extra_packages: [],
    folders: [],
    github: { create: false, repo_name: "", visibility: "private", license: "", push: false },
    docker_build: false,
    docker_push: [],
    docker_hub_user: "",
    apps_to_open: [],
  };
  const appliedNormal = applyProjectEquipmentToDraft(
    mocks.app.project_as_draft.draft,
    { ...structuredClone(emptyDefaults), project_name: "old-name", readme_intro: "old intro" },
    mockOptions
  );
  assert.equal(appliedNormal.project_name, "", "applyProjectEquipmentToDraft must clear project_name");
  assert.equal(appliedNormal.readme_intro, "", "applyProjectEquipmentToDraft must clear readme_intro");
  assert.equal(appliedNormal.based_on_preset, null);
  assert.deepEqual(appliedNormal.ecosystems, mocks.app.project_as_draft.draft.ecosystems);
  assert.deepEqual(appliedNormal.folders, mocks.app.project_as_draft.draft.folders);

  const appliedFeOnly = applyProjectEquipmentToDraft(
    {
      ecosystems: ["frontend"],
      template_options: {
        python_version: "3.12",
        addons: ["api"],
        ci: true,
        dockerfile: true,
        agents_md: true,
        precommit: true,
        frontend_framework: "svelte",
        frontend_addons: ["react_router", "tailwind"],
      },
      catalog_packages: ["httpx2"],
      extra_packages: ["rich"],
      folders: ["assets"],
    },
    emptyDefaults,
    mockOptions
  );
  assert.deepEqual(appliedFeOnly.ecosystems, ["frontend"]);
  assert.equal(appliedFeOnly.template_options.python_version, null);
  assert.deepEqual(appliedFeOnly.template_options.addons, []);
  assert.equal(
    appliedFeOnly.template_options.precommit,
    true,
    "precommit must be preserved for frontend-only projects"
  );
  assert.deepEqual(appliedFeOnly.catalog_packages, []);
  assert.deepEqual(appliedFeOnly.extra_packages, []);
  assert.deepEqual(
    appliedFeOnly.template_options.frontend_addons,
    ["tailwind"],
    "applyProjectEquipmentToDraft must drop frontend_addons that do not fit the framework"
  );

  // Verify real hasUnsavedFormChanges (normal untouched form + edge cases)
  assert.equal(
    hasUnsavedFormChanges(structuredClone(emptyDefaults), emptyDefaults, null, false),
    false,
    "Untouched empty form must report no unsaved changes"
  );
  assert.equal(
    hasUnsavedFormChanges(
      { ...structuredClone(emptyDefaults), project_name: "demo" },
      emptyDefaults,
      null,
      false
    ),
    true
  );
  assert.equal(
    hasUnsavedFormChanges(
      { ...structuredClone(emptyDefaults), ecosystems: ["python"] },
      emptyDefaults,
      null,
      false
    ),
    true
  );
  assert.equal(
    hasUnsavedFormChanges(structuredClone(emptyDefaults), emptyDefaults, "draft-1", false),
    true,
    "Open engine draft must count as unsaved form state"
  );
  assert.equal(
    hasUnsavedFormChanges(structuredClone(emptyDefaults), emptyDefaults, null, true),
    true,
    "Edited parentDir must count as unsaved form state"
  );
  assert.equal(
    hasUnsavedFormChanges(
      {
        ...structuredClone(emptyDefaults),
        github: { ...emptyDefaults.github, create: true },
      },
      emptyDefaults,
      null,
      false
    ),
    true
  );

  // Verify MyProjectsView does NOT filter "docker" out of default_apps and handles status "error" with retry
  const myProjectsViewSrc = readFileSync(
    resolve(appRoot, "src/components/MyProjectsView.tsx"),
    "utf8"
  );
  assert.equal(
    myProjectsViewSrc.includes('a !== "docker"'),
    false,
    "MyProjectsView must not filter docker out of settings.default_apps"
  );
  assert.ok(
    myProjectsViewSrc.includes('gitState === "error"') &&
      myProjectsViewSrc.includes("projects.gitRetry"),
    "MyProjectsView must show neutral error state with per-card retry on get_project_status failure"
  );

  // Verify projectsLogic.ts does not use localeCompare
  const projectsLogicSrc = readFileSync(
    resolve(appRoot, "src/engine/projectsLogic.ts"),
    "utf8"
  );
  assert.equal(
    projectsLogicSrc.includes("localeCompare"),
    false,
    "projectsLogic.ts must use plain text comparison instead of localeCompare"
  );

  // Verify updated wording, GitHub ↗ link text, {name} placeholder in dialog text, dismissible error & opened notice
  assert.equal(
    uiStringsSrc.match(/"projects\.githubLink": "GitHub"/g)?.length,
    2,
    'projects.githubLink must be plain "GitHub" in EN and DE (arrow comes from shared CardExternalLink)'
  );
  assert.ok(
    uiStringsSrc.includes(
      '"projects.btnRestart": "New project with this setup"'
    ) &&
      uiStringsSrc.includes(
        '"projects.btnRestart": "Neues Projekt mit diesem Setup"'
      ),
    "projects.btnRestart must use updated EN/DE wording"
  );
  assert.ok(
    uiStringsSrc.includes('"projects.refresh": "Reload list"') &&
      uiStringsSrc.includes('"projects.refresh": "Liste neu laden"'),
    "projects.refresh must be Reload list / Liste neu laden"
  );
  assert.ok(
    uiStringsSrc.includes("setup of “{name}”") &&
      uiStringsSrc.includes("Setup von „{name}“") &&
      uiStringsSrc.includes('"modal.restartLikeProjectConfirm": "Use this setup"') &&
      uiStringsSrc.includes('"modal.restartLikeProjectConfirm": "Setup übernehmen"'),
    "modal.restartLikeProjectText/Confirm must match updated EN and DE wording"
  );
  assert.ok(
    uiStringsSrc.includes(
      '"projects.restartedNotice": "Setup of “{name}” loaded. Now enter a project name."'
    ) &&
      uiStringsSrc.includes(
        '"projects.restartedNotice": "Setup von „{name}“ übernommen. Gib jetzt einen Projektnamen ein."'
      ),
    "projects.restartedNotice must be defined in EN and DE"
  );
  assert.ok(
    uiStringsSrc.includes(
      '"projects.alreadyListedNamed": "Folder “{name}” is already in the list."'
    ) &&
      uiStringsSrc.includes(
        '"projects.alreadyListedNamed": "Der Ordner „{name}“ steht schon in der Liste."'
      ),
    "projects.alreadyListedNamed must refer to the picked folder in EN and DE"
  );

  // Verify real getFolderNameFromPath, findDuplicateProjectNames, getCardFolderSuffix
  assert.equal(getFolderNameFromPath("/Users/andy/Developer/rib-extern-test/"), "rib-extern-test");
  assert.equal(getFolderNameFromPath("C:\\Users\\andy\\rib-extern-test\\"), "rib-extern-test");
  assert.equal(getFolderNameFromPath("/Volumes/Extern/probelauf"), "probelauf");

  const dupes = findDuplicateProjectNames([
    makeEntry("rib-090-test", "/a/rib-090-test"),
    makeEntry("rib-090-test", "/b/rib-extern-test"),
    makeEntry("unique", "/c/unique"),
  ]);
  assert.equal(dupes.has("rib-090-test"), true);
  assert.equal(dupes.has("unique"), false);
  assert.equal(
    getCardFolderSuffix({ name: "rib-090-test", path: "/a/rib-090-test" }, dupes),
    null,
    "Card whose folder name equals project name must show no suffix"
  );
  assert.equal(
    getCardFolderSuffix({ name: "rib-090-test", path: "/b/rib-extern-test" }, dupes),
    "rib-extern-test",
    "Card with duplicate project name and different folder name must show folder suffix"
  );
  assert.equal(
    getCardFolderSuffix({ name: "unique", path: "/c/other-folder" }, dupes),
    null,
    "Card with unique project name must show no suffix even if folder name differs"
  );
  // Simulate stale list_projects answer arriving out of order using real isLatestRequest
  let latestReqId = 0;
  let appliedProjects = [];
  let appliedState = "idle";
  let appliedError = null;
  const startListLoad = () => {
    const reqId = ++latestReqId;
    appliedState = "loading";
    return {
      resolve(list) {
        if (!isLatestRequest(reqId, latestReqId)) return;
        appliedProjects = list;
        appliedState = "loaded";
      },
      reject(errMsg) {
        if (!isLatestRequest(reqId, latestReqId)) return;
        appliedError = errMsg;
        appliedState = "error";
      },
    };
  };
  const firstLoad = startListLoad();
  const secondLoad = startListLoad();
  secondLoad.resolve(["fresh-project"]);
  assert.deepEqual(appliedProjects, ["fresh-project"]);
  assert.equal(appliedState, "loaded");
  // Late answer and late error from the superseded first load must both be ignored
  firstLoad.resolve(["stale-project"]);
  assert.deepEqual(appliedProjects, ["fresh-project"]);
  firstLoad.reject("stale error");
  assert.equal(appliedError, null);
  assert.equal(appliedState, "loaded");

  // Verify updated EN/DE strings for link.openFailed, view.navLabel, projects.allHidden
  assert.ok(
    uiStringsSrc.includes('"link.openFailed": "The link could not be opened."') &&
      uiStringsSrc.includes('"link.openFailed": "Der Link konnte nicht geöffnet werden."'),
    "link.openFailed must be defined in EN and DE"
  );
  assert.ok(
    uiStringsSrc.includes('"view.navLabel": "View"') &&
      uiStringsSrc.includes('"view.navLabel": "Ansicht"'),
    "view.navLabel must be defined in EN and DE"
  );
  assert.ok(
    uiStringsSrc.includes('"projects.allHidden": "All projects are hidden."') &&
      uiStringsSrc.includes('"projects.allHidden": "Alle Projekte sind ausgeblendet."'),
    "projects.allHidden must be defined in EN and DE"
  );
  assert.ok(
    myProjectsViewSrc.includes("onDismissError") &&
      myProjectsViewSrc.includes("projects.openedNotice"),
    "MyProjectsView must support dismissing errors and showing opened-apps success notice"
  );
  const mockBridge19Src = readFileSync(
    resolve(appRoot, "src/engine/mockBridge.ts"),
    "utf8"
  );
  assert.ok(
    mockBridge19Src.includes("mockAddedProjectSeq") &&
      mockBridge19Src.includes("explicitPath"),
    "addMockProject must generate distinct sample projects per click and reject real duplicates"
  );
}

// 20. Refit stage 1 (contracts 5.7 & 5.8): real refitLogic.ts + ProjectsLoadTracker bug fix + EN/DE keys
{
  // Error codes in messages.json & mock error_examples
  for (const code of ["diff_not_possible", "refit_blocked"]) {
    assert.ok(
      messages.en[`error.${code}`] && messages.de[`error.${code}`],
      `messages.json must define EN and DE for error.${code}`
    );
    assert.ok(
      mocks.app.error_examples.some((e) => e.code === code),
      `mock_responses.json app.error_examples must include ${code}`
    );
  }

  // Real groupDiffFiles & isDiffClean
  const diffResp = mocks.app.project_template_diff;
  const groups = groupDiffFiles(diffResp.files);
  assert.deepEqual(
    groups.map((g) => g.state),
    DIFF_STATE_ORDER,
    "groupDiffFiles must order groups by DIFF_STATE_ORDER"
  );
  // Verify files inside a group preserve input order and empty groups are omitted
  const multiOrderGroups = groupDiffFiles([
    { path: "z.py", state: "yours" },
    { path: "b.yml", state: "template_newer" },
    { path: "a.py", state: "yours" },
    { path: "a.yml", state: "template_newer" },
  ]);
  assert.deepEqual(
    multiOrderGroups.map((g) => g.state),
    ["template_newer", "yours"],
    "groupDiffFiles must keep DIFF_STATE_ORDER and omit empty groups"
  );
  assert.deepEqual(
    multiOrderGroups[0].files.map((f) => f.path),
    ["b.yml", "a.yml"],
    "groupDiffFiles must preserve file order inside a group"
  );
  assert.deepEqual(
    multiOrderGroups[1].files.map((f) => f.path),
    ["z.py", "a.py"],
    "groupDiffFiles must preserve file order inside a group"
  );
  assert.equal(isDiffClean(diffResp), false);
  assert.equal(isDiffClean(mocks.app.project_template_diff_clean), true);
  assert.equal(
    isDiffClean({
      ...mocks.app.project_template_diff_clean,
      template_revision: { project: null, current: "abc" },
    }),
    false,
    "null project revision must not count as clean"
  );
  assert.equal(
    isDiffClean({
      ...mocks.app.project_template_diff_clean,
      template_revision: { project: "old", current: "new" },
    }),
    false,
    "different revisions with empty files must not count as clean"
  );

  // Real getRefitReasonKey & getSkipReasonKey — every mapped key exists in EN and DE
  const allReasons = [
    "not_a_repo",
    "dirty",
    "detached",
    "git_unknown",
    "nothing_to_add",
    "branch_taken",
    "already_enabled",
    "options_not_supported",
    "render_failed",
    "template_missing",
  ];
  for (const reason of allReasons) {
    const key = getRefitReasonKey(reason);
    assert.ok(key, `getRefitReasonKey must map '${reason}'`);
    const matches = uiStringsSrc.match(
      new RegExp(`"${key.replaceAll(".", "\\.")}":`, "g")
    );
    assert.equal(matches?.length, 2, `uiStrings.ts must define ${key} in EN and DE`);
  }
  assert.equal(getRefitReasonKey("nonexistent"), null);

  for (const skipReason of ["exists", "link", "not_a_folder"]) {
    const key = getSkipReasonKey(skipReason);
    assert.ok(key, `getSkipReasonKey must map '${skipReason}'`);
    const matches = uiStringsSrc.match(
      new RegExp(`"${key.replaceAll(".", "\\.")}":`, "g")
    );
    assert.equal(matches?.length, 2, `uiStrings.ts must define ${key} in EN and DE`);
  }
  assert.equal(getSkipReasonKey("other"), null);

  // Real canConfirmAddition (all blocked values, null preview, running, empty selection, empty would_add, not_a_repo)
  const previewOk = mocks.app.project_addition_preview;
  const previewNoRepo = { ...previewOk, blocked: "not_a_repo", branch: null };

  assert.equal(
    canConfirmAddition({
      preview: previewOk,
      selectedOptions: ["dockerfile"],
      withoutGitConfirmed: false,
      running: false,
    }),
    true
  );
  assert.equal(
    canConfirmAddition({
      preview: null,
      selectedOptions: ["dockerfile"],
      withoutGitConfirmed: false,
      running: false,
    }),
    false,
    "preview null must block confirm"
  );
  assert.equal(
    canConfirmAddition({
      preview: previewOk,
      selectedOptions: [],
      withoutGitConfirmed: false,
      running: false,
    }),
    false
  );
  assert.equal(
    canConfirmAddition({
      preview: previewOk,
      selectedOptions: ["dockerfile"],
      withoutGitConfirmed: false,
      running: true,
    }),
    false
  );
  assert.equal(
    canConfirmAddition({
      preview: { ...previewOk, would_add: [] },
      selectedOptions: ["agents_md"],
      withoutGitConfirmed: false,
      running: false,
    }),
    false
  );
  for (const blockedReason of [
    "dirty",
    "detached",
    "git_unknown",
    "nothing_to_add",
    "branch_taken",
  ]) {
    assert.equal(
      canConfirmAddition({
        preview: { ...previewOk, blocked: blockedReason },
        selectedOptions: ["ci"],
        withoutGitConfirmed: true,
        running: false,
      }),
      false,
      `blocked=${blockedReason} must stay blocked even if withoutGitConfirmed is true`
    );
  }
  assert.equal(
    canConfirmAddition({
      preview: previewNoRepo,
      selectedOptions: ["ci"],
      withoutGitConfirmed: false,
      running: false,
    }),
    false,
    "not_a_repo must be blocked by default"
  );
  assert.equal(
    canConfirmAddition({
      preview: previewNoRepo,
      selectedOptions: ["ci"],
      withoutGitConfirmed: true,
      running: false,
    }),
    true,
    "not_a_repo must allow confirm only after explicit withoutGitConfirmed"
  );

  // Real getAddModalDisplayMode & selectConsoleSource (Fixes 1 & 2)
  assert.equal(getAddModalDisplayMode({ running: true, hasResult: false }), "hidden");
  assert.equal(getAddModalDisplayMode({ running: true, hasResult: true }), "hidden");
  assert.equal(getAddModalDisplayMode({ running: false, hasResult: false }), "form");
  assert.equal(getAddModalDisplayMode({ running: false, hasResult: true }), "result");

  assert.equal(selectConsoleSource("projects", false), "refit");
  assert.equal(selectConsoleSource("projects", true), "refit");
  assert.equal(selectConsoleSource("new", true), "refit");
  assert.equal(selectConsoleSource("new", false), "generate");

  // Real buildProjectCardChips: order (parts -> addons -> frontend_addons -> extras in ci/dockerfile/agents_md order), empty extras, unknown extra ignored, non-ok manifest
  const chipLabels = {
    python: "Python",
    frontend: "Frontend",
    frameworks: { react: "React + TypeScript" },
    addons: { api: "API service" },
    frontendAddons: { tailwind: "Tailwind CSS" },
    extras: { ci: "CI", dockerfile: "Docker", agents_md: "AGENTS.md" },
  };
  assert.deepEqual(
    buildProjectCardChips(
      {
        manifest_state: "ok",
        ecosystems: ["python", "frontend"],
        frontend_framework: "react",
        addons: ["api"],
        frontend_addons: ["tailwind"],
        extras: ["agents_md", "unknown_opt", "ci", "dockerfile"],
      },
      chipLabels
    ),
    ["Python", "React + TypeScript", "API service", "Tailwind CSS", "CI", "Docker", "AGENTS.md"],
    "buildProjectCardChips must order extras as ci, dockerfile, agents_md and ignore unknown ids"
  );
  assert.deepEqual(
    buildProjectCardChips(
      {
        manifest_state: "ok",
        ecosystems: ["python"],
        frontend_framework: null,
        addons: [],
        frontend_addons: [],
        extras: [],
      },
      chipLabels
    ),
    ["Python"],
    "buildProjectCardChips with empty extras must only show part chip"
  );
  assert.deepEqual(
    buildProjectCardChips(
      {
        manifest_state: "unreadable",
        ecosystems: ["python"],
        frontend_framework: null,
        addons: [],
        frontend_addons: [],
        extras: ["ci"],
      },
      chipLabels
    ),
    [],
    "buildProjectCardChips with non-ok manifest must return empty list"
  );
  const shopMock = mocks.app.list_projects.projects.find((p) =>
    p.path.endsWith("/shop")
  );
  assert.ok(shopMock && Array.isArray(shopMock.extras));
  const shopChips = buildProjectCardChips(shopMock, chipLabels);
  assert.deepEqual(
    shopChips.slice(-2),
    ["CI", "Docker"],
    "Shop mock project must render CI and Docker extra chips at the end"
  );

  // Real silent list reload via ProjectsLoadTracker (no loading flash, keeps old list on failure, respects request ids)
  let silentTracker = { latestRequestId: 2, inFlightCount: 0, state: "loaded" };
  const silentStart = beginProjectsLoad(silentTracker, true);
  silentTracker = silentStart.tracker;
  assert.equal(
    silentTracker.state,
    "loaded",
    "Silent reload must not flash state to 'loading'"
  );
  assert.equal(silentTracker.inFlightCount, 1);
  const silentFail = completeProjectsLoad(silentTracker, silentStart.requestId, false, true);
  assert.equal(
    silentFail.applied,
    false,
    "Failed silent reload must not overwrite existing list or set error"
  );
  assert.equal(
    silentFail.tracker.state,
    "loaded",
    "Failed silent reload must keep state as 'loaded'"
  );
  assert.equal(silentFail.tracker.inFlightCount, 0);

  const silentStart2 = beginProjectsLoad(silentFail.tracker, true);
  const silentOk = completeProjectsLoad(silentStart2.tracker, silentStart2.requestId, true, true);
  assert.equal(silentOk.applied, true);
  assert.equal(silentOk.tracker.state, "loaded");

  // Real getFreshDraftAppsToOpen: new drafts must start with an explicit empty list []
  assert.deepEqual(
    getFreshDraftAppsToOpen(),
    [],
    "Fresh drafts must start with explicit apps_to_open: []"
  );

  // Verify updated Settings modal default_apps wording (EN and DE) & new start-menu keys
  assert.ok(
    uiStringsSrc.includes('"modal.defaultApps": "What “Start” on a project card opens"') &&
      uiStringsSrc.includes('"modal.defaultApps": "Was „Starten“ auf der Projektkarte öffnet"'),
    "modal.defaultApps must use updated EN/DE wording"
  );

  // Real classifyStartOutcome: empty settings, empty answer, opened, failed_only, mixed
  assert.equal(classifyStartOutcome([], null), "needs_settings");
  assert.equal(classifyStartOutcome(["warp"], null), "opened");
  assert.equal(
    classifyStartOutcome(["warp"], { opened: [], failed: [] }),
    "needs_settings",
    "Empty open_project response must trigger needs_settings hint"
  );
  assert.equal(
    classifyStartOutcome(["warp"], { opened: ["warp"], failed: [] }),
    "opened"
  );
  assert.equal(
    classifyStartOutcome(["editor"], {
      opened: [],
      failed: [{ id: "editor", reason: "not_installed" }],
    }),
    "failed_only"
  );
  assert.equal(
    classifyStartOutcome(["warp", "editor"], {
      opened: ["warp"],
      failed: [{ id: "editor", reason: "not_installed" }],
    }),
    "mixed"
  );

  // Real one-time start menu helpers: fixed order warp/editor/finder, initial from settings, empty disabled
  assert.deepEqual(START_APP_ORDER, ["warp", "editor", "finder"]);
  assert.deepEqual(
    getInitialOneTimeStartApps(["finder", "docker", "warp"]),
    ["warp", "finder"],
    "getInitialOneTimeStartApps must order as warp, editor, finder and skip docker"
  );
  assert.deepEqual(getInitialOneTimeStartApps([]), []);
  assert.deepEqual(
    buildOneTimeStartApps(["finder", "warp", "editor", "warp"]),
    ["warp", "editor", "finder"],
    "buildOneTimeStartApps must return deduplicated ids in warp, editor, finder order"
  );
  assert.equal(
    canConfirmOneTimeStart([], false),
    false,
    "Empty one-time selection must disable confirm button"
  );
  assert.equal(canConfirmOneTimeStart(["warp"], true), false);
  assert.equal(canConfirmOneTimeStart(["editor"], false), true);

  // Real normalizeProjectPath & resolveAlreadyListedProject (all 4 cases: visible with normalized path, hidden, not found, empty)
  assert.equal(normalizeProjectPath("/Users/andy/dev/shop/"), "/Users/andy/dev/shop");
  assert.equal(
    normalizeProjectPath("C:\\Users\\Andy\\Shop\\"),
    "c:/users/andy/shop",
    "Windows drive paths must normalize slashes and case"
  );
  const sampleEntry = (name, path, hidden) => ({
    path,
    display_path: path,
    name,
    ecosystems: ["python"],
    frontend_framework: null,
    addons: [],
    frontend_addons: [],
    rib_version: "0.11.0",
    manifest_state: "ok",
    source: "scan",
    hidden,
  });
  const sampleEntries = [
    sampleEntry("shop", "/Users/andy/dev/shop", false),
    sampleEntry("secret", "/Users/andy/dev/secret", true),
    sampleEntry("winproj", "C:\\Users\\Andy\\WinProj", false),
  ];
  const visibleOutcome = resolveAlreadyListedProject(
    sampleEntries,
    "/Users/andy/dev/shop/"
  );
  assert.equal(visibleOutcome.kind, "visible");
  assert.equal(visibleOutcome.project.name, "shop");

  const winOutcome = resolveAlreadyListedProject(
    sampleEntries,
    "c:/users/andy/winproj/"
  );
  assert.equal(winOutcome.kind, "visible");
  assert.equal(winOutcome.project.name, "winproj");

  const hiddenOutcome = resolveAlreadyListedProject(
    sampleEntries,
    "/Users/andy/dev/secret"
  );
  assert.equal(hiddenOutcome.kind, "hidden");
  assert.equal(hiddenOutcome.project.name, "secret");

  assert.deepEqual(
    resolveAlreadyListedProject(sampleEntries, "/Users/andy/dev/missing"),
    { kind: "not_found" }
  );
  assert.deepEqual(
    resolveAlreadyListedProject(sampleEntries, ""),
    { kind: "not_found" }
  );

  // Real classifyAlreadyListedAfterReload: newly appeared, already visible, hidden, not found
  const beforeEntries = [
    sampleEntry("shop", "/Users/andy/dev/shop", false),
    sampleEntry("secret", "/Users/andy/dev/secret", true),
  ];
  const afterEntries = [
    ...beforeEntries,
    sampleEntry("fresh", "/Users/andy/dev/fresh", false),
  ];
  const newlyAppeared = classifyAlreadyListedAfterReload(
    beforeEntries,
    afterEntries,
    "/Users/andy/dev/fresh/"
  );
  assert.equal(
    newlyAppeared.kind,
    "newly_appeared",
    "Folder absent before reload and visible after must be newly_appeared"
  );
  assert.equal(newlyAppeared.project.name, "fresh");

  const alreadyVisible = classifyAlreadyListedAfterReload(
    beforeEntries,
    afterEntries,
    "/Users/andy/dev/shop"
  );
  assert.equal(
    alreadyVisible.kind,
    "already_visible",
    "Folder visible before and after reload must be already_visible"
  );

  const stillHidden = classifyAlreadyListedAfterReload(
    beforeEntries,
    afterEntries,
    "/Users/andy/dev/secret"
  );
  assert.equal(stillHidden.kind, "hidden");

  assert.deepEqual(
    classifyAlreadyListedAfterReload(
      beforeEntries,
      afterEntries,
      "/Users/andy/dev/missing"
    ),
    { kind: "not_found" }
  );

  // Real isActiveProjectCard & selectActiveProjectPath (normalized path comparison, outside click keeps active)
  assert.equal(isActiveProjectCard("/Users/andy/dev/shop", null), false);
  assert.equal(
    isActiveProjectCard("/Users/andy/dev/shop", "/Users/andy/dev/shop/"),
    true,
    "isActiveProjectCard must compare normalized paths"
  );
  assert.equal(
    isActiveProjectCard("C:\\Users\\Andy\\Shop", "c:/users/andy/shop/"),
    true
  );
  assert.equal(
    isActiveProjectCard("/Users/andy/dev/other", "/Users/andy/dev/shop"),
    false
  );
  assert.equal(
    selectActiveProjectPath(null, "/Users/andy/dev/shop"),
    "/Users/andy/dev/shop"
  );
  assert.equal(
    selectActiveProjectPath("/Users/andy/dev/shop", null),
    "/Users/andy/dev/shop",
    "Clicking outside (null) must not clear active card"
  );
  assert.equal(
    selectActiveProjectPath("/Users/andy/dev/shop", "/Users/andy/dev/other"),
    "/Users/andy/dev/other"
  );

  for (const key of [
    "modal.defaultAppsHint",
    "projects.startNoAppsHint",
    "projects.openSettingsBtn",
    "projects.startMenuLabel",
    "projects.startMenuTitle",
    "projects.startMenuConfirm",
    "projects.alreadyInListInfo",
    "projects.alreadyInListHidden",
    "refit.opt.ci.githubNote",
    "refit.withoutGitNote",
    "projects.extraChip.ci",
    "projects.extraChip.dockerfile",
    "projects.extraChip.agents_md",
    "console.idleProjects",
    "sec4.dockerNeedsPart",
    "sec5.app.warp",
    "sec5.app.editor",
    "sec5.app.finder",
  ]) {
    const matches = uiStringsSrc.match(
      new RegExp(`"${key.replaceAll(".", "\\.")}":`, "g")
    );
    assert.equal(matches?.length, 2, `uiStrings.ts must define ${key} in EN and DE`);
  }

  assert.equal(canOpenRefitForProject({ manifest_state: "ok" }, false), true);
  assert.equal(canOpenRefitForProject({ manifest_state: "ok" }, true), false);
  assert.equal(canOpenRefitForProject({ manifest_state: "unreadable" }, false), false);
  assert.equal(canOpenRefitForProject({ manifest_state: "newer_schema" }, false), false);

  // Reproduce and verify fix for latent ProjectsLoadTracker stuck-"loading" bug (Part C #9)
  let tracker = createProjectsLoadTracker();
  const load1 = beginProjectsLoad(tracker);
  tracker = load1.tracker;
  assert.equal(tracker.state, "loading");
  assert.equal(tracker.inFlightCount, 1);

  // Simulate add_project/hide_project invalidating the in-flight list_projects
  tracker = invalidateProjectsLoad(tracker, "loaded");
  assert.equal(tracker.state, "loaded");
  // When the invalidated list_projects finally finishes, it is dropped AND state never gets stuck in "loading"
  const done1 = completeProjectsLoad(tracker, load1.requestId, true);
  tracker = done1.tracker;
  assert.equal(done1.applied, false);
  assert.equal(tracker.inFlightCount, 0);
  assert.equal(tracker.state, "loaded");

  // Even if state were "loading" when a superseded request finishes as the last in-flight request, it must exit "loading"
  const forcedStuck = { latestRequestId: 5, inFlightCount: 1, state: "loading" };
  const unstuck = completeProjectsLoad(forcedStuck, 4, false);
  assert.equal(unstuck.applied, false);
  assert.equal(unstuck.tracker.inFlightCount, 0);
  assert.equal(unstuck.tracker.state, "loaded");

  // New step & diff/refit UI strings exist in both EN and DE and never say "Update"/"aktualisieren"
  const refitUiKeys = [
    "projects.btnCompareTemplate",
    "projects.btnAddOptions",
    "step.check_state",
    "step.create_branch",
    "step.write_files",
    "step.write_manifest",
    "step.run_checks",
    "diff.title",
    "diff.cleanMessage",
    "diff.ownFilesNote",
    "diff.notComparedNote",
    "diff.state.template_newer",
    "diff.state.yours",
    "diff.state.both_changed",
    "diff.state.new_in_template",
    "diff.state.removed_in_template",
    "diff.state.deleted_by_you",
    "refit.title",
    "refit.safetyNote",
    "refit.withoutGitConfirm",
    "refit.commitReminder",
    "refit.checkFailedNote",
    "refit.rolledBackTrue",
    "refit.rolledBackFalse",
  ];
  for (const key of refitUiKeys) {
    const matches = uiStringsSrc.match(
      new RegExp(`"${key.replaceAll(".", "\\.")}":`, "g")
    );
    assert.equal(matches?.length, 2, `uiStrings.ts must define ${key} in EN and DE`);
  }
  const refitLines = uiStringsSrc
    .split("\n")
    .filter((l) => /"(diff|refit)\./.test(l))
    .join(" ");
  assert.equal(
    /\bupdate\b|aktualisier/i.test(refitLines),
    false,
    "Refit/diff UI texts must never contain 'Update' or 'aktualisieren' in 0.11.0"
  );
}

// 21. Refit 2a (5.9 update from template), 5.10 (remove_project), and Preset -> Saved setups rename
{
  // Error keys in messages.json (EN & DE) and error_examples in mocks
  for (const key of ["error.file_changed", "error.not_removable"]) {
    assert.ok(messages.en[key], `Missing en message key: ${key}`);
    assert.ok(messages.de[key], `Missing de message key: ${key}`);
  }
  const allErrorCodes = (mocks.app.error_examples || []).map((e) => e.code);
  assert.ok(allErrorCodes.includes("file_changed"), "error_examples must include file_changed");
  assert.ok(allErrorCodes.includes("not_removable"), "error_examples must include not_removable");

  // Mock response shapes for 5.9 & 5.10
  const updPreview = mocks.app.project_update_preview;
  const updBlocked = mocks.app.project_update_preview_blocked;
  const updNeedsInstall = mocks.app.project_update_preview_needs_install;
  const updResult = mocks.app.update_from_template_result;
  const updResultNeedsInstall = mocks.app.update_from_template_result_needs_install;
  const rmMock = mocks.app.remove_project;

  assert.equal(updPreview.ok, true);
  assert.equal(updPreview.update.length, 2);
  assert.equal(updPreview.blocked, null);
  assert.equal(updPreview.needs_install, false);

  assert.equal(updBlocked.blocked, "dirty");
  assert.equal(updBlocked.branch, null);

  assert.equal(updNeedsInstall.needs_install, true);
  assert.equal(updResult.revision_updated, false);
  assert.ok(updResult.checks.some((c) => c.ok === false));
  assert.equal(updResultNeedsInstall.needs_install, true);
  assert.ok(updResultNeedsInstall.checks.some((c) => c.skipped === "needs_install"));
  assert.equal(rmMock.removed, true);

  // Real hasTakeableDiffFiles
  assert.equal(hasTakeableDiffFiles(null), false);
  assert.equal(
    hasTakeableDiffFiles({
      template_revision: { project: "a", current: "b" },
      files: [{ path: "a.py", state: "template_newer" }],
      counts: { same: 1, template_newer: 1, yours: 0, both_changed: 0, new_in_template: 0, removed_in_template: 0, deleted_by_you: 0 },
      not_compared: [],
    }),
    true
  );
  assert.equal(
    hasTakeableDiffFiles({
      template_revision: { project: "a", current: "b" },
      files: [{ path: "b.py", state: "new_in_template" }],
      counts: { same: 1, template_newer: 0, yours: 0, both_changed: 0, new_in_template: 1, removed_in_template: 0, deleted_by_you: 0 },
      not_compared: [],
    }),
    true
  );
  assert.equal(
    hasTakeableDiffFiles({
      template_revision: { project: "a", current: "b" },
      files: [
        { path: "a.py", state: "yours" },
        { path: "b.py", state: "both_changed" },
        { path: "c.py", state: "removed_in_template" },
        { path: "d.py", state: "deleted_by_you" },
      ],
      counts: { same: 1, template_newer: 0, yours: 1, both_changed: 1, new_in_template: 0, removed_in_template: 1, deleted_by_you: 1 },
      not_compared: [],
    }),
    false,
    "Diff with only yours/both_changed/removed_in_template/deleted_by_you must not enable take over"
  );

  // Real buildSelectedUpdateFiles: must respect unchecked boxes and preserve preview order
  assert.deepEqual(
    buildSelectedUpdateFiles(updPreview, [
      ".github/workflows/ci.yml",
      "frontend/biome.json",
    ]),
    [".github/workflows/ci.yml", "frontend/biome.json"]
  );
  assert.deepEqual(
    buildSelectedUpdateFiles(updPreview, ["frontend/biome.json"]),
    ["frontend/biome.json"],
    "Unchecking a file must exclude it from the files list sent to update_from_template"
  );
  assert.deepEqual(
    buildSelectedUpdateFiles(updPreview, ["nonexistent.txt"]),
    []
  );
  assert.deepEqual(buildSelectedUpdateFiles(null, [".github/workflows/ci.yml"]), []);

  // Real canConfirmTemplateUpdate
  assert.equal(
    canConfirmTemplateUpdate({
      preview: updPreview,
      selectedPaths: [".github/workflows/ci.yml"],
      running: false,
    }),
    true
  );
  assert.equal(
    canConfirmTemplateUpdate({
      preview: updPreview,
      selectedPaths: [],
      running: false,
    }),
    false,
    "Confirm must be disabled when no files are checked"
  );
  assert.equal(
    canConfirmTemplateUpdate({
      preview: updBlocked,
      selectedPaths: [".github/workflows/ci.yml"],
      running: false,
    }),
    false,
    "Confirm must be disabled when preview.blocked is set"
  );
  assert.equal(
    canConfirmTemplateUpdate({
      preview: updPreview,
      selectedPaths: [".github/workflows/ci.yml"],
      running: true,
    }),
    false,
    "Confirm must be disabled while running"
  );

  // Real shouldShowNeedsInstallHint (for engine result)
  assert.equal(shouldShowNeedsInstallHint(updNeedsInstall), true);
  assert.equal(shouldShowNeedsInstallHint(updResultNeedsInstall), true);
  assert.equal(shouldShowNeedsInstallHint(updPreview), false);
  assert.equal(shouldShowNeedsInstallHint(updResult), false);
  assert.equal(shouldShowNeedsInstallHint(null), false);

  // Real selectionNeedsInstall (for preview based on checked files)
  assert.equal(
    selectionNeedsInstall(updNeedsInstall, ["frontend/package.json"]),
    true,
    "frontend/package.json checked with action replace must trigger needs_install hint"
  );
  assert.equal(
    selectionNeedsInstall(updNeedsInstall, []),
    false,
    "Unchecking frontend/package.json must hide needs_install hint"
  );
  assert.equal(
    selectionNeedsInstall(updPreview, [
      ".github/workflows/ci.yml",
      "frontend/biome.json",
    ]),
    false,
    "Checking only non-package.json files must not trigger needs_install hint"
  );
  assert.equal(
    selectionNeedsInstall(
      { ...updPreview, update: [{ path: "package.json", action: "replace" }] },
      ["package.json"]
    ),
    true,
    "Root package.json checked with action replace must trigger needs_install hint"
  );
  assert.equal(
    selectionNeedsInstall(
      {
        ...updPreview,
        update: [
          { path: "package.json.bak", action: "replace" },
          { path: "notes/package.json-old", action: "replace" },
        ],
      },
      ["package.json.bak", "notes/package.json-old"]
    ),
    false,
    "Files like package.json.bak or notes/package.json-old must not trigger needs_install hint"
  );
  assert.equal(
    selectionNeedsInstall(
      {
        ...updPreview,
        update: [{ path: "frontend/package.json", action: "create" }],
      },
      ["frontend/package.json"]
    ),
    true,
    "frontend/package.json with action create must trigger needs_install hint"
  );
  assert.equal(
    selectionNeedsInstall(
      {
        ...updPreview,
        update: [{ path: "package.json", action: "create" }],
      },
      ["package.json"]
    ),
    true,
    "package.json with action create must trigger needs_install hint"
  );
  assert.equal(selectionNeedsInstall(null, ["package.json"]), false);

  // Real getUpdateSkipReasonKey & getRefitReasonKey("nothing_to_update")
  assert.equal(
    getRefitReasonKey("nothing_to_update"),
    "refit.reason.nothing_to_update"
  );
  for (const reason of [
    "changed_by_you",
    "both_changed",
    "deleted_by_you",
    "removed_in_template",
    "exists",
    "link",
    "not_a_folder",
  ]) {
    const mapped = getUpdateSkipReasonKey(reason);
    assert.ok(mapped, `Missing skip reason mapping for ${reason}`);
    const matches = uiStringsSrc.match(
      new RegExp(`"${mapped.replaceAll(".", "\\.")}":`, "g")
    );
    assert.equal(
      matches?.length,
      2,
      `uiStrings.ts must define ${mapped} in EN and DE`
    );
  }
  assert.ok(
    uiStringsSrc.includes("Rib never deletes files") &&
      uiStringsSrc.includes("Rib löscht sie nie"),
    "removed_in_template skip reason must explicitly state Rib never deletes files (EN & DE)"
  );

  // Real canRemoveProjectFromList (5.10)
  assert.equal(canRemoveProjectFromList({ removable: true }), true);
  assert.equal(
    canRemoveProjectFromList({ removable: false }),
    false,
    "removable: false must NOT allow removing project from list"
  );
  assert.equal(canRemoveProjectFromList({}), false);
  assert.equal(canRemoveProjectFromList(null), false);

  // list_projects mock entries carry removable boolean
  for (const p of mocks.app.list_projects.projects) {
    assert.equal(
      typeof p.removable,
      "boolean",
      `Mock list_projects entry ${p.name} must carry boolean removable`
    );
  }

  // All 0.12.0 UI strings exist in EN & DE
  for (const key of [
    "refit.reason.nothing_to_update",
    "projects.btnRemove",
    "modal.removeProjectTitle",
    "modal.removeProjectText",
    "modal.removeProjectConfirm",
    "update.openBtn",
    "update.noTakeableFilesHint",
    "update.title",
    "update.loading",
    "update.filesTitle",
    "update.action.replace",
    "update.action.create",
    "update.skipTitle",
    "update.byHandTitle",
    "update.byHandNote",
    "update.needsInstallPreview",
    "update.needsInstallResult",
    "update.checkSkippedNeedsInstall",
    "update.checkFailedStays",
    "update.revisionNotUpdated",
    "update.confirmBtn",
    "update.runningBtn",
    "update.resultTitle",
    "update.resultReplaced",
    "update.resultCreated",
    "update.reloadDiffBtn",
    "update.backToDiffBtn",
  ]) {
    const matches = uiStringsSrc.match(
      new RegExp(`"${key.replaceAll(".", "\\.")}":`, "g")
    );
    assert.equal(matches?.length, 2, `uiStrings.ts must define ${key} in EN and DE`);
  }

  // Preset -> Setups rename check
  assert.equal(
    uiStringsSrc.match(/"header\.recipes": "Setups"/g)?.length,
    2,
    'header.recipes must be "Setups" in both EN and DE'
  );
  assert.equal(
    uiStringsSrc.match(/"header\.recipesTooltip":/g)?.length,
    2,
    "header.recipesTooltip must be defined in both EN and DE"
  );
  assert.ok(
    !uiStringsSrc.includes('"header.recipeLoad"'),
    "Unused header.recipeLoad key must be removed from uiStrings.ts"
  );
  assert.ok(uiStringsSrc.includes('"run.saveRecipeBtn": "Save as setup"'));
  assert.ok(uiStringsSrc.includes('"run.saveRecipeBtn": "Als Setup speichern"'));
  const uiStringValueLines = uiStringsSrc
    .split("\n")
    .map((l) => {
      const idx = l.indexOf('": "');
      return idx >= 0 ? l.slice(idx + 3) : "";
    })
    .join("\n");
  assert.equal(
    /Voreinstellung|\bPreset\b/i.test(uiStringValueLines),
    false,
    "No user-visible UI string value may still say Voreinstellung or Preset"
  );

  // Block 7d: showTemplateBadge, step label override, wording & component checks
  assert.equal(
    showTemplateBadge({ manifest_state: "ok", template_changed: true }),
    true
  );
  assert.equal(
    showTemplateBadge({ manifest_state: "ok", template_changed: false }),
    false
  );
  assert.equal(
    showTemplateBadge({ manifest_state: "ok", template_changed: null }),
    false
  );
  assert.equal(
    showTemplateBadge({ manifest_state: "unreadable", template_changed: true }),
    false,
    "showTemplateBadge must return false when manifest_state is unreadable even if template_changed is true"
  );
  assert.equal(
    showTemplateBadge({ manifest_state: "newer_schema", template_changed: true }),
    false,
    "showTemplateBadge must return false when manifest_state is newer_schema even if template_changed is true"
  );
  assert.equal(showTemplateBadge(null), false);

  const badgeMockNames = mocks.app.list_projects.projects
    .filter((p) => showTemplateBadge(p))
    .map((p) => p.name);
  assert.deepEqual(
    badgeMockNames,
    ["daten-notizbuch", "shop"],
    "Mock projects with manifest_state ok and template_changed true must show the badge"
  );

  // Step label override ONLY in update flow, never leaking into add-options or generate
  assert.equal(
    getRefitStepLabelKey("write_files", "update"),
    "step.write_files.update",
    "write_files in update flow must use step.write_files.update"
  );
  assert.equal(
    getRefitStepLabelKey("write_files", "add"),
    "step.write_files",
    "write_files in add-options flow must NOT use update label"
  );
  assert.equal(
    getRefitStepLabelKey("write_files", null),
    "step.write_files",
    "write_files with null runKind must use default step.write_files"
  );
  assert.equal(
    getRefitStepLabelKey("run_checks", "update"),
    "step.run_checks"
  );

  // New/changed Block 7d UI strings exist in EN & DE, old strings are gone
  for (const key of [
    "projects.templateChangedBadge",
    "projects.templateChangedTooltip",
    "step.write_files.update",
    "diff.state.template_newer.hint",
    "update.safetyNote",
  ]) {
    const matches = uiStringsSrc.match(
      new RegExp(`"${key.replaceAll(".", "\\.")}":`, "g")
    );
    assert.equal(matches?.length, 2, `uiStrings.ts must define ${key} in EN and DE`);
  }
  assert.equal(
    uiStringsSrc.includes("Aus der Vorlage übernehmen"),
    false,
    "Old wording 'Aus der Vorlage übernehmen' must be gone from uiStrings.ts"
  );
  assert.equal(
    uiStringsSrc.includes("keine unveränderten"),
    false,
    "Old wording 'keine unveränderten' must be gone from uiStrings.ts"
  );
  assert.equal(
    uiStringsSrc.includes("Die Vorlage hat sich geändert, deine Datei nicht"),
    false,
    "Old heading 'Die Vorlage hat sich geändert, deine Datei nicht' must be replaced"
  );

  // Verify real RefitModals.tsx & rib.css wiring (disabled take-over button, safety banner, check separator)
  const refitModalsSrc = readFileSync(
    resolve(appRoot, "src/components/RefitModals.tsx"),
    "utf8"
  );
  const ribCssSrc = readFileSync(
    resolve(appRoot, "src/styles/rib.css"),
    "utf8"
  );
  const diffModalEndIdx = refitModalsSrc.indexOf("interface AddToProjectModalProps");
  const diffModalSrc = refitModalsSrc.slice(0, diffModalEndIdx);
  assert.ok(
    diffModalSrc.includes("const canTakeOver = diff ? hasTakeableDiffFiles(diff) : false;") &&
      diffModalSrc.includes("{canTakeOver && ("),
    "TemplateDiffModal must hide the take-over button whenever hasTakeableDiffFiles(diff) is false"
  );
  assert.ok(
    ribCssSrc.includes(".btn-secondary:disabled"),
    "rib.css must style .btn-secondary:disabled so disabled secondary buttons look disabled"
  );
  const updateModalIdx = refitModalsSrc.indexOf("export function UpdateFromTemplateModal");
  const addModalSrc = refitModalsSrc.slice(diffModalEndIdx, updateModalIdx);
  const updateModalSrc = refitModalsSrc.slice(updateModalIdx);
  assert.ok(
    addModalSrc.includes('getUiText("refit.safetyNote"'),
    "AddToProjectModal must keep refit.safetyNote"
  );
  assert.ok(
    updateModalSrc.includes('getUiText("update.safetyNote"') &&
      !updateModalSrc.includes('getUiText("refit.safetyNote"'),
    "UpdateFromTemplateModal must use update.safetyNote, not refit.safetyNote"
  );
  assert.ok(
    updateModalSrc.includes('<span className="mono-inline">{check.name}</span>:{" "}'),
    "UpdateFromTemplateModal check items must separate check name and verdict with ': '"
  );

  // Block 7e: wording fixes (take-over result headline + git dirty/clean labels and tooltips)
  for (const key of ["projects.gitCleanTooltip"]) {
    const matches = uiStringsSrc.match(
      new RegExp(`"${key.replaceAll(".", "\\.")}":`, "g")
    );
    assert.equal(matches?.length, 2, `uiStrings.ts must define ${key} in EN and DE`);
  }
  assert.ok(
    uiStringsSrc.includes('"update.resultTitle": "Neuerungen übernommen"') &&
      uiStringsSrc.includes('"update.resultTitle": "Updates taken over"'),
    "update.resultTitle must read 'Neuerungen übernommen' / 'Updates taken over'"
  );
  assert.equal(
    uiStringsSrc.includes("Dateien aus der Vorlage übernommen") ||
      uiStringsSrc.includes("Files taken over from template"),
    false,
    "Old take-over result headline must be gone from uiStrings.ts"
  );
  assert.equal(
    /aus der Vorlage (übernehmen|übernommen)|from the template|from template/i.test(
      uiStringsSrc
    ),
    false,
    "No take-over string may still say 'aus der Vorlage übernehmen/übernommen' or 'from (the) template'"
  );
  assert.ok(
    uiStringsSrc.includes('"projects.gitDirty": "Nicht committet"') &&
      uiStringsSrc.includes('"projects.gitDirty": "Uncommitted"'),
    "projects.gitDirty must read 'Nicht committet' / 'Uncommitted'"
  );
  assert.equal(
    uiStringsSrc.includes('"projects.gitDirty": "Geändert"') ||
      uiStringsSrc.includes('"projects.gitDirty": "Changed"'),
    false,
    "Old dirty label ('Geändert' / 'Changed') must be gone from uiStrings.ts"
  );
  const myProjectsViewSrc = readFileSync(
    resolve(appRoot, "src/components/MyProjectsView.tsx"),
    "utf8"
  );
  assert.ok(
    myProjectsViewSrc.includes('getUiText("projects.gitDirtyActionTooltip", lang)') &&
      myProjectsViewSrc.includes('getUiText("projects.gitCleanTooltip", lang)') &&
      myProjectsViewSrc.includes('getUiText("projects.gitNotPushedTooltip", lang)'),
    "MyProjectsView must attach dirty-action, clean, and not-pushed tooltips to git pills"
  );
}

// 22. Publish stage 2b (Contract 5.11 & 5.12: Commit & Push from project card)
{
  // Error keys in messages.json (EN & DE) and error_examples in mocks
  const publishErrorCodes = [
    "publish_blocked",
    "commit_failed",
    "push_rejected",
    "push_auth",
    "push_hook_failed",
    "push_failed",
  ];
  const allErrCodes = (mocks.app.error_examples || []).map((e) => e.code);
  for (const code of publishErrorCodes) {
    assert.ok(messages.en[`error.${code}`], `Missing en message key error.${code}`);
    assert.ok(messages.de[`error.${code}`], `Missing de message key error.${code}`);
    assert.ok(allErrCodes.includes(code), `error_examples must include ${code}`);
  }

  // Mock response shapes
  const commitPreview = mocks.app.project_commit_preview;
  const commitBlocked = mocks.app.project_commit_preview_blocked;
  const commitResult = mocks.app.commit_project_result;
  const pushPreview = mocks.app.project_push_preview;
  const pushBlocked = mocks.app.project_push_preview_blocked;
  const pushResult = mocks.app.push_project_result;
  const statusAhead = mocks.app.get_project_status_ahead;
  const statusNoRemote = mocks.app.get_project_status_no_remote;

  assert.equal(commitPreview.ok, true);
  assert.equal(commitPreview.blocked, null);
  assert.ok(commitPreview.changes.some((c) => c.suspicious === true));
  assert.equal(commitBlocked.blocked, "identity_missing");
  assert.equal(commitResult.has_remote, true);
  assert.equal(pushPreview.ahead, 2);
  assert.equal(pushPreview.upstream, false);
  assert.equal(pushPreview.is_default_branch, false);
  assert.equal(pushPreview.dirty, true);
  assert.equal(pushBlocked.blocked, "nothing_to_push");
  assert.equal(pushResult.pushed, 2);
  assert.equal(statusAhead.git.has_remote, true);
  assert.equal(statusAhead.git.ahead, 2);
  assert.equal(statusNoRemote.git.has_remote, false);
  assert.equal(statusNoRemote.git.ahead, null);

  // Real getProjectGitPills
  assert.deepEqual(getProjectGitPills(statusAhead.git), {
    showUncommitted: false,
    showClean: true,
    showNotPushed: true,
    aheadCount: 2,
  });
  assert.deepEqual(getProjectGitPills(statusNoRemote.git), {
    showUncommitted: true,
    showClean: false,
    showNotPushed: false,
    aheadCount: 0,
  });
  assert.deepEqual(
    getProjectGitPills({
      is_repo: true,
      branch: "rib-refit",
      detached: false,
      dirty: true,
      github_url: "https://github.com/Some-Owner/shop",
      has_remote: true,
      ahead: 3,
    }),
    {
      showUncommitted: true,
      showClean: false,
      showNotPushed: true,
      aheadCount: 3,
    },
    "Not pushed pill must also show when tree is dirty"
  );
  assert.deepEqual(getProjectGitPills(null), {
    showUncommitted: false,
    showClean: false,
    showNotPushed: false,
    aheadCount: 0,
  });

  // Real getDefaultCommitSelection: suspicious files MUST start unchecked
  const defaultSelected = getDefaultCommitSelection(commitPreview.changes);
  assert.equal(
    defaultSelected.includes(".env.local"),
    false,
    "Suspicious file .env.local must be unchecked by default"
  );
  assert.deepEqual(defaultSelected, [
    ".github/workflows/ci.yml",
    "notes/Übersicht.md",
    "src/old_helper.py",
  ]);

  // Real retainCommitSelection: keeps still-existing selected paths, drops vanished ones
  assert.deepEqual(
    retainCommitSelection(
      [".github/workflows/ci.yml", "src/old_helper.py", "gone.py"],
      commitPreview.changes
    ),
    [".github/workflows/ci.yml", "src/old_helper.py"]
  );

  // Real buildSelectedCommitFiles & canConfirmCommit
  assert.deepEqual(
    buildSelectedCommitFiles(commitPreview, ["notes/Übersicht.md"]),
    ["notes/Übersicht.md"]
  );
  assert.equal(
    canConfirmCommit({
      preview: commitPreview,
      selectedPaths: defaultSelected,
      message: "Update files",
      running: false,
    }),
    true
  );
  assert.equal(
    canConfirmCommit({
      preview: commitPreview,
      selectedPaths: [],
      message: "Update files",
      running: false,
    }),
    false,
    "Commit button must be disabled with 0 selected files"
  );
  assert.equal(
    canConfirmCommit({
      preview: commitPreview,
      selectedPaths: defaultSelected,
      message: "   ",
      running: false,
    }),
    false,
    "Commit button must be disabled with empty/whitespace message"
  );
  assert.equal(
    canConfirmCommit({
      preview: commitBlocked,
      selectedPaths: ["README.md"],
      message: "Update",
      running: false,
    }),
    false,
    "Commit button must be disabled when preview.blocked is set"
  );

  // Real canConfirmPush (blocked with ahead > 0, ahead 0, running, null preview)
  assert.equal(
    canConfirmPush({ preview: pushPreview, running: false }),
    true
  );
  assert.equal(
    canConfirmPush({
      preview: { ...pushPreview, blocked: "detached", ahead: 2 },
      running: false,
    }),
    false,
    "canConfirmPush must return false when blocked is set even if ahead > 0"
  );
  assert.equal(
    canConfirmPush({
      preview: { ...pushPreview, blocked: null, ahead: 0 },
      running: false,
    }),
    false,
    "canConfirmPush must return false when ahead is 0"
  );
  assert.equal(
    canConfirmPush({ preview: pushBlocked, running: false }),
    false
  );
  assert.equal(
    canConfirmPush({ preview: pushPreview, running: true }),
    false,
    "canConfirmPush must return false while running"
  );
  assert.equal(
    canConfirmPush({ preview: null, running: false }),
    false,
    "canConfirmPush must return false when preview is null"
  );

  // Real formatPushRepoLabel: GitHub owner/repo or literal "origin", never raw non-GitHub URL
  assert.equal(
    formatPushRepoLabel("https://github.com/Some-Owner/shop"),
    "Some-Owner/shop"
  );
  assert.equal(formatPushRepoLabel(null), "origin");
  assert.equal(formatPushRepoLabel("https://gitlab.com/team/repo"), "origin");
  assert.equal(
    formatPushRepoLabel("https://user:secret@github.com/Some-Owner/shop"),
    "origin"
  );

  // Every Commit & Push blocked reason maps to an EN & DE string
  for (const reason of [
    "not_a_repo",
    "git_unreadable",
    "detached",
    "operation_in_progress",
    "already_staged",
    "identity_missing",
    "too_many_changes",
    "nothing_to_commit",
    "no_remote",
    "nothing_to_push",
  ]) {
    const mapped = getPublishBlockedReasonKey(reason);
    assert.ok(mapped, `Missing publish blocked reason mapping for ${reason}`);
    const matches = uiStringsSrc.match(
      new RegExp(`"${mapped.replaceAll(".", "\\.")}":`, "g")
    );
    assert.equal(
      matches?.length,
      2,
      `uiStrings.ts must define ${mapped} in EN and DE`
    );
  }

  // Commit state labels exist in EN & DE and never say "Geändert" alone
  for (const st of ["modified", "new", "deleted", "renamed"]) {
    const key = getCommitStateLabelKey(st);
    const matches = uiStringsSrc.match(
      new RegExp(`"${key.replaceAll(".", "\\.")}":`, "g")
    );
    assert.equal(matches?.length, 2, `uiStrings.ts must define ${key} in EN and DE`);
  }
  assert.equal(
    uiStringsSrc.includes('"publish.state.modified": "Geändert"'),
    false,
    "publish.state.modified must not use 'Geändert' alone"
  );

  // New step & publish UI strings exist in EN & DE
  for (const key of [
    "step.stage_files",
    "step.commit",
    "step.push",
    "projects.gitDirtyActionTooltip",
    "projects.gitNotPushed",
    "projects.gitNotPushedTooltip",
    "publish.commitTitle",
    "publish.pushTitle",
    "publish.suspiciousNote",
    "publish.leftOutNote",
    "publish.alreadyStagedHint",
    "publish.identityMissingHint",
    "publish.pushUpstreamNote",
    "publish.pushNonDefaultNote",
    "publish.pushDirtyNote",
    "publish.pushNowBtn",
    "publish.laterBtn",
    "publish.retryBtn",
    "publish.timedOutNote",
  ]) {
    const matches = uiStringsSrc.match(
      new RegExp(`"${key.replaceAll(".", "\\.")}":`, "g")
    );
    assert.equal(matches?.length, 2, `uiStrings.ts must define ${key} in EN and DE`);
  }

  // Structural safety checks: push and commit only ever run from their explicit button onClick
  const publishModalSrc = readFileSync(
    resolve(appRoot, "src/components/PublishModal.tsx"),
    "utf8"
  );
  const publishModalBody = publishModalSrc.slice(
    publishModalSrc.indexOf("export function PublishModal")
  );
  const confirmPushCalls = publishModalBody.match(/\bonConfirmPush\s*\(/g) || [];
  assert.equal(
    confirmPushCalls.length,
    2,
    `onConfirmPush( must appear exactly twice in PublishModal body (button and confirm shortcut), found ${confirmPushCalls.length}`
  );
  assert.ok(
    /if \(!isConfirmShortcutEvent\(e\)\) return;[\s\S]*?void onConfirmPush\(project\)/.test(
      publishModalBody
    ) && /const pushReady =\s*step === "push" &&\s*pushActionMode === "default" &&\s*canPush &&\s*pushResult === null;/.test(
      publishModalBody
    ),
    "The push shortcut must only run behind isConfirmShortcutEvent and pushReady (default mode, canPush, no result)"
  );
  assert.ok(
    /onClick=\{\(\)\s*=>\s*void onConfirmPush\(project\)\}\s*>\s*(?:<span>\s*)?\{getUiText\(\s*running\s*\?\s*"publish\.pushingBtn"\s*:\s*getPushPrimaryLabelKey\(pushError !== null\)/.test(
      publishModalBody
    ),
    "The single onConfirmPush( call in PublishModal must be inside the onClick of the push/retry button"
  );

  // Block 8f: Push error hints and retry primary button label
  assert.equal(
    getPushPrimaryLabelKey(false),
    "publish.pushNowBtn",
    "Without push error, push button must use publish.pushNowBtn"
  );
  assert.equal(
    getPushPrimaryLabelKey(true),
    "publish.retryBtn",
    "After push error, push button must use publish.retryBtn"
  );
  assert.equal(
    getPushErrorHintKey("push_hook_failed"),
    "publish.pushHint.hook_failed",
    "push_hook_failed must map to publish.pushHint.hook_failed"
  );
  assert.equal(
    getPushErrorHintKey("push_auth"),
    "publish.pushHint.auth",
    "push_auth without details must map to publish.pushHint.auth"
  );
  assert.equal(
    getPushErrorHintKey("push_auth", { reason: "other" }),
    "publish.pushHint.auth",
    "push_auth with another reason must map to publish.pushHint.auth"
  );
  assert.equal(
    getPushErrorHintKey("push_auth", "not-an-object"),
    "publish.pushHint.auth",
    "push_auth with non-object details must safely fall back to publish.pushHint.auth"
  );
  assert.equal(
    getPushErrorHintKey("push_auth", { reason: "repository_not_found" }),
    "publish.pushHint.repo_missing",
    "push_auth with reason repository_not_found must map to publish.pushHint.repo_missing"
  );
  // Whole-chain pass-through: BridgeError -> parsePublishBridgeError -> getPushErrorHintKey
  const parsedRepoMissing = parsePublishBridgeError(
    {
      code: "push_auth",
      message: "Sign-in or rights rejected",
      details: { reason: "repository_not_found", output: ["Repository not found."] },
    },
    "de",
    {
      getUiText: (k) => k,
      translateFallback: (e) => e.message,
    }
  );
  assert.equal(
    parsedRepoMissing.reason,
    "repository_not_found",
    "parsePublishBridgeError must pass details.reason through"
  );
  assert.equal(
    getPushErrorHintKey(parsedRepoMissing.code, {
      reason: parsedRepoMissing.reason,
    }),
    "publish.pushHint.repo_missing",
    "Whole chain BridgeError -> parsePublishBridgeError -> getPushErrorHintKey must yield publish.pushHint.repo_missing"
  );
  assert.equal(
    getPushErrorHintKey("push_rejected"),
    "publish.pushHint.rejected",
    "push_rejected must map to publish.pushHint.rejected"
  );
  assert.equal(
    getPushErrorHintKey("push_failed"),
    "publish.pushHint.generic",
    "push_failed must map to publish.pushHint.generic"
  );
  assert.equal(getPushErrorHintKey("unknown_code"), "publish.pushHint.generic");
  assert.equal(getPushErrorHintKey(null), "publish.pushHint.generic");
  for (const key of [
    "publish.pushHint.hook_failed",
    "publish.pushHint.repo_missing",
    "publish.pushHint.auth",
    "publish.pushHint.rejected",
    "publish.pushHint.generic",
    "githubRepo.resultEmptyExplanation",
  ]) {
    const matches = uiStringsSrc.match(
      new RegExp(`"${key.replaceAll(".", "\\.")}":`, "g")
    );
    assert.equal(matches?.length, 2, `uiStrings.ts must define ${key} in EN and DE`);
  }
  const repoMissingLines = uiStringsSrc
    .split("\n")
    .filter((l) => l.includes('"publish.pushHint.repo_missing"'))
    .join("\n");
  assert.equal(
    repoMissingLines.includes("`"),
    false,
    "publish.pushHint.repo_missing must not contain raw markdown backticks"
  );
  assert.ok(
    publishModalBody.includes('pushHintKey === "publish.pushHint.auth"') &&
      !publishModalBody.includes('pushError.code === "push_auth"') &&
      publishModalBody.includes("CMD_GH_AUTH_LOGIN") &&
      !publishModalBody.includes("git remote remove origin") &&
      publishModalBody.includes('pushActionMode === "repo_missing"') &&
      publishModalBody.includes("onUnlinkAndCreateRepo(project)"),
    "PublishModal must never show 'git remote remove origin', must gate remove-link button on repo_missing, and keep gh auth login copyable"
  );

  // Block 8i: unlink_remote + repository_not_found action mode & wiring
  assert.equal(mocks.app.unlink_remote_result?.unlinked, true);
  assert.ok(messages.en["project.push_repo_missing"]);
  assert.ok(messages.de["project.push_repo_missing"]);
  assert.ok(messages.en["error.remote_unlink_failed"]);
  assert.ok(messages.de["error.remote_unlink_failed"]);
  assert.ok(
    (mocks.app.error_examples || []).some(
      (e) => e.code === "remote_unlink_failed"
    ),
    "error_examples must include remote_unlink_failed"
  );

  assert.equal(getPushActionMode(null), "default");
  assert.equal(
    getPushActionMode({ code: "push_auth", reason: "repository_not_found" }),
    "repo_missing",
    "push_auth with repository_not_found must select repo_missing button set"
  );
  assert.equal(getPushActionMode({ code: "push_auth" }), "retry");
  assert.equal(
    getPushActionMode({ code: "push_auth", reason: "other" }),
    "retry"
  );
  assert.equal(getPushActionMode({ code: "push_rejected" }), "retry");
  assert.equal(getPushActionMode({ code: "push_hook_failed" }), "retry");
  assert.equal(getPushActionMode({ code: "push_failed" }), "retry");

  const parsedRepoMissingMsg = parsePublishBridgeError(
    {
      code: "push_auth",
      message: "raw",
      details: { reason: "repository_not_found" },
    },
    "de",
    {
      getUiText: (k) => k,
      translateFallback: (e) => e.message,
      tEngine: (k, _p, l) => messages[l][k],
    }
  );
  assert.equal(
    parsedRepoMissingMsg.message,
    messages.de["project.push_repo_missing"],
    "push_auth + repository_not_found must use project.push_repo_missing as main message"
  );

  for (const key of [
    "publish.closeBtn",
    "publish.unlinkAndCreateBtn",
    "publish.unlinkingBtn",
    "publish.repoMissingAccountException",
    "publish.closeStaysLocalNote",
  ]) {
    const matches = uiStringsSrc.match(
      new RegExp(`"${key.replaceAll(".", "\\.")}":`, "g")
    );
    assert.equal(matches?.length, 2, `uiStrings.ts must define ${key} in EN and DE`);
  }
  assert.ok(
    publishModalBody.includes('"publish.closeBtn"') &&
      publishModalBody.includes('"publish.closeStaysLocalNote"'),
    "PublishModal must use publish.closeBtn and publish.closeStaysLocalNote on push errors"
  );

  const appSrc8i = readFileSync(resolve(appRoot, "src/App.tsx"), "utf8");
  const unlinkStart = appSrc8i.indexOf("const handleUnlinkAndCreateRepo");
  const unlinkEnd = appSrc8i.indexOf("const handleFetchGithubPreview", unlinkStart);
  const unlinkBody = appSrc8i.slice(unlinkStart, unlinkEnd);
  assert.ok(
    unlinkBody.includes("requestUnlinkRemote(project.path)"),
    "handleUnlinkAndCreateRepo must call requestUnlinkRemote(project.path)"
  );
  assert.ok(
    unlinkBody.includes("setPublishModal(null)") &&
      unlinkBody.includes("setStatusReloadSignal") &&
      unlinkBody.includes("handleOpenCreateGithub(project)"),
    "handleUnlinkAndCreateRepo must close PublishModal, reload card status, and open GitHubRepoModal"
  );

  // Block 8j: tight wiring checks for (1)-(4)
  const pushFooterSlice = publishModalBody.slice(
    publishModalBody.indexOf(") : pushResult ? (")
  );
  assert.ok(
    publishModalBody.includes("const pushActionMode = getPushActionMode(pushError);"),
    "PublishModal must derive pushActionMode from getPushActionMode(pushError)"
  );
  assert.ok(
    /\{pushActionMode === "repo_missing" \? \([\s\S]*?onClick=\{\(\) => void onUnlinkAndCreateRepo\(project\)\}[\s\S]*?"publish\.unlinkAndCreateBtn"[\s\S]*?\) : \(/.test(
      pushFooterSlice
    ),
    "Push footer must render the 'Remove link and create' button bound to onUnlinkAndCreateRepo inside the pushActionMode === 'repo_missing' branch"
  );
  const publishUiValues = uiStringsSrc
    .split("\n")
    .map((l) => {
      const idx = l.indexOf('": "');
      return idx >= 0 ? l.slice(idx + 3) : "";
    })
    .join("\n");
  assert.equal(
    /Verknüpfung lösen|Löse Verknüpfung|Beim Lösen|\bUnlink(?:ing)?\b|sehen darf|cannot see it/i.test(
      publishUiValues
    ),
    false,
    "No visible UI string value may use old unlink or account-visibility wording"
  );
  assert.ok(
    /\{unlinkError && \([\s\S]*?className="blocking-banner"[\s\S]*?\{unlinkError\}[\s\S]*?\)\}/.test(
      publishModalBody
    ),
    "PublishModal must render the unlinkError blocking-banner from the unlinkError prop"
  );
  assert.ok(
    /pushActionMode === "default"\s*\?\s*"publish\.laterBtn"\s*:\s*"publish\.closeBtn"/.test(
      pushFooterSlice
    ),
    "Push footer secondary button must switch between publish.laterBtn (default) and publish.closeBtn (error) via pushActionMode"
  );
  const unlinkCatchSlice = unlinkBody.slice(unlinkBody.indexOf("} catch (err) {"));
  assert.ok(
    unlinkCatchSlice.includes("unlinkError: parsed.message"),
    "handleUnlinkAndCreateRepo catch branch must store unlinkError: parsed.message (not swallow it)"
  );
  const confirmCommitCalls =
    publishModalBody.match(/\bonConfirmCommit\s*\(/g) || [];
  assert.equal(
    confirmCommitCalls.length,
    2,
    `onConfirmCommit( must appear exactly twice in PublishModal body (button and confirm shortcut), found ${confirmCommitCalls.length}`
  );
  assert.ok(
    /onClick=\{\(\)\s*=>\s*void onConfirmCommit\(project,\s*selectedFiles,\s*message\.trim\(\)\)\s*\}\s*>\s*<span>\s*\{getUiText\(\s*running\s*\?\s*"publish\.committingBtn"\s*:\s*"publish\.commitBtn"/.test(
      publishModalBody
    ),
    "One onConfirmCommit( call in PublishModal must be inside the onClick of the Commit button"
  );
  assert.ok(
    /if \(!isConfirmShortcutEvent\(e\)\) return;[\s\S]*?void onConfirmCommit\(project, selectedFiles, message\.trim\(\)\)/.test(
      publishModalBody
    ) &&
      /const commitReady = step === "commit" && !isCommitDoneNoRemote && canCommit;/.test(
        publishModalBody
      ),
    "The commit shortcut must only run behind isConfirmShortcutEvent and commitReady (canCommit, not done)"
  );
  assert.ok(
    publishModalBody.includes("<textarea") &&
      publishModalBody.includes("maxLength={5000}"),
    "PublishModal commit message must be a multi-line textarea with maxLength 5000"
  );
  assert.ok(
    publishModalBody.includes('commitError?.code === "publish_blocked"'),
    "PublishModal must reload commit preview on publish_blocked"
  );

  const appSrcForPublish = readFileSync(
    resolve(appRoot, "src/App.tsx"),
    "utf8"
  );
  const reqPushCalls = appSrcForPublish.match(/\brequestPushProject\s*\(/g) || [];
  assert.equal(
    reqPushCalls.length,
    1,
    `requestPushProject( must be called only once in App.tsx (inside handleRunPushProject), found ${reqPushCalls.length}`
  );
  const handlePushStart = appSrcForPublish.indexOf("const handleRunPushProject");
  const handlePushEnd = appSrcForPublish.indexOf(
    "const handleOpenCreateGithub",
    handlePushStart
  );
  const handlePushBody = appSrcForPublish.slice(handlePushStart, handlePushEnd);
  assert.ok(
    handlePushBody.includes("requestPushProject("),
    "requestPushProject( must live inside handleRunPushProject in App.tsx"
  );
  const handlePushRefs =
    appSrcForPublish.match(/\bhandleRunPushProject\b/g) || [];
  assert.equal(
    handlePushRefs.length,
    2,
    `handleRunPushProject must only appear at its declaration and as onConfirmPush prop, found ${handlePushRefs.length}`
  );
  assert.ok(
    appSrcForPublish.includes("onConfirmPush={handleRunPushProject}"),
    "handleRunPushProject must only be passed as onConfirmPush"
  );
}

// 23. Create GitHub repository afterwards (Contract 5.13, Block 8b)
{
  // Error key repo_name_taken in messages.json (EN & DE) and error_examples
  assert.ok(messages.en["error.repo_name_taken"]);
  assert.ok(messages.de["error.repo_name_taken"]);
  const errCodes = (mocks.app.error_examples || []).map((e) => e.code);
  assert.ok(errCodes.includes("repo_name_taken"));

  // Mock shapes
  const ghPreview = mocks.app.project_github_preview;
  const ghBlocked = mocks.app.project_github_preview_blocked;
  const ghResult = mocks.app.create_github_repo_result;
  assert.equal(ghPreview.visibility, "private");
  assert.equal(ghPreview.blocked, null);
  assert.equal(ghBlocked.blocked, "gh_not_logged_in");
  assert.equal(ghResult.has_commits, true);

  // Entry logic: showCreateGithubButton ONLY when is_repo === true && has_remote === false
  assert.equal(
    showCreateGithubButton({
      is_repo: true,
      branch: "main",
      detached: false,
      dirty: false,
      github_url: null,
      has_remote: false,
      ahead: null,
    }),
    true
  );
  assert.equal(
    showCreateGithubButton({
      is_repo: true,
      branch: "main",
      detached: false,
      dirty: false,
      github_url: null,
      has_remote: null,
      ahead: null,
    }),
    false,
    "showCreateGithubButton must return false when has_remote is null"
  );
  assert.equal(
    showCreateGithubButton({
      is_repo: true,
      branch: "main",
      detached: false,
      dirty: false,
      github_url: "https://github.com/Some-Owner/shop",
      has_remote: true,
      ahead: 0,
    }),
    false
  );
  assert.equal(
    showCreateGithubButton({
      is_repo: false,
      branch: null,
      detached: null,
      dirty: null,
      github_url: null,
      has_remote: false,
      ahead: null,
    }),
    false
  );
  assert.equal(showCreateGithubButton(null), false);

  // Name validation rule
  assert.equal(isValidGithubRepoName("shop"), true);
  assert.equal(isValidGithubRepoName("my_repo-1.0"), true);
  assert.equal(isValidGithubRepoName(""), false);
  assert.equal(isValidGithubRepoName("."), false, "'.' must be rejected as repo name");
  assert.equal(isValidGithubRepoName(".."), false, "'..' must be rejected as repo name");
  assert.equal(isValidGithubRepoName("a".repeat(100)), true);
  assert.equal(isValidGithubRepoName("a".repeat(101)), false);
  assert.equal(isValidGithubRepoName("my repo"), false);
  assert.equal(isValidGithubRepoName("owner/repo"), false);

  // canConfirmCreateGithubRepo & buildCreateGithubRepoPayload
  assert.equal(
    canConfirmCreateGithubRepo({
      preview: ghPreview,
      repoName: "shop",
      visibility: "private",
      confirmPublic: false,
      description: "A small web shop",
      running: false,
    }),
    true
  );
  assert.equal(
    canConfirmCreateGithubRepo({
      preview: ghPreview,
      repoName: "shop",
      visibility: "public",
      confirmPublic: false,
      description: "",
      running: false,
    }),
    false,
    "Public visibility must require confirmPublic checkbox"
  );
  assert.equal(
    canConfirmCreateGithubRepo({
      preview: ghPreview,
      repoName: "shop",
      visibility: "public",
      confirmPublic: true,
      description: "",
      running: false,
    }),
    true
  );
  assert.equal(
    canConfirmCreateGithubRepo({
      preview: ghPreview,
      repoName: "..",
      visibility: "private",
      confirmPublic: false,
      description: "",
      running: false,
    }),
    false
  );
  assert.equal(
    canConfirmCreateGithubRepo({
      preview: ghBlocked,
      repoName: "shop",
      visibility: "private",
      confirmPublic: false,
      description: "",
      running: false,
    }),
    false
  );
  assert.equal(
    canConfirmCreateGithubRepo({
      preview: ghPreview,
      repoName: "shop",
      visibility: "private",
      confirmPublic: false,
      description: "x".repeat(351),
      running: false,
    }),
    false
  );
  assert.equal(
    isValidGithubDescription("Single line description"),
    true
  );
  assert.equal(
    isValidGithubDescription("Line 1\nLine 2"),
    false,
    "Description containing '\\n' must be rejected"
  );
  assert.equal(
    isValidGithubDescription("Line 1\rLine 2"),
    false,
    "Description containing '\\r' must be rejected"
  );
  assert.equal(
    canConfirmCreateGithubRepo({
      preview: ghPreview,
      repoName: "shop",
      visibility: "private",
      confirmPublic: false,
      description: "Line 1\nLine 2",
      running: false,
    }),
    false,
    "canConfirmCreateGithubRepo must return false when description contains a line break"
  );
  assert.equal(
    canConfirmCreateGithubRepo({
      preview: ghPreview,
      repoName: "shop",
      visibility: "private",
      confirmPublic: false,
      description: "Line 1\rLine 2",
      running: false,
    }),
    false,
    "canConfirmCreateGithubRepo must return false when description contains CR"
  );
  assert.throws(
    () =>
      buildCreateGithubRepoPayload({
        path: "/tmp/shop",
        repoName: "shop",
        visibility: "private",
        confirmPublic: false,
        description: "Line 1\nLine 2",
      }),
    "buildCreateGithubRepoPayload must reject description with line break"
  );
  assert.throws(
    () =>
      buildCreateGithubRepoPayload({
        path: "/tmp/shop",
        repoName: "shop",
        visibility: "private",
        confirmPublic: false,
        description: "Line 1\rLine 2",
      }),
    "buildCreateGithubRepoPayload must reject description with CR"
  );

  const privatePayload = buildCreateGithubRepoPayload({
    path: "/tmp/shop",
    repoName: "shop",
    visibility: "private",
    confirmPublic: true,
    description: "Demo",
  });
  assert.equal(
    "confirm_public" in privatePayload,
    false,
    "Private payload must NEVER include confirm_public"
  );
  const publicPayload = buildCreateGithubRepoPayload({
    path: "/tmp/shop",
    repoName: "shop",
    visibility: "public",
    confirmPublic: true,
    description: "",
  });
  assert.equal(publicPayload.confirm_public, true);

  // Blocked reasons & UI strings in EN & DE
  for (const reason of [
    "not_a_repo",
    "has_remote",
    "gh_missing",
    "gh_not_logged_in",
  ]) {
    const mapped = getGithubBlockedReasonKey(reason);
    assert.ok(mapped, `Missing github blocked reason mapping for ${reason}`);
    const matches = uiStringsSrc.match(
      new RegExp(`"${mapped.replaceAll(".", "\\.")}":`, "g")
    );
    assert.equal(matches?.length, 2, `uiStrings.ts must define ${mapped} in EN and DE`);
  }
  assert.ok(
    uiStringsSrc.includes("https://cli.github.com"),
    "gh_missing text must mention https://cli.github.com"
  );
  for (const key of [
    "step.create_repo",
    "projects.btnCreateGithub",
    "projects.btnCreateGithubTooltip",
    "githubRepo.title",
    "githubRepo.nameRule",
    "githubRepo.visibilityPrivate",
    "githubRepo.visibilityPublic",
    "githubRepo.publicWarning",
    "githubRepo.publicConfirm",
    "githubRepo.createBtn",
    "githubRepo.resultTitle",
    "githubRepo.resultOpenPush",
    "githubRepo.resultNeedFirstCommit",
    "githubRepo.nameTakenNote",
    "githubRepo.descriptionSingleLineHint",
  ]) {
    const matches = uiStringsSrc.match(
      new RegExp(`"${key.replaceAll(".", "\\.")}":`, "g")
    );
    assert.equal(matches?.length, 2, `uiStrings.ts must define ${key} in EN and DE`);
  }

  // Structural safety check: createGithubRepo only started from the button onClick
  const ghModalSrc = readFileSync(
    resolve(appRoot, "src/components/GitHubRepoModal.tsx"),
    "utf8"
  );
  const ghModalBody = ghModalSrc.slice(
    ghModalSrc.indexOf("export function GitHubRepoModal")
  );
  const confirmCreateCalls = ghModalBody.match(/\bonConfirmCreate\s*\(/g) || [];
  assert.equal(
    confirmCreateCalls.length,
    1,
    `onConfirmCreate( must appear exactly once in GitHubRepoModal body, found ${confirmCreateCalls.length}`
  );
  assert.ok(
    /onClick=\{\(\)\s*=>\s*void onConfirmCreate\(/.test(ghModalBody),
    "The single onConfirmCreate( call in GitHubRepoModal must be inside the create button onClick"
  );
  assert.equal(
    ghModalBody.includes("<textarea"),
    false,
    "GitHubRepoModal description must be a single-line input, not a textarea"
  );
  assert.ok(
    /\{result\.has_commits\s*\?\s*\([\s\S]*?githubRepo\.resultEmptyExplanation[\s\S]*?\)\s*:\s*\([\s\S]*?githubRepo\.resultNeedFirstCommit[\s\S]*?\)\}/.test(
      ghModalBody
    ),
    "GitHubRepoModal must show githubRepo.resultEmptyExplanation ONLY when result.has_commits is true, and resultNeedFirstCommit when false"
  );
  const appSrcForGh = readFileSync(resolve(appRoot, "src/App.tsx"), "utf8");
  const reqGhCalls = appSrcForGh.match(/\brequestCreateGithubRepo\s*\(/g) || [];
  assert.equal(
    reqGhCalls.length,
    1,
    `requestCreateGithubRepo( must be called only once in App.tsx, found ${reqGhCalls.length}`
  );
  const handleGhRefs =
    appSrcForGh.match(/\bhandleRunCreateGithubRepo\b/g) || [];
  assert.equal(
    handleGhRefs.length,
    2,
    `handleRunCreateGithubRepo must only appear at its declaration and as onConfirmCreate prop, found ${handleGhRefs.length}`
  );
  assert.ok(
    appSrcForGh.includes("onConfirmCreate={handleRunCreateGithubRepo}"),
    "handleRunCreateGithubRepo must only be passed as onConfirmCreate"
  );
}

// 24. Plain Git folders without Rib manifest (manifest_state: "none", Block 8d)
{
  const capsOk = getProjectCardCapabilities({
    manifest_state: "ok",
    template_changed: true,
  });
  assert.deepEqual(capsOk, {
    showManifestWarning: null,
    showNonRibNote: false,
    showRibButtons: true,
    showTemplateBadge: true,
    allowStart: true,
    allowGitActions: true,
    allowHideAndRemove: true,
  });

  const capsNone = getProjectCardCapabilities({
    manifest_state: "none",
    template_changed: null,
  });
  assert.equal(
    capsNone.showManifestWarning,
    null,
    "manifest_state 'none' must NOT show an unreadable/newer_schema warning"
  );
  assert.equal(
    capsNone.showNonRibNote,
    true,
    "manifest_state 'none' must show the calm non-Rib note"
  );
  assert.equal(
    capsNone.showRibButtons,
    false,
    "manifest_state 'none' must hide Refit and setup-restart buttons"
  );
  assert.equal(
    capsNone.showTemplateBadge,
    false,
    "manifest_state 'none' must never show template-changed badge"
  );
  assert.equal(
    capsNone.allowGitActions,
    true,
    "manifest_state 'none' must keep Commit, Push and Create on GitHub available"
  );
  assert.equal(capsNone.allowStart, true);
  assert.equal(capsNone.allowHideAndRemove, true);

  // Even if template_changed were true on 'none', badge must stay false
  assert.equal(
    getProjectCardCapabilities({
      manifest_state: "none",
      template_changed: true,
    }).showTemplateBadge,
    false
  );

  const capsUnreadable = getProjectCardCapabilities({
    manifest_state: "unreadable",
    template_changed: null,
  });
  assert.equal(capsUnreadable.showManifestWarning, "unreadable");
  assert.equal(capsUnreadable.showNonRibNote, false);
  assert.equal(capsUnreadable.showRibButtons, true);
  assert.equal(capsUnreadable.allowGitActions, true);

  const capsNewer = getProjectCardCapabilities({
    manifest_state: "newer_schema",
    template_changed: null,
  });
  assert.equal(capsNewer.showManifestWarning, "newer_schema");
  assert.equal(capsNewer.showNonRibNote, false);
  assert.equal(capsNewer.showRibButtons, true);
  assert.equal(capsNewer.allowGitActions, true);

  assert.equal(
    canOpenRefitForProject({ manifest_state: "none" }, false),
    false,
    "canOpenRefitForProject must return false for manifest_state 'none'"
  );
  assert.deepEqual(
    buildProjectCardChips(
      {
        manifest_state: "none",
        ecosystems: [],
        frontend_framework: null,
        addons: [],
        frontend_addons: [],
        extras: [],
      },
      {
        python: "Python",
        frontend: "Frontend",
        frameworks: {},
        addons: {},
        frontendAddons: {},
        extras: { ci: "CI", dockerfile: "Docker", agents_md: "AGENTS.md" },
      }
    ),
    []
  );

  for (const key of ["projects.nonRibNote", "projects.addBtnTooltip"]) {
    const matches = uiStringsSrc.match(
      new RegExp(`"${key.replaceAll(".", "\\.")}":`, "g")
    );
    assert.equal(matches?.length, 2, `uiStrings.ts must define ${key} in EN and DE`);
  }
  assert.ok(
    uiStringsSrc.includes("Kein Rib-Projekt (nur Starten und Git)") &&
      uiStringsSrc.includes("Not a Rib project (start and Git only)"),
    "projects.nonRibNote must have the calm EN/DE text"
  );

  const myProjSrc = readFileSync(
    resolve(appRoot, "src/components/MyProjectsView.tsx"),
    "utf8"
  );
  assert.ok(
    myProjSrc.includes("getProjectCardCapabilities(project)") &&
      myProjSrc.includes("cardCaps.showNonRibNote") &&
      myProjSrc.includes("cardCaps.allowGitActions") &&
      myProjSrc.includes("buildCardActionSections("),
    "MyProjectsView must drive card actions, warning, non-Rib note, and Git actions via getProjectCardCapabilities and buildCardActionSections"
  );
  assert.ok(
    myProjSrc.includes('case "compare_template":') &&
      myProjSrc.includes("onCompareTemplate(project);") &&
      myProjSrc.includes('case "add_options":') &&
      myProjSrc.includes("onOpenAddOptions(project);") &&
      myProjSrc.includes('case "restart_setup":') &&
      myProjSrc.includes("void handleRestartClick(project);"),
    "Rib-only actions must be routed through the Actions menu built by buildCardActionSections"
  );

  // Localized add_project error (project.not_a_git_folder for no_manifest, catalog fallback otherwise)
  assert.ok(messages.en["project.not_a_git_folder"]);
  assert.ok(messages.de["project.not_a_git_folder"]);
  const mockTranslators = {
    tEngine: (key, _params, l) => messages[l][key],
    translateFallback: (e, l) => messages[l][`error.${e.code}`] ?? e.message,
  };
  const noManifestErr = {
    code: "not_a_rib_project",
    message: "English engine fallback",
    details: { reason: "no_manifest" },
  };
  assert.equal(
    formatAddProjectError(noManifestErr, "en", mockTranslators),
    messages.en["project.not_a_git_folder"],
    "no_manifest must resolve to EN project.not_a_git_folder"
  );
  assert.equal(
    formatAddProjectError(noManifestErr, "de", mockTranslators),
    messages.de["project.not_a_git_folder"],
    "no_manifest must resolve to DE project.not_a_git_folder (not English err.message)"
  );
  const unreadableErr = {
    code: "not_a_rib_project",
    message: "English engine fallback",
    details: { reason: "manifest_unreadable" },
  };
  assert.equal(
    formatAddProjectError(unreadableErr, "en", mockTranslators),
    messages.en["error.not_a_rib_project"]
  );
  assert.equal(
    formatAddProjectError(unreadableErr, "de", mockTranslators),
    messages.de["error.not_a_rib_project"]
  );

  // Block 8h: App.tsx formatPublishError wiring, unused keys removed, description >350 hint, clipboard helper
  const appSrc8h = readFileSync(resolve(appRoot, "src/App.tsx"), "utf8");
  const fmtStart = appSrc8h.indexOf("const formatPublishError = useCallback");
  const fmtEnd = appSrc8h.indexOf("const handleOpenCommit =", fmtStart);
  const fmtBody = appSrc8h.slice(fmtStart, fmtEnd);
  assert.ok(
    fmtBody.includes("parsePublishBridgeError("),
    "formatPublishError in App.tsx must call parsePublishBridgeError( so details.reason is preserved"
  );
  const pubModal8h = readFileSync(
    resolve(appRoot, "src/components/PublishModal.tsx"),
    "utf8"
  );
  assert.ok(
    pubModal8h.includes("getPushErrorHintKey(pushError.code, { reason: pushError.reason })"),
    "PublishModal must pass pushError.reason into getPushErrorHintKey"
  );

  assert.equal(
    uiStringsSrc.includes('"projects.noDefaultAppsHint"'),
    false,
    "Unused key projects.noDefaultAppsHint must be removed from uiStrings.ts"
  );
  assert.equal(
    uiStringsSrc.includes('"projects.gitDirtyTooltip"'),
    false,
    "Unused key projects.gitDirtyTooltip must be removed from uiStrings.ts"
  );

  assert.equal(getGithubDescriptionErrorKey("Short valid description"), null);
  assert.equal(
    getGithubDescriptionErrorKey("x".repeat(350)),
    null
  );
  assert.equal(
    getGithubDescriptionErrorKey("x".repeat(351)),
    "githubRepo.descriptionTooLongHint",
    "Description longer than 350 characters must return githubRepo.descriptionTooLongHint"
  );
  assert.equal(
    getGithubDescriptionErrorKey("Line 1\nLine 2"),
    "githubRepo.descriptionSingleLineHint"
  );
  for (const key of [
    "githubRepo.descriptionTooLongHint",
    "publish.copyFailedNote",
  ]) {
    const matches = uiStringsSrc.match(
      new RegExp(`"${key.replaceAll(".", "\\.")}":`, "g")
    );
    assert.equal(matches?.length, 2, `uiStrings.ts must define ${key} in EN and DE`);
  }

  // Clipboard helper tests: success, rejection, missing navigator.clipboard
  let copiedValue = null;
  assert.equal(
    await copyTextToClipboard("gh auth login", {
      clipboard: {
        writeText: async (v) => {
          copiedValue = v;
        },
      },
    }),
    true,
    "copyTextToClipboard must return true on success"
  );
  assert.equal(copiedValue, "gh auth login");
  assert.equal(
    await copyTextToClipboard("gh auth login", {
      clipboard: {
        writeText: async () => {
          throw new Error("denied");
        },
      },
    }),
    false,
    "copyTextToClipboard must return false on rejection"
  );
  assert.equal(
    await copyTextToClipboard("gh auth login", {}),
    false,
    "copyTextToClipboard must return false when navigator.clipboard is missing"
  );
  assert.equal(
    await copyTextToClipboard("gh auth login", undefined),
    false
  );
}

// 25. Desktop app (Tauri) part (Contract 1.8, 0.14.0, Block 9)
{
  // Message keys in messages.json (EN & DE)
  for (const key of [
    "draft.desktop_needs_frontend",
    "draft.option_needs_desktop",
    "draft.desktop_identifier_invalid",
    "label.desktop",
    "desktop.ok",
    "desktop.rust_missing",
    "desktop.rust_too_old",
    "desktop.xcode_missing",
    "desktop.system_missing",
    "desktop.system_unchecked",
  ]) {
    assert.ok(messages.en[key], `Missing en message key: ${key}`);
    assert.ok(messages.de[key], `Missing de message key: ${key}`);
  }

  // get_options.desktop & all 6 desktop review mocks
  assert.ok(mocks.app.get_options.desktop?.rust_min);
  for (const scenario of [
    "check_draft_desktop",
    "check_draft_desktop_rust_missing",
    "check_draft_desktop_rust_too_old",
    "check_draft_desktop_xcode_missing",
    "check_draft_desktop_system_missing",
    "check_draft_desktop_unchecked",
  ]) {
    const resp = mocks.app[scenario];
    assert.ok(resp && Array.isArray(resp.items), `Missing mock ${scenario}`);
    const desktopItem = resp.items.find((i) => i.id === "desktop");
    assert.ok(desktopItem, `${scenario} must contain a desktop review item`);
    assert.ok(messages.en[desktopItem.key], `Missing key ${desktopItem.key}`);
  }

  // Real desktop selection rules (ecosystems.ts)
  assert.equal(canSelectDesktopEcosystem([]), false);
  assert.equal(canSelectDesktopEcosystem(["python"]), false);
  assert.equal(canSelectDesktopEcosystem(["frontend"]), true);
  assert.equal(canSelectDesktopEcosystem(["python", "frontend"]), true);
  assert.deepEqual(
    normalizeEcosystems(["desktop"]),
    [],
    "desktop without frontend must be stripped by normalizeEcosystems"
  );
  assert.deepEqual(
    normalizeEcosystems(["desktop", "frontend", "python"]),
    ["python", "frontend", "desktop"]
  );

  const emptyDraftForDesktop = {
    ecosystems: [],
    based_on_preset: null,
    project_name: "Mein Tool",
    readme_intro: "",
    template_options: {
      python_version: null,
      addons: [],
      ci: false,
      dockerfile: false,
      agents_md: false,
      precommit: false,
      frontend_framework: null,
      frontend_addons: [],
      desktop_identifier: null,
    },
    catalog_packages: [],
    extra_packages: [],
    suggested_extra_packages: [],
    folders: [],
    github: {
      create: false,
      repo_name: "",
      visibility: "private",
      license: null,
      description: "",
      push: true,
    },
    docker_build: false,
    docker_push: [],
    docker_hub_user: "",
    apps_to_open: [],
  };

  // Trying to toggle desktop ON without frontend must be refused
  const refusedDesktop = toggleEcosystemInDraft(
    emptyDraftForDesktop,
    "desktop",
    "3.12",
    "react"
  );
  assert.equal(
    hasDesktopEcosystem(refusedDesktop),
    false,
    "Desktop must not be selectable without Frontend"
  );

  // Turning Frontend ON -> Desktop ON -> Frontend OFF must also deselect Desktop and clear desktop_identifier
  const withFrontend = toggleEcosystemInDraft(
    emptyDraftForDesktop,
    "frontend",
    "3.12",
    "react"
  );
  const withDesktop = toggleEcosystemInDraft(
    withFrontend,
    "desktop",
    "3.12",
    "react"
  );
  assert.deepEqual(withDesktop.ecosystems, ["frontend", "desktop"]);
  const withDesktopCustomId = {
    ...withDesktop,
    template_options: {
      ...withDesktop.template_options,
      desktop_identifier: "de.andy.mein-tool",
    },
  };
  const afterFrontendOff = toggleEcosystemInDraft(
    withDesktopCustomId,
    "frontend",
    "3.12",
    "react"
  );
  assert.deepEqual(
    afterFrontendOff.ecosystems,
    [],
    "Deselecting Frontend must also deselect Desktop"
  );
  assert.equal(afterFrontendOff.template_options.desktop_identifier, null);

  // Real desktop identifier validation & derivation (contract 1.8)
  assert.equal(isValidDesktopIdentifier(null), true);
  assert.equal(isValidDesktopIdentifier(""), true);
  assert.equal(isValidDesktopIdentifier("   "), true);
  assert.equal(isValidDesktopIdentifier("com.example.my-app"), true);
  assert.equal(isValidDesktopIdentifier("de.rib.app-2026"), true);
  assert.equal(
    isValidDesktopIdentifier("com.tauri.dev"),
    false,
    "com.tauri.dev must be rejected"
  );
  assert.equal(
    isValidDesktopIdentifier("singlepart"),
    false,
    "Identifier with fewer than two dot-separated parts must be rejected"
  );
  assert.equal(
    isValidDesktopIdentifier("Com.Example.App"),
    false,
    "Uppercase letters in identifier must be rejected"
  );
  assert.equal(
    isValidDesktopIdentifier("com.1example.app"),
    false,
    "Part starting with digit must be rejected"
  );
  assert.equal(
    isValidDesktopIdentifier("com.example.app-"),
    false,
    "Part ending with hyphen must be rejected"
  );
  assert.equal(
    isValidDesktopIdentifier(`com.example.${"a".repeat(90)}`),
    false,
    "Identifier over 100 characters must be rejected"
  );
  assert.equal(deriveDesktopIdentifier("Mein Tool"), "com.example.mein-tool");
  assert.equal(deriveDesktopIdentifier(""), "");
  assert.equal(normalizeDesktopIdentifierForEngine(""), null);
  assert.equal(normalizeDesktopIdentifierForEngine("   "), null);
  assert.equal(
    normalizeDesktopIdentifierForEngine(" de.andy.tool "),
    "de.andy.tool"
  );

  // Invalid identifier blocks sending draft; empty identifier is sanitized to null (never "")
  assert.equal(
    canSendDraftToEngine({
      ...withDesktop,
      template_options: {
        ...withDesktop.template_options,
        desktop_identifier: "com.tauri.dev",
      },
    }),
    false,
    "canSendDraftToEngine must return false when desktop_identifier is invalid"
  );
  const sanitizedEmptyId = sanitizeDraftForEngine({
    ...withDesktop,
    template_options: {
      ...withDesktop.template_options,
      desktop_identifier: "   ",
    },
  });
  assert.equal(
    sanitizedEmptyId.template_options.desktop_identifier,
    null,
    "sanitizeDraftForEngine must send null, never an empty string, for desktop_identifier"
  );

  // Real polling (dockerPoll.ts): all 4 error keys trigger polling; ok and warning do NOT
  assert.equal(
    realIsBlockedByOutsideFix(mocks.app.check_draft_desktop_rust_missing),
    true,
    "desktop.rust_missing must trigger auto-recheck polling"
  );
  assert.equal(
    realIsBlockedByOutsideFix(mocks.app.check_draft_desktop_rust_too_old),
    true,
    "desktop.rust_too_old must trigger auto-recheck polling"
  );
  assert.equal(
    realIsBlockedByOutsideFix(mocks.app.check_draft_desktop_xcode_missing),
    true,
    "desktop.xcode_missing must trigger auto-recheck polling"
  );
  assert.equal(
    realIsBlockedByOutsideFix(mocks.app.check_draft_desktop_system_missing),
    true,
    "desktop.system_missing must trigger auto-recheck polling"
  );
  assert.equal(
    realIsBlockedByOutsideFix(mocks.app.check_draft_desktop),
    false,
    "desktop.ok must NOT trigger polling"
  );
  assert.equal(
    realIsBlockedByOutsideFix(mocks.app.check_draft_desktop_unchecked),
    false,
    "Warning desktop.system_unchecked must NOT block or trigger polling"
  );

  // Real reopenSteps.ts: verify_desktop is reopenable and in folder-created set
  assert.equal(
    REOPENABLE_STEPS.has("verify_desktop"),
    true,
    "REOPENABLE_STEPS must include verify_desktop"
  );
  assert.equal(
    FOLDER_CREATED_REOPENABLE_STEPS.has("verify_desktop"),
    true,
    "FOLDER_CREATED_REOPENABLE_STEPS must include verify_desktop"
  );
  assert.equal(REOPENABLE_STEPS.has("create_github_repo"), false);
  assert.equal(REOPENABLE_STEPS.has("push_initial_commit"), false);

  // project_as_draft with desktop: keeps desktop ecosystem, leaves desktop_identifier null
  const appliedDesktop = applyProjectEquipmentToDraft(
    {
      ecosystems: ["frontend", "desktop"],
      template_options: {
        python_version: null,
        addons: [],
        ci: true,
        dockerfile: false,
        agents_md: true,
        precommit: false,
        frontend_framework: "vue",
        frontend_addons: ["tailwind"],
      },
      catalog_packages: [],
      extra_packages: [],
      folders: [],
    },
    emptyDraftForDesktop,
    mocks.app.get_options
  );
  assert.deepEqual(appliedDesktop.ecosystems, ["frontend", "desktop"]);
  assert.equal(
    appliedDesktop.template_options.desktop_identifier,
    null,
    "project_as_draft must leave desktop_identifier null so it is derived from the new name"
  );

  // New Block 9 & Block 10 UI strings exist in EN and DE; removed strings are gone
  for (const key of [
    "step.verify_desktop",
    "run.quietHint.desktop",
    "run.desktopStartTitle",
    "projects.chipDesktop",
    "sec1.partDesktop",
    "sec1.partDesktopNeedsFrontend",
    "sec1.partDesktopRustMin",
    "sec1.desktopIdentifier",
    "sec1.desktopIdentifierHint",
    "sec1.desktopPythonNote",
    "sec2.optCiHintNoDesktop",
  ]) {
    const matches = uiStringsSrc.match(
      new RegExp(`"${key.replaceAll(".", "\\.")}":`, "g")
    );
    assert.equal(matches?.length, 2, `uiStrings.ts must define ${key} in EN and DE`);
  }
  assert.equal(
    uiStringsSrc.includes('"run.desktopStartInFrontend"') ||
      uiStringsSrc.includes('"run.desktopStartInRoot"'),
    false,
    "Unused keys run.desktopStartInFrontend and run.desktopStartInRoot must be removed"
  );

  // Verify mockBridge.ts includes verify_desktop (13 steps)
  const mockBridgeSrc9 = readFileSync(
    resolve(appRoot, "src/engine/mockBridge.ts"),
    "utf8"
  );
  assert.ok(
    mockBridgeSrc9.includes('step: "verify_desktop"'),
    "mockBridge.ts must include verify_desktop in its 13-step runs"
  );

  // Block 10: Desktop chip, full terminal command + quoting, resetDraftForNextProject
  const chipLabels10 = {
    python: "Python",
    frontend: "Frontend",
    desktop: "Desktop",
    frameworks: { react: "React", vue: "Vue", svelte: "Svelte" },
    addons: { mcp_server: "MCP-Server" },
    frontendAddons: { tailwind: "Tailwind" },
    extras: { ci: "CI", dockerfile: "Docker", agents_md: "AGENTS.md" },
  };
  assert.deepEqual(
    buildProjectCardChips(
      {
        manifest_state: "ok",
        ecosystems: ["frontend", "desktop"],
        frontend_framework: "react",
        addons: [],
        frontend_addons: [],
        extras: [],
      },
      chipLabels10
    ),
    ["React", "Desktop"],
    "['frontend', 'desktop'] must show both Frontend/framework and Desktop chips"
  );
  assert.deepEqual(
    buildProjectCardChips(
      {
        manifest_state: "ok",
        ecosystems: ["frontend"],
        frontend_framework: "react",
        addons: [],
        frontend_addons: [],
        extras: [],
      },
      chipLabels10
    ),
    ["React"],
    "['frontend'] without desktop must NOT show a Desktop chip"
  );

  // quoteShellPath & buildDesktopStartCommand
  assert.equal(
    buildDesktopStartCommand("~/Developer/rib-tests/desktop-test2", false),
    "cd ~/Developer/rib-tests/desktop-test2 && npm run tauri dev",
    "Simple ~ path without spaces must stay unquoted and without /frontend when Python is off"
  );
  assert.equal(
    buildDesktopStartCommand("~/Developer/rib-tests/desktop-test2", true),
    "cd ~/Developer/rib-tests/desktop-test2/frontend && npm run tauri dev",
    "/frontend must be appended when Python is also selected"
  );
  assert.equal(
    buildDesktopStartCommand("/tmp/my projects/app", false),
    "cd '/tmp/my projects/app' && npm run tauri dev",
    "Path with space must be single-quoted"
  );
  assert.equal(
    buildDesktopStartCommand("~/Developer/my projects/app", false),
    "cd ~/'Developer/my projects/app' && npm run tauri dev",
    "~ path with space must keep ~ unquoted and single-quote the rest"
  );
  assert.equal(
    quoteShellPath("/tmp/o'reilly/app"),
    "'/tmp/o'\\''reilly/app'",
    "Single quote inside path must be escaped as '\\''"
  );

  // ConsoleDrawer shows desktop command box BEFORE project path (above the fold at 1280x800)
  const consoleSrc10 = readFileSync(
    resolve(appRoot, "src/components/ConsoleDrawer.tsx"),
    "utf8"
  );
  assert.ok(
    consoleSrc10.indexOf("console-desktop-start-box") > 0 &&
      consoleSrc10.indexOf("console-desktop-start-box") <
        consoleSrc10.indexOf('getUiText("run.projectPath"'),
    "ConsoleDrawer must render the desktop command box before projectPath so it is visible without scrolling"
  );

  // resetDraftForNextProject (Task 6)
  const completedDraft = {
    ecosystems: ["python", "frontend", "desktop"],
    based_on_preset: "custom-1",
    project_name: "desktop-test2",
    readme_intro: "Old description",
    template_options: {
      python_version: "3.12",
      addons: ["mcp_server"],
      ci: true,
      dockerfile: true,
      agents_md: true,
      precommit: true,
      frontend_framework: "svelte",
      frontend_addons: ["tailwind"],
      desktop_identifier: "com.example.desktop-test2",
    },
    catalog_packages: ["pydantic"],
    extra_packages: ["rich"],
    suggested_extra_packages: [],
    folders: ["data"],
    github: {
      create: true,
      repo_name: "desktop-test2",
      visibility: "private",
      license: "MIT",
      description: "Old repo desc",
      push: true,
    },
    docker_build: true,
    docker_push: ["ghcr"],
    docker_hub_user: "myuser",
    apps_to_open: ["warp", "editor"],
  };
  const nextDraft = resetDraftForNextProject(completedDraft);
  assert.equal(
    nextDraft.project_name,
    "",
    "After completed run, project_name must be cleared to empty string"
  );
  assert.equal(nextDraft.readme_intro, "");
  assert.equal(
    nextDraft.template_options.desktop_identifier,
    null,
    "After completed run, desktop_identifier must be reset to null"
  );
  assert.equal(nextDraft.github.repo_name, "");
  assert.equal(nextDraft.github.description, "");
  assert.deepEqual(nextDraft.ecosystems, ["python", "frontend", "desktop"]);
  assert.equal(nextDraft.template_options.frontend_framework, "svelte");
  assert.deepEqual(nextDraft.template_options.addons, ["mcp_server"]);
  assert.deepEqual(nextDraft.template_options.frontend_addons, ["tailwind"]);
  assert.deepEqual(nextDraft.catalog_packages, ["pydantic"]);
  assert.deepEqual(nextDraft.extra_packages, ["rich"]);
  assert.deepEqual(nextDraft.folders, ["data"]);
  assert.equal(nextDraft.github.create, true);
  assert.equal(nextDraft.github.license, null);
  assert.equal(nextDraft.docker_build, true);
  assert.deepEqual(nextDraft.apps_to_open, ["warp", "editor"]);

  const appSrc10 = readFileSync(resolve(appRoot, "src/App.tsx"), "utf8");
  const backStart = appSrc10.indexOf("function handleBackToReview()");
  const backEnd = appSrc10.indexOf("async function handleSaveDraft", backStart);
  const backBody = appSrc10.slice(backStart, backEnd);
  assert.ok(
    backBody.includes("resetDraftForNextProject("),
    "handleBackToReview must call resetDraftForNextProject after a completed run"
  );
}

// =========================================================================
// Block 11: Help window (help_content.json + helpLogic) & card description
// =========================================================================
{
  const helpContent = JSON.parse(
    readFileSync(resolve(appRoot, "src/data/help_content.json"), "utf8")
  );
  const helpErrors = validateHelpContent(helpContent);
  assert.deepEqual(
    helpErrors,
    [],
    `help_content.json failed validation:\n${helpErrors.join("\n")}`
  );

  // helpLogic unit tests
  const deContent = selectHelpLanguage(helpContent, "de");
  const enContent = selectHelpLanguage(helpContent, "en");
  const fallbackContent = selectHelpLanguage(helpContent, "fr");
  assert.strictEqual(deContent, helpContent.de);
  assert.strictEqual(enContent, helpContent.en);
  assert.strictEqual(
    fallbackContent,
    helpContent.en,
    "Unknown language must fall back to en"
  );

  const initialOpen = createInitialOpenHelpBlocks(deContent.blocks);
  assert.equal(initialOpen.size, 1, "Only the first help block starts open");
  assert.ok(
    initialOpen.has(deContent.blocks[0].id),
    "First help block must be open by default"
  );
  assert.equal(createInitialOpenHelpBlocks([]).size, 0);

  const secondId = deContent.blocks[1].id;
  const afterOpenSecond = toggleHelpBlock(initialOpen, secondId);
  assert.ok(
    afterOpenSecond.has(deContent.blocks[0].id) && afterOpenSecond.has(secondId),
    "Toggling a second block must allow several blocks to be open"
  );
  const afterCloseFirst = toggleHelpBlock(
    afterOpenSecond,
    deContent.blocks[0].id
  );
  assert.ok(
    !afterCloseFirst.has(deContent.blocks[0].id) && afterCloseFirst.has(secondId),
    "Toggling an open block must close only that block"
  );

  const thirdId = deContent.blocks[2].id;
  const afterRelated = openHelpBlock(afterCloseFirst, thirdId);
  assert.ok(
    afterRelated.has(secondId) && afterRelated.has(thirdId),
    "Opening a related block must open the target and close nothing else"
  );

  const relatedForFirst = resolveRelatedHelpBlocks(
    deContent.blocks[0],
    deContent.blocks
  );
  assert.equal(relatedForFirst.length, deContent.blocks[0].related.length);
  assert.equal(relatedForFirst[0].id, deContent.blocks[0].related[0]);

  // Card short description data path tests
  assert.equal(
    formatProjectDescription("Kleiner Shop mit Warenkorb"),
    "Kleiner Shop mit Warenkorb"
  );
  assert.equal(formatProjectDescription(""), null);
  assert.equal(formatProjectDescription("   "), null);
  assert.equal(formatProjectDescription(null), null);
  assert.equal(formatProjectDescription(undefined), null);
  const longDesc = "A".repeat(350);
  assert.equal(formatProjectDescription(longDesc), longDesc);
  assert.equal(formatProjectDescription(longDesc).length, 350);

  // Mock list_projects carries description on entries (2 non-empty, others empty)
  const mockProjects = mocks.app.list_projects.projects;
  assert.ok(
    mockProjects.every((p) => typeof p.description === "string"),
    "Every mock list_projects entry must carry a string description"
  );
  assert.ok(
    mockProjects.filter((p) => p.description.length > 0).length >= 2,
    "At least two mock projects must have a non-empty description"
  );
  assert.ok(
    mockProjects.some((p) => p.description === ""),
    "At least one mock project must have an empty description"
  );

  // Wiring checks for HelpModal, App.tsx and MyProjectsView.tsx
  const helpModalSrc = readFileSync(
    resolve(appRoot, "src/components/HelpModal.tsx"),
    "utf8"
  );
  assert.ok(
    helpModalSrc.includes('from "../data/help_content.json"'),
    "HelpModal must import app/src/data/help_content.json"
  );
  assert.ok(
    helpModalSrc.includes('from "../../package.json"'),
    "HelpModal must read app version from package.json"
  );
  assert.ok(
    helpModalSrc.includes('aria-modal="true"'),
    "HelpModal must set aria-modal='true'"
  );
  assert.ok(
    helpModalSrc.includes("aria-expanded={isOpen}"),
    "HelpModal accordion trigger must set aria-expanded"
  );
  assert.ok(
    helpModalSrc.includes('"Escape"'),
    "HelpModal must close on Escape"
  );
  assert.ok(
    !helpModalSrc.includes("dangerouslySetInnerHTML"),
    "HelpModal must never render raw HTML"
  );

  const appSrc11 = readFileSync(resolve(appRoot, "src/App.tsx"), "utf8");
  assert.ok(
    appSrc11.includes('"header.help"') && appSrc11.includes("<HelpModal"),
    "App.tsx must wire the header Help button and HelpModal"
  );

  const myProjectsSrc11 = readFileSync(
    resolve(appRoot, "src/components/MyProjectsView.tsx"),
    "utf8"
  );
  assert.ok(
    myProjectsSrc11.includes("formatProjectDescription(project.description)") &&
      myProjectsSrc11.includes('className="project-card-description"') &&
      myProjectsSrc11.includes("title={shortDescription}"),
    "MyProjectsView must render shortDescription with title tooltip"
  );
  assert.ok(
    !myProjectsSrc11.includes("dangerouslySetInnerHTML"),
    "MyProjectsView must never render description as raw HTML"
  );
}

// =========================================================================
// Block 12: upload the Docker images of a listed project (5.15)
// =========================================================================
{
  const mock12 = JSON.parse(
    readFileSync(resolve(appRoot, "src/data/mock_responses.json"), "utf8")
  ).app;
  const ready = mock12.project_docker_preview;
  const blockedMock = mock12.project_docker_preview_blocked;

  // Button visibility
  assert.strictEqual(
    shouldShowDockerUpload({ manifest_state: "ok", extras: ["ci", "dockerfile"] }),
    true
  );
  assert.strictEqual(
    shouldShowDockerUpload({ manifest_state: "ok", extras: ["ci"] }),
    false,
    "no dockerfile extra: no button"
  );
  for (const state of ["none", "unreadable", "newer_schema"]) {
    assert.strictEqual(
      shouldShowDockerUpload({ manifest_state: state, extras: ["dockerfile"] }),
      false,
      `manifest_state ${state}: no button`
    );
  }

  // Name validation
  assert.strictEqual(validateHubName(""), "empty");
  assert.strictEqual(validateHubName("   "), "empty");
  assert.strictEqual(validateHubName("abc"), "invalid", "3 characters");
  assert.strictEqual(validateHubName("abcd"), null, "4 characters");
  assert.strictEqual(validateHubName("a".repeat(30)), null);
  assert.strictEqual(validateHubName("a".repeat(31)), "invalid", "31 characters");
  assert.strictEqual(validateHubName("  TestUser "), null, "normalised");
  assert.strictEqual(normalizeHubName("  TestUser "), "testuser");
  assert.strictEqual(validateHubName("test/user"), "invalid");
  assert.strictEqual(validateHubName("test user"), "invalid");
  assert.strictEqual(validateHubName("test-user"), "invalid");

  // References
  assert.deepEqual(buildReferences([{ image: "shop" }], " TestUser "), [
    "testuser/shop:latest",
  ]);
  assert.deepEqual(
    buildReferences([{ image: "shop" }, { image: "shop-frontend" }], "testuser"),
    ["testuser/shop:latest", "testuser/shop-frontend:latest"]
  );
  assert.deepEqual(buildReferences([{ image: "shop" }], "ab"), []);

  // Warnings
  const signedOut = { ...ready, hub_signed_in: false, hub_user: null };
  assert.deepEqual(warningsFor(signedOut, "testuser"), [{ kind: "not_signed_in" }]);
  assert.deepEqual(
    warningsFor({ ...ready, hub_signed_in: null, hub_user: null }, "testuser"),
    [],
    "unknown sign-in: no warning"
  );
  assert.deepEqual(warningsFor(ready, "MockUser"), [], "same name, any case");
  assert.deepEqual(warningsFor(ready, ""), [], "nothing typed: no mismatch");
  assert.deepEqual(warningsFor(ready, "otheruser"), [
    { kind: "user_mismatch", signedInUser: "mockuser", typedUser: "otheruser" },
  ]);
  assert.deepEqual(
    warningsFor({ ...ready, hub_user: null }, "otheruser"),
    [],
    "no known sign-in name: no mismatch"
  );
  assert.deepEqual(warningsFor(null, "x"), []);

  // canConfirm
  assert.strictEqual(canConfirm(ready, "mockuser"), true);
  assert.strictEqual(canConfirm(ready, "mockuser", true), false, "running");
  assert.strictEqual(canConfirm(null, "mockuser"), false, "no preview yet");
  assert.strictEqual(canConfirm(ready, "abc"), false, "bad name");
  assert.strictEqual(canConfirm({ ...ready, images: [] }, "mockuser"), false);
  assert.strictEqual(canConfirm(blockedMock, "mockuser"), false, "mock: blocked");
  for (const reason of ["no_dockerfile", "invalid_name", "docker_not_running"]) {
    assert.strictEqual(
      canConfirm({ ...ready, blocked: reason }, "mockuser"),
      false,
      `blocked ${reason} must disable the button`
    );
  }

  // Wiring and the name is never stored
  const modalSrc12 = readFileSync(
    resolve(appRoot, "src/components/DockerUploadModal.tsx"),
    "utf8"
  );
  for (const forbidden of ["localStorage", "sessionStorage", "dangerouslySetInnerHTML"]) {
    assert.ok(
      !modalSrc12.includes(forbidden),
      `DockerUploadModal must not use ${forbidden}`
    );
  }
  // "Nothing new" and the pull command (0.15.0)
  assert.ok(
    modalSrc12.includes("result.unchanged") &&
      modalSrc12.includes("dockerUpload.unchangedHeading") &&
      modalSrc12.includes("`docker pull ${ref}`"),
    "the result must tell about an unchanged push and copy a docker pull command"
  );
  const contractSrc12 = readFileSync(
    resolve(appRoot, "src/types/contract.ts"),
    "utf8"
  );
  assert.ok(
    /interface PushDockerProjectResponse \{[^}]*unchanged: boolean/.test(
      contractSrc12
    ),
    "PushDockerProjectResponse must carry unchanged"
  );
  const appSrc12 = readFileSync(resolve(appRoot, "src/App.tsx"), "utf8");
  assert.ok(
    appSrc12.includes("<DockerUploadModal") &&
      appSrc12.includes("requestProjectDockerPreview(") &&
      appSrc12.includes("requestPushDockerProject("),
    "App.tsx must wire the Docker upload dialog and both requests"
  );
  const bridgeSrc12 = readFileSync(
    resolve(appRoot, "src/engine/tauriBridge.ts"),
    "utf8"
  );
  assert.ok(
    bridgeSrc12.includes('"project_docker_preview"') &&
      bridgeSrc12.includes('"push_docker_project"'),
    "tauriBridge must send both request types"
  );
  const helpSrc12 = readFileSync(
    resolve(appRoot, "src/components/HelpModal.tsx"),
    "utf8"
  );
  assert.ok(
    helpSrc12.includes('onLanguageChange("de")') &&
      helpSrc12.includes('onLanguageChange("en")') &&
      appSrc12.includes("onLanguageChange={handleLanguageSwitch}"),
    "the help window must carry its own DE/EN switch (the header one is covered by the backdrop)"
  );
  const cardsSrc12 = readFileSync(
    resolve(appRoot, "src/components/MyProjectsView.tsx"),
    "utf8"
  );
  const projLogicSrc12 = readFileSync(
    resolve(appRoot, "src/engine/projectsLogic.ts"),
    "utf8"
  );
  assert.ok(
    projLogicSrc12.includes("shouldShowDockerUpload(project)") &&
      cardsSrc12.includes("buildCardActionSections("),
    "the card Actions menu must gate Docker upload via shouldShowDockerUpload"
  );
}

// Block 13: delete a project (5.16)
{
  const git = (extra) => ({
    is_repo: true,
    branch: "main",
    detached: false,
    dirty: false,
    github_url: null,
    has_remote: true,
    ahead: 0,
    ...extra,
  });
  const keys = (g) => deleteWarnings(g).map((w) => w.key);
  assert.deepEqual(keys(git({})), ["deleteProject.git.ok"], "clean is clean");
  assert.deepEqual(keys(git({ dirty: true })), ["deleteProject.git.dirty"]);
  assert.deepEqual(
    keys(git({ dirty: null })),
    ["deleteProject.git.dirtyUnknown"],
    "unknown changes are never shown as clean"
  );
  assert.deepEqual(
    keys(git({ ahead: null })),
    ["deleteProject.git.aheadUnknown"],
    "unknown unpushed commits are never shown as clean"
  );
  assert.deepEqual(keys(git({ ahead: undefined })), [
    "deleteProject.git.aheadUnknown",
  ]);
  assert.equal(deleteWarnings(git({ ahead: 3 }))[0].count, 3);
  assert.deepEqual(keys(git({ has_remote: false })), [
    "deleteProject.git.noRemote",
  ]);
  assert.deepEqual(keys(git({ is_repo: false })), ["deleteProject.git.notRepo"]);
  assert.deepEqual(deleteWarnings(null), []);
  assert.ok(deleteNameMatches("shop", "shop"));
  assert.ok(!deleteNameMatches("Shop", "shop"), "case counts");
  assert.ok(!deleteNameMatches("shop ", "shop"), "a space counts");
  assert.ok(!deleteNameMatches("", ""), "an empty name never confirms");
  for (const reason of ["linked", "other_drive", "protected", "contains_projects"]) {
    assert.equal(
      uiStringsSrc.split(`"deleteProject.blocked.${reason}"`).length - 1,
      2,
      `an EN and a DE text for the blocker ${reason}`
    );
  }
  for (const code of ["name_mismatch", "trash_failed", "trash_uncertain", "project_not_found"]) {
    assert.equal(
      uiStringsSrc.split(`"deleteProject.error.${code}"`).length - 1,
      2,
      `an EN and a DE text for ${code}`
    );
  }
  const bridgeSrc13 = readFileSync(
    resolve(appRoot, "src/engine/tauriBridge.ts"),
    "utf8"
  );
  assert.ok(
    bridgeSrc13.includes('"project_delete_preview"') &&
      bridgeSrc13.includes('"delete_project"') &&
      bridgeSrc13.includes("confirm_name"),
    "tauriBridge must send both delete requests"
  );
  const appSrc13 = readFileSync(resolve(appRoot, "src/App.tsx"), "utf8");
  const modalSrc13 = readFileSync(
    resolve(appRoot, "src/components/DeleteProjectModal.tsx"),
    "utf8"
  );
  assert.ok(
    modalSrc13.indexOf("await onConfirm(") < modalSrc13.indexOf("onListChanged();\n      onClose();"),
    "the list changes only after the trash call succeeded"
  );
  assert.ok(appSrc13.includes("<DeleteProjectModal"), "App must show the dialog");
  const cardsSrc13 = readFileSync(
    resolve(appRoot, "src/components/MyProjectsView.tsx"),
    "utf8"
  );
  assert.ok(
    cardsSrc13.includes('case "delete_project":') &&
      cardsSrc13.includes("onOpenDeleteProject(project);"),
    "Actions menu must route delete_project to onOpenDeleteProject"
  );
  assert.ok(
    cardsSrc13.includes('className="btn-secondary btn-sm project-actions-trigger"') &&
      /project-actions-trigger"[\s\S]*?disabled=\{actionsDisabled\}/.test(
        cardsSrc13
      ),
    "Actions menu trigger must be disabled while a run/busy state is active"
  );
  assert.ok(
    !cardsSrc13.includes("project-card-secondary-actions"),
    "Old secondary button row must be removed from MyProjectsView.tsx"
  );
  assert.ok(
    !cardsSrc13.includes("project-card-head-actions"),
    "Old top-right Hide/Remove button row must be removed from MyProjectsView.tsx"
  );
  assert.ok(
    cardsSrc13.includes("aria-disabled={item.disabled || undefined}") &&
      cardsSrc13.includes('role="menu"') &&
      cardsSrc13.includes('role="menuitem"') &&
      cardsSrc13.includes('role="separator"'),
    "Actions menu must use role=menu/menuitem/separator and aria-disabled instead of native disabled"
  );
}

// =========================================================================
// 0.16.0: RecipesModal locked state (Task A) & Card Actions menu (Task B)
// =========================================================================
{
  const appSrc16ab = readFileSync(resolve(appRoot, "src/App.tsx"), "utf8");
  const modalsSrc16ab = readFileSync(
    resolve(appRoot, "src/components/Modals.tsx"),
    "utf8"
  );
  assert.ok(
    appSrc16ab.includes("locked={isDraftLocked}"),
    "App.tsx must pass locked={isDraftLocked} to RecipesModal"
  );
  assert.ok(
    modalsSrc16ab.includes("modal.recipesLockedHint") &&
      modalsSrc16ab.includes("disabled={locked}") &&
      modalsSrc16ab.includes("if (locked) return;"),
    "RecipesModal must disable Use button and show locked hint when locked"
  );

  // Card action sections: Rib project with Dockerfile, not removable
  const ribWithDocker = buildCardActionSections(
    {
      manifest_state: "ok",
      extras: ["ci", "dockerfile"],
      removable: false,
      hidden: false,
    },
    false
  );
  assert.equal(ribWithDocker.length, 3, "Rib card must have 3 sections");
  assert.deepEqual(
    ribWithDocker[0].map((i) => i.id),
    [
      "check_project",
      "compare_template",
      "add_options",
      "docker_upload",
      "save_as_setup",
      "restart_setup",
    ]
  );
  assert.ok(ribWithDocker[0].every((i) => !i.disabled));
  assert.deepEqual(
    ribWithDocker[1].map((i) => i.id),
    ["unlink_remote", "toggle_hidden"],
    "remove_from_list must not appear when removable is false; unlink_remote precedes toggle_hidden when git status is unknown"
  );
  assert.equal(ribWithDocker[1][0].disabled, true);
  assert.equal(ribWithDocker[1][0].disabledReason, "git_unknown");
  assert.deepEqual(
    ribWithDocker[2].map((i) => ({ id: i.id, disabled: i.disabled, danger: i.danger })),
    [{ id: "delete_project", disabled: false, danger: true }]
  );

  // Rib project without Dockerfile, removable
  const ribNoDocker = buildCardActionSections(
    {
      manifest_state: "ok",
      extras: ["ci"],
      removable: true,
      hidden: false,
    },
    false
  );
  const dockerItem = ribNoDocker[0].find((i) => i.id === "docker_upload");
  assert.equal(dockerItem?.disabled, true);
  assert.equal(dockerItem?.disabledReason, "no_dockerfile");
  assert.deepEqual(
    ribNoDocker[1].map((i) => i.id),
    ["unlink_remote", "toggle_hidden", "remove_from_list"]
  );

  // Rib project with unreadable manifest
  const ribUnreadable = buildCardActionSections(
    {
      manifest_state: "unreadable",
      extras: [],
      removable: false,
      hidden: false,
    },
    false
  );
  assert.ok(
    ribUnreadable[0].every(
      (i) => i.disabled && i.disabledReason === "manifest_unreadable"
    )
  );
  assert.equal(ribUnreadable[2][0].disabled, false);

  // Added Git folder without Rib manifest (manifest_state: "none")
  const addedGit = buildCardActionSections(
    {
      manifest_state: "none",
      extras: [],
      removable: true,
      hidden: false,
    },
    false
  );
  assert.equal(
    addedGit.length,
    2,
    "Added Git folder without manifest must show only sections 2 and 3"
  );
  assert.deepEqual(
    addedGit[0].map((i) => i.id),
    ["unlink_remote", "toggle_hidden", "remove_from_list"]
  );
  assert.deepEqual(
    addedGit[1].map((i) => ({ id: i.id, disabled: i.disabled, danger: i.danger })),
    [{ id: "delete_project", disabled: false, danger: true }],
    "Delete project must be reachable and enabled on added Git folders"
  );

  // Busy state blocks every action including Delete
  const busyCard = buildCardActionSections(
    {
      manifest_state: "ok",
      extras: ["dockerfile"],
      removable: true,
      hidden: false,
    },
    true
  );
  assert.ok(
    busyCard.flat().every((i) => i.disabled && i.disabledReason === "busy"),
    "When busy, every menu action (including delete) must be disabled with reason busy"
  );

  // Upward flip at 1280x800 for bottom card
  const belowPos = computeCardMenuPosition(
    { top: 180, bottom: 210, left: 100, right: 200 },
    { width: 1280, height: 800 },
    { width: 260, height: 300 }
  );
  assert.equal(belowPos.placement, "below");
  const abovePos = computeCardMenuPosition(
    { top: 720, bottom: 750, left: 100, right: 200 },
    { width: 1280, height: 800 },
    { width: 260, height: 300 }
  );
  assert.equal(
    abovePos.placement,
    "above",
    "Bottom card at 1280x800 must flip the Actions menu upwards"
  );
  assert.ok(abovePos.top >= 8 && abovePos.top + 300 <= 720);

  // Ellipsis on Delete project...
  assert.ok(uiStringsSrc.includes('"deleteProject.btn": "Delete project..."'));
  assert.ok(uiStringsSrc.includes('"deleteProject.btn": "Projekt löschen..."'));
}

// =========================================================================
// 0.16.0 Task C (Create on GitHub in Actions menu) & Task D (Update hint 5.17)
// =========================================================================
{
  // Task C: Create on GitHub as first entry of section 1 when gitStatus allows it
  const noRemoteGit = {
    is_repo: true,
    branch: "main",
    detached: false,
    dirty: false,
    github_url: null,
    has_remote: false,
    ahead: null,
  };
  const withRemoteGit = {
    ...noRemoteGit,
    has_remote: true,
    github_url: "https://github.com/andypol/shop",
  };

  const ribWithCreateGh = buildCardActionSections(
    {
      manifest_state: "ok",
      extras: ["dockerfile"],
      removable: false,
      hidden: false,
    },
    false,
    noRemoteGit
  );
  assert.equal(ribWithCreateGh.length, 3);
  assert.equal(
    ribWithCreateGh[0][0].id,
    "create_github",
    "Create on GitHub must be the FIRST entry of section 1"
  );
  assert.equal(ribWithCreateGh[0][0].disabled, false);

  const ribWithRemote = buildCardActionSections(
    {
      manifest_state: "ok",
      extras: ["dockerfile"],
      removable: false,
      hidden: false,
    },
    false,
    withRemoteGit
  );
  assert.ok(
    !ribWithRemote[0].some((i) => i.id === "create_github"),
    "Create on GitHub must not appear when a remote already exists"
  );

  // Added Git folder (manifest_state: "none") with no remote gets section 1 with create_github and branches
  const addedGitNoRemote = buildCardActionSections(
    {
      manifest_state: "none",
      extras: [],
      removable: true,
      hidden: false,
    },
    false,
    noRemoteGit
  );
  assert.equal(
    addedGitNoRemote.length,
    3,
    "Added Git folder without remote must have section 1 (create_github + branches) + sections 2 and 3"
  );
  assert.deepEqual(
    addedGitNoRemote[0].map((i) => i.id),
    ["create_github", "branches"]
  );
  assert.equal(addedGitNoRemote[2][0].id, "delete_project");
  assert.equal(addedGitNoRemote[2][0].disabled, false);

  // Busy disables create_github too
  const addedGitBusy = buildCardActionSections(
    {
      manifest_state: "none",
      extras: [],
      removable: true,
      hidden: false,
    },
    true,
    noRemoteGit
  );
  assert.equal(addedGitBusy[0][0].disabled, true);
  assert.equal(addedGitBusy[0][0].disabledReason, "busy");

  const cardsSrcC = readFileSync(
    resolve(appRoot, "src/components/MyProjectsView.tsx"),
    "utf8"
  );
  assert.ok(
    !cardsSrcC.includes("is-create-github"),
    "Old Create-on-GitHub chip must be removed from MyProjectsView.tsx"
  );
  assert.ok(
    cardsSrcC.includes('case "create_github":') &&
      cardsSrcC.includes("onOpenCreateGithub(project);") &&
      cardsSrcC.includes("buildCardActionSections(\n            targetProject,\n            menuActionsDisabled,\n            targetGit\n          )"),
    "MyProjectsView must pass loaded targetGit to buildCardActionSections and route create_github"
  );

  // Task D: Update hint logic & settings persistence (Contract 5.17)
  const releaseUrl = "https://github.com/andypol/rib/releases/tag/v0.17.0";
  assert.equal(isSafeGithubUrl(releaseUrl), true);
  assert.equal(
    isSafeGithubUrl("https://github.com/andypol/rib/releases/tag/beta"),
    false
  );

  const newerRes = {
    checked: true,
    current: "0.16.0",
    latest: "0.17.0",
    newer: true,
    url: releaseUrl,
    dismissed: false,
  };
  assert.equal(shouldShowUpdateNotice(newerRes), true);
  assert.equal(
    shouldShowUpdateNotice({ ...newerRes, dismissed: true }),
    false,
    "Dismissed update must not show the notice"
  );
  assert.equal(shouldShowUpdateNotice({ ...newerRes, checked: false }), false);
  assert.equal(shouldShowUpdateNotice({ ...newerRes, newer: false }), false);
  assert.equal(shouldShowUpdateNotice({ ...newerRes, url: null }), false);
  assert.equal(shouldShowUpdateNotice({ ...newerRes, latest: null }), false);
  assert.equal(shouldShowUpdateNotice(null), false);

  assert.deepEqual(classifyManualUpdateResult(newerRes), {
    kind: "newer",
    latest: "0.17.0",
    url: releaseUrl,
  });
  assert.deepEqual(
    classifyManualUpdateResult({
      checked: true,
      current: "0.16.0",
      latest: "0.16.0",
      newer: false,
      url: null,
      dismissed: false,
    }),
    { kind: "up_to_date", current: "0.16.0" }
  );
  assert.deepEqual(
    classifyManualUpdateResult({
      checked: false,
      current: "0.16.0",
      latest: null,
      newer: false,
      url: null,
      dismissed: false,
    }),
    { kind: "failed" }
  );

  // Settings payload must explicitly include check_updates (false must not be dropped)
  const baseSettings = {
    project_root: "~/Developer",
    editor: "auto",
    terminal: "auto",
    default_apps: ["warp", "editor"],
    python_versions: ["3.12", "3.13"],
    language: "de",
    check_updates: true,
  };
  const savedOff = buildSavedSettingsPayload(baseSettings, {
    project_root: "~/Developer",
    editor: "codium",
    terminal: "warp",
    default_apps: ["warp"],
    check_updates: false,
  });
  assert.equal(
    savedOff.check_updates,
    false,
    "Saved settings payload must preserve check_updates: false"
  );
  assert.equal("check_updates" in savedOff, true);
  const savedOn = buildSavedSettingsPayload(
    { ...baseSettings, check_updates: false },
    {
      project_root: "~/Developer",
      editor: "auto",
      terminal: "auto",
      default_apps: [],
      check_updates: true,
    }
  );
  assert.equal(savedOn.check_updates, true);

  // Wiring checks for App.tsx and Modals.tsx
  const appSrcD = readFileSync(resolve(appRoot, "src/App.tsx"), "utf8");
  assert.ok(
    appSrcD.includes("requestCheckUpdate(false)") &&
      appSrcD.includes("getMockCheckUpdate(false)") &&
      appSrcD.includes("shouldShowUpdateNotice(updateInfo)"),
    "App.tsx must run startup update check and gate notice on shouldShowUpdateNotice"
  );
  const bootstrapStart = appSrcD.indexOf("const bootstrapLiveEngine");
  const bootstrapEnd = appSrcD.indexOf("catch (err)", bootstrapStart);
  const bootstrapBody = appSrcD.slice(bootstrapStart, bootstrapEnd);
  assert.ok(
    !bootstrapBody.includes("openExternalLink") &&
      !bootstrapBody.includes("handleOpenUpdateUrl"),
    "Startup update check must never open the download link automatically"
  );
  assert.ok(
    !appSrcD.includes("update-notice-bar"),
    "Update notice bar must be removed from App.tsx"
  );
  assert.ok(
    appSrcD.includes("header-update-dot") &&
      appSrcD.includes("header.settingsUpdateAvailable"),
    "Settings gear button must render header-update-dot and update label when an update is known"
  );
  assert.ok(
    appSrcD.includes("updateInfo={updateInfo}") &&
      appSrcD.includes("onDismissUpdate={() => void handleDismissUpdate()}"),
    "App.tsx must pass updateInfo and onDismissUpdate to SettingsModal"
  );

  const modalsSrcD = readFileSync(
    resolve(appRoot, "src/components/Modals.tsx"),
    "utf8"
  );
  assert.ok(
    modalsSrcD.includes("buildSavedSettingsPayload(") &&
      modalsSrcD.includes("check_updates: checkUpdates"),
    "SettingsModal must send check_updates via buildSavedSettingsPayload on save"
  );
  assert.ok(
    modalsSrcD.includes("settings.checkUpdatesLabel") &&
      modalsSrcD.includes("settings.checkNowBtn") &&
      modalsSrcD.includes("onCheckUpdateNow"),
    "SettingsModal must render check_updates checkbox and Check now button"
  );

  for (const key of [
    "update.noticeText",
    "update.openDownloadBtn",
    "update.skipVersionBtn",
    "settings.checkUpdatesLabel",
    "settings.checkUpdatesHint",
    "settings.checkNowBtn",
    "settings.checkingUpdateBtn",
    "settings.updateUpToDate",
    "settings.updateUpToDateNoVersion",
    "settings.updateCheckFailed",
  ]) {
    const matches = uiStringsSrc.match(
      new RegExp(`"${key.replaceAll(".", "\\.")}":`, "g")
    );
    assert.equal(matches?.length, 2, `uiStrings.ts must define ${key} in EN and DE`);
  }
}

// =========================================================================
// 0.16.0: Docker Hub card links & unlink entries in Actions menu section 2
// =========================================================================
{
  // Strict Docker Hub URL validation
  assert.equal(isSafeDockerHubUrl("https://hub.docker.com/r/andypol/shop"), true);
  assert.equal(
    isSafeDockerHubUrl("https://hub.docker.com/r/user123/shop-frontend"),
    true
  );
  for (const badUrl of [
    "http://hub.docker.com/r/andypol/shop",
    "https://HUB.DOCKER.COM/r/andypol/shop",
    "https://Hub.Docker.com/r/andypol/shop",
    "https://evil.com/r/andypol/shop",
    "https://hub.docker.com.evil.com/r/andypol/shop",
    "https://hub.docker.com/r/andypol/shop/tags",
    "https://hub.docker.com/r/andypol/shop/",
    "https://hub.docker.com/r/andypol/shop?tab=tags",
    "https://hub.docker.com/r/andypol/shop#top",
    "https://user:pass@hub.docker.com/r/andypol/shop",
    "https://hub.docker.com:443/r/andypol/shop",
    "https://hub.docker.com/r/andypol/..",
    "https://hub.docker.com/r/../shop",
    "https://hub.docker.com/r/andypol/a..b",
    "https://hub.docker.com/r/andypol/shop%2ftags",
    "https://hub.docker.com/r/andypol/shop%2Ftags",
    "https://hub.docker.com/u/andypol",
    "",
    null,
    undefined,
  ]) {
    assert.equal(
      isSafeDockerHubUrl(badUrl),
      false,
      `isSafeDockerHubUrl must reject "${String(badUrl)}"`
    );
  }

  // Link label formatting (1 URL -> "Docker Hub", 2 URLs -> "Docker Hub: <last>")
  assert.deepEqual(getSafeDockerHubLinks([]), []);
  assert.deepEqual(
    getSafeDockerHubLinks(["https://hub.docker.com/r/andypol/shop"]),
    [{ url: "https://hub.docker.com/r/andypol/shop", label: "Docker Hub" }]
  );
  assert.deepEqual(
    getSafeDockerHubLinks([
      "https://hub.docker.com/r/andypol/shop",
      "https://hub.docker.com/r/andypol/shop-frontend",
      "https://evil.com/r/andypol/bad",
    ]),
    [
      {
        url: "https://hub.docker.com/r/andypol/shop",
        label: "Docker Hub: shop",
      },
      {
        url: "https://hub.docker.com/r/andypol/shop-frontend",
        label: "Docker Hub: shop-frontend",
      },
    ]
  );

  // Actions menu section 2 order & states
  const withRemote = {
    is_repo: true,
    branch: "main",
    detached: false,
    dirty: false,
    github_url: "https://github.com/andypol/shop",
    has_remote: true,
    ahead: 0,
  };
  const noRemote = {
    ...withRemote,
    github_url: null,
    has_remote: false,
  };
  const fullManage = buildCardActionSections(
    {
      manifest_state: "ok",
      extras: ["dockerfile"],
      removable: true,
      hidden: false,
      docker_hub_urls: ["https://hub.docker.com/r/andypol/shop"],
    },
    false,
    withRemote
  );
  assert.deepEqual(
    fullManage[1].map((i) => i.id),
    ["unlink_remote", "unlink_docker_hub", "toggle_hidden", "remove_from_list"],
    "Section 2 must place unlink_remote and unlink_docker_hub before toggle_hidden"
  );
  assert.ok(fullManage[1].every((i) => !i.disabled));

  const noRemoteNoDocker = buildCardActionSections(
    {
      manifest_state: "ok",
      extras: [],
      removable: false,
      hidden: false,
      docker_hub_urls: [],
    },
    false,
    noRemote
  );
  assert.deepEqual(
    noRemoteNoDocker[1].map((i) => i.id),
    ["toggle_hidden"],
    "unlink_remote absent when has_remote=false, unlink_docker_hub absent when docker_hub_urls empty"
  );

  const busyManage = buildCardActionSections(
    {
      manifest_state: "ok",
      extras: ["dockerfile"],
      removable: true,
      hidden: false,
      docker_hub_urls: ["https://hub.docker.com/r/andypol/shop"],
    },
    true,
    withRemote
  );
  assert.ok(
    busyManage[1].every((i) => i.disabled && i.disabledReason === "busy"),
    "Busy state must lock unlink_remote and unlink_docker_hub as well"
  );

  // Mock data & bridge verification
  const mockShop = mocks.app.list_projects.projects.find((p) =>
    p.path.endsWith("/shop")
  );
  assert.ok(
    Array.isArray(mockShop?.docker_hub_urls) &&
      mockShop.docker_hub_urls.length === 1 &&
      isSafeDockerHubUrl(mockShop.docker_hub_urls[0]),
    'Mock project "shop" must carry one valid Docker Hub URL'
  );
  assert.deepEqual(mocks.app.unlink_docker_hub_result, {
    _mock: true,
    ok: true,
    unlinked: true,
  });

  const tauriBridgeSrc = readFileSync(
    resolve(appRoot, "src/engine/tauriBridge.ts"),
    "utf8"
  );
  assert.ok(
    tauriBridgeSrc.includes("isSafeDockerHubUrl(url)"),
    "openExternalLink in tauriBridge.ts must allow safe Docker Hub URLs"
  );

  // EN/DE strings parity & updated dockerUpload.hubUserHint
  for (const key of [
    "projects.actionDisabled.gitUnknown",
    "projects.btnUnlinkRemote",
    "projects.btnUnlinkDockerHub",
    "modal.unlinkRemoteTitle",
    "modal.unlinkRemoteText",
    "modal.unlinkRemoteConfirm",
    "modal.unlinkDockerHubTitle",
    "modal.unlinkDockerHubText",
    "modal.unlinkDockerHubConfirm",
  ]) {
    const matches = uiStringsSrc.match(
      new RegExp(`"${key.replaceAll(".", "\\.")}":`, "g")
    );
    assert.equal(matches?.length, 2, `uiStrings.ts must define ${key} in EN and DE`);
  }
  assert.ok(
    !uiStringsSrc.includes("Not stored by Rib.") &&
      !uiStringsSrc.includes("Wird von Rib nicht gespeichert."),
    "dockerUpload.hubUserHint must no longer claim Rib stores nothing"
  );

  // Stacked external links via shared CardExternalLink component with ↗ arrow
  const cardsSrcLinks = readFileSync(
    resolve(appRoot, "src/components/MyProjectsView.tsx"),
    "utf8"
  );
  assert.ok(
    cardsSrcLinks.includes("function CardExternalLink(") &&
      cardsSrcLinks.includes("↗") &&
      cardsSrcLinks.includes("openExternalLink(href)"),
    "CardExternalLink must render the shared ↗ arrow and open via openExternalLink"
  );
  const extStart = cardsSrcLinks.indexOf('className="project-external-links"');
  const extEnd = cardsSrcLinks.indexOf('className="project-card-actions-wrap"', extStart);
  const extBlock = cardsSrcLinks.slice(extStart, extEnd);
  assert.ok(
    extStart > 0 && extEnd > extStart,
    "project-external-links block must sit above project-card-actions-wrap"
  );
  assert.ok(
    !extBlock.includes("<a "),
    "Every link inside project-external-links must go through CardExternalLink (no raw <a> tags)"
  );
  assert.equal(
    extBlock.split("<CardExternalLink").length - 1,
    2,
    "project-external-links must render both GitHub and Docker Hub links through CardExternalLink"
  );
  const cssSrcLinks = readFileSync(
    resolve(appRoot, "src/styles/rib.css"),
    "utf8"
  );
  assert.ok(
    /\.project-external-links\s*\{[^}]*flex-direction:\s*column;[^}]*align-items:\s*flex-start;/s.test(
      cssSrcLinks
    ),
    ".project-external-links must stack vertically and align left"
  );

  // Header settings gear icon button & responsive 3-column projects grid at 1280px
  const appSrcGear = readFileSync(resolve(appRoot, "src/App.tsx"), "utf8");
  assert.ok(
    /<button[^>]*className="btn-header btn-header-icon"[^>]*aria-label=\{getUiText\([\s\S]*?shouldShowUpdateNotice\(updateInfo\)[\s\S]*?"header\.settingsUpdateAvailable"[\s\S]*?"header\.settings"[\s\S]*?\)\}[^>]*title=\{getUiText\([\s\S]*?shouldShowUpdateNotice\(updateInfo\)[\s\S]*?"header\.settingsUpdateAvailable"[\s\S]*?"header\.settings"[\s\S]*?\)\}[^>]*onClick=\{\(\) => setSettingsModalOpen\(true\)\}[^>]*>\s*<svg/s.test(
      appSrcGear
    ),
    "Settings header button must be an icon-only SVG button whose aria-label and title include the update hint only when an update is known"
  );
  assert.ok(
    /\{shouldShowUpdateNotice\(updateInfo\) && \(\s*<span className="header-update-dot" aria-hidden="true" \/>\s*\)\}/.test(
      appSrcGear
    ),
    "Gear update dot must render only when shouldShowUpdateNotice(updateInfo) is true"
  );
  assert.ok(
    !/\{getUiText\("header\.settings",\s*lang\)\}\s*<\/button>/.test(appSrcGear),
    "Settings header button must not render visible text inside the button"
  );
  const gridMatch = /\.projects-grid\s*\{[^}]*grid-template-columns:\s*repeat\(auto-fill,\s*minmax\((\d+)px,\s*1fr\)\);/s.exec(
    cssSrcLinks
  );
  assert.ok(
    gridMatch,
    ".projects-grid must use repeat(auto-fill, minmax(Npx, 1fr))"
  );
  const cardMinPx = Number(gridMatch[1]);
  assert.ok(
    cardMinPx * 3 + 24 <= 1180,
    `minmax(${cardMinPx}px, 1fr) must fit 3 columns inside a 1280px window`
  );

  // Right-most column card menu opens to the left without overflowing 1280px viewport
  const rightEdgePos = computeCardMenuPosition(
    { top: 200, bottom: 230, left: 1040, right: 1135 },
    { width: 1280, height: 800 },
    { width: 260, height: 300 }
  );
  assert.equal(
    rightEdgePos.left,
    1135 - 260,
    "Right-most column Actions menu must open to the left from anchor.right"
  );
  assert.ok(rightEdgePos.left >= 8 && rightEdgePos.left + 260 <= 1280 - 8);

  // No update notice bar anywhere; .app-frame keeps 4 grid rows; SettingsModal shows top update block
  assert.ok(
    !appSrcGear.includes("update-notice-bar") &&
      !cssSrcLinks.includes("update-notice-bar"),
    ".update-notice-bar must not exist in App.tsx or rib.css"
  );
  const appFrameMatch = /\.app-frame\s*\{[^}]*grid-template-rows:\s*([^;]+);/s.exec(
    cssSrcLinks
  );
  assert.ok(appFrameMatch, ".app-frame must define grid-template-rows");
  const gridRowCount =
    appFrameMatch[1].trim().match(/minmax\([^)]+\)|\S+/g)?.length ?? 0;
  assert.equal(
    gridRowCount,
    4,
    ".app-frame must keep 4 grid rows (header, view-switch-bar, main, console)"
  );
  const modalsSrcUpdate = readFileSync(
    resolve(appRoot, "src/components/Modals.tsx"),
    "utf8"
  );
  const bannerIdx = modalsSrcUpdate.indexOf('className="settings-update-banner"');
  const firstFieldIdx = modalsSrcUpdate.indexOf('getUiText("modal.projectRoot"', bannerIdx);
  assert.ok(
    bannerIdx > 0 && firstFieldIdx > bannerIdx,
    "SettingsModal update notice block must appear at the top above the first field"
  );
  const bannerSnippet = modalsSrcUpdate.slice(bannerIdx, firstFieldIdx);
  assert.ok(
    bannerSnippet.includes('getUiText("update.openDownloadBtn", lang)') &&
      bannerSnippet.includes('getUiText("update.skipVersionBtn", lang)') &&
      bannerSnippet.includes("onOpenUpdateUrl(updateInfo.url)") &&
      bannerSnippet.includes("onClick={onDismissUpdate}"),
    "SettingsModal update block must have both Open download page and Skip this version buttons"
  );
  assert.ok(
    /const handleDismissUpdate[\s\S]*?setUpdateInfo\(null\);/.test(appSrcGear),
    "Skipping an update must clear updateInfo so both the block and the dot disappear"
  );
  assert.equal(
    uiStringsSrc.match(/"header\.settingsUpdateAvailable":/g)?.length,
    2,
    "header.settingsUpdateAvailable must be defined in EN and DE"
  );
  assert.ok(
    appSrcGear.includes("getMockCheckUpdate(false)") &&
      /if\s*\(!cancelled\s*&&\s*shouldShowUpdateNotice\(res\)\)\s*\{\s*setUpdateInfo\(res\);/s.test(
        appSrcGear
      ),
    "Mock startup effect must be StrictMode-safe (cancellation cleanup) and set updateInfo"
  );
  assert.ok(
    mocks.app.get_settings.check_updates === true &&
      shouldShowUpdateNotice(mocks.app.check_update_newer) === true,
    "Mock startup fixtures must trigger the update notice"
  );

  // Updated publish.pushUpstreamNote wording (must not claim branch does not exist on remote)
  assert.ok(
    !uiStringsSrc.includes("does not exist on the remote yet") &&
      !uiStringsSrc.includes("existiert auf dem Remote noch nicht"),
    "publish.pushUpstreamNote must not claim the branch does not exist on the remote"
  );
  assert.ok(
    uiStringsSrc.includes("This branch is not linked to the remote yet.") &&
      uiStringsSrc.includes("Dieser Branch ist noch nicht mit dem Remote verknüpft."),
    "publish.pushUpstreamNote must use the updated EN/DE wording"
  );
}

// =========================================================================
// 0.17.0: Refit Stage 3 (Contract 5.18 & 5.19: project_retrofit_preview / retrofit_project)
// =========================================================================
{
  // Step label for install_packages in retrofit run
  assert.equal(
    getRefitStepLabelKey("install_packages", "add"),
    "step.install_packages.retrofit"
  );
  assert.equal(
    getRefitStepLabelKey("install_packages", null),
    "step.install_packages"
  );

  // buildRetrofitChangesPayload: only chosen items; no frontend_framework when existing_frontend_framework != null
  const payloadNewFe = buildRetrofitChangesPayload({
    options: ["ci"],
    ecosystems: ["frontend", "desktop"],
    addons: ["api"],
    frontendAddons: ["tailwind"],
    frontendFramework: "vue",
    desktopIdentifier: " com.example.demo ",
    existingFrontendFramework: null,
  });
  assert.deepEqual(payloadNewFe, {
    options: ["ci"],
    ecosystems: ["frontend", "desktop"],
    addons: ["api"],
    frontend_addons: ["tailwind"],
    frontend_framework: "vue",
    desktop_identifier: "com.example.demo",
  });

  const payloadExistingFe = buildRetrofitChangesPayload({
    options: [],
    ecosystems: ["frontend"],
    addons: [],
    frontendAddons: ["playwright"],
    frontendFramework: "svelte",
    desktopIdentifier: "com.example.demo",
    existingFrontendFramework: "react",
  });
  assert.equal(
    "frontend_framework" in payloadExistingFe,
    false,
    "Must NOT send frontend_framework when existing_frontend_framework is already set"
  );
  assert.equal(
    "desktop_identifier" in payloadExistingFe,
    false,
    "Must NOT send desktop_identifier when desktop is not chosen"
  );

  // canConfirmRetrofit: blocks on empty changes, any blocked reason (incl. not_a_repo), and any tools error; allows warning
  const baseRetrofitPreview = mocks.app.project_retrofit_preview;
  const blockedRetrofitPreview = mocks.app.project_retrofit_preview_blocked;
  assert.equal(
    canConfirmRetrofit({
      preview: baseRetrofitPreview,
      changes: { ecosystems: ["frontend"], frontend_framework: "vue" },
      running: false,
      previewLoading: false,
    }),
    true
  );
  assert.equal(
    canConfirmRetrofit({
      preview: baseRetrofitPreview,
      changes: {},
      running: false,
      previewLoading: false,
    }),
    false,
    "Empty changes must disable confirm"
  );
  assert.equal(
    canConfirmRetrofit({
      preview: blockedRetrofitPreview,
      changes: { ecosystems: ["frontend"], frontend_framework: "vue" },
      running: false,
      previewLoading: false,
    }),
    false,
    "Blocked preview (tools_missing) must disable confirm"
  );
  assert.equal(
    canConfirmRetrofit({
      preview: { ...baseRetrofitPreview, blocked: "not_a_repo" },
      changes: { options: ["ci"] },
      running: false,
      previewLoading: false,
    }),
    false,
    "not_a_repo must simply block (no without_git bypass in stage 3)"
  );
  assert.equal(
    canConfirmRetrofit({
      preview: {
        ...baseRetrofitPreview,
        blocked: null,
        tools: [
          {
            id: "frontend",
            label: "Frontend",
            status: "error",
            detail: "Node missing",
          },
        ],
      },
      changes: { ecosystems: ["frontend"] },
      running: false,
      previewLoading: false,
    }),
    false,
    "Any tool item with status 'error' must disable confirm even if blocked is null"
  );
  assert.equal(
    canConfirmRetrofit({
      preview: {
        ...baseRetrofitPreview,
        blocked: null,
        tools: [
          {
            id: "desktop",
            label: "Desktop",
            status: "warning",
            detail: "Takes longer",
          },
        ],
      },
      changes: { ecosystems: ["frontend"] },
      running: false,
      previewLoading: false,
    }),
    true,
    "Tool warning must NOT disable confirm"
  );
  assert.equal(
    hasBlockingRetrofitToolError(blockedRetrofitPreview.tools),
    true
  );

  // Every RetrofitBlockedReason & RetrofitByHandReason has an EN/DE string
  for (const reason of [
    "not_a_repo",
    "dirty",
    "detached",
    "git_unknown",
    "branch_taken",
    "nothing_to_change",
    "already_enabled",
    "needs_move",
    "desktop_needs_frontend",
    "addon_needs_python",
    "addon_needs_frontend",
    "in_the_way",
    "tools_missing",
  ]) {
    const key = getRetrofitReasonKey(reason);
    assert.ok(key, `Missing reason key for ${reason}`);
    const matches = uiStringsSrc.match(
      new RegExp(`"${key.replaceAll(".", "\\.")}":`, "g")
    );
    assert.equal(matches?.length, 2, `uiStrings.ts must define ${key} in EN and DE`);
  }
  for (const byHandReason of [
    "never_taken",
    "differs",
    "scripts",
    "unreadable",
  ]) {
    const key = getRetrofitByHandReasonKey(byHandReason);
    assert.ok(key, `Missing by_hand reason key for ${byHandReason}`);
    const matches = uiStringsSrc.match(
      new RegExp(`"${key.replaceAll(".", "\\.")}":`, "g")
    );
    assert.equal(matches?.length, 2, `uiStrings.ts must define ${key} in EN and DE`);
  }

  assert.deepEqual(
    extractBlockedInTheWayPaths({ paths: ["frontend/index.html", "frontend/src"] }),
    ["frontend/index.html", "frontend/src"]
  );
  assert.equal(classifyRetrofitCheck({ name: "pytest", ok: true }), "ok");
  assert.equal(classifyRetrofitCheck({ name: "pytest", ok: false }), "failed");
  assert.equal(
    classifyRetrofitCheck({ name: "vitest", ok: false, inconclusive: true }),
    "inconclusive"
  );
  assert.equal(
    classifyRetrofitCheck({ name: "vitest", ok: false, skipped: "by_hand" }),
    "skipped_by_hand"
  );

  // Wiring checks: App.tsx & RefitModals.tsx use Stage 3 requests, no without_git toggle
  const appSrc17 = readFileSync(resolve(appRoot, "src/App.tsx"), "utf8");
  const refitModalsSrc17 = readFileSync(
    resolve(appRoot, "src/components/RefitModals.tsx"),
    "utf8"
  );
  assert.ok(
    appSrc17.includes("requestProjectRetrofitPreview(") &&
      appSrc17.includes("requestRetrofitProject(") &&
      appSrc17.includes("getMockProjectRetrofitPreview(") &&
      appSrc17.includes("runMockRetrofitProject("),
    "App.tsx must wire the new Stage 3 retrofit bridge and mock functions"
  );
  assert.ok(
    refitModalsSrc17.includes("canConfirmRetrofit(") &&
      refitModalsSrc17.includes("buildRetrofitChangesPayload(") &&
      refitModalsSrc17.includes("retrofit.rollbackNote") &&
      refitModalsSrc17.includes("retrofit.patchTruncated") &&
      refitModalsSrc17.includes("retrofit.checkInconclusive") &&
      refitModalsSrc17.includes("retrofit.checkSkippedByHand"),
    "AddToProjectModal must wire Stage 3 logic, rollback note, patch truncation, and check states"
  );
  const addModalSection = refitModalsSrc17.slice(
    refitModalsSrc17.indexOf("export function AddToProjectModal("),
    refitModalsSrc17.indexOf("interface UpdateFromTemplateModalProps")
  );
  assert.ok(
    !addModalSection.includes("withoutGitConfirmed"),
    "AddToProjectModal (Stage 3) must not have a without_git switch"
  );

  // Follow-up fixes: result headline, hide branchNone when blocked, ToolInstallCommand wiring
  assert.equal(
    formatRetrofitResultHeadline(["Frontend"], "de"),
    "Frontend nachgerüstet"
  );
  assert.equal(
    formatRetrofitResultHeadline(["Frontend", "API-Dienst (FastAPI)", "CI"], "de"),
    "Frontend, API-Dienst (FastAPI) und CI nachgerüstet"
  );
  assert.equal(
    formatRetrofitResultHeadline(["A", "B", "C", "D", "E"], "de"),
    "5 Änderungen nachgerüstet"
  );
  assert.equal(
    formatRetrofitResultHeadline(["Frontend", "CI"], "en"),
    "Frontend and CI added"
  );
  assert.equal(
    formatRetrofitResultHeadline(["A", "B", "C", "D"], "en"),
    "4 changes added"
  );

  assert.equal(
    getToolInstallCommand({ status: "error", install_command: "brew install node" }),
    "brew install node",
    "install_command on error item must return trimmed command"
  );
  assert.equal(
    getToolInstallCommand({ status: "error" }),
    null,
    "Absent install_command must not show the button"
  );
  assert.equal(
    getToolInstallCommand({ status: "warning", install_command: "brew install node" }),
    null,
    "install_command on warning item must not show the button"
  );
  assert.equal(
    getToolInstallCommand({ status: "error", install_command: "   " }),
    null
  );

  const reviewPanelSrc17 = readFileSync(
    resolve(appRoot, "src/components/ReviewPanel.tsx"),
    "utf8"
  );
  const toolInstallSrc = readFileSync(
    resolve(appRoot, "src/components/ToolInstallCommand.tsx"),
    "utf8"
  );
  assert.ok(
    toolInstallSrc.includes("getToolInstallCommand(item)") &&
      toolInstallSrc.includes("if (!cmd) return null;") &&
      toolInstallSrc.includes("copyTextToClipboard(cmd)") &&
      toolInstallSrc.includes('"tool.copyInstallCmd"') &&
      toolInstallSrc.includes('"tool.copiedInstallCmd"'),
    "ToolInstallCommand must gate on getToolInstallCommand and copy without running"
  );
  assert.ok(
    addModalSection.includes("<ToolInstallCommand item={tool} lang={lang} />") &&
      reviewPanelSrc17.includes("<ToolInstallCommand item={item} lang={lang} />"),
    "Both AddToProjectModal and ReviewPanel must render ToolInstallCommand"
  );
  assert.ok(
    addModalSection.includes("(preview.branch || !preview.blocked) &&"),
    "AddToProjectModal must hide branchNone when preview.blocked is set"
  );
  assert.ok(
    uiStringsSrc.includes('"refit.title": "Nachrüsten — {name}"') &&
      uiStringsSrc.includes('"projects.btnAddOptions": "Nachrüsten"') &&
      uiStringsSrc.includes("Rib ändert nur, was sich aus der Vorlage sicher ableiten lässt."),
    "Updated Nachrüsten title, menu label and safetyNote must be present"
  );
}

// =========================================================================
// 0.17.0: Check project (5.20), Pull request (5.21), Save as setup (5.22),
//         Refit hooks & option_needs_python, Keyboard shortcuts, checkInconclusive EN
// =========================================================================
{
  const uiStringsSrc17 = readFileSync(
    resolve(appRoot, "src/i18n/uiStrings.ts"),
    "utf8"
  );
  // Key parity check between en and de blocks in uiStrings.ts
  const enBlockStart = uiStringsSrc17.indexOf("en: {");
  const deBlockStart = uiStringsSrc17.indexOf("de: {");
  const enBlock = uiStringsSrc17.slice(enBlockStart, deBlockStart);
  const deBlock = uiStringsSrc17.slice(deBlockStart);
  const extractKeys = (block) =>
    [...block.matchAll(/^\s+"([^"]+)":/gm)].map((m) => m[1]).sort();
  assert.deepEqual(
    extractKeys(enBlock),
    extractKeys(deBlock),
    "uiStrings.ts must have exact EN/DE key parity"
  );

  // Small fix: EN retrofit.checkInconclusive matches DE
  assert.ok(
    enBlock.includes(
      '"retrofit.checkInconclusive": "not conclusive (you still have to apply files by hand)"'
    ),
    "EN retrofit.checkInconclusive must match DE wording"
  );

  // 1. Check project summary logic (all_ok false -> red/failed, true -> ok)
  assert.deepEqual(
    summarizeCheckProjectResult({
      checks: [
        { name: "pytest", ok: true },
        { name: "ruff", ok: true },
        { name: "ty", ok: false },
      ],
      all_ok: false,
    }),
    { tone: "failed", passed: 2, failed: 1, total: 3 },
    "all_ok false must classify as failed (red)"
  );
  assert.deepEqual(
    summarizeCheckProjectResult({
      checks: [
        { name: "pytest", ok: true },
        { name: "ruff", ok: true },
      ],
      all_ok: true,
    }),
    { tone: "ok", passed: 2, failed: 0, total: 2 },
    "all_ok true must classify as ok (green)"
  );
  assert.deepEqual(
    summarizeCheckProjectResult({ checks: [], all_ok: true }),
    { tone: "ok", passed: 0, failed: 0, total: 0 },
    "Empty checks with all_ok true must classify as ok with total 0"
  );

  // 2. Pull request blocked reasons all have EN + DE texts
  assert.equal(PR_BLOCKED_REASONS.length, 10);
  for (const reason of PR_BLOCKED_REASONS) {
    const key = getPrBlockedReasonKey(reason);
    assert.ok(key, `PR blocked reason '${reason}' must map to a uiStrings key`);
    assert.ok(
      enBlock.includes(`"${key}":`) && deBlock.includes(`"${key}":`),
      `PR blocked reason key '${key}' must exist in both EN and DE`
    );
  }

  // PR URL safety
  assert.equal(
    isSafeGithubUrl("https://github.com/octocat/demo/pull/42"),
    true,
    "isSafeGithubUrl must accept GitHub pull request URLs"
  );
  assert.equal(
    isSafeGithubUrl("https://github.com/octocat/demo/pull/not-a-number"),
    false,
    "isSafeGithubUrl must reject non-numeric PR URLs"
  );
  assert.equal(
    isSafeGithubUrl("https://github.com/octocat/demo/pull/42?evil=1"),
    false,
    "isSafeGithubUrl must reject PR URLs with query strings"
  );

  // PR never offered on default branch
  assert.equal(
    canOfferPrAfterPush(
      { pushed: 1, branch: "main", github_url: "https://github.com/a/b" },
      { is_default_branch: true }
    ),
    false,
    "PR must never be offered after push on default branch"
  );
  assert.equal(
    canOfferPrAfterPush(
      { pushed: 1, branch: "rib-refit", github_url: "https://github.com/a/b" },
      { is_default_branch: false }
    ),
    true,
    "PR must be offered after push on non-default branch"
  );
  assert.equal(
    showCreatePullRequestAction({
      is_repo: true,
      branch: "main",
      detached: false,
      dirty: false,
      github_url: "https://github.com/a/b",
      has_remote: true,
    }),
    false,
    "Actions menu must not offer Create PR on main"
  );
  assert.equal(
    showCreatePullRequestAction({
      is_repo: true,
      branch: "rib-refit",
      detached: false,
      dirty: false,
      github_url: "https://github.com/a/b",
      has_remote: true,
    }),
    true,
    "Actions menu offers Create PR on non-default branch with remote"
  );

  // PR title & confirm validation
  assert.equal(isValidPrTitle("Add frontend"), true);
  assert.equal(isValidPrTitle("   "), false);
  assert.equal(isValidPrTitle("Line 1\nLine 2"), false);
  assert.equal(isValidPrTitle("x".repeat(257)), false);
  assert.equal(
    canConfirmPullRequest({
      preview: { branch: "rib-refit", base: "main", title: "Add CI", blocked: null },
      title: "Add CI",
      body: "",
      running: false,
    }),
    true
  );
  assert.equal(
    canConfirmPullRequest({
      preview: {
        branch: "main",
        base: "main",
        title: "Add CI",
        blocked: "default_branch",
      },
      title: "Add CI",
      body: "",
      running: false,
    }),
    false,
    "Blocked PR preview must disable confirmation"
  );

  // 4. Refit hooks line + option_needs_python
  assert.equal(getRetrofitHooksStatus({ hooks: "installed" }), "installed");
  assert.equal(getRetrofitHooksStatus({ hooks: "failed" }), "failed");
  assert.equal(getRetrofitHooksStatus({ hooks: null }), null);
  assert.equal(
    getRetrofitReasonKey("option_needs_python"),
    "retrofit.reason.option_needs_python"
  );
  assert.ok(
    deBlock.includes(
      '"retrofit.reason.option_needs_python": "Pre-commit gibt es nur für Projekte mit Python."'
    ),
    "option_needs_python German text must be present"
  );

  // 5. Keyboard shortcuts
  assert.equal(
    isConfirmShortcutEvent({
      key: "Enter",
      metaKey: true,
      ctrlKey: false,
      altKey: false,
      shiftKey: false,
    }),
    true
  );
  assert.equal(
    isConfirmShortcutEvent({
      key: "Enter",
      metaKey: false,
      ctrlKey: true,
      altKey: false,
      shiftKey: false,
    }),
    true
  );
  assert.equal(
    isConfirmShortcutEvent({
      key: "Enter",
      metaKey: false,
      ctrlKey: false,
      altKey: false,
      shiftKey: false,
    }),
    false,
    "Plain Enter must not trigger confirm shortcut"
  );
  assert.equal(getConfirmShortcutLabel("macos"), "⌘↵");
  assert.equal(getConfirmShortcutLabel("windows"), "Ctrl+↵");
  assert.equal(getConfirmShortcutLabel("linux"), "Ctrl+↵");

  // Component wiring checks
  const projectToolsSrc = readFileSync(
    resolve(appRoot, "src/components/ProjectToolsModals.tsx"),
    "utf8"
  );
  const refitModalsSrc17 = readFileSync(
    resolve(appRoot, "src/components/RefitModals.tsx"),
    "utf8"
  );
  const reviewPanelSrc17b = readFileSync(
    resolve(appRoot, "src/components/ReviewPanel.tsx"),
    "utf8"
  );
  const publishModalSrc17 = readFileSync(
    resolve(appRoot, "src/components/PublishModal.tsx"),
    "utf8"
  );
  assert.ok(
    projectToolsSrc.includes("summarizeCheckProjectResult(result)") &&
      projectToolsSrc.includes("isSafeGithubUrl(result.url)") &&
      projectToolsSrc.includes("pr.urlUnreadable") &&
      projectToolsSrc.includes('runError.code === "pr_exists"') &&
      projectToolsSrc.includes("isConfirmShortcutEvent(ev)"),
    "ProjectToolsModals must wire CheckProject summary, safe PR URL, pr_exists text, and Cmd+Enter"
  );
  assert.ok(
    refitModalsSrc17.includes("getRetrofitHooksStatus(result)") &&
      refitModalsSrc17.includes("result.hooks_command") &&
      !refitModalsSrc17.includes("PRECOMMIT_HOOKS_INSTALL_CMD") &&
      refitModalsSrc17.includes("retrofit.hooksInstalled") &&
      refitModalsSrc17.includes("isConfirmShortcutEvent(ev)"),
    "AddToProjectModal must wire hooks status, result.hooks_command for failed hooks, and Cmd+Enter"
  );
  assert.ok(
    reviewPanelSrc17b.includes("isConfirmShortcutEvent(ev)") &&
      reviewPanelSrc17b.includes("btn-shortcut-hint"),
    "ReviewPanel must wire Cmd+Enter shortcut and show shortcut hint"
  );
  assert.ok(
    publishModalSrc17.includes("canOfferPrAfterPush(pushResult, pushPreview)"),
    "PublishModal must gate the post-push PR button via canOfferPrAfterPush"
  );

  // Nested choice preview helpers & AddToProjectModal wiring (by_choice / shared)
  const samplePreview = {
    by_choice: [
      {
        kind: "part",
        id: "frontend",
        would_add: ["frontend/package.json", "frontend/src/App.tsx"],
        would_replace: [],
        would_merge: [".gitignore"],
        by_hand: [{ path: "README.md", reason: "never_taken" }],
        skipped: [],
      },
      {
        kind: "option",
        id: "ci",
        would_add: [],
        would_replace: [],
        would_merge: [],
        by_hand: [],
        skipped: [],
      },
    ],
  };
  const feListing = getChoiceListing(samplePreview, "part", "frontend");
  assert.ok(feListing, "getChoiceListing must find matching part/frontend");
  assert.equal(countChoiceFiles(feListing), 4);
  assert.equal(hasChoiceFiles(feListing), true);
  assert.equal(
    getChoiceListing(samplePreview, "option", "frontend"),
    null,
    "getChoiceListing must require both kind and id to match"
  );
  const ciListing = getChoiceListing(samplePreview, "option", "ci");
  assert.ok(ciListing);
  assert.equal(countChoiceFiles(ciListing), 0);
  assert.equal(hasChoiceFiles(ciListing), false);
  assert.equal(countChoiceFiles(null), 0);
  assert.equal(hasChoiceFiles(undefined), false);

  const addModalStart = refitModalsSrc17.indexOf("export function AddToProjectModal");
  const addModalEnd = refitModalsSrc17.indexOf(
    "interface UpdateFromTemplateModalProps",
    addModalStart
  );
  const addModalBody = refitModalsSrc17.slice(addModalStart, addModalEnd);
  assert.ok(
    /renderChoicePreview\(\s*"part"/.test(addModalBody) &&
      /renderChoicePreview\(\s*"addon"/.test(addModalBody) &&
      /renderChoicePreview\(\s*"frontend_addon"/.test(addModalBody) &&
      /renderChoicePreview\(\s*"option"/.test(addModalBody),
    "AddToProjectModal must render nested choice preview for all four choice groups"
  );
  assert.ok(
    addModalBody.includes("aria-expanded={isExpanded}") &&
      addModalBody.includes('"retrofit.choiceNoFiles"') &&
      addModalBody.includes('"retrofit.sharedChangesTitle"') &&
      addModalBody.includes("hasChoiceFiles(preview.shared)"),
    "AddToProjectModal must render collapsible nested card, empty-choice note, and shared block"
  );
  for (const forbidden of [
    "preview.would_add.length",
    "preview.would_replace.length",
    "preview.would_merge.length",
    "preview.skipped.length",
    "preview.by_hand.length",
    "previewShownRef",
    "previewDetailsRef",
    "scrollIntoView",
  ]) {
    assert.equal(
      addModalBody.includes(forbidden),
      false,
      `AddToProjectModal must not contain '${forbidden}' anymore`
    );
  }

  // Upload to GitHub action in card menu + renamed "Not on GitHub" chip
  const baseRibProject = {
    manifest_state: "ok",
    extras: ["ci", "dockerfile"],
    removable: false,
    hidden: false,
  };
  const gitWithRemoteDirty = {
    is_repo: true,
    branch: "main",
    detached: false,
    dirty: true,
    ahead: 0,
    github_url: "https://github.com/octocat/demo",
    has_remote: true,
  };
  const gitWithRemoteAhead = {
    ...gitWithRemoteDirty,
    dirty: false,
    ahead: 2,
  };
  const gitWithRemoteClean = {
    ...gitWithRemoteDirty,
    dirty: false,
    ahead: 0,
  };
  const gitWithRemoteUnknownState = {
    ...gitWithRemoteDirty,
    dirty: null,
    ahead: null,
  };
  const gitNoRemote = {
    ...gitWithRemoteDirty,
    github_url: null,
    has_remote: false,
  };

  // Visibility & placement directly above docker_upload
  const sectionsDirty = buildCardActionSections(
    baseRibProject,
    false,
    gitWithRemoteDirty
  );
  const sec1Ids = sectionsDirty[0].map((i) => i.id);
  const uploadIdx = sec1Ids.indexOf("upload_github");
  const dockerIdx = sec1Ids.indexOf("docker_upload");
  assert.ok(
    uploadIdx >= 0 && uploadIdx + 1 === dockerIdx,
    "upload_github must sit directly above docker_upload when remote is linked"
  );
  assert.equal(sectionsDirty[0][uploadIdx].disabled, false);
  assert.equal(getUploadGithubTarget(gitWithRemoteDirty), "commit");

  // Unpushed commits only -> enabled, opens push dialog
  const sectionsAhead = buildCardActionSections(
    baseRibProject,
    false,
    gitWithRemoteAhead
  );
  const aheadItem = sectionsAhead[0].find((i) => i.id === "upload_github");
  assert.equal(aheadItem?.disabled, false);
  assert.equal(getUploadGithubTarget(gitWithRemoteAhead), "push");

  // Both dirty and ahead -> commit first
  assert.equal(
    getUploadGithubTarget({ ...gitWithRemoteDirty, ahead: 3 }),
    "commit"
  );

  // Clean and nothing ahead -> disabled with already_on_github
  const sectionsClean = buildCardActionSections(
    baseRibProject,
    false,
    gitWithRemoteClean
  );
  const cleanItem = sectionsClean[0].find((i) => i.id === "upload_github");
  assert.equal(cleanItem?.disabled, true);
  assert.equal(cleanItem?.disabledReason, "already_on_github");
  assert.equal(getUploadGithubTarget(gitWithRemoteClean), null);

  // Remote linked, git state unknown -> disabled with git_unknown
  const sectionsUnknown = buildCardActionSections(
    baseRibProject,
    false,
    gitWithRemoteUnknownState
  );
  const unknownItem = sectionsUnknown[0].find((i) => i.id === "upload_github");
  assert.equal(unknownItem?.disabled, true);
  assert.equal(unknownItem?.disabledReason, "git_unknown");
  assert.equal(
    getUploadGithubDisabledReason(gitWithRemoteUnknownState, false),
    "git_unknown"
  );

  // Remote missing -> upload_github hidden, create_github shown
  const sectionsNoRemote = buildCardActionSections(
    baseRibProject,
    false,
    gitNoRemote
  );
  assert.equal(
    sectionsNoRemote[0].some((i) => i.id === "upload_github"),
    false,
    "upload_github must not appear when remote is missing"
  );
  assert.equal(
    sectionsNoRemote[0].some((i) => i.id === "create_github"),
    true,
    "create_github must stay visible when remote is missing"
  );
  assert.equal(showUploadGithubAction(gitNoRemote), false);

  // Busy project -> upload_github disabled with busy
  const sectionsBusy = buildCardActionSections(
    baseRibProject,
    true,
    gitWithRemoteDirty
  );
  const busyUpload = sectionsBusy[0].find((i) => i.id === "upload_github");
  assert.equal(busyUpload?.disabled, true);
  assert.equal(busyUpload?.disabledReason, "busy");

  // Hidden project -> upload_github still works identically
  const sectionsHidden = buildCardActionSections(
    { ...baseRibProject, hidden: true },
    false,
    gitWithRemoteDirty
  );
  const hiddenUpload = sectionsHidden[0].find((i) => i.id === "upload_github");
  assert.equal(hiddenUpload?.disabled, false);

  // Non-Rib Git project with remote -> branches and upload_github available in section 1
  const sectionsNonRib = buildCardActionSections(
    { manifest_state: "none", extras: [], removable: true, hidden: false },
    false,
    gitWithRemoteAhead
  );
  assert.deepEqual(
    sectionsNonRib[0].map((i) => i.id),
    ["branches", "upload_github"]
  );
  const nonRibUpload = sectionsNonRib[0].find((i) => i.id === "upload_github");
  assert.equal(nonRibUpload?.disabled, false);

  // Strings and wiring
  assert.ok(
    deBlock.includes('"projects.btnUploadGithub": "Zu GitHub hochladen"') &&
      enBlock.includes('"projects.btnUploadGithub": "Upload to GitHub"') &&
      deBlock.includes(
        '"projects.actionDisabled.alreadyOnGithub": "Alles ist schon auf GitHub"'
      ) &&
      enBlock.includes(
        '"projects.actionDisabled.alreadyOnGithub": "Everything is already on GitHub"'
      ) &&
      deBlock.includes('"projects.gitNotPushed": "Nicht auf GitHub ({count})"') &&
      enBlock.includes('"projects.gitNotPushed": "Not on GitHub ({count})"'),
    "Upload to GitHub menu, reason, and Not on GitHub chip strings must match DE and EN"
  );
  const myProjectsSrc17 = readFileSync(
    resolve(appRoot, "src/components/MyProjectsView.tsx"),
    "utf8"
  );
  assert.ok(
    myProjectsSrc17.includes('case "upload_github":') &&
      myProjectsSrc17.includes("getUploadGithubTarget(") &&
      myProjectsSrc17.includes("projects.actionDisabled.alreadyOnGithub"),
    "MyProjectsView must wire upload_github to getUploadGithubTarget and alreadyOnGithub reason"
  );
}

// =========================================================================
// 0.18.0 Etappe 1: Node/TypeScript backend + small items (11-14)
// =========================================================================
{
  // 1. Order and normalization
  assert.deepEqual(ECOSYSTEM_ORDER, [
    "python",
    "node",
    "rust",
    "go",
    "java",
    "kotlin",
    "frontend",
    "desktop",
  ]);
  assert.deepEqual(
    normalizeEcosystems(["desktop", "frontend", "node"]),
    ["node", "frontend", "desktop"],
    "normalizeEcosystems must preserve node in canonical order"
  );
  assert.deepEqual(
    normalizeEcosystems(["python", "node", "frontend"]),
    ["python", "frontend"],
    "normalizeEcosystems must keep at most one backend"
  );

  // 2-4. Backend switching, clearing other language's add-ons & Python-only fields
  const pyDraftWithExtras = {
    ecosystems: ["python", "frontend"],
    based_on_preset: null,
    project_name: "demo",
    readme_intro: "",
    template_options: {
      python_version: "3.13",
      addons: ["api"],
      ci: true,
      dockerfile: true,
      agents_md: true,
      precommit: true,
      dependabot: true,
      frontend_framework: "react",
      frontend_addons: ["tailwind"],
      desktop_identifier: null,
    },
    catalog_packages: ["fastapi", "httpx"],
    extra_packages: ["rich"],
    suggested_extra_packages: ["typer"],
    folders: [],
    github: {
      create: false,
      repo_name: "",
      visibility: "private",
      license: null,
      description: "",
      push: false,
    },
    docker_build: false,
    docker_push: [],
    docker_hub_user: "",
    apps_to_open: [],
  };

  const switchedToNode = sanitizeDraftForEngine(
    toggleEcosystemInDraft(pyDraftWithExtras, "node", "3.13", "react")
  );
  assert.deepEqual(switchedToNode.ecosystems, ["node", "frontend"]);
  assert.equal(hasNodeEcosystem(switchedToNode), true);
  assert.equal(hasBackendEcosystem(switchedToNode), true);
  assert.equal(getActiveBackend(switchedToNode), "node");
  assert.deepEqual(switchedToNode.template_options.addons, []);
  assert.equal(switchedToNode.template_options.python_version, null);
  assert.equal(
    switchedToNode.template_options.precommit,
    true,
    "precommit must survive switching from Python to Node"
  );
  assert.deepEqual(switchedToNode.catalog_packages, []);
  assert.deepEqual(switchedToNode.extra_packages, []);
  assert.deepEqual(switchedToNode.suggested_extra_packages, []);
  // CI, Dockerfile, AGENTS.md, Dependabot preserved for Node
  assert.equal(switchedToNode.template_options.ci, true);
  assert.equal(switchedToNode.template_options.dockerfile, true);
  assert.equal(switchedToNode.template_options.agents_md, true);
  assert.equal(switchedToNode.template_options.dependabot, true);

  // Keeping hono through sanitizeDraftForEngine
  const nodeWithHono = sanitizeDraftForEngine({
    ...switchedToNode,
    template_options: {
      ...switchedToNode.template_options,
      addons: ["hono"],
    },
  });
  assert.deepEqual(
    nodeWithHono.template_options.addons,
    ["hono"],
    "sanitizeDraftForEngine must keep hono when node is active"
  );

  // Switching back from node+hono to python clears hono
  const switchedToPython = sanitizeDraftForEngine(
    toggleEcosystemInDraft(nodeWithHono, "python", "3.13", "react")
  );
  assert.deepEqual(switchedToPython.ecosystems, ["python", "frontend"]);
  assert.deepEqual(switchedToPython.template_options.addons, []);
  assert.equal(switchedToPython.template_options.python_version, "3.13");

  // 3. Backend add-on filtering: hono never appears under python
  const sampleAddons = [
    { id: "api", ecosystem: "python", label: "API", detail: "", adds: "", auto_packages: [] },
    { id: "mcp_server", ecosystem: "python", label: "MCP", detail: "", adds: "", auto_packages: [] },
    { id: "hono", ecosystem: "node", label: "Hono", detail: "", adds: "", auto_packages: [] },
  ];
  assert.deepEqual(
    filterAddonsForBackend(sampleAddons, "python").map((a) => a.id),
    ["api", "mcp_server"],
    "hono must never appear under python"
  );
  assert.deepEqual(
    filterAddonsForBackend(sampleAddons, "node").map((a) => a.id),
    ["hono"],
    "python addons must never appear under node"
  );

  // 6-7. Desktop start command & applyProjectEquipmentToDraft with node+hono
  assert.equal(
    buildDesktopStartCommand("~/Developer/my-node-app", true),
    "cd ~/Developer/my-node-app/frontend && npm run tauri dev"
  );
  const nodeDraftFromProject = applyProjectEquipmentToDraft(
    {
      ecosystems: ["node", "frontend"],
      template_options: {
        python_version: null,
        addons: ["hono"],
        ci: true,
        dockerfile: true,
        agents_md: true,
        dependabot: true,
        frontend_framework: "react",
        frontend_addons: [],
      },
      catalog_packages: [],
      extra_packages: [],
      folders: [],
    },
    pyDraftWithExtras,
    {
      defaults: { python_version: "3.13", frontend_framework: "react" },
      frontend_addons: [],
    }
  );
  assert.deepEqual(nodeDraftFromProject.ecosystems, ["node", "frontend"]);
  assert.deepEqual(nodeDraftFromProject.template_options.addons, ["hono"]);
  assert.equal(nodeDraftFromProject.template_options.dependabot, true);

  // 8. Review auto-recheck covers "backend" item
  for (const key of [
    "backend.node_missing",
    "backend.node_too_old",
    "backend.npm_missing",
  ]) {
    assert.equal(
      realIsBlockedByOutsideFix({
        can_generate: false,
        items: [{ id: "backend", status: "error", key }],
      }),
      true,
      `dockerPoll must trigger auto-recheck for ${key}`
    );
  }
  assert.equal(
    realIsBlockedByOutsideFix({
      can_generate: false,
      items: [{ id: "backend", status: "ok", key: "backend.ok" }],
    }),
    false
  );

  // 9-10. addon_needs_node & My projects chip for Node/TypeScript
  assert.equal(
    getRetrofitReasonKey("addon_needs_node"),
    "retrofit.reason.addon_needs_node"
  );
  assert.deepEqual(
    buildProjectCardChips(
      {
        manifest_state: "ok",
        ecosystems: ["node", "frontend"],
        frontend_framework: "react",
        addons: ["hono"],
        frontend_addons: [],
        extras: ["ci"],
      },
      {
        python: "Python",
        node: "Node/TypeScript",
        frontend: "Frontend",
        desktop: "Desktop",
        frameworks: { react: "React" },
        addons: { hono: "API-Dienst (Hono)" },
        frontendAddons: {},
        extras: {
          ci: "CI",
          dockerfile: "Dockerfile",
          agents_md: "AGENTS.md",
          dependabot: "Dependabot",
          precommit: "Pre-commit",
        },
      }
    ),
    ["Node/TypeScript", "React", "API-Dienst (Hono)", "CI"]
  );

  // 11. Pull Request uses git.is_default_branch with main/master fallback
  assert.equal(
    showCreatePullRequestAction({
      is_repo: true,
      branch: "develop",
      detached: false,
      dirty: false,
      github_url: "https://github.com/a/b",
      has_remote: true,
      is_default_branch: true,
    }),
    false,
    "PR must be hidden when is_default_branch is true even if branch is not main/master"
  );
  assert.equal(
    showCreatePullRequestAction({
      is_repo: true,
      branch: "main",
      detached: false,
      dirty: false,
      github_url: "https://github.com/a/b",
      has_remote: true,
      is_default_branch: false,
    }),
    true,
    "PR must be shown when is_default_branch is explicitly false"
  );
  assert.equal(
    showCreatePullRequestAction({
      is_repo: true,
      branch: "main",
      detached: false,
      dirty: false,
      github_url: "https://github.com/a/b",
      has_remote: true,
      is_default_branch: null,
    }),
    false,
    "PR must fall back to main/master check when is_default_branch is null"
  );

  // 12. Upload to GitHub hidden when has_remote is true and github_url is null (non-GitHub remote)
  assert.equal(
    showUploadGithubAction({
      is_repo: true,
      branch: "main",
      detached: false,
      dirty: true,
      ahead: 1,
      github_url: null,
      has_remote: true,
    }),
    false,
    "Upload to GitHub must be hidden for non-GitHub remotes (github_url: null)"
  );

  // 13-14. Push button shortcut hint & card-actions-menu scroll/height safety at 1280x800
  const publishSrc18 = readFileSync(
    resolve(appRoot, "src/components/PublishModal.tsx"),
    "utf8"
  );
  assert.ok(
    publishSrc18.includes('!running && pushActionMode === "default"') &&
      publishSrc18.includes("getPushPrimaryLabelKey(pushError !== null)"),
    "PublishModal push button must display shortcut hint when push shortcut is active"
  );
  const ribCssSrc18 = readFileSync(
    resolve(appRoot, "src/styles/rib.css"),
    "utf8"
  );
  const myProjectsSrc18 = readFileSync(
    resolve(appRoot, "src/components/MyProjectsView.tsx"),
    "utf8"
  );
  assert.ok(
    ribCssSrc18.includes("max-height: calc(100vh - 16px);") &&
      ribCssSrc18.includes("overflow-y: auto;") &&
      myProjectsSrc18.includes("actionsMenuRef.current.contains(e.target)"),
    "Card actions menu must stay scrollable and not close on internal scroll at 1280x800"
  );

  // Backend switch confirmation (Python <-> Node)
  const cleanPyDraft = {
    ...pyDraftWithExtras,
    template_options: {
      ...pyDraftWithExtras.template_options,
      addons: [],
      precommit: false,
    },
    catalog_packages: [],
    extra_packages: [],
    suggested_extra_packages: [],
  };
  const cleanNodeDraft = {
    ...cleanPyDraft,
    ecosystems: ["node", "frontend"],
    template_options: {
      ...cleanPyDraft.template_options,
      python_version: null,
    },
  };
  const pyPreset = {
    id: "fastapi-preset",
    name: "FastAPI",
    description: "",
    revision: "rev1",
    settings: {
      ecosystems: ["python"],
      template_options: pyDraftWithExtras.template_options,
      catalog_packages: [],
      folders: [],
    },
  };
  const nodePreset = {
    id: "hono-preset",
    name: "Hono",
    description: "",
    revision: "rev1",
    settings: {
      ecosystems: ["node"],
      template_options: cleanNodeDraft.template_options,
      catalog_packages: [],
      folders: [],
    },
  };

  // Python -> Node with Python selections -> confirm
  assert.deepEqual(
    getBackendSwitchConfirmation(pyDraftWithExtras, "node", null),
    {
      confirm: true,
      from: "python",
      target: "node",
      clearUnfitPreset: false,
      losesPythonSelection: true,
      losesNodeSelection: false,
      losesBackendAddons: false,
      losesBackendPackages: false,
    },
    "Switching Python -> Node with picked packages/addons/precommit must require confirmation"
  );
  // Python -> Node with unfit preset -> confirm
  assert.deepEqual(
    getBackendSwitchConfirmation(cleanPyDraft, "node", pyPreset),
    {
      confirm: true,
      from: "python",
      target: "node",
      clearUnfitPreset: true,
      losesPythonSelection: false,
      losesNodeSelection: false,
      losesBackendAddons: false,
      losesBackendPackages: false,
    },
    "Switching Python -> Node with unfit preset must require confirmation"
  );
  // Clean Python -> Node -> immediate switch (no confirm)
  assert.deepEqual(
    getBackendSwitchConfirmation(cleanPyDraft, "node", null),
    { confirm: false },
    "Switching clean Python -> Node must switch immediately without confirmation"
  );
  // Node -> Python with unfit preset -> confirm
  assert.deepEqual(
    getBackendSwitchConfirmation(cleanNodeDraft, "python", nodePreset),
    {
      confirm: true,
      from: "node",
      target: "python",
      clearUnfitPreset: true,
      losesPythonSelection: false,
      losesNodeSelection: false,
      losesBackendAddons: false,
      losesBackendPackages: false,
    },
    "Switching Node -> Python with unfit preset must require confirmation"
  );
  // Node -> Python with hono addon -> confirm
  assert.deepEqual(
    getBackendSwitchConfirmation(
      {
        ...cleanNodeDraft,
        template_options: { ...cleanNodeDraft.template_options, addons: ["hono"] },
      },
      "python",
      null
    ),
    {
      confirm: true,
      from: "node",
      target: "python",
      clearUnfitPreset: false,
      losesPythonSelection: false,
      losesNodeSelection: true,
      losesBackendAddons: true,
      losesBackendPackages: false,
    },
    "Switching Node -> Python with hono addon must require confirmation"
  );
  // Clean Node -> Python -> immediate switch
  assert.deepEqual(
    getBackendSwitchConfirmation(cleanNodeDraft, "python", null),
    { confirm: false },
    "Switching clean Node -> Python must switch immediately without confirmation"
  );

  // Wiring check in App.tsx & EN/DE wording
  const appSrc18Switch = readFileSync(resolve(appRoot, "src/App.tsx"), "utf8");
  assert.ok(
    appSrc18Switch.includes("getBackendSwitchConfirmation(") &&
      appSrc18Switch.includes('confirmDialog?.type === "switch_backend"') &&
      appSrc18Switch.includes("applyEcosystemToggle(target, clearPreset);"),
    "App.tsx must gate backend switching via getBackendSwitchConfirmation and switch to target on confirm"
  );
  const uiSrc18Switch = readFileSync(
    resolve(appRoot, "src/i18n/uiStrings.ts"),
    "utf8"
  );
  assert.ok(
    uiSrc18Switch.includes('"modal.switchBackendTitle": "Backend auf {target} wechseln?"') &&
      uiSrc18Switch.includes('"modal.switchBackendTitle": "Switch backend to {target}?"'),
    "Switch backend dialog title must exist in DE and EN"
  );

  // Dependabot option on Tab 2: default off, preserved in sanitize/reset/unsaved-check, shown in SaveRecipeModal
  const sanitizedNoDep = sanitizeDraftForEngine({
    ...cleanPyDraft,
    template_options: {
      ...cleanPyDraft.template_options,
      dependabot: undefined,
    },
  });
  assert.equal(
    sanitizedNoDep.template_options.dependabot,
    false,
    "dependabot must default to false when omitted"
  );
  const sanitizedWithDep = sanitizeDraftForEngine({
    ...cleanNodeDraft,
    template_options: {
      ...cleanNodeDraft.template_options,
      dependabot: true,
    },
  });
  assert.equal(
    sanitizedWithDep.template_options.dependabot,
    true,
    "dependabot must survive sanitizeDraftForEngine on Node drafts"
  );
  assert.equal(
    resetDraftForNextProject(sanitizedWithDep).template_options.dependabot,
    true,
    "dependabot must survive resetDraftForNextProject"
  );
  assert.equal(
    hasUnsavedFormChanges(sanitizedWithDep, sanitizedNoDep, null, false),
    true,
    "Toggling dependabot must count as unsaved form change"
  );
  assert.ok(
    appSrc18Switch.includes('getUiText("sec2.optDependabot", lang)') &&
      appSrc18Switch.includes('getUiText("sec2.optDependabotHint", lang)') &&
      appSrc18Switch.includes("dependabot: e.target.checked"),
    "App.tsx must render Dependabot checkbox on Tab 2"
  );
  const modalsSrc18Dep = readFileSync(
    resolve(appRoot, "src/components/Modals.tsx"),
    "utf8"
  );
  assert.ok(
    modalsSrc18Dep.includes("draft?.template_options.dependabot") &&
      modalsSrc18Dep.includes('getUiText("sec2.optDependabot", lang)'),
    "SaveRecipeModal must list Dependabot in the setup summary"
  );
  assert.ok(
    uiSrc18Switch.includes('"sec2.optDependabot": "Dependabot"') &&
      uiSrc18Switch.includes("Wirkt erst auf GitHub.") &&
      uiSrc18Switch.includes("Only takes effect on GitHub."),
    "Dependabot EN/DE labels and GitHub hints must be present in uiStrings.ts"
  );

  // Unified Backend card with language dropdown (replaces separate Python/Node cards & group box)
  assert.equal(
    appSrc18Switch.includes("ecosystem-backend-group") ||
      ribCssSrc18.includes("ecosystem-backend-group") ||
      ribCssSrc18.includes("ecosystem-group-caption") ||
      uiSrc18Switch.includes("sec1.backendGroup"),
    false,
    "Removed backend group box, CSS classes and sec1.backendGroup string must be gone"
  );
  assert.ok(
    appSrc18Switch.includes('getUiText("sec1.partBackend", lang)') &&
      appSrc18Switch.includes('getUiText("sec1.partBackendDesc", lang') &&
      /getUiText\(\s*"sec1\.backendLanguage",\s*lang\s*\)/.test(appSrc18Switch) &&
      appSrc18Switch.includes("value={activeBackend}") &&
      /handleToggleEcosystem\(\s*activeBackend \?\? defaultBackendId\s*\)/.test(
        appSrc18Switch
      ) &&
      appSrc18Switch.includes('backendOptionsList.find((b) => b.id === "python")?.id'),
    "App.tsx must render one Backend card with Python default and language dropdown wired to handleToggleEcosystem"
  );
  assert.ok(
    uiSrc18Switch.includes('"sec1.partBackend": "Backend"') &&
      uiSrc18Switch.includes('"sec1.backendLanguage": "Backend-Sprache"') &&
      uiSrc18Switch.includes('"sec1.backendLanguage": "Backend language"'),
    "Unified Backend card EN/DE strings must exist in uiStrings.ts"
  );

  // Contract 5.23: Bring into default branch & branch cleanup
  const nonDefaultGit = {
    is_repo: true,
    branch: "rib-refit",
    detached: false,
    dirty: false,
    ahead: 1,
    github_url: "https://github.com/octocat/demo",
    has_remote: true,
    is_default_branch: false,
  };
  assert.equal(
    showMergeIntoDefaultAction(nonDefaultGit),
    true,
    "merge_into_default must be visible when is_default_branch is false"
  );
  assert.equal(
    showMergeIntoDefaultAction({ ...nonDefaultGit, is_default_branch: true }),
    false,
    "merge_into_default must be hidden on the default branch"
  );
  assert.equal(
    showMergeIntoDefaultAction({ ...nonDefaultGit, is_default_branch: null }),
    false,
    "merge_into_default must be hidden when is_default_branch is null"
  );
  assert.equal(
    showMergeIntoDefaultAction({ ...nonDefaultGit, detached: true }),
    false,
    "merge_into_default must be hidden on detached HEAD"
  );
  const mergeMenuSections = buildCardActionSections(
    {
      manifest_state: "ok",
      extras: ["ci"],
      removable: false,
      hidden: false,
    },
    false,
    nonDefaultGit
  );
  assert.equal(
    mergeMenuSections[0].some((i) => i.id === "branches"),
    true,
    "Card menu must contain branches for a Git project on a side branch"
  );
  const defaultMenuSections = buildCardActionSections(
    {
      manifest_state: "ok",
      extras: ["ci"],
      removable: false,
      hidden: false,
    },
    false,
    { ...nonDefaultGit, is_default_branch: true }
  );
  assert.equal(
    defaultMenuSections[0].some((i) => i.id === "branches"),
    true,
    "Card menu must also contain branches on the default branch"
  );
  const nonRepoMenuSections = buildCardActionSections(
    {
      manifest_state: "ok",
      extras: ["ci"],
      removable: false,
      hidden: false,
    },
    false,
    { ...nonDefaultGit, is_repo: false }
  );
  assert.equal(
    nonRepoMenuSections[0].some((i) => i.id === "branches"),
    false,
    "Card menu must not contain branches when project is not a Git repo"
  );

  // Commit & push entry point visibility
  assert.equal(
    canOfferMergeAfterCommit({ committed: ["a.py"] }, false),
    true
  );
  assert.equal(
    canOfferMergeAfterCommit({ committed: ["a.py"] }, true),
    false
  );
  assert.equal(
    canOfferMergeAfterCommit({ committed: ["a.py"] }, null),
    false
  );
  assert.equal(
    canOfferMergeAfterPush(
      {
        pushed: 1,
        branch: "rib-refit",
        github_url: "https://github.com/a/b",
        upstream_set: false,
        removed_remote_branches: [],
        kept_remote_branches: [],
      },
      { is_default_branch: false }
    ),
    true
  );
  assert.equal(
    canOfferMergeAfterPush(
      {
        pushed: 1,
        branch: "main",
        github_url: "https://github.com/a/b",
        upstream_set: false,
        removed_remote_branches: [],
        kept_remote_branches: [],
      },
      { is_default_branch: true }
    ),
    false
  );

  // Every MergeBlockedReason has EN and DE text (10 including unknown_branch)
  assert.equal(MERGE_BLOCKED_REASONS.length, 10);
  const enSplit = uiSrc18Switch.slice(
    uiSrc18Switch.indexOf("en: {"),
    uiSrc18Switch.indexOf("de: {")
  );
  const deSplit = uiSrc18Switch.slice(uiSrc18Switch.indexOf("de: {"));
  for (const reason of MERGE_BLOCKED_REASONS) {
    const key = getMergeBlockedReasonKey(reason);
    assert.ok(key, `MergeBlockedReason '${reason}' must map to a uiStrings key`);
    assert.ok(
      enSplit.includes(`"${key}":`) && deSplit.includes(`"${key}":`),
      `MergeBlockedReason key '${key}' must exist in both EN and DE`
    );
  }
  assert.ok(
    deSplit.includes('"merge.reason.diverged"') &&
      deSplit.includes("Pull Request") &&
      enSplit.includes('"merge.reason.diverged"') &&
      enSplit.includes("pull request"),
    "diverged reason must recommend a pull request in DE and EN"
  );

  // Confirm & push offer after merge only with has_remote
  assert.equal(
    canConfirmMergeIntoDefault(
      {
        branch: "rib-refit",
        detached: false,
        target: "main",
        commits: 2,
        has_remote: true,
        removes_branches: ["rib-refit"],
        blocked: null,
      },
      false
    ),
    true
  );
  assert.equal(
    canConfirmMergeIntoDefault(
      {
        branch: "rib-refit",
        detached: false,
        target: "main",
        commits: 0,
        has_remote: true,
        removes_branches: [],
        blocked: "diverged",
      },
      false
    ),
    false
  );
  assert.equal(canOfferPushAfterMerge({ has_remote: true }), true);
  assert.equal(
    canOfferPushAfterMerge({ has_remote: false }),
    false,
    "Push offer after merge must only show when has_remote is true"
  );

  // Remote branch cleanup note only when non-empty + GitHub vs remote target
  assert.equal(shouldShowRemoteBranchCleanupNote(["rib-refit"]), true);
  assert.equal(
    shouldShowRemoteBranchCleanupNote([]),
    false,
    "Remote removal note must not show when list is empty"
  );
  assert.equal(shouldShowRemoteBranchCleanupNote(null), false);
  assert.equal(
    getRemoteCleanupTargetKind("https://github.com/octocat/demo"),
    "github"
  );
  assert.equal(getRemoteCleanupTargetKind(null), "remote");

  // Component wiring checks for MergeIntoDefaultModal & PublishModal
  const toolsSrc523 = readFileSync(
    resolve(appRoot, "src/components/ProjectToolsModals.tsx"),
    "utf8"
  );
  const publishSrc523 = readFileSync(
    resolve(appRoot, "src/components/PublishModal.tsx"),
    "utf8"
  );
  assert.ok(
    toolsSrc523.includes("export function MergeIntoDefaultModal") &&
      toolsSrc523.includes("merge.localOnlyNote") &&
      toolsSrc523.includes("preview.removes_branches.length > 0") &&
      toolsSrc523.includes("result.removed_branches.length > 0") &&
      toolsSrc523.includes("result.kept_branches.length > 0") &&
      toolsSrc523.includes("canOfferPushAfterMerge(result)"),
    "MergeIntoDefaultModal must wire local-only note, branch removal preview/result, kept hint, and conditional push offer"
  );
  assert.ok(
    publishSrc523.includes("canOfferMergeAfterCommit(") &&
      publishSrc523.includes("canOfferMergeAfterPush(pushResult, pushPreview)") &&
      publishSrc523.includes("canOfferPrAfterPush(pushResult, pushPreview)") &&
      publishSrc523.includes("pushPreview.removes_remote_branches") &&
      publishSrc523.includes("pushResult.removed_remote_branches") &&
      publishSrc523.includes("pushResult.kept_remote_branches"),
    "PublishModal must wire merge offers after commit & push, keep PR offer, and render remote branch cleanup notes"
  );

  // =========================================================================
  // 0.18.0: Contract 5.24 — Branch overview window ("Arbeitsstände")
  // =========================================================================
  assert.equal(showBranchesAction({ is_repo: true }), true);
  assert.equal(showBranchesAction({ is_repo: false }), false);
  assert.equal(showBranchesAction(null), false);

  assert.equal(BRANCH_STATES.length, 6);
  for (const state of BRANCH_STATES) {
    const key = getBranchStateKey(state);
    assert.ok(
      enSplit.includes(`"${key}":`) && deSplit.includes(`"${key}":`),
      `BranchState '${state}' key '${key}' must exist in both EN and DE`
    );
  }

  assert.equal(BRANCH_ACTIONS.length, 6);
  for (const action of BRANCH_ACTIONS) {
    const key = getBranchActionLabelKey(action);
    assert.ok(
      enSplit.includes(`"${key}":`) && deSplit.includes(`"${key}":`),
      `BranchAction '${action}' key '${key}' must exist in both EN and DE`
    );
  }

  // Main unpushed variants
  for (const unpushed of [null, 0, 3]) {
    const key = getMainBranchUnpushedKey(unpushed);
    assert.ok(
      enSplit.includes(`"${key}":`) && deSplit.includes(`"${key}":`),
      `Main unpushed key '${key}' must exist in both EN and DE`
    );
  }

  // Diverged extra hint logic
  assert.equal(
    getDivergedExtraHintKey(
      { state: "diverged", actions: ["switch"] },
      "https://github.com/octocat/demo"
    ),
    "branches.divergedHint.github"
  );
  assert.equal(
    getDivergedExtraHintKey({ state: "diverged", actions: ["switch"] }, null),
    "branches.divergedHint.terminal"
  );
  assert.equal(
    getDivergedExtraHintKey(
      { state: "diverged", actions: ["pull_request"] },
      "https://github.com/octocat/demo"
    ),
    null,
    "Diverged extra hint must not append when pull_request action is already present"
  );
  assert.equal(
    getDivergedExtraHintKey(
      { state: "ahead", actions: ["merge"] },
      "https://github.com/octocat/demo"
    ),
    null
  );

  // All switch_branch & cleanup_branch publish_blocked reasons map to EN/DE texts
  for (const reason of [
    "not_a_repo",
    "unknown_branch",
    "operation_in_progress",
    "git_unreadable",
    "uncommitted_changes",
    "not_ribs_branch",
    "no_default_branch",
    "not_merged",
  ]) {
    const key = getBranchErrorReasonKey(reason);
    assert.ok(key, `Branch error reason '${reason}' must map to a uiStrings key`);
    assert.ok(
      enSplit.includes(`"${key}":`) && deSplit.includes(`"${key}":`),
      `Branch error reason key '${key}' must exist in both EN and DE`
    );
  }

  // Plural-safe merge texts
  assert.ok(
    deSplit.includes("Danach wird aufgeräumt, was dann überflüssig ist: {branches}.") &&
      deSplit.includes("Hinweis: Nicht aufgeräumt: {branches}. Das stört nicht."),
    "German plural-safe merge cleanup texts must match contract"
  );

  // formatCommitDate handles valid ISO date and invalid fallback
  assert.ok(
    formatCommitDate("2026-12-27T14:30:00Z", "de").length > 0 &&
      formatCommitDate("not-a-date", "de") === "not-a-date"
  );

  // Component wiring: buttons come strictly from row.actions, merge passes row.name, cleanup confirms
  assert.ok(
    toolsSrc523.includes("export function BranchesModal") &&
      toolsSrc523.includes("row.actions.map((action) =>") &&
      toolsSrc523.includes("onOpenMerge(project, row.name)") &&
      toolsSrc523.includes("setConfirmCleanupBranch(row.name)") &&
      toolsSrc523.includes("data.more > 0") &&
      toolsSrc523.includes("onFetchPreview(project, branch)") &&
      toolsSrc523.includes("onConfirm(project, branch)"),
    "BranchesModal must render buttons strictly from row.actions, pass row.name to merge, confirm cleanup, and handle more > 0"
  );
  const myProjectsSrc524 = readFileSync(
    resolve(appRoot, "src/components/MyProjectsView.tsx"),
    "utf8"
  );
  assert.ok(
    myProjectsSrc524.includes('className="project-git-branch is-clickable mono-inline"') &&
      myProjectsSrc524.includes("onClick={() => onOpenBranches(project)}") &&
      myProjectsSrc524.includes("☰"),
    "MyProjectsView branch pill must be clickable, show ☰, and open the branch overview"
  );

  // Hand-test fixes: portals & window stacking order for all paths from BranchesModal
  const publishModalSrc524 = readFileSync(
    resolve(appRoot, "src/components/PublishModal.tsx"),
    "utf8"
  );
  const githubRepoModalSrc524 = readFileSync(
    resolve(appRoot, "src/components/GitHubRepoModal.tsx"),
    "utf8"
  );
  assert.ok(
    publishModalSrc524.includes("createPortal(") &&
      githubRepoModalSrc524.includes("createPortal("),
    "PublishModal and GitHubRepoModal must render via createPortal so they stack above BranchesModal"
  );
  const appSrc524 = readFileSync(resolve(appRoot, "src/App.tsx"), "utf8");
  const idxBranches = appSrc524.indexOf("{branchesModal && (");
  const idxPublish = appSrc524.indexOf("{publishModal && (");
  const idxGithub = appSrc524.indexOf("{githubRepoModal && (");
  const idxPr = appSrc524.indexOf("{pullRequestModal && (");
  const idxMerge = appSrc524.indexOf("{mergeModal && (");
  assert.ok(
    idxBranches > 0 &&
      idxBranches < idxPublish &&
      idxBranches < idxGithub &&
      idxBranches < idxPr &&
      idxBranches < idxMerge,
    "BranchesModal must be rendered before PublishModal, GitHubRepoModal, PullRequestModal, and MergeIntoDefaultModal"
  );
  assert.ok(
    appSrc524.includes("publishModal || githubRepoModal || pullRequestModal || mergeModal"),
    "BranchesModal suspended guard must cover all child/follow-up modals"
  );

  // Immediate branches reload on successful merge (not only on close)
  const mergeHandlerStart = appSrc524.indexOf("const handleRunMergeIntoDefault = useCallback(");
  const mergeHandlerEnd = appSrc524.indexOf("const handleFetchPrPreview = useCallback(", mergeHandlerStart);
  const mergeHandlerBody = appSrc524.slice(mergeHandlerStart, mergeHandlerEnd);
  assert.ok(
    mergeHandlerBody.includes("setBranchesModal(") &&
      mergeHandlerBody.includes("reloadNonce: prev.reloadNonce + 1"),
    "handleRunMergeIntoDefault must reload BranchesModal immediately after a successful merge"
  );

  // Visible switch hint below title only when at least one row has switch action
  assert.ok(
    toolsSrc523.includes('row.actions.includes("switch")') &&
      toolsSrc523.includes('getUiText("branches.switchHint", lang)'),
    "BranchesModal must show the visible switch hint only when a row has the switch action"
  );

  // Earlier branches included in merge
  assert.deepEqual(
    getIncludedEarlierBranches({
      branch: "rib-refit-2",
      removes_branches: ["rib-refit", "rib-refit-2"],
    }),
    ["rib-refit"]
  );
  assert.deepEqual(
    getIncludedEarlierBranches({
      branch: "rib-refit",
      removes_branches: ["rib-refit"],
    }),
    []
  );
  assert.ok(
    toolsSrc523.indexOf("merge.includedEarlierBranchesNote") > 0 &&
      toolsSrc523.indexOf("merge.includedEarlierBranchesNote") <
        toolsSrc523.indexOf("merge.removesBranchesNote"),
    "MergeIntoDefaultModal must show merge.includedEarlierBranchesNote before merge.removesBranchesNote"
  );

  // No German or English UI string uses "push" outside quoted terminal commands ("git push")
  for (const [key, val] of Object.entries(uiStrings.de)) {
    const withoutQuotedCmd = String(val).replace(/\bgit push\b/gi, "");
    assert.ok(
      !/push/i.test(withoutQuotedCmd),
      `German UI string "${key}" must use hochladen/Upload instead of push: ${val}`
    );
  }
  for (const [key, val] of Object.entries(uiStrings.en)) {
    const withoutQuotedCmd = String(val).replace(/\bgit push\b/gi, "");
    assert.ok(
      !/push/i.test(withoutQuotedCmd),
      `English UI string "${key}" must use upload instead of push: ${val}`
    );
  }

  // =========================================================================
  // 0.18.0 Etappe 2: Rust backend (axum) & hand-test fixes
  // =========================================================================
  assert.deepEqual(normalizeEcosystems(["rust"]), ["rust"]);
  assert.deepEqual(normalizeEcosystems(["python", "rust"]), ["python"]);
  assert.deepEqual(normalizeEcosystems(["rust", "node", "frontend"]), [
    "node",
    "frontend",
  ]);
  assert.deepEqual(normalizeEcosystems(["rust", "frontend", "desktop"]), [
    "rust",
    "frontend",
    "desktop",
  ]);
  assert.equal(getActiveBackend(["rust", "frontend"]), "rust");

  const rustAddons = filterAddonsForBackend(
    mocks.app.get_options.addons,
    "rust"
  );
  assert.ok(
    rustAddons.some((a) => a.id === "axum") &&
      !rustAddons.some((a) => a.id === "api" || a.id === "hono"),
    "Rust add-ons must include axum and exclude python/node add-ons"
  );
  const pyAddonsCheck = filterAddonsForBackend(
    mocks.app.get_options.addons,
    "python"
  );
  assert.ok(
    !pyAddonsCheck.some((a) => a.id === "axum"),
    "Python add-ons must never include axum"
  );

  // Switching Python (with selections) -> Rust clears Python-only fields and triggers confirmation
  const pyDraftWithData = {
    ecosystems: ["python", "frontend"],
    based_on_preset: null,
    project_name: "demo-rust",
    readme_intro: "",
    catalog_packages: ["httpx"],
    extra_packages: [],
    suggested_extra_packages: [],
    extra_folders: [],
    docker_build: false,
    docker_push: [],
    docker_hub_user: "",
    apps_to_open: [],
    github: {
      create: false,
      visibility: "private",
      repo_name: "",
      description: "",
      push_initial_commit: false,
    },
    template_options: {
      python_version: "3.13",
      addons: ["api"],
      frontend_framework: "react",
      frontend_addons: [],
      desktop_identifier: null,
      ci: true,
      dockerfile: false,
      agents_md: true,
      dependabot: false,
      precommit: true,
    },
  };
  const switchPyToRustConfirm = getBackendSwitchConfirmation(
    pyDraftWithData,
    "rust",
    null
  );
  assert.equal(switchPyToRustConfirm.confirm, true);
  if (switchPyToRustConfirm.confirm) {
    assert.equal(switchPyToRustConfirm.from, "python");
    assert.equal(switchPyToRustConfirm.target, "rust");
    assert.equal(switchPyToRustConfirm.losesPythonSelection, true);
  }
  const toggledToRust = sanitizeDraftForEngine(
    toggleEcosystemInDraft(pyDraftWithData, "rust", "3.13", "react")
  );
  assert.deepEqual(toggledToRust.ecosystems, ["rust", "frontend"]);
  assert.equal(toggledToRust.template_options.python_version, null);
  assert.deepEqual(toggledToRust.template_options.addons, []);
  assert.equal(
    toggledToRust.template_options.precommit,
    true,
    "precommit must survive switching from Python to Rust"
  );
  assert.deepEqual(toggledToRust.catalog_packages, []);

  // Switching Rust (with axum) -> Node triggers confirmation and clears axum
  const rustDraftWithAxum = sanitizeDraftForEngine({
    ...toggledToRust,
    template_options: {
      ...toggledToRust.template_options,
      addons: ["axum"],
    },
  });
  assert.deepEqual(
    rustDraftWithAxum.template_options.addons,
    ["axum"],
    "sanitizeDraftForEngine must preserve axum for rust backend"
  );
  const switchRustToNodeConfirm = getBackendSwitchConfirmation(
    rustDraftWithAxum,
    "node",
    null
  );
  assert.equal(switchRustToNodeConfirm.confirm, true);
  if (switchRustToNodeConfirm.confirm) {
    assert.equal(switchRustToNodeConfirm.from, "rust");
    assert.equal(switchRustToNodeConfirm.target, "node");
    assert.equal(switchRustToNodeConfirm.losesBackendAddons, true);
  }

  // Project card chips for Rust + axum
  const rustChips = buildProjectCardChips(
    {
      manifest_state: "ok",
      ecosystems: ["rust", "frontend"],
      frontend_framework: "react",
      addons: ["axum"],
      frontend_addons: [],
      extras: ["ci"],
    },
    {
      python: "Python",
      backends: { python: "Python", node: "Node/TypeScript", rust: "Rust" },
      frontend: "Frontend",
      frameworks: { react: "React" },
      addons: { axum: "API-Dienst (Axum)" },
      frontendAddons: {},
      extras: {
        ci: "CI",
        dockerfile: "Dockerfile",
        agents_md: "AGENTS.md",
        dependabot: "Dependabot",
        precommit: "Pre-commit",
      },
    }
  );
  assert.deepEqual(rustChips, ["Rust", "React", "API-Dienst (Axum)", "CI"]);

  // Auto-recheck on review page for Rust backend errors
  for (const rustKey of [
    "backend.rust_missing",
    "backend.rust_too_old",
    "backend.rust_components_missing",
  ]) {
    assert.equal(
      realIsBlockedByOutsideFix({
        can_generate: false,
        items: [{ id: "backend", status: "error", key: rustKey, params: {} }],
      }),
      true,
      `realIsBlockedByOutsideFix must return true for ${rustKey}`
    );
  }

  // Retrofit addon_needs_rust & cargo installs
  assert.equal(
    getRetrofitReasonKey("addon_needs_rust"),
    "retrofit.reason.addon_needs_rust"
  );
  assert.ok(
    uiStrings.de["retrofit.reason.addon_needs_rust"] &&
      uiStrings.en["retrofit.reason.addon_needs_rust"] &&
      uiStrings.de["retrofit.installCargo"] &&
      uiStrings.en["retrofit.installCargo"] &&
      uiStrings.de["retrofit.installCargoFetch"] &&
      uiStrings.en["retrofit.installCargoFetch"],
    "Rust retrofit reason and cargo install strings must exist in DE and EN"
  );
  const refitModalsSrc18 = readFileSync(
    resolve(appRoot, "src/components/RefitModals.tsx"),
    "utf8"
  );
  assert.ok(
    refitModalsSrc18.includes('inst.tool === "cargo"') &&
      refitModalsSrc18.includes("retrofit.installCargo") &&
      refitModalsSrc18.includes("retrofit.installCargoFetch"),
    "RefitModals must render both cargo add and cargo fetch install variants"
  );

  // Task 2: consistent "Speichern (Commit)" / "Save (commit)" & diverged short heading + detail
  assert.equal(uiStrings.de["branches.action.commit"], "Speichern (Commit)");
  assert.equal(uiStrings.de["publish.commitBtn"], "Speichern (Commit)");
  assert.ok(
    uiStrings.de["publish.commitTitle"].startsWith("Speichern (Commit)")
  );
  assert.equal(uiStrings.en["branches.action.commit"], "Save (commit)");
  assert.equal(uiStrings.en["publish.commitBtn"], "Save (commit)");
  assert.ok(uiStrings.en["publish.commitTitle"].startsWith("Save (commit)"));
  assert.ok(
    uiStrings.de["branches.state.diverged"].length < 40 &&
      uiStrings.de["branches.state.divergedDetail"].length > 40 &&
      uiStrings.en["branches.state.diverged"].length < 40 &&
      uiStrings.en["branches.state.divergedDetail"].length > 40 &&
      toolsSrc523.includes("branch-row-detail") &&
      toolsSrc523.includes("branches.state.divergedDetail"),
    "Diverged branch row must use a short heading and render the explanation below it"
  );

  // Every add-on and frontend add-on from get_options mock must resolve to a real label/hint (never a raw UI key)
  const mockOptsForRetrofit = mocks.app.get_options;
  const retrofitCatalog = {
    addons: mockOptsForRetrofit.addons,
    frontendAddons: mockOptsForRetrofit.frontend_addons,
    desktop: mockOptsForRetrofit.desktop,
  };
  for (const lang of ["de", "en"]) {
    for (const addon of mockOptsForRetrofit.addons) {
      const resolved = resolveRetrofitItemText(
        "addon",
        addon.id,
        lang,
        retrofitCatalog
      );
      assert.ok(
        resolved.label.length > 0 &&
          resolved.label !== addon.id &&
          !resolved.label.startsWith("retrofit."),
        `Add-on '${addon.id}' (${lang}) must resolve to a real label, got '${resolved.label}'`
      );
      assert.ok(
        resolved.hint.length > 0 && !resolved.hint.startsWith("retrofit."),
        `Add-on '${addon.id}' (${lang}) must resolve to a real hint, got '${resolved.hint}'`
      );
    }
    for (const feAddon of mockOptsForRetrofit.frontend_addons) {
      const resolved = resolveRetrofitItemText(
        "frontend_addon",
        feAddon.id,
        lang,
        retrofitCatalog
      );
      assert.ok(
        resolved.label.length > 0 &&
          resolved.label !== feAddon.id &&
          !resolved.label.startsWith("retrofit."),
        `Frontend add-on '${feAddon.id}' (${lang}) must resolve to a real label, got '${resolved.label}'`
      );
      assert.ok(
        resolved.hint.length > 0 && !resolved.hint.startsWith("retrofit."),
        `Frontend add-on '${feAddon.id}' (${lang}) must resolve to a real hint, got '${resolved.hint}'`
      );
    }
    const unknownFallback = resolveRetrofitItemText(
      "addon",
      "future_unlisted_addon",
      lang,
      retrofitCatalog
    );
    assert.deepEqual(
      unknownFallback,
      { label: "future_unlisted_addon", hint: "" },
      "Unknown add-on id must fall back to its id and empty hint, never a raw UI key"
    );
  }
  assert.ok(
    !refitModalsSrc18.includes("retrofit.item.${id}"),
    "RefitModals.tsx must not construct raw retrofit.item.${id} keys directly"
  );
  assert.ok(
    !Object.prototype.hasOwnProperty.call(uiStrings.de, "retrofit.item.api.label") &&
      !Object.prototype.hasOwnProperty.call(uiStrings.de, "retrofit.item.hono.label") &&
      !Object.prototype.hasOwnProperty.call(uiStrings.en, "retrofit.item.api.label"),
    "Unused per-add-on retrofit.item.* keys must be removed from uiStrings.ts"
  );

  // =========================================================================
  // 0.18.0 Etappe 3: Go backend (nethttp), templated CI hint, refit reminder, unused keys
  // =========================================================================
  assert.deepEqual(normalizeEcosystems(["go"]), ["go"]);
  assert.deepEqual(normalizeEcosystems(["go", "python"]), ["python"]);
  assert.deepEqual(normalizeEcosystems(["go", "node"]), ["node"]);
  assert.deepEqual(normalizeEcosystems(["go", "rust"]), ["rust"]);
  assert.deepEqual(normalizeEcosystems(["go", "frontend", "desktop"]), [
    "go",
    "frontend",
    "desktop",
  ]);
  assert.equal(getActiveBackend(["go", "frontend"]), "go");

  const goAddons = filterAddonsForBackend(mocks.app.get_options.addons, "go");
  assert.ok(
    goAddons.some((a) => a.id === "nethttp") &&
      !goAddons.some((a) => a.id === "api" || a.id === "hono" || a.id === "axum"),
    "Go add-ons must include nethttp and exclude python/node/rust add-ons"
  );
  for (const other of ["python", "node", "rust"]) {
    assert.ok(
      !filterAddonsForBackend(mocks.app.get_options.addons, other).some(
        (a) => a.id === "nethttp"
      ),
      `nethttp must never appear under ${other}`
    );
  }

  // Switching from Go with nethttp to another backend clears nethttp and asks for confirmation
  const goDraftWithNethttp = sanitizeDraftForEngine({
    ...toggleEcosystemInDraft(pyDraftWithData, "go", "3.13", "react"),
    template_options: {
      ...toggleEcosystemInDraft(pyDraftWithData, "go", "3.13", "react")
        .template_options,
      addons: ["nethttp"],
    },
  });
  assert.deepEqual(goDraftWithNethttp.ecosystems, ["go", "frontend"]);
  assert.deepEqual(goDraftWithNethttp.template_options.addons, ["nethttp"]);
  for (const target of ["python", "node", "rust"]) {
    const switchConfirm = getBackendSwitchConfirmation(
      goDraftWithNethttp,
      target,
      null
    );
    assert.equal(
      switchConfirm.confirm,
      true,
      `Switching go (with nethttp) -> ${target} must require confirmation`
    );
    if (switchConfirm.confirm) {
      assert.equal(switchConfirm.from, "go");
      assert.equal(switchConfirm.target, target);
      assert.equal(switchConfirm.losesBackendAddons, true);
    }
    const switched = sanitizeDraftForEngine(
      toggleEcosystemInDraft(goDraftWithNethttp, target, "3.13", "react")
    );
    assert.deepEqual(
      switched.ecosystems,
      [target, "frontend"],
      `Toggling ${target} from go must replace go exclusively`
    );
    assert.deepEqual(
      switched.template_options.addons,
      [],
      `Switching from go -> ${target} must clear nethttp`
    );
  }

  // Auto-recheck on review page for Go backend errors
  for (const goKey of ["backend.go_missing", "backend.go_too_old"]) {
    assert.equal(
      realIsBlockedByOutsideFix({
        can_generate: false,
        items: [{ id: "backend", status: "error", key: goKey, params: {} }],
      }),
      true,
      `realIsBlockedByOutsideFix must return true for ${goKey}`
    );
  }

  // Retrofit reason addon_needs_go
  assert.equal(
    getRetrofitReasonKey("addon_needs_go"),
    "retrofit.reason.addon_needs_go"
  );
  assert.ok(
    uiStrings.de["retrofit.reason.addon_needs_go"] &&
      uiStrings.en["retrofit.reason.addon_needs_go"],
    "retrofit.reason.addon_needs_go must exist in DE and EN"
  );

  // Templated CI hint for every backend (with and without frontend) + frontend-only
  const expectedChecks = {
    python: "pytest",
    node: "Vitest",
    rust: "Clippy",
    go: "gofmt, go vet",
    java: "./gradlew check",
    kotlin: "./gradlew check",
  };
  for (const lang of ["de", "en"]) {
    const feOnlySpec = getCiHintSpec(null, true);
    assert.equal(feOnlySpec.kind, "frontend");
    const feOnlyText = getUiText(feOnlySpec.templateKey, lang);
    assert.ok(feOnlyText.includes("Biome") && feOnlyText.includes("Vitest"));

    for (const backend of BACKEND_ECOSYSTEMS) {
      const onlySpec = getCiHintSpec(backend, false);
      assert.equal(onlySpec.kind, "backend");
      const checksText = getUiText(onlySpec.checksKey, lang);
      assert.ok(
        checksText.includes(expectedChecks[backend]),
        `CI checks phrase for ${backend} (${lang}) must include ${expectedChecks[backend]}`
      );
      const onlyText = getUiText(onlySpec.templateKey, lang, {
        checks: checksText,
      });
      assert.ok(
        onlyText.includes(expectedChecks[backend]) && !onlyText.includes("{checks}"),
        `CI hint for ${backend}-only (${lang}) must resolve checks cleanly`
      );

      const bothSpec = getCiHintSpec(backend, true);
      assert.equal(bothSpec.kind, "both");
      const label = backend === "node" ? "Node/TypeScript" : backend.toUpperCase();
      const bothText = getUiText(bothSpec.templateKey, lang, {
        checks: checksText,
        backend: label,
      });
      assert.ok(
        bothText.includes(expectedChecks[backend]) &&
          bothText.includes(label) &&
          bothText.includes("Vitest") &&
          !bothText.includes("{checks}") &&
          !bothText.includes("{backend}"),
        `CI hint for ${backend}+frontend (${lang}) must include backend checks, backend label, and frontend checks`
      );
    }
  }

  // Updated refit.commitReminder names the exact projects tab
  assert.equal(
    uiStrings.de["refit.commitReminder"],
    "Committen, Hochladen und Zusammenführen kannst du danach in „Meine Projekte“ erledigen."
  );
  assert.equal(
    uiStrings.en["refit.commitReminder"],
    'You can then commit, upload and merge under "My projects".'
  );

  // Removed unused legacy strings must be absent from uiStrings
  for (const removedKey of [
    "sec1.nodeAddonsHint",
    "modal.switchToNodeText",
    "modal.switchToNodePresetText",
    "modal.switchToPythonText",
    "modal.switchToPythonPresetText",
  ]) {
    assert.ok(
      !Object.prototype.hasOwnProperty.call(uiStrings.en, removedKey) &&
        !Object.prototype.hasOwnProperty.call(uiStrings.de, removedKey),
      `Unused string '${removedKey}' must be removed from uiStrings.ts`
    );
  }

  // =========================================================================
  // 0.18.0: "New project" tab resets after successful run; "Back to result page" in My projects
  // =========================================================================
  assert.equal(
    shouldResetOnNewProjectTab({ isRunning: false, runResult: { ok: true } }),
    true,
    "New project tab must reset after a successful run"
  );
  assert.equal(
    canReturnToResultPage({ isRunning: false, runResult: { ok: true } }),
    true,
    "My projects must offer 'Back to the result page' after a successful run"
  );
  for (const blockedCase of [
    { label: "running", isRunning: true, runResult: { ok: true } },
    { label: "running-null", isRunning: true, runResult: null },
    { label: "failed", isRunning: false, runResult: { ok: false } },
    { label: "no-run", isRunning: false, runResult: null },
  ]) {
    assert.equal(
      shouldResetOnNewProjectTab(blockedCase),
      false,
      `New project tab must NOT reset when ${blockedCase.label}`
    );
    assert.equal(
      canReturnToResultPage(blockedCase),
      false,
      `Back to result page must NOT show when ${blockedCase.label}`
    );
  }

  const appSrcNewTab = readFileSync(resolve(appRoot, "src/App.tsx"), "utf8");
  const myProjectsSrcNewTab = readFileSync(
    resolve(appRoot, "src/components/MyProjectsView.tsx"),
    "utf8"
  );
  assert.ok(
    appSrcNewTab.includes("function handleNewProjectTabClick()") &&
      appSrcNewTab.includes("shouldResetOnNewProjectTab({ isRunning, runResult })") &&
      appSrcNewTab.includes("onClick={handleNewProjectTabClick}") &&
      appSrcNewTab.includes("canReturnToResultPage({ isRunning, runResult })") &&
      appSrcNewTab.includes('? () => handleSwitchView("new")'),
    "App.tsx must wire handleNewProjectTabClick for the New project tab and handleSwitchView('new') for Back to result page"
  );
  assert.ok(
    myProjectsSrcNewTab.includes("onReturnToResultPage &&") &&
      myProjectsSrcNewTab.includes('getUiText("projects.backToResultBtn", lang)'),
    "MyProjectsView must render the Back to result page button when onReturnToResultPage is provided"
  );
  assert.equal(
    uiStrings.de["projects.backToResultBtn"],
    "Zurück zur Fertig-Seite"
  );
  assert.equal(
    uiStrings.en["projects.backToResultBtn"],
    "Back to the result page"
  );

  // =========================================================================
  // 0.18.0: Contract 11.8 — App self-update UI & Task 2 (inbox view switch)
  // =========================================================================
  assert.equal(shouldShowSelfUpdateButton(true), true);
  assert.equal(shouldShowSelfUpdateButton(false), false);

  const idleBusyFlags = {
    isRunning: false,
    refitRunning: false,
    addOptionsRunning: false,
    updateFromTemplateRunning: false,
    publishRunning: false,
    githubRepoRunning: false,
    dockerUploadRunning: false,
    pullRequestRunning: false,
    mergeRunning: false,
    checkProjectRunning: false,
  };
  assert.equal(isSelfUpdateLocked(idleBusyFlags), false);
  for (const key of Object.keys(idleBusyFlags)) {
    assert.equal(
      isSelfUpdateLocked({ ...idleBusyFlags, [key]: true }),
      true,
      `isSelfUpdateLocked must be true when ${key} is true`
    );
  }

  assert.equal(
    computeUpdateProgressPercent({ downloaded: 10_000_000, total: 40_000_000 }),
    25
  );
  assert.equal(
    computeUpdateProgressPercent({ downloaded: 5_000_000, total: null }),
    null
  );
  assert.equal(
    computeUpdateProgressPercent({ downloaded: 50_000_000, total: 40_000_000 }),
    100
  );

  assert.equal(APP_UPDATE_ERROR_CODES.length, 5);
  for (const code of APP_UPDATE_ERROR_CODES) {
    for (const plat of ["macos", "linux", "windows"]) {
      const key = getAppUpdateErrorKey(code, plat);
      assert.ok(
        uiStrings.de[key] && uiStrings.en[key],
        `AppUpdateErrorCode '${code}' (${plat}) must map to DE and EN strings`
      );
    }
  }
  assert.equal(
    getAppUpdateErrorKey("update_install_failed", "macos"),
    "update.error.installFailedMac"
  );
  assert.ok(
    uiStrings.de["update.error.installFailedMac"].includes("Programme-Ordner") &&
      uiStrings.en["update.error.installFailedMac"].includes("Applications")
  );
  assert.equal(
    getAppUpdateErrorKey("update_install_failed", "linux"),
    "update.error.installFailed"
  );
  assert.equal(
    getAppUpdateErrorKey("something_unexpected", "macos"),
    "update.error.generic"
  );
  assert.equal(getAppUpdateErrorKey(null, "macos"), "update.error.generic");

  assert.equal(
    uiStrings.de["update.openDownloadBtn"],
    "Was ist neu? / Manuell laden"
  );
  assert.equal(
    uiStrings.en["update.openDownloadBtn"],
    "What's new? / Download by hand"
  );
  assert.ok(
    uiStrings.de["settings.checkUpdatesHint"].includes(
      "nichts automatisch installiert"
    ) &&
      uiStrings.en["settings.checkUpdatesHint"].includes(
        "nothing is installed automatically"
      )
  );

  const modalsSrcUpdate = readFileSync(
    resolve(appRoot, "src/components/Modals.tsx"),
    "utf8"
  );
  assert.ok(
    modalsSrcUpdate.includes("shouldShowSelfUpdateButton") &&
      modalsSrcUpdate.includes("update.updateNowBtn") &&
      modalsSrcUpdate.includes("update.restartBtn") &&
      modalsSrcUpdate.includes("update.restartInputsLostNote") &&
      modalsSrcUpdate.includes("update.restartWindowsNote") &&
      modalsSrcUpdate.includes("update.lockedWhileRunning") &&
      modalsSrcUpdate.includes('showSelfUpdate\n                          ? "btn-secondary btn-sm"\n                          : "btn-primary btn-sm"'),
    "SettingsModal must wire self-update button visibility, progress, restart notes, locking, and link button styling"
  );
  assert.ok(
    appSrcNewTab.includes("isAppUpdateSupported()") &&
      appSrcNewTab.includes("downloadAppUpdate(") &&
      appSrcNewTab.includes("applyAppUpdate()") &&
      appSrcNewTab.includes("mockDownloadAppUpdate(") &&
      appSrcNewTab.includes("mock_update_fail") &&
      appSrcNewTab.includes('status: "mock_restarted"'),
    "App.tsx must wire self-update bridge, mock flow, and safe mock restart"
  );

  // Follow-up 1: manual "Check now" shows update banner even when dismissed === true; startup still respects dismissed
  const skippedNewerUpdate = {
    checked: true,
    current: "0.17.0",
    latest: "0.18.0",
    newer: true,
    url: "https://github.com/andypol/rib/releases/tag/v0.18.0",
    dismissed: true,
  };
  assert.equal(
    shouldShowUpdateBanner(skippedNewerUpdate, false),
    false,
    "Startup check (manual=false) must respect dismissed: true"
  );
  assert.equal(
    shouldShowUpdateNotice(skippedNewerUpdate),
    false,
    "shouldShowUpdateNotice must still respect dismissed: true"
  );
  assert.equal(
    shouldShowUpdateBanner(skippedNewerUpdate, true),
    true,
    "Manual check (manual=true) must show update banner even when dismissed: true"
  );
  assert.equal(
    shouldShowUpdateBanner({ ...skippedNewerUpdate, newer: false }, true),
    false,
    "Manual check must not show banner when newer is false"
  );
  assert.equal(
    shouldShowUpdateBanner({ ...skippedNewerUpdate, checked: false }, true),
    false,
    "Manual check must not show banner when checked is false"
  );
  assert.ok(
    appSrcNewTab.includes("if (shouldShowUpdateBanner(res, true))") &&
      appSrcNewTab.includes("setUpdateInfo({ ...res, dismissed: false });"),
    "handleManualCheckUpdate must use shouldShowUpdateBanner(res, true) and clear dismissed for the banner"
  );

  // Follow-up 2: every single one of the 10 isSelfUpdateLocked flags in App.tsx must be wired to its real state
  const lockedCallStart = appSrcNewTab.indexOf(
    "const selfUpdateLocked = isSelfUpdateLocked({"
  );
  const lockedCallEnd = appSrcNewTab.indexOf("});", lockedCallStart);
  assert.ok(
    lockedCallStart > 0 && lockedCallEnd > lockedCallStart,
    "App.tsx must compute selfUpdateLocked via isSelfUpdateLocked({...})"
  );
  const lockedCallBlock = appSrcNewTab.slice(lockedCallStart, lockedCallEnd);
  for (const expectedBinding of [
    /\bisRunning\b\s*,/,
    /\brefitRunning\b\s*,/,
    /addOptionsRunning:\s*Boolean\(addOptionsModal\?\.running\)/,
    /updateFromTemplateRunning:\s*Boolean\(updateModal\?\.running\)/,
    /publishRunning:\s*Boolean\(publishModal\?\.running\)/,
    /githubRepoRunning:\s*Boolean\(githubRepoModal\?\.running\)/,
    /dockerUploadRunning:\s*Boolean\(dockerUploadModal\?\.running\)/,
    /pullRequestRunning:\s*Boolean\(pullRequestModal\?\.running\)/,
    /mergeRunning:\s*Boolean\(mergeModal\?\.running\)/,
    /checkProjectRunning:\s*Boolean\(checkProjectModal\?\.running\)/,
  ]) {
    assert.match(
      lockedCallBlock,
      expectedBinding,
      `App.tsx isSelfUpdateLocked call must wire real state matching ${expectedBinding}`
    );
  }

  // Task 2: handleLoadInboxDraft switches to "new" only on successful load when not running
  assert.equal(
    shouldSwitchToNewAfterInboxLoad({
      loaded: true,
      isRunning: false,
      refitRunning: false,
    }),
    true
  );
  assert.equal(
    shouldSwitchToNewAfterInboxLoad({
      loaded: false,
      isRunning: false,
      refitRunning: false,
    }),
    false
  );
  assert.equal(
    shouldSwitchToNewAfterInboxLoad({
      loaded: true,
      isRunning: true,
      refitRunning: false,
    }),
    false
  );
  assert.equal(
    shouldSwitchToNewAfterInboxLoad({
      loaded: true,
      isRunning: false,
      refitRunning: true,
    }),
    false
  );
  const inboxLoadStart = appSrcNewTab.indexOf(
    "async function handleLoadInboxDraft("
  );
  const inboxLoadEnd = appSrcNewTab.indexOf(
    "async function handleDiscardInboxDraft(",
    inboxLoadStart
  );
  const inboxLoadBody = appSrcNewTab.slice(inboxLoadStart, inboxLoadEnd);
  const catchIdx = inboxLoadBody.indexOf("} catch (err) {");
  const switchIdx = inboxLoadBody.indexOf('setActiveView("new")');
  assert.ok(
    inboxLoadBody.includes("if (isRunning || refitRunning)") &&
      switchIdx > 0 &&
      switchIdx < catchIdx,
    "handleLoadInboxDraft must block while running/refitRunning and switch to 'new' only on success"
  );
}

// =========================================================================
// 0.16.0: Single "Setups" button in header (no setup <select>)
// =========================================================================
{
  const appSrc16 = readFileSync(resolve(appRoot, "src/App.tsx"), "utf8");
  const headerStart = appSrc16.indexOf('<header className="top-bar">');
  const headerEnd = appSrc16.indexOf("</header>", headerStart);
  const headerBody = appSrc16.slice(headerStart, headerEnd);

  assert.ok(
    !headerBody.includes("<select") || !headerBody.includes("visibleRecipes"),
    "Header must not contain the setup <select> dropdown anymore"
  );
  assert.ok(
    !appSrc16.includes("header-select") && !appSrc16.includes("header.recipeLoad"),
    "Removed setup <select> class and string key must not remain in App.tsx"
  );
  assert.ok(
    /<button[^>]*title=\{getUiText\("header\.recipesTooltip",\s*lang\)\}[^>]*onClick=\{\(\) => setRecipesModalOpen\(true\)\}[^>]*>\s*\{getUiText\("header\.recipes",\s*lang\)\}\s*<\/button>/s.test(
      headerBody
    ),
    'Header "Setups" button must carry tooltip and open RecipesModal'
  );

  const modalsSrc16 = readFileSync(
    resolve(appRoot, "src/components/Modals.tsx"),
    "utf8"
  );
  assert.ok(
    modalsSrc16.includes("recipes.map((recipe) =>") &&
      modalsSrc16.includes("onLoad(recipe);") &&
      modalsSrc16.includes("recipe.built_in"),
    "RecipesModal must list both built-in and custom setups and start via onLoad"
  );
}

// =========================================================================
// 0.19.0: Postgres database for all backends (Contract 1.10)
// =========================================================================
{
  const basePyDraft = {
    ecosystems: ["python", "frontend"],
    based_on_preset: null,
    project_name: "pg-demo",
    readme_intro: "",
    catalog_packages: [],
    extra_packages: [],
    suggested_extra_packages: [],
    folders: [],
    docker_build: false,
    docker_push: [],
    docker_hub_user: "",
    apps_to_open: [],
    github: {
      create: false,
      visibility: "private",
      repo_name: "",
      description: "",
      push: false,
    },
    template_options: {
      python_version: "3.13",
      addons: [],
      frontend_framework: "react",
      frontend_addons: [],
      desktop_identifier: null,
      ci: false,
      dockerfile: false,
      agents_md: false,
      dependabot: false,
      precommit: false,
      postgres: true,
    },
  };

  // 1. Stays checked when switching backend language; cleared when backend is removed; never sent without backend
  const pyWithPostgres = sanitizeDraftForEngine(basePyDraft);
  assert.equal(pyWithPostgres.template_options.postgres, true);

  for (const nextBackend of ["node", "rust", "go"]) {
    const switched = sanitizeDraftForEngine(
      toggleEcosystemInDraft(pyWithPostgres, nextBackend, "3.13", "react")
    );
    assert.deepEqual(switched.ecosystems, [nextBackend, "frontend"]);
    assert.equal(
      switched.template_options.postgres,
      true,
      `template_options.postgres must stay true when switching backend to ${nextBackend}`
    );
  }

  const removedBackend = sanitizeDraftForEngine(
    toggleEcosystemInDraft(pyWithPostgres, "python", "3.13", "react")
  );
  assert.deepEqual(removedBackend.ecosystems, ["frontend"]);
  assert.equal(
    removedBackend.template_options.postgres,
    false,
    "template_options.postgres must be cleared when backend is removed"
  );

  const sanitizedFrontendOnlyWithPostgres = sanitizeDraftForEngine({
    ...removedBackend,
    template_options: {
      ...removedBackend.template_options,
      postgres: true,
    },
  });
  assert.equal(
    sanitizedFrontendOnlyWithPostgres.template_options.postgres,
    false,
    "sanitizeDraftForEngine must never send template_options.postgres=true without a backend"
  );

  // 2. Carried in project equipment & unsaved changes check
  const eqDraftWithPostgres = applyProjectEquipmentToDraft(
    {
      ecosystems: ["go"],
      template_options: {
        ci: false,
        dockerfile: false,
        agents_md: false,
        dependabot: false,
        precommit: false,
        postgres: true,
        addons: [],
        frontend_framework: null,
        frontend_addons: [],
      },
      catalog_packages: [],
      extra_packages: [],
      folders: [],
    },
    {
      ...basePyDraft,
      template_options: { ...basePyDraft.template_options, postgres: false },
    },
    mocks.app.get_options
  );
  assert.equal(
    eqDraftWithPostgres.template_options.postgres,
    true,
    "applyProjectEquipmentToDraft must preserve postgres when project has a backend"
  );
  assert.equal(
    hasUnsavedFormChanges(
      {
        ...basePyDraft,
        ecosystems: [],
        template_options: { ...basePyDraft.template_options, postgres: true },
      },
      {
        ...basePyDraft,
        ecosystems: [],
        template_options: { ...basePyDraft.template_options, postgres: false },
      },
      null,
      false
    ),
    true,
    "hasUnsavedFormChanges must detect template_options.postgres change"
  );

  // 3. Project card chip & retrofit reason option_needs_backend
  const goPostgresChips = buildProjectCardChips(
    {
      manifest_state: "ok",
      ecosystems: ["go"],
      frontend_framework: null,
      addons: ["nethttp"],
      frontend_addons: [],
      extras: ["ci", "postgres"],
    },
    {
      python: "Python",
      backends: { python: "Python", node: "Node/TypeScript", rust: "Rust", go: "Go" },
      frontend: "Frontend",
      frameworks: {},
      addons: { nethttp: "API-Dienst (net/http)" },
      frontendAddons: {},
      extras: {
        ci: "CI",
        dockerfile: "Dockerfile",
        agents_md: "AGENTS.md",
        dependabot: "Dependabot",
        precommit: "Pre-commit",
        postgres: "Postgres",
      },
    }
  );
  assert.deepEqual(goPostgresChips, [
    "Go",
    "API-Dienst (net/http)",
    "CI",
    "Postgres",
  ]);
  assert.equal(
    getRetrofitReasonKey("option_needs_backend"),
    "retrofit.reason.option_needs_backend"
  );
  assert.ok(
    uiStrings.de["retrofit.reason.option_needs_backend"] &&
      uiStrings.en["retrofit.reason.option_needs_backend"] &&
      uiStrings.de["refit.opt.postgres.label"] &&
      uiStrings.en["refit.opt.postgres.label"] &&
      uiStrings.de["refit.opt.postgres.desc"] &&
      uiStrings.en["refit.opt.postgres.desc"] &&
      uiStrings.de["projects.extraChip.postgres"] &&
      uiStrings.en["projects.extraChip.postgres"],
    "All Postgres retrofit, option, and chip strings must exist in DE and EN"
  );

  // 4. Finished page start command (docker compose up -d)
  assert.equal(
    buildPostgresStartCommand("~/Developer/my-app"),
    "cd ~/Developer/my-app && docker compose up -d"
  );
  assert.equal(
    buildPostgresStartCommand("~/Developer/my app"),
    "cd ~/'Developer/my app' && docker compose up -d"
  );

  // 5. Tab 1 2x2 layout (no is-full-row on Desktop card) & ConsoleDrawer wiring
  const appSrc19 = readFileSync(resolve(appRoot, "src/App.tsx"), "utf8");
  assert.ok(
    !appSrc19.includes('partId === "desktop" ? "is-full-row" : ""') &&
      appSrc19.includes('getUiText("sec1.partDatabase", lang)') &&
      appSrc19.includes("postgresStartHint={"),
    "App.tsx must place Database and Desktop side by side without is-full-row and wire postgresStartHint"
  );
  const consoleSrc19 = readFileSync(
    resolve(appRoot, "src/components/ConsoleDrawer.tsx"),
    "utf8"
  );
  assert.ok(
    consoleSrc19.includes("buildPostgresStartCommand(") &&
      consoleSrc19.includes('getUiText("run.postgresStartTitle", lang)'),
    "ConsoleDrawer must render the docker compose up -d start hint when postgresStartHint is true"
  );
  const refitModalsSrc19 = readFileSync(
    resolve(appRoot, "src/components/RefitModals.tsx"),
    "utf8"
  );
  assert.ok(
    refitModalsSrc19.includes('inst.tool === "go"') &&
      refitModalsSrc19.includes("retrofit.installGo") &&
      uiStrings.de["retrofit.installGo"] === "go get: {packages}" &&
      uiStrings.en["retrofit.installGo"] === "go get: {packages}",
    "RefitModals must render go get installs in DE and EN"
  );
  assert.equal(
    uiStrings.en["sec4.dockerPostgresNote"],
    "This is about a container for your own app. The Postgres database comes with compose.yaml either way."
  );
  assert.equal(
    uiStrings.de["sec4.dockerPostgresNote"],
    "Hier geht es um einen Container für deine eigene App. Die Postgres-Datenbank kommt in jedem Fall mit compose.yaml."
  );
  assert.ok(
    appSrc19.includes("backendEnabled && Boolean(draft.template_options.postgres)") &&
      appSrc19.includes('getUiText("sec4.dockerPostgresNote", lang)'),
    "Tab 3 Docker section must show sec4.dockerPostgresNote only when backendEnabled and postgres are active"
  );

  // =========================================================================
  // 0.19.0: Per-project command cheat sheet ("Befehle" / "Commands")
  // =========================================================================
  assert.equal(PROJECT_COMMAND_IDS.length, 19);
  for (const id of PROJECT_COMMAND_IDS) {
    const keyNormal = getProjectCommandLabelKey(id, false);
    const keyWithCompose = getProjectCommandLabelKey(id, true);
    assert.ok(
      uiStrings.en[keyNormal] && uiStrings.de[keyNormal],
      `ProjectCommandId '${id}' must have a label in EN and DE (${keyNormal})`
    );
    assert.ok(
      uiStrings.en[keyWithCompose] && uiStrings.de[keyWithCompose],
      `ProjectCommandId '${id}' (with compose_up) must have a label in EN and DE (${keyWithCompose})`
    );
  }
  // With compose_up, "start" clarifies it is the alternative without Docker
  assert.equal(
    getProjectCommandLabelKey("start", false),
    "commands.label.start"
  );
  assert.equal(
    getProjectCommandLabelKey("start", true),
    "commands.label.startWithoutDocker"
  );
  assert.ok(
    uiStrings.de["commands.label.startWithoutDocker"].includes("ohne Docker") &&
      uiStrings.en["commands.label.startWithoutDocker"].includes("without Docker")
  );
  // frontend_* non-folder ids reuse the unprefixed labels
  assert.equal(
    getProjectCommandLabelKey("frontend_start", true),
    "commands.label.start"
  );
  assert.equal(
    getProjectCommandLabelKey("frontend_test", false),
    "commands.label.test"
  );

  // Button visibility: hidden when commands is missing or empty, visible when non-empty
  assert.equal(hasProjectCommands(null), false);
  assert.equal(hasProjectCommands({ commands: undefined }), false);
  assert.equal(hasProjectCommands({ commands: [] }), false);
  assert.equal(
    hasProjectCommands({
      commands: [{ id: "folder", command: "cd ~/Developer/demo" }],
    }),
    true
  );

  // Partition preserves exact typing order and detects compose_up
  const sampleCommands = [
    { id: "folder", command: "cd ~/Developer/demo" },
    { id: "compose_up", command: "docker compose up -d" },
    { id: "start", command: "go run ./cmd/api" },
    { id: "test", command: "go test ./..." },
    { id: "frontend_folder", command: "cd frontend" },
    { id: "frontend_install", command: "npm install" },
    { id: "frontend_start", command: "npm run dev" },
  ];
  const partitioned = partitionProjectCommands(sampleCommands);
  assert.equal(partitioned.hasComposeUp, true);
  assert.deepEqual(
    partitioned.main.map((c) => c.id),
    ["folder", "compose_up", "start", "test"]
  );
  assert.deepEqual(
    partitioned.frontend.map((c) => c.id),
    ["frontend_folder", "frontend_install", "frontend_start"]
  );
  assert.equal(
    partitionProjectCommands([{ id: "folder", command: "cd ~/Developer/x" }])
      .hasComposeUp,
    false
  );

  // Wiring checks
  const myProjectsSrcCmd = readFileSync(
    resolve(appRoot, "src/components/MyProjectsView.tsx"),
    "utf8"
  );
  const toolsSrcCmd = readFileSync(
    resolve(appRoot, "src/components/ProjectToolsModals.tsx"),
    "utf8"
  );
  assert.ok(
    myProjectsSrcCmd.includes("hasProjectCommands(project)") &&
      myProjectsSrcCmd.includes('getUiText("projects.btnCommands", lang)') &&
      myProjectsSrcCmd.includes("onOpenCommands(project)"),
    "MyProjectsView must render the Commands button only when commands is non-empty"
  );
  assert.ok(
    toolsSrcCmd.includes("export function CommandsModal") &&
      toolsSrcCmd.includes("partitionProjectCommands(") &&
      toolsSrcCmd.includes("copyTextToClipboard(cmdText)") &&
      toolsSrcCmd.includes('getUiText("commands.frontendHeading", lang)') &&
      toolsSrcCmd.includes('getUiText("commands.frontendIntro", lang)'),
    "CommandsModal must partition main/frontend commands, copy raw command strings, and render the frontend section"
  );

  // =========================================================================
  // 0.19.0: Verified template update badge via sequential project_update_check
  // =========================================================================
  const changedOkProj = {
    path: "/tmp/a",
    manifest_state: "ok",
    template_changed: true,
  };
  const unchangedProj = {
    path: "/tmp/b",
    manifest_state: "ok",
    template_changed: false,
  };
  const unreadableProj = {
    path: "/tmp/c",
    manifest_state: "unreadable",
    template_changed: true,
  };

  assert.equal(shouldCheckProjectUpdate(changedOkProj), true);
  assert.equal(shouldCheckProjectUpdate(unchangedProj), false);
  assert.equal(shouldCheckProjectUpdate(unreadableProj), false);

  // Badge hidden while unknown, on false, and on error; shown only on true
  assert.equal(shouldShowVerifiedTemplateBadge(changedOkProj, {}), false);
  assert.equal(
    shouldShowVerifiedTemplateBadge(changedOkProj, { "/tmp/a": false }),
    false
  );
  assert.equal(
    shouldShowVerifiedTemplateBadge(changedOkProj, { "/tmp/a": "error" }),
    false
  );
  assert.equal(
    shouldShowVerifiedTemplateBadge(changedOkProj, { "/tmp/a": true }),
    true
  );
  assert.equal(
    shouldShowVerifiedTemplateBadge(unchangedProj, { "/tmp/b": true }),
    false
  );
  assert.equal(
    shouldShowVerifiedTemplateBadge(unreadableProj, { "/tmp/c": true }),
    false
  );

  // Strictly sequential execution, error resilience, and skipping non-candidates
  const seqOrder = [];
  let inFlight = 0;
  let maxConcurrent = 0;
  const seqResults = {};
  await runSequentialProjectUpdateChecks(
    [
      changedOkProj,
      unchangedProj,
      unreadableProj,
      { path: "/tmp/d", manifest_state: "ok", template_changed: true },
      { path: "/tmp/e", manifest_state: "ok", template_changed: true },
    ],
    async (proj) => {
      inFlight += 1;
      maxConcurrent = Math.max(maxConcurrent, inFlight);
      seqOrder.push(proj.path);
      await new Promise((r) => setTimeout(r, 5));
      inFlight -= 1;
      if (proj.path === "/tmp/d") throw new Error("boom");
      return { available: proj.path === "/tmp/e" };
    },
    (path, val) => {
      seqResults[path] = val;
    },
    () => false
  );
  assert.equal(maxConcurrent, 1, "project_update_check must run strictly one after another");
  assert.deepEqual(seqOrder, ["/tmp/a", "/tmp/d", "/tmp/e"]);
  assert.deepEqual(seqResults, {
    "/tmp/a": false,
    "/tmp/d": "error",
    "/tmp/e": true,
  });

  // Stale answers from an outdated list are dropped and loop stops
  let stale = false;
  const staleResults = {};
  const staleVisited = [];
  await runSequentialProjectUpdateChecks(
    [
      changedOkProj,
      { path: "/tmp/d", manifest_state: "ok", template_changed: true },
    ],
    async (proj) => {
      staleVisited.push(proj.path);
      await new Promise((r) => setTimeout(r, 5));
      // Simulate list reload completing while first check is in flight
      stale = true;
      return { available: true };
    },
    (path, val) => {
      staleResults[path] = val;
    },
    () => stale
  );
  assert.deepEqual(staleVisited, ["/tmp/a"]);
  assert.deepEqual(staleResults, {}, "Stale update check answer must be dropped");

  // Wiring checks: Diff modal hides "Neuerungen übernehmen" when !canTakeOver; App.tsx wires sequential check
  const refitModalsSrcUpdateCheck = readFileSync(
    resolve(appRoot, "src/components/RefitModals.tsx"),
    "utf8"
  );
  assert.ok(
    refitModalsSrcUpdateCheck.includes("{canTakeOver && (") &&
      !refitModalsSrcUpdateCheck.includes("disabled={!canTakeOver}"),
    "TemplateDiffModal must hide the 'Neuerungen übernehmen' button when there is nothing to take over"
  );
  const appSrcUpdateCheck = readFileSync(
    resolve(appRoot, "src/App.tsx"),
    "utf8"
  );
  assert.ok(
    appSrcUpdateCheck.includes("requestProjectUpdateCheck(project.path)") &&
      appSrcUpdateCheck.includes("getMockProjectUpdateCheck(project)") &&
      appSrcUpdateCheck.includes("runSequentialProjectUpdateChecks(") &&
      appSrcUpdateCheck.includes("triggerProjectUpdateChecks(safeList);"),
    "App.tsx must run sequential project_update_check on every loaded project list"
  );
}

// =====================================================================
// 0.20.0 (Contract 1.11): Multi-backend package selection (Node, Rust, Go)
// =====================================================================
{
  const mockCatalog = mocks.app.get_options.catalog;
  const mockAddons = mocks.app.get_options.addons;
  assert.ok(Array.isArray(mockCatalog) && mockCatalog.length > 0);

  // 1. Catalog filtering per backend
  for (const backend of ["python", "node", "rust", "go"]) {
    const filtered = filterCatalogForBackend(mockCatalog, backend);
    assert.ok(
      filtered.length > 0,
      `Mock catalog must contain entries for backend "${backend}"`
    );
    for (const pkg of filtered) {
      assert.equal(
        pkg.ecosystem,
        backend,
        `Filtered catalog for "${backend}" must only contain "${backend}" packages`
      );
    }
  }
  assert.deepEqual(
    filterCatalogForBackend(mockCatalog, null),
    [],
    "Catalog filter without active backend must return empty list"
  );

  // Foreign catalog IDs are dropped by filterValidCatalogPackageIds
  assert.deepEqual(
    filterValidCatalogPackageIds(
      ["npm:zod", "crate:serde", "go:cobra", "fastapi"],
      "node",
      mockCatalog
    ),
    ["npm:zod"]
  );
  assert.deepEqual(
    filterValidCatalogPackageIds(
      ["npm:zod", "crate:serde", "go:cobra", "fastapi"],
      "rust",
      mockCatalog
    ),
    ["crate:serde"]
  );
  assert.deepEqual(
    filterValidCatalogPackageIds(
      ["npm:zod", "crate:serde", "go:cobra", "fastapi"],
      "go",
      mockCatalog
    ),
    ["go:cobra"]
  );
  assert.deepEqual(
    filterValidCatalogPackageIds(["npm:zod", "fastapi"], null, mockCatalog),
    []
  );

  // 2. Packages preserved on sanitizeDraftForEngine & applyProjectEquipmentToDraft for Node/Rust/Go
  const emptyBase = {
    ecosystems: [],
    based_on_preset: null,
    project_name: "",
    readme_intro: "",
    template_options: {
      python_version: null,
      addons: [],
      ci: true,
      dockerfile: false,
      agents_md: true,
      precommit: false,
      dependabot: false,
      postgres: false,
      frontend_framework: null,
      frontend_addons: [],
      desktop_identifier: null,
    },
    catalog_packages: [],
    extra_packages: [],
    suggested_extra_packages: [],
    folders: [],
    github: { create: false, repo_name: "", visibility: "private" },
    docker_build: false,
    docker_push: [],
    docker_hub_user: "",
    apps_to_open: [],
  };
  const backendCases = [
    {
      backend: "node",
      catId: "npm:zod",
      catName: "zod",
      extra: "@types/node@^22",
      suggested: "chalk",
    },
    {
      backend: "rust",
      catId: "crate:serde",
      catName: "serde",
      extra: "clap@4",
      suggested: "itertools",
    },
    {
      backend: "go",
      catId: "go:cobra",
      catName: "cobra",
      extra: "github.com/google/uuid@v1.6.0",
      suggested: "github.com/pkg/errors",
    },
  ];
  for (const c of backendCases) {
    const rawDraft = {
      ...structuredClone(emptyBase),
      ecosystems: [c.backend],
      catalog_packages: [c.catId],
      extra_packages: [c.extra],
      suggested_extra_packages: [c.suggested],
    };
    const sanitized = sanitizeDraftForEngine(rawDraft);
    assert.deepEqual(
      sanitized.catalog_packages,
      [c.catId],
      `sanitizeDraftForEngine must keep catalog_packages for ${c.backend}`
    );
    assert.deepEqual(
      sanitized.extra_packages,
      [c.extra],
      `sanitizeDraftForEngine must keep extra_packages for ${c.backend}`
    );
    assert.deepEqual(
      sanitized.suggested_extra_packages,
      [c.suggested],
      `sanitizeDraftForEngine must keep suggested_extra_packages for ${c.backend}`
    );

    // applyProjectEquipmentToDraft keeps matching packages and drops foreign ones
    const fromEquipment = applyProjectEquipmentToDraft(
      {
        ecosystems: [c.backend],
        template_options: {
          python_version: null,
          addons: [],
          ci: true,
          dockerfile: false,
          agents_md: true,
          dependabot: false,
          postgres: false,
          frontend_framework: null,
          frontend_addons: [],
        },
        catalog_packages: [c.catId, "fastapi"],
        extra_packages: [c.extra],
        folders: [],
      },
      emptyBase,
      {
        defaults: { python_version: "3.13", frontend_framework: "react" },
        addons: mockAddons,
        catalog: mockCatalog,
        frontend_addons: [],
      }
    );
    assert.deepEqual(
      fromEquipment.catalog_packages,
      [c.catId],
      `applyProjectEquipmentToDraft must keep ${c.backend} catalog_packages and drop foreign IDs`
    );
    assert.deepEqual(
      fromEquipment.extra_packages,
      [c.extra],
      `applyProjectEquipmentToDraft must keep ${c.backend} extra_packages`
    );

    // 3. Switching language triggers confirmation and clears packages
    const switchTarget = c.backend === "node" ? "python" : "node";
    const confirmCat = getBackendSwitchConfirmation(
      {
        ...structuredClone(emptyBase),
        ecosystems: [c.backend],
        catalog_packages: [c.catId],
      },
      switchTarget,
      null,
      mockAddons
    );
    assert.equal(
      confirmCat.confirm,
      true,
      `Switching ${c.backend} -> ${switchTarget} with catalog package must confirm`
    );
    if (confirmCat.confirm) {
      assert.equal(confirmCat.losesBackendPackages, true);
    }

    const confirmExtra = getBackendSwitchConfirmation(
      {
        ...structuredClone(emptyBase),
        ecosystems: [c.backend],
        extra_packages: [c.extra],
      },
      switchTarget,
      null,
      mockAddons
    );
    assert.equal(
      confirmExtra.confirm,
      true,
      `Switching ${c.backend} -> ${switchTarget} with extra package must confirm`
    );

    const confirmSuggested = getBackendSwitchConfirmation(
      {
        ...structuredClone(emptyBase),
        ecosystems: [c.backend],
        suggested_extra_packages: [c.suggested],
      },
      switchTarget,
      null,
      mockAddons
    );
    assert.equal(
      confirmSuggested.confirm,
      true,
      `Switching ${c.backend} -> ${switchTarget} with suggested extra package must confirm`
    );

    const switched = sanitizeDraftForEngine(
      toggleEcosystemInDraft(rawDraft, switchTarget, "3.13", "react")
    );
    assert.deepEqual(
      switched.catalog_packages,
      [],
      `Switching ${c.backend} -> ${switchTarget} must clear catalog_packages`
    );
    assert.deepEqual(
      switched.extra_packages,
      [],
      `Switching ${c.backend} -> ${switchTarget} must clear extra_packages`
    );
    assert.deepEqual(
      switched.suggested_extra_packages,
      [],
      `Switching ${c.backend} -> ${switchTarget} must clear suggested_extra_packages`
    );

    // Toggling backend OFF clears packages too
    const toggledOff = sanitizeDraftForEngine(
      toggleEcosystemInDraft(rawDraft, c.backend, "3.13", "react")
    );
    assert.deepEqual(toggledOff.catalog_packages, []);
    assert.deepEqual(toggledOff.extra_packages, []);
    assert.deepEqual(toggledOff.suggested_extra_packages, []);

    // Catalog name resolution never exposes raw prefixed IDs
    assert.equal(resolveCatalogPackageName(c.catId, mockCatalog), c.catName);
  }

  // Fallback prefix stripping if catalog does not contain the entry
  assert.equal(resolveCatalogPackageName("npm:custom-pkg", []), "custom-pkg");
  assert.equal(resolveCatalogPackageName("crate:my_crate", []), "my_crate");
  assert.equal(resolveCatalogPackageName("go:chi", []), "chi");

  // 4. Client-side validation of typed extra package specs per language
  assert.equal(validateExtraPackageSpec("rich>=13", "python"), true);
  assert.equal(validateExtraPackageSpec("uvicorn[standard]", "python"), true);
  assert.equal(validateExtraPackageSpec("https://evil.test/pkg", "python"), false);
  assert.equal(validateExtraPackageSpec("zod", "node"), true);
  assert.equal(validateExtraPackageSpec("zod@^3.23.0", "node"), true);
  assert.equal(validateExtraPackageSpec("@types/node@^22.0.0", "node"), true);
  assert.equal(validateExtraPackageSpec("@scope/pkg~1", "node"), true);
  assert.equal(validateExtraPackageSpec("UPPERCASE", "node"), false);
  assert.equal(validateExtraPackageSpec("zod>=3", "node"), false);
  assert.equal(validateExtraPackageSpec("serde", "rust"), true);
  assert.equal(validateExtraPackageSpec("serde_json@1.0", "rust"), true);
  assert.equal(validateExtraPackageSpec("clap@^4.5", "rust"), true);
  assert.equal(validateExtraPackageSpec("123bad", "rust"), false);
  assert.equal(validateExtraPackageSpec("a".repeat(65), "rust"), false);
  assert.equal(validateExtraPackageSpec("github.com/google/uuid", "go"), true);
  assert.equal(
    validateExtraPackageSpec("github.com/google/uuid@v1.6.0", "go"),
    true
  );
  assert.equal(validateExtraPackageSpec("uuid", "go"), false);
  assert.equal(
    validateExtraPackageSpec("github.com/google/uuid@1.6.0", "go"),
    false
  );

  // splitPackageSpec & applyDidYouMeanToExtraPackages for @version & scoped npm
  assert.deepEqual(splitPackageSpec("@types/node@^22", "node"), {
    name: "@types/node",
    suffix: "@^22",
  });
  assert.deepEqual(splitPackageSpec("@types/node", "node"), {
    name: "@types/node",
    suffix: "",
  });
  assert.deepEqual(
    applyDidYouMeanToExtraPackages(["zodd@^3"], "zodd", "zod", "node"),
    ["zod@^3"]
  );
  assert.deepEqual(
    applyDidYouMeanToExtraPackages(
      ["github.com/google/uuidd@v1.6.0"],
      "github.com/google/uuidd",
      "github.com/google/uuid",
      "go"
    ),
    ["github.com/google/uuid@v1.6.0"]
  );

  // 5. Wiring checks in App.tsx, Modals.tsx, uiStrings.ts
  const appSrcPkg = readFileSync(resolve(appRoot, "src/App.tsx"), "utf8");
  assert.ok(
    appSrcPkg.includes("suggestMockPackages(prefix, ecosystem)") &&
      appSrcPkg.includes("{ prefix, ecosystem }") &&
      appSrcPkg.includes("extraEcosystem={activeBackend}"),
    "App.tsx must pass active backend to suggest_packages and suggestMockPackages via PackagePicker"
  );
  assert.ok(
    appSrcPkg.includes('activeBackend === "go"') &&
      appSrcPkg.includes('getUiText("sec3.goModTidyHint", lang)'),
    "App.tsx must render the Go-only go mod tidy hint"
  );
  const modalsSrcPkg = readFileSync(
    resolve(appRoot, "src/components/Modals.tsx"),
    "utf8"
  );
  assert.ok(
    modalsSrcPkg.includes("resolveCatalogPackageName(id, catalog)") &&
      modalsSrcPkg.includes("{hasAnyBackend && ("),
    "SaveRecipeModal must show catalog package names for any backend"
  );
  const uiStringsSrcPkg = readFileSync(
    resolve(appRoot, "src/i18n/uiStrings.ts"),
    "utf8"
  );
  const deSectionStart = uiStringsSrcPkg.indexOf("  de: {");
  assert.ok(deSectionStart > 0);
  const enSectionPkg = uiStringsSrcPkg.slice(0, deSectionStart);
  const deSectionPkg = uiStringsSrcPkg.slice(deSectionStart);
  for (const backend of ["python", "node", "rust", "go"]) {
    for (const prefix of [
      "sec3.addExtraLabel",
      "sec3.addExtraPlaceholder",
      "sec3.addExtraInvalid",
    ]) {
      const key = `"${prefix}.${backend}":`;
      assert.ok(enSectionPkg.includes(key), `Missing EN UI key ${key}`);
      assert.ok(deSectionPkg.includes(key), `Missing DE UI key ${key}`);
    }
  }
  assert.ok(enSectionPkg.includes('"sec3.goModTidyHint":'));
  assert.ok(deSectionPkg.includes('"sec3.goModTidyHint":'));
}

// =====================================================================
// 0.21.0 (Contract 1.12): Java (javalin) and Kotlin (ktor) backends
// =====================================================================
{
  const mockCatalog = mocks.app.get_options.catalog;
  const mockAddons = mocks.app.get_options.addons;

  assert.deepEqual(BACKEND_ECOSYSTEMS, [
    "python",
    "node",
    "rust",
    "go",
    "java",
    "kotlin",
  ]);
  assert.deepEqual(
    normalizeEcosystems(["desktop", "frontend", "java"]),
    ["java", "frontend", "desktop"]
  );
  assert.deepEqual(
    normalizeEcosystems(["frontend", "kotlin"]),
    ["kotlin", "frontend"]
  );
  assert.deepEqual(
    normalizeEcosystems(["java", "kotlin", "frontend"]),
    ["java", "frontend"],
    "Java and Kotlin must be mutually exclusive backends"
  );
  assert.deepEqual(normalizeEcosystems(undefined, "java"), ["java"]);
  assert.deepEqual(normalizeEcosystems(undefined, "kotlin"), ["kotlin"]);

  // Add-on filtering per JVM backend
  const javaAddons = filterAddonsForBackend(mockAddons, "java");
  const kotlinAddons = filterAddonsForBackend(mockAddons, "kotlin");
  assert.ok(
    javaAddons.some((a) => a.id === "javalin") &&
      javaAddons.every((a) => a.ecosystem === "java"),
    "Java add-ons must include javalin and no other backend's add-ons"
  );
  assert.ok(
    kotlinAddons.some((a) => a.id === "ktor") &&
      kotlinAddons.every((a) => a.ecosystem === "kotlin"),
    "Kotlin add-ons must include ktor and no other backend's add-ons"
  );

  // Catalog filtering and prefix name resolution
  const javaCatalog = filterCatalogForBackend(mockCatalog, "java");
  const kotlinCatalog = filterCatalogForBackend(mockCatalog, "kotlin");
  assert.ok(
    javaCatalog.length > 0 && javaCatalog.every((p) => p.ecosystem === "java"),
    "Catalog filter for java must return only java entries"
  );
  assert.ok(
    kotlinCatalog.length > 0 &&
      kotlinCatalog.every((p) => p.ecosystem === "kotlin"),
    "Catalog filter for kotlin must return only kotlin entries"
  );
  assert.deepEqual(
    filterValidCatalogPackageIds(
      ["java:guava", "kotlin:kotlinx-datetime", "npm:zod", "fastapi"],
      "java",
      mockCatalog
    ),
    ["java:guava"]
  );
  assert.deepEqual(
    filterValidCatalogPackageIds(
      ["java:guava", "kotlin:kotlinx-datetime", "go:cobra"],
      "kotlin",
      mockCatalog
    ),
    ["kotlin:kotlinx-datetime"]
  );
  assert.equal(resolveCatalogPackageName("java:guava", mockCatalog), "guava");
  assert.equal(
    resolveCatalogPackageName("kotlin:kotlinx-datetime", mockCatalog),
    "kotlinx-datetime"
  );
  assert.equal(resolveCatalogPackageName("java:custom-lib", []), "custom-lib");
  assert.equal(
    resolveCatalogPackageName("kotlin:custom-lib", []),
    "custom-lib"
  );

  // Switching between Java, Kotlin and other backends
  const jvmBase = {
    ecosystems: ["java", "frontend"],
    based_on_preset: null,
    project_name: "jvm-demo",
    readme_intro: "",
    template_options: {
      python_version: null,
      addons: ["javalin"],
      ci: true,
      dockerfile: false,
      agents_md: true,
      precommit: false,
      dependabot: false,
      postgres: true,
      frontend_framework: "react",
      frontend_addons: [],
      desktop_identifier: null,
    },
    catalog_packages: ["java:guava"],
    extra_packages: ["com.google.code.gson:gson:2.15.0"],
    suggested_extra_packages: [],
    folders: [],
    github: { create: false, repo_name: "", visibility: "private" },
    docker_build: false,
    docker_push: [],
    docker_hub_user: "",
    apps_to_open: [],
  };

  const javaToKotlinConfirm = getBackendSwitchConfirmation(
    jvmBase,
    "kotlin",
    null,
    mockAddons
  );
  assert.equal(javaToKotlinConfirm.confirm, true);
  if (javaToKotlinConfirm.confirm) {
    assert.equal(javaToKotlinConfirm.from, "java");
    assert.equal(javaToKotlinConfirm.target, "kotlin");
    assert.equal(javaToKotlinConfirm.losesBackendAddons, true);
    assert.equal(javaToKotlinConfirm.losesBackendPackages, true);
  }
  const switchedToKotlin = sanitizeDraftForEngine(
    toggleEcosystemInDraft(jvmBase, "kotlin", "3.13", "react")
  );
  assert.deepEqual(switchedToKotlin.ecosystems, ["kotlin", "frontend"]);
  assert.deepEqual(switchedToKotlin.template_options.addons, []);
  assert.deepEqual(switchedToKotlin.catalog_packages, []);
  assert.deepEqual(switchedToKotlin.extra_packages, []);
  assert.equal(
    switchedToKotlin.template_options.postgres,
    true,
    "Postgres must stay checked when switching Java -> Kotlin"
  );

  // Kotlin with ktor + packages -> switching to Python confirms & clears
  const kotlinWithData = sanitizeDraftForEngine({
    ...switchedToKotlin,
    template_options: {
      ...switchedToKotlin.template_options,
      addons: ["ktor"],
    },
    catalog_packages: ["kotlin:kotlinx-datetime"],
    extra_packages: ["com.google.code.gson:gson"],
  });
  assert.deepEqual(kotlinWithData.template_options.addons, ["ktor"]);
  assert.deepEqual(kotlinWithData.catalog_packages, [
    "kotlin:kotlinx-datetime",
  ]);
  const kotlinToPyConfirm = getBackendSwitchConfirmation(
    kotlinWithData,
    "python",
    null,
    mockAddons
  );
  assert.equal(kotlinToPyConfirm.confirm, true);
  if (kotlinToPyConfirm.confirm) {
    assert.equal(kotlinToPyConfirm.from, "kotlin");
    assert.equal(kotlinToPyConfirm.target, "python");
  }
  const switchedToPy = sanitizeDraftForEngine(
    toggleEcosystemInDraft(kotlinWithData, "python", "3.13", "react")
  );
  assert.deepEqual(switchedToPy.ecosystems, ["python", "frontend"]);
  assert.deepEqual(switchedToPy.template_options.addons, []);
  assert.deepEqual(switchedToPy.catalog_packages, []);
  assert.deepEqual(switchedToPy.extra_packages, []);

  // Extra package validation and splitting for Java and Kotlin
  for (const jvm of ["java", "kotlin"]) {
    assert.equal(
      validateExtraPackageSpec("com.google.code.gson:gson", jvm),
      true
    );
    assert.equal(
      validateExtraPackageSpec("com.google.code.gson:gson:2.15.0", jvm),
      true
    );
    assert.equal(
      validateExtraPackageSpec("org.slf4j:slf4j-api:2.0.16-alpha1", jvm),
      true
    );
    assert.equal(validateExtraPackageSpec("gson", jvm), false);
    assert.equal(
      validateExtraPackageSpec("com.google..gson:gson", jvm),
      false,
      "Must reject '..' in JVM package spec"
    );
    assert.equal(
      validateExtraPackageSpec("https://example.com:8080", jvm),
      false,
      "Must reject '://' in JVM package spec"
    );
    assert.equal(
      validateExtraPackageSpec("com.google.code.gson:gson@2.15.0", jvm),
      false,
      "Must reject '@' version separator for JVM"
    );
    assert.equal(
      validateExtraPackageSpec("com.google.code.gson:gson:v2.15.0", jvm),
      false,
      "Version must start with a digit"
    );

    assert.deepEqual(
      splitPackageSpec("com.google.code.gson:gson:2.15.0", jvm),
      { name: "com.google.code.gson:gson", suffix: ":2.15.0" }
    );
    assert.deepEqual(splitPackageSpec("com.google.code.gson:gson", jvm), {
      name: "com.google.code.gson:gson",
      suffix: "",
    });
    assert.deepEqual(splitPackageSpec("com.google", jvm), {
      name: "com.google",
      suffix: "",
    });
    assert.equal(
      replacePackageNameInSpec(
        "com.google.code.gson:gso:2.15.0",
        "com.google.code.gson:gson",
        jvm
      ),
      "com.google.code.gson:gson:2.15.0"
    );
    assert.deepEqual(
      applyDidYouMeanToExtraPackages(
        ["com.google.code.gson:gso:2.15.0"],
        "com.google.code.gson:gso",
        "com.google.code.gson:gson",
        jvm
      ),
      ["com.google.code.gson:gson:2.15.0"]
    );
  }

  // CI hint specs, retrofit reasons, dockerPoll outside-fix keys, and i18n keys
  for (const jvm of ["java", "kotlin"]) {
    assert.deepEqual(getCiHintSpec(jvm, false), {
      kind: "backend",
      templateKey: "sec2.optCiHintBackend",
      checksKey: `sec2.optCiChecks.${jvm}`,
    });
    assert.deepEqual(getCiHintSpec(jvm, true), {
      kind: "both",
      templateKey: "sec2.optCiHintBackendAndFrontend",
      checksKey: `sec2.optCiChecks.${jvm}`,
    });
    assert.equal(
      getRetrofitReasonKey(`addon_needs_${jvm}`),
      `retrofit.reason.addon_needs_${jvm}`
    );
  }
  for (const key of ["backend.java_missing", "backend.java_too_old"]) {
    assert.equal(
      realIsBlockedByOutsideFix({
        can_generate: false,
        items: [{ id: "backend", status: "error", key }],
      }),
      true,
      `dockerPoll must trigger auto-recheck for ${key}`
    );
  }

  const uiSrcJvm = readFileSync(
    resolve(appRoot, "src/i18n/uiStrings.ts"),
    "utf8"
  );
  const deStartJvm = uiSrcJvm.indexOf("  de: {");
  const enJvm = uiSrcJvm.slice(0, deStartJvm);
  const deJvm = uiSrcJvm.slice(deStartJvm);
  for (const jvm of ["java", "kotlin"]) {
    for (const key of [
      `sec2.optCiChecks.${jvm}`,
      `sec3.addExtraLabel.${jvm}`,
      `sec3.addExtraPlaceholder.${jvm}`,
      `sec3.addExtraInvalid.${jvm}`,
      `retrofit.reason.addon_needs_${jvm}`,
    ]) {
      assert.ok(enJvm.includes(`"${key}":`), `Missing EN key ${key}`);
      assert.ok(deJvm.includes(`"${key}":`), `Missing DE key ${key}`);
    }
  }
  const appSrcJvm = readFileSync(resolve(appRoot, "src/App.tsx"), "utf8");
  assert.ok(
    appSrcJvm.includes('{activeBackend === "go" && (') &&
      !appSrcJvm.includes('activeBackend === "java"') &&
      !appSrcJvm.includes('activeBackend === "kotlin"'),
    "Go-only go mod tidy hint must not appear for Java or Kotlin"
  );
}

// =====================================================================
// 0.22.0 (Contract 3.4): Settings switch chat_reads_projects
// =====================================================================
{
  const baseNoChatFlag = {
    project_root: "~/Developer",
    editor: "auto",
    terminal: "auto",
    default_apps: ["warp", "editor"],
    python_versions: ["3.12", "3.13"],
    language: "en",
    check_updates: true,
  };

  // Saving other settings when chat_reads_projects is absent must keep it false
  const savedDefault = buildSavedSettingsPayload(baseNoChatFlag, {
    project_root: "~/Code",
    editor: "code",
    terminal: "warp",
    default_apps: ["warp"],
    check_updates: false,
  });
  assert.equal(
    savedDefault.chat_reads_projects,
    false,
    "Saving other settings must never switch chat_reads_projects on"
  );

  // Explicit false -> true and true -> false transitions
  const savedEnabled = buildSavedSettingsPayload(
    { ...baseNoChatFlag, chat_reads_projects: false },
    {
      project_root: "~/Developer",
      editor: "auto",
      terminal: "auto",
      default_apps: ["warp"],
      check_updates: true,
      chat_reads_projects: true,
    }
  );
  assert.equal(savedEnabled.chat_reads_projects, true);

  const savedDisabled = buildSavedSettingsPayload(
    { ...baseNoChatFlag, chat_reads_projects: true },
    {
      project_root: "~/Developer",
      editor: "auto",
      terminal: "auto",
      default_apps: ["warp"],
      check_updates: true,
      chat_reads_projects: false,
    }
  );
  assert.equal(savedDisabled.chat_reads_projects, false);

  // Omitting chat_reads_projects in form preserves existing true value
  const savedPreserved = buildSavedSettingsPayload(
    { ...baseNoChatFlag, chat_reads_projects: true },
    {
      project_root: "~/Code",
      editor: "auto",
      terminal: "auto",
      default_apps: [],
      check_updates: true,
    }
  );
  assert.equal(savedPreserved.chat_reads_projects, true);

  // Wiring checks in Modals.tsx and exact EN/DE strings in uiStrings.ts
  const modalsSrcChat = readFileSync(
    resolve(appRoot, "src/components/Modals.tsx"),
    "utf8"
  );
  assert.ok(
    modalsSrcChat.includes(
      "const [chatReadsProjects, setChatReadsProjects] = useState<boolean>(\n    Boolean(settings.chat_reads_projects)\n  );"
    ) &&
      modalsSrcChat.includes('getUiText("settings.chatReadsProjectsLabel", lang)') &&
      modalsSrcChat.includes('getUiText("settings.chatReadsProjectsHint", lang)') &&
      modalsSrcChat.includes("chat_reads_projects: chatReadsProjects,"),
    "SettingsModal must wire chat_reads_projects with default false and pass it on save"
  );
  assert.equal(
    getUiText("settings.chatReadsProjectsLabel", "en"),
    "Allow chats to see my projects and propose changes"
  );
  assert.equal(
    getUiText("settings.chatReadsProjectsLabel", "de"),
    "Chats dürfen meine Projekte sehen und Änderungen vorschlagen"
  );
  assert.equal(
    getUiText("settings.chatReadsProjectsHint", "en"),
    "Without this, a chat can neither see your projects nor propose changes. It sees names, parts and Git state, never addresses or file contents, and no paths outside a project. A proposal runs only on your click: on a card in the chat, additions also in the inbox. Off by default."
  );
  assert.equal(
    getUiText("settings.chatReadsProjectsHint", "de"),
    "Ohne diesen Haken kann der Chat deine Projekte weder sehen noch Änderungen vorschlagen. Er sieht Namen, Teile und Git-Stand, nie Adressen oder Dateiinhalte und keine Pfade außerhalb eines Projekts. Ein Vorschlag läuft nur durch deinen Klick: auf der Karte im Chat, Nachrüstungen auch im Eingang. Standardmäßig aus."
  );

  // ConnectChatModal immediate toggle behaviour:
  // 1. Disabled until settings are loaded and while saving
  assert.equal(isChatReadsProjectsSwitchDisabled(false, false), true);
  assert.equal(isChatReadsProjectsSwitchDisabled(false, true), true);
  assert.equal(isChatReadsProjectsSwitchDisabled(true, true), true);
  assert.equal(isChatReadsProjectsSwitchDisabled(true, false), false);

  // 2. Payload changes only chat_reads_projects (keeps language, project_root, check_updates)
  const initialConnectSettings = {
    ...baseNoChatFlag,
    language: "de",
    project_root: "~/CustomRoot",
    editor: "codium",
    terminal: "warp",
    default_apps: ["warp", "editor"],
    check_updates: false,
    chat_reads_projects: false,
  };
  const toggledPayload = buildChatReadsProjectsPayload(
    initialConnectSettings,
    true
  );
  assert.deepEqual(toggledPayload, {
    ...initialConnectSettings,
    chat_reads_projects: true,
  });

  // 3. Successful toggle persists once and syncs with SettingsModal payload in both directions
  const persistedPayloads = [];
  const toggleOk = await applyChatReadsProjectsToggle(
    initialConnectSettings,
    true,
    async (next) => {
      persistedPayloads.push(next);
    },
    (err) => String(err)
  );
  assert.equal(toggleOk.ok, true);
  assert.equal(persistedPayloads.length, 1);
  assert.equal(toggleOk.settings.chat_reads_projects, true);
  assert.equal(toggleOk.settings.language, "de");
  assert.equal(toggleOk.settings.project_root, "~/CustomRoot");
  // Settings dialog saving other fields keeps the toggled value
  const afterSettingsSave = buildSavedSettingsPayload(toggleOk.settings, {
    project_root: toggleOk.settings.project_root,
    editor: "code",
    terminal: toggleOk.settings.terminal,
    default_apps: toggleOk.settings.default_apps,
    check_updates: toggleOk.settings.check_updates,
    chat_reads_projects: toggleOk.settings.chat_reads_projects,
  });
  assert.equal(afterSettingsSave.chat_reads_projects, true);

  // 4. Failed save rolls back to the real value and returns formatted error
  const toggleFail = await applyChatReadsProjectsToggle(
    initialConnectSettings,
    true,
    async () => {
      throw new Error("disk_readonly");
    },
    (err) => `Save failed: ${err.message}`
  );
  assert.equal(toggleFail.ok, false);
  assert.equal(
    toggleFail.settings.chat_reads_projects,
    false,
    "Failed toggle must keep the previous real value"
  );
  if (!toggleFail.ok) {
    assert.equal(toggleFail.errorMessage, "Save failed: disk_readonly");
  }

  // 5. ConnectChatModal placement: visible even while loading/error, above the client list
  const switchIdx = connectModalSrc.indexOf(
    'getUiText("settings.chatReadsProjectsLabel", lang)'
  );
  const listEndIdx = connectModalSrc.indexOf('className="connect-client-list"');
  const otherIdx = connectModalSrc.indexOf('className="connect-other-section"');
  assert.ok(
    switchIdx > 0 && listEndIdx > switchIdx && otherIdx > listEndIdx,
    "chat_reads_projects switch must sit above the client list"
  );
  assert.ok(
    connectModalSrc.includes("isChatReadsProjectsSwitchDisabled(") &&
      connectModalSrc.includes("chatReadsError"),
    "ConnectChatModal must disable switch while loading/saving and show save errors"
  );
  const appSrcConnectSwitch = readFileSync(
    resolve(appRoot, "src/App.tsx"),
    "utf8"
  );
  assert.ok(
    appSrcConnectSwitch.includes("chatReadsProjects={Boolean(settings.chat_reads_projects)}") &&
      appSrcConnectSwitch.includes("chatReadsProjectsReady={settingsLoaded}") &&
      appSrcConnectSwitch.includes("onToggleChatReadsProjects={handleToggleChatReadsProjects}") &&
      appSrcConnectSwitch.includes("applySaveSettingsFlow(") &&
      appSrcConnectSwitch.includes("if (res.rootChanged)"),
    "App.tsx must wire ConnectChatModal to settingsLoaded + handleToggleChatReadsProjects and handleSaveSettings via applySaveSettingsFlow"
  );

  // 6. handleSaveSettings flow: get_options must always run after save_settings
  //    even when only editor or terminal changes (regression guard)
  const fakeFreshOptions = {
    ...mocks.app.get_options,
    app_labels: { ...mocks.app.get_options.app_labels, editor: "Cursor", warp: "iTerm2" },
    defaults: { ...mocks.app.get_options.defaults, target_parent: "/Users/me/NewRoot" },
  };
  for (const fieldChange of [
    { editor: "cursor" },
    { terminal: "iterm2" },
  ]) {
    let saveCalls = 0;
    let optionsCalls = 0;
    const flowRes = await applySaveSettingsFlow(
      initialConnectSettings,
      { ...initialConnectSettings, ...fieldChange },
      true,
      async () => {
        saveCalls += 1;
      },
      async () => {
        optionsCalls += 1;
        return fakeFreshOptions;
      },
      (err) => String(err)
    );
    assert.equal(saveCalls, 1);
    assert.equal(
      optionsCalls,
      1,
      `get_options must run when only ${Object.keys(fieldChange)[0]} changes`
    );
    assert.equal(flowRes.saved, true);
    assert.equal(flowRes.rootChanged, false);
    assert.equal(flowRes.freshOptions, fakeFreshOptions);
    assert.equal(flowRes.errorMessage, null);
  }

  // If get_options fails after save_settings succeeded: saved=true AND error surfaced
  let optionsFailedCalls = 0;
  const flowOptsFail = await applySaveSettingsFlow(
    initialConnectSettings,
    { ...initialConnectSettings, editor: "code" },
    true,
    async () => {},
    async () => {
      optionsFailedCalls += 1;
      throw new Error("options_timeout");
    },
    (err) => `Options error: ${err.message}`
  );
  assert.equal(optionsFailedCalls, 1);
  assert.equal(
    flowOptsFail.saved,
    true,
    "Settings must remain saved when get_options fails afterwards"
  );
  assert.equal(flowOptsFail.cleaned.editor, "code");
  assert.equal(flowOptsFail.freshOptions, null);
  assert.equal(flowOptsFail.errorMessage, "Options error: options_timeout");

  // If save_settings itself fails: saved=false and get_options is not called
  let skippedOptionsCalls = 0;
  const flowSaveFail = await applySaveSettingsFlow(
    initialConnectSettings,
    { ...initialConnectSettings, editor: "code" },
    true,
    async () => {
      throw new Error("write_failed");
    },
    async () => {
      skippedOptionsCalls += 1;
      return fakeFreshOptions;
    },
    (err) => `Save error: ${err.message}`
  );
  assert.equal(flowSaveFail.saved, false);
  assert.equal(skippedOptionsCalls, 0);
  assert.equal(flowSaveFail.errorMessage, "Save error: write_failed");

  // Changing project_root sets rootChanged=true and picks target_parent from fresh options
  const flowRootChanged = await applySaveSettingsFlow(
    initialConnectSettings,
    { ...initialConnectSettings, project_root: "~/NewRoot" },
    true,
    async () => {},
    async () => fakeFreshOptions,
    (err) => String(err)
  );
  assert.equal(flowRootChanged.saved, true);
  assert.equal(flowRootChanged.rootChanged, true);
  assert.equal(flowRootChanged.nextDefaultParent, "/Users/me/NewRoot");
}

// =====================================================================
// Review fixes (items 1-9): state races, Escape stack, i18n, duplicates, rollback note
// =====================================================================
{
  // Item 4: older save_settings / get_options sequence must be dropped
  assert.equal(shouldApplySaveSettingsResult(1, 2), false);
  assert.equal(shouldApplySaveSettingsResult(2, 2), true);

  // Item 5: expanded path comparison only (never mix ~/... with /Users/...)
  assert.equal(isPathInsideRoot("/Users/me/Dev", "/Users/me/Dev"), true);
  assert.equal(isPathInsideRoot("/Users/me/Dev/sub", "/Users/me/Dev"), true);
  assert.equal(isPathInsideRoot("/Users/me/Dev2", "/Users/me/Dev"), false);
  assert.equal(isPathInsideRoot("/Users/me/Dev/../other", "/Users/me/Dev"), false);
  assert.equal(isPathInsideRoot("/Users/me/Dev/sub", "~/Dev"), false);
  assert.equal(isPathInsideRoot("~/Dev/sub", "/Users/me/Dev"), false);

  // Item 6: stacked Escape handling + ignoring open dropdowns/suggestions
  assert.equal(shouldIgnoreEscapeTarget(null, true), true);
  assert.equal(shouldIgnoreEscapeTarget({ tagName: "SELECT" }, false), true);
  assert.equal(
    shouldIgnoreEscapeTarget(
      { tagName: "INPUT", getAttribute: (n) => (n === "aria-expanded" ? "true" : null) },
      false
    ),
    true
  );
  assert.equal(
    shouldIgnoreEscapeTarget(
      { tagName: "BUTTON", closest: () => ({}) },
      false
    ),
    true
  );
  assert.equal(shouldIgnoreEscapeTarget({ tagName: "INPUT" }, false), false);

  const closedOrder = [];
  const stack = [
    { id: 1, canClose: () => true, onClose: () => closedOrder.push("bottom") },
    { id: 2, canClose: () => true, onClose: () => closedOrder.push("top") },
  ];
  assert.equal(handleDialogEscapeStack(stack, { tagName: "DIV" }, false), true);
  assert.deepEqual(closedOrder, ["top"], "Stacked Escape must close only the top dialog");

  // Busy top dialog blocks Escape and must NOT close lower dialog
  const busyClosed = [];
  const busyStack = [
    { id: 1, canClose: () => true, onClose: () => busyClosed.push("bottom") },
    { id: 2, canClose: () => false, onClose: () => busyClosed.push("top") },
  ];
  assert.equal(handleDialogEscapeStack(busyStack, { tagName: "DIV" }, false), false);
  assert.deepEqual(busyClosed, []);

  // Open dropdown / defaultPrevented does not close dialog
  assert.equal(handleDialogEscapeStack(stack, { tagName: "SELECT" }, false), false);
  assert.equal(handleDialogEscapeStack(stack, { tagName: "INPUT" }, true), false);

  // Item 7: no hardcoded English strings in SaveRecipeModal / handleGenerate
  const modalsSrcAudit = readFileSync(resolve(appRoot, "src/components/Modals.tsx"), "utf8");
  assert.ok(
    !modalsSrcAudit.includes('placeholder="e.g. FastAPI + DuckDB"') &&
      !modalsSrcAudit.includes('placeholder="Short description of this setup."') &&
      modalsSrcAudit.includes('getUiText("modal.recipeNamePlaceholder", lang)') &&
      modalsSrcAudit.includes('getUiText("modal.recipeDescPlaceholder", lang)'),
    "SaveRecipeModal placeholders must come from uiStrings"
  );
  assert.equal(getUiText("modal.recipeNamePlaceholder", "de"), "z. B. FastAPI + DuckDB");
  assert.equal(getUiText("modal.recipeDescPlaceholder", "de"), "Kurze Beschreibung dieses Setups.");
  assert.ok(
    getUiText("run.startingGeneration", "de", { target: "/tmp/x" }).includes("/tmp/x")
  );
  const appSrcAudit = readFileSync(resolve(appRoot, "src/App.tsx"), "utf8");
  assert.ok(
    !appSrcAudit.includes("Starting generation for ${targetDir}") &&
      appSrcAudit.includes('getUiText("run.startingGeneration", lang'),
    "Console start line must use uiStrings"
  );

  // Item 8: duplicate extra package detection with and without version across all 6 backends
  assert.equal(hasDuplicateExtraPackage(["rich>=13"], "rich", "python"), true);
  assert.equal(hasDuplicateExtraPackage(["rich"], "Rich[all]>=13", "python"), true);
  assert.equal(hasDuplicateExtraPackage(["rich"], "httpx", "python"), false);
  assert.equal(hasDuplicateExtraPackage(["zod@^3.23.0"], "zod", "node"), true);
  assert.equal(hasDuplicateExtraPackage(["@types/node"], "@types/node@^22", "node"), true);
  assert.equal(hasDuplicateExtraPackage(["serde_json@1.0"], "serde-json", "rust"), true);
  assert.equal(
    hasDuplicateExtraPackage(["github.com/google/uuid@v1.6.0"], "github.com/google/uuid", "go"),
    true
  );
  assert.equal(
    hasDuplicateExtraPackage(["com.google.code.gson:gson:2.15.0"], "com.google.code.gson:gson", "java"),
    true
  );
  assert.equal(
    hasDuplicateExtraPackage(["com.google.code.gson:gson"], "com.google.code.gson:gson:2.15.0", "kotlin"),
    true
  );
  assert.equal(
    hasDuplicateExtraPackage(["com.google.code.gson:gson"], "org.slf4j:slf4j-api", "java"),
    false
  );

  // Item 9: rollback note folders match project language
  assert.deepEqual(getRetrofitRollbackFolders(["java"]), []);
  assert.deepEqual(getRetrofitRollbackFolders(["kotlin"]), []);
  assert.deepEqual(getRetrofitRollbackFolders(["rust"]), []);
  assert.deepEqual(getRetrofitRollbackFolders(["go"]), []);
  assert.deepEqual(getRetrofitRollbackFolders(["python"]), [".venv"]);
  assert.deepEqual(getRetrofitRollbackFolders(["node"]), ["node_modules"]);
  assert.deepEqual(getRetrofitRollbackFolders(["java", "frontend"]), ["node_modules"]);
  assert.deepEqual(getRetrofitRollbackFolders(["java"], ["frontend"]), ["node_modules"]);
  assert.deepEqual(getRetrofitRollbackFolders(["python", "frontend"]), ["node_modules", ".venv"]);
}

// =====================================================================
// My projects sort dropdown (created_at descending vs Name A-Z)
// =====================================================================
{
  const sampleProjects = [
    { name: "zeta", path: "/p/zeta", created_at: 1000, hidden: false },
    { name: "Alpha", path: "/p/alpha", created_at: null, hidden: false },
    { name: "beta", path: "/p/beta", created_at: 2000, hidden: false },
    { name: "gamma", path: "/p/gamma", created_at: 2000, hidden: false },
    { name: "aardvark", path: "/p/aardvark", created_at: null, hidden: true },
  ];

  assert.equal(hasAnyProjectCreatedAt(sampleProjects), true);
  assert.equal(
    hasAnyProjectCreatedAt([
      { created_at: null },
      { created_at: null },
    ]),
    false
  );

  // "newest": created_at descending, ties by name, nulls at end by name
  const byNewest = sortProjects(sampleProjects, "newest");
  assert.deepEqual(
    byNewest.map((p) => p.name),
    ["beta", "gamma", "zeta", "aardvark", "Alpha"]
  );
  // Input array must not be mutated
  assert.equal(sampleProjects[0].name, "zeta");

  // "name": case-insensitive A-Z, same order as today
  const byName = sortProjects(sampleProjects, "name");
  assert.deepEqual(
    byName.map((p) => p.name),
    ["aardvark", "Alpha", "beta", "gamma", "zeta"]
  );

  // When no project has created_at, even "newest" falls back to name order
  const allNull = [
    { name: "zeta", path: "/p/zeta", created_at: null },
    { name: "Alpha", path: "/p/alpha", created_at: null },
  ];
  assert.deepEqual(
    sortProjects(allNull, "newest").map((p) => p.name),
    ["Alpha", "zeta"]
  );

  // Hidden and visible partitions preserve the chosen sort order
  const partitionedNewest = partitionProjects(byNewest);
  assert.deepEqual(
    partitionedNewest.visible.map((p) => p.name),
    ["beta", "gamma", "zeta", "Alpha"]
  );
  assert.deepEqual(
    partitionedNewest.hidden.map((p) => p.name),
    ["aardvark"]
  );

  // localStorage persistence & try/catch safety
  const memStore = new Map();
  const fakeStorage = {
    getItem: (k) => (memStore.has(k) ? memStore.get(k) : null),
    setItem: (k, v) => memStore.set(k, v),
  };
  assert.equal(loadProjectSortOrder(fakeStorage), "newest");
  saveProjectSortOrder("name", fakeStorage);
  assert.equal(loadProjectSortOrder(fakeStorage), "name");
  saveProjectSortOrder("newest", fakeStorage);
  assert.equal(loadProjectSortOrder(fakeStorage), "newest");

  const brokenStorage = {
    getItem: () => {
      throw new Error("SecurityError");
    },
    setItem: () => {
      throw new Error("QuotaExceededError");
    },
  };
  assert.equal(loadProjectSortOrder(brokenStorage), "newest");
  assert.doesNotThrow(() => saveProjectSortOrder("name", brokenStorage));

  // i18n strings & MyProjectsView wiring
  assert.equal(getUiText("projects.sortNewest", "en"), "Newest first");
  assert.equal(getUiText("projects.sortNewest", "de"), "Neueste zuerst");
  assert.equal(getUiText("projects.sortName", "en"), "Name (A–Z)");
  assert.equal(getUiText("projects.sortName", "de"), "Name (A–Z)");

  const myProjectsSrcSort = readFileSync(
    resolve(appRoot, "src/components/MyProjectsView.tsx"),
    "utf8"
  );
  assert.ok(
    myProjectsSrcSort.includes("hasAnyProjectCreatedAt(projects)") &&
      myProjectsSrcSort.includes("{canSortByDate && (") &&
      myProjectsSrcSort.includes('sortProjects(projects, canSortByDate ? sortOrder : "name")') &&
      myProjectsSrcSort.includes("loadProjectSortOrder()") &&
      myProjectsSrcSort.includes("saveProjectSortOrder(next)"),
    "MyProjectsView must gate dropdown on hasAnyProjectCreatedAt and persist sort order"
  );
}

// =====================================================================
// 0.23.0: License available for every project (Tab 1)
// =====================================================================
{
  // 1. Deliberate choice required ONLY when github.create && visibility === "public"
  assert.equal(isLicenseChoiceRequired({ create: false, visibility: "private" }), false);
  assert.equal(isLicenseChoiceRequired({ create: false, visibility: "public" }), false);
  assert.equal(isLicenseChoiceRequired({ create: true, visibility: "private" }), false);
  assert.equal(isLicenseChoiceRequired({ create: true, visibility: "public" }), true);

  // 2. Select value mapping & parsing
  assert.equal(getLicenseSelectValue(null, false), "");
  assert.equal(getLicenseSelectValue("none", false), "");
  assert.equal(getLicenseSelectValue("MIT", false), "MIT");
  assert.equal(getLicenseSelectValue("Apache-2.0", false), "Apache-2.0");
  assert.equal(getLicenseSelectValue("GPL-3.0", false), "GPL-3.0");
  assert.equal(getLicenseSelectValue(null, true), "");
  assert.equal(getLicenseSelectValue("none", true), "none");
  assert.equal(getLicenseSelectValue("MIT", true), "MIT");

  assert.equal(parseLicenseSelectValue(""), null);
  assert.equal(parseLicenseSelectValue("MIT"), "MIT");
  assert.equal(parseLicenseSelectValue("Apache-2.0"), "Apache-2.0");
  assert.equal(parseLicenseSelectValue("GPL-3.0"), "GPL-3.0");
  assert.equal(parseLicenseSelectValue("none"), "none");
  assert.equal(parseLicenseSelectValue("unknown"), null);

  // 3. License survives with github.create: false in sanitizeDraftForEngine & applyGithubCreateToDraft
  const localMitDraft = {
    ecosystems: ["python"],
    based_on_preset: null,
    project_name: "local-lic",
    readme_intro: "",
    template_options: {
      python_version: "3.13",
      addons: [],
      ci: true,
      dockerfile: false,
      agents_md: true,
      precommit: false,
      dependabot: false,
      postgres: false,
      frontend_framework: null,
      frontend_addons: [],
      desktop_identifier: null,
    },
    catalog_packages: [],
    extra_packages: [],
    suggested_extra_packages: [],
    folders: [],
    github: {
      create: false,
      repo_name: "local-lic",
      visibility: "private",
      description: "My tool",
      license: "MIT",
      push: true,
    },
    docker_build: false,
    docker_push: [],
    docker_hub_user: "",
    apps_to_open: [],
  };
  assert.equal(sanitizeDraftForEngine(localMitDraft).github.license, "MIT");

  const turnedOffGithub = applyGithubCreateToDraft(
    {
      ...localMitDraft,
      github: { ...localMitDraft.github, create: true, visibility: "public", license: "Apache-2.0" },
    },
    false
  );
  assert.equal(turnedOffGithub.github.create, false);
  assert.equal(
    turnedOffGithub.github.license,
    "Apache-2.0",
    "Turning GitHub off must not reset license"
  );

  // 4. Cleared wherever short description is cleared (resetDraftForNextProject, applyProjectEquipmentToDraft)
  const resetNext = resetDraftForNextProject(localMitDraft);
  assert.equal(resetNext.github.description, "");
  assert.equal(
    resetNext.github.license,
    null,
    "resetDraftForNextProject must clear license together with description"
  );

  // 5. hasUnsavedFormChanges detects a chosen license even with github.create: false
  const emptyLicDraft = {
    ...structuredClone(localMitDraft),
    ecosystems: [],
    project_name: "",
    github: {
      create: false,
      repo_name: "",
      visibility: "private",
      description: "",
      license: null,
      push: true,
    },
  };
  assert.equal(
    hasUnsavedFormChanges(
      { ...emptyLicDraft, github: { ...emptyLicDraft.github, license: "GPL-3.0" } },
      emptyLicDraft,
      null,
      false
    ),
    true,
    "Choosing a license with github.create false must count as an unsaved form change"
  );

  // 6. Placement & wiring in App.tsx (Tab 1 below description, removed from Tab 3 public-box, private click keeps license)
  const appSrcLic = readFileSync(resolve(appRoot, "src/App.tsx"), "utf8");
  const descIdx = appSrcLic.indexOf('getUiText("sec1.description", lang)');
  const licIdx = appSrcLic.indexOf('getUiText("sec1.license", lang)');
  const readmeIdx = appSrcLic.indexOf('getUiText("sec1.readmeToggle", lang)');
  assert.ok(
    descIdx > 0 && licIdx > descIdx && readmeIdx > licIdx,
    "License dropdown must be on Tab 1 directly below short description and above README intro"
  );
  assert.ok(
    !appSrcLic.includes('getUiText("sec4.license", lang)') &&
      appSrcLic.includes('getUiText("sec4.publicNotice", lang)'),
    "Tab 3 public-box must keep publicNotice and no longer render the license dropdown"
  );
  assert.ok(
    !appSrcLic.includes('visibility: "private",\n                                  license: null,'),
    "Switching visibility to private must not reset license"
  );
  assert.equal(getUiText("sec1.license", "en"), "License");
  assert.equal(getUiText("sec1.license", "de"), "Lizenz");
  assert.equal(getUiText("sec1.licensePleaseChoose", "de"), "Bitte wählen");
  assert.equal(getUiText("sec1.licenseNoLicense", "de"), "Keine Lizenz");
}

// =====================================================================
// 0.23.0: Pre-commit hooks for every language (including frontend-only)
// =====================================================================
{
  // 1. precommit survives removing Python (leaving frontend-only) and switching backends
  const pyFePrecommit = {
    ecosystems: ["python", "frontend"],
    based_on_preset: null,
    project_name: "hooks-all",
    readme_intro: "",
    template_options: {
      python_version: "3.13",
      addons: [],
      ci: true,
      dockerfile: false,
      agents_md: true,
      precommit: true,
      dependabot: false,
      postgres: false,
      frontend_framework: "react",
      frontend_addons: [],
      desktop_identifier: null,
    },
    catalog_packages: [],
    extra_packages: [],
    suggested_extra_packages: [],
    folders: [],
    github: {
      create: false,
      repo_name: "",
      visibility: "private",
      description: "",
      license: null,
      push: true,
    },
    docker_build: false,
    docker_push: [],
    docker_hub_user: "",
    apps_to_open: [],
  };
  const feOnlyHooks = sanitizeDraftForEngine(
    toggleEcosystemInDraft(pyFePrecommit, "python", "3.13", "react")
  );
  assert.deepEqual(feOnlyHooks.ecosystems, ["frontend"]);
  assert.equal(
    feOnlyHooks.template_options.precommit,
    true,
    "Removing Python must not reset precommit"
  );
  // Switching clean Python (with only precommit=true, no addons/packages) to Go must NOT require confirmation
  assert.deepEqual(
    getBackendSwitchConfirmation(pyFePrecommit, "go", null),
    { confirm: false },
    "precommit alone must not trigger backend-switch confirmation"
  );

  // 2. Command ID "hooks" is in PROJECT_COMMAND_IDS and has EN/DE labels
  assert.ok(
    PROJECT_COMMAND_IDS.includes("hooks"),
    'PROJECT_COMMAND_IDS must include "hooks"'
  );
  assert.equal(
    getProjectCommandLabelKey("hooks", false),
    "commands.label.hooks"
  );
  assert.ok(getUiText("commands.label.hooks", "en").toLowerCase().includes("hook"));
  assert.ok(getUiText("commands.label.hooks", "de").toLowerCase().includes("hook"));

  // 3. Rewritten EN/DE texts no longer mention Ruff or Python-only for hooks
  for (const lang of ["en", "de"]) {
    assert.ok(!getUiText("sec2.optPrecommitHint", lang).includes("Ruff"));
    assert.ok(!getUiText("refit.opt.precommit.desc", lang).includes("Ruff"));
    assert.ok(
      !getUiText("modal.disablePythonText", lang).includes("Pre-commit-Hooks werden") &&
        !getUiText("modal.disablePythonText", lang).includes("Pre-commit hooks will be reset")
    );
    assert.ok(
      !getUiText("modal.switchFromPythonText", lang).includes("Pre-commit-Hooks werden") &&
        !getUiText("modal.switchFromPythonText", lang).includes("Pre-commit hooks will be reset")
    );
  }
}

// =====================================================================
// 0.23.0 (Contract 1.13): Frontend packages (catalog + extra)
// =====================================================================
{
  const mockCatalog = mocks.app.get_options.catalog;
  const mockFeAddons = mocks.app.get_options.frontend_addons;

  // 1. Frontend catalog entries never leak into any backend list
  for (const backend of BACKEND_ECOSYSTEMS) {
    const backendPkgs = filterCatalogForBackend(mockCatalog, backend);
    assert.ok(
      backendPkgs.every((p) => p.ecosystem !== "frontend" && !p.id.startsWith("web:")),
      `Backend catalog for "${backend}" must never include frontend packages`
    );
  }

  // 2. Framework filtering: react gets zustand/lucide-react, vue gets pinia/lucide-vue, svelte gets lucide-svelte; all get web:zod
  const reactPkgs = filterFrontendCatalogForFramework(mockCatalog, "react").map((p) => p.id);
  const vuePkgs = filterFrontendCatalogForFramework(mockCatalog, "vue").map((p) => p.id);
  const sveltePkgs = filterFrontendCatalogForFramework(mockCatalog, "svelte").map((p) => p.id);
  assert.ok(reactPkgs.includes("web:zod") && reactPkgs.includes("web:zustand") && !reactPkgs.includes("web:pinia"));
  assert.ok(vuePkgs.includes("web:zod") && vuePkgs.includes("web:pinia") && !vuePkgs.includes("web:zustand"));
  assert.ok(sveltePkgs.includes("web:zod") && sveltePkgs.includes("web:lucide-svelte") && !sveltePkgs.includes("web:pinia"));
  assert.deepEqual(filterFrontendCatalogForFramework(mockCatalog, null), []);

  // Prefix stripping for web:
  assert.equal(resolveCatalogPackageName("web:zustand", mockCatalog), "zustand");
  assert.equal(resolveCatalogPackageName("web:custom-fe", []), "custom-fe");

  // 3. Framework switch drops incompatible frontend catalog packages, keeps shared ones
  const feDraft = {
    ecosystems: ["frontend"],
    based_on_preset: null,
    project_name: "fe-only",
    readme_intro: "",
    template_options: {
      python_version: null,
      addons: [],
      ci: true,
      dockerfile: false,
      agents_md: true,
      precommit: false,
      dependabot: false,
      postgres: false,
      frontend_framework: "react",
      frontend_addons: [],
      desktop_identifier: null,
    },
    catalog_packages: [],
    extra_packages: [],
    suggested_extra_packages: [],
    frontend_catalog_packages: ["web:zod", "web:zustand"],
    frontend_extra_packages: ["nanoid@^5"],
    folders: [],
    github: {
      create: false,
      repo_name: "",
      visibility: "private",
      description: "",
      license: null,
      push: true,
    },
    docker_build: false,
    docker_push: [],
    docker_hub_user: "",
    apps_to_open: [],
  };
  assert.equal(hasFrontendPackages(feDraft), true);
  assert.deepEqual(sanitizeDraftForEngine(feDraft).frontend_catalog_packages, ["web:zod", "web:zustand"]);
  assert.deepEqual(sanitizeDraftForEngine(feDraft).frontend_extra_packages, ["nanoid@^5"]);

  const switchedToVue = changeFrontendFrameworkInDraft(
    feDraft,
    "vue",
    mockFeAddons,
    mockCatalog
  );
  assert.deepEqual(
    switchedToVue.frontend_catalog_packages,
    ["web:zod"],
    "Switching React -> Vue must drop web:zustand and keep web:zod"
  );
  assert.deepEqual(switchedToVue.frontend_extra_packages, ["nanoid@^5"]);

  // 4. Removing frontend clears both frontend package fields
  const removedFe = sanitizeDraftForEngine(
    toggleEcosystemInDraft(feDraft, "frontend", "3.13", "react")
  );
  assert.deepEqual(removedFe.frontend_catalog_packages, []);
  assert.deepEqual(removedFe.frontend_extra_packages, []);
  assert.equal(hasFrontendPackages(removedFe), false);

  // 5. Unsaved changes & applyProjectEquipmentToDraft preserve frontend packages
  const emptyFeBase = {
    ...structuredClone(feDraft),
    ecosystems: [],
    project_name: "",
    frontend_catalog_packages: [],
    frontend_extra_packages: [],
  };
  assert.equal(
    hasUnsavedFormChanges(
      { ...emptyFeBase, frontend_catalog_packages: ["web:zod"] },
      emptyFeBase,
      null,
      false
    ),
    true
  );
  const fromFeEquipment = applyProjectEquipmentToDraft(
    {
      ecosystems: ["frontend"],
      template_options: {
        python_version: null,
        addons: [],
        ci: true,
        dockerfile: false,
        agents_md: true,
        dependabot: false,
        postgres: false,
        frontend_framework: "vue",
        frontend_addons: [],
      },
      catalog_packages: [],
      extra_packages: [],
      frontend_catalog_packages: ["web:zod", "web:pinia", "web:zustand"],
      frontend_extra_packages: ["axios"],
      folders: [],
    },
    emptyFeBase,
    {
      defaults: { python_version: "3.13", frontend_framework: "react" },
      addons: mocks.app.get_options.addons,
      catalog: mockCatalog,
      frontend_addons: mockFeAddons,
    }
  );
  assert.deepEqual(fromFeEquipment.frontend_catalog_packages, ["web:zod", "web:pinia"]);
  assert.deepEqual(fromFeEquipment.frontend_extra_packages, ["axios"]);

  // 6. Wiring checks in ReviewPanel.tsx, App.tsx, Modals.tsx
  const reviewSrcFe = readFileSync(resolve(appRoot, "src/components/ReviewPanel.tsx"), "utf8");
  assert.ok(
    reviewSrcFe.includes('item.id === "frontend_packages"') &&
      reviewSrcFe.includes("onApplyFrontendPackageSuggestion"),
    "ReviewPanel must render frontend_packages like packages and wire did_you_mean"
  );
  const appSrcFe = readFileSync(resolve(appRoot, "src/App.tsx"), "utf8");
  const pkgPickerSrc = readFileSync(resolve(appRoot, "src/components/PackagePicker.tsx"), "utf8");
  assert.ok(
    appSrcFe.includes('getUiText("sec3.frontendPackagesTitle", lang)') &&
      appSrcFe.includes('type: "disable_frontend"') &&
      appSrcFe.includes("backendEnabled || frontendEnabled") &&
      appSrcFe.includes("<PackagePicker") &&
      !appSrcFe.includes("fePkgSearch") &&
      !appSrcFe.includes("openFeAreas") &&
      pkgPickerSrc.includes('className="pkg-chip-grid-flat"') &&
      pkgPickerSrc.includes('role="checkbox"') &&
      pkgPickerSrc.includes("aria-checked={active}") &&
      pkgPickerSrc.includes('className="pkg-chip-check"'),
    "App.tsx + PackagePicker must show flat frontend grid without filter/tiles, checkbox indicators with role=checkbox on .pkg-chip, and confirm on frontend removal"
  );
  assert.equal(getUiText("review.runtime", "en"), "In the program");
  assert.equal(getUiText("review.runtime", "de"), "Im Programm");
  assert.equal(getUiText("review.dev", "en"), "Development only");
  assert.equal(getUiText("review.dev", "de"), "Nur zum Entwickeln");
  assert.ok(
    reviewSrcFe.includes("const hasDev = Boolean(item.dev && item.dev.length > 0);") &&
      reviewSrcFe.includes("{hasDev && ("),
    "ReviewPanel must omit the runtime label when there are no dev packages"
  );
}

// Unchecking a non-Python backend asks first; the package area shows for every backend.
{
  const base = {
    catalog_packages: [],
    extra_packages: [],
    suggested_extra_packages: [],
    template_options: { addons: [] },
  };
  assert.equal(backendRemovalLosesSelection(base), false);
  assert.equal(
    backendRemovalLosesSelection({ ...base, catalog_packages: ["npm:zod"] }),
    true
  );
  assert.equal(
    backendRemovalLosesSelection({ ...base, extra_packages: ["zod"] }),
    true
  );
  const app = readFileSync(resolve(appRoot, "src/App.tsx"), "utf8");
  assert.ok(app.includes("backendRemovalLosesSelection(draft, availableAddons)"));
  assert.ok(app.includes('type: "disable_backend",'));
  assert.ok(app.includes('confirmDialog?.type === "disable_backend"'));
  assert.ok(app.includes("applyEcosystemToggle(part, clearUnfitPreset);"));
  assert.match(
    app,
    /\{backendEnabled && activeBackend && \(\s*<PackagePicker/
  );
}

// Contract 5.18.1: Single packages in "Nachrüsten" (AddToProjectModal)
{
  const baseInput = {
    options: [],
    ecosystems: [],
    addons: [],
    frontendAddons: [],
    frontendFramework: null,
    desktopIdentifier: "",
    existingFrontendFramework: null,
  };

  // Selecting only packages produces a non-empty changes payload and allows confirmation
  const pkgOnlyPayload = buildRetrofitChangesPayload({
    ...baseInput,
    catalogPackages: ["httpx"],
    extraPackages: ["rich>=13"],
    frontendCatalogPackages: ["web:zod"],
    frontendExtraPackages: ["dayjs"],
  });
  assert.deepEqual(pkgOnlyPayload, {
    catalog_packages: ["httpx"],
    extra_packages: ["rich>=13"],
    frontend_catalog_packages: ["web:zod"],
    frontend_extra_packages: ["dayjs"],
  });
  assert.equal(hasSelectedRetrofitChanges(pkgOnlyPayload), true);
  assert.equal(hasSelectedRetrofitChanges({}), false);
  assert.equal(hasSelectedRetrofitChanges({ extra_packages: ["dayjs"] }), true);
  assert.equal(
    hasSelectedRetrofitChanges({ frontend_catalog_packages: ["web:zod"] }),
    true
  );

  // Blocked reasons & by_hand reason for packages
  assert.equal(
    getRetrofitReasonKey("package_not_found"),
    "retrofit.reason.package_not_found"
  );
  assert.equal(
    getRetrofitByHandReasonKey("packages"),
    "retrofit.byHandReason.packages"
  );

  // extractBlockedPackageInfo parses packages & suggestions safely
  const blockedInfo = extractBlockedPackageInfo({
    packages: ["requets", "nonexistent"],
    suggestions: { requets: ["requests"], nonexistent: [] },
  });
  assert.deepEqual(blockedInfo.packages, ["requets", "nonexistent"]);
  assert.deepEqual(blockedInfo.suggestions, { requets: ["requests"] });
  assert.deepEqual(extractBlockedPackageInfo(undefined), {
    packages: [],
    suggestions: {},
  });

  // invalid_request with a package field produces a readable localized message
  const invalidDe = formatRetrofitPackageInvalidRequest(
    "invalid_request",
    { field: "extra_packages" },
    "bad spec",
    "de"
  );
  assert.ok(invalidDe && invalidDe.includes("Eigene Backend-Pakete") && invalidDe.includes("bad spec"));
  const invalidEn = formatRetrofitPackageInvalidRequest(
    "invalid_request",
    { field: "frontend_catalog_packages" },
    "",
    "en"
  );
  assert.ok(invalidEn && invalidEn.includes("Frontend catalog packages"));
  assert.equal(
    formatRetrofitPackageInvalidRequest(
      "invalid_request",
      { field: "desktop_identifier" },
      "bad id",
      "en"
    ),
    null
  );

  // AddToProjectModal reuses PackagePicker, handles present_packages, gradle & npm packages, new frontend hint
  const refitSrc = readFileSync(resolve(appRoot, "src/components/RefitModals.tsx"), "utf8");
  assert.ok(
    refitSrc.includes("<PackagePicker") &&
      refitSrc.includes("preview.present_packages?.backend") &&
      refitSrc.includes("preview.present_packages?.frontend") &&
      refitSrc.includes('inst.tool === "gradle"') &&
      refitSrc.includes("retrofit.installNpmPackages") &&
      refitSrc.includes("retrofit.newFrontendPackagesHint") &&
      refitSrc.includes('preview.blocked === "package_not_found"') &&
      refitSrc.includes('preview.blocked === "already_enabled"'),
    "AddToProjectModal must reuse PackagePicker and wire present_packages, gradle/npm installs, new-frontend hint, and package blocked details"
  );
}

// Contract 1.10.1: SQLite database option (independent of Postgres)
{
  const baseDraft = {
    project_name: "my-tool",
    ecosystems: ["python"],
    template_options: {
      python_version: "3.12",
      addons: [],
      ci: true,
      dockerfile: false,
      agents_md: true,
      precommit: false,
      dependabot: false,
      postgres: false,
      sqlite: false,
      frontend_framework: null,
      frontend_addons: [],
      desktop_identifier: null,
    },
    catalog_packages: [],
    extra_packages: [],
    suggested_extra_packages: [],
    frontend_catalog_packages: [],
    frontend_extra_packages: [],
    folders: [],
    github: {
      create: false,
      repo_name: "my-tool",
      visibility: "private",
      license: null,
      description: "",
      push: false,
    },
    docker_build: false,
    docker_push: [],
    docker_hub_user: null,
    apps_to_open: [],
  };

  // 1. Independent of postgres: none, sqlite-only, postgres-only, both
  const sqliteOnly = sanitizeDraftForEngine({
    ...baseDraft,
    template_options: { ...baseDraft.template_options, sqlite: true },
  });
  assert.equal(sqliteOnly.template_options.sqlite, true);
  assert.equal(sqliteOnly.template_options.postgres, false);

  const bothDb = sanitizeDraftForEngine({
    ...baseDraft,
    ecosystems: ["rust"],
    template_options: {
      ...baseDraft.template_options,
      postgres: true,
      sqlite: true,
    },
  });
  assert.equal(bothDb.template_options.postgres, true);
  assert.equal(bothDb.template_options.sqlite, true);

  // Without backend, sqlite is stripped
  const frontendOnlySqlite = sanitizeDraftForEngine({
    ...baseDraft,
    ecosystems: ["frontend"],
    template_options: {
      ...baseDraft.template_options,
      sqlite: true,
      frontend_framework: "react",
    },
  });
  assert.equal(frontendOnlySqlite.template_options.sqlite, false);

  // Removing backend clears sqlite; switching backend keeps sqlite
  const removedBackend = toggleEcosystemInDraft(sqliteOnly, "python");
  assert.equal(removedBackend.template_options.sqlite, false);
  const switchedBackend = toggleEcosystemInDraft(sqliteOnly, "go");
  assert.equal(switchedBackend.template_options.sqlite, true);

  // 2. Equipment import & unsaved-changes detection
  const fromEquip = applyProjectEquipmentToDraft(
    {
      ecosystems: ["java"],
      template_options: {
        ...baseDraft.template_options,
        postgres: true,
        sqlite: true,
      },
      catalog_packages: [],
      extra_packages: [],
      folders: [],
    },
    baseDraft,
    mocks.app.get_options
  );
  assert.equal(fromEquip.template_options.sqlite, true);
  assert.equal(fromEquip.template_options.postgres, true);

  assert.equal(
    hasUnsavedFormChanges(
      {
        ...baseDraft,
        ecosystems: [],
        template_options: { ...baseDraft.template_options, sqlite: true },
      },
      { ...baseDraft, ecosystems: [] },
      null,
      false
    ),
    true,
    "hasUnsavedFormChanges must detect template_options.sqlite change"
  );

  // 3. Project card chips (sqlite alone and combined with postgres)
  const extraChipLabels = {
    ci: "CI",
    dockerfile: "Dockerfile",
    agents_md: "AGENTS.md",
    dependabot: "Dependabot",
    precommit: "Pre-commit",
    postgres: "Postgres",
    sqlite: "SQLite",
  };
  const bothChips = buildProjectCardChips(
    {
      manifest_state: "ok",
      ecosystems: ["python"],
      frontend_framework: null,
      addons: [],
      frontend_addons: [],
      extras: ["postgres", "sqlite"],
    },
    {
      python: "Python",
      backends: { python: "Python" },
      frontend: "Frontend",
      frameworks: {},
      addons: {},
      frontendAddons: {},
      extras: extraChipLabels,
    }
  );
  assert.deepEqual(bothChips, ["Python", "Postgres", "SQLite"]);

  // 4. Retrofit payload accepts sqlite independently
  const sqliteRefit = buildRetrofitChangesPayload({
    options: ["sqlite"],
    ecosystems: [],
    addons: [],
    frontendAddons: [],
    frontendFramework: null,
    desktopIdentifier: "",
    existingFrontendFramework: null,
  });
  assert.deepEqual(sqliteRefit, { options: ["sqlite"] });
  assert.equal(hasSelectedRetrofitChanges(sqliteRefit), true);

  // 5. UI strings (DE/EN) and wiring checks (merged Database card, no Postgres-only hints for SQLite)
  assert.equal(getUiText("sec1.partDatabase", "de"), "Datenbank");
  assert.equal(getUiText("sec1.partDatabase", "en"), "Database");
  assert.equal(
    getUiText("sec1.partDatabasePostgresDesc", "de"),
    "Server, läuft lokal mit Docker."
  );
  assert.equal(
    getUiText("sec1.partDatabaseSqliteDesc", "de"),
    "Eine lokale Datei, ohne Server."
  );
  assert.equal(
    getUiText("sec1.partDatabasePostgresDesc", "en"),
    "A server, runs locally with Docker."
  );
  assert.equal(
    getUiText("sec1.partDatabaseSqliteDesc", "en"),
    "A local file, no server."
  );
  assert.equal(getUiText("sec1.partSqlite", "de"), "SQLite-Datenbank");
  assert.equal(getUiText("sec1.partSqlite", "en"), "SQLite database");
  assert.ok(
    uiStrings.de["sec1.partDatabaseNeedsBackend"] &&
      uiStrings.en["sec1.partDatabaseNeedsBackend"] &&
      uiStrings.de["refit.opt.sqlite.label"] &&
      uiStrings.en["refit.opt.sqlite.label"] &&
      uiStrings.de["refit.opt.sqlite.desc"] &&
      uiStrings.en["refit.opt.sqlite.desc"] &&
      uiStrings.de["projects.extraChip.sqlite"] &&
      uiStrings.en["projects.extraChip.sqlite"]
  );
  const appSrcSqlite = readFileSync(resolve(appRoot, "src/App.tsx"), "utf8");
  const modalsSrcSqlite = readFileSync(resolve(appRoot, "src/components/Modals.tsx"), "utf8");
  assert.ok(
    appSrcSqlite.includes('getUiText("sec1.partDatabase", lang)') &&
      appSrcSqlite.includes("const databaseEnabled = postgresEnabled || sqliteEnabled;") &&
      appSrcSqlite.includes('"sec1.partDatabasePostgresDesc"') &&
      appSrcSqlite.includes('"sec1.partDatabaseSqliteDesc"') &&
      modalsSrcSqlite.includes('getUiText("sec1.partSqlite", lang)') &&
      !appSrcSqlite.includes("draft.template_options.sqlite) && (\n                    <p className=\"field-hint\">\n                      {getUiText(\"sec4.dockerPostgresNote\""),
    "App.tsx must render one merged Database card with independent Postgres/SQLite checkboxes, and SaveRecipeModal must list SQLite"
  );
}

// SettingsModal in-app update ready/applying flow
{
  assert.equal(isAppUpdateReadyOrApplying({ status: "idle" }), false);
  assert.equal(
    isAppUpdateReadyOrApplying({ status: "downloading", progress: null }),
    false
  );
  assert.equal(
    isAppUpdateReadyOrApplying({ status: "ready", version: "0.23.0" }),
    true
  );
  assert.equal(
    isAppUpdateReadyOrApplying({ status: "applying", version: "0.23.0" }),
    true
  );

  assert.equal(
    getSettingsUpdateBannerTextKey({ status: "idle" }),
    "update.noticeText"
  );
  assert.equal(
    getSettingsUpdateBannerTextKey({ status: "ready", version: "0.23.0" }),
    "update.readyBannerText"
  );
  assert.equal(
    getSettingsUpdateBannerTextKey({ status: "applying", version: "0.23.0" }),
    "update.readyBannerText"
  );

  // Footer Save becomes secondary only when the update banner + self-update are ready/applying
  assert.equal(
    getSettingsSaveButtonVariant(true, true, { status: "idle" }),
    "primary"
  );
  assert.equal(
    getSettingsSaveButtonVariant(true, true, {
      status: "downloading",
      progress: null,
    }),
    "primary"
  );
  assert.equal(
    getSettingsSaveButtonVariant(true, true, {
      status: "ready",
      version: "0.23.0",
    }),
    "secondary"
  );
  assert.equal(
    getSettingsSaveButtonVariant(true, true, {
      status: "applying",
      version: "0.23.0",
    }),
    "secondary"
  );
  assert.equal(
    getSettingsSaveButtonVariant(false, true, {
      status: "ready",
      version: "0.23.0",
    }),
    "primary"
  );
  assert.equal(
    getSettingsSaveButtonVariant(true, false, {
      status: "ready",
      version: "0.23.0",
    }),
    "primary"
  );

  assert.equal(
    getUiText("update.readyBannerText", "de", { latest: "0.23.0" }),
    "Update 0.23.0 ist geladen. Noch ein Schritt: Rib neu starten."
  );
  assert.equal(
    getUiText("update.readyBannerText", "en", { latest: "0.23.0" }),
    "Update 0.23.0 is downloaded. One step left: restart Rib."
  );

  const modalsSrcUpd = readFileSync(
    resolve(appRoot, "src/components/Modals.tsx"),
    "utf8"
  );
  assert.ok(
    modalsSrcUpd.includes("getSettingsUpdateBannerTextKey(appUpdateState)") &&
      modalsSrcUpd.includes("getSettingsSaveButtonVariant(") &&
      modalsSrcUpd.includes("ref={restartBtnRef}") &&
      modalsSrcUpd.includes("restartBtnRef.current?.focus()") &&
      modalsSrcUpd.includes("updateBannerRef.current?.scrollIntoView") &&
      modalsSrcUpd.includes('saveButtonVariant === "secondary"') &&
      modalsSrcUpd.includes('getUiText("update.restartInputsLostNote", lang)') &&
      modalsSrcUpd.includes('getUiText("update.restartWindowsNote", lang)') &&
      modalsSrcUpd.includes('getUiText("update.lockedWhileRunning", lang)'),
    "SettingsModal must demote Save to secondary, scroll banner into view, focus restart button, and preserve lock and notes"
  );
}

// Contract 3.5 / 5.1 (0.25.0): Unified inbox proposals & README toggle label
{
  assert.equal(
    getUiText("sec1.readmeToggle", "de"),
    "Eigenen README-Text schreiben"
  );
  assert.equal(
    getUiText("sec1.readmeToggle", "en"),
    "Write your own README intro"
  );

  // Mock data has proposals (open commit + failed push), no retrofits
  assert.ok(
    Array.isArray(mocks.app.list_inbox.proposals) &&
      mocks.app.list_inbox.proposals.length >= 2 &&
      mocks.app.list_inbox.retrofits === undefined,
    "mock_responses.json list_inbox must use proposals instead of retrofits"
  );
  const mockCommit = mocks.app.list_inbox.proposals.find(
    (p) => p.kind === "commit" && p.status === "open"
  );
  const mockFailedPush = mocks.app.list_inbox.proposals.find(
    (p) => p.kind === "push" && p.status === "failed"
  );
  assert.ok(mockCommit, "mock proposals must include an open commit");
  assert.ok(mockFailedPush, "mock proposals must include a failed push");

  // Preview rendering matches card.html wording
  const commitViewDe = buildProposalPreview(mockCommit, "de");
  assert.equal(commitViewDe.subtitle, "main");
  assert.ok(
    commitViewDe.lines.some(
      (l) => l.label === "Nachricht:" && l.value === "Add CLI help text and tests"
    )
  );
  assert.ok(
    commitViewDe.lines.some(
      (l) => l.label === "geändert" && l.value === "src/mein_tool/cli.py"
    )
  );
  assert.equal(
    commitViewDe.note,
    "Committet nur diese Dateien. Gepusht wird nichts."
  );

  const pushViewEn = buildProposalPreview(mockFailedPush, "en");
  assert.equal(pushViewEn.subtitle, "main · 2 commits");
  assert.ok(pushViewEn.note.includes("This is the default branch."));

  // Failed formatting & action errors
  const pushFailDe = formatProposalFailure(mockFailedPush, "de");
  assert.ok(
    pushFailDe.includes("Nicht ausgeführt.") &&
      pushFailDe.includes("Der Server hat den Push abgelehnt.")
  );
  assert.ok(
    formatProposalActionError("proposal_gone", "de").includes("gilt nicht mehr")
  );
  assert.ok(
    formatProposalActionError("proposal_used", "en").includes("already been used")
  );

  // Public GitHub repo requires checkbox
  const pubGithub = {
    proposal_id: "p-gh-1",
    kind: "github",
    path: "/tmp/demo",
    project_name: "Demo",
    changes: { repo_name: "demo", visibility: "public", description: "Hi" },
    preview: { has_commits: true, has_license: false },
    status: "open",
    result: null,
    created_at: "2027-01-01T21:00:00Z",
  };
  assert.equal(proposalNeedsPublicConfirm(pubGithub), true);
  assert.equal(
    proposalNeedsPublicConfirm({
      ...pubGithub,
      changes: { ...pubGithub.changes, visibility: "private" },
    }),
    false
  );
  const ghViewDe = buildProposalPreview(pubGithub, "de");
  assert.ok(ghViewDe.note.includes("Ohne Lizenz darf niemand den Code verwenden."));

  // Success formatting & local time formatting
  const doneCommit = formatProposalSuccess(
    {
      ...mockCommit,
      status: "done",
      result: { branch: "main", commit: "abc1234", files: 2 },
    },
    "de"
  );
  assert.equal(doneCommit.tone, "ok");
  assert.equal(doneCommit.text, "Committet auf Zweig main: abc1234, 2 Dateien.");
  assert.ok(formatProposalTime("2027-01-01T21:10:00Z", "de").length > 0);

  // Merge deduplicates tracked proposals ahead of live proposals
  const merged = mergeInboxProposals(
    [mockCommit, mockFailedPush],
    [{ ...mockCommit, status: "running" }]
  );
  assert.equal(merged.length, 2);
  assert.equal(merged[0].status, "running");

  // Wiring checks in App.tsx & InboxPopover.tsx
  const appSrcInbox = readFileSync(resolve(appRoot, "src/App.tsx"), "utf8");
  const popoverSrc = readFileSync(
    resolve(appRoot, "src/components/InboxPopover.tsx"),
    "utf8"
  );
  assert.ok(
    appSrcInbox.includes('"confirm_proposal"') &&
      appSrcInbox.includes('"get_proposal"') &&
      appSrcInbox.includes('"discard_proposal"') &&
      !appSrcInbox.includes("discard_retrofit_proposal") &&
      appSrcInbox.includes("res.proposals") &&
      appSrcInbox.includes("confirm_public") &&
      popoverSrc.includes("proposalNeedsPublicConfirm") &&
      popoverSrc.includes("header.inboxOpenFromChat"),
    "App.tsx and InboxPopover.tsx must wire confirm_proposal, get_proposal polling, discard_proposal, and public checkbox"
  );
}

// The app inbox repeats the words of the chat card (src/rib/card/card.html).
{
  const card = readFileSync(resolve(__dirname, "../../src/rib/card/card.html"), "utf8");
  const app = readFileSync(resolve(__dirname, "../src/engine/inboxProposals.ts"), "utf8");
  const cardText = card.slice(card.indexOf("const T = DE ? "), card.indexOf("const many = "));
  const appText = app
    .slice(app.indexOf("export const CARD_TEXT = "), app.indexOf("} as const;") + 1)
    .replace("export const CARD_TEXT = ", "return ")
    .replaceAll(" as Record<string, string>", "");
  const words = new Function(appText)();
  // Where the app has no card to name, it may say "proposal" instead.
  const own = new Set(["running", "gone", "errors.proposal_used", "errors.proposal_gone", "errors.confirm_public_needed"]);
  for (const [lang, german] of [["de", true], ["en", false]]) {
    const shown = new Function("DE", `${cardText}; return T;`)(german);
    for (const [key, value] of Object.entries(words[lang])) {
      const pairs = typeof value === "string"
        ? [[key, value, shown[key]]]
        : Object.entries(value).map(([k, v]) => [`${key}.${k}`, v, shown[key]?.[k]]);
      for (const [name, mine, theirs] of pairs) {
        if (!own.has(name) && mine !== theirs) {
          throw new Error(`Inbox and card differ (${lang}, ${name}): "${mine}" / "${theirs}"`);
        }
      }
    }
  }
}

console.log(
  `[test-contract-ui] OK: ${enKeys.length} en/de keys, ecosystems/frontend/desktop rules, preset filtering, 13 steps, add-ons package ownership (shared/chat/recipes), extra_packages_max=20, outside-fix auto-recheck (docker, frontend & desktop), console activity strings, recipe & client error codes, list/connect/disconnect clients, step_failed output (list & string), revision_conflict, python_versions, my-projects (5.6), refit stage 1 (5.7/5.8), refit stage 2a/remove_project (5.9/5.10), publish commit/push/github (5.11/5.12/5.13), manifest_state none, desktop/Tauri (1.8), help modal/card description, the Docker Hub upload (5.15), deleting a project (5.16), and single Setups header button verified.`
);
