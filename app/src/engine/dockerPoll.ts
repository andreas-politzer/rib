import type { ReviewResponse } from "../types/contract";

export function isBlockedByDockerNotRunning(
  review: ReviewResponse | null
): boolean {
  if (!review || review.can_generate) return false;
  return review.items.some(
    (item) =>
      item.id === "docker_image" &&
      item.status === "error" &&
      item.key === "docker_image.not_running"
  );
}
