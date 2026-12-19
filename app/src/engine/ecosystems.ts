import type {
  AlwaysIncludedItem,
  Draft,
  Ecosystem,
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
  if (Boolean(draft.template_options.dockerfile)) return true;
  if (draft.catalog_packages.length > 0) return true;
  if (draft.extra_packages.length > 0) return true;
  if (draft.suggested_extra_packages.length > 0) return true;
  if (draft.docker_build) return true;
  if (draft.docker_push.length > 0) return true;
  if (draft.docker_hub_user.trim().length > 0) return true;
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
      dockerfile: false,
    },
    catalog_packages: [],
    extra_packages: [],
    suggested_extra_packages: [],
    docker_build: false,
    docker_push: [],
    docker_hub_user: "",
  };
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
    if (part === "python") {
      return clearPythonOnlyFields({
        ...draft,
        ecosystems: nextEcosystems,
      });
    }
    return {
      ...draft,
      ecosystems: nextEcosystems,
      template_options: {
        ...draft.template_options,
        frontend_framework: null,
      },
    };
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

  const base: Draft = {
    ...(rawRecord as unknown as Draft),
    ecosystems,
    apps_to_open: draft.apps_to_open.filter((a) => a !== "docker"),
    template_options: {
      ...draft.template_options,
      frontend_framework: feOn
        ? draft.template_options.frontend_framework || "react"
        : null,
    },
  };

  return pyOn ? base : clearPythonOnlyFields(base);
}
