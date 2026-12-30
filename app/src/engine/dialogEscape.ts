export interface EscapeTargetLike {
  tagName?: string;
  getAttribute?: (name: string) => string | null;
  closest?: (selector: string) => unknown;
}

export interface DialogEscapeEntry {
  id: number;
  canClose: () => boolean;
  onClose: () => void;
}

export function shouldIgnoreEscapeTarget(
  target: EscapeTargetLike | null | undefined,
  defaultPrevented = false
): boolean {
  if (defaultPrevented) return true;
  if (!target) return false;
  const tag = typeof target.tagName === "string" ? target.tagName.toUpperCase() : "";
  if (tag === "SELECT") return true;
  if (
    typeof target.getAttribute === "function" &&
    target.getAttribute("aria-expanded") === "true"
  ) {
    return true;
  }
  if (
    typeof target.closest === "function" &&
    Boolean(
      target.closest(
        '[role="listbox"], [role="menu"], [role="combobox"][aria-expanded="true"], [aria-expanded="true"]'
      )
    )
  ) {
    return true;
  }
  return false;
}

export function handleDialogEscapeStack(
  stack: readonly DialogEscapeEntry[],
  target: EscapeTargetLike | null | undefined,
  defaultPrevented = false
): boolean {
  if (stack.length === 0) return false;
  if (shouldIgnoreEscapeTarget(target, defaultPrevented)) return false;
  const top = stack[stack.length - 1];
  if (!top.canClose()) return false;
  top.onClose();
  return true;
}

let nextEscapeId = 1;
const activeEscapeStack: DialogEscapeEntry[] = [];
let globalListenerAttached = false;

function onGlobalEscapeKeyDown(ev: KeyboardEvent) {
  if (ev.key !== "Escape") return;
  const handled = handleDialogEscapeStack(
    activeEscapeStack,
    ev.target as EscapeTargetLike | null,
    ev.defaultPrevented
  );
  if (handled) {
    ev.preventDefault();
  }
}

export function registerDialogEscape(
  canClose: () => boolean,
  onClose: () => void
): () => void {
  const id = nextEscapeId++;
  const entry: DialogEscapeEntry = { id, canClose, onClose };
  activeEscapeStack.push(entry);

  if (!globalListenerAttached && typeof window !== "undefined") {
    window.addEventListener("keydown", onGlobalEscapeKeyDown);
    globalListenerAttached = true;
  }

  return () => {
    const idx = activeEscapeStack.findIndex((item) => item.id === id);
    if (idx >= 0) {
      activeEscapeStack.splice(idx, 1);
    }
    if (
      activeEscapeStack.length === 0 &&
      globalListenerAttached &&
      typeof window !== "undefined"
    ) {
      window.removeEventListener("keydown", onGlobalEscapeKeyDown);
      globalListenerAttached = false;
    }
  };
}
