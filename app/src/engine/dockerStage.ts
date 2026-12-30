import type { DockerPushTarget, Draft, LicenseOption } from "../types/contract";

export type DockerStage = "none" | "file" | "build" | "push";

export function deriveDockerStage(
  draft: Pick<Draft, "template_options" | "docker_build" | "docker_push">
): DockerStage {
  if (Array.isArray(draft.docker_push) && draft.docker_push.length > 0) {
    return "push";
  }
  if (draft.docker_build) {
    return "build";
  }
  if (draft.template_options.dockerfile) {
    return "file";
  }
  return "none";
}

export function applyDockerStage(draft: Draft, stage: DockerStage): Draft {
  if (stage === "none") {
    return {
      ...draft,
      template_options: { ...draft.template_options, dockerfile: false },
      docker_build: false,
      docker_push: [],
    };
  }
  if (stage === "file") {
    return {
      ...draft,
      template_options: { ...draft.template_options, dockerfile: true },
      docker_build: false,
      docker_push: [],
    };
  }
  if (stage === "build") {
    return {
      ...draft,
      template_options: { ...draft.template_options, dockerfile: true },
      docker_build: true,
      docker_push: [],
    };
  }
  // stage === "push"
  const validExisting = draft.docker_push.filter(
    (t) => t === "dockerhub" || (t === "ghcr" && draft.github.create)
  );
  const nextPush: DockerPushTarget[] =
    validExisting.length > 0
      ? validExisting
      : draft.github.create
        ? ["ghcr"]
        : ["dockerhub"];
  return {
    ...draft,
    template_options: { ...draft.template_options, dockerfile: true },
    docker_build: true,
    docker_push: nextPush,
  };
}

export function toggleDockerPushTarget(
  draft: Draft,
  target: DockerPushTarget,
  enabled: boolean
): Draft {
  const nextSet = new Set<DockerPushTarget>(draft.docker_push);
  if (enabled) {
    nextSet.add(target);
  } else {
    nextSet.delete(target);
  }
  const ordered: DockerPushTarget[] = [];
  if (nextSet.has("ghcr")) ordered.push("ghcr");
  if (nextSet.has("dockerhub")) ordered.push("dockerhub");
  return {
    ...draft,
    template_options: { ...draft.template_options, dockerfile: true },
    docker_build: true,
    docker_push: ordered,
  };
}

export function applyGithubCreateToDraft(draft: Draft, create: boolean): Draft {
  return {
    ...draft,
    github: { ...draft.github, create },
    docker_push: create
      ? draft.docker_push
      : draft.docker_push.filter((t) => t !== "ghcr"),
  };
}

export function isLicenseChoiceRequired(
  github: Pick<Draft["github"], "create" | "visibility">
): boolean {
  return Boolean(github.create && github.visibility === "public");
}

export function getLicenseSelectValue(
  license: LicenseOption,
  requiresChoice: boolean
): string {
  if (requiresChoice) {
    return license ?? "";
  }
  if (license === null || license === "none") {
    return "";
  }
  return license;
}

export function parseLicenseSelectValue(raw: string): LicenseOption {
  if (
    raw === "MIT" ||
    raw === "Apache-2.0" ||
    raw === "GPL-3.0" ||
    raw === "none"
  ) {
    return raw;
  }
  return null;
}
