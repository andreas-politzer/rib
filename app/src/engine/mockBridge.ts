import mockResponses from "../data/mock_responses.json";
import { collectAutoPackages } from "./addonPackages";
import {
  getDefaultFrontendFramework,
  hasDesktopEcosystem,
  hasFrontendEcosystem,
  hasNodeEcosystem,
  hasPythonEcosystem,
  normalizeEcosystems,
} from "./ecosystems";
import { REOPENABLE_STEPS } from "./reopenSteps";
import { getFreshDraftAppsToOpen } from "./projectsLogic";
import type {
  AddToProjectResponse,
  ProjectRetrofitPreviewResponse,
  RetrofitChanges,
  RetrofitChoiceFiles,
  RetrofitChoiceKind,
  RetrofitProjectResponse,
  AppChoice,
  AppSettings,
  ChatClientInfo,
  CheckTargetResponse,
  ClientActionResponse,
  CommitProjectResponse,
  CreateGithubRepoPayload,
  CreateGithubRepoResponse,
  DerivedNames,
  DockerPushTarget,
  Draft,
  InboxDraftSummary,
  InboxProposal,
  ListClientsResponse,
  LoadedDraft,
  MockRunMode,
  MockScenario,
  OpenProjectResponse,
  OptionsResponse,
  Preset,
  ProjectAdditionPreviewResponse,
  ProjectAsDraftResponse,
  ProjectCommitPreviewResponse,
  CheckUpdateResponse,
  DeleteProjectResponse,
  DismissUpdateResponse,
  ProjectDeletePreviewResponse,
  ProjectDockerPreviewResponse,
  ProjectEntry,
  ProjectGithubPreviewResponse,
  ProjectGitStatus,
  ProjectPushPreviewResponse,
  ProjectTemplateDiffResponse,
  ProjectUpdateCheckResponse,
  ProjectUpdatePreviewResponse,
  PushDockerProjectResponse,
  PushProjectResponse,
  CheckProjectResponse,
  CreatePullRequestPayload,
  CreatePullRequestResponse,
  ProjectPrPreviewResponse,
  SaveProjectAsRecipeResponse,
  RefitOption,
  RemoveProjectResponse,
  ResumeDockerOverrides,
  ReviewResponse,
  RunEvent,
  RunResult,
  UnlinkDockerHubResponse,
  UnlinkRemoteResponse,
  MergeIntoDefaultResponse,
  ListBranchesResponse,
  SwitchBranchResponse,
  CleanupBranchResponse,
  ProjectMergePreviewResponse,
  UpdateFromTemplateResponse,
} from "../types/contract";

const appMocks = mockResponses.app;

export function deriveNamesFromRule(projectName: string): DerivedNames {
  const normalized = projectName
    .toLowerCase()
    .replaceAll("ä", "ae")
    .replaceAll("ö", "oe")
    .replaceAll("ü", "ue")
    .replaceAll("ß", "ss")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

  const slug = normalized || "my-project";
  return {
    project_name: projectName,
    folder_name: slug,
    package_name: slug.replaceAll("-", "_"),
    repo_name: slug,
  };
}

export function getMockOptions(): OptionsResponse {
  return appMocks.get_options as unknown as OptionsResponse;
}

export function suggestMockPackages(
  prefix: string,
  ecosystem = "python",
): string[] {
  if (prefix.trim().length < 3) return [];
  const raw = (
    appMocks as unknown as {
      suggest_packages?: {
        suggestions?: string[];
        by_ecosystem?: Record<string, string[]>;
      };
    }
  ).suggest_packages;
  const list =
    ecosystem === "python" ? raw?.suggestions : raw?.by_ecosystem?.[ecosystem];
  return Array.isArray(list) ? list.slice(0, 8) : [];
}

export function getMockSettings(): AppSettings {
  return appMocks.get_settings as unknown as AppSettings;
}

export function getMockInbox(): InboxDraftSummary[] {
  return (appMocks.list_inbox.drafts as unknown as InboxDraftSummary[]).map(
    (d) => ({ ...d, changed_fields: [...d.changed_fields] })
  );
}

export function getMockProposals(): InboxProposal[] {
  const raw = (appMocks.list_inbox as unknown as { proposals?: InboxProposal[] })
    .proposals;
  if (!Array.isArray(raw)) return [];
  return raw.map((item) => structuredClone(item));
}

export function buildMockConfirmedProposal(
  proposal: InboxProposal,
  confirmPublic?: boolean
): InboxProposal {
  if (
    proposal.kind === "github" &&
    proposal.changes?.visibility === "public" &&
    !confirmPublic
  ) {
    throw Object.assign(new Error("confirm_public_needed"), {
      code: "confirm_public_needed",
    });
  }
  const nowDone: Record<string, unknown> =
    proposal.kind === "commit"
      ? {
          branch:
            typeof proposal.preview?.branch === "string"
              ? proposal.preview.branch
              : "main",
          commit: "a1b2c3d",
          files: Array.isArray(proposal.preview?.files)
            ? proposal.preview.files.length
            : 1,
        }
      : proposal.kind === "push"
        ? {
            branch:
              typeof proposal.preview?.branch === "string"
                ? proposal.preview.branch
                : "main",
            pushed:
              typeof proposal.preview?.ahead === "number"
                ? proposal.preview.ahead
                : 1,
          }
        : proposal.kind === "merge"
          ? {
              branch:
                typeof proposal.preview?.branch === "string"
                  ? proposal.preview.branch
                  : "rib-refit",
              target:
                typeof proposal.preview?.target === "string"
                  ? proposal.preview.target
                  : "main",
              merged:
                typeof proposal.preview?.count === "number"
                  ? proposal.preview.count
                  : 1,
              removed_branches: [],
              has_remote: Boolean(proposal.preview?.has_remote),
            }
          : proposal.kind === "pull_request"
            ? { url: "https://github.com/example/repo/pull/1" }
            : proposal.kind === "github"
              ? { repo_url: "https://github.com/example/repo" }
              : proposal.kind === "docker"
                ? {
                    images: Array.isArray(proposal.preview?.images)
                      ? proposal.preview.images
                      : [],
                    unchanged: false,
                  }
                : { branch: "rib-refit", checks: [], by_hand: 0 };

  return {
    ...structuredClone(proposal),
    status: "done",
    result: nowDone,
  };
}

export function normalizeDockerPush(raw: unknown): DockerPushTarget[] {
  if (raw === true) return ["ghcr"];
  if (!Array.isArray(raw)) return [];
  const valid = new Set<DockerPushTarget>();
  for (const item of raw) {
    if (item === "ghcr" || item === "dockerhub") {
      valid.add(item);
    }
  }
  const ordered: DockerPushTarget[] = [];
  if (valid.has("ghcr")) ordered.push("ghcr");
  if (valid.has("dockerhub")) ordered.push("dockerhub");
  return ordered;
}

export function normalizeDraftDockerFields(rawDraft: Draft): Draft {
  const rawRecord = { ...rawDraft } as Record<string, unknown>;
  const ecosystems = normalizeEcosystems(
    rawRecord.ecosystems,
    rawRecord.ecosystem
  );
  delete rawRecord.ecosystem;

  const push = normalizeDockerPush(rawRecord.docker_push);
  const buildRaw = Boolean(rawRecord.docker_build);
  const hubRaw = rawRecord.docker_hub_user;
  const feOn = ecosystems.includes("frontend");
  const rawFw = rawDraft.template_options?.frontend_framework;
  const rawFeAddons = rawDraft.template_options?.frontend_addons;
  return {
    ...(rawRecord as unknown as Draft),
    ecosystems,
    template_options: {
      ...rawDraft.template_options,
      frontend_framework: feOn
        ? typeof rawFw === "string" && rawFw.trim().length > 0
          ? rawFw
          : "react"
        : null,
      frontend_addons:
        feOn && Array.isArray(rawFeAddons)
          ? Array.from(new Set(rawFeAddons))
          : [],
    },
    docker_push: push,
    docker_build: push.length > 0 ? true : buildRaw,
    docker_hub_user: typeof hubRaw === "string" ? hubRaw : "",
  };
}

export function getMockDraft(draftId: string): LoadedDraft {
  const base = appMocks.get_draft as unknown as LoadedDraft;
  if (draftId === "mock-Q8m2LwAa_b7") {
    return {
      draft_id: "mock-Q8m2LwAa_b7",
      revision: 1,
      status: "open",
      source: "chat",
      changed_fields: [],
      draft: {
        ecosystems: ["python"],
        based_on_preset: "data-analysis",
        project_name: "Daten Labor",
        readme_intro: "Small FastAPI service for inspecting local datasets.",
        template_options: {
          python_version: "3.12",
          addons: ["api"],
          ci: true,
          dockerfile: true,
          agents_md: true,
          precommit: false,
          frontend_framework: null,
        },
        catalog_packages: ["fastapi", "uvicorn", "pydantic", "httpx"],
        extra_packages: [],
        suggested_extra_packages: [],
        folders: ["docs"],
        github: {
          create: true,
          repo_name: "daten-labor",
          visibility: "private",
          license: null,
          description: "Small FastAPI service for inspecting local datasets.",
          push: true,
        },
        docker_build: false,
        docker_push: [],
        docker_hub_user: "",
        apps_to_open: ["warp", "editor", "finder"],
      },
    };
  }
  const cloned = structuredClone(base);
  if (!Array.isArray(cloned.draft.extra_packages)) {
    cloned.draft.extra_packages = [];
  }
  if (!Array.isArray(cloned.draft.template_options.addons)) {
    cloned.draft.template_options.addons = [];
  }
  cloned.draft = normalizeDraftDockerFields(cloned.draft);
  return cloned;
}

export function checkMockTarget(
  targetDir: string,
  projectRoot: string
): CheckTargetResponse {
  const normRoot = projectRoot.trim().replace(/\/+$/, "");
  const normTarget = targetDir.trim().replace(/\/+$/, "");
  const lastSlash = normTarget.lastIndexOf("/");
  const parent = lastSlash > 0 ? normTarget.slice(0, lastSlash) : normRoot;

  if (
    parent.includes("..") ||
    (parent !== normRoot && !parent.startsWith(`${normRoot}/`))
  ) {
    return {
      target_dir: normTarget,
      status: "outside_root",
      reason: null,
      creates_parent: false,
    };
  }

  const segments = normTarget.split(/[\\/]+/).filter(Boolean);
  if (segments.some((seg) => seg === "datei.txt")) {
    return {
      target_dir: normTarget,
      status: "blocked",
      reason: "parent_is_file",
      creates_parent: false,
    };
  }
  if (segments.some((seg) => seg.length > 255)) {
    return {
      target_dir: normTarget,
      status: "blocked",
      reason: "name_too_long",
      creates_parent: false,
    };
  }

  return {
    target_dir: normTarget,
    status: "free",
    reason: null,
    creates_parent: parent !== normRoot,
  };
}

export function getMockCheckDraft(
  scenario: MockScenario,
  draft?: Draft
): ReviewResponse {
  if (scenario === "addons") {
    return structuredClone(
      appMocks.check_draft_addons as unknown as ReviewResponse
    );
  }
  if (scenario === "warning") {
    return structuredClone(
      appMocks.check_draft_warning as unknown as ReviewResponse
    );
  }
  if (scenario === "error") {
    return structuredClone(
      appMocks.check_draft_error as unknown as ReviewResponse
    );
  }
  if (scenario === "docker_hub") {
    return structuredClone(
      appMocks.check_draft_docker_hub as unknown as ReviewResponse
    );
  }
  if (scenario === "docker_not_running") {
    return structuredClone(
      appMocks.check_draft_docker_not_running as unknown as ReviewResponse
    );
  }
  if (scenario === "frontend") {
    return structuredClone(
      appMocks.check_draft_frontend as unknown as ReviewResponse
    );
  }
  if (scenario === "frontend_node_too_old") {
    return structuredClone(
      appMocks.check_draft_frontend_node_too_old as unknown as ReviewResponse
    );
  }
  if (scenario === "frontend_addons") {
    return structuredClone(
      appMocks.check_draft_frontend_addons as unknown as ReviewResponse
    );
  }
  if (scenario === "frontend_addons_node_too_old") {
    return structuredClone(
      appMocks.check_draft_frontend_addons_node_too_old as unknown as ReviewResponse
    );
  }
  if (
    scenario === "target_parent_is_file" ||
    scenario === "target_name_too_long"
  ) {
    const base = structuredClone(
      appMocks.check_draft_ok as unknown as ReviewResponse
    );
    const isFile = scenario === "target_parent_is_file";
    const samplePath = isFile
      ? "~/Developer/datei.txt/mein-tool"
      : `~/Developer/${"a".repeat(260)}/mein-tool`;
    const key = isFile ? "target.parent_is_file" : "target.name_too_long";
    base.can_generate = false;
    base.blocking_item = "target";
    base.items = base.items.map((item) =>
      item.id === "target"
        ? {
            ...item,
            status: "error",
            key,
            params: { path: samplePath },
            detail: samplePath,
          }
        : item
    );
    return base;
  }
  const okResp = structuredClone(
    appMocks.check_draft_ok as unknown as ReviewResponse
  );
  if (draft) {
    const pyOn = hasPythonEcosystem(draft);
    const feOn = hasFrontendEcosystem(draft);
    const desktopOn = hasDesktopEcosystem(draft);
    if (desktopOn && !pyOn && scenario === "ok") {
      return structuredClone(
        appMocks.check_draft_desktop as unknown as ReviewResponse
      );
    }
    const opts = getMockOptions();
    const activeFeAddons = Array.isArray(draft.template_options.frontend_addons)
      ? draft.template_options.frontend_addons
      : [];
    const buildFrontendAddonsItem = () => {
      if (activeFeAddons.length === 0) return null;
      const ordered = (opts.frontend_addons ?? []).filter((a) =>
        activeFeAddons.includes(a.id)
      );
      const ids = ordered.map((a) => a.id);
      if (ids.length === 0) return null;
      const labels = ordered
        .map((a) => resolveAddonEnLabel(a.label))
        .join(", ");
      return {
        id: "frontend_addons",
        label: "Frontend add-ons",
        status: "ok" as const,
        key: "frontend_addons.list",
        params: { addons: ids },
        detail: `Frontend add-ons: ${labels}`,
      };
    };

    const rustOn = draft.ecosystems.includes("rust");
    const goOn = draft.ecosystems.includes("go");
    const jvm = draft.ecosystems.includes("java")
      ? "java"
      : draft.ecosystems.includes("kotlin")
      ? "kotlin"
      : null;
    if (hasNodeEcosystem(draft) || rustOn || goOn || jvm) {
      const addons = draft.template_options.addons ?? [];
      const nodeItems: ReviewResponse["items"] = [
        jvm
          ? {
              id: "backend",
              label: "Java",
              status: "ok",
              key: "backend.java_ok",
              params: { java: "25.0.1" },
              detail: "Java 25.0.1 is installed.",
            }
          : goOn
          ? {
              id: "backend",
              label: "Go",
              status: "ok",
              key: "backend.go_ok",
              params: { go: "1.27.0" },
              detail: "Go 1.27.0 is installed.",
            }
          : rustOn
          ? {
              id: "backend",
              label: "Rust",
              status: "ok",
              key: "backend.rust_ok",
              params: { rust: "1.90.0" },
              detail: "Rust 1.90.0 is installed.",
            }
          : {
              id: "backend",
              label: "Node.js",
              status: "ok",
              key: "backend.ok",
              params: { node: "24.12.0", npm: "11.6.2" },
              detail: "Node 24.12.0 and npm 11.6.2 are installed.",
            },
      ];
      if (addons.length > 0) {
        const language = jvm ?? (goOn ? "go" : rustOn ? "rust" : "node");
        const key = draft.template_options.dockerfile
          ? `addons.list_docker_${language}`
          : `addons.list_${language}`;
        nodeItems.push({
          id: "addons",
          label: "Add-ons",
          status: "ok",
          key,
          params: { addons },
          detail: `On top of plain ${jvm === "java" ? "Java" : jvm === "kotlin" ? "Kotlin" : goOn ? "Go" : rustOn ? "Rust" : "Node/TypeScript"}: ${addons.join(", ")}`,
        });
      }
      if (feOn) {
        const feItem = (
          appMocks.check_draft_frontend as unknown as ReviewResponse
        ).items.find((i) => i.id === "frontend");
        if (feItem) nodeItems.push(structuredClone(feItem));
        const feAddonItem = buildFrontendAddonsItem();
        if (feAddonItem) nodeItems.push(feAddonItem);
      }
      if (desktopOn) {
        const desktopItem = (
          appMocks.check_draft_desktop as unknown as ReviewResponse
        ).items.find((i) => i.id === "desktop");
        if (desktopItem) nodeItems.push(structuredClone(desktopItem));
      }
      // The Node part has no Python package list.
      okResp.items = okResp.items.filter((i) => i.id !== "packages");
      const templateIdx = okResp.items.findIndex((i) => i.id === "template");
      okResp.items.splice(templateIdx + 1, 0, ...nodeItems);
      return okResp;
    }
    if (!pyOn && feOn) {
      const feOnlyResp = structuredClone(
        appMocks.check_draft_frontend as unknown as ReviewResponse
      );
      const feAddonItem = buildFrontendAddonsItem();
      if (feAddonItem) {
        const feIdx = feOnlyResp.items.findIndex((i) => i.id === "frontend");
        if (feIdx >= 0) {
          feOnlyResp.items.splice(feIdx + 1, 0, feAddonItem);
        } else {
          feOnlyResp.items.push(feAddonItem);
        }
      }
      return feOnlyResp;
    }
    const activeAddons = Array.isArray(draft.template_options.addons)
      ? draft.template_options.addons
      : [];
    const autoPkgs = collectAutoPackages(activeAddons, opts.addons ?? []);
    if (autoPkgs.length > 0) {
      const devCatalog = new Set(
        opts.catalog.filter((c) => c.kind === "dev").map((c) => c.id)
      );
      const autoRuntime = autoPkgs.filter((p) => !devCatalog.has(p));
      const autoDev = autoPkgs.filter((p) => devCatalog.has(p));
      okResp.items = okResp.items.map((item) => {
        if (item.id !== "packages") return item;
        const existingRuntime = Array.isArray(item.runtime) ? item.runtime : [];
        const existingDev = Array.isArray(item.dev) ? item.dev : [];
        const mergedRuntime = [
          ...autoRuntime,
          ...existingRuntime.filter((p) => !autoRuntime.includes(p)),
        ];
        const mergedDev = [
          ...autoDev,
          ...existingDev.filter((p) => !autoDev.includes(p)),
        ];
        return {
          ...item,
          runtime: mergedRuntime,
          dev: mergedDev,
          params: {
            ...(item.params ?? {}),
            count: mergedRuntime.length + mergedDev.length,
          },
        };
      });
    }
    if (activeAddons.length > 0) {
      const orderedAddons = (opts.addons ?? []).filter((a) =>
        activeAddons.includes(a.id)
      );
      const orderedIds = orderedAddons.map((a) => a.id);
      const labels = orderedAddons
        .map((a) => resolveAddonEnLabel(a.label))
        .join(", ");
      const hasApi = activeAddons.includes("api");
      const hasMcp = activeAddons.includes("mcp_server");
      const key =
        draft.template_options.dockerfile && hasApi
          ? hasMcp
            ? "addons.list_docker_api_mcp"
            : "addons.list_docker_api"
          : "addons.list";
      const addonItem = {
        id: "addons",
        label: "Add-ons",
        status: "ok" as const,
        key,
        params: { addons: orderedIds },
        detail: `On top of plain Python: ${labels}`,
      };
      const templateIdx = okResp.items.findIndex((i) => i.id === "template");
      if (templateIdx >= 0) {
        okResp.items.splice(templateIdx + 1, 0, addonItem);
      } else {
        okResp.items.unshift(addonItem);
      }
    }
    if (feOn) {
      const feReview = appMocks.check_draft_frontend as unknown as ReviewResponse;
      const feItem = feReview.items.find((i) => i.id === "frontend");
      if (feItem && !okResp.items.some((i) => i.id === "frontend")) {
        const pkgIdx = okResp.items.findIndex((i) => i.id === "packages");
        if (pkgIdx >= 0) {
          okResp.items.splice(pkgIdx + 1, 0, structuredClone(feItem));
        } else {
          okResp.items.push(structuredClone(feItem));
        }
      }
      const feAddonItem = buildFrontendAddonsItem();
      if (feAddonItem && !okResp.items.some((i) => i.id === "frontend_addons")) {
        const feIdx = okResp.items.findIndex((i) => i.id === "frontend");
        if (feIdx >= 0) {
          okResp.items.splice(feIdx + 1, 0, feAddonItem);
        } else {
          okResp.items.push(feAddonItem);
        }
      }
      if (desktopOn && !okResp.items.some((i) => i.id === "desktop")) {
        const desktopReview =
          appMocks.check_draft_desktop as unknown as ReviewResponse;
        const desktopItem = desktopReview.items.find((i) => i.id === "desktop");
        if (desktopItem) {
          const anchorIdx = okResp.items.findIndex(
            (i) => i.id === "frontend_addons"
          );
          const feIdx = okResp.items.findIndex((i) => i.id === "frontend");
          const insertAfter = anchorIdx >= 0 ? anchorIdx : feIdx;
          if (insertAfter >= 0) {
            okResp.items.splice(insertAfter + 1, 0, structuredClone(desktopItem));
          } else {
            okResp.items.push(structuredClone(desktopItem));
          }
        }
      }
    }
  }
  return okResp;
}

function resolveAddonEnLabel(label: string | { en: string; de: string }): string {
  return typeof label === "string" ? label : label.en;
}

export function getMockInitialRecipes(): Preset[] {
  const options = getMockOptions();
  const list = appMocks.list_recipes.recipes;
  return list.map((r) => {
    const match = options.presets.find((p) => p.id === r.id);
    return {
      id: r.id,
      name: r.name,
      description: r.description,
      revision: r.revision,
      built_in: r.built_in,
      settings: match
        ? structuredClone(match.settings)
        : {
            ecosystems: ["python"],
            template_options: {
              python_version: "3.12",
              ci: true,
              dockerfile: false,
              agents_md: true,
              precommit: false,
              addons: [],
              frontend_framework: null,
            },
            catalog_packages: ["pandas", "altair", "python-dotenv"],
            folders: ["data"],
          },
    };
  });
}

export type SaveRecipeResponse =
  | {
      ok: true;
      recipe_id: string;
      revision: string;
    }
  | {
      ok: false;
      error: {
        code: "recipe_exists" | "invalid_name" | "invalid_text";
        message: string;
      };
    };

export function saveMockRecipe(
  existingRecipes: Preset[],
  name: string,
  templateRevision: string
): SaveRecipeResponse {
  const id = deriveNamesFromRule(name).folder_name;
  const exists = existingRecipes.some((r) => r.id === id);
  if (exists) {
    return {
      ok: false,
      error: {
        code: "recipe_exists",
        message: "A recipe with this name already exists.",
      },
    };
  }
  return {
    ok: true,
    recipe_id: id,
    revision: templateRevision,
  };
}

export type UpdateDraftResponse =
  | {
      ok: true;
      draft_id: string;
      revision: number;
      status: "open";
    }
  | {
      ok: false;
      error: {
        code: string;
        message: string;
        details?: {
          current_revision?: number;
          status?: string;
        };
        current_draft?: Draft;
      };
    };

export function updateMockDraft(
  draftId: string,
  baseRevision: number,
  _draft: Draft,
  simulateConflict = false
): UpdateDraftResponse {
  if (simulateConflict) {
    return structuredClone(
      mockResponses.mcp.open_project_draft_revision_conflict as unknown as UpdateDraftResponse
    );
  }
  const okResp = structuredClone(
    appMocks.update_draft_ok as unknown as Extract<
      UpdateDraftResponse,
      { ok: true }
    >
  );
  return {
    ...okResp,
    draft_id: draftId,
    revision: Math.max(okResp.revision, baseRevision + 1),
  };
}

export function createEmptyDraft(
  options: OptionsResponse,
  _settings?: AppSettings
): Draft {
  const ecosystems = normalizeEcosystems(options.defaults.ecosystems);
  const pyOn = ecosystems.includes("python");
  const feOn = ecosystems.includes("frontend");
  return {
    ecosystems,
    based_on_preset: null,
    project_name: "",
    readme_intro: "",
    template_options: {
      python_version: pyOn ? options.defaults.python_version : null,
      addons: pyOn ? [...(options.defaults.addons ?? [])] : [],
      ci: false,
      dockerfile: false,
      agents_md: false,
      dependabot: false,
      precommit: false,
      frontend_framework: feOn ? getDefaultFrontendFramework(options) : null,
      frontend_addons: feOn ? [...(options.defaults.frontend_addons ?? [])] : [],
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
    apps_to_open: getFreshDraftAppsToOpen(),
  };
}

export async function runMockGenerate(
  mode: MockRunMode,
  onEvent: (event: RunEvent) => void,
  draft?: Draft
): Promise<RunResult> {
  const desktopOn = draft ? hasDesktopEcosystem(draft) : false;
  const rawEvents = appMocks.generate_events_success.lines as unknown as RunEvent[];
  const events: RunEvent[] = [];
  for (const ev of rawEvents) {
    if (ev.type === "progress" && Array.isArray(ev.steps)) {
      const hasVerifyDesktop = ev.steps.some((s) => s.step === "verify_desktop");
      const nextSteps = hasVerifyDesktop
        ? ev.steps.map((s) =>
            s.step === "verify_desktop"
              ? { ...s, status: (desktopOn ? "pending" : "skipped") as "pending" | "skipped" }
              : s
          )
        : ev.steps.flatMap((s) =>
            s.step === "verify_frontend"
              ? [
                  s,
                  {
                    step: "verify_desktop",
                    status: (desktopOn ? "pending" : "skipped") as "pending" | "skipped",
                  },
                ]
              : [s]
          );
      events.push({ ...ev, steps: nextSteps });
      continue;
    }
    if (
      desktopOn &&
      ev.type === "progress" &&
      ev.step === "init_git" &&
      ev.status === "started"
    ) {
      events.push(
        {
          v: 1,
          id: "g1",
          type: "progress",
          step: "verify_desktop",
          status: "started",
        },
        {
          v: 1,
          id: "g1",
          type: "output",
          step: "verify_desktop",
          stream: "stdout",
          text: "cargo check --target-dir <temp>",
        },
        {
          v: 1,
          id: "g1",
          type: "progress",
          step: "verify_desktop",
          state: "VERIFIED",
          status: "done",
        }
      );
    }
    events.push(ev);
  }

  for (const ev of events) {
    if (
      mode === "partial_failure" &&
      ev.type === "progress" &&
      ev.step === "create_github_repo"
    ) {
      onEvent({
        v: 1,
        id: "g1",
        type: "progress",
        step: "create_github_repo",
        state: "github_pending",
        status: "started",
      });
      await delay(280);
      onEvent({
        v: 1,
        id: "g1",
        type: "output",
        step: "create_github_repo",
        stream: "stderr",
        text: "gh: GraphQL: Name already exists on this account (createRepository)",
      });
      onEvent({
        v: 1,
        id: "g1",
        type: "progress",
        step: "create_github_repo",
        state: "github_pending",
        status: "failed",
      });
      await delay(200);
      return structuredClone(
        appMocks.generate_result_partial_failure as unknown as RunResult
      );
    }

    onEvent(ev);
    await delay(ev.type === "output" ? 180 : 210);
  }

  if (mode === "docker") {
    const dockerEvents: RunEvent[] = [
      {
        v: 1,
        id: "g1",
        type: "progress",
        step: "build_docker_image",
        state: "IMAGE_BUILT",
        status: "started",
      },
      {
        v: 1,
        id: "g1",
        type: "output",
        step: "build_docker_image",
        stream: "stdout",
        text: "docker build -t mein-tool:latest .",
      },
      {
        v: 1,
        id: "g1",
        type: "progress",
        step: "build_docker_image",
        state: "IMAGE_BUILT",
        status: "done",
      },
      {
        v: 1,
        id: "g1",
        type: "progress",
        step: "push_docker_image",
        state: "IMAGE_PUSHED",
        status: "started",
      },
      {
        v: 1,
        id: "g1",
        type: "output",
        step: "push_docker_image",
        stream: "stdout",
        text: "Pushed ghcr.io/mock-user/mein-tool:latest and mockhub/mein-tool:latest",
      },
      {
        v: 1,
        id: "g1",
        type: "progress",
        step: "push_docker_image",
        state: "IMAGE_PUSHED",
        status: "done",
      },
    ];
    for (const ev of dockerEvents) {
      onEvent(ev);
      await delay(190);
    }
    return structuredClone(
      appMocks.generate_result_docker as unknown as RunResult
    );
  }

  if (mode === "docker_push_denied") {
    const deniedEvents: RunEvent[] = [
      {
        v: 1,
        id: "g1",
        type: "progress",
        step: "build_docker_image",
        state: "IMAGE_BUILT",
        status: "started",
      },
      {
        v: 1,
        id: "g1",
        type: "output",
        step: "build_docker_image",
        stream: "stdout",
        text: "docker build -t mein-tool:latest .",
      },
      {
        v: 1,
        id: "g1",
        type: "progress",
        step: "build_docker_image",
        state: "IMAGE_BUILT",
        status: "done",
      },
      {
        v: 1,
        id: "g1",
        type: "progress",
        step: "push_docker_image",
        state: "image_push_pending",
        status: "started",
      },
      {
        v: 1,
        id: "g1",
        type: "output",
        step: "push_docker_image",
        stream: "stderr",
        text: "denied: requested access to the resource is denied",
      },
      {
        v: 1,
        id: "g1",
        type: "progress",
        step: "push_docker_image",
        state: "image_push_pending",
        status: "failed",
      },
    ];
    for (const ev of deniedEvents) {
      onEvent(ev);
      await delay(190);
    }
    return {
      ok: false,
      final_state: "image_push_pending",
      project_path: "~/Developer/mein-tool",
      repo_url: "https://github.com/mock-user/mein-tool",
      image_ref: null,
      image_refs: [],
      local_image: "mein-tool:latest",
      failed_step: "push_docker_image",
      can_resume: true,
      warnings: [],
      error: {
        code: "docker_push_denied",
        message: "Docker rejected the upload.",
        details: {
          step: "push_docker_image",
          exit_code: 1,
          output: ["denied: requested access to the resource is denied"],
        },
      },
    };
  }

  if (mode === "create_project_failed") {
    const failedCreateEvents: RunEvent[] = [
      {
        v: 1,
        id: "g1",
        type: "progress",
        steps: [
          { step: "validate", status: "pending" },
          { step: "create_project", status: "pending" },
          { step: "install_packages", status: "pending" },
          { step: "install_frontend", status: "skipped" },
          { step: "verify_project", status: "pending" },
          { step: "verify_frontend", status: "skipped" },
          { step: "verify_desktop", status: "skipped" },
          { step: "init_git", status: "pending" },
          { step: "create_github_repo", status: "skipped" },
          { step: "push_initial_commit", status: "skipped" },
          { step: "build_docker_image", status: "skipped" },
          { step: "push_docker_image", status: "skipped" },
          { step: "open_apps", status: "pending" },
        ],
      },
      {
        v: 1,
        id: "g1",
        type: "progress",
        step: "validate",
        state: "VALIDATED",
        status: "started",
      },
      {
        v: 1,
        id: "g1",
        type: "progress",
        step: "validate",
        state: "VALIDATED",
        status: "done",
      },
      {
        v: 1,
        id: "g1",
        type: "progress",
        step: "create_project",
        status: "started",
      },
      {
        v: 1,
        id: "g1",
        type: "output",
        step: "create_project",
        stream: "stderr",
        text: "Target folder cannot be created before template copy.",
      },
      {
        v: 1,
        id: "g1",
        type: "progress",
        step: "create_project",
        status: "failed",
      },
    ];
    for (const ev of failedCreateEvents) {
      onEvent(ev);
      await delay(180);
    }
    return {
      ok: false,
      final_state: "failed",
      project_path: "~/Developer/mein-tool",
      repo_url: null,
      image_ref: null,
      image_refs: [],
      local_image: null,
      failed_step: "create_project",
      can_resume: true,
      warnings: [],
      error: {
        code: "target_unusable",
        message:
          "The target folder cannot be created (a part of the path is a file, or a name is too long).",
        details: {
          step: "create_project",
          exit_code: 1,
          output: ["Target folder cannot be created before template copy."],
        },
      },
    };
  }

  if (mode === "install_frontend_failed") {
    const failedFrontendEvents: RunEvent[] = [
      {
        v: 1,
        id: "g1",
        type: "progress",
        steps: [
          { step: "validate", status: "pending" },
          { step: "create_project", status: "pending" },
          { step: "install_packages", status: "skipped" },
          { step: "install_frontend", status: "pending" },
          { step: "verify_project", status: "skipped" },
          { step: "verify_frontend", status: "pending" },
          { step: "verify_desktop", status: "skipped" },
          { step: "init_git", status: "pending" },
          { step: "create_github_repo", status: "skipped" },
          { step: "push_initial_commit", status: "skipped" },
          { step: "build_docker_image", status: "skipped" },
          { step: "push_docker_image", status: "skipped" },
          { step: "open_apps", status: "pending" },
        ],
      },
      {
        v: 1,
        id: "g1",
        type: "progress",
        step: "validate",
        state: "VALIDATED",
        status: "done",
      },
      {
        v: 1,
        id: "g1",
        type: "progress",
        step: "create_project",
        state: "LOCAL_CREATED",
        status: "done",
      },
      {
        v: 1,
        id: "g1",
        type: "progress",
        step: "install_frontend",
        status: "started",
      },
      {
        v: 1,
        id: "g1",
        type: "output",
        step: "install_frontend",
        stream: "stderr",
        text: "npm error ERESOLVE unable to resolve dependency tree",
      },
      {
        v: 1,
        id: "g1",
        type: "progress",
        step: "install_frontend",
        status: "failed",
      },
    ];
    for (const ev of failedFrontendEvents) {
      onEvent(ev);
      await delay(180);
    }
    return {
      ok: false,
      final_state: "failed",
      project_path: "~/Developer/mein-tool",
      repo_url: null,
      image_ref: null,
      image_refs: [],
      local_image: null,
      failed_step: "install_frontend",
      can_resume: true,
      warnings: [],
      error: {
        code: "step_failed",
        message: "A step failed.",
        details: {
          step: "install_frontend",
          exit_code: 1,
          output: ["npm error ERESOLVE unable to resolve dependency tree"],
        },
      },
    };
  }

  return structuredClone(
    appMocks.generate_result_success as unknown as RunResult
  );
}

export function reopenMockDraft(
  draftId: string | null,
  currentDraft: Draft,
  currentRevision: number,
  prevResult: RunResult | null
): LoadedDraft {
  if (
    !prevResult ||
    prevResult.ok ||
    !prevResult.failed_step ||
    !REOPENABLE_STEPS.has(prevResult.failed_step)
  ) {
    throw {
      code: "resume_not_possible",
      message: "Nothing to resume.",
      details: {},
    };
  }
  return {
    draft_id: draftId ?? "mock-reopened-1",
    revision: Math.max(1, currentRevision + 1),
    status: "open",
    source: "app",
    changed_fields: [],
    draft: structuredClone(currentDraft),
  };
}

export async function runMockResume(
  onEvent: (event: RunEvent) => void,
  overrides?: ResumeDockerOverrides,
  prevResult?: RunResult | null,
  currentDraftPush?: DockerPushTarget[]
): Promise<RunResult> {
  if (overrides && overrides.docker_hub_user !== undefined) {
    if (prevResult && prevResult.failed_step !== "push_docker_image") {
      throw {
        code: "resume_not_possible",
        message: "Nothing to resume.",
        details: {},
      };
    }
    const pushTargets =
      overrides.docker_push !== undefined
        ? normalizeDockerPush(overrides.docker_push)
        : normalizeDockerPush(currentDraftPush ?? ["dockerhub"]);
    const hubUser = overrides.docker_hub_user.trim().toLowerCase();
    if (!hubUser) {
      throw {
        code: "invalid_draft",
        message: "Draft is not valid.",
        details: {
          field: "docker_hub_user",
          reason: "Enter your Docker Hub username.",
          reason_key: "draft.docker_hub_user_required",
        },
      };
    }
    if (!/^[a-z0-9]{4,30}$/.test(hubUser)) {
      throw {
        code: "invalid_draft",
        message: "Draft is not valid.",
        details: {
          field: "docker_hub_user",
          reason:
            "The Docker Hub username has 4 to 30 lowercase letters and digits.",
          reason_key: "draft.docker_hub_user_invalid",
        },
      };
    }

    const imageRefs: string[] = [];
    if (pushTargets.includes("ghcr")) {
      imageRefs.push("ghcr.io/mock-user/mein-tool:latest");
    }
    imageRefs.push(`${hubUser}/mein-tool:latest`);

    const dockerResumeEvents: RunEvent[] = [
      {
        v: 1,
        id: "r2",
        type: "progress",
        steps: [
          { step: "validate", status: "done" },
          { step: "create_project", status: "done" },
          { step: "install_packages", status: "done" },
          { step: "install_frontend", status: "skipped" },
          { step: "verify_project", status: "done" },
          { step: "verify_frontend", status: "skipped" },
          { step: "verify_desktop", status: "skipped" },
          { step: "init_git", status: "done" },
          { step: "create_github_repo", status: "done" },
          { step: "push_initial_commit", status: "done" },
          { step: "build_docker_image", status: "done" },
          { step: "push_docker_image", status: "pending" },
          { step: "open_apps", status: "pending" },
        ],
      },
      {
        v: 1,
        id: "r2",
        type: "progress",
        step: "push_docker_image",
        state: "IMAGE_PUSHED",
        status: "started",
      },
      {
        v: 1,
        id: "r2",
        type: "output",
        step: "push_docker_image",
        stream: "stdout",
        text: `Pushed ${imageRefs.join(" and ")}`,
      },
      {
        v: 1,
        id: "r2",
        type: "progress",
        step: "push_docker_image",
        state: "IMAGE_PUSHED",
        status: "done",
      },
      {
        v: 1,
        id: "r2",
        type: "progress",
        step: "open_apps",
        status: "done",
      },
    ];

    for (const ev of dockerResumeEvents) {
      onEvent(ev);
      await delay(200);
    }

    return {
      ok: true,
      final_state: "COMPLETED",
      project_path: prevResult?.project_path ?? "~/Developer/mein-tool",
      repo_url: prevResult?.repo_url ?? "https://github.com/mock-user/mein-tool",
      image_ref: imageRefs[0] ?? null,
      image_refs: imageRefs,
      local_image: prevResult?.local_image ?? "mein-tool:latest",
      failed_step: null,
      can_resume: false,
      warnings: [],
    };
  }

  const resumeEvents: RunEvent[] = [
    {
      v: 1,
      id: "r1",
      type: "progress",
      steps: [
        { step: "validate", status: "done" },
        { step: "create_project", status: "done" },
        { step: "install_packages", status: "done" },
        { step: "install_frontend", status: "skipped" },
        { step: "verify_project", status: "done" },
        { step: "verify_frontend", status: "skipped" },
        { step: "verify_desktop", status: "skipped" },
        { step: "init_git", status: "done" },
        { step: "create_github_repo", status: "pending" },
        { step: "push_initial_commit", status: "pending" },
        { step: "build_docker_image", status: "skipped" },
        { step: "push_docker_image", status: "skipped" },
        { step: "open_apps", status: "pending" },
      ],
    },
    {
      v: 1,
      id: "r1",
      type: "progress",
      step: "create_github_repo",
      state: "GITHUB_CREATED",
      status: "started",
    },
    {
      v: 1,
      id: "r1",
      type: "output",
      step: "create_github_repo",
      stream: "stdout",
      text: "Created repository https://github.com/mock-user/mein-tool-2",
    },
    {
      v: 1,
      id: "r1",
      type: "progress",
      step: "create_github_repo",
      state: "GITHUB_CREATED",
      status: "done",
    },
    {
      v: 1,
      id: "r1",
      type: "progress",
      step: "push_initial_commit",
      state: "GIT_PUSHED",
      status: "started",
    },
    {
      v: 1,
      id: "r1",
      type: "output",
      step: "push_initial_commit",
      stream: "stdout",
      text: "Branch 'main' set up to track 'origin/main'.",
    },
    {
      v: 1,
      id: "r1",
      type: "progress",
      step: "push_initial_commit",
      state: "GIT_PUSHED",
      status: "done",
    },
    {
      v: 1,
      id: "r1",
      type: "progress",
      step: "open_apps",
      status: "done",
    },
  ];

  for (const ev of resumeEvents) {
    onEvent(ev);
    await delay(220);
  }

  return structuredClone(
    appMocks.resume_result_success as unknown as RunResult
  );
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export type MockClientActionResult =
  | ClientActionResponse
  | {
      ok: false;
      error: {
        code: string;
        message: string;
        details?: unknown;
      };
    };

let mockClientsState: ChatClientInfo[] | null = null;

function ensureMockClientsState(): ChatClientInfo[] {
  if (!mockClientsState) {
    const raw = appMocks.list_clients as unknown as ListClientsResponse;
    mockClientsState = structuredClone(raw.clients);
  }
  return mockClientsState;
}

export function resetMockClients(): void {
  mockClientsState = null;
}

export function getMockClients(): ListClientsResponse {
  const raw = appMocks.list_clients as unknown as ListClientsResponse;
  return {
    clients: structuredClone(ensureMockClientsState()),
    entry: structuredClone(raw.entry),
    manual_config: raw.manual_config,
  };
}

export function connectMockClient(clientId: string): MockClientActionResult {
  const clients = ensureMockClientsState();
  const target = clients.find((c) => c.id === clientId);
  if (!target || !target.detected) {
    return {
      ok: false,
      error: {
        code: "client_not_found",
        message: "This chat program was not found on this computer.",
        details: { client_id: clientId },
      },
    };
  }
  const changed = !target.connected;
  target.connected = true;
  return {
    ok: true,
    client_id: target.id,
    config_path: target.config_path,
    backup_path:
      changed && target.config_path
        ? `${target.config_path}.rib-backup`
        : null,
    changed,
    needs_restart: target.needs_restart,
  };
}

export function disconnectMockClient(clientId: string): MockClientActionResult {
  const clients = ensureMockClientsState();
  const target = clients.find((c) => c.id === clientId);
  if (!target || !target.detected) {
    return {
      ok: false,
      error: {
        code: "client_not_found",
        message: "This chat program was not found on this computer.",
        details: { client_id: clientId },
      },
    };
  }
  const changed = target.connected;
  target.connected = false;
  return {
    ok: true,
    client_id: target.id,
    config_path: target.config_path,
    backup_path: null,
    changed,
    needs_restart: target.needs_restart,
  };
}

// --- My Projects (Contract 5.6) mock functions ---

export function getMockProjects(empty = false): ProjectEntry[] {
  const src = empty ? appMocks.list_projects_empty : appMocks.list_projects;
  const list = structuredClone(src.projects as unknown as ProjectEntry[]);
  // Ensure one mock project besides "shop" carries the Dockerfile chip so the
  // blocked (no_dockerfile) preview path can be tested directly in mock mode.
  for (const item of list) {
    if (
      item.path.endsWith("/daten-notizbuch") &&
      Array.isArray(item.extras) &&
      !item.extras.includes("dockerfile")
    ) {
      item.extras = [...item.extras, "dockerfile"];
    }
  }
  return list;
}

export async function getMockProjectStatus(
  path: string
): Promise<ProjectGitStatus> {
  await delay(140);
  if (path.endsWith("/shop")) {
    return structuredClone(
      appMocks.get_project_status_ahead.git as unknown as ProjectGitStatus
    );
  }
  if (path.endsWith("/probelauf")) {
    return structuredClone(
      appMocks.get_project_status_no_remote.git as unknown as ProjectGitStatus
    );
  }
  if (path.endsWith("/alte-sachen")) {
    return structuredClone(
      appMocks.get_project_status_no_repo.git as unknown as ProjectGitStatus
    );
  }
  if (path.endsWith("/probelauf")) {
    return structuredClone(
      appMocks.get_project_status_detached.git as unknown as ProjectGitStatus
    );
  }
  return structuredClone(
    appMocks.get_project_status.git as unknown as ProjectGitStatus
  );
}

export function openMockProject(
  path: string,
  apps?: AppChoice[]
): OpenProjectResponse {
  if (Array.isArray(apps)) {
    if (apps.length === 0) {
      return { opened: [], failed: [] };
    }
    return { opened: [...apps], failed: [] };
  }
  if (path.endsWith("/daten-notizbuch")) {
    return structuredClone(
      appMocks.open_project_partial as unknown as OpenProjectResponse
    );
  }
  return structuredClone(
    appMocks.open_project as unknown as OpenProjectResponse
  );
}

export function getMockProjectAsDraft(
  project: ProjectEntry
): ProjectAsDraftResponse {
  if (project.manifest_state !== "ok") {
    throw {
      code: "not_a_rib_project",
      message:
        "This folder is not a Rib project that can be used here (the manifest .rib/manifest.json is missing or cannot be read).",
      details: {
        reason:
          project.manifest_state === "newer_schema"
            ? "manifest_newer_schema"
            : "manifest_unreadable",
      },
    };
  }
  if (project.path.endsWith("/daten-notizbuch")) {
    return structuredClone(
      appMocks.project_as_draft_dropped as unknown as ProjectAsDraftResponse
    );
  }
  return structuredClone(
    appMocks.project_as_draft as unknown as ProjectAsDraftResponse
  );
}

let mockAddedProjectSeq = 1;

export function addMockProject(
  existing: ProjectEntry[],
  explicitPath?: string
):
  | { ok: true; project: ProjectEntry }
  | {
      ok: false;
      error: {
        code: string;
        message: string;
        name?: string;
        path?: string;
        details?: Record<string, unknown>;
      };
    } {
  const base = structuredClone(
    appMocks.add_project as unknown as ProjectEntry
  );

  if (explicitPath) {
    const cleanPath = explicitPath.replace(/[\\/]+$/, "");
    const folderName = cleanPath.split(/[\\/]/).pop() || base.name;
    if (cleanPath.toLowerCase().includes("no-git")) {
      return {
        ok: false,
        error: {
          code: "not_a_rib_project",
          message:
            "This folder has neither a Rib manifest (.rib/manifest.json) nor a Git repository (.git).",
          details: { reason: "no_manifest" },
        },
      };
    }
    const dup = existing.find((p) => p.path === cleanPath);
    if (dup) {
      return {
        ok: false,
        error: {
          code: "project_already_listed",
          message: "This project is already in the list.",
          name: folderName,
          path: dup.path,
        },
      };
    }
    const isPlainGit = !cleanPath.toLowerCase().includes("rib");
    return {
      ok: true,
      project: isPlainGit
        ? {
            path: cleanPath,
            display_path: cleanPath,
            name: folderName,
            ecosystems: [],
            frontend_framework: null,
            addons: [],
            frontend_addons: [],
            extras: [],
            rib_version: null,
            description: "",
            manifest_state: "none",
            source: "added",
            hidden: false,
            removable: true,
            template_changed: null,
            created_at: 1797500000,
            docker_hub_urls: [],
          }
        : {
            ...base,
            path: cleanPath,
            display_path: cleanPath,
            name: folderName,
            hidden: false,
            source: "added",
            removable: true,
          },
    };
  }

  let candidate: ProjectEntry;
  do {
    mockAddedProjectSeq += 1;
    const isPlainGit = mockAddedProjectSeq % 2 === 0;
    const nextName = isPlainGit
      ? `git-folder-${mockAddedProjectSeq}`
      : `${base.name}-${mockAddedProjectSeq}`;
    const parent = base.path.replace(/\/[^/]+$/, "");
    const displayParent = base.display_path.replace(/\/[^/]+$/, "");
    candidate = isPlainGit
      ? {
          path: `${parent}/${nextName}`,
          display_path: `${displayParent}/${nextName}`,
          name: nextName,
          ecosystems: [],
          frontend_framework: null,
          addons: [],
          frontend_addons: [],
          extras: [],
          rib_version: null,
          description: "",
          manifest_state: "none",
          source: "added",
          hidden: false,
          removable: true,
          template_changed: null,
          created_at: 1798000000,
          docker_hub_urls: [],
        }
      : {
          ...base,
          name: nextName,
          path: `${parent}/${nextName}`,
          display_path: `${displayParent}/${nextName}`,
          hidden: false,
          source: "added",
          removable: true,
        };
  } while (existing.some((p) => p.path === candidate.path));

  return { ok: true, project: candidate };
}

export function hideMockProject(
  existing: ProjectEntry[],
  path: string,
  hidden: boolean
): ProjectEntry {
  const found = existing.find((p) => p.path === path);
  if (!found) {
    throw {
      code: "project_not_found",
      message:
        "This project is not in the list (or its folder has been moved or deleted).",
      details: {},
    };
  }
  return { ...structuredClone(found), hidden };
}

// --- Refit stage 1 (Contract 5.7 & 5.8) mock functions ---

export async function getMockProjectTemplateDiff(
  project: ProjectEntry
): Promise<ProjectTemplateDiffResponse> {
  await delay(180);
  if (project.manifest_state !== "ok") {
    throw {
      code: "not_a_rib_project",
      message:
        "This folder is not a Rib project that can be used here (the manifest .rib/manifest.json is missing or cannot be read).",
      details: {
        reason:
          project.manifest_state === "newer_schema"
            ? "manifest_newer_schema"
            : "manifest_unreadable",
      },
    };
  }
  if (project.path.endsWith("/probelauf")) {
    const errEx = (
      appMocks.error_examples as unknown as Array<{
        code: string;
        message: string;
        details?: unknown;
      }>
    ).find((e) => e.code === "diff_not_possible");
    throw {
      code: "diff_not_possible",
      message:
        errEx?.message ??
        "This project cannot be compared with the template.",
      details: errEx?.details ?? { reason: "options_not_supported", dropped: [] },
    };
  }
  if (project.path.endsWith("/daten-notizbuch")) {
    return structuredClone(
      appMocks.project_template_diff_clean as unknown as ProjectTemplateDiffResponse
    );
  }
  return structuredClone(
    appMocks.project_template_diff as unknown as ProjectTemplateDiffResponse
  );
}

export async function getMockProjectUpdateCheck(
  project: ProjectEntry
): Promise<ProjectUpdateCheckResponse> {
  await delay(120);
  return { available: project.template_changed === true && project.name === "shop" };
}

export async function getMockProjectAdditionPreview(
  project: ProjectEntry,
  options?: RefitOption[],
  withoutGit = false
): Promise<ProjectAdditionPreviewResponse> {
  await delay(140);
  if (project.manifest_state !== "ok") {
    throw {
      code: "not_a_rib_project",
      message:
        "This folder is not a Rib project that can be used here (the manifest .rib/manifest.json is missing or cannot be read).",
      details: { reason: "manifest_unreadable" },
    };
  }
  const chosen = options ?? [];
  if (project.path.endsWith("/shop")) {
    const base = structuredClone(
      appMocks.project_addition_preview_blocked as unknown as ProjectAdditionPreviewResponse
    );
    return {
      ...base,
      options: chosen,
      would_add: chosen.length > 0 ? base.would_add : [],
    };
  }
  if (project.path.endsWith("/probelauf")) {
    const base = structuredClone(
      appMocks.project_addition_preview as unknown as ProjectAdditionPreviewResponse
    );
    return {
      ...base,
      options: chosen,
      would_add: chosen.length > 0 ? base.would_add : [],
      would_skip: chosen.length > 0 ? base.would_skip : [],
      git: { is_repo: false, branch: null, detached: null, dirty: null },
      blocked: withoutGit ? null : "not_a_repo",
      branch: null,
    };
  }
  const base = structuredClone(
    appMocks.project_addition_preview as unknown as ProjectAdditionPreviewResponse
  );
  return {
    ...base,
    options: chosen,
    would_add:
      chosen.length === 0
        ? []
        : chosen.flatMap((opt) =>
            opt === "ci"
              ? [".github/workflows/ci.yml"]
              : opt === "dockerfile"
                ? [".dockerignore", "Dockerfile"]
                : []
          ),
    would_skip: chosen.includes("agents_md")
      ? [{ path: "AGENTS.md", reason: "exists" }]
      : [],
    blocked:
      chosen.length > 0 &&
      chosen.length === 1 &&
      chosen[0] === "agents_md"
        ? "nothing_to_add"
        : null,
  };
}

export async function runMockAddToProject(
  project: ProjectEntry,
  options: RefitOption[],
  withoutGit: boolean,
  onEvent: (event: RunEvent) => void
): Promise<AddToProjectResponse> {
  if (project.path.endsWith("/shop")) {
    const errEx = (
      appMocks.error_examples as unknown as Array<{
        code: string;
        message: string;
        details?: unknown;
      }>
    ).find((e) => e.code === "refit_blocked");
    throw {
      code: "refit_blocked",
      message:
        errEx?.message ?? "These options cannot be added to the project right now.",
      details: errEx?.details ?? { reason: "dirty" },
    };
  }
  const refitSteps: Array<{
    step: string;
    status: "pending" | "skipped";
  }> = [
    { step: "check_state", status: "pending" },
    { step: "create_branch", status: withoutGit ? "skipped" : "pending" },
    { step: "write_files", status: "pending" },
    { step: "write_manifest", status: "pending" },
    { step: "run_checks", status: "pending" },
  ];
  onEvent({ v: 1, id: "refit-1", type: "progress", steps: refitSteps });
  await delay(140);
  for (const s of refitSteps) {
    if (s.status === "skipped") continue;
    onEvent({
      v: 1,
      id: "refit-1",
      type: "progress",
      step: s.step,
      status: "started",
    });
    if (s.step === "write_files") {
      onEvent({
        v: 1,
        id: "refit-1",
        type: "output",
        step: s.step,
        stream: "stdout",
        text: `Adding options: ${options.join(", ")}`,
      });
    }
    if (s.step === "run_checks") {
      onEvent({
        v: 1,
        id: "refit-1",
        type: "output",
        step: s.step,
        stream: "stdout",
        text: "pytest: ok | ruff: 1 finding | ty: ok",
      });
    }
    await delay(180);
    onEvent({
      v: 1,
      id: "refit-1",
      type: "progress",
      step: s.step,
      status: "done",
    });
  }
  const base = structuredClone(
    appMocks.add_to_project_result as unknown as AddToProjectResponse
  );
  return {
    ...base,
    branch: withoutGit ? null : base.branch,
    previous_branch: withoutGit ? null : base.previous_branch,
  };
}

// --- Refit stage 2a & remove_project (Contract 5.9 & 5.10) mock functions ---

export async function getMockProjectUpdatePreview(
  project: ProjectEntry,
  files?: string[]
): Promise<ProjectUpdatePreviewResponse> {
  await delay(150);
  if (project.path.endsWith("/shop")) {
    const base = structuredClone(
      appMocks.project_update_preview_blocked as unknown as ProjectUpdatePreviewResponse
    );
    return base;
  }
  if (project.path.endsWith("/probelauf")) {
    return structuredClone(
      appMocks.project_update_preview_needs_install as unknown as ProjectUpdatePreviewResponse
    );
  }
  const base = structuredClone(
    appMocks.project_update_preview as unknown as ProjectUpdatePreviewResponse
  );
  if (files && files.length > 0) {
    const wanted = new Set(files);
    return {
      ...base,
      update: base.update.filter((item) => wanted.has(item.path)),
    };
  }
  return base;
}

export async function runMockUpdateFromTemplate(
  project: ProjectEntry,
  files: string[],
  onEvent: (event: RunEvent) => void
): Promise<UpdateFromTemplateResponse> {
  const refitSteps: Array<{ step: string; status: "pending" }> = [
    { step: "check_state", status: "pending" },
    { step: "create_branch", status: "pending" },
    { step: "write_files", status: "pending" },
    { step: "write_manifest", status: "pending" },
    { step: "run_checks", status: "pending" },
  ];
  onEvent({ v: 1, id: "update-1", type: "progress", steps: refitSteps });
  await delay(120);
  for (const s of refitSteps) {
    onEvent({
      v: 1,
      id: "update-1",
      type: "progress",
      step: s.step,
      status: "started",
    });
    if (s.step === "write_files") {
      onEvent({
        v: 1,
        id: "update-1",
        type: "output",
        step: s.step,
        stream: "stdout",
        text: `Updating files: ${files.join(", ")}`,
      });
    }
    await delay(150);
    onEvent({
      v: 1,
      id: "update-1",
      type: "progress",
      step: s.step,
      status: "done",
    });
  }
  if (project.path.endsWith("/probelauf")) {
    return structuredClone(
      appMocks.update_from_template_result_needs_install as unknown as UpdateFromTemplateResponse
    );
  }
  return structuredClone(
    appMocks.update_from_template_result as unknown as UpdateFromTemplateResponse
  );
}

export function removeMockProject(
  existing: ProjectEntry[],
  path: string
): RemoveProjectResponse {
  const found = existing.find((p) => p.path === path);
  if (!found) {
    throw {
      code: "project_not_found",
      message:
        "This project is not in the list (or its folder has been moved or deleted).",
      details: {},
    };
  }
  if (!found.removable) {
    throw {
      code: "not_removable",
      message:
        "Rib finds this folder itself, so it would come back at once. Hide it instead.",
      details: { path: found.path },
    };
  }
  return structuredClone(
    appMocks.remove_project as unknown as RemoveProjectResponse
  );
}

// --- Publish stage 2b (Contract 5.11 & 5.12: Commit & Push) mock functions ---

export async function getMockProjectCommitPreview(
  project: ProjectEntry
): Promise<ProjectCommitPreviewResponse> {
  await delay(120);
  if (project.path.endsWith("/probelauf")) {
    return structuredClone(
      appMocks.project_commit_preview_blocked as unknown as ProjectCommitPreviewResponse
    );
  }
  return structuredClone(
    appMocks.project_commit_preview as unknown as ProjectCommitPreviewResponse
  );
}

export async function runMockCommitProject(
  _project: ProjectEntry,
  files: string[],
  message: string,
  onEvent: (event: RunEvent) => void
): Promise<CommitProjectResponse> {
  const stepsList: Array<{ step: string; status: "pending" }> = [
    { step: "check_state", status: "pending" },
    { step: "stage_files", status: "pending" },
    { step: "commit", status: "pending" },
  ];
  onEvent({ v: 1, id: "commit-1", type: "progress", steps: stepsList });
  await delay(100);
  for (const s of stepsList) {
    onEvent({
      v: 1,
      id: "commit-1",
      type: "progress",
      step: s.step,
      status: "started",
    });
    if (s.step === "stage_files") {
      onEvent({
        v: 1,
        id: "commit-1",
        type: "output",
        step: s.step,
        stream: "stdout",
        text: `Staging ${files.length} file(s)...`,
      });
    } else if (s.step === "commit") {
      onEvent({
        v: 1,
        id: "commit-1",
        type: "output",
        step: s.step,
        stream: "stdout",
        text: `[rib-refit a1b2c3d] ${message.trim()}`,
      });
    }
    await delay(140);
    onEvent({
      v: 1,
      id: "commit-1",
      type: "progress",
      step: s.step,
      status: "done",
    });
  }
  const res = structuredClone(
    appMocks.commit_project_result as unknown as CommitProjectResponse
  );
  return { ...res, committed: [...files] };
}

export async function getMockProjectPushPreview(
  project: ProjectEntry
): Promise<ProjectPushPreviewResponse> {
  await delay(120);
  if (project.path.endsWith("/probelauf")) {
    return structuredClone(
      appMocks.project_push_preview_blocked as unknown as ProjectPushPreviewResponse
    );
  }
  return structuredClone(
    appMocks.project_push_preview as unknown as ProjectPushPreviewResponse
  );
}

export async function runMockPushProject(
  _project: ProjectEntry,
  onEvent: (event: RunEvent) => void
): Promise<PushProjectResponse> {
  const stepsList: Array<{ step: string; status: "pending" }> = [
    { step: "check_state", status: "pending" },
    { step: "push", status: "pending" },
  ];
  onEvent({ v: 1, id: "push-1", type: "progress", steps: stepsList });
  await delay(100);
  for (const s of stepsList) {
    onEvent({
      v: 1,
      id: "push-1",
      type: "progress",
      step: s.step,
      status: "started",
    });
    if (s.step === "push") {
      onEvent({
        v: 1,
        id: "push-1",
        type: "output",
        step: s.step,
        stream: "stdout",
        text: "Pushing branch to origin...",
      });
    }
    await delay(160);
    onEvent({
      v: 1,
      id: "push-1",
      type: "progress",
      step: s.step,
      status: "done",
    });
  }
  return structuredClone(
    appMocks.push_project_result as unknown as PushProjectResponse
  );
}

// --- Create GitHub repo afterwards (Contract 5.13) mock functions ---

export async function getMockProjectGithubPreview(
  project: ProjectEntry
): Promise<ProjectGithubPreviewResponse> {
  await delay(120);
  if (project.path.endsWith("/alte-sachen")) {
    return structuredClone(
      appMocks.project_github_preview_blocked as unknown as ProjectGithubPreviewResponse
    );
  }
  const base = structuredClone(
    appMocks.project_github_preview as unknown as ProjectGithubPreviewResponse
  );
  return { ...base, repo_name: project.name || base.repo_name };
}

export async function runMockCreateGithubRepo(
  _project: ProjectEntry,
  payload: CreateGithubRepoPayload,
  onEvent: (event: RunEvent) => void
): Promise<CreateGithubRepoResponse> {
  const stepsList: Array<{ step: string; status: "pending" }> = [
    { step: "check_state", status: "pending" },
    { step: "create_repo", status: "pending" },
  ];
  onEvent({ v: 1, id: "gh-1", type: "progress", steps: stepsList });
  await delay(100);
  for (const s of stepsList) {
    onEvent({
      v: 1,
      id: "gh-1",
      type: "progress",
      step: s.step,
      status: "started",
    });
    if (s.step === "create_repo") {
      onEvent({
        v: 1,
        id: "gh-1",
        type: "output",
        step: s.step,
        stream: "stdout",
        text: `Creating ${payload.visibility} GitHub repository ${payload.repo_name}...`,
      });
    }
    await delay(160);
    onEvent({
      v: 1,
      id: "gh-1",
      type: "progress",
      step: s.step,
      status: "done",
    });
  }
  const res = structuredClone(
    appMocks.create_github_repo_result as unknown as CreateGithubRepoResponse
  );
  return {
    ...res,
    visibility: payload.visibility,
    repo_url: `https://github.com/Some-Owner/${payload.repo_name}`,
  };
}

export async function getMockMergePreview(
  _project: ProjectEntry
): Promise<ProjectMergePreviewResponse> {
  await delay(120);
  return structuredClone(
    appMocks.project_merge_preview as unknown as ProjectMergePreviewResponse
  );
}

export async function mergeMockIntoDefault(
  _project: ProjectEntry
): Promise<MergeIntoDefaultResponse> {
  await delay(180);
  return structuredClone(
    appMocks.merge_into_default_result as unknown as MergeIntoDefaultResponse
  );
}

export async function getMockBranches(
  _project: ProjectEntry
): Promise<ListBranchesResponse> {
  await delay(120);
  return structuredClone(
    appMocks.list_branches as unknown as ListBranchesResponse
  );
}

export async function switchMockBranch(
  _project: ProjectEntry,
  branch: string
): Promise<SwitchBranchResponse> {
  await delay(120);
  return { branch };
}

export async function cleanupMockBranch(
  _project: ProjectEntry,
  branch: string
): Promise<CleanupBranchResponse> {
  await delay(120);
  return { removed: branch };
}

export async function unlinkMockRemote(
  _project: ProjectEntry
): Promise<UnlinkRemoteResponse> {
  await delay(120);
  return structuredClone(
    appMocks.unlink_remote_result as unknown as UnlinkRemoteResponse
  );
}

export async function unlinkMockDockerHub(
  _project: ProjectEntry
): Promise<UnlinkDockerHubResponse> {
  await delay(120);
  return structuredClone(
    appMocks.unlink_docker_hub_result as unknown as UnlinkDockerHubResponse
  );
}

export async function getMockCheckUpdate(
  _manual: boolean
): Promise<CheckUpdateResponse> {
  await delay(120);
  return structuredClone(
    appMocks.check_update_newer as unknown as CheckUpdateResponse
  );
}

export async function runMockDismissUpdate(
  _version: string
): Promise<DismissUpdateResponse> {
  await delay(60);
  return structuredClone(
    appMocks.dismiss_update_result as unknown as DismissUpdateResponse
  );
}

export async function getMockProjectDeletePreview(
  path: string
): Promise<ProjectDeletePreviewResponse> {
  await delay(120);
  const key = path.endsWith("/shop")
    ? "project_delete_preview"
    : "project_delete_preview_blocked";
  return structuredClone(
    appMocks[key] as unknown as ProjectDeletePreviewResponse
  );
}

export async function runMockDeleteProject(
  project: ProjectEntry,
  confirmName: string
): Promise<DeleteProjectResponse> {
  await delay(150);
  const folder = project.path.split("/").filter(Boolean).pop() ?? "";
  if (confirmName.normalize("NFC") !== folder.normalize("NFC")) {
    throw {
      code: "name_mismatch",
      message: "The typed name does not match the folder name.",
      details: {},
    };
  }
  return structuredClone(
    appMocks.delete_project_result as unknown as DeleteProjectResponse
  );
}

export async function getMockProjectDockerPreview(
  path: string
): Promise<ProjectDockerPreviewResponse> {
  await delay(120);
  if (path.endsWith("/shop")) {
    return structuredClone(
      appMocks.project_docker_preview as unknown as ProjectDockerPreviewResponse
    );
  }
  return structuredClone(
    appMocks.project_docker_preview_blocked as unknown as ProjectDockerPreviewResponse
  );
}

export async function runMockPushDockerProject(
  project: ProjectEntry,
  dockerHubUser: string,
  onEvent: (ev: RunEvent) => void
): Promise<PushDockerProjectResponse> {
  const normalizedUser = dockerHubUser.trim().toLowerCase();
  const stepsList: Array<{ step: string; status: "pending" }> = [
    { step: "check_state", status: "pending" },
    { step: "build_docker_image", status: "pending" },
    { step: "push_docker_image", status: "pending" },
  ];
  onEvent({ v: 1, id: "docker-1", type: "progress", steps: stepsList });
  await delay(100);
  for (const s of stepsList) {
    onEvent({
      v: 1,
      id: "docker-1",
      type: "progress",
      step: s.step,
      status: "started",
    });
    if (s.step === "build_docker_image") {
      onEvent({
        v: 1,
        id: "docker-1",
        type: "output",
        step: s.step,
        stream: "stdout",
        text: `Building Docker image for ${project.name}...`,
      });
    } else if (s.step === "push_docker_image") {
      onEvent({
        v: 1,
        id: "docker-1",
        type: "output",
        step: s.step,
        stream: "stdout",
        text: `Uploading image to docker.io/${normalizedUser}/${project.name.toLowerCase()}:latest...`,
      });
    }
    await delay(180);
    onEvent({
      v: 1,
      id: "docker-1",
      type: "progress",
      step: s.step,
      status: "done",
    });
  }
  const base = structuredClone(
    appMocks.push_docker_project_result as unknown as PushDockerProjectResponse
  );
  const refs = base.image_refs.map((ref) => {
    const slash = ref.indexOf("/");
    return slash >= 0 ? `${normalizedUser}${ref.slice(slash)}` : ref;
  });
  return {
    image_refs: refs,
    hub_user: normalizedUser,
    unchanged: base.unchanged,
  };
}

export async function getMockProjectRetrofitPreview(
  project: ProjectEntry,
  changes?: RetrofitChanges
): Promise<ProjectRetrofitPreviewResponse> {
  await delay(140);
  if (project.manifest_state !== "ok") {
    throw {
      code: "not_a_rib_project",
      message:
        "This folder is not a Rib project that can be used here (the manifest .rib/manifest.json is missing or cannot be read).",
      details: { reason: "manifest_unreadable" },
    };
  }
  const key = project.path.endsWith("/shop")
    ? "project_retrofit_preview_blocked"
    : "project_retrofit_preview";
  const base = structuredClone(
    appMocks[key] as unknown as ProjectRetrofitPreviewResponse
  );
  if (!changes || isEmptyRetrofitChanges(changes)) {
    return {
      ...base,
      changes: structuredClone(EMPTY_RETROFIT_CHANGES),
      would_add: [],
      would_replace: [],
      would_merge: [],
      by_choice: [],
      shared: {
        would_add: [],
        would_replace: [],
        would_merge: [],
        by_hand: [],
        skipped: [],
      },
      scripts: [],
      by_hand: [],
      skipped: [],
      installs: [],
      tools: [],
      blocked: null,
      branch: null,
    };
  }
  const merged = { ...EMPTY_RETROFIT_CHANGES, ...changes };
  const picked: Array<{ kind: RetrofitChoiceKind; id: string }> = [
    ...(merged.ecosystems ?? []).map((id) => ({ kind: "part" as const, id })),
    ...(merged.addons ?? []).map((id) => ({ kind: "addon" as const, id })),
    ...(merged.frontend_addons ?? []).map((id) => ({
      kind: "frontend_addon" as const,
      id,
    })),
    ...(merged.options ?? []).map((id) => ({ kind: "option" as const, id })),
  ];
  const all: RetrofitChoiceFiles = {
    would_add: base.would_add,
    would_replace: base.would_replace,
    would_merge: base.would_merge,
    by_hand: base.by_hand,
    skipped: base.skipped,
  };
  const none: RetrofitChoiceFiles = {
    would_add: [],
    would_replace: [],
    would_merge: [],
    by_hand: [],
    skipped: [],
  };
  // The mock has one fixed set of files: the first choice gets them all.
  return {
    ...base,
    changes: merged,
    by_choice: picked.map((choice, index) =>
      structuredClone({ ...choice, ...(index === 0 ? all : none) })
    ),
    shared: picked.length > 0 ? structuredClone(none) : structuredClone(all),
  };
}

export async function runMockRetrofitProject(
  project: ProjectEntry,
  changes: RetrofitChanges,
  onEvent: (event: RunEvent) => void
): Promise<RetrofitProjectResponse> {
  if (project.path.endsWith("/shop")) {
    throw {
      code: "refit_blocked",
      message: "These changes cannot be applied to the project right now.",
      details: { reason: "dirty" },
    };
  }
  const steps: Array<{ step: string; status: "pending" | "skipped" }> = [
    { step: "check_state", status: "pending" },
    { step: "create_branch", status: "pending" },
    { step: "write_files", status: "pending" },
    { step: "install_packages", status: "pending" },
    { step: "write_manifest", status: "pending" },
    { step: "run_checks", status: "pending" },
  ];
  onEvent({ v: 1, id: "retrofit-1", type: "progress", steps });
  await delay(140);
  for (const s of steps) {
    onEvent({
      v: 1,
      id: "retrofit-1",
      type: "progress",
      step: s.step,
      status: "started",
    });
    if (s.step === "install_packages") {
      onEvent({
        v: 1,
        id: "retrofit-1",
        type: "output",
        step: s.step,
        stream: "stdout",
        text: `npm install (${(changes.ecosystems ?? []).join(", ") || "no parts"})`,
      });
    }
    await delay(180);
    onEvent({
      v: 1,
      id: "retrofit-1",
      type: "progress",
      step: s.step,
      status: "done",
    });
  }
  return structuredClone(
    appMocks.retrofit_project_result as unknown as RetrofitProjectResponse
  );
}

const EMPTY_RETROFIT_CHANGES: RetrofitChanges = {
  options: [],
  ecosystems: [],
  addons: [],
  frontend_addons: [],
  frontend_framework: null,
  desktop_identifier: null,
};

function isEmptyRetrofitChanges(changes: RetrofitChanges): boolean {
  return (
    (changes.options ?? []).length === 0 &&
    (changes.ecosystems ?? []).length === 0 &&
    (changes.addons ?? []).length === 0 &&
    (changes.frontend_addons ?? []).length === 0
  );
}

// --- Check project, pull request, save as setup (Contract 5.20 to 5.22) ---

async function runMockSteps(
  id: string,
  steps: string[],
  lines: Record<string, string[]>,
  onEvent: (event: RunEvent) => void
): Promise<void> {
  onEvent({
    v: 1,
    id,
    type: "progress",
    steps: steps.map((step) => ({ step, status: "pending" as const })),
  });
  await delay(100);
  for (const step of steps) {
    onEvent({ v: 1, id, type: "progress", step, status: "started" });
    for (const text of lines[step] ?? []) {
      onEvent({ v: 1, id, type: "output", step, stream: "stdout", text });
      await delay(120);
    }
    await delay(120);
    onEvent({ v: 1, id, type: "progress", step, status: "done" });
  }
}

export async function runMockCheckProject(
  _project: ProjectEntry,
  onEvent: (event: RunEvent) => void
): Promise<CheckProjectResponse> {
  const res = structuredClone(
    appMocks.check_project_result as unknown as CheckProjectResponse
  );
  await runMockSteps(
    "check-1",
    ["check_state", "run_checks"],
    {
      run_checks: [
        "$ uv run pytest -q",
        "12 passed",
        "$ uv run ruff check .",
        "All checks passed!",
        "$ uv run ty check",
        "error: Argument is incorrect (src/shop/app.py:14)",
      ],
    },
    onEvent
  );
  return res;
}

export async function getMockProjectPrPreview(
  project: ProjectEntry
): Promise<ProjectPrPreviewResponse> {
  await delay(120);
  if (project.path.endsWith("/probelauf")) {
    return structuredClone(
      appMocks.project_pr_preview_blocked as unknown as ProjectPrPreviewResponse
    );
  }
  return structuredClone(
    appMocks.project_pr_preview as unknown as ProjectPrPreviewResponse
  );
}

export async function runMockCreatePullRequest(
  _project: ProjectEntry,
  payload: CreatePullRequestPayload,
  onEvent: (event: RunEvent) => void
): Promise<CreatePullRequestResponse> {
  await runMockSteps(
    "pr-1",
    ["check_state", "create_pr"],
    { create_pr: [`$ gh pr create --head rib-refit`, `Creating "${payload.title}"`] },
    onEvent
  );
  return structuredClone(
    appMocks.create_pull_request_result as unknown as CreatePullRequestResponse
  );
}

export async function runMockSaveProjectAsRecipe(
  existingRecipes: Preset[],
  name: string,
  templateRevision: string
): Promise<SaveProjectAsRecipeResponse | { error: { code: string } }> {
  await delay(120);
  const saved = saveMockRecipe(existingRecipes, name, templateRevision);
  if (!saved.ok) return { error: { code: saved.error.code } };
  return { recipe_id: saved.recipe_id, revision: saved.revision };
}

/** Self-update in the browser (contract 11.8): no install, only the steps. */
export async function mockDownloadAppUpdate(
  onProgress: (progress: { downloaded: number; total: number | null }) => void,
  fail = false
): Promise<string> {
  const total = 40_000_000;
  for (let step = 1; step <= 4; step += 1) {
    await new Promise((resolve) => setTimeout(resolve, 250));
    onProgress({ downloaded: (total / 4) * step, total });
  }
  if (fail) throw "update_download_failed";
  return "0.18.0";
}
