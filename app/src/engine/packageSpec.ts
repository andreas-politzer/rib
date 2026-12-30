import type { CatalogPackage } from "../types/contract";
import type { BackendEcosystem } from "./ecosystems";

const PYTHON_SPEC_SPLIT_RE = /[[\]<>=!~]/;

const NODE_EXTRA_PKG_RE =
  /^(@[a-z0-9~][a-z0-9._~-]*\/)?[a-z0-9~][a-z0-9._~-]*(@[\^~]?[0-9][0-9A-Za-z.+-]*)?$/;
const RUST_EXTRA_PKG_RE =
  /^[A-Za-z][A-Za-z0-9_-]{0,63}(@[\^~=]?[0-9][0-9A-Za-z.+-]*)?$/;
const GO_EXTRA_PKG_RE =
  /^[a-z0-9][a-z0-9.-]*\.[a-z]{2,}(\/[A-Za-z0-9._~-]+)+(@v[0-9][0-9A-Za-z.+-]*)?$/;
const JVM_EXTRA_PKG_RE =
  /^[A-Za-z][A-Za-z0-9_-]*(\.[A-Za-z0-9_-]+)*:[A-Za-z0-9][A-Za-z0-9_.-]*(:[0-9][0-9A-Za-z.+-]*)?$/;

export function isLightValidPythonPackage(spec: string): boolean {
  if (!spec || /\s/.test(spec)) return false;
  const lower = spec.toLowerCase();
  if (
    lower.startsWith("http://") ||
    lower.startsWith("https://") ||
    lower.startsWith("git+") ||
    lower.startsWith("--") ||
    lower.includes("://")
  ) {
    return false;
  }
  return true;
}

export function validateExtraPackageSpec(
  raw: string,
  backend: BackendEcosystem = "python"
): boolean {
  const spec = raw.trim();
  if (!spec || /\s/.test(spec)) return false;
  switch (backend) {
    case "python":
      return isLightValidPythonPackage(spec);
    case "node":
      return NODE_EXTRA_PKG_RE.test(spec);
    case "rust":
      return RUST_EXTRA_PKG_RE.test(spec);
    case "go":
      return GO_EXTRA_PKG_RE.test(spec);
    case "java":
    case "kotlin":
      if (spec.includes("..") || spec.includes("://")) return false;
      return JVM_EXTRA_PKG_RE.test(spec);
  }
}

export function splitPackageSpec(
  raw: string,
  backend: BackendEcosystem = "python"
): {
  name: string;
  suffix: string;
} {
  const trimmed = raw.trim();
  if (backend === "python") {
    const idx = trimmed.search(PYTHON_SPEC_SPLIT_RE);
    if (idx < 0) {
      return { name: trimmed, suffix: "" };
    }
    return {
      name: trimmed.slice(0, idx).trim(),
      suffix: trimmed.slice(idx),
    };
  }
  if (backend === "node") {
    const searchFrom = trimmed.startsWith("@")
      ? Math.max(trimmed.indexOf("/") + 1, 1)
      : 1;
    const atIdx = trimmed.indexOf("@", searchFrom);
    if (atIdx < 0) {
      return { name: trimmed, suffix: "" };
    }
    return {
      name: trimmed.slice(0, atIdx).trim(),
      suffix: trimmed.slice(atIdx),
    };
  }
  if (backend === "java" || backend === "kotlin") {
    const firstColon = trimmed.indexOf(":");
    const secondColon =
      firstColon >= 0 ? trimmed.indexOf(":", firstColon + 1) : -1;
    if (secondColon < 0) {
      return { name: trimmed, suffix: "" };
    }
    return {
      name: trimmed.slice(0, secondColon).trim(),
      suffix: trimmed.slice(secondColon),
    };
  }
  const atIdx = trimmed.indexOf("@");
  if (atIdx < 0) {
    return { name: trimmed, suffix: "" };
  }
  return {
    name: trimmed.slice(0, atIdx).trim(),
    suffix: trimmed.slice(atIdx),
  };
}

export function replacePackageNameInSpec(
  rawSpec: string,
  newName: string,
  backend: BackendEcosystem = "python"
): string {
  const { suffix } = splitPackageSpec(rawSpec, backend);
  return `${newName}${suffix}`;
}

export function normalizePackageName(
  name: string,
  backend: BackendEcosystem = "python"
): string {
  const lower = name.trim().toLowerCase();
  if (backend === "python") {
    return lower.replace(/[-_.]+/g, "-");
  }
  if (backend === "rust") {
    return lower.replace(/[-_]+/g, "-");
  }
  return lower;
}

export function applyDidYouMeanToExtraPackages(
  extraPackages: string[],
  unknownPackage: string,
  chosenName: string,
  backend: BackendEcosystem = "python"
): string[] {
  const targetNorm = normalizePackageName(unknownPackage, backend);
  const chosenNorm = normalizePackageName(chosenName, backend);
  const alreadyHasChosen = extraPackages.some(
    (spec) =>
      normalizePackageName(splitPackageSpec(spec, backend).name, backend) ===
      chosenNorm
  );

  const next: string[] = [];
  for (const spec of extraPackages) {
    const { name, suffix } = splitPackageSpec(spec, backend);
    if (normalizePackageName(name, backend) === targetNorm) {
      if (!alreadyHasChosen) {
        next.push(`${chosenName}${suffix}`);
      }
      continue;
    }
    next.push(spec);
  }
  return next;
}

export function hasDuplicateExtraPackage(
  existing: readonly string[],
  candidate: string,
  backend: BackendEcosystem = "python"
): boolean {
  const candidateName = splitPackageSpec(candidate, backend).name;
  if (!candidateName) return false;
  const candidateNorm = normalizePackageName(candidateName, backend);
  return existing.some(
    (spec) =>
      normalizePackageName(splitPackageSpec(spec, backend).name, backend) ===
      candidateNorm
  );
}

const KNOWN_CATALOG_PREFIX_RE = /^(?:npm|crate|go|java|kotlin|web):/;

export function resolveCatalogPackageName(
  id: string,
  catalog: readonly CatalogPackage[]
): string {
  const found = catalog.find((pkg) => pkg.id === id);
  if (found && found.name.trim().length > 0) {
    return found.name;
  }
  return id.replace(KNOWN_CATALOG_PREFIX_RE, "");
}
