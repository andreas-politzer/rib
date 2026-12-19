const SPEC_SPLIT_RE = /[[\]<>=!~]/;

export function splitPackageSpec(raw: string): {
  name: string;
  suffix: string;
} {
  const trimmed = raw.trim();
  const idx = trimmed.search(SPEC_SPLIT_RE);
  if (idx < 0) {
    return { name: trimmed, suffix: "" };
  }
  return {
    name: trimmed.slice(0, idx).trim(),
    suffix: trimmed.slice(idx),
  };
}

export function replacePackageNameInSpec(
  rawSpec: string,
  newName: string
): string {
  const { suffix } = splitPackageSpec(rawSpec);
  return `${newName}${suffix}`;
}

export function normalizePackageName(name: string): string {
  return name.trim().toLowerCase().replace(/[-_.]+/g, "-");
}

export function applyDidYouMeanToExtraPackages(
  extraPackages: string[],
  unknownPackage: string,
  chosenName: string
): string[] {
  const targetNorm = normalizePackageName(unknownPackage);
  const chosenNorm = normalizePackageName(chosenName);
  const alreadyHasChosen = extraPackages.some(
    (spec) => normalizePackageName(splitPackageSpec(spec).name) === chosenNorm
  );

  const next: string[] = [];
  for (const spec of extraPackages) {
    const { name, suffix } = splitPackageSpec(spec);
    if (normalizePackageName(name) === targetNorm) {
      if (!alreadyHasChosen) {
        next.push(`${chosenName}${suffix}`);
      }
      continue;
    }
    next.push(spec);
  }
  return next;
}
