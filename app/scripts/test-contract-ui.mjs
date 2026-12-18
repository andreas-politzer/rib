import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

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
assert.ok(Array.isArray(mocks.app.get_options.kinds));
assert.ok(
  mocks.app.get_options.kinds.some(
    (k) => k.id === "mcp_server" && Array.isArray(k.auto_packages) && k.auto_packages.includes("mcp")
  ),
  "get_options.kinds must include mcp_server with auto_packages ['mcp']"
);
assert.equal(mocks.app.get_options.defaults.kind, "app");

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

// 9. Auto-recheck when blocked by docker_image.not_running (mock sequence: not_running -> ok, no overlap, no flicker)
function isBlockedByDockerNotRunning(review) {
  if (!review || review.can_generate) return false;
  return review.items.some(
    (item) =>
      item.id === "docker_image" &&
      item.status === "error" &&
      item.key === "docker_image.not_running"
  );
}

assert.equal(isBlockedByDockerNotRunning(mocks.app.check_draft_docker_not_running), true);
assert.equal(isBlockedByDockerNotRunning(mocks.app.check_draft_ok), false);
assert.equal(isBlockedByDockerNotRunning(mocks.app.check_draft_warning), false);
assert.equal(isBlockedByDockerNotRunning(mocks.app.check_draft_docker_hub), false);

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
    if (!isBlockedByDockerNotRunning(currentReport) || inFlight) return false;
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
  assert.equal(isBlockedByDockerNotRunning(currentReport), false);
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
  "sec1.projectKind",
  "sec3.neededByKind",
  "sec1.parentDirHint",
  "sec1.newFolderBadge",
  "sec1.outsideRootQuestion",
  "sec1.useAsProjectRoot",
  "header.scenario.target_parent_is_file",
  "header.scenario.target_name_too_long",
]) {
  const occurrences = uiStringsSrc.split(`"${key}"`).length - 1;
  assert.equal(
    occurrences,
    2,
    `Expected EN and DE entries for uiStrings key ${key}, found ${occurrences}`
  );
}

console.log(
  `[test-contract-ui] OK: ${enKeys.length} en/de keys, extra_packages_max=20, docker_not_running auto-recheck, console activity strings, recipe & client error codes, list/connect/disconnect clients, step_failed output (list & string), revision_conflict, and python_versions verified.`
);
