const LAST_PARENT_DIR_KEY = "rib.lastParentDir";

export function loadLastParentDir(): string | null {
  try {
    if (typeof window === "undefined" || !window.localStorage) return null;
    const raw = window.localStorage.getItem(LAST_PARENT_DIR_KEY);
    if (typeof raw !== "string") return null;
    const trimmed = raw.trim();
    return trimmed.length > 0 ? trimmed : null;
  } catch {
    return null;
  }
}

export function saveLastParentDir(dir: string): void {
  try {
    if (typeof window === "undefined" || !window.localStorage) return;
    const trimmed = dir.trim();
    if (!trimmed) return;
    window.localStorage.setItem(LAST_PARENT_DIR_KEY, trimmed);
  } catch {
    // Ignore storage quota or private-mode errors
  }
}
