import type {
  AddOn,
  AlwaysIncludedItem,
  CatalogPackage,
  Draft,
  Ecosystem,
  FrontendAddon,
  OptionsResponse,
  Preset,
} from "../types/contract";

export type BackendEcosystem =
  | "python"
  | "node"
  | "rust"
  | "go"
  | "java"
  | "kotlin";

export const ECOSYSTEM_ORDER: readonly Ecosystem[] = [
  "python",
  "node",
  "rust",
  "go",
  "java",
  "kotlin",
  "frontend",
  "desktop",
];

export const BACKEND_ECOSYSTEMS: readonly BackendEcosystem[] = [
  "python",
  "node",
  "rust",
  "go",
  "java",
  "kotlin",
];

export function isBackendEcosystem(
  part: Ecosystem
): part is BackendEcosystem {
  return BACKEND_ECOSYSTEMS.includes(part as BackendEcosystem);
}

export function normalizeEcosystems(
  raw: unknown,
  legacyEcosystem?: unknown
): Ecosystem[] {
  const found = new Set<Ecosystem>();
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (
        item === "python" ||
        item === "node" ||
        item === "rust" ||
        item === "go" ||
        item === "java" ||
        item === "kotlin" ||
        item === "frontend" ||
        item === "desktop"
      ) {
        found.add(item);
      }
    }
    let keptBackend: BackendEcosystem | null = null;
    for (const b of BACKEND_ECOSYSTEMS) {
      if (found.has(b)) {
        if (keptBackend === null) {
          keptBackend = b;
        } else {
          found.delete(b);
        }
      }
    }
    if (!found.has("frontend")) {
      found.delete("desktop");
    }
    return ECOSYSTEM_ORDER.filter((e) => found.has(e));
  }
  if (
    legacyEcosystem === "python" ||
    legacyEcosystem === "node" ||
    legacyEcosystem === "rust" ||
    legacyEcosystem === "go" ||
    legacyEcosystem === "java" ||
    legacyEcosystem === "kotlin" ||
    legacyEcosystem === "frontend"
  ) {
    return [legacyEcosystem];
  }
  return [];
}

const DESKTOP_IDENTIFIER_PART_RE = /^[a-z](?:[a-z0-9-]*[a-z0-9])?$/;

export function isValidDesktopIdentifier(
  value: string | null | undefined
): boolean {
  if (value === null || value === undefined) return true;
  const trimmed = value.trim();
  if (trimmed.length === 0) return true;
  if (trimmed.length > 100) return false;
  if (trimmed === "com.tauri.dev") return false;
  const parts = trimmed.split(".");
  if (parts.length < 2) return false;
  return parts.every((part) => DESKTOP_IDENTIFIER_PART_RE.test(part));
}

export function normalizeDesktopIdentifierForEngine(
  value: string | null | undefined
): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function deriveDesktopIdentifier(projectName: string): string {
  const raw = projectName
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (!raw) return "";
  const slug = /^[a-z]/.test(raw) ? raw : `app-${raw}`;
  const candidate = `com.example.${slug}`;
  return isValidDesktopIdentifier(candidate) ? candidate : "";
}

export function canSendDraftToEngine(
  draftOrEcosystems:
    | Pick<Draft, "ecosystems" | "template_options">
    | Pick<Draft, "ecosystems">
    | Ecosystem[]
): boolean {
  const list = Array.isArray(draftOrEcosystems)
    ? draftOrEcosystems
    : draftOrEcosystems.ecosystems;
  if (list.length === 0) return false;
  if (
    !Array.isArray(draftOrEcosystems) &&
    "template_options" in draftOrEcosystems &&
    list.includes("desktop")
  ) {
    if (
      !isValidDesktopIdentifier(
        draftOrEcosystems.template_options?.desktop_identifier
      )
    ) {
      return false;
    }
  }
  return true;
}

export function hasDesktopEcosystem(
  draftOrEcosystems: Pick<Draft, "ecosystems"> | Ecosystem[]
): boolean {
  const list = Array.isArray(draftOrEcosystems)
    ? draftOrEcosystems
    : draftOrEcosystems.ecosystems;
  return list.includes("desktop");
}

export function canSelectDesktopEcosystem(
  draftOrEcosystems: Pick<Draft, "ecosystems"> | Ecosystem[]
): boolean {
  return hasFrontendEcosystem(draftOrEcosystems);
}

export function hasPythonEcosystem(
  draftOrEcosystems: Pick<Draft, "ecosystems"> | Ecosystem[]
): boolean {
  const list = Array.isArray(draftOrEcosystems)
    ? draftOrEcosystems
    : draftOrEcosystems.ecosystems;
  return list.includes("python");
}

export function hasNodeEcosystem(
  draftOrEcosystems: Pick<Draft, "ecosystems"> | Ecosystem[]
): boolean {
  const list = Array.isArray(draftOrEcosystems)
    ? draftOrEcosystems
    : draftOrEcosystems.ecosystems;
  return list.includes("node");
}

export function hasRustEcosystem(
  draftOrEcosystems: Pick<Draft, "ecosystems"> | Ecosystem[]
): boolean {
  const list = Array.isArray(draftOrEcosystems)
    ? draftOrEcosystems
    : draftOrEcosystems.ecosystems;
  return list.includes("rust");
}

export function hasGoEcosystem(
  draftOrEcosystems: Pick<Draft, "ecosystems"> | Ecosystem[]
): boolean {
  const list = Array.isArray(draftOrEcosystems)
    ? draftOrEcosystems
    : draftOrEcosystems.ecosystems;
  return list.includes("go");
}

export function hasJavaEcosystem(
  draftOrEcosystems: Pick<Draft, "ecosystems"> | Ecosystem[]
): boolean {
  const list = Array.isArray(draftOrEcosystems)
    ? draftOrEcosystems
    : draftOrEcosystems.ecosystems;
  return list.includes("java");
}

export function hasKotlinEcosystem(
  draftOrEcosystems: Pick<Draft, "ecosystems"> | Ecosystem[]
): boolean {
  const list = Array.isArray(draftOrEcosystems)
    ? draftOrEcosystems
    : draftOrEcosystems.ecosystems;
  return list.includes("kotlin");
}

export type CiHintSpec =
  | {
      kind: "both";
      templateKey: "sec2.optCiHintBackendAndFrontend";
      checksKey: `sec2.optCiChecks.${BackendEcosystem}`;
    }
  | {
      kind: "backend";
      templateKey: "sec2.optCiHintBackend";
      checksKey: `sec2.optCiChecks.${BackendEcosystem}`;
    }
  | {
      kind: "frontend";
      templateKey: "sec2.optCiHintFrontend";
      checksKey: null;
    };

export function getCiHintSpec(
  activeBackend: BackendEcosystem | null,
  frontendEnabled: boolean
): CiHintSpec {
  if (activeBackend && frontendEnabled) {
    return {
      kind: "both",
      templateKey: "sec2.optCiHintBackendAndFrontend",
      checksKey: `sec2.optCiChecks.${activeBackend}`,
    };
  }
  if (activeBackend) {
    return {
      kind: "backend",
      templateKey: "sec2.optCiHintBackend",
      checksKey: `sec2.optCiChecks.${activeBackend}`,
    };
  }
  return {
    kind: "frontend",
    templateKey: "sec2.optCiHintFrontend",
    checksKey: null,
  };
}

export function hasBackendEcosystem(
  draftOrEcosystems: Pick<Draft, "ecosystems"> | Ecosystem[]
): boolean {
  const list = Array.isArray(draftOrEcosystems)
    ? draftOrEcosystems
    : draftOrEcosystems.ecosystems;
  return BACKEND_ECOSYSTEMS.some((b) => list.includes(b));
}

export function getActiveBackend(
  draftOrEcosystems: Pick<Draft, "ecosystems"> | Ecosystem[]
): BackendEcosystem | null {
  const list = Array.isArray(draftOrEcosystems)
    ? draftOrEcosystems
    : draftOrEcosystems.ecosystems;
  for (const b of BACKEND_ECOSYSTEMS) {
    if (list.includes(b)) return b;
  }
  return null;
}

export function filterAddonsForBackend(
  addons: readonly AddOn[],
  backend: BackendEcosystem | null
): AddOn[] {
  if (!backend) return [];
  return addons.filter((a) => a.ecosystem === backend);
}

export function filterCatalogForBackend(
  catalog: readonly CatalogPackage[],
  backend: BackendEcosystem | null
): CatalogPackage[] {
  if (!backend) return [];
  return catalog.filter((pkg) => (pkg.ecosystem ?? "python") === backend);
}

export function filterFrontendCatalogForFramework(
  catalog: readonly CatalogPackage[],
  frameworkId: string | null | undefined
): CatalogPackage[] {
  if (!frameworkId) return [];
  return catalog.filter((pkg) => {
    if (pkg.ecosystem !== "frontend") return false;
    if (!Array.isArray(pkg.frameworks) || pkg.frameworks.length === 0) {
      return false;
    }
    return pkg.frameworks.includes(frameworkId);
  });
}

export function filterValidFrontendCatalogPackageIds(
  packageIds: readonly string[] | null | undefined,
  frameworkId: string | null | undefined,
  catalog: readonly CatalogPackage[]
): string[] {
  if (!frameworkId || !Array.isArray(packageIds) || packageIds.length === 0) {
    return [];
  }
  const allowed = new Set(
    filterFrontendCatalogForFramework(catalog, frameworkId).map((pkg) => pkg.id)
  );
  return Array.from(new Set(packageIds)).filter((id) => allowed.has(id));
}

export function hasFrontendPackages(
  draft: Pick<Draft, "frontend_catalog_packages" | "frontend_extra_packages">
): boolean {
  return (
    (draft.frontend_catalog_packages?.length ?? 0) > 0 ||
    (draft.frontend_extra_packages?.length ?? 0) > 0
  );
}

export function filterValidCatalogPackageIds(
  packageIds: readonly string[] | null | undefined,
  backend: BackendEcosystem | null,
  catalog: readonly CatalogPackage[]
): string[] {
  if (!backend || !Array.isArray(packageIds) || packageIds.length === 0) {
    return [];
  }
  const allowed = new Set(
    filterCatalogForBackend(catalog, backend).map((pkg) => pkg.id)
  );
  return Array.from(new Set(packageIds)).filter((id) => allowed.has(id));
}

export function filterValidBackendAddonIds(
  addonIds: string[] | null | undefined,
  backend: BackendEcosystem | null,
  availableAddons: readonly AddOn[]
): string[] {
  if (!backend || !Array.isArray(addonIds) || addonIds.length === 0) {
    return [];
  }
  const allowed = new Set(
    filterAddonsForBackend(availableAddons, backend).map((a) => a.id)
  );
  return Array.from(new Set(addonIds)).filter((id) => allowed.has(id));
}

export function hasFrontendEcosystem(
  draftOrEcosystems: Pick<Draft, "ecosystems"> | Ecosystem[]
): boolean {
  const list = Array.isArray(draftOrEcosystems)
    ? draftOrEcosystems
    : draftOrEcosystems.ecosystems;
  return list.includes("frontend");
}

export function getDefaultFrontendFramework(options?: OptionsResponse): string {
  const fromDefaults = options?.defaults?.frontend_framework;
  if (typeof fromDefaults === "string" && fromDefaults.trim().length > 0) {
    return fromDefaults;
  }
  const first = options?.frontend_frameworks?.[0]?.id;
  return first || "react";
}

export function hasNonAutoPackages(
  draft: Pick<
    Draft,
    | "catalog_packages"
    | "extra_packages"
    | "suggested_extra_packages"
    | "template_options"
  >,
  allAddons?: readonly AddOn[]
): boolean {
  const activeAddons = draft.template_options.addons ?? [];
  const autoIds = new Set(
    (allAddons ?? [])
      .filter((a) => activeAddons.includes(a.id))
      .flatMap((a) => a.auto_packages ?? [])
  );
  if (draft.catalog_packages.some((id) => !autoIds.has(id))) return true;
  if (draft.extra_packages.length > 0) return true;
  if (draft.suggested_extra_packages.length > 0) return true;
  return false;
}

export function hasAnyPythonOnlySelection(
  draft: Draft,
  allAddons?: readonly AddOn[]
): boolean {
  if ((draft.template_options.addons?.length ?? 0) > 0) return true;
  if (hasNonAutoPackages(draft, allAddons)) return true;
  return false;
}

/** Unchecking a Node, Rust or Go backend: ask first if add-ons or packages would be lost. */
export function backendRemovalLosesSelection(
  draft: Draft,
  allAddons?: readonly AddOn[]
): boolean {
  return (
    (draft.template_options.addons?.length ?? 0) > 0 ||
    hasNonAutoPackages(draft, allAddons)
  );
}

export type BackendSwitchConfirmation =
  | { confirm: false }
  | {
      confirm: true;
      from: BackendEcosystem;
      target: BackendEcosystem;
      clearUnfitPreset: boolean;
      losesPythonSelection: boolean;
      losesNodeSelection: boolean;
      losesBackendAddons: boolean;
      losesBackendPackages: boolean;
    };

export function getBackendSwitchConfirmation(
  draft: Draft,
  targetBackend: BackendEcosystem,
  activePreset: Preset | null | undefined,
  allAddons?: readonly AddOn[]
): BackendSwitchConfirmation {
  const current = normalizeEcosystems(draft.ecosystems);
  if (current.includes(targetBackend)) return { confirm: false };
  const currentBackend = getActiveBackend(current);
  if (!currentBackend) return { confirm: false };

  const nextEcosystems = ECOSYSTEM_ORDER.filter(
    (e) => e === targetBackend || (!isBackendEcosystem(e) && current.includes(e))
  );
  const clearUnfitPreset = Boolean(
    activePreset && !presetFitsEcosystems(activePreset, nextEcosystems)
  );
  const losesPythonSelection =
    currentBackend === "python" && hasAnyPythonOnlySelection(draft, allAddons);
  const losesBackendAddons =
    currentBackend !== "python" &&
    (draft.template_options.addons?.length ?? 0) > 0;
  const losesBackendPackages =
    currentBackend !== "python" && hasNonAutoPackages(draft, allAddons);
  const losesNodeSelection =
    currentBackend === "node" && (losesBackendAddons || losesBackendPackages);

  if (
    clearUnfitPreset ||
    losesPythonSelection ||
    losesBackendAddons ||
    losesBackendPackages
  ) {
    return {
      confirm: true,
      from: currentBackend,
      target: targetBackend,
      clearUnfitPreset,
      losesPythonSelection,
      losesNodeSelection,
      losesBackendAddons,
      losesBackendPackages,
    };
  }
  return { confirm: false };
}

export function clearPythonOnlyFields(
  draft: Draft,
  clearAddons = true,
  clearPackages = clearAddons
): Draft {
  return {
    ...draft,
    template_options: {
      ...draft.template_options,
      python_version: null,
      addons: clearAddons ? [] : draft.template_options.addons,
    },
    catalog_packages: clearPackages ? [] : draft.catalog_packages,
    extra_packages: clearPackages ? [] : draft.extra_packages,
    suggested_extra_packages: clearPackages
      ? []
      : draft.suggested_extra_packages,
  };
}

export function clearDockerFields(draft: Draft): Draft {
  return {
    ...draft,
    template_options: {
      ...draft.template_options,
      dockerfile: false,
    },
    docker_build: false,
    docker_push: [],
    docker_hub_user: "",
  };
}

export const PLAYWRIGHT_ADDON_ID = "playwright";

export function hasPlaywrightAddon(
  draft: Pick<Draft, "ecosystems" | "template_options">
): boolean {
  return (
    hasFrontendEcosystem(draft) &&
    Array.isArray(draft.template_options.frontend_addons) &&
    draft.template_options.frontend_addons.includes(PLAYWRIGHT_ADDON_ID)
  );
}

export function filterFrontendAddonsForFramework(
  addons: FrontendAddon[],
  frameworkId: string | null | undefined
): FrontendAddon[] {
  if (!frameworkId) return [];
  return addons.filter(
    (a) => Array.isArray(a.frameworks) && a.frameworks.includes(frameworkId)
  );
}

export function filterValidFrontendAddonIds(
  addonIds: string[] | null | undefined,
  frameworkId: string | null | undefined,
  availableFrontendAddons: FrontendAddon[]
): string[] {
  if (!frameworkId || !Array.isArray(addonIds) || addonIds.length === 0) {
    return [];
  }
  const allowedIds = new Set(
    filterFrontendAddonsForFramework(availableFrontendAddons, frameworkId).map(
      (a) => a.id
    )
  );
  return Array.from(new Set(addonIds)).filter((id) => allowedIds.has(id));
}

export function changeFrontendFrameworkInDraft(
  draft: Draft,
  nextFramework: string,
  availableFrontendAddons: FrontendAddon[],
  catalog?: readonly CatalogPackage[]
): Draft {
  const nextAddons = filterValidFrontendAddonIds(
    draft.template_options.frontend_addons,
    nextFramework,
    availableFrontendAddons
  );
  const nextFrontendCatalog =
    Array.isArray(catalog) && catalog.length > 0
      ? filterValidFrontendCatalogPackageIds(
          draft.frontend_catalog_packages,
          nextFramework,
          catalog
        )
      : [...(draft.frontend_catalog_packages ?? [])];
  return {
    ...draft,
    template_options: {
      ...draft.template_options,
      frontend_framework: nextFramework,
      frontend_addons: nextAddons,
    },
    frontend_catalog_packages: nextFrontendCatalog,
  };
}

function parseSemverTuple(v: string): [number, number, number] | null {
  const m = v.trim().match(/^(\d+)\.(\d+)(?:\.(\d+))?/);
  if (!m) return null;
  return [Number(m[1]), Number(m[2]), Number(m[3] ?? "0")];
}

export function getEffectiveNodeMin(
  frameworkNodeMin: string | null | undefined,
  selectedAddonIds: string[] | null | undefined,
  availableFrontendAddons: FrontendAddon[]
): string | null {
  const candidates: string[] = [];
  if (typeof frameworkNodeMin === "string" && frameworkNodeMin.trim()) {
    candidates.push(frameworkNodeMin.trim());
  }
  if (Array.isArray(selectedAddonIds) && selectedAddonIds.length > 0) {
    for (const addon of availableFrontendAddons) {
      if (
        selectedAddonIds.includes(addon.id) &&
        typeof addon.node_min === "string" &&
        addon.node_min.trim()
      ) {
        candidates.push(addon.node_min.trim());
      }
    }
  }
  if (candidates.length === 0) return null;
  let best = candidates[0];
  let bestTuple = parseSemverTuple(best);
  for (let i = 1; i < candidates.length; i += 1) {
    const cur = candidates[i];
    const curTuple = parseSemverTuple(cur);
    if (!curTuple) continue;
    if (
      !bestTuple ||
      curTuple[0] > bestTuple[0] ||
      (curTuple[0] === bestTuple[0] && curTuple[1] > bestTuple[1]) ||
      (curTuple[0] === bestTuple[0] &&
        curTuple[1] === bestTuple[1] &&
        curTuple[2] > bestTuple[2])
    ) {
      best = cur;
      bestTuple = curTuple;
    }
  }
  return best;
}

export function formatNodeMinDisplay(nodeMin: string | null | undefined): string {
  if (!nodeMin || !nodeMin.trim()) return "";
  const trimmed = nodeMin.trim();
  const parts = trimmed.split(".");
  if (parts.length === 3 && parts[2] === "0") {
    return `${parts[0]}.${parts[1]}`;
  }
  return trimmed;
}

export function toggleEcosystemInDraft(
  draft: Draft,
  part: Ecosystem,
  defaultPythonVersion: string,
  defaultFramework: string
): Draft {
  const current = normalizeEcosystems(draft.ecosystems);
  const isCurrentlyOn = current.includes(part);

  if (isCurrentlyOn) {
    const nextEcosystems =
      part === "frontend"
        ? current.filter((e) => e !== "frontend" && e !== "desktop")
        : current.filter((e) => e !== part);
    let nextDraft: Draft;
    if (part === "python") {
      nextDraft = clearPythonOnlyFields(
        {
          ...draft,
          ecosystems: nextEcosystems,
          template_options: {
            ...draft.template_options,
            postgres: false,
            sqlite: false,
          },
        },
        true
      );
    } else if (isBackendEcosystem(part)) {
      nextDraft = {
        ...draft,
        ecosystems: nextEcosystems,
        template_options: {
          ...draft.template_options,
          addons: [],
          postgres: false,
          sqlite: false,
        },
        catalog_packages: [],
        extra_packages: [],
        suggested_extra_packages: [],
      };
    } else if (part === "frontend") {
      nextDraft = {
        ...draft,
        ecosystems: nextEcosystems,
        template_options: {
          ...draft.template_options,
          frontend_framework: null,
          frontend_addons: [],
          desktop_identifier: null,
        },
        frontend_catalog_packages: [],
        frontend_extra_packages: [],
      };
    } else {
      nextDraft = {
        ...draft,
        ecosystems: nextEcosystems,
        template_options: {
          ...draft.template_options,
          desktop_identifier: null,
        },
      };
    }
    return nextEcosystems.length === 0 ? clearDockerFields(nextDraft) : nextDraft;
  }

  // Desktop requires Frontend to be selected first
  if (part === "desktop" && !current.includes("frontend")) {
    return draft;
  }

  const baseCurrent = isBackendEcosystem(part)
    ? current.filter((e) => !isBackendEcosystem(e))
    : current;
  const switchingBackend =
    isBackendEcosystem(part) && current.some((e) => isBackendEcosystem(e));
  const nextEcosystems = ECOSYSTEM_ORDER.filter(
    (e) => baseCurrent.includes(e) || e === part
  );
  if (part === "python") {
    return {
      ...draft,
      ecosystems: nextEcosystems,
      template_options: {
        ...draft.template_options,
        addons: switchingBackend ? [] : draft.template_options.addons,
        python_version:
          (typeof draft.template_options.python_version === "string" &&
            draft.template_options.python_version.trim()) ||
          defaultPythonVersion,
      },
      catalog_packages: switchingBackend ? [] : draft.catalog_packages,
      extra_packages: switchingBackend ? [] : draft.extra_packages,
      suggested_extra_packages: switchingBackend
        ? []
        : draft.suggested_extra_packages,
    };
  }
  if (isBackendEcosystem(part)) {
    return clearPythonOnlyFields(
      {
        ...draft,
        ecosystems: nextEcosystems,
      },
      true
    );
  }
  if (part === "desktop") {
    return {
      ...draft,
      ecosystems: nextEcosystems,
      template_options: {
        ...draft.template_options,
        desktop_identifier: normalizeDesktopIdentifierForEngine(
          draft.template_options.desktop_identifier
        ),
      },
    };
  }
  return {
    ...draft,
    ecosystems: nextEcosystems,
    template_options: {
      ...draft.template_options,
      frontend_framework:
        draft.template_options.frontend_framework || defaultFramework,
      frontend_addons: Array.isArray(draft.template_options.frontend_addons)
        ? [...draft.template_options.frontend_addons]
        : [],
    },
  };
}

export function getPresetEcosystems(preset: Preset): Ecosystem[] {
  const normalized = normalizeEcosystems(preset.settings?.ecosystems);
  return normalized.length > 0 ? normalized : ["python"];
}

export function presetFitsEcosystems(
  preset: Preset,
  draftEcosystems: Ecosystem[]
): boolean {
  const normalizedDraft = normalizeEcosystems(draftEcosystems);
  if (normalizedDraft.length === 0) return true;
  const presetEcosystems = getPresetEcosystems(preset);
  return presetEcosystems.every((e) => normalizedDraft.includes(e));
}

export function filterPresetsForEcosystems(
  presets: Preset[],
  draftEcosystems: Ecosystem[]
): Preset[] {
  const normalizedDraft = normalizeEcosystems(draftEcosystems);
  if (normalizedDraft.length === 0) return presets;
  return presets.filter((p) => presetFitsEcosystems(p, normalizedDraft));
}

export function filterAlwaysIncludedForEcosystems(
  items: AlwaysIncludedItem[],
  draftEcosystems: Ecosystem[]
): AlwaysIncludedItem[] {
  const normalizedDraft = normalizeEcosystems(draftEcosystems);
  if (normalizedDraft.length === 0) return [];
  return items.filter((item) => {
    const parts =
      Array.isArray(item.parts) && item.parts.length > 0
        ? item.parts
        : (["python"] as Ecosystem[]);
    return parts.some((part) => normalizedDraft.includes(part));
  });
}

export function sanitizeDraftForEngine(draft: Draft): Draft {
  const rawRecord = { ...draft } as Record<string, unknown>;
  delete rawRecord.ecosystem;
  const ecosystems = normalizeEcosystems(draft.ecosystems);
  const pyOn = ecosystems.includes("python");
  const otherBackendOn = BACKEND_ECOSYSTEMS.some(
    (b) => b !== "python" && ecosystems.includes(b)
  );
  const feOn = ecosystems.includes("frontend");
  const desktopOn = feOn && ecosystems.includes("desktop");

  const rawFrontendAddons = Array.isArray(draft.template_options.frontend_addons)
    ? Array.from(new Set(draft.template_options.frontend_addons))
    : [];
  const rawFrontendCatalog = Array.isArray(draft.frontend_catalog_packages)
    ? Array.from(new Set(draft.frontend_catalog_packages))
    : [];
  const rawFrontendExtra = Array.isArray(draft.frontend_extra_packages)
    ? Array.from(new Set(draft.frontend_extra_packages))
    : [];

  const base: Draft = {
    ...(rawRecord as unknown as Draft),
    ecosystems,
    apps_to_open: draft.apps_to_open.filter((a) => a !== "docker"),
    frontend_catalog_packages: feOn ? rawFrontendCatalog : [],
    frontend_extra_packages: feOn ? rawFrontendExtra : [],
    template_options: {
      ...draft.template_options,
      dependabot: Boolean(draft.template_options.dependabot),
      postgres:
        (pyOn || otherBackendOn) && Boolean(draft.template_options.postgres),
      sqlite:
        (pyOn || otherBackendOn) && Boolean(draft.template_options.sqlite),
      frontend_framework: feOn
        ? draft.template_options.frontend_framework || "react"
        : null,
      frontend_addons: feOn ? rawFrontendAddons : [],
      desktop_identifier: desktopOn
        ? normalizeDesktopIdentifierForEngine(
            draft.template_options.desktop_identifier
          )
        : null,
    },
  };

  const afterPython = pyOn
    ? base
    : clearPythonOnlyFields(base, !otherBackendOn);
  return ecosystems.length === 0 ? clearDockerFields(afterPython) : afterPython;
}

const SAFE_SHELL_PATH_RE = /^[A-Za-z0-9_./~-]+$/;

export function quoteShellPath(rawPath: string): string {
  if (SAFE_SHELL_PATH_RE.test(rawPath)) {
    return rawPath;
  }
  if (rawPath.startsWith("~/")) {
    const rest = rawPath.slice(2);
    return `~/'${rest.replace(/'/g, "'\\''")}'`;
  }
  return `'${rawPath.replace(/'/g, "'\\''")}'`;
}

export function buildDesktopStartCommand(
  projectPath: string,
  hasBackend: boolean
): string {
  const clean = projectPath.replace(/\/+$/, "");
  const folder = hasBackend ? `${clean}/frontend` : clean;
  return `cd ${quoteShellPath(folder)} && npm run tauri dev`;
}

export function buildPostgresStartCommand(projectPath: string): string {
  const clean = projectPath.replace(/\/+$/, "");
  return `cd ${quoteShellPath(clean)} && docker compose up -d`;
}

/**
 * After a completed run, keeps all equipment/options/settings while clearing
 * per-project fields (name, readme_intro, desktop_identifier, repo_name, github.description)
 * so "New project with these settings" starts clean without triggering target.exists.
 */
export function resetDraftForNextProject(draft: Draft): Draft {
  return {
    ...structuredClone(draft),
    project_name: "",
    readme_intro: "",
    template_options: {
      ...structuredClone(draft.template_options),
      desktop_identifier: null,
    },
    github: {
      ...draft.github,
      repo_name: "",
      description: "",
      license: null,
    },
  };
}
