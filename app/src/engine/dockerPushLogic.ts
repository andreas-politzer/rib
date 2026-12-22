import type {
  ProjectDockerImageInfo,
  ProjectDockerPreviewResponse,
  ProjectEntry,
} from "../types/contract";

const HUB_USER_RE = /^[a-z0-9]{4,30}$/;

export function shouldShowDockerUpload(
  entry: Pick<ProjectEntry, "manifest_state" | "extras">
): boolean {
  return (
    entry.manifest_state === "ok" &&
    Array.isArray(entry.extras) &&
    entry.extras.includes("dockerfile")
  );
}

export function normalizeHubName(raw: string): string {
  return raw.trim().toLowerCase();
}

export type HubNameValidationError = "empty" | "invalid" | null;

export function validateHubName(raw: string): HubNameValidationError {
  const normalized = normalizeHubName(raw);
  if (normalized.length === 0) return "empty";
  if (!HUB_USER_RE.test(normalized)) return "invalid";
  return null;
}

export function buildReferences(
  images: readonly Pick<ProjectDockerImageInfo, "image">[],
  user: string
): string[] {
  const normalized = normalizeHubName(user);
  if (validateHubName(normalized) !== null) return [];
  return images.map((item) => `${normalized}/${item.image}:latest`);
}

export type DockerUploadWarning =
  | { kind: "not_signed_in" }
  | { kind: "user_mismatch"; signedInUser: string; typedUser: string };

export function warningsFor(
  preview: ProjectDockerPreviewResponse | null,
  typedUser: string
): DockerUploadWarning[] {
  if (!preview) return [];
  const warnings: DockerUploadWarning[] = [];
  if (preview.hub_signed_in === false) {
    warnings.push({ kind: "not_signed_in" });
  }
  const signedIn =
    typeof preview.hub_user === "string" ? preview.hub_user.trim() : "";
  const typedNorm = normalizeHubName(typedUser);
  if (
    signedIn.length > 0 &&
    typedNorm.length > 0 &&
    normalizeHubName(signedIn) !== typedNorm
  ) {
    warnings.push({
      kind: "user_mismatch",
      signedInUser: signedIn,
      typedUser: typedNorm,
    });
  }
  return warnings;
}

export function canConfirm(
  preview: ProjectDockerPreviewResponse | null,
  typedUser: string,
  running = false
): boolean {
  if (running || !preview) return false;
  if (preview.blocked !== null) return false;
  if (preview.images.length === 0) return false;
  return validateHubName(typedUser) === null;
}
