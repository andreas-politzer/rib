import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  buildSelectedCommitFiles,
  canConfirmCommit,
  canConfirmPush,
  canOfferMergeAfterCommit,
  canOfferMergeAfterPush,
  canOfferPrAfterPush,
  copyTextToClipboard,
  formatPushRepoLabel,
  getCommitStateLabelKey,
  getDefaultCommitSelection,
  getPublishBlockedReasonKey,
  getPushActionMode,
  getPushErrorHintKey,
  getPushPrimaryLabelKey,
  getRemoteCleanupTargetKind,
  isSafeGithubUrl,
  retainCommitSelection,
  shouldShowRemoteBranchCleanupNote,
  getConfirmShortcutLabel,
  isConfirmShortcutEvent,
} from "../engine/projectsLogic";
import { getAddModalDisplayMode } from "../engine/refitLogic";
import { isTauriRuntime, openExternalLink } from "../engine/tauriBridge";
import { getUiText, type UiKey } from "../i18n/uiStrings";
import type {
  CommitProjectResponse,
  Language,
  ProjectCommitPreviewResponse,
  ProjectEntry,
  ProjectPushPreviewResponse,
  PushProjectResponse,
} from "../types/contract";

export interface PublishRunError {
  message: string;
  code?: string;
  reason?: string;
  output?: string[];
  timedOut?: boolean;
  fileChanged?: boolean;
}

interface PublishModalProps {
  lang: Language;
  platform?: string | null;
  project: ProjectEntry;
  initialMode: "commit" | "push";
  initialIsDefaultBranch?: boolean | null;
  running: boolean;
  commitResult: CommitProjectResponse | null;
  commitError: PublishRunError | null;
  pushResult: PushProjectResponse | null;
  pushError: PublishRunError | null;
  unlinking?: boolean;
  unlinkError?: string | null;
  onFetchCommitPreview: (
    project: ProjectEntry
  ) => Promise<ProjectCommitPreviewResponse>;
  onConfirmCommit: (
    project: ProjectEntry,
    files: string[],
    message: string
  ) => Promise<void>;
  onFetchPushPreview: (
    project: ProjectEntry
  ) => Promise<ProjectPushPreviewResponse>;
  onConfirmPush: (project: ProjectEntry) => Promise<void>;
  onUnlinkAndCreateRepo: (project: ProjectEntry) => Promise<void>;
  onOpenCreatePr?: (project: ProjectEntry) => void;
  onOpenMergeIntoDefault?: (project: ProjectEntry) => void;
  onClearCommitError: () => void;
  onOpenLinkError: (message: string) => void;
  onClose: () => void;
}

const CMD_UNSTAGE = "git restore --staged .";
const CMD_GIT_NAME = 'git config --global user.name "Your Name"';
const CMD_GIT_EMAIL = 'git config --global user.email "you@example.com"';
const CMD_GH_AUTH_LOGIN = "gh auth login";

export function PublishModal({
  lang,
  platform,
  project,
  initialMode,
  initialIsDefaultBranch = null,
  running,
  commitResult,
  commitError,
  pushResult,
  pushError,
  unlinking = false,
  unlinkError = null,
  onFetchCommitPreview,
  onConfirmCommit,
  onFetchPushPreview,
  onConfirmPush,
  onUnlinkAndCreateRepo,
  onOpenCreatePr,
  onOpenMergeIntoDefault,
  onClearCommitError,
  onOpenLinkError,
  onClose,
}: PublishModalProps) {
  const [step, setStep] = useState<"commit" | "push">(initialMode);
  const [commitPreview, setCommitPreview] =
    useState<ProjectCommitPreviewResponse | null>(null);
  const [commitPreviewLoading, setCommitPreviewLoading] = useState<boolean>(
    initialMode === "commit"
  );
  const [commitPreviewError, setCommitPreviewError] = useState<string | null>(
    null
  );
  const [checkedPaths, setCheckedPaths] = useState<string[]>([]);
  const [message, setMessage] = useState<string>("");
  const [copiedCmd, setCopiedCmd] = useState<string | null>(null);
  const [copyFailedCmd, setCopyFailedCmd] = useState<string | null>(null);

  const [pushPreview, setPushPreview] =
    useState<ProjectPushPreviewResponse | null>(null);
  const [pushPreviewLoading, setPushPreviewLoading] = useState<boolean>(
    initialMode === "push"
  );
  const [pushPreviewError, setPushPreviewError] = useState<string | null>(null);

  const commitReqRef = useRef<number>(0);
  const pushReqRef = useRef<number>(0);
  const checkedPathsRef = useRef<string[]>(checkedPaths);
  checkedPathsRef.current = checkedPaths;

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape" && !running) {
        onClose();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose, running]);

  const loadCommitPreview = useCallback(
    (preserveSelectionAndMessage: boolean) => {
      const reqId = commitReqRef.current + 1;
      commitReqRef.current = reqId;
      setCommitPreviewLoading(true);
      setCommitPreviewError(null);
      onFetchCommitPreview(project)
        .then((res) => {
          if (commitReqRef.current !== reqId) return;
          setCommitPreview(res);
          if (preserveSelectionAndMessage) {
            setCheckedPaths(
              retainCommitSelection(checkedPathsRef.current, res.changes)
            );
          } else {
            setCheckedPaths(getDefaultCommitSelection(res.changes));
            setMessage(res.suggested_message ?? "");
          }
          setCommitPreviewLoading(false);
        })
        .catch((err) => {
          if (commitReqRef.current !== reqId) return;
          setCommitPreviewError(
            err instanceof Error ? err.message : String(err)
          );
          setCommitPreviewLoading(false);
        });
    },
    [project, onFetchCommitPreview]
  );

  const loadPushPreview = useCallback(() => {
    const reqId = pushReqRef.current + 1;
    pushReqRef.current = reqId;
    setPushPreviewLoading(true);
    setPushPreviewError(null);
    onFetchPushPreview(project)
      .then((res) => {
        if (pushReqRef.current !== reqId) return;
        setPushPreview(res);
        setPushPreviewLoading(false);
      })
      .catch((err) => {
        if (pushReqRef.current !== reqId) return;
        setPushPreviewError(err instanceof Error ? err.message : String(err));
        setPushPreviewLoading(false);
      });
  }, [project, onFetchPushPreview]);

  useEffect(() => {
    if (initialMode === "commit") {
      loadCommitPreview(false);
    } else {
      loadPushPreview();
    }
  }, [initialMode, loadCommitPreview, loadPushPreview]);

  // After a successful commit with a remote, transition to Step 2 (Push preview)
  // without ever pushing automatically.
  useEffect(() => {
    if (commitResult && commitResult.has_remote && step === "commit") {
      setStep("push");
      loadPushPreview();
    }
  }, [commitResult, step, loadPushPreview]);

  // On file_changed or publish_blocked error, reload the commit preview while keeping message & selection
  useEffect(() => {
    if (commitError?.fileChanged || commitError?.code === "publish_blocked") {
      loadCommitPreview(true);
    }
  }, [commitError, loadCommitPreview]);

  function toggleFile(filePath: string) {
    setCheckedPaths((prev) =>
      prev.includes(filePath)
        ? prev.filter((p) => p !== filePath)
        : [...prev, filePath]
    );
  }

  function handleCopyCommand(cmd: string) {
    void copyTextToClipboard(cmd).then((ok) => {
      if (ok) {
        setCopyFailedCmd(null);
        setCopiedCmd(cmd);
        window.setTimeout(() => {
          setCopiedCmd((cur) => (cur === cmd ? null : cur));
        }, 1800);
      } else {
        setCopiedCmd(null);
        setCopyFailedCmd(cmd);
      }
    });
  }

  const selectedFiles = buildSelectedCommitFiles(commitPreview, checkedPaths);
  const canCommit = canConfirmCommit({
    preview: commitPreview,
    selectedPaths: selectedFiles,
    message,
    running: running || commitPreviewLoading,
  });
  const canPush = canConfirmPush({
    preview: pushPreview,
    running: running || pushPreviewLoading,
  });

  const commitBlockedKey = getPublishBlockedReasonKey(commitPreview?.blocked);
  const pushBlockedKey = getPublishBlockedReasonKey(pushPreview?.blocked);
  const hasSuspicious =
    commitPreview?.changes.some((c) => c.suspicious) ?? false;

  const displayMode = getAddModalDisplayMode({
    running,
    hasResult: false,
  });

  const isCommitDoneNoRemote =
    step === "commit" && commitResult !== null && !commitResult.has_remote;
  const repoLabel = formatPushRepoLabel(pushPreview?.github_url);
  const pushActionMode = getPushActionMode(pushError);

  const shortcutLabel = getConfirmShortcutLabel(platform);
  const commitReady = step === "commit" && !isCommitDoneNoRemote && canCommit;
  const pushReady =
    step === "push" &&
    pushActionMode === "default" &&
    canPush &&
    pushResult === null;
  useEffect(() => {
    if (!commitReady && !pushReady) return;
    function onKeyDown(e: KeyboardEvent) {
      if (!isConfirmShortcutEvent(e)) return;
      e.preventDefault();
      if (commitReady) {
        void onConfirmCommit(project, selectedFiles, message.trim());
      } else {
        void onConfirmPush(project);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    commitReady,
    pushReady,
    onConfirmCommit,
    onConfirmPush,
    project,
    selectedFiles,
    message,
  ]);
  const pushHintKey = pushError
    ? getPushErrorHintKey(pushError.code, { reason: pushError.reason })
    : null;

  return createPortal(
    <div
      className={`modal-backdrop ${displayMode === "hidden" ? "is-hidden-while-running" : ""}`}
      role="dialog"
      aria-modal={displayMode === "hidden" ? undefined : "true"}
      aria-hidden={displayMode === "hidden" ? "true" : undefined}
      aria-labelledby="publish-modal-title"
    >
      <div className="modal-card refit-modal-card">
        <div className="modal-header">
          <h2 id="publish-modal-title" className="modal-title">
            {getUiText(
              step === "commit" ? "publish.commitTitle" : "publish.pushTitle",
              lang,
              { name: project.name }
            )}
          </h2>
          <button
            type="button"
            className="link-btn refit-modal-close"
            aria-label={getUiText("publish.closeBtn", lang)}
            disabled={running}
            onClick={onClose}
          >
            ×
          </button>
        </div>

        <div className="modal-body refit-modal-body">
          {step === "commit" ? (
            isCommitDoneNoRemote ? (
              <div className="refit-result-block">
                <div className="refit-clean-banner" role="status">
                  {getUiText("publish.commitDoneNoRemote", lang, {
                    count: commitResult.committed.length,
                    branch: commitResult.branch ?? "—",
                    commit: commitResult.commit,
                  })}
                </div>
              </div>
            ) : (
              <>
                {commitError && (
                  <div className="blocking-banner" role="alert">
                    <div>
                      {commitError.fileChanged
                        ? getUiText("publish.fileChangedNote", lang)
                        : commitError.message}
                    </div>
                    {commitError.timedOut && (
                      <div style={{ marginTop: "6px" }}>
                        {getUiText("publish.timedOutNote", lang)}
                      </div>
                    )}
                    {commitError.output && commitError.output.length > 0 && (
                      <div className="publish-output-wrap">
                        <div className="publish-output-label">
                          {getUiText("publish.outputHeading", lang)}
                        </div>
                        <pre className="publish-error-output">
                          {commitError.output.join("\n")}
                        </pre>
                      </div>
                    )}
                    {commitError.code === "commit_failed" && (
                      <button
                        type="button"
                        className="btn-secondary btn-sm"
                        style={{ marginTop: "8px" }}
                        disabled={running || commitPreviewLoading}
                        onClick={() => {
                          onClearCommitError();
                          loadCommitPreview(true);
                        }}
                      >
                        {getUiText("publish.retryBtn", lang)}
                      </button>
                    )}
                  </div>
                )}

                {commitPreviewError && (
                  <div className="blocking-banner" role="alert">
                    {commitPreviewError}
                  </div>
                )}

                {commitPreviewLoading && !commitPreview ? (
                  <p className="refit-muted-note">
                    {getUiText("publish.loadingCommit", lang)}
                  </p>
                ) : commitPreview ? (
                  <>
                    {commitPreview.branch && (
                      <div className="refit-meta-strip">
                        <span className="mono-inline">
                          {getUiText("publish.branchLabel", lang, {
                            branch: commitPreview.branch,
                          })}
                        </span>
                      </div>
                    )}

                    {commitPreview.blocked && (
                      <div className="blocking-banner" role="alert">
                        <div>
                          {commitBlockedKey
                            ? getUiText(commitBlockedKey as UiKey, lang)
                            : commitPreview.blocked}
                        </div>

                        {commitPreview.blocked === "already_staged" && (
                          <div className="publish-cmd-block">
                            <p className="publish-cmd-hint">
                              {getUiText("publish.alreadyStagedHint", lang)}
                            </p>
                            <div className="publish-cmd-row">
                              <code className="mono-inline">{CMD_UNSTAGE}</code>
                              <button
                                type="button"
                                className="btn-ghost btn-sm"
                                onClick={() => handleCopyCommand(CMD_UNSTAGE)}
                              >
                                {getUiText(
                                  copiedCmd === CMD_UNSTAGE
                                    ? "publish.copiedBtn"
                                    : "publish.copyBtn",
                                  lang
                                )}
                              </button>
                            </div>
                            {copyFailedCmd === CMD_UNSTAGE && (
                              <p className="refit-warning-note" role="alert">
                                {getUiText("publish.copyFailedNote", lang)}
                              </p>
                            )}
                          </div>
                        )}

                        {commitPreview.blocked === "identity_missing" && (
                          <div className="publish-cmd-block">
                            <p className="publish-cmd-hint">
                              {getUiText("publish.identityMissingHint", lang)}
                            </p>
                            {[CMD_GIT_NAME, CMD_GIT_EMAIL].map((cmd) => (
                              <div key={cmd}>
                                <div className="publish-cmd-row">
                                  <code className="mono-inline">{cmd}</code>
                                  <button
                                    type="button"
                                    className="btn-ghost btn-sm"
                                    onClick={() => handleCopyCommand(cmd)}
                                  >
                                    {getUiText(
                                      copiedCmd === cmd
                                        ? "publish.copiedBtn"
                                        : "publish.copyBtn",
                                      lang
                                    )}
                                  </button>
                                </div>
                                {copyFailedCmd === cmd && (
                                  <p
                                    className="refit-warning-note"
                                    role="alert"
                                  >
                                    {getUiText("publish.copyFailedNote", lang)}
                                  </p>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    {commitPreview.changes.length > 0 && (
                      <div className="refit-diff-group">
                        <h3 className="refit-group-heading">
                          {getUiText("publish.filesHeading", lang, {
                            selected: selectedFiles.length,
                            total: commitPreview.changes.length,
                          })}
                        </h3>
                        {hasSuspicious && (
                          <div
                            className="update-needs-install-banner"
                            role="note"
                          >
                            {getUiText("publish.suspiciousNote", lang)}
                          </div>
                        )}
                        <div className="update-file-list">
                          {commitPreview.changes.map((item) => {
                            const checked = checkedPaths.includes(item.path);
                            const stateKey = getCommitStateLabelKey(
                              item.state
                            ) as UiKey;
                            return (
                              <label
                                key={item.path}
                                className={`update-file-row ${item.suspicious ? "is-suspicious" : ""}`}
                              >
                                <input
                                  type="checkbox"
                                  disabled={running}
                                  checked={checked}
                                  onChange={() => toggleFile(item.path)}
                                />
                                <span className="mono-inline">{item.path}</span>
                                <span className="update-action-tag">
                                  {getUiText(stateKey, lang)}
                                </span>
                                {item.suspicious && (
                                  <span className="warning-tag">
                                    {getUiText("publish.suspiciousBadge", lang)}
                                  </span>
                                )}
                              </label>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {commitPreview.left_out.length > 0 && (
                      <div className="refit-not-compared-box">
                        <h3 className="refit-group-heading">
                          {getUiText("publish.leftOutTitle", lang, {
                            count: commitPreview.left_out.length,
                          })}
                        </h3>
                        <p className="refit-muted-note">
                          {getUiText("publish.leftOutNote", lang)}
                        </p>
                        <ul className="refit-file-list">
                          {commitPreview.left_out.map((folder) => (
                            <li
                              key={folder}
                              className="refit-file-item mono-inline"
                            >
                              {folder}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {!commitPreview.blocked && (
                      <div className="publish-message-field">
                        <label
                          htmlFor="publish-commit-message"
                          className="refit-group-heading"
                        >
                          {getUiText("publish.messageLabel", lang)}
                        </label>
                        <textarea
                          id="publish-commit-message"
                          className="text-input publish-textarea"
                          rows={3}
                          maxLength={5000}
                          disabled={running}
                          value={message}
                          placeholder={getUiText(
                            "publish.messagePlaceholder",
                            lang
                          )}
                          onChange={(e) => setMessage(e.target.value)}
                        />
                        {message.length > 0 && !running && (
                          <button
                            type="button"
                            className="btn-ghost btn-sm publish-message-clear"
                            aria-label={getUiText("publish.messageClear", lang)}
                            title={getUiText("publish.messageClear", lang)}
                            onClick={() => {
                              setMessage("");
                              document
                                .getElementById("publish-commit-message")
                                ?.focus();
                            }}
                          >
                            ×
                          </button>
                        )}
                      </div>
                    )}
                  </>
                ) : null}
              </>
            )
          ) : pushResult ? (
            <div className="refit-result-block">
              <div className="refit-clean-banner" role="status">
                {getUiText("publish.pushDone", lang, {
                  count: pushResult.pushed,
                  branch: pushResult.branch ?? "—",
                })}
              </div>
              {isSafeGithubUrl(pushResult.github_url) && (
                <div>
                  <a
                    href={pushResult.github_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="result-link"
                    onClick={(event) => {
                      if (isTauriRuntime()) {
                        event.preventDefault();
                        void openExternalLink(
                          pushResult.github_url as string
                        ).catch(() => {
                          onOpenLinkError(getUiText("link.openFailed", lang));
                        });
                      }
                    }}
                  >
                    {getUiText("publish.openGithubBtn", lang)}
                  </a>
                </div>
              )}
              {shouldShowRemoteBranchCleanupNote(
                pushResult.removed_remote_branches
              ) && (
                <p className="refit-muted-note" role="status">
                  {getUiText(
                    getRemoteCleanupTargetKind(pushResult.github_url) ===
                      "github"
                      ? "publish.removedRemoteBranchesDone"
                      : "publish.removedRemoteBranchesRemoteDone",
                    lang,
                    {
                      branches: pushResult.removed_remote_branches.join(", "),
                    }
                  )}
                </p>
              )}
              {shouldShowRemoteBranchCleanupNote(
                pushResult.kept_remote_branches
              ) && (
                <div className="update-needs-install-banner" role="note">
                  {getUiText("publish.keptRemoteBranchesHint", lang, {
                    branches: pushResult.kept_remote_branches.join(", "),
                  })}
                </div>
              )}
            </div>
          ) : (
            <>
              {commitResult && (
                <div className="refit-clean-banner" role="status">
                  <div>
                    {getUiText("publish.commitDoneNextPush", lang, {
                      count: commitResult.committed.length,
                      branch: commitResult.branch ?? "—",
                      commit: commitResult.commit,
                    })}
                  </div>
                  {canOfferMergeAfterCommit(
                    commitResult,
                    pushPreview
                      ? pushPreview.is_default_branch
                      : initialIsDefaultBranch
                  ) &&
                    onOpenMergeIntoDefault && (
                      <div style={{ marginTop: "8px" }}>
                        <button
                          type="button"
                          className="btn-secondary btn-sm"
                          disabled={running}
                          onClick={() => onOpenMergeIntoDefault(project)}
                        >
                          {getUiText("merge.offerBtn", lang)}
                        </button>
                      </div>
                    )}
                </div>
              )}

              {pushError && (
                <div className="blocking-banner" role="alert">
                  <div>{pushError.message}</div>
                  {pushError.timedOut && (
                    <div style={{ marginTop: "6px" }}>
                      {getUiText("publish.timedOutNote", lang)}
                    </div>
                  )}
                  {pushError.output && pushError.output.length > 0 && (
                    <div className="publish-output-wrap">
                      <div className="publish-output-label">
                        {getUiText("publish.outputHeading", lang)}
                      </div>
                      <pre className="publish-error-output">
                        {pushError.output.join("\n")}
                      </pre>
                    </div>
                  )}
                  {pushHintKey && (
                    <p className="publish-cmd-hint" style={{ marginTop: "8px" }}>
                      {getUiText(pushHintKey, lang)}
                    </p>
                  )}
                  {pushActionMode === "repo_missing" && (
                    <div className="publish-cmd-block">
                      <p className="publish-cmd-hint">
                        {getUiText(
                          "publish.repoMissingAccountException",
                          lang
                        )}
                      </p>
                      <div className="publish-cmd-row">
                        <code className="mono-inline">{CMD_GH_AUTH_LOGIN}</code>
                        <button
                          type="button"
                          className="btn-ghost btn-sm"
                          onClick={() => handleCopyCommand(CMD_GH_AUTH_LOGIN)}
                        >
                          {getUiText(
                            copiedCmd === CMD_GH_AUTH_LOGIN
                              ? "publish.copiedBtn"
                              : "publish.copyBtn",
                            lang
                          )}
                        </button>
                      </div>
                      {copyFailedCmd === CMD_GH_AUTH_LOGIN && (
                        <p className="refit-warning-note" role="alert">
                          {getUiText("publish.copyFailedNote", lang)}
                        </p>
                      )}
                    </div>
                  )}
                  {pushActionMode === "retry" &&
                    pushHintKey === "publish.pushHint.auth" && (
                      <div className="publish-cmd-block">
                        <div className="publish-cmd-row">
                          <code className="mono-inline">
                            {CMD_GH_AUTH_LOGIN}
                          </code>
                          <button
                            type="button"
                            className="btn-ghost btn-sm"
                            onClick={() =>
                              handleCopyCommand(CMD_GH_AUTH_LOGIN)
                            }
                          >
                            {getUiText(
                              copiedCmd === CMD_GH_AUTH_LOGIN
                                ? "publish.copiedBtn"
                                : "publish.copyBtn",
                              lang
                            )}
                          </button>
                        </div>
                        {copyFailedCmd === CMD_GH_AUTH_LOGIN && (
                          <p className="refit-warning-note" role="alert">
                            {getUiText("publish.copyFailedNote", lang)}
                          </p>
                        )}
                      </div>
                    )}
                  {pushActionMode === "retry" && (
                    <p className="publish-cmd-hint" style={{ marginTop: "8px" }}>
                      {getUiText("publish.closeStaysLocalNote", lang)}
                    </p>
                  )}
                </div>
              )}

              {unlinkError && (
                <div className="blocking-banner" role="alert">
                  {unlinkError}
                </div>
              )}

              {pushPreviewError && (
                <div className="blocking-banner" role="alert">
                  {pushPreviewError}
                </div>
              )}

              {pushPreviewLoading && !pushPreview ? (
                <p className="refit-muted-note">
                  {getUiText("publish.loadingPush", lang)}
                </p>
              ) : pushPreview ? (
                <>
                  {pushPreview.blocked && (
                    <div className="blocking-banner" role="alert">
                      {pushBlockedKey
                        ? getUiText(pushBlockedKey as UiKey, lang)
                        : pushPreview.blocked}
                    </div>
                  )}

                  {!pushPreview.blocked && (
                    <div className="refit-result-block">
                      <p className="publish-push-summary">
                        {getUiText("publish.pushSummary", lang, {
                          ahead: pushPreview.ahead,
                          branch: pushPreview.branch ?? "—",
                          repo: repoLabel,
                        })}
                      </p>

                      <div className="refit-meta-strip">
                        <span className="mono-inline">
                          {getUiText("publish.branchLabel", lang, {
                            branch: pushPreview.branch ?? "—",
                          })}
                        </span>
                        <span className="mono-inline">
                          {getUiText("publish.pushRepoLabel", lang, {
                            repo: repoLabel,
                          })}
                        </span>
                        <span>
                          {getUiText("publish.pushAheadLabel", lang, {
                            ahead: pushPreview.ahead,
                          })}
                        </span>
                      </div>

                      {!pushPreview.upstream && (
                        <p className="refit-muted-note">
                          {getUiText("publish.pushUpstreamNote", lang)}
                        </p>
                      )}

                      {!pushPreview.is_default_branch && (
                        <div className="update-needs-install-banner" role="note">
                          {getUiText("publish.pushNonDefaultNote", lang)}
                        </div>
                      )}

                      {pushPreview.dirty && (
                        <div className="update-needs-install-banner" role="note">
                          {getUiText("publish.pushDirtyNote", lang)}
                        </div>
                      )}

                      {shouldShowRemoteBranchCleanupNote(
                        pushPreview.removes_remote_branches
                      ) && (
                        <div className="update-needs-install-banner" role="note">
                          {getUiText(
                            getRemoteCleanupTargetKind(
                              pushPreview.github_url
                            ) === "github"
                              ? "publish.removesRemoteBranchesGithub"
                              : "publish.removesRemoteBranchesRemote",
                            lang,
                            {
                              branches:
                                pushPreview.removes_remote_branches.join(", "),
                            }
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </>
              ) : null}
            </>
          )}
        </div>

        <div className="modal-footer">
          {step === "commit" ? (
            isCommitDoneNoRemote ? (
              <>
                <button
                  type="button"
                  className={
                    canOfferMergeAfterCommit(
                      commitResult,
                      initialIsDefaultBranch
                    ) && onOpenMergeIntoDefault
                      ? "btn-secondary"
                      : "btn-primary"
                  }
                  onClick={onClose}
                >
                  {getUiText("publish.closeBtn", lang)}
                </button>
                {canOfferMergeAfterCommit(
                  commitResult,
                  initialIsDefaultBranch
                ) &&
                  onOpenMergeIntoDefault && (
                    <button
                      type="button"
                      className="btn-primary"
                      onClick={() => onOpenMergeIntoDefault(project)}
                    >
                      {getUiText("merge.offerBtn", lang)}
                    </button>
                  )}
              </>
            ) : (
              <>
                <button
                  type="button"
                  className="btn-secondary"
                  disabled={running}
                  onClick={onClose}
                >
                  {getUiText("publish.cancelBtn", lang)}
                </button>
                <button
                  type="button"
                  className="btn-primary"
                  disabled={!canCommit}
                  onClick={() =>
                    void onConfirmCommit(project, selectedFiles, message.trim())
                  }
                >
                  <span>
                    {getUiText(
                      running ? "publish.committingBtn" : "publish.commitBtn",
                      lang
                    )}
                  </span>
                  {!running && (
                    <span className="btn-shortcut-hint" aria-hidden="true">
                      {shortcutLabel}
                    </span>
                  )}
                </button>
              </>
            )
          ) : pushResult ? (
            <>
              <button
                type="button"
                className={
                  (canOfferPrAfterPush(pushResult, pushPreview) &&
                    onOpenCreatePr) ||
                  (canOfferMergeAfterPush(pushResult, pushPreview) &&
                    onOpenMergeIntoDefault)
                    ? "btn-secondary"
                    : "btn-primary"
                }
                onClick={onClose}
              >
                {getUiText("publish.closeBtn", lang)}
              </button>
              {canOfferMergeAfterPush(pushResult, pushPreview) &&
                onOpenMergeIntoDefault && (
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => onOpenMergeIntoDefault(project)}
                  >
                    {getUiText("merge.offerBtn", lang)}
                  </button>
                )}
              {canOfferPrAfterPush(pushResult, pushPreview) &&
                onOpenCreatePr && (
                  <button
                    type="button"
                    className="btn-primary"
                    onClick={() => onOpenCreatePr(project)}
                  >
                    {getUiText("pr.afterPushBtn", lang)}
                  </button>
                )}
            </>
          ) : (
            <>
              <button
                type="button"
                className="btn-secondary"
                disabled={running || unlinking}
                onClick={onClose}
              >
                {getUiText(
                  pushActionMode === "default"
                    ? "publish.laterBtn"
                    : "publish.closeBtn",
                  lang
                )}
              </button>
              {pushActionMode === "repo_missing" ? (
                <button
                  type="button"
                  className="btn-primary"
                  disabled={running || unlinking}
                  onClick={() => void onUnlinkAndCreateRepo(project)}
                >
                  {getUiText(
                    unlinking
                      ? "publish.unlinkingBtn"
                      : "publish.unlinkAndCreateBtn",
                    lang
                  )}
                </button>
              ) : (
                <button
                  type="button"
                  className="btn-primary"
                  disabled={!canPush}
                  onClick={() => void onConfirmPush(project)}
                >
                  <span>
                    {getUiText(
                      running
                        ? "publish.pushingBtn"
                        : getPushPrimaryLabelKey(pushError !== null),
                      lang
                    )}
                  </span>
                  {!running && pushActionMode === "default" && (
                    <span className="btn-shortcut-hint" aria-hidden="true">
                      {shortcutLabel}
                    </span>
                  )}
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
