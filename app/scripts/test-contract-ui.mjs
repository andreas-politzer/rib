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
  "check_draft_addons",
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
      a.auto_packages.includes("httpx")
  ),
  "get_options.addons must include api with auto_packages ['fastapi', 'uvicorn', 'httpx']"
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

// 11b. Chat draft with addons: ["api"] and httpx in catalog_packages -> unchecking api removes fastapi, uvicorn, httpx
{
  const realAddons = mocks.app.get_options.addons;
  const chatCatalogPkgs = ["fastapi", "uvicorn", "httpx", "pydantic"];
  const userPicked = deriveUserPickedPackages(chatCatalogPkgs, ["api"], realAddons);
  assert.deepEqual(userPicked, ["pydantic"]);
  const afterUncheckApi = mergeCatalogPackages([], userPicked, realAddons);
  assert.deepEqual(afterUncheckApi, ["pydantic"]);
}

// 11c. Recipe load sets add-ons and user packages correctly
{
  const realAddons = mocks.app.get_options.addons;
  const presets = mocks.app.get_options.presets;

  const webApi = presets.find((p) => p.id === "web-api");
  assert.ok(webApi, "Preset web-api must exist");
  assert.deepEqual(webApi.settings.template_options.addons, ["api"]);
  const webApiUser = deriveUserPickedPackages(webApi.settings.catalog_packages, webApi.settings.template_options.addons, realAddons);
  assert.deepEqual(webApiUser, ["pydantic"]);
  assert.deepEqual(
    mergeCatalogPackages(webApi.settings.template_options.addons, webApiUser, realAddons),
    ["fastapi", "uvicorn", "httpx", "pydantic"]
  );

  const dataAnalysis = presets.find((p) => p.id === "data-analysis");
  assert.ok(dataAnalysis, "Preset data-analysis must exist");
  assert.deepEqual(dataAnalysis.settings.template_options.addons, []);
  const dataUser = deriveUserPickedPackages(dataAnalysis.settings.catalog_packages, [], realAddons);
  assert.ok(dataUser.includes("pandas") && dataUser.includes("numpy") && dataUser.includes("ipykernel"));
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
  const baseHeadingIdx = appSrc.indexOf("addons-base-heading");
  const chipRowIdx = appSrc.indexOf("addons-chip-row");
  const projectNameIdx = appSrc.indexOf('getUiText("sec1.projectName"');
  assert.ok(baseHeadingIdx > 0, "App.tsx must render addons-base-heading");
  assert.ok(chipRowIdx > baseHeadingIdx, "addons-base-heading must appear above addons-chip-row");
  assert.ok(
    chipRowIdx < projectNameIdx,
    "addons-chip-row must appear before the project name field on tab 1"
  );
  assert.ok(
    !appSrc.includes("addon-chip is-base") && !appSrc.includes("checked disabled"),
    "There must be no disabled base chip in the add-ons row"
  );
  assert.ok(
    appSrc.includes("resolveLocalized(addon.adds, lang)"),
    "App.tsx must render localized addon.adds text for ticked add-ons"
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

console.log(
  `[test-contract-ui] OK: ${enKeys.length} en/de keys, add-ons package ownership (shared/chat/recipes), extra_packages_max=20, docker_not_running auto-recheck, console activity strings, recipe & client error codes, list/connect/disconnect clients, step_failed output (list & string), revision_conflict, and python_versions verified.`
);
