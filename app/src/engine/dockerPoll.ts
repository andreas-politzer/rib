import type { ReviewResponse } from "../types/contract";

const OUTSIDE_FIX_DOCKER_KEYS = new Set([
  "docker_image.not_running",
  "docker_image.ghcr_scope_missing",
]);

const OUTSIDE_FIX_FRONTEND_KEYS = new Set([
  "frontend.node_missing",
  "frontend.node_too_old",
  "frontend.npm_missing",
]);

const OUTSIDE_FIX_BACKEND_KEYS = new Set([
  "backend.node_missing",
  "backend.node_too_old",
  "backend.npm_missing",
  "backend.rust_missing",
  "backend.rust_too_old",
  "backend.rust_components_missing",
  "backend.go_missing",
  "backend.go_too_old",
  "backend.java_missing",
  "backend.java_too_old",
]);

const OUTSIDE_FIX_DESKTOP_KEYS = new Set([
  "desktop.rust_missing",
  "desktop.rust_too_old",
  "desktop.xcode_missing",
  "desktop.system_missing",
]);

export function isBlockedByOutsideFix(
  review: ReviewResponse | null
): boolean {
  if (!review || review.can_generate) return false;
  return review.items.some((item) => {
    if (item.status !== "error") return false;
    if (item.id === "docker_image") {
      return OUTSIDE_FIX_DOCKER_KEYS.has(item.key);
    }
    if (item.id === "frontend") {
      return OUTSIDE_FIX_FRONTEND_KEYS.has(item.key);
    }
    if (item.id === "backend") {
      return OUTSIDE_FIX_BACKEND_KEYS.has(item.key);
    }
    if (item.id === "desktop") {
      return OUTSIDE_FIX_DESKTOP_KEYS.has(item.key);
    }
    return false;
  });
}
