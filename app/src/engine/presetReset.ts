import type { Draft } from "../types/contract";
import {
  hasBackendEcosystem,
  hasFrontendEcosystem,
  hasPythonEcosystem,
} from "./ecosystems";
import { deriveNamesFromRule } from "./mockBridge";

export function clearPresetFromDraft(draft: Draft, emptyDefaults: Draft): Draft {
  const pyOn = hasPythonEcosystem(draft);
  const backendOn = hasBackendEcosystem(draft);
  const feOn = hasFrontendEcosystem(draft);
  const hasAnyPart = backendOn || feOn;
  const hasDockerIntention =
    hasAnyPart &&
    (draft.docker_build ||
      (Array.isArray(draft.docker_push) && draft.docker_push.length > 0));
  const nextTemplateOptions = structuredClone(emptyDefaults.template_options);
  nextTemplateOptions.python_version = pyOn
    ? emptyDefaults.template_options.python_version
    : null;
  nextTemplateOptions.frontend_framework = feOn
    ? draft.template_options.frontend_framework || "react"
    : null;
  nextTemplateOptions.frontend_addons = [];
  if (hasDockerIntention) {
    nextTemplateOptions.dockerfile = true;
  }
  return {
    ...draft,
    based_on_preset: null,
    template_options: nextTemplateOptions,
    catalog_packages: backendOn ? [...emptyDefaults.catalog_packages] : [],
    frontend_catalog_packages: feOn
      ? [...(emptyDefaults.frontend_catalog_packages ?? [])]
      : [],
    folders: [...emptyDefaults.folders],
  };
}

export function resetAllDraftOptions(draft: Draft, emptyDefaults: Draft): Draft {
  const next = structuredClone(emptyDefaults);
  const repoName = draft.project_name.trim()
    ? deriveNamesFromRule(draft.project_name).repo_name
    : "";
  return {
    ...next,
    project_name: draft.project_name,
    readme_intro: draft.readme_intro,
    github: {
      ...next.github,
      repo_name: repoName,
    },
  };
}
