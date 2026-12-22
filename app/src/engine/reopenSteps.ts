/**
 * Local steps after which `reopen_draft` is allowed (docs/contract.md, section 1.4 & 5.1).
 * Single source of truth shared by ConsoleDrawer, App, and mockBridge.
 */
export const REOPENABLE_STEPS: ReadonlySet<string> = new Set([
  "validate",
  "create_project",
  "install_packages",
  "install_frontend",
  "verify_project",
  "verify_frontend",
  "verify_desktop",
  "init_git",
]);

/**
 * Subset of REOPENABLE_STEPS where the project folder already exists on disk.
 */
export const FOLDER_CREATED_REOPENABLE_STEPS: ReadonlySet<string> = new Set([
  "install_packages",
  "install_frontend",
  "verify_project",
  "verify_frontend",
  "verify_desktop",
  "init_git",
]);
