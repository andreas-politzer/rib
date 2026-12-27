import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  canConfirmMergeIntoDefault,
  canConfirmPullRequest,
  canOfferPushAfterMerge,
  getConfirmShortcutLabel,
  getMergeBlockedReasonKey,
  getPrBlockedReasonKey,
  isConfirmShortcutEvent,
  isSafeGithubUrl,
  summarizeCheckProjectResult,
} from "../engine/projectsLogic";
import { isTauriRuntime, openExternalLink } from "../engine/tauriBridge";
import { getUiText, type UiKey } from "../i18n/uiStrings";
import type {
  CheckProjectResponse,
  CreatePullRequestPayload,
  CreatePullRequestResponse,
  Language,
  MergeIntoDefaultResponse,
  ProjectEntry,
  ProjectMergePreviewResponse,
  ProjectPrPreviewResponse,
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
  running: boolean;
  outputLines: StreamOutputLine[];
  result: MergeIntoDefaultResponse | null;
  runError: MergeRunError | null;
  onFetchPreview: (project: ProjectEntry) => Promise<ProjectMergePreviewResponse>;
  onConfirm: (project: ProjectEntry) => Promise<void>;
  onOpenPush: (project: ProjectEntry) => void;
  onClose: () => void;
}

export function MergeIntoDefaultModal({
  lang,
  platform,
  project,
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
    onFetchPreview(project)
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
  }, [project, onFetchPreview]);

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
    void onConfirm(project);
  }, [canConfirm, result, onConfirm, project]);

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
