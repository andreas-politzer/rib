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
    return false;
  });
}
