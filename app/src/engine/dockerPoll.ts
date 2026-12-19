import type { ReviewResponse } from "../types/contract";

const OUTSIDE_FIX_KEYS = new Set([
  "docker_image.not_running",
  "docker_image.ghcr_scope_missing",
]);

export function isBlockedByOutsideFix(
  review: ReviewResponse | null
): boolean {
  if (!review || review.can_generate) return false;
  return review.items.some(
    (item) =>
      item.id === "docker_image" &&
      item.status === "error" &&
      OUTSIDE_FIX_KEYS.has(item.key)
  );
}
