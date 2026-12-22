import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  buildReferences,
  canConfirm,
  normalizeHubName,
  validateHubName,
  warningsFor,
} from "../engine/dockerPushLogic";
import { copyTextToClipboard } from "../engine/projectsLogic";
import { attachWindowFocusListener } from "../engine/tauriBridge";
import { getUiText, type UiKey } from "../i18n/uiStrings";
import type {
  Language,
  ProjectDockerPreviewResponse,
  ProjectEntry,
  PushDockerProjectResponse,
} from "../types/contract";

export interface DockerUploadStepState {
  step: string;
  status: string;
}

export interface DockerUploadOutputLine {
  id: string;
  text: string;
  stream: string;
}

export interface DockerUploadRunError {
  code?: string;
  message: string;
  reason?: string;
  missing?: string[];
  step?: string;
  field?: string;
  output?: string[];
}

interface DockerUploadModalProps {
  lang: Language;
  project: ProjectEntry;
  running: boolean;
  steps: DockerUploadStepState[];
  outputLines: DockerUploadOutputLine[];
  result: PushDockerProjectResponse | null;
  runError: DockerUploadRunError | null;
  onFetchPreview: (
    project: ProjectEntry
  ) => Promise<ProjectDockerPreviewResponse>;
  onConfirmUpload: (
    project: ProjectEntry,
    dockerHubUser: string
  ) => Promise<void>;
  onClearError: () => void;
  onClose: () => void;
}

const DOCKER_STEP_KEYS: Record<string, UiKey> = {
  check_state: "dockerUpload.step.check_state",
  build_docker_image: "dockerUpload.step.build_docker_image",
  push_docker_image: "dockerUpload.step.push_docker_image",
};

/** A small "i" whose text floats above the dialog, so no card can clip or scroll it. */
function InfoTip({ text }: { text: string }) {
  const [anchor, setAnchor] = useState<DOMRect | null>(null);
  const show = (el: HTMLElement) => setAnchor(el.getBoundingClientRect());
  const width = 260;
  const left = anchor
    ? Math.max(8, Math.min(anchor.left - 8, window.innerWidth - width - 8))
    : 0;
  return (
    <span
      className="docker-upload-info"
      tabIndex={0}
      role="note"
      aria-label={text}
      onMouseEnter={(e) => show(e.currentTarget)}
      onMouseLeave={() => setAnchor(null)}
      onFocus={(e) => show(e.currentTarget)}
      onBlur={() => setAnchor(null)}
    >
      i
      {anchor &&
        createPortal(
          <span
            className="docker-upload-info-text"
            role="tooltip"
            style={{
              left,
              bottom: window.innerHeight - anchor.top + 8,
              width,
            }}
          >
            {text}
          </span>,
          document.body
        )}
    </span>
  );
}

export function DockerUploadModal({
  lang,
  project,
  running,
  steps,
  outputLines,
  result,
  runError,
  onFetchPreview,
  onConfirmUpload,
  onClearError,
  onClose,
}: DockerUploadModalProps) {
  const [preview, setPreview] = useState<ProjectDockerPreviewResponse | null>(
    null
  );
  const [previewLoading, setPreviewLoading] = useState<boolean>(true);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [hubUser, setHubUser] = useState<string>("");
  const [hubUserTouched, setHubUserTouched] = useState<boolean>(false);
  const [copiedRef, setCopiedRef] = useState<string | null>(null);
  const [copyFailedRef, setCopyFailedRef] = useState<string | null>(null);

  const reqIdRef = useRef<number>(0);
  const userEditedRef = useRef<boolean>(false);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const runningRef = useRef(running);
  runningRef.current = running;
  const outputEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const previouslyFocused = document.activeElement as HTMLElement | null;
    closeBtnRef.current?.focus();

    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === "Escape" && !runningRef.current) {
        ev.preventDefault();
        onCloseRef.current();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      previouslyFocused?.focus();
    };
  }, []);

  const loadPreview = useCallback(() => {
    const reqId = reqIdRef.current + 1;
    reqIdRef.current = reqId;
    setPreviewLoading(true);
    setPreviewError(null);
    onFetchPreview(project)
      .then((res) => {
        if (reqIdRef.current !== reqId) return;
        setPreview(res);
        if (!userEditedRef.current && res.hub_user) {
          setHubUser(res.hub_user);
        }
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

  // Auto-recheck on window focus when blocked by docker_not_running (reuses dockerPoll focus pattern)
  useEffect(() => {
    const needsRecheck =
      preview?.blocked === "docker_not_running" ||
      preview?.hub_signed_in === false;
    if (running || result || !needsRecheck) {
      return;
    }
    let cancelled = false;
    const onFocus = () => {
      if (!cancelled && !runningRef.current) {
        loadPreview();
      }
    };
    window.addEventListener("focus", onFocus);
    let cleanupTauriFocus: () => void = () => {};
    void attachWindowFocusListener(onFocus, () => cancelled).then((fn) => {
      if (cancelled) {
        fn();
        return;
      }
      cleanupTauriFocus = fn;
    });
    return () => {
      cancelled = true;
      window.removeEventListener("focus", onFocus);
      cleanupTauriFocus();
    };
  }, [running, result, preview?.blocked, preview?.hub_signed_in, loadPreview]);

  useEffect(() => {
    if (running && outputEndRef.current) {
      outputEndRef.current.scrollIntoView({ block: "end" });
    }
  }, [running, outputLines.length]);

  // The loading text only appears if loading takes a moment, so a quick answer does
  // not flash it for a fraction of a second.
  const [showLoadingText, setShowLoadingText] = useState<boolean>(false);
  useEffect(() => {
    if (!previewLoading) {
      setShowLoadingText(false);
      return;
    }
    const timer = window.setTimeout(() => setShowLoadingText(true), 2000);
    return () => window.clearTimeout(timer);
  }, [previewLoading]);

  const [elapsedSeconds, setElapsedSeconds] = useState<number>(0);
  useEffect(() => {
    if (!running) {
      setElapsedSeconds(0);
      return;
    }
    const startedAt = Date.now();
    const timer = window.setInterval(() => {
      setElapsedSeconds(Math.floor((Date.now() - startedAt) / 1000));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [running]);

  function handleCopyRef(ref: string) {
    void copyTextToClipboard(ref).then((ok) => {
      if (ok) {
        setCopyFailedRef(null);
        setCopiedRef(ref);
        window.setTimeout(() => {
          setCopiedRef((cur) => (cur === ref ? null : cur));
        }, 1800);
      } else {
        setCopiedRef(null);
        setCopyFailedRef(ref);
      }
    });
  }

  const hubValidation = validateHubName(hubUser);
  const targetRefs = preview ? buildReferences(preview.images, hubUser) : [];
  const dynamicWarnings = warningsFor(preview, hubUser);
  const confirmAllowed = canConfirm(
    preview,
    hubUser,
    running || previewLoading
  );
  const isFieldInvalidError =
    runError?.code === "invalid_request" &&
    runError?.field === "docker_hub_user";
  const showFieldError =
    isFieldInvalidError || (hubUserTouched && hubValidation === "invalid");

  function renderStepLabel(stepName: string): string {
    const key = DOCKER_STEP_KEYS[stepName];
    return key ? getUiText(key, lang) : stepName;
  }

  function renderBlockedReason(
    reason: string | null | undefined,
    missingList?: string[]
  ) {
    if (reason === "no_dockerfile") {
      return (
        <div className="blocking-banner" role="alert">
          <div>{getUiText("dockerUpload.blocked.no_dockerfile", lang)}</div>
          {Array.isArray(missingList) && missingList.length > 0 && (
            <ul className="docker-upload-missing-list">
              {missingList.map((m) => (
                <li key={m} className="mono-inline">
                  {m}
                </li>
              ))}
            </ul>
          )}
        </div>
      );
    }
    if (reason === "invalid_name") {
      return (
        <div className="blocking-banner" role="alert">
          {getUiText("dockerUpload.blocked.invalid_name", lang)}
        </div>
      );
    }
    if (reason === "docker_not_running") {
      return (
        <div className="blocking-banner docker-upload-blocked-row" role="alert">
          <span>
            {getUiText("dockerUpload.blocked.docker_not_running", lang)}
          </span>
          <button
            type="button"
            className="btn-secondary btn-sm"
            disabled={previewLoading}
            onClick={loadPreview}
          >
            {getUiText("dockerUpload.recheckBtn", lang)}
          </button>
        </div>
      );
    }
    return null;
  }

  // Nothing is drawn while the first check is quick: the dialog appears once, with its
  // content (or with the waiting text if the check takes longer than two seconds).
  const hideUntilReady =
    previewLoading && !preview && !previewError && !showLoadingText;

  return createPortal(
    <div
      className="modal-backdrop"
      style={hideUntilReady ? { visibility: "hidden" } : undefined}
      onClick={() => {
        if (!running) onClose();
      }}
    >
      <div
        className="modal-card refit-modal-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="docker-upload-modal-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <h2 id="docker-upload-modal-title" className="modal-title">
            {getUiText("dockerUpload.title", lang, { name: project.name })}
          </h2>
          <button
            ref={closeBtnRef}
            type="button"
            className="link-btn refit-modal-close"
            aria-label={getUiText("dockerUpload.closeBtn", lang)}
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
                <strong>
                  {getUiText(
                    result.unchanged
                      ? "dockerUpload.unchangedHeading"
                      : "dockerUpload.doneHeading",
                    lang
                  )}
                </strong>
                <div>
                  {getUiText(
                    result.unchanged
                      ? "dockerUpload.unchangedHint"
                      : "dockerUpload.doneHint",
                    lang
                  )}
                </div>
              </div>
              <ul className="docker-upload-refs-result">
                {result.image_refs.map((ref) => (
                  <li key={ref} className="docker-upload-ref-row">
                    <code className="mono-inline">{ref}</code>
                    <button
                      type="button"
                      className="btn-secondary btn-sm"
                      onClick={() => handleCopyRef(`docker pull ${ref}`)}
                    >
                      {copiedRef === `docker pull ${ref}`
                        ? getUiText("dockerUpload.copiedBtn", lang)
                        : getUiText("dockerUpload.copyPullBtn", lang)}
                    </button>
                    <InfoTip text={getUiText("dockerUpload.pullHint", lang)} />
                  </li>
                ))}
              </ul>
              {copyFailedRef && (
                <div className="field-error" role="status">
                  {getUiText("dockerUpload.copyFailed", lang)}
                </div>
              )}
            </div>
          ) : running ? (
            <div className="docker-upload-running">
              <div className="docker-upload-elapsed" role="status">
                {getUiText("run.elapsed", lang, {
                  time: `${Math.floor(elapsedSeconds / 60)}:${String(elapsedSeconds % 60).padStart(2, "0")}`,
                })}
              </div>
              <ul className="docker-upload-steps">
                {steps.map((s) => (
                  <li
                    key={s.step}
                    className={`docker-upload-step is-${s.status}`}
                  >
                    <span className="docker-upload-step-dot" aria-hidden="true">
                      {s.status === "done"
                        ? "✓"
                        : s.status === "failed"
                          ? "×"
                          : s.status === "started"
                            ? <span className="console-spinner" />
                            : "○"}
                    </span>
                    <span>{renderStepLabel(s.step)}</span>
                  </li>
                ))}
              </ul>
              <div className="docker-upload-output-wrap">
                <div className="docker-upload-output-heading">
                  {getUiText("dockerUpload.outputHeading", lang)}
                </div>
                <pre className="docker-upload-output" role="log">
                  {outputLines.map((line) => line.text).join("\n")}
                  <div ref={outputEndRef} />
                </pre>
              </div>
            </div>
          ) : previewLoading && !preview ? (
            <div className="refit-loading docker-upload-loading">
              {showLoadingText ? getUiText("dockerUpload.loading", lang) : ""}
            </div>
          ) : previewError ? (
            <div className="blocking-banner" role="alert">
              <div>{previewError}</div>
              <button
                type="button"
                className="btn-secondary btn-sm"
                onClick={loadPreview}
              >
                {getUiText("dockerUpload.retryBtn", lang)}
              </button>
            </div>
          ) : preview ? (
            <>
              {runError && !isFieldInvalidError && (
                <div className="blocking-banner" role="alert">
                  <div>{runError.message}</div>
                  {runError.code === "docker_push_denied" && (
                    <div className="docker-upload-error-hint">
                      {getUiText("dockerUpload.errorDeniedHint", lang)}
                    </div>
                  )}
                  {runError.code === "step_failed" && runError.step && (
                    <div className="docker-upload-error-hint">
                      {getUiText("dockerUpload.errorStepLabel", lang, {
                        step: renderStepLabel(runError.step),
                      })}
                    </div>
                  )}
                  {runError.code === "publish_blocked" &&
                    runError.reason &&
                    renderBlockedReason(runError.reason, runError.missing)}
                  {Array.isArray(runError.output) &&
                    runError.output.length > 0 && (
                      <pre
                        className="docker-upload-error-tail"
                        ref={(el) => {
                          if (el) el.scrollTop = el.scrollHeight;
                        }}
                      >
                        {runError.output.join("\n")}
                      </pre>
                    )}
                  {runError.code === "step_failed" &&
                    Array.isArray(runError.output) &&
                    runError.output.length > 0 && (
                      <div className="docker-upload-error-hint">
                        <div>
                          {getUiText("dockerUpload.errorOutputHint", lang)}
                        </div>
                        <button
                          type="button"
                          className="btn-secondary btn-sm"
                          onClick={() =>
                            handleCopyRef((runError.output ?? []).join("\n"))
                          }
                        >
                          {copiedRef === (runError.output ?? []).join("\n")
                            ? getUiText("dockerUpload.copiedBtn", lang)
                            : getUiText("dockerUpload.copyOutputBtn", lang)}
                        </button>
                      </div>
                    )}
                </div>
              )}

              {dynamicWarnings.some((w) => w.kind === "not_signed_in") && (
                <div
                  className="blocking-banner docker-upload-signin"
                  role="alert"
                >
                  <strong>{getUiText("dockerUpload.signInTitle", lang)}</strong>
                  <div>{getUiText("dockerUpload.signInText", lang)}</div>
                  <button
                    type="button"
                    className="btn-secondary btn-sm"
                    onClick={loadPreview}
                  >
                    {getUiText("dockerUpload.recheckBtn", lang)}
                  </button>
                </div>
              )}

              {preview.blocked &&
                renderBlockedReason(preview.blocked, preview.missing)}

              {preview.images.length > 0 && (
                <div className="docker-upload-section">
                  <div className="docker-upload-section-label">
                    {getUiText("dockerUpload.imagesHeading", lang)}
                  </div>
                  {preview.images.length === 2 && (
                    <p className="docker-upload-two-hint">
                      {getUiText("run.twoImagesHint", lang)}
                    </p>
                  )}
                  <ul className="docker-upload-images-list">
                    {preview.images.map((img) => (
                      <li key={img.image} className="docker-upload-image-item">
                        <code className="mono-inline">{img.image}</code>
                        <span className="docker-upload-image-folder">
                          {img.folder === "."
                            ? getUiText("dockerUpload.folderRoot", lang)
                            : getUiText("dockerUpload.folderLabel", lang, {
                                folder: img.folder,
                              })}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="docker-upload-section">
                <label className="field">
                  <span className="field-label">
                    {getUiText("dockerUpload.hubUserLabel", lang)}
                  </span>
                  <input
                    type="text"
                    className={`input ${showFieldError ? "input-error" : ""}`}
                    autoComplete="off"
                    autoCapitalize="off"
                    autoCorrect="off"
                    spellCheck={false}
                    value={hubUser}
                    placeholder={getUiText(
                      "dockerUpload.hubUserPlaceholder",
                      lang
                    )}
                    disabled={preview.blocked !== null}
                    onChange={(e) => {
                      userEditedRef.current = true;
                      setHubUserTouched(true);
                      setHubUser(e.target.value);
                      if (isFieldInvalidError) {
                        onClearError();
                      }
                    }}
                  />
                  <span className="field-hint">
                    {getUiText("dockerUpload.hubUserHint", lang)}
                  </span>
                  {showFieldError && (
                    <span className="field-error" role="alert">
                      {isFieldInvalidError
                        ? runError?.message
                        : getUiText("dockerUpload.hubUserInvalid", lang)}
                    </span>
                  )}
                </label>

                {targetRefs.length > 0 && (
                  <div className="docker-upload-refs-preview">
                    <div className="docker-upload-section-label">
                      {getUiText("dockerUpload.refsHeading", lang)}
                    </div>
                    <ul className="docker-upload-refs-list">
                      {targetRefs.map((ref) => (
                        <li key={ref} className="mono-inline">
                          {ref}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>

              {dynamicWarnings.some((w) => w.kind === "user_mismatch") && (
                <div className="docker-upload-warnings">
                  {dynamicWarnings.map((w) =>
                    w.kind === "user_mismatch" ? (
                      <div
                        key="user_mismatch"
                        className="docker-upload-warning"
                        role="note"
                      >
                        {getUiText("dockerUpload.warningUserMismatch", lang, {
                          signedIn: w.signedInUser,
                          typed: w.typedUser,
                        })}
                      </div>
                    ) : null
                  )}
                </div>
              )}

              <div className="docker-upload-notes">
                <p>{getUiText("dockerUpload.warningPrivacy", lang)}</p>
                <p>{getUiText("dockerUpload.warningFolderState", lang)}</p>
              </div>
            </>
          ) : null}
        </div>

        <div className="modal-footer">
          <button
            type="button"
            className="btn-secondary btn-sm"
            disabled={running}
            onClick={onClose}
          >
            {getUiText("dockerUpload.closeBtn", lang)}
          </button>
          {!result && (
            <button
              type="button"
              className="btn-primary btn-sm"
              disabled={!confirmAllowed}
              onClick={() =>
                void onConfirmUpload(project, normalizeHubName(hubUser))
              }
            >
              {running
                ? getUiText("dockerUpload.runningBtn", lang)
                : runError
                  ? getUiText("dockerUpload.retryBtn", lang)
                  : getUiText("dockerUpload.confirmBtn", lang)}
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
