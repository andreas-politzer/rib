import type { ProjectGitStatus } from "../types/contract";

export type DeleteWarningKey =
  | "deleteProject.git.notRepo"
  | "deleteProject.git.dirty"
  | "deleteProject.git.dirtyUnknown"
  | "deleteProject.git.ahead"
  | "deleteProject.git.aheadUnknown"
  | "deleteProject.git.noRemote"
  | "deleteProject.git.ok";

export interface DeleteWarning {
  key: DeleteWarningKey;
  warn: boolean;
  count?: number;
}

/** What the Git state means for someone about to move the folder away.
 * Unknown stays unknown: it is never shown as clean. */
export function deleteWarnings(git: ProjectGitStatus | null): DeleteWarning[] {
  if (!git) return [];
  if (!git.is_repo) return [{ key: "deleteProject.git.notRepo", warn: true }];
  const lines: DeleteWarning[] = [];
  if (git.dirty === true) {
    lines.push({ key: "deleteProject.git.dirty", warn: true });
  } else if (git.dirty !== false) {
    lines.push({ key: "deleteProject.git.dirtyUnknown", warn: true });
  }
  if (git.has_remote === false) {
    lines.push({ key: "deleteProject.git.noRemote", warn: true });
  } else if (typeof git.ahead === "number" && git.ahead > 0) {
    lines.push({ key: "deleteProject.git.ahead", warn: true, count: git.ahead });
  } else if (typeof git.ahead !== "number") {
    lines.push({ key: "deleteProject.git.aheadUnknown", warn: true });
  }
  if (lines.length === 0) {
    lines.push({ key: "deleteProject.git.ok", warn: false });
  }
  return lines;
}

/** The confirm button needs the exact folder name, nothing else counts. */
export function deleteNameMatches(typed: string, name: string): boolean {
  return typed !== "" && typed === name;
}
