import type {
  AlwaysIncludedItem,
  Draft,
  Ecosystem,
  FrontendAddon,
  OptionsResponse,
  Preset,
} from "../types/contract";

const ECOSYSTEM_ORDER: Ecosystem[] = ["python", "frontend"];

export function normalizeEcosystems(
  raw: unknown,
  legacyEcosystem?: unknown
): Ecosystem[] {
  const found = new Set<Ecosystem>();
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (item === "python" || item === "frontend") {
        found.add(item);
      }
    }
    return ECOSYSTEM_ORDER.filter((e) => found.has(e));
  }
  if (legacyEcosystem === "python" || legacyEcosystem === "frontend") {
    return [legacyEcosystem];
  }
  return [];
}

export function canSendDraftToEngine(
  draftOrEcosystems: Pick<Draft, "ecosystems"> | Ecosystem[]
): boolean {
  const list = Array.isArray(draftOrEcosystems)
    ? draftOrEcosystems
    : draftOrEcosystems.ecosystems;
  return list.length > 0;
}

export function hasPythonEcosystem(
  draftOrEcosystems: Pick<Draft, "ecosystems"> | Ecosystem[]
): boolean {
  const list = Array.isArray(draftOrEcosystems)
    ? draftOrEcosystems
    : draftOrEcosystems.ecosystems;
  return list.includes("python");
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

export function hasAnyPythonOnlySelection(draft: Draft): boolean {
  if ((draft.template_options.addons?.length ?? 0) > 0) return true;
  if (Boolean(draft.template_options.precommit)) return true;
  if (draft.catalog_packages.length > 0) return true;
  if (draft.extra_packages.length > 0) return true;
  if (draft.suggested_extra_packages.length > 0) return true;
  return false;
}

export function clearPythonOnlyFields(draft: Draft): Draft {
  return {
    ...draft,
    template_options: {
      ...draft.template_options,
      python_version: null,
      addons: [],
      precommit: false,
    },
    catalog_packages: [],
    extra_packages: [],
    suggested_extra_packages: [],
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
  availableFrontendAddons: FrontendAddon[]
): Draft {
  const nextAddons = filterValidFrontendAddonIds(
    draft.template_options.frontend_addons,
    nextFramework,
    availableFrontendAddons
  );
  return {
    ...draft,
    template_options: {
      ...draft.template_options,
      frontend_framework: nextFramework,
      frontend_addons: nextAddons,
    },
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
    const nextEcosystems = current.filter((e) => e !== part);
    let nextDraft: Draft;
    if (part === "python") {
      nextDraft = clearPythonOnlyFields({
        ...draft,
        ecosystems: nextEcosystems,
      });
    } else {
      nextDraft = {
        ...draft,
        ecosystems: nextEcosystems,
        template_options: {
          ...draft.template_options,
          frontend_framework: null,
          frontend_addons: [],
        },
      };
    }
    return nextEcosystems.length === 0 ? clearDockerFields(nextDraft) : nextDraft;
  }

  const nextEcosystems = ECOSYSTEM_ORDER.filter(
    (e) => current.includes(e) || e === part
  );
  if (part === "python") {
    return {
      ...draft,
      ecosystems: nextEcosystems,
      template_options: {
        ...draft.template_options,
        python_version:
          (typeof draft.template_options.python_version === "string" &&
            draft.template_options.python_version.trim()) ||
          defaultPythonVersion,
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
  const feOn = ecosystems.includes("frontend");

  const rawFrontendAddons = Array.isArray(draft.template_options.frontend_addons)
    ? Array.from(new Set(draft.template_options.frontend_addons))
    : [];

  const base: Draft = {
    ...(rawRecord as unknown as Draft),
    ecosystems,
    apps_to_open: draft.apps_to_open.filter((a) => a !== "docker"),
    template_options: {
      ...draft.template_options,
      frontend_framework: feOn
        ? draft.template_options.frontend_framework || "react"
        : null,
      frontend_addons: feOn ? rawFrontendAddons : [],
    },
  };

  const afterPython = pyOn ? base : clearPythonOnlyFields(base);
  return ecosystems.length === 0 ? clearDockerFields(afterPython) : afterPython;
}
