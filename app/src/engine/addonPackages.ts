import type { AddOn } from "../types/contract";

export function collectAutoPackages(
  activeAddonIds: string[],
  allAddons: AddOn[]
): string[] {
  const activeSet = new Set(activeAddonIds);
  const result: string[] = [];
  const seen = new Set<string>();
  for (const addon of allAddons) {
    if (!activeSet.has(addon.id)) continue;
    for (const pkg of addon.auto_packages) {
      if (!seen.has(pkg)) {
        seen.add(pkg);
        result.push(pkg);
      }
    }
  }
  return result;
}

export function deriveUserPickedPackages(
  catalogPackages: string[],
  activeAddonIds: string[],
  allAddons: AddOn[]
): string[] {
  const autoSet = new Set(collectAutoPackages(activeAddonIds, allAddons));
  const result: string[] = [];
  const seen = new Set<string>();
  for (const pkg of catalogPackages) {
    if (!autoSet.has(pkg) && !seen.has(pkg)) {
      seen.add(pkg);
      result.push(pkg);
    }
  }
  return result;
}

export function mergeCatalogPackages(
  activeAddonIds: string[],
  userPickedPackages: string[],
  allAddons: AddOn[]
): string[] {
  const autoPkgs = collectAutoPackages(activeAddonIds, allAddons);
  const autoSet = new Set(autoPkgs);
  const merged = [...autoPkgs];
  const seen = new Set(autoPkgs);
  for (const pkg of userPickedPackages) {
    if (!autoSet.has(pkg) && !seen.has(pkg)) {
      seen.add(pkg);
      merged.push(pkg);
    }
  }
  return merged;
}

export function getAutoPackageOwners(
  pkgId: string,
  activeAddonIds: string[],
  allAddons: AddOn[]
): AddOn[] {
  const activeSet = new Set(activeAddonIds);
  return allAddons.filter(
    (addon) => activeSet.has(addon.id) && addon.auto_packages.includes(pkgId)
  );
}
