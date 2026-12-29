import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  canConfirmMergeIntoDefault,
  canConfirmPullRequest,
  canOfferPushAfterMerge,
  copyTextToClipboard,
  formatCommitDate,
  getBranchActionLabelKey,
  getBranchErrorReasonKey,
  getBranchStateKey,
  getConfirmShortcutLabel,
  getDivergedExtraHintKey,
  getIncludedEarlierBranches,
  getMainBranchUnpushedKey,
  getMergeBlockedReasonKey,
  getPrBlockedReasonKey,
  getProjectCommandLabelKey,
  isConfirmShortcutEvent,
  isSafeGithubUrl,
  partitionProjectCommands,
  summarizeCheckProjectResult,
} from "../engine/projectsLogic";
import { isTauriRuntime, openExternalLink } from "../engine/tauriBridge";
import { getUiText, type UiKey } from "../i18n/uiStrings";
import type {
  BranchAction,
  BranchRow,
  CheckProjectResponse,
  CleanupBranchResponse,
  CreatePullRequestPayload,
  CreatePullRequestResponse,
  Language,
  ListBranchesResponse,
  MergeIntoDefaultResponse,
  ProjectCommand,
  ProjectEntry,
  ProjectMergePreviewResponse,
  ProjectPrPreviewResponse,
  SwitchBranchResponse,
} from "../types/contract";

export interface StreamOutputLine {
  id: string;
  text: string;
  stream: string;
}

export interface PullRequestRunError {
  code?: string;
  message: string;
  output?: string[];
}

export interface MergeRunError {
  code?: string;
  reason?: string;
  message: string;
  output?: string[];
}

interface CheckProjectModalProps {
  lang: Language;
  project: ProjectEntry;
  running: boolean;
  outputLines: StreamOutputLine[];
  result: CheckProjectResponse | null;
  runError: string | null;
  onRerun: (project: ProjectEntry) => void;
  onClose: () => void;
}

export function CheckProjectModal({
  lang,
  project,
  running,
  outputLines,
  result,
  runError,
  onRerun,
  onClose,
}: CheckProjectModalProps) {
  const outputEndRef = useRef<HTMLDivElement | null>(null);
  const runningRef = useRef(running);
  runningRef.current = running;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === "Escape" && !runningRef.current) {
        ev.preventDefault();
        onCloseRef.current();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    if (running && outputEndRef.current) {
      outputEndRef.current.scrollIntoView({ block: "end" });
    }
  }, [running, outputLines.length]);

  const summary = summarizeCheckProjectResult(result);

  return createPortal(
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="check-project-modal-title"
      onClick={() => {
        if (!running) onClose();
      }}
    >
      <div
        className="modal-card refit-modal-card"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <h2 id="check-project-modal-title" className="modal-title">
            {getUiText("checkProject.title", lang, { name: project.name })}
          </h2>
          <button
            type="button"
            className="link-btn refit-modal-close"
            aria-label={getUiText("checkProject.closeBtn", lang)}
            disabled={running}
            onClick={onClose}
          >
            ×
          </button>
        </div>

        <div className="modal-body refit-modal-body">
          <p className="refit-safety-note">
            {getUiText("checkProject.readOnlyNote", lang)}{" "}
            {getUiText("checkProject.scopeNote", lang)}
          </p>

          {runError && (
            <div className="blocking-banner" role="alert">
              {runError}
            </div>
          )}

          {running && (
            <p className="refit-muted-note" role="status">
              {getUiText("checkProject.running", lang)}
            </p>
          )}

          {summary && result && (
            <div className="refit-result-block">
              <div
                className={
                  summary.tone === "ok"
                    ? "refit-clean-banner"
                    : "blocking-banner"
                }
                role="status"
              >
                {summary.total === 0
                  ? getUiText("checkProject.summaryEmpty", lang)
                  : summary.tone === "ok"
                    ? getUiText("checkProject.summaryOk", lang, {
                        passed: summary.passed,
                        total: summary.total,
                      })
                    : getUiText("checkProject.summaryFailed", lang, {
                        failed: summary.failed,
                        total: summary.total,
                      })}
              </div>

              {result.checks.length > 0 && (
                <ul className="refit-check-list">
                  {result.checks.map((chk) => (
                    <li
                      key={chk.name}
                      className={`refit-check-item ${chk.ok ? "is-ok" : "is-failed"}`}
                    >
                      <span className="mono-inline">{chk.name}</span>:{" "}
                      {getUiText(
                        chk.ok
                          ? "checkProject.checkPassed"
                          : "checkProject.checkFailed",
                        lang
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {(running || outputLines.length > 0) && (
            <div className="publish-output-wrap">
              <div className="publish-output-label">
                {getUiText("checkProject.consoleTitle", lang)}
              </div>
              <pre className="publish-error-output project-stream-console">
                {outputLines.map((line) => line.text).join("\n")}
                <div ref={outputEndRef} />
              </pre>
            </div>
          )}
        </div>

        <div className="modal-footer">
          {!running && (
            <button
              type="button"
              className="btn-secondary"
              onClick={() => onRerun(project)}
            >
              {getUiText("checkProject.rerunBtn", lang)}
            </button>
          )}
          <button
            type="button"
            className="btn-primary"
            disabled={running}
            onClick={onClose}
          >
            {getUiText("checkProject.closeBtn", lang)}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}

interface PullRequestModalProps {
  lang: Language;
  platform?: string | null;
  project: ProjectEntry;
  running: boolean;
  outputLines: StreamOutputLine[];
  result: CreatePullRequestResponse | null;
  runError: PullRequestRunError | null;
  onFetchPreview: (project: ProjectEntry) => Promise<ProjectPrPreviewResponse>;
  onConfirm: (
    project: ProjectEntry,
    payload: CreatePullRequestPayload
  ) => Promise<void>;
  onOpenLinkError: (message: string) => void;
  onClose: () => void;
}

export function PullRequestModal({
  lang,
  platform,
  project,
  running,
  outputLines,
  result,
  runError,
  onFetchPreview,
  onConfirm,
  onOpenLinkError,
  onClose,
}: PullRequestModalProps) {
  const [preview, setPreview] = useState<ProjectPrPreviewResponse | null>(null);
  const [previewLoading, setPreviewLoading] = useState<boolean>(true);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [title, setTitle] = useState<string>("");
  const [body, setBody] = useState<string>("");
  const [draft, setDraft] = useState<boolean>(false);

  const reqIdRef = useRef<number>(0);
  const outputEndRef = useRef<HTMLDivElement | null>(null);

  const loadPreview = useCallback(() => {
    const reqId = reqIdRef.current + 1;
    reqIdRef.current = reqId;
    setPreviewLoading(true);
    setPreviewError(null);
    onFetchPreview(project)
      .then((res) => {
        if (reqIdRef.current !== reqId) return;
        setPreview(res);
        setTitle(res.title ?? "");
        setPreviewLoading(false);
      })
      .catch((err) => {
        if (reqIdRef.current !== reqId) return;
        setPreviewError(err instanceof Error ? err.message : String(err));
        setPreviewLoading(false);
      });
  }, [project, onFetchPreview]);

  useEffect(() => {
    loadPreview();
  }, [loadPreview]);

  useEffect(() => {
    if (running && outputEndRef.current) {
      outputEndRef.current.scrollIntoView({ block: "end" });
    }
  }, [running, outputLines.length]);

  const canConfirm = canConfirmPullRequest({
    preview,
    title,
    body,
    running: running || previewLoading,
  });

  const handleConfirm = useCallback(() => {
    if (!canConfirm || result) return;
    const payload: CreatePullRequestPayload = {
      path: project.path,
      title: title.trim(),
      draft,
    };
    if (body.trim().length > 0) {
      payload.body = body;
    }
    void onConfirm(project, payload);
  }, [canConfirm, result, project, title, body, draft, onConfirm]);

  useEffect(() => {
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === "Escape" && !running) {
        ev.preventDefault();
        onClose();
        return;
      }
      if (isConfirmShortcutEvent(ev) && canConfirm && !result) {
        ev.preventDefault();
        handleConfirm();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [running, onClose, canConfirm, result, handleConfirm]);

  const blockedKey = getPrBlockedReasonKey(preview?.blocked);
  const shortcutLabel = getConfirmShortcutLabel(platform);
  const safePrUrl = result && isSafeGithubUrl(result.url) ? result.url : null;

  return createPortal(
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pr-modal-title"
      onClick={() => {
        if (!running) onClose();
      }}
    >
      <div
        className="modal-card refit-modal-card"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <h2 id="pr-modal-title" className="modal-title">
            {getUiText("pr.title", lang, { name: project.name })}
          </h2>
          <button
            type="button"
            className="link-btn refit-modal-close"
            aria-label={getUiText("pr.closeBtn", lang)}
            disabled={running}
            onClick={onClose}
          >
            ×
          </button>
        </div>

        <div className="modal-body refit-modal-body">
          {result ? (
            <div className="refit-result-block">
              <div className="refit-clean-banner" role="status">
                {getUiText("pr.doneTitle", lang, {
                  branch: result.branch,
                  base: result.base ?? "—",
                })}
              </div>
              {safePrUrl ? (
                <div>
                  <a
                    href={safePrUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="result-link"
                    onClick={(event) => {
                      if (isTauriRuntime()) {
                        event.preventDefault();
                        void openExternalLink(safePrUrl).catch(() => {
                          onOpenLinkError(getUiText("link.openFailed", lang));
                        });
                      }
                    }}
                  >
                    {getUiText("pr.openLinkBtn", lang)} ↗
                  </a>
                </div>
              ) : (
                <p className="refit-muted-note" role="status">
                  {getUiText("pr.urlUnreadable", lang)}
                </p>
              )}
            </div>
          ) : (
            <>
              {runError && (
                <div className="blocking-banner" role="alert">
                  <div>
                    {runError.code === "pr_exists"
                      ? getUiText("pr.existsError", lang)
                      : runError.message}
                  </div>
                  {runError.output && runError.output.length > 0 && (
                    <div className="publish-output-wrap">
                      <pre className="publish-error-output">
                        {runError.output.join("\n")}
                      </pre>
                    </div>
                  )}
                </div>
              )}

              {previewError && (
                <div className="blocking-banner" role="alert">
                  {previewError}
                </div>
              )}

              {previewLoading && !preview ? (
                <p className="refit-muted-note">
                  {getUiText("pr.loading", lang)}
                </p>
              ) : preview ? (
                <>
                  {preview.branch && (
                    <div className="refit-meta-strip">
                      <span className="mono-inline">
                        {getUiText("pr.branchMeta", lang, {
                          branch: preview.branch,
                          base: preview.base ?? "—",
                        })}
                      </span>
                    </div>
                  )}

                  {preview.blocked && (
                    <div className="blocking-banner" role="alert">
                      {blockedKey
                        ? getUiText(blockedKey as UiKey, lang)
                        : preview.blocked}
                    </div>
                  )}

                  {!preview.blocked && (
                    <div className="refit-result-block">
                      <label className="field">
                        <span className="field-label">
                          {getUiText("pr.titleLabel", lang)}
                        </span>
                        <input
                          type="text"
                          className="input"
                          maxLength={256}
                          disabled={running}
                          value={title}
                          placeholder={getUiText("pr.titlePlaceholder", lang)}
                          onChange={(e) => setTitle(e.target.value)}
                        />
                        <span className="field-hint">
                          {getUiText("pr.titleHint", lang)}
                        </span>
                      </label>

                      <label className="field">
                        <span className="field-label">
                          {getUiText("pr.bodyLabel", lang)}
                        </span>
                        <textarea
                          className="text-input publish-textarea"
                          rows={4}
                          maxLength={5000}
                          disabled={running}
                          value={body}
                          placeholder={getUiText("pr.bodyPlaceholder", lang)}
                          onChange={(e) => setBody(e.target.value)}
                        />
                      </label>

                      <label className="retrofit-run-checks-label">
                        <input
                          type="checkbox"
                          disabled={running}
                          checked={draft}
                          onChange={(e) => setDraft(e.target.checked)}
                        />
                        <span>{getUiText("pr.draftLabel", lang)}</span>
                      </label>
                    </div>
                  )}
                </>
              ) : null}

              {!running && outputLines.length > 0 && !result && (
                <div className="publish-output-wrap">
                  <div className="publish-output-label">
                    {getUiText("checkProject.consoleTitle", lang)}
                  </div>
                  <pre className="publish-error-output project-stream-console">
                    {outputLines.map((line) => line.text).join("\n")}
                    <div ref={outputEndRef} />
                  </pre>
                </div>
              )}
            </>
          )}
        </div>

        <div className="modal-footer">
          {result ? (
            <button type="button" className="btn-primary" onClick={onClose}>
              {getUiText("pr.closeBtn", lang)}
            </button>
          ) : (
            <>
              <button
                type="button"
                className="btn-secondary"
                disabled={running}
                onClick={onClose}
              >
                {getUiText("pr.cancelBtn", lang)}
              </button>
              <button
                type="button"
                className="btn-primary"
                disabled={!canConfirm}
                onClick={handleConfirm}
              >
                <span>
                  {getUiText(
                    running ? "pr.creatingBtn" : "pr.confirmBtn",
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
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}

interface MergeIntoDefaultModalProps {
  lang: Language;
  platform?: string | null;
  project: ProjectEntry;
  branch?: string | null;
  running: boolean;
  outputLines: StreamOutputLine[];
  result: MergeIntoDefaultResponse | null;
  runError: MergeRunError | null;
  onFetchPreview: (
    project: ProjectEntry,
    branch?: string | null
  ) => Promise<ProjectMergePreviewResponse>;
  onConfirm: (project: ProjectEntry, branch?: string | null) => Promise<void>;
  onOpenPush: (project: ProjectEntry) => void;
  onClose: () => void;
}

export function MergeIntoDefaultModal({
  lang,
  platform,
  project,
  branch = null,
  running,
  outputLines,
  result,
  runError,
  onFetchPreview,
  onConfirm,
  onOpenPush,
  onClose,
}: MergeIntoDefaultModalProps) {
  const [preview, setPreview] = useState<ProjectMergePreviewResponse | null>(
    null
  );
  const [previewLoading, setPreviewLoading] = useState<boolean>(true);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const reqIdRef = useRef<number>(0);
  const outputEndRef = useRef<HTMLDivElement | null>(null);

  const loadPreview = useCallback(() => {
    const reqId = reqIdRef.current + 1;
    reqIdRef.current = reqId;
    setPreviewLoading(true);
    setPreviewError(null);
    onFetchPreview(project, branch)
      .then((res) => {
        if (reqIdRef.current !== reqId) return;
        setPreview(res);
        setPreviewLoading(false);
      })
      .catch((err) => {
        if (reqIdRef.current !== reqId) return;
        setPreviewError(err instanceof Error ? err.message : String(err));
        setPreviewLoading(false);
      });
  }, [project, branch, onFetchPreview]);

  useEffect(() => {
    loadPreview();
  }, [loadPreview]);

  useEffect(() => {
    if (running && outputEndRef.current) {
      outputEndRef.current.scrollIntoView({ block: "end" });
    }
  }, [running, outputLines.length]);

  const canConfirm = canConfirmMergeIntoDefault(
    preview,
    running || previewLoading
  );

  const handleConfirm = useCallback(() => {
    if (!canConfirm || result) return;
    void onConfirm(project, branch);
  }, [canConfirm, result, onConfirm, project, branch]);

  useEffect(() => {
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === "Escape" && !running) {
        ev.preventDefault();
        onClose();
        return;
      }
      if (isConfirmShortcutEvent(ev) && canConfirm && !result) {
        ev.preventDefault();
        handleConfirm();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [running, onClose, canConfirm, result, handleConfirm]);

  const targetName = result?.target ?? preview?.target ?? null;
  const blockedKey = getMergeBlockedReasonKey(preview?.blocked);
  const runErrorBlockedKey =
    runError?.code === "publish_blocked"
      ? getMergeBlockedReasonKey(runError.reason)
      : null;
  const shortcutLabel = getConfirmShortcutLabel(platform);
  const showPushOffer = canOfferPushAfterMerge(result);
  const includedEarlierBranches = getIncludedEarlierBranches(preview);

  return createPortal(
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="merge-modal-title"
      onClick={() => {
        if (!running) onClose();
      }}
    >
      <div
        className="modal-card refit-modal-card"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <h2 id="merge-modal-title" className="modal-title">
            {targetName
              ? getUiText("merge.title", lang, {
                  target: targetName,
                  name: project.name,
                })
              : getUiText("merge.titleFallback", lang, { name: project.name })}
          </h2>
          <button
            type="button"
            className="link-btn refit-modal-close"
            aria-label={getUiText("merge.closeBtn", lang)}
            disabled={running}
            onClick={onClose}
          >
            ×
          </button>
        </div>

        <div className="modal-body refit-modal-body">
          {result ? (
            <div className="refit-result-block">
              <div className="refit-clean-banner" role="status">
                {getUiText("merge.doneTitle", lang, {
                  merged: result.merged,
                  target: result.target,
                })}
              </div>
              {result.removed_branches.length > 0 && (
                <p className="refit-muted-note" role="status">
                  {getUiText("merge.removedBranchesDone", lang, {
                    branches: result.removed_branches.join(", "),
                  })}
                </p>
              )}
              {result.kept_branches.length > 0 && (
                <div className="update-needs-install-banner" role="note">
                  {getUiText("merge.keptBranchesHint", lang, {
                    branches: result.kept_branches.join(", "),
                  })}
                </div>
              )}
            </div>
          ) : (
            <>
              {runError && (
                <div className="blocking-banner" role="alert">
                  <div>
                    {runErrorBlockedKey
                      ? getUiText(runErrorBlockedKey as UiKey, lang)
                      : runError.message}
                  </div>
                  {runError.output && runError.output.length > 0 && (
                    <div className="publish-output-wrap">
                      <pre className="publish-error-output">
                        {runError.output.join("\n")}
                      </pre>
                    </div>
                  )}
                </div>
              )}

              {previewError && (
                <div className="blocking-banner" role="alert">
                  {previewError}
                </div>
              )}

              {previewLoading && !preview ? (
                <p className="refit-muted-note">
                  {getUiText("merge.loading", lang)}
                </p>
              ) : preview ? (
                <>
                  {preview.blocked && (
                    <div className="blocking-banner" role="alert">
                      {blockedKey
                        ? getUiText(blockedKey as UiKey, lang)
                        : preview.blocked}
                    </div>
                  )}

                  {!preview.blocked && (
                    <div className="refit-result-block">
                      <p className="publish-push-summary">
                        {getUiText("merge.summary", lang, {
                          commits: preview.commits,
                          branch: preview.branch ?? "—",
                          target: preview.target ?? "—",
                        })}
                      </p>

                      <div className="refit-meta-strip">
                        <span className="mono-inline">
                          {getUiText("merge.branchMeta", lang, {
                            branch: preview.branch ?? "—",
                            target: preview.target ?? "—",
                          })}
                        </span>
                        <span>
                          {getUiText("merge.commitsMeta", lang, {
                            commits: preview.commits,
                          })}
                        </span>
                      </div>

                      <p className="refit-safety-note">
                        {getUiText("merge.localOnlyNote", lang)}
                      </p>

                      {includedEarlierBranches.length > 0 && (
                        <p className="refit-safety-note">
                          {getUiText("merge.includedEarlierBranchesNote", lang, {
                            branches: includedEarlierBranches.join(", "),
                          })}
                        </p>
                      )}

                      {preview.removes_branches.length > 0 && (
                        <div className="update-needs-install-banner" role="note">
                          {getUiText("merge.removesBranchesNote", lang, {
                            branches: preview.removes_branches.join(", "),
                          })}
                        </div>
                      )}
                    </div>
                  )}
                </>
              ) : null}

              {(running || outputLines.length > 0) && (
                <div className="publish-output-wrap">
                  <div className="publish-output-label">
                    {getUiText("checkProject.consoleTitle", lang)}
                  </div>
                  <pre className="publish-error-output project-stream-console">
                    {outputLines.map((line) => line.text).join("\n")}
                    <div ref={outputEndRef} />
                  </pre>
                </div>
              )}
            </>
          )}
        </div>

        <div className="modal-footer">
          {result ? (
            <>
              <button
                type="button"
                className={showPushOffer ? "btn-secondary" : "btn-primary"}
                onClick={onClose}
              >
                {getUiText("merge.closeBtn", lang)}
              </button>
              {showPushOffer && (
                <button
                  type="button"
                  className="btn-primary"
                  onClick={() => onOpenPush(project)}
                >
                  {getUiText("merge.pushNowBtn", lang, {
                    target: result.target,
                  })}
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
                {getUiText("merge.cancelBtn", lang)}
              </button>
              <button
                type="button"
                className="btn-primary"
                disabled={!canConfirm}
                onClick={handleConfirm}
              >
                <span>
                  {running
                    ? getUiText("merge.runningBtn", lang)
                    : targetName
                      ? getUiText("merge.confirmBtn", lang, {
                          target: targetName,
                        })
                      : getUiText("merge.confirmBtnFallback", lang)}
                </span>
                {!running && (
                  <span className="btn-shortcut-hint" aria-hidden="true">
                    {shortcutLabel}
                  </span>
                )}
              </button>
            </>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}

interface BranchActionError {
  message: string;
  output?: string[];
}

function parseBranchBridgeError(err: unknown, lang: Language): BranchActionError {
  const rec =
    err && typeof err === "object" ? (err as Record<string, unknown>) : null;
  const code = typeof rec?.code === "string" ? rec.code : undefined;
  const rawMessage =
    typeof rec?.message === "string"
      ? rec.message
      : err instanceof Error
        ? err.message
        : String(err);
  const details =
    rec?.details && typeof rec.details === "object"
      ? (rec.details as Record<string, unknown>)
      : null;
  const reason =
    typeof details?.reason === "string" ? details.reason : undefined;
  const rawOutput = details?.output;
  const output = Array.isArray(rawOutput)
    ? rawOutput.map((line) => String(line))
    : typeof rawOutput === "string" && rawOutput.trim().length > 0
      ? rawOutput.split(/\r?\n/)
      : undefined;

  if (code === "publish_blocked") {
    const reasonKey = getBranchErrorReasonKey(reason);
    if (reasonKey) {
      return {
        message: getUiText(reasonKey as UiKey, lang),
        output,
      };
    }
  }
  return {
    message: rawMessage || "Error",
    output,
  };
}

function formatBranchStatusLine(
  row: BranchRow,
  lang: Language
): string {
  if (row.state === "main") {
    const mainLabel = getUiText("branches.state.main", lang);
    const unpushedKey = getMainBranchUnpushedKey(row.unpushed);
    const unpushedText =
      unpushedKey === "branches.mainUnpushed.count"
        ? getUiText(unpushedKey, lang, { count: row.unpushed ?? 0 })
        : getUiText(unpushedKey, lang);
    return `${mainLabel} — ${unpushedText}`;
  }
  if (row.state === "inside") {
    return getUiText("branches.state.inside", lang, {
      inside: row.inside ?? "",
    });
  }
  return getUiText(getBranchStateKey(row.state) as UiKey, lang);
}

function formatBranchDetailLine(
  row: BranchRow,
  githubUrl: string | null,
  lang: Language
): string | null {
  if (row.state !== "diverged") return null;
  const base = getUiText("branches.state.divergedDetail", lang);
  const hintKey = getDivergedExtraHintKey(row, githubUrl);
  return hintKey ? `${base} ${getUiText(hintKey, lang)}` : base;
}

interface BranchesModalProps {
  lang: Language;
  project: ProjectEntry;
  reloadNonce: number;
  suspended?: boolean;
  onFetchBranches: (project: ProjectEntry) => Promise<ListBranchesResponse>;
  onSwitchBranch: (
    project: ProjectEntry,
    branch: string
  ) => Promise<SwitchBranchResponse>;
  onCleanupBranch: (
    project: ProjectEntry,
    branch: string
  ) => Promise<CleanupBranchResponse>;
  onOpenCommit: (
    project: ProjectEntry,
    isDefaultBranch?: boolean | null
  ) => void;
  onOpenMerge: (project: ProjectEntry, branch: string) => void;
  onOpenPush: (project: ProjectEntry) => void;
  onOpenCreatePr: (project: ProjectEntry) => void;
  onClose: () => void;
}

export function BranchesModal({
  lang,
  project,
  reloadNonce,
  suspended = false,
  onFetchBranches,
  onSwitchBranch,
  onCleanupBranch,
  onOpenCommit,
  onOpenMerge,
  onOpenPush,
  onOpenCreatePr,
  onClose,
}: BranchesModalProps) {
  const [data, setData] = useState<ListBranchesResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busyBranch, setBusyBranch] = useState<string | null>(null);
  const [confirmCleanupBranch, setConfirmCleanupBranch] = useState<
    string | null
  >(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<BranchActionError | null>(
    null
  );
  const reqIdRef = useRef<number>(0);

  const loadBranches = useCallback(() => {
    const reqId = reqIdRef.current + 1;
    reqIdRef.current = reqId;
    setLoading(true);
    setLoadError(null);
    onFetchBranches(project)
      .then((res) => {
        if (reqIdRef.current !== reqId) return;
        setData(res);
        setLoading(false);
      })
      .catch((err) => {
        if (reqIdRef.current !== reqId) return;
        setLoadError(err instanceof Error ? err.message : String(err));
        setLoading(false);
      });
  }, [project, onFetchBranches]);

  useEffect(() => {
    loadBranches();
  }, [loadBranches, reloadNonce]);

  useEffect(() => {
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key !== "Escape" || suspended || busyBranch !== null) return;
      ev.preventDefault();
      if (confirmCleanupBranch !== null) {
        setConfirmCleanupBranch(null);
        return;
      }
      onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [suspended, busyBranch, confirmCleanupBranch, onClose]);

  const handleSwitch = useCallback(
    async (branchName: string) => {
      if (busyBranch !== null) return;
      setBusyBranch(branchName);
      setActionError(null);
      setStatusNotice(null);
      setConfirmCleanupBranch(null);
      try {
        const res = await onSwitchBranch(project, branchName);
        setStatusNotice(
          getUiText("branches.switchedNotice", lang, { branch: res.branch })
        );
        loadBranches();
      } catch (err) {
        setActionError(parseBranchBridgeError(err, lang));
      } finally {
        setBusyBranch(null);
      }
    },
    [busyBranch, onSwitchBranch, project, lang, loadBranches]
  );

  const handleConfirmCleanup = useCallback(
    async (branchName: string) => {
      if (busyBranch !== null) return;
      setBusyBranch(branchName);
      setActionError(null);
      setStatusNotice(null);
      try {
        const res = await onCleanupBranch(project, branchName);
        setConfirmCleanupBranch(null);
        setStatusNotice(
          getUiText("branches.cleanupDoneNotice", lang, { branch: res.removed })
        );
        loadBranches();
      } catch (err) {
        setActionError(parseBranchBridgeError(err, lang));
      } finally {
        setBusyBranch(null);
      }
    },
    [busyBranch, onCleanupBranch, project, lang, loadBranches]
  );

  const handleRowAction = useCallback(
    (row: BranchRow, action: BranchAction) => {
      if (busyBranch !== null) return;
      setActionError(null);
      switch (action) {
        case "commit":
          onOpenCommit(project, row.is_main);
          break;
        case "merge":
          onOpenMerge(project, row.name);
          break;
        case "push":
          onOpenPush(project);
          break;
        case "pull_request":
          onOpenCreatePr(project);
          break;
        case "switch":
          void handleSwitch(row.name);
          break;
        case "cleanup":
          setConfirmCleanupBranch(row.name);
          break;
      }
    },
    [
      busyBranch,
      onOpenCommit,
      onOpenMerge,
      onOpenPush,
      onOpenCreatePr,
      project,
      handleSwitch,
    ]
  );

  const blockedKey = getBranchErrorReasonKey(data?.blocked);
  const hasSwitchAction =
    data?.branches.some((row) => row.actions.includes("switch")) ?? false;

  return createPortal(
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="branches-modal-title"
      onClick={() => {
        if (busyBranch === null && !suspended) onClose();
      }}
    >
      <div
        className="modal-card refit-modal-card branches-modal-card"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <div className="branches-modal-title-group">
            <h2 id="branches-modal-title" className="modal-title">
              {getUiText("branches.title", lang, { name: project.name })}
            </h2>
            {hasSwitchAction && (
              <p className="branches-switch-hint">
                {getUiText("branches.switchHint", lang)}
              </p>
            )}
          </div>
          <button
            type="button"
            className="link-btn refit-modal-close"
            aria-label={getUiText("branches.closeBtn", lang)}
            disabled={busyBranch !== null}
            onClick={onClose}
          >
            ×
          </button>
        </div>

        <div className="modal-body refit-modal-body">
          {statusNotice && (
            <div className="refit-clean-banner" role="status">
              {statusNotice}
            </div>
          )}

          {actionError && (
            <div className="blocking-banner" role="alert">
              <div>{actionError.message}</div>
              {actionError.output && actionError.output.length > 0 && (
                <div className="publish-output-wrap">
                  <pre className="publish-error-output">
                    {actionError.output.join("\n")}
                  </pre>
                </div>
              )}
            </div>
          )}

          {loadError && (
            <div className="blocking-banner" role="alert">
              {loadError}
            </div>
          )}

          {loading && !data ? (
            <p className="refit-muted-note">
              {getUiText("branches.loading", lang)}
            </p>
          ) : data?.blocked ? (
            <div className="blocking-banner" role="alert">
              {blockedKey ? getUiText(blockedKey as UiKey, lang) : data.blocked}
            </div>
          ) : data && data.branches.length === 0 ? (
            <p className="refit-muted-note">
              {getUiText("branches.empty", lang)}
            </p>
          ) : data ? (
            <>
              <ul className="branches-list">
                {data.branches.map((row) => {
                  const statusLine = formatBranchStatusLine(row, lang);
                  const detailLine = formatBranchDetailLine(
                    row,
                    data.github_url,
                    lang
                  );
                  const visibleCommits = row.commits.slice(0, 3);
                  const isRowBusy = busyBranch === row.name;
                  const isConfirmingCleanup = confirmCleanupBranch === row.name;
                  return (
                    <li
                      key={row.name}
                      className={`branch-row ${row.current ? "is-current" : ""}`}
                    >
                      <div className="branch-row-head">
                        <div className="branch-row-primary">
                          <span className="branch-row-status">
                            {statusLine}
                          </span>
                          {row.current && (
                            <span className="branch-current-badge">
                              {getUiText("branches.markerCurrent", lang)}
                            </span>
                          )}
                          {row.uncommitted && (
                            <span className="project-git-badge is-dirty">
                              {getUiText("branches.uncommitted", lang)}
                            </span>
                          )}
                        </div>
                        <span className="branch-row-name mono-inline">
                          {row.name}
                        </span>
                      </div>

                      {detailLine && (
                        <p className="branch-row-detail">{detailLine}</p>
                      )}

                      {visibleCommits.length > 0 && (
                        <ul className="branch-commits">
                          {visibleCommits.map((commit, idx) => (
                            <li
                              key={`${row.name}-commit-${idx}`}
                              className="branch-commit-item"
                            >
                              <span className="branch-commit-date mono-inline">
                                {formatCommitDate(commit.date, lang)}
                              </span>
                              <span className="branch-commit-subject">
                                {commit.subject}
                              </span>
                            </li>
                          ))}
                        </ul>
                      )}

                      {row.actions.length > 0 && (
                        <div className="branch-row-actions">
                          {row.actions.map((action) => (
                            <button
                              key={action}
                              type="button"
                              className={
                                action === "merge" || action === "commit"
                                  ? "btn-primary btn-sm"
                                  : "btn-secondary btn-sm"
                              }
                              disabled={busyBranch !== null}
                              onClick={() => handleRowAction(row, action)}
                            >
                              {getUiText(
                                getBranchActionLabelKey(action) as UiKey,
                                lang
                              )}
                            </button>
                          ))}
                        </div>
                      )}

                      {isConfirmingCleanup && (
                        <div className="branch-cleanup-confirm" role="region">
                          <p className="branch-cleanup-confirm-text">
                            {getUiText("branches.cleanupConfirmText", lang, {
                              branch: row.name,
                            })}
                          </p>
                          <div className="branch-cleanup-confirm-actions">
                            <button
                              type="button"
                              className="btn-secondary btn-sm"
                              disabled={isRowBusy}
                              onClick={() => setConfirmCleanupBranch(null)}
                            >
                              {getUiText("merge.cancelBtn", lang)}
                            </button>
                            <button
                              type="button"
                              className="btn-primary btn-sm"
                              disabled={isRowBusy}
                              onClick={() => void handleConfirmCleanup(row.name)}
                            >
                              {getUiText("branches.cleanupConfirmBtn", lang)}
                            </button>
                          </div>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>

              {data.more > 0 && (
                <p className="refit-muted-note">
                  {getUiText("branches.moreNote", lang, { count: data.more })}
                </p>
              )}
            </>
          ) : null}
        </div>

        <div className="modal-footer">
          <button
            type="button"
            className="btn-primary"
            disabled={busyBranch !== null}
            onClick={onClose}
          >
            {getUiText("branches.closeBtn", lang)}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}

interface CommandsModalProps {
  lang: Language;
  project: ProjectEntry;
  onClose: () => void;
}

export function CommandsModal({ lang, project, onClose }: CommandsModalProps) {
  const [copiedIdx, setCopiedIdx] = useState<string | null>(null);
  const [copyFailedKey, setCopyFailedKey] = useState<string | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const prevFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    prevFocusRef.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    closeBtnRef.current?.focus();
    return () => {
      prevFocusRef.current?.focus();
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") {
        ev.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const { main, frontend, hasComposeUp } = partitionProjectCommands(
    project.commands
  );

  function handleCopy(rowKey: string, cmdText: string) {
    void copyTextToClipboard(cmdText).then((ok) => {
      if (ok) {
        setCopyFailedKey(null);
        setCopiedIdx(rowKey);
        window.setTimeout(() => {
          setCopiedIdx((cur) => (cur === rowKey ? null : cur));
        }, 1800);
      } else {
        setCopiedIdx(null);
        setCopyFailedKey(rowKey);
      }
    });
  }

  function renderCommandList(items: ProjectCommand[], prefix: string) {
    return (
      <ul className="commands-list">
        {items.map((item, idx) => {
          const rowKey = `${prefix}-${item.id}-${idx}`;
          const labelKey = getProjectCommandLabelKey(
            item.id,
            hasComposeUp
          ) as UiKey;
          const isCopied = copiedIdx === rowKey;
          const isFailed = copyFailedKey === rowKey;
          return (
            <li key={rowKey} className="command-row">
              <div className="command-row-label">
                {getUiText(labelKey, lang)}
              </div>
              <div className="command-row-line">
                <code className="command-row-code mono-inline">
                  {item.command}
                </code>
                <button
                  type="button"
                  className="btn-secondary btn-sm command-copy-btn"
                  onClick={() => handleCopy(rowKey, item.command)}
                >
                  {getUiText(
                    isCopied ? "publish.copiedBtn" : "publish.copyBtn",
                    lang
                  )}
                </button>
              </div>
              {isFailed && (
                <p className="refit-warning-note" role="alert">
                  {getUiText("publish.copyFailedNote", lang)}
                </p>
              )}
            </li>
          );
        })}
      </ul>
    );
  }

  return createPortal(
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="commands-modal-title"
      onClick={onClose}
    >
      <div
        className="modal-card refit-modal-card branches-modal-card"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <h2 id="commands-modal-title" className="modal-title">
            {getUiText("commands.title", lang, { name: project.name })}
          </h2>
          <button
            ref={closeBtnRef}
            type="button"
            className="link-btn refit-modal-close"
            aria-label={getUiText("commands.closeBtn", lang)}
            onClick={onClose}
          >
            ×
          </button>
        </div>

        <div className="modal-body refit-modal-body">
          <p className="refit-muted-note">{getUiText("commands.intro", lang)}</p>

          {main.length > 0 && renderCommandList(main, "main")}

          {frontend.length > 0 && (
            <div className="commands-frontend-section">
              <h3 className="commands-section-heading">
                {getUiText("commands.frontendHeading", lang)}
              </h3>
              <p className="refit-muted-note">
                {getUiText("commands.frontendIntro", lang)}
              </p>
              {renderCommandList(frontend, "fe")}
            </div>
          )}
        </div>

        <div className="modal-footer">
          <button type="button" className="btn-primary" onClick={onClose}>
            {getUiText("commands.closeBtn", lang)}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
